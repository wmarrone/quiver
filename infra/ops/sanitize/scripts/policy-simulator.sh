#!/usr/bin/env bash
# Read-only IAM simulator. Prints pass only when every case passed. Does not change AWS.
# Set the role ARNs and one sanitize clone cluster ARN. No account id is written here.
set -eu
result=fail
ok=1
finish() {
  printf '%s\n' "policy-simulator: ${result}"
  exit_code=1
  if [ "${result}" = pass ]; then exit_code=0; fi
  exit "${exit_code}"
}
trap finish EXIT
reaper="${SANITIZE_REAPER_TASK_ROLE_ARN:?set SANITIZE_REAPER_TASK_ROLE_ARN}"
operator="${SANITIZE_OPERATOR_ROLE_ARN:?set SANITIZE_OPERATOR_ROLE_ARN}"
job="${SANITIZE_JOB_ROLE_ARN:?set SANITIZE_JOB_ROLE_ARN}"
ci="${SANITIZE_CI_ROLE_ARN:?set SANITIZE_CI_ROLE_ARN}"
release="${SANITIZE_RELEASE_ROLE_ARN:?set SANITIZE_RELEASE_ROLE_ARN}"
cluster="${SANITIZE_ECS_CLUSTER_ARN:?set SANITIZE_ECS_CLUSTER_ARN}"
clone="${SANITIZE_CLONE_CLUSTER_ARN:?set SANITIZE_CLONE_CLUSTER_ARN}"
parameter="${SANITIZE_DEPLOYED_RELEASE_PARAMETER_ARN:?set SANITIZE_DEPLOYED_RELEASE_PARAMETER_ARN}"
repository="${SANITIZE_REPOSITORY_ARN:?set SANITIZE_REPOSITORY_ARN}"
audit="${SANITIZE_AUDIT_LOG_GROUP_ARN:?set SANITIZE_AUDIT_LOG_GROUP_ARN}"
for role in "${reaper}" "${operator}" "${job}" "${ci}" "${release}"; do
  aws iam get-role --role-name "${role##*/}" >/dev/null
done
sim() {
  principal="$1"
  action="$2"
  resource="$3"
  shift 3
  aws iam simulate-principal-policy --output json \
    --policy-source-arn "${principal}" \
    --action-names "${action}" \
    --resource-arns "${resource}" \
    --context-entries "ContextKeyName=aws:RequestedRegion,ContextKeyValues=us-east-2,ContextKeyType=string" \
    "$@"
}
decision() {
  printf '%s' "$1" | sed -n 's/.*"EvalDecision"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1
}
is_allowed() {
  if [ "$(decision "$1")" != allowed ]; then ok=0; fi
}
not_allowed() {
  case "$(decision "$1")" in
    explicitDeny|implicitDeny) ;;
    *) ok=0 ;;
  esac
}
tagged() {
  sim "$1" "$2" "${clone}" --context-entries \
    "ContextKeyName=aws:ResourceTag/quiver:sanitize-clone,ContextKeyValues=true,ContextKeyType=string" \
    "ContextKeyName=aws:TagKeys,ContextKeyValues=$3,ContextKeyType=string"
}
# DescribeTasks is allowed on the sanitize cluster. The reaper calls it with include TAGS.
# ListTagsForResource is not granted to the reaper.
is_allowed "$(sim "${reaper}" ecs:DescribeTasks '*' --context-entries "ContextKeyName=ecs:cluster,ContextKeyValues=${cluster},ContextKeyType=string")"
not_allowed "$(sim "${reaper}" ecs:ListTagsForResource '*')"
not_allowed "$(sim "${reaper}" ssm:GetParameter "${parameter}")"
not_allowed "$(sim "${reaper}" ecr:DescribeImages "${repository}")"
not_allowed "$(sim "${reaper}" ecs:DescribeTaskDefinition '*')"
not_allowed "$(sim "${reaper}" logs:PutLogEvents "${audit}:log-stream:run/*")"
is_allowed "$(sim "${reaper}" logs:PutLogEvents "${audit}:log-stream:reap/*")"
is_allowed "$(sim "${reaper}" ecs:StopTask 'arn:aws:ecs:*:*:task/*/*' --context-entries "ContextKeyName=ecs:cluster,ContextKeyValues=${cluster},ContextKeyType=string" "ContextKeyName=aws:ResourceTag/quiver:sanitize-run,ContextKeyValues=true,ContextKeyType=string")"
not_allowed "$(sim "${reaper}" ecs:StopTask 'arn:aws:ecs:*:*:task/*/*')"
is_allowed "$(sim "${operator}" ecs:TagResource 'arn:aws:ecs:*:*:task/*/*' --context-entries "ContextKeyName=ecs:CreateAction,ContextKeyValues=RunTask,ContextKeyType=string")"
# Untagged RunTask is denied. A tagged RunTask names the cluster, both request tags, and the tag keys.
not_allowed "$(sim "${operator}" ecs:RunTask 'arn:aws:ecs:*:*:task-definition/quiver-sanitize:*' --context-entries "ContextKeyName=ecs:cluster,ContextKeyValues=${cluster},ContextKeyType=string")"
is_allowed "$(sim "${operator}" ecs:RunTask 'arn:aws:ecs:*:*:task-definition/quiver-sanitize:*' --context-entries "ContextKeyName=ecs:cluster,ContextKeyValues=${cluster},ContextKeyType=string" "ContextKeyName=aws:RequestTag/quiver:sanitize-run,ContextKeyValues=true,ContextKeyType=string" "ContextKeyName=aws:RequestTag/quiver:run-id,ContextKeyValues=20261028-abcd1234,ContextKeyType=string" "ContextKeyName=aws:TagKeys,ContextKeyValues=quiver:sanitize-run,ContextKeyType=string" "ContextKeyName=aws:TagKeys,ContextKeyValues=quiver:run-id,ContextKeyType=string")"
is_allowed "$(sim "${job}" ecs:ListTagsForResource 'arn:aws:ecs:*:*:task/quiver-sanitize/*' --context-entries "ContextKeyName=ecs:cluster,ContextKeyValues=${cluster},ContextKeyType=string")"
not_allowed "$(sim "${job}" ecs:ListTagsForResource '*')"
for role in "${operator}" "${job}"; do
  is_allowed "$(sim "${role}" ssm:GetParameter "${parameter}")"
  not_allowed "$(sim "${role}" ssm:GetParameter 'arn:aws:ssm:*:*:parameter/other')"
  is_allowed "$(sim "${role}" ecr:DescribeImages "${repository}")"
  not_allowed "$(sim "${role}" ecr:DescribeImages 'arn:aws:ecr:*:*:repository/other')"
done
# An existing clone accepts only quiver:ttl from the run role.
is_allowed "$(tagged "${job}" rds:AddTagsToResource quiver:ttl)"
not_allowed "$(tagged "${job}" rds:AddTagsToResource quiver:run-id)"
not_allowed "$(tagged "${job}" rds:AddTagsToResource quiver:sanitize-clone)"
not_allowed "$(sim "${job}" rds:RemoveTagsFromResource "${clone}")"
for role in "${ci}" "${release}" "${operator}" "${reaper}"; do
  not_allowed "$(tagged "${role}" rds:AddTagsToResource quiver:ttl)"
  not_allowed "$(sim "${role}" rds:RemoveTagsFromResource "${clone}")"
done
if [ "${ok}" = 1 ]; then result=pass; fi
