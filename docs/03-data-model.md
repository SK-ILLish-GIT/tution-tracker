# 03 · Data Model (PostgreSQL)

Conventions: `id` is UUID; every tenant-owned table has `institute_id`; timestamps are `timestamptz` (UTC); money is stored as integer minor units (e.g. paise/cents) plus the institute's currency.

> **Clarified:** 1 institute = 1 teacher, many batches. `institute` is the teacher's workspace (the tenant). In practice each institute has exactly one `app_user` with role `teacher`; `batch.owner_teacher_id` always equals that user. The `admin` role value is unused in the MVP but kept in the enum for a future multi-teacher mode.

## ER overview

```mermaid
erDiagram
    INSTITUTE ||--o{ USER : has
    INSTITUTE ||--o{ BATCH : has
    USER ||--o{ BATCH : "teaches (owner)"
    BATCH ||--o{ SCHEDULE_RULE : has
    BATCH ||--o{ SESSION : has
    BATCH ||--o{ ENROLLMENT : has
    USER ||--o{ ENROLLMENT : "student"
    SESSION ||--o{ ATTENDANCE : has
    ENROLLMENT ||--o{ ATTENDANCE : has
    ENROLLMENT ||--o{ INVOICE : billed
    INVOICE ||--o{ PAYMENT_CLAIM : has
    INVOICE ||--o{ PAYMENT : settled_by
    PAYMENT_CLAIM ||--o| PAYMENT : produces
    BATCH ||--o{ NOTICE : receives
    USER ||--o{ NOTIFICATION : gets
    INSTITUTE ||--o{ AUDIT_LOG : records
```

## Tables

### institute
`id, name, slug (unique, used in URL app.com/<slug>), logo_url, subject, contact_phone, approval_status (pending|approved|rejected), terms_accepted_at, closed_at (workspace archived; anonymize after 90 days), timezone, currency, invoice_due_day (default 5), edit_window_days (default 7), low_attendance_pct (default 75), status (active|suspended = read-only), created_at`

### Platform billing tables (not tenant-scoped; super-admin only)
See [08-platform-billing.md](08-platform-billing.md).
`platform_admin (id, email, password_hash, name)`,
`billing_slab (id, min_students, max_students, monthly_price, currency, active_from, active_to)`,
`institute_subscription (institute_id, status, custom_price_override, started_at)`,
`platform_invoice (id, institute_id, period, active_student_count, slab_id, amount, status, due_date)`,
`platform_payment (id, platform_invoice_id, amount, method, reference, received_on)`

### app_user
`id, institute_id, role (admin|teacher|student), email (unique per institute), password_hash, full_name, phone, status (active|invited|inactive), created_at`
Student-only profile fields: `guardian_name, guardian_phone, date_of_birth` (all optional). No consent workflow in MVP; guardian details only.

### batch
`id, institute_id, owner_teacher_id, name, subject, location (text), start_date, end_date, monthly_fee, admission_fee (nullable), status (active|archived), created_at` (no capacity)

### holiday
`id, institute_id, date, name, batch_id (nullable)` — null batch = institute-wide. Session generation skips these dates; existing sessions on the date are auto-cancelled with `cancel_reason='holiday'`.

### schedule_rule
`id, batch_id, weekday (0-6), start_time, duration_min` — one row per weekday the batch meets.

### session
`id, institute_id, batch_id, starts_at, ends_at, status (scheduled|held|cancelled), cancel_reason, is_extra, checkin_code (6 digits, generated when the teacher opens check-in), checkin_opens_at, checkin_closes_at, list_approved_at, marked_by, marked_at`
Unique `(batch_id, starts_at)`.

### enrollment
`id, institute_id, batch_id, student_id, status (active|withdrawn|transferred), joined_on, left_on, fee_override (nullable), discount_amount (nullable, fixed ₹ off), credit_balance (default 0, from advance payments), fee_note, enrolled_by`
Unique `(batch_id, student_id)` where status = active.

### attendance
`id, institute_id, session_id, enrollment_id, status (present|absent), source (teacher|self_checkin), confirmed (bool), marked_by, marked_at, updated_at`
Unique `(session_id, enrollment_id)`. Index `(enrollment_id, session_id)` for per-student reports.
A self check-in inserts `present, source=self_checkin, confirmed=false`; the teacher confirms or flips.
Growth ~3.6M rows/year; partition by month later if needed.

### invoice
`id, institute_id, enrollment_id, kind (monthly|admission), period (date, first of month; null for admission), amount_due, due_date, status (due|pending_approval|partially_paid|paid|void), created_at`
Unique `(enrollment_id, kind, period)` — makes the monthly job idempotent.
When an invoice is generated and the enrollment has `credit_balance`, credit is applied first by creating a payment with `method='credit'`.
`amount_due` is a snapshot at generation so later fee changes don't rewrite history.

### payment_claim
`id, institute_id, invoice_id, student_id, amount (may exceed the invoice for advance payments), method (cash|upi|bank|other), reference, note, paid_on, status (pending|accepted|rejected), decided_by, decided_at, reject_reason, created_at`

### payment
`id, institute_id, invoice_id, claim_id (nullable), receipt_no (random unique id), amount, method (cash|upi|bank|other|credit), reference, received_by, received_on, created_at`
An advance claim is allocated across several invoices: one payment row per invoice it settles; any leftover is added to `enrollment.credit_balance`.
Payments are the **ledger**. Paid state is derived: `sum(payment.amount) >= invoice.amount_due`. Payments are never edited; corrections are made by void/adjust with an audit entry.

### support_ticket
`id, institute_id, user_id, subject, message, status (open|closed), created_at` — read by the super-admin.

`payment_claim` also stores `claimed_amount` (original) alongside the accepted `amount`; a partial unique index allows only one `pending` claim per invoice.

### notice
`id, institute_id, batch_id (nullable = whole institute), author_id, title, body, created_at`

### notification
`id, institute_id, user_id, type, payload (jsonb), read_at, created_at`

### audit_log
`id, institute_id, actor_id, entity, entity_id, action, before (jsonb), after (jsonb), created_at` — append-only.

## Invoice status logic
```
generated ───────────────► due
due ──claim submitted────► pending_approval
pending_approval ─accept─► paid | partially_paid
pending_approval ─reject─► due
admin void ──────────────► void
```
Status is recomputed from claims + payments in one place (a service function), never set ad hoc.

## Tenant isolation
- `institute_id` on every tenant table, taken from the signed token, never from request bodies.
- Postgres **row-level security**: `USING (institute_id = current_setting('app.institute_id')::uuid)`; the app sets it per request/transaction.
- Composite FKs include `institute_id` where cheap, so a row can't point across tenants.

## Key indexes
- `session (institute_id, batch_id, starts_at)`
- `attendance (session_id)`, `(enrollment_id)`
- `invoice (institute_id, status, due_date)`, `(enrollment_id, period)`
- `payment_claim (institute_id, status)` partial where `status='pending'`
- `enrollment (student_id)`, `(batch_id)`
- `notification (user_id, read_at)`

## Background jobs
| Job | Schedule | Notes |
|---|---|---|
| Generate sessions | nightly | Rolling 30 days from schedule_rule; idempotent via unique key |
| Generate invoices | 1st of month, per institute timezone | One per active enrollment; idempotent |
| Generate platform invoices | 1st of month (for the month just ended) | Peak active-student count per institute → slab → `platform_invoice`; idempotent per `(institute_id, period)` |
| Close check-in windows | every few minutes | Or evaluate lazily by timestamp |
