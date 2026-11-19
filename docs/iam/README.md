# IAM reference policies

## `api-task-role.policy.json`

This file is the **source-of-truth** JSON that Terraform/CDK should merge or attach to the **ECS Fargate API task role** in `AA-HIPAA-Production` (`us-east-2` only).

- Replace the placeholders: `<hipaa-prod-account-id>`, `<pool-id>`, `<env>`, `<app-fields-kms-key-arn>`.
- Do not widen Cognito, Secrets Manager, or S3 `Resource` to `*`.
- The central KMS `Resource` stays on the org central CMK (`Decrypt` + `GenerateDataKey` only — no `Encrypt`). Do not add Encrypt there.
- The app-fields KMS statement is **that environment's** app-fields **key ARN** only — never an alias ARN. IAM `Resource` matching ignores aliases (and `Decrypt` sends no `KeyId`), so an alias ARN makes every encrypt/decrypt AccessDenied. Prod never uses the test key.

### Statements

| Area               | Actions (summary)                                                                                | Resource scope                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Cognito IdP / user | Create/Update/Delete IdP, AdminGetUser, RevokeToken, …                                           | User pool `<pool-id>`                                                                                                                       |
| Secrets (read)     | `GetSecretValue`                                                                                 | `session-secret`, `cognito-app-client`, `cognito-assistant-app-client`, and `himsa-noah-es-client`                                          |
| SES                | `SendEmail`, `SendRawEmail`                                                                      | Identities in the HIPAA-Prod account                                                                                                        |
| Documents S3       | `ListBucket`, `GetBucketLocation` / `PutObject`, `GetObject`, `GetObjectVersion`, `DeleteObject` | `quiver-<env>-documents-<account>` bucket and objects                                                                                       |
| File-relay inbox   | `ListBucket`, `GetBucketLocation` **only**, prefix-conditioned                                   | `quiver-<env>-file-relay-<account>` on `partners/suno/inbound/` — **no** inbound Get, no split/archive Get (those live on the harvest role) |
| Central KMS        | `Decrypt`, `GenerateDataKey`                                                                     | Central CMK (documents SSE-KMS)                                                                                                             |
| App-fields KMS     | `Encrypt`, `Decrypt`, `DescribeKey`                                                              | Per-environment app-fields CMK (org-scoped DB fields)                                                                                       |

This role has **no** Secrets Manager write actions and no org-scoped paths. Org credentials live in KMS-encrypted database columns (ADR-0005), so the API never creates, reads, or deletes a Secrets Manager entry for an org — it reads the system-wide values above, including `quiver/<env>/cognito-assistant-app-client`. Pool-scoped `cognito-idp` actions already cover the second app client; no new Cognito action is required. `RevokeToken` on the pool is the action Disconnect uses. `db-credentials` is read by the **execution** role at task start, not by the task role at runtime. The execution role's secret list comes from `all_secret_arns_for_iam`, which includes the assistant client secret ARN.

`s3:GetObject` covers `HeadObject` used by the documents confirm flow. A version id also needs `s3:GetObjectVersion`. See [operational-documents-storage.md](../operational-documents-storage.md).

## `documents-reaper-role.policy.json`

Source-of-truth JSON for the hourly document reaper role (`quiver-<env>-documents-reaper`). It may list document versions and delete a version. It has no KMS action, no `GetObject`, and no `DeleteObject`. The task trust allows only `ecs-tasks.amazonaws.com`. The API task role is not a principal. The task's execution role is the existing ECS execution role, which already injects the database secret. This role adds no secret.

> **Naming lockstep:** the Documents S3 `Resource` is the literal string `arn:aws:s3:::quiver-<env>-documents-<hipaa-prod-account-id>` (and `/*`). This must stay in sync with the bucket name the module builds — `${name_prefix}-documents-${account_id}` in [`infra/modules/documents_bucket/main.tf`](../../infra/modules/documents_bucket/main.tf). If you ever change the bucket naming convention, update this policy string in the same change or the task role will silently lose access (AccessDenied on presign/HeadObject).

### Local development (Identity Center)

Developer SSO permission sets that create or reveal org-scoped credentials need `kms:Encrypt`, `kms:Decrypt`, and `kms:DescribeKey` on the **test** app-fields key ARN only (the key behind `alias/quiver-app-fields-test`). Grant those in Identity Center out of band, and list the same role ARNs in `infra/security-audit` as `app_fields_test_developer_role_arns` so the key policy allows them (same pattern as the documents bucket). Do **not** put developer or auditor principals on the prod app-fields key. Local `APP_FIELDS_KMS_KEY_ARN` must be the **test key ARN** (`…:key/<uuid>`), never an alias and never prod.

Application code in `@quiver/api` only **documents** this policy; the running task must receive the real IAM role from infrastructure.

## `harvest-task-role.policy.json`

Source-of-truth JSON for the **dedicated CDR harvest task role** (`quiver-<env>-cdr-harvest-task`), not the interactive API role. Placeholders: `<env>`, `<hipaa-prod-account-id>`, `<central-cmk-arn>`, `<app-fields-kms-key-arn>`. Test has no SFTP module — do not render this from `module.sftp_relay`.

| Area           | Actions (summary)                                           | Resource scope                 |
| -------------- | ----------------------------------------------------------- | ------------------------------ |
| Split Get      | `s3:GetObject`                                              | `…/cdr/suno/split/*`           |
| Archive Get    | `s3:GetObject`, `s3:GetObjectVersion`                       | `…/cdr/suno/archive/*`         |
| Central KMS    | `Decrypt` only, `kms:ViaService=s3.us-east-2.amazonaws.com` | Central CMK                    |
| App-fields KMS | `Encrypt`, `Decrypt`, `DescribeKey`                         | Per-environment app-fields CMK |

No inbound List or Get. No documents, Cognito, or SES. Apply the env that creates the role **before** `infra/security-audit` names it on the app-fields key. Prefix-wide Get is the IAM shape (harvest walks many practices); tenancy is the app `assertSplitGetKey(key, claimedPracticeId)` plus row `practice_id`.

## Trigger trust (Scheduler / Events)

Splitter and Sage-publisher _task_ permissions live in Terraform (`infra/envs/prod/suno_split.tf`, `sage_publish.tf`), not in this JSON. The **trigger** roles that `RunTask` those jobs are a separate surface:

- EventBridge Scheduler assume: `aws:SourceAccount` plus `aws:SourceArn` on a **schedule group** ARN. AWS rejects a per-schedule SourceArn ([confused deputy prevention](https://docs.aws.amazon.com/scheduler/latest/UserGuide/cross-service-confused-deputy-prevention.html)). New PHI jobs use a dedicated group; harvest and VCP stay on `default`.
- Suno inbound Object-Created Events assume: `aws:SourceAccount` plus `ArnLike` on that rule ARN only.

Do not weaken prefix S3/KMS on the task roles when tightening trigger trust. Tests: `apps/api/src/__tests__/iam/triggerTrustPolicies.test.ts` and `fileRelayTaskPolicies.test.ts`.

## Canonical reference

The runtime expectations for this role — region lock, encryption, secrets paths, Cognito and KMS use — are documented in [identity-and-auth-architecture.md](../identity-and-auth-architecture.md) §10.4 (Identity (IAM)) and [secrets-and-encryption.md](../secrets-and-encryption.md). Operator-facing prose lives in [identity-and-auth-operations.md](../identity-and-auth-operations.md) §10.5.
