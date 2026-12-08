import type { Pool } from "./db";
import { hashPassword } from "./auth";

// ID fixo: o admin é o mesmo registo no local e na cloud
export const ADMIN_ID = "00000000-0000-4000-8000-000000000001";

interface SeedAdminOptions {
  email: string;
  password: string;
  fullName: string;
  /** true na cloud: o registo não entra na sync_queue (vem do local por sincronização) */
  fromSync?: boolean;
}

export async function seedAdmin(pool: Pool, options: SeedAdminOptions): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (options.fromSync) await client.query("SET LOCAL app.sync_apply = 'on'");

    const email = options.email.toLowerCase();
    const exists = await client.query("SELECT 1 FROM users WHERE id = $1 OR email = $2", [ADMIN_ID, email]);
    if (exists.rowCount) {
      await client.query("ROLLBACK");
      return false;
    }
    await client.query(
      `INSERT INTO users (id, email, password_hash, full_name, role)
       VALUES ($1, $2, $3, $4, 'admin')`,
      [ADMIN_ID, email, await hashPassword(options.password), options.fullName]
    );
    await client.query("COMMIT");
    return true;
  } catch (erro) {
    await client.query("ROLLBACK");
    throw erro;
  } finally {
    client.release();
  }
}