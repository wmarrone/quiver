# Daily marketing guest retention purge. Deletes download history and code
# attempts only. The invite grant stays.

module "marketing_grant_purge" {
  source = "../../modules/ecs_scheduled_precompute"

  name_prefix            = local.name_prefix
  job_name               = "marketing-grant-purge"
  schedule_group_name    = "${local.name_prefix}-marketing-grant-purge"
  container_name         = "marketing-grant-purge"
  log_stream_prefix      = "marketing-grant-purge"
  command                = ["node", "dist/jobs/marketing-grant-purge/run.js"]
  schedule_description   = "Daily marketing guest download-history purge"
  aws_region             = local.aws_region
  aws_account_id         = local.hipaa_account_id
  cluster_arn            = module.ecs_service.cluster_arn
  private_subnet_ids     = module.network.private_subnet_ids
  task_security_group_id = module.ecs_service.task_security_group_id
  task_role_arn          = module.ecs_service.task_role_arn
  execution_role_arn     = module.ecs_service.execution_role_arn

  image_repo_url = module.ecr.repository_url
  image_digest   = var.api_image_digest
  image_tag      = var.api_image_tag

  log_group_name = module.observability.marketing_grant_purge_log_group_name

  environment = {
    NODE_ENV       = "production"
    QUIVER_ENV     = local.env
    AWS_REGION     = local.aws_region
    DB_SSL_CA_PATH = "/opt/aws-rds/global-bundle.pem"
  }

  secret_env_mappings = {
    DB_HOST     = "${module.secrets.db_credentials_arn}:host::"
    DB_PORT     = "${module.secrets.db_credentials_arn}:port::"
    DB_USER     = "${module.secrets.db_credentials_arn}:username::"
    DB_PASSWORD = "${module.secrets.db_credentials_arn}:password::"
    DB_NAME     = "${module.secrets.db_credentials_arn}:dbname::"
  }

  schedule_expression = "cron(0 3 * * ? *)"
  schedule_timezone   = "America/Chicago"
  enabled             = true

  depends_on = [terraform_data.require_prod_image_digests]
}
