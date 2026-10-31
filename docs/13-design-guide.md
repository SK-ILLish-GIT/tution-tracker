# 13 · Design Guide (Phase 6)

The functionality is done. This guide sets how it should **look, feel and be organised**, using **shadcn/ui**. It records every design decision made with you, so the rebuild has one source of truth. Nothing here is built yet.

## 1. The decisions

| Area | Decision |
|---|---|
| Who it is for | **Phones first for both teachers and students.** Desktop is a real second target (fees, reports, bulk work), not an afterthought |
| Look | **Clean and neutral** (shadcn default) with a **blue** accent, **soft and roomy**: large radius, big touch targets, plenty of space |
| Font | **Inter** |
| Styling engine | **Tailwind CSS 3** with shadcn/ui, so older Android phones (Chrome 90+) still show a proper page. Tailwind 4 needs 2023-era browsers; revisit when you know your students' phones |
| Theme | Light and dark, chosen from the profile menu, defaulting to the device setting |
| Phone navigation | **Bottom bar + a "More" menu** |
| Desktop navigation | **Left sidebar** (collapsible) |
| Tone | **Friendly, short, with a few emojis** (rules in section 7) |
| Motion | **Lively but small**: celebratory touches on success; always off when the device says "reduce motion" |
| Migration | **Screen by screen**, the app working at every step. Order: shell → teacher daily loop → student → fees, batches, students → notices, billing, super-admin |
| Super-admin console | **Kept plain for now** (new colours and components only; design effort goes to teacher and student) |
| Review | This guide, then **build the shell and review it in the browser** on phone and laptop before the next screens |

## 2. The shell (what is always there)

### Teacher, phone
```
┌──────────────────────────────┐
│ ☰?  Workspace name   🔍 🔔 ◯ │  top bar: search, notifications, profile avatar
├──────────────────────────────┤
│                              │
│        screen content        │
│                              │
├──────────────────────────────┤
│  Home  Attendance  Fees  More│  bottom bar (4 tabs, big targets)
└──────────────────────────────┘
```
- **Bottom tabs:** Home · Attendance · Fees · **More**.
- **More** opens a bottom sheet: Batches · Students · Timetable · Notices · Holidays · Billing · Share signup link · Settings.
- The Fees tab shows a small count badge when payment requests are waiting.

### Teacher, desktop
A collapsible **left sidebar**: Home · Attendance · Timetable · Batches · Students · Fees · Notices · Holidays · Billing, with the workspace name on top and the profile menu at the bottom. The top bar keeps search, notifications and **breadcrumbs** (for example Batches › Class 10 Maths › Attendance).

### Student, phone
**Home · Attendance · Fees · Notices**, with the bell and profile in the top bar. No More menu: a student has only these four things. On desktop the same four sit in the sidebar.

### Shared parts
- **Profile menu** (initials avatar): who you are, theme (Light / Dark / Device), sign out. Teachers also see Share signup link and Billing.
- **Notifications:** a popover on desktop, a full-height sheet on phone, with "See all" for a page.
- **Search / command palette** (teacher): press ⌘/Ctrl+K or tap the search icon. It finds **students** (by name, email or phone) and **batches**. Pages and actions are not included.
- **Toasts** for results ("Payment recorded ✅"), with form mistakes shown next to the field. Attendance changes offer no Undo (not asked for).

## 3. Screens

### Teacher
- **Home:** leads with **today's classes** as a timeline. The next class is a large card with a big **Take attendance** button. Below it, a short **Needs attention** list (payment requests waiting, classes not marked, low attendance) and two money tiles (to collect, collected this month). New teachers see the **Getting started checklist** here until done: create a batch → share signup link → enroll students → take first attendance.
- **Attendance** (the tab and the class screen): the tab lists today's classes and any unmarked past classes. Opening a class gives the marking screen:
  - a **student list with big Present / Absent toggles** (swipe stays as a shortcut);
  - **pinned top bar:** counts (Present / Absent / Not marked) and the check-in code, or **Start check-in**;
  - **pinned bottom bar** in thumb reach: **Mark all present** and **Approve list**;
  - the code is shown very large for the room; the list updates live as students check in.
- **Timetable:** a **week strip** (Mon–Sun) across the top; tap a day to see that day's classes as cards; tap a class to open it.
- **Batches:** a card list. A batch opens on **tabs: Overview · Students · Classes · Attendance · Settings.** Overview has the schedule, fee, location and a **trend chart** of attendance by week; Students has add (side panel) and per-student fee terms; Classes lists upcoming and past with cancel and extra class; Attendance is the monthly register with CSV; Settings is edit, archive.
- **Students:** a card list (phone) or data table (desktop) with search. A student opens a **profile page** showing **attendance % per batch with recent classes, fees (due, paid, receipts, Record payment, Remind), and contact buttons** to call or WhatsApp the student and the guardian.
- **Fees:** money totals pinned on top, then **tabs: To approve · Invoices · Overdue · Collected.** "To approve" carries a count badge. "Collected" has the **bar chart by month** and the CSV buttons. Invoices and Overdue are cards on phone and **data tables** (sort, filter, row actions) on desktop.
- **Notices:** a list with a **Post notice** side panel (bottom sheet on phone) and a choice of batch or everyone.
- **Holidays, Billing:** same system, simple lists.
- **Share signup link:** a card with **Copy**, **WhatsApp** and a **QR code** students can scan in class. It lives in the checklist, the More menu / profile menu and the Students page header.

### Student
- **Home:** a **Next class hero card** (subject, time, place, countdown). When the teacher opens check-in it turns into the code entry. Below: attendance ring with streak per batch, **batch cards** (schedule, location, and **call / WhatsApp the teacher**), and the latest notices.
- **Code entry:** **six separate boxes** (numeric keypad opens, paste works, submits itself on the sixth digit).
- **Attendance:** a ring and streak per batch plus the recent classes list.
- **Fees:** what is due as cards, "I paid" in a bottom sheet, request status and rejection reasons, receipts.
- **Notices:** a simple list.
- A due or overdue fee shows as a short banner at the top of Home; it was not chosen as a full component, so it stays a plain notice.

### Public and sign-in pages
- **Student pages are teacher-branded.** `/<workspace>` shows the teacher's name, subject and phone prominently (with initials avatar), and holds **Sign up** and **Sign in** for students, so a student never needs to type the workspace name.
- **Teacher pages** (register, sign in, forgot and reset password) stay simple: a centred card.

### Super-admin
Unchanged layout; recoloured with the new theme and components only.

## 4. Components

### From shadcn/ui (installed as needed)
`button` · `card` · `badge` · `tabs` · `sheet` (side panel on desktop) · `drawer` (bottom sheet on phone) · `dialog` and `alert-dialog` (desktop confirmations) · `sidebar` · `dropdown-menu` · `popover` · `command` · `avatar` · `table` + TanStack Table (data tables) · `input`, `textarea`, `select`, `checkbox`, `switch`, `radio-group`, `label` · `form` (React Hook Form + zod) · `input-otp` · `calendar` · `skeleton` · `sonner` (toasts) · `tooltip` · `separator` · `scroll-area` · `progress` · `chart` (Recharts) · `breadcrumb` · `toggle-group` · `alert` · `collapsible`.

### Our own composites (built from the above, in `components/app`)
| Component | Purpose |
|---|---|
| `PageHeader` | Title, breadcrumbs, primary action; the same on every screen |
| `StatTile` | A big number with a label (money, counts) |
| `StatusBadge` | The one place status colour is decided (see section 6) |
| `EmptyState` | Icon, friendly sentence, one call-to-action button |
| `ResponsiveList` | Cards on phone, a data table on desktop, from one column definition |
| `ConfirmAction` | Replaces the browser pop-ups: sheet on phone, dialog on desktop, with a reason field when needed |
| `Money` | Formats paise as ₹ everywhere |
| `AttendanceRow` | The big Present / Absent toggle row with swipe |
| `AttendanceRing` | Circular % with the streak |
| `NextClassCard`, `BatchCard`, `WeekStrip` | Home cards and the timetable strip |
| `SignupLinkCard` | Copy, WhatsApp and QR |
| `OnboardingChecklist` | The getting-started card |
| `CodeEntry` | The six-box check-in input |
| `ProfileMenu`, `NotificationBell`, `CommandPalette`, `BottomNav`, `MoreSheet`, `AppSidebar` | The shell |

### New small API endpoints the new screens need
`GET /timetable?from&to` (classes across batches) · `GET /batches/:id/attendance-trend` (weekly %) · `GET /reports/collection-by-month` (the bar chart) · `GET /students/:id/profile` (attendance per batch, fees and contacts in one call) · an onboarding status (derived from existing data). All teacher-only and tenant-scoped like the rest.

## 5. How it is separated (segregation)

**By role, then feature**, so "who sees what" is visible in the folders.

```
apps/web/src/
  app/
    (public)/                    login, register, forgot/reset password
    [workspace]/
      page.tsx                   teacher-branded student sign-up and sign-in
      teacher/                   layout.tsx = teacher shell (sidebar, bottom bar, search)
        page.tsx                 Home
        attendance/  timetable/  batches/  students/  fees/  notices/  holidays/  billing/
      student/                   layout.tsx = student shell
        page.tsx  attendance/  fees/  notices/
    platform/                    super-admin (plain)
  components/
    ui/                          shadcn primitives, generated, not edited by feature work
    shell/                       sidebar, bottom nav, more sheet, profile menu, bell, command palette
    app/                         our composites (section 4)
  features/
    teacher/{home,attendance,timetable,batches,students,fees,notices,billing,onboarding}/
    student/{home,attendance,fees,notices}/
    shared/{notifications,receipts}/
  lib/                           api client, auth, formatting, config (as today)
```
- A route file is thin: it picks the layout and renders one component from `features/`.
- `features/teacher` never imports from `features/student` and vice versa; what both need goes in `components/app` or `features/shared`.
- Colours, radius and fonts exist **once**, in the theme variables (section 6). No screen sets its own colours.
- shadcn files in `components/ui` stay as generated so they can be updated.

### Web addresses
| Today | New |
|---|---|
| `/<workspace>/app` | `/<workspace>/teacher` (teachers) or `/<workspace>/student` (students) |
| `/<workspace>/app/batches/...` | `/<workspace>/teacher/batches/...` |
| `/<workspace>/app/sessions/<id>` | `/<workspace>/teacher/attendance/<id>` |
| `/<workspace>/app/fees`, `/notices`, `/attendance`, `/billing`, `/holidays`, `/students`, `/receipts/<id>` | same names under `/teacher/` or `/student/` |

Old `/<workspace>/app/...` links **redirect** to the right place for the signed-in role, so nothing already shared breaks. Notification links (stored as `/fees`, `/notices`, `/billing`, …) are resolved by role in the bell, so existing notifications keep working.

## 6. Design tokens

- **Theme:** shadcn "neutral" base with **primary = blue**; status colours as separate tokens (below); **radius 0.9rem** (soft); spacing one step roomier than shadcn's default.
- **Touch targets:** at least **44 × 44 px** for anything tapped on a phone (the current minimum is 24 px). The bottom bar and attendance toggles are larger.
- **Status colours** (always a word or icon with the colour, never colour alone), as soft filled badges:
  - green: Present, Paid, Active, Approved
  - amber: Due, Waiting for approval, Part paid, Pending
  - red: Absent, Overdue, Rejected
  - grey: Cancelled, Inactive, Not marked
  - blue: information (new, today)
- **Contrast:** every text and component-edge pairing in light and dark is computed against WCAG (4.5:1 text, 3:1 edges) with the script used in Phase 5, **before** the theme is accepted. The current input-border fix (`--control-border`) is carried across.
- **Dark mode:** shadcn's `.dark` class, driven by `next-themes` (device by default, override in the profile menu).
- **Font:** Inter via `next/font`, self-hosted, so the content policy (`font-src 'self'`) keeps working. Indian-language names render in the phone's own fallback font.

## 7. Words, emojis and motion

- **Voice:** warm, short, plain. "Nice, everyone's marked ✅", "No classes today 🎉", "Payment waiting for you".
- **Emoji rules:** at most one per message, **never the only carrier of meaning**, and hidden from screen readers (`aria-hidden`) with the words alongside. None in error messages, money amounts or legal text.
- **Motion:** sheets slide, toasts fade, success shows a small check animation (for example "all marked"), the attendance ring fills once. Everything is switched off by `prefers-reduced-motion`.

## 8. Build plan (screen by screen, always working)

Each step ends with: lint, typecheck, the existing 185 tests, a production build, the contrast script, the structure audit used in Phase 5, a check at 360 px wide, and a look in the browser.

| Step | What | You review |
|---|---|---|
| **6a Shell and theme** | Add Tailwind 3 and shadcn beside the current styles; theme tokens; teacher and student shells (sidebar, bottom bar, More sheet, profile menu, theme switch, notification popover/sheet); the new URL map with redirects; first screens move inside the shell unchanged | Open it on your phone and laptop; this is the biggest change to how it feels |
| **6b Teacher daily loop** | Home (today timeline, needs-attention, tiles, checklist), the Attendance tab, the class marking screen, share link and QR | Take a class on your phone |
| **6c Student** | Branded sign-up and sign-in, Home with hero card, six-box code entry, attendance ring, batch cards, Attendance, Fees, Notices | Check in as a student on a phone |
| **6d Money and people** | Fees tabs and data tables, Batches (tabs), Students and the profile page, command palette, timetable, charts | Run a fee cycle |
| **6e The rest** | Notices, Holidays, Billing, super-admin recolour, remove the old CSS and the old routes | Final pass |

The API and its 185 tests do not change except for the small new endpoints in section 4. The old styles are deleted only at 6e, once nothing uses them.

## 9. Risks and things to know

- **Tailwind 3 is the older line.** It was chosen so older phones work; if you later learn students' phones are recent, moving to 4 is a contained change.
- **New dependencies** (Tailwind, Radix, Recharts, TanStack Table, cmdk, vaul, sonner, react-hook-form, input-otp, react-day-picker, a QR library, next-themes) add weight and surface to audit. Charts are loaded only on the screens that use them. Run `pnpm audit --prod` after each step.
- **Content policy:** the shell's pop-ups render inside the page (Radix portals), which the current policy allows. Anything new (a font, an image host, an analytics script) would need the policy changed deliberately.
- **No new PWA install prompt** (not chosen): it stays a normal website.
- **Emojis** need the screen-reader rule above or they will be read aloud as clutter.
- **Student notes** are still out of scope, so the student profile has none.
- **Swipe** stays only as a shortcut on the attendance list; the toggles are the main control, so nothing depends on a gesture.

## 10. Assumptions I made (change if wrong)
- The teacher's **Attendance** tab is "today's classes plus classes still unmarked", not a history of every class (history is the batch's Attendance tab).
- The student's fee reminder banner is a plain notice, not a separate component.
- The command palette is **teacher-only**.
- The Timetable page is teacher-only; students see their next class on Home.
- Platform pages keep their current layout, so they are the last thing recoloured.

## Settings page (added in 6b)
Under More: **Attendance alerts** (warning % and serious %, default 75 and 50), **Fees** (due day, 1–28, applies to new invoices), **Classes** (days attendance stays editable, 0–60) and **Workspace** (name, subject, contact phone). API: `GET`/`PATCH /api/v1/settings` (teacher only, audited). The Home "Needs attention" row counts students below the *serious* level, one row per batch.
