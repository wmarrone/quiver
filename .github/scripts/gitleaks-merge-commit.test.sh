#!/usr/bin/env bash
# Gitleaks self-test. It runs the gitleaks job's own scan commands, taken word for word
# from .github/workflows/ci-pr.yml, in throwaway git repos. It adds no flag of its own.
# The tokens are assembled at runtime so this file does not contain them.
#
# merge-dummy            token only in a merge commit, found by the job's PR scan.
#                        Red if the dummy-token rule is removed from .gitleaks.toml.
# merge-default          default-rule token only in a merge commit, found by the job's PR scan.
#                        Red if useDefault is removed from .gitleaks.toml.
# merge-clean            clean merge, job's PR scan exits 0.
# himsa13-dir            dummy token in the himsa13 tree, found by the job's dir scan.
#                        Red if .gitleaks.toml allowlists or excludes that path.
# himsa13-clean          clean himsa13 tree, job's dir scan exits 0.
# *-mutant               the same case on a config or command with one piece removed. The
#                        scan must come back clean, which proves the case above it goes red
#                        when that piece is removed.
set -euo pipefail
export LC_ALL=C

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(cd "$SCRIPT_DIR/../.." && pwd)
GITLEAKS=${GITLEAKS:-gitleaks}
WF="${QVR108_WORKFLOW:-$ROOT/.github/workflows/ci-pr.yml}"
CONFIG="$ROOT/.gitleaks.toml"
HIMSA13=apps/api/src/cdr/adapters/suno/__tests__/himsa13

failures=0
declare -a TMPS=()
cleanup() {
  local d
  for d in "${TMPS[@]}"; do
    rm -rf "$d"
  done
}
trap cleanup EXIT

pass() {
  printf 'GITLEAKS\t%s\tPASS\n' "$1"
}

red() {
  printf 'GITLEAKS\t%s\tRED\t%s\n' "$1" "$2" >&2
  failures=$((failures + 1))
}

if ! gl_bin=$(command -v "$GITLEAKS"); then
  printf 'GITLEAKS\tSETUP\tRED\tgitleaks-missing\n' >&2
  exit 1
fi
if ! command -v yq >/dev/null 2>&1 || ! command -v jq >/dev/null 2>&1; then
  printf 'GITLEAKS\tSETUP\tRED\tyq-or-jq-missing\n' >&2
  exit 1
fi

work=$(mktemp -d)
TMPS+=("$work")
# The job's commands call `gitleaks` by name. Point that name at the binary under test.
mkdir -p "$work/bin"
ln -s "$gl_bin" "$work/bin/gitleaks"

if yq --help 2>&1 | grep -q 'jq wrapper'; then
  yq -c '.' "$WF" >"$work/wf.json"
else
  yq -o=json -I=0 '.' "$WF" >"$work/wf.json"
fi

step_run() {
  jq -r --arg n "$1" '[.jobs.gitleaks.steps[] | select(.name == $n) | .run] | if length == 1 then .[0] else empty end' "$work/wf.json"
}

SCAN_CMD=$(step_run 'Scan pull request commits')
DIR_CMD=$(step_run 'Scan himsa13 tree')
if [ -z "$SCAN_CMD" ] || [ -z "$DIR_CMD" ]; then
  printf 'GITLEAKS\tSETUP\tRED\tscan step missing from the gitleaks job\n' >&2
  exit 1
fi

# The dummy token matches the rule in .gitleaks.toml. The default token has the shape of
# a GitHub personal access token, so only the default gitleaks rules know it.
dummy_token() {
  printf '%s%s\n' 'dummy-gitleaks-token-' 'not-a-key'
}
default_token() {
  printf '%s%s\n' 'ghp_' 'aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bD1fG3hJ5'
}

new_work_dir() {
  local d
  d=$(mktemp -d)
  TMPS+=("$d")
  printf '%s' "$d"
}

# make_merge_repo DIR TOKEN_FN: a merge commit whose combined diff adds the token.
# Neither parent has it. TOKEN_FN empty makes the same merge without a token.
make_merge_repo() {
  local dir=$1
  local token_fn=$2
  git -C "$dir" init -q -b main
  git -C "$dir" config user.email t@example.com
  git -C "$dir" config user.name t
  git -C "$dir" config core.autocrlf false
  git -C "$dir" config commit.gpgsign false
  printf 'a\n' >"$dir/a.txt"
  git -C "$dir" add a.txt
  git -C "$dir" commit -qm base
  git -C "$dir" checkout -q -b left
  printf 'l\n' >"$dir/l.txt"
  git -C "$dir" add l.txt
  git -C "$dir" commit -qm left
  git -C "$dir" checkout -q main
  git -C "$dir" checkout -q -b right
  printf 'r\n' >"$dir/r.txt"
  git -C "$dir" add r.txt
  git -C "$dir" commit -qm right
  git -C "$dir" checkout -q main
  git -C "$dir" merge -q --no-ff left -m mergeleft >/dev/null
  git -C "$dir" merge -q --no-ff right --no-commit >/dev/null 2>&1 || true
  if [ -n "$token_fn" ]; then
    "$token_fn" >"$dir/secret.txt"
    git -C "$dir" add secret.txt
  fi
  git -C "$dir" commit -qm 'evil merge' --allow-empty
}

# run_job_cmd DIR CONFIG CMD: run the job's command in DIR with the job's env, the way
# the workflow does. RC and OUT hold the result.
RC=0
OUT=""
run_job_cmd() {
  local dir=$1
  local config=$2
  local cmd=$3
  local base head
  cp "$config" "$dir/.gitleaks.toml"
  base=$(git -C "$dir" rev-parse HEAD^1 2>/dev/null || echo none)
  head=$(git -C "$dir" rev-parse HEAD 2>/dev/null || echo none)
  set +e
  OUT=$(cd "$dir" && PATH="$work/bin:$PATH" BASE_SHA="$base" HEAD_SHA="$head" bash -c "$cmd" 2>&1)
  RC=$?
  set -e
}

# want_found ID: gitleaks exited 1, which is "leaks found". Any other code is not a proof.
want_found() {
  if [ "$RC" -eq 1 ]; then
    pass "$1"
  elif [ "$RC" -eq 0 ]; then
    red "$1" "not detected"
  else
    red "$1" "gitleaks error, exit ${RC}"
    printf '%s\n' "$OUT" >&2
  fi
}

want_clean() {
  if [ "$RC" -eq 0 ]; then
    pass "$1"
  else
    red "$1" "expected a clean scan, exit ${RC}"
    printf '%s\n' "$OUT" >&2
  fi
}

# mutate_config OUT_FILE SED_ARGS...: write a copy of .gitleaks.toml with one piece changed.
mutate_config() {
  local dest=$1
  shift
  sed "$@" "$CONFIG" >"$dest"
  if cmp -s "$CONFIG" "$dest"; then
    red "mutation" "mutation of .gitleaks.toml changed nothing (${*})"
  fi
}

# Merge-commit proof, run exactly as the job runs it.
d=$(new_work_dir)
make_merge_repo "$d" dummy_token
run_job_cmd "$d" "$CONFIG" "$SCAN_CMD"
want_found merge-dummy

d=$(new_work_dir)
make_merge_repo "$d" default_token
run_job_cmd "$d" "$CONFIG" "$SCAN_CMD"
want_found merge-default

d=$(new_work_dir)
make_merge_repo "$d" ""
run_job_cmd "$d" "$CONFIG" "$SCAN_CMD"
want_clean merge-clean

# The same cases with one piece removed. Each must come back clean.
mutate_config "$work/no-dummy.toml" '/^\[\[rules\]\]/,$d'
d=$(new_work_dir)
make_merge_repo "$d" dummy_token
run_job_cmd "$d" "$work/no-dummy.toml" "$SCAN_CMD"
want_clean merge-dummy-rule-removed-mutant

mutate_config "$work/no-default.toml" '/^useDefault/d'
d=$(new_work_dir)
make_merge_repo "$d" default_token
run_job_cmd "$d" "$work/no-default.toml" "$SCAN_CMD"
want_clean merge-default-useDefault-removed-mutant

noflag_cmd=${SCAN_CMD//--remerge-diff /}
if [ "$noflag_cmd" = "$SCAN_CMD" ]; then
  red merge-flag-removed-mutant "job command has no --remerge-diff to remove"
else
  d=$(new_work_dir)
  make_merge_repo "$d" dummy_token
  run_job_cmd "$d" "$CONFIG" "$noflag_cmd"
  want_clean merge-flag-removed-mutant
fi

# himsa13 tree, run exactly as the job runs it.
d=$(new_work_dir)
mkdir -p "$d/$HIMSA13/licensed"
dummy_token >"$d/$HIMSA13/licensed/notes.txt"
run_job_cmd "$d" "$CONFIG" "$DIR_CMD"
want_found himsa13-dir

d=$(new_work_dir)
mkdir -p "$d/$HIMSA13/licensed"
printf 'nothing secret here\n' >"$d/$HIMSA13/licensed/notes.txt"
run_job_cmd "$d" "$CONFIG" "$DIR_CMD"
want_clean himsa13-clean

cp "$CONFIG" "$work/himsa-allow.toml"
printf "\n[allowlist]\npaths = ['''himsa13''']\n" >>"$work/himsa-allow.toml"
d=$(new_work_dir)
mkdir -p "$d/$HIMSA13/licensed"
dummy_token >"$d/$HIMSA13/licensed/notes.txt"
run_job_cmd "$d" "$work/himsa-allow.toml" "$DIR_CMD"
want_clean himsa13-allowlisted-mutant

if [ "$failures" -eq 0 ]; then
  printf 'GITLEAKS\tSUMMARY\tPASS\n'
  exit 0
fi
printf 'GITLEAKS\tSUMMARY\tRED\t%s\n' "$failures" >&2
exit 1
