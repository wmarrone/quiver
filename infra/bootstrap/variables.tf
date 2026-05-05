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
