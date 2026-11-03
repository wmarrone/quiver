#!/bin/sh
# Read-only IAM simulator for AC 25 and AC 27. Prints pass or fail. Does not change AWS.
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
sim() {
  aws iam simulate-principal-policy --output json --policy-source-arn "$1" --action-names "$2" --resource-arns "$3" "${@:4}"
}
decision() {
  printf '%s' "$1" | sed -n 's/.*"EvalDecision"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1
}
is_allowed() {
  if [ "$(decision "$1")" != allowed ]; then ok=0; fi
}
not_allowed() {
  if [ "$(decision "$1")" = allowed ]; then ok=0; fi
}
tagged() {
  sim "$1" "$2" "${clone}" --context-entries \
    "ContextKeyName=aws:ResourceTag/quiver:sanitize-clone,ContextKeyValues=true,ContextKeyType=string" \
    "ContextKeyName=aws:TagKeys,ContextKeyValues=$3,ContextKeyType=string"
}
# DescribeTasks is allowed on the sanitize cluster. The reaper calls it with include TAGS.
# ListTagsForResource is not granted.
is_allowed "$(sim "${reaper}" ecs:DescribeTasks '*' --context-entries "ContextKeyName=ecs:cluster,ContextKeyValues=${cluster},ContextKeyType=string")"
not_allowed "$(sim "${reaper}" ecs:ListTagsForResource '*')"
is_allowed "$(sim "${reaper}" ecs:StopTask 'arn:aws:ecs:*:*:task/*/*' --context-entries "ContextKeyName=ecs:cluster,ContextKeyValues=${cluster},ContextKeyType=string" "ContextKeyName=aws:ResourceTag/quiver:sanitize-run,ContextKeyValues=true,ContextKeyType=string")"
not_allowed "$(sim "${reaper}" ecs:StopTask 'arn:aws:ecs:*:*:task/*/*')"
is_allowed "$(sim "${operator}" ecs:TagResource 'arn:aws:ecs:*:*:task/*/*' --context-entries "ContextKeyName=ecs:CreateAction,ContextKeyValues=RunTask,ContextKeyType=string")"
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
