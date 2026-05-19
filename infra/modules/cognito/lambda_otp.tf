# Email OTP custom auth (optional).
# Build artifacts: run `pnpm build:cognito-otp-lambda` (or `turbo run build
# --filter=@quiver/cognito-email-otp-lambda...`) before `terraform apply`.
# CI handles this automatically — see deploy-test.yml and release-prod.yml.

locals {
  otp_bundle_dir = "${path.module}/../../../packages/cognito-email-otp-lambda/dist"
  otp_lambda_zip = "${path.module}/build/cognito_otp_lambda.zip"
}

data "archive_file" "otp_lambda_zip" {
  count       = var.email_otp_challenge_enabled ? 1 : 0
  type        = "zip"
  source_dir  = local.otp_bundle_dir
  output_path = local.otp_lambda_zip
}

# ---------------------------------------------------------------------------
# IAM — one role shared by all three triggers; no Resource:* policies.
# ---------------------------------------------------------------------------

resource "aws_iam_role" "otp_lambda" {
  count = var.email_otp_challenge_enabled ? 1 : 0
  name  = "${var.name_prefix}-cognito-otp-lambda"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

# Scoped CloudWatch Logs policy — only the three log groups this module owns.
# Replaces the AWS-managed AWSLambdaBasicExecutionRole (which grants logs:* on
# Resource:* — prohibited by the workspace HIPAA rule).
resource "aws_iam_role_policy" "otp_lambda_logs" {
  count = var.email_otp_challenge_enabled ? 1 : 0
  name  = "${var.name_prefix}-cognito-otp-logs"
  role  = aws_iam_role.otp_lambda[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid    = "OtpLambdaLogs"
      Effect = "Allow"
      Action = ["logs:CreateLogStream", "logs:PutLogEvents"]
      Resource = [
        "${aws_cloudwatch_log_group.otp_define[0].arn}:*",
        "${aws_cloudwatch_log_group.otp_create[0].arn}:*",
        "${aws_cloudwatch_log_group.otp_verify[0].arn}:*",
      ]
    }]
  })
}

resource "aws_iam_role_policy" "otp_lambda_ses" {
  count = var.email_otp_challenge_enabled ? 1 : 0
  name  = "${var.name_prefix}-cognito-otp-ses"
  role  = aws_iam_role.otp_lambda[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid      = "SendOtpEmail"
      Effect   = "Allow"
      Action   = ["ses:SendEmail", "ses:SendRawEmail"]
      Resource = var.otp_ses_identity_arn
    }]
  })
}

# ---------------------------------------------------------------------------
# CloudWatch Log Groups — explicit, KMS-encrypted, retention-bounded.
# Pre-create so Lambda never falls back to auto-creation (which bypasses KMS
# and retention). Mirrors the observability module pattern.
# ---------------------------------------------------------------------------

resource "aws_cloudwatch_log_group" "otp_define" {
  count             = var.email_otp_challenge_enabled ? 1 : 0
  name              = "/aws/lambda/${var.name_prefix}-cognito-define-auth-challenge"
  retention_in_days = var.log_retention_days
  kms_key_id        = var.log_kms_key_arn
}

resource "aws_cloudwatch_log_group" "otp_create" {
  count             = var.email_otp_challenge_enabled ? 1 : 0
  name              = "/aws/lambda/${var.name_prefix}-cognito-create-auth-challenge"
  retention_in_days = var.log_retention_days
  kms_key_id        = var.log_kms_key_arn
}

resource "aws_cloudwatch_log_group" "otp_verify" {
  count             = var.email_otp_challenge_enabled ? 1 : 0
  name              = "/aws/lambda/${var.name_prefix}-cognito-verify-auth-challenge"
  retention_in_days = var.log_retention_days
  kms_key_id        = var.log_kms_key_arn
}

# ---------------------------------------------------------------------------
# Lambda functions — depend on log groups so they are encrypted from the start.
# ---------------------------------------------------------------------------

resource "aws_lambda_function" "otp_define" {
  count            = var.email_otp_challenge_enabled ? 1 : 0
  filename         = data.archive_file.otp_lambda_zip[0].output_path
  source_code_hash = data.archive_file.otp_lambda_zip[0].output_base64sha256
  function_name    = "${var.name_prefix}-cognito-define-auth-challenge"
  role             = aws_iam_role.otp_lambda[0].arn
  handler          = "defineAuth.handler"
  runtime          = "nodejs22.x"
  timeout          = 10
  memory_size      = 128

  depends_on = [aws_cloudwatch_log_group.otp_define]
}

resource "aws_lambda_function" "otp_create" {
  count            = var.email_otp_challenge_enabled ? 1 : 0
  filename         = data.archive_file.otp_lambda_zip[0].output_path
  source_code_hash = data.archive_file.otp_lambda_zip[0].output_base64sha256
  function_name    = "${var.name_prefix}-cognito-create-auth-challenge"
  role             = aws_iam_role.otp_lambda[0].arn
  handler          = "createAuth.handler"
  runtime          = "nodejs22.x"
  timeout          = 30
  memory_size      = 256

  environment {
    variables = {
      OTP_SES_FROM_ADDRESS = var.otp_ses_from_address
      OTP_CODE_TTL_MINUTES = "10"
    }
  }

  # Hard-fail the apply — not just a warning — when SES vars are missing.
  lifecycle {
    precondition {
      condition     = length(var.otp_ses_from_address) > 0 && length(var.otp_ses_identity_arn) > 0
      error_message = "email_otp_challenge_enabled is true but otp_ses_from_address and/or otp_ses_identity_arn are empty. Set both to a verified SES identity in us-east-2 or us-west-2 (HIPAA region requirement) before enabling OTP."
    }
  }

  depends_on = [aws_cloudwatch_log_group.otp_create]
}

resource "aws_lambda_function" "otp_verify" {
  count            = var.email_otp_challenge_enabled ? 1 : 0
  filename         = data.archive_file.otp_lambda_zip[0].output_path
  source_code_hash = data.archive_file.otp_lambda_zip[0].output_base64sha256
  function_name    = "${var.name_prefix}-cognito-verify-auth-challenge"
  role             = aws_iam_role.otp_lambda[0].arn
  handler          = "verifyAuth.handler"
  runtime          = "nodejs22.x"
  timeout          = 10
  memory_size      = 128

  depends_on = [aws_cloudwatch_log_group.otp_verify]
}

# ---------------------------------------------------------------------------
# Cognito → Lambda invoke permissions.
# ---------------------------------------------------------------------------

resource "aws_lambda_permission" "otp_define_cognito" {
  count         = var.email_otp_challenge_enabled ? 1 : 0
  statement_id  = "AllowCognitoInvokeDefine"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.otp_define[0].function_name
  principal     = "cognito-idp.amazonaws.com"
  source_arn    = aws_cognito_user_pool.this.arn
}

resource "aws_lambda_permission" "otp_create_cognito" {
  count         = var.email_otp_challenge_enabled ? 1 : 0
  statement_id  = "AllowCognitoInvokeCreate"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.otp_create[0].function_name
  principal     = "cognito-idp.amazonaws.com"
  source_arn    = aws_cognito_user_pool.this.arn
}

resource "aws_lambda_permission" "otp_verify_cognito" {
  count         = var.email_otp_challenge_enabled ? 1 : 0
  statement_id  = "AllowCognitoInvokeVerify"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.otp_verify[0].function_name
  principal     = "cognito-idp.amazonaws.com"
  source_arn    = aws_cognito_user_pool.this.arn
}
