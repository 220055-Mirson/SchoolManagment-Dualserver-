import { z } from "zod";

export const userRoleSchema = z.enum(["admin", "secretary", "finance", "teacher", "student"]);
export type UserRole = z.infer<typeof userRoleSchema>;

export const syncEntitySchema = z.enum([
  "users", "students", "teachers", "subjects", "classes", "enrollments", "grades", "teaching_assignments",
]);
export type SyncEntity = z.infer<typeof syncEntitySchema>;

export const syncStatusSchema = z.enum(["pending", "synced", "failed"]);



/** Quem cria e é dono do registo. O outro lado só o recebe por sincronização. */
export const ENTITY_OWNER: Record<SyncEntity, "local" | "cloud"> = {
  users: "local",
  students: "local",
  teachers: "local",
  teaching_assignments: "local",
  subjects: "local",
  classes: "local",
  enrollments: "local",
  grades: "cloud",
};

export const gradeSchema = z.object({
  id: z.string().uuid(),
  enrollment_id: z.string().uuid(),
  subject_id: z.string().uuid(),
  teacher_id: z.string().uuid(),
  term: z.number().int().min(1).max(3),
  assessment_type: z.string().min(1),
  value: z.number().min(0).max(20),
  version: z.number().int().positive(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});
export type Grade = z.infer<typeof gradeSchema>;

export const syncItemSchema = z.object({
  id: z.string().uuid(),
  entity: syncEntitySchema,
  entity_id: z.string().uuid(),
  operation: z.enum(["insert", "update"]),
  payload: z.record(z.string(), z.unknown()),
  created_at: z.string(),
});
export type SyncItem = z.infer<typeof syncItemSchema>;

export const syncPushSchema = z.object({
  items: z.array(syncItemSchema).min(1).max(100),
});
export type SyncPushInput = z.infer<typeof syncPushSchema>;

export const syncPullResponseSchema = z.object({
  items: z.array(syncItemSchema.extend({ seq: z.number().int().positive() })),
  hasMore: z.boolean(),
});