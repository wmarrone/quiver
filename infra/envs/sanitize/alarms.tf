# On-call topic is the observability module's oncall-${env}. Prod is oncall-prod.
# Looked up by name. No literal ARN.

data "aws_sns_topic" "oncall" {
  name = "oncall-prod"
}

resource "aws_cloudwatch_log_metric_filter" "reap_failed" {
  name           = "${local.name_prefix}-reap-failed"
  log_group_name = aws_cloudwatch_log_group.sanitize.name
  pattern        = "\"reap pass failed\""

  metric_transformation {
    name      = "${local.name_prefix}-reap-failed"
    namespace = "Quiver/Sanitize"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "reap_failed" {
  alarm_name          = "${local.name_prefix}-reap-failed"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 1
  metric_name         = "${local.name_prefix}-reap-failed"
  namespace           = "Quiver/Sanitize"
  period              = 900
  statistic           = "Sum"
  threshold           = 0
  alarm_description   = "A sanitize reaper pass failed."
  alarm_actions       = [data.aws_sns_topic.oncall.arn]
  treat_missing_data  = "notBreaching"
}

resource "aws_cloudwatch_log_metric_filter" "reap_untagged_clone" {
  name           = "${local.name_prefix}-reap-untagged-clone"
  log_group_name = aws_cloudwatch_log_group.sanitize.name
  pattern        = "\"reap untagged clone\""

  metric_transformation {
    name      = "${local.name_prefix}-reap-untagged-clone"
    namespace = "Quiver/Sanitize"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "reap_untagged_clone" {
  alarm_name          = "${local.name_prefix}-reap-untagged-clone"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 1
  metric_name         = "${local.name_prefix}-reap-untagged-clone"
  namespace           = "Quiver/Sanitize"
  period              = 900
  statistic           = "Sum"
  threshold           = 0
  alarm_description   = "A sanitize clone was missing the clone tag or its value was not true."
  alarm_actions       = [data.aws_sns_topic.oncall.arn]
  treat_missing_data  = "notBreaching"
}

resource "aws_cloudwatch_log_metric_filter" "reap_heartbeat" {
  name           = "${local.name_prefix}-reap-heartbeat"
  log_group_name = aws_cloudwatch_log_group.sanitize.name
  pattern        = "\"reap pass ok\""

  metric_transformation {
    name      = "${local.name_prefix}-reap-heartbeat"
    namespace = "Quiver/Sanitize"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "reap_heartbeat" {
  alarm_name          = "${local.name_prefix}-reap-heartbeat"
  comparison_operator = "LessThanThreshold"
  evaluation_periods  = 3
  metric_name         = "${local.name_prefix}-reap-heartbeat"
  namespace           = "Quiver/Sanitize"
  period              = 900
  statistic           = "Sum"
  threshold           = 1
  alarm_description   = "No successful reaper pass in about three 15-minute intervals."
  alarm_actions       = [data.aws_sns_topic.oncall.arn]
  treat_missing_data  = "breaching"
  actions_enabled     = aws_scheduler_schedule.reaper.state == "ENABLED"
}

resource "aws_cloudwatch_log_metric_filter" "deletion_protection" {
  name           = "${local.name_prefix}-deletion-protection"
  log_group_name = aws_cloudwatch_log_group.sanitize.name
  pattern        = "\"clone deletion protection\""

  metric_transformation {
    name      = "${local.name_prefix}-deletion-protection"
    namespace = "Quiver/Sanitize"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "deletion_protection" {
  alarm_name          = "${local.name_prefix}-deletion-protection"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 1
  metric_name         = "${local.name_prefix}-deletion-protection"
  namespace           = "Quiver/Sanitize"
  period              = 900
  statistic           = "Sum"
  threshold           = 0
  alarm_description   = "A sanitize clone has deletion protection on."
  alarm_actions       = [data.aws_sns_topic.oncall.arn]
  treat_missing_data  = "notBreaching"
}

resource "aws_cloudwatch_log_metric_filter" "recovery_point" {
  name           = "${local.name_prefix}-recovery-point"
  log_group_name = aws_cloudwatch_log_group.sanitize.name
  pattern        = "\"clone recovery point\""

  metric_transformation {
    name      = "${local.name_prefix}-recovery-point"
    namespace = "Quiver/Sanitize"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "recovery_point" {
  alarm_name          = "${local.name_prefix}-recovery-point"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 1
  metric_name         = "${local.name_prefix}-recovery-point"
  namespace           = "Quiver/Sanitize"
  period              = 900
  statistic           = "Sum"
  threshold           = 0
  alarm_description   = "A sanitize clone has a backup recovery point."
  alarm_actions       = [data.aws_sns_topic.oncall.arn]
  treat_missing_data  = "notBreaching"
}

resource "aws_cloudwatch_log_metric_filter" "high_share" {
  name           = "${local.name_prefix}-high-share"
  log_group_name = aws_cloudwatch_log_group.audit.name
  pattern        = "\"run.notice\""

  metric_transformation {
    name      = "${local.name_prefix}-high-share"
    namespace = "Quiver/Sanitize"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "high_share" {
  alarm_name          = "${local.name_prefix}-high-share"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 1
  metric_name         = "${local.name_prefix}-high-share"
  namespace           = "Quiver/Sanitize"
  period              = 900
  statistic           = "Sum"
  threshold           = 0
  alarm_description   = "A sanitize run recorded a high-share notice."
  alarm_actions       = [data.aws_sns_topic.oncall.arn]
  treat_missing_data  = "notBreaching"
}
