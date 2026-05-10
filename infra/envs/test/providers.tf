# Three named providers for the test env:
#
#   aws           - default. us-east-2 in AA-HIPAA-Production. All workload resources.
#   aws.us_east_1 - same account, us-east-1. Only used for the CloudFront viewer cert
#                   (CloudFront viewer certs MUST live in us-east-1; that exception is
#                   allowed by the org SCPs because CloudFront is global).
#   aws.management - us-east-2 in Management. Cross-account access to the Route53
#                    zone (arwaud.com lives in Management) for cert DNS validation
#                    records and the api/app A-aliases.
#
# Two ways to authenticate, picked per caller:
#   - Local: set `hipaa_aws_profile` + `management_aws_profile` in terraform.tfvars
#     to your two SSO profile names. Each provider uses the matching profile
#     directly; no role chaining.
#   - CI: leave both profile vars null so providers fall through to env-credential
#     discovery (OIDC-issued temporary creds for the deploy-test role in
#     HIPAA-Production). Then set `management_assume_role_arn` to the cross-account
#     role created by infra/bootstrap/cross_account_role.tf so the aws.management
#     provider chains into Management via sts:AssumeRole.
#
# allowed_account_ids is belt-and-braces against either auth path landing somewhere
# unexpected.

provider "aws" {
  region              = local.aws_region
  profile             = var.hipaa_aws_profile
  allowed_account_ids = [local.hipaa_account_id]

  default_tags {
    tags = local.common_tags
  }
}

provider "aws" {
  alias               = "us_east_1"
  region              = "us-east-1"
  profile             = var.hipaa_aws_profile
  allowed_account_ids = [local.hipaa_account_id]

  default_tags {
    tags = local.common_tags
  }
}

provider "aws" {
  alias               = "management"
  region              = local.aws_region
  profile             = var.management_aws_profile
  allowed_account_ids = [local.management_account_id]

  dynamic "assume_role" {
    for_each = var.management_assume_role_arn == null ? [] : [1]
    content {
      role_arn     = var.management_assume_role_arn
      session_name = "quiver-deploy-test"
    }
  }

  default_tags {
    tags = local.common_tags
  }
}
