#!/bin/sh
# Usage: scripts/restore.sh backups/dockyard-....dump      REPLACES the current data
. "$(dirname "$0")/_common.sh"
file="${1:?usage: scripts/restore.sh <file>}"
[ -s "$file" ] || { echo "error: $file is missing or empty" >&2; exit 1; }

dc stop api worker
# --single-transaction: everything is restored, or nothing changes.
dc exec -T db pg_restore -U dockyard -d dockyard --clean --if-exists --single-transaction < "$file"
# "up", not "start": it runs migrate first, so an older dump is brought to the current schema.
dc up -d --wait
echo "restored $file"
