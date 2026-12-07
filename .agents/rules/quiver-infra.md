---
trigger: glob
description: HIPAA-first AWS and Terraform when editing infra and release scripts
globs: '**/infra/**, **/AWS_ARCHITECTURE.md, **/.github/workflows/release-prod.yml, **/scripts/cd/sync-prod-image-digests.sh, **/scripts/release/tag.sh'
---

# Infra

Canonical rule: [`.cursor/rules/quiver-infra.mdc`](../../.cursor/rules/quiver-infra.mdc). Read it along with [`AWS_ARCHITECTURE.md`](../../AWS_ARCHITECTURE.md) and [`.cursor/rules/aws-hipaa-cloud.mdc`](../../.cursor/rules/aws-hipaa-cloud.mdc) before editing infrastructure or release automation.

- HIPAA-eligible services in `us-east-2` or `us-west-2`; least-privilege IAM roles only; no secrets in git; no raw EC2 for core workloads without an ADR in [`docs/adr/`](../../docs/adr/README.md).
- Never local-apply `infra/envs/prod` with a null `api_image_digest` or `sftp_relay_image_digest` — run `pnpm tf:sync-prod-digests` after `release-prod.yml` is green (`AWS_ARCHITECTURE.md` §5).
