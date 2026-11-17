# The new account's ID comes from the account stack's local state, so it is
# never typed into a file that could be committed.
data "terraform_remote_state" "account" {
  backend = "local"

  config = {
    path = "${path.module}/../account/terraform.tfstate"
  }
}

locals {
  domains_account_id = data.terraform_remote_state.account.outputs.domains_account_id
  admin_role_name    = data.terraform_remote_state.account.outputs.admin_role_name

  common_tags = {
    project    = "quiver"
    managed_by = "terraform"
    module     = "infra/marketing-domains/baseline"
    owner      = "platform"
    card       = "QVR-169"
  }
}

# us-east-1 is required: the Route 53 Domains API is served from there, and its
# CloudTrail events arrive there. The SNS topic and EventBridge rule live in the
# same region. This account is not a HIPAA workload (no PHI, no Quiver), so the
# us-east-2 / us-west-2 lock for AA-HIPAA-Production does not apply.
provider "aws" {
  region              = "us-east-1"
  profile             = var.management_aws_profile
  allowed_account_ids = [local.domains_account_id]

  assume_role {
    role_arn     = "arn:aws:iam::${local.domains_account_id}:role/${local.admin_role_name}"
    session_name = "qvr169-baseline"
  }

  default_tags {
    tags = local.common_tags
  }
}
