import { Router } from "express";
import {
  createAssignmentSchema, createClassSchema, createEnrollmentSchema, createSubjectSchema,
  updateClassSchema, updateEnrollmentSchema, updateSubjectSchema, uuidSchema,
  requireAuth, requireRole, type Pool,
} from "@school/shared";
import { invalid, safe } from "./http";

const subjectDto = (s: any) => ({ id: s.id, code: s.code, name: s.name });
const classDto = (c: any) => ({
  id: c.id, name: c.name, gradeLevel: c.grade_level, schoolYear: c.school_year,
});
const enrollmentDto = (e: any) => ({
  id: e.id, studentId: e.student_id, classId: e.class_id, schoolYear: e.school_year,
});
const assignmentDto = (a: any) => ({
  id: a.id, teacherId: a.teacher_id, subjectId: a.subject_id, classId: a.class_id,
});

// null = não enviado; false = enviado mas inválido
const optionalUuid = (v: unknown) =>
  typeof v === "string" ? (uuidSchema.safeParse(v).success ? v : false) : null;

export function createAcademicRouter(pool: Pool, jwtSecret: string) {
  const router = Router();
  const canWrite = requireRole("admin", "secretary");
  router.use(requireAuth(jwtSecret), requireRole("admin", "secretary", "finance"));

  // ---------- Perfis (para obter os ids de aluno e de professor) ----------
  router.get("/students", safe(async (req, res) => {
    const search = typeof req.query.search === "string" && req.query.search ? `%${req.query.search}%` : null;
    const { rows } = await pool.query(
      `SELECT id, user_id, student_number, full_name FROM students
        WHERE deleted_at IS NULL AND ($1::text IS NULL OR full_name ILIKE $1 OR student_number ILIKE $1)
        ORDER BY full_name LIMIT 100`, [search]);
    res.json({ items: rows.map((s) => ({
      id: s.id, userId: s.user_id, studentNumber: s.student_number, fullName: s.full_name,
    })) });
  }));

  router.get("/teachers", safe(async (req, res) => {
    const search = typeof req.query.search === "string" && req.query.search ? `%${req.query.search}%` : null;
    const { rows } = await pool.query(
      `SELECT id, user_id, full_name, phone FROM teachers
        WHERE deleted_at IS NULL AND ($1::text IS NULL OR full_name ILIKE $1)
        ORDER BY full_name LIMIT 100`, [search]);
    res.json({ items: rows.map((t) => ({
      id: t.id, userId: t.user_id, fullName: t.full_name, phone: t.phone,
    })) });
  }));

  // ---------- Disciplinas ----------
  router.post("/subjects", canWrite, safe(async (req, res) => {
    const body = createSubjectSchema.safeParse(req.body);
    if (!body.success) return invalid(res, body.error);
    const { rows } = await pool.query(
      "INSERT INTO subjects (code, name) VALUES ($1, $2) RETURNING id, code, name",
      [body.data.code.toUpperCase(), body.data.name]);
    res.status(201).json(subjectDto(rows[0]));
  }));

  router.get("/subjects", safe(async (_req, res) => {
    const { rows } = await pool.query(
      "SELECT id, code, name FROM subjects WHERE deleted_at IS NULL ORDER BY name");
    res.json({ items: rows.map(subjectDto) });
  }));

  router.patch("/subjects/:id", canWrite, safe(async (req, res) => {
    const id = uuidSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ message: "Identificador inválido." });
    const body = updateSubjectSchema.safeParse(req.body);
    if (!body.success) return invalid(res, body.error);
    const { rows } = await pool.query(
      `UPDATE subjects SET code = COALESCE($2, code), name = COALESCE($3, name)
        WHERE id = $1 AND deleted_at IS NULL RETURNING id, code, name`,
      [id.data, body.data.code?.toUpperCase() ?? null, body.data.name ?? null]);
    if (!rows[0]) return res.status(404).json({ message: "Disciplina não encontrada." });
    res.json(subjectDto(rows[0]));
  }));

  // ---------- Turmas ----------
  router.post("/classes", canWrite, safe(async (req, res) => {
    const body = createClassSchema.safeParse(req.body);
    if (!body.success) return invalid(res, body.error);
    const { rows } = await pool.query(
      `INSERT INTO classes (name, grade_level, school_year) VALUES ($1, $2, $3)
       RETURNING id, name, grade_level, school_year`,
      [body.data.name, body.data.gradeLevel, body.data.schoolYear]);
    res.status(201).json(classDto(rows[0]));
  }));

  router.get("/classes", safe(async (req, res) => {
    const schoolYear = Number(req.query.schoolYear) || null;
    const gradeLevel = Number(req.query.gradeLevel) || null;
    const { rows } = await pool.query(
      `SELECT id, name, grade_level, school_year FROM classes
        WHERE deleted_at IS NULL
          AND ($1::int IS NULL OR school_year = $1)
          AND ($2::int IS NULL OR grade_level = $2)
        ORDER BY school_year DESC, grade_level, name`, [schoolYear, gradeLevel]);
    res.json({ items: rows.map(classDto) });
  }));

  router.get("/classes/:id", safe(async (req, res) => {
    const id = uuidSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ message: "Identificador inválido." });
    const cls = await pool.query(
      "SELECT id, name, grade_level, school_year FROM classes WHERE id = $1 AND deleted_at IS NULL", [id.data]);
    if (!cls.rows[0]) return res.status(404).json({ message: "Turma não encontrada." });

    const students = await pool.query(
      `SELECT e.id AS enrollment_id, s.id, s.student_number, s.full_name
         FROM enrollments e JOIN students s ON s.id = e.student_id AND s.deleted_at IS NULL
        WHERE e.class_id = $1 AND e.deleted_at IS NULL ORDER BY s.full_name`, [id.data]);
    const assignments = await pool.query(
      `SELECT a.id, t.id AS teacher_id, t.full_name AS teacher_name, sb.id AS subject_id, sb.name AS subject_name
         FROM teaching_assignments a
         JOIN teachers t  ON t.id  = a.teacher_id AND t.deleted_at IS NULL
         JOIN subjects sb ON sb.id = a.subject_id AND sb.deleted_at IS NULL
        WHERE a.class_id = $1 AND a.deleted_at IS NULL ORDER BY sb.name`, [id.data]);

    res.json({
      ...classDto(cls.rows[0]),
      students: students.rows.map((s) => ({
        enrollmentId: s.enrollment_id, id: s.id, studentNumber: s.student_number, fullName: s.full_name,
      })),
      assignments: assignments.rows.map((a) => ({
        id: a.id, teacherId: a.teacher_id, teacherName: a.teacher_name,
        subjectId: a.subject_id, subjectName: a.subject_name,
      })),
    });
  }));

  router.patch("/classes/:id", canWrite, safe(async (req, res) => {
    const id = uuidSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ message: "Identificador inválido." });
    const body = updateClassSchema.safeParse(req.body);
    if (!body.success) return invalid(res, body.error);
    const { rows } = await pool.query(
      `UPDATE classes SET name = COALESCE($2, name), grade_level = COALESCE($3, grade_level)
        WHERE id = $1 AND deleted_at IS NULL RETURNING id, name, grade_level, school_year`,
      [id.data, body.data.name ?? null, body.data.gradeLevel ?? null]);
    if (!rows[0]) return res.status(404).json({ message: "Turma não encontrada." });
    res.json(classDto(rows[0]));
  }));

  // ---------- Matrículas ----------
  router.post("/enrollments", canWrite, safe(async (req, res) => {
    const body = createEnrollmentSchema.safeParse(req.body);
    if (!body.success) return invalid(res, body.error);

    const cls = await pool.query(
      "SELECT school_year FROM classes WHERE id = $1 AND deleted_at IS NULL", [body.data.classId]);
    if (!cls.rows[0]) return res.status(404).json({ message: "Turma não encontrada." });
    const student = await pool.query(
      "SELECT 1 FROM students WHERE id = $1 AND deleted_at IS NULL", [body.data.studentId]);
    if (!student.rows[0]) return res.status(404).json({ message: "Aluno não encontrado." });

    // Se houver uma matrícula removida no mesmo ano, é reactivada em vez de duplicada
    const { rows } = await pool.query(
      `INSERT INTO enrollments (student_id, class_id, school_year) VALUES ($1, $2, $3)
       ON CONFLICT (student_id, school_year)
       DO UPDATE SET class_id = EXCLUDED.class_id, deleted_at = NULL
       WHERE enrollments.deleted_at IS NOT NULL
       RETURNING id, student_id, class_id, school_year`,
      [body.data.studentId, body.data.classId, cls.rows[0].school_year]);
    if (!rows[0]) return res.status(409).json({ message: "O aluno já está matriculado neste ano lectivo." });
    res.status(201).json(enrollmentDto(rows[0]));
  }));

  router.get("/enrollments", safe(async (req, res) => {
    const classId = optionalUuid(req.query.classId);
    const studentId = optionalUuid(req.query.studentId);
    if (classId === false || studentId === false) {
      return res.status(400).json({ message: "Identificador inválido." });
    }
    const schoolYear = Number(req.query.schoolYear) || null;
    const { rows } = await pool.query(
      `SELECT e.id, e.student_id, e.class_id, e.school_year,
              s.student_number, s.full_name, c.name AS class_name
         FROM enrollments e
         JOIN students s ON s.id = e.student_id
         JOIN classes  c ON c.id = e.class_id
        WHERE e.deleted_at IS NULL
          AND ($1::uuid IS NULL OR e.class_id = $1)
          AND ($2::uuid IS NULL OR e.student_id = $2)
          AND ($3::int  IS NULL OR e.school_year = $3)
        ORDER BY s.full_name`, [classId, studentId, schoolYear]);
    res.json({ items: rows.map((e) => ({
      ...enrollmentDto(e), studentNumber: e.student_number, studentName: e.full_name, className: e.class_name,
    })) });
  }));

  // Transferir de turma (só para turmas do mesmo ano lectivo)
  router.patch("/enrollments/:id", canWrite, safe(async (req, res) => {
    const id = uuidSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ message: "Identificador inválido." });
    const body = updateEnrollmentSchema.safeParse(req.body);
    if (!body.success) return invalid(res, body.error);
    const { rows } = await pool.query(
      `UPDATE enrollments e SET class_id = $2
         FROM classes c
        WHERE e.id = $1 AND e.deleted_at IS NULL
          AND c.id = $2 AND c.deleted_at IS NULL AND c.school_year = e.school_year
        RETURNING e.id, e.student_id, e.class_id, e.school_year`,
      [id.data, body.data.classId]);
    if (!rows[0]) {
      return res.status(404).json({ message: "Matrícula não encontrada, ou turma inexistente ou de outro ano lectivo." });
    }
    res.json(enrollmentDto(rows[0]));
  }));

  router.delete("/enrollments/:id", canWrite, safe(async (req, res) => {
    const id = uuidSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ message: "Identificador inválido." });
    const { rowCount } = await pool.query(
      "UPDATE enrollments SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL", [id.data]);
    if (!rowCount) return res.status(404).json({ message: "Matrícula não encontrada." });
    res.json({ message: "Matrícula removida." });
  }));

  // ---------- Atribuições (professor, disciplina, turma) ----------
  router.post("/assignments", canWrite, safe(async (req, res) => {
    const body = createAssignmentSchema.safeParse(req.body);
    if (!body.success) return invalid(res, body.error);
    const { rows } = await pool.query(
      `INSERT INTO teaching_assignments (teacher_id, subject_id, class_id) VALUES ($1, $2, $3)
       RETURNING id, teacher_id, subject_id, class_id`,
      [body.data.teacherId, body.data.subjectId, body.data.classId]);
    res.status(201).json(assignmentDto(rows[0]));
  }));

  router.get("/assignments", safe(async (req, res) => {
    const classId = optionalUuid(req.query.classId);
    const teacherId = optionalUuid(req.query.teacherId);
    if (classId === false || teacherId === false) {
      return res.status(400).json({ message: "Identificador inválido." });
    }
    const { rows } = await pool.query(
      `SELECT id, teacher_id, subject_id, class_id FROM teaching_assignments
        WHERE deleted_at IS NULL
          AND ($1::uuid IS NULL OR class_id = $1)
          AND ($2::uuid IS NULL OR teacher_id = $2)`, [classId, teacherId]);
    res.json({ items: rows.map(assignmentDto) });
  }));

  router.delete("/assignments/:id", canWrite, safe(async (req, res) => {
    const id = uuidSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ message: "Identificador inválido." });
    const { rowCount } = await pool.query(
      "UPDATE teaching_assignments SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL", [id.data]);
    if (!rowCount) return res.status(404).json({ message: "Atribuição não encontrada." });
    res.json({ message: "Atribuição removida." });
  }));

  return router;
}