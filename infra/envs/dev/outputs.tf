output "documents_bucket_name" {
  description = "Dev documents bucket name. Set DOCUMENTS_BUCKET_NAME in apps/api/.env to this value."
  value       = module.documents_bucket.bucket_name
}

output "documents_bucket_arn" {
  description = "Dev documents bucket ARN."
  value       = module.documents_bucket.bucket_arn
}
