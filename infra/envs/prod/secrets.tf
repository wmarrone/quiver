# Creates the four Secrets Manager entries (db-credentials, session-secret,
# cognito-app-client; auth-domain/* is created at runtime by the API). Values are
# populated out-of-band after first apply — except db-credentials, which the
# aurora module fills in via aws_secretsmanager_secret_version.

module "secrets" {
  source = "../../modules/secrets"

  env                                 = local.env
  kms_key_arn                         = local.central_cmk_arn
  sidecar_signing_key_reader_role_arn = module.iam_deploy_prod_role.role_arn
}
