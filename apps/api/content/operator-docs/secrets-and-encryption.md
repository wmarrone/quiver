# Secrets and encryption

Where sensitive values live in Quiver, what operators see, and the rules engineers follow when storing a new one.

## Which values live where

| Value                                                                             | Store                                           | Why                                                                                                           |
| --------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Database credentials (`quiver/{env}/db-credentials`)                              | AWS Secrets Manager (ECS injects into the task) | The app cannot boot without them                                                                              |
| Session signing secret                                                            | AWS Secrets Manager                             | System-wide, one per environment                                                                              |
| Cognito app-client secret                                                         | AWS Secrets Manager                             | System-wide identity plumbing                                                                                 |
| Cognito assistant app-client secret (`quiver/{env}/cognito-assistant-app-client`) | AWS Secrets Manager                             | System-wide. JSON `{ clientId, clientSecret }`. Central CMK. Not a platform setting.                          |
| Non-secret global tunables (Suno API client, etc.)                                | Database `platform_setting` (plaintext)         | Operator-editable; never store a secret here                                                                  |
| External-credential portal passwords                                              | Database column, KMS-encrypted                  | Org content; humans can reveal                                                                                |
| EHR connection bearer tokens                                                      | Database column, KMS-encrypted                  | Org's own EHR credential; write-only                                                                          |
| Auth-domain OIDC client secrets                                                   | Database column, KMS-encrypted                  | Belongs to a customer org's IdP; write-only                                                                   |
| HIMSA NOAH ES platform client (`quiver/{env}/himsa-noah-es-client`)               | AWS Secrets Manager                             | System-wide client id and client secret. JSON `{ target, clientId, clientSecret }`. Not a per-practice value. |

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
2. Confirm the API task role **and** the dedicated harvest task role (`quiver-<env>-cdr-harvest-task`) still have `kms:Encrypt` / `kms:Decrypt` / `kms:DescribeKey` on that key, and that both ARNs are named on the key policy. Apply the env that creates the harvest role before `infra/security-audit`.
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
3. **Decrypt failure is loud (R0.4).** Never blank, never silent fallback, never `try { decrypt } catch { secretsManager }`. The application reads one store, not two.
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
- Purpose strings look like `external_credential.password`, `org_ehr_connection.bearer_token`, `auth_domain.oidc_client_secret`, `noah_es_connection.grant_snapshot`, `noah_es_connection.event_notification_secret`, `marketing_support_list.webhook_header`, `assistant_oauth_grant.cognito_refresh`, `assistant_oauth_transaction.pkce_verifier`, and `assistant_oauth_transaction.cognito_refresh`. Adding a purpose does not require a key-policy change. The webhook-header subject is the support-list slug. The NOAH event-secret subject is the connection slug. The assistant subjects are `assistant_oauth_grant:<slug>` and `assistant_oauth_transaction:<slug>`. Grant and transaction ciphertext never appear on list or get. Plaintext over 3072 bytes is rejected and nothing is stored. The ciphertext stays on the connection row and never appears on the operator page.

### Org-scoped values (completed migration)

The three org-scoped values above used to live in Secrets Manager, one entry per record, with the row holding an ARN pointer. That pattern is gone.

- Expand (`AddOrgScopedSecretCiphertext1745645100073`) and contract (`DropOrgScopedSecretArns1745645100074`) shipped together. Pre-existing Secrets Manager values were **abandoned rather than backfilled**; operators re-entered live EHR bearer tokens and auth-domain OIDC client secrets after deploy. Orphan Secrets Manager names under `quiver/<env>/org/...` and `quiver/<env>/auth-domain/...` were deleted.
- There is **no dual-read** in application code: ciphertext present plus decrypt failure is a loud 502, never a silent Secrets Manager fallback.
- A leftover null `password_ciphertext` on an old test `external_credential` row means reveal returns 502 until that password is rotated — not a production gap.

### What still uses Secrets Manager

Platform secrets listed in the table at the top. SFTP relay and Aurora master-user secrets stay on their own roles and are out of scope for the API task role.

The NOAH ES platform client is one more Secrets Manager name. It is loaded on the first live HIMSA call. Per-practice material (the grant snapshot) stays in the encrypted column above, not in Secrets Manager. The API task role needs `secretsmanager:GetSecretValue` on that secret ARN only, in the test account when a live call is wired. That grant is not part of turning the feature on in production. A missing secret fails the call. The application does not read the client secret from environment variables. Dev already holds the QA client at `quiver/dev/himsa-noah-es-client` with `target` `qa`.

HIMSA issues a client id for one NOAH ES environment, so the client secret names that environment in `target` (`qa` or `us`). The API uses the secret only when `target` matches `HIMSA_NOAH_ES_TARGET` exactly. If the secret is missing, unreadable, or for another target, Quiver does not call HIMSA. The operator sees "NOAH ES app credentials are not set up", and the submission is audited as `client_secret_invalid`. The HIMSA hosts, including the token URL the client secret is sent to, stay in the code catalog. They are not in the secret, so editing the secret cannot redirect it.

To create the secret, write `{"target":"qa","clientId":"…","clientSecret":"…"}` to a local file outside the repository. Then create the secret with the central CMK, using the Quiver environment name the API runs as, and delete the file:

```bash
aws secretsmanager create-secret --region us-east-2 \
  --name quiver/<env>/himsa-noah-es-client \
  --kms-key-id <central CMK ARN> \
  --secret-string file://himsa-noah-es-client.json
```

Do not paste the client secret on the command line, where shell history keeps it, or into chat. A change to the secret takes up to five minutes to reach a running API because the loader caches it.

### Local development

`APP_FIELDS_KMS_KEY_ARN` in `apps/api/.env` must be the **test** (or scratch) app-fields **key ARN** (`…:key/<uuid>`) in AA-Security-Audit — never an alias ARN (IAM ignores aliases) and never the prod key. Paste from `terraform output -raw app_fields_test_key_arn` in `infra/security-audit`. Developer Identity Center permission sets that need to create or reveal credentials locally are granted `kms:Encrypt` / `kms:Decrypt` / `kms:DescribeKey` on the test key out of band, and the same role ARNs must appear in `app_fields_test_developer_role_arns` so the key policy allows them. Prod key policy must not include developer or auditor principals.
