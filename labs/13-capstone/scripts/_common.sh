# Sourced by the other scripts. Runs from the lab folder and defines the one compose command they share.
set -eu
cd "$(dirname "$0")/.."

[ -f .env.prod ] || { echo "error: .env.prod is missing. Start from .env.prod.example." >&2; exit 1; }

# TAG must have a value even for commands that ignore it, because compose.prod.yaml requires one.
dc() {
  TAG="${TAG:-$(cat .deployed-tag 2>/dev/null || echo none)}" \
    docker compose --env-file .env.prod -f compose.yaml -f compose.prod.yaml "$@"
}
