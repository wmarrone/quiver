# External credentials (IWMS)

> Audience: operators and engineers working on IWMS vendor/portal logins.
>
> Related: [IWMS operations & portfolio scoping](iwms-operations-and-portfolio-scoping.md), [IAM API task role](iam/api-task-role.policy.json).

Quiver stores **human-managed** username/password pairs for vendor and facility portals. Staff update the password on the external site, then **rotate** the value stored in Quiver. Quiver does not change remote portals.

## Storage

| Layer                                | Contents                                                                                                                                        |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| MySQL `external_credential`          | Metadata: label, portal URL, username (display), password **preview**, `password_ciphertext`, `password_rotated_at`, host link, soft-deactivate |
| MySQL `external_credential_rotation` | Append-only **who / when / preview / note** after create and each rotate — **never** prior password values                                      |

The password is encrypted in the row's `password_ciphertext` column through `EncryptedFieldService` under purpose `external_credential.password` and subject = the credential slug. Only the password is encrypted: the username is not a secret and the row is its single source of truth, so a metadata patch that renames the username never reads or rewrites the password. See [Secrets and encryption](secrets-and-encryption.md).

On deactivate, `password_ciphertext` is set to `null`. There is no recovery window for that value — an encrypted column is not Secrets Manager. Rotation history rows are retained (they hold previews, never passwords).

### Password preview tiers

Stored on the credential row, each rotation-history row, and (as `preview`) in audit details:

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

## Hosts

Polymorphic `host_type` / `host_id` (same idea as operational documents), plus **vendor**:

`org` · `location` · `equipment` · `vendor_contract` · `ops_license` · `vendor`

## Directory registry

Operational → **Directory** → **External credentials** (`/operational/facilities/external-credentials`) lists every credential in the caller’s visible org scope — ops ∪ master-data for `vendor` rows, and the readable operations scope only for non-vendor rows (`org`, `location`, `equipment`, `vendor_contract`, `ops_license`) — with sortable columns (label, username, host, last rotation), and the same manage actions as host panels.

**Create** still happens on a host panel (vendor, location, equipment, contract, license, or practice profile) — same pattern as the Documents registry under Agreements.

## API

Feature gate: `operational.facilities.manage` **or** `operational.equipment.manage` (equipment hosts require the equipment feature for host-scoped writes; others facilities). Operators pass the same `FeatureAccessResolver` check through Platform-org `OrgFeatureGrant` rows rather than an `isOperator` bypass (`resolveEffectiveFeatures` does not consult `isOperator`).

| Method   | Path                                            | Notes                                                                              |
| -------- | ----------------------------------------------- | ---------------------------------------------------------------------------------- |
| `GET`    | `/api/external-credentials`                     | Org-wide registry (no host params). Optional `hostType`, `includeDeactivated=true` |
| `GET`    | `/api/external-credentials?hostType=&hostSlug=` | Host-scoped list (both params required together)                                   |
| `POST`   | `/api/external-credentials`                     | Create row (encrypted password) + initial rotation                                 |
| `PATCH`  | `/api/external-credentials/:slug`               | Metadata only                                                                      |
| `PUT`    | `/api/external-credentials/:slug/secret`        | Rotate; append rotation history                                                    |
| `GET`    | `/api/external-credentials/:slug/rotations`     | Rotation timeline                                                                  |
| `POST`   | `/api/external-credentials/:slug/reveal`        | Returns password once; `Cache-Control: no-store`                                   |
| `DELETE` | `/api/external-credentials/:slug`               | Soft-deactivate + erase password ciphertext                                        |

`hostSlug` without `hostType` is a 400.

**Vendor master-data access (down yes, up no):**

- **Writes (create, update, rotate, deactivate):** strictly owning-org only (`effectiveOrgId === owningOrgId`). A parent Network or support-service org cannot create, update, rotate, or deactivate a descendant practice's vendor credential, and a member practice cannot write to a parent's vendor credential.
- **Reveal:** goes down, never up. A caller may reveal a vendor credential when their effective org is the owning org (`self`), or when the owning org is in the caller's readable operations scope (`down` — descendant practices and support-service coverage networks at any non-stakeholder access level; sub-networks and stakeholder-only paths are excluded). A member practice looking upward at a parent Network's shared vendor credential can see its metadata (label, username, portal URL, rotation dates), receives a fully masked preview (`••••`) in list and rotation responses, and is refused with `403` before decrypt if it calls `/reveal`.
- **Switched-org and operator context:** reveal always runs the switched-org write check first, so a read-level caller who switched into the owning organization can list the credential and cannot reveal it (`403`). An operator acting in the owning org (or an org above it in the readable operations scope) may reveal; an operator switched into a child practice takes that practice's effective scope and cannot reveal the parent's vendor credential (`403`). An operator impersonating a member practice user cannot reveal the parent's vendor credential (`403`).

Org, location, equipment, contract, and license hosts use the readable operations scope for reads. Creating, updating, revealing, rotating, or removing a credential on one of those hosts uses the same operational write check as other IWMS writes, including when the caller has switched into the organization that owns the credential. A read-level portfolio path can list a credential in that scope and cannot reveal or change it. A stakeholder path is left out of the readable scope, so the credential is not listed. A caller acting in their home organization skips that switched-org check.

## Audit

| Action                              | When                                                                        |
| ----------------------------------- | --------------------------------------------------------------------------- |
| `EXTERNAL_CREDENTIAL_CREATED`       | Create                                                                      |
| `EXTERNAL_CREDENTIAL_UPDATED`       | Metadata patch                                                              |
| `EXTERNAL_CREDENTIAL_ROTATED`       | Secret rotate                                                               |
| `EXTERNAL_CREDENTIAL_REVEALED`      | Allowed reveal (fail-closed — aborts with `500` if audit cannot be written) |
| `EXTERNAL_CREDENTIAL_REVEAL_DENIED` | Vendor reveal-gate `403` refusal (fail-closed, written before decrypt)      |
| `EXTERNAL_CREDENTIAL_DEACTIVATED`   | Soft-delete                                                                 |

Both reveal audit actions fail closed (`requireAuditLog`): if the audit writer is unavailable or throws, the request returns `500` and never returns a password. Indexed `audit_log` columns (`effective_org_id`, `actor_org_id`, `actor_user_id`, `acting_as_user_id`) record the caller identity, and reveal `details` carry only IDs, slugs, keys, and enums (`slug`, `hostType`, `hostId`, `hostSlug` on allowed reveal, `owningOrgId`, and `direction: 'self' | 'down'` or `reason: 'owning_org'`). Never put raw passwords, previews, usernames, notes, or free-text labels in reveal audit `details` (keys containing `password` are also redacted by `AuditLogWriter`).

## IAM

The API task role needs `kms:Encrypt`, `kms:Decrypt`, and `kms:DescribeKey` on the per-environment app-fields key, with the encryption context (`env`, `purpose`, `subject`) required by the key policy. It needs **no** Secrets Manager permission for this feature. See [api-task-role.policy.json](iam/api-task-role.policy.json).

## Known gaps / follow-ups

- **Reveal is audited but not rate-limited.** There is no app-wide request throttle today; a per-user reveal limit is a tracked follow-up if abuse becomes a concern.
