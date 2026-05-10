# GitHub Actions OIDC provider (singleton in this account) plus the two roles
# that drive PR plans and test deploys. The first apply creates these from a
# developer SSO session — CI cannot bootstrap its own role.

module "iam_oidc_github" {
  source = "../../modules/iam_oidc_github"
}

# PR plan role: read-only against state, no ECR, no apply.
module "iam_pr_plan_role" {
  source = "../../modules/iam_github_role"

  role_name        = "github-actions-pr-plan"
  role_description = "GitHub Actions OIDC role for ci-pr.yml: terraform plan against the test env, no apply, no ECR push."

  oidc_provider_arn = module.iam_oidc_github.provider_arn

  sub_claims = ["repo:${var.github_org}/${var.github_repo}:pull_request"]

  # ReadOnlyAccess is the day-1 baseline for plan; tighten when we know the
  # exact set of read calls Terraform actually issues.
  managed_policy_arns = ["arn:aws:iam::aws:policy/ReadOnlyAccess"]

  state_bucket_arn  = local.state_bucket_arn
  state_key_prefix  = "envs/${local.env}/"
  state_kms_key_arn = local.central_cmk_arn
  state_read_only   = true

  ecr_repo_arns = []
}

# Deploy-test role: full deploy + ECR push + state read/write.
module "iam_deploy_test_role" {
  source = "../../modules/iam_github_role"

  role_name        = "github-actions-deploy-test"
  role_description = "GitHub Actions OIDC role for deploy-test.yml: ECR push, ECS deploy, Route53/ACM/Secrets writes against the test env."

  oidc_provider_arn = module.iam_oidc_github.provider_arn

  # GitHub OIDC: when a job declares `environment: test`, the `sub` claim
  # becomes `repo:<org>/<repo>:environment:<name>` regardless of branch.
  # Binding the role to the environment (rather than to the master ref)
  # makes the GitHub Environment the security boundary — required-reviewer
  # gates on the environment then become real authorization controls.
  # The workflow itself still pushes only on master via its `on:` filter.
  sub_claims = ["repo:${var.github_org}/${var.github_repo}:environment:test"]

  # AdministratorAccess until we tighten (plan §8.5 acknowledges the temporary
  # broad grant; the role is scoped by sub_claim so only the `test`
  # GitHub Environment can assume it).
  managed_policy_arns = ["arn:aws:iam::aws:policy/AdministratorAccess"]

  state_bucket_arn  = local.state_bucket_arn
  state_key_prefix  = "envs/${local.env}/"
  state_kms_key_arn = local.central_cmk_arn
  state_read_only   = false

  ecr_repo_arns = [module.ecr.repository_arn]
}
