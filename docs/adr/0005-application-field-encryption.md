# ADR-0005 — Org-scoped secrets live in KMS-encrypted database columns

**Status:** Accepted  
**Date:** 2026-08-21  
**Deciders:** mark.gidman@aa

## Context

Quiver stores two kinds of secrets today, and the tooling treats them as one.

Platform secrets that the application needs to boot or that are system-wide — `quiver/{env}/db-credentials`, `session-secret`, `cognito-app-client` — live in AWS Secrets Manager and stay there. That is correct: they are few, environment-scoped, and injected or loaded once per process.

Org-scoped secrets are different. External-credential portal passwords, EHR bearer tokens, and auth-domain OIDC client secrets belong to a customer org or its content. They grow with orgs and credentials, operators sometimes need to read them back (external credentials have reveal), and each one today is a separate Secrets Manager secret under `quiver/{env}/org/...` or `quiver/{env}/auth-domain/...`. That pattern is expensive at cardinality, awkward for human read-back, and it has already produced a concrete defect: auth-domain `provider_config` stores `oidc_client_secret_secret_arn` and `sanitizeProviderConfigForResponse` strips only `client_secret`, so list/get responses have been returning the ARN to the operator UI.

The central CMK (`fb8d1c16-5cb7-4011-9552-438fc51f0d9b` in AA-Security-Audit) cannot fix this by itself. Its key policy grants HIPAA-Prod `kms:Encrypt` only under `kms:ViaService` for S3, RDS, Secrets Manager, Logs, SNS, SQS, and ECR ([`infra/security-audit/main.tf`](../../infra/security-audit/main.tf)). A direct `Encrypt` from the API task has no ViaService and is denied regardless of the task role. Adding a no-ViaService statement on that key would also let a compromised task role decrypt Aurora snapshots and S3 objects.

A staff/employment plan draft previously proposed KMS-encrypted columns for external credentials while leaving EHR and auth-domain on Secrets Manager. That split is inconsistent with the operate-vs-org-data rule and is superseded here.

## Decision

**A secret that enables the application to operate, or is system-wide, stays in AWS Secrets Manager. A secret that is data belonging to a user, an org, or their content lives in the database, encrypted through one `EncryptedFieldService` against a dedicated per-environment app-fields CMK.**

The three org-scoped secrets move: `external_credential.password`, `org_ehr_connection.bearer_token`, and `auth_domain.oidc_client_secret`. The auth-domain client secret moves because it is org data — that is the whole test. That no human ever reads it is why there is no reveal endpoint, not why it would stay in Secrets Manager.

Encryption uses direct KMS `Encrypt` / `Decrypt` (no envelope encryption while every value fits under the 4 KB symmetric plaintext cap). Ciphertext is stored as `v1:` + base64 of the KMS blob. Encryption context is `{ env, purpose, subject }` where `subject` is the record's opaque slug, and the **key policy** requires those three context keys (Null + ForAllValues), not only the service. Decrypt failure is loud (**R0.4**): never blank, never a silent Secrets Manager fallback. There is **no dual-read** in application code, and no backfill: the five pre-existing Secrets Manager values in test and prod are deliberately abandoned and re-entered by an operator, so expand, contract, and the IAM narrowing all ship in one deploy. See [`docs/secrets-and-encryption.md`](../secrets-and-encryption.md).

This decision attaches to **R8.2** (which key encrypts what), **R8.7** (second CMK exception), **R6.7** (where secrets live), and **R0.5** (accepted cost/isolation tradeoff). Full operator and engineering rules live in [`docs/secrets-and-encryption.md`](../secrets-and-encryption.md).

## Conditions this decision must meet

1. **Platform secrets stay in Secrets Manager.** db-credentials (ECS injection via the execution role), session-secret, and cognito-app-client remain. **Status: met** by scope.

2. **Central CMK ViaService gate is untouched.** No no-ViaService statement; no `kms:Encrypt` on the central-CMK task-role statement. **Status: met** by design of the app-fields keys.

3. **Prod app-fields key principals are the prod API task role and the dedicated harvest task role.** No developer SSO principal and no auditor principal are named on the prod key. Test (and scratch) keys may include named local-dev SSO roles. Local `APP_FIELDS_KMS_KEY_ARN` points at the test or scratch **key ARN**, never an alias and never prod. **Status: partially met.** Terraform names the prod API task role and `quiver-prod-cdr-harvest-task` on the prod key. The key policy also grants `kms:*` to `audit_account_id:root` (same pattern as the central CMK), so the "no auditor" condition holds only if no Identity Center permission set in the audit account grants `kms:Decrypt` on `*` (or on this key). Verify that by inspection before treating the condition as fully met. Apply the env that creates the harvest role before this stack — KMS rejects a principal ARN for a role that does not exist yet.

4. **Decrypt failure is loud.** Ciphertext present + decrypt fail → 502 + correlation id. No catch-and-fallback to Secrets Manager. No plaintext passthrough for non-`v1:` values. **Status: met** by `EncryptedFieldService` contract.

5. **Ciphertext never leaves the API.** List/get DTOs expose preview or configured flags only — never ciphertext, never a leftover ARN. **Status: met** by column promotion for auth-domain and DTO tests.

6. **Plaintext schemas are capped below the KMS 4 KB limit**, and ciphertext columns are `TEXT` (not ARN-width `varchar`). Edge validation returns 400 before KMS sees an oversized value. **Status: met** in schemas and the service guard.

## Consequences

**Operators lose Secrets Manager as a recovery window for org-scoped values.** An encrypted column is not a backup of record. If the app-fields key is destroyed or its policy breaks, the values are gone — including a customer portal password stored nowhere else. `prevent_destroy` on the key (**R8.5**) and clear operator docs are the mitigation.

**KMS automatic rotation is free for ciphertext; re-keying to a different key is not.** Old ciphertext stays readable under retired key material. Moving to a different key requires a decrypt-and-re-encrypt pass that does not exist today.

**Every harvest run and OIDC provisioning call takes a KMS decrypt on the critical path**, replacing the previous Secrets Manager read. No in-process ciphertext cache.

**Auth-domain delete stops orphaning Secrets Manager secrets**, because the value lives on the row. Cognito provisioning stops constructing secret names and receives the decrypted secret from the caller.

**IAM narrowing rides with the writers.** All three Secrets Manager writers are removed in this change, so the API task role drops org-scoped Secrets Manager read and write in the same release. Narrowing ahead of the writers would have broken create, rotate, reveal, harvest, and IdP provisioning.

**Five existing credentials are thrown away, not migrated.** The contract migration reports what it abandons and deletes EHR connection rows that have no ciphertext; an operator re-enters each credential afterwards. That is a deliberate one-time cost, taken because no production user depends on those values today and a backfill would have needed its own privileged role, a cross-account key-policy grant, and a multi-step cutover to move five rows. The re-entry checklist is in [`docs/secrets-and-encryption.md`](../secrets-and-encryption.md).

## Alternatives considered

**Amend the central CMK policy with a no-ViaService Encrypt/Decrypt for the API task role.** Declined: a compromised task role could then decrypt Aurora snapshots and S3 objects encrypted with the same key. Isolation is the point of a dedicated app-fields key.

**Keep per-record Secrets Manager for all three.** Declined: unbounded cardinality, cost, and poor fit for human reveal. Auth-domain already leaks ARNs into API responses under that model.

**Leave auth-domain on Secrets Manager because humans never read it.** Declined: the operate-vs-org-data rule is about ownership, not about whether a reveal endpoint exists. Keeping it on SM would reintroduce the split the staff plan already drafted incorrectly.

**Local AES keyed off the session secret.** Declined: no CloudTrail encryption-context audit trail, key coupled to session material, and a second crypto path to maintain.

**Envelope encryption (GenerateDataKey + local AES).** Declined while every field fits under the 4 KB KMS plaintext cap. Revisit only if a future field cannot fit.

## Revisit triggers

Reopen this decision when any of these is observably true:

- **A field that must be encrypted cannot fit under the KMS plaintext cap** — then envelope encryption (or a different store) becomes necessary for that field only.
- **KMS decrypt latency or throttling becomes routine on harvest or IdP provisioning** — then a bounded cache or a different read path is justified, still with loud failure.
- **Compliance or an auditor requires org-scoped secrets to remain in Secrets Manager** with its recovery window — then reverse the storage for the affected fields and keep the EncryptedFieldService for fields that stay in the database.
- **Re-keying to a different CMK becomes an operational requirement** — implement an explicit decrypt-and-re-encrypt pass before rotating the key ARN in config.
