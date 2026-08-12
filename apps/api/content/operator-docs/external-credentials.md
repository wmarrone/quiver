# External credentials (IWMS)

> Audience: operators and engineers working on IWMS vendor/portal logins.
>
> Related: [IWMS operations & portfolio scoping](iwms-operations-and-portfolio-scoping.md), [IAM API task role](iam/api-task-role.policy.json).

Quiver stores **human-managed** username/password pairs for vendor and facility portals. Staff update the password on the external site, then **rotate** the value stored in Quiver. Quiver does not change remote portals.

## Storage

| Layer | Contents |
| --- | --- |
| MySQL `external_credential` | Metadata: label, portal URL, username (display), password **preview**, secret ARN, `password_rotated_at`, host link, soft-deactivate |
| MySQL `external_credential_rotation` | Append-only **who / when / preview / note** after create and each rotate — **never** prior password values |
| AWS Secrets Manager | Current `{ "username", "password" }` JSON only, encrypted with the central CMK |

**Secret name:** `quiver/{env}/org/{orgSlug}/external-credential/{credentialSlug}`

On deactivate, the Secrets Manager secret is force-deleted (`password_secret_arn` set to `null`); rotation history rows are retained.

### Password preview tiers

Stored on the credential row, each rotation-history row, and (as `preview`) in audit details:

| Password length | Preview |
| --- | --- |
| &lt; 6 | Fully masked (`••••`) — reveals nothing including length |
| 6–8 | `…` + last 2 |
| 9–11 | first 2 + `…` + last 2 |
| 12–15 | first 3 + `…` + last 3 |
| ≥ 16 | first 4 + `…` + last 4 |

API create/rotate still require passwords ≥ 8 characters.

### CMK configuration

`CreateSecret` always passes the central CMK. The API requires:

```bash
SECRETS_MANAGER_KMS_KEY_ARN=arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b
```

Injected on the ECS task in prod/test (`ecs_service.tf`); set in `apps/api/.env` for local dev. Create fails closed if unset.

## Hosts

Polymorphic `host_type` / `host_id` (same idea as operational documents), plus **vendor**:

`org` · `location` · `equipment` · `vendor_contract` · `ops_license` · `vendor`

## Directory registry

Operational → **Directory** → **External credentials** (`/operational/facilities/external-credentials`) lists every credential in the caller’s visible org scope (ops ∪ master-data), with sortable columns (label, username, host, last rotation), and the same manage actions as host panels.

**Create** still happens on a host panel (vendor, location, equipment, contract, license, or practice profile) — same pattern as the Documents registry under Agreements.

## API

Feature gate: `operational.facilities.manage` **or** `operational.equipment.manage` (equipment hosts require the equipment feature for host-scoped writes; others facilities). Operators bypass.

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/external-credentials` | Org-wide registry (no host params). Optional `hostType`, `includeDeactivated=true` |
| `GET` | `/api/external-credentials?hostType=&hostSlug=` | Host-scoped list (both params required together) |
| `POST` | `/api/external-credentials` | Create secret + row + initial rotation |
| `PATCH` | `/api/external-credentials/:slug` | Metadata only |
| `PUT` | `/api/external-credentials/:slug/secret` | Rotate; append rotation history |
| `GET` | `/api/external-credentials/:slug/rotations` | Rotation timeline |
| `POST` | `/api/external-credentials/:slug/reveal` | Returns password once; `Cache-Control: no-store` |
| `DELETE` | `/api/external-credentials/:slug` | Soft-deactivate + delete SM secret |

`hostSlug` without `hostType` is a 400. Vendor master-data: practices may **read** credentials on practice-group (Network) vendors; only the **owning** org may create/rotate/deactivate them.

## Audit

| Action | When |
| --- | --- |
| `EXTERNAL_CREDENTIAL_CREATED` | Create |
| `EXTERNAL_CREDENTIAL_UPDATED` | Metadata patch |
| `EXTERNAL_CREDENTIAL_ROTATED` | Secret rotate |
| `EXTERNAL_CREDENTIAL_REVEALED` | Reveal |
| `EXTERNAL_CREDENTIAL_DEACTIVATED` | Soft-delete |

Never put raw passwords in audit `details`. Prefer `preview` for masked values (keys containing `password` are redacted by `AuditLogWriter`).

## IAM

API task role must allow Create/Put/Get/Describe/Delete/Tag on  
`arn:aws:secretsmanager:us-east-2:<account>:secret:quiver/<env>/org/*/external-credential/*`  
plus existing CMK decrypt/generate. See [api-task-role.policy.json](iam/api-task-role.policy.json). Apply the live role when deploying this feature.

## Known gaps / follow-ups

- **Reveal is audited but not rate-limited.** There is no app-wide request throttle today; a per-user reveal limit is a tracked follow-up if abuse becomes a concern.
