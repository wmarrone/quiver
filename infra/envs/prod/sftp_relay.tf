module "sftp_relay" {
  source = "../../modules/sftp_relay"

  name_prefix = local.name_prefix
  env         = local.env
  kms_key_arn = local.central_cmk_arn

  vpc_id             = module.network.vpc_id
  public_subnet_ids  = module.network.public_subnet_ids
  private_subnet_ids = module.network.private_subnet_ids

  ecs_cluster_arn = module.ecs_service.cluster_arn

  ecr_repository_url = module.ecr_sftp.repository_url
  ecr_repository_arn = module.ecr_sftp.repository_arn
  image_digest       = var.sftp_relay_image_digest
  image_tag          = var.sftp_relay_image_tag

  log_retention_days    = 365
  object_retention_days = 90
  desired_count         = 1

  depends_on = [terraform_data.require_prod_image_digests]
}
