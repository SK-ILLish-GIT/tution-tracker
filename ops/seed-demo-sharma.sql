-- Demo data for the local "sharma-maths" workspace: more batches and students, June–October 2026
-- history (sessions, attendance, invoices, payments, notices) and two weeks of upcoming classes.
-- Run as the database owner:  psql "$ADMIN_DATABASE_URL" -X -f ops/seed-demo-sharma.sql
-- Students are firstname.lastname@example.com; they share the password of student@demo-shell.test (copied hash).
-- Run it once: it adds rows and does not check for earlier runs of itself.
\set ON_ERROR_STOP on
BEGIN;
SELECT setseed(0.42);

CREATE TEMP TABLE ctx AS
SELECT i.id AS inst, u.id AS teacher,
       (SELECT password_hash FROM app_user WHERE email = 'student@demo-shell.test') AS pw
FROM institute i JOIN app_user u ON u.institute_id = i.id AND u.role = 'teacher'
WHERE i.slug = 'sharma-maths';

-- Batches -------------------------------------------------------------------------------------
UPDATE batch SET start_date = '2026-06-01'
 WHERE institute_id = (SELECT inst FROM ctx) AND name = 'Class 10 Maths';
INSERT INTO schedule_rule (institute_id, batch_id, weekday, start_time, duration_min)
SELECT inst, b.id, 3, '17:00', 60 FROM ctx, batch b
 WHERE b.institute_id = inst AND b.name = 'Class 10 Maths'
   AND NOT EXISTS (SELECT 1 FROM schedule_rule r WHERE r.batch_id = b.id AND r.weekday = 3);

INSERT INTO batch (institute_id, owner_teacher_id, name, subject, location, start_date, monthly_fee, admission_fee)
SELECT inst, teacher, v.name, v.subject, v.location, '2026-06-01', v.fee, v.adm
FROM ctx, (VALUES
  ('Class 9 Science', 'Science', 'Room 2', 120000::bigint, NULL::bigint),
  ('Class 12 Maths', 'Mathematics', 'Main hall', 200000, 50000),
  ('Class 8 English', 'English', 'Room 1', 80000, NULL)
) v(name, subject, location, fee, adm)
WHERE NOT EXISTS (SELECT 1 FROM batch b WHERE b.institute_id = inst AND b.name = v.name);

INSERT INTO schedule_rule (institute_id, batch_id, weekday, start_time, duration_min)
SELECT inst, b.id, v.wd, v.t::time, v.d
FROM ctx JOIN batch b ON b.institute_id = inst
JOIN (VALUES
  ('Class 9 Science', 2, '16:00', 60), ('Class 9 Science', 4, '16:00', 60),
  ('Class 12 Maths', 1, '18:30', 90), ('Class 12 Maths', 3, '18:30', 90), ('Class 12 Maths', 5, '18:30', 90),
  ('Class 8 English', 6, '10:00', 90)
) v(name, wd, t, d) ON v.name = b.name
WHERE NOT EXISTS (SELECT 1 FROM schedule_rule r WHERE r.batch_id = b.id);

-- Students ------------------------------------------------------------------------------------
CREATE TEMP TABLE stu (email text, full_name text, phone text, guardian text);
INSERT INTO stu VALUES
 ('rohan.mehta@example.com','Rohan Mehta','9810000001','Sunita Mehta'),
 ('priya.nair@example.com','Priya Nair','9810000002','Suresh Nair'),
 ('aman.verma@example.com','Aman Verma','9810000003','Kavita Verma'),
 ('sneha.iyer@example.com','Sneha Iyer','9810000004','Lakshmi Iyer'),
 ('karan.singh@example.com','Karan Singh','9810000005','Harpreet Singh'),
 ('diya.patel@example.com','Diya Patel','9810000006','Nisha Patel'),
 ('arjun.reddy@example.com','Arjun Reddy','9810000007','Venkat Reddy'),
 ('meera.joshi@example.com','Meera Joshi','9810000008','Anil Joshi'),
 ('vihaan.gupta@example.com','Vihaan Gupta','9810000009','Rekha Gupta'),
 ('ananya.das@example.com','Ananya Das','9810000010','Subir Das'),
 ('ishaan.khan@example.com','Ishaan Khan','9810000011','Farah Khan'),
 ('tara.menon@example.com','Tara Menon','9810000012','Gopal Menon'),
 ('yash.kulkarni@example.com','Yash Kulkarni','9810000013','Madhuri Kulkarni'),
 ('zoya.ali@example.com','Zoya Ali','9810000014','Imran Ali');

INSERT INTO app_user (institute_id, role, email, password_hash, full_name, phone, guardian_name, guardian_phone, created_at)
SELECT inst, 'student', s.email, pw, s.full_name, s.phone, s.guardian, s.phone, '2026-06-01'
FROM ctx, stu s
WHERE NOT EXISTS (SELECT 1 FROM app_user u WHERE u.institute_id = inst AND u.email = s.email);

-- Enrollments: email, batch, joined, left, fee override, discount, attendance rate -------------
CREATE TEMP TABLE enr_in (email text, batch text, joined date, left_on date, fee_override bigint, discount bigint, rate numeric);
INSERT INTO enr_in VALUES
 ('rohan.mehta@example.com','Class 10 Maths','2026-06-01',NULL,NULL,NULL,0.95),
 ('priya.nair@example.com','Class 10 Maths','2026-06-01',NULL,NULL,NULL,0.90),
 ('aman.verma@example.com','Class 10 Maths','2026-07-06',NULL,NULL,20000,0.58),
 ('sneha.iyer@example.com','Class 10 Maths','2026-08-03',NULL,NULL,NULL,0.88),
 ('karan.singh@example.com','Class 9 Science','2026-06-01',NULL,NULL,NULL,0.93),
 ('diya.patel@example.com','Class 9 Science','2026-06-01',NULL,NULL,NULL,0.85),
 ('arjun.reddy@example.com','Class 9 Science','2026-07-01',NULL,100000,NULL,0.70),
 ('meera.joshi@example.com','Class 9 Science','2026-08-03','2026-09-18',NULL,NULL,0.80),
 ('vihaan.gupta@example.com','Class 9 Science','2026-09-01',NULL,NULL,NULL,0.92),
 ('ananya.das@example.com','Class 9 Science','2026-09-01',NULL,NULL,NULL,0.96),
 ('ishaan.khan@example.com','Class 12 Maths','2026-06-01',NULL,NULL,NULL,0.94),
 ('tara.menon@example.com','Class 12 Maths','2026-06-01',NULL,NULL,NULL,0.97),
 ('yash.kulkarni@example.com','Class 12 Maths','2026-07-06',NULL,NULL,NULL,0.83),
 ('zoya.ali@example.com','Class 12 Maths','2026-08-03',NULL,NULL,NULL,0.90),
 ('rohan.mehta@example.com','Class 12 Maths','2026-09-07',NULL,NULL,NULL,0.88),
 ('priya.nair@example.com','Class 8 English','2026-06-01',NULL,NULL,NULL,0.91),
 ('diya.patel@example.com','Class 8 English','2026-06-01',NULL,NULL,NULL,0.78),
 ('ananya.das@example.com','Class 8 English','2026-09-01',NULL,NULL,NULL,0.95),
 ('sneha.iyer@example.com','Class 8 English','2026-08-03',NULL,NULL,NULL,0.86);

CREATE TEMP TABLE enr (enrollment_id uuid, batch_id uuid, student_id uuid, joined date, left_on date, rate numeric, fee bigint, admission_fee bigint);

WITH ins AS (
  INSERT INTO enrollment (institute_id, batch_id, student_id, status, joined_on, left_on, fee_override, discount_amount, enrolled_by, first_invoice_period)
  SELECT inst, b.id, u.id, CASE WHEN x.left_on IS NULL THEN 'active' ELSE 'withdrawn' END, x.joined, x.left_on,
         x.fee_override, x.discount, teacher, date_trunc('month', x.joined)::date
  FROM enr_in x JOIN ctx ON true
  JOIN app_user u ON u.institute_id = inst AND u.email = x.email
  JOIN batch b ON b.institute_id = inst AND b.name = x.batch
  RETURNING id, batch_id, student_id
)
INSERT INTO enr
SELECT ins.id, ins.batch_id, ins.student_id, x.joined, x.left_on, x.rate,
       coalesce(x.fee_override, b.monthly_fee) - coalesce(x.discount, 0), b.admission_fee
FROM ins JOIN batch b ON b.id = ins.batch_id
JOIN app_user u ON u.id = ins.student_id
JOIN enr_in x ON x.email = u.email AND x.batch = b.name;

-- Holidays ------------------------------------------------------------------------------------
INSERT INTO holiday (institute_id, date, name)
SELECT inst, d, n FROM ctx, (VALUES ('2026-10-20'::date,'Dussehra'), ('2026-11-08','Diwali')) v(d, n)
WHERE NOT EXISTS (SELECT 1 FROM holiday h WHERE h.institute_id = inst AND h.date = v.d);

-- Sessions: history to yesterday for Class 10 (it already has upcoming ones), history + 2 weeks ahead for new batches
INSERT INTO session (institute_id, batch_id, starts_at, ends_at, status, cancel_reason, marked_by, marked_at)
SELECT inst, b.id, s.starts, s.starts + (r.duration_min || ' minutes')::interval,
       CASE WHEN h.name IS NOT NULL OR s.flaky THEN 'cancelled' WHEN s.starts < now() THEN 'held' ELSE 'scheduled' END,
       CASE WHEN h.name IS NOT NULL THEN h.name WHEN s.flaky THEN 'Teacher unwell' END,
       CASE WHEN h.name IS NULL AND NOT s.flaky AND s.starts < now() THEN teacher END,
       CASE WHEN h.name IS NULL AND NOT s.flaky AND s.starts < now()
            THEN s.starts + (r.duration_min + 10 || ' minutes')::interval END
FROM ctx
JOIN batch b ON b.institute_id = inst AND b.name IN ('Class 10 Maths','Class 9 Science','Class 12 Maths','Class 8 English')
JOIN schedule_rule r ON r.batch_id = b.id
CROSS JOIN LATERAL (
  SELECT d::date AS d FROM generate_series('2026-06-01'::date,
         CASE WHEN b.name = 'Class 10 Maths' THEN '2026-10-30'::date ELSE '2026-11-14'::date END, '1 day') g(d)
  WHERE extract(dow FROM d) = r.weekday
) days
CROSS JOIN LATERAL (
  SELECT ((days.d + r.start_time) AT TIME ZONE 'Asia/Kolkata') AS starts,
         (random() < 0.04 AND days.d < '2026-10-31') AS flaky
) s
LEFT JOIN holiday h ON h.institute_id = inst AND h.date = days.d AND h.batch_id IS NULL;

-- Attendance for every held session, from the students enrolled that day -----------------------
INSERT INTO attendance (institute_id, session_id, enrollment_id, status, source, confirmed, marked_by, marked_at, updated_at)
SELECT inst, s.id, e.enrollment_id,
       CASE WHEN random() < e.rate THEN 'present' ELSE 'absent' END,
       'teacher', true, teacher, s.marked_at, s.marked_at
FROM ctx
JOIN session s ON s.institute_id = inst AND s.status = 'held' AND s.marked_by IS NOT NULL
JOIN enr e ON e.batch_id = s.batch_id
 AND e.joined <= (s.starts_at AT TIME ZONE 'Asia/Kolkata')::date
 AND (e.left_on IS NULL OR e.left_on >= (s.starts_at AT TIME ZONE 'Asia/Kolkata')::date);

-- Invoices: a monthly one per enrollment per month since joining, due on the 5th ----------------
CREATE TEMP TABLE inv AS
SELECT gen_random_uuid() AS id, e.enrollment_id, m::date AS period, e.fee AS amount,
       greatest((m::date + 4), e.joined) AS due, random() AS roll, e.joined
FROM enr e
CROSS JOIN LATERAL generate_series(date_trunc('month', e.joined), '2026-10-01'::date, '1 month') m
WHERE e.left_on IS NULL OR m::date <= date_trunc('month', e.left_on)::date;

-- Pick each invoice's story. Older months mostly paid, October mixed, one claim awaiting approval.
ALTER TABLE inv ADD COLUMN story text;
UPDATE inv SET story = CASE
  WHEN period < '2026-10-01' THEN CASE WHEN roll < 0.93 THEN 'paid' ELSE 'due' END
  ELSE CASE WHEN roll < 0.55 THEN 'paid' WHEN roll < 0.75 THEN 'part' WHEN roll < 0.9 THEN 'due' ELSE 'claim' END
END;
-- Keep the demo readable: at most one forgotten older month, and exactly one claim.
UPDATE inv SET story = 'paid' WHERE story = 'due' AND period < '2026-10-01'
  AND id NOT IN (SELECT id FROM inv WHERE story = 'due' AND period < '2026-10-01' ORDER BY roll DESC LIMIT 2);
UPDATE inv SET story = 'due' WHERE story = 'claim'
  AND id NOT IN (SELECT id FROM inv WHERE story = 'claim' ORDER BY roll LIMIT 1);

INSERT INTO invoice (id, institute_id, enrollment_id, kind, period, amount_due, due_date, status, created_at)
SELECT id, inst, enrollment_id, 'monthly', period, amount, due,
       CASE story WHEN 'paid' THEN 'paid' WHEN 'part' THEN 'partially_paid' WHEN 'claim' THEN 'pending_approval' ELSE 'due' END,
       period::timestamptz
FROM inv, ctx;

-- Admission invoices for batches that charge one, paid on the day of joining
CREATE TEMP TABLE adm AS
SELECT gen_random_uuid() AS id, e.enrollment_id, e.admission_fee AS amount, e.joined FROM enr e WHERE e.admission_fee IS NOT NULL;
INSERT INTO invoice (id, institute_id, enrollment_id, kind, period, amount_due, due_date, status, created_at)
SELECT id, inst, enrollment_id, 'admission', NULL, amount, joined, 'paid', joined::timestamptz FROM adm, ctx;

CREATE FUNCTION pg_temp.receipt() RETURNS text LANGUAGE sql VOLATILE AS
$$ SELECT 'RC-' || upper(translate(substr(md5(random()::text), 1, 4), '01', 'GH')) || '-' ||
          upper(translate(substr(md5(random()::text), 1, 4), '01', 'JK')) $$;

INSERT INTO payment (institute_id, invoice_id, receipt_no, amount, method, reference, received_by, received_on, created_at)
SELECT inst, i.id, pg_temp.receipt(),
       CASE i.story WHEN 'part' THEN (i.amount / 2) ELSE i.amount END,
       m.method, CASE WHEN m.method = 'upi' THEN 'UPI' || (100000 + floor(random() * 899999))::int END,
       teacher, d.received, d.received::timestamptz + interval '10 hours'
FROM inv i, ctx
CROSS JOIN LATERAL (SELECT (ARRAY['cash','upi','upi','bank'])[1 + floor(random() * 4)::int] AS method) m
CROSS JOIN LATERAL (SELECT least(i.due + floor(random() * 6)::int, '2026-10-31'::date) AS received) d
WHERE i.story IN ('paid', 'part');

INSERT INTO payment (institute_id, invoice_id, receipt_no, amount, method, received_by, received_on, created_at)
SELECT inst, a.id, pg_temp.receipt(), a.amount, 'cash', teacher, a.joined, a.joined::timestamptz + interval '10 hours'
FROM adm a, ctx;

-- The one claim waiting for the teacher
INSERT INTO payment_claim (institute_id, invoice_id, student_id, claimed_amount, method, reference, note, paid_on, status)
SELECT inst, i.id, e.student_id, i.amount, 'upi', 'UPI' || (100000 + floor(random() * 899999))::int,
       'Paid from my father''s account', '2026-10-30', 'pending'
FROM inv i JOIN enr e ON e.enrollment_id = i.enrollment_id, ctx WHERE i.story = 'claim';

-- Notices ---------------------------------------------------------------------------------------
INSERT INTO notice (institute_id, batch_id, author_id, title, body, created_at)
SELECT inst, (SELECT id FROM batch WHERE institute_id = inst AND name = v.batch), teacher, v.title, v.body, v.at::timestamptz
FROM ctx, (VALUES
  (NULL, 'Welcome to the new term', 'Classes start on 1 June. Please be on time and bring your notebooks.', '2026-05-28'),
  ('Class 12 Maths', 'Mock test on Friday', 'Chapters 1 to 4. Calculators are not allowed.', '2026-09-24'),
  (NULL, 'Dussehra holiday', 'No classes on 20 October. Regular classes resume the next day.', '2026-10-15'),
  (NULL, 'Diwali break', 'No classes on 8 November. Happy Diwali to all families!', '2026-10-28'),
  ('Class 9 Science', 'Bring your lab record', 'We will check lab records on Thursday.', '2026-10-27')
) v(batch, title, body, at);

COMMIT;
