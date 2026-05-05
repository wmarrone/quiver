output "provider_arn" {
  description = "ARN of the GitHub Actions OIDC provider. Pass to iam_github_role to wire up trust."
  value       = aws_iam_openid_connect_provider.github.arn
}

output "provider_url" {
  description = "Issuer URL (without the leading https://) — useful for hand-crafted trust policies."
  value       = aws_iam_openid_connect_provider.github.url
}
