# Public-facing A-aliases. Both records live in Management's arrowaud.io zone;
# Terraform writes them via the aws.management provider.

resource "aws_route53_record" "api" {
  provider = aws.management

  zone_id = data.aws_route53_zone.mgmt.zone_id
  name    = local.api_domain
  type    = "A"

  alias {
    name                   = module.ecs_alb.alb_dns_name
    zone_id                = module.ecs_alb.alb_zone_id
    evaluate_target_health = true
  }
}

resource "aws_route53_record" "app" {
  provider = aws.management

  zone_id = data.aws_route53_zone.mgmt.zone_id
  name    = local.app_domain
  type    = "A"

  alias {
    name                   = module.cloudfront_web.distribution_domain_name
    zone_id                = module.cloudfront_web.distribution_hosted_zone_id
    evaluate_target_health = false
  }
}
