#!/usr/bin/env bash
# Writes plan_only for the merge diff. ci-pr.yml only calls this script.
set -euo pipefail

require_pull_request_env() {
  # Event and ref come from the environment. Not from ${{ }}.
  if [ "${GITHUB_EVENT_NAME:-}" != pull_request ]; then
    exit 1
  fi
  case "${GITHUB_REF:-}" in
    refs/pull/*/merge) ;;
    *) exit 1 ;;
  esac
}

require_merge_commit() {
  local -a parents
  read -r -a parents <<< "$(git rev-list --parents -n 1 HEAD)"
  if [ "${#parents[@]}" -ne 3 ]; then
    exit 1
  fi
}

match_classifier_word() {
  local stdout_file=$1
  local true_file=$2
  local false_file=$3
  local verdict=''
  if cmp -s "$stdout_file" "$true_file"; then
    verdict=true
  elif cmp -s "$stdout_file" "$false_file"; then
    verdict=false
  else
    exit 1
  fi
  printf '%s\n' "$verdict"
}

fresh_stop_token() {
  local stderr_file=$1
  local token=''
  local attempt=0
  while [ "$attempt" -lt 5 ]; do
    attempt=$((attempt + 1))
    token="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
    if [ "${#token}" -ne 32 ]; then
      token=''
      continue
    fi
    if grep -F -a -q -- "$token" "$stderr_file"; then
      token=''
      continue
    fi
    break
  done
  if [ -z "$token" ]; then
    exit 1
  fi
  printf '%s\n' "$token"
}

cleanup_classify_temps() {
  rm -f "${stdout_file:-}" "${stderr_file:-}" "${true_file:-}" "${false_file:-}"
}

write_plan_only() {
  local verdict=$1
  local stderr_file=$2
  local token=$3
  local fence='````'
  echo "::stop-commands::${token}"
  cat "$stderr_file"
  {
    printf '%s\n' "$fence"
    cat "$stderr_file"
    printf '%s\n' "$fence"
  } >>"$GITHUB_STEP_SUMMARY"
  echo "::${token}::"
  if [ "$verdict" = true ]; then
    echo 'plan_only=true'
    echo 'plan_only=true' >>"$GITHUB_OUTPUT"
    echo 'plan_only=true' >>"$GITHUB_STEP_SUMMARY"
  elif [ "$verdict" = false ]; then
    echo 'plan_only=false'
    echo 'plan_only=false' >>"$GITHUB_OUTPUT"
    echo 'plan_only=false' >>"$GITHUB_STEP_SUMMARY"
  else
    exit 1
  fi
}

run_classify_merge_diff() {
  require_pull_request_env
  require_merge_commit
  local verdict token
  stdout_file="$(mktemp)"
  stderr_file="$(mktemp)"
  true_file="$(mktemp)"
  false_file="$(mktemp)"
  trap cleanup_classify_temps EXIT
  printf 'true\n' >"$true_file"
  printf 'false\n' >"$false_file"
  # The classifier must not see the step files. This script writes plan_only.
  if ! git diff --raw --no-renames -z "HEAD^1" HEAD \
    | env -u GITHUB_OUTPUT -u GITHUB_ENV bash .github/scripts/classify-pr-paths.sh \
    >"$stdout_file" 2>"$stderr_file"; then
    exit 1
  fi
  verdict=$(match_classifier_word "$stdout_file" "$true_file" "$false_file")
  verdict=$(apply_github_drift "$verdict" "$stderr_file")
  token=$(fresh_stop_token "$stderr_file")
  write_plan_only "$verdict" "$stderr_file" "$token"
}

apply_github_drift() {
  # Whole-.github/ base-vs-head drift detection.
  # Not a security boundary. .github/ has no code owner, and Mark accepted that risk. Changes are covered by the master-baseline required checks, which cannot be bypassed, and by the master-review approval of the latest push, which Mark can bypass. Mark is the only one who merges to master and reviews CI changes as part of merging.
  local verdict=$1
  local stderr_file=$2
  local diff_ec
  if [ "$verdict" = true ]; then
    diff_ec=0
    git diff --quiet "HEAD^1" HEAD -- .github || diff_ec=$?
    if [ "$diff_ec" -eq 1 ]; then
      verdict=false
      printf 'deny\t.github\tbase-head-drift\n' >>"$stderr_file"
    elif [ "$diff_ec" -ne 0 ]; then
      exit 1
    fi
  fi
  printf '%s\n' "$verdict"
}

run_classify_merge_diff
