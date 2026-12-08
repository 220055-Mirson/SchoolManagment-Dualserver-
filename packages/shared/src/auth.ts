import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { NextFunction, Request, Response } from "express";
import type { UserRole } from "./schemas";

export interface AuthTokenPayload {
  sub: string;
  role: UserRole;
}

export const hashPassword = (plain: string) => bcrypt.hash(plain, 10);
export const verifyPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

export function signToken(
  payload: AuthTokenPayload,
  secret: string,
  expiresIn: jwt.SignOptions["expiresIn"] = "8h"
) {
  return jwt.sign(payload, secret, { expiresIn });
}

export function verifyToken(token: string, secret: string): AuthTokenPayload {
  const decoded = jwt.verify(token, secret) as jwt.JwtPayload;
  return { sub: String(decoded.sub), role: decoded.role as UserRole };
}

/** Exige um token válido. Guarda os dados em res.locals.auth. */
export function requireAuth(secret: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) {
      return res.status(401).json({ message: "Autenticação necessária." });
    }
    try {
      res.locals.auth = verifyToken(header.slice(7), secret);
      next();
    } catch {
      res.status(401).json({ message: "Sessão inválida ou expirada." });
    }
  };
}

/** Exige que o perfil do utilizador esteja na lista. Usar depois de requireAuth. */
export function requireRole(...roles: UserRole[]) {
  return (_req: Request, res: Response, next: NextFunction) => {
    const auth = res.locals.auth as AuthTokenPayload | undefined;
    if (!auth || !roles.includes(auth.role)) {
      return res.status(403).json({ message: "Sem permissão para esta operação." });
    }
    next();
  };
}