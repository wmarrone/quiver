# Render docs/iam/api-task-role.policy.json into a fully-formed inline policy
# document for the ECS task role. The canonical file is a bare statement array
# with <env>, <pool-id>, <hipaa-prod-account-id> placeholders; we substitute and
# wrap with Version + Statement so it's a complete IAM policy.

locals {
  api_task_role_policy_json = jsonencode({
    Version = "2012-10-17"
    Statement = jsondecode(
      replace(
        replace(
          replace(
            replace(
              file("${path.module}/../../../docs/iam/api-task-role.policy.json"),
              "<env>", local.env
            ),
            "<pool-id>", module.cognito.user_pool_id
          ),
          "<hipaa-prod-account-id>", local.hipaa_account_id
        ),
        "<app-fields-kms-key-arn>", local.app_fields_kms_key_arn
      )
    )
  })
}

module "ecs_service" {
  source = "../../modules/ecs_service"

  name_prefix        = local.name_prefix
  vpc_id             = module.network.vpc_id
  private_subnet_ids = module.network.private_subnet_ids

  alb_security_group_id = module.ecs_alb.alb_security_group_id
  target_group_arn      = module.ecs_alb.target_group_arn

  image_repo_url = module.ecr.repository_url
  image_digest   = var.api_image_digest
  image_tag      = var.api_image_tag

  container_name = "api"
  container_port = 3000

  # Same cpu/memory shape as test until load testing says otherwise; prod's
  # extra capacity comes from desired_count = 3 (one task per AZ + spare).
  task_cpu      = 512
  task_memory   = 1024
  desired_count = 3

  # Plan §2: rolling, 100/200, 60s grace. The 100% floor means a rolling
  # deploy never drops below 3 healthy tasks; 200% ceiling lets ECS double up
  # during a deploy.
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  health_check_grace_period_seconds  = 60

  # Off by default; flip on per-incident. Same posture as test.
  enable_execute_command = false

  task_role_policy_json = local.api_task_role_policy_json

  # Execution role's boot-time secret read covers all four env secrets so a
  # future task def with `secrets` references doesn't need a policy change.
  execution_secret_arns = module.secrets.all_secret_arns_for_iam
  ecr_repository_arn    = module.ecr.repository_arn

  log_group_name = module.observability.api_log_group_name
  log_group_arn  = module.observability.api_log_group_arn
  # Migration runner reuses the execution role and ships logs to a separate
  # group. Without this, scripts/cd/run-migration-task.sh fails at task
  # startup with logs:CreateLogStream AccessDenied on the migrations group.
  additional_log_group_arns = [
    module.observability.migrations_log_group_arn,
    module.observability.precompute_log_group_arn,
    module.observability.cdr_harvest_log_group_arn,
    module.observability.suno_split_log_group_arn,
    module.observability.sage_publish_log_group_arn,
    module.observability.work_queue_log_group_arn,
    module.observability.marketing_grant_purge_log_group_arn,
    module.observability.document_reaper_log_group_arn,
  ]
  kms_key_arn = local.central_cmk_arn

  aws_region = local.aws_region

  environment = {
    NODE_ENV          = "production"
    QUIVER_ENV        = local.env
    QUIVER_VERSION    = var.api_version
    QUIVER_COMMIT_SHA = var.api_commit_sha
    AWS_REGION        = local.aws_region

    COGNITO_USER_POOL_ID            = module.cognito.user_pool_id
    COGNITO_APP_CLIENT_ID           = module.cognito.app_client_id
    COGNITO_OAUTH_BASE_URL          = module.cognito.oauth_base_url
    COGNITO_ASSISTANT_APP_CLIENT_ID = module.cognito.assistant_app_client_id
    # Exact connector callbacks only (https, no query). The Cursor callback is shared by
    # every Cursor-hosted agent, so its consent label names Cursor as well as Grok Bot.
    # Do not set PLATFORM_ASSISTANT_MCP; the catalog default keeps the flag off.
    ASSISTANT_OAUTH_REDIRECT_URIS = "https://www.cursor.com/agents/mcp/oauth/callback|Grok Bot (Cursor),https://claude.ai/api/mcp/auth_callback|Claude"

    API_PUBLIC_BASE_URL  = "https://${local.api_domain}"
    HIMSA_NOAH_ES_TARGET = local.himsa_noah_es_target
    SPA_BASE_URL         = "https://${local.app_domain}"

    SESSION_COOKIE_SECURE        = "true"
    TRUST_PROXY                  = "1"
    AUTH_REDIRECT_HOST_ALLOWLIST = local.app_domain

    GUEST_APP_ORIGINS = "https://${local.care_domain},https://${local.apex_domain}"
    SES_FROM_ADDRESS  = module.ses_identity.from_address
    SES_IDENTITY_ARN  = module.ses_identity.identity_arn

    # Aurora MySQL has require_secure_transport=ON; the API image bakes the
    # AWS RDS global root CA bundle at this path, and data-source.ts loads
    # it when DB_SSL_CA_PATH is set. Unsetting this var would fall back to
    # plaintext — which Aurora would refuse anyway.
    DB_SSL_CA_PATH = "/opt/aws-rds/global-bundle.pem"

    # Operational documents bucket (presigned PUT/GET). See
    # docs/operational-documents-storage.md.
    DOCUMENTS_BUCKET_NAME = module.documents_bucket.bucket_name

    # R0.5: live inbox list beats a 15-minute splitter snapshot. ListBucket only
    # — no inbound Get. Harvest has its own role for split/archive Get.
    FILE_RELAY_BUCKET = module.sftp_relay.bucket_name

    # App-fields CMK for org-scoped DB field encryption (ADR-0005).
    APP_FIELDS_KMS_KEY_ARN = local.app_fields_kms_key_arn
  }

  # ECS injects each JSON key from the db-credentials secret as the named env
  # var at task start. apps/api/src/db/data-source.ts reads these directly;
  # without the mapping the API and the migration runner both fall back to
  # 127.0.0.1:3306 and ECONNREFUSED.
  secret_env_mappings = {
    DB_HOST     = "${module.secrets.db_credentials_arn}:host::"
    DB_PORT     = "${module.secrets.db_credentials_arn}:port::"
    DB_USER     = "${module.secrets.db_credentials_arn}:username::"
    DB_PASSWORD = "${module.secrets.db_credentials_arn}:password::"
    DB_NAME     = "${module.secrets.db_credentials_arn}:dbname::"
  }

  depends_on = [terraform_data.require_prod_image_digests]
}
