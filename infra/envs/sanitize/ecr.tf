module "ecr" {
  source = "../../modules/ecr"

  repository_name = local.name_prefix
  kms_key_arn     = local.central_cmk_arn

  image_tag_mutability = "IMMUTABLE"
  scan_on_push         = true
}

module "ecr_test" {
  source = "../../modules/ecr"

  repository_name = "${local.name_prefix}-test"
  kms_key_arn     = local.central_cmk_arn

  image_tag_mutability = "IMMUTABLE"
  scan_on_push         = true
}
