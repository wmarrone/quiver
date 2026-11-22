#!/usr/bin/env bash
# Root turbo must be an exact version. The changes job runs this on every ci-pr.
# A specifier fails when it is missing, "latest", or a range: ^ ~ > < * x X || or a space.
set -euo pipefail
export LC_ALL=C

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(cd "$SCRIPT_DIR/../.." && pwd)
ROOT_PKG="$ROOT/package.json"

failures=0
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

pass() {
  printf 'TURBO_PIN\t%s\tPASS\n' "$1"
}

red() {
  printf 'TURBO_PIN\t%s\tRED\t%s\n' "$1" "$2" >&2
  failures=$((failures + 1))
}

if ! command -v jq >/dev/null 2>&1; then
  printf 'TURBO_PIN\tSETUP\tRED\tjq-missing\n' >&2
  exit 1
fi

is_exact_turbo_version() {
  local spec=$1
  [[ "$spec" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]
}

# At least one of dependencies.turbo and devDependencies.turbo must be set.
# Every one that is set must be an exact version. An absent map is fine.
package_pins_turbo() {
  local file=$1
  local dep dev
  dep=$(jq -r '(.dependencies.turbo // "") | if type == "string" then . else "" end' "$file")
  dev=$(jq -r '(.devDependencies.turbo // "") | if type == "string" then . else "" end' "$file")
  if [ -z "$dep" ] && [ -z "$dev" ]; then
    return 1
  fi
  if [ -n "$dep" ] && ! is_exact_turbo_version "$dep"; then
    return 1
  fi
  if [ -n "$dev" ] && ! is_exact_turbo_version "$dev"; then
    return 1
  fi
  return 0
}

expect_result() {
  local id=$1 file=$2 want=$3
  local got=bad
  if package_pins_turbo "$file"; then
    got=ok
  fi
  if [ "$got" = "$want" ]; then
    pass "$id"
  else
    red "$id" "got ${got}, want ${want}"
  fi
}

write_spec() {
  local dest=$1 field=$2 spec=$3
  jq -n --arg spec "$spec" --arg field "$field" '{($field): {turbo: $spec}}' >"$dest"
}

expect_spec() {
  local id=$1 field=$2 spec=$3 want=$4
  local dest="$work/${id}.json"
  write_spec "$dest" "$field" "$spec"
  expect_result "$id" "$dest" "$want"
}

expect_spec pass-exact devDependencies '2.11.7' ok
expect_spec fail-latest devDependencies 'latest' bad
expect_spec fail-caret devDependencies '^2.11.7' bad
expect_spec fail-tilde devDependencies '~2.11.7' bad
expect_spec fail-gt devDependencies '>=2.11.7' bad
expect_spec fail-lt devDependencies '<3.0.0' bad
expect_spec fail-star devDependencies '*' bad
expect_spec fail-x devDependencies '2.x' bad
expect_spec fail-X devDependencies '2.X' bad
expect_spec fail-or devDependencies '2.11.7 || 2.12.0' bad
expect_spec fail-space devDependencies '2.11.7 ' bad
expect_spec fail-dep-caret dependencies '^2.11.7' bad

printf '{}\n' >"$work/missing.json"
expect_result fail-missing "$work/missing.json" bad

jq -n '{dependencies: {turbo: "2.11.7"}, devDependencies: {turbo: "latest"}}' >"$work/mixed.json"
expect_result fail-mixed "$work/mixed.json" bad

expect_result root "$ROOT_PKG" ok

if [ "$failures" -eq 0 ]; then
  printf 'RESULT\tPASS\tfailures:0\n'
  exit 0
fi
printf 'RESULT\tFAIL\tfailures:%s\n' "$failures"
exit 1
