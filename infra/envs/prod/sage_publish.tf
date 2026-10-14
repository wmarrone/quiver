# Phase 2c Sage allowlist republish. Live as of v2026.09.10.1.
# Trigger trust is bound (Scheduler SourceAccount / group SourceArn).
# Dedicated task role (not the API or harvest role and not the splitter).
# Get on cdr/suno/split/* only, Put on partners/sage/outbound/input/* only,
# central CMK Decrypt/GenerateDataKey with kms:ViaService=s3.<region>.

data "aws_iam_policy_document" "sage_publish_task_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "sage_publish_task" {
  name               = "${local.name_prefix}-sage-publish-task"
  assume_role_policy = data.aws_iam_policy_document.sage_publish_task_assume.json

  tags = {
    Name = "${local.name_prefix}-sage-publish-task"
  }
}

data "aws_iam_policy_document" "sage_publish_task" {
  statement {
    sid    = "GetSplitPrefix"
    effect = "Allow"
    actions = [
      "s3:GetObject",
    ]
    resources = ["${module.sftp_relay.bucket_arn}/cdr/suno/split/*"]
  }

  statement {
    sid       = "PutSageOutbound"
    effect    = "Allow"
    actions   = ["s3:PutObject"]
    resources = ["${module.sftp_relay.bucket_arn}/partners/sage/outbound/input/*"]
  }

  statement {
    sid    = "S3ViaServiceKms"
    effect = "Allow"
    actions = [
      "kms:Decrypt",
      "kms:GenerateDataKey",
    ]
    resources = [local.central_cmk_arn]
    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["s3.${local.aws_region}.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "sage_publish_task" {
  name   = "sage-publish-s3"
  role   = aws_iam_role.sage_publish_task.id
  policy = data.aws_iam_policy_document.sage_publish_task.json
}

module "sage_publish" {
  source = "../../modules/ecs_scheduled_precompute"

  name_prefix            = local.name_prefix
  job_name               = "sage-publish"
  task_family            = "${local.name_prefix}-api-sage-publish"
  container_name         = "sage-publish"
  log_stream_prefix      = "sage-publish"
  scheduler_policy_name  = "ecs-run-sage-publish"
  command                = ["node", "dist/jobs/sage-publish/run.js"]
  schedule_description   = "Sage allowlist republish from split slices (15 minutes)"
  aws_region             = local.aws_region
  aws_account_id         = local.hipaa_account_id
  cluster_arn            = module.ecs_service.cluster_arn
  private_subnet_ids     = module.network.private_subnet_ids
  task_security_group_id = module.ecs_service.task_security_group_id
  task_role_arn          = aws_iam_role.sage_publish_task.arn
  execution_role_arn     = module.ecs_service.execution_role_arn

  image_repo_url = module.ecr.repository_url
  image_digest   = var.api_image_digest
  image_tag      = var.api_image_tag

  task_cpu              = 1024
  task_memory           = 2048
  stop_timeout          = 120
  ephemeral_storage_gib = 40
  container_ulimits = [
    {
      name      = "nofile"
      softLimit = 8192
      hardLimit = 8192
    },
  ]

  log_group_name = module.observability.sage_publish_log_group_name

  environment = {
    NODE_ENV          = "production"
    QUIVER_ENV        = local.env
    AWS_REGION        = local.aws_region
    DB_SSL_CA_PATH    = "/opt/aws-rds/global-bundle.pem"
    FILE_RELAY_BUCKET = module.sftp_relay.bucket_name
  }

  secret_env_mappings = {
    DB_HOST     = "${module.secrets.db_credentials_arn}:host::"
    DB_PORT     = "${module.secrets.db_credentials_arn}:port::"
    DB_USER     = "${module.secrets.db_credentials_arn}:username::"
    DB_PASSWORD = "${module.secrets.db_credentials_arn}:password::"
    DB_NAME     = "${module.secrets.db_credentials_arn}:dbname::"
  }

  schedule_expression = "rate(15 minutes)"
  schedule_timezone   = "UTC"
  schedule_group_name = "${local.name_prefix}-sage-publish"
  enabled             = true

  depends_on = [terraform_data.require_prod_image_digests]
}

resource "aws_cloudwatch_metric_alarm" "sage_publish_scheduler_target_errors" {
  alarm_name          = "${local.name_prefix}-sage-publish-scheduler-target-errors"
  alarm_description   = "EventBridge Scheduler failed to invoke the Sage publisher (includes IAM trust failures). AWS/Scheduler metrics are dimensioned by ScheduleGroup only."
  namespace           = "AWS/Scheduler"
  metric_name         = "TargetErrorCount"
  statistic           = "Sum"
  period              = 900
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  dimensions = {
    ScheduleGroup = module.sage_publish.schedule_group_name
  }

  alarm_actions = [module.observability.oncall_sns_topic_arn]
  ok_actions    = [module.observability.oncall_sns_topic_arn]
}
