terraform {
  required_version = ">= 1.10.0"

  # Local state, gitignored (see infra/.gitignore). The state holds the new
  # account's ID, which QVR-169 keeps out of the repo and Linear. Recovery is
  # `terraform import aws_organizations_account.domains <account-id>`.

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
  }
}
