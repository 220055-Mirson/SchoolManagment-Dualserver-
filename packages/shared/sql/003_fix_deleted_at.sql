-- Corrige a gralha "delected_at" -> "deleted_at" em bases onde a 001 já tinha sido aplicada
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT table_name FROM information_schema.columns
     WHERE table_schema = 'public' AND column_name = 'delected_at'
  LOOP
    EXECUTE format('ALTER TABLE %I RENAME COLUMN delected_at TO deleted_at', r.table_name);
  END LOOP;
END $$;
