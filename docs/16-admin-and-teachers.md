# 16 · Admin and several teachers (built)

Today one tuition has exactly one teacher, who also runs everything. The decision: a tuition has **one admin** and **several teachers**, plus students. The three roles are separate people.

## Roles

| | Admin | Teacher | Student |
|---|---|---|---|
| Teaches batches | No | Yes | – |
| Sees | Every batch, student, fee | Only their own batches and those students | Own tuitions |
| Creates batches | Can, and assigns a teacher | Creates their own | – |
| Edits batches | Any | Own | – |
| Join requests | Approves or declines | Cannot | Asks to join |
| Adds a student to a batch | – | Own batches | – |
| Removes a student from the tuition | Yes | No | – |
| Fees | By institute setting (below) | By institute setting (below) | Pays, sees receipts |
| Notices | To everyone, any batch | To own batches only | Reads |
| Teachers (invite, remove) | Yes | No | – |
| Tuition settings, code, approval switch | Yes | No | – |

## Fee control is a setting of the institute
When the platform super admin sets up an institute, they choose who handles fees: **admin** or **teacher**. That covers invoices, recording payments, approving "I paid" and reminders. The side without fee control sees fee status for what it can see, read only. The setting lives on the institute; it is not per teacher.

## Rules
- **A new tuition:** a person signs up as its admin; the super admin approves, as today. The admin adds teachers; they do not teach unless they are also added as a teacher (not possible: one role per account, so an admin who also teaches needs a second account).
- **Adding a teacher:** the admin invites by link or email. The teacher opens it, creates their account, and joins the tuition. The admin can remove them.
- **Removing a teacher:** blocked until each of their batches has another teacher.
- **One tuition per staff account** (no staff switcher). Students keep their switcher.
- **Join code and links** stay one per tuition. Requests go to the admin.

## Phone app
- **Admin:** Home, Batches, Teachers, Fees, Notices. Settings and Profile in the profile menu. No Classes tab, since the admin does not teach.
- **Teacher:** Home, Classes, Batches, Fees, Notices. All filtered to their batches. Fees is read-only unless the institute gives teachers fee control. No tuition settings.

## What changes in the code
- Drop `app_user_one_teacher` (migration 001). Add an `admin` row per institute (the role already exists in the check) and allow many teachers.
- Every teacher API filters by `batch.owner_teacher_id`. Admin routes see all.
- New `institute.fees_handled_by` (`admin` | `teacher`), set by the platform console.
- Teacher invite table and routes; Teachers screen; remove-with-reassign check.
- Join-request notifications go to the admin, not the teacher.
- Notices: a teacher's audience is limited to their own batches.
- Tests: role matrix (admin / teacher / other teacher / student) on each route.

## Open questions
1. **New students waiting for a batch.** The admin approves them, then a teacher adds them to a batch. A teacher sees only their own batches, so where does a teacher find an approved student who is not in any batch? Likely: the admin assigns them to a teacher, or teachers see an "Unassigned students" list (names only).
2. **A student in two teachers' batches.** Each teacher sees only that batch's attendance and fees for the student. Confirm.
3. **An admin who also teaches** needs a second account under the rule above. Is that acceptable, or should the admin be allowed to be a teacher too?
4. **Existing tuitions:** the current teacher becomes admin and also keeps their batches as a teacher? That conflicts with "admin is separate". Needs a migration rule.

## Decisions that settled the open questions
1. **An admin who also teaches** keeps one account with two views. Admin and Teacher are switched from the profile menu; the token carries the view in use and the API checks it on every request. The last view used is remembered.
2. **Existing tuitions:** today's single teacher became the admin with the Teacher view on, opening in the Teacher view as before.
3. **Approved students with no batch:** a teacher sees them by name only and can add them to their own batch. They see nothing else until the student is in one of their batches.
4. **Teacher removed:** blocked until their batches are handed over; their sign-in ends and what they marked stays.
5. **Invites:** one link, one use, seven days. Nothing is emailed.
6. **One sign-in page with two doors:** an Institute | Student choice, then email and password only (no tuition name). Institute lets in admins and teachers and refuses students; Student does the opposite. A right password at the wrong door says which door to use. Within Institute the account decides admin or teacher. Password reset works from the email alone.

## Status
Built: migration 013 (roles, `also_teaches`, `view_as`, `staff_invite`, `institute.fees_handled_by`), view switch (`POST /auth/role`), Teachers screen and invites, `/invite/<token>` page, per-teacher scoping on batches, classes, students, enrolments, fees, reports and notices, fee control by institute (platform console setting), admin Home, teacher-picker on new and edited batches, single sign-in and email-only password reset. API tests: staff.test.ts (24).
