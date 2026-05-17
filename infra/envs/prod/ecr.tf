module "ecr" {
  source = "../../modules/ecr"

  repository_name = local.ecr_repository_name
  kms_key_arn     = local.central_cmk_arn

  image_tag_mutability = "IMMUTABLE"
  scan_on_push         = true
}
