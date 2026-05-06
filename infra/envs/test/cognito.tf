# Fresh per-env user pool (decisions log §0.2). The existing dev pool stays as
# the laptop-only pool; quiver-test is brand new.

module "cognito" {
  source = "../../modules/cognito"

  name_prefix = local.name_prefix

  callback_urls = ["https://${local.api_domain}/auth/callback"]
  logout_urls   = ["https://${local.app_domain}/logged-out"]

  mfa_configuration      = "OPTIONAL"
  advanced_security_mode = "ENFORCED"
  deletion_protection    = "ACTIVE"
}
