# 08 · Platform Billing (institutes pay you)

Institutes are billed in **INR**, monthly, **in arrears**, by **slab of active student count**. Slab boundaries and prices are stored as data (not code), so you can change them without a deploy.

> **Clarified:** each billed institute is a single private teacher. At your scale (10k students, 50 teachers) the average teacher has ~200 students, which falls in the Solo Pro plan (₹749). The `institute_subscription` and billing logic are unchanged; "institute admin" below means the teacher.

## Plans (launch prices)
Each plan is a set of `billing_slab` rows: a plan has a teacher limit and options by student count. A tuition chooses one option, or is billed the cheapest one that fits.

| Plan | Option | Teachers | Active students | Monthly price (INR) |
|---|---|---|---|---|
| Solo | Basic | 1 | 1 – 50 | ₹549 |
| Solo | Pro | 1 | 51+ | ₹749 |
| Team | Basic | up to 3 | 1 – 50 | ₹799 |
| Team | Pro | up to 3 | 51+ | ₹1,199 |
| Custom | — | 4+ | any | ₹1,999+ (quoted per institute) |

Boundaries and launch prices are decided. They live in the `billing_slab` table (migration `016_simplified_plans.sql`) and can be changed in the super-admin console. Custom has no list price; the super-admin sets a custom price override per institute, starting at ₹1,999.

> **As built (Phase 4b):** "active student" is measured as the **peak number of distinct students with an active enrollment on any single day** of the month (not the number who were ever enrolled), which is the "peak count" of rule 3. A student in two batches counts once, and students left in an archived batch stop counting. If you would rather bill everyone who was enrolled at any point in the month, only `peakActiveStudents` in `apps/api/src/billing.ts` changes. Paying or cancelling the overdue invoice lifts an automatic read-only suspension; a manual one stays until the super-admin reactivates. Endpoints: `GET/PUT /platform/slabs`, `GET /platform/invoices`, `GET /platform/billing/summary`, `POST /platform/invoices/:id/payments|void`, `PATCH /platform/institutes/:id/subscription`, `POST /platform/billing/run`, and `GET /institute/billing` for the teacher.

## Rules
1. **Flat slab pricing:** an institute pays the price of the slab its count falls in, not per-student tiers.
2. **Active student** = a student with at least one active enrollment at any point in the billing month.
3. **Measurement:** the billing job records the **peak** active count during the month and snapshots it on the platform invoice, so the number is auditable.
4. **In arrears:** on the 1st, the job bills the month that just ended using its actual peak count. Invoice due date is configurable (default 7 days after issue).
5. **No trial, no free tier, but the partial signup month is waived:** billing starts with the first full calendar month after the institute signs up.
6. **No hard limits:** crossing a boundary mid-month just moves the next invoice to the higher slab.
7. **Platform payments** are recorded manually by the super-admin in MVP; a gateway comes later.
8. **Custom price override** per institute is supported (for negotiated deals).
9. **Suspension = read-only:** a suspended institute's users can log in and view data, but cannot mark attendance, enroll, record/approve payments, or post notices. A banner explains why. Institute admins can still see their billing page. Super-admin can reactivate after payment.

## Data (see 03-data-model.md)
- `billing_slab (id, min_students, max_students nullable, monthly_price, currency='INR', active_from, active_to)`
- `institute_subscription (institute_id, status, custom_price_override nullable, started_at)`
- `platform_invoice (id, institute_id, period, active_student_count, slab_id, amount, status, due_date, created_at)`
- `platform_payment (id, platform_invoice_id, amount, method, reference, received_on)`

Platform billing tables are accessible only to the super-admin role, except that an institute admin can **read their own institute's** subscription and invoices.

## Super-admin console (MVP)
- List institutes with status, student/teacher counts, current slab
- Create/edit slabs and prices
- View platform invoices, record payments
- Suspend (read-only) / reactivate an institute
- Set a custom price override per institute
- Basic usage view: students, batches, attendance rows

## Institute admin billing page (MVP)
Current month's active count so far, the slab it maps to, estimated charge, and past invoices with status.

## Historical integrity
Each platform invoice stores its `slab_id`, count and amount, so editing slabs later never rewrites past bills.
