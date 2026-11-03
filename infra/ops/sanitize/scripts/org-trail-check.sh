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
name=$(aws cloudtrail describe-trails --include-shadow-trails --output text --query "trailList[?IsOrganizationTrail==\`true\`].Name | [0]")
if [ -z "${name}" ] || [ "${name}" = None ]; then exit 0; fi
selectors=$(aws cloudtrail get-event-selectors --trail-name "${name}" --output json)
if printf '%s' "${selectors}" | node --input-type=module -e '
const raw = await new Promise((resolve, reject) => {
  const chunks = []
  process.stdin.on("data", (chunk) => chunks.push(chunk))
  process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
  process.stdin.on("error", reject)
})
const body = JSON.parse(raw)
const basic = (body.EventSelectors ?? []).some((selector) => selector.IncludeManagementEvents === true)
const advanced = (body.AdvancedEventSelectors ?? []).some((selector) =>
  (selector.FieldSelectors ?? []).some(
    (field) => field.Field === "eventCategory" && (field.Equals ?? []).includes("Management"),
  ),
)
const excludesRds = (body.AdvancedEventSelectors ?? []).some((selector) =>
  (selector.FieldSelectors ?? []).some(
    (field) => field.Field === "eventSource" && (field.NotEquals ?? []).includes("rds.amazonaws.com"),
  ),
)
process.exit(basic || advanced ? (excludesRds ? 1 : 0) : 1)
'
then
  result=pass
fi
