# 02 · Requirements

Priority: **P0** = MVP must-have, **P1** = MVP nice-to-have, **P2** = later.

> **Tenancy model (clarified):** 1 institute = 1 teacher (private tuition), with many batches. "Admin" and "teacher" in this doc are the **same person**: the teacher who owns the workspace. Requirements about inviting teachers, reassigning batches, co-teachers and admin-vs-teacher overrides are **dropped for the MVP**.

## Functional requirements

### Auth & tenancy
| ID | Requirement | Pri |
|---|---|---|
| AUTH-1 | A teacher registers with email + password; this creates their own workspace (institute) | P0 |
| AUTH-2 | Email + password login, logout, password reset by email link | P0 |
| AUTH-3 | ~~Admin invites teachers~~ — **dropped**, one teacher per institute | – |
| AUTH-4 | Student self-signs up via the institute's signup link | P0 |
| AUTH-5 | Every request is scoped to one institute; cross-institute access is impossible | P0 |
| AUTH-6 | Admin can deactivate a teacher/student (soft) | P0 |
| AUTH-7 | Student signup is open via the institute link; no approval step (student sees nothing until enrolled) | P0 |
| AUTH-9 | Duplicate student signups are blocked by unique email per institute; no merge tool in MVP | P0 |
| AUTH-8 | ~~Reassign batches on teacher deactivation~~ — **dropped**; suspending a teacher's workspace is handled by the super-admin (read-only) | – |
| AUTH-10 | Student signup collects: name, email, password, phone, and **optional** guardian name and guardian phone (kept for future features such as parent alerts) | P0 |
| AUTH-13 | **Teacher registration needs super-admin approval**: a new teacher's workspace is `pending` until you activate it; pending teachers cannot share a signup link or enroll students | P0 |
| AUTH-14 | Teacher has a basic public profile (name, subject, phone) shown on the student signup page | P0 |
| AUTH-15 | A student who studies with several tutors signs up separately in each tutor's workspace (one login per tutor); no cross-workspace identity in MVP | P0 |
| AUTH-11 | Strong password rules (minimum length, breached-password check, login rate limiting); password reset and email verification by **email link** | P0 |
| AUTH-12 | A student who leaves is kept as **inactive**; attendance and fee history stay, no new invoices | P0 |

### Batches
| ID | Requirement | Pri |
|---|---|---|
| BAT-1 | Teacher creates a batch: name, subject, start/end date, weekly schedule (days + time), monthly fee, optional admission fee. No capacity limit | P0 |
| BAT-5 | Holidays: admin defines **institute-wide holidays** (sessions on those dates auto-cancel); teacher can also cancel individual sessions per batch | P0 |
| BAT-6 | Overlapping batches for a student or teacher show a **warning only**; they are never blocked | P1 |
| BAT-2 | Batch has one owning teacher (admin may reassign) | P0 |
| BAT-3 | Archive a batch (read-only, history kept) | P0 |
| BAT-4 | Co-teachers / substitutes | P2 |

### Enrollment
| ID | Requirement | Pri |
|---|---|---|
| ENR-1 | Teacher searches a signed-up student by name/email and enrolls them in a batch | P0 |
| ENR-2 | Per-student fee override (custom amount) or **fixed-amount discount** (₹ off per month), with optional note. No percentage discounts | P0 |
| ENR-3 | A student can be in multiple batches | P0 |
| ENR-4 | Withdraw/transfer a student; history preserved, future invoices stop | P0 |
| ENR-5 | Mid-month join: default **pro-rata off** (full first month) – configurable per institute | P1 |

### Sessions & attendance
| ID | Requirement | Pri |
|---|---|---|
| ATT-1 | Sessions auto-generated from weekly schedule (rolling 30 days ahead) | P0 |
| ATT-2 | Teacher can cancel a session (reason) or add an extra session | P0 |
| ATT-3 | Teacher marks Present/Absent for all enrolled students; "mark all present" shortcut | P0 |
| ATT-4 | Teacher's app shows a **6-digit code** for the session; each student enters it to check in, which builds a **check-in list** on the teacher's screen. Teacher approves the **whole list at once** or edits individual students from that list UI. Enrolled students not on the approved list are Absent | P0 |
| ATT-9 | Wrong-code attempts are rate-limited; code is valid only while the check-in window is open and is regenerated per session. The **teacher closes the window manually** (no auto-close; a safety close at session end + 2 hours prevents forgotten windows) | P0 |
| ATT-11 | No late self check-in after the window closes. The teacher can add a student manually from the list UI within the edit window | P0 |
| ATT-12 | On "approve whole list", enrolled students who did not check in become **Absent** automatically; the teacher can flip any student afterwards | P0 |
| ATT-10 | Teacher can still mark attendance manually without using the code | P0 |
| ATT-5 | Edit window: teacher can edit own sessions for N days (default 7); admin anytime. All edits audited | P0 |
| ATT-6 | Student sees own attendance by batch and month, with % | P0 |
| ATT-7 | Teacher/admin see batch attendance % and per-student % | P0 |
| ATT-8 | Low-attendance flag (threshold configurable, default 75%) | P1 |

### Fees
| ID | Requirement | Pri |
|---|---|---|
| FEE-1 | Monthly invoice auto-generated per active enrollment (amount = override or batch fee) | P0 |
| FEE-2 | Student sees invoices with status: Due, Pending approval, Paid, Rejected-then-Due | P0 |
| FEE-3 | Student raises a payment claim: amount, method (cash/UPI/bank/other), reference, note, paid-on date | P0 |
| FEE-4 | Teacher of that batch sees a pending-claims queue, accepts or rejects (reason required on reject) | P0 |
| FEE-5 | Accepted claim creates a **payment** record and updates invoice status | P0 |
| FEE-6 | Partial payments: invoice stays "Partially paid" until fully covered | P1 |
| FEE-7 | Teacher can record a payment directly (student paid in person) | P0 |
| FEE-8 | Overdue invoices simply display "Due since <date>" | P0 |
| FEE-9 | Admin sees all dues, collected amount per month, per teacher/batch | P0 |
| FEE-10 | Receipt view/print for a payment, showing institute logo and name (no tax fields in MVP) | P1 |
| FEE-12 | Payment proof is a text reference only; no file uploads | P0 |
| FEE-13 | Optional **one-time admission/registration fee** per batch, invoiced once at enrollment | P0 |
| FEE-14 | **Advance payment**: a student can claim payment covering several months; the accepted amount is allocated to the oldest unpaid invoices, and any remainder is held as credit and applied to future invoices as they are generated | P0 |
| FEE-15 | **Reminders**: in-app banner + notification on the due date and a few days before; teacher can also tap "Remind" for an individual student | P0 |
| FEE-16 | Receipts carry a **random unique ID** (not sequential) | P1 |
| FEE-17 | When accepting a claim, the teacher can **edit the amount** to what was actually received; the original claimed amount is kept in the audit trail | P0 |
| FEE-18 | **One pending claim per invoice**; the student can withdraw a pending claim and resubmit | P0 |
| FEE-20 | **Due date**: the institute's due day (default the 5th), or the day the invoice is issued if that day has already passed. A transferred student's new enrollment is billed from the next month, and a re-enrolled student is not billed twice for the same batch and month | P0 |
| FEE-19 | A mid-month join pays the **full month**; a mid-month withdrawal leaves the current invoice **fully payable** (no automatic pro-rata). Voiding an invoice is still possible via FEE-11 | P0 |
| ATT-13 | If a teacher changes a student's attendance after the code check-in, the student is **not notified** and cannot dispute; the change is still audited | P0 |

### Support & growth
| ID | Rule |
|---|---|
| SUP-1 | Teachers get **help docs plus a "Contact support" form**; submissions are stored for the super-admin to read |
| SUP-2 | Initial teacher onboarding is **personal and hand-held** (you add teachers during the pilot); a public landing page with self-serve signup can come later |
| SUP-3 | No private teacher notes or remarks on students in the MVP |
| FEE-11 | Void/adjust an invoice (admin only, audited) | P1 |

### Platform (super-admin) & billing
| ID | Requirement | Pri |
|---|---|---|
| PLT-1 | Super-admin role, separate from institute admins, with its own login/area | P0 |
| PLT-2 | List institutes with status, counts, current slab; suspend/reactivate | P0 |
| PLT-3 | Define billing slabs (min/max active students, monthly price) | P0 |
| PLT-4 | Monthly job computes each institute's active student count and generates a platform invoice by slab | P0 |
| PLT-5 | Super-admin records platform payments; invoice status tracked | P0 |
| PLT-6 | Custom price override per institute (no trial or free tier) | P1 |
| PLT-7 | Suspended institute is **read-only**: users can log in and view, writes are rejected, a banner explains why | P0 |
| PLT-8 | Institute admin can view their current slab, count and platform invoices | P0 |
| PLT-9 | Online payment of platform invoices | P2 |
| PLT-10 | Super-admin approves or rejects new teacher registrations | P0 |
| PLT-11 | A workspace goes **read-only automatically 30 days after a platform invoice becomes overdue**; the super-admin can also suspend manually. Data is kept read-only indefinitely; paying (recorded by super-admin) restores write access | P0 |
| PLT-13 | Super-admin home shows **pending teacher approvals** and **usage per teacher** (students, batches, sessions); revenue and support tickets live on their own pages | P0 |
| PLT-14 | **No impersonation**: the super-admin cannot log in as a teacher; support works from usage views and the teacher's description | P0 |
| PLT-12 | Full data export for teachers is **deferred**; only report exports (REP-3) in MVP | P2 |

### Notices & notifications
| ID | Requirement | Pri |
|---|---|---|
| NOT-1 | Teacher posts notice to own batch; admin to batch(es) or whole institute | P0 |
| NOT-2 | In-app notification bell with unread count | P0 |
| NOT-3 | Notifications for: claim submitted (teacher), claim approved/rejected (student), new notice, new invoice, enrolled in batch | P0 |
| NOT-4 | Email / WhatsApp / SMS channels | P2 |

### Reporting
| ID | Requirement | Pri |
|---|---|---|
| REP-1 | Admin dashboard: students, active batches, attendance %, month dues/collected | P0 |
| REP-2 | Teacher dashboard: today's sessions, pending claims, low-attendance students | P0 |
| REP-3 | Export CSV for attendance and fees | P1 |
| REP-4 | **Monthly attendance sheet** per batch: grid of students × session dates, with per-student % | P0 |
| REP-5 | **Defaulters list**: students with unpaid invoices, filter by batch, months overdue | P0 |
| REP-6 | **Monthly collection report**: amount collected per teacher, batch and payment method | P0 |
| REP-7 | **Low-attendance students** per batch below the institute threshold | P0 |

### Home screens & UX decided
| ID | Rule |
|---|---|
| UX-1 | **Student home:** today's classes (with check-in) and attendance % first; fees and notices below |
| UX-2 | **Teacher home:** today's sessions with "Take attendance", pending payment claims, total dues and this month's collection, low-attendance alerts and unmarked past sessions |
| UX-3 | Plain responsive website; **not** an installable PWA in MVP |
| UX-4 | Batches have a **location text** field only (in-person classes; no meeting links) |
| UX-5 | A cancelled session is not rescheduled automatically; the teacher adds an **extra session** manually |
| UX-6 | Notices are **one-way** (no replies or comments, no read receipts) |
| UX-7 | **Teachers** accept terms and privacy policy at registration (timestamp stored); students are not asked |
| UX-9 | Visual style: **clean and minimal** (white space, one accent colour, simple tables) |
| UX-10 | **Dark mode with a user toggle**, defaulting to the device setting |
| UX-11 | Teacher branding is limited to logo and name on receipts; no custom themes |
| UX-12 | On the phone, attendance is marked by **swiping** each student row (right = Present, left = Absent). Every row also has visible Present/Absent buttons as a keyboard- and accessibility-friendly alternative, and "mark all present" stays |
| UX-13 | Teachers see an **audit history on each record** (who changed attendance, fee or enrollment, when, from what to what) |
| UX-8 | Closing a workspace archives it: students keep read-only access for **90 days**, then data is anonymized |

### Permissions decided
| ID | Rule |
|---|---|
| PERM-1 | Teachers create batches freely (no admin approval) |
| PERM-2 | Teachers set and change fees on their own batches |
| PERM-3 | Teachers see **only their own batches and enrolled students**; the student directory is searchable only to enroll |

## Non-functional requirements
| Area | Requirement |
|---|---|
| **Security** | Argon2/bcrypt password hashing; tenant id in signed token; Postgres row-level security as defence in depth; rate-limit login; CSRF/XSS protections |
| **Authorization** | Teacher access limited to **own batches** (including their fees); students only their own data |
| **Performance** | Mark-attendance page loads < 1s for 50 students; list endpoints paginated |
| **Availability** | Daily DB backups, point-in-time recovery, restore tested |
| **Auditability** | Immutable audit log for attendance edits, fee approvals, enrollment changes |
| **Privacy** | Students may be minors; store minimum personal data; soft delete + export on request |
| **Responsive** | Usable on a 360px-wide phone |
| **Accessibility** | Keyboard navigable, labelled form controls, sufficient contrast |
| **Timezones** | Store UTC; each institute has a timezone for sessions and month boundaries |
| **Observability** | Structured logs, error tracking, basic metrics |

## Business rules (decisions made)
1. One user account belongs to **one institute** in MVP (see open questions for multi-institute students).
2. Invoice month = calendar month in the institute's timezone; due date = configurable day (default 5th).
3. A teacher approves payments **only** for batches they own; admin can approve any.
4. A rejected claim returns the invoice to Due and keeps the claim for history.
5. Attendance has no effect on fees.
6. Present/Absent only; a cancelled session is excluded from percentages.
