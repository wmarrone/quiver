terraform {
  required_version = ">= 1.10.0"

  # Partial backend config — the rest is supplied by backend.hcl
  # (`terraform init -backend-config=backend.hcl`). State lives in Management
  # us-east-2 with native S3 locking; KMS = central CMK. See plan §8.3.
  backend "s3" {}

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
  }
}
