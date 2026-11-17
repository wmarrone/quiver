provider "aws" {
  # Organizations is a global service, served from us-east-1.
  region              = "us-east-1"
  profile             = var.management_aws_profile
  allowed_account_ids = [var.management_account_id]

  default_tags {
    tags = {
      project    = "quiver"
      managed_by = "terraform"
      module     = "infra/marketing-domains/account"
      owner      = "platform"
      card       = "QVR-169"
    }
  }
}
