# Aurora MySQL — Multi-AZ provisioned cluster (decisions log §0.3).
#
# 1 writer + 1 reader on db.r6g.large across two AZs, 35-day backup retention,
# deletion protection on, final-snapshot required on destroy. Same auth path as
# test: module owns the random_password and mirrors the full credential JSON
# into module.secrets.db_credentials_arn so the API's SecretsLoader can read it
# unchanged. Ingress on 3306 is restricted to the ECS task SG.

module "aurora" {
  source = "../../modules/aurora"

  name_prefix        = local.name_prefix
  vpc_id             = module.network.vpc_id
  private_subnet_ids = module.network.private_subnet_ids

  allowed_security_group_ids = [module.ecs_service.task_security_group_id]

  kms_key_arn = local.central_cmk_arn

  # Provisioned, not serverless. Writer (index 0) + reader (index 1) on
  # db.r6g.large; Aurora places them in separate AZs because the subnet group
  # spans both.
  engine_mode             = "provisioned"
  instance_class          = "db.r6g.large"
  instance_count          = 2
  backup_retention_period = 35

  # Prod hardening — opposite of test.
  deletion_protection = true
  skip_final_snapshot = false

  database_name   = "quiver"
  master_username = "quiver_admin"

  # Module owns the credential and writes it into the API-facing secret.
  manage_master_user_password = false
  db_credentials_secret_id    = module.secrets.db_credentials_arn
}
