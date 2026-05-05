variable "repository_name" {
  description = "ECR repository name, e.g. quiver-api-test."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9._/-]*$", var.repository_name))
    error_message = "ECR repository names must match [a-z0-9._/-] and start with [a-z0-9]."
  }
}

variable "kms_key_arn" {
  description = "KMS CMK used to encrypt images at rest. Pass the central CMK."
  type        = string
}

variable "image_tag_mutability" {
  description = "IMMUTABLE keeps the digest pinned to the original tag. MUTABLE lets tags float (don't, for prod images)."
  type        = string
  default     = "IMMUTABLE"

  validation {
    condition     = contains(["IMMUTABLE", "MUTABLE"], var.image_tag_mutability)
    error_message = "image_tag_mutability must be IMMUTABLE or MUTABLE."
  }
}

variable "scan_on_push" {
  description = "Run the basic CVE scanner on every push."
  type        = bool
  default     = true
}

variable "image_retention_count" {
  description = "Keep the last N tagged images; older tagged images expire."
  type        = number
  default     = 30
}

variable "untagged_image_expiry_days" {
  description = "Delete untagged images this many days after push."
  type        = number
  default     = 7
}
