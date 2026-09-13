# Outputs the release-prod workflow consumes as repo vars, plus a handful of
# operator-facing values used during the post-apply secret population.

# ---- ECR / ECS deploy targets ---------------------------------------------

output "ecr_repository_url" {
  description = "ECR repository URL the release workflow promotes images into."
  value       = module.ecr.repository_url
}

output "ecr_repository_name" {
  description = "ECR repository name."
  value       = module.ecr.repository_name
}

output "ecs_cluster_name" {
  description = "ECS cluster name. Workflow's `aws ecs wait services-stable` uses this."
  value       = module.ecs_service.cluster_name
}

output "ecs_service_name" {
  description = "ECS service name."
  value       = module.ecs_service.service_name
}

output "api_task_definition_family" {
  description = "API task definition family. The migration runner registers a sibling family."
  value       = module.ecs_service.task_definition_family
}

output "api_task_role_arn" {
  description = "API task role ARN; reused by the migration task definition."
  value       = module.ecs_service.task_role_arn
}

output "cdr_harvest_task_role_arn" {
  description = "Dedicated CDR harvest task role (split/archive Get + app-fields KMS). Not the API task role."
  value       = aws_iam_role.cdr_harvest_task.arn
}

output "app_fields_kms_key_arn" {
  description = "Per-env app-fields CMK key ARN (ADR-0005). Use it to check the value this composition put on the API task."
  value       = local.app_fields_kms_key_arn
}

output "api_execution_role_arn" {
  description = "API execution role ARN; reused by the migration task definition."
  value       = module.ecs_service.execution_role_arn
}

output "task_security_group_id" {
  description = "Security group attached to API tasks. Migration runner reuses this."
  value       = module.ecs_service.task_security_group_id
}

output "private_subnet_ids" {
  description = "Private subnets the migration task launches into."
  value       = module.network.private_subnet_ids
}

# ---- Web (CloudFront + S3) ------------------------------------------------

output "web_bucket_name" {
  description = "S3 bucket the release workflow syncs apps/web/dist/ to."
  value       = module.cloudfront_web.web_bucket_name
}

output "cloudfront_distribution_id" {
  description = "CloudFront distribution id. Workflow's `aws cloudfront create-invalidation` uses this."
  value       = module.cloudfront_web.distribution_id
}

output "care_web_bucket_name" {
  description = "S3 bucket for Arrow Care (apps/care/dist/)."
  value       = module.cloudfront_care.web_bucket_name
}

output "care_cloudfront_distribution_id" {
  description = "CloudFront distribution id for care.arrowaud.io."
  value       = module.cloudfront_care.distribution_id
}

output "apex_web_bucket_name" {
  description = "S3 bucket for Arrow Apex (apps/apex/dist/)."
  value       = module.cloudfront_apex.web_bucket_name
}

output "apex_cloudfront_distribution_id" {
  description = "CloudFront distribution id for apex.arrowaud.io."
  value       = module.cloudfront_apex.distribution_id
}

# ---- GitHub Actions OIDC roles -------------------------------------------

output "deploy_prod_role_arn" {
  description = "ARN to set as the AWS_DEPLOY_PROD_ROLE_ARN repo var."
  value       = module.iam_deploy_prod_role.role_arn
}

# ---- Cognito --------------------------------------------------------------

output "cognito_user_pool_id" {
  description = "User pool id for ad-hoc operator commands (e.g. AdminCreateUser admin@arrowaud.io)."
  value       = module.cognito.user_pool_id
}

output "cognito_app_client_id" {
  description = "App client id. Already injected into the API task as COGNITO_APP_CLIENT_ID."
  value       = module.cognito.app_client_id
}

output "cognito_app_client_secret" {
  description = "App client secret. Pipe to `aws secretsmanager put-secret-value` for the cognito-app-client secret."
  value       = module.cognito.app_client_secret
  sensitive   = true
}

output "cognito_oauth_base_url" {
  description = "Cognito OAuth base URL. Already injected as COGNITO_OAUTH_BASE_URL on the API task."
  value       = module.cognito.oauth_base_url
}

# ---- Aurora ---------------------------------------------------------------

output "aurora_writer_endpoint" {
  description = "Aurora writer endpoint. Mirrored into the db-credentials secret automatically."
  value       = module.aurora.writer_endpoint
}

output "aurora_database_name" {
  description = "Initial database name."
  value       = module.aurora.database_name
}

# ---- Secrets manifest -----------------------------------------------------

output "secret_names" {
  description = "Map of Secrets Manager secret names; aurora.tf populates db-credentials. The other two are operator-populated after first apply."
  value = {
    db_credentials     = module.secrets.db_credentials_name
    session_secret     = module.secrets.session_secret_name
    cognito_app_client = module.secrets.cognito_app_client_name
  }
}

# ---- Public URLs ----------------------------------------------------------

output "api_url" {
  description = "Public API base URL. Smoke runner targets this."
  value       = "https://${local.api_domain}"
}

output "app_url" {
  description = "Public SPA URL."
  value       = "https://${local.app_domain}"
}

output "sftp_hostname" {
  description = "Public SFTP relay hostname (port 22)."
  value       = local.sftp_domain
}

output "sftp_relay_bucket_name" {
  description = "S3 bucket backing the SFTP relay."
  value       = module.sftp_relay.bucket_name
}

output "suno_split_task_role_arn" {
  description = "Dedicated Suno splitter task role (inbound Get/GetObjectVersion, split Put)."
  value       = aws_iam_role.suno_split_task.arn
}

output "suno_split_task_definition_family" {
  description = "Suno splitter task definition family."
  value       = module.suno_split.task_definition_family
}

output "suno_split_log_group_name" {
  description = "CloudWatch log group for the Suno splitter."
  value       = module.observability.suno_split_log_group_name
}

output "sftp_config_secret_name" {
  description = "Secrets Manager secret for SFTPGo loaddata JSON (users + SSH keys)."
  value       = module.sftp_relay.config_secret_name
}

output "sftp_host_keys_secret_name" {
  description = "Secrets Manager secret for SFTP server host private keys."
  value       = module.sftp_relay.host_keys_secret_name
}

output "sftp_relay_ecr_repository_url" {
  description = "ECR repository URL for the SFTP relay wrapper image."
  value       = module.ecr_sftp.repository_url
}

output "sftp_relay_ecs_service_name" {
  description = "ECS service name for the SFTP relay."
  value       = module.sftp_relay.service_name
}

# ---- On-call --------------------------------------------------------------

output "oncall_sns_topic_arn" {
  description = "SNS topic that fires for ALB/ECS/Aurora alarms."
  value       = module.observability.oncall_sns_topic_arn
}

# ---- Operational documents ------------------------------------------------

output "documents_bucket_name" {
  description = "Operational documents S3 bucket name (injected as DOCUMENTS_BUCKET_NAME on the API task)."
  value       = module.documents_bucket.bucket_name
}
