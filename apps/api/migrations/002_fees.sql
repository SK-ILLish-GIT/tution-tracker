-- Phase 3: fees.
-- A transferred student keeps paying the old batch for the current month, so the new enrollment
-- starts billing from the next month (see docs/02-requirements.md, FEE-19).
ALTER TABLE enrollment ADD COLUMN first_invoice_period date;

-- Receipt lookups and claim queues.
CREATE INDEX payment_claim_invoice ON payment_claim (invoice_id);
CREATE INDEX invoice_enrollment ON invoice (enrollment_id, period);
