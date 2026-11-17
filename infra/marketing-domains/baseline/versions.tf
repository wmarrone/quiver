terraform {
  required_version = ">= 1.10.0"

  # Local state, gitignored. The access key is deliberately NOT a Terraform
  # resource (QVR-169): aws_iam_access_key would write the secret into state.

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
  }
}
