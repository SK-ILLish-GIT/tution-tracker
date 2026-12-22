# Tuitioni · UI test checklist

Use this for a fresh test run, not as a record of tests already passed. For the older screenshot walkthrough, see [the November test run](17-test-flows.md).

**Run:** Date ___ · Tester ___ · Build/commit ___ · Environment ___ · Browser/device ___ · Tuition timezone ___

Copy this file for each run. Tick a box only after checking the result after the arrow. For a failure or a blocked test, leave it unticked and record its ID in [Run results](#run-results). For changes to attendance, fees or membership, refresh and check the other person's view too.

**Quick pass:** Run the [cross-role smoke test](#cross-role-smoke-test) first. For a full regression, continue with [public pages](#1-public-pages), [accounts](#2-accounts-and-navigation), [joining](#3-student-signup-and-joining), [administration](#4-institute-administration), [batches](#5-batches-and-enrollment), [classes](#6-classes-and-holidays), [attendance](#7-attendance-and-live-check-in), [student screens](#8-student-home-attendance-and-multiple-tuitions), [fees](#9-student-fees-payments-and-receipts), [notices](#10-notices-and-notifications), [plans](#11-institute-plans-and-billing), [platform](#12-super-admin-console) and [devices and recovery](#13-devices-accessibility-and-recovery).

## Test setup and accounts

Use **local or isolated staging data only**. Don't change a real student's attendance, send reminders to real people, or run billing against live institutes. Use separate browser profiles for simultaneous roles; ordinary tabs share cookies. Test WhatsApp, phone, email and booking links up to the handoff, without sending or booking.

Start at [localhost:3000](http://localhost:3000). On a phone use the Mac's current Wi-Fi address on port 3000. For clipboard and sharing tests use localhost or an HTTPS test site; plain HTTP over Wi-Fi can restrict browser features.

**Local `flow-test` accounts** — the [demo seed](../apps/api/scripts/seed-demo.ts) uses `Flow-test-Pass-5531` for the institute admin, teachers and students listed below. If missing, follow the [local setup](../README.md#run-it-locally). Do not reset a shared demo during a run.

- [Institute sign-in](http://localhost:3000/login?as=institute): admin `admin@flowtest.test`; teachers `meena.iyer@flowtest.example.com` (Maths) and `karan.mehta@flowtest.example.com` (English).
- [Student sign-in](http://localhost:3000/login?as=student): `diya.patel@flowtest.example.com` (two batches), `aarav.sharma@flowtest.example.com` (Maths), `tanya.roy@flowtest.example.com` (unassigned at seed time).
- [Profile only](http://localhost:3000/signup): create a new student with a unique test email and password. This is the student account before joining, not a separate sign-in option.
- [Platform sign-in](http://localhost:3000/platform/login): use the local super-admin created by `pnpm db:seed`. Get its email/password from the test environment owner; never commit a platform password.

Use a disposable tuition **A** for changes and a second tuition **B** for switching and isolation. Use unique names, e.g. `qa-<date>-a`. Record both slugs, the fee handler for each, and the initial settings. In paths below, `:slug`, `:id` and `:token` are placeholders; follow the links in the UI. `T` means `/:slug/teacher` (admin and teacher); `S` means `/:slug/student`.

## Cross-role smoke test

Run these in order. Use an empty tuition with no previous payments, three new students, and a class scheduled for now in **the tuition's timezone**. Keep the student and teacher views open side by side.

- [ ] **SM01** Owner → `/register` → create tuition A, accept terms and sign in → pending banner appears; creating a batch is blocked.
- [ ] **SM02** Super-admin → Dashboard → select **Admin** for fees → Approve A → owner reloads and can manage the tuition.
- [ ] **SM03** Admin → Teachers → Invite teacher → new teacher opens the link in a different browser and completes signup → teacher appears once.
- [ ] **SM04** Admin → Batches → **+** → create Maths, assign that teacher, start today, ₹1,500 monthly + ₹500 admission → teacher sees Maths.
- [ ] **SM05** Three students → open A's signup link and request access → admin approves all three and assigns them to Maths → 3 on roster, ₹2,000 each, ₹6,000 total outstanding.
- [ ] **SM06** Teacher → Classes → **+** → Extra class → choose Maths and the current local time → open class and start check-in. Student 1 opens Home and enters the code → teacher sees one pending check-in.
- [ ] **SM07** Teacher → mark student 2 present, leave student 3 unmarked → Approve and finish → 2 present, 1 absent, 67%. Each student sees only their own result.
- [ ] **SM08** Student 1 → Fees → I paid → choose ₹1,500 monthly invoice, enter ₹500 UPI with a unique reference → admin sees a request; teacher cannot accept it.
- [ ] **SM09** Admin → Accept ₹500 → student opens receipt → ₹1,000 left on monthly invoice, ₹500 admission still due, ₹5,500 total outstanding, ₹500 collected. Reload: no duplicate.
- [ ] **SM10** Teacher → Notices → post to Maths → enrolled student opens the bell item and finds the notice; a student enrolled only in B does not receive it.
- [ ] **SM11** Sign out of each account, use browser Back and reload → no private data is usable. Sign back in → marks, payment and receipt persist.

## 1. Public pages

- [ ] **PUB01** Open `/` in a clean browser → teacher landing page appears. Switch to **I’m a student**, reload, then use `/?for=teacher` and `/?for=student` → saved preference works, explicit link wins.
- [ ] **PUB02** Use the logo, footer audience switch, desktop links and mobile menu → correct audience, heading and destination. Close menu via toggle, Escape and a section link; sticky header does not cover the target.
- [ ] **PUB03** Teacher → How it works, Features, Pricing and Book a demo → correct sections. Try every plan family, including a custom quote → prices, capacities and trial text agree with platform settings.
- [ ] **PUB04** Follow the header, hero and footer sign-in/register links → correct form and account type. Signed-in visitors can return to their account or workspace from the header.
- [ ] **PUB05** Student → How to join, Features, Create your profile and Sign in as a student → correct destinations; teacher-only pricing is absent.
- [ ] **PUB06** Student → enter a valid join code in lowercase, then try a short or unknown code → correct tuition preview or a useful error; correcting it works.
- [ ] **PUB07** Open `/:slug` without signing in → check name, subject, contact and weekly batches; no roster or balances. Try an invalid link and a workspace not accepting students → clear outcome, no accidental registration.

## 2. Accounts and navigation

- [ ] **AUTH01** `/login` → switch **Institute** / **Student**, reload, try `?as=student` and `?as=institute` → correct hint, remembered door and link override. Toggle password visibility without clearing the form.
- [ ] **AUTH02** Sign in as admin, teacher, enrolled student and profile-only student → respectively see admin Home, teacher Home, student Home and `/me`. Check names, initials, workspace and available tabs.
- [ ] **AUTH03** Try a wrong password, empty fields, invalid email and the wrong account type → useful feedback; correcting the form works. No password appears in the URL.
- [ ] **AUTH04** Sign in from `/login?workspace=:slug` → correct tuition opens. Open an old `/:slug/app/...` link and a bookmarked protected page while signed out → sensible redirection, no loop.
- [ ] **AUTH05** Forgot? → `/forgot-password` → submit a test mailbox → check confirmation and Back to sign in. Use a test inbox or local mail log; if unavailable, mark delivery blocked.
- [ ] **AUTH06** Follow the reset email to `/reset-password` → reject short or mismatched passwords, accept a valid pair, sign in with the new one. Used, missing and expired links offer a fresh reset; old password no longer works.
- [ ] **AUTH07** Reload signed-in pages on shared Wi-Fi, open a second tab and return after the access token expires → valid session resumes. Simulate a network interruption, 429 and 5xx on refresh → bounded retries or **Unable to reconnect**, no login redirect. Respect the countdown, then **Try again** → original page opens. Expired or revoked sessions still require sign-in.
- [ ] **AUTH08** Avatar → Profile in `T/profile`, `S/profile` and `/me/profile` → correct role and identity. Staff see their own details, not the student edit form. From the profile-only hub, use the Tuitioni logo to return to `/me`.
- [ ] **AUTH09** Use sidebar, bottom tabs, in-page Back and browser Back/Forward → active section and destination match, including batch, class, student and receipt detail screens.
- [ ] **AUTH10** Staff → search icon or Ctrl/⌘+K → type at least two characters for a batch or student; test Enter, tap, no results, clearing, recent items and all four shortcuts → correct accessible screen opens.
- [ ] **AUTH11** Clear recent searches, then switch staff accounts in the same browser → no previous user's student names or contact details. A name-only search result must not show `null` or offer a broken profile.
- [ ] **AUTH12** Avatar → Sign out, then open a saved private link → sign-in required. Signing in as another role never shows the last user's data.

## 3. Student signup and joining

- [ ] **JOIN01** `/signup` → enter name, phone, email and password; test with and without optional guardian fields → `/me` shows the new profile and Add a tuition.
- [ ] **JOIN02** `/me` → Find by code, full tuition link and link name → preview the right tuition before requesting. Incorrect or empty input can be corrected.
- [ ] **JOIN03** `/:slug` → Create profile and ask to join with approval on → one pending request in `/me`, one entry in the admin queue. Refreshing doesn't duplicate it.
- [ ] **JOIN04** Open a second tuition's public link while signed in → verify the displayed identity, **Not you?** route and one-tap request. Open an existing membership link → that workspace opens.
- [ ] **JOIN05** Reuse an existing profile email with a different password → guided to sign in, no duplicate. With matching details, confirm the existing profile is reused.
- [ ] **JOIN06** Pending request → Take back → disappears from both queues. Submit again → admin declines → student sees rejection, can Ask again, and can subsequently be approved.
- [ ] **JOIN07** Admin disables manual approval and saves → new student joins immediately by link or code. Before assignment, Home, Attendance and Fees show an honest empty state.
- [ ] **JOIN08** Admin approves a request while student is on `/me` → after refresh, request becomes a tuition entry. Open it → correct workspace; no batch until assigned.
- [ ] **JOIN09** Repeat signup with invalid phone/email, missing required fields and a password under 10 characters → validation preserves editable fields and creates no membership.

## 4. Institute administration

- [ ] **ADM01** `/register` → try a taken or invalid tuition link, weak password and unchecked terms → blocked with a clear correction. Edit link → address preview matches the final public URL.
- [ ] **ADM02** Register once with and once without the teaching option → confirmation links to sign-in. Pending and rejected workspaces explain the restriction; approved workspace enables setup after refresh.
- [ ] **ADM03** Admin Home → open waiting students, teachers, fees and notices cards → counts, balances and destinations agree with detail views. Repeat with no pending requests.
- [ ] **ADM04** `T/teachers` → Invite teacher → copy link and preview WhatsApp → correct one-time link. Cancel an unused invite → it disappears and can no longer be used.
- [ ] **ADM05** `/invite/:token` → verify the tuition name, validate required fields, accept → teacher lands in the right tuition. Reused, invalid, revoked and expired links explain how to get another.
- [ ] **ADM06** Teachers → toggle **I also teach** → switch Admin/Teacher views through the avatar and reload → permissions and navigation match the current view. Turning teaching off with active batches requires reassignment.
- [ ] **ADM07** Remove a teacher → cancel first. Removal with active batches is blocked. Reassign them, remove again → teacher cannot sign back in, historical marks remain. Admin cannot remove themself here.
- [ ] **ADM08** `T/settings` → change workspace name, subject and phone → save, reload, compare public preview and header. Invalid name cannot be saved.
- [ ] **ADM09** Copy tuition code and verify pasted value. Cancel regeneration, then confirm **Make a new code** → old code fails, new code works, existing memberships remain.
- [ ] **ADM10** Change warning/serious percentages → require 0–100 and serious ≤ warning. Save and compare student warning and teacher attention indicators with known attendance.
- [ ] **ADM11** Change due day (1–28) and attendance edit window (0–60 days); try out-of-range values → invalid settings rejected, valid settings persist, existing invoices keep their dates.
- [ ] **ADM12** Sign in as a teacher → no admin-only teacher management or institute settings controls. A read-only workspace displays its reason and cannot save changes.

## 5. Batches and enrollment

- [ ] **BAT01** `T/batches` → Active / Archived → counts, assigned teacher, next class, student count and due/low-attendance badges agree with details. Teacher sees only their batches; admin sees all.
- [ ] **BAT02** **+ → New batch** → name, fees, subject, place, start date, teacher and weekly times → create → correct `T/batches/:id`. Repeat without a schedule and check the empty state.
- [ ] **BAT03** Test missing name, invalid fees, incomplete schedule and end before start → no invalid save. Create overlapping schedules → warning identifies the other batch; check intended overlap is allowed.
- [ ] **BAT04** More → Edit details and Details → Edit details → change teacher, fees, location and dates. Save and reload → details persist, roster access follows ownership, issued invoices retain old prices.
- [ ] **BAT05** Edit weekly schedule → add, change and remove slots, then **Save schedule** → upcoming classes reflect the change; past marks remain. Closing without saving does not apply edits.
- [ ] **BAT06** Copy signup link from More and Details; try Share where available → both point to the correct tuition. Opening the link does not silently enroll someone in the batch.
- [ ] **BAT07** `T/batches/unassigned` → compare pending versus waiting-for-batch counts. Check admin approval controls, teacher scope, empty state and a list longer than one page.
- [ ] **BAT08** Teacher → unassigned Tanya → name only, no profile link or contacts; assignment remains available. Admin can open her profile. A stale unavailable profile shows an error and **Batches**, not an endless skeleton.
- [ ] **BAT09** Pick a batch for one unassigned student → check fees, schedule and first invoice wording. Cancel, then confirm → student moves to the roster exactly once.
- [ ] **BAT10** Select or long-press → select multiple students, deselect one, cancel, then assign → only selected students move. Use **Undo** immediately on unused enrollments → waiting list and amounts return to prior values.
- [ ] **BAT11** Try both **Batches → + → Add student to a batch** and **batch → Students → +**. Search by name/email/phone, try no results and an existing member → no duplicate enrollment or invoices.
- [ ] **BAT12** Open Students, Classes and Details tabs and tap each batch summary tile. Search a large roster, clear it, open a student and return → correct tabs, names, counts, payment flags and attendance.
- [ ] **BAT13** Manage student → Fee → test batch rate, fixed discount, custom fee and optional note → terms persist. Verify effective future invoice and no change to already issued fees.
- [ ] **BAT14** Manage → Move → select a different active batch → old history kept, credit moves, new batch terms apply, no second monthly charge for the transfer month. An already-enrolled target must not duplicate membership.
- [ ] **BAT15** Manage → Withdraw → cancel then confirm → student leaves future rosters, historical attendance and payments remain, other batches unaffected.
- [ ] **BAT16** `T/students/:id` → check enrollment links, attendance totals, invoice history and amount due. Preview student/guardian phone and WhatsApp actions; absent numbers must not create empty actions.
- [ ] **BAT17** Admin → deactivate a disposable student → inactive status, no active batches in this tuition, history retained. Reactivate → verify status and explicitly re-enroll if needed.
- [ ] **BAT18** Archive a disposable batch from More or Details → cancel first, then confirm. Archived history is readable, new enrollment and future classes are blocked, and active seat counts update.

## 6. Classes and holidays

- [ ] **CLS01** Teacher Home → verify greeting, date, next/live/ended class, empty day, fee totals, batches and Needs attention links. A past unmarked class must not be described as live.
- [ ] **CLS02** Swipe Home's week strip, use previous/next and select days → date and class list change together. Try Sunday/Monday and month/year boundaries.
- [ ] **CLS03** `T/classes` → previous/next week, specific day, Today, reload and Back → heading, counts, selected date and rows agree. Open a row → correct `T/classes/:id`; More → Open batch works.
- [ ] **CLS04** Classes → **+ → Extra class** → verify selected date and timezone; add a valid class. Repeat via batch → Classes → **+**. Both appear once in the right batch and timetable.
- [ ] **CLS05** Try missing batch/time, duplicate start and durations outside 5–480 minutes → no duplicate or invalid session. Test midnight and, in a DST test tuition, a nonexistent local time.
- [ ] **CLS06** Batch → Classes → List → check Upcoming/Past, cancelled and unmarked indicators, Show more and empty lists. Open past and future classes from this view.
- [ ] **CLS07** Batch → Classes → Month grid → change month and scroll the register. Match present, absent and unmarked cells to roster details; download CSV and compare dates, names and marks.
- [ ] **CLS08** **+ → Holiday** → choose one batch, date and reason → only matching scheduled classes are cancelled. Repeat with All batches in a disposable tuition; held attendance must remain intact.
- [ ] **CLS09** Remove a holiday → affected classes return once. Overlapping holidays still suppress covered classes; independently cancelled classes stay cancelled.
- [ ] **CLS10** Class → More → Cancel this class → back out, then confirm with a reason → class shows cancelled to staff and affected students, and no marks can be entered. A class with attendance cannot be cancelled.

## 7. Attendance and live check-in

- [ ] **ATT01** Open a session more than an hour early, inside the allowed window and after the edit deadline → early/locked explanations appear and only eligible classes allow marks.
- [ ] **ATT02** Compare class rosters before a student joined, while enrolled, and after transfer/withdrawal → only eligible dates count. Verify a same-day mark made before leaving remains visible.
- [ ] **ATT03** Roster → tap P, change to A and back → counts and rate update, persist after reload. Test an empty roster, a large roster, search, no match and clearing.
- [ ] **ATT04** Mark all present → change one student to absent → only that row changes. For 4 students expect 3 present, 1 absent and 75%.
- [ ] **ATT05** Start check-in → six-digit code appears for teacher. Enrolled student opens Home → six input boxes for the correct class, no code revealed. Test typing, Backspace and paste.
- [ ] **ATT06** Enter a wrong code, then the displayed code → error clears, one pending entry appears on teacher roster. Reopening Home does not create a second mark.
- [ ] **ATT07** Compare pending versus confirmed attendance → unapproved self-check-in isn't counted as confirmed. Teacher can correct a student's mark; student sees the final result.
- [ ] **ATT08** Close check-in before approval → submissions stop. Reopen and use the current code → pending roster is preserved. A closed or expired code cannot mark anyone.
- [ ] **ATT09** Finish → dismiss confirmation, then Approve and finish → pending entries confirmed, untouched students absent, code closed, no duplicate rows on reload. Verify manual-only and mixed check-in classes.
- [ ] **ATT10** Edit a marked class inside the allowed window → reports, student calendar and totals agree. Older locked classes retain history. A long-ended class must not offer a usable live check-in.
- [ ] **ATT11** Repeat with a student not in this batch and one in two batches → no code prompt for unrelated classes; marks apply only to the intended class.

## 8. Student home, attendance and multiple tuitions

- [ ] **STU01** `S` → compare no classes, upcoming countdown, live check-in, confirmed, absent and finished states. Batch times, rooms, next class and contact actions match the tuition.
- [ ] **STU02** Tap attendance and fee cards → correct screens. Check no data, zero balance, upcoming due date, overdue amount and pending confirmation against details.
- [ ] **STU03** `S/attendance` → All, then each batch → counts, percentage, streak, warning and six-month trend change together. Cancelled sessions do not lower attendance.
- [ ] **STU04** Calendar → select today, present, absent, cancelled, empty and multi-class days → correct times and statuses. Move back more than five months, return and switch batch; older entries load without stale results.
- [ ] **STU05** Recent classes → Show more → newest first, no duplicates. For Diya with All selected, both subject names are distinguishable on the same date.
- [ ] **STU06** Tuition switcher → Add another tuition → `/me?add=1` focuses the code/link field. Join B, then switch A ↔ B from Home, Attendance, Fees and Notices → correct header and content, no mixed records.
- [ ] **STU07** `S/all` → All my tuitions → check class times in each tuition's timezone, name labels, due amounts and combined total. Tap a class or fee → opens the corresponding tuition and screen.
- [ ] **STU08** With multiple memberships, sign out and back in → last eligible tuition opens unless a workspace link specifies another. A single membership should not need the combined view.
- [ ] **STU09** Edit name, phone and optional guardian details from Profile; clear optional fields → changes persist across memberships, email stays read-only. Invalid fields do not erase saved details.

## 9. Student fees, payments and receipts

These are **student fees**, separate from what an institute pays the platform. Repeat the write paths with **Admin** handling fees, then **Teachers**. Use a clean invoice for each payment test. The app records a payment; the test does not move money.

- [ ] **FEE01** `T/fees` → verify outstanding, overdue, collected and pending count against known invoices. Pending claims open Approve; otherwise check Invoices. A non-handler sees a read-only explanation, not payment actions.
- [ ] **FEE02** Enroll mid-month in a started batch → full monthly fee and configured admission fee appear once. Compare a future-start batch, no-admission batch and a month rollover using dated test data.
- [ ] **FEE03** `S/fees` → history shows batch, period or admission, amount and status. Use **I paid** and **I paid this** to choose a specific invoice; changing selection resets the suggested amount appropriately.
- [ ] **FEE04** Submit a claim with UPI, cash, bank transfer and other on separate invoices, with/without reference → method, amount, date and reference agree on both sides. Reject zero, negative, invalid and future-dated submissions.
- [ ] **FEE05** While Checking, reload and try the same invoice → only one pending claim. Withdraw it → staff queue clears, no receipt, balance remains. Submit again.
- [ ] **FEE06** Approve → Reject → test Back and missing reason; reject with a reason → student sees it and can resubmit, collected total unchanged.
- [ ] **FEE07** Accept the exact amount, then try another claim with **You received** adjusted → actual amount drives receipt and balance. Two staff views handling one request must not create two payments.
- [ ] **FEE08** Invoices → Overdue, Due, Part paid, Paid and All → status/counts match rows. Search by student and batch beyond the first 30, clear, switch filters and Show more → no stale rows, gaps or duplicates.
- [ ] **FEE09** Open an invoice → check fee, payments, remaining amount, due date and status. Record a ₹1,000 payment against ₹1,500 → ₹500 left. Record the remainder → paid, no further collection action.
- [ ] **FEE10** Invoices → **+** → find a student, select an open invoice, use Back, then record payment → correct invoice and receipt. Check no results, no open invoices and future payment date.
- [ ] **FEE11** Receive ₹1,800 against a single ₹1,500 debt → ₹300 advance credit. With other unpaid invoices on the same enrollment, check oldest remaining debt is covered before credit. Next month's invoice uses credit once.
- [ ] **FEE12** Cancel an unpaid invoice → dismiss first, then confirm → balance drops and no payment is allowed. An invoice with recorded payments cannot be cancelled.
- [ ] **FEE13** Send one reminder → correct student notified. Repeat within 24 hours → no duplicate. Cancel then confirm Remind all overdue → compare displayed count, eligible unpaid invoices, skipped reminders and notifications; flag pending-approval mismatches.
- [ ] **FEE14** Reports → previous/next month, By batch / By method → amounts sum to collected. Check empty month. Download monthly collections and overdue CSVs; compare rupees, rows, periods and teacher scope.
- [ ] **FEE15** Student → receipt link → `S/receipts/:id` → verify tuition, student, fee, amount, method, reference, date and receipt number. Back returns to Fees. Unavailable receipt shows an error, not another receipt.
- [ ] **FEE16** Print or save PDF → preview readable without navigation, buttons or clipped totals. Share → WhatsApp draft matches receipt. Cancel handoff → receipt still available.

## 10. Notices and notifications

- [ ] **MSG01** Admin → `T/notices` → post to Everyone, then one batch → `S/notices` shows the right audience only. Teacher can publish to own batch, not everyone. Student has no write controls.
- [ ] **MSG02** Try blank title/message, cancel composer, then post a long message → validation, Read more / Show less, author and timestamp are correct.
- [ ] **MSG03** Staff → All, Everyone and batch filters → expected notices. Edit a notice → edited label and content persist, audience stays fixed. Only author/admin can manage it.
- [ ] **MSG04** Delete → cancel then confirm → notice disappears from recipients. Check empty state. New student notices show **New** initially but not on a later visit.
- [ ] **MSG05** Bell → check unread badge, latest-first order and time labels. Tap one, reopen, Mark all read and reload → counts persist. Repeat in desktop popover and mobile sheet.
- [ ] **MSG06** Trigger a join request, payment request/decision, fee reminder, notice and class cancellation → correct recipient, text and destination. Flag dead links, especially student cancellations; there is no `S/classes` page.

## 11. Institute plans and billing

- [ ] **PLAN01** Admin → Settings → Open plan and billing (`T/settings/billing`) → active students, teachers, plan, trial dates, estimated charge and invoices match platform details. A teacher cannot change the plan.
- [ ] **PLAN02** Choose an eligible plan → dismiss then confirm, refresh → selected plan and limits persist. Smaller invalid options are unavailable; previously issued bills keep their price.
- [ ] **PLAN03** On a small test plan, fill the final student and teacher seats and try one more → helpful limit message. A student in two active batches counts once. Archive their last active batch → seat released.
- [ ] **PLAN04** Check custom plan contact links, no invoices, overdue, part-paid, paid and cancelled bills. Record payments from the platform console only; check the admin's refreshed invoice history.

## 12. Super-admin console

Use `/platform/login` in a separate browser. Plan edits and **Run billing now** can affect every tuition in this environment. Use a disposable database with a completed billable month for those tests.

- [ ] **PLAT01** Sign in with the platform test account → `/platform` opens. Check invalid login, protected pages while signed out, desktop/mobile tabs, theme toggle and sign-out. Tuition credentials do not grant console access.
- [ ] **PLAT02** Dashboard → compare tuition/student counts, collected and overdue totals. Open a waiting tuition, select the fee handler and approve; reject a different disposable request. Check updated queue and owner banner.
- [ ] **PLAT03** Open Needs attention rows for overdue, missing price, over-plan, unpaid read-only and suspended tuitions where fixtures exist → correct detail. Check empty states.
- [ ] **PLAT04** `/platform/tuitions` → search by name, link and owner. Combine with All, Pending, Active, Read-only and Overdue; clear search and compare mobile cards with desktop rows.
- [ ] **PLAT05** `/platform/tuitions/:id` → verify owner, student/teacher counts, price, debt and Bills / Settings / Activity tabs. Back returns to directory; stale link gives a recoverable missing state.
- [ ] **PLAT06** Tuition Settings → switch fee handler, choose a plan, revert to Automatic, set and clear custom price → verify enforcement and displayed price after reload. Invalid amounts must not save.
- [ ] **PLAT07** Suspend → dismiss then confirm → admin/teacher see read-only state, cannot change data. Reactivate → writes return. Verify a different tuition is unaffected.
- [ ] **PLAT08** `/platform/billing` → Bills → Unpaid, Overdue, Paid, Cancelled, All. Exercise Previous/Next and empty results → filter resets pagination and summary remains consistent.
- [ ] **PLAT09** Record a partial platform payment from Bills, complete it from tuition detail → correct remaining debt and totals. Test Cancel, zero and overpayment. Clearing overdue debt restores an unpaid suspension, not a manual one.
- [ ] **PLAT10** Cancel a bill → blank reason or dismiss leaves it intact. Supply reason → cancelled, no longer owed, activity recorded. Part-paid bills cannot be cancelled.
- [ ] **PLAT11** Prices → add/edit/remove disposable plan families and options, including limits and prices. Test duplicate names and invalid ranges. Save valid plans → public pricing and institute choices update, old bills do not.
- [ ] **PLAT12** Open a tuition waiting for a custom price → save price. Run billing twice for eligible history → one bill per tuition/period, correct price and due date; trial and zero-usage periods are not billed.
- [ ] **PLAT13** `/platform/analytics` → pick one tuition and inclusive From/To dates → Apply filters. Compare revenue, previous period, month-end counts, usage, ranking links and CSV with that tuition only. Try one day, partial months and reversed dates. Reset → all tuitions and default dates.
- [ ] **PLAT14** `/platform/activity` → verify newest-first actions, actor, time, tuition links, Previous/Next and empty state. Compare a tuition's Activity tab with the same actions.

## 13. Devices, accessibility and recovery

- [ ] **UX01** Run the smoke test on a real phone and desktop. Check 320, 390, 768 and 1366 px widths, landscape, long names, Indian currency and large balances → no page overflow, clipped text or unreachable actions.
- [ ] **UX02** Open search, check-in, add-class and payment sheets with the phone keyboard open → inputs, close, submit and last row remain reachable. Toasts and sticky actions do not cover bottom navigation.
- [ ] **UX03** Test light, dark and system appearance; reload after a change. Verify selected tabs, disabled controls, chart labels, error messages, status badges and printed receipts stay legible.
- [ ] **UX04** Keyboard only → Skip to content, Tab/Shift+Tab, Enter/Space, arrow keys and Escape → visible focus, correct order, focus returns after closing a dialog. Test 200% zoom and reduced motion.
- [ ] **UX05** With a screen reader, check labels for password visibility, icons, OTP digits, attendance P/A states, calendar dates, errors and notifications. Verify status is understandable without colour alone.
- [ ] **UX06** Compare different device and tuition timezones across midnight, month end and year end → class appears on the tuition day; due dates, payment dates, attendance and reports agree across roles.
- [ ] **UX07** On a slow/offline connection, open a list, save a form and reconnect → useful failure/retry state, no permanent skeleton or false success. Double-tap submit; check for duplicate records before retrying.
- [ ] **UX08** Use two disposable tuitions and teachers with different batches → compare Home, search, roster, notifications, reports, exports and student details. No unrelated people, contact details or payments appear.
- [ ] **UX09** Follow existing old teacher bookmarks for timetable, holidays, students, sessions, batch sheet and billing → current equivalent pages load or explain role restrictions.
- [ ] **UX10** Repeat core flows with a pilot-sized fixture (five institutes, about 200 students each) → check pagination, attendance during a busy class, fee reconciliation and shared-Wi-Fi session recovery. Record waits and errors separately from functional results.

## Run results

**Passed** ___ · **Failed** ___ · **Blocked** ___ · **Not run** ___ · **Build to retest** ___

For each exception record: **case ID · role/tuition · device/browser · steps and test data · expected vs actual · redacted screenshot or issue link · retest result**. Don't attach passwords, live invite/reset links, codes or personal details.

Stop the pilot for cross-institute data exposure, incorrect or lost attendance, incorrect balances, duplicate payments or unusable sign-in. Restore changed test settings and remove or archive disposable records where appropriate.

**Automated companion:** `pnpm test:e2e` runs [isolated Playwright journeys](../e2e/journeys.spec.ts) for session recovery and sign-out, student enrollment, attendance, payment approval, receipts and platform analytics. These cover parts of the checklist, not the entire manual pass. See [browser test setup](../README.md#playwright-browser-tests).
