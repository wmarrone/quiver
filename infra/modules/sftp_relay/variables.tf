variable "name_prefix" {
  description = "Resource name prefix, e.g. quiver-prod."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]+$", var.name_prefix))
    error_message = "name_prefix must be lowercase, start with a letter, and contain only [a-z0-9-]."
  }
}

variable "env" {
  description = "Environment slug for Secrets Manager naming, e.g. prod."
  type        = string
}

variable "kms_key_arn" {
  description = "Central CMK ARN for S3, Secrets Manager, and CloudWatch Logs."
  type        = string
}

variable "vpc_id" {
  description = "VPC for NLB target group and security groups."
  type        = string
}

variable "public_subnet_ids" {
  description = "Public subnets for the internet-facing NLB."
  type        = list(string)

  validation {
    condition     = length(var.public_subnet_ids) >= 2
    error_message = "Provide at least two public subnets for NLB HA."
  }
}

variable "private_subnet_ids" {
  description = "Private subnets for ECS task ENIs."
  type        = list(string)

  validation {
    condition     = length(var.private_subnet_ids) >= 2
    error_message = "Provide at least two private subnets."
  }
}

variable "ecs_cluster_arn" {
  description = "Existing ECS cluster ARN (typically the API cluster)."
  type        = string
}

variable "ecr_repository_url" {
  description = "ECR repository URL for the SFTPGo wrapper image."
  type        = string
}

variable "ecr_repository_arn" {
  description = "ECR repository ARN for the execution role pull grant."
  type        = string
}

variable "image_digest" {
  description = "Immutable image digest (sha256:<hex>). Preferred over image_tag."
  type        = string
  default     = null

  validation {
    condition     = var.image_digest == null || can(regex("^sha256:[a-f0-9]{64}$", var.image_digest))
    error_message = "image_digest, when set, must look like sha256:<64 hex chars>."
  }
}

variable "image_tag" {
  description = "Image tag fallback when image_digest is null (first apply / bootstrap)."
  type        = string
  default     = "bootstrap"
}

variable "task_cpu" {
  description = "Fargate task CPU units."
  type        = number
  default     = 512
}

variable "task_memory" {
  description = "Fargate task memory in MiB."
  type        = number
  default     = 1024
}

variable "desired_count" {
  description = "Number of running SFTP relay tasks."
  type        = number
  default     = 1
}

variable "log_retention_days" {
  description = "CloudWatch log retention for SFTPGo container logs."
  type        = number
  default     = 365
}

variable "object_retention_days" {
  description = "S3 object expiration (current and noncurrent versions)."
  type        = number
  default     = 90
}

variable "enable_eventbridge_notifications" {
  description = "Emit S3 Object Created events to EventBridge (future ingest hook)."
  type        = bool
  default     = true
}

variable "additional_bucket_arns" {
  description = "Optional extra S3 bucket ARNs the task role may access (future isolated partner buckets)."
  type        = list(string)
  default     = []
}

variable "aws_region" {
  description = "AWS region for S3 and logs."
  type        = string
  default     = "us-east-2"
}

variable "config_secret_recovery_window_days" {
  description = "Secrets Manager recovery window for the SFTP relay config secret."
  type        = number
  default     = 30
}
