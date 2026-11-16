# Hourly document reaper. Same schedule module as the marketing grant purge.
# Task role is the documents reaper role, not the API task role.
# Execution role is the existing ECS execution role, which already injects the database secret.

module "document_reaper" {
  source = "../../modules/ecs_scheduled_precompute"

  name_prefix            = local.name_prefix
  job_name               = "document-reaper"
  schedule_group_name    = "${local.name_prefix}-document-reaper"
  container_name         = "document-reaper"
  log_stream_prefix      = "document-reaper"
  command                = ["node", "dist/jobs/document-reaper/run.js"]
  schedule_description   = "Hourly document pending reap and stray-version sweep"
  aws_region             = local.aws_region
  aws_account_id         = local.hipaa_account_id
  cluster_arn            = module.ecs_service.cluster_arn
  private_subnet_ids     = module.network.private_subnet_ids
  task_security_group_id = module.ecs_service.task_security_group_id
  task_role_arn          = module.documents_bucket.reaper_role_arn
  execution_role_arn     = module.ecs_service.execution_role_arn

  image_repo_url = module.ecr.repository_url
  image_digest   = var.api_image_digest
  image_tag      = var.api_image_tag

  log_group_name = module.observability.document_reaper_log_group_name

  environment = {
    NODE_ENV              = "production"
    QUIVER_ENV            = local.env
    AWS_REGION            = local.aws_region
    DB_SSL_CA_PATH        = "/opt/aws-rds/global-bundle.pem"
    DOCUMENTS_BUCKET_NAME = module.documents_bucket.bucket_name
  }

  secret_env_mappings = {
    DB_HOST     = "${module.secrets.db_credentials_arn}:host::"
    DB_PORT     = "${module.secrets.db_credentials_arn}:port::"
    DB_USER     = "${module.secrets.db_credentials_arn}:username::"
    DB_PASSWORD = "${module.secrets.db_credentials_arn}:password::"
    DB_NAME     = "${module.secrets.db_credentials_arn}:dbname::"
  }

  schedule_expression = "rate(1 hour)"
  schedule_timezone   = "America/Chicago"
  # Stays off until the pinned image contains this command. Deploy step 5 turns it on.
  enabled = false

  depends_on = [terraform_data.require_prod_image_digests]
}
