# Two ACM certs:
#   - api: us-east-2 (default provider) for the ALB
#   - web: us-east-1 (aws.us_east_1) for the CloudFront distribution
#
# DNS validation records are written into Management's arrowaud.io zone via
# aws.management. aws_acm_certificate_validation gates downstream consumers so
# CloudFront / the ALB only see ISSUED cert ARNs.

# ---- ALB cert (api.arrowaud.io, us-east-2) ---------------------------------

resource "aws_acm_certificate" "api" {
  domain_name       = local.api_domain
  validation_method = "DNS"

  tags = {
    Name = "${local.name_prefix}-api"
  }

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_route53_record" "api_cert_validation" {
  provider = aws.management

  for_each = {
    for o in aws_acm_certificate.api.domain_validation_options :
    o.domain_name => {
      name   = o.resource_record_name
      type   = o.resource_record_type
      record = o.resource_record_value
    }
  }

  zone_id         = data.aws_route53_zone.mgmt.zone_id
  name            = each.value.name
  type            = each.value.type
  records         = [each.value.record]
  ttl             = 60
  allow_overwrite = true
}

resource "aws_acm_certificate_validation" "api" {
  certificate_arn         = aws_acm_certificate.api.arn
  validation_record_fqdns = [for r in aws_route53_record.api_cert_validation : r.fqdn]
}

# ---- CloudFront cert (app.arrowaud.io, us-east-1) --------------------------

resource "aws_acm_certificate" "web" {
  provider = aws.us_east_1

  domain_name               = local.app_domain
  subject_alternative_names = [local.care_domain, local.apex_domain]
  validation_method         = "DNS"

  tags = {
    Name = "${local.name_prefix}-web"
  }

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_route53_record" "web_cert_validation" {
  provider = aws.management

  for_each = {
    for o in aws_acm_certificate.web.domain_validation_options :
    o.domain_name => {
      name   = o.resource_record_name
      type   = o.resource_record_type
      record = o.resource_record_value
    }
  }

  zone_id         = data.aws_route53_zone.mgmt.zone_id
  name            = each.value.name
  type            = each.value.type
  records         = [each.value.record]
  ttl             = 60
  allow_overwrite = true
}

resource "aws_acm_certificate_validation" "web" {
  provider = aws.us_east_1

  certificate_arn         = aws_acm_certificate.web.arn
  validation_record_fqdns = [for r in aws_route53_record.web_cert_validation : r.fqdn]
}
