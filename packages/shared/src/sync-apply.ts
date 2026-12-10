import type { Pool } from "./db";
import type { SyncEntity, SyncItem } from "./schemas";

const BASE = ["created_at", "updated_at", "version", "deleted_at"];

// Lista fixa de colunas por entidade: nunca se usam nomes vindos do pedido
export const SYNC_COLUMNS: Record<SyncEntity, string[]> = {
    teaching_assignments: ["id", "teacher_id", "subject_id","class_id", ...BASE],
  users: ["id", "email", "password_hash", "full_name", "role", "is_active", ...BASE],
  students: ["id", "user_id", "student_number", "full_name", "birth_date", "guardian_name", "guardian_phone", ...BASE],
  teachers: ["id", "user_id", "full_name", "phone", ...BASE],
  subjects: ["id", "code", "name", ...BASE],
  classes: ["id", "name", "grade_level", "school_year", ...BASE],
  enrollments: ["id", "student_id", "class_id", "school_year", ...BASE],
  grades: ["id", "enrollment_id", "subject_id", "teacher_id", "term", "assessment_type", "value", ...BASE],
};

/** Upsert por id. Só aplica se a versão recebida for >= à existente (idempotente). */
export async function applySyncItem(pool: Pool, item: SyncItem): Promise<void> {
  const columns = SYNC_COLUMNS[item.entity];
  const values = columns.map((c) => item.payload[c] ?? null);
  const placeholders = columns.map((_, i) => `$${i + 1}`).join(", ");
  const updates = columns
    .filter((c) => c !== "id")
    .map((c) => `${c} = EXCLUDED.${c}`)
    .join(", ");

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL app.sync_apply = 'on'");
    await client.query(
      `INSERT INTO ${item.entity} (${columns.join(", ")})
       VALUES (${placeholders})
       ON CONFLICT (id) DO UPDATE SET ${updates}
       WHERE ${item.entity}.version <= EXCLUDED.version`,
      values
    );
    await client.query("COMMIT");
  } catch (erro) {
    await client.query("ROLLBACK");
    throw erro;
  } finally {
    client.release();
  }
}