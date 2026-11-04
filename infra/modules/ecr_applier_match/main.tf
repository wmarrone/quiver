variable "caller_arn" {
  description = "Issuer ARN supplied by the caller. The fixture passes it. This module does not read a session."
  type        = string
}

variable "release_role_arn" {
  description = "Sanitize release role ARN. A caller equal to this role may write the repository policy."
  type        = string
}

variable "pattern" {
  description = "ArnLike pattern for the one permission set that may write the repository policy."
  type        = string
}

variable "role_arns" {
  description = "Stack role ARNs the pattern must not match."
  type        = list(string)
}

locals {
  ecr_applier_regex = "^${replace(replace(var.pattern, ".", "\\."), "*", ".*")}$"
  matches_stack_role = anytrue([
    for role_arn in var.role_arns : length(regexall(local.ecr_applier_regex, role_arn)) > 0
  ])
  caller_may_write_repo_policy = (
    length(regexall(local.ecr_applier_regex, var.caller_arn)) > 0 ||
    var.caller_arn == var.release_role_arn
  )
}

output "matches_stack_role" {
  value = local.matches_stack_role
}

output "caller_may_write_repo_policy" {
  value = local.caller_may_write_repo_policy
}
