# 07 · Open Questions & Decisions

> **Tenancy model:** 1 institute = 1 teacher (private tuition), many batches per teacher. No separate admin role in the MVP. Super-admin is you, on the platform side.

## Decisions made
| # | Decision |
|---|---|
| D1 | Multi-tenant SaaS: each **private teacher = one institute/workspace** |
| D2 | Roles: Teacher (workspace owner), Student; plus platform Super-admin. No parents, no separate admin in MVP |
| D3 | Student self-signs up via the teacher's link; open signup, no approval; teacher searches and enrolls |
| D4 | Email + password auth; strong password rules; reset/verification by email link |
| D5 | Weekly recurring schedule generates sessions |
| D6 | Attendance: teacher's app shows a **6-digit code**; students enter it to build a check-in list; teacher approves the whole list or edits individuals; non-check-ins become Absent; Present/Absent only |
| D7 | Check-in window is closed **manually** by the teacher; no late self check-in, teacher adds manually |
| D8 | Fee per batch (teacher sets it), per-student custom fee or **fixed-amount discount** (no % discounts) |
| D9 | Payment flow: student claims → Pending → teacher accepts → Paid |
| D10 | Extra fee types: one-time admission fee, advance/multi-month payment (credit carried forward) |
| D11 | Overdue = shown as due only; reminders in-app (auto before/on due date + manual "Remind" by teacher) |
| D12 | Receipts: random unique ID, institute logo and name only |
| D13 | In-app notifications only; notices/announcements included |
| D14 | Holidays: institute-wide plus per-batch cancel |
| D15 | Overlapping batches: warn only; no capacity limits or waitlist |
| D16 | Teachers create batches freely and see only their own data |
| D17 | Reports: monthly attendance sheet per batch, defaulters list, monthly collection report, low-attendance students |
| D18 | Students see own attendance per batch with % |
| D19 | Student signup fields: name, email, password, phone, guardian name, guardian phone |
| D20 | Student leaving: keep history, mark inactive |
| D21 | Web only, responsive; Next.js + Node (TypeScript) + Postgres; docs in `docs/` |
| D22 | Platform billing: slabs 1–50 / 51–100 / 101–250 / 251–500 / 501–1000 / 1001+, ₹499 / ₹899 / ₹1,999 / ₹3,499 / ₹5,999 / custom, INR, monthly, in arrears, peak active count, first partial month waived, no trial |
| D23 | Super-admin console in MVP; suspended workspace = read-only; teacher sees own slab and invoices |
| D24 | Payment proof = text reference only; fee period = calendar month; no data import |
| D25 | Hosting India (Mumbai), budget under ₹5,000/month, pg-boss instead of Redis; URLs `app.com/<slug>`; the app is named **Tuitioni** (Bengali for private tuition; decided Oct 2026) |
| D26 | Duplicate signups: block same email only |
| D27 | Minors: guardian details stored, no consent flow |
| D28 | Batch fee change applies to future invoices only |
| D29 | One student login per tutor (no cross-workspace identity in MVP) |
| D30 | Guardian name/phone are **optional** at signup |
| D31 | New teachers need your (super-admin) approval before activation |
| D32 | The teacher pays the platform fee |
| D33 | Workspace goes read-only 30 days after an overdue platform invoice; data kept read-only indefinitely |
| D34 | Full data export deferred; teacher has a basic public profile (name, subject, phone) |
| D35 | Student home: today's classes + attendance first; teacher home: sessions, claims, dues, alerts (see UX-1/2 in doc 02) |
| D36 | Plain website (no PWA); batch location text only; no auto-reschedule; one-way notices |
| D37 | Teachers accept terms/privacy at registration; students don't |
| D38 | Closed workspace: archived, students read-only 90 days, then anonymized |
| D39 | Attendance changed by teacher after check-in: no student notification, no dispute flow (audited) |
| D40 | Mid-month join pays a full month; mid-month withdrawal leaves the invoice fully payable |
| D41 | Teacher can edit the amount when accepting a claim; one pending claim per invoice, withdraw and resubmit allowed |
| D42 | Support = help docs + contact form; teachers are onboarded personally at first |
| D43 | No private student notes in MVP |
| D44 | Look: clean and minimal; dark mode with user toggle; teacher branding = logo/name on receipts only |
| D45 | Attendance marking on phone: swipe, with visible P/A buttons as accessible alternative |
| D46 | Super-admin home: pending approvals and per-teacher usage; no impersonation |
| D47 | Teachers see audit history on each record |
| D48 | Pilot with 1–3 teachers you know |

## Assumptions (change if wrong)
| # | Assumption |
|---|---|
| A1 | One student account belongs to **one teacher's workspace**. A student with two tutors would need two accounts (see question 1 below) |
| A2 | Student signs up via the teacher's link/code, which ties them to the tenant |
| A3 | Partial payments are allowed |
| A4 | Invoice due day = 5th of month, configurable |
| A5 | No pro-rata for mid-month joins |
| A6 | Attendance edit window = **7 days** (you didn't answer; change if wrong) |
| A7 | Notification triggers: fee lifecycle, new notices, session cancelled, new claim, new signup, unmarked past session (you didn't answer) |
| A8 | Students can see payment history with printable receipts (you didn't answer) |
| A9 | UI is **English only** at launch (you didn't answer) |
| A10 | Flat slab pricing; active student = active enrollment during the month; platform invoice due 7 days after issue |
| A11 | Guardian fields are collected at signup; whether they are **required** or optional is undecided |

## Still to decide
1. **Slab pricing at your real scale:** with ~200 students per teacher, most teachers fall in the ₹1,999 slab. Is that the revenue you expect?
2. **Unanswered earlier:** notification triggers, receipts view, languages, edit window (see A6–A9). Defaults are being used; tell me if any should change.
3. **Parents:** guardian details are collected now; when should parent accounts or alerts come?
