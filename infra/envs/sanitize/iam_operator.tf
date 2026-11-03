# Operator role. A human starts a run and fetches a pack. Trust is the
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
  description        = "Assume to start a sanitize run and fetch a pack."
  assume_role_policy = data.aws_iam_policy_document.operator_assume.json
}

data "aws_iam_policy_document" "operator" {
  source_policy_documents = [
    data.aws_iam_policy_document.deny_audit_log_mutation.json,
    data.aws_iam_policy_document.deny_deployed_release.json,
  ]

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

    condition {
      test     = "StringEquals"
      variable = "aws:RequestTag/quiver:sanitize-run"
      values   = ["true"]
    }

    condition {
      test     = "Null"
      variable = "aws:RequestTag/quiver:run-id"
      values   = ["false"]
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

  # Tags applied by RunTask. Only the two run keys, and only at create.
  statement {
    sid       = "TagStartedTask"
    effect    = "Allow"
    actions   = ["ecs:TagResource"]
    resources = ["arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task/${local.name_prefix}/*"]

    condition {
      test     = "StringEquals"
      variable = "ecs:CreateAction"
      values   = ["RunTask"]
    }

    condition {
      test     = "ForAllValues:StringEquals"
      variable = "aws:TagKeys"
      values   = ["quiver:sanitize-run", "quiver:run-id"]
    }
  }

  statement {
    sid       = "FetchPack"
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

    # The bucket key makes the pack bucket the encryption context.
    condition {
      test     = "StringEquals"
      variable = "kms:EncryptionContext:aws:s3:arn"
      values   = [aws_s3_bucket.distribution.arn]
    }
  }

  # The operator writes fetch records and the start check.
  statement {
    sid       = "AuditFetchWrite"
    effect    = "Allow"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = [
      "${aws_cloudwatch_log_group.audit.arn}:log-stream:fetch/*",
      "${aws_cloudwatch_log_group.audit.arn}:log-stream:start/*",
    ]
  }

  # The operator reads packs. It never writes, tags or deletes one.
  statement {
    sid    = "DenyPackWrites"
    effect = "Deny"
    actions = [
      "s3:PutObject*",
      "s3:PutObjectTagging",
      "s3:DeleteObject*",
      "s3:PutBucket*",
    ]
    resources = [
      aws_s3_bucket.distribution.arn,
      "${aws_s3_bucket.distribution.arn}/*",
    ]
  }

  # Same cluster:* pattern as the RdsDescribe allow (R8.7). This statement is a Deny.
  statement {
    sid       = "DenyAllClusters"
    effect    = "Deny"
    actions   = ["rds:*"]
    resources = ["${local.rds_arn}:cluster:*"]
  }

  statement {
    sid    = "DenyCloneTagChange"
    effect = "Deny"
    actions = [
      "rds:AddTagsToResource",
      "rds:RemoveTagsFromResource",
    ]
    resources = [
      "${local.rds_arn}:cluster:${local.name_prefix}-*",
      "${local.rds_arn}:db:${local.name_prefix}-*",
    ]
  }
}

resource "aws_iam_role_policy" "operator" {
  name   = "sanitize-operator"
  role   = aws_iam_role.operator.id
  policy = data.aws_iam_policy_document.operator.json
}
