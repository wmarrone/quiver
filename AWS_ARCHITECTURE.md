# AWS Infrastructure Summary (HIPAA-First)

## 1. Multi-Account Structure (AWS Organizations)

- **ArrowAudiology / Management (183992491952):** Governance, Billing, Root SCPs.
- **AA-Security-Audit (828078129782):** Centralized logs, KMS Master Keys.
- **AA-HIPAA-Production (419022575367):** PHI Workloads (Even Regions Only — `us-east-2` / `us-west-2`).
- **AA-Standard-App (368003222942):** Non-PHI apps.

## 2. Governance & Guardrails (SCPs)

- **RegionDenyPolicy:** Applied at Root. Restricts all accounts to:
  - `us-east-1`, `us-east-2`, `us-west-1`, `us-west-2`.
- **HIPAARegionRestriction:** Applied to HIPAA Account.
  - **DENIES:** `us-east-1`, `us-west-1` (Odd Regions).
  - **ALLOWS:** `us-east-2`, `us-west-2` (Even Regions).

## 3. Audit & Security

- **CloudTrail:** Organization-wide trail enabled.
- **Log Storage:** S3 Bucket `aa-central-audit-logs-2026` (Security Account).
- **Encryption:** Two CMK classes in the Security Account (AA-Security-Audit):
  - **Central CMK** — S3, Aurora, Secrets Manager, Logs, SNS, SQS, ECR. ViaService gate on workload Encrypt.
    - ARN: `arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b`
    - Auto-rotation: Enabled.
  - **App-fields CMKs** (per environment) — direct Encrypt/Decrypt for org-scoped database columns via `EncryptedFieldService`. Created in [`infra/security-audit`](infra/security-audit); aliases `alias/quiver-app-fields-test` / `alias/quiver-app-fields-prod`. Use key ARNs (never aliases) in config. See [`docs/secrets-and-encryption.md`](docs/secrets-and-encryption.md) and [ADR-0005](docs/adr/0005-application-field-encryption.md).
- **Identity:** IAM Identity Center (SSO). Primary user: `aa-mark-admin`.

## 4. Networking Strategy (Planned)

- **HIPAA Stack:** Ohio (`us-east-2`) / Oregon (`us-west-2`).
- **Standard Stack:** N. Virginia (`us-east-1`) / N. California (`us-west-1`).

## 5. Local prod Terraform and ECS image pins

Prod ECS task definitions must stay digest-pinned. `api_image_digest` and `sftp_relay_image_digest` default to null in Terraform, and a null digest falls back to the `:bootstrap` tag. A local `terraform apply` in `infra/envs/prod` without both pins will register new task definitions on that tag and replace the live services. A null `api_image_digest` retags the API, harvest, Suno splitter, Sage publisher, and VCP. That is not a no-op IAM or Route53 change.

`pnpm release` (`scripts/release/tag.sh`) only creates the calver tag. The API digest exists after `.github/workflows/release-prod.yml` is green. It cannot be written at tag time. After that workflow succeeds, and before any local apply, run `pnpm tf:sync-prod-digests`. That command reads the running `quiver-prod-api` and `quiver-prod-sftp-relay` images and writes both digests into gitignored `infra/envs/prod/terraform.tfvars`. It always uses `hipaa_aws_profile` from that file (AA-HIPAA-Production). An exported `AWS_PROFILE` from `terraform init` (usually Management / `aa-management`) is ignored — that account has no `quiver-prod` cluster.

The SFTP relay image is still deployed only from a laptop (see `docs/sftp-relay-operations.md`). Leave `sftp_relay_image_digest` until you rebuild and push a new relay image, then sync again. `release-prod.yml` passes the *running* SFTP digest into apply so a tagged API release cannot retag the relay to `:bootstrap`.

First stand-up of an empty account is the only time a null digest is allowed: `-var allow_bootstrap_image=true`. Do not pass that flag on a laptop that already has digest-pinned services. The composition fails closed without it (`infra/envs/prod/image_digests.tf`). Image-consuming modules `depends_on` that resource, so `-target=module.sftp_relay` still evaluates the pin.

If a service is already on `:bootstrap`, `pnpm tf:sync-prod-digests` refuses to write pins (it fails closed on a tag-only image). Recover with a targeted apply that passes an explicit digest, then sync:

```bash
terraform apply \
  -target=module.sftp_relay \
  -var "sftp_relay_image_digest=sha256:<hex>"
# tfvars must already have api_image_digest, or also pass
# -var allow_bootstrap_image=true while targeting only this module.
pnpm tf:sync-prod-digests
```
