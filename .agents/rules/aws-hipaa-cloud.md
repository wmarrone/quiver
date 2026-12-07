---
trigger: always_on
description: HIPAA-compliant AWS region, KMS encryption, secrets, audit, and IAM rules
---

# AWS HIPAA cloud rules

Canonical rule: [`.cursor/rules/aws-hipaa-cloud.mdc`](../../.cursor/rules/aws-hipaa-cloud.mdc). Read it in full (along with [`AWS_ARCHITECTURE.md`](../../AWS_ARCHITECTURE.md), [`docs/secrets-and-encryption.md`](../../docs/secrets-and-encryption.md), and [ADR-0005](../../docs/adr/0005-application-field-encryption.md)) before writing or reviewing any AWS, Terraform, KMS, IAM, or secrets code.

Non-negotiable guardrails always in effect:

- **Region lock:** HIPAA workloads MUST use `us-east-2` or `us-west-2`; never suggest `us-east-1` for `AA-HIPAA-Production`.
- **Encryption:** Use the two CMK classes in `AA-Security-Audit` (Central CMK with `kms:ViaService` for AWS services; per-env App-fields CMKs via `EncryptedFieldService` for org-scoped DB columns). Never suggest SSE-S3 (`AES-256`) for sensitive data, and never hardcode key IDs.
- **Secrets:** Boot/system secrets → Secrets Manager; user/org/content secrets → `EncryptedFieldService` (`TEXT` column); non-secret global tunables → `platform_setting`. Never put secrets in `platform_setting`, never leak ciphertext from the API, and local `APP_FIELDS_KMS_KEY_ARN` is the **test** key ARN only.
- **Audit & IAM:** Assume all actions log to `AA-Org-Trail`. Avoid `Resource: *` unless strictly necessary. Use IAM Roles / IAM Identity Center only — never IAM Users or access keys.
