# GitHub Actions OIDC role for prod deploys.
#
# AWS allows exactly ONE OIDC provider per (account, issuer URL); the provider
# was created by envs/test on its first apply. This composition reuses it via a
# data source instead of declaring it a second time (which would fail with
# EntityAlreadyExists). See infra/modules/iam_oidc_github/README.md.
#
# Only one role here: github-actions-deploy-prod. PR CI does not assume an
# AWS role, and envs/test does not define a pull-request plan role.
#
# The production GitHub Environment has no required reviewers and no wait
# timer. The real gate is: only Mark can create v* tags (tag ruleset
# "release-tags"), release-prod.yml requires the tagged commit to be on
# master, and this role trusts refs/tags/v* once the token carries a ref.
# GitHub's default subject for an environment job is
# `repo:<org>/<repo>:environment:production` and drops the ref. Both subjects
# stay until a follow-up removes the environment-only one, after the repo
# OIDC subject customization includes ["repo","context","ref"].

data "aws_iam_openid_connect_provider" "github" {
  url = "https://token.actions.githubusercontent.com"
}

module "iam_deploy_prod_role" {
  source = "../../modules/iam_github_role"

  role_name        = "github-actions-deploy-prod"
  role_description = "GitHub Actions OIDC role for release-prod.yml: ECR pull/promote, ECS deploy, Route53/ACM/Secrets writes against the prod env. Trust is the production environment subject and refs/tags/v*."

  oidc_provider_arn = data.aws_iam_openid_connect_provider.github.arn

  # The environment-only subject is temporary. Remove it in a follow-up after
  # the repo OIDC subject customization includes ["repo","context","ref"].
  # Until then GitHub still issues `repo:<org>/<repo>:environment:production`,
  # so the ref-scoped subject would not match a token from today's provider.
  # Do not opt this repo/org in to GitHub immutable OIDC subjects, or rename/transfer
  # the repo, without updating these patterns (sub becomes repo:arrow-audiology@<id>/quiver@<id>:...).
  sub_claims = [
    "repo:${var.github_org}/${var.github_repo}:environment:production",
    "repo:${var.github_org}/${var.github_repo}:environment:production:ref:refs/tags/v*",
  ]

  # AdministratorAccess until we tighten (plan §8.5 acknowledges the temporary
  # broad grant; the role is scoped by sub_claim to the subjects above).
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
