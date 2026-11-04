# Fails the plan when a laptop apply would move the sanitize image off the
# live pin. A check block only warns. The task definitions depend on this
# resource, the same way prod image modules depend on require_prod_image_digests.
#
# families_recorded false is a scratch stand-up where neither family exists.
# It does not turn the guard off for a real digest. The stack reads the live
# image from ECS when the families are recorded, so a stale tfvars copy of
# that digest is not the comparison.
# A live image that is not a digest is the pre-pin tag. That may become the
# sentinel. It may not become a real digest unless allow_change is set.
# A real digest may move to another real digest when allow_change is set.
# A real digest may not move back to the sentinel, even when allow_change is set.

variable "planned_digest" {
  description = "Digest the task definitions will use. The stack passes the sentinel when the variable is null."
  type        = string
}

variable "sentinel_digest" {
  description = "The not-yet-pinned digest. A real digest must not move back to this value."
  type        = string
}

variable "live_digest" {
  description = "Live image digest of the sanitize family. Null when the families are not recorded or the live image is not a digest."
  type        = string
  default     = null
}

variable "other_live_digest" {
  description = "Live image digest of the reaper family. Null when that image is not a digest."
  type        = string
  default     = null
}

variable "compare_families" {
  description = "True when the stack read both families. False in a single-digest fixture, which treats the families as one image."
  type        = bool
  default     = false
}

variable "families_recorded" {
  description = "False when the sync command found neither task definition family."
  type        = bool
}

variable "allow_change" {
  description = "CI sets this for a real-to-real pin and for the first pin off the sentinel. It does not allow a real digest to return to the sentinel."
  type        = bool
}

locals {
  live_is_digest  = var.live_digest != null && can(regex("^sha256:[0-9a-f]{64}$", var.live_digest))
  live_is_real    = local.live_is_digest && var.live_digest != var.sentinel_digest
  planned_is_real = var.planned_digest != var.sentinel_digest
  same            = local.live_is_digest && var.live_digest == var.planned_digest
  tag_to_sentinel = var.families_recorded && !local.live_is_digest && !local.planned_is_real
  forward         = var.allow_change && local.planned_is_real
  families_differ = var.families_recorded && var.compare_families && var.other_live_digest != var.live_digest
  # A partial pin leaves the families on different digests. Finishing it is
  # allowed only toward one of those two digests, and only with the flag.
  # A tag on one side is not a digest, so the plan cannot finish toward it.
  split_recoverable = local.families_differ && var.allow_change && local.planned_is_real && (
    (var.live_digest != null && var.planned_digest == var.live_digest) ||
    (var.other_live_digest != null && var.planned_digest == var.other_live_digest)
  )
}

output "schedule_state" {
  value = local.planned_is_real ? "ENABLED" : "DISABLED"
}

resource "terraform_data" "require_sanitize_digest" {
  input = "sanitize-image-must-match-the-live-pin"

  lifecycle {
    precondition {
      condition = (
        !local.families_differ || local.split_recoverable
        ) && (
        (!var.families_recorded && !local.planned_is_real) ||
        local.same ||
        local.tag_to_sentinel ||
        local.forward ||
        local.split_recoverable
      )
      error_message = "Run pnpm tf:sync-sanitize-digest before a laptop apply of the sanitize stack. A stale digest is refused. A real digest cannot move back to the sentinel, even with allow_sanitize_digest_change. A split pin can finish only when that flag is set and the planned digest is one of the two live digests."
    }
  }
}
