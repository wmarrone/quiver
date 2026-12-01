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

output "cognito_assistant_app_client_arn" {
  description = "ARN of the cognito-assistant-app-client secret."
  value       = aws_secretsmanager_secret.cognito_assistant_app_client.arn
}

output "cognito_assistant_app_client_name" {
  description = "Name of the cognito-assistant-app-client secret (quiver/<env>/cognito-assistant-app-client)."
  value       = aws_secretsmanager_secret.cognito_assistant_app_client.name
}

output "sidecar_signing_key_arn" {
  description = "ARN of the Bolt CRX3 signing key secret (excluded from all_secret_arns_for_iam)."
  value       = aws_secretsmanager_secret.sidecar_signing_key.arn
}

output "sidecar_signing_key_name" {
  description = "Name of the Bolt CRX3 signing key secret (quiver/<env>/sidecar-signing-key)."
  value       = aws_secretsmanager_secret.sidecar_signing_key.name
}

output "auth_domain_secret_arn_pattern" {
  description = "Wildcard ARN matching every runtime-created per-IdP client_secret. Use in IAM Resource lists, NOT for direct read."
  value       = "arn:aws:secretsmanager:${data.aws_region.current.name}:${data.aws_caller_identity.current.account_id}:secret:${local.name_prefix}/auth-domain/*"
}

output "all_secret_arns_for_iam" {
  description = <<-EOT
    Secret ARN patterns for an IAM policy Resource list. Covers the four
    static secrets (exact ARNs, including AWS's random suffix that
    `aws_secretsmanager_secret.*.arn` already returns) plus the auth-domain
    wildcard (created at runtime, suffix unknown at policy time). Do not
    append `-*` to the static ARNs — that pattern requires at least one
    more character after the random suffix and would fail to match
    `secretsmanager:GetSecretValue` calls against the bare ARN that ECS and
    SecretsLoader use.
  EOT
  value = [
    aws_secretsmanager_secret.db_credentials.arn,
    aws_secretsmanager_secret.session_secret.arn,
    aws_secretsmanager_secret.cognito_app_client.arn,
    aws_secretsmanager_secret.cognito_assistant_app_client.arn,
    "arn:aws:secretsmanager:${data.aws_region.current.name}:${data.aws_caller_identity.current.account_id}:secret:${local.name_prefix}/auth-domain/*",
  ]
}
