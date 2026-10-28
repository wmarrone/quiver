# Operator role. A human starts a run and presigns a fetch. Trust is the
# Identity Center permission set named in operator_trust_role_arns. No IAM
# user and no access key.

data "aws_iam_policy_document" "operator_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]

    principals {
      type        = "AWS"
      identifiers = var.operator_trust_role_arns
    }
  }
}

resource "aws_iam_role" "operator" {
  name               = "${local.name_prefix}-operator"
  description        = "Assume to start a sanitize run and presign a pack fetch."
  assume_role_policy = data.aws_iam_policy_document.operator_assume.json
}

data "aws_iam_policy_document" "operator" {
  statement {
    sid     = "RunSanitizeTask"
    effect  = "Allow"
    actions = ["ecs:RunTask"]
    resources = [
      aws_ecs_task_definition.sanitize.arn,
      "arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task-definition/${aws_ecs_task_definition.sanitize.family}:*",
    ]

    condition {
      test     = "StringEquals"
      variable = "ecs:cluster"
      values   = [aws_ecs_cluster.sanitize.arn]
    }
  }

  statement {
    sid     = "PassTaskRoles"
    effect  = "Allow"
    actions = ["iam:PassRole"]
    resources = [
      aws_iam_role.job.arn,
      aws_iam_role.execution.arn,
    ]

    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["ecs-tasks.amazonaws.com"]
    }
  }

  statement {
    sid       = "PresignPack"
    effect    = "Allow"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.distribution.arn}/packs/*"]
  }

  statement {
    sid       = "CentralKeyViaS3"
    effect    = "Allow"
    actions   = ["kms:Decrypt"]
    resources = [local.central_cmk_arn]

    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["s3.${local.aws_region}.amazonaws.com"]
    }
  }

  statement {
    sid       = "AuditAppendOnly"
    effect    = "Allow"
    actions   = ["dynamodb:PutItem"]
    resources = [local.audit_table_arn]
  }

  dynamic "statement" {
    for_each = var.audit_kms_key_arn == "" ? [] : [var.audit_kms_key_arn]
    content {
      sid    = "AuditKeyForDynamo"
      effect = "Allow"
      actions = [
        "kms:Encrypt",
        "kms:GenerateDataKey*",
        "kms:Decrypt",
      ]
      resources = [statement.value]

      condition {
        test     = "StringEquals"
        variable = "kms:ViaService"
        values   = ["dynamodb.${local.aws_region}.amazonaws.com"]
      }
    }
  }

  dynamic "statement" {
    for_each = var.audit_kms_key_arn == "" ? [] : [var.audit_kms_key_arn]
    content {
      sid       = "AuditKeyDescribe"
      effect    = "Allow"
      actions   = ["kms:DescribeKey"]
      resources = [statement.value]
    }
  }

  statement {
    sid    = "DenyAuditMutation"
    effect = "Deny"
    actions = [
      "dynamodb:UpdateItem",
      "dynamodb:DeleteItem",
      "dynamodb:BatchWriteItem",
    ]
    resources = [local.audit_table_arn]
  }

  # Same cluster:* pattern as the RdsDescribe allow (R8.7). This statement is a Deny.
  statement {
    sid       = "DenyAllClusters"
    effect    = "Deny"
    actions   = ["rds:*"]
    resources = ["${local.rds_arn}:cluster:*"]
  }
}

resource "aws_iam_role_policy" "operator" {
  name   = "sanitize-operator"
  role   = aws_iam_role.operator.id
  policy = data.aws_iam_policy_document.operator.json
}
