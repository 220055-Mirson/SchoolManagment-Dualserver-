import { Router } from "express";
import {
  createPaymentSchema, generateChargesSchema, reasonSchema, upsertPlanSchema, uuidSchema,
  invalid, requireAuth, requireRole, safe,
  type AuthTokenPayload, type Pool,
} from "@school/shared";

const money = (v: unknown) => Math.round(Number(v) * 100) / 100;
const cents = (v: unknown) => Math.round(Number(v) * 100);
const sum = (values: number[]) => money(values.reduce((a, b) => a + b, 0));

const isDate = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const optionalUuid = (v: unknown) =>
  typeof v === "string" ? (uuidSchema.safeParse(v).success ? v : false) : null;

const planDto = (p: any) => ({
  schoolYear: p.school_year, tuitionAmount: money(p.tuition_amount),
  registrationFee: money(p.registration_fee), enrollmentFee: money(p.enrollment_fee),
  firstMonth: p.first_month, monthsCount: p.months_count, dueDay: p.due_day,
});

// Cobranças com o total já pago (pagamentos anulados não contam)
const CHARGE_SELECT = `
  SELECT ch.id, ch.type, ch.reference_month, ch.amount, ch.cancelled_at, ch.cancel_reason,
         to_char(ch.due_date, 'YYYY-MM-DD') AS due_date,
         (ch.due_date < CURRENT_DATE) AS is_overdue,
         COALESCE(p.paid, 0) AS paid
    FROM charges ch
    LEFT JOIN (SELECT charge_id, SUM(amount) AS paid FROM payments
                WHERE voided_at IS NULL GROUP BY charge_id) p ON p.charge_id = ch.id`;

const chargeDto = (c: any) => {
  const amount = money(c.amount);
  const paid = money(c.paid);
  const balance = c.cancelled_at ? 0 : money(amount - paid);
  const status = c.cancelled_at ? "cancelled"
    : balance <= 0 ? "paid"
    : c.is_overdue ? "overdue"
    : paid > 0 ? "partial" : "open";
  return {
    id: c.id, type: c.type, referenceMonth: c.reference_month || null,
    amount, paid, balance, dueDate: c.due_date, status, cancelReason: c.cancel_reason,
  };
};

export function createFinanceRouter(pool: Pool, jwtSecret: string) {
  const router = Router();
  const adminOnly = requireRole("admin");
  router.use(requireAuth(jwtSecret), requireRole("admin", "finance"));

  // ---------- Plano de propinas ----------
  router.put("/plans/:schoolYear", adminOnly, safe(async (req, res) => {
    const year = Number(req.params.schoolYear);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return res.status(400).json({ message: "Ano lectivo inválido." });
    }
    const body = upsertPlanSchema.safeParse(req.body);
    if (!body.success) return invalid(res, body.error);
    const d = body.data;
    const { rows } = await pool.query(
      `INSERT INTO fee_plans (school_year, tuition_amount, registration_fee, enrollment_fee,
                              first_month, months_count, due_day)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (school_year) DO UPDATE SET
         tuition_amount = EXCLUDED.tuition_amount, registration_fee = EXCLUDED.registration_fee,
         enrollment_fee = EXCLUDED.enrollment_fee, first_month = EXCLUDED.first_month,
         months_count = EXCLUDED.months_count, due_day = EXCLUDED.due_day
       RETURNING *`,
      [year, d.tuitionAmount, d.registrationFee, d.enrollmentFee, d.firstMonth, d.monthsCount, d.dueDay]);
    res.json({
      ...planDto(rows[0]),
      note: "As cobranças já geradas mantêm os valores com que foram criadas.",
    });
  }));

  router.get("/plans", safe(async (_req, res) => {
    const { rows } = await pool.query("SELECT * FROM fee_plans ORDER BY school_year DESC");
    res.json({ items: rows.map(planDto) });
  }));

  router.get("/plans/:schoolYear", safe(async (req, res) => {
    const { rows } = await pool.query("SELECT * FROM fee_plans WHERE school_year = $1", [Number(req.params.schoolYear) || 0]);
    if (!rows[0]) return res.status(404).json({ message: "Não há plano para este ano lectivo." });
    res.json(planDto(rows[0]));
  }));

  // ---------- Gerar cobranças (idempotente: não duplica nem reactiva canceladas) ----------
  router.post("/charges/generate", safe(async (req, res) => {
    const body = generateChargesSchema.safeParse(req.body);
    if (!body.success) return invalid(res, body.error);
    const d = body.data;

    const plan = await pool.query("SELECT 1 FROM fee_plans WHERE school_year = $1", [d.schoolYear]);
    if (!plan.rowCount) {
      return res.status(404).json({ message: "Define primeiro o plano de propinas deste ano lectivo." });
    }

    const { rows } = await pool.query(
      `WITH plan AS (SELECT * FROM fee_plans WHERE school_year = $1::int),
       targets AS (
         SELECT DISTINCT e.student_id FROM enrollments e
          WHERE e.school_year = $1::int AND e.deleted_at IS NULL
            AND ($2::uuid IS NULL OR e.student_id = $2::uuid)
            AND ($3::uuid IS NULL OR e.class_id = $3::uuid)
       ),
       wanted AS (
         SELECT t.student_id, 'registration'::text AS type, 0 AS reference_month,
                p.registration_fee AS amount, CURRENT_DATE AS due_date
           FROM targets t CROSS JOIN plan p WHERE p.registration_fee > 0
         UNION ALL
         SELECT t.student_id, 'enrollment', 0, p.enrollment_fee, CURRENT_DATE
           FROM targets t CROSS JOIN plan p WHERE p.enrollment_fee > 0
         UNION ALL
         SELECT t.student_id, 'tuition', m, p.tuition_amount, make_date($1::int, m, p.due_day)
           FROM targets t CROSS JOIN plan p
           CROSS JOIN LATERAL generate_series(
             GREATEST(p.first_month, COALESCE($4::int, p.first_month))::int,
             (p.first_month + p.months_count - 1)::int) AS m
       )
       INSERT INTO charges (student_id, school_year, type, reference_month, amount, due_date)
       SELECT student_id, $1::int, type, reference_month, amount, due_date FROM wanted
       ON CONFLICT (student_id, school_year, type, reference_month) DO NOTHING
       RETURNING type`,
      [d.schoolYear, d.studentId ?? null, d.classId ?? null, d.fromMonth ?? null]);

    const created = { registration: 0, enrollment: 0, tuition: 0 };
    for (const r of rows) created[r.type as keyof typeof created]++;
    res.json({ schoolYear: d.schoolYear, created, total: rows.length });
  }));

  router.post("/charges/:id/cancel", adminOnly, safe(async (req, res) => {
    const id = uuidSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ message: "Identificador inválido." });
    const body = reasonSchema.safeParse(req.body);
    if (!body.success) return invalid(res, body.error);
    const { rowCount } = await pool.query(
      `UPDATE charges ch SET cancelled_at = now(), cancel_reason = $2
        WHERE ch.id = $1 AND ch.cancelled_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.charge_id = ch.id AND p.voided_at IS NULL)`,
      [id.data, body.data.reason]);
    if (!rowCount) {
      return res.status(409).json({
        message: "Cobrança inexistente, já cancelada ou com pagamentos activos (anula primeiro os pagamentos).",
      });
    }
    res.json({ message: "Cobrança cancelada." });
  }));

  // ---------- Extrato do aluno ----------
  router.get("/students/:studentId/statement", safe(async (req, res) => {
    const studentId = uuidSchema.safeParse(req.params.studentId);
    if (!studentId.success) return res.status(400).json({ message: "Identificador inválido." });
    const schoolYear = Number(req.query.schoolYear) || new Date().getFullYear();

    const student = await pool.query(
      "SELECT id, student_number, full_name FROM students WHERE id = $1 AND deleted_at IS NULL", [studentId.data]);
    if (!student.rows[0]) return res.status(404).json({ message: "Aluno não encontrado." });

    const chargesRes = await pool.query(
      `${CHARGE_SELECT}
        WHERE ch.student_id = $1 AND ch.school_year = $2
        ORDER BY CASE ch.type WHEN 'registration' THEN 0 WHEN 'enrollment' THEN 1 ELSE 2 END, ch.reference_month`,
      [studentId.data, schoolYear]);
    const charges = chargesRes.rows.map(chargeDto);

    const paymentsRes = charges.length
      ? await pool.query(
          `SELECT id, charge_id, amount, method, reference, receipt_number, paid_at, voided_at
             FROM payments WHERE charge_id = ANY($1::uuid[]) ORDER BY paid_at`,
          [charges.map((c) => c.id)])
      : { rows: [] as any[] };

    const active = charges.filter((c) => c.status !== "cancelled");
    res.json({
      student: {
        id: student.rows[0].id, studentNumber: student.rows[0].student_number,
        fullName: student.rows[0].full_name,
      },
      schoolYear,
      currency: "MZN",
      totals: {
        charged: sum(active.map((c) => c.amount)),
        paid: sum(active.map((c) => c.paid)),
        balance: sum(active.map((c) => c.balance)),
        overdue: sum(active.filter((c) => c.status === "overdue").map((c) => c.balance)),
      },
      charges: charges.map((c) => ({
        ...c,
        payments: paymentsRes.rows
          .filter((p) => p.charge_id === c.id)
          .map((p) => ({
            id: p.id, amount: money(p.amount), method: p.method, reference: p.reference,
            receiptNumber: p.receipt_number, paidAt: p.paid_at, voided: !!p.voided_at,
          })),
      })),
    });
  }));

  // ---------- Pagamentos ----------
  router.post("/payments", safe(async (req, res) => {
    const body = createPaymentSchema.safeParse(req.body);
    if (!body.success) return invalid(res, body.error);
    const d = body.data;
    const auth = res.locals.auth as AuthTokenPayload;

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // Bloqueia a cobrança: dois pagamentos em simultâneo não a podem exceder
      const ch = await client.query(
        `SELECT ch.amount, ch.cancelled_at,
                COALESCE((SELECT SUM(amount) FROM payments
                           WHERE charge_id = ch.id AND voided_at IS NULL), 0) AS paid
           FROM charges ch WHERE ch.id = $1 FOR UPDATE`, [d.chargeId]);
      if (!ch.rows[0]) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "Cobrança não encontrada." });
      }
      if (ch.rows[0].cancelled_at) {
        await client.query("ROLLBACK");
        return res.status(409).json({ message: "Esta cobrança foi cancelada." });
      }
      const balance = cents(ch.rows[0].amount) - cents(ch.rows[0].paid);
      if (cents(d.amount) > balance) {
        await client.query("ROLLBACK");
        return res.status(409).json({
          message: `O valor excede o saldo em dívida (${(balance / 100).toFixed(2)} MT).`,
        });
      }
      const { rows } = await client.query(
        `INSERT INTO payments (charge_id, amount, method, reference, receipt_number, received_by)
         VALUES ($1, $2, $3, $4,
                 'R' || to_char(now(), 'YYYY') || '-' || lpad(nextval('receipt_seq')::text, 6, '0'), $5)
         RETURNING id, receipt_number, paid_at`,
        [d.chargeId, d.amount, d.method, d.reference ?? null, auth.sub]);
      await client.query("COMMIT");
      res.status(201).json({
        id: rows[0].id, receiptNumber: rows[0].receipt_number, paidAt: rows[0].paid_at,
        amount: d.amount, method: d.method,
        remainingBalance: (balance - cents(d.amount)) / 100,
      });
    } catch (erro) {
      await client.query("ROLLBACK");
      throw erro;
    } finally {
      client.release();
    }
  }));

  router.get("/payments/:id/receipt", safe(async (req, res) => {
    const id = uuidSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ message: "Identificador inválido." });
    const { rows } = await pool.query(
      `SELECT p.receipt_number, p.amount, p.method, p.reference, p.paid_at, p.voided_at, p.void_reason,
              ch.type, ch.reference_month, ch.school_year,
              s.student_number, s.full_name AS student_name, u.full_name AS received_by_name
         FROM payments p
         JOIN charges ch ON ch.id = p.charge_id
         JOIN students s ON s.id = ch.student_id
         JOIN users u    ON u.id = p.received_by
        WHERE p.id = $1`, [id.data]);
    if (!rows[0]) return res.status(404).json({ message: "Pagamento não encontrado." });
    const r = rows[0];
    res.json({
      receiptNumber: r.receipt_number, currency: "MZN", amount: money(r.amount),
      method: r.method, reference: r.reference, paidAt: r.paid_at,
      student: { studentNumber: r.student_number, fullName: r.student_name },
      charge: { type: r.type, referenceMonth: r.reference_month || null, schoolYear: r.school_year },
      receivedBy: r.received_by_name,
      voided: !!r.voided_at, voidReason: r.void_reason,
    });
  }));

  router.post("/payments/:id/void", adminOnly, safe(async (req, res) => {
    const id = uuidSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ message: "Identificador inválido." });
    const body = reasonSchema.safeParse(req.body);
    if (!body.success) return invalid(res, body.error);
    const auth = res.locals.auth as AuthTokenPayload;
    const { rowCount } = await pool.query(
      `UPDATE payments SET voided_at = now(), void_reason = $2, voided_by = $3
        WHERE id = $1 AND voided_at IS NULL`, [id.data, body.data.reason, auth.sub]);
    if (!rowCount) return res.status(409).json({ message: "Pagamento inexistente ou já anulado." });
    res.json({ message: "Pagamento anulado." });
  }));

  // Caixa: pagamentos de um dia (por defeito hoje) ou de um intervalo ?from=&to=
  router.get("/payments", safe(async (req, res) => {
    const { from, to } = req.query;
    if ((from !== undefined && !isDate(from)) || (to !== undefined && !isDate(to))) {
      return res.status(400).json({ message: "Datas no formato AAAA-MM-DD." });
    }
    const { rows } = await pool.query(
      `SELECT p.id, p.receipt_number, p.amount, p.method, p.reference, p.paid_at, p.voided_at,
              s.student_number, s.full_name, ch.type, ch.reference_month, u.full_name AS received_by_name
         FROM payments p
         JOIN charges ch ON ch.id = p.charge_id
         JOIN students s ON s.id = ch.student_id
         JOIN users u    ON u.id = p.received_by
        WHERE p.paid_at >= COALESCE($1::date, CURRENT_DATE)
          AND p.paid_at <  COALESCE($2::date, COALESCE($1::date, CURRENT_DATE)) + 1
        ORDER BY p.paid_at`, [from ?? null, to ?? null]);

    const valid = rows.filter((r) => !r.voided_at);
    const byMethod: Record<string, number> = {};
    for (const r of valid) byMethod[r.method] = money((byMethod[r.method] ?? 0) + money(r.amount));
    res.json({
      currency: "MZN",
      total: sum(valid.map((r) => money(r.amount))),
      byMethod,
      items: rows.map((r) => ({
        id: r.id, receiptNumber: r.receipt_number, amount: money(r.amount), method: r.method,
        reference: r.reference, paidAt: r.paid_at, voided: !!r.voided_at,
        studentNumber: r.student_number, studentName: r.full_name,
        chargeType: r.type, referenceMonth: r.reference_month || null, receivedBy: r.received_by_name,
      })),
    });
  }));

  // ---------- Dívidas (cobranças vencidas por pagar) ----------
  router.get("/debts", safe(async (req, res) => {
    const schoolYear = Number(req.query.schoolYear) || new Date().getFullYear();
    const classId = optionalUuid(req.query.classId);
    if (classId === false) return res.status(400).json({ message: "Identificador inválido." });

    const { rows } = await pool.query(
      `SELECT s.id, s.student_number, s.full_name, c.name AS class_name,
              SUM(ch.amount - COALESCE(p.paid, 0)) AS overdue_amount,
              COUNT(*)::int AS overdue_charges,
              to_char(MIN(ch.due_date), 'YYYY-MM-DD') AS oldest_due
         FROM charges ch
         JOIN students s ON s.id = ch.student_id
         LEFT JOIN enrollments e ON e.student_id = s.id AND e.school_year = ch.school_year AND e.deleted_at IS NULL
         LEFT JOIN classes c     ON c.id = e.class_id
         LEFT JOIN (SELECT charge_id, SUM(amount) AS paid FROM payments
                     WHERE voided_at IS NULL GROUP BY charge_id) p ON p.charge_id = ch.id
        WHERE ch.school_year = $1 AND ch.cancelled_at IS NULL AND ch.due_date < CURRENT_DATE
          AND ch.amount - COALESCE(p.paid, 0) > 0
          AND ($2::uuid IS NULL OR e.class_id = $2::uuid)
        GROUP BY s.id, s.student_number, s.full_name, c.name
        ORDER BY overdue_amount DESC, s.full_name`, [schoolYear, classId]);

    res.json({
      schoolYear, currency: "MZN",
      totalOverdue: sum(rows.map((r) => money(r.overdue_amount))),
      students: rows.map((r) => ({
        studentId: r.id, studentNumber: r.student_number, fullName: r.full_name, className: r.class_name,
        overdueAmount: money(r.overdue_amount), overdueCharges: r.overdue_charges, oldestDue: r.oldest_due,
      })),
    });
  }));

  return router;
}