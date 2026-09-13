# Nightly VCP Planner precompute (hours + cohort). ENABLED in prod once the
# first backfill has run; keep `enabled = false` until that one-time run is done
# if you need to stage the rollout.

module "vcp_precompute" {
  source = "../../modules/ecs_scheduled_precompute"

  name_prefix = local.name_prefix
  job_name    = "vcp-precompute"
  # Historical family name (not api-vcp-precompute) — do not change without a state move.
  task_family            = "${local.name_prefix}-api-precompute"
  container_name         = "precompute"
  log_stream_prefix      = "precompute"
  scheduler_policy_name  = "ecs-run-precompute"
  command                = ["node", "dist/jobs/precompute/run.js"]
  schedule_description   = "Nightly VCP Planner hours + cohort precompute"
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

  log_group_name = module.observability.precompute_log_group_name

  environment = {
    NODE_ENV                               = "production"
    QUIVER_ENV                             = local.env
    AWS_REGION                             = local.aws_region
    DB_SSL_CA_PATH                         = "/opt/aws-rds/global-bundle.pem"
    VCP_PLANNER_PRECOMPUTE_TRAILING_MONTHS = "13"
    # Intentionally no VCP_PLANNER_LAZY_MATERIALIZE: that flag only gates
    # request-path fills. This job always materializes hours + cohorts, and the
    # API task relies on the prod default (false) so reads stay read-only.
  }

  secret_env_mappings = {
    DB_HOST     = "${module.secrets.db_credentials_arn}:host::"
    DB_PORT     = "${module.secrets.db_credentials_arn}:port::"
    DB_USER     = "${module.secrets.db_credentials_arn}:username::"
    DB_PASSWORD = "${module.secrets.db_credentials_arn}:password::"
    DB_NAME     = "${module.secrets.db_credentials_arn}:dbname::"
  }

  schedule_expression = "cron(0 2 * * ? *)"
  schedule_timezone   = "America/Chicago"
  enabled             = true

  depends_on = [terraform_data.require_prod_image_digests]
}
