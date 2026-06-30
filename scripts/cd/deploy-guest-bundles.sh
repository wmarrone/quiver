#!/usr/bin/env bash
# Sync Care and Apex guest-delivery SPAs to S3 and invalidate CloudFront.
#
# Must run AFTER `terraform apply` so care/apex bucket and distribution outputs
# exist in state (first deploy creates them during apply).
#
# Usage:
#   scripts/cd/deploy-guest-bundles.sh <test|prod>
#
# Requires: aws CLI v2, terraform (initialized in the env composition dir)

set -euo pipefail

ENV_NAME="${1:?usage: $0 <test|prod>}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TF_DIR="${REPO_ROOT}/infra/envs/${ENV_NAME}"
PREFIX="[deploy-guest-bundles:${ENV_NAME}]"
CACHE_CONTROL="public, max-age=300, s-maxage=86400"

for cmd in aws terraform; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "${PREFIX} missing required command: ${cmd}" >&2
    exit 1
  fi
done

out() {
  terraform -chdir="${TF_DIR}" output -raw "$1"
}

CARE_BUCKET="$(out care_web_bucket_name)"
CARE_CLOUDFRONT_ID="$(out care_cloudfront_distribution_id)"
APEX_BUCKET="$(out apex_web_bucket_name)"
APEX_CLOUDFRONT_ID="$(out apex_cloudfront_distribution_id)"

echo "${PREFIX} care bucket=${CARE_BUCKET} distribution=${CARE_CLOUDFRONT_ID}"
echo "${PREFIX} apex bucket=${APEX_BUCKET} distribution=${APEX_CLOUDFRONT_ID}"

aws s3 sync "${REPO_ROOT}/apps/care/dist/" "s3://${CARE_BUCKET}/" \
  --delete \
  --cache-control "${CACHE_CONTROL}"
aws cloudfront create-invalidation \
  --distribution-id "${CARE_CLOUDFRONT_ID}" \
  --paths '/*' \
  >/dev/null

aws s3 sync "${REPO_ROOT}/apps/apex/dist/" "s3://${APEX_BUCKET}/" \
  --delete \
  --cache-control "${CACHE_CONTROL}"
aws cloudfront create-invalidation \
  --distribution-id "${APEX_CLOUDFRONT_ID}" \
  --paths '/*' \
  >/dev/null

echo "${PREFIX} done"
