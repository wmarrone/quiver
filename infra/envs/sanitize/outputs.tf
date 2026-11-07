output "sanitize_release_role_arn" {
  description = "Role that applies the image pin. Bootstrap adds this ARN."
  value       = module.sanitize_release.role_arn
}

output "sanitize_build_role_arn" {
  description = "Role that pushes the test repository."
  value       = module.sanitize_build.role_arn
}

output "job_role_arn" {
  description = "Sanitize ECS task role ARN."
  value       = aws_iam_role.job.arn
}

output "execution_role_arn" {
  description = "Sanitize ECS execution role ARN."
  value       = aws_iam_role.execution.arn
}

output "operator_role_arn" {
  description = "Role a human assumes to start a run and fetch a pack."
  value       = aws_iam_role.operator.arn
}

output "reaper_schedule_role_arn" {
  description = "EventBridge Scheduler role that starts the hourly reap task."
  value       = aws_iam_role.reaper.arn
}

output "pepper_secret_arn" {
  description = "Pepper secret ARN. No value."
  value       = aws_secretsmanager_secret.pepper.arn
}

output "distribution_bucket_name" {
  description = "Pack bucket name."
  value       = aws_s3_bucket.distribution.id
}

output "audit_log_group_name" {
  description = "Audit log group. This is SANITIZE_AUDIT_LOG_GROUP."
  value       = aws_cloudwatch_log_group.audit.name
}

output "ecr_repository_url" {
  description = "Sanitize image repository URL."
  value       = module.ecr.repository_url
}

output "task_security_group_id" {
  description = "Fargate task security group."
  value       = aws_security_group.task.id
}

output "clone_security_group_id" {
  description = "Security group the CLI attaches to the clone."
  value       = aws_security_group.clone.id
}

output "cluster_arn" {
  description = "Sanitize ECS cluster ARN. This is SANITIZE_ECS_CLUSTER."
  value       = aws_ecs_cluster.sanitize.arn
}

output "task_definition_family" {
  description = "Sanitize task definition family. This is SANITIZE_TASK_DEFINITION."
  value       = aws_ecs_task_definition.sanitize.family
}

output "private_subnet_ids" {
  description = "Private subnet ids for SANITIZE_SUBNETS. Join them with commas. Do not copy the ids into docs."
  value       = data.aws_subnets.private.ids
}
