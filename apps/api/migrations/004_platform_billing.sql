-- Phase 4b: platform billing (docs/08-platform-billing.md).

-- Why a workspace is read-only. A payment lifts an 'overdue' suspension automatically; a 'manual'
-- one stays until the super-admin reactivates it.
ALTER TABLE institute
  ADD COLUMN suspended_reason text CHECK (suspended_reason IN ('manual', 'overdue'));
UPDATE institute SET suspended_reason = 'manual' WHERE status = 'suspended';
ALTER TABLE institute
  ADD CONSTRAINT institute_suspended_reason_matches
  CHECK ((status = 'suspended') = (suspended_reason IS NOT NULL));

-- Slabs are replaced as a set; the replaced ones are kept (active_to set) so old invoices still
-- point at the slab they were billed under.
CREATE INDEX billing_slab_current ON billing_slab (min_students) WHERE active_to IS NULL;

-- Looking up an institute's invoices and overdue ones.
CREATE INDEX platform_invoice_status ON platform_invoice (status, due_date);
CREATE INDEX platform_payment_invoice ON platform_payment (platform_invoice_id);
