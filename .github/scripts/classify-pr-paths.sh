#!/usr/bin/env bash
# Pure classifier. Stdin is NUL-delimited `git diff --raw -z` records.
# Stdout is the single word true or false. Paths are written only on stderr,
# encoded, one physical line per record. The workflow calls this with bash.
set -euo pipefail
export LC_ALL=C

# .cursor/plans/ and docs/research/ are allowlisted only while nothing in
# apps, packages, scripts, tests, or workflows reads them. A change which
# starts reading either tree shrinks this allowlist in that same change.
# Secret scanning runs on these pull requests and does not read plan_only.
re_plans='^\.cursor/plans/.+\.md$'
re_research='^docs/research/.+\.md$'

# Percent first, then every control byte, then backtick. One pass, so the
# escapes this function writes are not encoded again.
ENCODED=''
encode_path() {
  local s=$1 b hex chunk
  ENCODED=''
  while IFS= read -r b; do
    case "$b" in
      ''|*[!0-9]*) continue ;;
    esac
    if [ "$b" -eq 37 ]; then
      ENCODED="${ENCODED}%25"
    elif [ "$b" -lt 32 ] || [ "$b" -eq 127 ]; then
      printf -v hex '%02X' "$b"
      ENCODED="${ENCODED}%${hex}"
    elif [ "$b" -eq 96 ]; then
      ENCODED="${ENCODED}%60"
    else
      printf -v chunk '\\%03o' "$b"
      ENCODED="${ENCODED}$(printf '%b' "$chunk")"
    fi
  done < <(printf '%s' "$s" | od -An -tu1 | tr -s '[:space:]' '\n')
}

emit() {
  encode_path "$2"
  printf '%s\t%s\t%s\n' "$1" "$ENCODED" "$3" >&2
}

# Empty, ".", and ".." components, including a leading slash, are not
# allowlisted. A ".." inside one file name is a different case.
rejected_component() {
  local rest=$1 comp
  while true; do
    case "$rest" in
      */*)
        comp=${rest%%/*}
        rest=${rest#*/}
        ;;
      *)
        comp=$rest
        rest=''
        ;;
    esac
    [ -z "$comp" ] && return 0
    [ "$comp" = '.' ] && return 0
    [ "$comp" = '..' ] && return 0
    [ -z "$rest" ] && return 1
  done
}

meta_re='^:([0-7]{6}) ([0-7]{6}) ([0-9a-f]{4,64}) ([0-9a-f]{4,64}) ([A-Z][0-9]*)$'
saw=0
allow_count=0

classify_record() {
  local meta=$1 path=$2 old_mode new_mode status
  if [[ ! "$meta" =~ $meta_re ]]; then
    printf 'malformed\n' >&2
    exit 1
  fi
  old_mode=${BASH_REMATCH[1]}
  new_mode=${BASH_REMATCH[2]}
  status=${BASH_REMATCH[5]}
  # A, M, D, and T are one path. R and C (any score) are a drifted invocation.
  case "$status" in
    A|M|D|T) ;;
    *)
      printf 'malformed\n' >&2
      exit 1
      ;;
  esac
  saw=$((saw + 1))
  # Only 000000, 100644, and 100755 are allowlisted. 040000, 120000,
  # 160000, and any other mode are not. A type change is not either.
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
  if rejected_component "$path"; then
    emit deny "$path" component
    return
  fi
  # A newline inside a path is a well-formed record and is not allowlisted.
  # Bash's regex can match across a line feed, so this check is explicit.
  case "$path" in
    *$'\n'*)
      emit deny "$path" not-allowlisted
      return
      ;;
  esac
  if [[ "$path" =~ $re_plans || "$path" =~ $re_research ]]; then
    emit allow "$path" allowlisted
    allow_count=$((allow_count + 1))
    return
  fi
  emit deny "$path" not-allowlisted
}

while true; do
  meta=''
  if ! IFS= read -r -d '' meta; then
    if [ -n "$meta" ]; then
      printf 'malformed\n' >&2
      exit 1
    fi
    break
  fi
  path=''
  if ! IFS= read -r -d '' path; then
    printf 'malformed\n' >&2
    exit 1
  fi
  classify_record "$meta" "$path"
done

# Every record must be allowlisted. allow_count == saw is that rule.
# allow_count > 0 would be "any", which lets one plan path hide a code path.
if [ "$saw" -gt 0 ] && [ "$allow_count" -eq "$saw" ]; then
  printf 'true\n'
else
  printf 'false\n'
fi
exit 0
