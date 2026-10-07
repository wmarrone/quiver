variable "aws_region" {
  description = "AWS region for the Terraform state bucket. Must be a HIPAA-allowed region."
  type        = string
  default     = "us-east-2"

  validation {
    condition     = contains(["us-east-2", "us-west-2"], var.aws_region)
    error_message = "Per the HIPAA region lock the state bucket must live in us-east-2 or us-west-2."
  }
}

variable "management_account_id" {
  description = "Account ID of the AWS Management account that owns the state bucket."
  type        = string
  default     = "183992491952"
}

variable "bucket_name" {
  description = "Name of the S3 bucket that will store Terraform state for every Quiver env."
  type        = string
  default     = "quiver-tfstate-mgmt-us-east-2"
}

variable "central_cmk_arn" {
  description = "ARN of the central KMS CMK (in the Security-Audit account) used to encrypt the state bucket."
  type        = string
  default     = "arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b"
}

variable "noncurrent_version_retention_days" {
  description = "How long to keep non-current state object versions before they expire."
  type        = number
  default     = 90
}

variable "cross_account_principal_arns" {
  description = <<-EOT
    IAM principal ARNs (in any account) granted read+write access to the state bucket.
    Cross-account S3 requires both the IAM role's policy AND the bucket policy to allow,
    so principals living outside Management need an entry here.

    Per-environment scoping (e.g. envs/test/* vs envs/prod/*) is enforced by each role's
    own inline IAM policy via s3:prefix conditions — the bucket policy is intentionally
    permissive at the bucket level. Empty list = no cross-account access (initial state).

    Typical content for this repo:
      [
        "arn:aws:iam::419022575367:role/github-actions-deploy-test",
        "arn:aws:iam::419022575367:role/github-actions-deploy-prod",
      ]
  EOT
  type        = list(string)
  default     = []
}

variable "deploy_management_role_principals" {
  description = <<-EOT
    IAM principal ARNs allowed to assume the `quiver-deploy-management` role.
    The role grants Route53 access to the arwaud.com / arrowaud.io zones from
    HIPAA-Production CI runs (which can't authenticate against Management
    directly — local dev uses a second SSO profile instead).

    Empty list = the role isn't created at all (initial bootstrap, before any
    deploy roles exist). Re-apply with the deploy-test (and later
    deploy-prod) role ARNs once the workload envs are up.

    Typical content for this repo:
      [
        "arn:aws:iam::419022575367:role/github-actions-deploy-test",
      ]
  EOT
  type        = list(string)
  default     = []
}
