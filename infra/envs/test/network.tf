module "network" {
  source = "../../modules/network"

  name_prefix        = local.name_prefix
  vpc_cidr           = local.vpc_cidr
  availability_zones = local.availability_zones

  # One NAT for cost; flip to false in prod for AZ-failure-tolerant egress.
  single_nat_gateway = true

  # Flow logs are encrypted with the central CMK.
  enable_flow_logs      = true
  flow_logs_kms_key_arn = local.central_cmk_arn
}
