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
# master, and this role trusts refs/tags/v*. The repository OIDC subject
# customization includes ["repo","context","ref"], so the token carries the
# ref. The environment-only subject is removed.

data "aws_iam_openid_connect_provider" "github" {
  url = "https://token.actions.githubusercontent.com"
}

module "iam_deploy_prod_role" {
  source = "../../modules/iam_github_role"

  role_name        = "github-actions-deploy-prod"
  role_description = "GitHub Actions OIDC role for release-prod.yml: ECR pull/promote, ECS deploy, Route53/ACM/Secrets writes against the prod env. Trust is environment:production:ref:refs/tags/v*."

  oidc_provider_arn = data.aws_iam_openid_connect_provider.github.arn

  # The repository OIDC subject customization includes ["repo","context","ref"],
  # so an environment job's token carries the ref. The environment-only subject
  # is removed. This role trusts only environment:production:ref:refs/tags/v*.
  # Do not opt this repo/org in to GitHub immutable OIDC subjects, or rename/transfer
  # the repo, without updating these patterns (sub becomes repo:arrow-audiology@<id>/quiver@<id>:...).
  sub_claims = [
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

data "aws_iam_policy_document" "clinical_measures_backfill_run" {
  statement {
    sid     = "RunClinicalMeasuresBackfill"
    effect  = "Allow"
    actions = ["ecs:RunTask"]
    resources = [
      aws_ecs_task_definition.clinical_measures_backfill.arn,
      "arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task-definition/${aws_ecs_task_definition.clinical_measures_backfill.family}:*",
    ]
    condition {
      test     = "StringEquals"
      variable = "ecs:cluster"
      values   = [module.ecs_service.cluster_arn]
    }
  }

  statement {
    sid     = "PassBackfillRoles"
    effect  = "Allow"
    actions = ["iam:PassRole"]
    resources = [
      aws_iam_role.cdr_harvest_task.arn,
      module.ecs_service.execution_role_arn,
    ]
  }
}

resource "aws_iam_role_policy" "clinical_measures_backfill_run" {
  name   = "ecs-run-clinical-measures-backfill"
  role   = module.iam_deploy_prod_role.role_name
  policy = data.aws_iam_policy_document.clinical_measures_backfill_run.json
}

# AdministratorAccess would otherwise let a release retag a sanitize clone.
data "aws_iam_policy_document" "deny_sanitize_clone_tags" {
  statement {
    sid    = "DenyCloneTagChange"
    effect = "Deny"
    actions = [
      "rds:AddTagsToResource",
      "rds:RemoveTagsFromResource",
    ]
    resources = [
      "arn:aws:rds:${local.aws_region}:${local.hipaa_account_id}:cluster:quiver-sanitize-*",
      "arn:aws:rds:${local.aws_region}:${local.hipaa_account_id}:db:quiver-sanitize-*",
    ]
  }
}

resource "aws_iam_role_policy" "deny_sanitize_clone_tags" {
  name   = "deny-sanitize-clone-tags"
  role   = module.iam_deploy_prod_role.role_name
  policy = data.aws_iam_policy_document.deny_sanitize_clone_tags.json
}

# The grant that remains after AdministratorAccess is removed. One parameter,
# read and write. DescribeServices is the prod API service only.
# DescribeTaskDefinition is unscoped and registered (R8.7): the steady check
# reads the task definition this job applied. The statement is that one action.
data "aws_iam_policy_document" "put_deployed_release" {
  statement {
    sid    = "PutDeployedRelease"
    effect = "Allow"
    actions = [
      "ssm:GetParameter",
      "ssm:PutParameter",
    ]
    resources = [aws_ssm_parameter.deployed_release.arn]
  }

  statement {
    sid       = "DescribeProdApiService"
    effect    = "Allow"
    actions   = ["ecs:DescribeServices"]
    resources = [module.ecs_service.service_arn]
  }

  # R8.7. DescribeTaskDefinition has no resource type that names one family.
  statement {
    sid       = "DescribeTaskDefinition"
    effect    = "Allow"
    actions   = ["ecs:DescribeTaskDefinition"]
    resources = ["*"]
  }
}

resource "aws_iam_role_policy" "put_deployed_release" {
  name   = "put-deployed-release"
  role   = module.iam_deploy_prod_role.role_name
  policy = data.aws_iam_policy_document.put_deployed_release.json
}
