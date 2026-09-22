# Phase 2 Suno landing-zone splitter. Live as of v2026.09.10.1.
# Trigger trust is bound (Events + Scheduler SourceAccount / group SourceArn).
# Dedicated task role (not the API or harvest role). Central CMK
# Decrypt/GenerateDataKey only with kms:ViaService=s3.<region>. Practice
# folders are written before any org is bound, and practice slices containing
# PHI transit the task's ephemeral disk (AWS-managed Fargate key, not the
# central CMK).

data "aws_iam_policy_document" "suno_split_task_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "suno_split_task" {
  name               = "${local.name_prefix}-suno-split-task"
  assume_role_policy = data.aws_iam_policy_document.suno_split_task_assume.json

  tags = {
    Name = "${local.name_prefix}-suno-split-task"
  }
}

data "aws_iam_policy_document" "suno_split_task" {
  statement {
    sid    = "ListInboundPrefix"
    effect = "Allow"
    actions = [
      "s3:ListBucket",
      "s3:GetBucketLocation",
    ]
    resources = [module.sftp_relay.bucket_arn]
    condition {
      test     = "StringLike"
      variable = "s3:prefix"
      values = [
        "partners/suno/inbound/",
        "partners/suno/inbound/*",
      ]
    }
  }

  statement {
    sid    = "GetInboundVersioned"
    effect = "Allow"
    actions = [
      "s3:GetObject",
      "s3:GetObjectVersion",
    ]
    resources = ["${module.sftp_relay.bucket_arn}/partners/suno/inbound/*"]
  }

  statement {
    sid       = "PutSplitPrefix"
    effect    = "Allow"
    actions   = ["s3:PutObject"]
    resources = ["${module.sftp_relay.bucket_arn}/cdr/suno/split/*"]
  }

  statement {
    sid       = "PutArchivePrefix"
    effect    = "Allow"
    actions   = ["s3:PutObject"]
    resources = ["${module.sftp_relay.bucket_arn}/cdr/suno/archive/*"]
  }

  statement {
    sid       = "DeleteInboundCurrentMarker"
    effect    = "Allow"
    actions   = ["s3:DeleteObject"]
    resources = ["${module.sftp_relay.bucket_arn}/partners/suno/inbound/*"]
  }

  statement {
    sid       = "DeleteInboundNonCurrentVersion"
    effect    = "Allow"
    actions   = ["s3:DeleteObjectVersion"]
    resources = ["${module.sftp_relay.bucket_arn}/partners/suno/inbound/*"]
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

resource "aws_iam_role_policy" "suno_split_task" {
  name   = "suno-split-s3"
  role   = aws_iam_role.suno_split_task.id
  policy = data.aws_iam_policy_document.suno_split_task.json
}

module "suno_split" {
  source = "../../modules/ecs_scheduled_precompute"

  name_prefix            = local.name_prefix
  job_name               = "suno-split"
  task_family            = "${local.name_prefix}-api-suno-split"
  container_name         = "suno-split"
  log_stream_prefix      = "suno-split"
  scheduler_policy_name  = "ecs-run-suno-split"
  command                = ["node", "dist/jobs/suno-split/run.js"]
  schedule_description   = "Suno inbound CSV splitter catch-up (15 minutes)"
  aws_region             = local.aws_region
  aws_account_id         = local.hipaa_account_id
  cluster_arn            = module.ecs_service.cluster_arn
  private_subnet_ids     = module.network.private_subnet_ids
  task_security_group_id = module.ecs_service.task_security_group_id
  task_role_arn          = aws_iam_role.suno_split_task.arn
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

  log_group_name = module.observability.suno_split_log_group_name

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
  schedule_group_name = "${local.name_prefix}-suno-split"
  enabled             = true

  depends_on = [terraform_data.require_prod_image_digests]
}

data "aws_iam_policy_document" "suno_split_events_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["events.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.hipaa_account_id]
    }
    condition {
      test     = "ArnLike"
      variable = "aws:SourceArn"
      values   = [aws_cloudwatch_event_rule.suno_inbound_created.arn]
    }
  }
}

resource "aws_iam_role" "suno_split_events" {
  name               = "${local.name_prefix}-suno-split-events"
  assume_role_policy = data.aws_iam_policy_document.suno_split_events_assume.json

  tags = {
    Name = "${local.name_prefix}-suno-split-events"
  }
}

data "aws_iam_policy_document" "suno_split_events_run" {
  statement {
    sid    = "RunSunoSplitTask"
    effect = "Allow"
    actions = [
      "ecs:RunTask",
    ]
    resources = [
      module.suno_split.task_definition_arn,
      "arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task-definition/${module.suno_split.task_definition_family}:*",
    ]
    condition {
      test     = "StringEquals"
      variable = "ecs:cluster"
      values   = [module.ecs_service.cluster_arn]
    }
  }

  statement {
    sid    = "PassSunoSplitRoles"
    effect = "Allow"
    actions = [
      "iam:PassRole",
    ]
    resources = [
      aws_iam_role.suno_split_task.arn,
      module.ecs_service.execution_role_arn,
    ]
  }
}

resource "aws_iam_role_policy" "suno_split_events_run" {
  name   = "ecs-run-suno-split-on-object-created"
  role   = aws_iam_role.suno_split_events.id
  policy = data.aws_iam_policy_document.suno_split_events_run.json
}

resource "aws_cloudwatch_event_rule" "suno_inbound_created" {
  name        = "${local.name_prefix}-suno-inbound-created"
  description = "Run the Suno splitter when an object is created under partners/suno/inbound/ only."

  event_pattern = jsonencode({
    source        = ["aws.s3"]
    "detail-type" = ["Object Created"]
    detail = {
      bucket = {
        name = [module.sftp_relay.bucket_name]
      }
      object = {
        key = [{ prefix = "partners/suno/inbound/" }]
      }
    }
  })
}

resource "aws_cloudwatch_event_target" "suno_inbound_created" {
  rule     = aws_cloudwatch_event_rule.suno_inbound_created.name
  arn      = module.ecs_service.cluster_arn
  role_arn = aws_iam_role.suno_split_events.arn

  ecs_target {
    task_count          = 1
    task_definition_arn = module.suno_split.task_definition_arn
    launch_type         = "FARGATE"
    network_configuration {
      subnets          = module.network.private_subnet_ids
      security_groups  = [module.ecs_service.task_security_group_id]
      assign_public_ip = false
    }
  }

  # Do not pass the S3 event JSON as the ECS task input.
  input = "{}"

  retry_policy {
    maximum_event_age_in_seconds = 600
    maximum_retry_attempts       = 2
  }
}

resource "aws_cloudwatch_metric_alarm" "suno_inbound_created_failed_invocations" {
  alarm_name          = "${local.name_prefix}-suno-inbound-created-failed-invocations"
  alarm_description   = "EventBridge failed to invoke the Suno splitter from the inbound Object-Created rule (includes IAM trust failures)."
  namespace           = "AWS/Events"
  metric_name         = "FailedInvocations"
  statistic           = "Sum"
  period              = 900
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  dimensions = {
    RuleName = aws_cloudwatch_event_rule.suno_inbound_created.name
  }

  alarm_actions = [module.observability.oncall_sns_topic_arn]
  ok_actions    = [module.observability.oncall_sns_topic_arn]
}

resource "aws_cloudwatch_metric_alarm" "suno_split_scheduler_target_errors" {
  alarm_name          = "${local.name_prefix}-suno-split-scheduler-target-errors"
  alarm_description   = "EventBridge Scheduler failed to invoke the Suno splitter (includes IAM trust failures). AWS/Scheduler metrics are dimensioned by ScheduleGroup only."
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
    ScheduleGroup = module.suno_split.schedule_group_name
  }

  alarm_actions = [module.observability.oncall_sns_topic_arn]
  ok_actions    = [module.observability.oncall_sns_topic_arn]
}
