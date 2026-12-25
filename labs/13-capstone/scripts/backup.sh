#!/bin/sh
# Usage: scripts/backup.sh            writes backups/dockyard-<UTC time>.dump and keeps the newest 14
. "$(dirname "$0")/_common.sh"
umask 077
mkdir -p backups
file="backups/dockyard-$(date -u +%Y%m%dT%H%M%SZ).dump"

# Write to a temporary name first: a half-written file must never look like a backup.
dc exec -T db pg_dump -U dockyard -Fc dockyard > "$file.partial"
# pg_restore --list reads the table of contents, so it catches a truncated or empty file.
dc exec -T db pg_restore --list < "$file.partial" > /dev/null
mv "$file.partial" "$file"

ls -1t backups/*.dump | tail -n +15 | while read -r old; do rm -- "$old"; done
echo "$file"
