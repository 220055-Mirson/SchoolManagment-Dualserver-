import type { Response, Request } from "express";

type Issue = { path: PropertyKey[]; message: string };

/** Apanha erros assíncronos e traduz os erros comuns do PostgreSQL. */
export const safe =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response) =>
    fn(req, res).catch((erro: any) => {
      if (erro?.code === "23505") {
        return res.status(409).json({ message: "Já existe um registo com estes dados." });
      }
      if (erro?.code === "23503") {
        return res.status(400).json({ message: "Referência inválida (registo inexistente)." });
      }
      console.error(erro);
      res.status(500).json({ message: "Erro interno do servidor." });
    });

export const invalid = (res: Response, error: { issues: Issue[] }) =>
  res.status(400).json({
    message: "Dados inválidos.",
    errors: error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
  });