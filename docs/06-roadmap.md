# 06 · Roadmap

Phases are ordered so each ends with something usable. Estimates assume one full-time developer; treat as rough sizing, not commitments.

## Phase 0 · Foundations (~1–2 weeks) — **built, see /README.md**
Status: repo, CI, schema + RLS, teacher registration/approval, login with rotating refresh tokens, student signup, super-admin approvals and suspend, read-only enforcement, app shell and 23 integration tests are done. Still open from this phase: password reset and email verification (needs an email provider) and the breached-password check.

- Repo, CI, lint/format, environments, docker-compose
- DB schema v1 + migrations, RLS policies, seed slabs (see 08-platform-billing.md)
- App name kept in one config constant (working name)
- Auth (register institute, login, invite, student signup), role guards
- App shell, responsive layout, design basics
- **Exit:** can log in as admin/teacher/student into isolated tenants; cross-tenant tests pass.

## Phase 1 · Batches & enrollment (~1–2 weeks) — **built, see /README.md**
Status: batch create/edit/archive, weekly schedules, rolling 30-day session generation (hourly job plus on every change), institute-wide and per-batch holidays, student directory with search, enroll / fee terms / withdraw / transfer, schedule-clash warnings, and the teacher and student screens are done, with 58 integration tests. Deferred to Phase 2: cancelling a single session and adding an extra session.

- Student directory and search (no teacher invites: 1 institute = 1 teacher)
- Batch CRUD, weekly schedule, session generation job
- Enroll/withdraw/transfer, fee override
- **Exit:** a teacher creates a batch and enrolls students.

## Phase 2 · Attendance (~2 weeks) — **built, see /README.md**
Status: 6-digit code check-in with a live list, approve-all (rest become Absent), manual marking with swipe or P/A buttons, cancel and extra classes, student and batch attendance percentages with low-attendance flags, "Today" views for both roles, and 78 integration tests are done. Notes: the 7-day edit window is enforced for the teacher too (no separate admin exists to override it), and failed-code attempts are limited in memory (single API instance).
- Mark attendance (bulk), edit window, audit
- Check-in window with code/QR, teacher confirmation
- Student and batch attendance views, % calculations
- **Exit:** daily class attendance works end to end.

## Phase 3 · Fees (~2–3 weeks) — **built, see /README.md**
Status: monthly and admission invoices, "I paid" requests, teacher approve (with corrected amount) / reject, direct payment recording, partial and advance payments with credit, voiding, random-ID receipts (printable), overdue flags, defaulters list, collection report and the teacher and student fee screens are done, with 104 integration tests. Deferred to Phase 4: fee reminders and the notification bell (FEE-15), CSV export.
- Invoice generation job
- Student claims, teacher approval queue, direct payment recording
- Status engine, dues views, admin fee summary
- **Exit:** a full month of fees tracked, approvals working.

## Phase 4 · Notices, notifications, dashboards (~1–2 weeks) — **built, see /README.md**
Status: one-way notices (to a batch or everyone), in-app notifications with a bell, fee reminders (3 days before, on the due date, and a manual "Remind"), low-attendance alerts, the monthly attendance register, and CSV exports (register, invoices, overdue fees, collections) are done, with 122 integration tests. The MVP feature list is now complete; Phase 4b (super-admin billing) and Phase 5 (hardening and pilot) remain.
- Notices, in-app notifications
- Admin and teacher dashboards, low-attendance list
- CSV export
- **Exit:** MVP feature-complete.

## Phase 4b · Super-admin & platform billing (~1–2 weeks) — **built, see /README.md**
Status: slab editor, monthly invoices in arrears from the peak student count, per-teacher custom prices, manual platform payments (part payments allowed), voiding, the automatic read-only rule 30 days after an unpaid invoice's due date (lifted by payment or voiding), a "run billing now" button, the super-admin billing console and the teacher's billing page are done, with 148 integration tests. Online payment of platform invoices stays a later item.
- Super-admin auth and console, suspend/reactivate
- Slab management, monthly platform invoice job, manual platform payments
- Suspended-tenant handling at login
- **Exit:** you can onboard institutes and bill them by slab.

## Phase 5 · Hardening & pilot (~2 weeks) — **hardening built; the pilot itself is next, see docs/12-pilot-plan.md**
Status: independent security review and fixes ([09](09-security-review.md)), load test at 10,000 students ([10](10-performance.md)), password reset by email, breached-password check, production configuration guards and security headers, accessibility pass, backup script and a passed restore drill, operations guide ([11](11-operations.md)) and pilot plan ([12](12-pilot-plan.md)). Open before inviting teachers: try real email delivery, deploy once on the real host, re-run the load test there, and give pilot teachers a way to ask for help (the help page and contact form were never built).
- Performance test with ~10k students seeded data
- Security review, accessibility pass, backup/restore drill
- Pilot with **1–3 teachers you know**, hands-on; fix feedback before onboarding the rest toward 50
- **Exit:** production launch.

## Phase 6 · Design system and redesign (in progress; see [13-design-guide.md](13-design-guide.md))
Status: **6a done; the teacher app now follows [14-teacher-app-map.md](14-teacher-app-map.md)** (Home, Classes, Batches, Fees, More; student profile; settings; timetable). Student-side screens, the class marking screen and removal of the old CSS Modules remain. 6a: — Tailwind 3 + shadcn/ui, blue soft theme with Inter, light/dark through next-themes, teacher and student shells (sidebar on computers, bottom bar with More on phones, profile menu, notification popover or sheet), role URLs `/<workspace>/teacher` and `/<workspace>/student`, and a redirect from the old `/<workspace>/app/...` links. Screens are unchanged inside the shell. Not yet: Attendance tab and Fees badge (6b), `features/` folders, removal of the old CSS Modules (6e).

Rebuild the screens on shadcn/ui, phone-first, screen by screen with the app working throughout: **6a** shell and theme · **6b** teacher daily loop · **6c** student · **6d** fees, batches, students, search, timetable, charts · **6e** notices, billing, super-admin, remove old styles. Small new API endpoints: timetable, attendance trend, collection by month, student profile.

## Post-MVP backlog (priority order, revisit with pilot feedback)
1. Email notifications (invoice due, claim decisions)
2. Receipts as PDF, Excel/PDF exports
3. Homework/assignments, tests and marks
4. Leave requests
5. Parent accounts
6. Online payment gateway (student fees and platform invoices)
7. WhatsApp/SMS
8. Native mobile / PWA offline attendance
9. Teacher payouts, timetable/room management
10. Multi-institute students (one login, many institutes)

## Risks
| Risk | Mitigation |
|---|---|
| Tenant data leak | RLS + token-bound tenant + automated cross-tenant tests |
| Fraudulent/mistaken payment claims | Teacher approval, reference + date required, audit trail |
| Fee rules grow complex (pro-rata, partial) | Keep status logic in one tested module |
| Teachers skip marking attendance | Dashboard shows unmarked past sessions; reminder notifications |
| Scope creep | MVP list is frozen in 01-product-vision.md |
