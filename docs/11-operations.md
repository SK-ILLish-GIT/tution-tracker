# 11 · Running It (Operations Guide)

What you need to put Tuitioni on a real server, keep it healthy, and recover it.

## What runs
| Piece | What | Notes |
|---|---|---|
| **API** | Node 22+ (`node dist/server.js`) | **Run exactly one instance.** The hourly jobs and the sign-in and check-in counters live inside it (see "Limits") |
| **Web** | Next.js (`next start`) | Serves the pages and forwards `/api/*` to the API, so the browser only ever talks to one address |
| **Database** | PostgreSQL 14 or newer | Everything was tested on 14. A managed Postgres in the India (Mumbai) region is the plan |
| **TLS / proxy** | A reverse proxy or the host's HTTPS | Required: cookies are `Secure` and the app sends HSTS |

## One-time database setup
Three database users, so a bug in the app cannot reach more than it should:

| User | Used for | Powers |
|---|---|---|
| owner / admin | running migrations, backups | owns the tables |
| `attendance_app` | every teacher and student request | **cannot** bypass row-level security; no update on `institute`; payments and audit append-only |
| `attendance_platform` | super-admin screens and the hourly jobs | bypasses row-level security, so it is used only from guarded code |

Create the two roles with the statements in `docker/initdb/01-roles.sql` (use strong passwords, not the dev ones), create the database, then run the migrations as the owner (below).

## Settings (environment variables)
Set these on the API. Anything marked **required in production** makes the API refuse to start if it is missing or looks like a placeholder, so mistakes show up immediately.

| Variable | Meaning |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | API port (default 4000) |
| `DATABASE_URL` | the `attendance_app` connection |
| `PLATFORM_DATABASE_URL` | the `attendance_platform` connection |
| `ADMIN_DATABASE_URL` | the owner connection, **only** for `pnpm db:migrate` and backups |
| `JWT_SECRET` | **required in production.** 32+ random characters, not a placeholder. `openssl rand -hex 32` |
| `WEB_ORIGIN` | **required in production.** The public `https://` address of the site |
| `MAIL_TRANSPORT` / `SMTP_URL` / `MAIL_FROM` | **required in production:** `smtp`, plus your mail account, for password-reset emails. In development `log` writes the email to the server log |
| `TRUST_PROXY` | `false` (default) when the API faces the internet directly. Behind one reverse proxy set `1`. **Never `true` unless you control every hop**, or anyone can pick their own IP address and dodge the rate limits |
| `BREACHED_PASSWORD_CHECK` | `true`/`false`. Defaults to on in production |
| `DB_POOL_MAX` | connections for teacher and student requests (default 10; more did not help in tests). Postgres must allow it |
| `LOG_LEVEL` | `info` (default) |
| `AUTH_RATE_LIMIT_MAX` | sign-in and signup requests per minute per IP (default 10) |
| `REFRESH_RATE_LIMIT_MAX` | `POST /auth/refresh` requests per minute per IP (default 600). Tune for shared Wi-Fi and check the trusted proxy configuration without raising the sign-in limit. |

The web app needs `API_ORIGIN` (where the API listens, for example `http://localhost:4000`) **when it is built and started**.

## Deploying a version
```bash
pnpm install --frozen-lockfile
pnpm test && pnpm lint && pnpm typecheck        # the same checks CI runs
pnpm --filter @attendance/api build              # compiles to apps/api/dist
API_ORIGIN=http://localhost:4000 pnpm --filter @attendance/web build

# 1. Back up first, 2. migrate, 3. start the new code
ops/backup.sh
ADMIN_DATABASE_URL=… pnpm db:migrate             # applies only the new SQL files, each in a transaction
node apps/api/dist/server.js                     # with the settings above in the environment
API_ORIGIN=… pnpm --filter @attendance/web start
```
Migrations only ever move forward and take effect immediately; there is no automatic undo. That is why the backup comes first. Keep each release's migrations compatible with the previous version of the code for one release when you can, so a quick rollback stays possible.

## Checking it is alive
- `GET /api/v1/health` answers if the process is up. `GET /api/v1/health/ready` also checks the database, and returns 503 if it cannot: point your uptime monitor and load balancer at the second one.
- The API writes one JSON log line per request, and a line for each background job that did something (`generated sessions`, `generated invoices`, `sent fee reminders`, `platform billing`) or failed. **Watch for the failure lines**: `session generation failed`, `invoice generation failed`, `platform billing failed`, `fee reminders failed`, `reset email failed`.
- Error tracking (such as Sentry) is **not** wired in yet.

## Backups and restoring
- **Backup:** `ops/backup.sh` writes a compressed, checked dump and deletes ones older than 14 days (`KEEP_DAYS`). Run it daily from cron, and copy the result **off the server, encrypted**: it contains every personal detail and password hash. With a managed database, also turn on its point-in-time recovery and daily snapshots.
- **Prove it works:** `ops/restore-drill.sh` restores into a scratch database, compares the row count of every table, checks that tenant isolation still holds in the restored copy, then deletes the scratch database. Pass a real backup with `BACKUP_FILE=…`. It passed on the development database in this phase. **Run it after every schema change, and at least every quarter.**
- **Real restore:** create an empty database with the roles in place, then `pg_restore --no-owner --dbname=attendance --exit-on-error backups/<file>.dump`. Stop the API first and start it again afterwards.
- Accept that you lose everything since the last backup: with daily dumps, up to a day. Point-in-time recovery narrows that.

## The hourly jobs (inside the API)
On start and then every hour, in this order: create class sessions for the next 30 days, issue monthly fee invoices and spend advance credit, **bill the teachers** (the month that just ended), make workspaces more than 30 days overdue read-only (and lift it when paid), send fee reminders. Every job is safe to repeat, so a restart or a missed hour only delays things. **"Run billing now"** in the super-admin console runs the teacher billing on demand.

## Routine tasks
- **Approve a new teacher:** Platform → Teachers → Approve. Until then they can sign in but cannot create batches, and students cannot sign up.
- **A teacher is locked out:** they can use "Forgot your password?"; that also lifts the sign-in lock. You can also wait 15 minutes.
- **A teacher cannot make changes:** check Platform → Teachers → State. "Read-only (unpaid invoice)" clears when the invoice is paid or cancelled (Billing → record payment). "Read-only (suspended)" is yours to lift with Reactivate.
- **Rotating `JWT_SECRET`:** signs everyone out (they sign in again). Do it if it may have leaked.
- **Changing slab prices:** Platform → Billing → Price slabs. Past invoices keep their price.

## Limits to know about
- **One API instance.** Two instances would both run the hourly jobs (they are safe to repeat, so it only wastes work) but would each keep their own sign-in and check-in counters, weakening those limits. To scale out, move those counters into the database and run jobs on one node.
- Not yet verified in this environment: the `docker-compose` setup (Docker needed a company sign-in), sending real email through an SMTP server, and any hosting provider. Do a rehearsal deployment before the pilot.
- No error tracking, no uptime alerts and no log shipping yet; set them up on the hosting platform.
