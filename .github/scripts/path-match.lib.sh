# shellcheck shell=bash
# The one path matcher for the ingest-guard allowlist and for CODEOWNERS.
# ingest-guard.sh and ingest-guard.test.sh both source this file. The TypeScript
# matcher in packages/definitions/src/__tests__/codeowners.test.ts is a port of it.
# path-match-cases.tsv holds the cases that run through the shell and TypeScript
# matchers, so the two cannot disagree without a test going red.
#
# Rules:
#   - A pattern is anchored at the repo root. A leading "/" is ignored.
#   - "*" matches any characters inside one path segment, never "/".
#   - "**" is a whole segment and matches zero or more segments.
#   - A pattern ending in "/" matches everything below that folder, at a "/" boundary.
#   - Any other pattern matches exactly one path.
#   - Matching is case-sensitive.
# CODEOWNERS adds one rule on top: the bare pattern "*" matches every path.
# This file must stay bash 3.2 safe so the TypeScript test can run it on a laptop.

PM_FOLDER=0
PM_PN=0
PM_FN=0
PM_PSEGS=()
PM_FSEGS=()

_pm_from() {
  local pi=$1
  local fi=$2
  if [ "$pi" -ge "$PM_PN" ]; then
    if [ "$PM_FOLDER" -eq 1 ]; then
      [ "$fi" -lt "$PM_FN" ]
      return
    fi
    [ "$fi" -eq "$PM_FN" ]
    return
  fi
  local seg="${PM_PSEGS[$pi]}"
  if [ "$seg" = "**" ]; then
    if _pm_from $((pi + 1)) "$fi"; then
      return 0
    fi
    local k
    for ((k = fi; k < PM_FN; k++)); do
      if _pm_from $((pi + 1)) $((k + 1)); then
        return 0
      fi
    done
    return 1
  fi
  if [ "$fi" -ge "$PM_FN" ]; then
    return 1
  fi
  local fseg="${PM_FSEGS[$fi]}"
  # shellcheck disable=SC2053
  if [[ "$fseg" == $seg ]]; then
    _pm_from $((pi + 1)) $((fi + 1))
    return
  fi
  return 1
}

path_matches() {
  local pattern=$1
  local file=$2
  local body=$pattern
  PM_FOLDER=0
  if [ "${body:0:1}" = "/" ]; then
    body=${body:1}
  fi
  if [ "${body: -1}" = "/" ]; then
    PM_FOLDER=1
    body=${body%/}
  fi
  local old_ifs=$IFS
  IFS=/
  PM_PSEGS=()
  PM_FSEGS=()
  read -r -a PM_PSEGS <<< "$body"
  read -r -a PM_FSEGS <<< "$file"
  IFS=$old_ifs
  PM_PN=${#PM_PSEGS[@]}
  PM_FN=${#PM_FSEGS[@]}
  _pm_from 0 0
}

codeowners_matches() {
  if [ "$1" = "*" ]; then
    return 0
  fi
  path_matches "$1" "$2"
}
