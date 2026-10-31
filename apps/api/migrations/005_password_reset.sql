-- Phase 5: password reset by email link.
-- One row per issued link. Only a hash of the token is stored, so a database leak cannot be used
-- to reset anyone's password. Links expire after an hour and work once.
CREATE TABLE password_reset (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id  uuid NOT NULL REFERENCES institute (id),
  user_id       uuid NOT NULL REFERENCES app_user (id),
  token_hash    text NOT NULL UNIQUE,
  expires_at    timestamptz NOT NULL,
  used_at       timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX password_reset_user ON password_reset (user_id, created_at DESC);

ALTER TABLE password_reset ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_reset FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON password_reset
  USING (institute_id = app_current_institute())
  WITH CHECK (institute_id = app_current_institute());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'attendance_app') THEN
    GRANT SELECT, INSERT, UPDATE ON password_reset TO attendance_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'attendance_platform') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON password_reset TO attendance_platform;
  END IF;
END $$;
