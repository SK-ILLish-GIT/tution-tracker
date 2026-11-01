# 17 · Test run: every flow, with screenshots

A hands-on pass through the website as a **new teacher and admin**, **students signing up every way**, and an **existing teacher**. Run on 1 November 2026 against the local dev app, at phone width (375 px), in the in-app browser. Screenshots are in `docs/flows/`.

**How to read the results:** ✅ worked as expected · 🔧 found a problem and fixed it in this pass · ⚠️ works but is rough, not fixed.

## Accounts used

All local test accounts. They only exist in the dev database.

| Who | Role | Email | Password |
|---|---|---|---|
| Neha Kapoor | New tuition owner, admin who also teaches (Sunrise Classes, `/sunrise-test`) | `neha@sunrise.example.com` | `Sunrise-Pass-4417` |
| Karan Joshi | Teacher invited by Neha | `karan@sunrise.example.com` | `Karan-Pass-5524` |
| Rahul Verma | Student, joined by the tuition link | `rahul.v@example.com` | `Rahul-Pass-7712` |
| Priya Nair | Student, made a profile first and joined by code | `priya.n@example.com` | `Priya-Pass-3381` |
| Aarav Sharma | Student already in Flow Test, joined Sunrise too | `aarav.sharma@flowtest.example.com` | `Flow-test-Pass-5531` |
| Tia Teacher | Existing teacher (Flow Test Tuition) | `tia@example.com` | `Flow-test-Pass-5531` |
| Platform admin | Super admin | `flowtest-root@example.com` | `Flow-test-Pass-5531` |

Sunrise Classes join code at the time: `DV5Z7CBV`.

---

## 1. New teacher: from the front door to a live tuition

### 1.1 Landing page and register
The landing page opens on "I run a tuition". **Create your tuition** goes to the register form.

![Landing page](flows/01-landing-teacher.jpg)

The form asks for name, tuition name, link name, subject, phone, email and password, plus two checkboxes (teaches classes too, accepts the terms).

| Empty | Filled |
|---|---|
| ![Empty form](flows/02-register-empty.jpg) | ![Filled form](flows/03-register-filled.jpg) |

- ✅ Submitting without ticking the terms is blocked ("Please check this box if you want to proceed").
- ✅ A successful sign-up shows "Thanks for registering".

![Terms required](flows/04-register-terms-required.jpg) ![Thanks](flows/05-register-thanks.jpg)

- ⚠️ The thanks page says "You can sign in once the platform team approves your workspace", but sign-in works straight away (see 1.2).
- ⚠️ The field called **Workspace name** is really the link name that becomes the students' sign-up link. Next to **Tuition name** it is easy to mix up.

### 1.2 Signed in while waiting for approval
Sign-in works and shows a banner: "Your workspace is awaiting approval. You can sign in, but you cannot create batches and students cannot sign up yet."

![Pending home](flows/06-pending-home.jpg) ![Pending batches](flows/07-pending-batches.jpg)

Creating a batch is refused with a clear message, but only after the whole form has been filled in:

![New batch form](flows/08-new-batch-form.jpg) ![Refused while pending](flows/09-pending-create-refused.jpg)

- ✅ Refusal: "This workspace is awaiting approval".
- ⚠️ The empty state still says "Tap + to create your first one", and the + button works, so the refusal comes as a surprise at the end. It would be kinder to explain up front.

### 1.3 The platform admin approves it
The platform Dashboard lists the waiting tuition with its owner. The platform admin picks who handles fees (Admin here) and taps **Approve**.

![Platform pending](flows/10-platform-pending.jpg) ![Platform approved](flows/11-platform-approved.jpg)

- ✅ The tuition owner does not need to sign in again: the banner disappears on the next page load.

![Approved home](flows/12-approved-home.jpg)

- ⚠️ There is no first-day checklist. The owner lands on the same Home as an old tuition and has to find Batches.
- ⚠️ A solo owner who ticked "I teach classes myself" opens in the **Admin** view and must switch to the **Teacher** view (account menu) to take attendance. It works, but it is not obvious.

![Account menu](flows/31-account-menu-switch-view.jpg)

### 1.4 Create a batch and a weekly schedule
New batch: name, monthly fee, admission fee, subject, place, start date, teacher, and weekly classes (day, time, minutes).

![Filled](flows/13-new-batch-filled.jpg) ![Schedule](flows/14-new-batch-schedule.jpg) ![Created](flows/15-batch-created.jpg)

- ✅ Batch "Class 10 Maths": ₹1,500 a month, ₹500 admission, Sunday 8:00 am and Monday 5:00 pm. Opens on the batch page.

---

## 2. Students: every way to sign up

A student never signs up on the landing page itself. There are four ways in, and all four were run.

### Route A: the tuition's own link (`/sunrise-test`)
The teacher shares the link. The page shows the tuition and its batches, and a "Create your profile" form (name, email, phone, password, optional guardian). Submitting creates the profile and sends the request in one step.

![Link sign-up](flows/16-student-link-signup.jpg) ![Request sent](flows/17-student-request-sent.jpg) ![Hub waiting](flows/18-student-hub-pending.jpg)

- ✅ Rahul Verma: "Request sent. Your teacher will approve it", then his account page shows the pending request with **Take back**.

### Route B: the join code on the landing page
On the landing page, switch to "I'm a student". The code box looks up the tuition (upper or lower case) and opens its page. A wrong code says "No tuition found. Check the code." (checked in the earlier landing-page pass).

### Route C: make a profile first, join later (`/signup`)
A student with no code or link makes a profile, then adds a tuition with its code inside the app.

![Profile ready](flows/19-profile-ready.jpg) ![Code found](flows/20-hub-code-found.jpg) ![Request pending](flows/21-hub-request-pending.jpg)

- ✅ Priya Nair: profile, then code `DV5Z7CBV`, the tuition appears with its batches and **Ask to join**.

### Route D: an existing student adds another tuition in one tap
Aarav already belongs to Flow Test. Opening the Sunrise link while signed in shows "Signed in as Aarav Sharma" and one button.

![One tap](flows/22-existing-student-one-tap.jpg) ![Two tuitions](flows/23-multi-tuition-hub.jpg)

- ✅ His account page now lists **Flow Test Tuition** under "Your tuitions" and **Sunrise Classes** under "Requests".

### Sign-in doors
- ✅ A student who types their details at the **Institute** door sees "This is a student account. Choose Student to sign in."

![Wrong door](flows/38-wrong-door.jpg)

---

## 3. The teacher approves students and builds the batch

The admin's Home shows "3 waiting for your approval". That opens the **New students** page.

![Waiting](flows/24-admin-home-waiting.jpg) ![Approve list](flows/25-approve-list.jpg)

Approving a student moves them to "Add to a batch…". All three were approved, then added together with **Select**:

![Approved](flows/26-approved-add-to-batch.jpg) ![All approved](flows/27-approved-unassigned.jpg)
![Select](flows/28-bulk-select.jpg) ![Confirm](flows/29-bulk-confirm-fees.jpg) ![Added](flows/30-bulk-added-undo.jpg)

- ✅ The confirm sheet spells out the monthly and admission fee and says "This month's invoice is issued now".
- ✅ "3 students added to Class 10 Maths" with an **Undo** for eight seconds.
- ✅ Admin Home then shows ₹6,000 to collect (3 × ₹1,500 + 3 × ₹500).
- 🔧 The page header said **"Nobody is waiting"** while three students were listed under "Waiting for your approval", and "1 student signed up and is waiting" after approval. It now reads "3 to approve", "1 waiting for a batch", or both.

---

## 4. Attendance

### 4.1 Class that has already happened
The Sunday 8:00 am class was marked late, in the afternoon.

- 🔧 **Bug fixed:** the Home card said **"Live now · In progress"** for a class that had ended hours earlier, just because it was not marked. It now says **"Class ended · Not marked yet"**.

Before (bug) and after (fixed):

![Before](flows/32-bug-live-now-before-fix.jpg) ![After](flows/33-class-ended-not-marked.jpg)

### 4.2 Taking attendance
**Take attendance** opens the roster. Tap P or A per student, or **Mark all present**.

![Roster](flows/34-class-roster.jpg) ![Marked](flows/35-attendance-marked.jpg)

- ✅ Aarav present, Priya absent, Rahul present: 2 present, 1 absent, 67%, status **Marked**.
- ✅ **Finish** asks "Finish this class?" and says unmarked students become absent; **Approve and finish** saves ("Attendance saved").

![Finish sheet](flows/36-finish-class-sheet.jpg) ![Saved](flows/37-attendance-saved.jpg)

### 4.3 What the student sees
- ✅ Rahul (present): "You were present today ✓", 100% (1 of 1).
- ✅ Priya (absent): "Today's classes are over", 0% (0 of 1), and her calendar shows 1 November in red.

![Rahul home](flows/39-student-home.jpg) ![Priya home](flows/51-student-home-absent.jpg) ![Calendar](flows/54-student-attendance-calendar.jpg)

---

## 5. Fees

Sunrise lets the **admin** handle fees. The same person sees different things in each view.

### 5.1 Teacher view is read-only
In the Teacher view, Fees says "Fees are handled by the admin. You can look, but not change them." The claim shows, but there are no Accept or Reject buttons.

![Teacher view fees](flows/43-teacher-view-fees-readonly.jpg)

### 5.2 Student says "I paid"
Rahul owes ₹2,000 (₹1,500 + ₹500 admission). **I paid** opens a form: which fee, amount, method (UPI, Cash, Bank transfer, Other), date, reference.

![Student fees](flows/40-student-fees.jpg) ![I paid form](flows/41-i-paid-sheet.jpg) ![Sent](flows/42-claim-sent.jpg)

- ✅ ₹500 by UPI, reference `UPI-TEST-001`, "Sent. Your teacher will confirm it". The fee shows **Checking** with a **Withdraw** link.

### 5.3 Admin confirms
In the Admin view, the claim shows with the amount received prefilled and **Accept** or **Reject**.

![Approve claim](flows/44-admin-approve-claim.jpg) ![Accepted](flows/45-claim-accepted.jpg)

- ✅ After Accept: To collect ₹5,500, Collected this month ₹500, "No payments waiting".

### 5.4 Admin records a payment directly
Invoices can be filtered (Overdue, Due, Part paid, Paid, All) and searched. Tapping an invoice opens its sheet: fee, paid, still due, **Record a payment**, **Send reminder**, **Cancel invoice**.

![Filters](flows/46-invoice-filters.jpg) ![Due](flows/47-invoices-due.jpg) ![Sheet](flows/48-invoice-sheet.jpg)
![Record payment](flows/49-record-payment.jpg) ![Part paid](flows/50-part-payment-recorded.jpg)

- ✅ A part payment of ₹1,000 cash on Priya's ₹1,500 invoice: Paid ₹1,000, Still due ₹500, receipt `RC-495P-H2MB`, totals update (₹4,500 to collect, ₹1,500 collected).

### 5.5 Student sees status and receipt
Priya's Fees shows **Part paid**, "₹1,500 · ₹500 left" and the receipt link. The receipt page has the amount, date, method, receipt number, **Print or save PDF** and **Share**.

![Part paid](flows/52-student-fees-part-paid.jpg) ![Receipt](flows/53-student-receipt.jpg)

---

## 6. Teachers: invite, notices, and what each teacher sees

### 6.1 Invite a teacher
**Teachers → Invite teacher** makes a one-use link valid for 7 days, with **Copy** and **WhatsApp**. It is shown once.

![Teachers](flows/55-teachers-screen.jpg) ![Invite link](flows/56-teacher-invite-link.jpg)

### 6.2 The teacher opens the link
The page says "Join Sunrise Classes as a teacher". Karan fills in name, email, phone and password and lands inside the tuition.

![Invite page](flows/59-invite-page.jpg) ![New teacher home](flows/60-new-teacher-home.jpg)

- ✅ Karan sees none of Neha's batches or students, only "Let's get you started" (a teacher sees only their own batches).
- ✅ Opening the same link again says "This link doesn't work any more. It may have been used or have expired. Ask the admin for a new one."

![Link used](flows/61-invite-used.jpg)

### 6.3 Notices
The admin posts to **Everyone** or **One batch**. "Test on Friday" was posted to everyone: "Posted. The students were notified."

![Composer](flows/57-notice-composer.jpg) ![Posted](flows/58-notice-posted.jpg)

---

## 7. An existing teacher (Tia, Flow Test Tuition)

An older tuition with 8 batches, 6 teachers and months of history. Tia sees **only her own two batches**, the fee totals for them, and Fees as read-only because the admin handles fees there.

![Home](flows/62-existing-teacher-home.jpg) ![Batches](flows/63-existing-teacher-batches.jpg) ![Fees](flows/64-existing-teacher-fees-readonly.jpg)

- ✅ Batches: Class 9 Physics and the Crash Course only, plus "Not in a batch yet · 2 students".
- ✅ Fees: overdue invoices with "28 days late" tags, filters, search, and the read-only note.

---

## 8. Error cases

| Case | Result |
|---|---|
| Register without accepting terms | ✅ Blocked with a message |
| Register with a taken link name | ✅ `SLUG_TAKEN`: "That workspace name is already taken" |
| Student signs up again with an email that already has a profile | ✅ "A profile with this email already exists. Sign in with it, then add this tuition." |
| Password under 10 characters | ✅ "Password must be at least 10 characters" |
| Unknown tuition link | ✅ "Tuition not found. Check the link your teacher gave you." |
| Student details at the Institute door | ✅ "This is a student account. Choose Student to sign in." |
| Wrong password | 🔧 The message said "Invalid **workspace**, email or password", though sign-in no longer asks for a workspace. Now "Invalid email or password". |
| Create a batch while awaiting approval | ✅ Refused (⚠️ only after filling the form) |
| Reuse a used invite link | ✅ Refused |

![Forgot password](flows/65-forgot-password.jpg) ![Tuition not found](flows/66-tuition-not-found.jpg)

---

## Findings

### Fixed in this pass
1. **"Live now / In progress" shown for a class that ended hours ago** (teacher Home). Now "Class ended · Not marked yet".
2. **"Nobody is waiting" above a list of waiting students** (New students page). Header now counts both approvals and students waiting for a batch.
3. **Sign-in error mentioned a "workspace"** that the form no longer asks for. Now "Invalid email or password".

### Fixed afterwards
4. The "Thanks for registering" page now says what really happens: "You can sign in now. You can look around, but you can’t create batches until we approve your tuition."
5. The link-name field is now **Tuition link**, with a live preview of the address students will use (for example `yoursite/green-valley`).
6. While a tuition awaits approval (or is read-only), the **+** on Batches is disabled and the page explains why, instead of letting the whole form be filled in first.

### Open, small
1. No first-day checklist for a new owner (create a batch, invite teachers, share the link, choose a plan).
2. A solo owner opens in the Admin view and must switch to the Teacher view to take attendance.
3. The "Today" card on teacher Home keeps a tall empty area under a single class. Left as it is on purpose.

### Not covered in this pass
- Declining a request, and a student taking one back (the **Take back** button was seen, not tapped).
- Self check-in with a class code, cancelling a class, extra classes, holidays.
- Reports, CSV exports, printing or sharing a receipt.
- Choosing a plan and the plan limits in the app (covered by API tests), and a platform suspension (covered earlier).
- A full password reset by email (the form was seen; sending needs a mail server in dev).
- Dark and light mode were both seen by accident; no side-by-side check.
