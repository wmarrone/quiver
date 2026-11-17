output "bot_user_name" {
  value = aws_iam_user.domain_daddy.name
}

output "bot_user_arn" {
  description = "Contains the account ID. Used by verify.sh in memory; do not paste anywhere public."
  value       = aws_iam_user.domain_daddy.arn
}

output "alert_topic_arn" {
  description = "Contains the account ID. Do not paste anywhere public."
  value       = aws_sns_topic.domain_purchase_alerts.arn
}

output "alert_rule_name" {
  value = aws_cloudwatch_event_rule.domain_purchase_and_transfer_in.name
}
