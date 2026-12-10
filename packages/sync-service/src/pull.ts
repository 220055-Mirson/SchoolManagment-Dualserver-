import { ENTITY_OWNER, applySyncItem, syncPullResponseSchema, type Pool } from "@school/shared";

const PULL_LIMIT = 100;

export type PullOutcome = "progress" | "idle" | "offline";

async function readCursor(pool: Pool): Promise<number> {
  const { rows } = await pool.query("SELECT value FROM sync_state WHERE key = 'pull_cursor'");
  return rows[0] ? Number(rows[0].value) : 0;
}

// O cursor só avança, nunca recua
async function saveCursor(pool: Pool, seq: number) {
  await pool.query(
    `INSERT INTO sync_state (key, value) VALUES ('pull_cursor', $1)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
     WHERE sync_state.value::bigint < EXCLUDED.value::bigint`,
    [String(seq)]
  );
}

export async function pullBatch(pool: Pool, cloudUrl: string, syncKey: string): Promise<PullOutcome> {
  const cursor = await readCursor(pool);

  let data;
  try {
    const res = await fetch(`${cloudUrl}/sync/pull?after=${cursor}&limit=${PULL_LIMIT}`, {
      headers: { "x-sync-key": syncKey },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      console.error(`A cloud respondeu ${res.status} ao pull.`);
      return "offline";
    }
    const parsed = syncPullResponseSchema.safeParse(await res.json());
    if (!parsed.success) {
      console.error("Resposta de pull inválida.");
      return "offline";
    }
    data = parsed.data;
  } catch (erro) {
    console.error("Falha ao contactar a cloud (pull):", (erro as Error).message);
    return "offline";
  }

    // Regista que o pull correu bem (mesmo sem novidades), para as pautas mostrarem "dados até..."
  await pool.query(
    `INSERT INTO sync_state (key, value) VALUES ('last_pull_at', 'ok')
     ON CONFLICT (key) DO UPDATE SET updated_at = now()`
  );

  if (data.items.length === 0) return "idle";

  // Aplica por ordem. Se um item falhar, pára: o cursor fica no último aplicado
  // e o resto é tentado outra vez no ciclo seguinte (nada se perde nem se salta).
  let applied = 0;
  let lastSeq = cursor;
  for (const item of data.items) {
    try {
      if (ENTITY_OWNER[item.entity] !== "cloud") {
        throw new Error(`A entidade ${item.entity} não pertence à cloud.`);
      }
      await applySyncItem(pool, item);
      applied++;
      lastSeq = item.seq;
    } catch (erro) {
      console.error(`Pull: falhou ${item.entity}/${item.entity_id} (seq ${item.seq}): ${(erro as Error).message}`);
      break;
    }
  }
  if (lastSeq > cursor) await saveCursor(pool, lastSeq);
  console.log(`Pull: ${applied} aplicados (cursor ${lastSeq}).`);

  return applied === data.items.length && data.hasMore ? "progress" : "idle";
}