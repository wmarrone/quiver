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
  source_policy_documents = [
    data.aws_iam_policy_document.deny_audit_log_mutation.json,
    data.aws_iam_policy_document.deny_deployed_release.json,
  ]

  # R8.7: DescribeDBClusters has no resource filter that names one cluster.
  statement {
    sid       = "RdsDescribe"
    effect    = "Allow"
    actions   = ["rds:DescribeDBClusters"]
    resources = ["${local.rds_arn}:cluster:*"]
  }

  statement {
    sid     = "RdsDescribeInstances"
    effect  = "Allow"
    actions = ["rds:DescribeDBInstances"]
    resources = [
      "${local.rds_arn}:db:${local.name_prefix}-*",
      "${local.rds_arn}:db:quiver-prod-aurora-*",
    ]
  }

  statement {
    sid     = "RdsRestoreSource"
    effect  = "Allow"
    actions = ["rds:RestoreDBClusterToPointInTime"]
    resources = [
      "${local.rds_arn}:cluster:quiver-prod-aurora",
      "${local.rds_arn}:cluster:${local.name_prefix}-*",
      "${local.rds_arn}:subgrp:quiver-prod-aurora",
      "${local.rds_arn}:cluster-pg:${local.name_prefix}-*",
      "${local.rds_arn}:pg:${local.name_prefix}-*",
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
      "${local.rds_arn}:pg:${local.name_prefix}-*",
    ]

    condition {
      test     = "StringEquals"
      variable = "aws:RequestTag/quiver:sanitize-clone"
      values   = ["true"]
    }
  }

  # Tag on create only. The Null condition is true when the resource has no sanitize-clone tag yet.
  statement {
    sid    = "RdsTagCloneCreate"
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

    condition {
      test     = "Null"
      variable = "aws:ResourceTag/quiver:sanitize-clone"
      values   = ["true"]
    }

    condition {
      test     = "ForAllValues:StringEquals"
      variable = "aws:TagKeys"
      values   = ["quiver:sanitize-clone", "quiver:run-id", "quiver:ttl"]
    }
  }

  # Renewal may change only quiver:ttl, and only on a clone that already carries the tag.
  statement {
    sid    = "RdsRenewTtl"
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
      variable = "aws:ResourceTag/quiver:sanitize-clone"
      values   = ["true"]
    }

    condition {
      test     = "ForAllValues:StringEquals"
      variable = "aws:TagKeys"
      values   = ["quiver:ttl"]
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
    sid       = "PepperSecret"
    effect    = "Allow"
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [aws_secretsmanager_secret.pepper.arn]
  }

  # The pepper is read through Secrets Manager only, and only for the pepper
  # secret. The encryption context is the secret's ARN.
  statement {
    sid       = "PepperKeyViaSecrets"
    effect    = "Allow"
    actions   = ["kms:Decrypt"]
    resources = [local.central_cmk_arn]

    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["secretsmanager.${local.aws_region}.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "kms:EncryptionContext:SecretARN"
      values   = [aws_secretsmanager_secret.pepper.arn]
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

  # R8.7: ecs:ListTasks has no resource type that names a cluster, so the
  # cluster is the condition. Read-only.
  statement {
    sid       = "EcsListRunTasks"
    effect    = "Allow"
    actions   = ["ecs:ListTasks"]
    resources = ["*"]

    condition {
      test     = "ArnEquals"
      variable = "ecs:cluster"
      values   = [aws_ecs_cluster.sanitize.arn]
    }
  }

  # R8.7: DescribeTaskDefinition has no resource type that names one family.
  statement {
    sid       = "DescribeSanitizeTaskDefinition"
    effect    = "Allow"
    actions   = ["ecs:DescribeTaskDefinition"]
    resources = ["*"]
  }

  statement {
    sid       = "DescribeSanitizeImages"
    effect    = "Allow"
    actions   = ["ecr:DescribeImages"]
    resources = [local.sanitize_repository_arn]
  }

  statement {
    sid       = "ReadDeployedRelease"
    effect    = "Allow"
    actions   = ["ssm:GetParameter"]
    resources = [local.deployed_release_parameter_arn]
  }

  # ListTagsForResource does not send ecs:cluster, so a condition on that
  # key never matches. The task ARN pattern is the scope. Do not widen it.
  statement {
    sid       = "ListOwnTaskTags"
    effect    = "Allow"
    actions   = ["ecs:ListTagsForResource"]
    resources = ["arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task/${local.name_prefix}/*"]
  }

  # The task writes only run records.
  statement {
    sid       = "AuditRunWrite"
    effect    = "Allow"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.audit.arn}:log-stream:run/*"]
  }

  statement {
    sid    = "PackUpload"
    effect = "Allow"
    actions = [
      "s3:PutObject",
      "s3:PutObjectTagging",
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
      "${local.rds_arn}:cluster-pg:quiver-prod-*",
      "${local.rds_arn}:pg:quiver-prod-*",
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
      "arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task-definition/${local.name_prefix}-reaper",
      "arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task-definition/${local.name_prefix}-reaper:*",
      "arn:aws:iam::${local.hipaa_account_id}:role/${local.name_prefix}-reaper-task",
    ]
  }

  statement {
    sid       = "DenyEcsTagChange"
    effect    = "Deny"
    actions   = ["ecs:TagResource", "ecs:UntagResource"]
    resources = ["arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task/${local.name_prefix}/*"]
  }
}

resource "aws_iam_role_policy" "job" {
  name   = "sanitize-task"
  role   = aws_iam_role.job.id
  policy = data.aws_iam_policy_document.job.json
}
