-- Notices can be edited (and say so), and each user remembers when they last opened the notices,
-- so students can see which are new.
ALTER TABLE notice ADD COLUMN edited_at timestamptz;
ALTER TABLE app_user ADD COLUMN notices_seen_at timestamptz NOT NULL DEFAULT now();
GRANT UPDATE (title, body, edited_at) ON notice TO attendance_app;
GRANT UPDATE (notices_seen_at) ON app_user TO attendance_app;
