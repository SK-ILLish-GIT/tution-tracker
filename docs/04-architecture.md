# 04 · Architecture

## Stack
| Layer | Choice | Why |
|---|---|---|
| Frontend | **Next.js (React) + TypeScript**, responsive | Web-only MVP, one language across stack |
| Backend | **Node.js + TypeScript** (NestJS or Fastify) REST API | Typed, modular, large ecosystem |
| Database | **PostgreSQL** | Relational data, row-level security, strong consistency |
| DB access/migrations | **Built with:** `pg` driver, hand-written SQL migrations, zod validation, Fastify | Row-level security and `SET LOCAL` per transaction are simplest with plain SQL; no ORM was adopted |
| Jobs | pg-boss (Postgres-backed queue) | Session/invoice generation; no Redis needed for MVP |
| Auth | Email + password, short-lived access JWT + refresh token in httpOnly cookie | Tenant and role in token claims |
| Hosting | One container service + managed Postgres | Simple to start, easy to scale |
| Monitoring | Sentry + structured logs | Error visibility |

Final ORM, framework and host choices can be settled when implementation starts; none changes the data model.

## Hosting & budget (launch target: under ₹5,000 / month)
Region: **India (Mumbai)** by default, which keeps latency low for your users and avoids a residency problem later.

Cost-conscious launch setup:
| Piece | Option | Notes |
|---|---|---|
| App (web + API) | One small VM or container service, single instance | 10k students is light load |
| Database | Managed Postgres small tier, **or** Postgres on the same VM with automated off-box backups | Managed is safer; self-hosted is cheaper. Daily backups either way |
| Jobs | **pg-boss** (queue in Postgres) | Drops Redis, one less thing to pay for and run |
| Error tracking | Sentry free tier | |
| Email (password reset, invites) | Transactional email free/low tier | |
| Staging | Local docker-compose until revenue exists | Add a cheap staging env later |

Consequences: **use pg-boss, not BullMQ + Redis**, for the MVP. No read replica, no CDN beyond the host's default. Upgrade path when load or revenue grows: bigger DB tier, then replica for reports.

Exact provider prices change; confirm current pricing before committing. Back up and test a restore regardless of budget.

The product name is a working name, so keep it in one config constant and don't hard-code it in templates.

## Shape: modular monolith
```
Browser (Next.js)
    │ HTTPS
    ▼
API (Node/TS)  ── modules ──────────────────────────────
    │   auth · institutes · users · batches · schedule
    │   enrollment · attendance · fees · notices · notifications · reports · audit
    │
    ├── PostgreSQL (RLS per institute)
    └── Job worker (sessions, invoices)
```
Each module owns its tables and exposes a service interface; modules call each other through services, not by reaching into each other's tables. This keeps a future split possible without paying for it now.

## Request lifecycle
1. Auth middleware verifies JWT → `{ userId, instituteId, role }`.
2. Transaction starts; `SET LOCAL app.institute_id = <instituteId>` so RLS applies.
3. Authorization check (role + ownership, e.g. teacher owns the batch).
4. Service logic; audit entry written in the same transaction for sensitive actions.
5. Response.

## Authorization matrix
> **Clarified:** 1 institute = 1 teacher. The "Admin" and "Teacher" columns below are the **same person** (the workspace owner), who has the union of both. The matrix stays as the permission model if multi-teacher institutes are added later. Super-admin is a separate platform realm.

| Resource | Admin | Teacher | Student |
|---|---|---|---|
| Institute settings | RW | – | – |
| Teachers | RW | R (self) | – |
| Students | RW | R (search, enrolled) | R (self) |
| Batches | RW all | RW **own** | R enrolled |
| Enrollment | RW all | RW own batches | R self |
| Sessions | RW all | RW own batches | R enrolled |
| Attendance | RW all | RW own batches (within edit window) | R self; check-in own |
| Invoices | RW all | R own batches | R self |
| Payment claims | decide all | decide own batches | create/R self |
| Notices | RW all | RW own batches | R enrolled |
| Audit log | R | – | – |
| Reports | all | own batches | self |

## Security checklist
- Argon2id password hashing; login rate limiting and lockout backoff.
- Tenant id only from the token; never from URL/body.
- RLS enabled on all tenant tables; app DB role is not a superuser and cannot bypass RLS.
- Parameterised queries only; input validation (zod/class-validator) on every endpoint.
- Check-in codes are short-lived, per session, rate-limited.
- Secrets in environment/secret manager, not in the repo.
- Backups: daily + point-in-time recovery; periodic restore test.

## Scaling notes
Load is modest: ~50 teachers marking attendance in similar time windows at most produces a few requests per second. A single API instance with a connection pooler handles it. If needed later: add read replica for reports, partition `attendance` by month, cache dashboards.

## Environments
`local` (docker-compose: Postgres) → `staging` (later) → `production`, with migrations run in CI/CD. Seed data script for demo institute.

## Testing strategy
- Unit tests on fee/invoice status logic and attendance % calculation.
- Integration tests with a real Postgres, including **cross-tenant access attempts that must fail**.
- E2E happy paths: signup → enroll → mark attendance → invoice → claim → approve.
