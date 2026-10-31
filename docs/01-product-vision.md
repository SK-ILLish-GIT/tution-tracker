# 01 · Product Vision

## What is AttendanceBuddy?
A multi-institute SaaS where teachers run **batches**, enroll **students**, and track two things:

1. **Attendance** – per session, per student.
2. **Monthly fees** – what is due, what the student claims to have paid, what the teacher confirmed.

Each institute is an isolated tenant with its own admin, teachers, students and data.

> **Tenancy model (clarified):** this is for **private tuition teachers**. **1 institute = 1 teacher**, and that teacher can run **many batches**. Wherever other docs say "admin", "institute admin" or "owner", read it as **the teacher**; there is no separate admin and no multi-teacher institute in the MVP. The platform **super-admin** (you) is separate. The data model still keeps an `institute` (workspace) as the tenant, so supporting multi-teacher institutes later stays cheap.

## Scale targets (design for ~3x headroom)
| Metric | Target |
|---|---|
| Students | 10,000 (per platform at launch, grows with institutes) |
| Teachers (= institutes / tenants) | 50 |
| Batches | 200 (~4 per teacher) |
| Students per teacher | ~200 on average (so most teachers land in the 101–250 slab) |
| Attendance rows | ~300k / month, ~3.6M / year |
| Invoices | ~10k–15k / month |

This is small for Postgres. One backend + one database is enough; no microservices.

## Personas & roles
| Role | Who | Main jobs |
|---|---|---|
| **Teacher (owner)** | A private tuition teacher. **One teacher = one institute (workspace)** | Create batches, enroll students, mark attendance, approve fee payments, post notices, see all reports and settings for their own workspace |
| **Student** | Learner | Sign up, check in to class, see own attendance and fees, raise "I paid" requests, read notices |
| **Super-admin** | You (platform owner) | Manage all institutes, define billing slabs, bill and suspend institutes (see [08-platform-billing.md](08-platform-billing.md)) |

Parents are **out of scope for MVP** (see roadmap).

## Core flows

### Onboarding
1. A teacher registers (name, workspace slug). This creates their institute/workspace, and they are its only teacher.
2. Teacher asks a student to create a profile. **Student self-signs up** (email + password) using the institute's signup link/code.
4. Teacher searches the student and **enrolls** them in a batch.

### Attendance
1. Batch has a **weekly recurring schedule**; sessions are auto-generated. Teacher can cancel or add extra sessions.
2. At class time, the teacher opens the session and marks each student Present/Absent.
3. Optionally the teacher opens a **check-in window** with a short code/QR; students self check-in, which shows as "self-marked – awaiting teacher confirmation". Teacher confirms or flips.
4. Statuses: **Present / Absent** only (MVP).

### Fees
1. Each batch has a monthly fee. Each enrollment may have a **per-student override** (discount or custom amount).
2. Every month an **invoice** is generated per active enrollment.
3. Student pays outside the app (cash/UPI/bank), then raises a **payment claim** (amount, method, text reference, note) → state **Pending**. No screenshot upload in MVP.
4. The batch's teacher **accepts** (→ logged as **Paid**) or **rejects** (with reason). Admin can override.
5. Overdue invoices are only **shown as due** – no late fee, no access block.

### Notices
Teacher/admin posts announcements to a batch (or the whole institute). Students see them in-app. Notifications are **in-app only**.

## Scope

### MVP (in)
- Institute signup, tenant isolation
- Email + password auth, roles
- Batches, schedules, sessions
- Student signup, enrollment, transfer/withdraw
- Attendance (teacher marking + student self check-in)
- Fee plans, per-student override, monthly invoices, payment claims and approval
- Notices and in-app notification bell
- Dashboards: attendance %, dues, pending approvals
- Super-admin console and slab-based platform billing (per active-student count)
- Institute logo and name on receipts
- Responsive web (works on phone browsers)
- Audit log for attendance and fee changes

### Later (out of MVP)
- Homework, tests and marks, leave requests (ideas you did not select now)
- Email / WhatsApp / SMS notifications
- Online payment gateway
- Parent accounts
- Native mobile app, offline attendance
- Teacher payouts, timetable/room management
- Excel/PDF export (small, likely early post-MVP)

## Success criteria
- Teacher marks a 30-student session in under 1 minute.
- Teacher sees every pending payment claim in one list.
- Admin sees total dues and attendance % per batch without spreadsheets.
- Zero cross-institute data leaks.
