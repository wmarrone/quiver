locals {
  env         = "dev"
  name_prefix = "quiver-${local.env}"

  aws_region       = "us-east-2"
  hipaa_account_id = "419022575367"

  # Central CMK in AA-Security-Audit. Workspace rule: every workload S3
  # encrypts with this key. Never SSE-S3.
  central_cmk_arn = "arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b"

  common_tags = {
    project     = "quiver"
    environment = local.env
    managed_by  = "terraform"
    owner       = "platform"
  }
}
