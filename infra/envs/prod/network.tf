module "network" {
  source = "../../modules/network"

  name_prefix        = local.name_prefix
  vpc_cidr           = local.vpc_cidr
  availability_zones = local.availability_zones

  # Prod: NAT per AZ for AZ-failure-tolerant egress. Test runs a single shared
  # NAT to save ~$32/mo; in prod we accept the second NAT's cost to keep
  # outbound traffic flowing when an AZ degrades.
  single_nat_gateway = false

  # Flow logs are encrypted with the central CMK.
  enable_flow_logs      = true
  flow_logs_kms_key_arn = local.central_cmk_arn
}
