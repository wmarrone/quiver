variable "hipaa_aws_profile" {
  description = "AWS CLI profile (IAM Identity Center) for AA-HIPAA-Production. Set in terraform.tfvars for local applies. Null uses the ambient credentials."
  type        = string
  default     = null
}

variable "break_glass_role_arns" {
  description = "Exact IAM role ARNs that may read packs besides the operator role. Empty is the expected default until Mark names the break-glass role. Roles only: never an account root, never an IAM user, and never a wildcard."
  type        = list(string)
  default     = []

  validation {
    condition = alltrue([
      for arn in var.break_glass_role_arns :
      can(regex("^arn:aws:iam::[0-9]{12}:role/", arn)) && !endswith(arn, ":root") && !can(regex("[*?]", arn))
    ])
    error_message = "break_glass_role_arns must be exact IAM role ARNs. Never an account root, never an IAM user, and never a value containing * or ?."
  }
}

variable "operator_trust_role_arns" {
  description = "Identity Center permission-set role ARNs allowed to assume the sanitize operator role. No IAM users and no access keys."
  type        = list(string)

  validation {
    condition = length(var.operator_trust_role_arns) > 0 && alltrue([
      for arn in var.operator_trust_role_arns :
      can(regex("^arn:aws:iam::[0-9]{12}:role/", arn)) && !endswith(arn, ":root")
    ])
    error_message = "operator_trust_role_arns must be one or more IAM role ARNs. Never an account root and never an IAM user."
  }
}

variable "sanitize_image_digest" {
  description = "ECR image digest pinned on both task definitions. Null renders the sentinel digest and leaves the reaper schedule DISABLED. A real digest enables the schedule."
  type        = string
  default     = null

  validation {
    condition     = var.sanitize_image_digest == null || can(regex("^sha256:[0-9a-f]{64}$", var.sanitize_image_digest))
    error_message = "sanitize_image_digest must be null or a sha256 digest of 64 hex characters."
  }
}

variable "sanitize_families_recorded" {
  description = "Set by pnpm tf:sync-sanitize-digest. False means neither task definition family exists yet. There is no default: a plan without the sync command fails."
  type        = bool
}

variable "allow_sanitize_digest_change" {
  description = "CI sets this for a real-to-real pin and for the first pin off the sentinel. A laptop apply of any other change leaves it false. It cannot move a real digest back to the sentinel."
  type        = bool
  default     = false
}

variable "ecr_applier_arn_pattern" {
  description = "ArnLike value for the Identity Center permission set that may change the sanitize repository policies. The generated SSO suffix is a wildcard. Not an exact role ARN."
  type        = string

  validation {
    condition = (
      can(regex("^arn:aws:iam::[0-9]{12}:role/aws-reserved/sso\\.amazonaws\\.com/.+", var.ecr_applier_arn_pattern)) &&
      strcontains(var.ecr_applier_arn_pattern, "*") &&
      !strcontains(var.ecr_applier_arn_pattern, "?") &&
      !strcontains(var.ecr_applier_arn_pattern, ":root")
    )
    error_message = "ecr_applier_arn_pattern must be an Identity Center role ARN in aws-reserved/sso.amazonaws.com, with a * wildcard. No ?, no account root, and not an exact role ARN."
  }
}

variable "github_org" {
  description = "GitHub organization that owns the repo. Used in the OIDC trust sub claims."
  type        = string
  default     = "arrow-audiology"
}

variable "github_repo" {
  description = "GitHub repository name. Used in the OIDC trust sub claims."
  type        = string
  default     = "quiver"
}
