# GitHub Actions OIDC role for prod deploys.
#
# AWS allows exactly ONE OIDC provider per (account, issuer URL); the provider
# was created by envs/test on its first apply. This composition reuses it via a
# data source instead of declaring it a second time (which would fail with
# EntityAlreadyExists). See infra/modules/iam_oidc_github/README.md.
#
# Only one role here: github-actions-deploy-prod. PR CI plans against test only
# (the github-actions-pr-plan role lives in envs/test), so we don't need a
# read-only equivalent in this composition.
#
# Trust is bound to the GitHub `production` environment, NOT a tag pattern.
# When a workflow job declares `environment: production`, GitHub overrides the
# OIDC `sub` claim to `repo:<org>/<repo>:environment:production` regardless of
# which ref triggered the run. A trust pinned to `refs/tags/v*` would never
# match because that's not what the token actually carries. "Only `v*` tags
# can deploy to prod" is enforced by release-prod.yml's `on: push: tags: ['v*']`
# filter (layer 1) plus the required-reviewer rule on the `production` env
# (layer 2) — OIDC trust (layer 4) just matches what the token sends.

data "aws_iam_openid_connect_provider" "github" {
  url = "https://token.actions.githubusercontent.com"
}

module "iam_deploy_prod_role" {
  source = "../../modules/iam_github_role"

  role_name        = "github-actions-deploy-prod"
  role_description = "GitHub Actions OIDC role for release-prod.yml: ECR pull/promote, ECS deploy, Route53/ACM/Secrets writes against the prod env. Gated by the GitHub `production` environment (required reviewers)."

  oidc_provider_arn = data.aws_iam_openid_connect_provider.github.arn

  sub_claims = ["repo:${var.github_org}/${var.github_repo}:environment:production"]

  # AdministratorAccess until we tighten (plan §8.5 acknowledges the temporary
  # broad grant; the role is scoped by sub_claim so only the `production`
  # GitHub Environment — itself protected by required reviewers — can assume
  # it).
  managed_policy_arns = ["arn:aws:iam::aws:policy/AdministratorAccess"]

  state_bucket_arn  = local.state_bucket_arn
  state_key_prefix  = "envs/${local.env}/"
  state_kms_key_arn = local.central_cmk_arn
  state_read_only   = false

  ecr_repo_arns = [
    module.ecr.repository_arn,
    module.ecr_sftp.repository_arn,
  ]
}
