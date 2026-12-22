-- Tuitioni: run the whole file in Supabase SQL Editor as postgres.
-- Use a dedicated project, disable the Data API first, and take a backup.
-- First run: provision roles BEFORE the API migrations. No passwords are set or printed.
-- After migrating: run again to verify the installed schema without changing it.
-- See docs/11-operations.md for password prompts, TLS and the migration command.

BEGIN;
SET LOCAL search_path = pg_catalog;

DO $setup$
DECLARE
  installed boolean := to_regclass('public.schema_migrations') IS NOT NULL;
  runtime_role record;
  api_role text;
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'Run as postgres, the same owner that will apply the Tuitioni migrations';
  END IF;

  -- 001_core.sql grants attendance_platform access to ALL tables in public.
  -- Never run that grant against an unrelated application.
  IF installed THEN
    IF to_regclass('public.app_user') IS NULL OR
       to_regclass('public.institute_subscription') IS NULL OR
       NOT EXISTS (SELECT 1 FROM public.schema_migrations WHERE name = '015_plan_choice.sql') THEN
      RAISE EXCEPTION 'Unrecognized or incomplete schema. Review the migration history before continuing';
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1 FROM pg_class
       WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p', 'v', 'm', 'f')
    ) THEN
      RAISE EXCEPTION 'Expected an empty public schema. Use a dedicated database; do not delete existing tables';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'attendance_app') THEN
      CREATE ROLE attendance_app LOGIN NOSUPERUSER NOBYPASSRLS;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'attendance_platform') THEN
      CREATE ROLE attendance_platform LOGIN NOSUPERUSER BYPASSRLS;
    END IF;
  END IF;

  -- Fail instead of changing an existing role, its memberships or its password.
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('attendance_app', 'attendance_platform')) <> 2 THEN
    RAISE EXCEPTION 'Both Tuitioni runtime roles must exist before migration';
  END IF;
  FOR runtime_role IN
    SELECT * FROM pg_roles WHERE rolname IN ('attendance_app', 'attendance_platform')
  LOOP
    IF NOT runtime_role.rolcanlogin OR runtime_role.rolsuper OR runtime_role.rolcreatedb OR
       runtime_role.rolcreaterole OR runtime_role.rolreplication OR
       runtime_role.rolbypassrls <> (runtime_role.rolname = 'attendance_platform') OR
       EXISTS (SELECT 1 FROM pg_auth_members WHERE member = runtime_role.oid) OR
       NOT has_database_privilege(runtime_role.oid, current_database(), 'CONNECT') THEN
      RAISE EXCEPTION 'Unexpected privileges or memberships for %. Review the role; no changes applied', runtime_role.rolname;
    END IF;
  END LOOP;

  -- Older Supabase projects can automatically grant browser roles access to new tables.
  -- Only change defaults for future tables created by this owner in this schema.
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      IF NOT installed THEN
        EXECUTE format(
          'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM %I',
          api_role
        );
      ELSIF EXISTS (
        SELECT 1 FROM pg_class c
         WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
           AND has_table_privilege(api_role, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      ) THEN
        RAISE EXCEPTION 'Unexpected public table access for %. Review Supabase grants before deploying', api_role;
      END IF;
    END IF;
  END LOOP;

  IF installed THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_class WHERE oid = 'public.app_user'::regclass
        AND relrowsecurity AND relforcerowsecurity
    ) OR NOT EXISTS (
      SELECT 1 FROM pg_policy WHERE polrelid = 'public.app_user'::regclass AND polname = 'tenant_isolation'
    ) THEN
      RAISE EXCEPTION 'Tenant isolation is missing on public.app_user';
    END IF;
    IF NOT has_schema_privilege('attendance_app', 'public', 'USAGE') OR
       NOT has_schema_privilege('attendance_platform', 'public', 'USAGE') OR
       NOT has_table_privilege('attendance_app', 'public.app_user', 'SELECT') OR
       has_table_privilege('attendance_app', 'public.platform_admin', 'SELECT,INSERT,UPDATE,DELETE') OR
       has_table_privilege('attendance_app', 'public.payment', 'UPDATE,DELETE,TRUNCATE') OR
       NOT has_table_privilege('attendance_platform', 'public.platform_admin', 'SELECT') OR
       NOT has_column_privilege('attendance_platform', 'public.institute_subscription', 'plan_name', 'SELECT') THEN
      RAISE EXCEPTION 'Unexpected Tuitioni schema grants. Stop and review the migrations';
    END IF;
  END IF;
END;
$setup$;

COMMIT;

-- Leave the result set last so the SQL Editor displays both roles.
SELECT rolname AS role_name, rolcanlogin AS can_login, rolbypassrls AS bypass_rls,
       CASE WHEN to_regclass('public.schema_migrations') IS NULL
            THEN 'Roles ready; set passwords and run migrations'
            ELSE 'Role and schema checks passed'
       END AS result
  FROM pg_roles
 WHERE rolname IN ('attendance_app', 'attendance_platform')
 ORDER BY rolname;
