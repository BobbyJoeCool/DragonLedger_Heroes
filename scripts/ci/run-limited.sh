#!/usr/bin/env bash
# Runs a command, stopping it if it takes too long. Whatever it started is stopped with it,
# also when the command ends by itself, so nothing is left to get in the way of a retry.
# macOS has no `timeout` command, and Maestro can hang after its driver crashes.
#
# Usage: run-limited.sh <seconds> <command> [arguments...]
# Side effects: whatever the command does; ends its whole process group.
# Exit status: the command's own, or 124 when it was stopped (as GNU timeout does).
set -uo pipefail

LIMIT=$1
shift

# Job control gives the command a process group of its own, so its children
# (Maestro starts Java and xcodebuild) can be stopped along with it.
set -m
"$@" < /dev/null &
PID=$!
set +m

# If this script itself is stopped, a cancelled CI job for example, don't leave the command running.
trap 'kill -KILL -- "-$PID" 2> /dev/null; exit 143' INT TERM

END=$((SECONDS + LIMIT))
while kill -0 "$PID" 2> /dev/null; do
  if [ "$SECONDS" -ge "$END" ]; then
    echo "Stopped after $LIMIT seconds: $*" >&2
    # The minus sign means the whole group. Ask first, then force whatever is left.
    kill -TERM -- "-$PID" 2> /dev/null
    sleep 2
    kill -KILL -- "-$PID" 2> /dev/null
    wait "$PID" 2> /dev/null
    exit 124
  fi
  sleep 1
done
wait "$PID"
STATUS=$?
# A command that crashed can leave its children running.
kill -KILL -- "-$PID" 2> /dev/null
exit "$STATUS"
