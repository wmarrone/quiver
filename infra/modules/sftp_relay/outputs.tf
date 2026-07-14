output "bucket_name" {
  description = "S3 relay bucket name."
  value       = aws_s3_bucket.relay.id
}

output "bucket_arn" {
  description = "S3 relay bucket ARN."
  value       = aws_s3_bucket.relay.arn
}

output "nlb_dns_name" {
  description = "NLB DNS name for Route53 alias."
  value       = aws_lb.sftp.dns_name
}

output "nlb_zone_id" {
  description = "NLB hosted zone id for Route53 alias."
  value       = aws_lb.sftp.zone_id
}

output "config_secret_arn" {
  description = "Secrets Manager ARN for SFTPGo loaddata JSON."
  value       = aws_secretsmanager_secret.config.arn
}

output "config_secret_name" {
  description = "Secrets Manager name for SFTPGo loaddata JSON."
  value       = aws_secretsmanager_secret.config.name
}

output "host_keys_secret_arn" {
  description = "Secrets Manager ARN for SFTP server host private keys."
  value       = aws_secretsmanager_secret.host_keys.arn
}

output "host_keys_secret_name" {
  description = "Secrets Manager name for SFTP server host private keys."
  value       = aws_secretsmanager_secret.host_keys.name
}

output "service_name" {
  description = "ECS service name."
  value       = aws_ecs_service.sftp_relay.name
}

output "log_group_name" {
  description = "CloudWatch log group for SFTPGo."
  value       = aws_cloudwatch_log_group.sftp_relay.name
}

output "task_security_group_id" {
  description = "Security group attached to SFTP relay tasks."
  value       = aws_security_group.task.id
}
