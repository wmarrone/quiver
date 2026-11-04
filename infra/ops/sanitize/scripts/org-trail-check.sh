#!/bin/sh
# Read-only check that the organization trail records management events. Prints pass or fail.
set -eu
result=fail
finish() {
  printf '%s\n' "org-trail: ${result}"
  exit_code=1
  if [ "${result}" = pass ]; then exit_code=0; fi
  exit "${exit_code}"
}
trap finish EXIT
if ! name=$(aws cloudtrail describe-trails --include-shadow-trails --output text --query "trailList[?IsOrganizationTrail==\`true\`].Name | [0]"); then
  exit 1
fi
if [ -z "${name}" ] || [ "${name}" = None ]; then
  exit 1
fi
if ! selectors=$(aws cloudtrail get-event-selectors --trail-name "${name}" --output json); then
  exit 1
fi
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
const excludes = (source) => (body.AdvancedEventSelectors ?? []).some((selector) =>
  (selector.FieldSelectors ?? []).some(
    (field) => field.Field === "eventSource" && (field.NotEquals ?? []).includes(source),
  ),
)
process.exit(basic || advanced ? (excludes("rds.amazonaws.com") || excludes("ssm.amazonaws.com") ? 1 : 0) : 1)
'
then
  result=pass
fi
