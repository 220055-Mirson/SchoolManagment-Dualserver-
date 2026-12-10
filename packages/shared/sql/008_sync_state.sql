-- Estado do sync no servidor local (cursor do pull)
CREATE TABLE sync_state (
  key        text PRIMARY KEY,
  value      text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);