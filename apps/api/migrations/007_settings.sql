-- Teacher-editable workspace settings: a second, stricter attendance alert level, and the right
-- for the app role to change the settings columns (it could change none of them before).
ALTER TABLE institute
  ADD COLUMN serious_attendance_pct integer NOT NULL DEFAULT 50
    CONSTRAINT institute_serious_attendance_pct_check CHECK (serious_attendance_pct BETWEEN 0 AND 100),
  ADD CONSTRAINT institute_serious_below_low CHECK (serious_attendance_pct <= low_attendance_pct);

GRANT UPDATE (name, subject, contact_phone, invoice_due_day, edit_window_days,
              low_attendance_pct, serious_attendance_pct) ON institute TO attendance_app;
