variable "enable_guardduty" {
  description = "Create a GuardDuty detector in this account. Leave false if the org delegates GuardDuty admin to AA-Security-Audit and auto-enrolls members (preferred)."
  type        = bool
  default     = false
}

variable "guardduty_finding_publishing_frequency" {
  description = "How often the GuardDuty detector publishes findings to its destination."
  type        = string
  default     = "FIFTEEN_MINUTES"

  validation {
    condition     = contains(["FIFTEEN_MINUTES", "ONE_HOUR", "SIX_HOURS"], var.guardduty_finding_publishing_frequency)
    error_message = "Must be one of FIFTEEN_MINUTES, ONE_HOUR, SIX_HOURS."
  }
}

variable "enable_guardduty_s3_data_events" {
  description = "Enable GuardDuty S3 data event monitoring (extra cost; recommended for HIPAA buckets)."
  type        = bool
  default     = true
}

variable "enable_guardduty_kubernetes_audit_logs" {
  description = "Enable GuardDuty EKS audit log monitoring. Off by default — we don't run EKS today."
  type        = bool
  default     = false
}

variable "enable_securityhub" {
  description = "Enable Security Hub in this account. Leave false if the org delegates Security Hub admin and auto-enrolls members (preferred)."
  type        = bool
  default     = false
}

variable "securityhub_enable_default_standards" {
  description = "If enable_securityhub is true, also enable the AWS-default standards (CIS, AWS Foundational Security Best Practices)."
  type        = bool
  default     = true
}
