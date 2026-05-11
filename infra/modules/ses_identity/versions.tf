terraform {
  required_version = ">= 1.10.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
      # The aws.management alias is required to publish SES verification and
      # DKIM DNS records into the Management-account hosted zone. The env
      # composition passes it via `providers = { aws = aws, aws.management = ... }`.
      configuration_aliases = [aws.management]
    }
  }
}
