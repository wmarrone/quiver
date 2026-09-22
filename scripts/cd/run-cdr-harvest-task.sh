#!/usr/bin/env bash
# Register an ECS Fargate task definition (CDR scheduled harvest) and run it once.
#
# Usage:
#   scripts/cd/run-cdr-harvest-task.sh <test|prod> <full-ecr-image-uri>
#
# Required environment variables: same as run-precompute-task.sh, plus:
#   APP_FIELDS_KMS_KEY_ARN
#   TASK_ROLE_ARN          — dedicated harvest role (quiver-<env>-cdr-harvest-task),
#                            not the interactive API task role
#
# Optional (passed to the container as environment, equivalent to --org / --dry-run):
#   CDR_HARVEST_ORG      — org slug or id (forces that org if auto-sync enabled)
#   CDR_HARVEST_DRY_RUN  — "true" to list due orgs without harvesting
#   FILE_RELAY_BUCKET    — prod one-offs that import feeds; omit on test (no relay)
#   FILE_RELAY_BACKEND   — "s3" when FILE_RELAY_BUCKET is set; omit on test
#
# Requires: aws CLI v2, envsubst (gettext), python3

set -euo pipefail

ENV_NAME="${1:?usage: $0 <test|prod> <full-ecr-image-uri>}"
IMAGE_URI="${2:?usage: $0 <test|prod> <full-ecr-image-uri>}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TEMPLATE="${SCRIPT_DIR}/cdr-harvest-taskdef.template.json"
PREFIX="[run-cdr-harvest-task:${ENV_NAME}]"
CDR_HARVEST_ORG="${CDR_HARVEST_ORG:-}"
CDR_HARVEST_DRY_RUN="${CDR_HARVEST_DRY_RUN:-false}"
FILE_RELAY_BUCKET="${FILE_RELAY_BUCKET:-}"
FILE_RELAY_BACKEND="${FILE_RELAY_BACKEND:-}"

: "${AWS_REGION:?}"
: "${ECS_CLUSTER:?}"
: "${TASK_FAMILY:?}"
: "${EXECUTION_ROLE_ARN:?}"
: "${TASK_ROLE_ARN:?}"
: "${SUBNET_IDS:?}"
: "${SECURITY_GROUP_IDS:?}"
: "${LOG_GROUP:?}"
: "${DB_CREDENTIALS_SECRET_ARN:?}"
: "${APP_FIELDS_KMS_KEY_ARN:?}"

for cmd in aws envsubst python3; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "${PREFIX} required command not found: ${cmd}" >&2
    exit 1
  fi
done

export IMAGE_URI EXECUTION_ROLE_ARN TASK_ROLE_ARN LOG_GROUP AWS_REGION TASK_FAMILY \
  DB_CREDENTIALS_SECRET_ARN ENV_NAME APP_FIELDS_KMS_KEY_ARN CDR_HARVEST_ORG CDR_HARVEST_DRY_RUN \
  FILE_RELAY_BUCKET FILE_RELAY_BACKEND

TMP_TASKDEF="$(mktemp)"
TMP_RUN="$(mktemp)"
trap 'rm -f "$TMP_TASKDEF" "$TMP_RUN"' EXIT
envsubst <"$TEMPLATE" >"$TMP_TASKDEF"

echo "${PREFIX} Registering task definition family=${TASK_FAMILY} image=${IMAGE_URI}"
TD_ARN="$(aws ecs register-task-definition --cli-input-json "file://${TMP_TASKDEF}" --query 'taskDefinition.taskDefinitionArn' --output text)"

SUBNETS_JSON="$(python3 -c "import os,json; print(json.dumps([x.strip() for x in os.environ['SUBNET_IDS'].split(',') if x.strip()]))")"
SGS_JSON="$(python3 -c "import os,json; print(json.dumps([x.strip() for x in os.environ['SECURITY_GROUP_IDS'].split(',') if x.strip()]))")"

cat >"$TMP_RUN" <<EOF
{
  "cluster": "${ECS_CLUSTER}",
  "taskDefinition": "${TD_ARN}",
  "launchType": "FARGATE",
  "networkConfiguration": {
    "awsvpcConfiguration": {
      "subnets": ${SUBNETS_JSON},
      "securityGroups": ${SGS_JSON},
      "assignPublicIp": "DISABLED"
    }
  }
}
EOF

echo "${PREFIX} Running task on cluster=${ECS_CLUSTER} org=${CDR_HARVEST_ORG:-<all due>} dryRun=${CDR_HARVEST_DRY_RUN}"
RUN_TASK_OUT="$(aws ecs run-task --cli-input-json "file://${TMP_RUN}" --output json)"
TASK_ARN="$(echo "$RUN_TASK_OUT" | python3 -c "import json,sys; d=json.load(sys.stdin); t=d.get('tasks',[]); print(t[0]['taskArn'] if t else '')")"
if [[ -z "$TASK_ARN" ]]; then
  FAIL_DETAIL="$(echo "$RUN_TASK_OUT" | python3 -c "import json,sys; d=json.load(sys.stdin); f=d.get('failures',[]); print(json.dumps(f[0]) if f else 'no failures field')")"
  echo "${PREFIX} run-task returned no taskArn; first failure: ${FAIL_DETAIL}" >&2
  exit 1
fi

echo "${PREFIX} Waiting for task ${TASK_ARN}"
aws ecs wait tasks-stopped --cluster "${ECS_CLUSTER}" --tasks "${TASK_ARN}"

EXIT_CODE="$(aws ecs describe-tasks --cluster "${ECS_CLUSTER}" --tasks "${TASK_ARN}" \
  --query 'tasks[0].containers[0].exitCode' --output text)"
if [[ "$EXIT_CODE" != "0" ]]; then
  echo "${PREFIX} Task exited with code ${EXIT_CODE}" >&2
  STOP_REASON="$(aws ecs describe-tasks --cluster "${ECS_CLUSTER}" --tasks "${TASK_ARN}" \
    --query 'tasks[0].stoppedReason' --output text)"
  echo "${PREFIX} stoppedReason=${STOP_REASON}" >&2
  exit 1
fi

echo "${PREFIX} OK (exit 0)"
