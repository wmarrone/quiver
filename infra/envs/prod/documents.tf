module "documents_bucket" {
  source = "../../modules/documents_bucket"

  name_prefix = local.name_prefix
  kms_key_arn = local.central_cmk_arn

  cors_allowed_origins = ["https://${local.app_domain}"]
}
