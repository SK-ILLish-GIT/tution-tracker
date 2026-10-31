-- AttendanceBuddy core schema (docs/03-data-model.md).
-- Money is stored as integer minor units (paise).
-- Tenant = institute (one private teacher). Every tenant table carries institute_id and is
-- protected by row-level security keyed on the `app.institute_id` setting.

CREATE FUNCTION app_current_institute() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.institute_id', true), '')::uuid $$;

-- ───────────────────────── institute (tenant root) ─────────────────────────
CREATE TABLE institute (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name               text NOT NULL,
  slug               text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  logo_url           text,
  subject            text,
  contact_phone      text,
  approval_status    text NOT NULL DEFAULT 'pending'
                       CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  status             text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  timezone           text NOT NULL DEFAULT 'Asia/Kolkata',
  currency           text NOT NULL DEFAULT 'INR',
  invoice_due_day    int  NOT NULL DEFAULT 5 CHECK (invoice_due_day BETWEEN 1 AND 28),
  edit_window_days   int  NOT NULL DEFAULT 7 CHECK (edit_window_days >= 0),
  low_attendance_pct int  NOT NULL DEFAULT 75 CHECK (low_attendance_pct BETWEEN 0 AND 100),
  terms_accepted_at  timestamptz,
  closed_at          timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now()
);

-- ───────────────────────── users ─────────────────────────
CREATE TABLE app_user (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id    uuid NOT NULL REFERENCES institute (id),
  role            text NOT NULL CHECK (role IN ('teacher', 'student', 'admin')),
  email           text NOT NULL,
  password_hash   text NOT NULL,
  full_name       text NOT NULL,
  phone           text,
  guardian_name   text,
  guardian_phone  text,
  date_of_birth   date,
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, institute_id)
);
CREATE UNIQUE INDEX app_user_email_per_institute ON app_user (institute_id, lower(email));
-- 1 institute = 1 teacher (MVP).
CREATE UNIQUE INDEX app_user_one_teacher ON app_user (institute_id) WHERE role = 'teacher';

CREATE TABLE refresh_token (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id  uuid NOT NULL REFERENCES institute (id),
  user_id       uuid NOT NULL REFERENCES app_user (id),
  token_hash    text NOT NULL UNIQUE,
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refresh_token_user ON refresh_token (user_id);

-- ───────────────────────── batches & schedule ─────────────────────────
CREATE TABLE batch (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id      uuid NOT NULL REFERENCES institute (id),
  owner_teacher_id  uuid NOT NULL REFERENCES app_user (id),
  name              text NOT NULL,
  subject           text,
  location          text,
  start_date        date NOT NULL,
  end_date          date,
  monthly_fee       bigint NOT NULL CHECK (monthly_fee >= 0),
  admission_fee     bigint CHECK (admission_fee >= 0),
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, institute_id)
);
CREATE INDEX batch_institute ON batch (institute_id, status);

CREATE TABLE schedule_rule (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id  uuid NOT NULL REFERENCES institute (id),
  batch_id      uuid NOT NULL REFERENCES batch (id) ON DELETE CASCADE,
  weekday       int  NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time    time NOT NULL,
  duration_min  int  NOT NULL CHECK (duration_min > 0)
);
CREATE INDEX schedule_rule_batch ON schedule_rule (batch_id);

CREATE TABLE holiday (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id  uuid NOT NULL REFERENCES institute (id),
  date          date NOT NULL,
  name          text NOT NULL,
  batch_id      uuid REFERENCES batch (id) ON DELETE CASCADE -- null = institute-wide
);
CREATE INDEX holiday_institute_date ON holiday (institute_id, date);

CREATE TABLE session (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id       uuid NOT NULL REFERENCES institute (id),
  batch_id           uuid NOT NULL REFERENCES batch (id) ON DELETE CASCADE,
  starts_at          timestamptz NOT NULL,
  ends_at            timestamptz NOT NULL,
  status             text NOT NULL DEFAULT 'scheduled'
                       CHECK (status IN ('scheduled', 'held', 'cancelled')),
  cancel_reason      text,
  is_extra           boolean NOT NULL DEFAULT false,
  checkin_code       text CHECK (checkin_code ~ '^[0-9]{6}$'),
  checkin_opens_at   timestamptz,
  checkin_closes_at  timestamptz,
  list_approved_at   timestamptz,
  marked_by          uuid REFERENCES app_user (id),
  marked_at          timestamptz,
  UNIQUE (batch_id, starts_at),
  UNIQUE (id, institute_id)
);
CREATE INDEX session_batch_time ON session (institute_id, batch_id, starts_at);

-- ───────────────────────── enrollment & attendance ─────────────────────────
CREATE TABLE enrollment (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id     uuid NOT NULL REFERENCES institute (id),
  batch_id         uuid NOT NULL REFERENCES batch (id),
  student_id       uuid NOT NULL REFERENCES app_user (id),
  status           text NOT NULL DEFAULT 'active'
                     CHECK (status IN ('active', 'withdrawn', 'transferred')),
  joined_on        date NOT NULL DEFAULT current_date,
  left_on          date,
  fee_override     bigint CHECK (fee_override >= 0),
  discount_amount  bigint CHECK (discount_amount >= 0), -- fixed amount off per month
  credit_balance   bigint NOT NULL DEFAULT 0 CHECK (credit_balance >= 0),
  fee_note         text,
  enrolled_by      uuid REFERENCES app_user (id),
  UNIQUE (id, institute_id)
);
CREATE UNIQUE INDEX enrollment_one_active ON enrollment (batch_id, student_id)
  WHERE status = 'active';
CREATE INDEX enrollment_student ON enrollment (student_id);
CREATE INDEX enrollment_batch ON enrollment (batch_id);

CREATE TABLE attendance (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id   uuid NOT NULL REFERENCES institute (id),
  session_id     uuid NOT NULL REFERENCES session (id) ON DELETE CASCADE,
  enrollment_id  uuid NOT NULL REFERENCES enrollment (id),
  status         text NOT NULL CHECK (status IN ('present', 'absent')),
  source         text NOT NULL CHECK (source IN ('teacher', 'self_checkin')),
  confirmed      boolean NOT NULL DEFAULT false,
  marked_by      uuid REFERENCES app_user (id),
  marked_at      timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, enrollment_id)
);
CREATE INDEX attendance_enrollment ON attendance (enrollment_id, session_id);

-- ───────────────────────── fees ─────────────────────────
CREATE TABLE invoice (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id   uuid NOT NULL REFERENCES institute (id),
  enrollment_id  uuid NOT NULL REFERENCES enrollment (id),
  kind           text NOT NULL DEFAULT 'monthly' CHECK (kind IN ('monthly', 'admission')),
  period         date, -- first day of the month; null for admission invoices
  amount_due     bigint NOT NULL CHECK (amount_due >= 0), -- snapshot at generation
  due_date       date NOT NULL,
  status         text NOT NULL DEFAULT 'due'
                   CHECK (status IN ('due', 'pending_approval', 'partially_paid', 'paid', 'void')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, institute_id)
);
CREATE UNIQUE INDEX invoice_once ON invoice (enrollment_id, kind, coalesce(period, DATE '1900-01-01'));
CREATE INDEX invoice_status_due ON invoice (institute_id, status, due_date);

CREATE TABLE payment_claim (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id    uuid NOT NULL REFERENCES institute (id),
  invoice_id      uuid NOT NULL REFERENCES invoice (id),
  student_id      uuid NOT NULL REFERENCES app_user (id),
  claimed_amount  bigint NOT NULL CHECK (claimed_amount > 0),
  amount          bigint CHECK (amount > 0), -- accepted amount (teacher may correct it)
  method          text NOT NULL CHECK (method IN ('cash', 'upi', 'bank', 'other')),
  reference       text,
  note            text,
  paid_on         date NOT NULL,
  status          text NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'accepted', 'rejected', 'withdrawn')),
  decided_by      uuid REFERENCES app_user (id),
  decided_at      timestamptz,
  reject_reason   text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, institute_id)
);
-- One pending claim per invoice.
CREATE UNIQUE INDEX payment_claim_one_pending ON payment_claim (invoice_id)
  WHERE status = 'pending';

CREATE TABLE payment (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id  uuid NOT NULL REFERENCES institute (id),
  invoice_id    uuid NOT NULL REFERENCES invoice (id),
  claim_id      uuid REFERENCES payment_claim (id),
  receipt_no    text NOT NULL UNIQUE,
  amount        bigint NOT NULL CHECK (amount > 0),
  method        text NOT NULL CHECK (method IN ('cash', 'upi', 'bank', 'other', 'credit')),
  reference     text,
  received_by   uuid REFERENCES app_user (id),
  received_on   date NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payment_invoice ON payment (invoice_id);

-- ───────────────────────── communication & support ─────────────────────────
CREATE TABLE notice (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id  uuid NOT NULL REFERENCES institute (id),
  batch_id      uuid REFERENCES batch (id) ON DELETE CASCADE, -- null = whole institute
  author_id     uuid NOT NULL REFERENCES app_user (id),
  title         text NOT NULL,
  body          text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notification (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id  uuid NOT NULL REFERENCES institute (id),
  user_id       uuid NOT NULL REFERENCES app_user (id),
  type          text NOT NULL,
  payload       jsonb NOT NULL DEFAULT '{}',
  read_at       timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notification_user ON notification (user_id, read_at);

CREATE TABLE support_ticket (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id  uuid NOT NULL REFERENCES institute (id),
  user_id       uuid NOT NULL REFERENCES app_user (id),
  subject       text NOT NULL,
  message       text NOT NULL,
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id  uuid NOT NULL REFERENCES institute (id),
  actor_id      uuid REFERENCES app_user (id),
  entity        text NOT NULL,
  entity_id     uuid,
  action        text NOT NULL,
  before        jsonb,
  after         jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_entity ON audit_log (institute_id, entity, entity_id);

-- ───────────────────────── platform (super-admin) ─────────────────────────
CREATE TABLE platform_admin (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          text NOT NULL UNIQUE,
  password_hash  text NOT NULL,
  name           text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE billing_slab (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  min_students    int NOT NULL CHECK (min_students >= 0),
  max_students    int, -- null = open-ended
  monthly_price   bigint CHECK (monthly_price >= 0), -- paise; null = custom quote
  currency        text NOT NULL DEFAULT 'INR',
  active_from     date NOT NULL DEFAULT current_date,
  active_to       date
);

CREATE TABLE institute_subscription (
  institute_id          uuid PRIMARY KEY REFERENCES institute (id),
  status                text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  custom_price_override bigint CHECK (custom_price_override >= 0),
  started_at            timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE platform_invoice (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id          uuid NOT NULL REFERENCES institute (id),
  period                date NOT NULL,
  active_student_count  int NOT NULL,
  slab_id               uuid REFERENCES billing_slab (id),
  amount                bigint NOT NULL CHECK (amount >= 0),
  status                text NOT NULL DEFAULT 'due' CHECK (status IN ('due', 'paid', 'void')),
  due_date              date NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (institute_id, period)
);

CREATE TABLE platform_payment (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform_invoice_id  uuid NOT NULL REFERENCES platform_invoice (id),
  amount               bigint NOT NULL CHECK (amount > 0),
  method               text NOT NULL,
  reference            text,
  received_on          date NOT NULL
);

-- Launch slabs (docs/08-platform-billing.md). Prices in paise.
INSERT INTO billing_slab (min_students, max_students, monthly_price) VALUES
  (1,    50,   49900),
  (51,   100,  89900),
  (101,  250,  199900),
  (251,  500,  349900),
  (501,  1000, 599900),
  (1001, NULL, NULL);

-- ───────────────────────── row-level security ─────────────────────────
-- Tenant tables: a row is visible and writable only when institute_id matches the
-- institute set for the current transaction via set_config('app.institute_id', ..., true).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'app_user', 'refresh_token', 'batch', 'schedule_rule', 'holiday', 'session',
    'enrollment', 'attendance', 'invoice', 'payment_claim', 'payment', 'notice',
    'notification', 'support_ticket', 'audit_log', 'institute_subscription', 'platform_invoice'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (institute_id = app_current_institute())
         WITH CHECK (institute_id = app_current_institute())', t);
  END LOOP;
END $$;

-- institute: anyone can read (needed to resolve a slug before the tenant is known);
-- anyone can register; only the owning tenant can update its own row.
ALTER TABLE institute ENABLE ROW LEVEL SECURITY;
ALTER TABLE institute FORCE ROW LEVEL SECURITY;
CREATE POLICY institute_read   ON institute FOR SELECT USING (true);
CREATE POLICY institute_insert ON institute FOR INSERT WITH CHECK (true);
CREATE POLICY institute_update ON institute FOR UPDATE
  USING (id = app_current_institute()) WITH CHECK (id = app_current_institute());

-- ───────────────────────── privileges ─────────────────────────
-- Roles are created by docker/initdb/01-roles.sql (dev) or the hosting setup (prod).
DO $$
DECLARE t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'attendance_app') THEN
    GRANT USAGE ON SCHEMA public TO attendance_app;
    FOREACH t IN ARRAY ARRAY[
      'app_user', 'refresh_token', 'batch', 'schedule_rule', 'holiday', 'session',
      'enrollment', 'attendance', 'invoice', 'payment_claim', 'notice', 'notification',
      'support_ticket'
    ] LOOP
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO attendance_app', t);
    END LOOP;
    -- Ledger and audit are append-only for the application.
    GRANT SELECT, INSERT ON payment, audit_log TO attendance_app;
    GRANT SELECT, INSERT, UPDATE ON institute TO attendance_app;
    GRANT SELECT, INSERT ON institute_subscription TO attendance_app;
    GRANT SELECT ON platform_invoice, billing_slab TO attendance_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'attendance_platform') THEN
    GRANT USAGE ON SCHEMA public TO attendance_platform;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO attendance_platform;
  END IF;
END $$;
