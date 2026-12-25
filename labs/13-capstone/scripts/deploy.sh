#!/bin/sh
# Usage: scripts/deploy.sh <tag>      deploy a version; run it with an old tag to roll back
# Order: pull, back up, switch, wait for health, and return to the previous tag if that fails.
. "$(dirname "$0")/_common.sh"
new="${1:?usage: scripts/deploy.sh <tag>}"
old="$(cat .deployed-tag 2>/dev/null || true)"

# Pull first: a missing image or a registry outage must not touch the running version.
[ "${SKIP_PULL:-}" = 1 ] || TAG="$new" dc pull

[ -z "$old" ] || sh scripts/backup.sh

if TAG="$new" dc up -d --remove-orphans --wait --wait-timeout 120; then
  echo "$new" > .deployed-tag
  echo "deployed $new (previous: ${old:-none})"
  exit 0
fi

echo "error: $new did not become healthy" >&2
TAG="$new" dc logs --tail 30 migrate api worker >&2 || true
if [ -n "$old" ]; then
  echo "rolling back to $old" >&2
  TAG="$old" dc up -d --remove-orphans --wait --wait-timeout 120
fi
exit 1
