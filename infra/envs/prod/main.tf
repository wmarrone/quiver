locals {
  env         = "prod"
  name_prefix = "quiver-${local.env}"

  aws_region            = "us-east-2"
  hipaa_account_id      = "419022575367"
  management_account_id = "183992491952"

  # Central CMK in AA-Security-Audit. Workspace rule: every workload S3 / Aurora /
  # Secrets Manager / log group encrypts with this key. Never SSE-S3.
  central_cmk_arn = "arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b"

  # Per-environment app-fields CMK (ADR-0005). Must be the key ARN, never an
  # alias ARN — IAM Resource matching ignores aliases (Decrypt sends no KeyId).
  # Never point local .env at this. Paste from:
  #   cd infra/security-audit && terraform output -raw app_fields_prod_key_arn
  app_fields_kms_key_arn = "arn:aws:kms:us-east-2:828078129782:key/aa73dcc9-ca44-4ced-a802-680fda212c82"

  # State bucket from infra/bootstrap. Used to scope the GitHub OIDC role.
  state_bucket_name = "quiver-tfstate-mgmt-us-east-2"
  state_bucket_arn  = "arn:aws:s3:::${local.state_bucket_name}"

  # Per-env separate domains (decisions log §0.11). Prod owns arrowaud.io.
  # Test owns arwaud.com, scoped in envs/test/main.tf.
  zone_name   = "arrowaud.io"
  api_domain  = "api.${local.zone_name}"
  app_domain  = "app.${local.zone_name}"
  care_domain = "care.${local.zone_name}"
  apex_domain = "apex.${local.zone_name}"
  sftp_domain = "sftp.${local.zone_name}"

  web_san_domains = [local.app_domain, local.care_domain, local.apex_domain]

  # Must not overlap test's 10.20.0.0/16; tested-and-prod CIDRs need to stay
  # disjoint in case we ever VPC-peer the two (e.g. for read-only data export).
  vpc_cidr           = "10.30.0.0/16"
  availability_zones = ["us-east-2a", "us-east-2b"]

  ecr_repository_name = "quiver-api-${local.env}"

  # Shared by the API task and the work-queue task. US hosts are not confirmed.
  himsa_noah_es_target = ""

  common_tags = {
    project     = "quiver"
    environment = local.env
    managed_by  = "terraform"
    owner       = "platform"
  }
}

# Hosted zone for arrowaud.io lives in Management. Cross-account lookup via the
# aws.management provider; no zone resource is created here.
data "aws_route53_zone" "mgmt" {
  provider     = aws.management
  name         = local.zone_name
  private_zone = false
}
