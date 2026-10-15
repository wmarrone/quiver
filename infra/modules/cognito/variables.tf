variable "name_prefix" {
  description = "Resource name prefix, e.g. quiver-test. Used as the user-pool name and the default Cognito-issued domain prefix."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]+$", var.name_prefix))
    error_message = "name_prefix must be lowercase, start with a letter, and contain only [a-z0-9-]."
  }
}

variable "callback_urls" {
  description = "OAuth callback URLs for the app client. Plan §8.4 default: [\"https://api.<domain>/auth/callback\"]."
  type        = list(string)

  validation {
    condition     = length(var.callback_urls) > 0 && alltrue([for u in var.callback_urls : can(regex("^https://", u))])
    error_message = "callback_urls must be non-empty and every entry must use https://."
  }
}

variable "assistant_callback_urls" {
  description = "OAuth callback URLs for the assistant app client. Exact https URLs only; the connector redirect allowlist is a separate env list and ships empty."
  type        = list(string)

  validation {
    condition     = length(var.assistant_callback_urls) > 0 && alltrue([for u in var.assistant_callback_urls : can(regex("^https://", u))])
    error_message = "assistant_callback_urls must be non-empty and every entry must use https://."
  }
}

variable "assistant_logout_urls" {
  description = "Post-logout URLs for the assistant app client. The SPA settings page, with no query string."
  type        = list(string)

  validation {
    condition     = length(var.assistant_logout_urls) > 0 && alltrue([for u in var.assistant_logout_urls : can(regex("^https://", u))])
    error_message = "assistant_logout_urls must be non-empty and every entry must use https://."
  }
}

variable "logout_urls" {
  description = "OAuth post-logout URLs. Plan §8.4 default: [\"https://app.<domain>/logged-out\"]."
  type        = list(string)

  validation {
    condition     = length(var.logout_urls) > 0 && alltrue([for u in var.logout_urls : can(regex("^https://", u))])
    error_message = "logout_urls must be non-empty and every entry must use https://."
  }
}

variable "domain_prefix" {
  description = "Cognito-issued domain prefix (drops into <prefix>.auth.<region>.amazoncognito.com). Defaults to name_prefix; must be unique within the region."
  type        = string
  default     = null

  validation {
    condition     = var.domain_prefix == null || can(regex("^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$", var.domain_prefix))
    error_message = "domain_prefix must match the Cognito-domain charset: [a-z0-9-], 1–63 chars, no leading/trailing hyphen."
  }
}

variable "mfa_configuration" {
  description = "OFF | OPTIONAL | ON. Default OPTIONAL: users can opt in to MFA without forcing it on every account day-1."
  type        = string
  default     = "OPTIONAL"

  validation {
    condition     = contains(["OFF", "OPTIONAL", "ON"], var.mfa_configuration)
    error_message = "mfa_configuration must be OFF, OPTIONAL, or ON."
  }
}

variable "advanced_security_mode" {
  description = "OFF | AUDIT | ENFORCED. ENFORCED actively blocks risky sign-ins (the default for HIPAA-grade pools)."
  type        = string
  default     = "ENFORCED"

  validation {
    condition     = contains(["OFF", "AUDIT", "ENFORCED"], var.advanced_security_mode)
    error_message = "advanced_security_mode must be OFF, AUDIT, or ENFORCED."
  }
}

variable "deletion_protection" {
  description = "Cognito-level delete-protection."
  type        = string
  default     = "ACTIVE"

  validation {
    condition     = contains(["ACTIVE", "INACTIVE"], var.deletion_protection)
    error_message = "deletion_protection must be ACTIVE or INACTIVE."
  }
}

variable "password_minimum_length" {
  description = "Password minimum length. NIST SP 800-63B suggests 8+; the plan's defensive default is 12."
  type        = number
  default     = 12

  validation {
    condition     = var.password_minimum_length >= 8 && var.password_minimum_length <= 99
    error_message = "password_minimum_length must be between 8 and 99 (Cognito limits)."
  }
}

variable "access_token_validity_minutes" {
  description = "Access-token TTL."
  type        = number
  default     = 60
}

variable "id_token_validity_minutes" {
  description = "ID-token TTL."
  type        = number
  default     = 60
}

variable "refresh_token_validity_days" {
  description = "Refresh-token TTL."
  type        = number
  default     = 30
}

variable "auth_session_validity_minutes" {
  description = "Authentication-session TTL (max time a user has to complete a multi-step sign-in). Default 15 minutes so email OTP (10 min) can complete."
  type        = number
  default     = 15
}

variable "supported_identity_providers" {
  description = "Identity providers the app client trusts. Day-1 = COGNITO only; per-tenant federated IdPs are registered at runtime by the API (see docs/identity-and-auth-architecture.md)."
  type        = list(string)
  default     = ["COGNITO"]
}

variable "extra_app_client_attributes" {
  description = "Extra OIDC attributes the app client may read or write (read_attributes / write_attributes). Pass [\"email\", \"given_name\", \"family_name\"] etc. Empty = Cognito defaults."
  type = object({
    read_attributes  = list(string)
    write_attributes = list(string)
  })
  default = {
    read_attributes  = []
    write_attributes = []
  }
}

variable "email_otp_challenge_enabled" {
  description = "When true, provisions Define/Create/Verify auth challenge Lambdas, attaches them to the user pool, and enables ALLOW_CUSTOM_AUTH on the app client."
  type        = bool
  default     = false
}

variable "otp_ses_from_address" {
  description = "Verified SES From address for OTP email (e.g. noreply@example.com). Required when email_otp_challenge_enabled is true."
  type        = string
  default     = ""
}

variable "otp_ses_identity_arn" {
  description = "ARN of the verified SES identity resource allowed for SendEmail (e.g. arn:aws:ses:us-east-2:123456789012:identity/example.com)."
  type        = string
  default     = ""
}

variable "log_retention_days" {
  description = "CloudWatch log retention in days for OTP Lambda log groups. Matches the observability module convention: 90 for test, 365 for prod."
  type        = number
  default     = 90

  validation {
    condition     = contains([0, 1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, 731, 1096, 1827, 2192, 2557, 2922, 3288, 3653], var.log_retention_days)
    error_message = "log_retention_days must be one of the values accepted by aws_cloudwatch_log_group (0 = never expire, or a supported integer)."
  }
}

variable "log_kms_key_arn" {
  description = "KMS key ARN for CloudWatch log group encryption. Pass the central CMK ARN from the env. Null = AWS-owned key (acceptable for local dev; HIPAA envs must set this)."
  type        = string
  default     = null
}
