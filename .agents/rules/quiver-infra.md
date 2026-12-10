---
trigger: glob
description: HIPAA-first AWS and Terraform when editing infra and release scripts
globs: '**/infra/**, **/AWS_ARCHITECTURE.md, **/.github/workflows/release-prod.yml, **/scripts/cd/sync-prod-image-digests.sh, **/scripts/release/tag.sh'
---

@[Infra](../../.cursor/rules/quiver-infra.mdc)
