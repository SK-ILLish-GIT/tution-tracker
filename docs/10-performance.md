# 10 · Performance at Launch Scale (Phase 5)

## What was tested
A separate database filled with your target size by `pnpm --filter @attendance/api load:seed -- --reset` (takes about 14 seconds):

| | Count |
|---|---|
| Teachers | 50 |
| Students | 10,000 |
| Batches | 200 |
| Class sessions (90 days back, 30 ahead) | 10,400 |
| Attendance marks | 585,000 |
| Invoices (3 months) | 45,000 |
| Payments / pending requests | ~24,000 / 400 |
| Database size | 232 MB |

`pnpm --filter @attendance/api load:run` then drives the **real HTTP API** against it. A fixed number of "users" each repeat one action as fast as they can for 6 seconds. Real people pause between actions, so this is a **worst case** for that many people acting at once.

**Conditions:** one laptop running the API, PostgreSQL 14, and the load generator together, over local loopback (no network delay, but the generator competes for the same CPU). Treat the figures as a guide to *shape and headroom*, not a promise for other hardware.

## Results (database pool of 10 connections, the default)

**One person alone** (nothing else happening):

| Screen | Time |
|---|---|
| Student home (6 requests) | 4 ms |
| Teacher home (5 requests) | 30 ms |
| Teacher fees page (5 requests) | 37 ms |

**Many people at once, each acting non-stop:**

| Scenario | Users | p50 | p95 | p99 |
|---|---|---|---|---|
| Teacher opens the attendance list (~75 students) | 50 | 27 ms | 34 ms | 43 ms |
| Teacher saves attendance for a whole class | 50 | 196 ms | 216 ms | 228 ms |
| Student opens home screen (6 requests) | 200 | 523 ms | 556 ms | 708 ms |
| Teacher opens home screen (5 requests) | 50 | 374 ms | 436 ms | 446 ms |
| Teacher opens the fees page (5 requests) | 50 | 540 ms | 606 ms | 635 ms |
| Monthly attendance register / CSV | 20 | 38 ms | 45–48 ms | 55 ms |
| Super-admin console | 3 | 39 ms | 46 ms | 89 ms |
| **Rush:** 50 teachers saving + 300 students opening home, together | 350 | 741 / 729 ms | 824 / 833 ms | 922 / 836 ms |
| Sign in with a password (argon2) | 20 | 326 ms | 404 ms | 441 ms |

**No request failed in any run.** The goal in the requirements (the attendance page loads in under 1 second for 50 students) is met by a wide margin: the list takes about 30 ms and saving takes about 200 ms, even in the rush.

**The hourly background jobs**, one run each over all 50 teachers: class sessions 36 ms, monthly invoices 75 ms, advance credit 2 ms, fee reminders 12 ms, platform billing 854 ms (150 invoices), overdue check 1 ms.

## What this means
- **Headroom is large.** At launch scale a single API instance and one small database are not close to their limits. In the rush, the figures rise because the 350 users never pause; real use is far gentler.
- **A bigger connection pool does not help.** Pool 20 gave no better results than 10 (the work is CPU and query bound, not waiting for connections), so the default stays at 10. It can be changed with `DB_POOL_MAX`.
- **Sign-ins are the heaviest single thing** because password hashing is deliberately slow: about 60 per second on this machine, so 500 students signing in within a minute is fine. If many people sign in at the same instant (for example everyone at 6:00 PM), they queue for a few seconds rather than fail.
- **No new indexes were needed.** Every query in the scenarios was fast on the first run.

## What was not measured
- A different machine, a network between the API and the database, or a managed database. Repeat the run on the real hosting before the pilot.
- Several API instances (the app is built for one, see `docs/11-operations.md`).
- Long-term growth: 585,000 attendance rows is about one year of this workload (about 3.6 million rows a year is the planning figure in the data model). Re-run the seed with more history to check, or partition `attendance` by month if it ever slows.

## Re-running
```bash
pnpm --filter @attendance/api load:seed -- --reset   # build the 10k-student database (separate from your dev data)
pnpm --filter @attendance/api load:run               # run every scenario
DB_POOL_MAX=20 LOAD_SECONDS=10 pnpm --filter @attendance/api load:run
```
Defaults assume the local roles from `docker/initdb/01-roles.sql`. Override the local port or credentials with `LOAD_ADMIN_DATABASE_URL`, `LOAD_DATABASE_URL`, `LOAD_PLATFORM_DATABASE_URL` (loopback host, database `attendance_load`, no query parameters). The seed `--reset` drops the test schema. Never use real data.
