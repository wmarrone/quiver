output "alb_arn" {
  description = "ALB ARN."
  value       = aws_lb.this.arn
}

output "alb_arn_suffix" {
  description = "ALB ARN suffix (e.g. app/quiver-test-api/abc123). Use as the LoadBalancer dimension in CloudWatch alarms."
  value       = aws_lb.this.arn_suffix
}

output "alb_dns_name" {
  description = "ALB DNS name; use as the alias target for the api.<domain> Route53 record."
  value       = aws_lb.this.dns_name
}

output "alb_zone_id" {
  description = "ALB hosted zone id; required for an A-alias Route53 record targeting this ALB."
  value       = aws_lb.this.zone_id
}

output "alb_security_group_id" {
  description = "Security group attached to the ALB; pass to the ECS task SG so the task accepts traffic from the ALB only."
  value       = aws_security_group.alb.id
}

output "target_group_arn" {
  description = "API target group ARN; pass to the ecs_service module."
  value       = aws_lb_target_group.api.arn
}

output "target_group_arn_suffix" {
  description = "Target group ARN suffix; use as the TargetGroup dimension in CloudWatch alarms."
  value       = aws_lb_target_group.api.arn_suffix
}

output "https_listener_arn" {
  description = "HTTPS listener ARN; useful when adding listener rules later (e.g. host-based routing)."
  value       = aws_lb_listener.https.arn
}

output "access_logs_bucket_name" {
  description = "Name of the access-log S3 bucket; null when enable_access_logs = false."
  value       = try(aws_s3_bucket.access_logs[0].id, null)
}
