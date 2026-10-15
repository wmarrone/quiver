# Fresh per-env user pool (decisions log §0.2) — `quiver-prod` is brand new and
# never shares users, MFA devices, or app clients with `quiver-test` or the
# laptop-only `DevLocal-ArrowAudiology` pool.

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

  # Email OTP — enabled for prod from day one. Requires the SES identity
  # module (ses.tf) to be applied first so identity_arn is known. Note that
  # SES production-access is account-scoped (HIPAA-Prod us-east-2), so the
  # case opened for test (§15.1) covers this env too — no second support
  # case. Until production access is granted, only SES-verified recipient
  # addresses can receive OTP mail.
  email_otp_challenge_enabled = true
  otp_ses_from_address        = module.ses_identity.from_address
  otp_ses_identity_arn        = module.ses_identity.identity_arn

  # CloudWatch log groups for OTP Lambda triggers — KMS-encrypted with the
  # central CMK, 365-day retention (prod retention; test is 90).
  log_retention_days = 365
  log_kms_key_arn    = local.central_cmk_arn
}
