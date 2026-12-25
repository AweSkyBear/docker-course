#!/bin/sh
set -e

if [ -z "$BOARD_TITLE" ]; then
  echo "BOARD_TITLE is required, for example: -e BOARD_TITLE=Quotes" >&2
  exit 1
fi

# Replace this shell with the command (CMD), so that it receives signals such as SIGTERM.
exec "$@"
