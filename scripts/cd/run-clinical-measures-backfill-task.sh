#!/usr/bin/env bash
# Run the existing clinical-measures-backfill task once. Does not register a
# task definition. Network is not a caller input: private subnet ids come from
# the Terraform output private_subnet_ids, the security group from
# task_security_group_id, and assignPublicIp is DISABLED.
#
# Usage:
#   CLINICAL_MEASURES_BACKFILL_OPERATOR=<user.slug> \
#   QUIVER_COMMIT_SHA=<40-hex> \
#   scripts/cd/run-clinical-measures-backfill-task.sh <test|prod> --org <org-slug>
#
# Dry run is the default. A writing run also sets
# CLINICAL_MEASURES_BACKFILL_DRY_RUN=false and
# CLINICAL_MEASURES_BACKFILL_MARK_GO_URL to an https URL on github.com or
# linear.app.
#
# Requires: aws CLI v2, terraform, python3. Does not apply Terraform.

set -euo pipefail

ENV_NAME="${1:?usage: $0 <test|prod> --org <org-slug>}"
shift

if [[ "$ENV_NAME" != "test" && "$ENV_NAME" != "prod" ]]; then
  echo "env must be test or prod" >&2
  exit 1
fi

ORG_SLUG=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --org)
      ORG_SLUG="${2:?--org requires a slug}"
      shift 2
      ;;
    --org=*)
      ORG_SLUG="${1#--org=}"
      shift
      ;;
    *)
      echo "unexpected argument: $1" >&2
      exit 1
      ;;
  esac
done

if [[ -z "$ORG_SLUG" ]]; then
  echo "missing --org <org-slug>" >&2
  exit 1
fi

if [[ -n "${SUBNET_IDS:-}" || -n "${SECURITY_GROUP_IDS:-}" ]]; then
  echo "subnet and security group overrides are not accepted" >&2
  exit 1
fi

: "${AWS_REGION:?}"
: "${CLINICAL_MEASURES_BACKFILL_OPERATOR:?}"
: "${QUIVER_COMMIT_SHA:?}"

if [[ ! "$QUIVER_COMMIT_SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "QUIVER_COMMIT_SHA must be 40 hex characters" >&2
  exit 1
fi

DRY_RUN="${CLINICAL_MEASURES_BACKFILL_DRY_RUN:-true}"
MARK_GO="${CLINICAL_MEASURES_BACKFILL_MARK_GO_URL:-}"
case "$MARK_GO" in
  "" | https://github.com | https://github.com/* | https://linear.app | https://linear.app/*) ;;
  *)
    echo "CLINICAL_MEASURES_BACKFILL_MARK_GO_URL must be https on github.com or linear.app" >&2
    exit 1
    ;;
esac

for cmd in aws terraform python3; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "required command not found: ${cmd}" >&2
    exit 1
  fi
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TF_DIR="${SCRIPT_DIR}/../../infra/envs/${ENV_NAME}"

PRIVATE_SUBNETS_JSON="$(terraform -chdir="$TF_DIR" output -json private_subnet_ids)"
TASK_SG_ID="$(terraform -chdir="$TF_DIR" output -raw task_security_group_id)"
ECS_CLUSTER="$(terraform -chdir="$TF_DIR" output -raw ecs_cluster_name)"
TASK_FAMILY="quiver-${ENV_NAME}-api-clinical-measures-backfill"

export ORG_SLUG DRY_RUN MARK_GO PRIVATE_SUBNETS_JSON TASK_SG_ID
export CLINICAL_MEASURES_BACKFILL_OPERATOR QUIVER_COMMIT_SHA
export ECS_CLUSTER TASK_FAMILY

TMP_RUN="$(mktemp)"
trap 'rm -f "$TMP_RUN"' EXIT

python3 - <<'PY' >"$TMP_RUN"
import json, os
subnets = json.loads(os.environ["PRIVATE_SUBNETS_JSON"])
env = [
    {"name": "CLINICAL_MEASURES_BACKFILL_DRY_RUN", "value": os.environ["DRY_RUN"]},
    {"name": "CLINICAL_MEASURES_BACKFILL_OPERATOR", "value": os.environ["CLINICAL_MEASURES_BACKFILL_OPERATOR"]},
    {"name": "QUIVER_COMMIT_SHA", "value": os.environ["QUIVER_COMMIT_SHA"]},
]
mark = os.environ.get("MARK_GO", "")
if mark:
    env.append({"name": "CLINICAL_MEASURES_BACKFILL_MARK_GO_URL", "value": mark})
print(json.dumps({
    "cluster": os.environ["ECS_CLUSTER"],
    "taskDefinition": os.environ["TASK_FAMILY"],
    "launchType": "FARGATE",
    "networkConfiguration": {
        "awsvpcConfiguration": {
            "subnets": subnets,
            "securityGroups": [os.environ["TASK_SG_ID"]],
            "assignPublicIp": "DISABLED",
        }
    },
    "overrides": {
        "containerOverrides": [{
            "name": "clinical-measures-backfill",
            "command": [
                "node",
                "dist/jobs/clinical-measures-backfill/run.js",
                "--org",
                os.environ["ORG_SLUG"],
            ],
            "environment": env,
        }]
    },
}))
PY

echo "Running ${TASK_FAMILY} on ${ECS_CLUSTER} org=${ORG_SLUG} dryRun=${DRY_RUN}"
aws ecs run-task --cli-input-json "file://${TMP_RUN}" --region "$AWS_REGION"
