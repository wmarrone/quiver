# Secrets and encryption

Where sensitive values live in Quiver, what operators see, and the rules engineers follow when storing a new one.

## Which values live where

| Value                                                | Store                                           | Why                                         |
| ---------------------------------------------------- | ----------------------------------------------- | ------------------------------------------- |
| Database credentials (`quiver/{env}/db-credentials`) | AWS Secrets Manager (ECS injects into the task) | The app cannot boot without them            |
| Session signing secret                               | AWS Secrets Manager                             | System-wide, one per environment            |
| Cognito app-client secret                            | AWS Secrets Manager                             | System-wide identity plumbing               |
| Non-secret global tunables (Suno API client, etc.)   | Database `platform_setting` (plaintext)         | Operator-editable; never store a secret here |
| External-credential portal passwords                 | Database column, KMS-encrypted                  | Org content; humans can reveal              |
| EHR connection bearer tokens                         | Database column, KMS-encrypted                  | Org's own EHR credential; write-only        |
| Auth-domain OIDC client secrets                      | Database column, KMS-encrypted                  | Belongs to a customer org's IdP; write-only |

**Rule of thumb:** if the application needs the value to operate, or it is system-wide, it belongs in Secrets Manager. If it is data belonging to a user, an org, or their content, it belongs in the database under the encryption rules below. If it is a **non-secret global tunable** that operators should change without a redeploy, it belongs in `platform_setting` (Platform admin → Platform settings) — never put a secret there.

The full decision record is [ADR-0005](adr/0005-application-field-encryption.md).

## What operators see

### External credentials (IWMS)

- List and detail show a **masked preview** only (for example `••••` or a short length band).
- **Reveal** is a deliberate single-record action. It is audited. The plaintext is not written into audit `details`.
- **Rotate** replaces the stored value in place and updates the preview.
- **Deactivate** clears the stored ciphertext. There is no Secrets Manager recovery window for that value.

### EHR connections

- Operators see **configured** plus a short **preview** of the bearer token.
- There is **no reveal**. Harvest and the test-connection action are the only plaintext reads, and they stay on the server.
- Rotate/replace updates the ciphertext and preview.

### Auth domains (OIDC)

- Create and edit accept a client secret. After save, the UI shows that a secret is set (for example `•••• (rotated)`).
- There is **no reveal** and no preview of the secret itself. List and get responses never include the ciphertext or a Secrets Manager ARN.
- Cognito IdP provisioning reads the decrypted secret on the server when verifying or updating the domain.

## When a decrypt fails

A decrypt failure is a **loud** failure: the API returns an error (typically 502) with a correlation id in the logs. It does **not** return a blank password, a blank token, or a silently empty field.

If decrypt starts failing broadly:

1. Confirm `APP_FIELDS_KMS_KEY_ARN` still points at the expected per-environment app-fields key.
2. Confirm the API task role still has `kms:Encrypt` / `kms:Decrypt` / `kms:DescribeKey` on that key.
3. Confirm CloudTrail shows the failing `Decrypt` calls and whether encryption context (`env`, `purpose`, `subject`) matches the row.

Do not try to “fix” a failed decrypt by looking up an old Secrets Manager ARN after the migration contract step. Those secrets are deleted.

## This is not a backup of record

Secrets Manager offers a recovery window for deleted secrets. An encrypted database column does not. If the app-fields KMS key is destroyed or its policy is broken so the API can no longer decrypt, **the values are gone** — including a facility portal password a customer may have stored nowhere else.

Mitigations:

- The app-fields keys use `lifecycle { prevent_destroy = true }` and deletion protection practices for production keys.
- Prefer rotate-in-place over delete when a credential must change.
- Keep the real password or token in the customer's own password manager when they own it; Quiver holds a working copy for automation and (where allowed) reveal.

## Key rotation versus re-keying

- **AWS KMS automatic key rotation** is enabled on the app-fields keys. Old ciphertext stays readable under retired key material. You do not re-encrypt rows when AWS rotates the key.
- **Re-keying** (pointing the app at a _different_ key ARN) is a separate operation. It requires a decrypt-and-re-encrypt pass over every row. That pass does not exist today. Do not change `APP_FIELDS_KMS_KEY_ARN` to a new key without one.

## Engineering rules

These apply to every value stored encrypted in the database through `EncryptedFieldService`.

1. **One service, one format.** All field encryption goes through `EncryptedFieldService`. Ciphertext is `v1:` + base64 of the KMS blob. Values that do not parse as `v1:` ciphertext are errors — never treated as legacy plaintext.
2. **Encryption context is mandatory:** `{ env, purpose, subject }` with `subject` = the record's opaque slug. The key policy requires those three keys; the service alone is not enough.
3. **Decrypt failure is loud (R0.4).** Never blank, never silent fallback, never `try { decrypt } catch { secretsManager }`. The application reads one store, not two. The org-scoped values that predate this change were abandoned rather than copied (below), so no request path falls back to Secrets Manager.
4. **Ciphertext never leaves the API.** Response DTOs expose preview or configured flags only.
5. **Human read-back is audited.** Reveal emits its own audit action with no plaintext in `details`. Server-internal decrypts ride the existing audit for that operation.
6. **Masked preview column** when a human needs to recognize a value without revealing it.
7. **Never logged.** Column names must keep matching `SENSITIVE_KEY` redaction (`password|token|secret`).
8. **Rotation replaces ciphertext in place** and appends history where the feature has it.
9. **The CMK ARN is config** (`APP_FIELDS_KMS_KEY_ARN`), read only through `config/env.ts`, fail-closed when missing.
10. **Plaintext is length-capped** below the KMS 4 KB limit in Zod schemas; the service rejects oversized plaintext with a named domain error; columns are `TEXT`.
11. **Key rotation is AWS-managed; re-keying is not** (see above).
12. **An encrypted column is not a backup of record** (see above).

### Column conventions

- Ciphertext columns are **`TEXT`**, nullable until the write path always populates them.
- Do not size ciphertext from Secrets Manager ARN widths (`varchar(2048)`).
- Purpose strings look like `external_credential.password`, `org_ehr_connection.bearer_token`, `auth_domain.oidc_client_secret`. Adding a purpose does not require a key-policy change.

### Moving the org-scoped values off Secrets Manager

The three org-scoped values above used to live in Secrets Manager, one entry per record, with the row holding an ARN pointer. Counted on 2026-08-22 (Secrets Manager names and row counts — no plaintext read):

| Environment          | external-credential | ehr bearer | auth-domain client secret |
| -------------------- | ------------------- | ---------- | ------------------------- |
| test                 | 1                   | 1          | 1                         |
| prod                 | 0                   | 1          | 1                         |
| local `quiver_dev`   | 1                   | 1          | 0                         |

**The old values are not migrated.** Five credentials across test and prod, with no active production users depending on them, is not worth a one-shot backfill job and the privileged role it would need. `AddOrgScopedSecretCiphertext1745645100073` and `DropOrgScopedSecretArns1745645100074` therefore ship together in one deploy, and an operator re-enters each credential afterwards.

#### Cutover

1. **Deploy.** Both migrations run in the gated migrate task, then the service rolls. `074` logs what it abandoned — counts for `external_credential` and `auth_domain`, and the slug of every `org_ehr_connection` it deleted. That log is the re-entry work list; it is in the migrate task's CloudWatch stream.
2. **Re-enter the credentials** (below).
3. **Delete the orphaned Secrets Manager entries** under `quiver/<env>/org/...` and `quiver/<env>/auth-domain/...`. Nothing reads them; the API task role no longer has permission to.

#### What to re-enter, and what breaks until you do

| Record              | State after `074`                    | Fix                                                          |
| ------------------- | ------------------------------------ | ------------------------------------------------------------ |
| External credential | Row kept, `password_ciphertext` null | Rotate the password. Reveal returns 502 until then.          |
| EHR connection      | **Row deleted**                      | Recreate the connection. Harvest cannot run until then.      |
| Auth domain (OIDC)  | Row kept, ciphertext null            | PATCH with `provider_config.client_secret`. Any other PATCH of that domain returns 502 first. |

The EHR connection row is deleted rather than kept because `074` makes `bearer_token_ciphertext` NOT NULL — a connection with no token cannot harvest or be tested, so a surviving row would only hide a broken integration. Nothing else in the schema references `org_ehr_connection`.

Federated sign-in keeps working without the client secret: Cognito already holds it, and the boot-time app-client repair attaches providers by name without decrypting anything. The secret is only needed to push an IdP update, which is why an unrelated PATCH fails until it is supplied — send the client secret with that first edit.

There is **no dual-read** in application code: ciphertext present plus decrypt failure is a loud 502, never a silent Secrets Manager fallback. And a KMS blob column has no recovery window, so once `074` has run, the old ARN is gone whether or not anyone copied the value first — which is exactly why this release states the abandonment instead of hiding it behind a tripwire.

### What still uses Secrets Manager

Platform secrets listed in the table at the top. SFTP relay and Aurora master-user secrets stay on their own roles and are out of scope for the API task role.

### Local development

`APP_FIELDS_KMS_KEY_ARN` in `apps/api/.env` must be the **test** (or scratch) app-fields **key ARN** (`…:key/<uuid>`) in AA-Security-Audit — never an alias ARN (IAM ignores aliases) and never the prod key. Paste from `terraform output -raw app_fields_test_key_arn` in `infra/security-audit`. Developer Identity Center permission sets that need to create or reveal credentials locally are granted `kms:Encrypt` / `kms:Decrypt` / `kms:DescribeKey` on the test key out of band, and the same role ARNs must appear in `app_fields_test_developer_role_arns` so the key policy allows them. Prod key policy must not include developer or auditor principals.
