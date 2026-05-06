# Stub `aws.us_east_1` so the module is fmt+validate-clean standalone. The env
# composition's `module "cloudfront_web" { providers = { aws.us_east_1 = aws.us_east_1 } }`
# wiring overrides this with its own us-east-1-configured provider. The
# `configuration_aliases` declaration in versions.tf documents the contract.

provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"
}
