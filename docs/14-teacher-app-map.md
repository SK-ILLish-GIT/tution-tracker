# 14 · Teacher app map (one home for everything)

Replaces the screen list in [13-design-guide.md](13-design-guide.md) where they differ. Decided with the owner: five bottom items, batches only (no separate student list), a **+** button on each tab, and the student side unchanged.

## The rule

Every kind of data has **one home**. Anywhere else it appears only as a small summary that opens the home. If a new screen would repeat something, it becomes a tab or a button instead.

## Navigation

Phone bottom bar: **Home · Classes · Batches · Fees · More**. Desktop sidebar: the same five, with More expanded (Notices, Settings).

| Item | Owns | Gets a **+** with |
|---|---|---|
| Home | nothing of its own (summary and shortcuts) | none |
| Classes | timetable, class screen, marking, check-in, cancel, holidays | Extra class · Add holiday |
| Batches | batches, their students, enrollment, student profile, monthly register, signup link | New batch · Add student to a batch |
| Fees | approvals, invoices, overdue, collection reports, receipts | Record a payment |
| More → Notices | post and read notices | Post notice |
| More → Settings | alert levels, due day, edit window, workspace profile, plan and billing | none |

## Where each current page goes

| Today | Becomes |
|---|---|
| Home | Home (summary) |
| Timetable | Classes (top of the tab) |
| Session (class) screen | Class screen, opened from Classes, Home or a batch |
| Holidays | **Add holiday** button in Classes; the list sits under it |
| Batches, Batch detail | Batches; batch has tabs **Students · Classes · Register · Details** |
| Batch monthly register | Batch → Register tab |
| Students directory | Gone. Students are reached through their batch, through search, or the **Not in a batch yet** card at the top of Batches (new signups waiting to be enrolled) |
| Fees | Fees with tabs **To approve · Invoices · Overdue · Reports** |
| Notices | More → Notices |
| Billing | Settings → Plan and billing |
| Settings | More → Settings |

## Pages

**Home** (phone: one column; desktop: two)
- Greeting, week strip (each day opens that day in Classes).
- Hero: next class that still needs marking → Class screen. Empty states: all done / no classes / getting started.
- Today list (read-only summary, each row opens the Class screen).
- Needs attention (only if something is): payment requests → Fees › To approve; students below the serious level, one row per batch → that batch's Students tab; past classes not marked → Classes.
- Money tiles → Fees. Latest notice → Notices.

**Classes**
- Week strip with class counts, previous/next week, Today.
- Day list: time, batch, status (Marked, Not marked, Cancelled, Holiday).
- **+** → Extra class (batch, date, time) · Add holiday (date, name, all batches or one).
- Holidays in this week show as a banner row with a remove action.

**Class screen**
- Header: batch, time, status. Primary action: Take attendance (open check-in with code) or Mark.
- Roster with large Present / Absent toggles, "Mark all present", swipe to mark; check-in list with Approve all.
- Menu: Cancel class (reason), Unlock if outside the edit window is not offered (it is locked).

**Batches**
- Top card: **Not in a batch yet · N** (opens a list; tap a student → pick a batch).
- Batch cards: name, days, student count, attendance bar, next class.
- **+** → New batch · Add student to a batch.
- Search at the top finds batches and students.

**Batch** (tabs)
- Students: roster with attendance %, fee status chip, add, withdraw, transfer; row opens the Student profile.
- Classes: upcoming and past classes of this batch; opens the Class screen.
- Register: the monthly grid, CSV export.
- Details: name, fee, admission fee, schedule, location, share signup link and QR, archive.

**Student profile** (opened from a batch row or search)
- Contact and guardian; per-batch attendance with the recent classes; fees: invoices, payments and receipts; actions: remind, record payment, withdraw, deactivate.

**Fees** (tabs)
- To approve: waiting payment requests, accept (with corrected amount) or reject.
- Invoices: filters by batch, month and status; row opens the invoice with Record payment and Remind.
- Overdue: defaulters with Remind.
- Reports: money by batch, method and month; CSV.
- Receipt: printable page, reached from an invoice.

**More → Notices**: list, post (to a batch or everyone), delete.
**More → Settings**: Attendance alerts · Fees · Classes · Workspace · Plan and billing (slab, this month's count, invoices owed to the platform).

## Flows (taps from Home)

| Goal | Path |
|---|---|
| Take attendance now | Hero button → mark → done (2) |
| Mark a missed class | Needs attention row → class → mark (3) |
| Enroll a new signup | Batches → Not in a batch yet → student → batch (4) |
| Approve a payment | Needs attention row → accept (2) |
| Check one student | Batches → batch → student (3) |
| Cancel tomorrow's class | Classes → day → class → Cancel (4) |
| Post a notice | More → Notices → + (3) |

## Student app (unchanged)

Home · Attendance · Fees · Notices. Home loses anything that repeats those tabs (it keeps next class, a small attendance ring, fee due banner, latest notice).

## Build order

1. **Navigation and moves:** new bottom bar and sidebar, route moves, redirects from old URLs, no behaviour change.
2. **Classes:** merge Timetable and Holidays, add the **+** sheet, rebuild the Class screen.
3. **Batches:** merge Students into Batches, batch tabs, Not in a batch yet, student profile.
4. **Fees:** tabs and the invoice view.
5. **More:** Notices, Settings with Plan and billing.
6. **Student polish** and removal of the old styles.

Needs small API additions: students not in any batch, a student profile endpoint, search.

## Status
Built: five-item navigation with redirects from old URLs; Classes (week, day list, + for extra class and holiday); Batches (cards, search, Not in a batch yet, + for new batch and add student, batch tabs, student profile); Fees tabs; More with Notices and Settings (Plan and billing). Not yet: the **+ Record a payment** on Fees and **+ Post notice** on Notices (both screens still have their own forms), a shadcn rebuild of the class marking screen, Home alert for students not in a batch.

## Update: no More menu
The phone bar is **Home · Classes · Batches · Fees · Notices** (no More). **Profile**, **Settings** and a light/dark switch live in the avatar menu at the top right, with Sign out below them. The Profile page is read-only for now.
