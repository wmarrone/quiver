#!/usr/bin/env bash
# Write live prod ECS image digests into gitignored terraform.tfvars.
#
# `pnpm release` only creates the calver tag. The API digest exists after
# release-prod.yml is green. Run this then, before any local terraform apply
# in infra/envs/prod — otherwise a later apply uses tonight's pin and rolls
# the API (and harvest / splitter / Sage publisher / VCP) back.
#
# SFTP is still local-only. This script copies the running relay digest so CI
# and local applies keep it; leave it until you rebuild the relay image.
#
# Usage:
#   pnpm tf:sync-prod-digests
#   scripts/cd/sync-prod-image-digests.sh
#
# Requires: aws CLI v2, python3, an active HIPAA-Prod SSO session.
# Always uses `hipaa_aws_profile` from terraform.tfvars (AA-HIPAA-Production).
# An exported AWS_PROFILE from `terraform init` (usually aa-management) is
# ignored — Management has no quiver-prod cluster.
# Fails closed if a listed service is still tag-only (:bootstrap). Recover
# that service with a targeted apply that passes an explicit digest, then
# re-run this script. See AWS_ARCHITECTURE.md §5.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TF_DIR="${REPO_ROOT}/infra/envs/prod"
TFVARS="${TF_DIR}/terraform.tfvars"
DIGEST_SH="${REPO_ROOT}/scripts/cd/ecs-running-image-digest.sh"
PREFIX='[tf:sync-prod-digests]'

# Prod HIPAA workloads are us-east-2. Do not inherit a leftover CLI region.
export AWS_REGION=us-east-2

for cmd in aws python3; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "${PREFIX} required command not found: ${cmd}" >&2
    exit 1
  fi
done

if [ ! -f "${TFVARS}" ]; then
  echo "${PREFIX} missing ${TFVARS}" >&2
  echo "${PREFIX} copy infra/envs/prod/terraform.tfvars.example and fill in SSO profiles first." >&2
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

if [ -n "${AWS_PROFILE:-}" ] && [ "${AWS_PROFILE}" != "${HIPAA_PROFILE}" ]; then
  echo "${PREFIX} ignoring AWS_PROFILE=${AWS_PROFILE}; ECS lives in HIPAA-Prod (${HIPAA_PROFILE})" >&2
fi
export AWS_PROFILE="${HIPAA_PROFILE}"

HIPAA_ACCOUNT="419022575367"
ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
if [ "${ACCOUNT}" != "${HIPAA_ACCOUNT}" ]; then
  echo "${PREFIX} profile ${AWS_PROFILE} is account ${ACCOUNT}, not AA-HIPAA-Production (${HIPAA_ACCOUNT})." >&2
  echo "${PREFIX} Set hipaa_aws_profile in terraform.tfvars to your HIPAA-Prod SSO profile and run aws sso login --profile ${AWS_PROFILE}." >&2
  exit 1
fi

CLUSTER="quiver-prod"
API_SERVICE="quiver-prod-api"
SFTP_SERVICE="quiver-prod-sftp-relay"

echo "${PREFIX} using AWS_PROFILE=${AWS_PROFILE} AWS_REGION=${AWS_REGION} account=${ACCOUNT}"
API_DIGEST="$("${DIGEST_SH}" "${CLUSTER}" "${API_SERVICE}")"
SFTP_DIGEST="$("${DIGEST_SH}" "${CLUSTER}" "${SFTP_SERVICE}")"

python3 - "${TFVARS}" "${API_DIGEST}" "${SFTP_DIGEST}" <<'PY'
import re, sys
from pathlib import Path

path = Path(sys.argv[1])
pairs = {
    "api_image_digest": sys.argv[2],
    "sftp_relay_image_digest": sys.argv[3],
}
text = path.read_text(encoding="utf-8")
if text and not text.endswith("\n"):
    text += "\n"

def upsert(body: str, key: str, value: str) -> str:
    line = f'{key} = "{value}"'
    quoted = re.compile(rf'(?m)^[ \t]*{re.escape(key)}\s*=\s*"[^"]*"\s*$')
    unquoted_null = re.compile(rf'(?m)^[ \t]*{re.escape(key)}\s*=\s*null\s*$')
    if quoted.search(body):
        return quoted.sub(line, body, count=1)
    if unquoted_null.search(body):
        return unquoted_null.sub(line, body, count=1)
    return body + line + "\n"

for key, value in pairs.items():
    text = upsert(text, key, value)
path.write_text(text, encoding="utf-8")
PY

echo "${PREFIX} wrote ${TFVARS}"
echo "${PREFIX}     api_image_digest        = \"${API_DIGEST}\""
echo "${PREFIX}     sftp_relay_image_digest = \"${SFTP_DIGEST}\""
echo "${PREFIX} terraform.tfvars is gitignored; do not commit it."
