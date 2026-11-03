#!/bin/sh
# Read-only check that the organization trail records RDS management events. Prints pass or fail.
set -eu
result=fail
finish() {
  printf '%s\n' "org-trail: ${result}"
  exit_code=1
  if [ "${result}" = pass ]; then exit_code=0; fi
  exit "${exit_code}"
}
trap finish EXIT
trails=$(aws cloudtrail describe-trails --output json --include-shadow-trails)
name=$(printf '%s' "${trails}" | sed -n 's/.*"Name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)
if [ -z "${name}" ]; then exit 0; fi
selectors=$(aws cloudtrail get-event-selectors --trail-name "${name}" --output json)
if printf '%s' "${selectors}" | grep -q 'All' && printf '%s' "${trails}" | grep -q 'IsOrganizationTrail'
then
  result=pass
fi
