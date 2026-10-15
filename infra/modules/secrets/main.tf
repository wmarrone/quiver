# Four static secrets per env. Their *values* are populated out-of-band by an
# operator (`aws secretsmanager put-secret-value`) so they never live in Terraform
# state — see the runbook in `docs/runbooks/migration-release-contract.md` (TBD).
#
# A fourth class of secret (`quiver/<env>/auth-domain/<slug>/client_secret`) is
# created at *runtime* by the API when an org wires up its IdP. The IAM policy
# in docs/iam/api-task-role.policy.json grants the wildcard
# `quiver/<env>/auth-domain/*` to the task role; nothing is provisioned here.
#
# Naming and TypeScript helpers in
# apps/api/src/services/secrets/SecretsLoader.ts are the source of truth.

data "aws_region" "current" {}
data "aws_caller_identity" "current" {}

locals {
  name_prefix = "quiver/${var.env}"
}

resource "aws_secretsmanager_secret" "db_credentials" {
  name                    = "${local.name_prefix}/db-credentials"
  description             = "Aurora MySQL master credentials for ${var.env}. JSON: { username, password, host, port, dbname }."
  kms_key_id              = var.kms_key_arn
  recovery_window_in_days = var.recovery_window_days
}

resource "aws_secretsmanager_secret" "session_secret" {
  name                    = "${local.name_prefix}/session-secret"
  description             = "Express session secret for ${var.env} (random base64; 32+ bytes)."
  kms_key_id              = var.kms_key_arn
  recovery_window_in_days = var.recovery_window_days
}

resource "aws_secretsmanager_secret" "cognito_app_client" {
  name                    = "${local.name_prefix}/cognito-app-client"
  description             = "Cognito app-client secret for ${var.env}. JSON: { client_id, client_secret }."
  kms_key_id              = var.kms_key_arn
  recovery_window_in_days = var.recovery_window_days
}

resource "aws_secretsmanager_secret" "cognito_assistant_app_client" {
  name                    = "${local.name_prefix}/cognito-assistant-app-client"
  description             = "Cognito assistant app-client secret for ${var.env}. JSON: { clientId, clientSecret }. Central CMK. Value is written after apply, not by Terraform."
  kms_key_id              = var.kms_key_arn
  recovery_window_in_days = var.recovery_window_days
}
