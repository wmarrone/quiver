provider "aws" {
  region = var.aws_region

  # Refuse to apply against any account other than Management. Belt-and-braces
  # protection on top of the SSO profile selection.
  allowed_account_ids = [var.management_account_id]

  default_tags {
    tags = {
      project     = "quiver"
      environment = "shared"
      managed_by  = "terraform"
      module      = "infra/bootstrap"
      owner       = "platform"
    }
  }
}
