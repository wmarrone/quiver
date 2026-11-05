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
is_allowed "$(sim "${operator}" ecs:RunTask 'arn:aws:ecs:*:*:task-definition/quiver-sanitize:*' --context-entries "ContextKeyName=ecs:cluster,ContextKeyValues=${cluster},ContextKeyType=string" "ContextKeyName=aws:RequestTag/quiver:sanitize-run,ContextKeyValues=true,ContextKeyType=string" "ContextKeyName=aws:RequestTag/quiver:run-id,ContextKeyValues=20261028-abcd1234,ContextKeyType=string" "ContextKeyName=aws:TagKeys,ContextKeyValues=quiver:sanitize-run,quiver:run-id,ContextKeyType=stringList")"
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
# AC 30. The identity policy allows SetRepositoryPolicy, so the result is the
# repository policy. After apply #1 that policy is the one on the repository.
# Before that, the script builds the same Deny from ecr_policy.tf.
# aws:PrincipalArn is passed explicitly. The simulator does not infer it.
applier_pattern="${SANITIZE_APPLIER_ARN_PATTERN:?set SANITIZE_APPLIER_ARN_PATTERN}"
applier_caller="${SANITIZE_APPLIER_CALLER_ARN:?set SANITIZE_APPLIER_CALLER_ARN}"
repo_root="$(cd "$(dirname "$0")/../../../.." && pwd)"
policy_dir="$(mktemp -d)"
python3 - "${policy_dir}/identity.json" <<'PY'
import json, sys
doc = {
    "Version": "2012-10-17",
    "Statement": [{
        "Effect": "Allow",
        "Action": "ecr:SetRepositoryPolicy",
        "Resource": "*",
    }],
}
with open(sys.argv[1], "w", encoding="utf-8") as handle:
    handle.write(json.dumps([json.dumps(doc)]))
PY
repo_name="${repository##*/}"
deployed="$(aws ecr get-repository-policy --repository-name "${repo_name}" --query policyText --output text 2>/dev/null || true)"
if printf '%s' "${deployed}" | grep -q 'SetRepositoryPolicy'; then
  printf '%s\n' "${deployed}" > "${policy_dir}/resource.json"
else
  python3 - "${repo_root}/infra/envs/sanitize/ecr_policy.tf" "${applier_pattern}" "${policy_dir}" <<'PY'
import json, re, sys
from pathlib import Path
text = Path(sys.argv[1]).read_text(encoding="utf-8")
pattern, directory = sys.argv[2], Path(sys.argv[3])
match = re.search(r"ecr_admin_actions = \[(.*?)\]", text, re.S)
actions = re.findall(r'"(ecr:[A-Za-z]+)"', match.group(1) if match else "")
if "ecr:SetRepositoryPolicy" not in actions:
    raise SystemExit("ecr_admin_actions is missing SetRepositoryPolicy")
resource = {
    "Version": "2012-10-17",
    "Statement": [{
        "Sid": "DenyRepoAdminExceptApplier",
        "Effect": "Deny",
        "Principal": "*",
        "Action": actions,
        "Resource": "*",
        "Condition": {"ArnNotLike": {"aws:PrincipalArn": pattern}},
    }],
}
(directory / "resource.json").write_text(json.dumps(resource), encoding="utf-8")
PY
fi
sim_custom() {
  aws iam simulate-custom-policy --output json \
    --policy-input-list "file://${policy_dir}/identity.json" \
    --resource-policy "file://${policy_dir}/resource.json" \
    --action-names ecr:SetRepositoryPolicy \
    --resource-arns "${repository}" \
    --caller-arn "$1" \
    --context-entries "ContextKeyName=aws:PrincipalArn,ContextKeyValues=$1,ContextKeyType=string"
}
is_allowed "$(sim_custom "${applier_caller}")"
not_allowed "$(sim_custom "${release}")"
rm -rf "${policy_dir}"
if [ "${ok}" = 1 ]; then result=pass; fi
