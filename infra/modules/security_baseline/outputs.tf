output "guardduty_detector_id" {
  description = "GuardDuty detector id when enabled in this account, otherwise null."
  value       = var.enable_guardduty ? aws_guardduty_detector.this[0].id : null
}

output "securityhub_arn" {
  description = "Security Hub account ARN when enabled in this account, otherwise null."
  value       = var.enable_securityhub ? aws_securityhub_account.this[0].arn : null
}
