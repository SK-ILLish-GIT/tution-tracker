#!/usr/bin/env bash
# Takes a compressed backup of the application database and removes old ones.
#
#   ops/backup.sh                       # uses the settings below
#   BACKUP_DIR=/mnt/backups KEEP_DAYS=30 PGHOST=db.internal PGUSER=backup ops/backup.sh
#
# Connection settings are the standard Postgres ones (PGHOST, PGPORT, PGUSER, PGPASSWORD). The user
# needs to be able to read every table, which the database owner can; the application's own roles
# cannot (row-level security hides other teachers' rows from them), so never back up as those.
#
# A backup holds every teacher's and student's personal data and password hashes. Keep it off the
# server, encrypted, with the same care as the database itself.
set -euo pipefail

DB_NAME="${DB_NAME:-attendance}"
BACKUP_DIR="${BACKUP_DIR:-$(dirname "$0")/../backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
stamp="$(date +%Y%m%d-%H%M%S)"
file="$BACKUP_DIR/${DB_NAME}-${stamp}.dump"

# Custom format: compressed, and pg_restore can restore parts of it.
pg_dump --format=custom --no-owner --file="$file.partial" "$DB_NAME"
mv "$file.partial" "$file"
chmod 600 "$file"

# Prove the file is readable before trusting it.
pg_restore --list "$file" > /dev/null

find "$BACKUP_DIR" -name "${DB_NAME}-*.dump" -mtime +"$KEEP_DAYS" -delete
echo "Backup written: $file ($(du -h "$file" | cut -f1))"
