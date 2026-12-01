# Scheduled Suno CDR harvest (incremental, or queued full). EventBridge every
# 30 minutes → one-off Fargate task. Per-org opt-in (auto_sync_enabled); empty
# list is a no-op.
#
# Dedicated task role (not the interactive API role): split/archive Get plus
# app-fields KMS. Placeholders — do not reference module.sftp_relay (test has
# no relay). Apply this env before infra/security-audit so the harvest role
# exists when it is named on the app-fields key.

locals {
  harvest_task_role_policy_json = jsonencode({
    Version = "2012-10-17"
    Statement = jsondecode(
      replace(
        replace(
          replace(
            replace(
              file("${path.module}/../../../docs/iam/harvest-task-role.policy.json"),
              "<env>", local.env
            ),
            "<hipaa-prod-account-id>", local.hipaa_account_id
          ),
          "<app-fields-kms-key-arn>", local.app_fields_kms_key_arn
        ),
        "<central-cmk-arn>", local.central_cmk_arn
      )
    )
  })
}

data "aws_iam_policy_document" "cdr_harvest_task_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "cdr_harvest_task" {
  name               = "${local.name_prefix}-cdr-harvest-task"
  assume_role_policy = data.aws_iam_policy_document.cdr_harvest_task_assume.json

  tags = {
    Name = "${local.name_prefix}-cdr-harvest-task"
  }
}

resource "aws_iam_role_policy" "cdr_harvest_task" {
  name   = "cdr-harvest"
  role   = aws_iam_role.cdr_harvest_task.id
  policy = local.harvest_task_role_policy_json
}

module "cdr_harvest" {
  source = "../../modules/ecs_scheduled_precompute"

  name_prefix            = local.name_prefix
  job_name               = "cdr-harvest"
  task_family            = "${local.name_prefix}-api-cdr-harvest"
  container_name         = "cdr-harvest"
  log_stream_prefix      = "cdr-harvest"
  scheduler_policy_name  = "ecs-run-cdr-harvest"
  command                = ["node", "dist/jobs/cdr-harvest/run.js"]
  schedule_description   = "Scheduled Suno CDR harvest (incremental or queued full; opted-in orgs)"
  aws_region             = local.aws_region
  aws_account_id         = local.hipaa_account_id
  cluster_arn            = module.ecs_service.cluster_arn
  private_subnet_ids     = module.network.private_subnet_ids
  task_security_group_id = module.ecs_service.task_security_group_id
  task_role_arn          = aws_iam_role.cdr_harvest_task.arn
  execution_role_arn     = module.ecs_service.execution_role_arn

  image_repo_url = module.ecr.repository_url
  image_digest   = var.api_image_digest
  image_tag      = var.api_image_tag

  task_cpu    = 1024
  task_memory = 2048

  log_group_name = module.observability.cdr_harvest_log_group_name

  environment = {
    NODE_ENV               = "production"
    QUIVER_ENV             = local.env
    AWS_REGION             = local.aws_region
    DB_SSL_CA_PATH         = "/opt/aws-rds/global-bundle.pem"
    APP_FIELDS_KMS_KEY_ARN = local.app_fields_kms_key_arn
    FILE_RELAY_BUCKET      = module.sftp_relay.bucket_name
    FILE_RELAY_BACKEND     = "s3"
  }

  secret_env_mappings = {
    DB_HOST     = "${module.secrets.db_credentials_arn}:host::"
    DB_PORT     = "${module.secrets.db_credentials_arn}:port::"
    DB_USER     = "${module.secrets.db_credentials_arn}:username::"
    DB_PASSWORD = "${module.secrets.db_credentials_arn}:password::"
    DB_NAME     = "${module.secrets.db_credentials_arn}:dbname::"
  }

  schedule_expression = "rate(30 minutes)"
  schedule_timezone   = "America/Chicago"
  enabled             = true

  depends_on = [terraform_data.require_prod_image_digests]
}

# Visit-window Suno CDR refresh (Tier 2 every 5 min + weekday 06:00 CT catch-up).
# Reuses module.cdr_harvest's task definition and task role with command override only.
resource "aws_scheduler_schedule_group" "cdr_harvest_visit_window" {
  name = "${local.name_prefix}-cdr-visit-window"
}

data "aws_iam_policy_document" "cdr_harvest_visit_window_scheduler_assume" {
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
      values   = [aws_scheduler_schedule_group.cdr_harvest_visit_window.arn]
    }
  }
}

resource "aws_iam_role" "cdr_harvest_visit_window_scheduler" {
  name               = "${local.name_prefix}-cdr-visit-window-scheduler"
  assume_role_policy = data.aws_iam_policy_document.cdr_harvest_visit_window_scheduler_assume.json

  tags = {
    Name = "${local.name_prefix}-cdr-visit-window-scheduler"
  }
}

data "aws_iam_policy_document" "cdr_harvest_visit_window_run_task" {
  statement {
    sid     = "RunVisitWindowTask"
    effect  = "Allow"
    actions = ["ecs:RunTask"]
    resources = [
      "arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task-definition/${module.cdr_harvest.task_definition_family}:*",
    ]
    condition {
      test     = "StringEquals"
      variable = "ecs:cluster"
      values   = [module.ecs_service.cluster_arn]
    }
  }

  statement {
    sid     = "PassVisitWindowTaskRoles"
    effect  = "Allow"
    actions = ["iam:PassRole"]
    resources = [
      aws_iam_role.cdr_harvest_task.arn,
      module.ecs_service.execution_role_arn,
    ]
    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "cdr_harvest_visit_window_run_task" {
  name   = "ecs-run-cdr-visit-window"
  role   = aws_iam_role.cdr_harvest_visit_window_scheduler.id
  policy = data.aws_iam_policy_document.cdr_harvest_visit_window_run_task.json
}

resource "aws_scheduler_schedule" "cdr_harvest_visit_window" {
  name                         = "${local.name_prefix}-cdr-visit-window"
  group_name                   = aws_scheduler_schedule_group.cdr_harvest_visit_window.name
  description                  = "Visit-window Suno CDR refresh (Tier 2 every 5 min + weekday 06:00 CT catch-up; opted-in orgs)"
  schedule_expression          = "rate(5 minutes)"
  schedule_expression_timezone = "America/Chicago"
  state                        = "ENABLED"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = module.ecs_service.cluster_arn
    role_arn = aws_iam_role.cdr_harvest_visit_window_scheduler.arn
    input = jsonencode({
      containerOverrides = [
        {
          name    = "cdr-harvest"
          command = ["node", "dist/jobs/cdr-harvest/run.js", "--visit-window"]
        },
      ]
    })

    ecs_parameters {
      task_definition_arn = module.cdr_harvest.task_definition_arn
      launch_type         = "FARGATE"
      network_configuration {
        subnets          = module.network.private_subnet_ids
        security_groups  = [module.ecs_service.task_security_group_id]
        assign_public_ip = false
      }
    }
  }

  depends_on = [terraform_data.require_prod_image_digests]
}

# One-off clinical measures backfill. Not the scheduled harvest, and not an
# API service change. Launch with scripts/cd/run-clinical-measures-backfill-task.sh,
# which reads private_subnet_ids and task_security_group_id and sets
# assignPublicIp to DISABLED. Secrets stay in this task definition. Overrides
# are the command, the dry-run flag, the operator slug, and QUIVER_COMMIT_SHA.
resource "aws_ecs_task_definition" "clinical_measures_backfill" {
  family                   = "${local.name_prefix}-api-clinical-measures-backfill"
  cpu                      = 1024
  memory                   = 2048
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  task_role_arn            = aws_iam_role.cdr_harvest_task.arn
  execution_role_arn       = module.ecs_service.execution_role_arn

  runtime_platform {
    cpu_architecture        = "X86_64"
    operating_system_family = "LINUX"
  }

  container_definitions = jsonencode([
    {
      name      = "clinical-measures-backfill"
      image     = var.clinical_measures_backfill_image_digest != null ? "${module.ecr.repository_url}@${var.clinical_measures_backfill_image_digest}" : "${module.ecr.repository_url}@${var.api_image_digest}"
      essential = true
      command   = ["node", "dist/jobs/clinical-measures-backfill/run.js"]
      environment = [
        { name = "NODE_ENV", value = "production" },
        { name = "QUIVER_ENV", value = local.env },
        { name = "AWS_REGION", value = local.aws_region },
        { name = "DB_SSL_CA_PATH", value = "/opt/aws-rds/global-bundle.pem" },
        { name = "APP_FIELDS_KMS_KEY_ARN", value = local.app_fields_kms_key_arn },
        { name = "FILE_RELAY_BUCKET", value = module.sftp_relay.bucket_name },
        { name = "FILE_RELAY_BACKEND", value = "s3" },
      ]
      secrets = [
        { name = "DB_HOST", valueFrom = "${module.secrets.db_credentials_arn}:host::" },
        { name = "DB_PORT", valueFrom = "${module.secrets.db_credentials_arn}:port::" },
        { name = "DB_USER", valueFrom = "${module.secrets.db_credentials_arn}:username::" },
        { name = "DB_PASSWORD", valueFrom = "${module.secrets.db_credentials_arn}:password::" },
        { name = "DB_NAME", valueFrom = "${module.secrets.db_credentials_arn}:dbname::" },
      ]
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = module.observability.cdr_harvest_log_group_name
          awslogs-region        = local.aws_region
          awslogs-stream-prefix = "clinical-measures-backfill"
          mode                  = "non-blocking"
          max-buffer-size       = "1m"
        }
      }
    }
  ])

  tags = {
    Name = "${local.name_prefix}-api-clinical-measures-backfill"
  }
}
