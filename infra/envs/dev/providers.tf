# Single default provider: us-east-2 in AA-HIPAA-Production. This composition
# only provisions the documents bucket — no CloudFront certs (us-east-1) and no
# Route53 (Management), so the extra provider aliases used by test/prod are
# unnecessary.
#
# Local applies: set `hipaa_aws_profile` in terraform.tfvars to your SSO profile
# name. `terraform init` still needs Management credentials for the state
# bucket (export AWS_PROFILE=<management-sso> for init only).

provider "aws" {
  region              = local.aws_region
  profile             = var.hipaa_aws_profile
  allowed_account_ids = [local.hipaa_account_id]

  default_tags {
    tags = local.common_tags
  }
}
