variable "audit_aws_profile" {
  description = "AWS CLI profile (IAM Identity Center) with permissions in AA-Security-Audit (828078129782). Needs kms:GetKeyPolicy / kms:PutKeyPolicy on the central CMK."
  type        = string
}

variable "aws_region" {
  description = "Region the central CMK lives in."
  type        = string
  default     = "us-east-2"
}

variable "audit_account_id" {
  description = "AA-Security-Audit account id. Belt-and-braces against an SSO profile pointing somewhere unexpected."
  type        = string
  default     = "828078129782"
}

variable "central_cmk_key_id" {
  description = "Key id (UUID, not ARN) of the central CMK whose policy this composition owns."
  type        = string
  default     = "fb8d1c16-5cb7-4011-9552-438fc51f0d9b"
}

variable "management_account_id" {
  description = "Management account id. Granted via-service S3 use of the CMK so Terraform state in s3://quiver-tfstate-mgmt-us-east-2 can be encrypted/decrypted."
  type        = string
  default     = "183992491952"
}

variable "hipaa_prod_account_id" {
  description = "AA-HIPAA-Production account id. Granted via-service workload use of the CMK (S3 / RDS / Secrets Manager / CloudWatch Logs / SNS / SQS) for both the test and prod envs."
  type        = string
  default     = "419022575367"
}

variable "app_fields_test_developer_role_arns" {
  description = "IAM role ARNs (Identity Center permission-set roles) allowed to Encrypt/Decrypt the test app-fields CMK for local create/reveal. Empty until named; never apply these ARNs to the prod key."
  type        = list(string)
  default     = []
}

variable "sanitize_apply_role_arns" {
  description = "Identity Center role ARNs that apply infra/envs/sanitize. Granted kms:DescribeKey and kms:CreateGrant (kms:GrantIsForAWSResource) on the sanitize pepper and audit CMKs. Empty until named in terraform.tfvars. Never the workload account root and never an IAM user."
  type        = list(string)
  default     = []

  validation {
    condition = alltrue([
      for arn in var.sanitize_apply_role_arns :
      can(regex("^arn:aws:iam::[0-9]{12}:role/", arn)) && !endswith(arn, ":root")
    ])
    error_message = "sanitize_apply_role_arns must be IAM role ARNs. Never an account root and never an IAM user."
  }
}
