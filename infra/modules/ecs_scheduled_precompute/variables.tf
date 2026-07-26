variable "name_prefix" {
  description = "Resource name prefix, e.g. quiver-test."
  type        = string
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
  description = "Security group attached to the precompute task (same as API tasks)."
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
  description = "CloudWatch log group for the precompute container."
  type        = string
}

variable "environment" {
  description = "Plain env vars for the container (QUIVER_ENV, trailing months, etc.)."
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
