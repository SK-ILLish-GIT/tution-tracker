-- A student can belong to several tuitions. Each tuition keeps its own student row; rows that belong
-- to the same person share a person_id. See docs/15-multi-tuition-students.md.
ALTER TABLE app_user ADD COLUMN person_id uuid;
CREATE INDEX app_user_person ON app_user (person_id) WHERE person_id IS NOT NULL;
CREATE INDEX app_user_email_lower ON app_user (lower(email));
