import { Router } from "express";
import { z } from "zod";
import type { Pool } from "./db";
import { requireAuth, signToken, verifyPassword, type AuthTokenPayload } from "./auth";
import type { UserRole } from "./schemas";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

interface AuthRouterOptions {
  pool: Pool;
  jwtSecret: string;
  allowedRoles: UserRole[];
}

export function createAuthRouter({ pool, jwtSecret, allowedRoles }: AuthRouterOptions) {
  const router = Router();

  router.post("/login", async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Email ou palavra-passe inválidos." });
    }
    try {
      const { rows } = await pool.query(
        `SELECT id, email, full_name, role, password_hash
           FROM users
          WHERE lower(email) = lower($1) AND is_active AND deleted_at IS NULL`,
        [parsed.data.email]
      );
      const user = rows[0];
      const valid = user && (await verifyPassword(parsed.data.password, user.password_hash));
      if (!valid || !allowedRoles.includes(user.role)) {
        return res.status(401).json({ message: "Credenciais incorrectas." });
      }
      const token = signToken({ sub: user.id, role: user.role }, jwtSecret);
      res.json({
        token,
        user: { id: user.id, email: user.email, fullName: user.full_name, role: user.role },
      });
    } catch (erro) {
      console.error(erro);
      res.status(500).json({ message: "Erro interno do servidor." });
    }
  });

  router.get("/me", requireAuth(jwtSecret), async (_req, res) => {
    try {
      const { sub } = res.locals.auth as AuthTokenPayload;
      const { rows } = await pool.query(
        `SELECT id, email, full_name, role
           FROM users
          WHERE id = $1 AND is_active AND deleted_at IS NULL`,
        [sub]
      );
      if (!rows[0]) return res.status(401).json({ message: "Utilizador não encontrado." });
      const u = rows[0];
      res.json({ id: u.id, email: u.email, fullName: u.full_name, role: u.role });
    } catch (erro) {
      console.error(erro);
      res.status(500).json({ message: "Erro interno do servidor." });
    }
  });

  return router;
}