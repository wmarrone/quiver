variable "name_prefix" {
  description = "Resource name prefix, e.g. quiver-test."
  type        = string
}

variable "env" {
  description = "Environment slug, e.g. test or prod."
  type        = string
}

variable "log_retention_days" {
  description = "Retention for the API + migration CloudWatch log groups. Plan defaults: 90 (test), 365 (prod)."
  type        = number
  default     = 90
}

variable "log_kms_key_arn" {
  description = "KMS CMK used to encrypt the log groups. Pass the central CMK."
  type        = string
}

variable "oncall_email_addresses" {
  description = "Email addresses subscribed to the on-call SNS topic. Each subscriber must confirm the subscription via the AWS-sent email."
  type        = list(string)
  default     = []
}

# Alarm sources. Each is optional; pass null/empty to skip that alarm group.

variable "alb_arn_suffix" {
  description = "ALB arn_suffix (e.g. app/quiver-test-api/abc123). When set, creates the ALB 5xx alarm."
  type        = string
  default     = null
}

variable "target_group_arn_suffix" {
  description = "Target-group arn_suffix. When set, creates a healthy-host-count alarm."
  type        = string
  default     = null
}

variable "ecs_cluster_name" {
  description = "ECS cluster name. Required to create ECS service alarms."
  type        = string
  default     = null
}

variable "ecs_service_name" {
  description = "ECS service name. When set with ecs_cluster_name, creates a running-task-count alarm."
  type        = string
  default     = null
}

variable "aurora_cluster_identifier" {
  description = "Aurora DB cluster identifier. When set, creates CPU + connections alarms."
  type        = string
  default     = null
}

variable "aurora_max_connections" {
  description = "Soft cap used to compute the connection-saturation alarm threshold (alarm fires above 80% of this)."
  type        = number
  default     = 1000
}

variable "enable_log_liveness_alarms" {
  description = "Enable API and work-queue CloudWatch log-group liveness alarms (treat_missing_data = breaching). Enable in prod; leave false in idle/test environments."
  type        = bool
  default     = false
}
