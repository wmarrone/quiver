output "web_bucket_name" {
  description = "Name of the web bucket. The deploy workflow's `aws s3 sync apps/web/dist/ s3://<this>/` uses this."
  value       = aws_s3_bucket.web.id
}

output "web_bucket_arn" {
  description = "Web bucket ARN."
  value       = aws_s3_bucket.web.arn
}

output "distribution_id" {
  description = "CloudFront distribution id. The deploy workflow's `aws cloudfront create-invalidation` uses this."
  value       = aws_cloudfront_distribution.this.id
}

output "distribution_arn" {
  description = "CloudFront distribution ARN."
  value       = aws_cloudfront_distribution.this.arn
}

output "distribution_domain_name" {
  description = "Distribution domain (e.g. d111111abcdef8.cloudfront.net). Use as the alias target for the app.<domain> Route53 record."
  value       = aws_cloudfront_distribution.this.domain_name
}

output "distribution_hosted_zone_id" {
  description = "Static CloudFront hosted zone id (Z2FDTNDATAQYW2). Required for an A-alias Route53 record targeting this distribution."
  value       = aws_cloudfront_distribution.this.hosted_zone_id
}

output "oac_id" {
  description = "Origin Access Control id; useful when adding extra cache behaviours backed by the same bucket."
  value       = aws_cloudfront_origin_access_control.web.id
}
