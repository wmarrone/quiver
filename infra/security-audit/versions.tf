terraform {
  required_version = ">= 1.10.0"

  # Local state, same pattern as infra/bootstrap. This composition manages the
  # central CMK's key policy in AA-Security-Audit; storing its state in the
  # encrypted S3 bucket would create a circular dependency on the very policy
  # it manages. Keep the local terraform.tfstate gitignored and treat the
  # source-of-truth as the policy in the AWS API.

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
  }
}
