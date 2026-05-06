output "cluster_name" {
  description = "ECS cluster name."
  value       = aws_ecs_cluster.this.name
}

output "cluster_arn" {
  description = "ECS cluster ARN."
  value       = aws_ecs_cluster.this.arn
}

output "service_name" {
  description = "ECS service name."
  value       = aws_ecs_service.api.name
}

output "service_arn" {
  description = "ECS service ARN."
  value       = aws_ecs_service.api.id
}

output "task_definition_family" {
  description = "Task definition family name; the deploy workflow's migration script registers a sibling family for one-off migration tasks."
  value       = aws_ecs_task_definition.api.family
}

output "task_definition_arn" {
  description = "Latest task definition revision ARN."
  value       = aws_ecs_task_definition.api.arn
}

output "task_role_arn" {
  description = "Task role ARN; pass to the migration task definition as well."
  value       = aws_iam_role.task.arn
}

output "task_role_name" {
  description = "Task role name (for attaching extra policies from the composition)."
  value       = aws_iam_role.task.name
}

output "execution_role_arn" {
  description = "Execution role ARN; pass to the migration task definition as well."
  value       = aws_iam_role.execution.arn
}

output "execution_role_name" {
  description = "Execution role name."
  value       = aws_iam_role.execution.name
}

output "task_security_group_id" {
  description = "Security group attached to API tasks; pass to the Aurora module's allowed_security_group_ids so the DB accepts traffic from the API."
  value       = aws_security_group.task.id
}
