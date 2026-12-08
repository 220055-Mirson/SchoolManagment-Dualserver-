CREATE TABLE teaching_assignments (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id uuid NOT NULL REFERENCES teachers(id),
  subject_id uuid NOT NULL REFERENCES subjects(id),
  class_id   uuid NOT NULL REFERENCES classes(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version    integer NOT NULL DEFAULT 1,
  deleted_at timestamptz
);

-- Mesma atribuição activa só uma vez (permite recriar depois de removida)
CREATE UNIQUE INDEX uq_teaching_assignment
  ON teaching_assignments (teacher_id, subject_id, class_id)
  WHERE deleted_at IS NULL;

CREATE TRIGGER trg_touch   BEFORE INSERT OR UPDATE ON teaching_assignments
  FOR EACH ROW EXECUTE FUNCTION touch_row();
CREATE TRIGGER trg_enqueue AFTER INSERT OR UPDATE ON teaching_assignments
  FOR EACH ROW EXECUTE FUNCTION enqueue_sync();