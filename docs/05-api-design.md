# 05 · API Design (draft)

> **Clarified:** 1 institute = 1 teacher. Endpoints marked "admin" or "owner" are all used by the same teacher. `POST /teachers/invite` and `GET /teachers` are not needed in the MVP.

Base path `/api/v1`. JSON. Auth via access token; tenant and role come from the token. List endpoints take `?page&pageSize` (pageSize max 100). Errors: `{ "error": { "code", "message", "details?" } }` with proper HTTP status (400, 401, 403, 404, 409, 422).

## Auth
| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | `/institutes` | public | Teacher registers; creates a `pending` workspace awaiting super-admin approval |
| GET | `/public/institutes/:slug` | public | Teacher's basic profile (name, subject, phone) for the signup page; only for approved workspaces |
| POST | `/auth/login` | public | Email + password |
| POST | `/auth/refresh` | any | Rotate tokens |
| POST | `/auth/logout` | any | Revoke refresh token |
| POST | `/auth/forgot-password`, `/auth/reset-password` | public | Reset by email link |
| POST | `/auth/student-signup` | public | Body includes institute slug/code |
| POST | `/auth/accept-invite` | public | Teacher sets password from invite |

## Users
| Method | Path | Who |
|---|---|---|
| POST | `/teachers/invite` | admin |
| GET | `/teachers` | admin |
| GET | `/students?q=` | admin, teacher (search for enrollment) |
| GET/PATCH | `/me` | any |
| PATCH | `/users/:id/status` | admin |

> **As built (Phase 1):** money fields are integer paise; dates are `YYYY-MM-DD`; weekdays are 0 = Sunday. `GET /students` supports `q`, `status`, `notInBatch`, `page`, `pageSize`. `POST /batches`, `PUT /batches/:id/schedule`, enrollment and transfer responses include `warnings: [{ code: "SCHEDULE_CLASH", ... }]`. Also built: `PATCH /students/:id/status`, `GET/POST/DELETE /holidays`, `GET /batches/:id/sessions`. A student may use `GET /batches`, `GET /batches/:id` and `GET /batches/:id/sessions` for batches they are enrolled in. A pending (unapproved) workspace gets `403 INSTITUTE_NOT_APPROVED` on writes.

## Batches & schedule
| Method | Path | Who |
|---|---|---|
| POST | `/batches` | teacher, admin |
| GET | `/batches` | role-filtered |
| GET/PATCH | `/batches/:id` | owner teacher, admin |
| POST | `/batches/:id/archive` | owner, admin |
| PUT | `/batches/:id/schedule` | owner, admin (replaces rules, regenerates future sessions) |

## Enrollment
| Method | Path | Who |
|---|---|---|
| POST | `/batches/:id/enrollments` | owner, admin — `{ studentId, feeOverride?, discountAmount?, feeNote? }` |
| GET | `/batches/:id/enrollments` | owner, admin |
| PATCH | `/enrollments/:id` | owner, admin (fee override) |
| POST | `/enrollments/:id/withdraw` | owner, admin |
| POST | `/enrollments/:id/transfer` | owner, admin — `{ toBatchId }` |

> **As built (Phase 2):** `GET /sessions/:id` returns the class and its roster (teacher). `PUT /sessions/:id/attendance` takes `{ marks: [{ enrollmentId, status }] }` and is also how one student is flipped after approval, so there is no separate `/attendance/:id/confirm`. `POST /sessions/:id/checkin/open|close|approve-all`, `POST /sessions/:id/checkin { code }` (student), `POST /sessions/:id/cancel`, `POST /batches/:id/sessions { startsAt, durationMin }` (extra class), `GET /sessions/today`, `GET /me/attendance`, `GET /batches/:id/attendance-summary?month=YYYY-MM`. Errors: `SESSION_NOT_STARTED`, `SESSION_CANCELLED`, `EDIT_WINDOW_CLOSED` (403), `CHECKIN_CLOSED` (409), `INVALID_CODE` (400), `RATE_LIMITED` (429), `HAS_ATTENDANCE` (409).

## Sessions & attendance
| Method | Path | Who |
|---|---|---|
| GET | `/batches/:id/sessions?from&to` | owner, admin, enrolled student |
| POST | `/batches/:id/sessions` | owner — extra session |
| POST | `/sessions/:id/cancel` | owner, admin |
| GET | `/sessions/:id/attendance` | owner, admin |
| PUT | `/sessions/:id/attendance` | owner (edit window), admin — bulk `[ { enrollmentId, status } ]` |
| POST | `/sessions/:id/checkin/open` | owner — generates the 6-digit code, returns it with the window |
| POST | `/sessions/:id/checkin` | student — `{ code }`; rate-limited, adds them to the check-in list |
| GET | `/sessions/:id/checkin/list` | owner — students who entered the code so far |
| POST | `/sessions/:id/checkin/close` | owner — closes the window manually |
| POST | `/sessions/:id/checkin/approve-all` | owner — approves the whole list; everyone else enrolled becomes Absent |
| POST | `/attendance/:id/confirm` | owner, admin — approve or flip one student from the list UI |
| POST | `/holidays` | admin — institute-wide; teacher — own batch |
| GET | `/holidays?from&to` | any |
| POST | `/enrollments/:id/remind` | owner teacher — send a fee reminder |
| GET | `/students/:id/attendance?batchId&month` | admin, owner teacher, self |
| GET | `/batches/:id/attendance-summary?month` | owner, admin |

> **As built (Phase 3):** `GET /me/invoices` (student, with `summary { outstanding, overdue, credit }`), `POST /invoices/:id/claims`, `POST /claims/:id/withdraw` (student); `GET /invoices` (filters `status` incl. `overdue`, `batchId`, `studentId`, `month`, paging), `GET /invoices/:id`, `GET /claims?status=`, `POST /claims/:id/accept { amount? }`, `POST /claims/:id/reject { reason }`, `POST /invoices/:id/payments`, `POST /invoices/:id/void { reason }`, `GET /payments/:id/receipt` (teacher; student for their own); reports `GET /reports/fees/summary`, `/reports/defaulters?batchId&minMonthsOverdue`, `/reports/collection?month&groupBy=batch|method`. Money is integer paise. Errors: `CLAIM_PENDING`, `INVOICE_CLOSED`, `ALREADY_DECIDED`, `HAS_PAYMENTS`, `FUTURE_DATE`. A payment is applied to the chosen invoice first, then the student's oldest unpaid invoices, then kept as credit. Not built: `POST /enrollments/:id/remind` (Phase 4, with notifications).

## Fees
| Method | Path | Who |
|---|---|---|
| GET | `/invoices?status&batchId&month&studentId` | role-filtered |
| GET | `/invoices/:id` | owner teacher, admin, student self |
| POST | `/invoices/:id/claims` | student — `{ amount, method, reference?, note?, paidOn }` |
| GET | `/claims?status=pending&batchId` | owner teacher, admin |
| POST | `/claims/:id/withdraw` | student — only while pending |
| POST | `/claims/:id/accept` | owner teacher, admin — optional `{ amount }` to correct the received amount; second pending claim on the same invoice returns 409 |
| POST | `/claims/:id/reject` | owner teacher, admin — `{ reason }` |
| POST | `/invoices/:id/payments` | owner teacher, admin — record in-person payment |
| POST | `/invoices/:id/void` | admin — `{ reason }` |
| GET | `/payments/:id/receipt` | owner, admin, student self (P1) |
| GET | `/reports/fees/summary?month` | admin (all), teacher (own) |

> **As built (Phase 4):** `POST /notices { batchId?, title, body }`, `GET /notices?batchId&page&pageSize`, `DELETE /notices/:id`; `GET /notifications?unread=1&limit` (returns `unreadCount`), `POST /notifications/:id/read`, `POST /notifications/read-all`; `POST /invoices/:id/remind` (teacher; `REMINDED_RECENTLY` when sent within a day); `GET /reports/low-attendance`; `GET /reports/attendance-sheet?batchId&month=YYYY-MM[&format=csv]`; `format=csv` is also supported on `GET /invoices`, `/reports/defaulters` and `/reports/collection`. Notifications carry `{ title, body, link }`; `link` is a path under `/<workspace>/app`. The reminder is per invoice (not `/enrollments/:id/remind` as first drafted).

## Notices & notifications
| Method | Path | Who |
|---|---|---|
| POST | `/notices` | teacher (own batch), admin |
| GET | `/notices?batchId` | role-filtered |
| GET | `/notifications?unread` | any |
| POST | `/notifications/:id/read`, `/notifications/read-all` | any |

## Reports / audit
| Method | Path | Who |
|---|---|---|
| GET | `/reports/dashboard` | admin / teacher variant |
| GET | `/reports/low-attendance` | admin, teacher (own batches) |
| GET | `/reports/attendance-sheet?batchId&month` | admin, owner teacher |
| GET | `/reports/defaulters?batchId&monthsOverdue` | admin, owner teacher |
| GET | `/reports/collection?month&groupBy=teacher\|batch\|method` | admin (all), teacher (own) |
| GET | `/audit-log?entity&entityId` | teacher (own workspace), for the history panel on each record |

## Platform (super-admin only, separate auth realm `/api/v1/platform`)
| Method | Path | Purpose |
|---|---|---|
| POST | `/platform/auth/login` | Super-admin login |
| GET | `/platform/institutes` | List with status, counts, slab |
| POST | `/platform/institutes/:id/approve`, `/reject` | Approve or reject a new teacher's registration |
| POST | `/platform/institutes/:id/suspend`, `/reactivate` | Suspend or reactivate |
| PATCH | `/platform/institutes/:id/subscription` | Trial, custom price |
| GET/POST/PATCH | `/platform/slabs` | Manage slabs |
| GET | `/platform/invoices?status&period` | Platform invoices |
| POST | `/platform/invoices/:id/payments` | Record platform payment |
| GET | `/institute/billing` | Institute admin: own slab, count, invoices (P0) |

Institute URLs use a path prefix: `app.com/<slug>`. The slug is resolved to the tenant at login/signup; after that the tenant comes from the token. Suspended institutes get `403 INSTITUTE_READ_ONLY` on every write endpoint.

## Support
| Method | Path | Who |
|---|---|---|
| POST | `/support/tickets` | teacher — contact form |
| GET | `/platform/support/tickets` | super-admin |

## Idempotency & concurrency
- Claim accept/reject: transition only from `pending`; second decision returns 409.
- Bulk attendance PUT is idempotent (upsert on `(session_id, enrollment_id)`).
- Enroll twice returns 409.
- Invoice and session generation are safe to re-run (unique keys).

## Security notes
- Ownership check on every `:id` route, in addition to RLS.
- Student can only claim against their own invoices, and only while not already `paid` or `void`.
- Check-in only inside the open window and only for enrolled students.
