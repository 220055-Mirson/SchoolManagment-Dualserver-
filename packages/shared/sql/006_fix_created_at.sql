-- Corrige a gralha "creacted_at" -> "created_at" em users
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'creacted_at'
  ) THEN
    ALTER TABLE users RENAME COLUMN creacted_at TO created_at;
  END IF;
END $$;