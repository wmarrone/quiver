#!/usr/bin/env bash
# QVR-196 gate fixture. Calls ci-pr-gate.sh. Does not print NEEDS_JSON or PR_DRAFT.
set -euo pipefail
export LC_ALL=C

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(cd "$SCRIPT_DIR/../.." && pwd)
GATE="$ROOT/.github/scripts/ci-pr-gate.sh"
WF="$ROOT/.github/workflows/ci-pr.yml"

DRAFT_SENTENCE='This pull request is a draft. Mark it ready to run CI.'
FAST_IF='${{ always() && github.event.pull_request.draft != true && (cancelled() || !(needs.changes.result == '"'"'success'"'"' && needs.changes.outputs.plan_only == '"'"'true'"'"')) }}'
TF_IF='${{ always() && github.event.pull_request.draft != true }}'
TYPES='["opened","synchronize","reopened","ready_for_review"]'
NEEDS='["changes","gitleaks","ingest-guard","validate","validate-aggregate","integration","migration-lint","terraform-check","sanitize-integration","terraform-check-security-audit"]'
CHECKOUT='actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09'

failures=0
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

BASE=$(cat <<'EOF'
{
  "changes": {"result": "success", "outputs": {"plan_only": "true"}},
  "gitleaks": {"result": "success", "outputs": {}},
  "ingest-guard": {"result": "success", "outputs": {}},
  "validate": {"result": "skipped", "outputs": {}},
  "validate-aggregate": {"result": "skipped", "outputs": {}},
  "integration": {"result": "success", "outputs": {}},
  "migration-lint": {"result": "skipped", "outputs": {}},
  "sanitize-integration": {"result": "skipped", "outputs": {}},
  "terraform-check": {"result": "success", "outputs": {}},
  "terraform-check-security-audit": {"result": "success", "outputs": {}}
}
EOF
)

note() {
  printf 'GATE\t%s\t%s\n' "$1" "$2"
}

expect_row() {
  local id=$1 draft=$2 json=$3 want_ec=$4 want_err=$5 banned=${6-}
  local out err ec
  out=$(mktemp)
  err=$(mktemp)
  set +e
  if [ "$draft" = unset-needs ]; then
    env -u NEEDS_JSON PR_DRAFT=false bash "$GATE" >"$out" 2>"$err"
  else
    PR_DRAFT="$draft" NEEDS_JSON="$json" bash "$GATE" >"$out" 2>"$err"
  fi
  ec=$?
  set -e
  if [ "$ec" -ne "$want_ec" ] || [ "$(cat "$err")" != "$want_err" ] || [ -s "$out" ]; then
    note "$id" RED
    failures=$((failures + 1))
    return
  fi
  if grep -F -q 'PLAN196JSON' "$err" || grep -F -q 'PLAN196JSON' "$out" || grep -F -q '{' "$err"; then
    note "$id" RED
    failures=$((failures + 1))
    return
  fi
  if [ -n "$banned" ] && { grep -F -q "$banned" "$err" || grep -F -q "$banned" "$out"; }; then
    note "$id" RED
    failures=$((failures + 1))
    return
  fi
  note "$id" PASS
}

code_json() {
  printf '%s' "$BASE" | jq -c '
    .changes.outputs.plan_only = "false"
    | .validate.result = "success"
    | .["validate-aggregate"].result = "success"
    | .integration.result = "success"
    | .["migration-lint"].result = "success"
    | .["sanitize-integration"].result = "success"
  '
}

set_result() {
  local json=$1 id=$2 result=$3
  printf '%s' "$json" | jq -c --arg id "$id" --arg result "$result" '.[$id].result = $result'
}

load_workflow() {
  if ! command -v yq >/dev/null 2>&1 || ! command -v jq >/dev/null 2>&1; then
    note W00 RED
    exit 1
  fi
  if yq --help 2>&1 | grep -q 'jq wrapper'; then
    yq -c '.' "$WF" >"$work/wf.json"
  else
    yq -o=json -I=0 '.' "$WF" >"$work/wf.json"
  fi
}

shape_ok() {
  local file=$1
  jq -e --arg fast "$FAST_IF" --arg tf "$TF_IF" --argjson types "$TYPES" --argjson needs "$NEEDS" --arg checkout "$CHECKOUT" '
    .on.pull_request.types == $types
    and (.jobs.changes | has("if") | not)
    and (.jobs.gitleaks | has("if") | not)
    and (.jobs["ingest-guard"] | has("if") | not)
    and .jobs.validate.if == $fast
    and .jobs["api-unit"].if == $fast
    and .jobs["web-unit"].if == $fast
    and .jobs["unit-rest"].if == $fast
    and .jobs["validate-aggregate"].if == $fast
    and .jobs["integration-shard"].if == $fast
    and .jobs.integration.if == $tf
    and .jobs["migration-lint"].if == $fast
    and .jobs["sanitize-integration"].if == $fast
    and .jobs["terraform-check"].if == $tf
    and .jobs["terraform-check-security-audit"].if == $tf
    and .jobs["ci-pr-gate"].if == "${{ always() }}"
    and .jobs["ci-pr-gate"].needs == $needs
    and (.jobs["ci-pr-gate"] | has("permissions") | not)
    and .permissions == {"contents": "read"}
    and ((.on | keys) == ["pull_request"])
    and (.on | has("pull_request_target") | not)
    and (.on | has("workflow_run") | not)
    and (.on.pull_request | has("paths") | not)
    and (.jobs["ci-pr-gate"].steps[0].uses == $checkout)
    and (.jobs["ci-pr-gate"].steps[0].with["persist-credentials"] == false)
    and (.jobs["ci-pr-gate"].steps[2].run == "bash .github/scripts/ci-pr-gate.sh")
    and ((.jobs["ci-pr-gate"].steps[2].run | contains("${{")) | not)
    and ((.jobs["ci-pr-gate"] | tostring | contains("secrets.")) | not)
  ' "$file" >/dev/null
}

expect_shape() {
  local id=$1 file=$2 want=$3
  local ok=0
  if shape_ok "$file"; then
    ok=1
  fi
  if [ "$ok" -eq "$want" ]; then
    note "$id" PASS
  else
    note "$id" RED
    failures=$((failures + 1))
  fi
}

mutate_if() {
  local id=$1 expr=$2
  jq --arg id "$id" --arg expr "$expr" '.jobs[$id].if = $expr' "$work/wf.json" >"$work/mut.json"
}

CODE=$(code_json)
PLAN=$(printf '%s' "$BASE" | jq -c .)

expect_row QVR-196-AC6-plan-only false "$PLAN" 0 ''
expect_row QVR-196-AC6-code false "$CODE" 0 ''
expect_row QVR-196-AC4-draft-green true "$CODE" 1 "$DRAFT_SENTENCE"
expect_row QVR-196-AC4-draft-skipped true "$PLAN" 1 "$DRAFT_SENTENCE"
expect_row QVR-196-AC4-draft-first true "$(set_result "$CODE" validate failure)" 1 "$DRAFT_SENTENCE"
expect_row QVR-196-AC8-empty-draft '' "$CODE" 0 ''
expect_row QVR-196-AC8-empty-failure '' "$(set_result "$CODE" validate failure)" 1 'failure validate'
expect_row QVR-196-AC8-draft-other yes "$CODE" 1 "$DRAFT_SENTENCE"
expect_row QVR-196-AC4-skip-not-plan false "$(printf '%s' "$PLAN" | jq -c '.changes.outputs.plan_only = "false"')" 1 'skipped validate'
expect_row QVR-196-AC4-failure false "$(set_result "$CODE" validate failure)" 1 'failure validate'
expect_row QVR-196-AC4-cancelled false "$(set_result "$CODE" integration cancelled)" 1 'cancelled integration'
expect_row QVR-196-AC4-tf-skipped false "$(set_result "$PLAN" terraform-check skipped)" 1 'skipped terraform-check'
expect_row QVR-196-AC4-tf-audit-skipped false "$(set_result "$PLAN" terraform-check-security-audit skipped)" 1 'skipped terraform-check-security-audit'
expect_row QVR-196-AC4-tf-other false "$(set_result "$CODE" terraform-check neutral)" 1 'result terraform-check'
expect_row QVR-196-AC4-gitleaks-skipped false "$(set_result "$CODE" gitleaks skipped)" 1 'skipped gitleaks'
expect_row QVR-196-AC4-gitleaks-failure false "$(set_result "$CODE" gitleaks failure)" 1 'failure gitleaks'
expect_row QVR-196-AC4-ingest-failure false "$(set_result "$CODE" ingest-guard failure)" 1 'failure ingest-guard'
expect_row QVR-196-AC4-changes-skipped false "$(set_result "$PLAN" changes skipped)" 1 'skipped changes'
expect_row QVR-196-AC4-missing-job false "$(printf '%s' "$CODE" | jq -c 'del(.validate)')" 1 needs
expect_row QVR-196-AC4-bad-json false '{' 1 needs
expect_row QVR-196-AC4-bad-shape false "$(printf '%s' "$CODE" | jq -c '.validate = "UNTRUSTEDSHAPE"')" 1 needs UNTRUSTEDSHAPE
expect_row QVR-196-AC4-needs-unset unset-needs '' 1 needs

MARKED=$(printf '%s' "$CODE" | jq -c '.changes.outputs.marker = "PLAN196JSON" | .validate.result = "failure"')
expect_row QVR-196-AC8-no-echo false "$MARKED" 1 'failure validate'

if grep -F -q 'eval' "$GATE" || grep -F -q 'curl' "$GATE" || grep -F -q 'git ' "$GATE" || grep -F -q 'github.event' "$GATE"; then
  note QVR-196-AC8-no-eval RED
  failures=$((failures + 1))
else
  note QVR-196-AC8-no-eval PASS
fi

load_workflow
expect_shape QVR-196-AC1-if "$work/wf.json" 1
mutate_if validate "${FAST_IF/github.event.pull_request.draft != true && /}"
expect_shape QVR-196-AC1-if-mutant "$work/mut.json" 0
jq '.jobs.changes.if = "github.event.pull_request.draft != true"' "$work/wf.json" >"$work/mut.json"
expect_shape QVR-196-AC1-changes "$work/wf.json" 1
expect_shape QVR-196-AC1-changes-mutant "$work/mut.json" 0
jq '.on.pull_request.types = ["opened","synchronize","reopened"]' "$work/wf.json" >"$work/mut.json"
expect_shape QVR-196-AC2-types "$work/wf.json" 1
expect_shape QVR-196-AC2-types-mutant "$work/mut.json" 0
jq '.on.pull_request.types += ["converted_to_draft"]' "$work/wf.json" >"$work/mut.json"
expect_shape QVR-196-AC5-types "$work/wf.json" 1
expect_shape QVR-196-AC5-types-mutant "$work/mut.json" 0
jq '.jobs["ci-pr-gate"].if = "${{ success() }}"' "$work/wf.json" >"$work/mut.json"
expect_shape QVR-196-AC4-gate-if "$work/wf.json" 1
expect_shape QVR-196-AC4-gate-if-mutant "$work/mut.json" 0
jq '.jobs["ci-pr-gate"].needs = ["changes"]' "$work/wf.json" >"$work/mut.json"
expect_shape QVR-196-AC4-gate-needs "$work/wf.json" 1
expect_shape QVR-196-AC4-gate-needs-mutant "$work/mut.json" 0
jq '.jobs["ci-pr-gate"].steps[2].run = "echo ${{ secrets.TOKEN }}"' "$work/wf.json" >"$work/mut.json"
expect_shape QVR-196-AC8-permissions "$work/wf.json" 1
expect_shape QVR-196-AC8-permissions-mutant "$work/mut.json" 0
jq '.on.workflow_run = {}' "$work/wf.json" >"$work/mut.json"
expect_shape QVR-196-AC8-triggers "$work/wf.json" 1
expect_shape QVR-196-AC8-triggers-mutant "$work/mut.json" 0

ungated_ok() {
  jq -e '.jobs.gitleaks | has("if") | not' "$1" >/dev/null \
    && jq -e '.jobs["ingest-guard"] | has("if") | not' "$1" >/dev/null
}

if ungated_ok "$work/wf.json"; then
  note QVR-196-AC7-if PASS
else
  note QVR-196-AC7-if RED
  failures=$((failures + 1))
fi
for job in gitleaks ingest-guard; do
  jq --arg job "$job" '.jobs[$job].if = "false"' "$work/wf.json" >"$work/mut.json"
  if ungated_ok "$work/mut.json"; then
    note "QVR-196-AC7-if-${job}" 'SURVIVED'
    failures=$((failures + 1))
  else
    note "QVR-196-AC7-if-${job}" RED
  fi
done

if [ "$failures" -eq 0 ]; then
  printf 'RESULT\tPASS\tfailures:0\n'
  exit 0
fi
printf 'RESULT\tFAIL\tfailures:%s\n' "$failures"
exit 1
