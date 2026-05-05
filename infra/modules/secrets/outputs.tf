output "name_prefix" {
  description = "Common name prefix for every Quiver secret in this env (e.g. quiver/test)."
  value       = local.name_prefix
}

output "db_credentials_arn" {
  description = "ARN of the db-credentials secret."
  value       = aws_secretsmanager_secret.db_credentials.arn
}

output "db_credentials_name" {
  description = "Name of the db-credentials secret (e.g. quiver/test/db-credentials)."
  value       = aws_secretsmanager_secret.db_credentials.name
}

output "session_secret_arn" {
  description = "ARN of the session-secret."
  value       = aws_secretsmanager_secret.session_secret.arn
}

output "session_secret_name" {
  description = "Name of the session-secret."
  value       = aws_secretsmanager_secret.session_secret.name
}

output "cognito_app_client_arn" {
  description = "ARN of the cognito-app-client secret."
  value       = aws_secretsmanager_secret.cognito_app_client.arn
}

output "cognito_app_client_name" {
  description = "Name of the cognito-app-client secret."
  value       = aws_secretsmanager_secret.cognito_app_client.name
}

output "auth_domain_secret_arn_pattern" {
  description = "Wildcard ARN matching every runtime-created per-IdP client_secret. Use in IAM Resource lists, NOT for direct read."
  value       = "arn:aws:secretsmanager:${data.aws_region.current.name}:${data.aws_caller_identity.current.account_id}:secret:${local.name_prefix}/auth-domain/*"
}

output "all_secret_arns_for_iam" {
  description = "List of secret ARN patterns suitable for an IAM policy Resource list (covers the three static secrets and the auth-domain wildcard, with the AWS-required '-*' suffix)."
  value = [
    "${aws_secretsmanager_secret.db_credentials.arn}-*",
    "${aws_secretsmanager_secret.session_secret.arn}-*",
    "${aws_secretsmanager_secret.cognito_app_client.arn}-*",
    "arn:aws:secretsmanager:${data.aws_region.current.name}:${data.aws_caller_identity.current.account_id}:secret:${local.name_prefix}/auth-domain/*",
  ]
}
