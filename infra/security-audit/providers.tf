provider "aws" {
  region              = var.aws_region
  profile             = var.audit_aws_profile
  allowed_account_ids = [var.audit_account_id]

  default_tags {
    tags = {
      project     = "quiver"
      environment = "shared"
      managed_by  = "terraform"
      module      = "infra/security-audit"
      owner       = "platform"
    }
  }
}
