variable "name_prefix" {
  description = "Resource name prefix, e.g. quiver-test."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]+$", var.name_prefix))
    error_message = "name_prefix must be lowercase, start with a letter, and contain only [a-z0-9-]."
  }
}

variable "vpc_id" {
  description = "VPC the cluster lives in."
  type        = string
}

variable "private_subnet_ids" {
  description = "Private subnets for the DB subnet group (need at least 2 in different AZs)."
  type        = list(string)

  validation {
    condition     = length(var.private_subnet_ids) >= 2
    error_message = "Aurora requires a DB subnet group spanning at least two AZs."
  }
}

variable "allowed_security_group_ids" {
  description = "Security groups allowed to ingress on port 3306. The composition passes the ECS task SG (and a bastion SG, if one exists)."
  type        = list(string)
  default     = []
}

variable "kms_key_arn" {
  description = "KMS CMK used for storage, Performance Insights, and the RDS-managed master secret. Pass the central CMK."
  type        = string
}

variable "engine_mode" {
  description = "serverless_v2 (test) or provisioned (prod)."
  type        = string
  default     = "serverless_v2"

  validation {
    condition     = contains(["serverless_v2", "provisioned"], var.engine_mode)
    error_message = "engine_mode must be serverless_v2 or provisioned."
  }
}

variable "engine_version" {
  description = "Aurora MySQL engine version. Policy: always pin the latest available 8.0.* on each module bump. Stay on 8.0.* until Aurora ships an 8.4 line. Aurora minor versions get retired periodically (3.07.x was removed in 2026); re-check `aws rds describe-db-engine-versions --engine aurora-mysql --region us-east-2 --query 'DBEngineVersions[?Status==\\`available\\`].EngineVersion'` whenever you touch this module and bump to the highest available 3.x.x."
  type        = string
  default     = "8.0.mysql_aurora.3.12.0"
}

# Serverless v2 sizing (ignored when engine_mode = provisioned).

variable "serverlessv2_min_capacity" {
  description = "Minimum ACU for Serverless v2. 0.5 is the floor; raising it removes cold-start risk at higher cost."
  type        = number
  default     = 0.5
}

variable "serverlessv2_max_capacity" {
  description = "Maximum ACU for Serverless v2."
  type        = number
  default     = 4
}

# Provisioned sizing (ignored when engine_mode = serverless_v2).

variable "instance_class" {
  description = "Provisioned writer/reader instance class. db.r6g.large is the plan default for prod."
  type        = string
  default     = "db.r6g.large"
}

variable "instance_count" {
  description = "Total instances when engine_mode = provisioned (1 writer + N-1 readers). Set 2 for Multi-AZ."
  type        = number
  default     = 2
}

variable "database_name" {
  description = "Initial database created at cluster bootstrap. The application connects to this name."
  type        = string
  default     = "quiver"
}

variable "master_username" {
  description = "Master username. The RDS-managed master secret stores this + a generated password."
  type        = string
  default     = "quiver_admin"
}

variable "manage_master_user_password" {
  description = "When true, RDS owns the master credential and stores it in an auto-rotated secret (named 'rds!cluster-<uuid>'). RDS forces 7-day rotation that we can't disable, so day-1 the API would go stale within a week — DON'T use without a sync mechanism. When false (default), this module generates a random password, sets it on the cluster, and writes a complete '{username,password,host,port,dbname}' SecretVersion to the API-facing db_credentials_secret_id. Rotation becomes operator-driven (terraform apply -replace=...random_password.master)."
  type        = bool
  default     = false
}

variable "master_password_length" {
  description = "Length of the Terraform-generated master password. Aurora MySQL allows 8–41 chars; we default to 32 alphanumerics (~190 bits of entropy, safely below Aurora's cap)."
  type        = number
  default     = 32

  validation {
    condition     = var.master_password_length >= 16 && var.master_password_length <= 41
    error_message = "master_password_length must be between 16 and 41 (Aurora MySQL caps at 41)."
  }
}

variable "db_credentials_secret_id" {
  description = "Secret id (or ARN) of the API-facing db-credentials secret that this module fills in via aws_secretsmanager_secret_version. Pass module.secrets.db_credentials_arn from the env composition. Set to null to skip the SecretVersion write (e.g. tests, manage_master_user_password=true)."
  type        = string
  default     = null
}

variable "backup_retention_period" {
  description = "Days of automated backups kept. Plan defaults: 7 (test), 35 (prod)."
  type        = number
  default     = 7

  validation {
    condition     = var.backup_retention_period >= 1 && var.backup_retention_period <= 35
    error_message = "backup_retention_period must be between 1 and 35 (Aurora max)."
  }
}

variable "preferred_backup_window" {
  description = "UTC backup window (HH:MM-HH:MM)."
  type        = string
  default     = "07:30-08:30"
}

variable "preferred_maintenance_window" {
  description = "UTC maintenance window (ddd:HH:MM-ddd:HH:MM)."
  type        = string
  default     = "sun:09:00-sun:10:00"
}

variable "deletion_protection" {
  description = "Block accidental cluster delete. Default off so test envs can be torn down cleanly; flip to true for prod."
  type        = bool
  default     = false
}

variable "skip_final_snapshot" {
  description = "Skip the final snapshot on destroy (test only — never in prod)."
  type        = bool
  default     = true
}

variable "performance_insights_retention_days" {
  description = "Performance Insights retention. 7 stays in the free tier; 731 is the long-retention tier (paid)."
  type        = number
  default     = 7

  validation {
    condition     = contains([7, 31, 62, 93, 124, 155, 186, 217, 248, 279, 310, 341, 372, 403, 434, 465, 496, 527, 558, 589, 620, 651, 682, 713, 731], var.performance_insights_retention_days)
    error_message = "performance_insights_retention_days must be 7, 731, or any 31-day multiple between 31 and 731 (AWS-allowed values)."
  }
}

variable "port" {
  description = "TCP port the cluster listens on."
  type        = number
  default     = 3306
}

variable "extra_cluster_parameters" {
  description = "Map of extra cluster-parameter-group settings (parameter_name => value), merged on top of the security baseline."
  type        = map(string)
  default     = {}
}

variable "extra_db_parameters" {
  description = "Map of extra DB-parameter-group settings (parameter_name => value)."
  type        = map(string)
  default     = {}
}
