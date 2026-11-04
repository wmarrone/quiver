# Null renders the sentinel. The contract test compares this expression with
# SENTINEL_DIGEST. Do not write the sentinel out as a literal.

locals {
  sanitize_sentinel_digest = format("sha256:%s", join("", [for _ in range(64) : "0"]))
  sanitize_pinned_digest   = coalesce(var.sanitize_image_digest, local.sanitize_sentinel_digest)
  sanitize_image           = "${module.ecr.repository_url}@${local.sanitize_pinned_digest}"
  # The data source is empty until the families exist. try() turns that, and a
  # tag image, into a null digest.
  live_sanitize_images = data.aws_ecs_container_definition.live_sanitize[*].image
  live_reaper_images   = data.aws_ecs_container_definition.live_reaper[*].image
  live_task_digest = try(
    regex("@(sha256:[0-9a-f]{64})$", one(local.live_sanitize_images))[0],
    null,
  )
  live_reaper_digest = try(
    regex("@(sha256:[0-9a-f]{64})$", one(local.live_reaper_images))[0],
    null,
  )

  # IAM ArnLike uses * as a glob. The precondition needs a regex. ? is rejected
  # by validation, so it is not a glob here. Escape the literal characters,
  # then turn the glob into .* .
  ecr_applier_regex = "^${replace(replace(var.ecr_applier_arn_pattern, ".", "\\."), "*", ".*")}$"
  ecr_applier_matches_stack_role = anytrue([
    for role_arn in [
      module.sanitize_release.role_arn,
      module.sanitize_build.role_arn,
      aws_iam_role.job.arn,
      aws_iam_role.operator.arn,
    ] : length(regexall(local.ecr_applier_regex, role_arn)) > 0
  ])
  caller_may_write_repo_policy = (
    length(regexall(local.ecr_applier_regex, data.aws_iam_session_context.current.issuer_arn)) > 0 ||
    data.aws_iam_session_context.current.issuer_arn == module.sanitize_release.role_arn
  )
}

data "aws_ecs_container_definition" "live_sanitize" {
  count           = var.sanitize_families_recorded ? 1 : 0
  task_definition = local.name_prefix
  container_name  = "sanitize"
}

data "aws_ecs_container_definition" "live_reaper" {
  count           = var.sanitize_families_recorded ? 1 : 0
  task_definition = "${local.name_prefix}-reaper"
  container_name  = "sanitize"
}

module "sanitize_digest_guard" {
  source = "../../modules/sanitize_digest_guard"

  planned_digest    = local.sanitize_pinned_digest
  sentinel_digest   = local.sanitize_sentinel_digest
  live_digest       = local.live_task_digest
  other_live_digest = local.live_reaper_digest
  compare_families  = var.sanitize_families_recorded
  families_recorded = var.sanitize_families_recorded
  allow_change      = var.allow_sanitize_digest_change
}

locals {
  reaper_schedule_state = module.sanitize_digest_guard.schedule_state
}
