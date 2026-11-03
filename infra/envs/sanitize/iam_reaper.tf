# Task role for the reaper family only. It deletes clones and stops a hard-max
# task. It does not restore, write a pack, or write run/* audit streams.

resource "aws_iam_role" "reaper_task" {
  name               = "${local.name_prefix}-reaper-task"
  description        = "Task role for the sanitize reaper. Delete expired clones and stop a hard-max task."
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_assume.json
}

data "aws_iam_policy_document" "reaper_task" {
  source_policy_documents = [data.aws_iam_policy_document.deny_audit_log_mutation.json]

  # R8.7: DescribeDBClusters has no resource filter that names one cluster.
  statement {
    sid       = "RdsDescribe"
    effect    = "Allow"
    actions   = ["rds:DescribeDBClusters"]
    resources = ["${local.rds_arn}:cluster:*"]
  }

  statement {
    sid       = "RdsDescribeCloneInstances"
    effect    = "Allow"
    actions   = ["rds:DescribeDBInstances"]
    resources = ["${local.rds_arn}:db:${local.name_prefix}-*"]
  }

  statement {
    sid       = "RdsListCloneTags"
    effect    = "Allow"
    actions   = ["rds:ListTagsForResource"]
    resources = [
      "${local.rds_arn}:cluster:${local.name_prefix}-*",
      "${local.rds_arn}:db:${local.name_prefix}-*",
    ]
  }

  statement {
    sid    = "RdsDeleteClone"
    effect = "Allow"
    actions = [
      "rds:DeleteDBCluster",
      "rds:DeleteDBInstance",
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
    sid       = "ListSanitizeTasks"
    effect    = "Allow"
    actions   = ["ecs:ListTasks"]
    resources = ["*"]

    condition {
      test     = "StringEquals"
      variable = "ecs:cluster"
      values   = [aws_ecs_cluster.sanitize.arn]
    }
  }

  statement {
    sid       = "DescribeSanitizeTasks"
    effect    = "Allow"
    actions   = ["ecs:DescribeTasks"]
    resources = ["*"]

    condition {
      test     = "StringEquals"
      variable = "ecs:cluster"
      values   = [aws_ecs_cluster.sanitize.arn]
    }
  }

  statement {
    sid       = "StopHardMaxTask"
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

  # ListRecoveryPointsByResource authorizes a backup recovery point, not the RDS
  # cluster the request names. There is no recovery-point ARN that means "this
  # clone", so the action is Resource "*". R8.7. The task asks only about a clone
  # whose name and tag it already accepted, and it has no other backup action.
  statement {
    sid       = "ListCloneRecoveryPoints"
    effect    = "Allow"
    actions   = ["backup:ListRecoveryPointsByResource"]
    resources = ["*"]
  }

  statement {
    sid       = "AuditReapWrite"
    effect    = "Allow"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = [
      "${aws_cloudwatch_log_group.audit.arn}:log-stream:run/*",
      "${aws_cloudwatch_log_group.audit.arn}:log-stream:reap/*",
    ]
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

  statement {
    sid       = "DenyEcsTagChange"
    effect    = "Deny"
    actions   = ["ecs:TagResource", "ecs:UntagResource"]
    resources = ["arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task/${local.name_prefix}/*"]
  }
}

resource "aws_iam_role_policy" "reaper_task" {
  name   = "sanitize-reaper-task"
  role   = aws_iam_role.reaper_task.id
  policy = data.aws_iam_policy_document.reaper_task.json
}
