module "cloudfront_web" {
  source = "../../modules/cloudfront_web"

  name_prefix = local.name_prefix
  app_domain  = local.app_domain

  kms_key_arn = local.central_cmk_arn

  acm_certificate_arn = aws_acm_certificate_validation.web.certificate_arn

  price_class              = "PriceClass_100"
  minimum_protocol_version = "TLSv1.2_2021"
}

module "cloudfront_care" {
  source = "../../modules/cloudfront_web"

  name_prefix = "${local.name_prefix}-care"
  app_domain  = local.care_domain

  kms_key_arn         = local.central_cmk_arn
  acm_certificate_arn = aws_acm_certificate_validation.web.certificate_arn

  price_class              = "PriceClass_100"
  minimum_protocol_version = "TLSv1.2_2021"
}

module "cloudfront_apex" {
  source = "../../modules/cloudfront_web"

  name_prefix = "${local.name_prefix}-apex"
  app_domain  = local.apex_domain

  kms_key_arn         = local.central_cmk_arn
  acm_certificate_arn = aws_acm_certificate_validation.web.certificate_arn

  price_class              = "PriceClass_100"
  minimum_protocol_version = "TLSv1.2_2021"
}
