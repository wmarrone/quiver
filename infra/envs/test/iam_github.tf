# GitHub Actions OIDC provider (singleton in this account) plus the deploy-test
# role. The first apply creates these from a developer SSO session — CI cannot
# bootstrap its own role.
#
# There is no pull-request plan role. ci-pr.yml never assumed one, and a role
# trusted for `pull_request` with ReadOnlyAccess could be assumed from a
# same-repo pull request before review. The next apply of this composition
# destroys github-actions-pr-plan if it is still in state.

module "iam_oidc_github" {
  source = "../../modules/iam_oidc_github"
}

# Deploy-test role: full deploy + ECR push + state read/write.
module "iam_deploy_test_role" {
  source = "../../modules/iam_github_role"

  role_name        = "github-actions-deploy-test"
  role_description = "GitHub Actions OIDC role for deploy-test.yml: ECR push, ECS deploy, Route53/ACM/Secrets writes against the test env."

  oidc_provider_arn = module.iam_oidc_github.provider_arn

  # The environment-only subject is temporary. Remove it in a follow-up after
  # the repo OIDC subject customization includes ["repo","context","ref"].
  # Until then GitHub still issues `repo:<org>/<repo>:environment:test`, so
  # the ref-scoped subject would not match a token from today's provider.
  # Do not opt this repo/org in to GitHub immutable OIDC subjects, or rename/transfer
  # the repo, without updating these patterns (sub becomes repo:arrow-audiology@<id>/quiver@<id>:...).
  sub_claims = [
    "repo:${var.github_org}/${var.github_repo}:environment:test",
    "repo:${var.github_org}/${var.github_repo}:environment:test:ref:refs/heads/master",
  ]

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
