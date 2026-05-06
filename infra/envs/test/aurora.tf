# Aurora Serverless v2 (decisions log §0.3): 0.5–4 ACU, 7-day backups, central
# CMK. The module owns the random_password and writes the full credential JSON
# into module.secrets.db_credentials_arn so the API's SecretsLoader can read it
# unchanged. Ingress on 3306 is restricted to the ECS task SG.

module "aurora" {
  source = "../../modules/aurora"

  name_prefix        = local.name_prefix
  vpc_id             = module.network.vpc_id
  private_subnet_ids = module.network.private_subnet_ids

  allowed_security_group_ids = [module.ecs_service.task_security_group_id]

  kms_key_arn = local.central_cmk_arn

  engine_mode               = "serverless_v2"
  serverlessv2_min_capacity = 0.5
  serverlessv2_max_capacity = 4
  backup_retention_period   = 7

  # Test only — flip both for prod.
  deletion_protection = false
  skip_final_snapshot = true

  database_name   = "quiver"
  master_username = "quiver_admin"

  # Module owns the credential and writes it into the API-facing secret.
  manage_master_user_password = false
  db_credentials_secret_id    = module.secrets.db_credentials_arn
}
