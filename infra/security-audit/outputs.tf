output "central_cmk_arn" {
  description = "Central CMK ARN. Sanity-check against the workspace rule literal (arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b)."
  value       = data.aws_kms_key.central.arn
}

output "policy_document" {
  description = "Full key policy JSON applied by aws_kms_key_policy.central. Diff against the AWS console after apply."
  value       = data.aws_iam_policy_document.central_cmk.json
}
