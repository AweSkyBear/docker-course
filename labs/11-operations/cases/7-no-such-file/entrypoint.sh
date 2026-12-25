#!/bin/sh
set -e
export STARTED_AT="$(date -u +%H:%M:%S)"
exec "$@"
