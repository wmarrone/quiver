---
name: Secrets storage policy
overview: Write down the AWS Secrets Manager vs database boundary, add ADR-0005 and an operator-facing policy doc, build a single `EncryptedFieldService` on per-environment app-fields CMKs, and migrate all three org-scoped secrets (external credentials, EHR bearer tokens, auth-domain OIDC client secrets) off Secrets Manager.
todos:
  - id: step-zero
    content: "Answer the two questions that shape everything else: row counts for external_credential, org_ehr_connection, and auth_domain in test and prod (decides whether backfill and dual-read exist at all), and a verified KMS encrypt/decrypt with encryption context from the API task role and from a developer SSO role against a test-tier scratch key in AA-Security-Audit"
    status: completed
  - id: adr-and-policy
    content: Write ADR-0005 for application field encryption, add docs/secrets-and-encryption.md and register it in the operator-docs manifest, and amend engineering-standards R8.2, the R8.7 exception register, the R0.5 tradeoff register, and R6.7
    status: completed
  - id: infra-cmk
    content: "Add one app-fields CMK per environment in infra/security-audit: prod key policy names only the prod API task role (no developer or auditor principal), test key adds the named local-dev SSO roles, both require the three encryption-context keys via Null plus ForAllValues conditions without enumerating purposes; wire APP_FIELDS_KMS_KEY_ARN into test and prod ECS task definitions and local .env (test key only), and update docs/iam/api-task-role.policy.json and its README"
    status: completed
  - id: crypto-service
    content: Build EncryptedFieldService on @aws-sdk/client-kms with mandatory encryption context, versioned v1 ciphertext, and an explicit plaintext length guard under the KMS 4 KB cap; add fail-closed config in config/env.ts, relocate the two preview helpers alongside it, and construct it in app.ts
    status: completed
  - id: migrate-external-credentials
    content: "Migrate external_credential to password_ciphertext (TEXT, not the ARN's varchar) as the reference implementation: expand migration, secret store over EncryptedFieldService, all eight controller call sites behind the store, deactivate nulls the ciphertext, ciphertext never in a response DTO, and updated UI copy"
    status: completed
  - id: migrate-ehr-bearer-token
    content: Migrate org_ehr_connection to bearer_token_ciphertext, cap the uncapped bearer token schema and move it from api/ to schemas/ per R4.5, cover the test-connection read and the four CdrHarvestService construction sites, and coordinate with the platform settings plan which edits the same lines
    status: completed
  - id: migrate-auth-domain-secret
    content: Migrate the auth-domain OIDC client secret to a dedicated oidc_client_secret_ciphertext column (not a provider_config key), cap the currently uncapped clientSecret schema, thread decryption through AuthDomainSyncService, remove the ARN from provider_config so it stops reaching the UI, prove by test that the DTO emits neither ARN nor ciphertext, fix the orphaned-secret leak on delete, and invert CognitoProvisioningService so the caller passes the decrypted secret
    status: completed
  - id: backfill-script
    content: "Only if step zero found rows: write and test the backfill script (GetSecretValue, encrypt, write column, never log plaintext, one-shot credentials) and add the dual-read fallback it requires, keyed strictly on a null ciphertext column and never on a decrypt failure"
    status: completed
  - id: contract-and-cleanup
    content: "Only after all three writers are gone: drop the three ARN columns, delete the orphaned Secrets Manager secrets, narrow the task role IAM to session-secret and cognito-app-client (db-credentials stays on the execution role), and remove the dead SecretsLoader helpers, deps fields, and SECRETS_MANAGER_KMS_KEY_ARN config"
    status: completed
  - id: docs-sweep
    content: Update the eleven docs and three web components that assert Secrets Manager storage, run pnpm updocs, add a todo.md entry, and amend the staff/employment plan's crypto-kms todo to point at this work
    status: completed
isProject: false
---

# Secrets storage policy and org-scoped secret migration

## The policy

Your rule, stated so a reviewer can apply it without asking:

> A secret that **enables the application to operate**, or is **system-wide**, lives in AWS Secrets Manager. A secret that is **data belonging to a user, an org, or their content** lives in the database, encrypted, under one consistent set of rules.

Applying it to what exists today:

| Secret | Today | Destination | Why |
| --- | --- | --- | --- |
| `quiver/{env}/db-credentials` | Secrets Manager, injected as ECS env | **Stays** | The app cannot boot without it |
| `quiver/{env}/session-secret` | Secrets Manager | **Stays** | System-wide, one per environment |
| `quiver/{env}/cognito-app-client` | Secrets Manager | **Stays** | System-wide identity plumbing |
| `external_credential` portal passwords | Secrets Manager, one per credential per org | **Moves** | Org content; unbounded cardinality; humans read it back |
| `org_ehr_connection` bearer token | Secrets Manager, one per org | **Moves** | Org's own EHR credential |
| `auth_domain` OIDC client secret | Secrets Manager, one per domain | **Moves** | Belongs to a customer org's IdP |

**The auth-domain client secret was the open judgment call, and review settled it: it moves.** It is org data — that is the whole test. That no human ever reads it is the reason there is no reveal endpoint, not a reason to keep it in Secrets Manager, and the ADR must say that in those words so the next person does not "fix" it back. Workstream 6 is no longer optional.

This supersedes one line in [.cursor/plans/staff_and_employment_module_a2d533fd.plan.md](.cursor/plans/staff_and_employment_module_a2d533fd.plan.md), which currently says to leave `org_ehr_connection` and `auth_domain` on Secrets Manager. That plan's `crypto-kms` todo is absorbed here.

## The constraint that shapes the design

The central CMK **cannot** be used for direct field encryption. Its key policy grants HIPAA-Prod `kms:Encrypt` only under a `kms:ViaService` condition:

```155:169:infra/security-audit/main.tf
    actions = [
      "kms:Decrypt",
      "kms:Encrypt",
      "kms:GenerateDataKey*",
      ...
    ]
    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = local.via_service_workload_list
    }
```

`via_service_workload_list` is S3, RDS, Secrets Manager, Logs, SNS, SQS, ECR. A direct `Encrypt` call from the ECS task has no `ViaService` and is denied by the key policy regardless of the task role. `kms:Encrypt` is also absent from [docs/iam/api-task-role.policy.json](docs/iam/api-task-role.policy.json) today.

So: a **dedicated app-fields CMK** in AA-Security-Audit, whose policy allows the API task role direct `Encrypt`/`Decrypt` scoped by encryption context. This matches the decision already recorded in the staff/employment plan. The alternative — adding a no-`ViaService` statement to the central CMK — is what the ADR records as rejected, because it would let a compromised task role decrypt Aurora snapshots and S3 objects.

```mermaid
flowchart TD
  Value[Sensitive value]
  Q1{Does the app need it to boot or run system-wide?}
  Q2{Does a human read it back?}
  SM[AWS Secrets Manager]
  DBP[Encrypted column plus masked preview plus reveal endpoint]
  DBW[Encrypted column, write-only]
  Value --> Q1
  Q1 -->|Yes| SM
  Q1 -->|"No, it belongs to a user or org"| Q2
  Q2 -->|Yes| DBP
  Q2 -->|No| DBW
```

## Rules for anything stored encrypted in the database

These are the "consistent rules" the policy doc and ADR must state, and every workstream below must satisfy:

1. **One service, one format.** All field encryption goes through `EncryptedFieldService`. Ciphertext is stored as `v1:` + base64 of the KMS blob. The `v1:` prefix convention comes from [apps/api/src/services/auth/refreshTokenCipher.ts](apps/api/src/services/auth/refreshTokenCipher.ts) — **borrow the prefix, not the behavior.** That module treats any value without the prefix as legacy plaintext and returns it, which is the correct call for rolling a session blob forward and exactly the wrong default here. `EncryptedFieldService` has no plaintext path: a value that does not parse as `v1:` ciphertext is an error, not a passthrough.
2. **Encryption context is mandatory** and binds ciphertext to its record: `{ env, purpose, subject }` where `purpose` is `external_credential.password` and `subject` is the record's opaque slug. A ciphertext copied to another row or org fails to decrypt, and every decrypt lands in CloudTrail with that context. The context is enforced by the **key policy**, not just by the service — see workstream 2.
3. **Decrypt failure is loud** (R0.4), and is never a reason to read Secrets Manager. Never a blank field, never a silent fallback, no `try { decrypt } catch { secretsManager }`. A failed decrypt is a 502 with a logged correlation id. The only trigger for reading Secrets Manager during a migration window is a **null ciphertext column** — see the migration shape.
4. **Ciphertext never leaves the API.** Plaintext is returned only by an explicit single-record endpoint, and the ciphertext column and any legacy ARN are never selected into a response DTO. A blob in a list response is still a leak — into logs, into a copy-paste, into anything that renders the payload. The contract stays what it is today for passwords: a preview or a `configured` boolean, never the stored value. Prove it with a DTO test per entity, not by reading the serializer.
5. **Human read-back is audited.** A reveal emits its own audit action with no plaintext in `details`. Server-internal decrypts (harvest, IdP provisioning) ride the existing audit for that operation.
6. **Masked preview column** for any value a human needs to recognize without revealing it.
7. **Never logged.** `SENSITIVE_KEY` redaction in [apps/api/src/services/audit/AuditLogWriter.ts](apps/api/src/services/audit/AuditLogWriter.ts) already covers `password|token|secret`; the new column names must keep matching it.
8. **Rotation replaces ciphertext in place** and appends a history row where the feature has one.
9. **The CMK ARN is config** (`APP_FIELDS_KMS_KEY_ARN`), read only through [apps/api/src/config/env.ts](apps/api/src/config/env.ts), fail-closed on missing (R6.1, R6.7).
10. **Plaintext is length-capped below the KMS limit, and the column is sized for ciphertext.** `Encrypt` accepts at most 4 KB for a symmetric key. Every schema feeding an encrypted column declares a `.max()`, edge validation returns 400 before KMS is called, and the service rejects anything over its own cap with a named domain error rather than letting an opaque `InvalidParameterException` surface at rotate time. Two of the three fields are uncapped today — see workstreams 5 and 6. Pick each cap by measuring a real Suno token and a real IdP client secret; "comfortably under 4 KB" is a guess, not a limit.
11. **Key rotation is AWS-managed; re-keying is not.** Enable KMS automatic rotation: old ciphertext stays readable under retired key material, so nothing needs re-encrypting. Moving to a *different* key is a separate operation requiring a decrypt-and-re-encrypt pass over every row, and no such pass exists. Say so in the policy doc rather than letting someone assume rotation is free.
12. **An encrypted column is not a backup of record.** Secrets Manager has a recovery window; a column holding a KMS blob does not. If the key is destroyed or its policy breaks, the value is gone — including a customer's portal password they may have stored nowhere else. `prevent_destroy` on the key (R8.5) is the mitigation; telling operators plainly is the other half, and the ADR's Consequences section names this as the risk the change accepts.

### Column type: `TEXT`, and do not reason from the ARN width

An earlier revision of this plan specified `varchar(2048)` on the grounds that it matched the `password_secret_arn varchar(2048)` being replaced. That was wrong, and the reasoning was wrong twice over: an ARN is a fixed-length pointer, ciphertext is not, and the two have nothing to do with each other.

KMS ciphertext is larger than its plaintext — key metadata, IV, and tag — and then `v1:` + base64 adds another third:

| Plaintext | Approximate stored length |
| --- | --- |
| 512-char password (the existing cap) | ~950 — fits |
| 2 KB bearer token | ~3,000 — **overflows `varchar(2048)`** |
| At the 4 KB KMS cap | ~5,700 — **overflows** |

All three ciphertext columns are **`TEXT`**. Not `varchar(2048)`, and not `varchar(8192)` either: MySQL sizes `varchar` by the charset's maximum bytes per character, so `varchar(8192)` under `utf8mb4` charges 32 KB against the 65,535-byte row limit on tables that already carry `portal_url varchar(2048)` and `notes text`. `TEXT` stores off-row and the column is never indexed or searched.

A silent truncation here is the worst available failure: the write succeeds and the value is unrecoverable. Rule 10's caps are what keep the plaintext side honest; `TEXT` is what keeps the storage side from being the binding constraint.

## Step zero — two answers before any code

Both of these change what gets built, and both are cheap. Do them first.

**1. How many rows actually exist?** Run against test and prod:

```sql
SELECT
  (SELECT COUNT(*) FROM external_credential WHERE password_secret_arn IS NOT NULL) AS ext_cred,
  (SELECT COUNT(*) FROM org_ehr_connection)                                        AS ehr_conn,
  (SELECT COUNT(*) FROM auth_domain
    WHERE JSON_EXTRACT(provider_config, '$.oidc_client_secret_secret_arn') IS NOT NULL) AS auth_dom;
```

If every count is zero — plausible this close to launch — then **there is nothing to backfill, and the dual-read fallback should not be built at all**. Each migration becomes a plain expand-and-contract, the `backfill-script` todo disappears, and the dual-read tests disappear with it. That matters beyond saving effort: a dual-read branch that never executes in production is a code path whose tests cannot fail, which is what R10.4 prohibits. Do not write the fallback speculatively.

If any count is non-zero, keep the full shape for that table only:

```mermaid
flowchart LR
  E["1 Expand: add ciphertext column, nullable"]
  B["2 Backfill script: read Secrets Manager, write ciphertext"]
  D["3 Dual read: Secrets Manager only when ciphertext is null"]
  C["4 Contract: drop ARN column, delete secrets, narrow IAM"]
  E --> B --> D --> C
```

**The dual-read condition is `ciphertext IS NULL`, and nothing else.** This is the one place where two rules in this plan can be made to collide: rule 3 says a decrypt failure is loud, and a careless reading of "fall back to Secrets Manager" produces `try { decrypt() } catch { readSecretsManager() }`. That version converts every corrupted blob, every wrong-context bug, and every key-policy regression into a silent read of the old store — which is exactly the failure mode rule 3 exists to prevent, and it would keep working long enough to hide the problem until the contract migration deletes the secrets.

```ts
// The only shape. Not a catch.
const resolved = row.passwordCiphertext !== null
  ? await encryptedFields.decrypt(row.passwordCiphertext, ref) // throws on failure
  : await legacySecretsManagerRead(row.passwordSecretArn)
```

Ciphertext present plus decrypt failure is a 502 with a logged correlation id. The pull toward the wrong version is strong here because [refreshTokenCipher.ts](apps/api/src/services/auth/refreshTokenCipher.ts) has an accepted legacy-plaintext path with tests asserting it — that is house style for a session blob, and it must not be copied here (rule 1).

Backfill script: `GetSecretValue`, encrypt, write the column. Never log plaintext. Run it with one-shot credentials rather than widening the task role, since the task role's Secrets Manager access is about to be narrowed permanently.

**2. Can we actually use a directly-callable KMS key?** Everything from workstream 3 onward is blocked on a cross-account apply in AA-Security-Audit. Prove it works before writing a service against it: stand up a scratch key with the intended policy and confirm `aws kms encrypt` then `decrypt` succeeds **with the encryption context attached** from the API task role, and separately from the developer Identity Center role that will be used for local development.

The scratch key is a **test-tier** key and carries both principals. It is not a rehearsal for the prod key policy, which carries the task role alone. If the developer role cannot use the test key, nobody can create or reveal a credential in local dev and you would find that out only after workstream 4 is written — but the fix is a grant on the test key, never on prod. See workstream 2.

---

## Workstreams

### 1. ADR, policy doc, standards register

- **[docs/adr/0005-application-field-encryption.md](docs/adr/0005-application-field-encryption.md)** — follow [docs/adr/0000-template.md](docs/adr/0000-template.md) exactly (Status / Date / Deciders, then Context, Decision, Conditions, Consequences, Alternatives, Revisit triggers). Cover: the operate-vs-org-data rule, why the central CMK's `ViaService` condition makes it unusable here, the dedicated app-fields CMK, encryption-context binding, the R0.4 loud-failure condition, and the auth-domain judgment call. Alternatives to record: amend the central CMK policy; keep per-record Secrets Manager; local AES keyed off the session secret.
- **[docs/secrets-and-encryption.md](docs/secrets-and-encryption.md)** (new) — dual-purpose, so **lead with the operator content**: which values live where, what an operator sees per feature (preview, reveal, rotate), what to do when a decrypt fails, and rule 12 on why this is not a backup of record. The twelve engineering rules and the column conventions follow underneath. Add to [apps/api/src/operatorDocs/manifest.ts](apps/api/src/operatorDocs/manifest.ts) with `group: 'reference'`. It must not link to `AGENTS.md`, `planning/*`, or `.cursor/*`.
- **[docs/dev/engineering-standards.md](docs/dev/engineering-standards.md)** — R8.2 currently reads "encrypted with the central customer-managed key"; amend it to name both keys and their purposes. Add an R8.7 exception-register row for the second CMK, and an R0.5 accepted-tradeoff row with a revisit trigger. Clarify R6.7 so "secrets come from Secrets Manager" is not misread as "all secrets live in Secrets Manager."

### 2. Infrastructure: app-fields CMK

- **[infra/security-audit/main.tf](infra/security-audit/main.tf)** — **one `aws_kms_key` per environment**, each with an alias and `lifecycle { prevent_destroy = true }` per R8.5, automatic rotation enabled (rule 11), and no `ViaService` condition.

  A single shared key with a `kms:EncryptionContext:env` condition per principal would also work, and was the earlier recommendation here. Per-environment keys are better: with one key, keeping the prod role away from test ciphertext depends on writing the context conditions correctly, and with separate keys it is structural. That is the same isolation argument that justified a dedicated app-fields key over the central CMK, applied one level down. The cost is roughly a dollar per key per month.

- **Principals differ by environment, and this is the part to get right.**
  - **Prod key:** the HIPAA-prod API task role and nothing else. No developer SSO principal. No auditor principal — `AASecurityAuditor` and any ViewOnly set must not hold `kms:Decrypt` on an app-fields key, because that is a read of customer portal passwords.
  - **Test key and the step-zero scratch key:** that environment's API task role, plus the named Identity Center roles that actually create or reveal credentials in local development.
  - **`APP_FIELDS_KMS_KEY_ARN` in `apps/api/.env` points at the test or scratch key. Never prod.**
  - Developer SSO grants stay out of band in Identity Center, the same way documents-bucket access does. Document the required actions and which key they apply to; do not add a repo object for them.

- **Encryption context is enforced by the key policy, not only by the service.** Rule 2's binding property is worthless if a raw SDK call can omit the context, so each key policy statement requires all three context keys to be present and forbids extras:

```hcl
condition {
  test     = "Null"
  variable = "kms:EncryptionContext:env"
  values   = ["false"]
}
# ... same for purpose and subject
condition {
  test     = "ForAllValues:StringEquals"
  variable = "kms:EncryptionContextKeys"
  values   = ["env", "purpose", "subject"]
}
```

  `ForAllValues` alone only bounds the set, it does not require presence — the three `Null` conditions are what make the keys mandatory. **Do not enumerate `purpose` values in the key policy.** Staff SSN is already planned against this same service, and a policy that lists purposes turns every new encrypted field into a cross-account Terraform apply.

- **[docs/iam/api-task-role.policy.json](docs/iam/api-task-role.policy.json)** — add a statement for `kms:Encrypt`, `kms:Decrypt`, `kms:DescribeKey` on **that environment's** app-fields key ARN only. The file is templated per environment by [infra/envs/prod/ecs_service.tf](infra/envs/prod/ecs_service.tf), so the ARN needs a placeholder in the same style as `<env>` and `<hipaa-prod-account-id>`. Leave the central-CMK statement untouched — S3 documents still need `kms:Decrypt` and `kms:GenerateDataKey` there, and `kms:Encrypt` must not be added to it. Update [docs/iam/README.md](docs/iam/README.md).
- **[infra/envs/prod/ecs_service.tf](infra/envs/prod/ecs_service.tf)** and [infra/envs/test/ecs_service.tf](infra/envs/test/ecs_service.tf) — add `APP_FIELDS_KMS_KEY_ARN` to `environment`, pointing at that environment's key.

### 3. `EncryptedFieldService`

New `apps/api/src/services/crypto/EncryptedFieldService.ts`, plus `@aws-sdk/client-kms` in [apps/api/package.json](apps/api/package.json) — the first KMS SDK usage in the repo.

```ts
type FieldPurpose =
  | 'external_credential.password'
  | 'org_ehr_connection.bearer_token'
  | 'auth_domain.oidc_client_secret'

encrypt(plaintext: string, ref: { purpose: FieldPurpose; subject: string }): Promise<string>
decrypt(ciphertext: string, ref: { purpose: FieldPurpose; subject: string }): Promise<string>
```

Direct `EncryptCommand` / `DecryptCommand` — no envelope encryption, since every value fits inside the 4 KB symmetric limit once rule 10 is enforced. `encrypt` guards that limit itself and throws a named domain error, so an oversized token fails with a message an operator can act on rather than an opaque `InvalidParameterException` from the SDK. Constructed once in [apps/api/src/app.ts](apps/api/src/app.ts) next to `secrets` and threaded through the same deps objects. Plain arguments in, plain values out (R3.4).

No caching. Every EHR read site already passes `forceRefresh: true` against `SecretsLoader`, so the current behavior is uncached and a KMS round trip per harvest run matches it. Worth knowing that a decrypt is now on the critical path of every harvest run and every OIDC provisioning call, trading a Secrets Manager dependency for a KMS one.

Move the two existing preview helpers alongside it for discoverability — [passwordPreview.ts](apps/api/src/services/externalCredentials/passwordPreview.ts) and [bearerTokenPreview.ts](apps/api/src/services/cdr/bearerTokenPreview.ts) — keeping both tier functions, since their masking rules differ on purpose.

Tests: round-trip; wrong `subject` fails to decrypt; wrong `purpose` fails to decrypt; malformed ciphertext throws rather than returning empty; plaintext over the cap is rejected by the service, not by AWS; missing `APP_FIELDS_KMS_KEY_ARN` fails at construction.

### 4. Migrate `external_credential` (reference implementation)

Do this one first and completely — it is the only feature with reveal, rotation history, and preview, so it exercises every rule.

- Migration: add `password_ciphertext TEXT NULL` (see the column-type note above — do not copy the ARN's `varchar(2048)`). A later migration drops the ARN. The password schema already carries `.max(512)`, so this is the one field of the three that needs no new cap.
- [apps/api/src/entities/ExternalCredential.ts](apps/api/src/entities/ExternalCredential.ts) — add the column. Keep the ARN only if step zero found rows.
- Replace [ExternalCredentialSecretWriter.ts](apps/api/src/services/externalCredentials/ExternalCredentialSecretWriter.ts) with an `ExternalCredentialSecretStore` over `EncryptedFieldService`, same three verbs (put / get / delete) so the controller diff stays small.
- [externalCredentialController.ts](apps/api/src/controllers/externalCredentialController.ts) is 1,008 lines and touches secrets at eight sites — create (532, rollback 562), username sync (663, 671), rotate (768), reveal (902), deactivate (976). Per R3.2 the persistence extracted here goes behind the store, not inline. Audit actions are unchanged.
- Deactivate no longer force-deletes a secret; it nulls the ciphertext. Same observable behavior.
- Web copy: [ExternalCredentialsPanel.tsx](apps/web/src/components/operational/ExternalCredentialsPanel.tsx) line 167 and [ExternalCredentialRowActions.tsx](apps/web/src/components/operational/ExternalCredentialRowActions.tsx) line 356 both name Secrets Manager.

**Not in this workstream:** the reveal endpoint has no rate limit, which [docs/external-credentials.md](docs/external-credentials.md) already records as a known follow-up. It is a real gap and the `rate_limit_hit` infrastructure exists, but bundling an unrelated security control into a storage migration on a 1,008-line controller makes the diff harder to review for no schedule benefit. Track it separately.

### 5. Migrate `org_ehr_connection.bearer_token`

- Migration: add `bearer_token_ciphertext TEXT NULL`, later drop `bearer_token_secret_arn` (currently `NOT NULL`, so the contract migration must handle the constraint).
- **Cap the token length first.** The request schema has a floor and no ceiling, so a long JWT-style token would sail past validation and fail inside KMS:

```3:5:packages/types/src/api/orgEhrConnections.ts
export const putBearerTokenSchema = z.object({
  bearerToken: z.string().min(16, 'Bearer token must be at least 16 characters'),
})
```

  Add a `.max()` and `.strict()` on the object. Set the ceiling by looking at a token Suno actually issues, not by picking a number that feels safely under 4 KB — the cap is a validation contract operators will hit, so it should reflect the real credential. While here: this is a Zod schema living in `api/`, which R4.5 says belongs in [packages/types/src/schemas/](packages/types/src/schemas) — move it and re-export by name from the barrel, since the file is being edited anyway.

- [OrgEhrSecretWriter.ts](apps/api/src/services/cdr/OrgEhrSecretWriter.ts) → store over `EncryptedFieldService`.
- Read sites: [orgEhrConnectionController.ts](apps/api/src/controllers/orgEhrConnectionController.ts) line 434 (test connection) and four in [CdrHarvestService.ts](apps/api/src/services/cdr/CdrHarvestService.ts) at 396, 579, 655, 741 — all the identical `getOrgEhrBearerToken(...)` then `new SunoClient({...})` shape.
- Write-only: no reveal endpoint. `bearer_token_preview` already exists and stays.
- **Note the overlap:** the [platform settings plan](.cursor/plans/platform_settings_db_d5d40ec5.plan.md) edits the same four `SunoClient` construction sites. Land one, rebase the other.

### 6. Migrate `auth_domain` OIDC client secret

The messiest of the three, and it fixes three existing defects:

- The ARN lives inside `provider_config` JSON as `oidc_client_secret_secret_arn`. Promote it to a real `oidc_client_secret_ciphertext TEXT NULL` column — **a column, not another key inside `provider_config`.** [sanitizeProviderConfigForResponse](apps/api/src/util/authDomain.ts) strips `client_secret` but **not** the ARN, so create and PATCH persist the ARN into `provider_config` and every GET and list has been handing it back to the operator UI. Moving the value out of the JSON blob is what actually closes that, because the sanitizer is an allow-by-default filter over a bag of keys. Then hold the new column to rule 4: it is never selected into a response DTO either, and a test proves the auth-domain DTO contains neither the ciphertext nor a leftover ARN.
- **Cap the client secret.** It is uncapped today — `clientSecret: z.string().optional()` in [packages/types/src/schemas/authDomains.ts](packages/types/src/schemas/authDomains.ts), with the `provider_config.client_secret` path validated only as a non-empty string. Add a `.max()` on both, sized from what the IdPs in use actually issue.
- `deleteBySlug` never deletes the Secrets Manager secret, so every deleted auth domain orphans one. A column deletes with the row.
- [CognitoProvisioningService.ts](apps/api/src/services/cognito/CognitoProvisioningService.ts) line 356 reads the secret **by constructed name**, ignoring the stored ARN entirely. Invert this: the caller decrypts and passes the secret into `createIdentityProvider` / `updateIdentityProvider`, so the provisioning service stops reaching for storage (R3.4).
- That caller is [AuthDomainSyncService.ts](apps/api/src/services/authDomainSync/AuthDomainSyncService.ts), which gains `EncryptedFieldService` in its deps. It reaches the secret on two paths: `provisionAfterVerify` (triggered by `POST /api/auth-domains/:slug/verify`, well after the secret was written at create time) and `updateCognitoIdp` on patch. Both must decrypt from the row rather than re-reading storage. `AuthDomainSecretWriter.ts` in the same directory is deleted.
- Write path: [authDomainController.ts](apps/api/src/controllers/authDomainController.ts) create (186) and patch (332). Write-only, no preview needed — the edit dialog already shows `•••• (rotated)`.

### 7. Contract and clean up

**Order matters: narrowing the IAM before all three writers are gone breaks create, rotate, reveal, harvest, and Cognito IdP provisioning.** As implemented, steps 4–7 land in one change and one deploy — the writers are gone in the same commit as the narrowing, so "last step" means last within the change rather than a later release. That is only safe because nothing is being backfilled; see the step-zero note in Verification.

- Drop `password_secret_arn`, `bearer_token_secret_arn`, and the `provider_config` ARN key.
- Delete the orphaned Secrets Manager secrets under the three org-scoped prefixes.
- [docs/iam/api-task-role.policy.json](docs/iam/api-task-role.policy.json): remove the write statement (lines 31–44), and narrow the read statement to **`session-secret` and `cognito-app-client` — two paths, not three.** The task role does not read `db-credentials` at runtime: ECS injects `DB_PASSWORD` from it via the **execution** role, and `data-source.ts` reads `process.env`. `secretNameDbCredentials` exists in `SecretsLoader` but has no runtime caller. The execution role's `GetSecretValue` on `quiver/{env}/db-credentials` stays exactly as it is. Leave the SFTP relay and Aurora master-user secrets alone — different roles, out of scope.
- Delete `secretNameAuthDomainClientSecret`, `secretNameOrgEhrBearerToken`, and `secretNameOrgExternalCredential` from [SecretsLoader.ts](apps/api/src/services/secrets/SecretsLoader.ts) and their assertions in the test.
- `secretsManagerClient` drops out of several deps types: `ExternalCredentialsRouterDeps`, `MountCdrRoutesDeps`, `CdrHarvestServiceDeps`, `OrgEhrConnectionControllerDeps`. `MountAuthDomainRoutesDeps` keeps `secrets` for the session and Cognito app-client reads.
- `SECRETS_MANAGER_KMS_KEY_ARN` and [getSecretsManagerKmsKeyArn](apps/api/src/config/env.ts) become dead once external credentials stop calling `CreateSecret` — remove both, and the `.env.example` entry. Note that only external credentials ever passed `KmsKeyId`; the EHR and auth-domain writers never did, so those secrets sit under the AWS-managed key. It makes no difference to the backfill, which reads through `GetSecretValue` either way, but do not assume the central CMK covers all three when reasoning about who can read the leftovers.

### 8. Documentation sweep

Beyond the new ADR and policy doc, these already assert Secrets Manager storage:

- [docs/external-credentials.md](docs/external-credentials.md) — Storage table (15), deactivate behavior (19), CMK configuration (35–43), IAM (86–90)
- [docs/cdr-ingest-and-clinical-review-operations.md](docs/cdr-ingest-and-clinical-review-operations.md) — token storage (19), rotate/delete (127–130)
- [docs/clinical-data-repository-architecture.md](docs/clinical-data-repository-architecture.md) line 334
- [docs/identity-and-auth-architecture.md](docs/identity-and-auth-architecture.md) — §7 (181, 646, 666, 678), §10.2 (878), §10.3 (894), §10.4 (904)
- [docs/identity-and-auth-operations.md](docs/identity-and-auth-operations.md) — (437, 561–564, 642, 670)
- [docs/persona-capabilities.md](docs/persona-capabilities.md) lines 108, 277
- [docs/iwms-operations-and-portfolio-scoping.md](docs/iwms-operations-and-portfolio-scoping.md) line 38
- [docs/noah-es-api-integration.md](docs/noah-es-api-integration.md) lines 205, 215–216 — says per-tenant secrets live in Secrets Manager "never in the DB", which the new policy reverses for org-scoped values
- [apps/api/.env.example](apps/api/.env.example) lines 28–30
- Web copy in the three components named in workstreams 4–6

Ten of these are in the operator-docs manifest, so run `pnpm updocs` and let [manifest.test.ts](apps/api/src/operatorDocs/__tests__/manifest.test.ts) prove the copies match. Add a `todo.md` entry under `## Infrastructure`, and amend the staff/employment plan's `crypto-kms` todo to point here.

## Testing

R10.1 is the bar — each test must fail against today's code. Beyond the service tests in workstream 3:

- Per feature: create stores ciphertext and no ARN; reveal returns the original plaintext; rotate replaces it; a row's ciphertext fails to decrypt under another row's subject.
- Denial and negative cases (R10.5): reveal without the feature is denied; a corrupted ciphertext produces a 502 rather than an empty password; a decrypt failure never renders as blank.
- Validation: a bearer token over the new cap is rejected at the edge with a 400, not deep inside KMS.
- Audit: `EXTERNAL_CREDENTIAL_REVEALED` still fires and `details` carries no plaintext — the existing `AuditLogWriter` redaction test covers the key-name half.
- **Only if step zero found rows:** dual-read resolves a row that has an ARN and no ciphertext, and stops resolving after the contract migration; the backfill script gets a test with a fake Secrets Manager and a fake KMS. If the tables are empty, none of these tests exist, because none of that code exists.

## Sequencing

Land as five reviewable pieces rather than one diff: (1) workstreams 1–3, policy and service with no behavior change; (2) workstream 4; (3) workstream 5; (4) workstream 6; (5) workstream 7 plus the docs sweep.

Whether 2–4 are independently deployable depends on step zero. With rows present, the dual-read window makes each one safe to ship alone. With empty tables, each migration is atomic anyway — there is no old data to straddle — so they are independent for the simpler reason that nothing needs migrating.

Piece 5 cannot move earlier. It is the only step that removes permissions, and every writer it depends on must already be gone.

## Verification

Sign-off list, from the security review:

- [x] Step zero row counts recorded for test and prod (2026-08-22). Via Secrets Manager name listing (no plaintext): **test** has 1 external-credential + 1 ehr bearer + 1 auth-domain; **prod** has 0 external-credential + 1 ehr bearer + 1 auth-domain; local `quiver_dev` has 1 + 1 + 0. Neither branch this plan anticipated: the counts are non-zero, but the values are **abandoned rather than backfilled** — no production user depends on them and an operator can re-enter five credentials in less time than a one-shot role takes to review. So expand (`…073`), contract (`…074`), and the IAM narrowing ship together, with no backfill script, no dual-read, and no cutover window.
- [ ] Encrypt then decrypt with context proven from the API task role and from `QuiverLocalDev` against the test app-fields key. Prod key policy names only the prod API task role (no developer). Auditor condition: confirm no Identity Center policy in the audit account grants `kms:Decrypt` on `*` / this key (account-root `kms:*` on the key policy is the same pattern as the central CMK).
- [ ] A 512-character password round-trips into the chosen column type. A bearer token at the new schema max round-trips. A token over the max returns 400, not a KMS exception.
- [x] Wrong subject and wrong purpose both fail to decrypt (unit tests). Corrupt ciphertext is a 502, never blank.
- [x] List and get responses contain no ciphertext column and no leftover ARN, proven by test on the auth-domain DTO specifically.
- [x] `CognitoProvisioningService` no longer reads the auth-domain secret by constructed name.
- [x] Reveal still 403s without the feature, still audits, still carries no plaintext in `details`.
- [x] Org-scoped Secrets Manager paths are gone from the task role (read and write), and the reference policy documents only `session-secret` + `cognito-app-client`. Still to confirm on the deployed role: the execution role reads `db-credentials`, harvest and session boot work.
- [ ] `pnpm updocs` run and `manifest.test.ts` green.
- [x] The staff plan's `crypto-kms` todo points here.
- [x] Task-role / env wiring uses the **key ARN**, never an alias ARN (guard test in `appFieldsKmsKeyArn.test.ts`).
- [ ] Deployed to test and prod, the `…074` abandonment log captured from CloudWatch, every credential on it re-entered, and the orphan Secrets Manager entries deleted.

## Explicitly out of scope

Named so they do not get pulled in, and so nobody re-litigates them mid-implementation:

- Envelope encryption. Revisit only if a future field cannot fit under the KMS plaintext cap.
- Reveal rate limiting on `POST /api/external-credentials/:slug/reveal`. A real gap, already tracked in [docs/external-credentials.md](docs/external-credentials.md), and its own follow-up.
- Staff SSN encryption. It rides this service later; it is not on this branch. The key policy is written so that adding it needs no Terraform.
- Any change to `refreshTokenCipher`, to who can reveal or harvest or provision, or to who can apply `infra/security-audit`.
- Punching a no-`ViaService` statement into the central CMK, in any form.

Two open items worth resolving during implementation rather than before it: confirm the org-wide CloudTrail actually records `kms:Encrypt` and `kms:Decrypt` on the new keys, since encryption context is the join key that makes those events useful; and set both new `.max()` values from real credentials rather than from the 4 KB ceiling.
