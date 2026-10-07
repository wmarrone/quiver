output "user_pool_id" {
  description = "User pool id (e.g. us-east-2_AbCdEfGhI). Set as COGNITO_USER_POOL_ID on the API task."
  value       = aws_cognito_user_pool.this.id
}

output "user_pool_arn" {
  description = "User pool ARN. Used in the task-role policy's Resource list to scope cognito-idp:* actions."
  value       = aws_cognito_user_pool.this.arn
}

output "user_pool_endpoint" {
  description = "Issuer endpoint (cognito-idp.<region>.amazonaws.com/<pool-id>). The API uses this as the JWT issuer."
  value       = aws_cognito_user_pool.this.endpoint
}

output "app_client_id" {
  description = "App client id. Set as COGNITO_APP_CLIENT_ID on the API task."
  value       = aws_cognito_user_pool_client.app.id
}

output "app_client_secret" {
  description = "App client secret. Sensitive — pipe to `aws secretsmanager put-secret-value` for quiver/<env>/cognito-app-client after first apply."
  value       = aws_cognito_user_pool_client.app.client_secret
  sensitive   = true
}

output "assistant_app_client_id" {
  description = "Assistant app client id. Set as COGNITO_ASSISTANT_APP_CLIENT_ID on the API task. Do not set PLATFORM_ASSISTANT_MCP here."
  value       = aws_cognito_user_pool_client.assistant.id
}

output "assistant_app_client_secret" {
  description = "Assistant app client secret. Sensitive — pipe to aws secretsmanager put-secret-value for quiver/<env>/cognito-assistant-app-client after apply. JSON { clientId, clientSecret }."
  value       = aws_cognito_user_pool_client.assistant.client_secret
  sensitive   = true
}

output "domain" {
  description = "Cognito-issued domain prefix (the <prefix> in <prefix>.auth.<region>.amazoncognito.com)."
  value       = aws_cognito_user_pool_domain.this.domain
}

output "oauth_base_url" {
  description = "Full Cognito OAuth base URL (no path). Set as COGNITO_OAUTH_BASE_URL on the API task."
  value       = "https://${aws_cognito_user_pool_domain.this.domain}.auth.${data.aws_region.current.name}.amazoncognito.com"
}
