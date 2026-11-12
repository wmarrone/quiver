#!/usr/bin/env bash
# Ingest-guard fixtures. Each id names the mutation that must turn the case red.
#
# R1-sql              add a.sql
# trail-dot-sql       top.sql. is still a sql file
# trail-dot-fixtures  fixtures/a.sql. is still a sql file
# trail-dot-zip       x.zip. is still a zip file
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
# dbl-ext-xml-zip     patients.xml.zip inside the allowlisted xml fixtures folder
# dbl-ext-xml-sql     clinic.xml.sql inside the allowlisted xml fixtures folder
# dbl-ext-xml-sql-upper clinic.XML.SQL inside the allowlisted xml fixtures folder
# dbl-ext-plain-sql   notes.sql inside the allowlisted xml fixtures folder
# dbl-ext-sql-xml     a.sql.xml inside the allowlisted xml fixtures folder
# dbl-ext-zip-xml     a.zip.xml inside the allowlisted xml fixtures folder
# dbl-ext-dump-xml    b.dump.xml inside the allowlisted xml fixtures folder
# dbl-ext-xml-sql-x   x.xml.sql inside the allowlisted xml fixtures folder
# dbl-ext-sql-txt     x.sql.txt inside the allowlisted xml fixtures folder
# dbl-ext-txt-sql     x.txt.sql inside the allowlisted xml fixtures folder
# dbl-ext-sql-xml-deep a.sql.v2.xml inside the allowlisted xml fixtures folder
# dbl-ext-last-only-mutant-sql-xml  skipping the other-extensions check passes a.sql.xml
# dbl-ext-has-ext-last-only  has_ext that reads only the last extension passes a.zip.xml
# modified-over-cap   existing file modified (not added) to 5 MiB + 1 byte
# modified-drop-m-mutant  dropping M from status_wants_check reports no R8 for that grown file
# codeowners-unowned-exact  no-owner CODEOWNERS lines are exactly codeowners-unowned.txt
# codeowners-unowned-extra  /apps/web/, /scripts/, /AGENTS.md, and apps/api/src/services/auth/ are not in that set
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
# pin-match           pinned All_Records.nhax path with matching SHA-256 passes
# pin-bad-digest      pinned All_Records.nhax path with different digest fails ceiling, R2, and R8
# pin-other-path      another path with the pinned SHA-256 fails
# output              annotation carries rule, path, size, sha, allowlist path, fix line, count
# codeowners          codeowners-cases.tsv paths have the owner it names, run through path-match.lib.sh
# path-match-cases    path-match-cases.tsv rows all agree with path-match.lib.sh, the matcher the guard uses
# gl-scan-*           the gitleaks job's PR scan step: present, --redact, --remerge-diff, --config, env range
# gl-dir-*            the gitleaks job's himsa13 `gitleaks dir` step: present, is a dir scan, --redact, --config
# gl-sha-*            the gitleaks install step: sha256sum -c present, checked before extract and install, pin set
#                     Each gl-*-<change> case applies that change to a copy of the workflow and must be caught.
# Pass: dbl-ext-plain-allowed, modified-at-cap, csv-exact, template-tsv, export-ts, noah-xml, census-csv, merge-master,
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

# A trailing dot never reaches the work tree on Windows, so the path is written
# straight into the index. top.sql. must still trip the same rule as top.sql.
add_trailing_dot() {
  local id=$1
  local rel=$2
  local blob
  new_repo
  blob=$(printf 'x\n' | git -C "$LAST" hash-object -w --stdin)
  git -C "$LAST" update-index --add --cacheinfo "100644,${blob},${rel}"
  git -C "$LAST" commit -qm add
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

# QVR-108 R2 item 2. The gitleaks job's own steps. Each check must pass on the real
# workflow and must catch a mutant that removes or changes the step. The mutants are made
# with jq on a copy of the workflow, so nothing here edits ci-pr.yml.
GL_SCAN='gitleaks git --config .gitleaks.toml --redact --log-opts "--remerge-diff $BASE_SHA..$HEAD_SHA"'
GL_DIR='gitleaks dir apps/api/src/cdr/adapters/suno/__tests__/himsa13 --config .gitleaks.toml --redact'
GL_SHA='echo "${sha256}  ${archive}" | sha256sum -c -'
GL_BASE='${{ github.event.pull_request.base.sha }}'
GL_HEAD='${{ github.event.pull_request.head.sha }}'

gl_scan_ok() {
  jq -e --arg c "$GL_SCAN" --arg b "$GL_BASE" --arg h "$GL_HEAD" '
    [.jobs.gitleaks.steps[] | select(.run == $c and .env.BASE_SHA == $b and .env.HEAD_SHA == $h)] | length == 1
  ' "$1" >/dev/null
}

gl_dir_ok() {
  jq -e --arg c "$GL_DIR" '[.jobs.gitleaks.steps[] | select(.run == $c)] | length == 1' "$1" >/dev/null
}

gl_sha_ok() {
  jq -e --arg sha "$GL_SHA" '
    [.jobs.gitleaks.steps[] | select(.name == "Install gitleaks") | .run | split("\n")] as $m
    | ($m | length) == 1 and ($m[0] as $l
      | ($l | index("set -euo pipefail")) != null
      and (($l | indices($sha)) | length) == 1
      and (($l | map(test("^sha256=[0-9a-f]{64}$")) | index(true)) != null)
      and (($l | map(startswith("curl ")) | index(true)) != null)
      and (($l | map(startswith("tar ")) | index(true)) != null)
      and (($l | map(startswith("sudo install ")) | index(true)) != null)
      and ($l | index($sha)) > ($l | map(startswith("curl ")) | index(true))
      and ($l | index($sha)) < ($l | map(startswith("tar ")) | index(true))
      and ($l | index($sha)) < ($l | map(startswith("sudo install ")) | index(true)))
  ' "$1" >/dev/null
}

gl_expect_ok() {
  if "$2" "$work/wf.json"; then
    pass "$1"
  else
    red "$1" "the real workflow does not satisfy $2"
  fi
}

GL_DEFS='def scan: .jobs.gitleaks.steps[] | select(.name == "Scan pull request commits");
def dirscan: .jobs.gitleaks.steps[] | select(.name == "Scan himsa13 tree");
def install: .jobs.gitleaks.steps[] | select(.name == "Install gitleaks");'

# gl_expect_caught ID CHECK JQ_PROGRAM: the mutant must make CHECK fail.
gl_expect_caught() {
  local id=$1
  local check=$2
  local prog=$3
  if ! jq -c "$GL_DEFS $prog" "$work/wf.json" >"$work/mutant.json" || [ ! -s "$work/mutant.json" ]; then
    red "$id" "mutation did not apply"
    return
  fi
  if cmp -s "$work/wf.json" "$work/mutant.json"; then
    red "$id" "mutation changed nothing"
    return
  fi
  if "$check" "$work/mutant.json"; then
    red "$id" "$check still passes with the step removed or changed"
  else
    pass "$id"
  fi
}

gl_expect_ok gl-scan-step gl_scan_ok
gl_expect_caught gl-scan-step-removed gl_scan_ok 'del(scan)'
gl_expect_caught gl-scan-redact-removed gl_scan_ok '(scan | .run) |= sub(" --redact"; "")'
gl_expect_caught gl-scan-merge-diff-removed gl_scan_ok '(scan | .run) |= sub("--remerge-diff "; "")'
gl_expect_caught gl-scan-config-removed gl_scan_ok '(scan | .run) |= sub(" --config .gitleaks.toml"; "")'
gl_expect_caught gl-scan-range-removed gl_scan_ok '(scan | .env) |= del(.HEAD_SHA)'

gl_expect_ok gl-dir-step gl_dir_ok
gl_expect_caught gl-dir-step-removed gl_dir_ok 'del(dirscan)'
gl_expect_caught gl-dir-scan-changed gl_dir_ok '(dirscan | .run) |= sub("gitleaks dir"; "gitleaks git")'
gl_expect_caught gl-dir-redact-removed gl_dir_ok '(dirscan | .run) |= sub(" --redact"; "")'
gl_expect_caught gl-dir-config-removed gl_dir_ok '(dirscan | .run) |= sub(" --config .gitleaks.toml"; "")'

gl_expect_ok gl-sha-step gl_sha_ok
gl_expect_caught gl-sha-step-removed gl_sha_ok 'del(install)'
gl_expect_caught gl-sha-check-removed gl_sha_ok '(install | .run) |= (split("\n") | map(select(contains("sha256sum -c") | not)) | join("\n"))'
gl_expect_caught gl-sha-check-changed gl_sha_ok '(install | .run) |= sub("sha256sum -c -"; "sha256sum -")'
gl_expect_caught gl-sha-pin-removed gl_sha_ok '(install | .run) |= sub("sha256=[0-9a-f]{64}"; "sha256=")'
gl_expect_caught gl-sha-after-extract gl_sha_ok '(install | .run) |= (split("\n") | (map(contains("sha256sum -c")) | index(true)) as $i | .[$i] as $x | del(.[$i]) | . + [$x] | join("\n"))'

if [ ! -f "$GUARD" ]; then
  red "missing-script" "ingest-guard.sh is absent"
  printf 'GUARD\tSUMMARY\tRED\t%s\n' "$failures" >&2
  exit 1
fi

add_named R1-sql a.sql
add_trailing_dot trail-dot-sql top.sql.
add_trailing_dot trail-dot-fixtures fixtures/a.sql.
add_trailing_dot trail-dot-zip x.zip.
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

# QVR-108 R2 item 1. Inside the allowlisted Suno fixtures folder (xml only), a file is
# exempt only when its final extension is listed. x.xml.zip is a zip and x.xml.sql is a
# sql dump, so both must still trip R4 and R1.
dbl_ext_case() {
  local id=$1
  local rel=$2
  local expect=$3
  new_repo
  mkdir -p "$LAST/apps/api/src/cdr/adapters/suno/__tests__/fixtures"
  printf '<a/>\n' >"$LAST/apps/api/src/cdr/adapters/suno/__tests__/fixtures/ok.xml"
  printf 'x\n' >"$LAST/$rel"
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
  if [ "$expect" = fail ]; then
    want_fail "$id"
  else
    want_pass "$id"
  fi
}
SUNO_FIX=apps/api/src/cdr/adapters/suno/__tests__/fixtures
dbl_ext_case dbl-ext-xml-zip "$SUNO_FIX/patients.xml.zip" fail
dbl_ext_case dbl-ext-xml-sql "$SUNO_FIX/clinic.xml.sql" fail
dbl_ext_case dbl-ext-xml-sql-upper "$SUNO_FIX/clinic.XML.SQL" fail
dbl_ext_case dbl-ext-plain-sql "$SUNO_FIX/notes.sql" fail
dbl_ext_case dbl-ext-plain-allowed "$SUNO_FIX/noahKbExportMinimal.xml" pass
dbl_ext_case dbl-ext-sql-xml "$SUNO_FIX/a.sql.xml" fail
dbl_ext_case dbl-ext-zip-xml "$SUNO_FIX/a.zip.xml" fail
dbl_ext_case dbl-ext-dump-xml "$SUNO_FIX/b.dump.xml" fail
dbl_ext_case dbl-ext-xml-sql-x "$SUNO_FIX/x.xml.sql" fail
dbl_ext_case dbl-ext-sql-txt "$SUNO_FIX/x.sql.txt" fail
dbl_ext_case dbl-ext-txt-sql "$SUNO_FIX/x.txt.sql" fail
dbl_ext_case dbl-ext-sql-xml-deep "$SUNO_FIX/a.sql.v2.xml" fail

# The a.sql.xml case must go red if the guard looks only at the last extension. Build a
# copy of the guard that skips the other-extensions check and require it to pass the file.
mutant_dir=$(mktemp -d)
REPOS+=("$mutant_dir")
cp "$SCRIPT_DIR/path-match.lib.sh" "$mutant_dir/"
sed 's/if \[ "\$OTHER_BLOCKED" -eq 1 \]; then/if false; then/' "$GUARD" >"$mutant_dir/ingest-guard.sh"
if cmp -s "$GUARD" "$mutant_dir/ingest-guard.sh"; then
  red dbl-ext-last-only-mutant "mutation of the guard changed nothing"
else
  real_guard=$GUARD
  GUARD="$mutant_dir/ingest-guard.sh"
  dbl_ext_case dbl-ext-last-only-mutant-sql-xml "$SUNO_FIX/a.sql.xml" pass
  GUARD=$real_guard
fi

# has_ext that compares only the final extension must let a.zip.xml and x.sql.txt through.
# The real cases above expect failure, so that mutant dies.
has_ext_dir=$(mktemp -d)
REPOS+=("$has_ext_dir")
cp "$SCRIPT_DIR/path-match.lib.sh" "$has_ext_dir/"
sed 's/\[ "\$LAST_EXT" = "\$1" \] || \[\[ "\$ALL_EXTS" == \*" \$1 "\* \]\]/[ "$LAST_EXT" = "$1" ]/' "$GUARD" >"$has_ext_dir/ingest-guard.sh"
if cmp -s "$GUARD" "$has_ext_dir/ingest-guard.sh"; then
  red dbl-ext-has-ext-last-only "mutation of has_ext changed nothing"
else
  real_guard=$GUARD
  GUARD="$has_ext_dir/ingest-guard.sh"
  dbl_ext_case dbl-ext-has-ext-last-only "$SUNO_FIX/a.zip.xml" pass
  dbl_ext_case dbl-ext-has-ext-last-only-sql-txt "$SUNO_FIX/x.sql.txt" pass
  GUARD=$real_guard
fi

# QVR-108 R2 round 3. An existing file that is modified, not added, and grows past 5 MiB.
new_repo
write_bytes "$LAST/data/blob.txt" 1024
cmt "$LAST" add-small
mod_base=$(tip_of "$LAST")
write_bytes "$LAST/data/blob.txt" 5242881
cmt "$LAST" grow
run_guard "$LAST" "$mod_base" "$(tip_of "$LAST")"
if [ "$RC" -ne 0 ] && printf '%s\n' "$OUT" | grep -q 'R8 data/blob.txt 5242881'; then
  pass modified-over-cap
else
  red modified-over-cap "a modified file past 5 MiB did not report R8"
fi

# Dropping M from status_wants_check exits on the status instead of reporting R8.
# The case above requires R8, so that mutant dies.
m_dir=$(mktemp -d)
REPOS+=("$m_dir")
cp "$SCRIPT_DIR/path-match.lib.sh" "$m_dir/"
sed 's/A | M | T/A | T/' "$GUARD" >"$m_dir/ingest-guard.sh"
if cmp -s "$GUARD" "$m_dir/ingest-guard.sh"; then
  red modified-drop-m-mutant "mutation of status_wants_check changed nothing"
else
  real_guard=$GUARD
  GUARD="$m_dir/ingest-guard.sh"
  new_repo
  write_bytes "$LAST/data/blob.txt" 1024
  cmt "$LAST" add-small
  mod_base=$(tip_of "$LAST")
  write_bytes "$LAST/data/blob.txt" 5242881
  cmt "$LAST" grow
  run_guard "$LAST" "$mod_base" "$(tip_of "$LAST")"
  if printf '%s\n' "$OUT" | grep -q 'R8 data/blob.txt'; then
    red modified-drop-m-mutant "dropping M still reported R8"
  else
    pass modified-drop-m-mutant
  fi
  GUARD=$real_guard
fi

new_repo
write_bytes "$LAST/data/blob.txt" 1024
cmt "$LAST" add-small
mod_base=$(tip_of "$LAST")
write_bytes "$LAST/data/blob.txt" 5242880
cmt "$LAST" grow-to-cap
run_guard "$LAST" "$mod_base" "$(tip_of "$LAST")"
want_pass modified-at-cap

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

PIN_REL='apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/All_Records.nhax'
PIN_ALLOW='entries:
  - path: apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/
    kind: reference
    standard: HIMSA
    edition: "1.3"
    whole_pack: HIMSA 1.3 sample pack
    version: "1.3"
    limits:
      extensions: [bin, doc, docx, nha, nhax, txt, xml]
      max_bytes: 4120632
    card: QVR-88
    reason: licensed HIMSA 1.3 sample pack, unmodified, no PHI'

if [ -f "$ROOT/$PIN_REL" ]; then
  new_repo
  mkdir -p "$(dirname "$LAST/$PIN_REL")"
  cp "$ROOT/$PIN_REL" "$LAST/$PIN_REL"
  printf '%s\n' "$PIN_ALLOW" >"$LAST/.github/ingest-guard/allowlist.yml"
  cmt "$LAST" add
  run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
  want_pass pin-match

  new_repo
  mkdir -p "$(dirname "$LAST/elsewhere/All_Records.nhax")"
  cp "$ROOT/$PIN_REL" "$LAST/elsewhere/All_Records.nhax"
  cmt "$LAST" add
  run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
  want_fail pin-other-path
else
  new_repo
  mkdir -p "$(dirname "$LAST/$PIN_REL")"
  write_bytes "$LAST/$PIN_REL" 5242881
  fake_digest=$(sha256sum "$LAST/$PIN_REL" | awk '{print $1}')
  guard_copy="$work/guard-pin-test.sh"
  sed "s/^PINNED_SHA256=.*/PINNED_SHA256='${fake_digest}'/" "$GUARD" >"$guard_copy"
  printf '%s\n' "$PIN_ALLOW" >"$LAST/.github/ingest-guard/allowlist.yml"
  cmt "$LAST" add
  set +e
  OUT=$(cd "$LAST" && BASE_SHA="$(root_of "$LAST")" HEAD_SHA="$(tip_of "$LAST")" bash "$guard_copy" 2>&1)
  RC=$?
  set -e
  want_pass pin-match

  new_repo
  mkdir -p "$(dirname "$LAST/elsewhere/All_Records.nhax")"
  write_bytes "$LAST/elsewhere/All_Records.nhax" 5242881
  cmt "$LAST" add
  set +e
  OUT=$(cd "$LAST" && BASE_SHA="$(root_of "$LAST")" HEAD_SHA="$(tip_of "$LAST")" bash "$guard_copy" 2>&1)
  RC=$?
  set -e
  want_fail pin-other-path
fi

new_repo
mkdir -p "$(dirname "$LAST/$PIN_REL")"
write_bytes "$LAST/$PIN_REL" 5242881
printf '%s\n' "$PIN_ALLOW" >"$LAST/.github/ingest-guard/allowlist.yml"
cmt "$LAST" add
run_guard "$LAST" "$(root_of "$LAST")" "$(tip_of "$LAST")"
if [ "$RC" -eq 0 ]; then
  red pin-bad-digest "expected failure"
else
  pin_ok=1
  printf '%s\n' "$OUT" | grep -F "ceiling ${PIN_REL} " >/dev/null || pin_ok=0
  printf '%s\n' "$OUT" | grep -F "R2 ${PIN_REL} " >/dev/null || pin_ok=0
  printf '%s\n' "$OUT" | grep -F "R8 ${PIN_REL} " >/dev/null || pin_ok=0
  if [ "$pin_ok" -eq 1 ]; then
    pass pin-bad-digest
  else
    red pin-bad-digest "expected ceiling, R2, and R8 violations"
    printf '%s\n' "$OUT" >&2
  fi
fi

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
if [ "$pcount" -eq 2 ] && grep -F 'read_gitattributes()' "$GUARD" >/dev/null && grep -F 'blob_sha256()' "$GUARD" >/dev/null; then
  pass attributes-and-pin-reads
else
  red attributes-and-pin-reads "git cat-file -p count ${pcount}"
fi

# One matcher. The guard and this test source the same file, and the TypeScript test in
# packages/definitions runs the same two case tables through its own port of it.
# shellcheck source=path-match.lib.sh
. "$SCRIPT_DIR/path-match.lib.sh"

glob_bad=0
glob_rows=0
while IFS=$'\t' read -r pattern file expect || [ -n "${pattern:-}" ]; do
  pattern=${pattern%$'\r'}
  file=${file%$'\r'}
  expect=${expect%$'\r'}
  case "$pattern" in
    '' | \#*) continue ;;
  esac
  glob_rows=$((glob_rows + 1))
  if path_matches "$pattern" "$file"; then
    got=match
  else
    got=nomatch
  fi
  if [ "$got" != "$expect" ]; then
    glob_bad=1
    printf 'GUARD\tpath-match\tRED\t%s %s expected %s got %s\n' "$pattern" "$file" "$expect" "$got" >&2
  fi
done <"$SCRIPT_DIR/path-match-cases.tsv"
if [ "$glob_bad" -eq 0 ] && [ "$glob_rows" -gt 0 ]; then
  pass path-match-cases
else
  red path-match-cases "shared glob case table disagrees with path-match.lib.sh"
fi

declare -a CO_PAT=()
declare -a CO_OWN=()
catchall=0
star_owner=0
while IFS= read -r line || [ -n "$line" ]; do
  line=${line%$'\r'}
  case "$line" in
    '' | \#*) continue ;;
  esac
  case "$line" in
    *' '*)
      pattern=${line%% *}
      owners=${line#* }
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

# The no-owner lines must be exactly the six folders in codeowners-unowned.txt.
unowned_have=$(
  i=0
  while [ "$i" -lt "${#CO_PAT[@]}" ]; do
    if [ -z "${CO_OWN[$i]}" ]; then
      printf '%s\n' "${CO_PAT[$i]}"
    fi
    i=$((i + 1))
  done | sort
)
unowned_want=$(grep -v -e '^#' -e '^$' "$SCRIPT_DIR/codeowners-unowned.txt" | tr -d '\r' | sort)
if [ "$unowned_have" = "$unowned_want" ] && [ -n "$unowned_want" ]; then
  pass codeowners-unowned-exact
else
  red codeowners-unowned-exact "no-owner lines are [$(printf '%s' "$unowned_have" | tr '\n' ' ')], expected [$(printf '%s' "$unowned_want" | tr '\n' ' ')]"
fi

# Adding a no-owner line outside the six folders has to show up. A check that only
# asks whether the six are present would still match codeowners-unowned.txt.
extra_co=$(mktemp)
cp "$CODEOWNERS" "$extra_co"
printf '\n/apps/web/\n/scripts/\n/AGENTS.md\napps/api/src/services/auth/\n' >>"$extra_co"
extra_have=$(
  while IFS= read -r line || [ -n "$line" ]; do
    line=${line%$'\r'}
    case "$line" in
      '' | \#*) continue ;;
    esac
    case "$line" in
      *' '*)
        pattern=${line%% *}
        owners=${line#* }
        ;;
      *)
        pattern=$line
        owners=''
        ;;
    esac
    if [ -z "$owners" ]; then
      printf '%s\n' "$pattern"
    fi
  done <"$extra_co" | sort
)
rm -f "$extra_co"
if [ "$extra_have" != "$unowned_want" ] && printf '%s\n' "$extra_have" | grep -q '^/apps/web/$' && printf '%s\n' "$extra_have" | grep -q '^/scripts/$' && printf '%s\n' "$extra_have" | grep -q '^/AGENTS.md$' && printf '%s\n' "$extra_have" | grep -q '^apps/api/src/services/auth/$'; then
  pass codeowners-unowned-extra
else
  red codeowners-unowned-extra "a no-owner line outside the six folders was not reported"
fi

owner_bad=0
owner_rows=0
while IFS=$'\t' read -r file want || [ -n "${file:-}" ]; do
  file=${file%$'\r'}
  want=${want%$'\r'}
  case "$file" in
    '' | \#*) continue ;;
  esac
  owner_rows=$((owner_rows + 1))
  [ "$want" = "-" ] && want=""
  owner=""
  i=0
  while [ "$i" -lt "${#CO_PAT[@]}" ]; do
    if codeowners_matches "${CO_PAT[$i]}" "$file"; then
      owner=${CO_OWN[$i]}
    fi
    i=$((i + 1))
  done
  if [ "$owner" != "$want" ]; then
    owner_bad=1
    printf 'GUARD\tcodeowners\tRED\t%s owner [%s] expected [%s]\n' "$file" "$owner" "$want" >&2
  fi
done <"$SCRIPT_DIR/codeowners-cases.tsv"
if [ "$star_owner" -eq 1 ] && [ "$catchall" -eq 0 ] && [ "$owner_bad" -eq 0 ] && [ "$owner_rows" -gt 0 ]; then
  pass codeowners
else
  red codeowners "catch-all owner, exempt path, or listed path"
fi

if [ "$failures" -eq 0 ]; then
  printf 'GUARD\tSUMMARY\tPASS\n'
  exit 0
fi
printf 'GUARD\tSUMMARY\tRED\t%s\n' "$failures" >&2
exit 1
