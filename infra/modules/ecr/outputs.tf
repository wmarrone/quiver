output "repository_name" {
  description = "Repository name."
  value       = aws_ecr_repository.this.name
}

output "repository_arn" {
  description = "Repository ARN; pass to IAM policies for ECR push/pull permissions."
  value       = aws_ecr_repository.this.arn
}

output "repository_url" {
  description = "Repository URL (account.dkr.ecr.region.amazonaws.com/name)."
  value       = aws_ecr_repository.this.repository_url
}

output "registry_id" {
  description = "Account id that owns the registry; useful for cross-account pulls."
  value       = aws_ecr_repository.this.registry_id
}
