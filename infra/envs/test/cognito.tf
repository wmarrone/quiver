# Fresh per-env user pool (decisions log §0.2). The existing dev pool stays as
# the laptop-only pool; quiver-test is brand new.

module "cognito" {
  source = "../../modules/cognito"

  name_prefix = local.name_prefix

  callback_urls = ["https://${local.api_domain}/auth/callback"]
  logout_urls   = ["https://${local.app_domain}/logged-out"]

  assistant_callback_urls = ["https://${local.api_domain}/auth/assistant/callback"]
  assistant_logout_urls   = ["https://${local.app_domain}/settings/assistant"]

  mfa_configuration      = "OPTIONAL"
  advanced_security_mode = "ENFORCED"
  deletion_protection    = "ACTIVE"

  # Email OTP — enabled for the test env. Requires the SES identity module
  # (ses.tf) to be applied first so identity_arn is known.
  email_otp_challenge_enabled = true
  otp_ses_from_address        = module.ses_identity.from_address
  otp_ses_identity_arn        = module.ses_identity.identity_arn

  # CloudWatch log groups for OTP Lambda triggers — KMS-encrypted with the
  # central CMK, 90-day retention (matches the observability module).
  log_retention_days = 90
  log_kms_key_arn    = local.central_cmk_arn
}
