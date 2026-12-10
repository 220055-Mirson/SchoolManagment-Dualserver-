import { z } from "zod";
import { uuidSchema } from "./user-schemas";

export const createGradeSchema = z.object({
  enrollmentId: uuidSchema,
  subjectId: uuidSchema,
  term: z.number().int().min(1, "O trimestre vai de 1 a 3.").max(3, "O trimestre vai de 1 a 3."),
  assessmentType: z.string().trim().min(1).max(40),
  value: z.number().min(0, "A nota vai de 0 a 20.").max(20, "A nota vai de 0 a 20."),
});

export const updateGradeSchema = z.object({
  value: z.number().min(0, "A nota vai de 0 a 20.").max(20, "A nota vai de 0 a 20."),
});