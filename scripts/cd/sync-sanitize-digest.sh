#!/usr/bin/env bash
# Write sanitize_image_digest into gitignored terraform.tfvars.
#
# Run this before every laptop apply of infra/envs/sanitize. A plan without
# the digest fails. The guard refuses a stale digest, and it refuses a real
# digest moving back to the sentinel.
#
# Usage:
#   pnpm tf:sync-sanitize-digest
#   scripts/cd/sync-sanitize-digest.sh
#
# Requires: aws CLI v2, python3, an active HIPAA-Prod SSO session.
# Uses hipaa_aws_profile from infra/envs/sanitize/terraform.tfvars.
# The expected account id is read from infra/envs/sanitize/main.tf.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TF_DIR="${REPO_ROOT}/infra/envs/sanitize"
TFVARS="${TF_DIR}/terraform.tfvars"
MAIN_TF="${TF_DIR}/main.tf"
PREFIX='[tf:sync-sanitize-digest]'

export AWS_REGION=us-east-2

for cmd in aws python3; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "${PREFIX} required command not found: ${cmd}" >&2
    exit 1
  fi
done

if [ ! -f "${TFVARS}" ]; then
  echo "${PREFIX} missing ${TFVARS}" >&2
  echo "${PREFIX} create it with hipaa_aws_profile and the operator role ARN first." >&2
  exit 1
fi

HIPAA_PROFILE="$(python3 - "${TFVARS}" <<'PY'
import re, sys
text = open(sys.argv[1], encoding="utf-8").read()
m = re.search(r'(?m)^\s*hipaa_aws_profile\s*=\s*"([^"]+)"\s*$', text)
if not m:
    sys.exit("hipaa_aws_profile not set in terraform.tfvars")
print(m.group(1))
PY
)"

export AWS_PROFILE="${HIPAA_PROFILE}"

HIPAA_ACCOUNT="$(python3 - "${MAIN_TF}" <<'PY'
import re, sys
text = open(sys.argv[1], encoding="utf-8").read()
m = re.search(r'(?m)^\s*hipaa_account_id\s*=\s*"([0-9]{12})"\s*$', text)
if not m:
    sys.exit("hipaa_account_id not found in main.tf")
print(m.group(1))
PY
)"

ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
if [ "${ACCOUNT}" != "${HIPAA_ACCOUNT}" ]; then
  echo "${PREFIX} profile ${AWS_PROFILE} is account ${ACCOUNT}, not the sanitize account." >&2
  exit 1
fi

image_of() {
  local family="$1"
  local err
  err="$(mktemp)"
  if ! aws ecs describe-task-definition --task-definition "${family}" \
    --query 'taskDefinition.containerDefinitions[0].image' --output text 2>"${err}"; then
    if grep -q 'Unable to describe task definition' "${err}"; then
      rm -f "${err}"
      echo "MISSING"
      return 0
    fi
    cat "${err}" >&2
    rm -f "${err}"
    return 1
  fi
  rm -f "${err}"
}

RUN_IMAGE="$(image_of quiver-sanitize)"
REAP_IMAGE="$(image_of quiver-sanitize-reaper)"

if [ "${RUN_IMAGE}" = "MISSING" ] && [ "${REAP_IMAGE}" = "MISSING" ]; then
  echo "${PREFIX} both sanitize families are missing; this stack expects them (QVR-147). Do not apply." >&2
  DIGEST=abort
elif [ "${RUN_IMAGE}" = "MISSING" ] || [ "${REAP_IMAGE}" = "MISSING" ]; then
  echo "${PREFIX} one task definition family exists and the other does not." >&2
  exit 1
elif [ "${RUN_IMAGE}" != "${REAP_IMAGE}" ]; then
  # A partial pin. Do not pick a digest. The plan may finish toward either
  # live image when allow_sanitize_digest_change is set.
  DIGEST=keep
  echo "${PREFIX} the two families differ. Set allow_sanitize_digest_change and keep sanitize_image_digest equal to one of the two live images." >&2
else
  case "${RUN_IMAGE}" in
    *"@sha256:"*)
      DIGEST="sha256:${RUN_IMAGE##*@sha256:}"
      ;;
    *)
      DIGEST=null
      ;;
  esac
fi

python3 - "${TFVARS}" "${DIGEST}" <<'PY'
import re, sys
from pathlib import Path

path = Path(sys.argv[1])
digest = sys.argv[2]
text = path.read_text(encoding="utf-8")
if text and not text.endswith("\n"):
    text += "\n"

def upsert(body: str, key: str, line: str) -> str:
    pattern = re.compile(rf'(?m)^[ \t]*{re.escape(key)}\s*=.*$')
    if pattern.search(body):
        return pattern.sub(line, body, count=1)
    return body + line + "\n"

# The plan reads the live image itself. This is the planned pin, not a second copy.
# "keep" is a split pin: do not overwrite a digest the operator set to one side.
# "abort" means both families are missing: strip the obsolete key and do not guess a digest.
if digest in ("keep", "abort"):
    pass
elif digest == "null":
    text = upsert(text, "sanitize_image_digest", "sanitize_image_digest = null")
else:
    text = upsert(text, "sanitize_image_digest", f'sanitize_image_digest = "{digest}"')
text = re.sub(r'(?m)^[ \t]*sanitize_families_recorded\s*=.*\n?', '', text)
text = re.sub(r'(?m)^[ \t]*live_sanitize_image_digest\s*=.*\n?', '', text)
path.write_text(text, encoding="utf-8")
PY

echo "${PREFIX} wrote ${TFVARS}"
echo "${PREFIX} terraform.tfvars is gitignored; do not commit it."
if [ "${DIGEST}" = abort ]; then
  exit 1
fi
