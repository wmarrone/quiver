#!/bin/sh
# Read-only IAM simulator for AC 25 and AC 27. Prints pass or fail. Does not change AWS.
# SANITIZE_REAPER_TASK_ROLE_ARN and SANITIZE_OPERATOR_ROLE_ARN name the roles. No account id is written.
set -eu
result=fail
finish() {
  printf '%s\n' "policy-simulator: ${result}"
  exit_code=1
  if [ "${result}" = pass ]; then exit_code=0; fi
  exit "${exit_code}"
}
trap finish EXIT
reaper="${SANITIZE_REAPER_TASK_ROLE_ARN:?set SANITIZE_REAPER_TASK_ROLE_ARN}"
operator="${SANITIZE_OPERATOR_ROLE_ARN:?set SANITIZE_OPERATOR_ROLE_ARN}"
cluster="${SANITIZE_ECS_CLUSTER_ARN:?set SANITIZE_ECS_CLUSTER_ARN}"
sim() {
  aws iam simulate-principal-policy --output json --policy-source-arn "$1" --action-names "$2" --resource-arns "$3" "${@:4}"
}
decision() {
  printf '%s' "$1" | sed -n 's/.*"EvalDecision"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1
}
described=$(sim "${reaper}" ecs:DescribeTasks '*' --context-entries "ContextKeyName=ecs:cluster,ContextKeyValues=${cluster},ContextKeyType=string")
tags=$(sim "${reaper}" ecs:ListTagsForResource '*')
stopped=$(sim "${reaper}" ecs:StopTask "arn:aws:ecs:*:*:task/*/*" --context-entries "ContextKeyName=ecs:cluster,ContextKeyValues=${cluster},ContextKeyType=string" "ContextKeyName=aws:ResourceTag/quiver:sanitize-run,ContextKeyValues=true,ContextKeyType=string")
other=$(sim "${reaper}" ecs:StopTask "arn:aws:ecs:*:*:task/*/*")
created=$(sim "${operator}" ecs:TagResource "arn:aws:ecs:*:*:task/*/*" --context-entries "ContextKeyName=ecs:CreateAction,ContextKeyValues=RunTask,ContextKeyType=string")
if [ "$(decision "${described}")" = allowed ] \
  && [ "$(decision "${tags}")" != allowed ] \
  && [ "$(decision "${stopped}")" = allowed ] \
  && [ "$(decision "${other}")" != allowed ] \
  && [ "$(decision "${created}")" = allowed ]
then
  result=pass
fi
