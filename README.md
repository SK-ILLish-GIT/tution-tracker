# Tuitioni

Attendance and monthly-fee tracking for **private tuition teachers**. One teacher is one workspace (tenant) with many batches; students sign up through the teacher's link. The platform owner approves teachers and bills them by student-count slab.

Planning docs live in [docs/](docs/README.md). This repo has finished **Phases 0–4b** (foundations, batches and enrollment, attendance, fees, notices and notifications, platform billing) and the **hardening** part of Phase 5 of [the roadmap](docs/06-roadmap.md). The pilot with 1–3 teachers is next ([docs/12-pilot-plan.md](docs/12-pilot-plan.md)).

## Layout

| Path                                  | What                                                        |
| ------------------------------------- | ----------------------------------------------------------- |
| `apps/api`                            | Fastify + TypeScript API, SQL migrations, integration tests |
| `apps/web`                            | Next.js (App Router) responsive web app                     |
| `docker-compose.yml`, `docker/initdb` | Dev Postgres 16 and its database roles                      |

## What works today

- Teacher registration (workspace stays `pending` until the super-admin approves it)
- Email + password login, rotating refresh tokens in an httpOnly cookie, logout
- Student self-signup on the teacher's page (`/<workspace>`), after approval
- Super-admin login, approve/reject/suspend/reactivate, per-teacher usage list
- Suspended or closed workspaces are read-only
- Full database schema (batches, sessions, attendance, fees, billing slabs) with **row-level security** per tenant
- App shell on shadcn/ui: sidebar or bottom bar, notification bell, profile menu with theme (light, dark, device). Teacher screens live under `/<workspace>/teacher`, student screens under `/<workspace>/student`

**Phase 1 (batches and enrollment):**

- Batches with a weekly schedule, location, monthly fee and optional admission fee; edit, archive
- Sessions are generated for the next 30 days in the teacher's timezone (hourly job plus whenever a batch changes); schedule clashes are warnings only
- Holidays for all batches or one batch cancel matching sessions; removing one restores them
- Student directory (search, pagination, deactivate/reactivate) and enrollment with a custom fee or a fixed discount
- Withdraw and transfer between batches (credit moves with the student, fee terms do not)
- Students see their own batches and next class; they cannot see other batches or the directory
- Money is stored and sent as integer paise; the UI converts to and from rupees

**Phase 2 (attendance):**

- The teacher starts a check-in and the app shows a 6-digit code; students enter it on their home screen and appear on the teacher's live list (it refreshes every 3 seconds)
- The teacher approves the whole list in one tap (everyone else enrolled becomes Absent), or marks students by swiping a row or with P / A buttons; "Mark all present" is there too
- The teacher closes check-in manually; wrong codes are limited to 5 per student per class
- Marking opens 1 hour before a class starts and stays editable for 7 days after it ends; every change is in the audit log
- Cancel a single class (with a reason, only if nothing was recorded) and add extra classes
- Students see today's classes, their attendance % per batch and recent classes; the teacher sees per-student % per batch with low-attendance flags, today's classes, and past classes not yet marked
- Cancelled classes and unapproved check-ins never count towards a percentage

**Phase 3 (fees):**

- This month's invoice is issued when a student is enrolled (full month, even if they join mid-month), and every month by the hourly job; an optional one-time admission invoice is issued once per student per batch. Invoice amounts are a snapshot, so later fee changes only affect future invoices
- A student sends an "I paid" request (amount, method, date, reference); the teacher sees it in an approval queue and accepts (optionally correcting the amount actually received) or rejects with a reason the student can read. One pending request per invoice; the student can withdraw it
- The teacher can also record a payment received in person, and cancel an invoice that has no payments
- Partial payments leave the invoice "Part paid". Paying more than an invoice first covers the student's other unpaid invoices, then is kept as credit and spent automatically on future invoices
- The due date is the 5th of the month, or the day of issue when that has passed, so a mid-month joiner is not late on day one
- Every payment gets a random receipt number (for example `RC-C8HZ-26R3`) and a printable receipt page; students see only their own
- Teacher screens: totals, approval queue, invoice list with filters, overdue students, money collected by batch or payment method. Student screen: what they owe, request status, rejection reasons, receipts
- A transferred student keeps paying the old batch for the current month and is billed in the new batch from next month (no second admission fee)

**Phase 4 (notices, notifications, reports):**

- One-way notices from the teacher to one batch or everyone; students see them on their home and Notices page
- A bell in the header with an unread count. Students are told about: a new invoice, fee reminders, a payment confirmed or not accepted, being added to a batch, cancelled classes (including holidays) and new notices. The teacher is told about new payment requests and new student signups. Clicking one opens the right screen
- Fee reminders go out 3 days before the due date and on it (an hourly job, once per invoice and moment), and the teacher can send a "Remind" for any unpaid invoice, once a day per invoice
- Teacher home also lists students below the attendance threshold; each batch has a monthly attendance register (students by date)
- CSV downloads for the monthly register, invoices (with the current filters), overdue fees and collections. Names and references are escaped so a spreadsheet cannot run them as formulas

**Phase 4b (platform billing):**

- On the 1st, an hourly job bills each approved teacher for the month that just ended, at the price of the slab their **peak number of students enrolled at once** falls in (a student in two batches counts once; students left in an archived batch don't count). The month a teacher signs up in is free. A teacher with no students that month gets no invoice
- Slabs (1–50, 51–100, …) are edited in the console; the set is checked for gaps and overlaps, and the replaced slabs are kept so old invoices still show the slab they were billed under. A slab with no price is a custom quote: those teachers are flagged "Needs a price" and are billed once you set one. Any teacher can also have a negotiated price
- The super-admin records payments (part payments allowed, no overpaying) and can cancel an invoice that has no payments. Due date is 7 days after issue
- An invoice more than 30 days past due makes the teacher's workspace read-only (reads still work, with a banner and a notification). Paying or cancelling it lifts that automatically; a suspension you made by hand is only lifted by you
- Teachers see their slab, this month's count and estimated charge, and every invoice on a Billing page; the super-admin console shows what is owed, overdue and received, and has a "Run billing now" button

**Phase 5 (hardening):**

- An independent security review found no cross-tenant or student-to-teacher break and a handful of real hardening gaps, now fixed and tested (proxy-header spoofing, per-account sign-in lockout, check-in guess race, deactivated users, billing manipulation, payment/cancel race, impossible dates, database grants). Details and accepted risks: [docs/09-security-review.md](docs/09-security-review.md)
- Password reset by email (one-hour, single-use links), a breached-password check, production start-up checks that refuse placeholder secrets, strict browser security headers, and a `/api/v1/health/ready` check
- Load test at launch scale (50 teachers, 10,000 students, 585,000 attendance marks): every screen well under a second, nothing failed. `pnpm --filter @attendance/api load:seed` and `load:run`; results in [docs/10-performance.md](docs/10-performance.md)
- Accessibility pass: colour contrast checked in light and dark, visible borders on inputs, a skip link, link target sizes, no sideways scrolling at 360 px
- Backups: `ops/backup.sh` and `ops/restore-drill.sh` (restores into a scratch database, compares every table, checks tenant isolation still holds). Guide: [docs/11-operations.md](docs/11-operations.md). First-pilot checklist: [docs/12-pilot-plan.md](docs/12-pilot-plan.md)

Not built yet: the pilot itself, a help page and contact form for teachers, email or WhatsApp delivery beyond password reset, online payment, and error tracking. Real email delivery and a deployment on real hosting have not been tried.

## Run it locally

Requirements: Node 22+, pnpm 9, Postgres 14+ (or Docker).

```bash
pnpm install
```

**1. Database.** With Docker:

```bash
pnpm db:up
```

Without Docker, create the roles and databases yourself, using the statements in [docker/initdb/01-roles.sql](docker/initdb/01-roles.sql) plus `CREATE DATABASE attendance;`.

**2. Configure.** Copy [.env.example](.env.example) to `apps/api/.env` and adjust the database URLs (the example targets the Docker database on port 5433).

**3. Migrate and create the super-admin.**

```bash
pnpm db:migrate
SEED_ADMIN_EMAIL=you@example.com SEED_ADMIN_PASSWORD='choose-a-long-password' pnpm db:seed
```

**4. Run.**

```bash
pnpm dev
```

Web on http://localhost:3000, API on http://localhost:4000. The web app proxies `/api/*` to the API, so there is no CORS setup.

- Teachers register at `/register`, super-admin signs in at `/platform/login`.
- After approval, students sign up at `/<workspace-name>`.

**Local demo:** After migrations, run `pnpm --filter @attendance/api demo:seed`. This creates an approved `flow-test` workspace with teachers, students, batches, attendance and fees. Running it again skips the existing demo. Sign in at `/login` with `admin@flowtest.test` or `meena.iyer@flowtest.example.com` (Institute), or `aarav.sharma@flowtest.example.com` (Student). The script prints the shared demo password.

## Railway deployment

Follow the [Railway and Supabase release guide](docs/11-operations.md#railway-and-supabase). The [API](ops/railway/api.env.example) and [web](ops/railway/web.env.example) templates contain no hosted credentials. Fill in secrets only on the appropriate service, never in Git.

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test        # API integration tests; needs the test database (see below)
```

Tests rebuild the local `attendance_test` database from the migrations on every run. They connect with the same non-superuser roles the app uses, so the cross-tenant isolation tests exercise real row-level security. Override local connections with `TEST_ADMIN_DATABASE_URL`, `TEST_DATABASE_URL`, `TEST_PLATFORM_DATABASE_URL` (loopback host, database `attendance_test`, no query parameters).

### Playwright browser tests

Start local Postgres (`pnpm db:up` or the equivalent local roles from `docker/initdb/01-roles.sql`), then run:

```bash
pnpm exec playwright install chromium --only-shell  # once per Playwright version
pnpm test:e2e
```

Alternatively, use an installed Chrome with `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e`. The suite starts its own web and API servers on loopback ports 3100 and 4100. It uses the local Docker development credentials on port 5433 (override with `E2E_PGPORT`) to create, migrate and drop a unique `attendance_e2e_*` database. The regular dev server and demo data are not used. Failed tests retain traces in `test-results/`.

The journeys cover student signup and approval, batch assignment, scheduling and marking attendance, and payment approval through receipt. The browser runs in Los Angeles, the servers in UTC, and the test tuition in Kathmandu.

### Timezone conventions

Use the session's `institute.timezone` (default `Asia/Kolkata`) for tuition dates and times. Store instants as `timestamptz` and return ISO timestamps. Keep calendar dates such as due dates as `YYYY-MM-DD` without converting them to device time. Extra classes accept a local `date` and `startTime` (`HH:mm`) or an explicit `startsAt` timestamp with an offset. Nonexistent local times during a daylight-saving jump are rejected for extra classes. Platform-wide reporting uses `Asia/Kolkata`.

## Tenant isolation, in one paragraph

Every tenant table has `institute_id` and a row-level-security policy tied to the `app.institute_id` setting. API code can only reach the database through `withTenant()`, which sets that value from the **verified token** inside a transaction. The app database role cannot bypass RLS; only the separate `attendance_platform` role (used by super-admin routes) can.

## Known gaps in Phase 0

- Password reset uses Resend or SMTP. Email verification is not implemented.
- Breached-password checks default to on in production.
- The `docker compose` path was written but not run on the author's machine (Docker required a company sign-in); the tests and app were run against a local Postgres 14 instead.
- Super-admin routes have no refresh token (8-hour access token held in `sessionStorage`).
