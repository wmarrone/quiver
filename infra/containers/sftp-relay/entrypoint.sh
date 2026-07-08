#!/usr/bin/env bash
set -euo pipefail

CONFIG_DIR="/etc/sftpgo"
DATA_DIR="/var/lib/sftpgo"
LOADDATA_FILE="${DATA_DIR}/loaddata.json"

mkdir -p "${DATA_DIR}"

write_host_keys() {
  if [[ -z "${SFTPGO_HOST_KEYS_JSON:-}" ]]; then
    echo "SFTPGO_HOST_KEYS_JSON is empty — populate quiver/<env>/sftp-relay-hostkeys in Secrets Manager, then redeploy." >&2
    exit 1
  fi

  python3 - <<'PY'
import json
import os
import stat

data = json.loads(os.environ["SFTPGO_HOST_KEYS_JSON"])
base = "/var/lib/sftpgo"
for name, content in data.items():
    if not isinstance(content, str) or not content.strip():
        raise SystemExit(f"host key {name!r} is empty")
    path = os.path.join(base, name)
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(content)
        if not content.endswith("\n"):
            handle.write("\n")
    os.chmod(path, stat.S_IRUSR | stat.S_IWUSR)
PY
}

if [[ -z "${SFTPGO_LOADDATA_JSON:-}" ]]; then
  echo "SFTPGO_LOADDATA_JSON is empty — populate quiver/<env>/sftp-relay-config in Secrets Manager, then redeploy." >&2
  exit 1
fi

write_host_keys

printf '%s' "${SFTPGO_LOADDATA_JSON}" > "${LOADDATA_FILE}"
unset SFTPGO_LOADDATA_JSON

# Replace bucket placeholder when the secret template still carries it.
if [[ -n "${SFTPGO_RELAY_BUCKET:-}" ]]; then
  sed -i "s/REPLACE_RELAY_BUCKET/${SFTPGO_RELAY_BUCKET}/g" "${LOADDATA_FILE}"
fi

if [[ -n "${SFTPGO_RELAY_PREFIX:-}" ]]; then
  sed -i "s|REPLACE_RELAY_PREFIX|${SFTPGO_RELAY_PREFIX}|g" "${LOADDATA_FILE}"
fi

if ! command -v sftpgo >/dev/null 2>&1; then
  echo "sftpgo binary not found in PATH" >&2
  exit 1
fi

# Initialize bolt data provider if this task volume is fresh.
if [[ ! -f "${DATA_DIR}/sftpgo.db" ]]; then
  sftpgo initprovider -c "${CONFIG_DIR}"
fi

# Secret is the source of truth for users/folders on every task start.
sftpgo loaddata --input-file "${LOADDATA_FILE}" --mode 2 --scan-quota 0
rm -f "${LOADDATA_FILE}"
unset SFTPGO_HOST_KEYS_JSON

exec sftpgo serve -c "${CONFIG_DIR}"
