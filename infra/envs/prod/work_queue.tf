# Background work queue. EventBridge every 30 minutes drains pending rows.
# Separate from harvest and nightly precompute. Heavy kinds take a background
# lease; this task does not call those jobs.

module "work_queue" {
  source = "../../modules/ecs_scheduled_precompute"

  name_prefix            = local.name_prefix
  job_name               = "work-queue"
  task_family            = "${local.name_prefix}-api-work-queue"
  container_name         = "work-queue"
  log_stream_prefix      = "work-queue"
  scheduler_policy_name  = "ecs-run-work-queue"
  command                = ["node", "dist/jobs/work-queue/run.js"]
  schedule_description   = "Drain the background work queue (planner precompute and visit dates)"
  schedule_group_name    = "${local.name_prefix}-work-queue"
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

  task_cpu    = 1024
  task_memory = 2048

  log_group_name = module.observability.work_queue_log_group_name

  environment = {
    NODE_ENV               = "production"
    QUIVER_ENV             = local.env
    AWS_REGION             = local.aws_region
    DB_SSL_CA_PATH         = "/opt/aws-rds/global-bundle.pem"
    APP_FIELDS_KMS_KEY_ARN = local.app_fields_kms_key_arn
    API_PUBLIC_BASE_URL    = "https://${local.api_domain}"
    HIMSA_NOAH_ES_TARGET   = local.himsa_noah_es_target
  }

  secret_env_mappings = {
    DB_HOST     = "${module.secrets.db_credentials_arn}:host::"
    DB_PORT     = "${module.secrets.db_credentials_arn}:port::"
    DB_USER     = "${module.secrets.db_credentials_arn}:username::"
    DB_PASSWORD = "${module.secrets.db_credentials_arn}:password::"
    DB_NAME     = "${module.secrets.db_credentials_arn}:dbname::"
  }

  schedule_expression = "rate(30 minutes)"
  schedule_timezone   = "America/Chicago"
  enabled             = true

  depends_on = [terraform_data.require_prod_image_digests]
}
