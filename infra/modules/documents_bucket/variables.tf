variable "name_prefix" {
  description = "Resource name prefix, e.g. quiver-test or quiver-dev."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]+$", var.name_prefix))
    error_message = "name_prefix must be lowercase, start with a letter, and contain only [a-z0-9-]."
  }
}

variable "kms_key_arn" {
  description = "Central CMK ARN for SSE-KMS. Never SSE-S3."
  type        = string
}

variable "cors_allowed_origins" {
  description = "SPA origins allowed to PUT/GET/HEAD against the bucket via browser-side presigned URLs. Never '*'."
  type        = list(string)

  validation {
    condition     = length(var.cors_allowed_origins) > 0 && !contains(var.cors_allowed_origins, "*")
    error_message = "cors_allowed_origins must be a non-empty list of concrete origins (never '*')."
  }
}
