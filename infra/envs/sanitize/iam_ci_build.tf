# Master-build role. Trusts the test environment subject. Pushes only the
# test repository. No state, no apply, no Secrets Manager, no SSM.

data "aws_iam_policy_document" "sanitize_build" {
  source_policy_documents = [
    data.aws_iam_policy_document.deny_deployed_release.json,
    data.aws_iam_policy_document.deny_audit_log_mutation.json,
    data.aws_iam_policy_document.deny_audit_log_read.json,
    data.aws_iam_policy_document.ci_boundary_deny.json,
  ]

  statement {
    sid    = "EcrKms"
    effect = "Allow"
    actions = [
      "kms:Encrypt",
      "kms:Decrypt",
      "kms:GenerateDataKey",
      "kms:GenerateDataKeyWithoutPlaintext",
    ]
    resources = [local.central_cmk_arn]

    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["ecr.${local.aws_region}.amazonaws.com"]
    }
  }
}

module "sanitize_build" {
  source = "../../modules/iam_github_role"

  role_name        = "github-actions-sanitize-release-build"
  role_description = "GitHub Actions OIDC role for the sanitize image build. Trust is environment:test:ref:refs/heads/master. Pushes the test repository only."

  oidc_provider_arn   = data.aws_iam_openid_connect_provider.github.arn
  enable_state_access = false
  sub_claims = [
    "repo:${var.github_org}/${var.github_repo}:environment:test:ref:refs/heads/master",
  ]
  job_workflow_ref = "${var.github_org}/${var.github_repo}/.github/workflows/sanitize-image.yml@refs/heads/master"

  ecr_repo_arns = [module.ecr_test.repository_arn]

  inline_policies = {
    sanitize-build = data.aws_iam_policy_document.sanitize_build.json
  }
}
