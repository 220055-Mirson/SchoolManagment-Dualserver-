-- Quando a sincronização aplica dados, preserva version e updated_at recebidos
CREATE OR REPLACE FUNCTION touch_row() RETURNS trigger AS $$
BEGIN
  IF current_setting('app.sync_apply', true) = 'on' THEN
    RETURN NEW;
  END IF;
  NEW.updated_at = now();
  IF TG_OP = 'UPDATE' THEN NEW.version = OLD.version + 1; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Avisa o sync-service assim que entra algo na fila (LISTEN/NOTIFY)
CREATE OR REPLACE FUNCTION notify_sync_queue() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify('sync_queue_new', NEW.entity);
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_notify_sync
AFTER INSERT ON sync_queue
FOR EACH ROW EXECUTE FUNCTION notify_sync_queue();