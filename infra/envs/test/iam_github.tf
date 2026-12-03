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

  # The repository OIDC subject customization includes ["repo","context","ref"],
  # so an environment job's token carries the ref. The environment-only subject
  # is removed. This role trusts only environment:test:ref:refs/heads/master.
  # Do not opt this repo/org in to GitHub immutable OIDC subjects, or rename/transfer
  # the repo, without updating these patterns (sub becomes repo:arrow-audiology@<id>/quiver@<id>:...).
  sub_claims = [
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
  role   = module.iam_deploy_test_role.role_name
  policy = data.aws_iam_policy_document.clinical_measures_backfill_run.json
}

# AdministratorAccess would otherwise let a test deploy retag a sanitize clone.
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
  role   = module.iam_deploy_test_role.role_name
  policy = data.aws_iam_policy_document.deny_sanitize_clone_tags.json
}

# The test deploy role cannot write the prod deployed-release parameter.
data "aws_iam_policy_document" "deny_deployed_release" {
  statement {
    sid    = "DenyDeployedReleaseWrite"
    effect = "Deny"
    actions = [
      "ssm:PutParameter",
      "ssm:DeleteParameter",
      "ssm:DeleteParameters",
      "ssm:LabelParameterVersion",
      "ssm:AddTagsToResource",
      "ssm:RemoveTagsFromResource",
    ]
    resources = ["arn:aws:ssm:${local.aws_region}:${local.hipaa_account_id}:parameter/quiver-prod-deployed-release"]
  }
}

resource "aws_iam_role_policy" "deny_deployed_release" {
  name   = "deny-deployed-release"
  role   = module.iam_deploy_test_role.role_name
  policy = data.aws_iam_policy_document.deny_deployed_release.json
}

# Defense-in-depth alongside the prod secret's resource policy (BH243P-1):
# github-actions-deploy-test can never touch the prod Bolt CRX3 signing key.
data "aws_iam_policy_document" "deny_prod_sidecar_signing_key" {
  statement {
    sid       = "DenyProdSidecarSigningKey"
    effect    = "Deny"
    actions   = ["secretsmanager:*"]
    resources = ["arn:aws:secretsmanager:${local.aws_region}:${local.hipaa_account_id}:secret:quiver/prod/sidecar-signing-key*"]
  }
}

resource "aws_iam_role_policy" "deny_prod_sidecar_signing_key" {
  name   = "deny-prod-sidecar-signing-key"
  role   = module.iam_deploy_test_role.role_name
  policy = data.aws_iam_policy_document.deny_prod_sidecar_signing_key.json
}
