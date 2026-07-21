variable "hipaa_aws_profile" {
  description = "AWS CLI profile (IAM Identity Center) with permissions in AA-HIPAA-Production (419022575367). Set in terraform.tfvars for local applies."
  type        = string
  default     = null
}
