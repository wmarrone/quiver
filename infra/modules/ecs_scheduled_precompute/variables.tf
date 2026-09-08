# VCP Planner callers must pass explicit overrides so resource *names* stay
# identical to the historical module (avoids replacing the live schedule).
# Defaults use job_name = "vcp-precompute", which yields the same strings.

variable "name_prefix" {
  description = "Resource name prefix, e.g. quiver-test."
  type        = string
}

variable "job_name" {
  description = "Short job id used in default resource names (e.g. vcp-precompute, cdr-harvest)."
  type        = string
  default     = "vcp-precompute"
}

variable "schedule_name" {
  description = "Override EventBridge schedule name. Null keeps $${name_prefix}-$${job_name}."
  type        = string
  default     = null
}

variable "schedule_group_name" {
  description = "Opt-in EventBridge Scheduler group. Null keeps the shared default group (live harvest/VCP schedules). New PHI jobs pass a dedicated group so aws:SourceArn can be group-scoped without sharing default."
  type        = string
  default     = null
}

variable "task_family" {
  description = "Override ECS task definition family. Null keeps $${name_prefix}-api-$${job_name}."
  type        = string
  default     = null
}

variable "scheduler_role_name" {
  description = "Override scheduler IAM role name. Null keeps $${name_prefix}-$${job_name}-scheduler."
  type        = string
  default     = null
}

variable "container_name" {
  description = "Container name inside the task definition."
  type        = string
  default     = "precompute"
}

variable "log_stream_prefix" {
  description = "awslogs stream prefix. Null uses job_name."
  type        = string
  default     = null
}

variable "command" {
  description = "Container command."
  type        = list(string)
  default     = ["node", "dist/jobs/precompute/run.js"]
}

variable "schedule_description" {
  description = "Human-readable schedule description."
  type        = string
  default     = "Nightly VCP Planner hours + cohort precompute"
}

variable "scheduler_policy_name" {
  description = "Inline policy name on the scheduler role. Null keeps ecs-run-$${job_name}."
  type        = string
  default     = null
}

variable "aws_region" {
  description = "AWS region (us-east-2 for HIPAA workloads)."
  type        = string
  default     = "us-east-2"
}

variable "aws_account_id" {
  description = "AWS account id hosting the ECS cluster (for IAM Resource ARNs)."
  type        = string
}

variable "cluster_arn" {
  description = "ECS cluster ARN the schedule targets."
  type        = string
}

variable "private_subnet_ids" {
  description = "Private subnets for the Fargate task ENI."
  type        = list(string)
}

variable "task_security_group_id" {
  description = "Security group attached to the job task (same as API tasks)."
  type        = string
}

variable "task_role_arn" {
  description = "ECS task role ARN (reused from the API service)."
  type        = string
}

variable "execution_role_arn" {
  description = "ECS execution role ARN (reused from the API service)."
  type        = string
}

variable "image_repo_url" {
  description = "ECR repository URL."
  type        = string
}

variable "image_digest" {
  description = "Immutable image digest. Preferred over image_tag."
  type        = string
  default     = null
}

variable "image_tag" {
  description = "Image tag fallback when image_digest is null."
  type        = string
  default     = "bootstrap"
}

variable "task_cpu" {
  description = "Task vCPU units."
  type        = number
  default     = 512
}

variable "task_memory" {
  description = "Task memory MiB."
  type        = number
  default     = 1024
}

variable "log_group_name" {
  description = "CloudWatch log group for the job container."
  type        = string
}

variable "environment" {
  description = "Plain env vars for the container."
  type        = map(string)
  default     = {}
}

variable "secret_env_mappings" {
  description = "Secrets Manager valueFrom mappings (same shape as ecs_service)."
  type        = map(string)
  default     = {}
}

variable "schedule_expression" {
  description = "EventBridge Scheduler cron/rate expression."
  type        = string
  default     = "cron(0 7 * * ? *)"
}

variable "schedule_timezone" {
  description = "IANA timezone for the schedule."
  type        = string
  default     = "America/Chicago"
}

variable "enabled" {
  description = "When false, the schedule exists but is DISABLED."
  type        = bool
  default     = true
}

variable "stop_timeout" {
  description = "Container stopTimeout seconds (Fargate max 120). Default 30 matches ECS."
  type        = number
  default     = 30
}

variable "ephemeral_storage_gib" {
  description = "Fargate ephemeral storage GiB (21–200). Null keeps the platform default (20)."
  type        = number
  default     = null
}

variable "container_ulimits" {
  description = "Container ulimits (e.g. nofile). Empty keeps ECS defaults."
  type = list(object({
    name      = string
    softLimit = number
    hardLimit = number
  }))
  default = []
}
