# External credentials (IWMS)

> Audience: operators and engineers working on IWMS vendor/portal logins.
>
> Related: [IWMS operations & portfolio scoping](iwms-operations-and-portfolio-scoping.md), [IAM API task role](iam/api-task-role.policy.json).

Quiver stores **human-managed** username/password pairs for vendor and facility portals. Staff update the password on the external site, then **rotate** the value stored in Quiver. Quiver does not change remote portals.

## Storage

| Layer                                | Contents                                                                                                                                                                                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| MySQL `external_credential`          | Metadata: label, `credential_type` (catalog code 1–7, nullable for legacy rows), optional `linked_vendor_contract_id` (`ON DELETE RESTRICT`), portal URL, username, password **preview**, `password_ciphertext`, `password_rotated_at`, host link, soft-deactivate |
| MySQL `external_credential_rotation` | Append-only **who / when / preview / note** after create and each rotate — **never** prior password values                                                                                                                                                         |

The password is encrypted in the row's `password_ciphertext` column through `EncryptedFieldService` under purpose `external_credential.password` and subject = the credential slug. Only the password is encrypted: the username is not a secret and the row is its single source of truth, so a metadata patch that renames the username never reads or rewrites the password. See [Secrets and encryption](secrets-and-encryption.md).

On deactivate, `password_ciphertext` is set to `null`. There is no recovery window for that value — an encrypted column is not Secrets Manager. Rotation history rows are retained (they hold previews, never passwords).

### Password preview tiers

Stored on the credential row and each rotation-history row (never persisted in plaintext in `audit_log` — `EXTERNAL_CREDENTIAL_CREATED` omits `preview`, and `AuditLogWriter` redacts any `preview` key to `[REDACTED]` including on `EXTERNAL_CREDENTIAL_ROTATED`):

| Password length | Preview                                                  |
| --------------- | -------------------------------------------------------- |
| &lt; 6          | Fully masked (`••••`) — reveals nothing including length |
| 6–8             | `…` + last 2                                             |
| 9–11            | first 2 + `…` + last 2                                   |
| 12–15           | first 3 + `…` + last 3                                   |
| ≥ 16            | first 4 + `…` + last 4                                   |

API create/rotate still require passwords ≥ 8 characters.

### CMK configuration

Encryption uses the per-environment app-fields key:

```bash
# Key ARN only — never an alias ARN (IAM Resource matching ignores aliases).
APP_FIELDS_KMS_KEY_ARN=arn:aws:kms:us-east-2:<account>:key/<app-fields-key>
```

Injected on the ECS task in prod/test; set in `apps/api/.env` for local dev (pointing at the **test** key ARN, never an alias and never prod). Create and rotate fail closed if unset, and a failed encrypt or decrypt returns `502` rather than storing or showing a blank password.

## Hosts, credential types, and optional contract links

Polymorphic `host_type` / `host_id` (same idea as operational documents), plus **vendor**:

`org` · `location` · `equipment` · `vendor_contract` · `ops_license` · `vendor`

### Credential types

Every new credential requires a `credentialType` key from the closed `@quiver/types` catalog (`CREDENTIAL_TYPES`, numeric codes never renumbered; future additions take the next code and sort before `other`):

`vendor_portal` (1) · `payer_portal` (2) · `government_tax_portal` (3) · `utility_account` (4) · `software_it_login` (5) · `bank_financing` (6) · `other` (7)

Legacy rows created before `credential_type` existed keep `NULL` and display blank until edited; patching can set a valid type and never resets a typed row back to `null`.

### Optional linked contract (practice and location hosts only)

A credential hosted on a **practice** (`hostType: 'org'`) or **location** (`hostType: 'location'`) may optionally link to one same-org vendor contract via `linkedContractSlug` (`linked_vendor_contract_id` FK `ON DELETE RESTRICT` to `vendor_contract.id`). Linking on any other host type (`vendor`, `equipment`, `vendor_contract`, `ops_license`) is rejected with `400`.

Link validation runs **after** the credential's own authz, host lookup, and write checks and **before** any KMS encryption or database write:

- The target contract is resolved via the existing contract read path (`includeDeactivated: true`). Any missing or unreadable contract returns the generic `404` (`Vendor contract not found`).
- A readable contract that is cross-org, network-scoped, deactivated, or does not cover the credential's host returns a fixed-title `403` (`Contract cannot be linked to this credential`, no `detail`). Only deactivated contracts are refused on status (`pending` and `expired` contracts remain linkable).
- **Coverage rules:** a practice credential (`org`) requires a same-org `practice`-scoped contract applying to all locations (empty `appliesToLocationIds`). A location credential (`location`) requires a same-org `location`-scoped contract for that location or a same-org `practice`-scoped contract covering that location (empty `appliesToLocationIds` or containing that location).

Responses expose `linkedContract` as a discriminated union computed in the shared response mapper (batched across list responses):

- `null` when no contract is linked.
- `{ visible: true, slug, active, needsRelink }` when the caller can read the linked contract (same org/feature/unit read rules as `GET /api/vendor-contracts/:slug`). `active` is `false` when the contract was later deactivated; `needsRelink` is `true` when the contract was later narrowed so it no longer covers the credential's host.
- `{ visible: false }` (with no `slug`, `active`, or `needsRelink` fields) when a link exists on the row but the caller cannot read that contract (for example, a unit-scoped caller who can read a location credential linked to a practice contract later narrowed to another unit).

## Directory registry and contract panel

Operational → **Directory** → **External credentials** (`/operational/facilities/external-credentials`) lists every credential in the caller’s visible org scope (ops ∪ master-data), with sortable columns (label, credential type, linked contract, username, host, last rotation), a **Credential type** filter, and a **+ Add credential** flow that defaults to **Practice or location** (with an optional **Linked contract** picker filtered to eligible covering contracts for the chosen practice or location) and offers an **Other record** toggle for vendor, equipment, contract, and license hosts.

When `linkedContract` is `{ visible: false }`, the UI renders `"Linked contract (not visible to you)"` and never displays raw contract slugs or contract metadata.

On a contract detail panel, **External credentials** shows both credentials hosted directly on the contract (`Hosted on contract`) and credentials linked from a practice or location (`Linked from <host>`), loaded separately via `GET /api/external-credentials?linkedContractSlug=<slug>`. `GET /api/vendor-contracts` and `GET /api/vendor-contracts/:slug` never carry credential rows or fields.

## API

Feature gate: `operational.facilities.manage` **or** `operational.equipment.manage` (equipment hosts require the equipment feature for host-scoped writes; others facilities). Operators pass the same `FeatureAccessResolver` check through Platform-org `OrgFeatureGrant` rows rather than an `isOperator` bypass (`resolveEffectiveFeatures` does not consult `isOperator`).

`/api/external-credentials` stays on `ASSISTANT_NEVER_AGENT_ROUTES` for every method (human-only; never accessible to assistant bearer tokens).

| Method   | Path                                            | Notes                                                                                                                                                  |
| -------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET`    | `/api/external-credentials`                     | Org-wide registry (no host params). Optional `hostType`, `credentialType`, `includeDeactivated=true`                                                   |
| `GET`    | `/api/external-credentials?hostType=&hostSlug=` | Host-scoped list (both params required together)                                                                                                       |
| `GET`    | `/api/external-credentials?linkedContractSlug=` | Credentials linked to a readable active contract (mutually exclusive with `hostType`/`hostSlug`); optional `credentialType`, `includeDeactivated=true` |
| `POST`   | `/api/external-credentials`                     | Create row (encrypted password, required `credentialType`, optional `linkedContractSlug` on `org`/`location`) + initial rotation                       |
| `PATCH`  | `/api/external-credentials/:slug`               | Metadata update including `credentialType` (non-null) and `linkedContractSlug` (`string` or `null` to unlink)                                          |
| `PUT`    | `/api/external-credentials/:slug/secret`        | Rotate; append rotation history                                                                                                                        |
| `GET`    | `/api/external-credentials/:slug/rotations`     | Rotation timeline                                                                                                                                      |
| `POST`   | `/api/external-credentials/:slug/reveal`        | Returns password once; `Cache-Control: no-store`                                                                                                       |
| `DELETE` | `/api/external-credentials/:slug`               | Soft-deactivate + erase password ciphertext                                                                                                            |

`hostSlug` without `hostType` is a `400`; combining `linkedContractSlug` with `hostType` or `hostSlug` is a `400`. Unknown query keys on `GET /api/external-credentials` remain ignored for backward compatibility.

**Vendor master-data access (down yes, up no):**

- **Writes (create, update, rotate, deactivate):** strictly owning-org only (`effectiveOrgId === owningOrgId`). A parent Network or support-service org cannot create, update, rotate, or deactivate a descendant practice's vendor credential, and a member practice cannot write to a parent's vendor credential.
- **Reveal:** goes down, never up. A caller may reveal a vendor credential when their effective org is the owning org (`self`), or when the owning org is in the caller's readable operations scope (`down` — descendant practices and support-service coverage networks at any non-stakeholder access level; sub-networks and stakeholder-only paths are excluded). A member practice looking upward at a parent Network's shared vendor credential can see its metadata (label, username, portal URL, rotation dates), receives a fully masked preview (`••••`) in list and rotation responses, and is refused with `403` before decrypt if it calls `/reveal`.
- **Switched-org and operator context:** reveal always runs the switched-org write check first, so a read-level caller who switched into the owning organization can list the credential and cannot reveal it (`403`). An operator acting in the owning org (or an org above it in the readable operations scope) may reveal; an operator switched into a child practice takes that practice's effective scope and cannot reveal the parent's vendor credential (`403`). An operator impersonating a member practice user cannot reveal the parent's vendor credential (`403`).

Org, location, equipment, contract, and license hosts use the readable operations scope for reads. Creating, updating, revealing, rotating, or removing a credential on one of those hosts uses the same operational write check as other IWMS writes, including when the caller has switched into the organization that owns the credential. A read-level portfolio path can list a credential in that scope and cannot reveal or change it. A stakeholder path is left out of the readable scope, so the credential is not listed. A caller acting in their home organization skips that switched-org check. The `?linkedContractSlug=` list branch uses the same row-level access evaluator and response mapper as the host and org-wide branches, so `canReveal`, `canWrite`, and preview masking stay identical across all views.

## Audit

| Action                              | When                                                                                             |
| ----------------------------------- | ------------------------------------------------------------------------------------------------ |
| `EXTERNAL_CREDENTIAL_CREATED`       | Create (logs `credentialType` and optional `linkedContractSlug`; omits `preview`)                |
| `EXTERNAL_CREDENTIAL_UPDATED`       | Metadata patch (logs `credentialTypeChange` and `linkedContractChange` diffs as keys/slugs only) |
| `EXTERNAL_CREDENTIAL_ROTATED`       | Secret rotate (`preview` redacted by `AuditLogWriter`)                                           |
| `EXTERNAL_CREDENTIAL_REVEALED`      | Allowed reveal (fail-closed — aborts with `500` if audit cannot be written)                      |
| `EXTERNAL_CREDENTIAL_REVEAL_DENIED` | Vendor reveal-gate `403` refusal (fail-closed, written before decrypt)                           |
| `EXTERNAL_CREDENTIAL_DEACTIVATED`   | Soft-delete                                                                                      |

Both reveal audit actions fail closed (`requireAuditLog`): if the audit writer is unavailable or throws, the request returns `500` and never returns a password. Indexed `audit_log` columns (`effective_org_id`, `actor_org_id`, `actor_user_id`, `acting_as_user_id`) record the caller identity, and reveal `details` carry only IDs, slugs, keys, and enums (`slug`, `hostType`, `hostId`, `hostSlug` on allowed reveal, `owningOrgId`, and `direction: 'self' | 'down'` or `reason: 'owning_org'`). Never put raw passwords, previews, usernames, notes, or free-text labels in reveal audit `details` (keys containing `password` or equal to `preview` are redacted by `AuditLogWriter`).

## IAM

The API task role needs `kms:Encrypt`, `kms:Decrypt`, and `kms:DescribeKey` on the per-environment app-fields key, with the encryption context (`env`, `purpose`, `subject`) required by the key policy. It needs **no** Secrets Manager permission for this feature. See [api-task-role.policy.json](iam/api-task-role.policy.json).

## Known gaps / follow-ups

- **Reveal is audited but not rate-limited.** There is no app-wide request throttle today; a per-user reveal limit is a tracked follow-up if abuse becomes a concern.
