# 15 · A student in more than one tuition

Decided with the owner: one student can belong to several tuitions and sign in once. Teachers stay one-per-workspace. A "combined" view shows today's classes and fees across all of a student's tuitions. Existing students with the same email are linked automatically once their password proves it is them. A change to name, phone or guardian applies in every tuition.

## The idea

Each tuition keeps its own student row (`app_user`), so everything that keeps tuitions apart (row-level security, the token bound to one workspace, every query) stays exactly as it is. What is new is a **person id**: student rows that belong to the same person share a `person_id`. A person can switch between their rows.

```
person_id P
  ├─ app_user in Sharma Maths   (student)
  └─ app_user in Das Science    (student)
```

## Rules

- **Linking needs the password.** Two rows with the same email are linked only when one password verifies against both (at sign-in, at signup, or when joining while signed in). Knowing someone's email alone never links anything.
- **Joining while signed in** copies the current row's email, password hash and details into the new tuition and gives it the same `person_id`. No second password.
- **Sign-in without naming the tuition:** email and password are checked against every student row with that email; every row that matches is the person's tuitions. One match goes straight in; several go to the last used tuition (or the first) with the switcher open.
- **Switching** issues a fresh session for the sibling row. The new token is bound to the other tuition only, as any normal sign-in is.
- **Password reset** updates every row that shares the person id, and ends their sessions.
- **Profile edits** (name, phone, guardian name and phone) update every row with the person id.
- **Combined view** reads across the person's rows with the platform database role, in one small module (`people.ts`), always filtered by the person id taken from the verified token. Nothing else uses the platform role for students.
- **A tuition that is suspended or closed** stays in the list but is read-only or not enterable, as today.

## Build steps

1. Migration (person id), `people.ts`, sign-in without a tuition, signup and join linking, switch, tuitions list, reset sync, profile edit, combined overview. API tests for each, including that a student cannot reach a tuition they do not belong to and that unlinked same-email accounts stay separate.
2. Sign-in page: tuition optional. Student top bar: the switcher menu (tuitions, All my tuitions, Join another tuition).
3. Join page at `/<workspace>` for signed-in students; editable Profile page for students.
4. "All my tuitions" combined Home (today's classes and fees due, coloured by tuition).

## Not in scope

Teachers with several tuitions, email verification, merging two people by hand, and notifications across tuitions.

## Status
Built: migration 009, sign-in without a tuition, linking at sign-in and signup, switch, join, tuitions list, combined overview, shared profile edit, linked password reset. Front end: tuition switcher in the student top bar, one-tap Join on the tuition page, "All my tuitions" page at `/<workspace>/student/all`, editable student Profile. Not yet: the sign-in and sign-up pages still use the old styling.

## Next: profile first, then tuitions (decided)

A student creates **one profile** that belongs to no tuition. They add tuitions in two ways: the teacher's **link**, or the tuition's **code**. Joining a tuition is separate from being put in a **batch**, which only the teacher does.

Steps a student goes through:
1. **Profile** (name, phone, email, password). No tuition needed.
2. **Ask to join** a tuition by link or code. The teacher **approves** each request. Until then the student sees only what is public: the teacher's name, subject, contact number and the batches they teach. Nothing from inside the tuition.
3. **Member** once approved. They see notices addressed to everyone, and a note that the teacher will add them to a batch.
4. **In a batch** when the teacher enrolls them (as today).

Rules:
- **One code per tuition**: 8 easy-to-read characters, shown to the teacher in Settings, with a Reset that stops the old code working.
- A teacher can reject a request, and can remove a member.
- The per-tuition student row we have now becomes the **membership** (created on approval). The shared person id becomes the real **profile** with the sign-in details. Existing students are converted: each linked group becomes one profile, every other student gets a profile of their own.
- A student with no membership gets a sign-in that is not tied to any tuition. It opens only: profile, add a tuition (link or code), and the list of requests and tuitions.

## Fixes made while checking routes
- **Signed out after a quick page change:** a page change could cancel the reply carrying the new sign-in cookie, so the next page was refused. A just-rotated cookie now works once more for 20 seconds. Logout and password reset still end the session at once.
- **A student in two tuitions opening a link to the other one** was sent to sign-in. They are now switched to that tuition.
