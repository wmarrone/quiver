output "central_cmk_arn" {
  description = "Central CMK ARN. Sanity-check against the workspace rule literal (arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b)."
  value       = data.aws_kms_key.central.arn
}

output "policy_document" {
  description = "Full key policy JSON applied by aws_kms_key_policy.central. Diff against the AWS console after apply."
  value       = data.aws_iam_policy_document.central_cmk.json
}

output "app_fields_test_key_arn" {
  description = "Test app-fields CMK ARN. Use this (not the alias) for APP_FIELDS_KMS_KEY_ARN and the task-role IAM Resource."
  value       = aws_kms_key.app_fields_test.arn
}

output "app_fields_test_alias_arn" {
  description = "Console-friendly alias ARN for the test app-fields key. Do not put this in IAM Resource or APP_FIELDS_KMS_KEY_ARN."
  value       = aws_kms_alias.app_fields_test.arn
}

output "app_fields_prod_key_arn" {
  description = "Prod app-fields CMK ARN. Use this (not the alias) for APP_FIELDS_KMS_KEY_ARN and the task-role IAM Resource."
  value       = aws_kms_key.app_fields_prod.arn
}

output "app_fields_prod_alias_arn" {
  description = "Console-friendly alias ARN for the prod app-fields key. Never local .env; never IAM Resource."
  value       = aws_kms_alias.app_fields_prod.arn
}
