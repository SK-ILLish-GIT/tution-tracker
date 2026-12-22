// Fills one tuition with a realistic spread of data: teachers, students, batches, a year of
// history, today, and what is coming up. For trying the app by hand; never run it on real data.
//
//   pnpm --filter @attendance/api demo:seed -- flow-test
//
// Creates the approved demo tuition and its staff on a migrated local database.
// Running it twice does nothing. Dates are relative to today, in the tuition's timezone.
import pg from 'pg';
import { newJoinCode } from '../src/people.js';
import { hashPassword, slugSchema } from '../src/security.js';

export const DEMO_PASSWORD = 'Flow-test-Pass-5531';
const DOMAIN = 'flowtest.example.com';

const url = process.env.PLATFORM_DATABASE_URL ?? '';
const slug = slugSchema.parse(process.argv.slice(2).find((a) => !a.startsWith('-')) ?? 'flow-test');
if (!url) throw new Error('Set PLATFORM_DATABASE_URL');
if (
  process.env.NODE_ENV === 'production' ||
  !['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)
) {
  throw new Error('Demo data is only for local development');
}

// A small seeded generator, so a run looks the same every time.
let seed = 20261101;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const digits = (n: number) => Array.from({ length: n }, () => Math.floor(rand() * 10)).join('');
const phone = () => `9${digits(9)}`;

// ── people ───────────────────────────────────────────────────────────────────────────────────
interface Staff {
  key: string;
  name: string;
  active?: boolean;
}
const TEACHERS: Staff[] = [
  { key: 'meena', name: 'Meena Iyer' },
  { key: 'karan', name: 'Karan Mehta' },
  { key: 'sunita', name: 'Sunita Rao' },
  { key: 'vikram', name: 'Vikram Sen', active: false }, // left; their old batch is kept
];

interface Pupil {
  key: string;
  name: string;
  guardian: string;
  grade: number;
  inactive?: boolean;
}
const PUPILS: Pupil[] = [
  { key: 'aarav', name: 'Aarav Sharma', guardian: 'Rakesh Sharma', grade: 8 },
  { key: 'diya', name: 'Diya Patel', guardian: 'Mehul Patel', grade: 9 },
  { key: 'ishaan', name: 'Ishaan Gupta', guardian: 'Sunil Gupta', grade: 8 },
  { key: 'kavya', name: 'Kavya Reddy', guardian: 'Srinivas Reddy', grade: 8 },
  { key: 'rohan', name: 'Rohan Das', guardian: 'Bimal Das', grade: 8 },
  { key: 'sneha', name: 'Sneha Joshi', guardian: 'Anita Joshi', grade: 8 },
  { key: 'pooja', name: 'Pooja Bhatt', guardian: 'Nilesh Bhatt', grade: 10 },
  { key: 'kabir', name: 'Kabir Singh', guardian: 'Harpreet Singh', grade: 10 },
  { key: 'lakshmi', name: 'Lakshmi Pillai', guardian: 'Gopal Pillai', grade: 10 },
  { key: 'qasim', name: 'Qasim Khan', guardian: 'Imran Khan', grade: 10 },
  { key: 'riya', name: 'Riya Saxena', guardian: 'Deepak Saxena', grade: 10 },
  { key: 'sameer', name: 'Sameer Joshi', guardian: 'Anita Joshi', grade: 10, inactive: true },
  { key: 'tanvi', name: 'Tanvi Desai', guardian: 'Prakash Desai', grade: 10 },
  { key: 'farhan', name: 'Farhan Ali', guardian: 'Zubair Ali', grade: 9 },
  { key: 'gauri', name: 'Gauri Kulkarni', guardian: 'Sandeep Kulkarni', grade: 9 },
  { key: 'uday', name: 'Uday Nair', guardian: 'Suresh Nair', grade: 9 },
  { key: 'vanya', name: 'Vanya Arora', guardian: 'Pankaj Arora', grade: 9 },
  { key: 'wasim', name: 'Wasim Akhtar', guardian: 'Javed Akhtar', grade: 11 },
  { key: 'yamini', name: 'Yamini Rao', guardian: 'Venkat Rao', grade: 11 },
  { key: 'zoya', name: 'Zoya Khan', guardian: 'Shabana Khan', grade: 11 },
  { key: 'aditya', name: 'Aditya Menon', guardian: 'Ravi Menon', grade: 11 },
  { key: 'bhavna', name: 'Bhavna Shah', guardian: 'Kiran Shah', grade: 11 },
  { key: 'harsh', name: 'Harsh Vardhan', guardian: 'Mohan Vardhan', grade: 9 },
  { key: 'isha', name: 'Isha Banerjee', guardian: 'Sourav Banerjee', grade: 9 },
  { key: 'jay', name: 'Jay Mehra', guardian: 'Alok Mehra', grade: 9 },
  { key: 'manav', name: 'Manav Chopra', guardian: 'Vinod Chopra', grade: 10 },
  { key: 'nisha', name: 'Nisha Kapoor', guardian: 'Rajesh Kapoor', grade: 10 },
  { key: 'omkar', name: 'Omkar Naik', guardian: 'Dinesh Naik', grade: 10 },
  { key: 'chirag', name: 'Chirag Malhotra', guardian: 'Anil Malhotra', grade: 12 },
  { key: 'deepika', name: 'Deepika Iyer', guardian: 'Lata Iyer', grade: 12 },
  { key: 'ekta', name: 'Ekta Jain', guardian: 'Mahesh Jain', grade: 10, inactive: true },
  { key: 'faisal', name: 'Faisal Shaikh', guardian: 'Rashid Shaikh', grade: 10, inactive: true },
  { key: 'girish', name: 'Girish Pandey', guardian: 'Umesh Pandey', grade: 10, inactive: true },
  { key: 'hema', name: 'Hema Nair', guardian: 'Suresh Nair', grade: 10, inactive: true },
  { key: 'tanya', name: 'Tanya Roy', guardian: 'Subir Roy', grade: 9 },
  { key: 'umesh', name: 'Umesh Yadav', guardian: 'Ramesh Yadav', grade: 8 },
];
// People who asked to join and have not been let in (or were turned down).
const ASKED = [
  { name: 'Vivek Anand', guardian: 'Prem Anand', status: 'pending' },
  { name: 'Waheeda Begum', guardian: 'Nasir Ahmed', status: 'pending' },
  { name: "Xavier D'Souza", guardian: 'Peter Dsouza', status: 'rejected' },
];

// ── batches and who is in them ───────────────────────────────────────────────────────────────
interface Slot {
  weekday: number; // 0 = Sunday
  time: string;
  minutes: number;
}
interface Course {
  key: string;
  teacher: string; // key in TEACHERS, or an existing teacher's email
  name: string;
  location: string;
  startAgo: number; // negative = starts in the future
  endAhead?: number;
  fee: number; // rupees
  admission?: number;
  archived?: boolean;
  slots: Slot[];
  existing?: boolean; // already in the tuition: its schedule is replaced, its people kept
}
const COURSES: Course[] = [
  {
    key: 'phy',
    teacher: 'tia@example.com',
    name: 'Class 9 Physics',
    location: 'Room 1',
    startAgo: 235,
    fee: 1200,
    existing: true,
    slots: [
      { weekday: 1, time: '16:00', minutes: 60 },
      { weekday: 3, time: '16:00', minutes: 60 },
      { weekday: 5, time: '16:00', minutes: 60 },
    ],
  },
  {
    key: 'che',
    teacher: 'raj@example.com',
    name: 'Class 10 Chemistry',
    location: 'Lab',
    startAgo: 232,
    fee: 1500,
    existing: true,
    slots: [
      { weekday: 2, time: '17:00', minutes: 60 },
      { weekday: 4, time: '17:00', minutes: 60 },
      { weekday: 6, time: '10:00', minutes: 90 },
    ],
  },
  {
    key: 'm8',
    teacher: 'meena',
    name: 'Class 8 Maths',
    location: 'Room 2',
    startAgo: 235,
    fee: 1000,
    slots: [
      { weekday: 1, time: '15:00', minutes: 60 },
      { weekday: 3, time: '15:00', minutes: 60 },
      { weekday: 5, time: '15:00', minutes: 60 },
    ],
  },
  {
    key: 'm10',
    teacher: 'meena',
    name: 'Class 10 Maths',
    location: 'Room 2',
    startAgo: 233,
    fee: 1800,
    slots: [
      { weekday: 2, time: '18:30', minutes: 90 },
      { weekday: 4, time: '18:30', minutes: 90 },
    ],
  },
  {
    key: 'eng',
    teacher: 'karan',
    name: 'Class 9 English',
    location: 'Room 3',
    startAgo: 200,
    fee: 900,
    slots: [
      { weekday: 1, time: '17:00', minutes: 60 },
      { weekday: 4, time: '17:00', minutes: 60 },
    ],
  },
  {
    key: 'bio',
    teacher: 'sunita',
    name: 'Class 11 Biology',
    location: 'Lab',
    startAgo: 125,
    fee: 2000,
    admission: 500,
    slots: [
      { weekday: 6, time: '08:30', minutes: 120 },
      { weekday: 0, time: '10:00', minutes: 120 },
    ],
  },
  {
    key: 'crash',
    teacher: 'tia@example.com',
    name: 'Class 12 Physics Crash Course',
    location: 'Room 1',
    startAgo: -15,
    endAhead: 120,
    fee: 2500,
    admission: 500,
    slots: [
      { weekday: 1, time: '07:00', minutes: 75 },
      { weekday: 3, time: '07:00', minutes: 75 },
      { weekday: 5, time: '07:00', minutes: 75 },
    ],
  },
  {
    key: 'old',
    teacher: 'vikram',
    name: 'Class 10 Maths (previous year)',
    location: 'Room 2',
    startAgo: 520,
    fee: 1600,
    archived: true,
    slots: [
      { weekday: 2, time: '18:00', minutes: 90 },
      { weekday: 4, time: '18:00', minutes: 90 },
    ],
  },
];

interface Place {
  who: string;
  course: string;
  joinedAgo: number;
  leftAgo?: number;
  override?: number; // rupees
  discount?: number; // rupees off each month
  credit?: number; // rupees paid in advance
  note?: string;
}
const PLACES: Place[] = [
  { who: 'aarav', course: 'm8', joinedAgo: 230, credit: 500, note: 'Paid ₹500 in advance' },
  { who: 'diya', course: 'm8', joinedAgo: 230 },
  { who: 'ishaan', course: 'm8', joinedAgo: 230 },
  { who: 'kavya', course: 'm8', joinedAgo: 200, discount: 200, note: 'Sibling discount' },
  { who: 'rohan', course: 'm8', joinedAgo: 180, override: 800, note: 'Scholarship' },
  { who: 'sneha', course: 'm8', joinedAgo: 60 },
  { who: 'umesh', course: 'm8', joinedAgo: 1 },
  { who: 'pooja', course: 'm10', joinedAgo: 228 },
  { who: 'kabir', course: 'm10', joinedAgo: 228 },
  { who: 'lakshmi', course: 'm10', joinedAgo: 228 },
  { who: 'qasim', course: 'm10', joinedAgo: 200 },
  { who: 'riya', course: 'm10', joinedAgo: 150 },
  { who: 'sameer', course: 'm10', joinedAgo: 228, leftAgo: 43 },
  { who: 'tanvi', course: 'm10', joinedAgo: 35 },
  { who: 'diya', course: 'eng', joinedAgo: 195 },
  { who: 'farhan', course: 'eng', joinedAgo: 195 },
  { who: 'gauri', course: 'eng', joinedAgo: 195 },
  { who: 'uday', course: 'eng', joinedAgo: 195, leftAgo: 22 },
  { who: 'vanya', course: 'eng', joinedAgo: 90 },
  { who: 'wasim', course: 'bio', joinedAgo: 120 },
  { who: 'yamini', course: 'bio', joinedAgo: 120 },
  { who: 'zoya', course: 'bio', joinedAgo: 120 },
  { who: 'aditya', course: 'bio', joinedAgo: 100 },
  { who: 'bhavna', course: 'bio', joinedAgo: 45 },
  { who: 'harsh', course: 'phy', joinedAgo: 230 },
  { who: 'isha', course: 'phy', joinedAgo: 230 },
  { who: 'jay', course: 'phy', joinedAgo: 190 },
  { who: 'farhan', course: 'phy', joinedAgo: 210 },
  { who: 'kabir', course: 'che', joinedAgo: 228 },
  { who: 'manav', course: 'che', joinedAgo: 228 },
  { who: 'nisha', course: 'che', joinedAgo: 200 },
  { who: 'omkar', course: 'che', joinedAgo: 120 },
  { who: 'isha', course: 'crash', joinedAgo: 3 },
  { who: 'chirag', course: 'crash', joinedAgo: 4 },
  { who: 'deepika', course: 'crash', joinedAgo: 1 },
  { who: 'ekta', course: 'old', joinedAgo: 515, leftAgo: 222 },
  { who: 'faisal', course: 'old', joinedAgo: 515, leftAgo: 222 },
  { who: 'girish', course: 'old', joinedAgo: 500, leftAgo: 222 },
  { who: 'hema', course: 'old', joinedAgo: 515, leftAgo: 222 },
];
// Tanya and Umesh are let in; Tanya has no batch yet, which is what the Unassigned list is for.

// Takes out everything this script made, leaving the people and fees that were there before it.
async function clear(instituteId: string, today: string): Promise<void> {
  const run = (sql: string, params: unknown[] = []) => client.query(sql, params);
  const mine = `(SELECT id FROM app_user WHERE institute_id = $1 AND email LIKE '%@${DOMAIN}')`;
  const people = await client.query<{ id: string }>(
    `SELECT id FROM person WHERE email LIKE $2 AND
       (id IN (SELECT person_id FROM app_user WHERE institute_id = $1)
        OR id IN (SELECT person_id FROM join_request WHERE institute_id = $1))`,
    [instituteId, `%@${DOMAIN}`],
  );
  const kept = `(SELECT i.id FROM invoice i JOIN enrollment e ON e.id = i.enrollment_id
                  WHERE i.institute_id = $1 AND i.kind = 'monthly' AND i.period = date_trunc('month', $2::date)::date
                    AND e.student_id NOT IN ${mine})`;
  await run('DELETE FROM notification WHERE institute_id = $1', [instituteId]);
  await run('DELETE FROM notice WHERE institute_id = $1', [instituteId]);
  await run('DELETE FROM holiday WHERE institute_id = $1', [instituteId]);
  await run('DELETE FROM session WHERE institute_id = $1', [instituteId]);
  await run(`DELETE FROM payment WHERE institute_id = $1 AND invoice_id NOT IN ${kept}`, [
    instituteId,
    today,
  ]);
  await run(`DELETE FROM payment_claim WHERE institute_id = $1 AND invoice_id NOT IN ${kept}`, [
    instituteId,
    today,
  ]);
  await run(`DELETE FROM invoice WHERE institute_id = $1 AND id NOT IN ${kept}`, [
    instituteId,
    today,
  ]);
  await run(`DELETE FROM enrollment WHERE institute_id = $1 AND student_id IN ${mine}`, [
    instituteId,
  ]);
  await run(
    `DELETE FROM enrollment WHERE institute_id = $1 AND batch_id IN
       (SELECT id FROM batch WHERE institute_id = $1 AND owner_teacher_id IN ${mine})`,
    [instituteId],
  );
  await run(
    `DELETE FROM join_request WHERE institute_id = $1 AND person_id IN
       (SELECT id FROM person WHERE email LIKE '%@${DOMAIN}')`,
    [instituteId],
  );
  await run(`DELETE FROM batch WHERE institute_id = $1 AND owner_teacher_id IN ${mine}`, [
    instituteId,
  ]);
  await run(
    `DELETE FROM batch WHERE institute_id = $1 AND name = 'Class 12 Physics Crash Course'`,
    [instituteId],
  );
  await run(`DELETE FROM refresh_token WHERE institute_id = $1 AND user_id IN ${mine}`, [
    instituteId,
  ]);
  await run(`DELETE FROM app_user WHERE institute_id = $1 AND email LIKE '%@${DOMAIN}'`, [
    instituteId,
  ]);
  await run('DELETE FROM person WHERE id = ANY($1::uuid[])', [people.rows.map((p) => p.id)]);
  await run(
    `DELETE FROM platform_payment WHERE platform_invoice_id IN (SELECT id FROM platform_invoice WHERE institute_id = $1)`,
    [instituteId],
  );
  await run('DELETE FROM platform_invoice WHERE institute_id = $1', [instituteId]);
}

// ── run ──────────────────────────────────────────────────────────────────────────────────────
const client = new pg.Client({ connectionString: url });
await client.connect();
const q = async <T extends pg.QueryResultRow = pg.QueryResultRow>(
  sql: string,
  params: unknown[] = [],
) => (await client.query<T>(sql, params)).rows;

try {
  await client.query('BEGIN');
  const created = await q<{ id: string }>(
    `INSERT INTO institute (name, slug, join_code, approval_status, terms_accepted_at, subject)
     VALUES ('Flow Test Tuition', $1, $2, 'approved', now(), 'Maths, Science and English')
     ON CONFLICT (slug) DO NOTHING RETURNING id`,
    [slug, newJoinCode()],
  );
  const inst = (
    await q<{ id: string; timezone: string; today: string; approval_status: string }>(
      `SELECT id, timezone, approval_status, (now() AT TIME ZONE timezone)::date::text AS today
         FROM institute WHERE slug = $1`,
      [slug],
    )
  )[0];
  if (!inst) throw new Error(`No tuition called "${slug}"`);
  if (inst.approval_status !== 'approved') throw new Error('Approve the tuition first');
  const already = await q(
    'SELECT 1 FROM app_user WHERE institute_id = $1 AND email LIKE $2 LIMIT 1',
    [inst.id, `%@${DOMAIN}`],
  );
  const reset = process.argv.includes('--reset');
  if (already.length && !reset) {
    await client.query('ROLLBACK');
    await client.end();
    console.log('This tuition already has the demo people. Use --reset to start them again.');
    process.exit(0);
  }
  if (!created.length && !already.length) {
    throw new Error('This workspace is not a demo. Choose an unused slug.');
  }

  const iso = (offset: number) => {
    const d = new Date(`${inst.today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10);
  };
  const ago = (n: number) => iso(-n);
  const year = Number(inst.today.slice(0, 4));
  const dateLabel = (offset: number) =>
    new Date(iso(offset)).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    });
  const hash = await hashPassword(DEMO_PASSWORD);
  const emailOf = (name: string) =>
    `${name
      .toLowerCase()
      .replace(/[^a-z ]/g, '')
      .replace(/ +/g, '.')}@${DOMAIN}`;

  if (created.length) {
    await q('INSERT INTO institute_subscription (institute_id) VALUES ($1)', [inst.id]);
    await q(
      `INSERT INTO app_user (institute_id, role, email, password_hash, full_name, view_as, also_teaches)
       VALUES ($1, 'admin', 'admin@flowtest.test', $2, 'Anita Roy', 'admin', false),
              ($1, 'teacher', 'tia@example.com', $2, 'Tia Kapoor', NULL, false),
              ($1, 'teacher', 'raj@example.com', $2, 'Raj Verma', NULL, false)`,
      [inst.id, hash],
    );
  }
  if (already.length) await clear(inst.id, inst.today);
  const runStart = (await q<{ t: Date }>('SELECT now() AS t'))[0]!.t;
  await q('SELECT setseed(0.37)');

  // The people who were here already.
  const adminId = (
    await q<{ id: string }>(
      "SELECT id FROM app_user WHERE institute_id = $1 AND role = 'admin' ORDER BY created_at LIMIT 1",
      [inst.id],
    )
  )[0]!.id;
  const staff = new Map<string, string>(); // key or email → user id
  for (const r of await q<{ id: string; email: string }>(
    "SELECT id, email FROM app_user WHERE institute_id = $1 AND role = 'teacher'",
    [inst.id],
  )) {
    staff.set(r.email, r.id);
  }

  // Teachers.
  for (const t of TEACHERS) {
    const r = await q<{ id: string }>(
      `INSERT INTO app_user (institute_id, role, email, password_hash, full_name, phone, status, created_at)
       VALUES ($1, 'teacher', $2, $3, $4, $5, $6, $7::date + time '11:00') RETURNING id`,
      [
        inst.id,
        emailOf(t.name),
        hash,
        t.name,
        phone(),
        t.active === false ? 'inactive' : 'active',
        t.active === false ? ago(540) : ago(240),
      ],
    );
    staff.set(t.key, r[0]!.id);
  }

  // Students: a person (their one sign-in), then their place in this tuition.
  const firstJoin = new Map<string, number>();
  for (const p of PLACES) firstJoin.set(p.who, Math.max(firstJoin.get(p.who) ?? 0, p.joinedAgo));
  firstJoin.set('tanya', 2);
  const pupil = new Map<string, string>(); // key → app_user id
  for (const s of PUPILS) {
    const joined = ago(firstJoin.get(s.key) ?? 5);
    const born = `${year - (s.grade + 5)}-${String(1 + Math.floor(rand() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rand() * 28)).padStart(2, '0')}`;
    const email = emailOf(s.name);
    const person = (
      await q<{ id: string }>(
        `INSERT INTO person (email, password_hash, full_name, phone, guardian_name, guardian_phone, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7::date + time '10:00') RETURNING id`,
        [email, hash, s.name, phone(), s.guardian, phone(), joined],
      )
    )[0]!.id;
    const u = await q<{ id: string }>(
      `INSERT INTO app_user (institute_id, role, email, password_hash, full_name, phone, guardian_name,
                             guardian_phone, date_of_birth, person_id, status, created_at)
       SELECT $1, 'student', $2, $3, p.full_name, p.phone, p.guardian_name, p.guardian_phone, $4::date, p.id, $5,
              $6::date + time '10:30'
         FROM person p WHERE p.id = $7 RETURNING id`,
      [inst.id, email, hash, born, s.inactive ? 'inactive' : 'active', joined, person],
    );
    pupil.set(s.key, u[0]!.id);
  }
  for (const a of ASKED) {
    const person = (
      await q<{ id: string }>(
        `INSERT INTO person (email, password_hash, full_name, phone, guardian_name, guardian_phone)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [emailOf(a.name), hash, a.name, phone(), a.guardian, phone()],
      )
    )[0]!.id;
    await q(
      `INSERT INTO join_request (institute_id, person_id, status, created_at, decided_at, decided_by)
       VALUES ($1, $2, $3, now() - $4::interval, $5, $6)`,
      [
        inst.id,
        person,
        a.status,
        a.status === 'pending' ? '1 day' : '9 days',
        a.status === 'pending' ? null : new Date(Date.now() - 8 * 86400_000),
        a.status === 'pending' ? null : adminId,
      ],
    );
  }

  // Batches. The two that were here keep their people but get a proper timetable and a longer life.
  const course = new Map<string, { id: string; teacher: string; fee: number }>();
  await q('DELETE FROM session WHERE institute_id = $1', [inst.id]); // test sessions from before
  for (const c of COURSES) {
    const owner = staff.get(c.teacher)!;
    let id: string;
    if (c.existing && !created.length) {
      id = (
        await q<{ id: string }>(
          `UPDATE batch SET start_date = $3, location = $4 WHERE institute_id = $1 AND name = $2 RETURNING id`,
          [inst.id, c.name, ago(c.startAgo), c.location],
        )
      )[0]!.id;
      await q('DELETE FROM schedule_rule WHERE batch_id = $1', [id]);
    } else {
      id = (
        await q<{ id: string }>(
          `INSERT INTO batch (institute_id, owner_teacher_id, name, subject, location, start_date, end_date, monthly_fee,
                            admission_fee, status, archived_on, created_at)
         VALUES ($1, $2, $3, $3, $4, $5, $6, $7, $8, $9, $10, $5::date + time '09:00') RETURNING id`,
          [
            inst.id,
            owner,
            c.name,
            c.location,
            ago(c.startAgo),
            c.archived ? ago(220) : c.endAhead ? iso(c.endAhead) : null,
            c.fee * 100,
            c.admission ? c.admission * 100 : null,
            c.archived ? 'archived' : 'active',
            c.archived ? ago(218) : null,
          ],
        )
      )[0]!.id;
    }
    for (const s of c.slots) {
      await q(
        'INSERT INTO schedule_rule (institute_id, batch_id, weekday, start_time, duration_min) VALUES ($1,$2,$3,$4,$5)',
        [inst.id, id, s.weekday, s.time, s.minutes],
      );
    }
    course.set(c.key, { id, teacher: owner, fee: c.fee * 100 });
  }

  // Holidays: some behind us, some ahead, one for a single batch.
  for (const [date, name, batch] of [
    [ago(120), 'Term break', null],
    [ago(75), 'Staff training', null],
    [ago(15), 'Midterm break', null],
    [iso(5), 'School holiday', null],
    [iso(21), 'Staff training', null],
    [ago(7), 'Lab maintenance', 'che'],
  ] as const) {
    await q('INSERT INTO holiday (institute_id, date, name, batch_id) VALUES ($1, $2, $3, $4)', [
      inst.id,
      date,
      name,
      batch ? course.get(batch)!.id : null,
    ]);
  }

  // Enrolments. Anyone already enrolled gets an earlier start date, so there is history to show.
  for (const e of await q<{ id: string }>('SELECT id FROM enrollment WHERE institute_id = $1', [
    inst.id,
  ])) {
    await q(
      `UPDATE enrollment SET joined_on = $2, first_invoice_period = date_trunc('month', $2::date)::date WHERE id = $1`,
      [e.id, ago(150)],
    );
  }
  for (const p of PLACES) {
    const c = course.get(p.course)!;
    await q(
      `INSERT INTO enrollment (institute_id, batch_id, student_id, status, joined_on, left_on, fee_override,
                               discount_amount, credit_balance, fee_note, enrolled_by, first_invoice_period)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, date_trunc('month', $5::date)::date)`,
      [
        inst.id,
        c.id,
        pupil.get(p.who)!,
        p.leftAgo ? 'withdrawn' : 'active',
        ago(p.joinedAgo),
        p.leftAgo ? ago(p.leftAgo) : null,
        p.override ? p.override * 100 : null,
        p.discount ? p.discount * 100 : null,
        (p.credit ?? 0) * 100,
        p.note ?? null,
        c.teacher,
      ],
    );
  }
  const inBatchIds = (keys: string[]) => keys.map((k) => course.get(k)!.id);

  // Classes: from the start (at most eight months back) to a month ahead, skipping holidays.
  const made = await q(
    `INSERT INTO session (institute_id, batch_id, starts_at, ends_at)
     SELECT b.institute_id, b.id, x.ts, x.ts + make_interval(mins => r.duration_min)
       FROM batch b
       JOIN institute i ON i.id = b.institute_id
       JOIN schedule_rule r ON r.batch_id = b.id
       CROSS JOIN LATERAL generate_series(
              greatest(b.start_date, $2::date - 240),
              least(coalesce(b.end_date, DATE '9999-12-31'), $2::date + 30), interval '1 day') g(d)
       CROSS JOIN LATERAL (SELECT ((g.d::date + r.start_time) AT TIME ZONE i.timezone) AS ts) x
      WHERE b.institute_id = $1 AND extract(dow FROM g.d)::int = r.weekday
        AND NOT EXISTS (SELECT 1 FROM holiday h WHERE h.institute_id = b.institute_id AND h.date = g.d::date
                         AND (h.batch_id IS NULL OR h.batch_id = b.id))
     ON CONFLICT (batch_id, starts_at) DO NOTHING RETURNING id`,
    [inst.id, inst.today],
  );

  // A few one-off classes: one done, two coming.
  for (const [key, day, time, mins] of [
    ['phy', -14, '11:00', 90], // a doubt class
    ['phy', 3, '18:30', 60], // another, coming
    ['bio', 6, '10:00', 120], // make-up class
  ] as const) {
    await q(
      `INSERT INTO session (institute_id, batch_id, starts_at, ends_at, is_extra)
       SELECT $1, $2, ts, ts + make_interval(mins => $5::int), true
         FROM (SELECT (($3::date + $4::time) AT TIME ZONE $6) AS ts) x
       ON CONFLICT (batch_id, starts_at) DO NOTHING`,
      [inst.id, course.get(key)!.id, iso(day), time, mins, inst.timezone],
    );
  }

  // Which classes are done. The latest class of two batches is left unmarked, as a teacher who forgot.
  const unmarked = (
    await q<{ id: string }>(
      `SELECT DISTINCT ON (batch_id) id FROM session
        WHERE batch_id = ANY($1) AND ends_at < now() AND is_extra = false
        ORDER BY batch_id, starts_at DESC`,
      [inBatchIds(['m8', 'eng'])],
    )
  ).map((r) => r.id);
  await q(
    `UPDATE session s SET status = 'cancelled',
            cancel_reason = (ARRAY['Teacher unwell', 'Heavy rain', 'Power cut', 'Teacher unwell'])[1 + (hashtext(s.id::text) & 3)]
      WHERE s.institute_id = $1 AND s.ends_at < now() AND s.id <> ALL($2) AND (hashtext(s.id::text) & 255) < 7`,
    [inst.id, unmarked],
  );
  await q(
    `UPDATE session s SET status = 'held', marked_by = b.owner_teacher_id, marked_at = s.ends_at + interval '4 minutes',
            list_approved_at = s.ends_at + interval '4 minutes'
       FROM batch b
      WHERE b.id = s.batch_id AND s.institute_id = $1 AND s.status = 'scheduled' AND s.ends_at < now()
        AND s.id <> ALL($2)`,
    [inst.id, unmarked],
  );
  // One class coming up is called off, so the notice and the calendar both have something to show.
  const called = await q<{ id: string }>(
    `UPDATE session SET status = 'cancelled', cancel_reason = 'Teacher on leave'
      WHERE batch_id = $1 AND (starts_at AT TIME ZONE $3)::date = $2::date RETURNING id`,
    [course.get('eng')!.id, iso(4), inst.timezone],
  );

  // Attendance for every held class: each student has their own habit, between about 60% and 99%.
  const marks = await q(
    `INSERT INTO attendance (institute_id, session_id, enrollment_id, status, source, confirmed, marked_by, marked_at, updated_at)
     SELECT s.institute_id, s.id, e.id,
            CASE WHEN random() < 0.6 + 0.39 * power((hashtext(e.student_id::text) & 1023) / 1023.0, 0.4)
                 THEN 'present' ELSE 'absent' END,
            CASE WHEN random() < 0.12 THEN 'self_checkin' ELSE 'teacher' END,
            true, s.marked_by, s.marked_at, s.marked_at
       FROM session s
       JOIN enrollment e ON e.batch_id = s.batch_id
       JOIN institute i ON i.id = s.institute_id
      WHERE s.institute_id = $1 AND s.status = 'held'
        AND (s.starts_at AT TIME ZONE i.timezone)::date >= e.joined_on
        AND (e.left_on IS NULL OR (s.starts_at AT TIME ZONE i.timezone)::date <= e.left_on)
     ON CONFLICT (session_id, enrollment_id) DO NOTHING RETURNING id`,
    [inst.id],
  );

  // Fees: a monthly invoice for every month a student was in, plus admission where a batch has it.
  await q(
    `INSERT INTO invoice (institute_id, enrollment_id, kind, period, amount_due, due_date, status)
     SELECT e.institute_id, e.id, 'monthly', m.p::date,
            greatest(0, coalesce(e.fee_override, b.monthly_fee) - coalesce(e.discount_amount, 0)),
            greatest(m.p::date + 4, e.joined_on, b.start_date), 'due'
       FROM enrollment e
       JOIN batch b ON b.id = e.batch_id
       CROSS JOIN LATERAL generate_series(
              date_trunc('month', greatest(e.joined_on, b.start_date)),
              date_trunc('month', least(coalesce(e.left_on, $2::date), $2::date)), interval '1 month') m(p)
      WHERE e.institute_id = $1
     ON CONFLICT DO NOTHING`,
    [inst.id, inst.today],
  );
  await q(
    `INSERT INTO invoice (institute_id, enrollment_id, kind, period, amount_due, due_date, status)
     SELECT e.institute_id, e.id, 'admission', NULL, b.admission_fee, e.joined_on + 7, 'due'
       FROM enrollment e JOIN batch b ON b.id = e.batch_id
      WHERE e.institute_id = $1 AND b.admission_fee IS NOT NULL
     ON CONFLICT DO NOTHING`,
    [inst.id],
  );
  // What state each is in: old months paid, last month mostly paid, this month mostly still to come.
  await q(
    `WITH cur AS (SELECT date_trunc('month', $2::date)::date AS m),
     pick AS (
       SELECT i.id,
              (hashtext(i.id::text) & 65535) / 65535.0 AS u,
              i.period, i.kind, e.left_on, b.start_date,
              (SELECT m FROM cur) AS cur
         FROM invoice i JOIN enrollment e ON e.id = i.enrollment_id JOIN batch b ON b.id = e.batch_id
        WHERE i.institute_id = $1 AND i.created_at >= $3)
     UPDATE invoice i SET status = CASE
         WHEN p.left_on IS NOT NULL THEN 'paid'
         WHEN p.kind = 'admission' THEN CASE WHEN p.start_date > $2::date AND p.u > 0.4 THEN 'due' ELSE 'paid' END
         WHEN p.period < p.cur - interval '2 months' THEN 'paid'
         WHEN p.period < p.cur - interval '1 month' THEN
              CASE WHEN p.u < 0.93 THEN 'paid' WHEN p.u < 0.97 THEN 'partially_paid' ELSE 'due' END
         WHEN p.period < p.cur THEN
              CASE WHEN p.u < 0.58 THEN 'paid' WHEN p.u < 0.68 THEN 'partially_paid'
                   WHEN p.u < 0.78 THEN 'pending_approval' ELSE 'due' END
         ELSE CASE WHEN p.u < 0.2 THEN 'paid' ELSE 'due' END END
       FROM pick p WHERE p.id = i.id`,
    [inst.id, inst.today, runStart],
  );
  // Money in: one payment for each paid invoice, half for the part-paid ones.
  const pay = await q(
    `INSERT INTO payment (institute_id, invoice_id, receipt_no, amount, method, reference, received_by, received_on, created_at)
     SELECT i.institute_id, i.id,
            'RC-' || upper(substr(md5(i.id::text), 1, 4)) || '-' || upper(substr(md5(i.id::text), 5, 4)),
            CASE WHEN i.status = 'paid' THEN i.amount_due ELSE (i.amount_due / 200) * 100 END,
            x.method, CASE WHEN x.method = 'upi' THEN 'UPI' || (100000000 + (hashtext(i.id::text) & 65535) * 7919) END,
            $2, x.rday, x.rday + time '12:00'
       FROM invoice i
       CROSS JOIN LATERAL (SELECT (ARRAY['upi', 'cash', 'bank', 'upi', 'cash'])[1 + (hashtext(i.id::text || 'm') & 3)] AS method,
                                  least($3::date, i.due_date + ((hashtext(i.id::text || 'd') & 15) - 4)) AS rday) x
      WHERE i.institute_id = $1 AND i.created_at >= $4 AND i.status IN ('paid', 'partially_paid')
     RETURNING id`,
    [inst.id, adminId, inst.today, runStart],
  );
  // Payment requests: some already accepted, some waiting for the admin, a few turned down.
  await q(
    `WITH acc AS (
       INSERT INTO payment_claim (institute_id, invoice_id, student_id, claimed_amount, amount, method, reference, paid_on,
                                  status, decided_by, decided_at, created_at)
       SELECT i.institute_id, i.id, e.student_id, p.amount, p.amount, 'upi', p.reference, p.received_on,
              'accepted', $2, p.received_on + time '18:00', p.received_on + time '09:00'
         FROM payment p JOIN invoice i ON i.id = p.invoice_id JOIN enrollment e ON e.id = i.enrollment_id
        WHERE p.institute_id = $1 AND p.method = 'upi'
          AND p.claim_id IS NULL AND (hashtext(p.id::text) & 7) < 3 AND i.created_at >= $3
       RETURNING id, invoice_id)
     UPDATE payment SET claim_id = acc.id FROM acc WHERE payment.invoice_id = acc.invoice_id`,
    [inst.id, adminId, runStart],
  );
  await q(
    `INSERT INTO payment_claim (institute_id, invoice_id, student_id, claimed_amount, method, reference, paid_on, status, created_at)
     SELECT i.institute_id, i.id, e.student_id, i.amount_due, (ARRAY['upi', 'cash', 'bank'])[1 + (hashtext(i.id::text) & 1)],
            'UPI' || (200000000 + (hashtext(i.id::text) & 65535) * 3571), $2::date - (hashtext(i.id::text) & 1),
            'pending', now() - make_interval(hours => 2 + (hashtext(i.id::text) & 15))
       FROM invoice i JOIN enrollment e ON e.id = i.enrollment_id
      WHERE i.institute_id = $1 AND i.status = 'pending_approval' AND i.created_at >= $3`,
    [inst.id, inst.today, runStart],
  );
  await q(
    `INSERT INTO payment_claim (institute_id, invoice_id, student_id, claimed_amount, method, reference, paid_on, status,
                                decided_by, decided_at, reject_reason, created_at)
     SELECT i.institute_id, i.id, e.student_id, i.amount_due, 'upi', 'UPI' || (300000000 + (hashtext(i.id::text) & 65535)),
            $2::date - 12, 'rejected', $4, $2::date - 10, 'We could not find this payment. Please send the right reference.',
            $2::date - 11
       FROM invoice i JOIN enrollment e ON e.id = i.enrollment_id
      WHERE i.institute_id = $1 AND i.status = 'due' AND i.created_at >= $3 AND i.period = date_trunc('month', $2::date - 31)
      ORDER BY i.id LIMIT 3`,
    [inst.id, inst.today, runStart, adminId],
  );

  // Notices: from the admin to everyone, and from teachers to their own batch.
  const NOTICES: [string, string | null, number, string, string, boolean?][] = [
    [
      'admin',
      null,
      210,
      'Welcome to Flow Test Tuition',
      'Classes follow the timetable in each batch. Fees are due on the 5th of every month. Reach us from the Home screen if anything is unclear.',
    ],
    ['admin', null, 78, 'Staff training', `No classes on ${dateLabel(-75)}.`],
    [
      'admin',
      null,
      18,
      'Midterm break',
      `No classes on ${dateLabel(-15)}. Please finish the homework from the earlier days.`,
    ],
    [
      'meena',
      'm8',
      16,
      'Chapter 5 test on Friday',
      'Test on Friday covers Chapter 5, ratios and proportions. Bring a geometry box.',
      true,
    ],
    [
      'sunita',
      'bio',
      8,
      'Field trip forms',
      `Return the signed field trip forms by ${dateLabel(2)}. The trip is on ${dateLabel(12)}.`,
    ],
    [
      'tia@example.com',
      'phy',
      11,
      'Bring your lab notebook',
      'We start the optics experiments this week. Notebooks are checked on Wednesday.',
    ],
    [
      'raj@example.com',
      'che',
      14,
      'Practical exam timetable',
      `The practical exam is on ${dateLabel(8)}, in batches of eight.`,
    ],
    [
      'meena',
      'm10',
      4,
      'Sample paper',
      'The sample paper is in your bags. Try it without notes and bring it on Tuesday.',
    ],
    [
      'karan',
      'eng',
      32,
      'Reading list',
      'Read the first four chapters of the class reader. We discuss them in class.',
    ],
    [
      'admin',
      null,
      3,
      'Monthly fees',
      'Fees are due on the 5th. Pay at the desk or tell us in the app with "I paid".',
    ],
    [
      'admin',
      null,
      2,
      'School holiday',
      `No classes on ${dateLabel(5)}. Biology make-up class on ${dateLabel(6)} at 10 am.`,
    ],
    [
      'tia@example.com',
      'crash',
      1,
      `Crash course starts from ${dateLabel(15)}`,
      'Classes are Monday, Wednesday and Friday at 7 am. Bring last year’s notes on motion and light.',
    ],
    [
      'admin',
      null,
      0,
      'Parent meeting',
      `Parent meeting on ${dateLabel(7)}, 10 am to 1 pm. Please make sure a parent comes.`,
    ],
  ];
  const noticeRows: {
    id: string;
    ago: number;
    batch: string | null;
    title: string;
    body: string;
  }[] = [];
  for (const [who, batch, daysAgo, title, body, edited] of NOTICES) {
    const row = await q<{ id: string }>(
      `INSERT INTO notice (institute_id, batch_id, author_id, title, body, created_at, edited_at)
       VALUES ($1, $2, $3, $4, $5, $6::date + time '10:15', $7) RETURNING id`,
      [
        inst.id,
        batch ? course.get(batch)!.id : null,
        who === 'admin' ? adminId : staff.get(who)!,
        title,
        body,
        ago(daysAgo),
        edited ? new Date(`${ago(daysAgo - 1)}T09:00:00Z`) : null,
      ],
    );
    noticeRows.push({ id: row[0]!.id, ago: daysAgo, batch, title, body });
  }
  // Students have read up to a week ago; later notices show as new.
  await q(
    "UPDATE app_user SET notices_seen_at = $2::date - 7 + time '12:00' WHERE institute_id = $1 AND role = 'student'",
    [inst.id, inst.today],
  );

  // Notifications: what the app would have sent along the way.
  await q(
    `INSERT INTO notification (institute_id, user_id, type, payload, created_at)
     SELECT i.institute_id, e.student_id, 'fee.invoice',
            jsonb_build_object('title', 'New fee invoice', 'body', 'Your fee for ' || to_char(i.period, 'FMMonth') || ' is due on '
                                 || to_char(i.due_date, 'FMDD FMMonth') || '.', 'link', '/fees'),
            i.created_at
       FROM invoice i JOIN enrollment e ON e.id = i.enrollment_id
      WHERE i.institute_id = $1 AND i.created_at >= $2 AND i.kind = 'monthly' AND i.status = 'due'
        AND i.period = date_trunc('month', $3::date)::date AND e.status = 'active'`,
    [inst.id, runStart, inst.today],
  );
  await q(
    `INSERT INTO notification (institute_id, user_id, type, payload, created_at)
     SELECT i.institute_id, e.student_id, 'fee.reminder',
            jsonb_build_object('title', 'Fee overdue', 'body', 'Your fee for ' || to_char(i.period, 'FMMonth') || ' was due on '
                                 || to_char(i.due_date, 'FMDD FMMonth') || '.', 'link', '/fees'),
            now() - interval '1 day'
       FROM invoice i JOIN enrollment e ON e.id = i.enrollment_id
      WHERE i.institute_id = $1 AND i.created_at >= $2 AND i.status = 'due' AND i.due_date < $3::date AND e.status = 'active'`,
    [inst.id, runStart, inst.today],
  );
  await q(
    `INSERT INTO notification (institute_id, user_id, type, payload, created_at)
     SELECT c.institute_id, $2, 'claim.new',
            jsonb_build_object('title', 'Payment to approve', 'body', u.full_name || ' says they paid.', 'link', '/fees'),
            c.created_at
       FROM payment_claim c JOIN app_user u ON u.id = c.student_id
      WHERE c.institute_id = $1 AND c.status = 'pending' AND c.created_at >= $3::timestamptz - interval '1 day'`,
    [inst.id, adminId, runStart],
  );
  await q(
    `INSERT INTO notification (institute_id, user_id, type, payload, created_at)
     SELECT $1, $2, 'join.request',
            jsonb_build_object('title', 'New join request', 'body', p.full_name || ' wants to join.', 'link', '/students'),
            r.created_at
       FROM join_request r JOIN person p ON p.id = r.person_id WHERE r.institute_id = $1 AND r.status = 'pending'`,
    [inst.id, adminId],
  );
  for (const n of noticeRows.filter((r) => r.ago <= 8)) {
    await q(
      `INSERT INTO notification (institute_id, user_id, type, payload, created_at)
       SELECT $1, u.id, 'notice.new', jsonb_build_object('title', $3::text, 'body', $4::text, 'link', '/notices'),
              $5::date + time '10:15'
         FROM app_user u
        WHERE u.institute_id = $1 AND u.role = 'student' AND u.status = 'active'
          AND ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM enrollment e WHERE e.student_id = u.id AND e.batch_id = $2 AND e.status = 'active'))`,
      [
        inst.id,
        n.batch ? course.get(n.batch)!.id : null,
        n.title,
        n.body.slice(0, 137),
        ago(n.ago),
      ],
    );
  }
  if (called.length) {
    await q(
      `INSERT INTO notification (institute_id, user_id, type, payload, created_at)
       SELECT $1, e.student_id, 'session.cancelled',
              jsonb_build_object('title', 'Class called off', 'body', 'Class 9 English is off. Teacher on leave.', 'link', '/classes'),
              now() - interval '5 hours'
         FROM enrollment e WHERE e.batch_id = $2 AND e.status = 'active'`,
      [inst.id, course.get('eng')!.id],
    );
  }

  // The platform's own bills for this tuition: two paid, last month's still open.
  const active = Number(
    (
      await q<{ n: number }>(
        "SELECT count(*)::int AS n FROM app_user WHERE institute_id = $1 AND role = 'student' AND status = 'active'",
        [inst.id],
      )
    )[0]!.n,
  );
  for (const [monthsBack, count, paid] of [
    [3, Math.round(active * 0.45), true],
    [2, Math.round(active * 0.75), true],
    [1, active, false],
  ] as const) {
    const period = new Date(Date.UTC(year, Number(inst.today.slice(5, 7)) - 1 - monthsBack, 1))
      .toISOString()
      .slice(0, 10);
    const slab = (
      await q<{ id: string; monthly_price: string }>(
        `SELECT id, monthly_price FROM billing_slab WHERE active_to IS NULL AND monthly_price IS NOT NULL
         AND (max_teachers IS NULL OR max_teachers >= 5)
         AND min_students <= $1 AND (max_students IS NULL OR max_students >= $1)
       ORDER BY monthly_price LIMIT 1`,
        [count],
      )
    )[0];
    if (!slab) throw new Error('No active priced plan for the demo tuition');
    const due = new Date(`${period}T00:00:00Z`);
    due.setUTCMonth(due.getUTCMonth() + 1);
    due.setUTCDate(8);
    const inv = await q<{ id: string }>(
      `INSERT INTO platform_invoice (institute_id, period, active_student_count, slab_id, amount, status, due_date, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date + interval '1 month') ON CONFLICT (institute_id, period) DO NOTHING RETURNING id`,
      [
        inst.id,
        period,
        count,
        slab.id,
        slab.monthly_price,
        paid ? 'paid' : 'due',
        due.toISOString().slice(0, 10),
        period,
      ],
    );
    if (paid && inv[0]) {
      await q(
        'INSERT INTO platform_payment (platform_invoice_id, amount, method, reference, received_on) VALUES ($1, $2, $3, $4, $5)',
        [
          inv[0].id,
          slab.monthly_price,
          'upi',
          `UPI${digits(9)}`,
          new Date(due.getTime() - 3 * 86400_000).toISOString().slice(0, 10),
        ],
      );
    }
  }

  await client.query('COMMIT');
  await client.query('ANALYZE');

  const totals = await q(
    `SELECT (SELECT count(*) FROM app_user WHERE institute_id = $1 AND role = 'teacher' AND status = 'active') AS teachers,
            (SELECT count(*) FROM app_user WHERE institute_id = $1 AND role = 'student' AND status = 'active') AS students,
            (SELECT count(*) FROM batch WHERE institute_id = $1) AS batches,
            (SELECT count(*) FROM session WHERE institute_id = $1) AS sessions,
            (SELECT count(*) FROM attendance WHERE institute_id = $1) AS attendance,
            (SELECT count(*) FROM invoice WHERE institute_id = $1) AS invoices,
            (SELECT count(*) FROM payment WHERE institute_id = $1) AS payments`,
    [inst.id],
  );
  console.log(`Sessions made: ${made.length}, marks: ${marks.length}, payments: ${pay.length}`);
  console.log(totals[0]);
  console.log(
    `Sign in with ${emailOf('Meena Iyer')} or ${emailOf('Aarav Sharma')}. Password: ${DEMO_PASSWORD}`,
  );
} catch (err) {
  await client.query('ROLLBACK').catch(() => undefined);
  throw err;
} finally {
  await client.end();
}
