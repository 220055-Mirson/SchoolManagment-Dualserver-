-- A tabela payments da 001 nunca foi usada; é substituída por um modelo completo.
DO $$
BEGIN
  IF (SELECT count(*) FROM payments) > 0 THEN
    RAISE EXCEPTION 'A tabela payments já tem dados; migração 009 interrompida.';
  END IF;
END $$;
DROP TABLE payments;



-- Plano de propinas: um por ano lectivo, igual para todas as classes
CREATE TABLE fee_plans (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year      smallint NOT NULL UNIQUE,
  tuition_amount   numeric(12,2) NOT NULL CHECK (tuition_amount > 0),
  registration_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (registration_fee >= 0), -- inscrição
  enrollment_fee   numeric(12,2) NOT NULL DEFAULT 0 CHECK (enrollment_fee >= 0),   -- matrícula
  first_month      smallint NOT NULL DEFAULT 2  CHECK (first_month BETWEEN 1 AND 12),
  months_count     smallint NOT NULL DEFAULT 10 CHECK (months_count BETWEEN 1 AND 12),
  due_day          smallint NOT NULL DEFAULT 10 CHECK (due_day BETWEEN 1 AND 28),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  version          integer NOT NULL DEFAULT 1,
  CHECK (first_month + months_count - 1 <= 12)
);

-- Cobranças geradas por aluno e ano lectivo
CREATE TABLE charges (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      uuid NOT NULL REFERENCES students(id),
  school_year     smallint NOT NULL,
  type            text NOT NULL CHECK (type IN ('registration', 'enrollment', 'tuition')),
  reference_month smallint NOT NULL DEFAULT 0 CHECK (reference_month BETWEEN 0 AND 12),
  amount          numeric(12,2) NOT NULL CHECK (amount > 0),
  due_date        date NOT NULL,
  cancelled_at    timestamptz,
  cancel_reason   text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  version         integer NOT NULL DEFAULT 1,
  UNIQUE (student_id, school_year, type, reference_month),
  CHECK ((type = 'tuition') = (reference_month > 0))
);
CREATE INDEX idx_charges_student ON charges (student_id, school_year);

CREATE SEQUENCE receipt_seq;

-- Pagamentos (nunca se apagam: anulam-se)
CREATE TABLE payments (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  charge_id      uuid NOT NULL REFERENCES charges(id),
  amount         numeric(12,2) NOT NULL CHECK (amount > 0),
  method         text NOT NULL CHECK (method IN ('cash', 'mpesa', 'emola', 'bank_transfer', 'other')),
  reference      text,
  receipt_number text NOT NULL UNIQUE,
  paid_at        timestamptz NOT NULL DEFAULT now(),
  received_by    uuid NOT NULL REFERENCES users(id),
  voided_at      timestamptz,
  void_reason    text,
  voided_by      uuid REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  version        integer NOT NULL DEFAULT 1
);
CREATE INDEX idx_payments_charge ON payments (charge_id);

-- Só o trigger de versão: as finanças nunca entram na sync_queue
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['fee_plans', 'charges', 'payments']
  LOOP
    EXECUTE format('CREATE TRIGGER trg_touch BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_row()', t);
  END LOOP;
END $$;