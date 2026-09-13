# Fail closed: a null digest falls back to image_tag (:bootstrap) and
# replaces live digest-pinned task definitions. That happened on 2026-09-12
# when a local apply omitted -var api_image_digest. A null api_image_digest
# retags the API, harvest, Suno splitter, Sage publisher, and VCP — not only
# the API service.
#
# Image-consuming modules depend_on this resource so `terraform apply
# -target=module.sftp_relay` (and the other ECS modules) still evaluate the
# precondition. Variable validation cannot cross-reference
# allow_bootstrap_image. A check {} block only warns; it does not fail apply.
#
# After each green release-prod.yml, run `pnpm tf:sync-prod-digests` so
# gitignored terraform.tfvars tracks the running API image. SFTP is still
# local-only; the same command copies the running relay digest so a later
# apply cannot retag it. First stand-up only: -var allow_bootstrap_image=true.

resource "terraform_data" "require_prod_image_digests" {
  input = "prod-ecs-images-must-be-digest-pinned"

  lifecycle {
    precondition {
      condition     = var.allow_bootstrap_image || (var.api_image_digest != null && var.sftp_relay_image_digest != null)
      error_message = "Prod apply without api_image_digest and sftp_relay_image_digest would retag ECS to :bootstrap (API, harvest, splitter, Sage publisher, VCP, SFTP). After release-prod.yml is green, run `pnpm tf:sync-prod-digests`. First stand-up only: -var allow_bootstrap_image=true. If a service is already on :bootstrap, pin it with a targeted apply that still passes both digest vars (or allow_bootstrap_image=true only while targeting that one module)."
    }
  }
}
