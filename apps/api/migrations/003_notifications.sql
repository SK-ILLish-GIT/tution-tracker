-- Phase 4: notifications and reminders.
-- Reminder jobs check "was this invoice already reminded for this moment?" by invoice id.
CREATE INDEX notification_invoice ON notification ((payload ->> 'invoiceId'), type)
  WHERE payload ? 'invoiceId';

CREATE INDEX notice_scope ON notice (institute_id, batch_id, created_at DESC);
