locals {
  name_prefix = "quiver-sanitize"

  aws_region       = "us-east-2"
  hipaa_account_id = "419022575367"

  # Central CMK in AA-Security-Audit. Workspace rule: every workload S3 / Aurora /
  # Secrets Manager / log group encrypts with this key. Never SSE-S3.
  # Copied from infra/envs/prod/main.tf. Do not retype this ARN in other files.
  central_cmk_arn = "arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b"

  pepper_secret_name  = "quiver-sanitize/pepper"
  lock_table_name     = "quiver-sanitize-lock"
  audit_table_name    = "quiver-sanitize-audit"
  distribution_bucket = "quiver-sanitize-packs-${local.hipaa_account_id}"

  # AWS appends a 6-character suffix. This pattern is that one secret.
  pepper_secret_arn = "arn:aws:secretsmanager:${local.aws_region}:${local.hipaa_account_id}:secret:${local.pepper_secret_name}-*"
  lock_table_arn    = "arn:aws:dynamodb:${local.aws_region}:${local.hipaa_account_id}:table/${local.lock_table_name}"
  audit_table_arn   = "arn:aws:dynamodb:${local.aws_region}:${local.hipaa_account_id}:table/${local.audit_table_name}"
  rds_arn           = "arn:aws:rds:${local.aws_region}:${local.hipaa_account_id}"

  common_tags = {
    project     = "quiver"
    environment = "sanitize"
    managed_by  = "terraform"
    owner       = "platform"
  }
}
