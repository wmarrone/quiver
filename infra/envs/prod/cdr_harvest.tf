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
