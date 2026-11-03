# Dedicated cluster, task definition, execution role, and log group.
# Not the API task role. The task reads the source writer's class and sets it
# on CreateDBInstance. This composition does not create the clone.

resource "aws_cloudwatch_log_group" "sanitize" {
  name              = "/aws/ecs/${local.name_prefix}"
  retention_in_days = 365
  kms_key_id        = local.central_cmk_arn
}

resource "aws_iam_role" "execution" {
  name               = "${local.name_prefix}-execution"
  description        = "ECS execution role for the sanitize task. Image pull and log writes."
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_assume.json
}

data "aws_iam_policy_document" "execution" {
  source_policy_documents = [
    data.aws_iam_policy_document.deny_audit_log_mutation.json,
    data.aws_iam_policy_document.deny_deployed_release.json,
  ]

  # ecr:GetAuthorizationToken does not support resource-level permissions.
  # Same statement as infra/modules/ecs_service/iam.tf. Already in the R8.7
  # register. This composition does not add a new row for it.
  statement {
    sid       = "EcrAuthToken"
    effect    = "Allow"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }

  statement {
    sid    = "EcrPull"
    effect = "Allow"
    actions = [
      "ecr:BatchCheckLayerAvailability",
      "ecr:GetDownloadUrlForLayer",
      "ecr:BatchGetImage",
    ]
    resources = [module.ecr.repository_arn]
  }

  statement {
    sid    = "Logs"
    effect = "Allow"
    actions = [
      "logs:CreateLogStream",
      "logs:PutLogEvents",
    ]
    resources = [
      aws_cloudwatch_log_group.sanitize.arn,
      "${aws_cloudwatch_log_group.sanitize.arn}:*",
    ]
  }

  statement {
    sid       = "CentralKeyViaEcrLogs"
    effect    = "Allow"
    actions   = ["kms:Decrypt"]
    resources = [local.central_cmk_arn]

    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values = [
        "ecr.${local.aws_region}.amazonaws.com",
        "logs.${local.aws_region}.amazonaws.com",
      ]
    }
  }
}

resource "aws_iam_role_policy" "execution" {
  name   = "sanitize-execution"
  role   = aws_iam_role.execution.id
  policy = data.aws_iam_policy_document.execution.json
}

resource "aws_ecs_cluster" "sanitize" {
  name = local.name_prefix

  setting {
    name  = "containerInsights"
    value = "enabled"
  }

  tags = {
    Name = local.name_prefix
  }
}

resource "aws_ecs_cluster_capacity_providers" "sanitize" {
  cluster_name       = aws_ecs_cluster.sanitize.name
  capacity_providers = ["FARGATE"]

  default_capacity_provider_strategy {
    capacity_provider = "FARGATE"
    weight            = 1
    base              = 1
  }
}

locals {
  sanitize_image = (
    var.sanitize_image_digest != null
    ? "${module.ecr.repository_url}@${var.sanitize_image_digest}"
    : "${module.ecr.repository_url}:${var.sanitize_image_tag}"
  )
}

resource "aws_ecs_task_definition" "sanitize" {
  family                   = local.name_prefix
  cpu                      = "2048"
  memory                   = "8192"
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]

  task_role_arn      = aws_iam_role.job.arn
  execution_role_arn = aws_iam_role.execution.arn

  runtime_platform {
    cpu_architecture        = "X86_64"
    operating_system_family = "LINUX"
  }

  ephemeral_storage {
    size_in_gib = 50
  }

  container_definitions = jsonencode([
    {
      name      = "sanitize"
      image     = local.sanitize_image
      essential = true
      command   = ["run"]

      environment = [
        { name = "SANITIZE_PEPPER_SECRET_ID", value = local.pepper_secret_name },
        { name = "SANITIZE_AUDIT_LOG_GROUP", value = aws_cloudwatch_log_group.audit.name },
        { name = "SANITIZE_DISTRIBUTION_BUCKET", value = local.distribution_bucket },
        { name = "SANITIZE_CLONE_SECURITY_GROUP_ID", value = aws_security_group.clone.id },
        { name = "SANITIZE_SOURCE_CLUSTER_ID", value = "quiver-prod-aurora" },
        { name = "SANITIZE_DB_SUBNET_GROUP", value = "quiver-prod-aurora" },
        { name = "SANITIZE_CENTRAL_CMK_ARN", value = local.central_cmk_arn },
      ]

      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.sanitize.name
          awslogs-region        = local.aws_region
          awslogs-stream-prefix = "sanitize"
          mode                  = "non-blocking"
          max-buffer-size       = "1m"
        }
      }
    },
  ])

  tags = {
    Name = local.name_prefix
  }
}

resource "aws_ecs_task_definition" "sanitize_reaper" {
  family                   = "${local.name_prefix}-reaper"
  cpu                      = "256"
  memory                   = "512"
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]

  task_role_arn      = aws_iam_role.reaper_task.arn
  execution_role_arn = aws_iam_role.execution.arn

  runtime_platform {
    cpu_architecture        = "X86_64"
    operating_system_family = "LINUX"
  }

  container_definitions = jsonencode([
    {
      name      = "sanitize"
      image     = local.sanitize_image
      essential = true
      command   = ["reap"]

      environment = [
        { name = "AWS_REGION", value = local.aws_region },
        { name = "SANITIZE_ECS_CLUSTER", value = aws_ecs_cluster.sanitize.name },
        { name = "SANITIZE_AUDIT_LOG_GROUP", value = aws_cloudwatch_log_group.audit.name },
        { name = "SANITIZE_RUN_FAMILY", value = local.name_prefix },
      ]

      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.sanitize.name
          awslogs-region        = local.aws_region
          awslogs-stream-prefix = "reaper"
          mode                  = "non-blocking"
          max-buffer-size       = "1m"
        }
      }
    },
  ])

  tags = {
    Name = "${local.name_prefix}-reaper"
  }
}
