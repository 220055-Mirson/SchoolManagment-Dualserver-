import { Router } from "express";
import crypto from "node:crypto";
import { ENTITY_OWNER, applySyncItem, safe ,syncPushSchema, type Pool } from "@school/shared";


function keyMatches(received: string | undefined, expected: string) {
  if (!received) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const CLOUD_ENTITIES = Object.entries(ENTITY_OWNER)
  .filter(([, owner]) => owner === "cloud")
  .map(([entity]) => entity);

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
  
  router.get("/pull", safe(async (req, res) => {
    const after = Math.max(0, Number(req.query.after) || 0);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));

    if (after > 0) {
      await pool.query(
        "UPDATE sync_queue SET status = 'synced', synced_at = now() WHERE seq <= $1 AND status = 'pending'",
        [after]
      );
    }
    const { rows } = await pool.query(
      `SELECT seq, id, entity, entity_id, operation, payload, created_at
         FROM sync_queue
        WHERE seq > $1 AND entity = ANY($2::text[])
        ORDER BY seq
        LIMIT $3`,
      [after, CLOUD_ENTITIES, limit + 1]
    );
    res.json({
      items: rows.slice(0, limit).map((r) => ({ ...r, seq: Number(r.seq) })),
      hasMore: rows.length > limit,
    });
  }));

  return router;
}

