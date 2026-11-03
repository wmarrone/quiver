# Deny writes to the deployed-release parameter. QVR-146's pin-job role and its
# release role attach this same document. A contents test fails if either role
# name appears under infra/ without this document.

locals {
  deployed_release_parameter_arn = "arn:aws:ssm:${local.aws_region}:${local.hipaa_account_id}:parameter/quiver-prod-deployed-release"
  sanitize_repository_arn        = "arn:aws:ecr:${local.aws_region}:${local.hipaa_account_id}:repository/quiver-sanitize"
}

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
    resources = [local.deployed_release_parameter_arn]
  }
}

# GetParameter only. The QVR-146 pin-job role attaches this document.
data "aws_iam_policy_document" "read_deployed_release" {
  statement {
    sid       = "ReadDeployedRelease"
    effect    = "Allow"
    actions   = ["ssm:GetParameter"]
    resources = [local.deployed_release_parameter_arn]
  }
}
