#!/usr/bin/env bash
# Re-runs the RED/SURVIVED mutation table.
#   bash .github/scripts/classify-pr-paths-mutations.sh
# A row is RED when the self-test fails. A row SURVIVES when the self-test
# still passes. The tree is not edited. Each mutation is a temp copy.
set -euo pipefail
export LC_ALL=C

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(cd "$SCRIPT_DIR/../.." && pwd)
CLASSIFIER_SRC="$ROOT/.github/scripts/classify-pr-paths.sh"
MERGE_SRC="$ROOT/.github/scripts/classify-merge-diff.sh"
WORKFLOW_SRC="$ROOT/.github/workflows/ci-pr.yml"
TEST="$ROOT/.github/scripts/classify-pr-paths.test.sh"
if [ -n "$(git -C "$ROOT" status --porcelain)" ]; then
  printf 'dirty working tree; commit before stamping a SHA\n' >&2
  exit 1
fi
sha=$(git -C "$ROOT" rev-parse HEAD)
printf 'MUTATION_TABLE\tsha\t%s\n' "$sha"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

replace_n() {
  local file=$1 old=$2 new=$3 expect=$4
  OLD="$old" NEW="$new" EXPECT="$expect" awk '
    BEGIN { old = ENVIRON["OLD"]; new = ENVIRON["NEW"]; expect = ENVIRON["EXPECT"] + 0 }
    { buf = buf $0 ORS }
    END {
      n = 0
      rest = buf
      while (1) {
        p = index(rest, old)
        if (p == 0) break
        n++
        rest = substr(rest, p + length(old))
      }
      if (n != expect) {
        printf "replace count %d expected %d\n", n, expect > "/dev/stderr"
        exit 2
      }
      rest = buf
      out = ""
      while (1) {
        p = index(rest, old)
        if (p == 0) { out = out rest; break }
        out = out substr(rest, 1, p - 1) new
        rest = substr(rest, p + length(old))
      }
      printf "%s", out
    }
  ' "$file" >"$file.next"
  mv "$file.next" "$file"
}
prepare() {
  local name=$1
  cp "$CLASSIFIER_SRC" "$work/$name.classifier"
  cp "$MERGE_SRC" "$work/$name.merge"
  cp "$WORKFLOW_SRC" "$work/$name.workflow"
}
run_case() {
  local name=$1
  local out="$work/$name.out"
  set +e
  QVR93_CLASSIFIER="$work/$name.classifier" \
    QVR93_MERGE_SCRIPT="$work/$name.merge" \
    QVR93_WORKFLOW="$work/$name.workflow" \
    bash "$TEST" >"$out"
  local ec=$?
  set -e
  awk -F '\t' '$3=="RED" { print $2 }' "$out" | sort -u >"$work/$name.red"
  local red_n red_ids verdict
  red_n=$(wc -l <"$work/$name.red" | tr -d ' ')
  red_ids=$(paste -sd, "$work/$name.red")
  if [ "$ec" -eq 0 ]; then
    verdict=SURVIVED
  else
    verdict=RED
  fi
  printf 'MUTATION\t%s\t%s\t%s\t%s\n' "$name" "$verdict" "$red_n" "$red_ids"
  printf '%s\n' "$verdict" >"$work/$name.verdict"
}
require_killers() {
  local name=$1 missing=0 id
  shift
  while [ "$#" -gt 0 ]; do
    id=$1
    shift
    if ! grep -F -x -q -- "$id" "$work/$name.red"; then
      printf 'MISSING\t%s\t%s\n' "$name" "$id"
      missing=1
    fi
  done
  if [ "$missing" -ne 0 ]; then
    return 1
  fi
  if [ "$(cat "$work/$name.verdict")" != RED ]; then
    printf 'MISSING\t%s\tverdict\n' "$name"
    return 1
  fi
}
mutate_stub_and_early() {
# --- always-true stub (BN-3 / BN-12 baseline) ---
prepare always-true
replace_n "$work/always-true.classifier" \
  "$(cat <<'EOF'
if [ "$saw" -gt 0 ] && [ "$allow_count" -eq "$saw" ]; then
  printf 'true\n'
else
  printf 'false\n'
fi
EOF
)" \
  "$(printf '%s\n' "printf 'true\\n'")" \
  1
run_case always-true
awk -F '\t' '$1=="FIXTURE" && $3=="RED" { print $2 }' "$work/always-true.out" | sort -u >"$work/stub.red"
awk -F '\t' '$1=="FIXTURE" && $3=="PASS" { print $2 }' "$work/always-true.out" | sort -u >"$work/stub.pass"
printf 'STUB\talways-true\tRED\t%s\t%s\n' \
  "$(wc -l <"$work/stub.red" | tr -d ' ')" \
  "$(paste -sd, "$work/stub.red")"
printf 'STUB\talways-true\tSURVIVED\t%s\t%s\n' \
  "$(wc -l <"$work/stub.pass" | tr -d ' ')" \
  "$(paste -sd, "$work/stub.pass")"

# --- M01 every to any ---
prepare M01
replace_n "$work/M01.classifier" '[ "$allow_count" -eq "$saw" ]' '[ "$allow_count" -gt 0 ]' 1
run_case M01

# --- M02 drop the mode check ---
prepare M02
replace_n "$work/M02.classifier" \
  "$(cat <<'EOF'
  case "$old_mode" in
    000000|100644|100755) ;;
    *)
      emit deny "$path" mode
      return
      ;;
  esac
  case "$new_mode" in
    000000|100644|100755) ;;
    *)
      emit deny "$path" mode
      return
      ;;
  esac
  if [ "$status" = 'T' ]; then
    emit deny "$path" mode
    return
  fi
EOF
)" '' 1
run_case M02
}
mutate_path_rules() {
# --- M03 drop the .. component check ---
prepare M03
replace_n "$work/M03.classifier" "    [ \"\$comp\" = '..' ] && return 0"$'\n' '' 1
run_case M03
# --- M04 accept R and C ---
prepare M04
replace_n "$work/M04.classifier" 'A|M|D|T) ;;' 'A|M|D|T|R*|C*) ;;' 1
run_case M04
# --- M05 accept a non-.md research path ---
prepare M05
replace_n "$work/M05.classifier" "re_research='^docs/research/.+\\.md\$'" "re_research='^docs/research/.+\$'" 1
run_case M05
# --- M06 drop ^ on re_research ---
prepare M06
replace_n "$work/M06.classifier" "re_research='^docs/research/.+\\.md\$'" "re_research='docs/research/.+\\.md\$'" 1
run_case M06
# --- M07 drop $ on re_plans ---
prepare M07
replace_n "$work/M07.classifier" "re_plans='^\\.cursor/plans/.+\\.md\$'" "re_plans='^\\.cursor/plans/.+\\.md'" 1
run_case M07

# --- M08 old-side 120000 not checked ---
prepare M08
replace_n "$work/M08.classifier" 'case "$old_mode" in'$'\n''    000000|100644|100755) ;;' 'case "$old_mode" in'$'\n''    000000|100644|100755|120000) ;;' 1
run_case M08

# --- M09 old-side 160000 not checked ---
prepare M09
replace_n "$work/M09.classifier" \
  "$(cat <<'EOF'
  case "$old_mode" in
    000000|100644|100755) ;;
EOF
)" \
  "$(cat <<'EOF'
  case "$old_mode" in
    000000|100644|100755|160000) ;;
EOF
)" 1
run_case M09
}

mutate_encoding_and_jobs() {
# --- M10 drop the explicit line-feed deny ---
prepare M10
replace_n "$work/M10.classifier" \
  "$(cat <<'EOF'
  case "$path" in
    *$'\n'*)
      emit deny "$path" not-allowlisted
      return
      ;;
  esac
EOF
)" '' 1
run_case M10

# --- M11 empty diff counts as plan-only ---
prepare M11
replace_n "$work/M11.classifier" \
  '[ "$saw" -gt 0 ] && [ "$allow_count" -eq "$saw" ]' \
  '[ "$allow_count" -eq "$saw" ]' 1
run_case M11

# --- M12 drop backtick encoding ---
prepare M12
replace_n "$work/M12.classifier" \
  "$(cat <<'EOF'
    elif [ "$b" -eq 96 ]; then
      ENCODED="${ENCODED}%60"
EOF
)" '' 1
run_case M12

# --- M13 drop ^ on re_plans ---
prepare M13
replace_n "$work/M13.classifier" "re_plans='^\\.cursor/plans/.+\\.md\$'" "re_plans='\\.cursor/plans/.+\\.md\$'" 1
run_case M13

# --- M14 / D13 drop always() from every job if ---
prepare M14
replace_n "$work/M14.workflow" \
  'if: "${{ always() && github.event.pull_request.draft != true && (cancelled() || !(needs.changes.result == '\''success'\'' && needs.changes.outputs.plan_only == '\''true'\'')) }}"' \
  'if: "${{ github.event.pull_request.draft != true && (cancelled() || !(needs.changes.result == '\''success'\'' && needs.changes.outputs.plan_only == '\''true'\'')) }}"' \
  8
replace_n "$work/M14.workflow" 'if: "${{ always() && github.event.pull_request.draft != true }}"' 'if: "${{ success() }}"' 3
run_case M14
# --- M36 skip the self-test with if false ---
prepare M36
replace_n "$work/M36.workflow" 'bash .github/scripts/classify-pr-paths.test.sh' 'if false; then bash .github/scripts/classify-pr-paths.test.sh; fi' 1
run_case M36
# --- M37 extra non-append GITHUB_OUTPUT writer (tee) ---
prepare M37
replace_n "$work/M37.merge" "    echo 'plan_only=true' >>\"\$GITHUB_OUTPUT\"" "    echo 'plan_only=true' >>\"\$GITHUB_OUTPUT\""$'\n'"    true | tee \"\$GITHUB_OUTPUT\" >/dev/null" 1
run_case M37
# --- M38 continue-on-error on a required step ---
prepare M38
replace_n "$work/M38.workflow" '        run: bash .github/scripts/classify-pr-paths.test.sh' '        continue-on-error: true'$'\n''        run: bash .github/scripts/classify-pr-paths.test.sh' 1
run_case M38
}
mutate_drift() {
# --- M15 drift guard never flips the verdict ---
prepare M15
replace_n "$work/M15.merge" \
  "$(cat <<'EOF'
    if [ "$diff_ec" -eq 1 ]; then
      verdict=false
      printf 'deny\t.github\tbase-head-drift\n' >>"$stderr_file"
EOF
)" \
  "$(cat <<'EOF'
    if [ "$diff_ec" -eq 1 ]; then
      printf 'deny\t.github\tbase-head-drift\n' >>"$stderr_file"
EOF
)" 1
run_case M15

# --- M16 drop the two-parent check ---
prepare M16
replace_n "$work/M16.merge" \
  "$(cat <<'EOF'
  if [ "${#parents[@]}" -ne 3 ]; then
    exit 1
  fi
EOF
)" '' 1
run_case M16

# --- M17 accept any stdout containing true ---
prepare M17
replace_n "$work/M17.merge" \
  'if cmp -s "$stdout_file" "$true_file"; then' \
  "if grep -q 'true' \"\$stdout_file\"; then" 1
run_case M17

# --- M18 drift guard only when the verdict is already false ---
prepare M18
replace_n "$work/M18.merge" \
  "$(cat <<'EOF'
  if [ "$verdict" = true ]; then
    diff_ec=0
EOF
)" \
  "$(cat <<'EOF'
  if [ "$verdict" = false ]; then
    diff_ec=0
EOF
)" 1
run_case M18

}

mutate_diff_and_event() {
# --- M19 drift scope narrowed to .github/workflows ---
prepare M19
replace_n "$work/M19.merge" \
  'git diff --quiet "HEAD^1" HEAD -- .github' \
  'git diff --quiet "HEAD^1" HEAD -- .github/workflows' 1
run_case M19

# --- M20 a git diff error no longer fails closed ---
prepare M20
replace_n "$work/M20.merge" \
  "$(cat <<'EOF'
    elif [ "$diff_ec" -ne 0 ]; then
      exit 1
    fi
EOF
)" $'    fi\n' 1
run_case M20

# --- M21 API unit tests gains a step if ---
prepare M21
replace_n "$work/M21.workflow" \
  '        run: mkdir -p "$GITHUB_WORKSPACE/unit-report" && pnpm --filter @quiver/api test --shard=${{ matrix.shard }}/2 --reporter=json --reporter=default --outputFile.json="$GITHUB_WORKSPACE/unit-report/shard-results.json"' \
  "$(printf '%s\n' '        run: mkdir -p "$GITHUB_WORKSPACE/unit-report" && pnpm --filter @quiver/api test --shard=${{ matrix.shard }}/2 --reporter=json --reporter=default --outputFile.json="$GITHUB_WORKSPACE/unit-report/shard-results.json"' '        if: "${{ false }}"')" 1
run_case M21

# --- M22 drop stop-commands ---
prepare M22
replace_n "$work/M22.merge" '  echo "::stop-commands::${token}"'$'\n' '' 1
run_case M22

# --- M23 accept stdout that starts with false ---
prepare M23
replace_n "$work/M23.merge" \
  'elif cmp -s "$stdout_file" "$false_file"; then' \
  "elif grep -q '^false' \"\$stdout_file\"; then" 1
run_case M23

# --- M24 drop the pull_request event check ---
prepare M24
replace_n "$work/M24.merge" \
  "$(cat <<'EOF'
  if [ "${GITHUB_EVENT_NAME:-}" != pull_request ]; then
    exit 1
  fi
EOF
)" '' 1
run_case M24

}

mutate_stdout_words() {
# --- M25 drop the merge-ref check ---
prepare M25
replace_n "$work/M25.merge" \
  "$(cat <<'EOF'
  case "${GITHUB_REF:-}" in
    refs/pull/*/merge) ;;
    *) exit 1 ;;
  esac
EOF
)" '' 1
run_case M25

# --- M26 accept mode 040000 ---
prepare M26
replace_n "$work/M26.classifier" '000000|100644|100755' '000000|100644|100755|040000' 2
run_case M26

# --- M27 accept an empty classifier stdout ---
prepare M27
replace_n "$work/M27.merge" \
  "$(cat <<'EOF'
  elif cmp -s "$stdout_file" "$false_file"; then
    verdict=false
  else
    exit 1
  fi
EOF
)" \
  "$(cat <<'EOF'
  elif cmp -s "$stdout_file" "$false_file"; then
    verdict=false
  elif [ ! -s "$stdout_file" ]; then
    verdict=false
  else
    exit 1
  fi
EOF
)" 1
run_case M27

# --- M28 accept TRUE ---
prepare M28
replace_n "$work/M28.merge" \
  'if cmp -s "$stdout_file" "$true_file"; then' \
  "if cmp -s \"\$stdout_file\" \"\$true_file\" || grep -qx 'TRUE' \"\$stdout_file\"; then" 1
run_case M28
}

mutate_multiline() {
# --- M30 accept multiple lines when the first line is true or false ---
prepare M30
replace_n "$work/M30.merge" \
  "$(cat <<'EOF'
  local verdict=''
  if cmp -s "$stdout_file" "$true_file"; then
    verdict=true
  elif cmp -s "$stdout_file" "$false_file"; then
    verdict=false
  else
    exit 1
  fi
EOF
)" \
  "$(cat <<'EOF'
  local verdict=''
  first=$(head -n 1 "$stdout_file" || true)
  lines=$(grep -c '' "$stdout_file" || true)
  if [ "$lines" -gt 1 ] && [ "$first" = true ]; then
    verdict=true
  elif [ "$lines" -gt 1 ] && [ "$first" = false ]; then
    verdict=false
  elif cmp -s "$stdout_file" "$true_file"; then
    verdict=true
  elif cmp -s "$stdout_file" "$false_file"; then
    verdict=false
  else
    exit 1
  fi
EOF
)" 1
run_case M30
}
assert_killers_early() {
  fail=0
  require_killers M01 F08 F10 G04 || fail=1
  require_killers M02 F11 G03 || fail=1
  require_killers M03 F18 || fail=1
  require_killers M04 F26 F27 || fail=1
  require_killers M05 W92 F07 F45 || fail=1
  require_killers M06 F48 || fail=1
  require_killers M07 F49 || fail=1
  require_killers M08 F50 || fail=1
  require_killers M09 F51 || fail=1
  require_killers M10 F21 F34 || fail=1
}
assert_killers_mid() {
  require_killers M11 F04 || fail=1
  require_killers M12 F36 || fail=1
  require_killers M13 F47 || fail=1
  require_killers M14 W29-validate W29-api-unit W29-web-unit W29-unit-rest W29-validate-aggregate W29-integration W29-migration-lint W29-sanitize-integration W98 W43 W140 || fail=1
  require_killers M15 W96 || fail=1
  require_killers M16 W107 || fail=1
  require_killers M17 W109 W127 || fail=1
  require_killers M18 W96 || fail=1
  require_killers M19 W96 || fail=1
  require_killers M20 W111 || fail=1
}
assert_killers_late() {
  require_killers M21 W39-api-unit-6 W98 || fail=1
  require_killers M22 W76 W95 W96 W97 || fail=1
  require_killers M23 W110 || fail=1
  require_killers M24 W118 || fail=1
  require_killers M25 W119 || fail=1
  require_killers M26 F52 || fail=1
  require_killers M27 W126 || fail=1
  require_killers M28 W108 || fail=1
  require_killers M30 W109 W127 || fail=1
  require_killers M36 W132 || fail=1
  require_killers M37 W94 || fail=1
  require_killers M38 W10 || fail=1
  if [ "$fail" -ne 0 ]; then
    printf 'MUTATION_TABLE\tFAIL\t%s\n' "$sha"
    exit 1
  fi
  printf 'MUTATION_TABLE\tPASS\t%s\n' "$sha"
  exit 0
}

mutate_stub_and_early
mutate_path_rules
mutate_encoding_and_jobs
mutate_drift
mutate_diff_and_event
mutate_stdout_words
mutate_multiline
assert_killers_early
assert_killers_mid
assert_killers_late
