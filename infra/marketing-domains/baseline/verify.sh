#!/usr/bin/env bash
# QVR-169 acceptance checks that need only Mark's admin access (no bot key).
#
#   AC1  moves, deletes and IAM are explicitly denied
#   AC2  intended Route 53 / cost-read work is allowed
#   AC5  no console login, at most one key (exactly one once Mark has made it)
#   AC6  the alert plumbing cannot be silenced
#   AC3  (plumbing only) rule enabled, topic subscription confirmed
#
# Uses iam:SimulatePrincipalPolicy, so it exercises the real attached policies
# without using or needing the access key. AC4 and the end-to-end AC3 email
# test are manual; see ../README.md.
#
# Account IDs are held in memory and never printed.
set -euo pipefail

PROFILE="${MANAGEMENT_AWS_PROFILE:-aa-management}"
HERE="$(cd "$(dirname "$0")" && pwd)"
TF="terraform -chdir=$HERE"

ACCOUNT_ID="$(terraform -chdir="$HERE/../account" output -raw domains_account_id)"
USER_ARN="$($TF output -raw bot_user_arn)"
TOPIC_ARN="$($TF output -raw alert_topic_arn)"
RULE_NAME="$($TF output -raw alert_rule_name)"
USER_NAME="$($TF output -raw bot_user_name)"

CREDS="$(aws sts assume-role --profile "$PROFILE" \
  --role-arn "arn:aws:iam::${ACCOUNT_ID}:role/OrganizationAccountAccessRole" \
  --role-session-name qvr169-verify \
  --query 'Credentials.[AccessKeyId,SecretAccessKey,SessionToken]' --output text)"
read -r AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN <<<"$CREDS"
export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_REGION=us-east-1 AWS_PAGER=""
unset AWS_PROFILE

fail=0
pass() { printf '  PASS  %s\n' "$1"; }
bad()  { printf '  FAIL  %s\n' "$1"; fail=1; }

# decision <action> -> allowed | implicitDeny | explicitDeny
decision() {
  aws iam simulate-principal-policy --policy-source-arn "$USER_ARN" \
    --action-names "$1" --resource-arns '*' \
    --query 'EvaluationResults[0].EvalDecision' --output text
}

expect_explicit_deny() {
  local d; d="$(decision "$1")"
  [[ "$d" == "explicitDeny" ]] && pass "$1 explicitly denied" || bad "$1 expected explicitDeny, got $d"
}
expect_allowed() {
  local d; d="$(decision "$1")"
  [[ "$d" == "allowed" ]] && pass "$1 allowed" || bad "$1 expected allowed, got $d"
}

echo "AC1  moves, deletes, IAM denied"
for a in route53domains:RetrieveDomainAuthCode route53domains:DisableDomainTransferLock \
         route53domains:TransferDomainToAnotherAwsAccount \
         route53domains:CancelDomainTransferToAnotherAwsAccount \
         route53domains:PushDomain route53domains:DeleteDomain \
         iam:CreateUser iam:CreateAccessKey; do expect_explicit_deny "$a"; done

echo "AC2  intended work allowed"
for a in route53domains:ListDomains route53domains:CheckDomainAvailability \
         route53domains:RegisterDomain route53domains:TransferDomain \
         route53:ListHostedZones route53:ChangeResourceRecordSets \
         ce:GetCostAndUsage; do expect_allowed "$a"; done

echo "AC6  alert plumbing cannot be silenced"
for a in events:DisableRule events:RemoveTargets events:DeleteRule events:PutTargets \
         sns:Unsubscribe sns:DeleteTopic sns:SetTopicAttributes \
         cloudtrail:StopLogging cloudtrail:DeleteTrail budgets:ModifyBudget; do expect_explicit_deny "$a"; done

echo "AC5  no console login, key count"
if aws iam get-login-profile --user-name "$USER_NAME" >/dev/null 2>&1; then
  bad "login profile exists (console password set)"
else
  pass "no login profile"
fi
KEYS="$(aws iam list-access-keys --user-name "$USER_NAME" \
  --query "length(AccessKeyMetadata[?Status=='Active'])" --output text)"
case "$KEYS" in
  1) pass "exactly one active access key" ;;
  0) echo "  NOTE  no access key yet (Mark creates it in the console)" ;;
  *) bad "$KEYS active access keys; expected exactly one" ;;
esac

echo "AC3  alert plumbing"
STATE="$(aws events describe-rule --name "$RULE_NAME" --query State --output text)"
[[ "$STATE" == "ENABLED" ]] && pass "rule ENABLED" || bad "rule state is $STATE"
SUBS="$(aws sns list-subscriptions-by-topic --topic-arn "$TOPIC_ARN" \
  --query "Subscriptions[?Protocol=='email'].SubscriptionArn" --output text)"
if [[ "$SUBS" == "PendingConfirmation" ]]; then
  bad "email subscription still pending: click the SNS confirmation email"
elif [[ -n "$SUBS" ]]; then
  pass "email subscription confirmed"
else
  bad "no email subscription"
fi
# A member account cannot see the organization trail through the API, so check
# it from the management account. It must be an organization trail, multi-region
# (so it covers us-east-1), and logging. Whether events really arrive for this
# account is proven by the manual AC3 email test, not here.
ORG_TRAIL_OK="$(env -u AWS_ACCESS_KEY_ID -u AWS_SECRET_ACCESS_KEY -u AWS_SESSION_TOKEN \
  aws cloudtrail describe-trails --profile "$PROFILE" --region us-east-2 \
  --query "length(trailList[?IsOrganizationTrail==\`true\` && IsMultiRegionTrail==\`true\`])" --output text)"
if [[ "${ORG_TRAIL_OK:-0}" -ge 1 ]]; then
  pass "an organization trail is multi-region (covers us-east-1)"
else
  bad "no multi-region organization trail: add an account trail in us-east-1"
fi

echo
[[ $fail -eq 0 ]] && echo "All checks passed." || { echo "Some checks failed."; exit 1; }
