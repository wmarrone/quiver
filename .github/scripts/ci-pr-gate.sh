#!/usr/bin/env bash
# QVR-196 ci-pr gate. Reads NEEDS_JSON and PR_DRAFT from the environment.
set -euo pipefail

DRAFT_SENTENCE='This pull request is a draft. Mark it ready to run CI.'

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

require_needs_text() {
  if [ -z "${NEEDS_JSON+x}" ] || [ -z "$NEEDS_JSON" ]; then
    fail needs
  fi
  if ! printf '%s' "$NEEDS_JSON" | jq -e 'type == "object"' >/dev/null 2>&1; then
    fail needs
  fi
}

require_job_keys() {
  local got want
  got=$(printf '%s' "$NEEDS_JSON" | jq -c '[keys[]] | sort')
  want='["changes","gitleaks","ingest-guard","integration","migration-lint","sanitize-integration","terraform-check","terraform-check-security-audit","validate","validate-aggregate"]'
  if [ "$got" != "$want" ]; then
    fail needs
  fi
}

reject_draft() {
  local draft=${PR_DRAFT-}
  if [ -n "$draft" ] && [ "$draft" != "false" ]; then
    fail "$DRAFT_SENTENCE"
  fi
}

job_ids() {
  printf '%s\n' changes gitleaks ingest-guard terraform-check terraform-check-security-audit validate validate-aggregate integration migration-lint sanitize-integration
}

entry_is_shaped() {
  printf '%s' "$NEEDS_JSON" | jq -e --arg id "$1" '
    (.[$id] | type) == "object"
    and (.[$id].result | type) == "string"
    and (((.[$id] | has("outputs")) | not) or (.[$id].outputs | type) == "object")
  ' >/dev/null 2>&1
}

first_job_problem() {
  local id
  while IFS= read -r id; do
    if ! entry_is_shaped "$id"; then
      printf '%s\n' needs
      return
    fi
  done < <(job_ids)
  printf '%s' "$NEEDS_JSON" | jq -r '
    def problem($id):
      .[$id].result as $result
      | if $result == "success" then empty
        elif $result == "failure" then "failure \($id)"
        elif $result == "cancelled" then "cancelled \($id)"
        elif $result == "skipped" then "skipped \($id)"
        else "result \($id)"
        end;
    .changes.result as $changes
    | (.changes.outputs.plan_only // "") as $plan
    | [
        (["changes", "gitleaks", "ingest-guard"][] as $id | problem($id)),
        (["terraform-check", "terraform-check-security-audit"][] as $id | problem($id)),
        (
          ["validate", "validate-aggregate", "integration", "migration-lint", "sanitize-integration"][] as $id
          | .[$id].result as $result
          | if $result == "skipped" and $changes == "success" and $plan == "true" then empty
            else problem($id)
            end
        )
      ]
    | if length == 0 then empty else .[0] end
  ' 2>/dev/null || printf '%s\n' needs
}

main() {
  local problem
  require_needs_text
  require_job_keys
  reject_draft
  problem=$(first_job_problem)
  if [ -n "$problem" ]; then
    fail "$problem"
  fi
}

main
