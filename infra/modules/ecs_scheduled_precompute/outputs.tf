output "schedule_name" {
  description = "EventBridge Scheduler schedule name."
  value       = aws_scheduler_schedule.precompute.name
}

output "schedule_arn" {
  description = "EventBridge Scheduler schedule ARN."
  value       = aws_scheduler_schedule.precompute.arn
}

output "schedule_group_name" {
  description = "Scheduler group this job uses (dedicated group or default)."
  value       = var.schedule_group_name != null ? aws_scheduler_schedule_group.this[0].name : "default"
}

output "task_definition_family" {
  description = "Precompute task definition family."
  value       = aws_ecs_task_definition.precompute.family
}

output "task_definition_arn" {
  description = "Latest precompute task definition ARN."
  value       = aws_ecs_task_definition.precompute.arn
}

output "scheduler_role_arn" {
  description = "IAM role EventBridge Scheduler assumes to RunTask."
  value       = aws_iam_role.scheduler.arn
}
