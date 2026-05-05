variable "env" {
  description = "Environment slug used in the secret name prefix, e.g. test or prod."
  type        = string

  validation {
    condition     = can(regex("^(test|prod)$", var.env))
    error_message = "env must be one of: test, prod."
  }
}

variable "kms_key_arn" {
  description = "KMS CMK used to encrypt every secret. Pass the central CMK."
  type        = string
}

variable "recovery_window_days" {
  description = "Days a deleted secret remains recoverable. 0 forces immediate delete (don't use in prod)."
  type        = number
  default     = 30

  validation {
    condition     = var.recovery_window_days == 0 || (var.recovery_window_days >= 7 && var.recovery_window_days <= 30)
    error_message = "recovery_window_days must be 0 or between 7 and 30 inclusive."
  }
}
