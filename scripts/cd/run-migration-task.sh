#!/usr/bin/env bash
# Register an ECS Fargate task definition (migrate) and run it once, gated on exit code.
#
# Usage:
#   scripts/cd/run-migration-task.sh <test|prod> <full-ecr-image-uri>
#
# Required environment variables:
#   AWS_REGION
#   ECS_CLUSTER                  — e.g. quiver-test
#   TASK_FAMILY                  — e.g. quiver-api-test-migrate
#   EXECUTION_ROLE_ARN           — ecs task execution role
#   TASK_ROLE_ARN                — ecs task role (same as API or narrower)
#   SUBNET_IDS                   — comma-separated private subnet ids
#   SECURITY_GROUP_IDS           — comma-separated sg ids for the task ENI
#   LOG_GROUP                    — CloudWatch log group name (must exist)
#   DB_CREDENTIALS_SECRET_ARN    — Secrets Manager ARN for quiver/<env>/db-credentials.
#                                  ECS injects {host,port,username,password,dbname}
#                                  as DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME.
#
# Requires: aws CLI v2, envsubst (gettext; present on ubuntu-latest), python3

set -euo pipefail

ENV_NAME="${1:?usage: $0 <test|prod> <full-ecr-image-uri>}"
IMAGE_URI="${2:?usage: $0 <test|prod> <full-ecr-image-uri>}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TEMPLATE="${SCRIPT_DIR}/migrate-taskdef.template.json"
PREFIX="[run-migration-task:${ENV_NAME}]"

: "${AWS_REGION:?}"
: "${ECS_CLUSTER:?}"
: "${TASK_FAMILY:?}"
: "${EXECUTION_ROLE_ARN:?}"
: "${TASK_ROLE_ARN:?}"
: "${SUBNET_IDS:?}"
: "${SECURITY_GROUP_IDS:?}"
: "${LOG_GROUP:?}"
: "${DB_CREDENTIALS_SECRET_ARN:?}"

for cmd in aws envsubst python3; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "${PREFIX} required command not found: ${cmd}" >&2
    exit 1
  fi
done

export IMAGE_URI EXECUTION_ROLE_ARN TASK_ROLE_ARN LOG_GROUP AWS_REGION TASK_FAMILY DB_CREDENTIALS_SECRET_ARN ENV_NAME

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

echo "${PREFIX} Running task on cluster=${ECS_CLUSTER}"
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
