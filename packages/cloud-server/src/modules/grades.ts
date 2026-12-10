import { Router, type Response } from "express";
import {
  createGradeSchema, updateGradeSchema, uuidSchema,
  requireAuth, requireRole, safe, invalid,
  type AuthTokenPayload, type Pool,
} from "@school/shared";

const NO_PROFILE = "O utilizador não tem perfil de professor.";

const gradeDto = (g: any) => ({
  id: g.id, enrollmentId: g.enrollment_id, subjectId: g.subject_id, teacherId: g.teacher_id,
  term: g.term, assessmentType: g.assessment_type, value: Number(g.value),
});

const optionalUuid = (v: unknown) =>
  typeof v === "string" ? (uuidSchema.safeParse(v).success ? v : false) : null;

async function currentTeacherId(pool: Pool, res: Response) {
  const auth = res.locals.auth as AuthTokenPayload;
  const { rows } = await pool.query(
    "SELECT id FROM teachers WHERE user_id = $1 AND deleted_at IS NULL", [auth.sub]);
  return rows[0]?.id as string | undefined;
}

// A condição de leccionação: o professor lecciona a disciplina na turma da matrícula
const TEACHES = `EXISTS (
  SELECT 1 FROM enrollments e
    JOIN teaching_assignments a ON a.class_id = e.class_id AND a.deleted_at IS NULL
   WHERE e.id = g.enrollment_id AND e.deleted_at IS NULL
     AND a.teacher_id = $2 AND a.subject_id = g.subject_id)`;

export function createGradesRouter(pool: Pool, jwtSecret: string) {
  const router = Router();
  router.use(requireAuth(jwtSecret));

  // ---------- Professor: as suas turmas e disciplinas ----------
  router.get("/my-classes", requireRole("teacher"), safe(async (_req, res) => {
    const teacherId = await currentTeacherId(pool, res);
    if (!teacherId) return res.status(403).json({ message: NO_PROFILE });
    const { rows } = await pool.query(
      `SELECT a.id, c.id AS class_id, c.name AS class_name, c.grade_level, c.school_year,
              sb.id AS subject_id, sb.name AS subject_name
         FROM teaching_assignments a
         JOIN classes  c  ON c.id  = a.class_id   AND c.deleted_at  IS NULL
         JOIN subjects sb ON sb.id = a.subject_id AND sb.deleted_at IS NULL
        WHERE a.teacher_id = $1 AND a.deleted_at IS NULL
        ORDER BY c.school_year DESC, c.name, sb.name`, [teacherId]);
    res.json({ items: rows.map((r) => ({
      id: r.id, classId: r.class_id, className: r.class_name, gradeLevel: r.grade_level,
      schoolYear: r.school_year, subjectId: r.subject_id, subjectName: r.subject_name,
    })) });
  }));

  // Alunos de uma turma (dá o enrollmentId necessário para lançar notas)
  router.get("/my-classes/:classId/students", requireRole("teacher", "admin"), safe(async (req, res) => {
    const classId = uuidSchema.safeParse(req.params.classId);
    if (!classId.success) return res.status(400).json({ message: "Identificador inválido." });
    const auth = res.locals.auth as AuthTokenPayload;
    if (auth.role === "teacher") {
      const teacherId = await currentTeacherId(pool, res);
      if (!teacherId) return res.status(403).json({ message: NO_PROFILE });
      const ok = await pool.query(
        `SELECT 1 FROM teaching_assignments
          WHERE teacher_id = $1 AND class_id = $2 AND deleted_at IS NULL`, [teacherId, classId.data]);
      if (!ok.rowCount) return res.status(403).json({ message: "Não leccionas nesta turma." });
    }
    const { rows } = await pool.query(
      `SELECT e.id AS enrollment_id, s.id, s.student_number, s.full_name
         FROM enrollments e JOIN students s ON s.id = e.student_id AND s.deleted_at IS NULL
        WHERE e.class_id = $1 AND e.deleted_at IS NULL ORDER BY s.full_name`, [classId.data]);
    res.json({ items: rows.map((r) => ({
      enrollmentId: r.enrollment_id, studentId: r.id, studentNumber: r.student_number, fullName: r.full_name,
    })) });
  }));

  // ---------- Aluno: as suas notas ----------
  router.get("/grades/mine", requireRole("student"), safe(async (req, res) => {
    const auth = res.locals.auth as AuthTokenPayload;
    const schoolYear = Number(req.query.schoolYear) || null;
    const { rows } = await pool.query(
      `SELECT g.term, g.assessment_type, g.value, sb.id AS subject_id, sb.name AS subject_name, e.school_year
         FROM students st
         JOIN enrollments e ON e.student_id = st.id AND e.deleted_at IS NULL
         JOIN grades g      ON g.enrollment_id = e.id AND g.deleted_at IS NULL
         JOIN subjects sb   ON sb.id = g.subject_id
        WHERE st.user_id = $1 AND st.deleted_at IS NULL
          AND ($2::int IS NULL OR e.school_year = $2)
        ORDER BY e.school_year DESC, sb.name, g.term, g.assessment_type`, [auth.sub, schoolYear]);
    res.json({ items: rows.map((r) => ({
      schoolYear: r.school_year, subjectId: r.subject_id, subjectName: r.subject_name,
      term: r.term, assessmentType: r.assessment_type, value: Number(r.value),
    })) });
  }));

  // ---------- Professor / administrador: listar notas ----------
  router.get("/grades", requireRole("teacher", "admin"), safe(async (req, res) => {
    const classId = optionalUuid(req.query.classId);
    const subjectId = optionalUuid(req.query.subjectId);
    if (classId === false || subjectId === false) {
      return res.status(400).json({ message: "Identificador inválido." });
    }
    const term = Number(req.query.term) || null;

    // O professor só vê as notas das suas atribuições; o administrador vê tudo
    const auth = res.locals.auth as AuthTokenPayload;
    let teacherId: string | null = null;
    if (auth.role === "teacher") {
      teacherId = (await currentTeacherId(pool, res)) ?? null;
      if (!teacherId) return res.status(403).json({ message: NO_PROFILE });
    }
    const { rows } = await pool.query(
      `SELECT g.id, g.enrollment_id, g.subject_id, g.teacher_id, g.term, g.assessment_type, g.value,
              s.id AS student_id, s.student_number, s.full_name, e.class_id
         FROM grades g
         JOIN enrollments e ON e.id = g.enrollment_id
         JOIN students s    ON s.id = e.student_id
        WHERE g.deleted_at IS NULL
          AND ($1::uuid IS NULL OR e.class_id = $1)
          AND ($2::uuid IS NULL OR g.subject_id = $2)
          AND ($3::int  IS NULL OR g.term = $3)
          AND ($4::uuid IS NULL OR EXISTS (
                SELECT 1 FROM teaching_assignments a
                 WHERE a.deleted_at IS NULL AND a.teacher_id = $4
                   AND a.class_id = e.class_id AND a.subject_id = g.subject_id))
        ORDER BY s.full_name, g.term, g.assessment_type`,
      [classId, subjectId, term, teacherId]);
    res.json({ items: rows.map((r) => ({
      ...gradeDto(r), studentId: r.student_id, studentNumber: r.student_number,
      studentName: r.full_name, classId: r.class_id,
    })) });
  }));

  // ---------- Professor: lançar, alterar e remover ----------
  router.post("/grades", requireRole("teacher"), safe(async (req, res) => {
    const body = createGradeSchema.safeParse(req.body);
    if (!body.success) return invalid(res, body.error);
    const teacherId = await currentTeacherId(pool, res);
    if (!teacherId) return res.status(403).json({ message: NO_PROFILE });

    const d = body.data;
    const allowed = await pool.query(
      `SELECT 1 FROM enrollments e
         JOIN teaching_assignments a ON a.class_id = e.class_id AND a.deleted_at IS NULL
        WHERE e.id = $1 AND e.deleted_at IS NULL AND a.teacher_id = $2 AND a.subject_id = $3`,
      [d.enrollmentId, teacherId, d.subjectId]);
    if (!allowed.rowCount) {
      return res.status(403).json({ message: "Não leccionas esta disciplina nesta turma, ou a matrícula não existe." });
    }

    // Se existir uma nota removida com a mesma chave, é reactivada em vez de duplicada
    const { rows } = await pool.query(
      `INSERT INTO grades (enrollment_id, subject_id, teacher_id, term, assessment_type, value)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (enrollment_id, subject_id, term, assessment_type)
       DO UPDATE SET value = EXCLUDED.value, teacher_id = EXCLUDED.teacher_id, deleted_at = NULL
       WHERE grades.deleted_at IS NOT NULL
       RETURNING id, enrollment_id, subject_id, teacher_id, term, assessment_type, value`,
      [d.enrollmentId, d.subjectId, teacherId, d.term, d.assessmentType, Math.round(d.value * 100) / 100]);
    if (!rows[0]) {
      return res.status(409).json({ message: "Esta nota já foi lançada. Usa a alteração para a corrigir." });
    }
    res.status(201).json(gradeDto(rows[0]));
  }));

  router.patch("/grades/:id", requireRole("teacher"), safe(async (req, res) => {
    const id = uuidSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ message: "Identificador inválido." });
    const body = updateGradeSchema.safeParse(req.body);
    if (!body.success) return invalid(res, body.error);
    const teacherId = await currentTeacherId(pool, res);
    if (!teacherId) return res.status(403).json({ message: NO_PROFILE });

    const { rows } = await pool.query(
      `UPDATE grades g SET value = $3
        WHERE g.id = $1 AND g.deleted_at IS NULL AND g.teacher_id = $2 AND ${TEACHES}
        RETURNING g.id, g.enrollment_id, g.subject_id, g.teacher_id, g.term, g.assessment_type, g.value`,
      [id.data, teacherId, Math.round(body.data.value * 100) / 100]);
    if (!rows[0]) return res.status(404).json({ message: "Nota não encontrada, ou sem permissão para a alterar." });
    res.json(gradeDto(rows[0]));
  }));

  router.delete("/grades/:id", requireRole("teacher"), safe(async (req, res) => {
    const id = uuidSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ message: "Identificador inválido." });
    const teacherId = await currentTeacherId(pool, res);
    if (!teacherId) return res.status(403).json({ message: NO_PROFILE });

    const { rowCount } = await pool.query(
      `UPDATE grades g SET deleted_at = now()
        WHERE g.id = $1 AND g.deleted_at IS NULL AND g.teacher_id = $2 AND ${TEACHES}`,
      [id.data, teacherId]);
    if (!rowCount) return res.status(404).json({ message: "Nota não encontrada, ou sem permissão para a remover." });
    res.json({ message: "Nota removida." });
  }));

  return router;
}