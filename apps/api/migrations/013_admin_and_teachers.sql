-- A tuition now has an admin and any number of teachers.
--   role 'admin'   runs the tuition. also_teaches lets the same person use the Teacher view too.
--   role 'teacher' teaches their own batches only.
-- view_as is the view an admin who also teaches last used ('admin' or 'teacher').

ALTER TABLE app_user
  ADD COLUMN also_teaches boolean NOT NULL DEFAULT false,
  ADD COLUMN view_as text CHECK (view_as IN ('admin', 'teacher'));

DROP INDEX app_user_one_teacher;

-- Today's single teacher becomes the admin and keeps teaching, opening in the Teacher view as before.
UPDATE app_user SET role = 'admin', also_teaches = true, view_as = 'teacher' WHERE role = 'teacher';

-- Who handles fees: the admin or the teachers. Chosen by the platform admin when the institute is set up.
-- Institutes that exist today keep working as they did (the teacher view handles fees).
ALTER TABLE institute ADD COLUMN fees_handled_by text NOT NULL DEFAULT 'admin'
  CHECK (fees_handled_by IN ('admin', 'teacher'));
UPDATE institute SET fees_handled_by = 'teacher';

-- A link the admin shares to bring a teacher in. One use, seven days.
CREATE TABLE staff_invite (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id  uuid NOT NULL REFERENCES institute (id),
  token_hash    text NOT NULL UNIQUE,
  note          text,
  created_by    uuid NOT NULL REFERENCES app_user (id),
  expires_at    timestamptz NOT NULL,
  used_at       timestamptz,
  used_by       uuid REFERENCES app_user (id),
  revoked_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX staff_invite_institute ON staff_invite (institute_id, created_at DESC);

ALTER TABLE staff_invite ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_invite FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON staff_invite
  USING (institute_id = app_current_institute())
  WITH CHECK (institute_id = app_current_institute());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'attendance_app') THEN
    GRANT SELECT, INSERT, UPDATE ON staff_invite TO attendance_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'attendance_platform') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON staff_invite TO attendance_platform;
  END IF;
END $$;
