resource "aws_cloudwatch_log_group" "api" {
  name              = "/aws/ecs/${var.name_prefix}/api"
  retention_in_days = var.log_retention_days
  kms_key_id        = var.log_kms_key_arn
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
