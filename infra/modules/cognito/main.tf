data "aws_region" "current" {}

locals {
  domain_prefix = coalesce(var.domain_prefix, var.name_prefix)
}

resource "aws_cognito_user_pool" "this" {
  name = var.name_prefix

  # username_attributes locks "username" to the email address — preventing the
  # secondary "preferred_username" path that breaks our app's identity model.
  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]

  deletion_protection = var.deletion_protection
  mfa_configuration   = var.mfa_configuration

  # OPTIONAL/ON MFA requires a factor list. SOFTWARE_TOKEN_MFA = TOTP (Authenticator
  # apps); SMS is intentionally omitted — it's the weakest factor and adds an SNS
  # IAM dependency we don't need day-1.
  dynamic "software_token_mfa_configuration" {
    for_each = var.mfa_configuration == "OFF" ? [] : [1]
    content {
      enabled = true
    }
  }

  password_policy {
    minimum_length                   = var.password_minimum_length
    require_uppercase                = true
    require_lowercase                = true
    require_numbers                  = true
    require_symbols                  = true
    temporary_password_validity_days = 7
  }

  account_recovery_setting {
    recovery_mechanism {
      name     = "verified_email"
      priority = 1
    }
  }

  admin_create_user_config {
    allow_admin_create_user_only = false
  }

  user_attribute_update_settings {
    attributes_require_verification_before_update = ["email"]
  }

  dynamic "lambda_config" {
    for_each = var.email_otp_challenge_enabled ? [1] : []
    content {
      create_auth_challenge          = aws_lambda_function.otp_create[0].arn
      define_auth_challenge          = aws_lambda_function.otp_define[0].arn
      verify_auth_challenge_response = aws_lambda_function.otp_verify[0].arn
    }
  }

  user_pool_add_ons {
    advanced_security_mode = var.advanced_security_mode
  }

  username_configuration {
    case_sensitive = false
  }

  schema {
    name                     = "email"
    attribute_data_type      = "String"
    required                 = true
    mutable                  = true
    developer_only_attribute = false

    string_attribute_constraints {
      min_length = 1
      max_length = 256
    }
  }

  schema {
    name                     = "given_name"
    attribute_data_type      = "String"
    required                 = false
    mutable                  = true
    developer_only_attribute = false

    string_attribute_constraints {
      min_length = 0
      max_length = 256
    }
  }

  schema {
    name                     = "family_name"
    attribute_data_type      = "String"
    required                 = false
    mutable                  = true
    developer_only_attribute = false

    string_attribute_constraints {
      min_length = 0
      max_length = 256
    }
  }

  email_configuration {
    email_sending_account = "COGNITO_DEFAULT"
  }

  tags = {
    Name = var.name_prefix
  }
}

resource "aws_cognito_user_pool_domain" "this" {
  domain       = local.domain_prefix
  user_pool_id = aws_cognito_user_pool.this.id
}

resource "aws_cognito_user_pool_client" "app" {
  name         = "${var.name_prefix}-app"
  user_pool_id = aws_cognito_user_pool.this.id

  generate_secret = true

  callback_urls = var.callback_urls
  logout_urls   = var.logout_urls

  supported_identity_providers = var.supported_identity_providers

  allowed_oauth_flows                  = ["code"]
  allowed_oauth_flows_user_pool_client = true
  allowed_oauth_scopes                 = ["openid", "email", "profile"]

  # USER_SRP for browser/native sign-in; REFRESH for token refresh; explicitly
  # NOT enabling USER_PASSWORD_AUTH (insecure; sends the password to the
  # backend) or ALLOW_ADMIN_USER_PASSWORD_AUTH.
  explicit_auth_flows = concat(
    [
      "ALLOW_USER_SRP_AUTH",
      "ALLOW_REFRESH_TOKEN_AUTH",
    ],
    var.email_otp_challenge_enabled ? ["ALLOW_CUSTOM_AUTH"] : [],
  )

  prevent_user_existence_errors = "ENABLED"
  enable_token_revocation       = true

  access_token_validity  = var.access_token_validity_minutes
  id_token_validity      = var.id_token_validity_minutes
  refresh_token_validity = var.refresh_token_validity_days

  token_validity_units {
    access_token  = "minutes"
    id_token      = "minutes"
    refresh_token = "days"
  }

  auth_session_validity = var.auth_session_validity_minutes

  read_attributes  = length(var.extra_app_client_attributes.read_attributes) > 0 ? var.extra_app_client_attributes.read_attributes : null
  write_attributes = length(var.extra_app_client_attributes.write_attributes) > 0 ? var.extra_app_client_attributes.write_attributes : null

  # Per-tenant federated IdPs are attached at runtime by the API (attachIdpToAppClient).
  # Without this, every apply that touches the app client reverts SupportedIdentityProviders
  # to var.supported_identity_providers (COGNITO only) and breaks Managed Login SSO.
  lifecycle {
    ignore_changes = [supported_identity_providers]
  }
}

resource "aws_cognito_resource_server" "quiver" {
  identifier   = "quiver"
  name         = "${var.name_prefix}-quiver"
  user_pool_id = aws_cognito_user_pool.this.id

  scope {
    scope_name        = "api.read"
    scope_description = "Read practice profile, locations, and operating units through the assistant."
  }

  scope {
    scope_name        = "api.write"
    scope_description = "Create and update location tags through the assistant after the user allows changes."
  }
}

resource "aws_cognito_user_pool_client" "assistant" {
  name         = "${var.name_prefix}-assistant"
  user_pool_id = aws_cognito_user_pool.this.id

  generate_secret = true

  callback_urls = var.assistant_callback_urls
  logout_urls   = var.assistant_logout_urls

  allowed_oauth_flows                  = ["code"]
  allowed_oauth_flows_user_pool_client = true
  allowed_oauth_scopes                 = ["openid", "quiver/api.read", "quiver/api.write"]

  # Refresh only. The assistant client never accepts a password or SRP grant.
  explicit_auth_flows = ["ALLOW_REFRESH_TOKEN_AUTH"]

  prevent_user_existence_errors = "ENABLED"
  enable_token_revocation       = true

  access_token_validity  = 15
  id_token_validity      = 15
  refresh_token_validity = 30

  token_validity_units {
    access_token  = "minutes"
    id_token      = "minutes"
    refresh_token = "days"
  }

  read_attributes  = ["email"]
  write_attributes = []

  depends_on = [aws_cognito_resource_server.quiver]

  lifecycle {
    ignore_changes = [supported_identity_providers]
  }
}

check "spa_client_excludes_assistant_scope" {
  assert {
    condition = (
      !contains(aws_cognito_user_pool_client.app.allowed_oauth_scopes, "quiver/api.read")
      && !contains(aws_cognito_user_pool_client.app.allowed_oauth_scopes, "quiver/api.write")
    )
    error_message = "The SPA app client must not receive quiver/api.read or quiver/api.write."
  }
}
