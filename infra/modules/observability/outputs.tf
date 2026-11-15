output "api_log_group_name" {
  description = "Name of the API CloudWatch log group; pass to the ECS task definition's awslogs driver."
  value       = aws_cloudwatch_log_group.api.name
}

output "api_log_group_arn" {
  description = "ARN of the API log group; useful for IAM Resource scoping."
  value       = aws_cloudwatch_log_group.api.arn
}

output "migrations_log_group_name" {
  description = "Name of the migration-task CloudWatch log group."
  value       = aws_cloudwatch_log_group.migrations.name
}

output "migrations_log_group_arn" {
  description = "ARN of the migration-task log group."
  value       = aws_cloudwatch_log_group.migrations.arn
}

output "precompute_log_group_name" {
  description = "Name of the VCP precompute-task CloudWatch log group."
  value       = aws_cloudwatch_log_group.precompute.name
}

output "precompute_log_group_arn" {
  description = "ARN of the VCP precompute-task log group."
  value       = aws_cloudwatch_log_group.precompute.arn
}

output "document_reaper_log_group_name" {
  description = "Name of the document reaper CloudWatch log group."
  value       = aws_cloudwatch_log_group.document_reaper.name
}

output "document_reaper_log_group_arn" {
  description = "ARN of the document reaper log group."
  value       = aws_cloudwatch_log_group.document_reaper.arn
}

output "marketing_grant_purge_log_group_name" {
  description = "Name of the marketing grant purge CloudWatch log group."
  value       = aws_cloudwatch_log_group.marketing_grant_purge.name
}

output "marketing_grant_purge_log_group_arn" {
  description = "ARN of the marketing grant purge log group."
  value       = aws_cloudwatch_log_group.marketing_grant_purge.arn
}

output "cdr_harvest_log_group_name" {
  description = "Name of the scheduled CDR harvest CloudWatch log group."
  value       = aws_cloudwatch_log_group.cdr_harvest.name
}

output "cdr_harvest_log_group_arn" {
  description = "ARN of the scheduled CDR harvest log group."
  value       = aws_cloudwatch_log_group.cdr_harvest.arn
}

output "suno_split_log_group_name" {
  description = "Name of the Suno inbound splitter CloudWatch log group."
  value       = aws_cloudwatch_log_group.suno_split.name
}

output "suno_split_log_group_arn" {
  description = "ARN of the Suno inbound splitter log group."
  value       = aws_cloudwatch_log_group.suno_split.arn
}

output "work_queue_log_group_name" {
  description = "Name of the background work-queue CloudWatch log group."
  value       = aws_cloudwatch_log_group.work_queue.name
}

output "work_queue_log_group_arn" {
  description = "ARN of the background work-queue log group."
  value       = aws_cloudwatch_log_group.work_queue.arn
}

output "sage_publish_log_group_name" {
  description = "Name of the Sage publisher CloudWatch log group."
  value       = aws_cloudwatch_log_group.sage_publish.name
}

output "sage_publish_log_group_arn" {
  description = "ARN of the Sage publisher log group."
  value       = aws_cloudwatch_log_group.sage_publish.arn
}

output "oncall_sns_topic_arn" {
  description = "On-call SNS topic ARN. Subscribe additional endpoints (Slack, PagerDuty) out-of-band."
  value       = aws_sns_topic.oncall.arn
}
