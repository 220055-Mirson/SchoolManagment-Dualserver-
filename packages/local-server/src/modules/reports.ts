import { Router } from "express";
import {
  PASS_MARK, requireAuth, requireRole, round1, safe, summarizeSubject, uuidSchema,
  type Pool, type SubjectSummary,
} from "@school/shared";

type TermAverages = Partial<Record<1 | 2 | 3, number>>;

async function lastSyncAt(pool: Pool): Promise<string | null> {
  const { rows } = await pool.query("SELECT updated_at FROM sync_state WHERE key = 'last_pull_at'");
  return rows[0]?.updated_at ? new Date(rows[0].updated_at).toISOString() : null;
}

// Disciplinas da turma: as atribuídas a professores e as que já têm notas
const classSubjects = (pool: Pool, classId: string) =>
  pool.query(
    `SELECT sb.id, sb.code, sb.name FROM subjects sb
      WHERE sb.deleted_at IS NULL AND sb.id IN (
        SELECT subject_id FROM teaching_assignments WHERE class_id = $1 AND deleted_at IS NULL
        UNION
        SELECT g.subject_id FROM grades g JOIN enrollments e ON e.id = g.enrollment_id
         WHERE e.class_id = $1 AND e.deleted_at IS NULL AND g.deleted_at IS NULL)
      ORDER BY sb.name`, [classId]);

const meanOf = (values: number[]) =>
  values.length ? round1(values.reduce((sum, v) => sum + v, 0) / values.length) : null;

export function createReportsRouter(pool: Pool, jwtSecret: string) {
  const router = Router();
  router.use(requireAuth(jwtSecret), requireRole("admin", "secretary"));

  // ---------- Pauta da turma ----------
  router.get("/classes/:classId/gradebook", safe(async (req, res) => {
    const classId = uuidSchema.safeParse(req.params.classId);
    if (!classId.success) return res.status(400).json({ message: "Identificador inválido." });

    const cls = await pool.query(
      "SELECT id, name, grade_level, school_year FROM classes WHERE id = $1 AND deleted_at IS NULL",
      [classId.data]);
    if (!cls.rows[0]) return res.status(404).json({ message: "Turma não encontrada." });

    const [subjects, students, averages] = await Promise.all([
      classSubjects(pool, classId.data),
      pool.query(
        `SELECT e.id AS enrollment_id, s.id AS student_id, s.student_number, s.full_name
           FROM enrollments e JOIN students s ON s.id = e.student_id AND s.deleted_at IS NULL
          WHERE e.class_id = $1 AND e.deleted_at IS NULL ORDER BY s.full_name`, [classId.data]),
      pool.query(
        `SELECT e.id AS enrollment_id, g.subject_id, g.term, AVG(g.value) AS avg_value
           FROM enrollments e JOIN grades g ON g.enrollment_id = e.id AND g.deleted_at IS NULL
          WHERE e.class_id = $1 AND e.deleted_at IS NULL
          GROUP BY e.id, g.subject_id, g.term`, [classId.data]),
    ]);

    const byKey = new Map<string, TermAverages>();
    for (const r of averages.rows) {
      const key = `${r.enrollment_id}:${r.subject_id}`;
      const entry = byKey.get(key) ?? {};
      entry[r.term as 1 | 2 | 3] = Number(r.avg_value);
      byKey.set(key, entry);
    }

    const rows = students.rows.map((s) => {
      const grades: Record<string, SubjectSummary> = {};
      const annual: number[] = [];
      let failedSubjects = 0;
      for (const sb of subjects.rows) {
        const summary = summarizeSubject(byKey.get(`${s.enrollment_id}:${sb.id}`) ?? {});
        grades[sb.id] = summary;
        if (summary.average !== null) annual.push(summary.average);
        if (summary.status === "failed") failedSubjects++;
      }
      return {
        enrollmentId: s.enrollment_id, studentId: s.student_id,
        studentNumber: s.student_number, fullName: s.full_name,
        grades, overallAverage: meanOf(annual), failedSubjects,
      };
    });

    res.json({
      class: {
        id: cls.rows[0].id, name: cls.rows[0].name,
        gradeLevel: cls.rows[0].grade_level, schoolYear: cls.rows[0].school_year,
      },
      passMark: PASS_MARK,
      subjects: subjects.rows.map((sb) => ({ id: sb.id, code: sb.code, name: sb.name })),
      students: rows,
      dataAsOf: await lastSyncAt(pool),
    });
  }));

  // ---------- Boletim do aluno ----------
  router.get("/students/:studentId/report-card", safe(async (req, res) => {
    const studentId = uuidSchema.safeParse(req.params.studentId);
    if (!studentId.success) return res.status(400).json({ message: "Identificador inválido." });
    const schoolYear = Number(req.query.schoolYear) || null;

    const enrollment = await pool.query(
      `SELECT e.id AS enrollment_id, e.school_year, c.id AS class_id, c.name AS class_name, c.grade_level,
              s.id AS student_id, s.student_number, s.full_name, s.birth_date
         FROM students s
         JOIN enrollments e ON e.student_id = s.id AND e.deleted_at IS NULL
         JOIN classes c     ON c.id = e.class_id
        WHERE s.id = $1 AND s.deleted_at IS NULL AND ($2::int IS NULL OR e.school_year = $2)
        ORDER BY e.school_year DESC LIMIT 1`, [studentId.data, schoolYear]);
    const info = enrollment.rows[0];
    if (!info) {
      return res.status(404).json({ message: "Matrícula não encontrada para este aluno e ano lectivo." });
    }

    const [subjects, grades] = await Promise.all([
      classSubjects(pool, info.class_id),
      pool.query(
        `SELECT g.subject_id, g.term, AVG(g.value) AS avg_value,
                json_agg(json_build_object('type', g.assessment_type, 'value', g.value)
                         ORDER BY g.assessment_type) AS assessments
           FROM grades g WHERE g.enrollment_id = $1 AND g.deleted_at IS NULL
          GROUP BY g.subject_id, g.term`, [info.enrollment_id]),
    ]);

    const averagesBySubject = new Map<string, TermAverages>();
    const assessmentsBySubject = new Map<string, Record<string, unknown[]>>();
    for (const r of grades.rows) {
      const avgs = averagesBySubject.get(r.subject_id) ?? {};
      avgs[r.term as 1 | 2 | 3] = Number(r.avg_value);
      averagesBySubject.set(r.subject_id, avgs);
      const det = assessmentsBySubject.get(r.subject_id) ?? {};
      det[String(r.term)] = r.assessments;
      assessmentsBySubject.set(r.subject_id, det);
    }

    const rows = subjects.rows.map((sb) => ({
      id: sb.id, code: sb.code, name: sb.name,
      ...summarizeSubject(averagesBySubject.get(sb.id) ?? {}),
      assessments: assessmentsBySubject.get(sb.id) ?? {},
    }));
    const annual = rows.map((r) => r.average).filter((v): v is number => v !== null);

    res.json({
      student: {
        id: info.student_id, studentNumber: info.student_number,
        fullName: info.full_name, birthDate: info.birth_date,
      },
      class: { id: info.class_id, name: info.class_name, gradeLevel: info.grade_level },
      schoolYear: info.school_year,
      passMark: PASS_MARK,
      subjects: rows,
      overallAverage: meanOf(annual),
      failedSubjects: rows.filter((r) => r.status === "failed").length,
      allTermsComplete: rows.length > 0 && rows.every((r) => r.complete),
      dataAsOf: await lastSyncAt(pool),
    });
  }));

  return router;
}