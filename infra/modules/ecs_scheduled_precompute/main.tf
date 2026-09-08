# EventBridge Scheduler → one-off ECS Fargate task from the API image.
# Resource addresses stay `*.precompute` so existing VCP state is not replaced.
# Defaults preserve historical VCP names; pass overrides for a second job
# (CDR harvest) via a second module instance.

locals {
  container_image   = var.image_digest != null ? "${var.image_repo_url}@${var.image_digest}" : "${var.image_repo_url}:${var.image_tag}"
  schedule_name     = coalesce(var.schedule_name, "${var.name_prefix}-${var.job_name}")
  task_family       = coalesce(var.task_family, "${var.name_prefix}-api-${var.job_name}")
  scheduler_role    = coalesce(var.scheduler_role_name, "${var.name_prefix}-${var.job_name}-scheduler")
  log_stream_prefix = coalesce(var.log_stream_prefix, var.job_name)
  scheduler_policy  = coalesce(var.scheduler_policy_name, "ecs-run-${var.job_name}")
  # AWS requires aws:SourceArn on a Scheduler execution role to be a schedule
  # *group* ARN — never a schedule or name prefix. See:
  # https://docs.aws.amazon.com/scheduler/latest/UserGuide/cross-service-confused-deputy-prevention.html
  schedule_group_arn = coalesce(
    try(aws_scheduler_schedule_group.this[0].arn, null),
    "arn:aws:scheduler:${var.aws_region}:${var.aws_account_id}:schedule-group/default",
  )
}

resource "aws_ecs_task_definition" "precompute" {
  family                   = local.task_family
  cpu                      = var.task_cpu
  memory                   = var.task_memory
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]

  task_role_arn      = var.task_role_arn
  execution_role_arn = var.execution_role_arn

  runtime_platform {
    cpu_architecture        = "X86_64"
    operating_system_family = "LINUX"
  }

  dynamic "ephemeral_storage" {
    for_each = var.ephemeral_storage_gib != null ? [var.ephemeral_storage_gib] : []
    content {
      size_in_gib = ephemeral_storage.value
    }
  }

  container_definitions = jsonencode([
    merge(
      {
        name        = var.container_name
        image       = local.container_image
        essential   = true
        command     = var.command
        stopTimeout = var.stop_timeout

        environment = [
          for k, v in var.environment : { name = k, value = v }
        ]

        logConfiguration = {
          logDriver = "awslogs"
          options = {
            awslogs-group         = var.log_group_name
            awslogs-region        = var.aws_region
            awslogs-stream-prefix = local.log_stream_prefix
            mode                  = "non-blocking"
            max-buffer-size       = "1m"
          }
        }
      },
      length(var.secret_env_mappings) > 0 ? {
        secrets = [
          for k, v in var.secret_env_mappings : { name = k, valueFrom = v }
        ]
      } : {},
      length(var.container_ulimits) > 0 ? {
        ulimits = var.container_ulimits
      } : {},
    )
  ])

  tags = {
    Name = local.task_family
  }
}

resource "aws_scheduler_schedule_group" "this" {
  count = var.schedule_group_name != null ? 1 : 0
  name  = var.schedule_group_name
}

data "aws_iam_policy_document" "scheduler_assume" {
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
      values   = [var.aws_account_id]
    }
    condition {
      test     = "ArnLike"
      variable = "aws:SourceArn"
      values   = [local.schedule_group_arn]
    }
  }
}

resource "aws_iam_role" "scheduler" {
  name               = local.scheduler_role
  assume_role_policy = data.aws_iam_policy_document.scheduler_assume.json

  tags = {
    Name = local.scheduler_role
  }
}

data "aws_iam_policy_document" "scheduler_run_task" {
  statement {
    sid    = "RunPrecomputeTask"
    effect = "Allow"
    actions = [
      "ecs:RunTask",
    ]
    resources = [
      aws_ecs_task_definition.precompute.arn,
      "arn:aws:ecs:${var.aws_region}:${var.aws_account_id}:task-definition/${aws_ecs_task_definition.precompute.family}:*",
    ]
    condition {
      test     = "StringEquals"
      variable = "ecs:cluster"
      values   = [var.cluster_arn]
    }
  }

  statement {
    sid    = "PassTaskRoles"
    effect = "Allow"
    actions = [
      "iam:PassRole",
    ]
    resources = [
      var.task_role_arn,
      var.execution_role_arn,
    ]
  }
}

resource "aws_iam_role_policy" "scheduler_run_task" {
  name   = local.scheduler_policy
  role   = aws_iam_role.scheduler.id
  policy = data.aws_iam_policy_document.scheduler_run_task.json
}

resource "aws_scheduler_schedule" "precompute" {
  name                         = local.schedule_name
  group_name                   = var.schedule_group_name != null ? aws_scheduler_schedule_group.this[0].name : "default"
  description                  = var.schedule_description
  schedule_expression          = var.schedule_expression
  schedule_expression_timezone = var.schedule_timezone
  state                        = var.enabled ? "ENABLED" : "DISABLED"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = var.cluster_arn
    role_arn = aws_iam_role.scheduler.arn

    ecs_parameters {
      task_definition_arn = aws_ecs_task_definition.precompute.arn
      launch_type         = "FARGATE"
      network_configuration {
        subnets          = var.private_subnet_ids
        security_groups  = [var.task_security_group_id]
        assign_public_ip = false
      }
    }
  }
}
