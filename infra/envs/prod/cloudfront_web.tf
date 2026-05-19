module "cloudfront_web" {
  source = "../../modules/cloudfront_web"

  name_prefix = local.name_prefix
  app_domain  = local.app_domain

  kms_key_arn = local.central_cmk_arn

  # Validated cert from acm.tf — guarantees the distribution never tries to
  # bind a PENDING_VALIDATION cert.
  acm_certificate_arn = aws_acm_certificate_validation.web.certificate_arn

  # Same edge footprint as test for now (NA + EU). Bump to PriceClass_All when
  # actual user geography warrants the extra spend.
  price_class              = "PriceClass_100"
  minimum_protocol_version = "TLSv1.2_2021"
}
