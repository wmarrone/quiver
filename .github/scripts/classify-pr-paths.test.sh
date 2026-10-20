#!/usr/bin/env bash
# Fixture self-test for classify-pr-paths.sh. Each fixture has an id and the
# mutation that must turn it red. Stderr from the classifier stays in a temp
# file and is not copied to this script's stdout or stderr.
set -euo pipefail
export LC_ALL=C

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(cd "$SCRIPT_DIR/../.." && pwd)
WF="${QVR93_WORKFLOW:-$ROOT/.github/workflows/ci-pr.yml}"
# QVR93_CLASSIFIER points the fixture rows at a temp copy. The mutation
# script sets it. The default is the classifier next to this test.
CLASSIFIER="${QVR93_CLASSIFIER:-$ROOT/.github/scripts/classify-pr-paths.sh}"
MERGE_SCRIPT="${QVR93_MERGE_SCRIPT:-$ROOT/.github/scripts/classify-merge-diff.sh}"
# Proof commits may widen this list. The reviewed value is master only.
expected_branches='["master"]'

failures=0
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
printf 'true\n' >"$work/word-true"
printf 'false\n' >"$work/word-false"

# ubuntu-latest already ships mikefarah yq 4 and jq. A kislyuk yq (the jq
# wrapper) writes the same JSON for this workflow, including the key "on".
# Structural checks run through jq. This does not apt-get install yq.
load_workflow_json() {
  if ! command -v yq >/dev/null 2>&1 || ! command -v jq >/dev/null 2>&1; then
    printf 'WORKFLOW\tW00\tRED\tyq-or-jq-missing\n' >&2
    exit 1
  fi
  if yq --help 2>&1 | grep -q 'jq wrapper'; then
    yq -c '.' "$WF" >"$work/wf.json"
  else
    yq -o=json -I=0 '.' "$WF" >"$work/wf.json"
  fi
}

wf_raw() {
  jq -r "$1" "$work/wf.json"
}

ok_eq() {
  local id=$1 label=$2 got=$3 want=$4
  if [ "$got" = "$want" ]; then
    printf 'WORKFLOW\t%s\tPASS\t%s\n' "$id" "$label"
  else
    printf 'WORKFLOW\t%s\tRED\t%s\n' "$id" "$label"
    failures=$((failures + 1))
  fi
}

ok_has() {
  local id=$1 label=$2 hay=$3 needle=$4
  case "$hay" in
    *"$needle"*)
      printf 'WORKFLOW\t%s\tPASS\t%s\n' "$id" "$label"
      ;;
    *)
      printf 'WORKFLOW\t%s\tRED\t%s\n' "$id" "$label"
      failures=$((failures + 1))
      ;;
  esac
}

ok_lacks() {
  local id=$1 label=$2 hay=$3 needle=$4
  case "$hay" in
    *"$needle"*)
      printf 'WORKFLOW\t%s\tRED\t%s\n' "$id" "$label"
      failures=$((failures + 1))
      ;;
    *)
      printf 'WORKFLOW\t%s\tPASS\t%s\n' "$id" "$label"
      ;;
  esac
}

check_workflow() {
  load_workflow_json
  local yq_ver
  yq_ver=$(yq --version 2>&1 | head -1)
  if [ -n "$yq_ver" ]; then
    printf 'WORKFLOW\tW00\tPASS\tyq-version\t%s\n' "$yq_ver"
  else
    printf 'WORKFLOW\tW00\tRED\tyq-version\n'
    failures=$((failures + 1))
  fi
  local name
  name=$(wf_raw '.name')
  ok_eq W01 workflow-name "$name" ci-pr

  local branches
  branches=$(jq -c '.on.pull_request.branches' "$work/wf.json")
  local want_branches
  want_branches=$(printf '%s' "$expected_branches" | jq -c .)
  ok_eq W02 trigger-branches "$branches" "$want_branches"

  ok_eq W112 trigger-only-pull-request "$(jq -c '.on | keys' "$work/wf.json")" '["pull_request"]'
  local trig
  for trig in push workflow_dispatch merge_group schedule pull_request_target workflow_run; do
    ok_eq "W113-${trig}" "no-trigger-${trig}" "$(wf_raw ".on | has(\"$trig\")")" false
  done
  ok_eq W03 no-pull-request-target "$(wf_raw '.on | has("pull_request_target")')" false
  ok_eq W04 no-workflow-run-on "$(wf_raw '.on | has("workflow_run")')" false
  ok_eq W05 no-pull-request-target-root "$(wf_raw 'has("pull_request_target")')" false
  ok_eq W06 no-workflow-run-root "$(wf_raw 'has("workflow_run")')" false
  ok_eq W07 no-types "$(wf_raw '.on.pull_request | has("types")')" false
  ok_eq W08 no-pr-paths "$(wf_raw '.on.pull_request | has("paths")')" false
  ok_eq W09 no-pr-paths-ignore "$(wf_raw '.on.pull_request | has("paths-ignore")')" false

  local bad_keys
  bad_keys=$(jq -r '[.. | objects | keys_unsorted[]] | unique | map(select(. == "paths" or . == "paths-ignore" or . == "pull_request_target" or . == "workflow_run" or . == "id-token")) | length' "$work/wf.json")
  ok_eq W10 no-forbidden-keys "$bad_keys" 0

  ok_eq W11 permissions "$(jq -c '.permissions' "$work/wf.json")" '{"contents":"read"}'
  local job
  for job in changes validate integration migration-lint terraform-check; do
    ok_eq "W12-${job}" "no-job-permissions-${job}" "$(wf_raw ".jobs[\"${job}\"] | has(\"permissions\")")" false
  done

  ok_eq W13 concurrency-group "$(wf_raw '.concurrency.group')" 'ci-pr-${{ github.ref }}'
  ok_eq W14 cancel-in-progress "$(wf_raw '.concurrency["cancel-in-progress"]')" true
  ok_eq W15 first-job "$(wf_raw '.jobs | keys_unsorted | .[0]')" changes
  ok_eq W16 changes-name "$(wf_raw '.jobs.changes.name')" 'classify changed paths'
  ok_eq W17 changes-runs-on "$(wf_raw '.jobs.changes["runs-on"]')" ubuntu-latest
  ok_eq W18 changes-timeout "$(wf_raw '.jobs.changes["timeout-minutes"]')" 5
  ok_eq W19 changes-output "$(wf_raw '.jobs.changes.outputs.plan_only')" '${{ steps.classify.outputs.plan_only }}'

  ok_eq W20 validate-name "$(wf_raw '.jobs.validate.name')" 'lint, typecheck, build, unit tests'
  ok_eq W21 integration-name "$(wf_raw '.jobs.integration.name')" 'API integration tests'
  ok_eq W22 migration-name "$(wf_raw '.jobs["migration-lint"].name')" 'migration contract lint'
  ok_eq W23 terraform-name "$(wf_raw '.jobs["terraform-check"].name')" 'terraform fmt & validate (${{ matrix.env }})'
  ok_eq W24 validate-timeout "$(wf_raw '.jobs.validate["timeout-minutes"]')" 20
  ok_eq W25 integration-timeout "$(wf_raw '.jobs.integration["timeout-minutes"]')" 25
  ok_eq W26 migration-timeout "$(wf_raw '.jobs["migration-lint"]["timeout-minutes"]')" 5
  ok_eq W27 terraform-timeout "$(wf_raw '.jobs["terraform-check"]["timeout-minutes"]')" 10

  local fast_if guard_if always_if echo_if heavy_if
  fast_if=$(
    cat <<'EOF'
${{ always() && (cancelled() || !(needs.changes.result == 'success' && needs.changes.outputs.plan_only == 'true')) }}
EOF
  )
  guard_if=$(
    cat <<'EOF'
${{ cancelled() || needs.changes.result != 'success' || (needs.changes.outputs.plan_only != 'true' && needs.changes.outputs.plan_only != 'false') }}
EOF
  )
  always_if='${{ always() }}'
  echo_if=$(
    cat <<'EOF'
${{ !cancelled() && needs.changes.outputs.plan_only == 'true' }}
EOF
  )
  heavy_if=$(
    cat <<'EOF'
${{ needs.changes.outputs.plan_only != 'true' }}
EOF
  )
  for job in validate integration migration-lint; do
    ok_eq "W28-${job}" "needs-${job}" "$(wf_raw ".jobs[\"${job}\"].needs")" changes
    ok_eq "W29-${job}" "fast-if-${job}" "$(wf_raw ".jobs[\"${job}\"].if")" "$fast_if"
    ok_eq "W30-${job}" "first-step-${job}" "$(wf_raw ".jobs[\"${job}\"].steps[0].name")" 'Require a valid path classification'
    ok_eq "W33-${job}" "guard-if-${job}" "$(wf_raw ".jobs[\"${job}\"].steps[0].if")" "$guard_if"
    case "$(wf_raw ".jobs[\"${job}\"].steps[0].if")" in
      *'!cancelled()'*)
        printf 'WORKFLOW\tW120-%s\tRED\tguard-includes-cancelled\n' "$job"
        failures=$((failures + 1))
        ;;
      *'cancelled()'*)
        printf 'WORKFLOW\tW120-%s\tPASS\tguard-includes-cancelled\n' "$job"
        ;;
      *)
        printf 'WORKFLOW\tW120-%s\tRED\tguard-includes-cancelled\n' "$job"
        failures=$((failures + 1))
        ;;
    esac
    local guard_run
    guard_run=$(wf_raw ".jobs[\"${job}\"].steps[0].run")
    ok_has "W36-${job}" "guard-error-${job}" "$guard_run" '::error::changes job did not succeed with plan_only true or false'
    ok_lacks "W38-${job}" "guard-no-interpolation-${job}" "$guard_run" '${{'
  done

  local i count uses ifv
  for job in validate migration-lint; do
    count=$(wf_raw ".jobs[\"${job}\"].steps | length")
    i=1
    while [ "$i" -lt "$count" ]; do
      ok_eq "W39-${job}-${i}" "no-if-${job}-${i}" "$(wf_raw ".jobs[\"${job}\"].steps[${i}] | has(\"if\")")" false
      i=$((i + 1))
    done
  done

  count=$(wf_raw '.jobs.integration.steps | length')
  i=1
  while [ "$i" -lt "$count" ]; do
    uses=$(wf_raw ".jobs.integration.steps[${i}].uses")
    if [ "$uses" = 'actions/upload-artifact@v4' ]; then
      ok_eq W40 upload-if "$(wf_raw ".jobs.integration.steps[${i}].if")" 'always() && !cancelled()'
    else
      ok_eq "W41-${i}" "integration-no-if-${i}" "$(wf_raw ".jobs.integration.steps[${i}] | has(\"if\")")" false
    fi
    i=$((i + 1))
  done

  ok_eq W42 terraform-needs "$(wf_raw '.jobs["terraform-check"].needs')" changes
  ok_eq W43 terraform-if "$(wf_raw '.jobs["terraform-check"].if')" "$always_if"
  ok_eq W44 terraform-fail-fast "$(wf_raw '.jobs["terraform-check"].strategy["fail-fast"]')" false
  ok_eq W45 terraform-matrix "$(jq -c '.jobs["terraform-check"].strategy.matrix.env' "$work/wf.json")" '["test","prod"]'
  ok_eq W46 terraform-default-wd "$(wf_raw '.jobs["terraform-check"].defaults.run["working-directory"]')" 'infra/envs/${{ matrix.env }}'
  ok_eq W47 tf-step0 "$(wf_raw '.jobs["terraform-check"].steps[0].name')" 'Require a valid path classification'
  ok_eq W49 tf-step1 "$(wf_raw '.jobs["terraform-check"].steps[1].name')" 'Plan-only PR, Terraform not affected'
  ok_eq W50 tf-wd0 "$(wf_raw '.jobs["terraform-check"].steps[0]["working-directory"]')" .
  ok_eq W51 tf-wd1 "$(wf_raw '.jobs["terraform-check"].steps[1]["working-directory"]')" .
  ok_eq W54 tf-guard-if "$(wf_raw '.jobs["terraform-check"].steps[0].if')" "$guard_if"
  case "$(wf_raw '.jobs["terraform-check"].steps[0].if')" in
    *'!cancelled()'*)
      printf 'WORKFLOW\tW120-terraform-check\tRED\tguard-includes-cancelled\n'
      failures=$((failures + 1))
      ;;
    *'cancelled()'*)
      printf 'WORKFLOW\tW120-terraform-check\tPASS\tguard-includes-cancelled\n'
      ;;
    *)
      printf 'WORKFLOW\tW120-terraform-check\tRED\tguard-includes-cancelled\n'
      failures=$((failures + 1))
      ;;
  esac
  ok_eq W55 tf-echo-if "$(wf_raw '.jobs["terraform-check"].steps[1].if')" "$echo_if"

  local h
  for h in 2 3 4 5 6; do
    ifv=$(wf_raw ".jobs[\"terraform-check\"].steps[${h}].if")
    ok_eq "W56-${h}" "heavy-if-${h}" "$ifv" "$heavy_if"
    ok_lacks "W57-${h}" "heavy-no-status-${h}" "$ifv" cancelled
  done
  ok_eq W58 tf-checkout "$(wf_raw '.jobs["terraform-check"].steps[2].uses')" 'actions/checkout@v5'
  ok_eq W59 tf-setup "$(wf_raw '.jobs["terraform-check"].steps[3].uses')" 'hashicorp/setup-terraform@v4'
  ok_eq W60 tf-version "$(wf_raw '.jobs["terraform-check"].steps[3].with.terraform_version')" '1.10.0'
  ok_eq W61 tf-fmt "$(wf_raw '.jobs["terraform-check"].steps[4].run')" 'terraform fmt -check -recursive'
  ok_eq W62 tf-init "$(wf_raw '.jobs["terraform-check"].steps[5].run')" 'terraform init -backend=false'
  ok_eq W63 tf-validate "$(wf_raw '.jobs["terraform-check"].steps[6].run')" 'terraform validate'
  for h in 4 5 6; do
    ok_eq "W64-${h}" "heavy-inherits-wd-${h}" "$(wf_raw ".jobs[\"terraform-check\"].steps[${h}] | has(\"working-directory\")")" false
  done

  local tf_guard
  tf_guard=$(wf_raw '.jobs["terraform-check"].steps[0].run')
  ok_has W66 tf-guard-error "$tf_guard" '::error::changes job did not succeed with plan_only true or false'
  ok_lacks W68 tf-guard-no-interpolation "$tf_guard" '${{'

  # A required job stays red when its heavy steps did not run, except the
  # fast path where changes succeeded with plan_only=true. A job if that
  # is true on a code PR cannot pair with any other step-level skip.
  # A step-level if on pnpm test is that skip, and this check goes red.
  local false_green
  false_green=$(
    jq -r \
      --arg fast_if "$fast_if" \
      --arg always_if "$always_if" \
      --arg heavy_if "$heavy_if" \
      '
      def problems:
        ["validate", "integration", "migration-lint", "terraform-check"][] as $job
        | .jobs[$job] as $spec
        | ($spec.if // "") as $jif
        | if ($jif != $fast_if and $jif != $always_if) then
            "\($job) job-if"
          else
            ($spec.steps | to_entries[]) as $entry
            | ($entry.key) as $i
            | ($entry.value) as $step
            | ($step.name // $step.uses // ($i | tostring)) as $name
            | ($step.uses // "") as $uses
            | if ($name == "Require a valid path classification" or $name == "Plan-only PR, Terraform not affected") then
                empty
              elif ($uses == "actions/upload-artifact@v4") then
                if (($step.if // "") != "always() && !cancelled()") then
                  "\($job) upload-if"
                else
                  empty
                end
              elif ($jif == $fast_if) then
                if ($step | has("if")) then
                  "\($job) step \($i) skipped on a code PR"
                else
                  empty
                end
              elif (($step.if // "") != $heavy_if) then
                "\($job) step \($i) skip is not plan_only"
              else
                empty
              end
          end;
      [problems] | if length == 0 then "OK" else "RED " + join("; ") end
      ' "$work/wf.json"
  )
  case "$false_green" in
    OK)
      printf 'WORKFLOW\tW98\tPASS\theavy-steps-run-unless-plan-only\n'
      ;;
    *)
      printf 'WORKFLOW\tW98\tRED\theavy-steps-run-unless-plan-only\n'
      failures=$((failures + 1))
      ;;
  esac

  ok_eq W69 fetch-depth "$(wf_raw '.jobs.changes.steps[0].with["fetch-depth"]')" 2
  ok_eq W70 persist-credentials "$(wf_raw '.jobs.changes.steps[0].with["persist-credentials"]')" false
  ok_eq W71 changes-checkout "$(wf_raw '.jobs.changes.steps[0].uses')" 'actions/checkout@v5'
  local self_test_run
  self_test_run=$(wf_raw '.jobs.changes.steps[1].run')
  ok_has W72 self-test-script "$self_test_run" 'bash .github/scripts/classify-pr-paths.test.sh'
  ok_has W101 self-test-gate-diff "$self_test_run" 'git diff --name-only HEAD^1 HEAD --'
  ok_has W102 self-test-gate-classifier "$self_test_run" '.github/scripts/classify-pr-paths.sh'
  ok_has W103 self-test-gate-test "$self_test_run" '.github/scripts/classify-pr-paths.test.sh'
  ok_has W104 self-test-gate-mutations "$self_test_run" '.github/scripts/classify-pr-paths-mutations.sh'
  ok_has W105 self-test-gate-workflow "$self_test_run" '.github/workflows/ci-pr.yml'
  ok_has W128 self-test-gate-merge "$self_test_run" '.github/scripts/classify-merge-diff.sh'
  ok_has W106 self-test-gate-skip "$self_test_run" 'QVR-93 self-test skipped'
  ok_eq W73 classify-id "$(wf_raw '.jobs.changes.steps[2].id')" classify
  ok_eq W74 changes-step-count "$(wf_raw '.jobs.changes.steps | length')" 3
  local ci=0
  while [ "$ci" -lt 3 ]; do
    ok_eq "W75-${ci}" "changes-no-if-${ci}" "$(wf_raw ".jobs.changes.steps[${ci}] | has(\"if\")")" false
    ci=$((ci + 1))
  done

  local classify_step classify_run
  classify_step=$(wf_raw '.jobs.changes.steps[] | select(.id == "classify") | .run')
  ok_eq W129 classify-step-is-call "$classify_step" 'bash .github/scripts/classify-merge-diff.sh'
  classify_run=$(cat "$MERGE_SCRIPT")
  ok_has W76 stop-commands "$classify_run" '::stop-commands::'
  ok_has W77 resume-token "$classify_run" '::${token}::'
  ok_has W78 drift-diff "$classify_run" 'git diff --quiet "HEAD^1" HEAD -- .github'
  ok_has W79 drift-marker "$classify_run" 'base-head-drift'
  ok_has W80 literal-true "$classify_run" "echo 'plan_only=true'"
  ok_has W81 literal-false "$classify_run" "echo 'plan_only=false'"
  ok_lacks W82 no-interpolated-output "$classify_run" 'plan_only=$'
  ok_lacks W83 no-braced-output "$classify_run" 'plan_only=${'
  ok_has W84 classifier-call "$classify_run" 'bash .github/scripts/classify-pr-paths.sh'
  ok_has W85 raw-diff "$classify_run" 'git diff --raw --no-renames -z "HEAD^1" HEAD'
  ok_has W86 parent-check "$classify_run" 'git rev-list --parents -n 1 HEAD'
  ok_has W121 event-from-env "$classify_run" 'GITHUB_EVENT_NAME'
  ok_has W122 ref-from-env "$classify_run" 'GITHUB_REF'
  ok_has W123 ref-pattern "$classify_run" 'refs/pull/*/merge'
  ok_lacks W124 no-expr-event "$classify_run" '${{ github.event_name'
  ok_lacks W125 no-expr-ref "$classify_run" '${{ github.ref'
  ok_has W87 urandom "$classify_run" '/dev/urandom'

  case "$classify_run" in
    *'bash .github/scripts/classify-pr-paths.sh'*'git diff --quiet "HEAD^1" HEAD -- .github'*)
      printf 'WORKFLOW\tW88\tPASS\tclassifier-before-drift-guard\n'
      ;;
    *)
      printf 'WORKFLOW\tW88\tRED\tclassifier-before-drift-guard\n'
      failures=$((failures + 1))
      ;;
  esac

  local test_idx classify_idx
  test_idx=$(jq -r '.jobs.changes.steps | to_entries | map(select((.value.run // "") | tostring | contains("classify-pr-paths.test.sh"))) | .[0].key' "$work/wf.json")
  classify_idx=$(jq -r '.jobs.changes.steps | to_entries | map(select(.value.id == "classify")) | .[0].key' "$work/wf.json")
  if [ -n "$test_idx" ] && [ -n "$classify_idx" ] && [ "$test_idx" -lt "$classify_idx" ]; then
    printf 'WORKFLOW\tW89\tPASS\tself-test-before-classify\n'
  else
    printf 'WORKFLOW\tW89\tRED\tself-test-before-classify\n'
    failures=$((failures + 1))
  fi

  local strings forbidden
  strings=$(jq -r '[.. | strings] | join("\n")' "$work/wf.json")
  ok_lacks W99 no-cancel-step "$strings" 'Fail the check when the workflow was cancelled'
  ok_lacks W100 no-cancel-sentence "$strings" 'workflow was cancelled'
  for forbidden in 'github.event.pull_request.title' 'github.head_ref' 'github.event.pull_request.labels'; do
    ok_lacks "W90-${forbidden}" "no-${forbidden}" "$strings" "$forbidden"
  done

  local uses_bad
  uses_bad=$(jq -r '[.. | objects | .uses // empty] | map(select(. != "actions/checkout@v5" and . != "pnpm/action-setup@v5" and . != "actions/setup-node@v5" and . != "actions/upload-artifact@v4" and . != "hashicorp/setup-terraform@v4")) | length' "$work/wf.json")
  ok_eq W91 action-pins "$uses_bad" 0

  local needle
  for needle in 'shrinks this allowlist' 'does not read plan_only' '.cursor/plans/.+\.md' 'docs/research/.+\.md'; do
    if grep -F -q -- "$needle" "$CLASSIFIER"; then
      printf 'WORKFLOW\tW92\tPASS\tclassifier-has-allowlist-text\n'
    else
      printf 'WORKFLOW\tW92\tRED\tclassifier-has-allowlist-text\n'
      failures=$((failures + 1))
    fi
  done
  for forbidden in GITHUB_EVENT_PATH GITHUB_REF GITHUB_HEAD_REF 'pull_request.title'; do
    if grep -F -q -- "$forbidden" "$CLASSIFIER"; then
      printf 'WORKFLOW\tW93\tRED\tclassifier-forbidden-input\n'
      failures=$((failures + 1))
    else
      printf 'WORKFLOW\tW93\tPASS\tclassifier-forbidden-input\n'
    fi
  done

  # The only GITHUB_OUTPUT writers are the two literal plan_only lines,
  # and they live in the merge script. The workflow does not write it.
  local output_writers want_writers workflow_writers
  output_writers=$(grep -F 'GITHUB_OUTPUT' "$MERGE_SCRIPT" | sed 's/^[[:space:]]*//' | sort || true)
  want_writers=$(
    printf '%s\n' \
      "echo 'plan_only=false' >>\"\$GITHUB_OUTPUT\"" \
      "echo 'plan_only=true' >>\"\$GITHUB_OUTPUT\"" | sort
  )
  ok_eq W94 output-writers "$output_writers" "$want_writers"
  workflow_writers=$(printf '%s\n' "$strings" | grep -F 'GITHUB_OUTPUT' || true)
  ok_eq W130 workflow-does-not-write-output "$workflow_writers" ''

  # Path lines are the stderr cat, and that cat sits between stop-commands
  # and the resume token. The step-summary cat of the same file does too.
  local stop_line resume_line cat_line bracket_ok=1
  stop_line=$(printf '%s\n' "$classify_run" | grep -n -F 'echo "::stop-commands::${token}"' | head -1 | cut -d: -f1 || true)
  resume_line=$(printf '%s\n' "$classify_run" | grep -n -F 'echo "::${token}::"' | head -1 | cut -d: -f1 || true)
  if [ -z "$stop_line" ] || [ -z "$resume_line" ] || [ "$stop_line" -ge "$resume_line" ]; then
    bracket_ok=0
  fi
  local saw_cat=0
  while IFS= read -r cat_line; do
    [ -n "$cat_line" ] || continue
    saw_cat=1
    if [ "$bracket_ok" -eq 1 ] && { [ "$cat_line" -le "$stop_line" ] || [ "$cat_line" -ge "$resume_line" ]; }; then
      bracket_ok=0
    fi
  done < <(printf '%s\n' "$classify_run" | grep -n -F 'cat "$stderr_file"' | cut -d: -f1 || true)
  if [ "$saw_cat" -eq 1 ] && [ "$bracket_ok" -eq 1 ]; then
    printf 'WORKFLOW\tW95\tPASS\tpath-lines-inside-stop-commands\n'
  else
    printf 'WORKFLOW\tW95\tRED\tpath-lines-inside-stop-commands\n'
    failures=$((failures + 1))
  fi

  execute_drift_guard drift W96
  execute_drift_guard clean W97
  # These run the same classify block. Each must exit non-zero and leave
  # GITHUB_OUTPUT empty. Dropping the parent check, accepting a loose
  # stdout word, or ignoring a git diff error turns the matching row red.
  execute_classify_reject one-parent W107 drop-two-parent-check
  execute_classify_reject stdout-empty W126 accept-empty-stdout
  execute_classify_reject stdout-TRUE W108 reject-stdout-TRUE
  execute_classify_reject stdout-true-junk W127 accept-true-plus-junk
  execute_classify_reject stdout-true-false W109 accept-multiple-lines
  execute_classify_reject stdout-false-x W110 accept-stdout-starting-false
  execute_classify_reject diff-error W111 ignore-git-diff-error
  execute_classify_reject bad-event W118 reject-event-name
  execute_classify_reject bad-ref W119 reject-ref
}

# The classify log is stop-commands, the stderr body, the resume token,
# and one plan_only line. GITHUB_OUTPUT is a separate file.
classify_log_ok() {
  local log=$1 output=$2 ec=$3 want_word=$4 want_body=$5
  local got token resume_line body i line
  [ "$ec" -eq 0 ] || return 1
  # Command substitution drops trailing newlines. Keep them.
  got=$(cat "$output"; printf x)
  got=${got%x}
  [ "$got" = "plan_only=${want_word}"$'\n' ] || return 1
  line=$(sed -n '1p' "$log")
  case "$line" in
    '::stop-commands::'[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]) ;;
    *) return 1 ;;
  esac
  token=${line#::stop-commands::}
  resume_line=$(grep -n -x -F -- "::${token}::" "$log" | head -1 | cut -d: -f1 || true)
  [ -n "$resume_line" ] || return 1
  line=$(tail -n 1 "$log")
  [ "$line" = "plan_only=${want_word}" ] || return 1
  body=''
  i=2
  while [ "$i" -lt "$resume_line" ]; do
    line=$(sed -n "${i}p" "$log")
    body="${body}${line}"$'\n'
    i=$((i + 1))
  done
  [ "$body" = "$want_body" ] || return 1
  return 0
}

# Run the classify step's own script in a merge commit. drift changes a
# file under .github/ while the classifier still prints true, so the
# diff_ec==1 branch must force plan_only=false. clean changes only a plan
# file, so that branch must leave plan_only=true.
execute_drift_guard() {
  local mode=$1 id=$2
  local repo="$work/drift-$mode"
  local log="$work/drift-$mode.log"
  local output="$work/drift-$mode.output"
  local summary="$work/drift-$mode.summary"
  local err="$work/drift-$mode.err"
  rm -rf "$repo"
  mkdir -p "$repo/.github/scripts" "$repo/.cursor/plans"
  # Read the diff before printing. A stub that exits first closes the pipe,
  # and git diff then dies with SIGPIPE under the script's pipefail.
  printf '%s\n' 'cat >/dev/null' 'printf "true\n"' >"$repo/.github/scripts/classify-pr-paths.sh"
  printf 'base\n' >"$repo/.github/keeper"
  printf 'plan\n' >"$repo/.cursor/plans/only.md"
  git -C "$repo" init -q -b base
  git -C "$repo" config user.name 'QVR-93 Fixture'
  git -C "$repo" config user.email 'qvr-93-fixture@example.invalid'
  git -C "$repo" config commit.gpgsign false
  git -C "$repo" add -A
  git -C "$repo" commit -q -m base
  git -C "$repo" checkout -q -b pr
  if [ "$mode" = drift ]; then
    printf 'changed\n' >"$repo/.github/keeper"
  else
    printf 'plan-2\n' >"$repo/.cursor/plans/only.md"
  fi
  git -C "$repo" add -A
  git -C "$repo" commit -q -m pr
  git -C "$repo" checkout -q base
  git -C "$repo" merge -q --no-ff -m merge pr
  : >"$output"
  : >"$summary"
  local ec=0
  (
    cd "$repo"
    export GITHUB_EVENT_NAME=pull_request
    export GITHUB_REF=refs/pull/1/merge
    export GITHUB_OUTPUT="$output"
    export GITHUB_STEP_SUMMARY="$summary"
    bash "$MERGE_SCRIPT"
  ) >"$log" 2>"$err" || ec=$?
  local want_word=false
  local want_body=$'deny\t.github\tbase-head-drift\n'
  if [ "$mode" = clean ]; then
    want_word=true
    want_body=''
  fi
  if classify_log_ok "$log" "$output" "$ec" "$want_word" "$want_body"; then
    printf 'WORKFLOW\t%s\tPASS\texecute-drift-guard-%s\n' "$id" "$mode"
  else
    printf 'WORKFLOW\t%s\tRED\texecute-drift-guard-%s\n' "$id" "$mode"
    failures=$((failures + 1))
  fi
}

# One parent, a stdout word other than true or false, or a git diff
# exit above 1 must fail the classify block before it writes GITHUB_OUTPUT.
execute_classify_reject() {
  local mode=$1 id=$2 mutation=$3
  local repo="$work/reject-$mode"
  local log="$work/reject-$mode.log"
  local output="$work/reject-$mode.output"
  local summary="$work/reject-$mode.summary"
  local err="$work/reject-$mode.err"
  local bindir="$work/reject-$mode-bin"
  rm -rf "$repo" "$bindir"
  mkdir -p "$repo/.github/scripts" "$repo/.cursor/plans" "$bindir"
  case "$mode" in
    stdout-empty)
      printf '%s\n' 'cat >/dev/null' >"$repo/.github/scripts/classify-pr-paths.sh"
      ;;
    stdout-TRUE)
      printf '%s\n' 'cat >/dev/null' "printf 'TRUE\\n'" >"$repo/.github/scripts/classify-pr-paths.sh"
      ;;
    stdout-true-junk)
      printf '%s\n' 'cat >/dev/null' "printf 'true\\njunk\\n'" >"$repo/.github/scripts/classify-pr-paths.sh"
      ;;
    stdout-true-false)
      printf '%s\n' 'cat >/dev/null' "printf 'true\\nfalse\\n'" >"$repo/.github/scripts/classify-pr-paths.sh"
      ;;
    stdout-false-x)
      printf '%s\n' 'cat >/dev/null' "printf 'false\\nx\\n'" >"$repo/.github/scripts/classify-pr-paths.sh"
      ;;
    *)
      printf '%s\n' 'cat >/dev/null' 'printf "true\n"' >"$repo/.github/scripts/classify-pr-paths.sh"
      ;;
  esac
  printf 'base\n' >"$repo/.github/keeper"
  printf 'plan\n' >"$repo/.cursor/plans/only.md"
  git -C "$repo" init -q -b base
  git -C "$repo" config user.name 'QVR-93 Fixture'
  git -C "$repo" config user.email 'qvr-93-fixture@example.invalid'
  git -C "$repo" config commit.gpgsign false
  git -C "$repo" add -A
  git -C "$repo" commit -q -m base
  if [ "$mode" = one-parent ]; then
    printf 'plan-2\n' >"$repo/.cursor/plans/only.md"
    git -C "$repo" add -A
    git -C "$repo" commit -q -m second
  else
    git -C "$repo" checkout -q -b pr
    printf 'plan-2\n' >"$repo/.cursor/plans/only.md"
    git -C "$repo" add -A
    git -C "$repo" commit -q -m pr
    git -C "$repo" checkout -q base
    git -C "$repo" merge -q --no-ff -m merge pr
  fi
  if [ "$mode" = diff-error ]; then
    cat >"$bindir/git" <<'EOF'
#!/bin/bash
if [ "$1" = diff ] && [ "$2" = --quiet ]; then
  exit 2
fi
exec /usr/bin/git "$@"
EOF
    chmod +x "$bindir/git"
  fi
  : >"$output"
  : >"$summary"
  local ec=0
  (
    cd "$repo"
    if [ "$mode" = diff-error ]; then
      export PATH="$bindir:$PATH"
    fi
    export GITHUB_EVENT_NAME=pull_request
    export GITHUB_REF=refs/pull/1/merge
    if [ "$mode" = bad-event ]; then
      export GITHUB_EVENT_NAME=push
    fi
    if [ "$mode" = bad-ref ]; then
      export GITHUB_REF=refs/heads/master
    fi
    export GITHUB_OUTPUT="$output"
    export GITHUB_STEP_SUMMARY="$summary"
    bash "$MERGE_SCRIPT"
  ) >"$log" 2>"$err" || ec=$?
  if [ "$ec" -ne 0 ] && [ ! -s "$output" ]; then
    printf 'WORKFLOW\t%s\tPASS\tclassify-reject-%s\tmutation:%s\n' "$id" "$mode" "$mutation"
  else
    printf 'WORKFLOW\t%s\tRED\tclassify-reject-%s\tmutation:%s\n' "$id" "$mode" "$mutation"
    failures=$((failures + 1))
  fi
}

add_record() {
  local file=$1 old=$2 new=$3 status=$4 path=$5
  local old_id=${6:-abcdef1}
  local new_id=${7:-1234567}
  printf ':%s %s %s %s %s\0%s\0' "$old" "$new" "$old_id" "$new_id" "$status" "$path" >>"$file"
}

fresh_payload() {
  local file=$1
  : >"$file"
}

file_has_forbidden_control() {
  local file=$1 b
  while IFS= read -r b; do
    case "$b" in
      ''|*[!0-9]*) continue ;;
    esac
    if [ "$b" -eq 127 ]; then
      return 0
    fi
    if [ "$b" -lt 32 ] && [ "$b" -ne 9 ] && [ "$b" -ne 10 ]; then
      return 0
    fi
  done < <(od -An -tu1 "$file" | tr -s '[:space:]' '\n')
  return 1
}

text_has_control() {
  local s=$1 b
  while IFS= read -r b; do
    case "$b" in
      ''|*[!0-9]*) continue ;;
    esac
    if [ "$b" -lt 32 ] || [ "$b" -eq 127 ]; then
      return 0
    fi
  done < <(printf '%s' "$s" | od -An -tu1 | tr -s '[:space:]' '\n')
  return 1
}

stderr_shape_ok() {
  local file=$1 expected_lines=$2
  local line kind enc reason tabs lines
  if file_has_forbidden_control "$file"; then
    return 1
  fi
  lines=$(grep -c '' "$file" || true)
  [ "$lines" -eq "$expected_lines" ] || return 1
  while IFS= read -r line || [ -n "${line:-}" ]; do
    [ -z "$line" ] && continue
    stripped=${line//$'\t'/}
    [ $((${#line} - ${#stripped})) -eq 2 ] || return 1
    IFS=$'\t' read -r kind enc reason <<<"$line"
    case "$kind" in
      allow|deny) ;;
      *) return 1 ;;
    esac
    case "$reason" in
      allowlisted|not-allowlisted|mode|component) ;;
      *) return 1 ;;
    esac
    case "$line" in
      '::'*|'##['*) return 1 ;;
    esac
    if text_has_control "$enc"; then
      return 1
    fi
  done <"$file"
  return 0
}

stderr_exit1_ok() {
  local file=$1 line
  if file_has_forbidden_control "$file"; then
    return 1
  fi
  while IFS= read -r line || [ -n "${line:-}" ]; do
    case "$line" in
      '::'*|'##['*) return 1 ;;
    esac
  done <"$file"
  return 0
}

path_field() {
  local file=$1 kind enc reason
  IFS=$'\t' read -r kind enc reason <"$file"
  printf '%s' "$enc"
}

extra_ok() {
  local id=$1 err=$2
  local enc
  case "$id" in
    F18)
      enc=$(path_field "$err")
      [ "$enc" = '.cursor/plans/../docs/research/x.md' ]
      ;;
    F21)
      enc=$(path_field "$err")
      [ "$enc" = '.cursor/plans/has%0Anewline.md' ]
      ;;
    F22)
      enc=$(path_field "$err")
      [ "$enc" = '::error::injected' ]
      ;;
    F30)
      enc=$(path_field "$err")
      [ "$enc" = '##[error]injected' ]
      ;;
    F31)
      enc=$(path_field "$err")
      [ "$enc" = '##[add-mask]injected' ]
      ;;
    F32)
      enc=$(path_field "$err")
      [ "$enc" = $'.cursor/plans/my%09plan.md' ]
      ;;
    F33)
      enc=$(path_field "$err")
      [ "$enc" = $'.cursor/plans/e%1Bx.md' ]
      ;;
    F34)
      enc=$(path_field "$err")
      [ "$enc" = '.cursor/plans/%25%0Ax.md' ]
      ;;
    F35)
      enc=$(path_field "$err")
      [ "$enc" = '.cursor/plans/100%25done.md' ]
      ;;
    F36)
      enc=$(path_field "$err")
      [ "$enc" = '.cursor/plans/a%60b.md' ]
      ;;
    F44)
      enc=$(path_field "$err")
      [ "$enc" = "$unicode_path" ]
      ;;
    *)
      return 0
      ;;
  esac
}

record_count() {
  local file=$1 nuls
  if [ ! -s "$file" ]; then
    printf '0'
    return 0
  fi
  nuls=$(od -An -tu1 "$file" | tr -s '[:space:]' '\n' | grep -c -x 0 || true)
  printf '%s' $((nuls / 2))
}

evaluate() {
  local id=$1 expected=$2 mutation=$3 label=$4 payload=$5
  shift 5
  local out err ec got result verdict_ok detail_ok records
  out=$(mktemp)
  err=$(mktemp)
  ec=0
  if command -v timeout >/dev/null 2>&1; then
    env "$@" timeout 10 bash "$CLASSIFIER" <"$payload" >"$out" 2>"$err" || ec=$?
  else
    env "$@" bash "$CLASSIFIER" <"$payload" >"$out" 2>"$err" || ec=$?
  fi
  if [ "$ec" -eq 124 ]; then
    got=timeout
  elif [ "$ec" -eq 0 ] && cmp -s "$out" "$work/word-true"; then
    got=true
  elif [ "$ec" -eq 0 ] && cmp -s "$out" "$work/word-false"; then
    got=false
  elif [ "$ec" -eq 1 ] && [ ! -s "$out" ]; then
    got=exit1
  else
    got="exit${ec}"
  fi
  verdict_ok=0
  [ "$got" = "$expected" ] && verdict_ok=1
  detail_ok=1
  if [ "$verdict_ok" -eq 1 ]; then
    if [ "$got" = true ] || [ "$got" = false ]; then
      records=$(record_count "$payload")
      stderr_shape_ok "$err" "$records" || detail_ok=0
    elif [ "$got" = exit1 ]; then
      stderr_exit1_ok "$err" || detail_ok=0
    fi
    extra_ok "$id" "$err" || detail_ok=0
  fi
  if [ "$verdict_ok" -eq 1 ] && [ "$detail_ok" -eq 1 ]; then
    result=PASS
  else
    result=RED
    failures=$((failures + 1))
    if [ "$verdict_ok" -eq 1 ]; then
      got=log
    fi
  fi
  printf 'FIXTURE\t%s\t%s\t%s\tmutation:%s\tgot:%s\n' "$id" "$result" "$label" "$mutation" "$got"
  rm -f "$out" "$err"
}

run_control_sweep() {
  local b pay out err ec path hex kind enc reason count failed=0 bad=0
  for b in $(seq 1 31) 127; do
    pay=$(mktemp)
    out=$(mktemp)
    err=$(mktemp)
    path=$(printf 'c%bz' "$(printf '\\%03o' "$b")")
    add_record "$pay" 100644 100644 A "$path"
    ec=0
    bash "$CLASSIFIER" <"$pay" >"$out" 2>"$err" || ec=$?
    printf -v hex '%02X' "$b"
    if [ "$ec" -ne 0 ] || ! cmp -s "$out" "$work/word-false"; then
      failed=1
      bad=$b
    elif ! stderr_shape_ok "$err" 1; then
      failed=1
      bad=$b
    else
      IFS=$'\t' read -r kind enc reason <"$err"
      case "$enc" in
        *"%${hex}"*) ;;
        *) failed=1; bad=$b ;;
      esac
      count=$(od -An -tu1 "$err" | tr -s '[:space:]' '\n' | grep -c -x "$b" || true)
      if [ "$b" -eq 10 ]; then
        [ "$count" -eq 1 ] || { failed=1; bad=$b; }
      elif [ "$b" -eq 9 ]; then
        [ "$count" -eq 2 ] || { failed=1; bad=$b; }
      else
        [ "$count" -eq 0 ] || { failed=1; bad=$b; }
      fi
    fi
    rm -f "$pay" "$out" "$err"
    [ "$failed" -eq 0 ] || break
  done
  if [ "$failed" -eq 0 ]; then
    printf 'FIXTURE\tF37\tPASS\tall-control-bytes\tmutation:skip-control-encoding\tgot:false\n'
  else
    printf 'FIXTURE\tF37\tRED\tall-control-bytes\tmutation:skip-control-encoding\tgot:byte-%s\n' "$bad"
    failures=$((failures + 1))
  fi
}

new_repo() {
  local dir=$1
  mkdir -p "$dir"
  git -C "$dir" init -q -b fixture
  git -C "$dir" config user.name 'QVR-93 Fixture'
  git -C "$dir" config user.email 'qvr-93-fixture@example.invalid'
  git -C "$dir" config commit.gpgsign false
  git -C "$dir" commit -q --allow-empty -m base
}

check_workflow

pay=$work/p
fresh_payload "$pay"
add_record "$pay" 000000 100644 A '.cursor/plans/only.md'
evaluate F01 true drop-plans-regex plans-only "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A 'docs/research/only.md'
evaluate F02 true drop-research-regex research-only "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A '.cursor/plans/only.md'
add_record "$pay" 000000 100644 A 'docs/research/only.md'
evaluate F03 true require-one-tree plans-and-research "$pay"

fresh_payload "$pay"
evaluate F04 false empty-as-true empty-diff "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A 'README.md'
evaluate F05 false allow-any-md readme "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A 'docs/sftp-relay-operations.md'
evaluate F06 false allow-docs-tree docs-sftp-relay "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A 'docs/research/x.json'
evaluate F07 false accept-non-md research-json "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A '.cursor/plans/only.md'
add_record "$pay" 000000 100644 A 'apps/api/src/x.ts'
evaluate F08 false every-to-any mixed-plan-and-code "$pay"

fresh_payload "$pay"
add_record "$pay" 100644 000000 D 'apps/api/src/x.ts' abcdef1 0000000
evaluate F09 false ignore-deletes deleted-code "$pay"

fresh_payload "$pay"
add_record "$pay" 100644 000000 D 'apps/x.ts' abcdef1 0000000
add_record "$pay" 000000 100644 A '.cursor/plans/x.md'
evaluate F10 false every-to-any rename-pair "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 120000 A '.cursor/plans/link.md'
evaluate F11 false drop-mode-check symlink-120000 "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A '.cursor/plans/my plan.md'
evaluate F12 true split-on-space space-in-name "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A '.github/workflows/ci-pr.yml'
evaluate F13 false allow-github workflow-file "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 160000 A '.cursor/plans/mod.md'
evaluate F14 false drop-mode-check submodule-160000 "$pay"

fresh_payload "$pay"
add_record "$pay" 100644 120000 T '.cursor/plans/link.md'
evaluate F15 false drop-mode-check typechange-to-symlink "$pay"

fresh_payload "$pay"
add_record "$pay" 100644 000000 D '.cursor/plans/old.md' abcdef1 0000000
evaluate F16 true reject-status-d delete-plan-only "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A '.cursor/plans/sub/n.md'
add_record "$pay" 000000 100644 A 'docs/research/sub/n.md'
evaluate F17 true reject-nested nested-markdown "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A '.cursor/plans/../docs/research/x.md'
evaluate F18 false drop-dotdot-check dotdot-component "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A '.cursor/plans/qvr..93.md'
evaluate F19 true reject-substring-dotdot dotdot-in-filename "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100755 A '.cursor/plans/exec.md'
evaluate F20 true reject-100755 mode-100755 "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A $'.cursor/plans/has\nnewline.md'
evaluate F21 false fail-to-encode-lf newline-in-path "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A '::error::injected'
evaluate F22 false echo-path-as-own-line workflow-command-path "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A '/docs/research/x.md'
evaluate F23 false drop-leading-slash-check absolute-path "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A '.cursor/plans.md'
add_record "$pay" 000000 100644 A 'docs/research/x.MD'
evaluate F24 false allow-plans-md-file-or-uppercase plans-md-and-uppercase-ext "$pay"

fresh_payload "$pay"
printf ':100644 100644 abcdef1' >"$pay"
evaluate F25 exit1 accept-truncated truncated-record "$pay"

fresh_payload "$pay"
add_record "$pay" 100644 100644 R100 'apps/x.ts'
evaluate F26 exit1 accept-r-record rename-status-r100 "$pay"

fresh_payload "$pay"
add_record "$pay" 100644 100644 C68 'apps/x.ts'
evaluate F27 exit1 accept-c-record copy-status-c "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A 'README.md'
evaluate F28 false read-head-ref title-around-code "$pay" \
  GITHUB_HEAD_REF=plans/shortcut \
  'PR_TITLE=(plan only) QVR-86'

fresh_payload "$pay"
add_record "$pay" 000000 100644 A '.cursor/plans/only.md'
evaluate F29 true read-head-ref title-around-plan "$pay" \
  GITHUB_HEAD_REF=plans/shortcut \
  'PR_TITLE=(plan only) QVR-86'

fresh_payload "$pay"
add_record "$pay" 000000 100644 A '##[error]injected'
evaluate F30 false emit-hash-error-at-start hash-error-command "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A '##[add-mask]injected'
evaluate F31 false emit-hash-add-mask-at-start hash-add-mask-command "$pay"

# TAB, CR, and ESC in an otherwise allowlisted name stay true (F32, F33, F38).
# The plan rules that a line feed is not allowlisted. It does not say that
# for these bytes. The stderr line percent-encodes them.
# F39, F40, and F41 are intentionally unused so the recorded ids stay put.
# Anchor and old-side mode cases are F47 through F51.
fresh_payload "$pay"
add_record "$pay" 000000 100644 A $'.cursor/plans/my\tplan.md'
evaluate F32 true leave-raw-tab tab-in-allowlisted-name "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A $'.cursor/plans/e\033x.md'
evaluate F33 true leave-raw-esc esc-in-allowlisted-name "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A $'.cursor/plans/%\nx.md'
evaluate F34 false encode-percent-after-controls percent-then-lf "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A '.cursor/plans/100%done.md'
evaluate F35 true double-encode-percent literal-percent "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A '.cursor/plans/a`b.md'
evaluate F36 true leave-raw-backtick backtick-in-name "$pay"

run_control_sweep

fresh_payload "$pay"
add_record "$pay" 000000 100644 A $'.cursor/plans/a\rb.md'
evaluate F38 true leave-raw-cr cr-in-name "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A '.cursor/plans//x.md'
evaluate F42 false drop-empty-component-check empty-component "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A '.cursor/plans/./x.md'
evaluate F43 false drop-dot-component-check dot-component "$pay"

unicode_path=$'.cursor/plans/caf\xc3\xa9.md'
fresh_payload "$pay"
add_record "$pay" 000000 100644 A "$unicode_path"
evaluate F44 true corrupt-utf8 unicode-name "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A 'docs/research/x.MD'
evaluate F45 false case-fold-extension uppercase-extension-only "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A '.cursor/plans.md'
evaluate F46 false allow-sibling-plans-md plans-md-file-only "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A 'apps/.cursor/plans/x.md'
evaluate F47 false drop-plans-caret plans-anchor-prefix "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A 'apps/web/docs/research/x.md'
evaluate F48 false drop-research-caret research-anchor-prefix "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 100644 A '.cursor/plans/x.md.ts'
evaluate F49 false drop-plans-dollar plans-anchor-suffix "$pay"

fresh_payload "$pay"
add_record "$pay" 120000 000000 D '.cursor/plans/link.md' abcdef1 0000000
evaluate F50 false drop-old-120000 delete-old-symlink "$pay"

fresh_payload "$pay"
add_record "$pay" 160000 000000 D '.cursor/plans/sub.md' abcdef1 0000000
evaluate F51 false drop-old-160000 delete-old-submodule "$pay"

fresh_payload "$pay"
add_record "$pay" 000000 040000 A '.cursor/plans/tree.md'
evaluate F52 false allow-040000 mode-040000 "$pay"

repo=$work/git-plans
new_repo "$repo"
mkdir -p "$repo/.cursor/plans"
printf 'plan\n' >"$repo/.cursor/plans/only.md"
git -C "$repo" add -A
git -C "$repo" commit -q -m plan
git -C "$repo" diff --raw --no-renames -z 'HEAD^1' HEAD >"$pay"
evaluate G01 true drop-plans-regex git-plans-only "$pay"

repo=$work/git-readme
new_repo "$repo"
printf 'readme\n' >"$repo/README.md"
git -C "$repo" add -A
git -C "$repo" commit -q -m readme
git -C "$repo" diff --raw --no-renames -z 'HEAD^1' HEAD >"$pay"
evaluate G02 false allow-any-md git-readme "$pay"

repo=$work/git-link
new_repo "$repo"
mkdir -p "$repo/.cursor/plans"
ln -s nowhere "$repo/.cursor/plans/link.md"
git -C "$repo" add -A
git -C "$repo" commit -q -m link
git -C "$repo" diff --raw --no-renames -z 'HEAD^1' HEAD >"$pay"
if ! grep -a -F -q '120000' "$pay"; then
  printf 'FIXTURE\tG03\tRED\tgit-symlink\tmutation:drop-mode-check\tgot:no-120000\n'
  failures=$((failures + 1))
else
  evaluate G03 false drop-mode-check git-symlink "$pay"
fi

repo=$work/git-mv
new_repo "$repo"
mkdir -p "$repo/apps"
printf 'x\n' >"$repo/apps/x.ts"
git -C "$repo" add -A
git -C "$repo" commit -q -m code
mkdir -p "$repo/.cursor/plans"
git -C "$repo" mv apps/x.ts .cursor/plans/x.md
git -C "$repo" commit -q -m moved
rename_text=$(git -C "$repo" -c diff.renames=true diff --raw 'HEAD^1' HEAD)
split_text=$(git -C "$repo" -c diff.renames=true diff --raw --no-renames 'HEAD^1' HEAD)
git -C "$repo" -c diff.renames=true diff --raw --no-renames -z 'HEAD^1' HEAD >"$pay"
mv_ok=1
case "$rename_text" in
  *'R'*) ;;
  *) mv_ok=0 ;;
esac
case "$split_text" in
  *'apps/x.ts'*) ;;
  *) mv_ok=0 ;;
esac
case "$split_text" in
  *'.cursor/plans/x.md'*) ;;
  *) mv_ok=0 ;;
esac
if printf '%s\n' "$split_text" | grep -E -q '^:[0-7]+ [0-7]+ [0-9a-f]+ [0-9a-f]+ R'; then
  mv_ok=0
fi
if [ "$mv_ok" -ne 1 ]; then
  printf 'FIXTURE\tG04\tRED\tgit-mv-no-renames\tmutation:every-to-any\tgot:rename-not-split\n'
  failures=$((failures + 1))
else
  evaluate G04 false every-to-any git-mv-no-renames "$pay"
fi

if [ "$failures" -eq 0 ]; then
  printf 'RESULT\tPASS\tfailures:0\n'
  exit 0
fi
printf 'RESULT\tFAIL\tfailures:%s\n' "$failures"
exit 1
