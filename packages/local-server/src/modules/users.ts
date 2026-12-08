import { Router, type Request, type Response } from "express";
import {
  createUserSchema, updateUserSchema, resetPasswordSchema, uuidSchema,
  hashPassword, requireAuth, requireRole,
  type AuthTokenPayload, type Pool,
} from "@school/shared";

const toUserDto = (u: any) => ({
  id: u.id, email: u.email, fullName: u.full_name, role: u.role, isActive: u.is_active,
});

const safe = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response) =>
    fn(req, res).catch((erro) => {
      console.error(erro);
      res.status(500).json({ message: "Erro interno do servidor." });
    });

const secretaryRoles = ["teacher", "student"];

export function createUsersRouter(pool: Pool, jwtSecret: string) {
  const router = Router();
  router.use(requireAuth(jwtSecret), requireRole("admin", "secretary"));

  // Criar utilizador (+ perfil de professor/aluno na mesma transacção)
  router.post("/", safe(async (req, res) => {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: "Dados inválidos.",
        errors: parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
      });
    }
    const data = parsed.data;
    const auth = res.locals.auth as AuthTokenPayload;
    if (auth.role === "secretary" && !secretaryRoles.includes(data.role)) {
      return res.status(403).json({ message: "A secretaria só pode criar professores e alunos." });
    }

    const passwordHash = await hashPassword(data.password);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        `INSERT INTO users (email, password_hash, full_name, role)
         VALUES ($1, $2, $3, $4)
         RETURNING id, email, full_name, role, is_active`,
        [data.email.toLowerCase(), passwordHash, data.fullName, data.role]
      );
      const user = rows[0];

      if (data.role === "teacher") {
        await client.query(
          "INSERT INTO teachers (user_id, full_name, phone) VALUES ($1, $2, $3)",
          [user.id, data.fullName, data.phone ?? null]
        );
      } else if (data.role === "student") {
        await client.query(
          `INSERT INTO students (user_id, student_number, full_name, birth_date, guardian_name, guardian_phone)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [user.id, data.studentNumber, data.fullName, data.birthDate ?? null,
           data.guardianName ?? null, data.guardianPhone ?? null]
        );
      }
      await client.query("COMMIT");
      res.status(201).json(toUserDto(user));
    } catch (erro: any) {
      await client.query("ROLLBACK");
      if (erro.code === "23505") {
        return res.status(409).json({ message: "Já existe um utilizador com este email ou número de estudante." });
      }
      throw erro;
    } finally {
      client.release();
    }
  }));

  // Listar (filtros: ?role=student&search=maria&page=1)
  router.get("/", safe(async (req, res) => {
    const role = typeof req.query.role === "string" ? req.query.role : null;
    const search = typeof req.query.search === "string" && req.query.search ? `%${req.query.search}%` : null;
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = 20;

    const { rows } = await pool.query(
      `SELECT id, email, full_name, role, is_active
         FROM users
        WHERE deleted_at IS NULL
          AND ($1::text IS NULL OR role = $1)
          AND ($2::text IS NULL OR full_name ILIKE $2 OR email ILIKE $2)
        ORDER BY full_name
        LIMIT $3 OFFSET $4`,
      [role, search, pageSize, (page - 1) * pageSize]
    );
    res.json({ page, pageSize, items: rows.map(toUserDto) });
  }));

  // Detalhe, com perfil de professor/aluno
  router.get("/:id", safe(async (req, res) => {
    const id = uuidSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ message: "Identificador inválido." });

    const { rows } = await pool.query(
      `SELECT u.id, u.email, u.full_name, u.role, u.is_active,
              t.phone, s.student_number, s.birth_date, s.guardian_name, s.guardian_phone
         FROM users u
         LEFT JOIN teachers t ON t.user_id = u.id AND t.deleted_at IS NULL
         LEFT JOIN students s ON s.user_id = u.id AND s.deleted_at IS NULL
        WHERE u.id = $1 AND u.deleted_at IS NULL`,
      [id.data]
    );
    if (!rows[0]) return res.status(404).json({ message: "Utilizador não encontrado." });
    const r = rows[0];
    res.json({
      ...toUserDto(r),
      phone: r.phone, studentNumber: r.student_number, birthDate: r.birth_date,
      guardianName: r.guardian_name, guardianPhone: r.guardian_phone,
    });
  }));

  // Actualizar nome / activar-desactivar
  router.patch("/:id", safe(async (req, res) => {
    const id = uuidSchema.safeParse(req.params.id);
    const body = updateUserSchema.safeParse(req.body);
    if (!id.success || !body.success) return res.status(400).json({ message: "Dados inválidos." });

    const auth = res.locals.auth as AuthTokenPayload;
    if (id.data === auth.sub && body.data.isActive === false) {
      return res.status(400).json({ message: "Não podes desactivar a tua própria conta." });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const current = await client.query("SELECT role FROM users WHERE id = $1 AND deleted_at IS NULL", [id.data]);
      if (!current.rows[0]) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "Utilizador não encontrado." });
      }
      if (auth.role === "secretary" && !secretaryRoles.includes(current.rows[0].role)) {
        await client.query("ROLLBACK");
        return res.status(403).json({ message: "Sem permissão para alterar este utilizador." });
      }

      const { rows } = await client.query(
        `UPDATE users
            SET full_name = COALESCE($2, full_name),
                is_active = COALESCE($3, is_active)
          WHERE id = $1
          RETURNING id, email, full_name, role, is_active`,
        [id.data, body.data.fullName ?? null, body.data.isActive ?? null]
      );
      if (body.data.fullName) {
        await client.query("UPDATE teachers SET full_name = $2 WHERE user_id = $1", [id.data, body.data.fullName]);
        await client.query("UPDATE students SET full_name = $2 WHERE user_id = $1", [id.data, body.data.fullName]);
      }
      await client.query("COMMIT");
      res.json(toUserDto(rows[0]));
    } catch (erro) {
      await client.query("ROLLBACK");
      throw erro;
    } finally {
      client.release();
    }
  }));

  // Repor palavra-passe (só administrador)
  router.post("/:id/reset-password", requireRole("admin"), safe(async (req, res) => {
    const id = uuidSchema.safeParse(req.params.id);
    const body = resetPasswordSchema.safeParse(req.body);
    if (!id.success || !body.success) return res.status(400).json({ message: "Dados inválidos." });

    const { rowCount } = await pool.query(
      "UPDATE users SET password_hash = $2 WHERE id = $1 AND deleted_at IS NULL",
      [id.data, await hashPassword(body.data.password)]
    );
    if (!rowCount) return res.status(404).json({ message: "Utilizador não encontrado." });
    res.json({ message: "Palavra-passe actualizada." });
  }));

  return router;
}