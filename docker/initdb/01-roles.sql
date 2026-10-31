-- Runs once, when the dev database volume is first created.
-- Dev-only passwords. Production roles are created by the hosting setup.

-- Application role: RLS is enforced for it (tenant isolation).
CREATE ROLE attendance_app LOGIN PASSWORD 'attendance_app' NOSUPERUSER NOBYPASSRLS;

-- Platform (super-admin) role: needs cross-tenant access, so it bypasses RLS.
CREATE ROLE attendance_platform LOGIN PASSWORD 'attendance_platform' NOSUPERUSER BYPASSRLS;

CREATE DATABASE attendance_test;
