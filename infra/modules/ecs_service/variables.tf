variable "name_prefix" {
  description = "Resource name prefix, e.g. quiver-test."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]+$", var.name_prefix))
    error_message = "name_prefix must be lowercase, start with a letter, and contain only [a-z0-9-]."
  }
}

variable "vpc_id" {
  description = "VPC the task SG lives in."
  type        = string
}

variable "private_subnet_ids" {
  description = "Private subnets for ECS task ENIs."
  type        = list(string)

  validation {
    condition     = length(var.private_subnet_ids) >= 2
    error_message = "Provide at least two private subnets for HA."
  }
}

variable "alb_security_group_id" {
  description = "ALB security group; the only source allowed to reach the container_port on the task SG."
  type        = string
}

variable "target_group_arn" {
  description = "ALB target group the service registers against."
  type        = string
}

variable "image_repo_url" {
  description = "ECR repository URL (account.dkr.ecr.region.amazonaws.com/<repo>)."
  type        = string
}

variable "image_digest" {
  description = "Immutable image digest (sha256:<hex>) used for the container image. Preferred over image_tag — the deploy workflow injects this every run."
  type        = string
  default     = null

  validation {
    condition     = var.image_digest == null || can(regex("^sha256:[a-f0-9]{64}$", var.image_digest))
    error_message = "image_digest, when set, must look like sha256:<64 hex chars>."
  }
}

variable "image_tag" {
  description = "Image tag fallback used only when image_digest is null. Convenient for first apply / local emergencies; production deploys always pass image_digest."
  type        = string
  default     = "bootstrap"
}

variable "container_name" {
  description = "Container name inside the task definition."
  type        = string
  default     = "api"
}

variable "container_port" {
  description = "Port the container listens on."
  type        = number
  default     = 3000
}

variable "task_cpu" {
  description = "Task-level vCPU units (1024 = 1 vCPU)."
  type        = number
  default     = 512
}

variable "task_memory" {
  description = "Task-level memory in MiB."
  type        = number
  default     = 1024
}

variable "desired_count" {
  description = "Number of running tasks. 2 minimum for HA across the 2 private subnets."
  type        = number
  default     = 2
}

variable "deployment_minimum_healthy_percent" {
  description = "ECS rolling-deploy floor. 100 keeps the existing capacity online during the deploy."
  type        = number
  default     = 100
}

variable "deployment_maximum_percent" {
  description = "ECS rolling-deploy ceiling. 200 lets ECS double up briefly during the rollout."
  type        = number
  default     = 200
}

variable "health_check_grace_period_seconds" {
  description = "Seconds ECS waits before counting ALB health-check failures."
  type        = number
  default     = 60
}

variable "enable_execute_command" {
  description = "Allow ECS Exec into running tasks (aws ecs execute-command). Off by default; enable per-env when you need an investigation lever."
  type        = bool
  default     = false
}

variable "environment" {
  description = "Plain (non-secret) environment variables injected into the API container."
  type        = map(string)
  default     = {}
}

variable "secret_env_mappings" {
  description = <<-EOT
    Map of env var name -> ECS `secrets[].valueFrom` string. Each entry causes ECS
    to inject a Secrets Manager value (or a JSON key from a secret) as an env var
    at task start. The execution role must have GetSecretValue on every referenced
    secret (it does, via execution_secret_arns).

    Format of valueFrom values:
      - "<secret-arn>"               — the entire secret string
      - "<secret-arn>:<json-key>::"  — one JSON key from a JSON secret

    Example for db credentials shipped as a JSON object {host, port, username, password, dbname}:

      secret_env_mappings = {
        DB_HOST     = "$${db_credentials_arn}:host::"
        DB_PORT     = "$${db_credentials_arn}:port::"
        DB_USER     = "$${db_credentials_arn}:username::"
        DB_PASSWORD = "$${db_credentials_arn}:password::"
        DB_NAME     = "$${db_credentials_arn}:dbname::"
      }

    Empty map = no secrets injected (the runtime path via SecretsLoader still works
    for code that reaches Secrets Manager directly).
  EOT
  type        = map(string)
  default     = {}
}

variable "task_role_policy_json" {
  description = "Fully-formed IAM policy document JSON (with Version + Statement) attached inline to the task role. Composition renders this from docs/iam/api-task-role.policy.json (substituting <env>, <pool-id>, <hipaa-prod-account-id>)."
  type        = string
}

variable "execution_secret_arns" {
  description = "Secret ARNs the execution role may call GetSecretValue on. Used at task start-up only (not for runtime app reads — the task role covers those)."
  type        = list(string)
  default     = []
}

variable "ecr_repository_arn" {
  description = "ARN of the ECR repository the execution role may pull from."
  type        = string
}

variable "log_group_name" {
  description = "CloudWatch log group name for the container's awslogs driver. Pass the observability module's api_log_group_name."
  type        = string
}

variable "log_group_arn" {
  description = "CloudWatch log group ARN for the API service's awslogs driver (singular). Used to scope the execution role's CreateLogStream/PutLogEvents on the API stream."
  type        = string
}

variable "additional_log_group_arns" {
  description = <<-EOT
    Extra CloudWatch log group ARNs the execution role may CreateLogStream / PutLogEvents to.
    Used when the same execution role drives ad-hoc tasks (migrations, seed, repair) whose
    logs ship to separate groups. The migration runner in scripts/cd/run-migration-task.sh
    reuses this role and writes to /aws/ecs/<env>/migrations, which must be listed here.
  EOT
  type        = list(string)
  default     = []
}

variable "kms_key_arn" {
  description = "Central CMK ARN. Granted to the execution role for kms:Decrypt on secret reads."
  type        = string
}

variable "aws_region" {
  description = "AWS region. Used in the awslogs region attribute."
  type        = string
  default     = "us-east-2"
}

# Autoscaling (off by default in test).

variable "enable_autoscaling" {
  description = "Provision Application Auto Scaling on the service (target tracking on CPU + memory)."
  type        = bool
  default     = false
}

variable "autoscaling_min_capacity" {
  description = "Minimum task count when autoscaling is enabled."
  type        = number
  default     = 2
}

variable "autoscaling_max_capacity" {
  description = "Maximum task count when autoscaling is enabled."
  type        = number
  default     = 6
}

variable "autoscaling_cpu_target" {
  description = "Target average CPU utilization (%) for the CPU scaling policy."
  type        = number
  default     = 60
}

variable "autoscaling_memory_target" {
  description = "Target average memory utilization (%) for the memory scaling policy."
  type        = number
  default     = 70
}
