#!/usr/bin/env bash
# Runs the Maestro E2E flows for CI, retrying once only for simulator startup failures.
#
# 1. Warm-up: opens the app once and waits for the first content import (subflows/warm-up.yaml),
#    retried once if the app or Maestro's driver fails to start.
# 2. Runs every flow and writes maestro-report.xml (JUnit).
# 3. If Maestro wrote no report (its driver never started), runs every flow again. Otherwise, if
#    every failed flow failed at startup (app crash, driver not ready, app never reaching Home),
#    runs just those flows again, one report each (maestro-report-retry-N.xml). Any other failure is real
#    and fails the job without a retry.
#
# Side effects: drives the booted simulator; writes maestro-report*.xml in the working directory.
# Exit status: 0 when every flow passed (on the first run or the retry), otherwise 1.
set -uo pipefail

REPORT=maestro-report.xml
RETRY_REPORT=maestro-report-retry.xml
# Failure messages that mean the simulator, Expo Go or Maestro failed to start, not the app.
STARTUP_ERRORS='App crashed|driver not ready|not ready in time|"\(Elara Brightleaf\)\.\*" is visible'

echo "::group::Warm-up"
maestro test .maestro/subflows/warm-up.yaml || maestro test .maestro/subflows/warm-up.yaml || echo "Warm-up failed; the flows will report it."
echo "::endgroup::"

maestro test .maestro --format junit --output "$REPORT" && exit 0

if [ ! -s "$REPORT" ]; then
  echo "No report: Maestro didn't start. Running every flow again."
  maestro test .maestro --format junit --output "$RETRY_REPORT"
  exit $?
fi

# Failed flows: "file<TAB>message", one per line.
FAILED=$(python3 -I - "$REPORT" <<'PY'
import sys
import xml.etree.ElementTree as ET
for case in ET.parse(sys.argv[1]).getroot().iter("testcase"):
    failure = case.find("failure")
    if failure is not None:
        print(f"{case.get('file')}\t{(failure.text or '').strip()}")
PY
)
echo "Failed flows:"
echo "$FAILED"

if echo "$FAILED" | cut -f2 | grep -Evq "$STARTUP_ERRORS"; then
  echo "A flow failed a real check; not retrying."
  exit 1
fi

echo "Only startup failures; running those flows again."
STATUS=0
N=0
while IFS= read -r FLOW; do
  N=$((N + 1))
  maestro test "$FLOW" --format junit --output "maestro-report-retry-$N.xml" || STATUS=1
done < <(echo "$FAILED" | cut -f1)
exit $STATUS
