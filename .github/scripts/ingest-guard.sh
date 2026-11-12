#!/usr/bin/env bash
# Metadata-only ingest guard, with one SHA-256 blob pin for All_Records.nhax.
# The only blob bytes this script reads are .gitattributes (for filter=lfs) and that pinned path.
set -euo pipefail
export LC_ALL=C

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# The one path matcher, shared with ingest-guard.test.sh and the CODEOWNERS test.
# shellcheck source=path-match.lib.sh
. "$SCRIPT_DIR/path-match.lib.sh"

ALLOWLIST=${INGEST_GUARD_ALLOWLIST:-.github/ingest-guard/allowlist.yml}
FIX='Rewrite the PR branch so no commit contains this file; deleting it in a later commit still fails. If the file holds real patient data, stop and tell Mark and Blackhat.'
MAX_BYTES=5242880
PINNED_PATH='apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/All_Records.nhax'
PINNED_SHA256='b54a66156634e5336c206d06612f166f83f1ba26afb57de458421141804e7c0a'

if [ -z "${BASE_SHA:-}" ] || [ -z "${HEAD_SHA:-}" ]; then
  printf '::error::ingest-guard: BASE_SHA and HEAD_SHA are required\n' >&2
  exit 1
fi

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  printf '::error::ingest-guard: not a git checkout\n' >&2
  exit 1
fi

if [ "$(git rev-parse --is-shallow-repository)" = "true" ]; then
  printf '::error::ingest-guard: shallow clone\n' >&2
  exit 1
fi

if ! git rev-parse --verify "${BASE_SHA}^{commit}" >/dev/null 2>&1; then
  printf '::error::ingest-guard: BASE_SHA is not a commit\n' >&2
  exit 1
fi
if ! git rev-parse --verify "${HEAD_SHA}^{commit}" >/dev/null 2>&1; then
  printf '::error::ingest-guard: HEAD_SHA is not a commit\n' >&2
  exit 1
fi

if ! MERGE_BASE=$(git merge-base "$BASE_SHA" "$HEAD_SHA"); then
  printf '::error::ingest-guard: no merge base\n' >&2
  exit 1
fi

if [ ! -f "$ALLOWLIST" ]; then
  printf '::error::ingest-guard: allowlist missing\n' >&2
  exit 1
fi

if ! command -v yq >/dev/null 2>&1 || ! command -v jq >/dev/null 2>&1; then
  printf '::error::ingest-guard: yq or jq missing\n' >&2
  exit 1
fi

json=$(mktemp)
allow_src=$(mktemp)
trap 'rm -f "$json" "$allow_src"' EXIT
tr -d '\r' <"$ALLOWLIST" >"$allow_src"
if yq --help 2>&1 | grep -q 'jq wrapper'; then
  if ! yq -c '.' "$allow_src" >"$json"; then
    printf '::error::ingest-guard: allowlist unparseable\n' >&2
    exit 1
  fi
else
  if ! yq -o=json -I=0 '.' "$allow_src" >"$json"; then
    printf '::error::ingest-guard: allowlist unparseable\n' >&2
    exit 1
  fi
fi

if ! jq -e '.entries | type == "array"' "$json" >/dev/null; then
  printf '::error::ingest-guard: allowlist entries must be an array\n' >&2
  exit 1
fi

check_pattern() {
  local path=$1
  local body=$path
  local folder=0
  if [ "${path: -1}" = "/" ]; then
    folder=1
    body=${path%/}
  fi
  if [ -z "$body" ]; then
    printf '::error::ingest-guard: empty allowlist path\n' >&2
    exit 1
  fi
  case "$body" in
    '*' | '*'/* | '**' | '**'/*)
      printf '::error::ingest-guard: allowlist path starts with a wildcard\n' >&2
      exit 1
      ;;
  esac
  local exact=0
  case "$body" in
    *'*'*) ;;
    *)
      if [ "$folder" -eq 0 ]; then
        exact=1
      fi
      ;;
  esac
  if [ "$exact" -eq 1 ]; then
    return 0
  fi
  local IFS=/
  local -a segs=()
  local s
  local fixed=0
  local lastfixed=""
  read -r -a segs <<< "$body"
  for s in "${segs[@]}"; do
    case "$s" in
      *'*'*)
        break
        ;;
    esac
    fixed=$((fixed + 1))
    lastfixed=$s
  done
  if [ "$fixed" -lt 3 ]; then
    printf '::error::ingest-guard: allowlist path needs three fixed folders\n' >&2
    exit 1
  fi
  case "$lastfixed" in
    fixtures | records | licensed | reference) ;;
    *)
      printf '::error::ingest-guard: allowlist folder is not fixtures, records, licensed, or reference\n' >&2
      exit 1
      ;;
  esac
}

entry_count=$(jq '.entries | length' "$json" | tr -d '\r')
declare -a E_PATH=()
declare -a E_EXT=()
declare -a E_MAX=()
i=0
while [ "$i" -lt "$entry_count" ]; do
  entry=$(jq -c ".entries[$i]" "$json")
  path=$(jq -r '.path // empty' <<< "$entry" | tr -d '\r')
  kind=$(jq -r '.kind // empty' <<< "$entry" | tr -d '\r')
  card=$(jq -r '.card // empty' <<< "$entry" | tr -d '\r')
  reason=$(jq -r '.reason // empty' <<< "$entry" | tr -d '\r')
  if [ -z "$path" ] || [ -z "$kind" ] || [ -z "$card" ] || [ -z "$reason" ]; then
    printf '::error::ingest-guard: allowlist entry missing a required field\n' >&2
    exit 1
  fi
  case "$path" in
    /*)
      printf '::error::ingest-guard: allowlist path has a leading slash\n' >&2
      exit 1
      ;;
  esac
  if printf '%s' "$path" | grep -q '[]?[{}]'; then
    printf '::error::ingest-guard: allowlist path has an unsupported glob\n' >&2
    exit 1
  fi
  case "$kind" in
    fixture | reference) ;;
    *)
      printf '::error::ingest-guard: allowlist kind is not fixture or reference\n' >&2
      exit 1
      ;;
  esac
  if ! jq -e '.limits.extensions | type == "array" and length > 0 and all(.[]; type == "string" and length > 0)' <<< "$entry" >/dev/null; then
    printf '::error::ingest-guard: allowlist extensions are missing\n' >&2
    exit 1
  fi
  if ! jq -e --argjson cap "$MAX_BYTES" '.limits.max_bytes | type == "number" and . == floor and . >= 0 and . <= $cap' <<< "$entry" >/dev/null; then
    printf '::error::ingest-guard: allowlist max_bytes is over 5 MiB or not an integer\n' >&2
    exit 1
  fi
  if [ "$kind" = "reference" ]; then
    if ! jq -e '
      ((.standard | type == "string" and length > 0)) and
      ((.edition | type == "string" and length > 0) or (.edition | type == "number")) and
      (
        (.table | type == "string" and length > 0) or
        (.section | type == "string" and length > 0) or
        (
          (.whole_pack | type == "string" and length > 0) and
          ((.version | type == "string" and length > 0) or (.version | type == "number"))
        )
      )
    ' <<< "$entry" >/dev/null; then
      printf '::error::ingest-guard: reference entry is missing its citation\n' >&2
      exit 1
    fi
  fi
  check_pattern "$path"
  E_PATH+=("$path")
  E_EXT+=("$(jq -r '.limits.extensions[] | ascii_downcase' <<< "$entry" | tr -d '\r' | tr '\n' ' ')")
  E_MAX+=("$(jq -r '.limits.max_bytes' <<< "$entry" | tr -d '\r')")
  i=$((i + 1))
done

declare -a HEAD_FILES=()
while IFS= read -r -d '' file; do
  HEAD_FILES+=("$file")
done < <(git ls-tree -r -z --name-only "$HEAD_SHA")

i=0
while [ "$i" -lt "${#E_PATH[@]}" ]; do
  matched=0
  if [ "${#HEAD_FILES[@]}" -gt 0 ]; then
    for file in "${HEAD_FILES[@]}"; do
      if path_matches "${E_PATH[$i]}" "$file"; then
        matched=1
        break
      fi
    done
  fi
  if [ "$matched" -eq 0 ]; then
    printf '::error::ingest-guard: allowlist entry matches no file\n' >&2
    exit 1
  fi
  i=$((i + 1))
done

# Extensions that are blocked at any size (R1, R2, R3, R4, R10).
blocked_type() {
  case "$1" in
    sql | dump | dmp | bak | db | sqlite | sqlite3 | mdb | accdb | ibd | frm | myd) return 0 ;;
    nhax | hl7 | ccd | ccda | ndjson | jsonl) return 0 ;;
    xls | xlsx | xlsm | xlsb | ods | parquet) return 0 ;;
    zip | gz | tgz | tar | 7z | rar | xz | bz2 | zst | lz4) return 0 ;;
    pdf) return 0 ;;
  esac
  return 1
}

# LAST_EXT is the final extension. ALL_EXTS holds every extension after the first dot, so
# a.sql.v2.xml has sql, v2 and xml. OTHER_BLOCKED is 1 when any extension other than the
# final one is a blocked type. a.sql.xml has the extensions sql and xml, so it is 1.
split_ext() {
  local base lower rest e
  local -a parts=()
  local old_ifs=$IFS
  base=${1##*/}
  lower=${base,,}
  LAST_EXT=""
  ALL_EXTS=" "
  OTHER_BLOCKED=0
  # read -a drops the empty field after a trailing dot, so top.sql. would have no
  # extension. Strip those dots first. top.sql. is a sql file.
  while [[ "$lower" == *. ]]; do
    lower=${lower%.}
  done
  if [[ "$lower" == *.* ]]; then
    LAST_EXT=${lower##*.}
    rest=${lower#*.}
    IFS=.
    read -r -a parts <<< "$rest"
    IFS=$old_ifs
    local n=${#parts[@]}
    local i
    for ((i = 0; i < n - 1; i++)); do
      e=${parts[$i]}
      ALL_EXTS="${ALL_EXTS}${e} "
      if blocked_type "$e"; then
        OTHER_BLOCKED=1
      fi
    done
  fi
}

has_ext() {
  [ "$LAST_EXT" = "$1" ] || [[ "$ALL_EXTS" == *" $1 "* ]]
}

# An allowlist entry exempts a file only when its final extension is listed and no other
# extension is a blocked type. x.xml.zip and x.xml.sql end in a blocked type, and a.sql.xml
# carries one before the final xml, so a listed xml exempts none of them.
# The rules below use has_ext, which reads every extension, so such a file is still flagged.
ext_listed() {
  local list=$1
  local e
  if [ "$OTHER_BLOCKED" -eq 1 ]; then
    return 1
  fi
  for e in $list; do
    if [ "$LAST_EXT" = "$e" ]; then
      return 0
    fi
  done
  return 1
}

read_gitattributes() {
  git cat-file -p "$1"
}

blob_sha256() {
  local digest
  digest=$(git cat-file -p "$1" | sha256sum)
  printf '%s' "${digest%% *}"
}

declare -A FIRST=()
declare -A SEEN=()
violations=0

emit() {
  local rule=$1
  local path=$2
  local size=$3
  local sha=$4
  local allow=$5
  local key
  key="${path}"$'\n'"${rule}"
  if [ -n "${SEEN[$key]+x}" ]; then
    return 0
  fi
  SEEN[$key]=1
  violations=$((violations + 1))
  printf '::error file=%s::%s %s %s %s %s\n' "$path" "$rule" "$path" "$size" "$sha" "$allow"
  printf '%s\n' "$FIX"
}

consider() {
  local commit=$1
  local path=$2
  local mode=$3
  local sha=$4
  local size allow matched exempt ceiling
  local e
  case "$mode" in
    100644 | 100755 | 120000) ;;
    *)
      printf '::error::ingest-guard: unsupported mode %s for %s\n' "$mode" "$path" >&2
      exit 1
      ;;
  esac
  if [ -z "${FIRST[$path]+x}" ]; then
    FIRST[$path]=$commit
  fi
  size=$(git cat-file -s "$sha")
  local pinned=0
  if [ "$path" = "$PINNED_PATH" ] && [ "$(blob_sha256 "$sha")" = "$PINNED_SHA256" ]; then
    pinned=1
  fi
  matched=""
  exempt=0
  ceiling=0
  e=0
  split_ext "$path"
  while [ "$e" -lt "${#E_PATH[@]}" ]; do
    if path_matches "${E_PATH[$e]}" "$path"; then
      if [ -z "$matched" ]; then
        matched=${E_PATH[$e]}
      fi
      if ext_listed "${E_EXT[$e]}"; then
        if [ "$size" -le "${E_MAX[$e]}" ]; then
          exempt=1
        elif [ "$pinned" -eq 1 ]; then
          exempt=1
        else
          ceiling=1
        fi
      fi
    fi
    e=$((e + 1))
  done
  if [ "$pinned" -eq 1 ]; then
    exempt=1
    ceiling=0
  fi
  if [ -n "$matched" ]; then
    allow=$matched
  else
    allow=$ALLOWLIST
  fi
  sha_first=${FIRST[$path]}
  if [ "$exempt" -eq 0 ]; then
    if has_ext sql || has_ext dump || has_ext dmp || has_ext bak || has_ext db || has_ext sqlite || has_ext sqlite3 || has_ext mdb || has_ext accdb || has_ext ibd || has_ext frm || has_ext myd; then
      emit R1 "$path" "$size" "$sha_first" "$allow"
    fi
    if has_ext nhax || has_ext hl7 || has_ext ccd || has_ext ccda || has_ext ndjson || has_ext jsonl; then
      emit R2 "$path" "$size" "$sha_first" "$allow"
    fi
    if has_ext xls || has_ext xlsx || has_ext xlsm || has_ext xlsb || has_ext ods || has_ext parquet; then
      emit R3 "$path" "$size" "$sha_first" "$allow"
    fi
    if has_ext zip || has_ext gz || has_ext tgz || has_ext tar || has_ext 7z || has_ext rar || has_ext xz || has_ext bz2 || has_ext zst || has_ext lz4; then
      emit R4 "$path" "$size" "$sha_first" "$allow"
    fi
    if { has_ext csv || has_ext tsv; } && [ "$size" -gt 102400 ]; then
      emit R5 "$path" "$size" "$sha_first" "$allow"
    fi
    if { has_ext xml || has_ext json; } && [ "$size" -gt 1048576 ]; then
      emit R6 "$path" "$size" "$sha_first" "$allow"
    fi
    local name_lower=${path##*/}
    name_lower=${name_lower,,}
    if [[ "$name_lower" == *export* || "$name_lower" == *dump* || "$name_lower" == *backup* || "$name_lower" == *extract* ]]; then
      if has_ext csv || has_ext tsv || has_ext xml || has_ext json || has_ext txt || has_ext xls || has_ext xlsx; then
        emit R7 "$path" "$size" "$sha_first" "$allow"
      fi
    fi
    if has_ext pdf; then
      emit R10 "$path" "$size" "$sha_first" "$allow"
    fi
    if [ "$ceiling" -eq 1 ]; then
      emit ceiling "$path" "$size" "$sha_first" "$allow"
    fi
  fi
  if [ "$pinned" -eq 0 ] && [ "$size" -gt "$MAX_BYTES" ]; then
    emit R8 "$path" "$size" "$sha_first" "$allow"
  fi
  if ! attr_value=$(git check-attr -z --source="$commit" filter -- "$path" | tr '\0' '\n' | sed -n '3p'); then
    printf '::error::ingest-guard: check-attr failed\n' >&2
    exit 1
  fi
  attr_value=${attr_value%$'\r'}
  if [ "$attr_value" = "lfs" ]; then
    emit R9 "$path" "$size" "$sha_first" "$allow"
  fi
  case "$path" in
    .gitattributes | */.gitattributes)
      if read_gitattributes "$sha" | grep -q 'filter=lfs'; then
        emit R9 "$path" "$size" "$sha_first" "$allow"
      fi
      ;;
  esac
}

status_wants_check() {
  local status=$1
  local c
  local check=0
  local i
  for ((i = 0; i < ${#status}; i++)); do
    c=${status:i:1}
    case "$c" in
      A | M | T) check=1 ;;
      D) ;;
      *)
        printf '::error::ingest-guard: unsupported status %s\n' "$status" >&2
        exit 1
        ;;
    esac
  done
  [ "$check" -eq 1 ]
}

handle_record() {
  local commit=$1
  local meta=$2
  local path=$3
  local combined=0
  if [[ "$meta" == ::* ]]; then
    combined=1
    meta=${meta#::}
  elif [[ "$meta" == :* ]]; then
    meta=${meta#:}
  else
    printf '::error::ingest-guard: bad diff record\n' >&2
    exit 1
  fi
  local IFS=$' \t'
  local -a f=()
  read -r -a f <<< "$meta"
  local n=${#f[@]}
  local mode sha status
  if [ "$combined" -eq 1 ]; then
    if [ $((n % 2)) -ne 1 ] || [ "$n" -lt 5 ]; then
      printf '::error::ingest-guard: bad combined diff record\n' >&2
      exit 1
    fi
    local groups=$(((n - 1) / 2))
    local nparents=$((groups - 1))
    mode=${f[$nparents]}
    sha=${f[$((2 * nparents + 1))]}
    status=${f[$((n - 1))]}
  else
    if [ "$n" -ne 5 ]; then
      printf '::error::ingest-guard: bad raw diff record\n' >&2
      exit 1
    fi
    mode=${f[1]}
    sha=${f[3]}
    status=${f[4]}
  fi
  if status_wants_check "$status"; then
    consider "$commit" "$path" "$mode" "$sha"
  fi
}

scan_commit() {
  local commit=$1
  local parents merge
  parents=$(git rev-list --parents -n 1 "$commit")
  # shellcheck disable=SC2086
  set -- $parents
  if [ "$#" -ge 3 ]; then
    merge=1
  else
    merge=0
  fi
  local diff_args=()
  if [ "$merge" -eq 1 ]; then
    diff_args=(-r -c --no-renames -z --no-commit-id "$commit")
  else
    diff_args=(-r --raw --no-renames -z --no-commit-id "$commit")
  fi
  local diff_tmp meta path
  diff_tmp=$(mktemp)
  if ! git diff-tree "${diff_args[@]}" >"$diff_tmp"; then
    rm -f "$diff_tmp"
    printf '::error::ingest-guard: diff-tree failed\n' >&2
    exit 1
  fi
  while IFS= read -r -d '' meta; do
    if ! IFS= read -r -d '' path; then
      rm -f "$diff_tmp"
      printf '::error::ingest-guard: truncated diff record\n' >&2
      exit 1
    fi
    handle_record "$commit" "$meta" "$path"
  done <"$diff_tmp"
  rm -f "$diff_tmp"
}

while IFS= read -r commit; do
  [ -n "$commit" ] || continue
  scan_commit "$commit"
done < <(git rev-list --reverse "${MERGE_BASE}..${HEAD_SHA}")

printf 'ingest-guard: %s violation(s)\n' "$violations"
if [ "$violations" -gt 0 ]; then
  exit 1
fi
