# modules/iam_github_role

One IAM role assumable by a GitHub Actions workflow via the OIDC provider built by `modules/iam_oidc_github`. Trust is pinned to specific `sub` claims and the state-bucket access is scoped to a single env's S3 key prefix.

## What it builds

- `aws_iam_role` with a web-identity trust policy that requires:
  - `aud == sts.amazonaws.com`
  - `sub` matching one of `var.sub_claims` (StringLike — wildcards OK for tag patterns)
  - an optional `job_workflow_ref` claim (StringLike). Null omits it. The value has no `repo:` prefix.
- Attached managed policies (e.g. `ReadOnlyAccess`, `AdministratorAccess`) — **broad managed policies are intentional for day-1; tightening is tracked as day-2**
- Optional inline policies (`var.inline_policies`)
- Inline `state-access` policy: `s3:Get/List` (and optionally `s3:Put/Delete`) on `<state_bucket>/<state_key_prefix>*` plus the matching KMS actions
- Optional inline `ecr-push-pull` policy when `ecr_repo_arns` is non-empty

## Inputs (highlights)

| Variable              | Notes                                                                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `role_name`           | Must be unique in the account                                                                                                                  |
| `oidc_provider_arn`   | From `modules/iam_oidc_github` or `aws_iam_openid_connect_provider` data source                                                                |
| `sub_claims`          | At least one (validated). Use exact strings for branches/PRs, wildcards for tag patterns                                                       |
| `job_workflow_ref`    | Optional. Null omits the claim. No `repo:` prefix. StringLike, so a tag wildcard is legal                                                      |
| `managed_policy_arns` | `["arn:aws:iam::aws:policy/ReadOnlyAccess"]` for a read-only role; `["arn:aws:iam::aws:policy/AdministratorAccess"]` for deploy (TBD: tighten) |
| `state_bucket_arn`    | The bootstrap state bucket                                                                                                                     |
| `state_key_prefix`    | e.g. `envs/test/` (trailing slash required, validated)                                                                                         |
| `state_kms_key_arn`   | Central CMK                                                                                                                                    |
| `state_read_only`     | `true` for a read-only role, `false` for deploy                                                                                                |
| `ecr_repo_arns`       | Pass `[ecr.repository_arn]` for deploy; `[]` otherwise                                                                                         |

## Outputs

`role_arn`, `role_name`.

## Usage example (env composition)

```hcl
module "github_oidc" {
  source = "../../modules/iam_oidc_github"
}

module "github_role_deploy_test" {
  source              = "../../modules/iam_github_role"
  role_name           = "github-actions-deploy-test"
  oidc_provider_arn   = module.github_oidc.provider_arn
  # The repository OIDC subject customization includes ["repo","context","ref"].
  # The environment-only subject is removed.
  sub_claims = [
    "repo:arrow-audiology/quiver:environment:test:ref:refs/heads/master",
  ]
  managed_policy_arns = ["arn:aws:iam::aws:policy/AdministratorAccess"]
  state_bucket_arn    = "arn:aws:s3:::quiver-tfstate-mgmt-us-east-2"
  state_key_prefix    = "envs/test/"
  state_kms_key_arn   = local.central_cmk
  ecr_repo_arns       = [module.ecr.repository_arn]
}
```

## Why `AdministratorAccess` for deploy roles (for now)

The deploy role legitimately needs to manage VPC, ALB, ECS, Aurora, Cognito, ACM, Route53 records, IAM roles for tasks, KMS use, S3, CloudWatch, and CloudFront across two regions (`us-east-2` for everything, `us-east-1` for CloudFront ACM). Building a least-privilege policy that covers that surface is multiple days of careful work, and getting it wrong silently breaks deploys.

Mitigations in place today:

- **SCPs** lock the HIPAA-Production account to `us-east-2` / `us-west-2` (plus `us-east-1` for CloudFront ACM via the org region-deny exception).
- **OIDC trust** is pinned to the role's `sub_claims` — only a token whose subject matches one of those patterns can assume the role.
- **State bucket** access is scoped by prefix (this module).
- **ECR push** is scoped to the specific repo ARN (this module).
- **CloudTrail** captures every action (org-wide trail to AA-Security-Audit).

Tightening is tracked in [.cursor/plans/00_aws-github-cicd-infra_32eaab02.plan.md](../../../.cursor/plans/00_aws-github-cicd-infra_32eaab02.plan.md) as a future hardening pass once the env compositions stabilise and we know exactly which actions Terraform actually invokes.

## Region scoping (deferred)

A common ask is to attach `Condition: { StringEquals: { aws:RequestedRegion: ["us-east-2", "us-east-1"] } }` to the deploy role to belt-and-brace the SCPs. AWS-managed policies (`AdministratorAccess`) don't accept conditions. Replicating the policy inline just to add a condition is a maintenance liability with marginal upside given the SCP. Revisit when (if) we move off `AdministratorAccess`.
