-- Phase 5: hardening found by the security review.

-- 1. Billing counted students in an archived batch as gone for the whole month, so archiving just
--    before the monthly run lowered an already-ended month's bill. Record the day a batch was
--    archived so its students still count up to that day and not after.
ALTER TABLE batch ADD COLUMN archived_on date;
UPDATE batch SET archived_on = current_date WHERE status = 'archived';
ALTER TABLE batch
  ADD CONSTRAINT batch_archived_on_matches CHECK ((status = 'archived') = (archived_on IS NOT NULL));

-- 2. The application role could update any column of its own institute row and insert any column
--    on registration. Nothing in the app needs that: only the platform role changes approval and
--    suspension. Narrow it so a future bug cannot let a teacher approve or un-suspend themselves.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'attendance_app') THEN
    REVOKE UPDATE, INSERT ON institute FROM attendance_app;
    GRANT INSERT (name, slug, subject, contact_phone, terms_accepted_at) ON institute TO attendance_app;
  END IF;
END $$;
