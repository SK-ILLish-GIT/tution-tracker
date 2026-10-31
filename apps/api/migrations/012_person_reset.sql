-- Password reset for a profile that is not in any tuition yet.
CREATE TABLE person_reset (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id   uuid NOT NULL REFERENCES person (id),
  token_hash  text NOT NULL,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX person_reset_hash ON person_reset (token_hash);
GRANT SELECT, INSERT, UPDATE, DELETE ON person_reset TO attendance_platform;
