locals {
  container_image = var.image_digest != null ? "${var.image_repo_url}@${var.image_digest}" : "${var.image_repo_url}:${var.image_tag}"

  container_definitions = [
    merge(
      {
        name      = var.container_name
        image     = local.container_image
        essential = true

        portMappings = [
          {
            name          = "http"
            containerPort = var.container_port
            hostPort      = var.container_port
            protocol      = "tcp"
            appProtocol   = "http"
          },
        ]

        environment = [
          for k, v in var.environment : { name = k, value = v }
        ]

        logConfiguration = {
          logDriver = "awslogs"
          options = {
            awslogs-group         = var.log_group_name
            awslogs-region        = var.aws_region
            awslogs-stream-prefix = var.container_name
            mode                  = "non-blocking" # don't block the container if log buffer fills
            max-buffer-size       = "1m"
          }
        }

        # Container-level health check is a belt-and-braces in addition to the ALB
        # target-group health check. Same /healthz contract.
        healthCheck = {
          command     = ["CMD-SHELL", "node -e \"fetch('http://127.0.0.1:${var.container_port}/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\""]
          interval    = 30
          timeout     = 5
          retries     = 3
          startPeriod = 20
        }

        stopTimeout = 30 # gives the API its full SIGTERM grace before SIGKILL
      },

      # ECS-native injection of Secrets Manager values as env vars at task
      # start. Composition wires DB_HOST/PORT/USER/PASSWORD/NAME from the
      # db-credentials secret here. The execution role's Secrets statement
      # already covers GetSecretValue on every secret in execution_secret_arns.
      # Key is omitted (not set to null) when no mappings are declared, so
      # the registered task def is a clean no-secrets shape.
      length(var.secret_env_mappings) > 0 ? {
        secrets = [
          for k, v in var.secret_env_mappings : { name = k, valueFrom = v }
        ]
      } : {},
    ),
  ]
}

resource "aws_ecs_cluster" "this" {
  name = var.name_prefix

  setting {
    name  = "containerInsights"
    value = "enabled"
  }

  tags = {
    Name = var.name_prefix
  }
}

resource "aws_ecs_cluster_capacity_providers" "this" {
  cluster_name       = aws_ecs_cluster.this.name
  capacity_providers = ["FARGATE", "FARGATE_SPOT"]

  default_capacity_provider_strategy {
    capacity_provider = "FARGATE"
    weight            = 1
    base              = 1
  }
}

resource "aws_ecs_task_definition" "api" {
  family                   = "${var.name_prefix}-api"
  cpu                      = var.task_cpu
  memory                   = var.task_memory
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]

  task_role_arn      = aws_iam_role.task.arn
  execution_role_arn = aws_iam_role.execution.arn

  runtime_platform {
    cpu_architecture        = "X86_64"
    operating_system_family = "LINUX"
  }

  container_definitions = jsonencode(local.container_definitions)

  tags = {
    Name = "${var.name_prefix}-api"
  }
}

resource "aws_ecs_service" "api" {
  name            = "${var.name_prefix}-api"
  cluster         = aws_ecs_cluster.this.id
  task_definition = aws_ecs_task_definition.api.arn
  desired_count   = var.desired_count
  launch_type     = "FARGATE"

  enable_execute_command = var.enable_execute_command
  propagate_tags         = "SERVICE"

  health_check_grace_period_seconds = var.health_check_grace_period_seconds

  deployment_minimum_healthy_percent = var.deployment_minimum_healthy_percent
  deployment_maximum_percent         = var.deployment_maximum_percent

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  load_balancer {
    target_group_arn = var.target_group_arn
    container_name   = var.container_name
    container_port   = var.container_port
  }

  network_configuration {
    subnets          = var.private_subnet_ids
    security_groups  = [aws_security_group.task.id]
    assign_public_ip = false
  }

  lifecycle {
    # desired_count is managed here normally, but when autoscaling is on the
    # autoscaling target owns it — ignore drift to prevent fight between
    # Terraform and the scaling policies.
    ignore_changes = [
      desired_count,
    ]
  }

  tags = {
    Name = "${var.name_prefix}-api"
  }

  depends_on = [aws_iam_role_policy.task_inline]
}
