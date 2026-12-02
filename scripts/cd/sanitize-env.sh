#!/usr/bin/env bash
# Print the variables `sanitize start`, `status`, `stop` and `fetch` read, as export lines.
#
# It reads six named Terraform outputs and nothing else. It never prints a secret, never reads the
# pepper, and never dumps the whole output set. None of the six values is a secret.
#
# Usage (the quiet flag keeps pnpm's own banner out of the eval):
#   SANITIZE_MGMT_PROFILE=<profile> pnpm --silent tf:sanitize-env
#   eval "$(SANITIZE_MGMT_PROFILE=<profile> SANITIZE_OPERATOR_PROFILE=<profile> pnpm --silent tf:sanitize-env)"
#
# SANITIZE_MGMT_PROFILE        Identity Center profile that can read the Terraform state (required).
# SANITIZE_OPERATOR_PROFILE    Identity Center profile signed in to the sanitize operator role
#                              (optional). When set, SANITIZE_OPERATOR_ARN is the session ARN that
#                              STS reports for it. When unset, that variable is not printed.
#
# Requires: terraform, aws CLI v2, python3, an active SSO session for the profile you name.
# Run `terraform init -backend-config=backend.hcl` in infra/envs/sanitize once first.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TF_DIR="${REPO_ROOT}/infra/envs/sanitize"
PREFIX='[tf:sanitize-env]'

export AWS_REGION=us-east-2

for cmd in terraform aws python3; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "${PREFIX} required command not found: ${cmd}" >&2
    exit 1
  fi
done

if [ -z "${SANITIZE_MGMT_PROFILE:-}" ]; then
  echo "${PREFIX} set SANITIZE_MGMT_PROFILE to the profile that can read the Terraform state." >&2
  exit 1
fi

# One named output at a time. Never `terraform output -json` with no name.
output_raw() {
  AWS_PROFILE="${SANITIZE_MGMT_PROFILE}" terraform -chdir="${TF_DIR}" output -raw "$1"
}

subnets="$(
  AWS_PROFILE="${SANITIZE_MGMT_PROFILE}" terraform -chdir="${TF_DIR}" output -json private_subnet_ids |
    python3 -c 'import json, sys; print(",".join(json.load(sys.stdin)))'
)"

# Single-quoted, so the line is safe to eval whatever the value holds.
emit() {
  local quoted="${2//\'/\'\\\'\'}"
  printf "export %s='%s'\n" "$1" "${quoted}"
}

emit SANITIZE_ECS_CLUSTER "$(output_raw cluster_arn)"
emit SANITIZE_TASK_DEFINITION "$(output_raw task_definition_family)"
emit SANITIZE_SUBNETS "${subnets}"
emit SANITIZE_SECURITY_GROUPS "$(output_raw task_security_group_id)"
emit SANITIZE_AUDIT_LOG_GROUP "$(output_raw audit_log_group_name)"
emit SANITIZE_DISTRIBUTION_BUCKET "$(output_raw distribution_bucket_name)"

if [ -n "${SANITIZE_OPERATOR_PROFILE:-}" ]; then
  operator_arn="$(AWS_PROFILE="${SANITIZE_OPERATOR_PROFILE}" aws sts get-caller-identity --query Arn --output text)"
  emit SANITIZE_OPERATOR_ARN "${operator_arn}"
fi
