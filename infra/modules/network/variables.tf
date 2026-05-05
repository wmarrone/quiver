variable "name_prefix" {
  description = "Resource name prefix, e.g. quiver-test."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]+$", var.name_prefix))
    error_message = "name_prefix must be lowercase, start with a letter, and contain only [a-z0-9-]."
  }
}

variable "vpc_cidr" {
  description = "VPC CIDR. Use a /16 to leave room for /20 subnets."
  type        = string
  default     = "10.20.0.0/16"
}

variable "availability_zones" {
  description = "Exactly two availability zones in the chosen region."
  type        = list(string)

  validation {
    condition     = length(var.availability_zones) == 2
    error_message = "Network module assumes exactly two AZs."
  }
}

variable "single_nat_gateway" {
  description = "If true, deploy one NAT gateway shared across both AZs (cheaper, no AZ-failure tolerance for egress). If false, deploy one NAT per AZ."
  type        = bool
  default     = true
}

variable "interface_endpoint_services" {
  description = "AWS service short-names to expose as interface VPC endpoints (region prefix is added automatically). Defaults cover the API task's expected egress to AWS APIs."
  type        = list(string)
  default = [
    "secretsmanager",
    "ecr.api",
    "ecr.dkr",
    "logs",
    "sts",
    "kms",
    "ecs",
    "ecs-agent",
    "ecs-telemetry",
  ]
}

variable "enable_flow_logs" {
  description = "If true, send VPC flow logs to CloudWatch Logs."
  type        = bool
  default     = true
}

variable "flow_logs_retention_days" {
  description = "CloudWatch Logs retention for VPC flow logs."
  type        = number
  default     = 90
}

variable "flow_logs_kms_key_arn" {
  description = "CMK ARN used to encrypt the flow-log CloudWatch group. Required when enable_flow_logs = true."
  type        = string
  default     = null
}
