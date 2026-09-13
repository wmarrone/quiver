data "aws_iam_policy_document" "task_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "task" {
  name               = "${var.name_prefix}-sftp-task"
  description        = "ECS task role for ${var.name_prefix} SFTP relay (S3 + config secret read)."
  assume_role_policy = data.aws_iam_policy_document.task_assume.json
}

resource "aws_iam_role" "execution" {
  name               = "${var.name_prefix}-sftp-execution"
  description        = "ECS execution role for ${var.name_prefix} SFTP relay."
  assume_role_policy = data.aws_iam_policy_document.task_assume.json
}

locals {
  relay_bucket_arns = concat(
    [aws_s3_bucket.relay.arn],
    var.additional_bucket_arns,
  )
}

data "aws_iam_policy_document" "task_inline" {
  # GetBucketLocation does not send s3:prefix — do not fold it into ListPartnerHomes.
  statement {
    sid       = "GetRelayBucketLocation"
    effect    = "Allow"
    actions   = ["s3:GetBucketLocation"]
    resources = local.relay_bucket_arns
  }

  statement {
    sid    = "ListPartnerHomes"
    effect = "Allow"
    actions = [
      "s3:ListBucket",
    ]
    resources = local.relay_bucket_arns
    condition {
      test     = "StringLike"
      variable = "s3:prefix"
      values = [
        "partners/suno/inbound/",
        "partners/suno/inbound/*",
        "partners/sage/outbound/",
        "partners/sage/outbound/*",
      ]
    }
  }

  statement {
    # R0.5: partner homes only. Must not grant split or archive PHI prefixes.
    # Partner isolation is still SFTP key_prefix; IAM excludes those prefixes.
    sid    = "ObjectAccessPartnerHomes"
    effect = "Allow"
    actions = [
      "s3:GetObject",
      "s3:PutObject",
      "s3:DeleteObject",
      "s3:AbortMultipartUpload",
      "s3:ListMultipartUploadParts",
    ]
    resources = flatten([
      for arn in local.relay_bucket_arns : [
        "${arn}/partners/suno/inbound/*",
        "${arn}/partners/sage/outbound/*",
      ]
    ])
  }

  statement {
    sid    = "S3ViaServiceKms"
    effect = "Allow"
    actions = [
      "kms:Decrypt",
      "kms:GenerateDataKey",
    ]
    resources = [var.kms_key_arn]
    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["s3.${var.aws_region}.amazonaws.com"]
    }
  }

  statement {
    sid       = "KmsDescribeKey"
    effect    = "Allow"
    actions   = ["kms:DescribeKey"]
    resources = [var.kms_key_arn]
  }

  statement {
    sid    = "ReadConfigSecret"
    effect = "Allow"
    actions = [
      "secretsmanager:GetSecretValue",
      "secretsmanager:DescribeSecret",
    ]
    resources = [aws_secretsmanager_secret.config.arn]
  }
}

resource "aws_iam_role_policy" "task_inline" {
  name   = "sftp-task"
  role   = aws_iam_role.task.id
  policy = data.aws_iam_policy_document.task_inline.json
}

data "aws_iam_policy_document" "execution_inline" {
  statement {
    sid       = "EcrAuthToken"
    effect    = "Allow"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }

  statement {
    sid    = "EcrPull"
    effect = "Allow"
    actions = [
      "ecr:BatchCheckLayerAvailability",
      "ecr:GetDownloadUrlForLayer",
      "ecr:BatchGetImage",
    ]
    resources = [var.ecr_repository_arn]
  }

  statement {
    sid    = "Logs"
    effect = "Allow"
    actions = [
      "logs:CreateLogStream",
      "logs:PutLogEvents",
    ]
    resources = [
      aws_cloudwatch_log_group.sftp_relay.arn,
      "${aws_cloudwatch_log_group.sftp_relay.arn}:*",
    ]
  }

  statement {
    sid    = "ConfigSecret"
    effect = "Allow"
    actions = [
      "secretsmanager:GetSecretValue",
    ]
    resources = [
      aws_secretsmanager_secret.config.arn,
      aws_secretsmanager_secret.host_keys.arn,
    ]
  }

  statement {
    sid    = "ConfigSecretKms"
    effect = "Allow"
    actions = [
      "kms:Decrypt",
    ]
    resources = [var.kms_key_arn]
  }
}

resource "aws_iam_role_policy" "execution_inline" {
  name   = "sftp-execution"
  role   = aws_iam_role.execution.id
  policy = data.aws_iam_policy_document.execution_inline.json
}
