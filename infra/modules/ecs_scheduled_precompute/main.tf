# Nightly VCP Planner precompute: EventBridge Scheduler → one-off ECS Fargate task.
# Reuses the API task/execution roles and the same image digest as the API service
# so terraform apply keeps the scheduled command on the current release.

locals {
  container_image = var.image_digest != null ? "${var.image_repo_url}@${var.image_digest}" : "${var.image_repo_url}:${var.image_tag}"
  schedule_name   = "${var.name_prefix}-vcp-precompute"
}

resource "aws_ecs_task_definition" "precompute" {
  family                   = "${var.name_prefix}-api-precompute"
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

  container_definitions = jsonencode([
    merge(
      {
        name      = "precompute"
        image     = local.container_image
        essential = true
        command   = ["node", "dist/jobs/precompute/run.js"]

        environment = [
          for k, v in var.environment : { name = k, value = v }
        ]

        logConfiguration = {
          logDriver = "awslogs"
          options = {
            awslogs-group         = var.log_group_name
            awslogs-region        = var.aws_region
            awslogs-stream-prefix = "precompute"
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
    )
  ])

  tags = {
    Name = "${var.name_prefix}-api-precompute"
  }
}

data "aws_iam_policy_document" "scheduler_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["scheduler.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "scheduler" {
  name               = "${var.name_prefix}-vcp-precompute-scheduler"
  assume_role_policy = data.aws_iam_policy_document.scheduler_assume.json

  tags = {
    Name = "${var.name_prefix}-vcp-precompute-scheduler"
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
      # Allow any revision of this family (terraform updates the TD on each apply).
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
  name   = "ecs-run-precompute"
  role   = aws_iam_role.scheduler.id
  policy = data.aws_iam_policy_document.scheduler_run_task.json
}

resource "aws_scheduler_schedule" "precompute" {
  name                         = local.schedule_name
  group_name                   = "default"
  description                  = "Nightly VCP Planner hours + cohort precompute"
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
