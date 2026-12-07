resource "aws_cloudwatch_log_group" "api" {
  name              = "/aws/ecs/${var.name_prefix}/api"
  retention_in_days = var.log_retention_days
  kms_key_id        = var.log_kms_key_arn
}

resource "aws_cloudwatch_log_metric_filter" "noah_es_app_connection_ceiling" {
  name           = "${var.name_prefix}-noah-es-app-connection-ceiling"
  log_group_name = aws_cloudwatch_log_group.api.name
  pattern        = "\"[noah-es] app-connection ceiling\""

  metric_transformation {
    name      = "NoahEsAppConnectionCeiling"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "noah_es_app_connection_ceiling" {
  alarm_name          = "${var.name_prefix}-noah-es-app-connection-ceiling"
  alarm_description   = "NOAH ES AppConnection posts hit the platform hourly ceiling."
  namespace           = "Quiver/${var.env}"
  metric_name         = "NoahEsAppConnectionCeiling"
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.oncall.arn]
  ok_actions    = [aws_sns_topic.oncall.arn]
}

resource "aws_cloudwatch_log_metric_filter" "noah_es_api_deprecated" {
  name           = "${var.name_prefix}-noah-es-api-deprecated"
  log_group_name = aws_cloudwatch_log_group.api.name
  pattern        = "\"[noah-es] api deprecated\""

  metric_transformation {
    name      = "NoahEsApiDeprecated"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_log_metric_filter" "noah_es_guid_reuse" {
  name           = "${var.name_prefix}-noah-es-guid-reuse"
  log_group_name = aws_cloudwatch_log_group.api.name
  pattern        = "\"[noah-es] guid reuse\""

  metric_transformation {
    name      = "NoahEsGuidReuse"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_log_metric_filter" "noah_es_merge_disagreement" {
  name           = "${var.name_prefix}-noah-es-merge-disagreement"
  log_group_name = aws_cloudwatch_log_group.api.name
  pattern        = "\"[noah-es] merge disagreement\""

  metric_transformation {
    name      = "NoahEsMergeDisagreement"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "noah_es_api_deprecated" {
  alarm_name          = "${var.name_prefix}-noah-es-api-deprecated"
  alarm_description   = "A Noah ES API response carried Noah-Deprecated or Noah-Sunset-Date. There is no in-app warning."
  namespace           = "Quiver/${var.env}"
  metric_name         = "NoahEsApiDeprecated"
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.oncall.arn]
  ok_actions    = [aws_sns_topic.oncall.arn]
}

resource "aws_cloudwatch_metric_alarm" "noah_es_guid_reuse" {
  alarm_name          = "${var.name_prefix}-noah-es-guid-reuse"
  alarm_description   = "Noah reused a guid that already has a delete tombstone. The tombstone holds and the patient is not revived."
  namespace           = "Quiver/${var.env}"
  metric_name         = "NoahEsGuidReuse"
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.oncall.arn]
  ok_actions    = [aws_sns_topic.oncall.arn]
}

resource "aws_cloudwatch_metric_alarm" "noah_es_merge_disagreement" {
  alarm_name          = "${var.name_prefix}-noah-es-merge-disagreement"
  alarm_description   = "Noah sent another merge for a patient Quiver already merged. Quiver did not move the alias. There is no in-app warning."
  namespace           = "Quiver/${var.env}"
  metric_name         = "NoahEsMergeDisagreement"
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.oncall.arn]
  ok_actions    = [aws_sns_topic.oncall.arn]
}

resource "aws_cloudwatch_log_metric_filter" "assistant_cognito_revoke_pending" {
  name           = "${var.name_prefix}-assistant-cognito-revoke-pending"
  log_group_name = aws_cloudwatch_log_group.api.name
  pattern        = "assistant_cognito_revoke_pending"

  metric_transformation {
    name      = "AssistantCognitoRevokePending"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "assistant_cognito_revoke_pending" {
  alarm_name          = "${var.name_prefix}-assistant-cognito-revoke-pending"
  alarm_description   = "Disconnect or refresh reuse could not revoke the Cognito refresh. The grant row is already revoked; Cognito may still accept that refresh until a later retry succeeds."
  namespace           = "Quiver/${var.env}"
  metric_name         = "AssistantCognitoRevokePending"
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.oncall.arn]
  ok_actions    = [aws_sns_topic.oncall.arn]
}

resource "aws_cloudwatch_log_metric_filter" "noah_es_event_ingest_unhealthy" {
  name           = "${var.name_prefix}-noah-es-event-ingest-unhealthy"
  log_group_name = aws_cloudwatch_log_group.api.name
  pattern        = "\"[noah-es] event ingest unhealthy\""

  metric_transformation {
    name      = "NoahEsEventIngestUnhealthy"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "noah_es_event_ingest_unhealthy" {
  alarm_name          = "${var.name_prefix}-noah-es-event-ingest-unhealthy"
  alarm_description   = "A connected NOAH ES practice is not registered, its subscription is missing, or notices are waiting past the backlog alarm. A quiet registered practice does not emit this."
  namespace           = "Quiver/${var.env}"
  metric_name         = "NoahEsEventIngestUnhealthy"
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.oncall.arn]
  ok_actions    = [aws_sns_topic.oncall.arn]
}

# Signed notices only. The webhook task writes the API log group, not the work queue.
resource "aws_cloudwatch_log_metric_filter" "noah_es_webhook_dropped" {
  name           = "${var.name_prefix}-noah-es-webhook-dropped"
  log_group_name = aws_cloudwatch_log_group.api.name
  pattern        = "\"[noah-es] webhook dropped\""

  metric_transformation {
    name      = "NoahEsWebhookDrop"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_log_metric_filter" "noah_es_webhook_skipped" {
  name           = "${var.name_prefix}-noah-es-webhook-skipped"
  log_group_name = aws_cloudwatch_log_group.api.name
  pattern        = "\"[noah-es] webhook skipped\""

  metric_transformation {
    name      = "NoahEsWebhookDrop"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "noah_es_webhook_drop" {
  alarm_name          = "${var.name_prefix}-noah-es-webhook-drop"
  alarm_description   = "A signed NOAH ES notice was dropped or skipped. The log is a count and a reason code."
  namespace           = "Quiver/${var.env}"
  metric_name         = "NoahEsWebhookDrop"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.oncall.arn]
  ok_actions    = [aws_sns_topic.oncall.arn]
}

resource "aws_cloudwatch_log_group" "migrations" {
  name              = "/aws/ecs/${var.name_prefix}/migrations"
  retention_in_days = var.log_retention_days
  kms_key_id        = var.log_kms_key_arn
}

resource "aws_cloudwatch_log_group" "precompute" {
  name              = "/aws/ecs/${var.name_prefix}/precompute"
  retention_in_days = var.log_retention_days
  kms_key_id        = var.log_kms_key_arn
}

resource "aws_cloudwatch_log_group" "document_reaper" {
  name              = "/aws/ecs/${var.name_prefix}/document-reaper"
  retention_in_days = var.log_retention_days
  kms_key_id        = var.log_kms_key_arn
}

resource "aws_cloudwatch_log_group" "marketing_grant_purge" {
  name              = "/aws/ecs/${var.name_prefix}/marketing-grant-purge"
  retention_in_days = var.log_retention_days
  kms_key_id        = var.log_kms_key_arn
}

resource "aws_cloudwatch_log_group" "cdr_harvest" {
  name              = "/aws/ecs/${var.name_prefix}/cdr-harvest"
  retention_in_days = var.log_retention_days
  kms_key_id        = var.log_kms_key_arn
}

resource "aws_cloudwatch_log_group" "suno_split" {
  name              = "/aws/ecs/${var.name_prefix}/suno-split"
  retention_in_days = var.log_retention_days
  kms_key_id        = var.log_kms_key_arn
}

resource "aws_cloudwatch_log_group" "work_queue" {
  name              = "/aws/ecs/${var.name_prefix}/work-queue"
  retention_in_days = var.log_retention_days
  kms_key_id        = var.log_kms_key_arn
}

# The event pass logs this from the webhook kick and from catch-up.
resource "aws_cloudwatch_log_metric_filter" "noah_es_forbidden_breaker_api" {
  name           = "${var.name_prefix}-noah-es-forbidden-breaker-api"
  log_group_name = aws_cloudwatch_log_group.api.name
  pattern        = "\"[noah-es] event fetch forbidden breaker\""

  metric_transformation {
    name      = "NoahEsForbiddenBreaker"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_log_metric_filter" "noah_es_forbidden_breaker_work_queue" {
  name           = "${var.name_prefix}-noah-es-forbidden-breaker-work-queue"
  log_group_name = aws_cloudwatch_log_group.work_queue.name
  pattern        = "\"[noah-es] event fetch forbidden breaker\""

  metric_transformation {
    name      = "NoahEsForbiddenBreaker"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "noah_es_forbidden_breaker" {
  alarm_name          = "${var.name_prefix}-noah-es-forbidden-breaker"
  alarm_description   = "NOAH ES event fetches returned too many 403s. The log is counts only."
  namespace           = "Quiver/${var.env}"
  metric_name         = "NoahEsForbiddenBreaker"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.oncall.arn]
  ok_actions    = [aws_sns_topic.oncall.arn]
}

# Catch-up emits the unhealthy line from this process. Same metric as the API filter.
resource "aws_cloudwatch_log_metric_filter" "noah_es_api_deprecated_work_queue" {
  name           = "${var.name_prefix}-noah-es-api-deprecated-work-queue"
  log_group_name = aws_cloudwatch_log_group.work_queue.name
  pattern        = "\"[noah-es] api deprecated\""

  metric_transformation {
    name      = "NoahEsApiDeprecated"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_log_metric_filter" "noah_es_guid_reuse_work_queue" {
  name           = "${var.name_prefix}-noah-es-guid-reuse-work-queue"
  log_group_name = aws_cloudwatch_log_group.work_queue.name
  pattern        = "\"[noah-es] guid reuse\""

  metric_transformation {
    name      = "NoahEsGuidReuse"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_log_metric_filter" "noah_es_merge_disagreement_work_queue" {
  name           = "${var.name_prefix}-noah-es-merge-disagreement-work-queue"
  log_group_name = aws_cloudwatch_log_group.work_queue.name
  pattern        = "\"[noah-es] merge disagreement\""

  metric_transformation {
    name      = "NoahEsMergeDisagreement"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_log_metric_filter" "noah_es_event_ingest_unhealthy_work_queue" {
  name           = "${var.name_prefix}-noah-es-event-ingest-unhealthy-work-queue"
  log_group_name = aws_cloudwatch_log_group.work_queue.name
  pattern        = "\"[noah-es] event ingest unhealthy\""

  metric_transformation {
    name      = "NoahEsEventIngestUnhealthy"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_log_metric_filter" "work_queue_failed" {
  name           = "${var.name_prefix}-work-queue-failed"
  log_group_name = aws_cloudwatch_log_group.work_queue.name
  pattern        = "?\"[work-queue] Failed\" ?\"[work-queue] Shutdown error\" ?\"status=failed\""

  metric_transformation {
    name      = "WorkQueueFailureEvents"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "work_queue_failures" {
  alarm_name          = "${var.name_prefix}-work-queue-failures"
  alarm_description   = "Background work queue reported a failed job."
  namespace           = "Quiver/${var.env}"
  metric_name         = "WorkQueueFailureEvents"
  statistic           = "Sum"
  period              = 1800
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.oncall.arn]
  ok_actions    = [aws_sns_topic.oncall.arn]
}

resource "aws_cloudwatch_log_metric_filter" "work_queue_deferred" {
  name           = "${var.name_prefix}-work-queue-deferred"
  log_group_name = aws_cloudwatch_log_group.work_queue.name
  pattern        = "\"[work-queue]\" \"status=deferred\""

  metric_transformation {
    name      = "WorkQueueDeferred"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_log_group" "sage_publish" {
  name              = "/aws/ecs/${var.name_prefix}/sage-publish"
  retention_in_days = var.log_retention_days
  kms_key_id        = var.log_kms_key_arn
}

resource "aws_cloudwatch_log_metric_filter" "sage_publish_failed" {
  name           = "${var.name_prefix}-sage-publish-failed"
  log_group_name = aws_cloudwatch_log_group.sage_publish.name
  pattern        = "?\"[sage-publish] Failed\" ?\"[sage-publish] Shutdown error\" ?\"[sage-publish] failed \""

  metric_transformation {
    name      = "SagePublishFailureEvents"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "sage_publish_failures" {
  alarm_name          = "${var.name_prefix}-sage-publish-failures"
  alarm_description   = "Sage publisher reported a failure or crash."
  namespace           = "Quiver/${var.env}"
  metric_name         = "SagePublishFailureEvents"
  statistic           = "Sum"
  period              = 900
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.oncall.arn]
  ok_actions    = [aws_sns_topic.oncall.arn]
}

resource "aws_cloudwatch_log_metric_filter" "suno_split_failed" {
  name           = "${var.name_prefix}-suno-split-failed"
  log_group_name = aws_cloudwatch_log_group.suno_split.name
  pattern        = "?\"[suno-split] Failed\" ?\"[suno-split] Shutdown error\" ?\"count_mismatch\" ?\"[suno-split] failed \""

  metric_transformation {
    name      = "SunoSplitFailureEvents"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "suno_split_failures" {
  alarm_name          = "${var.name_prefix}-suno-split-failures"
  alarm_description   = "Suno inbound splitter reported a failure, count mismatch, or crash."
  namespace           = "Quiver/${var.env}"
  metric_name         = "SunoSplitFailureEvents"
  statistic           = "Sum"
  period              = 900
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.oncall.arn]
  ok_actions    = [aws_sns_topic.oncall.arn]
}

resource "aws_cloudwatch_log_metric_filter" "cdr_harvest_failed" {
  name           = "${var.name_prefix}-cdr-harvest-failed"
  log_group_name = aws_cloudwatch_log_group.cdr_harvest.name
  # OR-terms matching what the job actually prints: a top-level crash, a shutdown
  # failure, and per-org terminal statuses from `runScheduledHarvestTick`.
  pattern = "?\"[cdr-harvest] Failed\" ?\"[cdr-harvest] Shutdown error\" ?\"status=failed\" ?\"status=interrupted\""

  metric_transformation {
    name      = "CdrHarvestFailureEvents"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "cdr_harvest_failures" {
  alarm_name          = "${var.name_prefix}-cdr-harvest-failures"
  alarm_description   = "Scheduled CDR harvest reported failures or interrupted runs."
  namespace           = "Quiver/${var.env}"
  metric_name         = "CdrHarvestFailureEvents"
  statistic           = "Sum"
  period              = 1800
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.oncall.arn]
  ok_actions    = [aws_sns_topic.oncall.arn]
}

# Parse rejections are logged by the API (operator harvest and the webhook drain),
# the work-queue catch-up, and the cdr-harvest task (Suno and Knowledge Base).
# One metric, so a new payload hash pages once from whichever process logged it.
# Same alarm shape as cdr_harvest_failures.
resource "aws_cloudwatch_log_metric_filter" "noah_es_parse_rejected_api" {
  name           = "${var.name_prefix}-noah-es-parse-rejected-api"
  log_group_name = aws_cloudwatch_log_group.api.name
  pattern        = "\"[noah-es] parse_rejected\""

  metric_transformation {
    name      = "NoahEsParseRejected"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_log_metric_filter" "noah_es_parse_rejected_work_queue" {
  name           = "${var.name_prefix}-noah-es-parse-rejected-work-queue"
  log_group_name = aws_cloudwatch_log_group.work_queue.name
  pattern        = "\"[noah-es] parse_rejected\""

  metric_transformation {
    name      = "NoahEsParseRejected"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_log_metric_filter" "noah_es_parse_rejected_cdr_harvest" {
  name           = "${var.name_prefix}-noah-es-parse-rejected-cdr-harvest"
  log_group_name = aws_cloudwatch_log_group.cdr_harvest.name
  pattern        = "\"[noah-es] parse_rejected\""

  metric_transformation {
    name      = "NoahEsParseRejected"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "noah_es_parse_rejected" {
  alarm_name          = "${var.name_prefix}-noah-es-parse-rejected"
  alarm_description   = "A NOAH XML or capture payload was rejected by a size or parse guard."
  namespace           = "Quiver/${var.env}"
  metric_name         = "NoahEsParseRejected"
  statistic           = "Sum"
  period              = 1800
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.oncall.arn]
  ok_actions    = [aws_sns_topic.oncall.arn]
}

# ADR-0008 skips are not failures. These metrics stay off the failure alarm so a
# cluster at cap (or Shape B already-running overlap) is visible without paging.
# Require `[cdr-harvest]` + `status=skipped` so the tick summary (`  - org=… skip=`)
# does not double-count the same skip.
resource "aws_cloudwatch_log_metric_filter" "cdr_harvest_skip_concurrency_cap" {
  name           = "${var.name_prefix}-cdr-harvest-skip-concurrency-cap"
  log_group_name = aws_cloudwatch_log_group.cdr_harvest.name
  pattern        = "\"[cdr-harvest]\" \"status=skipped\" \"skip=concurrency-cap\""

  metric_transformation {
    name      = "CdrHarvestSkipConcurrencyCap"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_log_metric_filter" "cdr_harvest_skip_heavy_cap" {
  name           = "${var.name_prefix}-cdr-harvest-skip-heavy-cap"
  log_group_name = aws_cloudwatch_log_group.cdr_harvest.name
  pattern        = "\"[cdr-harvest]\" \"status=skipped\" \"skip=heavy-cap\""

  metric_transformation {
    name      = "CdrHarvestSkipHeavyCap"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_log_metric_filter" "cdr_harvest_skip_already_running" {
  name           = "${var.name_prefix}-cdr-harvest-skip-already-running"
  log_group_name = aws_cloudwatch_log_group.cdr_harvest.name
  pattern        = "\"[cdr-harvest]\" \"status=skipped\" \"skip=already-running\""

  metric_transformation {
    name      = "CdrHarvestSkipAlreadyRunning"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_log_metric_filter" "cdr_harvest_tick_all_skipped" {
  name           = "${var.name_prefix}-cdr-harvest-tick-all-skipped"
  log_group_name = aws_cloudwatch_log_group.cdr_harvest.name
  pattern        = "\"tick-all-skipped\""

  metric_transformation {
    name      = "CdrHarvestTickAllSkipped"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_sns_topic" "oncall" {
  name              = "oncall-${var.env}"
  kms_master_key_id = var.log_kms_key_arn
}

resource "aws_sns_topic_subscription" "oncall_email" {
  for_each = toset(var.oncall_email_addresses)

  topic_arn = aws_sns_topic.oncall.arn
  protocol  = "email"
  endpoint  = each.key
}

data "aws_caller_identity" "current" {}

locals {
  noah_es_audit_alarm_period = 300

  noah_es_audit_guarded_alarm_names = concat(
    [
      aws_cloudwatch_metric_alarm.noah_es_event_audit_failed.alarm_name,
      aws_cloudwatch_metric_alarm.noah_es_harvest_audit_failed.alarm_name,
    ],
    aws_cloudwatch_metric_alarm.api_log_liveness[*].alarm_name,
    aws_cloudwatch_metric_alarm.work_queue_log_liveness[*].alarm_name,
  )

  noah_es_audit_guarded_filter_names = [
    aws_cloudwatch_log_metric_filter.noah_es_event_audit_failed_api.name,
    aws_cloudwatch_log_metric_filter.noah_es_event_audit_failed_work_queue.name,
    aws_cloudwatch_log_metric_filter.noah_es_harvest_audit_failed_api.name,
    aws_cloudwatch_log_metric_filter.noah_es_harvest_audit_failed_work_queue.name,
  ]
}

# Event-drain and lifecycle audit writes are fail-open. Both API (webhook kick)
# and work-queue (catch-up) emit this exact phrase with a PHI-safe structured record.
resource "aws_cloudwatch_log_metric_filter" "noah_es_event_audit_failed_api" {
  name           = "${var.name_prefix}-noah-es-event-audit-failed-api"
  log_group_name = aws_cloudwatch_log_group.api.name
  pattern        = "\"NOAH ES event audit failed\""

  metric_transformation {
    name      = "NoahEsEventAuditFailed"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_log_metric_filter" "noah_es_event_audit_failed_work_queue" {
  name           = "${var.name_prefix}-noah-es-event-audit-failed-work-queue"
  log_group_name = aws_cloudwatch_log_group.work_queue.name
  pattern        = "\"NOAH ES event audit failed\""

  metric_transformation {
    name      = "NoahEsEventAuditFailed"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "noah_es_event_audit_failed" {
  alarm_name          = "${var.name_prefix}-noah-es-event-audit-failed"
  alarm_description   = "A NOAH ES event or lifecycle audit_log write failed. Events stay fail-open; inspect the structured log record and replay within retention."
  namespace           = "Quiver/${var.env}"
  metric_name         = "NoahEsEventAuditFailed"
  statistic           = "Sum"
  period              = local.noah_es_audit_alarm_period
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  actions_enabled     = true

  alarm_actions = [aws_sns_topic.oncall.arn]
  ok_actions    = [aws_sns_topic.oncall.arn]
}

# Harvest audit writes run from API (operator harvest) and work-queue (collapse).
resource "aws_cloudwatch_log_metric_filter" "noah_es_harvest_audit_failed_api" {
  name           = "${var.name_prefix}-noah-es-harvest-audit-failed-api"
  log_group_name = aws_cloudwatch_log_group.api.name
  pattern        = "\"NOAH ES harvest audit failed\""

  metric_transformation {
    name      = "NoahEsHarvestAuditFailed"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_log_metric_filter" "noah_es_harvest_audit_failed_work_queue" {
  name           = "${var.name_prefix}-noah-es-harvest-audit-failed-work-queue"
  log_group_name = aws_cloudwatch_log_group.work_queue.name
  pattern        = "\"NOAH ES harvest audit failed\""

  metric_transformation {
    name      = "NoahEsHarvestAuditFailed"
    namespace = "Quiver/${var.env}"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "noah_es_harvest_audit_failed" {
  alarm_name          = "${var.name_prefix}-noah-es-harvest-audit-failed"
  alarm_description   = "A NOAH ES harvest audit_log write failed. Inspect the structured log record and replay within retention."
  namespace           = "Quiver/${var.env}"
  metric_name         = "NoahEsHarvestAuditFailed"
  statistic           = "Sum"
  period              = local.noah_es_audit_alarm_period
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  actions_enabled     = true

  alarm_actions = [aws_sns_topic.oncall.arn]
  ok_actions    = [aws_sns_topic.oncall.arn]
}

# Log-group liveness alarms (BH163R-4). Period 3600s = 2x the 30-minute work-queue
# tick schedule (where run.ts logs even when idle). Enabled in prod only.
resource "aws_cloudwatch_metric_alarm" "api_log_liveness" {
  count               = var.enable_log_liveness_alarms ? 1 : 0
  alarm_name          = "${var.name_prefix}-api-log-liveness"
  alarm_description   = "The API CloudWatch log group received no log events for 1 hour. Check awslogs delivery and ECS task health."
  namespace           = "AWS/Logs"
  metric_name         = "IncomingLogEvents"
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  actions_enabled     = true

  dimensions = {
    LogGroupName = aws_cloudwatch_log_group.api.name
  }

  alarm_actions = [aws_sns_topic.oncall.arn]
  ok_actions    = [aws_sns_topic.oncall.arn]
}

resource "aws_cloudwatch_metric_alarm" "work_queue_log_liveness" {
  count               = var.enable_log_liveness_alarms ? 1 : 0
  alarm_name          = "${var.name_prefix}-work-queue-log-liveness"
  alarm_description   = "The work-queue CloudWatch log group received no log events for 1 hour (2x the 30m tick cadence). Check EventBridge Scheduler and awslogs."
  namespace           = "AWS/Logs"
  metric_name         = "IncomingLogEvents"
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  actions_enabled     = true

  dimensions = {
    LogGroupName = aws_cloudwatch_log_group.work_queue.name
  }

  alarm_actions = [aws_sns_topic.oncall.arn]
  ok_actions    = [aws_sns_topic.oncall.arn]
}

# Tamper alert (BH163R-5): notifies on-call if the NOAH ES audit or liveness
# alarms are modified, deleted, or have actions disabled via CloudWatch API.
resource "aws_cloudwatch_event_rule" "noah_es_audit_alarm_tamper" {
  name        = "${var.name_prefix}-noah-es-audit-alarm-tamper"
  description = "Alerts on-call when NOAH ES audit or log-liveness CloudWatch alarms are modified, deleted, or have actions disabled."

  event_pattern = jsonencode({
    source      = ["aws.cloudwatch"]
    detail-type = ["AWS API Call via CloudTrail"]
    detail = {
      eventSource = ["monitoring.amazonaws.com"]
      eventName   = ["DisableAlarmActions", "DeleteAlarms", "PutMetricAlarm"]
      "$or" = [
        {
          requestParameters = {
            alarmName = local.noah_es_audit_guarded_alarm_names
          }
        },
        {
          requestParameters = {
            alarmNames = local.noah_es_audit_guarded_alarm_names
          }
        },
      ]
    }
  })
}

resource "aws_cloudwatch_event_target" "noah_es_audit_alarm_tamper_oncall" {
  rule      = aws_cloudwatch_event_rule.noah_es_audit_alarm_tamper.name
  target_id = "oncall-sns"
  arn       = aws_sns_topic.oncall.arn
}

# Tamper alert for the four CloudWatch log metric filters feeding the audit alarms
# (BH163C-3): deleting or editing a filter would silence the alarms without tripping
# liveness or alarm-level tamper detection.
resource "aws_cloudwatch_event_rule" "noah_es_audit_filter_tamper" {
  name        = "${var.name_prefix}-noah-es-audit-filter-tamper"
  description = "Alerts on-call when NOAH ES audit CloudWatch log metric filters are modified or deleted."

  event_pattern = jsonencode({
    source      = ["aws.logs"]
    detail-type = ["AWS API Call via CloudTrail"]
    detail = {
      eventSource = ["logs.amazonaws.com"]
      eventName   = ["PutMetricFilter", "DeleteMetricFilter"]
      requestParameters = {
        filterName = local.noah_es_audit_guarded_filter_names
      }
    }
  })
}

resource "aws_cloudwatch_event_target" "noah_es_audit_filter_tamper_oncall" {
  rule      = aws_cloudwatch_event_rule.noah_es_audit_filter_tamper.name
  target_id = "oncall-sns"
  arn       = aws_sns_topic.oncall.arn
}

data "aws_iam_policy_document" "oncall_topic_policy" {
  statement {
    sid    = "DefaultAccountOwner"
    effect = "Allow"

    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::${data.aws_caller_identity.current.account_id}:root"]
    }

    actions = [
      "sns:GetTopicAttributes",
      "sns:SetTopicAttributes",
      "sns:AddPermission",
      "sns:RemovePermission",
      "sns:DeleteTopic",
      "sns:Subscribe",
      "sns:ListSubscriptionsByTopic",
      "sns:Publish",
    ]
    resources = [aws_sns_topic.oncall.arn]

    condition {
      test     = "StringEquals"
      variable = "AWS:SourceOwner"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }

  statement {
    sid    = "AllowCloudWatchAlarmsPublish"
    effect = "Allow"

    principals {
      type        = "Service"
      identifiers = ["cloudwatch.amazonaws.com"]
    }

    actions   = ["sns:Publish"]
    resources = [aws_sns_topic.oncall.arn]

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }

  statement {
    sid    = "AllowEventBridgeTamperPublish"
    effect = "Allow"

    principals {
      type        = "Service"
      identifiers = ["events.amazonaws.com"]
    }

    actions   = ["sns:Publish"]
    resources = [aws_sns_topic.oncall.arn]

    condition {
      test     = "ArnEquals"
      variable = "aws:SourceArn"
      values   = [
        aws_cloudwatch_event_rule.noah_es_audit_alarm_tamper.arn,
        aws_cloudwatch_event_rule.noah_es_audit_filter_tamper.arn,
      ]
    }
  }
}

resource "aws_sns_topic_policy" "oncall" {
  arn    = aws_sns_topic.oncall.arn
  policy = data.aws_iam_policy_document.oncall_topic_policy.json
}
