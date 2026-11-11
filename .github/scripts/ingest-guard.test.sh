#!/usr/bin/env bash
# Ingest-guard fixtures. Each id names the mutation that must turn the case red.
#
# R1-sql              add a.sql
# R1-SQL              add a.SQL
# R1-sql-gz           add a.sql.gz
# R1-nested-dump      add dir/nested/file.dump
# R2-nhax             add a.nhax
# R3-xls              add a.xls
# R4-zip              add a.zip
# R5-csv-over         csv at 100 KiB + 1 byte
# R6-json-over        json at 1 MiB + 1 byte
# R6-xml-over         xml at 1 MiB + 1 byte
# R7-export           add export.csv
# R8-txt-over         txt at 5 MiB + 1 byte
# R8-renamed-sql      .sql renamed to .txt and over 5 MiB
# R10-pdf             add a.pdf
# moved-out           xml moved out of the allowlisted fixtures folder
# bad-ext-inside      .sql inside an xml fixtures folder
# over-ceiling        xml inside the folder over that entry's max_bytes
# fixtures-evil       fixtures-evil/ prefix must not match fixtures/
# add-then-delete     add a.sql then delete it
# merge-add           file added only by a merge commit
# lfs-path            path whose filter attribute is lfs
# lfs-gitattributes   .gitattributes line that sets filter=lfs
# lfs-pointer-later   LFS pointer committed after the attribute line
# symlink-dump        symlink whose path is dump.sql
# path-space          path with a space
# path-newline        path with a newline
# ref-xlsx-missing    reference .xlsx with no entry
# ref-pdf-missing     reference .pdf with no entry
# allow-missing       allowlist file removed
# allow-bad-yaml      allowlist YAML does not parse
# no-merge-base       unrelated histories
# shallow             clone --depth 1
# ac8-missing-field   entry without card
# ac8-bad-kind        kind other than fixture or reference
# ac8-no-standard     reference without standard
# ac8-no-citation     reference without table, section, or whole_pack+version
# ac8-star-start      path starts with **
# ac8-short-glob      fewer than three fixed folders before a wildcard
# ac8-bad-folder      folder entry does not end in fixtures, records, licensed, or reference
# ac8-max-over        max_bytes over 5 MiB
# ac8-bad-glob        path contains ?
# ac8-no-match        entry matches no file in the head tree
# output              annotation carries rule, path, size, sha, allowlist path, fix line, count
# codeowners          * @mark-arrowaud, tooling folders unowned, other listed paths owned by @mark-arrowaud
# Pass: csv-exact, template-tsv, export-ts, noah-xml, census-csv, merge-master,
# delete-only, ref-xlsx, ref-pdf, ref-whole-pack.
set -euo pipefail
export LC_ALL=C

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(cd "$SCRIPT_DIR/../.." && pwd)
GUARD="$ROOT/.github/scripts/ingest-guard.sh"
WF="${QVR108_WORKFLOW:-$ROOT/.github/workflows/ci-pr.yml}"
CODEOWNERS="$ROOT/.github/CODEOWNERS"
FIX='Rewrite the PR branch so no commit contains this file; deleting it in a later commit still fails. If the file holds real patient data, stop and tell Mark and Blackhat.'
CHECKOUT='actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09'

failures=0
declare -a REPOS=()
LAST=""
OUT=""
RC=0

cleanup() {
  local d
  for d in "${REPOS[@]}"; do
    rm -rf "$d"
  done
}
trap cleanup EXIT

work=$(mktemp -d)
REPOS+=("$work")

load_workflow_json() {
  if ! command -v yq >/dev/null 2>&1 || ! command -v jq >/dev/null 2>&1; then
    printf 'WORKFLOW\tW00\tRED\tyq-or-jq-missing\n' >&2
    exit 1
  fi
  if yq --help 2>&1 | grep -q 'jq wrapper'; then
    yq -c '.' "$WF" >"$work/wf.json"
  else
    yq -o=json -I=0 '.' "$WF" >"$work/wf.json"
  fi
}

pass() {
  printf 'GUARD\t%s\tPASS\n' "$1"
}

red() {
  printf 'GUARD\t%s\tRED\t%s\n' "$1" "$2" >&2
  failures=$((failures + 1))
}

new_repo() {
  LAST=$(mktemp -d)
  REPOS+=("$LAST")
  git -C "$LAST" init -q -b main
  git -C "$LAST" config user.email t@example.com
  git -C "$LAST" config user.name t
  git -C "$LAST" config core.autocrlf false
  git -C "$LAST" config commit.gpgsign false
  git -C "$LAST" config core.protectNTFS false
  mkdir -p "$LAST/.github/ingest-guard"
  printf 'entries: []\n' >"$LAST/.github/ingest-guard/allowlist.yml"
  git -C "$LAST" add -A
  git -C "$LAST" commit -qm base
}

root_of() {
  git -C "$1" rev-list --max-parents=0 HEAD
}

tip_of() {
  git -C "$1" rev-parse HEAD
}

cmt() {
  git -C "$1" add -A
  git -C "$1" commit -qm "$2"
}

run_guard() {
  set +e
  OUT=$(cd "$1" && BASE_SHA="$2" HEAD_SHA="$3" bash "$GUARD" 2>&1)
  RC=$?
  set -e
}

want_fail() {
  if [ "$RC" -ne 0 ]; then
    pass "$1"
  else
    red "$1" "expected failure"
  fi
}

want_pass() {
  if [ "$RC" -eq 0 ]; then
    pass "$1"
  else
    red "$1" "expected pass"
    printf '%s\n' "$OUT" >&2
  fi
}

write_bytes() {
  local dest=$1
  local n=$2
  local whole=$((n / 1024))
  local rem=$((n % 1024))
  mkdir -p "$(dirname "$dest")"
  if [ "$whole" -gt 0 ]; then
    dd if=/dev/zero of="$dest" bs=1024 count="$whole" status=none
  else
    : >"$dest"
  fi
  if [ "$rem" -gt 0 ]; then
    dd if=/dev/zero bs=1 count="$rem" status=none >>"$dest"
  fi
}

add_named() {
  local id=$1
  local rel=$2
  new_repo
  mkdir -p "$(dirname "$LAST/$rel")"
  printf 'x\n' >"$LAST/$rel"
  cmt "$LAST" add
  run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
  want_fail "$id"
}

load_workflow_json
for job in gitleaks ingest-guard; do
  name_count=$(jq --arg n "$job" '[.jobs[].name | select(. == $n)] | length' "$work/wf.json")
  if [ "$name_count" -eq 1 ]; then
    pass "shape-${job}-name"
  else
    red "shape-${job}-name" "name count ${name_count}"
  fi
  if jq -e --arg j "$job" '.jobs[$j] | has("if") or has("needs") or has("continue-on-error") | not' "$work/wf.json" >/dev/null; then
    pass "shape-${job}-no-skip"
  else
    red "shape-${job}-no-skip" "if, needs, or continue-on-error"
  fi
  perms=$(jq -c --arg j "$job" '.jobs[$j].permissions' "$work/wf.json")
  if [ "$perms" = '{"contents":"read"}' ]; then
    pass "shape-${job}-permissions"
  else
    red "shape-${job}-permissions" "$perms"
  fi
  if jq -e --arg j "$job" --arg uses "$CHECKOUT" '
    .jobs[$j]["runs-on"] == "ubuntu-24.04" and
    .jobs[$j].steps[0].uses == $uses and
    .jobs[$j].steps[0].with["fetch-depth"] == 0 and
    .jobs[$j].steps[0].with["persist-credentials"] == false
  ' "$work/wf.json" >/dev/null; then
    pass "shape-${job}-checkout"
  else
    red "shape-${job}-checkout" "runner, pin, fetch-depth, or persist-credentials"
  fi
  if jq -r --arg j "$job" '.jobs[$j] | tostring' "$work/wf.json" | grep -q 'secrets\.'; then
    red "shape-${job}-secrets" "secrets reference"
  else
    pass "shape-${job}-secrets"
  fi
done

if [ -f "$ROOT/.gitleaks.toml" ] && ! grep -F 'himsa13/' "$ROOT/.gitleaks.toml" >/dev/null; then
  pass "gitleaks-no-himsa13-exclusion"
else
  red "gitleaks-no-himsa13-exclusion" "himsa13/ is allowlisted or excluded"
fi

if [ ! -f "$GUARD" ]; then
  red "missing-script" "ingest-guard.sh is absent"
  printf 'GUARD\tSUMMARY\tRED\t%s\n' "$failures" >&2
  exit 1
fi

add_named R1-sql a.sql
add_named R1-SQL a.SQL
add_named R1-sql-gz a.sql.gz
add_named R1-nested-dump dir/nested/file.dump
add_named R2-nhax a.nhax
add_named R3-xls a.xls
add_named R4-zip a.zip
add_named R7-export export.csv
add_named R10-pdf a.pdf

new_repo
write_bytes "$LAST/data.csv" 102401
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_fail R5-csv-over

new_repo
write_bytes "$LAST/data.json" 1048577
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_fail R6-json-over

new_repo
write_bytes "$LAST/data.xml" 1048577
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_fail R6-xml-over

new_repo
write_bytes "$LAST/note.txt" 5242881
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_fail R8-txt-over

new_repo
write_bytes "$LAST/file.sql" 5242881
cmt "$LAST" add
git -C "$LAST" mv file.sql file.txt
cmt "$LAST" rename
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_fail R8-renamed-sql

new_repo
mkdir -p "$LAST/apps/api/src/fixtures"
printf '<a/>\n' >"$LAST/apps/api/src/fixtures/ok.xml"
printf '<export/>\n' >"$LAST/apps/api/src/fixtures/noahKbExportMinimal.xml"
cat >"$LAST/.github/ingest-guard/allowlist.yml" <<'EOF'
entries:
  - path: apps/api/src/fixtures/
    kind: fixture
    limits:
      extensions: [xml]
      max_bytes: 65536
    card: QVR-108
    reason: synthetic fixture
EOF
cmt "$LAST" inside
mkdir -p "$LAST/elsewhere"
git -C "$LAST" mv apps/api/src/fixtures/noahKbExportMinimal.xml elsewhere/noahKbExportMinimal.xml
cmt "$LAST" move
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_fail moved-out

new_repo
mkdir -p "$LAST/apps/api/src/fixtures"
printf '<a/>\n' >"$LAST/apps/api/src/fixtures/ok.xml"
printf 'x\n' >"$LAST/apps/api/src/fixtures/file.sql"
cat >"$LAST/.github/ingest-guard/allowlist.yml" <<'EOF'
entries:
  - path: apps/api/src/fixtures/
    kind: fixture
    limits:
      extensions: [xml]
      max_bytes: 65536
    card: QVR-108
    reason: synthetic fixture
EOF
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_fail bad-ext-inside

new_repo
mkdir -p "$LAST/apps/api/src/fixtures"
printf '0123456789ABCDEF\n' >"$LAST/apps/api/src/fixtures/note.xml"
cat >"$LAST/.github/ingest-guard/allowlist.yml" <<'EOF'
entries:
  - path: apps/api/src/fixtures/
    kind: fixture
    limits:
      extensions: [xml]
      max_bytes: 10
    card: QVR-108
    reason: synthetic fixture
EOF
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_fail over-ceiling

new_repo
mkdir -p "$LAST/apps/api/src/fixtures" "$LAST/apps/api/src/fixtures-evil"
printf '<a/>\n' >"$LAST/apps/api/src/fixtures/ok.xml"
printf 'x\n' >"$LAST/apps/api/src/fixtures-evil/file.sql"
cat >"$LAST/.github/ingest-guard/allowlist.yml" <<'EOF'
entries:
  - path: apps/api/src/fixtures/
    kind: fixture
    limits:
      extensions: [xml]
      max_bytes: 65536
    card: QVR-108
    reason: synthetic fixture
EOF
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_fail fixtures-evil

new_repo
printf 'x\n' >"$LAST/file.sql"
cmt "$LAST" add
git -C "$LAST" rm -q file.sql
cmt "$LAST" delete
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_fail add-then-delete

new_repo
base_branch=$(git -C "$LAST" branch --show-current)
git -C "$LAST" checkout -q -b left
printf 'l\n' >"$LAST/l.txt"
cmt "$LAST" left
git -C "$LAST" checkout -q "$base_branch"
git -C "$LAST" checkout -q -b right
printf 'r\n' >"$LAST/r.txt"
cmt "$LAST" right
git -C "$LAST" checkout -q "$base_branch"
git -C "$LAST" merge -q --no-ff left -m mergeleft
git -C "$LAST" merge --no-ff right --no-commit
printf 'x\n' >"$LAST/only-merge.sql"
git -C "$LAST" add only-merge.sql
git -C "$LAST" commit -qm 'evil merge'
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_fail merge-add

new_repo
printf '*.bin filter=lfs diff=lfs merge=lfs -text\n' >"$LAST/.gitattributes"
printf 'x\n' >"$LAST/file.bin"
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_fail lfs-path

new_repo
printf '*.dat filter=lfs diff=lfs merge=lfs -text\n' >"$LAST/.gitattributes"
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_fail lfs-gitattributes

new_repo
printf '*.bin filter=lfs diff=lfs merge=lfs -text\n' >"$LAST/.gitattributes"
cmt "$LAST" attr
attr_commit=$(tip_of "$LAST")
printf 'version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 1\n' >"$LAST/file.bin"
cmt "$LAST" pointer
run_guard "$LAST" "$attr_commit" "$(tip_of "$LAST")"
want_fail lfs-pointer-later

new_repo
blob=$(printf 'target' | git -C "$LAST" hash-object -w --stdin)
git -C "$LAST" update-index --add --cacheinfo "120000,${blob},dump.sql"
git -C "$LAST" commit -qm link
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_fail symlink-dump

new_repo
printf 'x\n' >"$LAST/my file.sql"
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_fail path-space

new_repo
blob=$(printf 'x' | git -C "$LAST" hash-object -w --stdin)
nl_path=$(printf 'bad\nname.sql')
git -C "$LAST" update-index --add --cacheinfo "100644,${blob},${nl_path}"
git -C "$LAST" commit -qm newline
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_fail path-newline

add_named ref-xlsx-missing report.xlsx
add_named ref-pdf-missing report.pdf

new_repo
rm -f "$LAST/.github/ingest-guard/allowlist.yml"
printf 'x\n' >"$LAST/ok.txt"
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_fail allow-missing

new_repo
printf 'entries: [\n' >"$LAST/.github/ingest-guard/allowlist.yml"
printf 'x\n' >"$LAST/ok.txt"
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_fail allow-bad-yaml

new_repo
main_sha=$(tip_of "$LAST")
git -C "$LAST" checkout -q --orphan other
git -C "$LAST" rm -rfq .
printf 'b\n' >"$LAST/b.txt"
mkdir -p "$LAST/.github/ingest-guard"
printf 'entries: []\n' >"$LAST/.github/ingest-guard/allowlist.yml"
cmt "$LAST" other
run_guard "$LAST" "$main_sha" "$(tip_of "$LAST")"
want_fail no-merge-base

new_repo
shallow=$(mktemp -d)
REPOS+=("$shallow")
set +e
git clone -q --depth 1 "file://${LAST}" "$shallow"
clone_rc=$?
set -e
if [ "$clone_rc" -ne 0 ]; then
  red shallow "clone failed"
else
  run_guard "$shallow" "$(tip_of "$shallow")" "$(tip_of "$shallow")"
  want_fail shallow
fi

write_bad_allow() {
  local id=$1
  new_repo
  mkdir -p "$LAST/apps/api/src/fixtures"
  printf '<a/>\n' >"$LAST/apps/api/src/fixtures/ok.xml"
  cat >"$LAST/.github/ingest-guard/allowlist.yml" <<EOF
$2
EOF
  cmt "$LAST" add
  run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
  want_fail "$id"
}

write_bad_allow ac8-missing-field 'entries:
  - path: apps/api/src/fixtures/ok.xml
    kind: fixture
    limits:
      extensions: [xml]
      max_bytes: 100
    reason: missing card'

write_bad_allow ac8-bad-kind 'entries:
  - path: apps/api/src/fixtures/ok.xml
    kind: other
    limits:
      extensions: [xml]
      max_bytes: 100
    card: QVR-108
    reason: bad kind'

write_bad_allow ac8-no-standard 'entries:
  - path: apps/api/src/fixtures/ok.xml
    kind: reference
    edition: "2020"
    table: Example table
    limits:
      extensions: [xml]
      max_bytes: 100
    card: QVR-108
    reason: missing standard'

write_bad_allow ac8-no-citation 'entries:
  - path: apps/api/src/fixtures/ok.xml
    kind: reference
    standard: Example Standard
    edition: "2020"
    limits:
      extensions: [xml]
      max_bytes: 100
    card: QVR-108
    reason: missing citation'

write_bad_allow ac8-star-start 'entries:
  - path: "**/fixtures/*.xml"
    kind: fixture
    limits:
      extensions: [xml]
      max_bytes: 100
    card: QVR-108
    reason: starts with a wildcard'

write_bad_allow ac8-short-glob 'entries:
  - path: a/b/*.xml
    kind: fixture
    limits:
      extensions: [xml]
      max_bytes: 100
    card: QVR-108
    reason: too few fixed folders'

write_bad_allow ac8-bad-folder 'entries:
  - path: apps/api/src/other/
    kind: fixture
    limits:
      extensions: [xml]
      max_bytes: 100
    card: QVR-108
    reason: folder name is not an allowed leaf'

write_bad_allow ac8-max-over 'entries:
  - path: apps/api/src/fixtures/ok.xml
    kind: fixture
    limits:
      extensions: [xml]
      max_bytes: 5242881
    card: QVR-108
    reason: ceiling over 5 MiB'

write_bad_allow ac8-bad-glob 'entries:
  - path: apps/api/src/fixtures/file?.xml
    kind: fixture
    limits:
      extensions: [xml]
      max_bytes: 100
    card: QVR-108
    reason: unsupported glob'

write_bad_allow ac8-no-match 'entries:
  - path: apps/api/src/fixtures/missing.xml
    kind: fixture
    limits:
      extensions: [xml]
      max_bytes: 100
    card: QVR-108
    reason: matches nothing'

new_repo
write_bytes "$LAST/data.csv" 102400
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_pass csv-exact

new_repo
mkdir -p "$LAST/docs/skills/iwms-bulk-import"
git -C "$ROOT" cat-file -p HEAD:docs/skills/iwms-bulk-import/locations.template.tsv >"$LAST/docs/skills/iwms-bulk-import/locations.template.tsv"
git -C "$ROOT" cat-file -p HEAD:docs/skills/iwms-bulk-import/equipment.template.tsv >"$LAST/docs/skills/iwms-bulk-import/equipment.template.tsv"
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_pass template-tsv

new_repo
printf 'export const patients = []\n' >"$LAST/exportPatients.ts"
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_pass export-ts

noah_size=$(git -C "$ROOT" cat-file -s HEAD:apps/api/src/cdr/adapters/suno/__tests__/fixtures/noahKbExportMinimal.xml)
if [ "$noah_size" -gt 65536 ]; then
  printf 'GUARD\tnoah-xml\tRED\tblob %s is over 65536\n' "$noah_size" >&2
  exit 1
fi
new_repo
mkdir -p "$LAST/apps/api/src/cdr/adapters/suno/__tests__/fixtures"
git -C "$ROOT" cat-file -p HEAD:apps/api/src/cdr/adapters/suno/__tests__/fixtures/noahKbExportMinimal.xml >"$LAST/apps/api/src/cdr/adapters/suno/__tests__/fixtures/noahKbExportMinimal.xml"
cat >"$LAST/.github/ingest-guard/allowlist.yml" <<'EOF'
entries:
  - path: apps/api/src/cdr/adapters/suno/__tests__/fixtures/
    kind: fixture
    limits:
      extensions: [xml]
      max_bytes: 65536
    card: QVR-108
    reason: minimal synthetic Noah export whose name trips R7
EOF
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_pass noah-xml

census_size=$(git -C "$ROOT" cat-file -s HEAD:infra/ops/sanitize/census/dhc-zcta-p1.csv)
if [ "$census_size" -gt 368525 ]; then
  printf 'GUARD\tcensus-csv\tRED\tblob %s is over 368525\n' "$census_size" >&2
  exit 1
fi
new_repo
mkdir -p "$LAST/infra/ops/sanitize/census"
git -C "$ROOT" cat-file -p HEAD:infra/ops/sanitize/census/dhc-zcta-p1.csv >"$LAST/infra/ops/sanitize/census/dhc-zcta-p1.csv"
cat >"$LAST/.github/ingest-guard/allowlist.yml" <<'EOF'
entries:
  - path: infra/ops/sanitize/census/dhc-zcta-p1.csv
    kind: reference
    standard: US Census DHC
    edition: "2020"
    table: ZCTA table P1
    limits:
      extensions: [csv]
      max_bytes: 368525
    card: QVR-108
    reason: public census reference data, no patient data
EOF
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_pass census-csv

new_repo
root_sha=$(tip_of "$LAST")
printf 'x\n' >"$LAST/dump.sql"
cmt "$LAST" master-dump
master_sha=$(tip_of "$LAST")
git -C "$LAST" checkout -q -b feature "$root_sha"
printf 'ok\n' >"$LAST/ok.txt"
cmt "$LAST" feature
git -C "$LAST" merge -q --no-ff main -m 'merge master'
run_guard "$LAST" "$master_sha" "$(tip_of "$LAST")"
want_pass merge-master

new_repo
printf 'x\n' >"$LAST/dump.sql"
cmt "$LAST" add
base_sha=$(tip_of "$LAST")
git -C "$LAST" rm -q dump.sql
cmt "$LAST" delete
run_guard "$LAST" "$base_sha" "$(tip_of "$LAST")"
want_pass delete-only

new_repo
printf 'x\n' >"$LAST/report.xlsx"
cat >"$LAST/.github/ingest-guard/allowlist.yml" <<'EOF'
entries:
  - path: report.xlsx
    kind: reference
    standard: Example Standard
    edition: "2020"
    table: Example table
    limits:
      extensions: [xlsx]
      max_bytes: 65536
    card: QVR-108
    reason: public reference data, no patient data
EOF
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_pass ref-xlsx

new_repo
printf 'x\n' >"$LAST/report.pdf"
cat >"$LAST/.github/ingest-guard/allowlist.yml" <<'EOF'
entries:
  - path: report.pdf
    kind: reference
    standard: Example Standard
    edition: "2020"
    section: Example section
    limits:
      extensions: [pdf]
      max_bytes: 65536
    card: QVR-108
    reason: public reference data, no patient data
EOF
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_pass ref-pdf

new_repo
printf 'x\n' >"$LAST/pack.pdf"
cat >"$LAST/.github/ingest-guard/allowlist.yml" <<'EOF'
entries:
  - path: pack.pdf
    kind: reference
    standard: Example Standard
    edition: "2020"
    whole_pack: Example pack
    version: "1"
    limits:
      extensions: [pdf]
      max_bytes: 65536
    card: QVR-108
    reason: public reference data, no patient data
EOF
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
want_pass ref-whole-pack

new_repo
mkdir -p "$LAST/apps/api/src/fixtures"
printf '<a/>\n' >"$LAST/apps/api/src/fixtures/ok.xml"
printf 'x\n' >"$LAST/apps/api/src/fixtures/file.sql"
cat >"$LAST/.github/ingest-guard/allowlist.yml" <<'EOF'
entries:
  - path: apps/api/src/fixtures/
    kind: fixture
    limits:
      extensions: [xml]
      max_bytes: 65536
    card: QVR-108
    reason: synthetic fixture
EOF
cmt "$LAST" add
file_sha=$(git -C "$LAST" rev-parse HEAD:apps/api/src/fixtures/file.sql)
file_size=$(git -C "$LAST" cat-file -s "$file_sha")
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
if [ "$RC" -eq 0 ]; then
  red output "expected failure"
else
  ok=1
  printf '%s\n' "$OUT" | grep -F '::error file=apps/api/src/fixtures/file.sql::' >/dev/null || ok=0
  printf '%s\n' "$OUT" | grep -F "R1 apps/api/src/fixtures/file.sql ${file_size} $(tip_of "$LAST") apps/api/src/fixtures/" >/dev/null || ok=0
  printf '%s\n' "$OUT" | grep -F "$FIX" >/dev/null || ok=0
  printf '%s\n' "$OUT" | grep -E '^ingest-guard: [0-9]+ violation\(s\)$' >/dev/null || ok=0
  if [ "$ok" -eq 1 ]; then
    pass output
  else
    red output "annotation missing rule, path, size, sha, allowlist path, fix line, or count"
    printf '%s\n' "$OUT" >&2
  fi
fi

if grep -n 'git show' "$GUARD" >/dev/null; then
  red no-blob-read "script contains git show"
else
  pass no-blob-read
fi
pcount=$(grep -c 'git cat-file -p' "$GUARD" || true)
if [ "$pcount" -eq 1 ]; then
  pass one-attributes-read
else
  red one-attributes-read "git cat-file -p count ${pcount}"
fi

FOLDER=0
PN=0
FN=0
declare -a PSEGS=()
declare -a FSEGS=()
match_from() {
  local pi=$1
  local fi=$2
  if [ "$pi" -ge "$PN" ]; then
    if [ "$FOLDER" -eq 1 ]; then
      [ "$fi" -lt "$FN" ]
      return
    fi
    [ "$fi" -eq "$FN" ]
    return
  fi
  local seg="${PSEGS[$pi]}"
  if [ "$seg" = "**" ]; then
    if match_from $((pi + 1)) "$fi"; then
      return 0
    fi
    local k
    for ((k = fi; k < FN; k++)); do
      if match_from $((pi + 1)) $((k + 1)); then
        return 0
      fi
    done
    return 1
  fi
  if [ "$fi" -ge "$FN" ]; then
    return 1
  fi
  if [[ "${FSEGS[$fi]}" == $seg ]]; then
    match_from $((pi + 1)) $((fi + 1))
    return
  fi
  return 1
}
co_match() {
  local pattern=$1
  local file=$2
  if [ "$pattern" = "*" ]; then
    return 0
  fi
  local body=$pattern
  FOLDER=0
  if [ "${pattern:0:1}" = "/" ]; then
    body=${pattern#/}
  fi
  if [ "${body: -1}" = "/" ]; then
    FOLDER=1
    body=${body%/}
  fi
  local IFS=/
  PSEGS=()
  FSEGS=()
  read -r -a PSEGS <<< "$body"
  read -r -a FSEGS <<< "$file"
  PN=${#PSEGS[@]}
  FN=${#FSEGS[@]}
  IFS=$' \t\n'
  match_from 0 0
}

declare -a CO_PAT=()
declare -a CO_OWN=()
catchall=0
while IFS= read -r line || [ -n "$line" ]; do
  line=${line%$'\r'}
  case "$line" in
    '' | \#*) continue ;;
  esac
  case "$line" in
    *' '*)
      pattern=${line%% *}
      owners=${line#* }
      owners=${owners%%$'\r'}
      ;;
    *)
      pattern=$line
      owners=''
      ;;
  esac
  if [ "$pattern" = "/*" ] || [ "$pattern" = "**" ]; then
    catchall=1
  fi
  if [ "$pattern" = "*" ] && [ "$owners" = "@mark-arrowaud" ]; then
    star_owner=1
  fi
  CO_PAT+=("$pattern")
  CO_OWN+=("$owners")
done <"$CODEOWNERS"

listed=(
  "infra/envs/prod/README.md|/infra/"
  "docs/dev/engineering-standards.md|/docs/"
  "apps/api/scripts/checkAssistantCoverage.ts|apps/api/scripts/checkAssistantCoverage.ts"
  "apps/api/scripts/assistantCoverageFiles.ts|apps/api/scripts/assistantCoverageFiles.ts"
  "packages/eslint-config/index.js|packages/eslint-config/"
  "eslint.config.mjs|/eslint.config.mjs"
  "turbo.json|/turbo.json"
  "pnpm-workspace.yaml|/pnpm-workspace.yaml"
  "packages/definitions/package.json|/packages/definitions/"
  "apps/api/vitest.config.ts|**/vitest.config.ts"
  "apps/api/vitest.integration.config.ts|**/vitest.integration.config.ts"
  ".gitleaks.toml|/.gitleaks.toml"
  "apps/api/src/migrations/001_init.sql|apps/api/src/migrations/"
  "apps/api/src/middleware/auth.ts|apps/api/src/middleware/"
  "package.json|/package.json"
  "pnpm-lock.yaml|/pnpm-lock.yaml"
  "apps/api/src/app.ts|*"
)
exempt=(
  ".github/workflows/ci-pr.yml|/.github/"
  ".cursor/plans/x.md|/.cursor/"
  ".vscode/settings.json|/.vscode/"
  ".claude/skills/x.md|/.claude/"
  "planning/context/system-architecture.md|/planning/"
  "tasks/sample-task.md|/tasks/"
)
owner_bad=0
for item in "${listed[@]}"; do
  file=${item%%|*}
  owner=""
  i=0
  while [ "$i" -lt "${#CO_PAT[@]}" ]; do
    if co_match "${CO_PAT[$i]}" "$file"; then
      owner=${CO_OWN[$i]}
    fi
    i=$((i + 1))
  done
  if [ "$owner" != "@mark-arrowaud" ]; then
    owner_bad=1
    printf 'GUARD\tcodeowners\tRED\t%s owner [%s]\n' "$file" "$owner" >&2
  fi
done
for item in "${exempt[@]}"; do
  file=${item%%|*}
  owner=""
  i=0
  while [ "$i" -lt "${#CO_PAT[@]}" ]; do
    if co_match "${CO_PAT[$i]}" "$file"; then
      owner=${CO_OWN[$i]}
    fi
    i=$((i + 1))
  done
  if [ -n "$owner" ]; then
    owner_bad=1
    printf 'GUARD\tcodeowners\tRED\t%s should have no owner [%s]\n' "$file" "$owner" >&2
  fi
done
if [ "${star_owner:-0}" -eq 1 ] && [ "$catchall" -eq 0 ] && [ "$owner_bad" -eq 0 ]; then
  pass codeowners
else
  red codeowners "catch-all owner or exempt path"
fi

if [ "$failures" -eq 0 ]; then
  printf 'GUARD\tSUMMARY\tPASS\n'
  exit 0
fi
printf 'GUARD\tSUMMARY\tRED\t%s\n' "$failures" >&2
exit 1
