module "ecr_sftp" {
  source = "../../modules/ecr"

  repository_name = "quiver-sftp-relay-${local.env}"
  kms_key_arn     = local.central_cmk_arn

  image_tag_mutability = "IMMUTABLE"
  scan_on_push         = true
}
