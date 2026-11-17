#!/usr/bin/env bash
# Checks added after the 806-line self-test. Sourced by
# classify-pr-paths.test.sh. Each function stays under 60 lines.
# The caller owns failures, work, MERGE_SCRIPT, and work/wf.json.

guard_includes_cancelled() {
  local id=$1 expr=$2
  case "$expr" in
    *'!cancelled()'*)
      printf 'WORKFLOW\t%s\tRED\tguard-includes-cancelled\n' "$id"
      failures=$((failures + 1))
      ;;
    *'cancelled()'*)
      printf 'WORKFLOW\t%s\tPASS\tguard-includes-cancelled\n' "$id"
      ;;
    *)
      printf 'WORKFLOW\t%s\tRED\tguard-includes-cancelled\n' "$id"
      failures=$((failures + 1))
      ;;
  esac
}

check_pull_request_trigger_only() {
  local trig
  ok_eq W112 trigger-only-pull-request "$(jq -c '.on | keys' "$work/wf.json")" '["pull_request"]'
  for trig in push workflow_dispatch merge_group schedule pull_request_target workflow_run; do
    ok_eq "W113-${trig}" "no-trigger-${trig}" "$(wf_raw ".on | has(\"$trig\")")" false
  done
}

check_heavy_steps_unskippable() {
  local fast_if=$1 always_if=$2 heavy_if=$3 shard_if=$4 false_green
  # A required job stays red when its heavy steps did not run, except the
  # fast path where changes succeeded with plan_only=true. A job if that
  # is true on a code PR cannot pair with any other step-level skip.
  # A step-level if on pnpm test is that skip, and this check goes red.
  false_green=$(
    jq -r \
      --arg fast_if "$fast_if" \
      --arg always_if "$always_if" \
      --arg heavy_if "$heavy_if" \
      --arg shard_if "$shard_if" \
      '
      def problems:
        ["validate", "integration", "integration-shard", "migration-lint", "terraform-check", "sanitize-integration", "terraform-check-security-audit"][] as $job
        | .jobs[$job] as $spec
        | ($spec.if // "") as $jif
        | (($shard_if != "") and $job == "integration-shard" and $jif == $shard_if) as $shard_skip
        | if ($jif != $fast_if and $jif != $always_if and ($shard_skip | not)) then
            "\($job) job-if"
          else
            ($spec.steps | to_entries[]) as $entry
            | ($entry.key) as $i
            | ($entry.value) as $step
            | ($step.name // $step.uses // ($i | tostring)) as $name
            | ($step.uses // "") as $uses
            | if ($name == "Require a valid path classification" or $name == "Plan-only PR, Terraform not affected" or $name == "Plan-only or research-only PR; API integration not affected") then
                empty
              elif ($uses | startswith("actions/upload-artifact@")) then
                if ((($jif == $fast_if) or $shard_skip) and ($step.if // "") != "always() && !cancelled()") then
                  "\($job) upload-if"
                elif ($jif == $always_if and ($step.if // "") != $heavy_if) then
                  "\($job) upload-if"
                else
                  empty
                end
              elif (($jif == $fast_if) or $shard_skip) then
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
}

check_self_test_always_runs() {
  local self_test_run
  self_test_run=$(wf_raw '.jobs.changes.steps[1].run')
  # The step is the bare test command. A path filter, a changed-files
  # condition, or an if around the command skips the suite.
  case "$self_test_run" in
    *'git diff'*|*'changed'*|*'if '*)
      printf 'WORKFLOW\tW132\tRED\tself-test-has-no-path-condition\n'
      failures=$((failures + 1))
      ;;
    'bash .github/scripts/classify-pr-paths.test.sh')
      printf 'WORKFLOW\tW132\tPASS\tself-test-has-no-path-condition\n'
      ;;
    *)
      printf 'WORKFLOW\tW132\tRED\tself-test-has-no-path-condition\n'
      failures=$((failures + 1))
      ;;
  esac
}

check_env_reads() {
  local classify_step classify_run
  classify_step=$(wf_raw '.jobs.changes.steps[] | select(.id == "classify") | .run')
  ok_eq W129 classify-step-is-call "$classify_step" 'bash .github/scripts/classify-merge-diff.sh'
  classify_run=$(cat "$MERGE_SCRIPT")
  ok_has W121 event-from-env "$classify_run" 'GITHUB_EVENT_NAME'
  ok_has W122 ref-from-env "$classify_run" 'GITHUB_REF'
  ok_has W123 ref-pattern "$classify_run" 'refs/pull/*/merge'
  ok_lacks W124 no-expr-event "$classify_run" '${{ github.event_name'
  ok_lacks W125 no-expr-ref "$classify_run" '${{ github.ref'
}

check_output_writers() {
  local output_writers want_writers workflow_writers strings
  # Only the classifier call line may name GITHUB_OUTPUT besides the two literal appends.
  output_writers=$(grep -F 'GITHUB_OUTPUT' "$MERGE_SCRIPT" | sed 's/^[[:space:]]*//' \
    | grep -vxF '| env -u GITHUB_OUTPUT -u GITHUB_ENV bash .github/scripts/classify-pr-paths.sh \' | sort || true)
  want_writers=$(
    printf '%s\n' \
      "echo 'plan_only=false' >>\"\$GITHUB_OUTPUT\"" \
      "echo 'plan_only=true' >>\"\$GITHUB_OUTPUT\"" | sort
  )
  ok_eq W94 output-writers "$output_writers" "$want_writers"
  strings=$(jq -r '[.. | strings] | join("\n")' "$work/wf.json")
  workflow_writers=$(printf '%s\n' "$strings" | grep -F 'GITHUB_OUTPUT' || true)
  ok_eq W130 workflow-does-not-write-output "$workflow_writers" ''
}

check_cancel_text_absent() {
  local strings
  strings=$(jq -r '[.. | strings] | join("\n")' "$work/wf.json")
  ok_lacks W99 no-cancel-step "$strings" 'Fail the check when the workflow was cancelled'
  ok_lacks W100 no-cancel-sentence "$strings" 'workflow was cancelled'
}

check_stop_command_bracket() {
  local classify_run stop_line resume_line cat_line bracket_ok=1 saw_cat=0
  classify_run=$(cat "$MERGE_SCRIPT")
  stop_line=$(printf '%s\n' "$classify_run" | grep -n -F 'echo "::stop-commands::${token}"' | head -1 | cut -d: -f1 || true)
  resume_line=$(printf '%s\n' "$classify_run" | grep -n -F 'echo "::${token}::"' | head -1 | cut -d: -f1 || true)
  if [ -z "$stop_line" ] || [ -z "$resume_line" ] || [ "$stop_line" -ge "$resume_line" ]; then
    bracket_ok=0
  fi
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
}

check_added_workflow_rules() {
  local fast_if=$1 always_if=$2 heavy_if=$3 shard_if=${4:-}
  check_pull_request_trigger_only
  check_heavy_steps_unskippable "$fast_if" "$always_if" "$heavy_if" "$shard_if"
  check_self_test_always_runs
  check_env_reads
  check_output_writers
  check_cancel_text_absent
  check_stop_command_bracket
  run_classify_behavior_checks
}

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

write_reject_classifier() {
  local repo=$1 mode=$2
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
}

prepare_reject_repo() {
  local repo=$1 mode=$2 bindir=$3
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
}

run_reject_and_judge() {
  local repo=$1 mode=$2 id=$3 mutation=$4 bindir=$5
  local log=$6 output=$7 summary=$8 err=$9
  local ec=0
  : >"$output"
  : >"$summary"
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
  write_reject_classifier "$repo" "$mode"
  prepare_reject_repo "$repo" "$mode" "$bindir"
  run_reject_and_judge "$repo" "$mode" "$id" "$mutation" "$bindir" \
    "$log" "$output" "$summary" "$err"
}

execute_classifier_file_scrub() {
  local repo="$work/scrub" log="$work/scrub.log" output="$work/scrub.output"
  local envfile="$work/scrub.env" summary="$work/scrub.summary" err="$work/scrub.err"
  local ec=0
  rm -rf "$repo"
  mkdir -p "$repo/.github/scripts" "$repo/.cursor/plans"
  cat >"$repo/.github/scripts/classify-pr-paths.sh" <<'EOF'
cat >/dev/null
if [ -n "${GITHUB_OUTPUT:-}" ]; then printf 'poisoned-output\n' >>"$GITHUB_OUTPUT"; fi
if [ -n "${GITHUB_ENV:-}" ]; then printf 'poisoned-env\n' >>"$GITHUB_ENV"; fi
printf 'true\n'
EOF
  printf 'base\n' >"$repo/.github/keeper"
  printf 'plan\n' >"$repo/.cursor/plans/only.md"
  git -C "$repo" init -q -b base
  git -C "$repo" config user.name 'QVR-93 Fixture'
  git -C "$repo" config user.email 'qvr-93-fixture@example.invalid'
  git -C "$repo" config commit.gpgsign false
  git -C "$repo" add -A
  git -C "$repo" commit -q -m base
  git -C "$repo" checkout -q -b pr
  printf 'plan-2\n' >"$repo/.cursor/plans/only.md"
  git -C "$repo" add -A
  git -C "$repo" commit -q -m pr
  git -C "$repo" checkout -q base
  git -C "$repo" merge -q --no-ff -m merge pr
  : >"$output"
  : >"$envfile"
  : >"$summary"
  (
    cd "$repo"
    export GITHUB_EVENT_NAME=pull_request
    export GITHUB_REF=refs/pull/1/merge
    export GITHUB_OUTPUT="$output"
    export GITHUB_ENV="$envfile"
    export GITHUB_STEP_SUMMARY="$summary"
    bash "$MERGE_SCRIPT"
  ) >"$log" 2>"$err" || ec=$?
  if classify_log_ok "$log" "$output" "$ec" true '' && [ ! -s "$envfile" ]; then
    printf 'WORKFLOW\tW133\tPASS\tclassifier-cannot-write-step-files\n'
  else
    printf 'WORKFLOW\tW133\tRED\tclassifier-cannot-write-step-files\n'
    failures=$((failures + 1))
  fi
}

run_classify_behavior_checks() {
  execute_classifier_file_scrub
  execute_drift_guard drift W96
  execute_drift_guard clean W97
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
