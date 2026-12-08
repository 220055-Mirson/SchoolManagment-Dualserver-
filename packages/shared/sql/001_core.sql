CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Incrementa a versao e actualiza a data em cada alteracao
CREATE OR REPLACE FUNCTION touch_row() RETURNS trigger AS $$ BEGIN
NEW.updated_at = now();
IF TG_OP = 'UPDATE' THEN NEW.version = OLD.version + 1; END IF;
RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TABLE users (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email           text NOT NULL UNIQUE,
    password_hash   text NOT NULL,
    full_name       text NOT NULL,
    role            text NOT NULL CHECK (role IN ('admin','secretary','finance','teacher','student')),
    is_active       boolean NOT NULL DEFAULT true,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    version         integer NOT NULL DEFAULT 1,
    deleted_at     timestamptz
);

CREATE TABLE students (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid REFERENCES users(id),
  student_number text NOT NULL UNIQUE,
  full_name      text NOT NULL,
  birth_date     date,
  guardian_name  text,
  guardian_phone text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  version        integer NOT NULL DEFAULT 1,
  deleted_at     timestamptz
);

CREATE TABLE teachers (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid REFERENCES users(id),
  full_name  text NOT NULL,
  phone      text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version    integer NOT NULL DEFAULT 1,
  deleted_at timestamptz
);

CREATE TABLE subjects (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code       text NOT NULL UNIQUE,
  name       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version    integer NOT NULL DEFAULT 1,
  deleted_at timestamptz
);

CREATE TABLE classes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  grade_level smallint NOT NULL,
  school_year smallint NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  version     integer NOT NULL DEFAULT 1,
  deleted_at  timestamptz,
  UNIQUE (name, school_year)
);

CREATE TABLE enrollments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id  uuid NOT NULL REFERENCES students(id),
  class_id    uuid NOT NULL REFERENCES classes(id),
  school_year smallint NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  version     integer NOT NULL DEFAULT 1,
  deleted_at  timestamptz,
  UNIQUE (student_id, school_year)
);

CREATE TABLE grades (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id   uuid NOT NULL REFERENCES enrollments(id),
  subject_id      uuid NOT NULL REFERENCES subjects(id),
  teacher_id      uuid NOT NULL REFERENCES teachers(id),
  term            smallint NOT NULL CHECK (term BETWEEN 1 AND 3),
  assessment_type text NOT NULL,
  value           numeric(4,2) NOT NULL CHECK (value BETWEEN 0 AND 20),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  version         integer NOT NULL DEFAULT 1,
  deleted_at      timestamptz,
  UNIQUE (enrollment_id, subject_id, term, assessment_type)
);

-- SÃ³ existe e sÃ³ Ã© usada no servidor local (nunca sincroniza)
CREATE TABLE payments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      uuid NOT NULL REFERENCES students(id),
  amount          numeric(12,2) NOT NULL CHECK (amount >= 0),
  reference_month date NOT NULL,
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','cancelled')),
  paid_at         timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  version         integer NOT NULL DEFAULT 1
);

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['users', 'students','teachers','subjects','classes','enrollments','grades','payments']
    LOOP
      EXECUTE format('CREATE TRIGGER trg_touch BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_row()',t);
    END LOOP;
END $$;

