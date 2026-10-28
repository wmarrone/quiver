variable "hipaa_aws_profile" {
  description = "AWS CLI profile (IAM Identity Center) for AA-HIPAA-Production. Set in terraform.tfvars for local applies. Null uses the ambient credentials."
  type        = string
  default     = null
}

variable "pepper_kms_key_arn" {
  description = "Pepper CMK key ARN from infra/security-audit output sanitize_pepper_key_arn. Empty on the first apply, before that key exists. Not an alias. Set in terraform.tfvars; do not commit it."
  type        = string
  default     = ""

  validation {
    condition     = var.pepper_kms_key_arn == "" || can(regex("^arn:aws:kms:us-east-2:[0-9]{12}:key/", var.pepper_kms_key_arn))
    error_message = "pepper_kms_key_arn must be a us-east-2 key ARN."
  }
}

variable "audit_kms_key_arn" {
  description = "Audit CMK key ARN from infra/security-audit output sanitize_audit_key_arn. Empty on the first apply, before that key exists. Not an alias. Set in terraform.tfvars; do not commit it."
  type        = string
  default     = ""

  validation {
    condition     = var.audit_kms_key_arn == "" || can(regex("^arn:aws:kms:us-east-2:[0-9]{12}:key/", var.audit_kms_key_arn))
    error_message = "audit_kms_key_arn must be a us-east-2 key ARN."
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
  description = "ECR image digest (sha256:...) pinned on the task definition (R8.6). Null until the operator records the digest after the first push."
  type        = string
  default     = null

  validation {
    condition     = var.sanitize_image_digest == null || startswith(var.sanitize_image_digest, "sha256:")
    error_message = "sanitize_image_digest must be a sha256 digest."
  }
}

variable "sanitize_image_tag" {
  description = "Image tag used only while sanitize_image_digest is null, so the task definition can be created before the first push. Production runs set the digest."
  type        = string
  default     = "bootstrap"
}
