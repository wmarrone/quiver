# modules/documents_bucket

KMS-encrypted, versioned, non-public S3 bucket for Quiver operational documents (contracts, licenses, equipment manuals, etc.). Non-PHI content, but held to the same HIPAA baseline as every other workload bucket.

## What it builds

- S3 bucket `${name_prefix}-documents-<account-id>` in the caller's account/region

> **Naming lockstep:** this bucket name is duplicated as a literal `Resource` string in the API task-role policy ([`docs/iam/api-task-role.policy.json`](../../../docs/iam/api-task-role.policy.json), rendered per-env as `quiver-<env>-documents-<account>`). If you change the naming convention here, update that policy in the same change or the API loses S3 access (AccessDenied on presign/HeadObject).

- Public-access block (all four flags)
- Versioning enabled (retain all versions indefinitely)
- SSE-KMS with the central CMK, bucket keys enabled — never SSE-S3
- Lifecycle: abort incomplete multipart uploads after 7 days only (no object/version expiration)
- CORS locked to caller-supplied SPA origins (for browser-side presigned PUT/GET)
- Bucket policy: `DenyUnencryptedTransport` (TLS-only). No deny-if-not-SSE-KMS so presigned PUTs stay header-free and rely on bucket default encryption.

## Inputs

| Variable               | Notes                                              |
| ---------------------- | -------------------------------------------------- |
| `name_prefix`          | e.g. `quiver-dev`, `quiver-test`, `quiver-prod`    |
| `kms_key_arn`          | Central CMK ARN                                    |
| `cors_allowed_origins` | Non-empty list of concrete SPA origins (never `*`) |

## Outputs

`bucket_name`, `bucket_arn`, `bucket_regional_domain_name`

## Operator docs

See [`docs/operational-documents-storage.md`](../../docs/operational-documents-storage.md).
