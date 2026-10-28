# Job role (ECS task role). Region us-east-2. No Resource "*" except the
# registered rds:DescribeDBClusters cluster:* pattern (R8.7) and the
# execution role's ecr:GetAuthorizationToken, which is the existing register
# row copied in cluster.tf.
#
# Each of RdsRestoreSource, RdsCreateInstance, and RdsCloneModifyDelete has
# exactly one kind of tag condition.

data "aws_iam_policy_document" "ecs_tasks_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "job" {
  name               = "${local.name_prefix}-task"
  description        = "ECS task role for the sanitize pipeline and the reaper."
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_assume.json
}

data "aws_iam_policy_document" "job" {
  # R8.7: DescribeDBClusters has no resource filter that names one cluster.
  statement {
    sid       = "RdsDescribe"
    effect    = "Allow"
    actions   = ["rds:DescribeDBClusters"]
    resources = ["${local.rds_arn}:cluster:*"]
  }

  statement {
    sid       = "RdsDescribeInstances"
    effect    = "Allow"
    actions   = ["rds:DescribeDBInstances"]
    resources = ["${local.rds_arn}:db:${local.name_prefix}-*"]
  }

  statement {
    sid    = "RdsRestoreSource"
    effect = "Allow"
    actions = [
      "rds:RestoreDBClusterToPointInTime",
      "rds:RestoreDBClusterFromSnapshot",
    ]
    resources = [
      "${local.rds_arn}:cluster:quiver-prod-aurora",
      "${local.rds_arn}:cluster:${local.name_prefix}-*",
      "${local.rds_arn}:cluster-snapshot:rds:quiver-prod-aurora-*",
      "${local.rds_arn}:subgrp:quiver-prod-aurora",
      "${local.rds_arn}:cluster-pg:quiver-prod-*",
      "${local.rds_arn}:pg:quiver-prod-*",
    ]

    condition {
      test     = "StringEquals"
      variable = "aws:RequestTag/quiver:sanitize-clone"
      values   = ["true"]
    }
  }

  statement {
    sid    = "RdsCreateInstance"
    effect = "Allow"
    actions = [
      "rds:CreateDBInstance",
    ]
    resources = [
      "${local.rds_arn}:cluster:${local.name_prefix}-*",
      "${local.rds_arn}:db:${local.name_prefix}-*",
      "${local.rds_arn}:subgrp:quiver-prod-aurora",
      "${local.rds_arn}:pg:quiver-prod-*",
    ]

    condition {
      test     = "StringEquals"
      variable = "aws:RequestTag/quiver:sanitize-clone"
      values   = ["true"]
    }
  }

  statement {
    sid    = "RdsTagClone"
    effect = "Allow"
    actions = [
      "rds:AddTagsToResource",
    ]
    resources = [
      "${local.rds_arn}:cluster:${local.name_prefix}-*",
      "${local.rds_arn}:db:${local.name_prefix}-*",
    ]

    condition {
      test     = "StringEquals"
      variable = "aws:RequestTag/quiver:sanitize-clone"
      values   = ["true"]
    }
  }

  statement {
    sid    = "RdsCloneModifyDelete"
    effect = "Allow"
    actions = [
      "rds:ModifyDBCluster",
      "rds:DeleteDBCluster",
      "rds:DeleteDBInstance",
      "rds:ListTagsForResource",
    ]
    resources = [
      "${local.rds_arn}:cluster:${local.name_prefix}-*",
      "${local.rds_arn}:db:${local.name_prefix}-*",
    ]

    condition {
      test     = "StringEquals"
      variable = "aws:ResourceTag/quiver:sanitize-clone"
      values   = ["true"]
    }
  }

  statement {
    sid       = "RdsDescribeSnapshots"
    effect    = "Allow"
    actions   = ["rds:DescribeDBClusterSnapshots"]
    resources = ["${local.rds_arn}:cluster-snapshot:rds:quiver-prod-aurora-*"]
  }

  statement {
    sid       = "PepperSecret"
    effect    = "Allow"
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [local.pepper_secret_arn]
  }

  dynamic "statement" {
    for_each = var.pepper_kms_key_arn == "" && var.audit_kms_key_arn == "" ? [] : [1]
    content {
      sid       = "SanitizeKeysDescribe"
      effect    = "Allow"
      actions   = ["kms:DescribeKey"]
      resources = compact([var.pepper_kms_key_arn, var.audit_kms_key_arn])
    }
  }

  dynamic "statement" {
    for_each = var.pepper_kms_key_arn == "" ? [] : [var.pepper_kms_key_arn]
    content {
      sid       = "PepperKeyViaSecrets"
      effect    = "Allow"
      actions   = ["kms:Decrypt"]
      resources = [statement.value]

      condition {
        test     = "StringEquals"
        variable = "kms:ViaService"
        values   = ["secretsmanager.${local.aws_region}.amazonaws.com"]
      }
    }
  }

  dynamic "statement" {
    for_each = var.audit_kms_key_arn == "" ? [] : [var.audit_kms_key_arn]
    content {
      sid    = "AuditKeyForDynamo"
      effect = "Allow"
      actions = [
        "kms:Decrypt",
        "kms:Encrypt",
        "kms:GenerateDataKey*",
        "kms:ReEncrypt*",
      ]
      resources = [statement.value]

      condition {
        test     = "StringEquals"
        variable = "kms:ViaService"
        values   = ["dynamodb.${local.aws_region}.amazonaws.com"]
      }
    }
  }

  statement {
    sid    = "CentralKeyViaRdsS3"
    effect = "Allow"
    actions = [
      "kms:Decrypt",
      "kms:GenerateDataKey*",
      "kms:ReEncrypt*",
      "kms:DescribeKey",
    ]
    resources = [local.central_cmk_arn]

    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values = [
        "rds.${local.aws_region}.amazonaws.com",
        "s3.${local.aws_region}.amazonaws.com",
      ]
    }
  }

  statement {
    sid       = "CentralKeyCreateGrant"
    effect    = "Allow"
    actions   = ["kms:CreateGrant"]
    resources = [local.central_cmk_arn]

    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values = [
        "rds.${local.aws_region}.amazonaws.com",
        "s3.${local.aws_region}.amazonaws.com",
      ]
    }

    condition {
      test     = "Bool"
      variable = "kms:GrantIsForAWSResource"
      values   = ["true"]
    }
  }

  statement {
    sid    = "LockTable"
    effect = "Allow"
    actions = [
      "dynamodb:PutItem",
      "dynamodb:GetItem",
      "dynamodb:DeleteItem",
    ]
    resources = [local.lock_table_arn]
  }

  statement {
    sid       = "AuditAppendOnly"
    effect    = "Allow"
    actions   = ["dynamodb:PutItem"]
    resources = [local.audit_table_arn]
  }

  statement {
    sid    = "PackUpload"
    effect = "Allow"
    actions = [
      "s3:PutObject",
      "s3:AbortMultipartUpload",
      "s3:ListMultipartUploadParts",
    ]
    resources = ["arn:aws:s3:::${local.distribution_bucket}/packs/*"]
  }

  statement {
    sid    = "DenyProdTestSecrets"
    effect = "Deny"
    actions = [
      "secretsmanager:GetSecretValue",
    ]
    resources = [
      "arn:aws:secretsmanager:${local.aws_region}:${local.hipaa_account_id}:secret:quiver-prod-*",
      "arn:aws:secretsmanager:${local.aws_region}:${local.hipaa_account_id}:secret:quiver-test-*",
    ]
  }

  statement {
    sid    = "DenyProdTestRds"
    effect = "Deny"
    actions = [
      "rds:Modify*",
      "rds:Delete*",
      "rds:Reboot*",
      "rds:Failover*",
    ]
    resources = [
      "${local.rds_arn}:cluster:quiver-prod-*",
      "${local.rds_arn}:db:quiver-prod-*",
      "${local.rds_arn}:cluster:quiver-test-*",
      "${local.rds_arn}:db:quiver-test-*",
    ]
  }

  # rds-db:connect is authorized on rds-db dbuser ARNs, not rds:cluster or rds:db.
  # https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.IAMDBAuth.IAMPolicy.html
  statement {
    sid       = "DenyIamDbAuth"
    effect    = "Deny"
    actions   = ["rds-db:connect"]
    resources = ["arn:aws:rds-db:${local.aws_region}:${local.hipaa_account_id}:dbuser:*"]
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

  statement {
    sid    = "DenyStartTask"
    effect = "Deny"
    actions = [
      "ecs:RunTask",
      "ecs:StartTask",
      "iam:PassRole",
    ]
    resources = [
      "arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task-definition/${local.name_prefix}",
      "arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task-definition/${local.name_prefix}:*",
      "arn:aws:iam::${local.hipaa_account_id}:role/${local.name_prefix}-task",
      "arn:aws:iam::${local.hipaa_account_id}:role/${local.name_prefix}-execution",
    ]
  }
}

resource "aws_iam_role_policy" "job" {
  name   = "sanitize-task"
  role   = aws_iam_role.job.id
  policy = data.aws_iam_policy_document.job.json
}
