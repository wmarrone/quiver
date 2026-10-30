# Hourly reaper. Shape copied from infra/modules/ecs_scheduled_precompute
# scheduler role (trust scheduler.amazonaws.com, RunTask, PassRole). This
# file does not call that module, because the module creates its own task
# definition and the sanitize task definition lives in cluster.tf.
# The schedule overrides the container command to reap. The audit-table
# Deny is on this role as well as the job, operator, and execution roles.

locals {
  reaper_schedule_group_arn = "arn:aws:scheduler:${local.aws_region}:${local.hipaa_account_id}:schedule-group/default"
}

data "aws_iam_policy_document" "reaper_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["scheduler.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.hipaa_account_id]
    }

    condition {
      test     = "ArnLike"
      variable = "aws:SourceArn"
      values   = [local.reaper_schedule_group_arn]
    }
  }
}

resource "aws_iam_role" "reaper" {
  name               = "${local.name_prefix}-reaper-scheduler"
  description        = "EventBridge Scheduler starts the hourly sanitize reap task."
  assume_role_policy = data.aws_iam_policy_document.reaper_assume.json

  tags = {
    Name = "${local.name_prefix}-reaper-scheduler"
  }
}

data "aws_iam_policy_document" "reaper" {
  source_policy_documents = [data.aws_iam_policy_document.deny_audit_log_mutation.json]

  statement {
    sid     = "RunReapTask"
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
    sid    = "DenyAuditMutation"
    effect = "Deny"
    actions = [
      "dynamodb:UpdateItem",
      "dynamodb:DeleteItem",
      "dynamodb:BatchWriteItem",
    ]
    resources = [local.audit_table_arn]
  }
}

resource "aws_iam_role_policy" "reaper" {
  name   = "ecs-run-reap"
  role   = aws_iam_role.reaper.id
  policy = data.aws_iam_policy_document.reaper.json
}

resource "aws_scheduler_schedule" "reaper" {
  name                         = "${local.name_prefix}-reaper"
  description                  = "Delete sanitize clones whose TTL tag is past."
  schedule_expression          = "rate(1 hour)"
  schedule_expression_timezone = "UTC"
  state                        = "ENABLED"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = aws_ecs_cluster.sanitize.arn
    role_arn = aws_iam_role.reaper.arn
    input = jsonencode({
      containerOverrides = [
        {
          name    = "sanitize"
          command = ["reap"]
        },
      ]
    })

    ecs_parameters {
      task_definition_arn = aws_ecs_task_definition.sanitize.arn
      launch_type         = "FARGATE"

      network_configuration {
        subnets          = data.aws_subnets.private.ids
        security_groups  = [aws_security_group.task.id]
        assign_public_ip = false
      }
    }
  }
}
