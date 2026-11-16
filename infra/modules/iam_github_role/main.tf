data "aws_iam_policy_document" "trust" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [var.oidc_provider_arn]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }

    # StringLike supports wildcards in `sub` (e.g. `refs/tags/v*`); StringEquals
    # would force exact-match and break tag patterns.
    condition {
      test     = "StringLike"
      variable = "token.actions.githubusercontent.com:sub"
      values   = var.sub_claims
    }

    dynamic "condition" {
      for_each = var.job_workflow_ref == null ? [] : [var.job_workflow_ref]

      content {
        test     = "StringLike"
        variable = "token.actions.githubusercontent.com:job_workflow_ref"
        values   = [condition.value]
      }
    }
  }
}

resource "aws_iam_role" "this" {
  name                 = var.role_name
  description          = var.role_description
  assume_role_policy   = data.aws_iam_policy_document.trust.json
  max_session_duration = var.max_session_duration

  lifecycle {
    precondition {
      condition = !var.enable_state_access || (
        var.state_bucket_arn != null && var.state_key_prefix != null && var.state_kms_key_arn != null
      )
      error_message = "enable_state_access requires state_bucket_arn, state_key_prefix, and state_kms_key_arn."
    }
  }
}

resource "aws_iam_role_policy_attachment" "managed" {
  for_each = toset(var.managed_policy_arns)

  role       = aws_iam_role.this.name
  policy_arn = each.key
}

resource "aws_iam_role_policy" "inline" {
  for_each = var.inline_policies

  name   = each.key
  role   = aws_iam_role.this.id
  policy = each.value
}

# State bucket access, scoped by s3:prefix so the role can never wander into
# another env's state file.

locals {
  # count 0 still type-checks these expressions. The dummy values are never attached.
  state_bucket_arn  = coalesce(var.state_bucket_arn, "arn:aws:s3:::state-access-disabled")
  state_key_prefix  = coalesce(var.state_key_prefix, "disabled/")
  state_kms_key_arn = coalesce(var.state_kms_key_arn, "arn:aws:kms:us-east-2:disabled:alias/state-access-disabled")
}

data "aws_iam_policy_document" "state_access" {
  count = var.enable_state_access ? 1 : 0

  statement {
    sid       = "ListStateBucketScopedToEnvPrefix"
    effect    = "Allow"
    actions   = ["s3:ListBucket", "s3:GetBucketLocation"]
    resources = [local.state_bucket_arn]

    condition {
      test     = "StringLike"
      variable = "s3:prefix"
      values   = ["${local.state_key_prefix}*"]
    }
  }

  statement {
    sid    = "ReadStateObjects"
    effect = "Allow"
    actions = [
      "s3:GetObject",
      "s3:GetObjectVersion",
    ]
    resources = ["${local.state_bucket_arn}/${local.state_key_prefix}*"]
  }

  dynamic "statement" {
    for_each = var.state_read_only ? [] : [1]

    content {
      sid    = "WriteStateObjects"
      effect = "Allow"
      actions = [
        "s3:PutObject",
        "s3:DeleteObject",
        "s3:DeleteObjectVersion",
      ]
      resources = ["${local.state_bucket_arn}/${local.state_key_prefix}*"]
    }
  }

  statement {
    sid    = "DecryptStateKms"
    effect = "Allow"
    actions = concat(
      ["kms:Decrypt", "kms:DescribeKey"],
      var.state_read_only ? [] : ["kms:Encrypt", "kms:GenerateDataKey", "kms:ReEncryptFrom", "kms:ReEncryptTo"],
    )
    resources = [local.state_kms_key_arn]
  }
}

resource "aws_iam_role_policy" "state_access" {
  count = var.enable_state_access ? 1 : 0

  name   = "state-access"
  role   = aws_iam_role.this.id
  policy = data.aws_iam_policy_document.state_access[0].json
}

# ECR push (deploy roles only). Empty ecr_repo_arns skips the policy entirely.

data "aws_iam_policy_document" "ecr" {
  count = length(var.ecr_repo_arns) == 0 ? 0 : 1

  # GetAuthorizationToken is the documented exception that legitimately requires
  # Resource: "*" — no resource-level scoping is supported by the API.
  statement {
    sid       = "EcrAuthToken"
    effect    = "Allow"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }

  statement {
    sid    = "EcrPushPull"
    effect = "Allow"
    actions = [
      "ecr:BatchCheckLayerAvailability",
      "ecr:CompleteLayerUpload",
      "ecr:InitiateLayerUpload",
      "ecr:PutImage",
      "ecr:UploadLayerPart",
      "ecr:BatchGetImage",
      "ecr:GetDownloadUrlForLayer",
      "ecr:DescribeImages",
      "ecr:DescribeRepositories",
      "ecr:TagResource",
    ]
    resources = var.ecr_repo_arns
  }
}

resource "aws_iam_role_policy" "ecr" {
  count = length(var.ecr_repo_arns) == 0 ? 0 : 1

  name   = "ecr-push-pull"
  role   = aws_iam_role.this.id
  policy = data.aws_iam_policy_document.ecr[0].json
}
