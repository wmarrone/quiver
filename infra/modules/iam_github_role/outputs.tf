output "role_arn" {
  description = "ARN of the created IAM role. Pass to the GitHub workflow's role-to-assume input."
  value       = aws_iam_role.this.arn
}

output "role_name" {
  description = "Name of the created IAM role."
  value       = aws_iam_role.this.name
}
