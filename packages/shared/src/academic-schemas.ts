import { z } from "zod";
import { uuidSchema } from "./user-schemas";

export const createSubjectSchema = z.object({
  code: z.string().min(1).max(20),
  name: z.string().min(2),
});
export const updateSubjectSchema = z
  .object({ code: z.string().min(1).max(20).optional(), name: z.string().min(2).optional() })
  .refine((d) => Object.keys(d).length > 0, { message: "Nada para actualizar." });

export const createClassSchema = z.object({
  name: z.string().min(1).max(30),
  gradeLevel: z.number().int().min(1).max(12),
  schoolYear: z.number().int().min(2000).max(2100),
});
export const updateClassSchema = z
  .object({ name: z.string().min(1).max(30).optional(), gradeLevel: z.number().int().min(1).max(12).optional() })
  .refine((d) => Object.keys(d).length > 0, { message: "Nada para actualizar." });

// O ano lectivo da matrícula vem da turma
export const createEnrollmentSchema = z.object({ studentId: uuidSchema, classId: uuidSchema });
export const updateEnrollmentSchema = z.object({ classId: uuidSchema });

export const createAssignmentSchema = z.object({
  teacherId: uuidSchema,
  subjectId: uuidSchema,
  classId: uuidSchema,
});