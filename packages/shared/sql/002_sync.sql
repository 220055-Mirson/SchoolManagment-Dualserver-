CREATE TABLE sync_queue (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity     text NOT NULL,
  entity_id  uuid NOT NULL,
  operation  text NOT NULL CHECK (operation IN ('insert','update')),
  payload    jsonb NOT NULL,
  status     text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','synced','failed')),
  attempts   integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  synced_at  timestamptz
);

CREATE INDEX idx_sync_queue_status ON sync_queue (status, created_at);

-- Regista cada alteração na fila. Quando o sync-service aplica dados recebidos,
-- activa app.sync_apply = 'on' na transação, para a alteração não voltar a ser enviada.
CREATE OR REPLACE FUNCTION enqueue_sync() RETURNS trigger AS $$
BEGIN
  IF current_setting('app.sync_apply', true) = 'on' THEN
    RETURN NULL;
  END IF;
  INSERT INTO sync_queue (entity, entity_id, operation, payload)
  VALUES (TG_TABLE_NAME, NEW.id, lower(TG_OP), to_jsonb(NEW));
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['users','students','teachers','subjects','classes','enrollments','grades']
  LOOP
    EXECUTE format('CREATE TRIGGER trg_enqueue AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION enqueue_sync()', t);
  END LOOP;
END $$;