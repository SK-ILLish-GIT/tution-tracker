# 09 · Security Review (Phase 5)

## How it was done
1. **An independent, read-only review** of the whole API (`apps/api`: routes, guards, SQL migrations, billing and fee code) by a separate reviewer starting from scratch, with no knowledge of my own conclusions. It was asked to find real, exploitable problems and to re-check each one before reporting it.
2. **My own checks:** new tests for each issue (`apps/api/test/hardening.test.ts`, 37 tests), a production-mode start with real headers, a dependency vulnerability audit, and a manual walk through the signed-in screens.

**Headline:** no critical issue, and no way found for one teacher to reach another's data or for a student to act as a teacher. The review did find real hardening gaps, listed below, and all but a few accepted risks are fixed.

## Findings and what was done

| # | Severity | Finding | Status |
|---|---|---|---|
| 1 | **High** | The API trusted `X-Forwarded-For` from anyone, so the per-IP login limit could be walked around by sending a different address each time (including on the super-admin login and on argon2-heavy signup routes) | **Fixed.** The header is only believed when `TRUST_PROXY` is set (default off; or a hop count). Added a per-account lockout (20 wrong passwords per 15 min per account). Tested both ways |
| 2 | Medium-high (if reached production) | The placeholder `JWT_SECRET` in `.env.example` passes the 32-character check, so shipping it would let anyone forge a super-admin token | **Fixed.** The API refuses to start in production with a placeholder secret, a non-HTTPS web origin, or no mail transport. Tested |
| 3 | Medium | A teacher could lower a past month's platform bill: withdraw students with a backdated `leftOn`, or archive a batch before the monthly run (archiving erased its students from the whole month) | **Fixed.** `leftOn` must be between the join date and today. Batches record `archived_on`, and their students count up to that day |
| 4 | Medium | The check-in code guess limit counted a failure only after the database check, so hundreds of parallel guesses all passed the limit first | **Fixed.** Each attempt is counted before any database work (a burst of 1,000 allows 5), plus a per-class cap that correct check-ins give back. Still in memory |
| 5 | Low-medium | A deactivated student kept using their access token (up to 15 min); a closed workspace could still refresh sessions; a token's role was not rechecked | **Fixed.** Every signed-in request now checks that the user is active and still has the role in the token; refresh refuses a closed workspace |
| 6 | Low | Account enumeration ("email already registered", "workspace name taken"); open student signup has no quota | **Accepted.** Needed for a usable signup; both are rate limited. Revisit if abuse appears |
| 7 | Low | Races: accepting a payment while cancelling its invoice (and the same on platform invoices) could end with a payment on a cancelled invoice, or deadlock | **Fixed**, and my own race test found a second, related bug: the "amount already paid" was read before the lock was taken, so a waiting cancel still saw the old number. Locks are now taken first and in one order everywhere |
| 8 | Low | Impossible dates such as `2026-02-30` passed validation and caused a 500 | **Fixed.** One shared date check rejects them with a 400 |
| 9 | Low (hardening) | The application database role could update any column of its own `institute` row (approval, suspension) and insert any column on registration | **Fixed.** UPDATE removed; INSERT limited to the registration columns. Only the platform role changes approval and suspension |

## Other hardening added in this phase
- **Password reset by email:** single-use links that last an hour, stored only as a hash, newer link cancels older, one a minute per person, same answer whether or not the account exists, ends all existing sessions and lifts a sign-in lockout.
- **Breached-password check** (Pwned Passwords range API; only the first 5 characters of the hash leave the server). On by default in production; if the service is down the password is allowed.
- **Logs** no longer carry `Authorization` or cookie headers. **Request bodies** are capped at 100 KB.
- **Web security headers:** a strict content policy (own scripts, styles and calls only; nobody can frame the app), `nosniff`, referrer and permissions policies, and HSTS, all verified on a production build.
- **Readiness check** `/api/v1/health/ready` for monitors and load balancers.

## Dependency audit
Before: 32 known advisories (15 in code that ships). After:

| Where | Count | Notes |
|---|---|---|
| Production code | **1 high** | `zod` can use a lot of memory validating a huge array. No fix exists in zod 3 (needs the zod 4 migration). Our arrays are capped small and request bodies are limited to 100 KB, which bounds it. **Plan:** migrate to zod 4 |
| Production code | fixed | `fast-jwt` (the login-token library, several critical/high): upgraded `@fastify/jwt` 9 → 10, which pulls in the fixed `fast-jwt` 6.3. `postcss` inside Next.js (5 findings): forced to 8.5.32 by a version override; the build and pages were checked |
| Development tools only | 20 | The test runner (`vitest`/`vite`/`esbuild`/`tinypool`) and `minimatch`. They matter only when running those tools on untrusted input or exposing their dev servers; nothing from them ships. Fully fixing them needs Vitest 5 with a newer Vite, which did not work as a drop-in. **Plan:** revisit |

Re-run any time with `pnpm audit --prod`.

## Reviewed and found sound
Role and realm separation (every route has a guard; tenant tokens and the super-admin token cannot be swapped); tenant isolation (every tenant query runs under `withTenant`; the platform pool is reachable only from guarded `/platform` routes; row-level security forced on every tenant table); student-to-student separation (receipts, invoices, claims, notifications, attendance); no SQL built from user input; CSV formula escaping; money handling (payments and audit rows append-only, one pending request per invoice, serialised allocation); password hashing (argon2id) and refresh-token storage (hashed, rotated); error messages; cookie flags.

## Risks accepted for the pilot (and what would change them)
- **Counters in memory** (check-in guesses, sign-in lockout): reset on restart and each API instance counts alone. Fine for one instance; move to the database before running several.
- **Hourly jobs run inside the API:** one instance only, for the same reason.
- **Access tokens live 15 minutes** and the super-admin token **8 hours** without individual revocation (the signed-in user check above closes the main gap for teachers and students). No refresh-token reuse detection: it would sign people out of every tab when two tabs refresh at once.
- **Account lockout can be used to lock someone out for 15 minutes** (an attacker needs only their email). The owner can recover with a password reset, which lifts it. The per-IP limit slows this down.
- **No two-step login** for the super-admin (decided earlier: strong passwords only). The super-admin login is limited per IP only; consider a hardware key or a VPN-only route before many teachers rely on it.
- **Email delivery is untested against a real mail server.** Only the log transport and an unreachable server were exercised. Try it with your real SMTP account before the pilot.
- **No malware, CAPTCHA or abuse tooling** on open student signup.
