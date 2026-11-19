output "bucket_name" {
  description = "Documents bucket name (inject as DOCUMENTS_BUCKET_NAME on the API task)."
  value       = aws_s3_bucket.documents.id
}

output "bucket_arn" {
  description = "Documents bucket ARN (for IAM Resource scoping)."
  value       = aws_s3_bucket.documents.arn
}

output "reaper_role_arn" {
  description = "IAM role for the hourly document reaper."
  value       = aws_iam_role.documents_reaper.arn
}

output "bucket_regional_domain_name" {
  description = "Regional S3 domain name for the documents bucket."
  value       = aws_s3_bucket.documents.bucket_regional_domain_name
}
