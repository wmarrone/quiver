variable "name_prefix" {
  description = "Resource name prefix, e.g. quiver-test."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]+$", var.name_prefix))
    error_message = "name_prefix must be lowercase, start with a letter, and contain only [a-z0-9-]."
  }
}

variable "vpc_id" {
  description = "VPC the ALB and target group live in."
  type        = string
}

variable "public_subnet_ids" {
  description = "Public subnets for the ALB (need 2 in different AZs)."
  type        = list(string)

  validation {
    condition     = length(var.public_subnet_ids) >= 2
    error_message = "ALB requires at least two subnets in different AZs."
  }
}

variable "certificate_arn" {
  description = "ACM certificate ARN (us-east-2) for the HTTPS listener. Composition is responsible for provisioning the cert and validating it via Route53."
  type        = string

  validation {
    condition     = can(regex("^arn:aws:acm:[a-z0-9-]+:[0-9]{12}:certificate/", var.certificate_arn))
    error_message = "certificate_arn must look like an ACM certificate ARN."
  }
}

variable "container_port" {
  description = "Port the API container listens on. Target group forwards 443 traffic here."
  type        = number
  default     = 3000
}

variable "health_check_path" {
  description = "Target-group health-check path. App contract is /healthz."
  type        = string
  default     = "/healthz"
}

variable "health_check_matcher" {
  description = "HTTP status codes considered healthy."
  type        = string
  default     = "200"
}

variable "health_check_interval_seconds" {
  description = "Seconds between health checks."
  type        = number
  default     = 30
}

variable "health_check_timeout_seconds" {
  description = "Seconds before a health check is considered failed. Must be < interval."
  type        = number
  default     = 5
}

variable "healthy_threshold" {
  description = "Consecutive successful health checks before a target is marked healthy."
  type        = number
  default     = 2
}

variable "unhealthy_threshold" {
  description = "Consecutive failed health checks before a target is marked unhealthy."
  type        = number
  default     = 3
}

variable "deregistration_delay_seconds" {
  description = "Time the target group waits for in-flight requests to drain before fully removing a target. 30s aligns with the 30s SIGTERM grace in apps/api/src/index.ts."
  type        = number
  default     = 30
}

variable "ssl_policy" {
  description = "ALB SSL policy. ELBSecurityPolicy-TLS13-1-2-2021-06 is the modern AWS-recommended default."
  type        = string
  default     = "ELBSecurityPolicy-TLS13-1-2-2021-06"
}

variable "idle_timeout_seconds" {
  description = "ALB idle timeout."
  type        = number
  default     = 60
}

variable "deletion_protection" {
  description = "Block accidental ALB delete. Off for test, on for prod."
  type        = bool
  default     = false
}

variable "drop_invalid_header_fields" {
  description = "ALB drops invalid HTTP headers before forwarding (defence-in-depth against request smuggling)."
  type        = bool
  default     = true
}

variable "enable_access_logs" {
  description = "Provision an ALB access-log S3 bucket (CMK-encrypted) and enable logging. Off day-1; turn on when audit needs it."
  type        = bool
  default     = false
}

variable "access_logs_kms_key_arn" {
  description = "CMK ARN for the access-log bucket. Required when enable_access_logs = true."
  type        = string
  default     = null
}

variable "access_logs_retention_days" {
  description = "Lifecycle expiration for access logs."
  type        = number
  default     = 90
}
