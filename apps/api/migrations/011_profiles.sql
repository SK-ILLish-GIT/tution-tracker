-- Profile first, tuitions second (docs/15-multi-tuition-students.md).
-- A person holds the sign-in details and personal details and belongs to no tuition. A student row in
-- app_user is that person's membership in one tuition. Joining goes through a request the teacher approves.

CREATE TABLE person (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          text NOT NULL,
  password_hash  text NOT NULL,
  full_name      text NOT NULL,
  phone          text,
  guardian_name  text,
  guardian_phone text,
  status         text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX person_email_lower ON person (lower(email));

CREATE TABLE person_refresh_token (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id   uuid NOT NULL REFERENCES person (id),
  token_hash  text NOT NULL,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  rotated_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX person_refresh_hash ON person_refresh_token (token_hash);

-- Existing students become people: each linked group is one person, every other student is their own.
INSERT INTO person (id, email, password_hash, full_name, phone, guardian_name, guardian_phone, created_at)
SELECT g.pid, u.email, u.password_hash, u.full_name, u.phone, u.guardian_name, u.guardian_phone, u.created_at
  FROM (SELECT coalesce(person_id, id) AS pid, (array_agg(id ORDER BY created_at))[1] AS first_id
          FROM app_user WHERE role = 'student' GROUP BY coalesce(person_id, id)) g
  JOIN app_user u ON u.id = g.first_id;
UPDATE app_user SET person_id = id WHERE role = 'student' AND person_id IS NULL;
ALTER TABLE app_user
  ADD CONSTRAINT app_user_person_fk FOREIGN KEY (person_id) REFERENCES person (id),
  ADD CONSTRAINT app_user_student_has_person CHECK (role <> 'student' OR person_id IS NOT NULL);

-- A request to join a tuition. The teacher approves or rejects it.
CREATE TABLE join_request (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id uuid NOT NULL REFERENCES institute (id),
  person_id    uuid NOT NULL REFERENCES person (id),
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  decided_at   timestamptz,
  decided_by   uuid REFERENCES app_user (id)
);
CREATE UNIQUE INDEX join_request_one_pending ON join_request (institute_id, person_id) WHERE status = 'pending';
CREATE INDEX join_request_person ON join_request (person_id);
ALTER TABLE join_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE join_request FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON join_request
  USING (institute_id = app_current_institute()) WITH CHECK (institute_id = app_current_institute());

-- One code per tuition, and whether joins need the teacher's approval.
ALTER TABLE institute
  ADD COLUMN join_code text,
  ADD COLUMN join_requires_approval boolean NOT NULL DEFAULT true;
UPDATE institute i
   SET join_code = (SELECT string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '')
                      FROM generate_series(1, 8) g WHERE i.id IS NOT NULL);
ALTER TABLE institute ALTER COLUMN join_code SET NOT NULL;
CREATE UNIQUE INDEX institute_join_code ON institute (join_code);

-- Who may touch what. People live outside any tuition, so only the platform role reads them.
GRANT SELECT, INSERT, UPDATE, DELETE ON person, person_refresh_token, join_request TO attendance_platform;
GRANT SELECT, UPDATE ON join_request TO attendance_app;
GRANT UPDATE (join_code, join_requires_approval) ON institute TO attendance_app;
GRANT INSERT (join_code) ON institute TO attendance_app;
