// Test database connections. Defaults match a local Postgres with the roles from
// docker/initdb/01-roles.sql; CI and other machines override them via env.
export const testUrls = {
  admin: process.env.TEST_ADMIN_DATABASE_URL ?? 'postgres://localhost:5432/attendance_test',
  app:
    process.env.TEST_DATABASE_URL ??
    'postgres://attendance_app:attendance_app@localhost:5432/attendance_test',
  platform:
    process.env.TEST_PLATFORM_DATABASE_URL ??
    'postgres://attendance_platform:attendance_platform@localhost:5432/attendance_test',
};
