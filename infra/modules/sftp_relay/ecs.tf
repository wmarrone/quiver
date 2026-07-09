locals {
  container_image = var.image_digest != null ? "${var.ecr_repository_url}@${var.image_digest}" : "${var.ecr_repository_url}:${var.image_tag}"

  container_environment = [
    { name = "AWS_REGION", value = var.aws_region },
    { name = "SFTPGO_CONFIG_SECRET_ARN", value = aws_secretsmanager_secret.config.arn },
    { name = "SFTPGO_RELAY_BUCKET", value = aws_s3_bucket.relay.id },
    { name = "SFTPGO_RELAY_PREFIX", value = "partners/suno/aa/" },
    # Cloud-backend uploads buffer via pipe files; Fargate has no writable "/".
    { name = "SFTPGO_HOOK__MEMORY_PIPES__ENABLED", value = "1" },
  ]

  container_definitions = jsonencode([
    {
      name      = "sftp-relay"
      image     = local.container_image
      essential = true

      portMappings = [
        {
          name          = "sftp"
          containerPort = 2022
          hostPort      = 2022
          protocol      = "tcp"
        },
      ]

      environment = local.container_environment

      secrets = [
        {
          name      = "SFTPGO_LOADDATA_JSON"
          valueFrom = aws_secretsmanager_secret.config.arn
        },
        {
          name      = "SFTPGO_HOST_KEYS_JSON"
          valueFrom = aws_secretsmanager_secret.host_keys.arn
        },
      ]

      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.sftp_relay.name
          awslogs-region        = var.aws_region
          awslogs-stream-prefix = "sftp-relay"
          mode                  = "non-blocking"
          max-buffer-size       = "1m"
        }
      }

      healthCheck = {
        command     = ["CMD-SHELL", "bash -c 'echo > /dev/tcp/127.0.0.1/2022' || exit 1"]
        interval    = 30
        timeout     = 5
        retries     = 3
        startPeriod = 60
      }

      stopTimeout = 30
    },
  ])
}

resource "aws_ecs_task_definition" "sftp_relay" {
  family                   = "${var.name_prefix}-sftp-relay"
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

  container_definitions = local.container_definitions

  tags = {
    Name = "${var.name_prefix}-sftp-relay"
  }
}

resource "aws_ecs_service" "sftp_relay" {
  name            = "${var.name_prefix}-sftp-relay"
  cluster         = var.ecs_cluster_arn
  task_definition = aws_ecs_task_definition.sftp_relay.arn
  desired_count   = var.desired_count
  launch_type     = "FARGATE"

  enable_execute_command = false

  propagate_tags = "SERVICE"

  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.sftp.arn
    container_name   = "sftp-relay"
    container_port   = 2022
  }

  network_configuration {
    subnets          = var.private_subnet_ids
    security_groups  = [aws_security_group.task.id]
    assign_public_ip = false
  }

  health_check_grace_period_seconds = 60

  tags = {
    Name = "${var.name_prefix}-sftp-relay"
  }

  depends_on = [
    aws_lb_listener.sftp,
    aws_iam_role_policy.task_inline,
    aws_iam_role_policy.execution_inline,
  ]
}
