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
      "arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task-definition/${local.name_prefix}:*",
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
    sid     = "AuditFetchWrite"
    effect  = "Allow"
    actions = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = [
      "${aws_cloudwatch_log_group.audit.arn}:log-stream:fetch/*",
      "${aws_cloudwatch_log_group.audit.arn}:log-stream:start/*",
    ]
  }

  # QVR-256 `sanitize status` and `sanitize stop` (BH256R-4, BH256R-5). The four statements below
  # are all the operator gets for them. Not granted: ExecuteCommand, a second RunTask, secrets,
  # keys, metrics, or any log filter, describe or query action (stream names are known).

  # DescribeTasks names a task ARN, so the resource is the run task pattern, not "*". The list
  # call above finds the ARNs; this one reads their state and tags.
  statement {
    sid       = "DescribeRunTasks"
    effect    = "Allow"
    actions   = ["ecs:DescribeTasks"]
    resources = ["arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task/${local.name_prefix}/*"]

    condition {
      test     = "StringEquals"
      variable = "ecs:cluster"
      values   = [aws_ecs_cluster.sanitize.arn]
    }
  }

  # Only a task that carries the run tag. The reaper task carries none, so it cannot be stopped.
  statement {
    sid       = "StopRunTask"
    effect    = "Allow"
    actions   = ["ecs:StopTask"]
    resources = ["arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task/${local.name_prefix}/*"]

    condition {
      test     = "StringEquals"
      variable = "ecs:cluster"
      values   = [aws_ecs_cluster.sanitize.arn]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:ResourceTag/quiver:sanitize-run"
      values   = ["true"]
    }
  }

  # Reads only: the task's own log streams (not the reaper's) and the run audit streams. No key
  # grant is added. If the first `status` fails on decryption of the keyed task log group, that
  # goes back to Blackhat; it is not widened here.
  statement {
    sid     = "ReadRunLogs"
    effect  = "Allow"
    actions = ["logs:GetLogEvents"]
    resources = [
      "${aws_cloudwatch_log_group.sanitize.arn}:log-stream:sanitize/*",
      "${aws_cloudwatch_log_group.audit.arn}:log-stream:run/*",
    ]
  }

  # The stop record. Written before StopTask, so the write must be allowed here.
  statement {
    sid       = "AuditStopWrite"
    effect    = "Allow"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.audit.arn}:log-stream:stop/*"]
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
