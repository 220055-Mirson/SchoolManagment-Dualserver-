import { z } from "zod";

const base = {
  email: z.string().email(),
  password: z.string().min(8, "A palavra-passe deve ter pelo menos 8 caracteres."),
  fullName: z.string().min(3, "Nome demasiado curto."),
};

export const createUserSchema = z.discriminatedUnion("role", [
  z.object({ ...base, role: z.enum(["admin", "secretary", "finance"]) }),
  z.object({ ...base, role: z.literal("teacher"), phone: z.string().optional() }),
  z.object({
    ...base,
    role: z.literal("student"),
    studentNumber: z.string().min(1),
    birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    guardianName: z.string().optional(),
    guardianPhone: z.string().optional(),
  }),
]);
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z
  .object({ fullName: z.string().min(3).optional(), isActive: z.boolean().optional() })
  .refine((d) => Object.keys(d).length > 0, { message: "Nada para actualizar." });

export const resetPasswordSchema = z.object({ password: z.string().min(8) });

export const uuidSchema = z.string().uuid();