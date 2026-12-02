#!/usr/bin/env bash
# true when the merge diff should run the sanitize golden step.
# Stdin is NUL-delimited `git diff --raw -z` when GOLDEN_CLASSIFY_STDIN=1.
# Otherwise this reads HEAD^1..HEAD, the same range as classify-merge-diff.sh.
set -euo pipefail
export LC_ALL=C

relevant() {
  case "$1" in
    infra/ops/sanitize/*|\
    apps/api/src/migrations/*|\
    apps/api/src/db/data-source.ts|\
    packages/types/*|\
    .github/workflows/ci-pr.yml)
      return 0
      ;;
  esac
  return 1
}

word=false
scan() {
  while true; do
    meta=''
    if ! IFS= read -r -d '' meta; then
      break
    fi
    path=''
    if ! IFS= read -r -d '' path; then
      printf 'malformed\n' >&2
      exit 1
    fi
    if relevant "$path"; then
      word=true
    fi
  done
}

if [ "${GOLDEN_CLASSIFY_STDIN:-}" = 1 ]; then
  scan
else
  scan < <(git diff --raw --no-renames -z "HEAD^1" HEAD)
fi

printf '%s\n' "$word"
if [ "${GOLDEN_CLASSIFY_STDIN:-}" != 1 ] && [ -n "${GITHUB_OUTPUT:-}" ]; then
  if [ "$word" = true ]; then
    echo 'sanitize_golden=true' >>"$GITHUB_OUTPUT"
  else
    echo 'sanitize_golden=false' >>"$GITHUB_OUTPUT"
  fi
fi
