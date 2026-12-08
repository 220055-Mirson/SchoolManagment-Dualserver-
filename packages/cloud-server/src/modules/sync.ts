import { Router } from "express";
import crypto from "node:crypto";
import { ENTITY_OWNER, applySyncItem, syncPushSchema, type Pool } from "@school/shared";

function keyMatches(received: string | undefined, expected: string) {
  if (!received) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function createSyncRouter(pool: Pool, syncApiKey: string) {
  const router = Router();

  router.use((req, res, next) => {
    if (!keyMatches(req.header("x-sync-key"), syncApiKey)) {
      return res.status(401).json({ message: "Chave de sincronização inválida." });
    }
    next();
  });

  // Recebe um lote do servidor local, por ordem de seq
  router.post("/push", async (req, res) => {
    const parsed = syncPushSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Lote inválido." });

    const results: { id: string; status: "ok" | "error"; error?: string }[] = [];
    for (const item of parsed.data.items) {
      try {
        if (ENTITY_OWNER[item.entity] !== "local") {
          throw new Error(`A entidade ${item.entity} não pertence ao servidor local.`);
        }
        await applySyncItem(pool, item);
        results.push({ id: item.id, status: "ok" });
      } catch (erro) {
        const message = (erro as Error).message.slice(0, 300);
        console.error(`Sync push: falhou ${item.entity}/${item.entity_id}: ${message}`);
        results.push({ id: item.id, status: "error", error: message });
      }
    }
    res.json({ results });
  });

  return router;
}