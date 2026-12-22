# Tuitioni · Production readiness checklist

**Goal:** Start with one institute and 100–200 students. Expand to five institutes and about 1,000 students only after the pilot meets the criteria below.

**Start with the first unchecked item.** Work through the numbered items in order. Each checkbox describes one outcome and how to verify it. If a feature already exists, verify it rather than rebuilding it. Tick the box only when the check passes. Keep a short [progress log](#progress-log) with the change and evidence. Use the IDs to pick up work later, e.g. “Let’s do R03”.

- **Before inviting real students:** [Reliability](#1-account-and-data-reliability) → [privacy](#2-privacy-and-institute-agreements) → [staging and releases](#3-staging-and-releases) → [recovery](#4-backups-monitoring-and-recovery) → [rehearsal](#5-launch-rehearsal).
- **Before expanding:** [Pilot and rollout](#6-pilot-and-rollout).
- **After launch:** [Optional improvements](#7-optional-improvements).

Use two environments: local and hosted production. In this checklist, “staging” means a production-mode rehearsal on local ports with synthetic data and a disposable database, not a third hosted environment. Never run the test suite, demo seed, load-test reset or restore drill against a live customer database. Keep passwords, reset links, personal data and unredacted screenshots out of this document.

## 1. Account and data reliability

- [x] **R01 — Prevent false sign-outs.** [API refresh](../apps/api/src/routes/auth.ts) has an independent per-IP limit. The [web client](../apps/web/src/lib/auth.tsx) retries temporary failures and offers manual recovery. **Verify:** users sharing Wi-Fi can reload without losing their sessions; a 429, network interruption or 5xx does not masquerade as an invalid login. An expired or revoked session still requires sign-in. See `AUTH07`.
- [x] **R02 — Report attendance saves truthfully.** [ClassScreen](../apps/web/src/features/teacher/classes/ClassScreen.tsx) shows “Attendance saved” only after the server confirms approval. **Verify:** interrupt approval in a test class. No success message appears on failure; retry succeeds once. Reload both teacher and student views and compare marks.
- [ ] **R03 — Protect attendance history.** Check manual marking, self check-in, expiry, cancellation, late edits and transfers. **Verify:** an expired class cannot accept a live check-in; a repeated submit does not duplicate a mark. A student is counted only on eligible class dates. Run `ATT01–ATT11`.
- [ ] **R04 — Prevent double payments.** Exercise double-taps, a lost response followed by retry, and two staff reviewing the same claim. **Verify:** one intended payment produces one allocation per affected invoice, no duplicate receipt or credit, and matching student and staff balances.
- [ ] **R05 — Reconcile invoices and credits.** Test admission, monthly fees, partial payment, advance credit, discounts, cancellations, transfers, withdrawal and re-enrollment. **Verify:** the same monthly job can run twice without duplicate bills or credit deductions. Compare Home, Fees, receipts, reports and CSV totals. Run `FEE01–FEE16`.
- [ ] **R06 — Check dates at boundaries.** Test a device outside the tuition timezone, midnight, month-end, year-end and a daylight-saving transition. **Verify:** class dates, due dates and reports agree across roles. Platform analytics use IST and include both selected dates. Run `UX06` and `PLAT13`.
- [ ] **R07 — Verify role and institute boundaries.** Create two test institutes, two teachers with different batches and a student in both institutes. **Verify:** searches, recent items, profiles, notices, exports and receipts never show unrelated records. Unassigned students remain name-only where required. Only the designated fee handler can act on claims. Run `AUTH11`, `BAT08`, `FEE01` and `UX08`.
- [ ] **R08 — Deliver real password resets.** Configure a verified Resend sender and a test mailbox, including SPF/DKIM and a DMARC policy. **Verify:** a test message arrives, its HTTPS link opens the right site, the new password works, and expired or reused links fail. Confirm delivery errors are reported without logging reset links. Run `AUTH05–AUTH06`.
- [ ] **R09 — Verify email ownership.** Define when unverified accounts can join or invite others. Add verification, resend and expiry handling. **Verify:** a test user can complete verification and recover from an expired link without creating a second account.
- [ ] **R10 — Provide password changes and sign-out.** **Verify:** a signed-in user can change their password after confirming their identity; the old password and revoked sessions no longer work. Check sign-out and browser Back on a shared device.
- [ ] **R11 — Protect the platform console.** Require MFA for super-admins, define account recovery and avoid shared operator credentials. **Verify:** sign-in needs the second factor, recovery is tested, and privileged changes identify the operator in Activity.

## 2. Privacy and institute agreements

- [ ] **R12 — Publish readable policies.** The [registration form](../apps/web/src/app/register/page.tsx) mentions terms and privacy. Link to the actual documents before acceptance and record the accepted version and date. **Verify:** a signed-out user can read both on a phone.
- [ ] **R13 — Review student and guardian data.** List data collected, purpose, access, service providers, storage location and retention period. Have a qualified adviser confirm applicable Indian DPDP obligations, including children’s data and parental consent where required. **Verify:** the approved process works in student signup and institute onboarding.
- [ ] **R14 — Handle corrections, exports and deletion.** Define identity checks, who responds and which financial records must be retained. **Verify:** rehearse a student request and an institute leaving the service without damaging another membership or exposing another institute’s data.
- [ ] **R15 — Agree on commercial terms.** Confirm pricing, student/teacher limits, trial dates, fee ownership, support channel, cancellation, refunds, invoices and tax treatment. **Verify:** each pilot institute has a named contact and written terms matching the app. Keep student fee receipts separate from platform subscription bills.

## 3. Staging and releases

**Starting point:** one always-on Node.js 22 app host (2 vCPU, 4 GB RAM as a starting estimate), Next.js, one Fastify API process and managed PostgreSQL in a nearby region. Use one HTTPS origin for the browser. The [hourly jobs](../apps/api/src/jobs.ts) and rate-limit counters assume one API instance. Avoid scale-to-zero and multiple API replicas until scheduling and counters are coordinated.

- [ ] **R16 — Make CI pass.** The 21 Dec 2026 local review found 86 files failing `pnpm format:check`. Recheck the current branch and isolate formatting changes from functional fixes. **Verify:** formatting, lint, type checks and API integration tests pass on a clean checkout.
- [ ] **R17 — Complete the release checks.** Add the API build and Playwright journeys to [CI](../.github/workflows/ci.yml) alongside the existing web build. Use the CI PostgreSQL port for `E2E_PGPORT` and install the browser in CI. **Verify:** both builds and all journeys pass without any connection to customer data.
- [ ] **R18 — Prepare deployable builds.** [Docker Compose](../docker-compose.yml) currently starts only a development database. Package the web and API separately using Dockerfiles or equivalent managed build definitions. Include migrations and pin the runtime and lockfile. **Verify:** both services start from clean builds without `pnpm dev`.
- [ ] **R19 — Isolate environments.** Separate local and production databases, domains, secrets, email destinations and backups. Generate fresh database credentials and JWT secret, and provision a dedicated platform account. **Verify:** no demo users, development passwords or test database URLs are present in the release configuration.
- [ ] **R20 — Validate PostgreSQL roles.** Confirm the provider supports the required privileges before buying a plan. Keep the owner separate from `attendance_app` (row-level security enforced) and `attendance_platform` (privileged cross-institute work). **Verify:** migrations and isolation tests pass on a staging database using the intended roles; the running app has no owner credentials.
- [ ] **R21 — Configure HTTPS and networking.** Set up DNS, certificate renewal, private API/database access and the correct trusted proxy count. Check `NODE_ENV`, `WEB_ORIGIN`, build/runtime `API_ORIGIN`, mail and secret settings against [API configuration](../apps/api/src/config.ts). **Verify:** secure cookies, reset links, client IP handling and `/api/v1/health/ready` work through the staging domain.
- [ ] **R22 — Rehearse release and rollback.** Use reviewed, versioned builds, a migration step, manual release approval and automatic restart on failure. Migrations are forward-only. **Verify:** update staging, run the smoke test, then restore the previous compatible app build without losing new records. Document who makes the rollback decision.

## 4. Backups, monitoring and recovery

**Proposed targets:** lose no more than 15 minutes of writes and restore service within 2 hours. These are targets to measure, not guarantees. A daily dump alone cannot meet the first target.

- [ ] **R23 — Automate backups.** Enable point-in-time recovery, daily snapshots and encrypted off-host copies. Set retention and restrict access. **Verify:** a scheduled backup completes, can be located and decrypted by an authorised operator, and a failed backup raises an alert. Review [backup.sh](../ops/backup.sh).
- [ ] **R24 — Prove recovery.** Update [restore-drill.sh](../ops/restore-drill.sh) to verify newer tables including `person`, `person_refresh_token`, `person_reset`, `join_request` and `staff_invite`. **Verify:** restore a staging snapshot into a disposable database, compare against the snapshot’s expected contents, check tenant isolation, and open a known attendance record and receipt. Record recovery time and the latest restored write.
- [ ] **R25 — Monitor availability and capacity.** Configure external uptime checks, application error reporting and alerts for CPU, RAM, disk, database connections, slow queries and unusual 429/5xx rates. **Verify:** a simulated staging outage alerts the named responder, followed by a recovery notification.
- [ ] **R26 — Monitor business operations.** Track attendance saves, payment failures, email delivery, session generation, invoices, credits, platform billing and reminders. Record the last successful run even when a job has nothing to process. **Verify:** a failed or missed job alerts someone and can be retried safely.
- [ ] **R27 — Prepare incident handling.** Document who can pause writes, reconcile affected records, notify institutes and approve recovery. Redact personal data, credentials, codes and reset links from logs. **Verify:** rehearse an incorrect payment and a data exposure scenario with synthetic records. Do not restore the whole database to fix one invoice.

## 5. Launch rehearsal

- [ ] **R28 — Repair the load-test data.** Update [seed-load.ts](../apps/api/scripts/seed-load.ts) for current migrations, including student `person_id`. The [load runner](../apps/api/scripts/load-test.ts) overrides the authentication limit. **Verify:** fresh isolated seeding succeeds and a separate shared-Wi-Fi scenario uses realistic rate limits. Treat [old benchmark results](10-performance.md) as historical only.
- [ ] **R29 — Rehearse peak traffic.** Use five test institutes, 1,000 students, one year of history and a monthly invoice run. Exercise 300 check-ins in one minute, 20 teachers marking concurrently, 100 sign-ins behind one network and concurrent payment approvals. **Verify:** record errors and p95 response times, check database load and reconcile writes. No lost or duplicate marks, invoices or payments.
- [ ] **R30 — Test real devices and poor connectivity.** Run the [UI smoke test](18-ui-test-checklist.md#cross-role-smoke-test) on Android Chrome, iPhone Safari and desktop. Repeat the full role-specific checklist on the release candidate. **Verify:** check-in, payment, receipt, sharing, keyboard, mobile navigation and offline recovery work; record failures and retest fixes.
- [ ] **R31 — Prepare student onboarding.** Test the existing invite, join-code, approval, bulk assignment and Undo paths. If institutes need CSV import, add a preview, duplicate detection and row-level errors before using it. **Verify:** reconcile a sample roster against batch counts and first invoices; no unintended charges.
- [ ] **R32 — Reconcile subscription billing.** Verify plan capacity for each institute, trial end, prices, partial payments, overdue handling, suspension and reactivation. **Verify:** run `PLAN01–PLAN04` and `PLAT08–PLAT13` in isolation; previously issued bills retain their amounts.
- [ ] **R33 — Sign off the pilot.** Confirm R01–R32, capture the tested build, latest restore results, support contact and fallback attendance/payment process. **Verify:** a named release owner and the pilot institute agree to proceed. Do not invite students if a critical check is blocked.

## 6. Pilot and rollout

- [ ] **R34 — Start with one institute.** Onboard 100–200 students in batches. Observe the first class and run the old register alongside Tuitioni. **Verify:** the teacher can take attendance unaided, roster counts match and each student sees the correct result.
- [ ] **R35 — Reconcile daily for two weeks.** Compare attendance, balances, receipts and claims against the institute’s records. Check backups, alerts and support requests. **Verify:** no unexplained differences or unresolved critical failures. Rehearse month-end in staging if it falls outside the pilot.
- [ ] **R36 — Expand one institute at a time.** Repeat onboarding and reconciliation for institutes two through five. **Verify:** existing institutes remain unaffected, capacity and cost stay within budget, and each new institute confirms its opening balances.
- [ ] **R37 — Schedule ongoing checks.** Assign owners for daily alerts/backups, monthly billing reconciliation and dependency updates, and restore drills after schema changes and at least quarterly. **Verify:** each check has an owner, next date and evidence location.

**Stop expansion immediately** for cross-institute exposure, lost marks, incorrect or duplicated payments, missed invoices, persistent sign-in failures or an unverified recovery path. Preserve evidence, use the agreed fallback, resolve the cause and repeat the failed checks before resuming.

## 7. Optional improvements

These can wait unless a pilot depends on them. Move any issue affecting money, access or privacy into the earlier checklist.

- [ ] **R38 — Institute admin:** add a first-day setup checklist and a clear correction history for attendance and payments.
- [ ] **R39 — Teacher:** simplify historical attendance and hide action prompts for payments the teacher cannot approve.
- [ ] **R40 — Student:** improve upcoming class visibility, payment status and receipt access; evaluate an installable mobile web app.
- [ ] **R41 — Platform:** add an operator view for job health, renewal reminders and support tickets; keep the existing Activity history.
- [ ] **R42 — Online payments:** decide whether a gateway is needed. The current flow records and confirms payments; it does not move money.

## Budget checkpoint

Monthly planning estimates, not vendor quotes: app host ₹800–1,500; managed PostgreSQL ₹1,200–2,500; domain ₹100; email ₹0–500; monitoring ₹0–500; backup storage ₹100–300. **Total: ₹2,200–5,400/month**, before separate staging costs, support, taxes or additional redundancy.

Five institutes at ₹1,199/month each would bring in **₹5,995/month** after trials, assuming each fits Team Pro (51+ students, up to three teachers). At the high end, infrastructure (₹5,400) leaves ₹595 of that revenue. Confirm actual institute sizes, recovery features and vendor pricing before committing to a hosting plan.

## Progress log

**R02 · 2026-12-23 · Verified locally.** [Playwright](../e2e/journeys.spec.ts) simulates a failed approval, checks the error without a success message, retries, then compares teacher and student marks.

**R01 · 2026-12-21 · Verified locally.** [API tests](../apps/api/test/hardening.test.ts) restored 100 student sessions from one simulated IP, preserved the 10/minute login limit and checked expiry. [Browser tests](../e2e/journeys.spec.ts) covered interrupted refresh, 429 with Retry-After, 5xx, manual retry, logout, a second tab and CSV download. Recheck behind the staging proxy in R21 and R29.

Copy this line for each item. Record a blocked item with its next action rather than checking it off.

`R__ · Owner: ___ · Date: ___ · Status: ___ · Build/PR: ___ · Evidence: ___ · Next action: ___`

Related references: [Operations](11-operations.md) · [Pilot plan](12-pilot-plan.md) · [UI test checklist](18-ui-test-checklist.md) · [Security review](09-security-review.md).
