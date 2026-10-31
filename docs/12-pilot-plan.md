# 12 · Pilot Plan

A small, supervised first run with **1–3 teachers you know**, as set out in the roadmap. The aim is to learn what is confusing or missing with real classes and real fees, before onboarding the rest toward 50.

## Before anyone is invited (you)
- [ ] Deploy to the real server and walk through `docs/11-operations.md`. Confirm `GET /api/v1/health/ready` is OK.
- [ ] **Send a real password-reset email** from the server and click the link. This is the one thing that has only been tested against a log, not a mail server.
- [ ] Take a backup, run `ops/restore-drill.sh` against it, and keep a copy off the server.
- [ ] Re-run the load test (`docs/10-performance.md`) on the real hosting and note the result.
- [ ] Create the super-admin (`pnpm db:seed` with your own email and a long password) and sign in at `/platform/login`.
- [ ] Decide where teachers get help (the plan was a help page plus a contact form; none is built, so give a phone number or email for the pilot).
- [ ] Check the slab prices in Platform → Billing and set a custom price for any pilot teacher you want to treat differently (for example free during the pilot).

## Onboarding each teacher
1. They register at `/register`; you approve them in Platform → Teachers.
2. Sit with them (or call) while they create a batch with its real weekly schedule and fee, and add the holidays they already know.
3. They share their sign-up link (`/<their-workspace-name>`) with their students; students sign up; the teacher enrolls them from the batch page.
4. **Run their first real class together:** start check-in, show the code, students enter it, approve the list. This is the most important moment to watch.
5. After the first day, check that fees show the right amounts; after the first week, that a payment request goes through, is approved, and the receipt looks right.

## What to watch each day
- The API log failure lines listed in the operations guide.
- Platform → Teachers: new sign-ups waiting for approval.
- Anything a teacher tells you they could not do or did not understand. Write it down in their words.

## Questions to ask after two weeks
- Did taking attendance feel faster than your old way? What slowed you down?
- Did students manage to check in on their own? What went wrong?
- Were the fee amounts, due dates and "I paid" requests clear to students?
- Did you ever need something the app does not do (homework, tests, messaging parents, a different fee rule)?
- Would you pay the slab price? Is anything in the price or the free first month confusing?

## Go / no-go for opening to more teachers
**Go** when all of these hold for two weeks:
- No data from one teacher was ever visible to another (the tests cover this; ask pilot teachers to report anything odd).
- No lost or wrong attendance or fee records that the app caused.
- A class can be taken in under a minute with the code, by most students.
- The backup ran daily and the restore drill still passes.
- Both teachers say they would keep using it.

**Stop and fix first** if a payment amount was wrong, a student saw someone else's information, an invoice was missed or doubled, or a teacher lost work.

## If something goes wrong
- Make the affected workspace read-only (Platform → Teachers → Suspend) so nothing more is changed while you look.
- Restore from the last backup only as a last resort (you lose everything since it); first look at the audit history on the affected record, which shows who changed what and when.
- Tell the teacher plainly what happened and what you are doing.

## What the pilot will not answer
Anything about 50 teachers at once (that is what the load test is for), email delivery at volume, and online payment (not built).
