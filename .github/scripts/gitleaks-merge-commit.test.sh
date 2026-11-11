#!/usr/bin/env bash
# Hermetic red case: a secret that exists only in a merge commit.
# The token is assembled at runtime so this file does not contain it.
set -euo pipefail
export LC_ALL=C

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(cd "$SCRIPT_DIR/../.." && pwd)
GITLEAKS=${GITLEAKS:-gitleaks}

if ! command -v "$GITLEAKS" >/dev/null 2>&1; then
  printf 'GITLEAKS\tMERGE\tRED\tgitleaks-missing\n' >&2
  exit 1
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
git init -q -b main
git config user.email t@example.com
git config user.name t
git config core.autocrlf false
git config commit.gpgsign false

printf 'a\n' >a.txt
git add a.txt
git commit -qm base
base_branch=$(git branch --show-current)

git checkout -q -b left
printf 'l\n' >l.txt
git add l.txt
git commit -qm left

git checkout -q "$base_branch"
git checkout -q -b right
printf 'r\n' >r.txt
git add r.txt
git commit -qm right

git checkout -q "$base_branch"
git merge -q --no-ff left -m mergeleft
git merge --no-ff right --no-commit
token_prefix='dummy-gitleaks-token-'
token_suffix='not-a-key'
printf '%s%s\n' "$token_prefix" "$token_suffix" >secret.txt
git add secret.txt
git commit -qm 'evil merge'

base_sha=$(git rev-parse HEAD^1)
head_sha=$(git rev-parse HEAD)
set +e
scan=$(
  "$GITLEAKS" git \
    --config "$ROOT/.gitleaks.toml" \
    --redact \
    --no-banner \
    --log-opts "--remerge-diff ${base_sha}..${head_sha}" \
    2>&1
)
rc=$?
set -e
if [ "$rc" -eq 0 ]; then
  printf 'GITLEAKS\tMERGE\tRED\tmerge-commit-not-detected\n' >&2
  exit 1
fi
if [ "$rc" -gt 1 ]; then
  printf 'GITLEAKS\tMERGE\tRED\tgitleaks-error\n' >&2
  printf '%s\n' "$scan" >&2
  exit 1
fi
printf 'GITLEAKS\tMERGE\tPASS\n'
