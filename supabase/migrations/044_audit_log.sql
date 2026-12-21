-- 044: audit log (batch 08, phase 13). Who changed a plan, a per-account feature, an AI key or a remembered answer,
-- and when. Written by the server only (service role); nobody reads it through the API.
CREATE TABLE IF NOT EXISTS audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor text NOT NULL,
  action text NOT NULL,
  target text,
  details jsonb NOT NULL DEFAULT '{}',
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_log_at ON audit_log (at DESC);
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;

-- ROLLBACK (run by hand; the log is lost):
-- DROP TABLE IF EXISTS audit_log;
