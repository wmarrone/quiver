# CloudFront viewer certs MUST live in us-east-1, regardless of where the workload
# runs. The aws.us_east_1 alias provider handles that single exception to the
# us-east-2 region lock. Validation records are written by the env composition
# (Route53 zones live in Management); we expose `acm_certificate_arn` and the
# `domain_validation_options` for the composition to wire up.

resource "aws_acm_certificate" "web" {
  provider = aws.us_east_1

  domain_name       = var.app_domain
  validation_method = "DNS"

  tags = {
    Name = "${var.name_prefix}-web"
  }

  lifecycle {
    create_before_destroy = true
  }
}
