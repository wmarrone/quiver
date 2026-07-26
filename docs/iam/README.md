# IAM reference policies

## `api-task-role.policy.json`

This file is the **source-of-truth** JSON that Terraform/CDK should merge or attach to the **ECS Fargate API task role** in `AA-HIPAA-Production` (`us-east-2` only).

- Replace the placeholders: `<hipaa-prod-account-id>`, `<pool-id>`, `<env>`.
- Do not widen Cognito, Secrets Manager, or S3 `Resource` to `*`.
- The KMS `Resource` is the org central CMK; keep it on that ARN.

### Statements

| Area               | Actions (summary)                                                            | Resource scope                                           |
| ------------------ | ---------------------------------------------------------------------------- | -------------------------------------------------------- |
| Cognito IdP / user | Create/Update/Delete IdP, AdminGetUser, RevokeToken, …                       | User pool `<pool-id>`                                    |
| Secrets (read)     | `GetSecretValue`                                                             | `quiver/<env>/…` env + org EHR secrets                   |
| Secrets (write)    | Create/Put/Describe/Delete/Tag                                               | Auth-domain + org EHR paths only                         |
| SES                | `SendEmail`, `SendRawEmail`                                                  | Identities in the HIPAA-Prod account                     |
| Documents S3       | `ListBucket`, `GetBucketLocation` / `PutObject`, `GetObject`, `DeleteObject` | `quiver-<env>-documents-<account>` bucket and objects    |
| KMS                | `Decrypt`, `GenerateDataKey`                                                 | Central CMK (covers Secrets Manager + documents SSE-KMS) |

`s3:GetObject` covers `HeadObject` used by the documents confirm flow. See [operational-documents-storage.md](../operational-documents-storage.md).

> **Naming lockstep:** the Documents S3 `Resource` is the literal string `arn:aws:s3:::quiver-<env>-documents-<hipaa-prod-account-id>` (and `/*`). This must stay in sync with the bucket name the module builds — `${name_prefix}-documents-${account_id}` in [`infra/modules/documents_bucket/main.tf`](../../infra/modules/documents_bucket/main.tf). If you ever change the bucket naming convention, update this policy string in the same change or the task role will silently lose access (AccessDenied on presign/HeadObject).

Application code in `@quiver/api` only **documents** this policy; the running task must receive the real IAM role from infrastructure.

## Canonical reference

The runtime expectations for this role — region lock, encryption, secrets paths, Cognito and KMS use — are documented in [identity-and-auth-architecture.md](../identity-and-auth-architecture.md) §10.4 (Identity (IAM)). Operator-facing prose lives in [identity-and-auth-operations.md](../identity-and-auth-operations.md) §10.5.
