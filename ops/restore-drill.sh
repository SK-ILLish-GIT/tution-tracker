#!/usr/bin/env bash
# Proves a backup can be restored, without touching the live database:
#   1. dumps the source database,
#   2. restores it into a scratch database,
#   3. compares row counts for every table,
#   4. checks the restored copy still keeps teachers' data apart (row-level security),
#   5. deletes the scratch database.
#
#   ops/restore-drill.sh                   # source "attendance", scratch "attendance_restore_drill"
#   DB_NAME=attendance ops/restore-drill.sh
#   BACKUP_FILE=backups/attendance-20261101-020000.dump ops/restore-drill.sh   # test a real backup file
#
# Run it after every change to the schema, and at least once a quarter. It exits non-zero on any
# difference. The application role used for the isolation check is APP_ROLE (default attendance_app).
set -euo pipefail

DB_NAME="${DB_NAME:-attendance}"
SCRATCH="${SCRATCH_DB:-attendance_restore_drill}"
APP_ROLE="${APP_ROLE:-attendance_app}"
APP_PASSWORD="${APP_PASSWORD:-attendance_app}"
TABLES="institute app_user batch schedule_rule session enrollment attendance invoice payment_claim payment notice notification audit_log refresh_token holiday support_ticket platform_invoice platform_payment billing_slab institute_subscription password_reset"

if [[ "$SCRATCH" == "$DB_NAME" ]]; then echo "Scratch and source database are the same." >&2; exit 2; fi

tmp="$(mktemp -d)"
trap 'dropdb --if-exists "$SCRATCH" >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT

dump="${BACKUP_FILE:-$tmp/source.dump}"
if [[ -z "${BACKUP_FILE:-}" ]]; then
  echo "Dumping $DB_NAME …"
  pg_dump --format=custom --no-owner --file="$dump" "$DB_NAME"
fi

echo "Restoring into $SCRATCH …"
dropdb --if-exists "$SCRATCH"
createdb "$SCRATCH"
pg_restore --no-owner --dbname="$SCRATCH" --exit-on-error "$dump"

echo
printf '%-26s %12s %12s\n' "table" "original" "restored"
bad=0
for t in $TABLES; do
  a="$(psql -Atq "$DB_NAME" -c "SELECT count(*) FROM $t")"
  b="$(psql -Atq "$SCRATCH" -c "SELECT count(*) FROM $t")"
  mark=""; if [[ "$a" != "$b" ]]; then mark="  <-- DIFFERENT"; bad=1; fi
  printf '%-26s %12s %12s%s\n' "$t" "$a" "$b" "$mark"
done

# Row-level security must come back with the data: with no workspace chosen, the application role
# must see nothing at all.
visible="$(PGPASSWORD="$APP_PASSWORD" psql -Atq -U "$APP_ROLE" -h "${PGHOST:-localhost}" "$SCRATCH" -c "SELECT count(*) FROM app_user")"
echo
if [[ "$visible" == "0" ]]; then
  echo "Tenant isolation after restore: ok (the application role sees $visible users with no workspace set)"
else
  echo "Tenant isolation after restore: BROKEN (the application role sees $visible users)" >&2
  bad=1
fi

if [[ "$bad" == "0" ]]; then echo "Restore drill passed."; else echo "Restore drill FAILED." >&2; exit 1; fi
