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
# The two profile names come from terraform.tfvars so each developer can wire the
# composition to whichever names they have in ~/.aws/config without a code change.
# allowed_account_ids is belt-and-braces against an SSO profile pointing somewhere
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

  default_tags {
    tags = local.common_tags
  }
}
