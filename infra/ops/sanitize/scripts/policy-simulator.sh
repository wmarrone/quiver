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
ecs_region="${cluster#arn:aws:ecs:}"
ecs_region="${ecs_region%%:*}"
ecs_account="${cluster#arn:aws:ecs:${ecs_region}:}"
ecs_account="${ecs_account%%:*}"
# Concrete task and family ARNs. A wildcard region or account does not match the policy resource.
sanitize_task="arn:aws:ecs:${ecs_region}:${ecs_account}:task/quiver-sanitize/simulator"
sanitize_family="arn:aws:ecs:${ecs_region}:${ecs_account}:task-definition/quiver-sanitize:1"
parameter="${SANITIZE_DEPLOYED_RELEASE_PARAMETER_ARN:?set SANITIZE_DEPLOYED_RELEASE_PARAMETER_ARN}"
repository="${SANITIZE_REPOSITORY_ARN:?set SANITIZE_REPOSITORY_ARN}"
audit="${SANITIZE_AUDIT_LOG_GROUP_ARN:?set SANITIZE_AUDIT_LOG_GROUP_ARN}"
task_log="${SANITIZE_TASK_LOG_GROUP_ARN:?set SANITIZE_TASK_LOG_GROUP_ARN}"
for role in "${reaper}" "${operator}" "${job}" "${ci}" "${release}"; do
  aws iam get-role --role-name "${role##*/}" >/dev/null
done
sim() {
  principal="$1"
  action="$2"
  resource="$3"
  shift 3
  # One --context-entries list. A second flag replaces aws:RequestedRegion, and
  # the organization policy then denies the call.
  aws iam simulate-principal-policy --output json \
    --policy-source-arn "${principal}" \
    --action-names "${action}" \
    --resource-arns "${resource}" \
    --context-entries \
      "ContextKeyName=aws:RequestedRegion,ContextKeyValues=us-east-2,ContextKeyType=string" \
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
  sim "$1" "$2" "${clone}" \
    "ContextKeyName=aws:ResourceTag/quiver:sanitize-clone,ContextKeyValues=true,ContextKeyType=string" \
    "ContextKeyName=aws:TagKeys,ContextKeyValues=$3,ContextKeyType=string"
}
# DescribeTasks is allowed on the sanitize cluster. The reaper calls it with include TAGS.
# ListTagsForResource is not granted to the reaper.
is_allowed "$(sim "${reaper}" ecs:DescribeTasks '*' "ContextKeyName=ecs:cluster,ContextKeyValues=${cluster},ContextKeyType=string")"
not_allowed "$(sim "${reaper}" ecs:ListTagsForResource '*')"
not_allowed "$(sim "${reaper}" ssm:GetParameter "${parameter}")"
not_allowed "$(sim "${reaper}" ecr:DescribeImages "${repository}")"
not_allowed "$(sim "${reaper}" ecs:DescribeTaskDefinition '*')"
not_allowed "$(sim "${reaper}" logs:PutLogEvents "${audit}:log-stream:run/*")"
is_allowed "$(sim "${reaper}" logs:PutLogEvents "${audit}:log-stream:reap/*")"
is_allowed "$(sim "${reaper}" ecs:StopTask "${sanitize_task}" "ContextKeyName=ecs:cluster,ContextKeyValues=${cluster},ContextKeyType=string" "ContextKeyName=aws:ResourceTag/quiver:sanitize-run,ContextKeyValues=true,ContextKeyType=string")"
not_allowed "$(sim "${reaper}" ecs:StopTask "${sanitize_task}")"
is_allowed "$(sim "${operator}" ecs:TagResource "${sanitize_task}" "ContextKeyName=ecs:CreateAction,ContextKeyValues=RunTask,ContextKeyType=string" "ContextKeyName=aws:TagKeys,ContextKeyValues=quiver:sanitize-run,quiver:run-id,ContextKeyType=stringList")"
# Untagged RunTask is denied. A tagged RunTask names the cluster, both request tags, and the tag keys.
not_allowed "$(sim "${operator}" ecs:RunTask "${sanitize_family}" "ContextKeyName=ecs:cluster,ContextKeyValues=${cluster},ContextKeyType=string")"
is_allowed "$(sim "${operator}" ecs:RunTask "${sanitize_family}" "ContextKeyName=ecs:cluster,ContextKeyValues=${cluster},ContextKeyType=string" "ContextKeyName=aws:RequestTag/quiver:sanitize-run,ContextKeyValues=true,ContextKeyType=string" "ContextKeyName=aws:RequestTag/quiver:run-id,ContextKeyValues=20261028-abcd1234,ContextKeyType=string" "ContextKeyName=aws:TagKeys,ContextKeyValues=quiver:sanitize-run,quiver:run-id,ContextKeyType=stringList")"
# QVR-256 `status` and `stop`. The policy names the task ARN pattern for DescribeTasks, not "*".
# The first case is the check that AWS honors a resource-level DescribeTasks. If it is denied,
# the fallback is the reaper's Resource "*" with ecs:cluster, registered under R8.7.
is_allowed "$(sim "${operator}" ecs:DescribeTasks "${sanitize_task}" "ContextKeyName=ecs:cluster,ContextKeyValues=${cluster},ContextKeyType=string")"
not_allowed "$(sim "${operator}" ecs:DescribeTasks "${sanitize_task}")"
# Stop needs the cluster and the run tag. An untagged task (the reaper task) is refused.
is_allowed "$(sim "${operator}" ecs:StopTask "${sanitize_task}" "ContextKeyName=ecs:cluster,ContextKeyValues=${cluster},ContextKeyType=string" "ContextKeyName=aws:ResourceTag/quiver:sanitize-run,ContextKeyValues=true,ContextKeyType=string")"
not_allowed "$(sim "${operator}" ecs:StopTask "${sanitize_task}" "ContextKeyName=ecs:cluster,ContextKeyValues=${cluster},ContextKeyType=string")"
not_allowed "$(sim "${operator}" ecs:ExecuteCommand "${sanitize_task}" "ContextKeyName=ecs:cluster,ContextKeyValues=${cluster},ContextKeyType=string")"
# Reads reach the task's own streams and the run audit streams, not the reaper's.
is_allowed "$(sim "${operator}" logs:GetLogEvents "${task_log}:log-stream:sanitize/sanitize/simulator")"
is_allowed "$(sim "${operator}" logs:GetLogEvents "${audit}:log-stream:run/20261028-abcd1234")"
not_allowed "$(sim "${operator}" logs:GetLogEvents "${task_log}:log-stream:reaper/reaper/simulator")"
# The stop record is writable on stop streams only. The operator never writes a run stream.
is_allowed "$(sim "${operator}" logs:PutLogEvents "${audit}:log-stream:stop/20261028-abcd1234/1")"
not_allowed "$(sim "${operator}" logs:PutLogEvents "${audit}:log-stream:run/20261028-abcd1234")"
# ListTagsForResource does not send ecs:cluster. The task ARN is the scope.
is_allowed "$(sim "${job}" ecs:ListTagsForResource "${sanitize_task}")"
not_allowed "$(sim "${job}" ecs:ListTagsForResource '*')"
for role in "${operator}" "${job}"; do
  is_allowed "$(sim "${role}" ssm:GetParameter "${parameter}")"
  not_allowed "$(sim "${role}" ssm:GetParameter 'arn:aws:ssm:*:*:parameter/other')"
  is_allowed "$(sim "${role}" ecr:DescribeImages "${repository}")"
  not_allowed "$(sim "${role}" ecr:DescribeImages 'arn:aws:ecr:*:*:repository/other')"
done
# Renewal of a tagged clone may send only quiver:ttl.
is_allowed "$(tagged "${job}" rds:AddTagsToResource quiver:ttl)"
# Restore's nested AddTags sends the three clone keys and neither request nor resource tag.
is_allowed "$(sim "${job}" rds:AddTagsToResource "${clone}" "ContextKeyName=aws:TagKeys,ContextKeyValues=quiver:sanitize-clone,quiver:run-id,quiver:ttl,ContextKeyType=stringList")"
# A key outside those three is denied.
not_allowed "$(tagged "${job}" rds:AddTagsToResource quiver:other)"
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
# An attached repository policy omits Resource. The simulator skips a statement
# without one, so this temp copy names the repository. AWS is not changed.
python3 - "${policy_dir}/resource.json" "${repository}" <<'PY'
import json, sys
path, repository = sys.argv[1], sys.argv[2]
document = json.loads(open(path, encoding="utf-8").read())
for statement in document.get("Statement") or []:
    if not statement.get("Resource"):
        statement["Resource"] = repository
with open(path, "w", encoding="utf-8") as handle:
    json.dump(document, handle)
PY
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
