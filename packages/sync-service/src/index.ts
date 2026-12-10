import pg from "pg";
import { createPool, requireEnv, type SyncItem } from "@school/shared";
import { pullBatch } from "./pull";

const localUrl = requireEnv("LOCAL_DATABASE_URL");
const pool = createPool(localUrl);
const cloudUrl = requireEnv("CLOUD_API_URL").replace(/\/$/, "");
const syncKey = requireEnv("SYNC_API_KEY");

const BATCH_SIZE = 50;
const MAX_ATTEMPTS = 10;
const IDLE_MS = 15_000;
const MIN_BACKOFF_MS = 5_000;
const MAX_BACKOFF_MS = 5 * 60_000;

type PushOutcome = "progress" | "idle" | "offline";
type PushResult = { id: string; status: "ok" | "error"; error?: string };

let wake: (() => void) | null = null;
let offline = false;

function sleep(ms: number) {
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      wake = null;
      resolve();
    };
    const timer = setTimeout(finish, ms);
    wake = finish;
  });
}

async function cloudIsUp(): Promise<boolean> {
  try {
    const res = await fetch(`${cloudUrl}/health`, { signal: AbortSignal.timeout(5_000) });
    return res.ok;
  } catch {
    return false;
  }
}

async function pushBatch(): Promise<PushOutcome> {
  const { rows } = await pool.query<SyncItem>(
    `SELECT id, entity, entity_id, operation, payload, created_at
       FROM sync_queue
      WHERE status = 'pending'
      ORDER BY seq
      LIMIT $1`,
    [BATCH_SIZE]
  );
  if (rows.length === 0) return "idle";
  if (!(await cloudIsUp())) return "offline";

  let results: PushResult[];
  try {
    const res = await fetch(`${cloudUrl}/sync/push`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-sync-key": syncKey },
      body: JSON.stringify({ items: rows }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      console.error(`A cloud respondeu ${res.status} ao push.`);
      return "offline";
    }
    results = ((await res.json()) as { results: PushResult[] }).results;
  } catch (erro) {
    console.error("Falha ao contactar a cloud:", (erro as Error).message);
    return "offline";
  }

  const okIds = results.filter((r) => r.status === "ok").map((r) => r.id);
  const failed = results.filter((r) => r.status === "error");

  if (okIds.length > 0) {
    await pool.query(
      `UPDATE sync_queue
          SET status = 'synced', synced_at = now(), last_error = NULL
        WHERE id = ANY($1::uuid[])`,
      [okIds]
    );
  }
  for (const item of failed) {
    await pool.query(
      `UPDATE sync_queue
          SET attempts = attempts + 1,
              last_error = $2,
              status = CASE WHEN attempts + 1 >= $3 THEN 'failed' ELSE 'pending' END
        WHERE id = $1`,
      [item.id, item.error ?? "erro desconhecido", MAX_ATTEMPTS]
    );
  }
  console.log(`Sync: ${okIds.length} enviados, ${failed.length} com erro.`);
  return okIds.length > 0 ? "progress" : "idle";
}

// Acorda o worker assim que o PostgreSQL avisa de novos itens na fila
let listenerTimer: NodeJS.Timeout | null = null;
function scheduleListener() {
  if (listenerTimer) return;
  listenerTimer = setTimeout(() => {
    listenerTimer = null;
    void startListener();
  }, 5_000);
}

async function startListener() {
  const client = new pg.Client({ connectionString: localUrl });
  client.on("notification", () => {
    if (!offline) wake?.();
  });
  client.on("error", (erro) => {
    console.error("O listener perdeu a ligação:", erro.message);
    scheduleListener();
  });
  try {
    await client.connect();
    await client.query("LISTEN sync_queue_new");
  } catch (erro) {
    console.error("Não foi possível iniciar o listener:", (erro as Error).message);
    scheduleListener();
  }
}

async function main() {
  console.log(`Sync service iniciado. Cloud: ${cloudUrl}`);
  await startListener();

  let backoff = MIN_BACKOFF_MS;
  while (true) {
    let outcome: PushOutcome;
    try {
      outcome = await pushBatch();
    } catch (erro) {
      console.error("Erro inesperado no sync:", (erro as Error).message);
      outcome = "offline";
    }

    if (outcome === "progress") {
      offline = false;
      backoff = MIN_BACKOFF_MS;
      continue;
    }

    // Fila de envio vazia: vai buscar o que a cloud tem de novo
    if (outcome === "idle") {
      let pulled: PushOutcome;
      try {
        pulled = await pullBatch(pool, cloudUrl, syncKey);
      } catch (erro) {
        console.error("Erro inesperado no pull:", (erro as Error).message);
        pulled = "idle";
      }
      if (pulled === "progress") {
        offline = false;
        backoff = MIN_BACKOFF_MS;
        continue;
      }
      if (pulled === "idle") {
        offline = false;
        backoff = MIN_BACKOFF_MS;
        await sleep(IDLE_MS);
        continue;
      }
      outcome = "offline";
    }

    offline = true;
    console.warn(`Cloud indisponível. Nova tentativa em ${Math.round(backoff / 1000)}s.`);
    await sleep(backoff);
    backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
  }
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    await pool.end().catch(() => {});
    process.exit(0);
  });
}

void main();