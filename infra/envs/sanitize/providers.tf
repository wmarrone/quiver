# us-east-2 in AA-HIPAA-Production only (R8.1). No us-east-1 provider.
# This composition does not create CloudFront certificates or Route53 records.
#
# Local applies: set hipaa_aws_profile in terraform.tfvars (gitignored) to the
# Identity Center profile. CI validate does not call AWS.

provider "aws" {
  region              = local.aws_region
  profile             = var.hipaa_aws_profile
  allowed_account_ids = [local.hipaa_account_id]

  default_tags {
    tags = local.common_tags
  }
}
