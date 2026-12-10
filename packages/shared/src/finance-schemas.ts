import { z } from "zod";
import { uuidSchema } from "./user-schemas";

const moneySchema = z
  .number()
  .min(0)
  .max(10_000_000)
  .refine((v) => Math.round(v * 100) / 100 === v, "Máximo de 2 casas decimais.");

const monthSchema = z.number().int().min(1).max(12);

export const upsertPlanSchema = z
  .object({
    tuitionAmount: moneySchema.refine((v) => v > 0, "A propina tem de ser maior que zero."),
    registrationFee: moneySchema,   // inscrição
    enrollmentFee: moneySchema,     // matrícula
    firstMonth: monthSchema.default(2),
    monthsCount: z.number().int().min(1).max(12).default(10),
    dueDay: z.number().int().min(1).max(28).default(10),
  })
  .refine((d) => d.firstMonth + d.monthsCount - 1 <= 12, {
    message: "O período ultrapassa o mês de dezembro.",
    path: ["monthsCount"],
  });

export const generateChargesSchema = z.object({
  schoolYear: z.number().int().min(2000).max(2100),
  studentId: uuidSchema.optional(),
  classId: uuidSchema.optional(),
  fromMonth: monthSchema.optional(), // para quem entra a meio do ano
});

export const paymentMethodSchema = z.enum(
  ["cash", "mpesa", "emola", "bank_transfer", "other"],
  { error: "Método de pagamento inválido." }
);

export const createPaymentSchema = z
  .object({
    chargeId: uuidSchema,
    amount: moneySchema.refine((v) => v > 0, "O valor tem de ser maior que zero."),
    method: paymentMethodSchema,
    reference: z.string().trim().max(60).optional(),
  })
  .refine((d) => d.method === "cash" || d.method === "other" || !!d.reference, {
    message: "Indica a referência da transacção.",
    path: ["reference"],
  });

export const reasonSchema = z.object({
  reason: z.string().trim().min(5, "Indica o motivo (mínimo 5 caracteres)."),
});