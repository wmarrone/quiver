#!/usr/bin/env bash
# Restores the pack written by the real-schema test onto MySQL 8.4 and a fresh 8.0 database.
set -euo pipefail

root=$(cd "$(dirname "$0")/../../../.." && pwd)
out="${SANITIZE_PACK_OUT:?SANITIZE_PACK_OUT is required}"
pack="$out/pack.sql.gz"
manifest="$out/manifest.json"
test -s "$pack"
test -s "$manifest"

export SANITIZE_PACK_PATH="$pack"
export SANITIZE_MANIFEST_PATH="$manifest"
export SANITIZE_RESTORE_HOST=127.0.0.1

cd "$root"
pnpm --filter @quiver/sanitize exec node ./dist/cli.js restore --verify-only

node --input-type=module -e '
import { readFileSync } from "node:fs"
const manifest = JSON.parse(readFileSync(process.argv[1], "utf8"))
if (!/^[0-9a-f]{64}$/.test(manifest.map_sha256 ?? "")) {
  console.error("manifest is missing map_sha256")
  process.exit(1)
}
' "$manifest"

mysql_exec() {
  mysql --protocol=TCP -h 127.0.0.1 -P "$1" -uroot -proot --batch --skip-column-names -e "$3" "$2"
}

restore_into() {
  local port="$1"
  local database="$2"
  mysql --protocol=TCP -h 127.0.0.1 -P "$port" -uroot -proot -e "CREATE DATABASE IF NOT EXISTS \`$database\`"
  SANITIZE_DB_PORT="$port" \
    SANITIZE_DB_USER=root \
    SANITIZE_DB_PASSWORD=root \
    SANITIZE_DATABASE="$database" \
    pnpm --filter @quiver/sanitize exec node ./dist/cli.js restore
}

restore_into 3307 quiver_restore
mysql --protocol=TCP -h 127.0.0.1 -P 3306 -uroot -proot \
  -e "DROP DATABASE IF EXISTS quiver_roundtrip; CREATE DATABASE quiver_roundtrip"
restore_into 3306 quiver_roundtrip

show=$(
  cd "$root/apps/api" && \
    DB_HOST=127.0.0.1 DB_PORT=3307 DB_USER=root DB_PASSWORD=root DB_NAME=quiver_restore \
    pnpm exec typeorm -d dist/db/data-source.js migration:show
)
if printf '%s\n' "$show" | grep -q '^\[ \]'; then
  echo "pending migration on the restored 8.4 schema" >&2
  exit 1
fi

tables=(
  assistant_oauth_grant
  assistant_oauth_transaction
  assistant_write_idempotency
  auth_otp_attempt
  cohort_recompute_receipt
  express_session
  guest_verification_attempt
  marketing_guest_otp_attempt
  rate_limit_hit
  rpt_org_cohort_recompute_lock
)

assert_restored() {
  local port="$1"
  local database="$2"
  local table count helpers
  for table in "${tables[@]}"; do
    count=$(mysql_exec "$port" "$database" "SELECT COUNT(*) FROM \`$table\`")
    if [[ "$count" != "0" ]]; then
      echo "$database.$table count is $count" >&2
      exit 1
    fi
  done
  helpers=$(mysql_exec "$port" "$database" "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${database}' AND table_name LIKE '\\_sanitize\\_%'")
  if [[ "$helpers" != "0" ]]; then
    echo "$database still has _sanitize_ tables" >&2
    exit 1
  fi
}

assert_restored 3307 quiver_restore
assert_restored 3306 quiver_roundtrip
