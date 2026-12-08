ALTER TABLE sync_queue ADD COLUMN seq bigint GENERATED ALWAYS AS IDENTITY;
CREATE INDEX idx_sync_queue_seq ON sync_queue (status, seq);