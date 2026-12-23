#!/usr/bin/env bash
# Runs the Maestro E2E flows for CI, retrying once only for simulator startup failures.
#
# 1. Warm-up: opens the app once and waits for the first content import (subflows/warm-up.yaml),
#    retried once if the app or Maestro's driver fails to start, or if it hangs (Maestro doesn't
#    always exit after its driver crashes): each attempt gets WARM_UP_LIMIT seconds.
# 2. Runs every flow and writes maestro-report.xml (JUnit).
# 3. If Maestro wrote no report (its driver never started), runs every flow again. Otherwise, if
#    every failed flow failed during startup (its open-app subflow never finished: simulator,
#    driver or Expo Go trouble; see startup_failures.py), runs just those flows again, one report
#    each (maestro-report-retry-N.xml). A failure after the app reached Home, crashes included,
#    is real and fails the job without a retry.
#
# Side effects: drives the booted simulator; writes maestro-report*.xml in the working directory.
# Exit status: 0 when every flow passed (on the first run or the retry), otherwise 1.
set -uo pipefail

REPORT=maestro-report.xml
RETRY_REPORT=maestro-report-retry.xml
TESTS_DIR="$HOME/.maestro/tests"
# 14 minutes: up to 3 for the driver to start and 10 for the content import (OPEN_TIMEOUT in
# warm-up.yaml), so this only stops one that hangs. Warm-ups that passed took 2.5 to 9.
# The tests set a shorter one.
WARM_UP_LIMIT=${WARM_UP_LIMIT:-840}

# The app Maestro's driver runs as inside the simulator (UI_TEST_RUNNER_APP_BUNDLE_ID in its source).
DRIVER_APP=dev.mobile.maestro-driver-iosUITests.xctrunner

# Opens the app once and waits for the content import, within the limit. When that fails, closes
# the driver's app: stopping Maestro can leave it stuck in the simulator, where the next start
# would run into it. Closing fails when it isn't running, which is fine.
# Exit status: 0 when the warm-up passed, otherwise 1. Ends the whole script when it's interrupted.
warm_up() {
  "$(dirname "$0")/run-limited.sh" "$WARM_UP_LIMIT" maestro test .maestro/subflows/warm-up.yaml && return 0
  # 143 is run-limited.sh being interrupted (Ctrl-C, for example): someone wants to stop, not retry.
  [ $? -eq 143 ] && exit 143
  "$(dirname "$0")/run-limited.sh" 30 xcrun simctl terminate booted "$DRIVER_APP" || true
  return 1
}

echo "::group::Warm-up"
warm_up || warm_up || echo "Warm-up failed; the flows will report it."
echo "::endgroup::"

maestro test .maestro --format junit --output "$REPORT" && exit 0

if [ ! -s "$REPORT" ]; then
  echo "No report: Maestro didn't start. Running every flow again."
  maestro test .maestro --format junit --output "$RETRY_REPORT"
  exit $?
fi

# Failed flows: "startup<TAB>file" or "real<TAB>file<TAB>message", one per line.
FAILED=$(python3 -I "$(dirname "$0")/startup_failures.py" "$REPORT" "$TESTS_DIR")
echo "Failed flows:"
echo "$FAILED"

if [ -z "$FAILED" ] || echo "$FAILED" | grep -q "^real"; then
  echo "A flow failed after startup (or the report lists no failures); not retrying."
  exit 1
fi

echo "Only startup failures; running those flows again."
STATUS=0
N=0
while IFS= read -r FLOW; do
  N=$((N + 1))
  maestro test "$FLOW" --format junit --output "maestro-report-retry-$N.xml" || STATUS=1
done < <(echo "$FAILED" | cut -f2)
exit $STATUS
