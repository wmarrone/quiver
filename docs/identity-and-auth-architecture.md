# Identity & Authentication — Architectural Reference

> Last reviewed against code: 2026-10-07
>
> Audience: engineers, architects, and security reviewers who need a faithful description of the implemented system.
>
> Related: [Identity & Authentication — Operations & Admin Guide](identity-and-auth-operations.md), [Features, roles & shells (support)](features-roles-and-shells.md), [Organization multi-capacity, collections, and lifecycle](org-multi-capacity-and-lifecycle.md) (design extensions), [IWMS operations & portfolio scoping](iwms-operations-and-portfolio-scoping.md), [../README.md](../README.md), [../AWS_ARCHITECTURE.md](../AWS_ARCHITECTURE.md).

This document describes the identity and authentication subsystem **as it exists in the repository**. Everything below points at concrete files; if the code disagrees with the prose, the code wins.

---

## Table of contents

1. [Overview & system context](#1-overview--system-context)
2. [Identity data model](#2-identity-data-model)
3. [Type & enum vocabulary](#3-type--enum-vocabulary)
4. [Request lifecycle & principal model](#4-request-lifecycle--principal-model)
5. [Authentication flow](#5-authentication-flow)
6. [Authorization](#6-authorization)
7. [Auth-domain lifecycle](#7-auth-domain-lifecycle)
8. [Audit & HIPAA logging](#8-audit--hipaa-logging)
9. [API surface map](#9-api-surface-map)
10. [Configuration & runtime](#10-configuration--runtime)
11. [Operational error model](#11-operational-error-model)
12. [Known limitations](#12-known-limitations)

---

## 1. Overview & system context

The identity subsystem provides:

- A multi-tenant **organization graph** (orgs, relationships) where customers and the operator coexist as first-class rows.
- **Customer-branded single sign-on** via AWS Cognito Managed Login, with one email-domain → identity-provider mapping per customer (an "auth domain").
- A two-tier **administrative model** (platform admins; org admins) plus an explicit **cross-organization access** model with no hop cap.
- **HIPAA-grade audit logging** for every authenticated action, with redaction and append-only writes.

```mermaid
flowchart LR
    Browser["End user browser"]
    SPA["Web SPA<br/>apps/web"]
    API["Express API<br/>apps/api"]
    DB[("MySQL / Aurora MySQL")]
    Cognito["AWS Cognito<br/>User Pool + IdPs"]
    Secrets["AWS Secrets Manager"]
    DNS["Customer DNS<br/>TXT records"]

    Browser --> SPA
    SPA -->|Cookie session| API
    Browser -->|Managed Login OAuth2| Cognito
    Cognito -->|"GET /auth/callback?code"| API
    API --> DB
    API --> Cognito
    API --> Secrets
    API --> DNS
```

The web SPA holds no tokens. All authentication state lives server-side in a session row keyed by an HttpOnly cookie. AWS Cognito is the only identity provider the API talks to directly; per-customer providers (Google Workspace, Entra, generic OIDC, generic SAML) are configured **inside** the Cognito user pool and are reached via the `identity_provider=` parameter on the Managed Login authorize URL.

The data store is MySQL-compatible (Aurora MySQL in production). All persistent state — users, orgs, relationships, sessions, audit log — is in a single database accessed via TypeORM.

**Source of truth:** [apps/api/src/app.ts](../apps/api/src/app.ts), [apps/api/src/config/env.ts](../apps/api/src/config/env.ts).

---

## 2. Identity data model

Eight tables form the identity backbone. All entities use TypeORM and live under [apps/api/src/entities/](../apps/api/src/entities/).

```mermaid
erDiagram
    org ||--o{ user : "has"
    org ||--o{ location : "has"
    org ||--o{ auth_domain : "has"
    org ||--o{ org_relationship : "source"
    org ||--o{ org_relationship : "target"
    user ||--o{ user_location : "assigned"
    location ||--o{ user_location : "assigned"
    org ||--o{ audit_log : "actor_org / effective_org"
    user ||--o{ audit_log : "actor_user"
```

### 2.1 `org` — organizations

The root tenancy unit. Every user, location, and auth domain belongs to exactly one org.

| Column                      | Type                | Notes                                                   |
| --------------------------- | ------------------- | ------------------------------------------------------- |
| `id`                        | int PK              |                                                         |
| `slug`                      | varchar(24), unique | URL-stable identifier; auto-generated if not supplied   |
| `name`                      | varchar(255)        | Display name                                            |
| `type`                      | tinyint unsigned    | Code from `ORG_TYPES` (see §3)                          |
| `is_hipaa_ce`               | bool                | True when this org is a HIPAA Covered Entity            |
| `deactivated_at`            | datetime            | Soft-delete marker; non-null hides from default queries |
| `created_at` / `updated_at` | datetime            | TypeORM-managed                                         |

**Source:** [apps/api/src/entities/Org.ts](../apps/api/src/entities/Org.ts).

### 2.2 `user` — humans

Represents an authenticated identity. The local row is **provisioned by an admin before first login, or auto-created on first SSO login** when the matching `auth_domain` has `allow_jit_provisioning` enabled (see §5.2 and §7 for details). `cognito_native` auth domains do not support JIT — users must be invited by an admin.

| Column                    | Type                          | Notes                                                                                                                          |
| ------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `id`                      | int PK                        |                                                                                                                                |
| `slug`                    | varchar(24), unique           |                                                                                                                                |
| `email`                   | varchar(255), unique          | Used for Cognito linking and auth-domain routing                                                                               |
| `first_name`, `last_name` | varchar(100)                  | Initial values are placeholders (`"Pending"`, `"User"`); replaced on first login from OIDC `given_name` / `family_name` claims |
| `org_id`                  | int FK → `org`                | **Default org** (`default_org_id`) — home org when no `session.activeOrgId`; kept in sync with the default-org membership row  |
| `is_admin`                | bool                          | Denormalized admin flag for the **default org** membership; combined with org type for platform admin                          |
| `is_provider`             | bool                          | Denormalized provider flag for the **default org** membership (practice orgs and practice-group Networks)                      |
| `cognito_sub`             | varchar(255), unique nullable | Bound on first successful login; immutable thereafter                                                                          |
| `last_login_at`           | datetime nullable             | Updated on `/auth/callback` and `/auth/token/refresh`                                                                          |
| `deactivated_at`          | datetime nullable             | Soft-delete                                                                                                                    |

**Source:** [apps/api/src/entities/User.ts](../apps/api/src/entities/User.ts).

### 2.2.1 `user_org_membership` — multi-org users

Users may belong to more than one org. Each row is one membership; role flags are **per org**.

| Column              | Type               | Notes                                                          |
| ------------------- | ------------------ | -------------------------------------------------------------- |
| `user_id`           | int PK (composite) | FK → `user` CASCADE                                            |
| `org_id`            | int PK (composite) | FK → `org` RESTRICT                                            |
| `is_admin`          | bool               | Org admin in this membership                                   |
| `is_provider`       | bool               | Clinical provider in this membership                           |
| `nonclinical_scope` | tinyint            | `none` (0, default) / `practice` (1) / `units` (2) — see below |
| `deactivated_at`    | datetime nullable  | Soft-remove membership without deleting user                   |

Existing users were backfilled with one row mirroring `user.org_id` / `is_admin` / `is_provider`. JIT and admin invite still create the user row plus a membership in the target org. New memberships stay `nonclinical_scope = none` until an admin grants practice-wide or selected units.

When scope is `units`, rows in `user_operating_unit_grant` `(user_id, org_id, operating_unit_id)` name the units. The grant hangs off the **hat**, not the user row — the same person can be Riverton-only in practice A and practice-wide in practice B. `user_location` remains “where they work” (scheduling / future staff roster) and is **not** an access boundary.

On **regular Network** hats (`org.type = 1, is_practice_group = false`), per-person business feature assignments live in `user_feature_assignment` (with a generated `active_slot` column enforcing at most one active row per `(user_id, org_id, feature_key)`, `all_practices`, `reason_code`, free-text `note`, and grant/revoke actor and channel metadata) plus `user_feature_assignment_practice` `(assignment_id, practice_org_id)` when `all_practices = false`. Soft-revoked rows (`revoked_at IS NOT NULL`) remain for history.

**Source:** [apps/api/src/entities/UserOrgMembership.ts](../apps/api/src/entities/UserOrgMembership.ts), [apps/api/src/entities/UserOperatingUnitGrant.ts](../apps/api/src/entities/UserOperatingUnitGrant.ts), [apps/api/src/entities/UserFeatureAssignment.ts](../apps/api/src/entities/UserFeatureAssignment.ts), [apps/api/src/entities/UserFeatureAssignmentPractice.ts](../apps/api/src/entities/UserFeatureAssignmentPractice.ts).

### 2.3 `location` and `user_location`

Locations are operational sites (clinics, virtual hubs) owned by an org. Users are assigned to zero or more locations through the `user_location` join table. That join is **staff assignment**, not the non-clinical access grant (see §2.2.1).

`location` columns include type (`physical` | `virtual`), full address parts, country (default `US`), phone, and `deactivated_at`. The join table `user_location` cascades on user/location delete.

**Sources:** [apps/api/src/entities/Location.ts](../apps/api/src/entities/Location.ts), [apps/api/src/entities/UserLocation.ts](../apps/api/src/entities/UserLocation.ts).

### 2.4 `org_relationship` — the org graph

Directed edges between orgs. At most one **active** row exists for each `(source_org_id, target_org_id, context)`. Deactivated rows may repeat that triple.

| Column                            | Notes                                                          |
| --------------------------------- | -------------------------------------------------------------- |
| `source_org_id` / `target_org_id` | int FK → `org`                                                 |
| `context`                         | tinyint code from `RELATIONSHIP_CONTEXTS` (see §3)             |
| `is_hipaa_ba`                     | bool — when true, edge carries restricted (PHI-bearing) access |
| `metadata`                        | json nullable                                                  |
| `deactivated_at`                  | datetime nullable                                              |

**Soft delete.** `DELETE /api/org-relationships/:slug` sets `deactivated_at` for every context (portfolio, holding, support service, and stakeholder). The row stays, so the same pair can be created again while history is kept. The `RELATIONSHIP_DELETED` audit row still stores a snapshot of the edge in `details`. See [apps/api/src/controllers/orgRelationshipController.ts](../apps/api/src/controllers/orgRelationshipController.ts) (`remove`).

**Source:** [apps/api/src/entities/OrgRelationship.ts](../apps/api/src/entities/OrgRelationship.ts).

### 2.5 `auth_domain`

One row per email-domain → identity-provider binding. Each row owns the lifecycle (verification, sync to Cognito, drift detection) for one customer's SSO link.

| Column                   | Notes                                                                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `org_id`                 | Owning org                                                                                                                                                          |
| `domain`                 | varchar(255) unique — the email domain customers use (e.g. `acme.com`)                                                                                              |
| `provider_type`          | varchar(30) — `cognito_native` \| `oidc_generic` \| `google_workspace` \| `microsoft_entra` \| `saml_generic`                                                       |
| `cognito_idp_name`       | varchar(255) nullable — the `ProviderName` once provisioned in Cognito                                                                                              |
| `provider_config`        | json — provider-specific settings (issuer, scopes, secret-ARN reference, SAML metadata URL/XML)                                                                     |
| `verification_token`     | varchar(128) nullable — `quiver-verify=<base32>` value the customer must place in DNS                                                                               |
| `verified_at`            | datetime nullable                                                                                                                                                   |
| `sync_status`            | varchar(32) — see `AUTH_DOMAIN_SYNC_STATUSES` in §3                                                                                                                 |
| `allow_jit_provisioning` | bool (default `false`) — master switch: when `true`, JIT may run for this domain (subject to membership rows below). Always `false` for `cognito_native` providers. |
| `deactivated_at`         | datetime nullable                                                                                                                                                   |

`org_id` is the **owning org** (Cognito + DNS lifecycle, shown first in admin UI). Additional orgs that may invite users or receive JIT sign-ins are linked via `auth_domain_org_membership` (§2.5.1).

OIDC `client_secret` values are **never** stored in `provider_config`. They are encrypted into the row's own `oidc_client_secret_ciphertext` column (purpose `auth_domain.oidc_client_secret`, subject = the domain slug). A dedicated column rather than a `provider_config` key, because `provider_config` is an allow-by-default bag of operator-supplied values that is serialized into API responses. See §7.4 and [Secrets and encryption](secrets-and-encryption.md).

**Source:** [apps/api/src/entities/AuthDomain.ts](../apps/api/src/entities/AuthDomain.ts).

### 2.5.1 `auth_domain_org_membership`

Join table: which organizations may use an auth domain for invites and JIT. One Cognito IdP per domain; multiple org tenants share the DNS binding.

| Column               | Notes                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------- |
| `auth_domain_id`     | FK → `auth_domain` (composite PK)                                                                 |
| `org_id`             | FK → `org` (composite PK)                                                                         |
| `is_owner`           | `true` for the row seeded from `auth_domain.org_id` — cannot be removed                           |
| `jit_enabled`        | This org may receive JIT-provisioned users for the domain                                         |
| `is_primary_for_jit` | When JIT runs, new users land in this org; at most one `true` per `auth_domain_id` (app-enforced) |

**Source:** [apps/api/src/entities/AuthDomainOrgMembership.ts](../apps/api/src/entities/AuthDomainOrgMembership.ts).

### 2.6 `audit_log`

Append-only row per audited event. Schema is rich enough to satisfy HIPAA's "who, what, when, from where" requirement without joining other tables.

| Column                                         | Notes                                                                                                      |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `id`                                           | bigint PK                                                                                                  |
| `actor_user_id`                                | int nullable — null for pre-login events; when impersonating, always the **signed-in** operator’s user id  |
| `actor_org_id`                                 | int — for pre-login events, system audit org from `AUTH_SYSTEM_AUDIT_ORG_ID` env                           |
| `acting_as_user_id`                            | int nullable — when set, the operator is acting **on behalf of** this user (see §4.3)                      |
| `effective_org_id`                             | int nullable — when an admin operated under `X-Org-Context`, this is the target org                        |
| `action`                                       | varchar(50) — see §8.4 for the canonical list                                                              |
| `resource_type` / `resource_id`                | what was acted on                                                                                          |
| `details`                                      | json — application-specific payload, **redacted** of password/token/secret keys, with `requestId` injected |
| `user_agent`, `request_path`, `request_method` | request fingerprint                                                                                        |
| `ip_address`                                   | varchar(45) — IPv6-capable; derived from `X-Forwarded-For` (first hop) or `req.ip`                         |
| `created_at`                                   | datetime                                                                                                   |

Indexes exist on `(actor_user_id, created_at)`, `(resource_type, resource_id, created_at)`, `(actor_org_id, created_at)`, `(effective_org_id, created_at)`, and `(acting_as_user_id, created_at)` for common read patterns.

**Source:** [apps/api/src/entities/AuditLog.ts](../apps/api/src/entities/AuditLog.ts).

### 2.7 `express_session`

Backing store for `express-session`. Keyed by `sid`, value is the serialized session blob in `data`, expires at `expires_at`.

**Source:** [apps/api/src/entities/ExpressSession.ts](../apps/api/src/entities/ExpressSession.ts).

### 2.8 Soft-delete vs hard-delete summary

No active `org_relationship` may have a deactivated source or target, and no reader may grant access by walking through a deactivated org. `DELETE /api/orgs/:slug` soft-deletes every active edge that touches the org, in the same transaction as the org and the group-membership prune. `edgesDeactivated` is the count field on both `ORG_DEACTIVATED` and `ORG_RELATIONSHIP_EDGE_BACKFILL`. Its keys are context codes as decimal strings. Codes `0`, `2`, `6`, and `7` are always present. Any other code is present only when its count is greater than zero. No edge payload. `ORG_DEACTIVATED` also includes `clinicalSupportServicesWithoutBa`, the number of still-active clinical support services left with no BA edge. The backfill row's `orgsTouched` counts only deactivated orgs, and its `systemActor` is `1745645100133-SoftDeleteEdgesOfDeactivatedOrgs`. Reactivating an org does not restore its relationship edges; an operator creates the edge again, and until then the org has no IWMS scope and no cross-org access through those edges. That is the product rule.

| Entity                                    | Delete model                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Org`, `User`, `Location`, `AuthDomain`   | Soft (`deactivated_at`) — recoverable, hidden from default queries                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `OrgRelationship`                         | Soft (`deactivated_at`) for every context. The `RELATIONSHIP_DELETED` audit row still holds a snapshot. Org deactivation soft-deletes every incident edge. Reactivation does not restore those edges.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `UserLocation`                            | Hard (cascades when user/location is hard-deleted; otherwise replaced wholesale on user PATCH)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `AuditLog`                                | Append-only — no delete API                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `ExpressSession`                          | Pruned by `express-session` TTL                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Billing CDR facts and billing captures    | **Named exception (ADR-0009).** Pre-launch only, one org at a time, and that purge has been run for the practices that had billing content — do not run it again. `cdr-billing-reprocess` hard-deletes `cdr_payment`, `cdr_adjustment`, `cdr_line_item`, `cdr_invoice`, and `cdr_source_capture` rows for `invoice_feed`, `line_item_feed`, `payment_feed`, `refund_feed`, `adjustment_feed`, `hearing_aid_feed`, harvest `line_item`, and break-glass `invoice` / `payment`. Device rows stay (`invoice_id` / `line_item_id` null via `ON DELETE SET NULL`). Not patients, visits, devices, measures, or any IWMS table. |
| `noah_es_write_echo`                      | **Named exception.** Expired echo rows are hard-deleted by the NOAH ES catch-up. They are a short-lived suppression key, not an org-graph or audit row. Captures, projections, and `noah_es_event` rows are not deleted.                                                                                                                                                                                                                                                                                                                                                                                                  |
| `assistant_oauth_grant`                   | Soft-revoked (`status = revoked`). The row stays so a later Disconnect can retry a failed Cognito revoke.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `assistant_oauth_transaction`             | **Named exception.** Pending authorization rows are hard-deleted by expiry cleanup once the Cognito refresh is revoked or was never stored. They are a short-lived consent record, not an org-graph or audit row.                                                                                                                                                                                                                                                                                                                                                                                                         |
| Marketing guest history and code attempts | **Named exception (QVR-155).** The daily marketing-grant-purge job hard-deletes per-run history rows, download history rows, and `marketing_guest_otp_attempt` only when the earlier of expiry and revoke is more than 90 days (90 × 24 hours) ago. It keeps the download grant. It does not delete list items, runs, delivery rows, or `audit_log`, and it writes no audit row.                                                                                                                                                                                                                                          |

---

## 3. Type & enum vocabulary

All cross-cutting enums live in `@quiver/types` ([packages/types/src/](../packages/types/src/)) so the API, the SPA, and shared form schemas use identical codes.

### 3.1 `ORG_TYPES`

| Code | Key               | Name               | Description                                                                |
| ---- | ----------------- | ------------------ | -------------------------------------------------------------------------- |
| 0    | `platform`        | Platform           | The Quiver operator org (platform administrators)                          |
| 1    | `network`         | Network            | A network of orgs operating under shared governance or branding            |
| 2    | `aud_practice`    | Audiology Practice | An audiology practice                                                      |
| 3    | `ent_practice`    | ENT Practice       | An ENT practice                                                            |
| 5    | `support_service` | Support Service    | A support services organization                                            |
| 7    | `investor`        | Investor           | Stakeholder / investor org (typical source of `stakeholder` relationships) |

Codes `4` (`buying_group`) and `6` (`franchisor`) are **retired** (must not be reused).

The platform org type is special: members with `is_admin = true` in a platform-typed org are **platform admins** with implicit access to every other org (see §6.3). All other types are domain-specific for tenancy and UX; **relationship pairing** (`validatePairing` in §3.2) does depend on org type (e.g. only `investor` may source `stakeholder` edges).

#### Conceptual taxonomy (product)

For onboarding and policy discussions, org types are grouped into **Platform** (operator), **Practice** (Audiology / ENT — HIPAA covered entities and clinical foundation), **Network** (administrative grouping of practices), **Financial structure** (Investor), and **Operations partner** (Support Service). **Support service** may target a network or a practice. A **Practice (org)** is modeled **one-to-one** with an **EHR practice instance** by convention; optional **`ehr_system`** and **`ehr_practice_id`** columns on [`org`](../apps/api/src/entities/Org.ts) record the vendor binding when configured (see [identity-and-auth-operations.md §2.2](./identity-and-auth-operations.md)).

The table above and [`orgTypes.ts`](../packages/types/src/orgTypes.ts) remain the **authoritative enum**; the bullets here are **product vocabulary** for documentation and UX. Diagrams and BA-facing narrative live in [identity-and-auth-operations.md §2](identity-and-auth-operations.md#2-the-network-of-organizations).

**Source:** [packages/types/src/orgTypes.ts](../packages/types/src/orgTypes.ts), [apps/api/src/services/authz/operatorAccess.ts](../apps/api/src/services/authz/operatorAccess.ts).

### 3.2 `RELATIONSHIP_CONTEXTS`

| Code | Key               | Hierarchical | Description                                                                                                                                             |
| ---- | ----------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `portfolio`       | yes          | Equity / legal control: a parent network holds a practice in its portfolio                                                                              |
| 2    | `support_service` | yes          | Delegated back-office (RCM, IT, billing); support_service org → practice/network                                                                        |
| 6    | `stakeholder`     | yes          | Investor / portfolio visibility; read-only; blocks PHI when on the access path                                                                          |
| 7    | `holding`         | yes          | Parent-network governance: `network` → `network` only. Enables regional tiers and multi-EHR wrapper networks. Cycles rejected at write time (see §6.4). |

Codes `1` (`franchise`) and `3` (`buying_group`) are **retired**. Codes `4` (`vendor`) and `5` (`partner`) are **reserved** (not used). Do not insert rows with those context codes.

`HIERARCHICAL_CONTEXTS` is the precomputed set of codes where `isHierarchical` is true (today, all defined contexts). Cross-org access traversal (§6.4) walks hierarchical edges with no hop cap. The operator containment walk uses the same uncapped portfolio and holding edges and stops when an organization has already been visited.

**Allowed org-type pairings** for `POST /api/org-relationships` are enforced in [packages/types/src/relationshipTypeRules.ts](../packages/types/src/relationshipTypeRules.ts) (`validatePairing`) so the graph matches real-world roles (e.g. only a `network` org may be the source of a `portfolio` edge to a practice; **support_service** edges may target a network or a practice).

**Source:** [packages/types/src/relationshipContexts.ts](../packages/types/src/relationshipContexts.ts).

### 3.3 `LOCATION_TYPES`

`['physical', 'virtual']`. **Source:** [packages/types/src/locationType.ts](../packages/types/src/locationType.ts).

### 3.4 `AUTH_DOMAIN_PROVIDER_TYPES`

`['cognito_native', 'oidc_generic', 'google_workspace', 'microsoft_entra', 'saml_generic']`.

- `cognito_native` — username/password users created directly in the Cognito user pool. No provider provisioning is performed; the row goes straight from creation to active once verified.
- `oidc_generic`, `google_workspace`, `microsoft_entra` — OIDC providers; require `client_id`, `client_secret`, and (for generic / Entra) an `oidc_issuer`.
- `saml_generic` — SAML 2.0 provider; requires either `metadata_url` or `metadata_xml`.

**Source:** [packages/types/src/schemas/authDomains.ts](../packages/types/src/schemas/authDomains.ts).

### 3.5 `AUTH_DOMAIN_SYNC_STATUSES`

`['unverified', 'verifying', 'verified', 'provisioning', 'active', 'deprovisioning', 'inactive']`. Lifecycle described in §7.

---

## 4. Request lifecycle & principal model

Every authenticated request passes through a fixed middleware stack defined in [apps/api/src/app.ts](../apps/api/src/app.ts).

```mermaid
sequenceDiagram
    autonumber
    participant Cookie
    participant Session as express-session
    participant Passport
    participant Principal as principal MW
    participant Imp as impersonation MW
    participant OrgCtx as orgContext MW
    participant Audit as auditContext MW
    participant Ctrl as Controller

    Cookie->>Session: SID lookup in express_session
    Session->>Passport: Restore user.id
    Passport->>Principal: req.user = User row
    Principal->>Principal: Reload User; resolve home org from session.activeOrgId or default_org_id
    Principal->>Imp: req.principal = Principal
    Imp->>Imp: If session.actingAsUserId, rebuild effective user/org/roles
    Imp->>OrgCtx: principal.userId = effective user
    OrgCtx->>OrgCtx: Read X-Org-Context, resolve cross-org
    OrgCtx->>Ctrl: req.principal.effective* set
    Audit->>Ctrl: req.audit = AuditLogWriter
    Ctrl-->>Audit: write audit rows
```

### 4.1 The `Principal` object

```typescript
type Principal = {
  /** Effective user id (target user when impersonating). */
  userId: number
  /** Effective user's home org id. */
  orgId: number
  orgSlug: string
  isAdmin: boolean
  /** Clinical provider flag for the effective user (practice orgs and practice-group Networks). */
  isProvider: boolean
  /** Role keys for the effective user in effective org type + practice-group context. */
  roleKeys: string[] // `RoleKey` union from @quiver/types
  orgType: number
  effectiveOrgId: number
  effectiveOrgSlug: string
  effectiveOrgType: number
  isCrossOrg: boolean
  canAccessPhi: boolean

  /** Signed-in Passport user (actor); not swapped by impersonation. */
  homeUserId: number
  homeOrgId: number
  homeOrgSlug: string
  homeOrgType: number
  homeIsAdmin: boolean
  homeIsProvider: boolean
  homeRoleKeys: readonly string[]
  /** Target user id when impersonating; otherwise null. */
  actingAsUserId: number | null
  /**
   * Non-clinical row filter for IWMS / user admin / planner actuals / reporting hours.
   * `unrestricted` | `none` | `{ kind: 'units', operatingUnitIds, locationIds, … }`.
   * Loaded in principal middleware, reloaded on impersonation (target’s grants).
   * Practice and practice-group hats apply grants. Regular Networks stay unrestricted.
   * Downward `X-Org-Context` from a unit-scoped home grant **intersects** with the
   * target org’s locations (not auto-unrestricted). Operators not impersonating stay unrestricted.
   */
  nonclinicalScope: NonclinicalScope
  /**
   * Server-only. Absent means a session cookie. `assistant_bearer` is set by the
   * assistant authenticator. `via: 'mcp'` is set only for a request the composition
   * helper built. `GET /auth/session` does not include this field.
   */
  authn?:
    | { method: 'session' }
    | {
        method: 'assistant_bearer'
        via: 'direct' | 'mcp'
        oauthClientId: string
        grantId: number
        grantSlug: string
      }
}
```

`Principal` is first populated by [createPrincipalMiddleware](../apps/api/src/middleware/principal.ts) after Passport has restored `req.user`. The middleware **re-fetches the user and resolves the active home org** on every request. Role flags come from the membership row, and `roleKeys` is derived by `roleKeysForUser(homeOrgType, isPracticeGroup, isAdmin, isProvider)` (with `roleKeysForOrg(orgType, isPracticeGroup)` defining the grant columns for that org via `orgUsesPracticeRoles`): practices (`aud_practice`, `ent_practice`) and practice-group Networks (`type = network` and `is_practice_group = true`) derive `practice_manager` / `practice_provider` / `practice_pcc`; regular Networks (`is_practice_group = false`), Support Services, and Investors derive `org_admin` / `org_user`; Platform always derives `platform_admin` / `platform_user`. `GET /api/me/orgs` returns `MyOrgMembershipResponse` with `isPracticeGroup: boolean` so web switchers and `list_my_orgs` render matching role labels (`formatMembershipRoleLabel`). `PUT /api/orgs/:slug/feature-access/overrides` rejects any grant row whose `roleKey` is not in `roleKeysForOrg(org.type, org.isPracticeGroup)` with HTTP `400`. When `PATCH /api/orgs/:slug` changes an organization's type or `isPracticeGroup` flag: (a) changing a non-platform org to `platform` (`type = 0`) is rejected with `403` (`Organizations cannot be changed to the platform type.`); (b) grant re-keying runs only for practice-group transitions — `enteringPracticeGroup` (non-practice-role → practice group) re-keys `org_admin`/`org_user` to `practice_*` with IWMS off on non-admins and sets existing non-admins (active + deactivated memberships and `user.is_provider` mirror) to Provider, while `leavingPracticeGroup` (practice group → non-practice-role such as regular Network, Support Service, or Investor) runs a fail-closed off re-key (`org_user = Provider && PCC`) and clears `is_provider` on memberships and the `user` mirror; (c) changing a practice group to a plain practice stays in the practice-role family and does not re-key; and (d) plain-practice type changes (`is_practice_group = false` on both sides) never trigger grant re-keying or `is_provider` edits. When the customer has chosen an organization (`session.activeOrgId` is set) and is not impersonating, that membership is the only one consulted. A missing or inactive chosen membership returns `403` `/problems/active-org-unavailable`, clears `session.activeOrgId` even if the session save fails, and does not call the rest of the stack. There is no silent fallback to the default org on that request. `GET /auth/session` applies the same strict check before it builds the response. A revoked hat returns `403` `/problems/active-org-unavailable`, clears `session.activeOrgId` even if the session save fails, and writes one `ACTIVE_ORG_CHANGED` row with reason `membership_revoked`. A later session read resolves the default org, with `needsOrgSelection` when two or more memberships remain. A missing or deactivated default org row, or a request with no chosen org and a dead default membership, stays `401` `/problems/auth-required`. While impersonating, this middleware stays non-strict and does not clear the target's hat.

An `Authorization: Bearer` header on `/api` never falls through to that cookie path. The assistant authenticator either sets `req.principal` with `authn.method = 'assistant_bearer'` or rejects the request. It does not clear `activeOrgId` and it does not save the session. Impersonation middleware returns immediately for that method. The outer assistant request uses the user's default home org and does not read a session hat. A composed call rebuilds the principal for the acting org stored on that call, and does not read a session hat or a request header. The assistant broker, the tools, and the flag are described in [Assistant MCP — architecture](assistant-mcp-architecture.md).

[createImpersonationMiddleware](../apps/api/src/middleware/impersonation.ts) runs next: when `req.session.actingAsUserId` is set for a **platform operator** session, it reloads the target user and resolves their home org via `session.activeOrgId` (same membership rules as a normal login) and **replaces** the effective identity fields (`userId`, `orgId`, `roleKeys`, `isAdmin`, `isProvider`, `orgType`, …) while leaving `home*` pointing at the operator. Principal middleware does not clear an `activeOrgId` that belongs to the impersonation target.

The TypeScript declaration that exposes `req.principal` and `req.audit` lives at [apps/api/src/types/express.d.ts](../apps/api/src/types/express.d.ts). Routes that run after the principal middleware use [requirePrincipal](../apps/api/src/util/principal.ts) to drop the optional type.

### 4.2 Impersonation (session-backed)

Platform operators may call `POST /api/me/impersonate` with `{ userId }` to store `actingAsUserId` on the server session (see §9) and clear `session.activeOrgId` so the act-as session starts on the target’s default org. Subsequent API requests rebuild the effective principal from that target (honoring `activeOrgId` when it matches a target membership) until `DELETE /api/me/impersonate` clears it. Operators may call `POST /api/me/active-org` while impersonating to switch hats. Restrictions include: target user and org must be active; **operator-on-operator** (impersonating another platform admin) is rejected. Start and stop emit `IMPERSONATION_STARTED` / `IMPERSONATION_STOPPED` audit rows; other requests while impersonating still log `actor_user_id` as the operator and set `acting_as_user_id` to the target (§8).

**PHI elevation during impersonation:** The impersonation middleware always sets `principal.canAccessPhi = true` for the duration of the act-as session (break-glass support access), even when the target user’s own role would not grant PHI. PHI-bearing CDR reads emit `cdr_*.read` / `cdr_*.list` audit rows with `acting_as_user_id` populated so support viewing remains accountable.

### 4.3 Org-context middleware

When the request carries an `X-Org-Context: <org-slug>` header, [createOrgContextMiddleware](../apps/api/src/middleware/orgContext.ts) attempts to switch the request to the target org by:

1. Looking up the target org by slug (must be active).
2. If the target equals home, no-op.
3. Otherwise, calling [CrossOrgAccessResolver.resolveAccess](../apps/api/src/services/authz/CrossOrgAccessResolver.ts) — platform admins always pass; other principals must have a relationship-graph path. The winning grant supplies `canAccessPhi` (see §6.4).
4. On success, mutating `principal.effective*`, setting `isCrossOrg = true`, setting `principal.canAccessPhi` from the grant. Operators not impersonating become **unrestricted**. A unit-scoped home grant (practice or practice-group) is **intersected** with the target org’s locations — not replaced with unrestricted. Regular Network homes stay unrestricted.
5. On denial, emitting an audit row with `action = 'CROSS_ORG_DENIED'` (or `'ACCESS_DENIED'` if the target is missing/inactive) and returning `403` with type `/problems/cross-org-denied`.

### 4.4 Audit context middleware

[createAuditContextMiddleware](../apps/api/src/middleware/auditContext.ts) attaches a request-scoped `AuditLogWriter` to `req.audit`. Controllers call `req.audit.log(event, principal)` for in-band audit events; pre-login or non-HTTP code paths use [recordAuditEvent](../apps/api/src/services/audit/recordAuditEvent.ts) directly. See §8.

**Source of truth:** [apps/api/src/app.ts](../apps/api/src/app.ts) (lines around `app.use('/api', ...apiPrincipalStack)`).

---

## 5. Authentication flow

The login flow is a hand-rolled OAuth2 Authorization Code exchange against Cognito's Managed Login (formerly Hosted UI). Passport is used **only** to serialize and deserialize the resolved User onto the session — there is no Cognito Passport strategy.

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant SPA
    participant API
    participant Cognito
    participant DB

    User->>SPA: Enter email
    SPA->>API: POST /auth/initiate { email, next }
    API->>DB: Find active auth_domain by email domain
    API->>API: Build signed OAuth state + safe next URL
    API-->>SPA: { redirectUrl } (or null)
    SPA->>Cognito: Redirect to /oauth2/authorize<br/>(identity_provider=idp-slug)
    Cognito->>User: Show customer IdP / native form
    User->>Cognito: Authenticate
    Cognito->>API: GET /auth/callback?code&state
    API->>API: Verify signed state
    API->>Cognito: POST /oauth2/token (code → tokens)
    Cognito-->>API: id_token, access_token, refresh_token
    API->>API: jose verify id_token (iss, aud, exp, token_use=id)
    API->>DB: onAuthSuccess: link cognito_sub, audit
    API->>API: req.login(user) — writes session
    API->>DB: Store cognitoRefreshToken + cognitoUsername in session
    API-->>SPA: 302 → safe next URL
```

### 5.1 `POST /auth/initiate`

Email-first routing. Body: `{ email, next? }`.

- Rate limited per-IP (5 / 60s) and per-email (10 / 60s, hashed). On rate-limit hit, returns `200 { redirectUrl: null }` to avoid leaking the existence of any specific email or domain. See [apps/api/src/middleware/authRateLimit.ts](../apps/api/src/middleware/authRateLimit.ts).
- Has a 250 ms minimum-duration floor with up to 50 ms of jitter so timing cannot distinguish "known domain" from "unknown domain". See [apps/api/src/middleware/withMinDuration.ts](../apps/api/src/middleware/withMinDuration.ts).
- The `next` value is run through the redirect allowlist (`AUTH_REDIRECT_HOST_ALLOWLIST` env). Invalid values fall back to the SPA home. See [apps/api/src/services/auth/safeNextUrl.ts](../apps/api/src/services/auth/safeNextUrl.ts).
- The OAuth `state` parameter is an HMAC-signed payload `{ next, t }` with a 15-minute TTL. See [apps/api/src/services/auth/oauthState.ts](../apps/api/src/services/auth/oauthState.ts).
- Returns `redirectUrl: null` when no active auth domain matches the email's domain; the SPA does not reveal whether the domain exists.

The redirect URL is built by [AuthDomainResolver](../apps/api/src/services/auth/AuthDomainResolver.ts). For federated providers it sets `identity_provider=<cognitoIdpName>` so Cognito skips the IdP picker; for `cognito_native` it omits the parameter and Cognito presents its native form.

When the matched row is `cognito_native`, the response also includes `signInOptions: { emailOtp, cognitoHosted: true }` where `emailOtp` mirrors `auth_domain.email_otp_login_enabled`, so the SPA can branch between hosted sign-in and the OTP path.

**Email OTP (optional):** `POST /auth/otp/start` and `POST /auth/otp/verify` ([apps/api/src/routes/auth.ts](../apps/api/src/routes/auth.ts)) complete Cognito **custom authentication** using the same app client as the OAuth flow (`ALLOW_CUSTOM_AUTH` + `SECRET_HASH`). The API persists Cognito’s ephemeral `Session` in `auth_otp_attempt` (15-minute row TTL) instead of exposing it to the browser. SES sends a themed HTML email from Cognito Lambda triggers (`infra/modules/cognito/lambda_otp.tf`, bundle `pnpm --filter @quiver/cognito-email-otp-lambda build`). Rate limits: [authOtpRateLimit.ts](../apps/api/src/middleware/authOtpRateLimit.ts). The Lambda vs Fargate exception is ADR-0002.

### 5.2 `GET /auth/callback`

The browser arrives here from Cognito with `?code=...&state=...` (or `?error=...`).

1. Verify state signature; if invalid, redirect to fallback `next` with `auth_error=cognito` or `missing_code`.
2. Exchange the code at the Cognito `/oauth2/token` endpoint ([tokenExchange.ts](../apps/api/src/services/auth/tokenExchange.ts)). When the app client has a secret, it is sent as `client_secret` form data.
3. Verify the ID token with `jose` against the Cognito JWKS. Validates `iss`, `aud`, `exp`, `token_use: id`, and presence of `sub`. JWKS is cached for 10 minutes. See [apps/api/src/services/cognito/tokenVerifier.ts](../apps/api/src/services/cognito/tokenVerifier.ts).
4. [onAuthSuccess](../apps/api/src/services/auth/onAuthSuccess.ts):
   - Finds local user by lowercased email.
   - If local user is **not found** (unknown email):
     - Looks up the `auth_domain` row for the email's domain with `syncStatus = 'active'` and `deactivatedAt IS NULL`.
     - **JIT path** (if `auth_domain` is found AND `allow_jit_provisioning = true` AND `providerType != 'cognito_native'`):
       - Resolves target org via `auth_domain_org_membership`: the single row with `is_primary_for_jit = true` and `jit_enabled = true`, or the sole `jit_enabled` membership when only one exists.
       - If multiple `jit_enabled` memberships exist and none is primary → audit `LOGIN_FAILURE` with `reason: jit_ambiguous`, fail closed.
       - Verifies the target org is active, then derives names from ID token claims and inserts `user` in that org.
       - Handles duplicate-key races: re-fetches the row if a concurrent callback already inserted it.
       - Inserts matching `user_org_membership` in the target org.
       - Emits `USER_CREATED` audit with `details.provisionedVia = 'jit'`, `authDomainSlug`, `providerType`, and `targetOrgSlug`.
     - **Non-JIT path** (no active auth domain, JIT disabled, or `cognito_native`): audit `LOGIN_FAILURE` (reason `user_not_provisioned`), redirect with `auth_error=not_provisioned`.
   - Rejects deactivated user → audit `LOGIN_REJECTED_DEACTIVATED`.
   - Rejects `cognito_sub` mismatch (an email is bound to a different Cognito user than last time) → audit `LOGIN_FAILURE` (reason `cognito_sub_conflict`).
   - First successful login binds `cognito_sub` and emits `COGNITO_SUB_LINKED`.
   - Updates `first_name` / `last_name` from `given_name` / `family_name` claims (placeholder rows always overwrite; non-placeholder rows update only when the claim is non-empty).
   - Updates `last_login_at` and emits `LOGIN_SUCCESS`.
5. Calls `req.login(user)` to write the Passport session, then stores `cognitoRefreshToken` and `cognitoUsername` on `req.session` (server-side; never leaves the API).
6. **Active org:** if the user has exactly one active membership, sets `session.activeOrgId` to that org. If they have multiple memberships, leaves `activeOrgId` unset and redirects to `/auth/select-org?next=...` so the SPA can call `POST /api/me/active-org`.
7. Redirects to the (already validated) `next` (or the select-org URL from step 6).

Errors map to clean redirect-back signals (`auth_error=deactivated`, `auth_error=not_provisioned`, `auth_error=account_mismatch`, `auth_error=login_failed`, plus `cognito` / `missing_code`) so the SPA can render appropriate copy without seeing token internals. [`AuthInitiatePage`](../apps/web/src/routes/auth/AuthInitiatePage.tsx) reads `?auth_error=`, toasts operator-friendly copy, and strips the param from the URL.

### 5.3 `GET /auth/session`

Returns the authenticated user's `principal` (per `SessionPrincipal` in [packages/types/src/api/session.ts](../packages/types/src/api/session.ts)) or `401`. Used by the SPA to hydrate state on load. When a chosen organization is no longer a live membership and the caller is not impersonating, the response is `403` `/problems/active-org-unavailable` and the hat is cleared. That request does not fall back to the default org.

The response includes `principal.canAccessPhi`. When the client sends optional header `X-Org-Context: <org-slug>`, the handler resolves cross-org access the same way as API middleware and sets `canAccessPhi` from the resulting grant (so the SPA can hide PHI navigation before calling `/api/*`). Without the header, `canAccessPhi` is `true` for the home org.

**SPA wiring:** [`useSessionQuery`](../apps/web/src/hooks/useSession.ts) sends `X-Org-Context` only for operator `/admin/orgs/:slug/...` (`useAdminOrgContext`) so hydrated `canAccessPhi` matches that admin target. Customer clinical practice context does **not** rewrite the shell session. PHI route trees are wrapped in [`RequirePhiAccess`](../apps/web/src/routes/RequirePhiAccess.tsx) (clinical review, Bullseye), and [`buildFeatureNavGroups`](../apps/web/src/shells/buildFeatureNavGroups.ts) hides PHI nav when `sessionCanAccessPhi` is false.

### 5.4 `POST /auth/token/refresh`

Authenticated request that exchanges the session-stored Cognito refresh token for fresh tokens via `InitiateAuth(REFRESH_TOKEN_AUTH)`. The cognito username + (optional) `SECRET_HASH` is required when the app client is confidential. On success, the new refresh token replaces the old one in the session, the new ID token is verified, and `last_login_at` is bumped. Failures return `401`. See `r.post('/token/refresh', ...)` in [apps/api/src/routes/auth.ts](../apps/api/src/routes/auth.ts).

### 5.5 `POST /auth/logout`

- Audits `LOGOUT`.
- Calls Cognito `/oauth2/revoke` for the refresh token (best-effort). The app client has a secret, so the call authenticates with HTTP Basic; Cognito refuses a secret in the form body. A failure still logs the user out of Quiver, and the API logs `cognito_logout_revoke_failed` with Cognito's status and error code.
- Clears refresh-token / username from session.
- Calls `req.logout()` (Passport) and `session.destroy()`.
- Clears the session cookie and returns `204`.

### 5.6 Session and cookie configuration

Defined in [apps/api/src/app.ts](../apps/api/src/app.ts):

- Cookie name: `quiver.sid` (override via `SESSION_COOKIE_NAME`).
- `httpOnly: true`, `secure: true`, `sameSite: 'lax'`, `path: '/'`.
- `maxAge: 24h`, `rolling: true` (idle wall-clock from last `/auth` or `/api` response, not from login).
- Optional `Domain` from `SESSION_COOKIE_DOMAIN`.
- Store: TypeORM-backed `express_session` table ([apps/api/src/session/typeOrmSessionStore.ts](../apps/api/src/session/typeOrmSessionStore.ts)); `touch` advances `expiresAt` from rolling `maxAge`.
- SPA keep-alive: authenticated routes call `POST /auth/token/refresh` on a timer (`useSessionKeepAlive`) so Cognito refresh tokens rotate and the rolling cookie keeps extending while the tab is open. On refresh `401`, the SPA clears the full React Query cache (`resetAllQueries`) before redirecting to sign-in.
- Session secret resolved from `SESSION_SECRET` env (≥ 32 chars) or Secrets Manager `quiver/{env}/session-secret`.

Behind a load balancer, set `TRUST_PROXY=1` so Express honours `X-Forwarded-*` headers (which `secure: true` cookies require).

### 5.7 Why Passport is used so narrowly

Passport's role is reduced to:

- `serializeUser(u, cb) → cb(null, u.id)`
- `deserializeUser(id, cb) → cb(null, await userRepo.findOne({ id }))`
- A boot-time best-effort repair of `cognito_idp_unattached` drift (`repairAppClientIdpAttachments`), then stderr warnings for any remaining drift (missing pool IdPs, failed repairs).

There are no Passport `cognito-oidc` or `cognito-native` strategies. The browser OAuth flow is handled directly in `routes/auth.ts` because the hand-rolled flow is simpler than configuring a Passport strategy that would have to duplicate the work `tokenExchange` and `onAuthSuccess` already do.

**Source:** [apps/api/src/services/auth/registerPassportStrategies.ts](../apps/api/src/services/auth/registerPassportStrategies.ts).

---

## 6. Authorization

Authorization is layered: a request must first pass principal middleware (it has a session), then a route-specific guard (organizational role), and finally the controller may apply per-resource scoping.

### 6.1 Route guards

**Feature gates (customer surface)** — [`requireFeature`](../apps/api/src/services/authz/featureGuards.ts) calls [resolveEffectiveFeatures](../apps/api/src/services/featureAccess/resolveEffectiveFeatures.ts) and reads **`granted` only** (never `visible`). Capability is the acting user's own org grant checklist (see §6.5). Denials audit `AUTHZ_FORBIDDEN` with `details.reason` like `feature_gate:feature:<key>` and return `403` `/problems/forbidden`. Operators hold real Platform-org grants; there is no feature-axis operator bypass. Feature catalog as authorization — not org type — is ADR-0004.

| Guard                                 | Allows                                   | Mounted on (representative)                                                                                                                                                       |
| ------------------------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `requireFeature(dataSource, key)`     | `decision.granted === true` for that key | `/api/users`, `/api/locations`, `/api/equipment`, `/api/vcp`, `/api/cdr`, …                                                                                                       |
| `requireAnyFeature(dataSource, keys)` | Any listed key is granted                | Locations read (locations **or** facilities **or** planner); documents; CDR read                                                                                                  |
| `requirePhiAccess()`                  | `principal.canAccessPhi === true`        | Mounted on CDR patient/clinical routes, Bullseye `/compute`+`/preview`, Arrow Speech `/compute` (invoice/payment financial rollups omit this and redact patient identity instead) |
| `requireOrgType(codes)`               | Home org type in allowed set             | (available; not currently mounted)                                                                                                                                                |

**Operator / org-role guards** — [requireOperator](../apps/api/src/services/authz/operatorAccess.ts) requires a **platform operator** (home org is platform, `homeIsAdmin`, and `actingAsUserId == null` — the [isOperator](../apps/api/src/services/authz/operatorAccess.ts) predicate). It is mounted on `/api/orgs`, `/api/auth-domains`, `/api/org-relationships`, `/api/operator/...`, `/api/operator-docs/...`, and `/api/internal/...` **instead of** feature keys for `platform-admin.*` (those keys no longer exist). [requireAdmin](../apps/api/src/services/authz/withinOrg.ts) exists for tests and future use. Customer APIs use `requireFeature` / `requireAnyFeature`; a non-impersonating operator administers via `X-Org-Context` only when their Platform checklist grants the key.

**Sticky assistant PHI refusal.** `canPrincipalAccessPhi(principal)` returns `false` whenever `principal.authn?.method === 'assistant_bearer'`, and `orgContext` re-clamps `principal.canAccessPhi = false` after cross-org resolution. Both `requirePhiAccess()` and inline PHI checks use `canPrincipalAccessPhi(principal)` so an assistant bearer can never read PHI even when acting as an operator or switching into a customer org.

**Cross-channel administrative safety guards.** Across both browser and assistant sessions: (1) users cannot deactivate themselves, demote their own admin flag, or remove their own admin membership (`userId` and `homeUserId` checked); (2) no action may remove, demote, or deactivate the last active Platform administrator (checked inside a transaction with `FOR UPDATE` locking); (3) membership add, edit, and remove verify that the caller is a Platform operator or holds `org-admin.users.manage` on the target org; and (4) demoting, deactivating, removing the Platform membership of, or changing the home org of an active Platform operator transactionally revokes their assistant grants and revokes the Cognito refresh token after commit.

NOAH ES connection for this step is an operator action on `/api/orgs/:slug/noah-es-connection`. The operator enters the practice's Noah tenant ID. Quiver posts the app connection with the platform client credentials and returns the stored Noah portal URL. Approval happens in the Noah portal: the operator may approve with a login the practice provided, or forward that URL to the practice's Noah admin. Quiver does not collect a Noah password. Those routes use the platform-operator guard and `requirePhiAccess()`, because the tenant ID and the grant snapshot are PHI-adjacent.

`/webhooks/noah-es/:connectionSlug` is a third unauthenticated plane. It is not under `/api` and it is not under `/guest`. It does not use a staff session and it does not use the guest cookie. The HMAC over the raw body is the authenticator. An unknown connection slug and a bad signature are the same 401 with an empty body, so the route is not a directory of which practices are connected.

### 6.2 Two-tier admin model

The `is_admin` flag means **administrator within your home org** by default. A user is a **platform operator** only if all of:

- `is_admin = true`, AND
- `org.type === PLATFORM_ORG_TYPE_CODE` (`@quiver/types`), AND
- `actingAsUserId == null` (not impersonating).

The predicate is centralized in [isOperator](../apps/api/src/services/authz/operatorAccess.ts). A companion [isPlatformHomeAdmin](../apps/api/src/services/authz/operatorAccess.ts) drops the `actingAsUserId == null` requirement and is used by `DELETE /api/me/impersonate` so an operator can stop while impersonating.

### 6.3 Controller-level scoping

Controllers use `principal.effectiveOrgId` for "list mine / get mine / create here" queries **unless** a feature uses a broader resolver:

- `GET /api/users` → `WHERE u.org_id = principal.effectiveOrgId` (then a **non-clinical** visibility filter — see below).
- `GET /api/locations` (and other IWMS portfolio lists) → `WHERE l.org_id IN` the org ids from [`resolveOpsScope`](../apps/api/src/services/operational/resolveOpsScope.ts) for the effective org (Network hat lists the whole portfolio, further narrowed on regular Networks by active per-person `user_feature_assignment` practices via `resolveAssignedPractices`; uncovered practices return `404` on single-record access and `networkWide` rows require `all_practices = true`). Practice-owned **creates** still bind `org_id` to a named practice via `ownerPracticeSlug` (or to `scope.self` when the hat is itself that practice). Controllers do **not** read `X-Org-Context` to pick the owner row. VCP Planner bind targets use a dedicated `GET /api/vcp/planner/bind-targets` route behind `requireFeature('vcp.planner')` so VCP does not grant IWMS location reads.
- **VCP plans** → plan row `org_id = principal.effectiveOrgId`. Unit `targetOrgId` must be in `resolveOpsScopeOrgIds` (same membership as IWMS location lists). That bind is attribution, not a session switch and not ownership transfer: do not call CrossOrgAccessResolver from plan-unit bind (see §6.4). The VCP SPA does not send `X-Org-Context` (a global switch would collapse a multi-practice plan); controllers must not read that header to pick a bind target.
- `POST /api/users` → new user inserted with `org_id = principal.effectiveOrgId`.

This means that when an org admin operates under their own org, `effectiveOrgId === orgId` and they only see their own data (or, for IWMS lists, their ops-scope). When a platform admin sets `X-Org-Context: <other-slug>`, or a **customer** Clinical Review / Bullseye Viewer sets it from the portfolio practice gate, `effectiveOrgId` becomes that target org and they see the target org's data — without elevating to "see all orgs". Operator cross-org sessions are **unrestricted** at the operating-unit layer. A unit-scoped practice-group (or practice) home grant is intersected with the target org’s locations so downward drill-in cannot reveal sites outside the grant.

**Customer clinical practice gate.** On `/clinical-review/*` and `/bullseye` (not the simulator, not IWMS), a Network (or other non-practice) hat must select a reachable practice before PHI queries run. The SPA sends `X-Org-Context` for that practice only on those routes (`useOrgContext` + `ClinicalPracticeProvider`). Session / shell hydration uses **admin** URL context only (`useAdminOrgContext`) so the Network hat principal is not rewritten. Practice change calls `resetAllQueries` in the gate. Last practice is stored in `sessionStorage` keyed by user + hat and cleared on logout and hat switch (that user’s keys) and on 401 (every clinical-practice key in the tab). IWMS does **not** send the header (a global switch would collapse portfolio lists to one practice).

**Non-clinical row filter.** Practice memberships carry an explicit operating-unit grant (`resolveNonclinicalScope`). IWMS, user admin, VCP planner actuals, Archimedes hydrate, and reporting hours consult `principal.nonclinicalScope`. Empty grant → `403 /problems/operating-unit-scope-required`. One exception: a practice admin (`is_admin`) whose membership is still `none` resolves as practice-wide when that org has no active operating units. There is no unit to grant, and the column default would otherwise deny every non-clinical surface, including while an operator impersonates that admin. Creating the first operating unit returns that admin to `none` until someone grants entire practice or selected units. A non-admin left at `none` stays denied. Writes to a location outside the set → **404**, not 403 (do not confirm the other unit’s sites). **CDR / charts / Bullseye / guest workflows stay practice-wide** and ignore this capability. `user_location` is not used as an access boundary.

### 6.4 Cross-organization access resolution

Implemented in [CrossOrgAccessResolver](../apps/api/src/services/authz/CrossOrgAccessResolver.ts) and [crossOrgPolicy](../apps/api/src/services/authz/crossOrgPolicy.ts).

**Levels:** `full` (3) > `read` (2) > `restricted` (1).

**Algorithm:** BFS from `principalOrgId` to `targetOrgId`. The walk has no hop cap. An organization is expanded again when a strictly better rank or stakeholder-state arrives, and it is not expanded twice for the same or a dominated state. That guard stops a cycle. It is bounded by the access ranks and the two stakeholder states.

- All supported relationship contexts are hierarchical; multi-hop chains may continue through any active edge.
- For each edge, [accessAlongEdge](../apps/api/src/services/authz/crossOrgPolicy.ts) determines the level that hop confers.
- Multi-hop paths take the **least permissive** hop (weakest link) as the cumulative access for that path.
- Across paths, the **most permissive** cumulative access wins.
- Each completed path also computes **`canAccessPhi`**: `false` if **any** edge on that path uses the `stakeholder` context; otherwise `true`. The resolver returns `canAccessPhi = true` iff **at least one** completed path avoids stakeholder edges (logical **OR** across **all** completed paths, regardless of access rank). BFS pruning is Pareto over `(rank, pathContainsStakeholder)` so a non-stakeholder alternative cannot be silently dropped by a same-rank stakeholder path that arrived earlier.
- Platform admins receive a synthetic `full` grant with `canAccessPhi: true` to any active org without traversal.

**Holding-subgraph cycle guard:** Before persisting any `holding` edge, the controller performs a BFS over existing active `holding` edges forward from the proposed target. If the proposed source is reachable, the write is rejected with `409 /problems/holding-cycle`. Self-edges (`A → A`) are also caught here (in addition to the existing source/target distinctness check).

**Per-edge rules** (principal must be the **source** of the edge to traverse forward into the target; backward traversal is denied for all contexts except symmetric legacy data — there is none today):

| Context                                   | Forward HIPAA BA | Non-admin    | Admin        |
| ----------------------------------------- | ---------------- | ------------ | ------------ |
| `portfolio`, `support_service`, `holding` | yes              | `restricted` | `restricted` |
| `portfolio`, `support_service`, `holding` | no               | `read`       | `full`       |
| `stakeholder`                             | (disallowed)     | `read`       | `read`       |

`stakeholder` edges **must not** set `isHipaaBa` (enforced in Zod and the controller). `accessAlongEdge` returns `null` if `isHipaaBa` is true on a stakeholder row.

**`Principal.canAccessPhi`:** After org-context resolution, set from the winning grant. Financial-only experiences should mount `requirePhiAccess()` on PHI routes; aggregate revenue endpoints intended for investors omit it.

**Financial portfolio entry** is a separate policy from `resolveAccess`. An investor, a portfolio parent, a holding parent, or a network caller enters `authorizedFinancialTree` at any depth. The tree is forward portfolio and holding, plus stakeholder targets that caller sources, then those targets' portfolio and holding descendants. It has no numeric hop cap. It stops at a support-service organization, and a deactivated org bridges nothing. A stakeholder edge grants only its source. A switch keeps the caller's home tree and narrows it to the effective org. Stakeholder targets of the org being viewed are not added, and a general grant to an org outside the home tree does not become financial membership. `resolveAccess` has no hop cap, including support-service. Financial org-entry is a separate walk. `canAccessPhi` stays false on a node the caller reaches by a stakeholder edge, and on the descendants of that node, whichever edge is recorded first. A later portfolio or holding edge does not clear that restriction. A branch reached only by portfolio or holding stays true, and the org that sources both edges stays unrestricted. The general resolver still returns true when any completed grant path avoids a stakeholder edge. The financial tree does not use that merge. A non-impersonating platform operator who has already been admitted to a target outside the platform home tree reads that target's own financial tree. An investor or customer session with no home-tree path does not. An investor home stays read-only, including after a switch into that tree. A network that sources a stakeholder edge stays read-only on that subtree and keeps writes on its own portfolio. Patient demographic and clinical details stay off stakeholder-reached practices. Portfolio worklist, ledger, and opportunity-visits resolve the financial set first. Outside that set is the existing not-found response, and `requirePhiAccess` does not run. A stakeholder-reached practice is 403 and writes no PHI denial audit. A portfolio or holding path still runs `requirePhiAccess`. Every aggregate category in the tree stays available. A network or holding admin keeps writes and patient routes on portfolio and holding paths. An operational write uses one admission helper, `resolveMergedOrgAdmission`. Org context, the session principal, the org-network overlay, and both operational write checks call it. Org context stores the home financial tree and the effective-org admission on the request principal, and a later write in that request reads them instead of walking again. The grant supplies the access level when one exists. Otherwise the financial-tree node does. When both exist, the tree decides `canAccessPhi`, and that flag is never forced to true. The effective-org write needs `full` on a portfolio or holding path. It stays read-only when the merged admission is stakeholder-only, including a grant reached only through stakeholder edges. That flag is the stakeholder rule, not the PHI bit. A support-service caller needs any grant whose merged admission can access patient detail. That access-level exception does not cover a stakeholder grant. An owner-practice write uses the same rule. Its grant is resolved from the effective org, and its financial node is the stored home tree sliced to the effective org and its descendants. That slice has no hop cap. A non-impersonating operator, `isOperator`, is allowed before the helper. Impersonation does not take that shortcut. Investor homes and stakeholder entries stay read-only.

The resolver caches `(principalOrg, targetOrg, isAdmin)` results for the lifetime of the resolver instance (which is per-request via the org-context middleware).

### 6.5 Feature access (customer capabilities)

Product **features** are defined in code ([featureCatalog.ts](../packages/types/src/featureCatalog.ts)). **Type templates** live in `feature_default` (create-time / explicit apply only). **Live grants** live in `org_feature_grant` — one explicit true/false row per org × role × feature, no `*` role. [FeatureAccessResolver](../apps/api/src/services/featureAccess/FeatureAccessResolver.ts) looks up the acting user's **own org** (`principal.orgId`) for any matching `role_key` with `enabled = true`.

For business-family features marked `networkAssigned: true` (never clinical or `org-admin.*`), `org_feature_grant` is the **role eligibility ceiling** and an active `user_feature_assignment` is also required (ADR-0021, ADR-0022). IWMS keys (`operational.facilities.manage`, `operational.equipment.manage`, `operational.staff.manage`) require that row only on a regular Network (`principal.orgType === 1 && !principal.orgIsPracticeGroup`). The four financial and VCP keys (`financial.dashboard.practice`, `financial.dashboard.portfolio`, `vcp.calculator`, `vcp.planner`) require that row on every home org type. Missing assignment yields `not-assigned`. On a Network or practice group, a selected-practices row that does not cover the switched practice yields `practice-not-assigned`. Other hats assign the whole organization. PHI restriction (`phi-restricted`) still runs first. The practice and portfolio dashboard keys remain inapplicable to the home org types that cannot hold them.

[resolveEffectiveFeatures](../apps/api/src/services/featureAccess/resolveEffectiveFeatures.ts) wraps that lookup and applies PHI, regular-Network per-person assignment + practice checks, and org-type / scope visibility. `/api/me/feature-access` and `requireFeature` share that answer. `granted` is the only field a guard may read. Advisory reasons (`scope-none`, `no-operational-scope`) hide nav only. `AUTHZ_FORBIDDEN` audit rows and 403 Problem JSON responses carry `decisionReason` / `reason`.

Assignment mutations (`POST /api/users/:slug/memberships/:orgSlug/feature-assignments`, `PATCH /api/feature-assignments/:slug`, `POST /api/feature-assignments/:slug/revoke`) require `org-admin.users.manage` on the target Network (or Platform for operators), forbid self-assignment against both `principal.userId` and `principal.homeUserId`, and prune automatically in the same transaction whenever a practice leaves the Network's ops scope, a Network becomes a practice group or deactivates, or the membership is deactivated.

Access visibility (`GET /api/users/:slug/access`, `GET /api/users/:slug/access-history`, `GET /api/orgs/:slug/feature-holders`) also requires `org-admin.users.manage`, checks `orgSlug` administration before inspecting user membership (returning `403` without leaking unadministered hats), and emits metadata-read audit rows with counts/slugs only.

Cross-org **tenancy**, **row scope**, and **PHI** stay on the target org (B). Capability does not. Guests resolve against the invited org + guest role and never go through the principal resolver.

Org create materializes the full per-role checklist from the stored template (wizard family overlay when used). Operators apply the template to existing orgs via `GET/POST /api/internal/feature-access/apply-template` with a per-org diff preview.

There is **no persisted "app" layer** — capabilities are feature keys only. The SPA calls `GET /api/me/feature-access` (see §9) for `{ features, decisions }`. Session `phiElevated` is true when impersonation or the operator cross-org grant raised PHI. Operators edit the template and per-org grants via `/api/internal/feature-access/defaults` and `/api/orgs/:slug/feature-access/overrides` behind `requireOperator`. Business-oriented documentation: [features-roles-and-shells.md](features-roles-and-shells.md).

### 6.6 Email-domain enforcement on user creation

When an org admin creates a new user via `POST /api/users`, [assertEmailMatchesOrgAuthDomain](../apps/api/src/services/users/DomainMatchValidator.ts) requires that the user's email domain matches an **active** `auth_domain` and that the target org has a row in `auth_domain_org_membership` for that domain (not merely `auth_domain.org_id`). **If an active auth domain exists for the email, Platform is not exempt** — a customer email cannot be homed on Platform. The Platform skip applies only when no active auth domain is bound to that email (operator staff invites). Operators inviting users under a shared domain use `GET /api/users/invite-eligible-orgs?email=...` (which includes `isPrimaryForJit`) and `X-Org-Context`; the invite dialog defaults to the Primary JIT org. Failures return `422` with type `/problems/domain-not-allowed`.

The Users roster hides **Add user** (and disables EHR **Invite**) when the **effective** org is not Platform and `GET /api/users/invite-domains` is empty — only **active** domains count. Operators can open **Configure auth domain** from `/admin/orgs/:slug/users`; org admins cannot create auth domains. `POST /api/users/invite-from-ehr` invites an unmatched EHR staff row (`ehrUserSlug`): same domain gate, EHR names, `provisioningStatus` `invited`, and `user_org_membership.cdr_ehr_user_id`. `POST /api/users/from-ehr-user` stays equipment materialization (`ehr_imported`, no domain check).

`DELETE /api/users/:slug/memberships/:orgSlug` returns `409` when the membership is the user's **home org** (`user.org_id`). Change home org first. Platform operators move home org with `PUT /api/users/:slug/home-org` `{ "orgSlug" }` (`requireOperator` — not a customer feature; impersonating sessions are denied).

A move carries the user's role into the destination so it cannot quietly demote someone: a membership that does not exist yet (or was previously retired) is created with the user's current `is_admin`, and a membership that is already active keeps the flags someone set for that org deliberately. Clinical provider applies only to practices and practice-group Networks (`orgUsesPracticeRoles`), so `is_provider` survives a move only when the destination is a practice or practice-group organization.

---

## 7. Auth-domain lifecycle

An auth domain is the binding between a customer's email domain and the identity provider that authenticates that customer's users. Provisioning is **DB-first**: the row is committed before any Cognito API call so a Cognito failure cannot orphan a missing audit trail.

```mermaid
stateDiagram-v2
    [*] --> unverified: POST /api/orgs/:slug/auth-domains
    unverified --> verifying: POST /:slug/verify (DNS attempt)
    verifying --> unverified: DNS check failed
    verifying --> verified: TXT record matches
    verified --> provisioning: provisionAfterVerify()
    provisioning --> active: CreateIdentityProvider + app client attach OK
    provisioning --> verified: Cognito error (reverts, audited)
    active --> deprovisioning: DELETE /api/auth-domains/:slug
    deprovisioning --> inactive: Cognito delete + DB soft-delete
    active --> active: PATCH /api/auth-domains/:slug<br/>(updates Cognito IdP)
```

### 7.1 Creation (`POST /api/orgs/:orgSlug/auth-domains`)

1. Resolve owning org by slug.
2. Validate body via Zod ([createAuthDomainRequestSchema](../packages/types/src/schemas/authDomains.ts)). Provider-specific rules (OIDC needs `client_id` + `client_secret`; SAML needs metadata) are enforced by `superRefine`. For `cognito_native`, optional `email_otp_login_enabled` is persisted on the row (column `email_otp_login_enabled`) when true.
3. Generate a verification token: `quiver-verify=<32-char base32>` ([newAuthDomainDnsVerificationValue](../apps/api/src/util/verificationToken.ts)).
4. For OIDC providers: encrypt `client_secret` into `oidc_client_secret_ciphertext` ([putAuthDomainClientSecret](../apps/api/src/services/authDomainSync/AuthDomainSecretStore.ts)) and **strip** the raw secret from `provider_config`. The secret is capped at 256 characters by the schema (measured IdP secrets are 41 characters) so an oversized value fails as a `400` rather than inside KMS.
5. Insert the row with `sync_status = 'unverified'`.
6. Audit `AUTH_DOMAIN_CREATED`.
7. Return the row, including the `verificationRecord` (host = `_quiver-verify.<domain>`, value = the token).

### 7.2 DNS verification (`POST /api/auth-domains/:slug/verify`)

Synchronous one-call verification.

1. If already `active`, return immediately.
2. If already `verified` (race or retry), skip ahead to provisioning.
3. Otherwise: set `sync_status = 'verifying'`; resolve TXT records at `_quiver-verify.<domain>` with a 5 s timeout, up to 3 retries. Implementation: [DnsVerifier.ts](../apps/api/src/services/authDomainSync/DnsVerifier.ts).
4. On match: set `verified_at`, `sync_status = 'verified'`, audit `DOMAIN_VERIFIED`, then call `provisionAfterVerify`.
5. On miss: revert to `unverified`, audit `DOMAIN_VERIFY_FAILED` with the records observed, return `400`.

### 7.3 Provisioning to Cognito

[AuthDomainSyncService.provisionAfterVerify](../apps/api/src/services/authDomainSync/AuthDomainSyncService.ts) and [CognitoProvisioningService](../apps/api/src/services/cognito/CognitoProvisioningService.ts):

- For `cognito_native`, no Cognito IdP is created; row goes from `verified` to `active` directly with `cognito_idp_name = null`.
- For OIDC: `CreateIdentityProvider` with `ProviderType: 'OIDC'` and `oidc_issuer` from config (or built-in defaults for `google_workspace` / `microsoft_entra` with `tenant_id`). `AuthDomainSyncService` decrypts the client secret from the row and passes it in on `AuthDomainCognitoInput`; `CognitoProvisioningService` reads no store of its own. A missing or unreadable ciphertext fails the sync loudly (`COGNITO_SYNC_FAILED`) rather than configuring an IdP with an empty secret, which would break every federated sign-in through it.
- For SAML: `CreateIdentityProvider` with `ProviderType: 'SAML'` and either `MetadataURL` or `MetadataFile`.
- The Cognito `ProviderName` is normalized as `idp-<slug>` truncated to 20 characters (Cognito limit).
- After a federated IdP is created, Quiver calls `UpdateUserPoolClient` to append that `ProviderName` to the staff app client's `SupportedIdentityProviders`, then to the assistant app client when one is configured. Without this, users hit Cognito `/error` ("Login option is not available") when Quiver passes `identity_provider=<cognitoIdpName>`. The staff client id comes from `COGNITO_APP_CLIENT_ID`. The assistant client id comes from the secret `quiver/{env}/cognito-assistant-app-client`, and `COGNITO_ASSISTANT_APP_CLIENT_ID` is the fallback when that secret has no id. A failure attaching the assistant client leaves the domain `active`, audits `COGNITO_SYNC_FAILED` with `phase: 'attach_assistant'`, and does not delete the pool IdP. Boot repair and Reconcile attach it later.
- Terraform seeds `supported_identity_providers = ["COGNITO"]` on **create** only; [`infra/modules/cognito/main.tf`](../infra/modules/cognito/main.tf) uses `lifecycle { ignore_changes = [supported_identity_providers] }` so later applies do not detach runtime attachments. The API re-attaches on boot and via Reconcile (§7.6).

On a failed create, or a failed attach to the staff app client, the row is reverted to `verified` and an audit row of action `COGNITO_SYNC_FAILED` is written with the underlying error code/message and `phase: 'provision'` (create failed), `phase: 'attach'` (staff app-client update failed after create — the new IdP is then deleted best-effort), or `phase: 'attach_rollback'` (that delete failed, leaving a dangling IdP to clean up manually). An assistant-client attach failure does not revert the row.

### 7.4 Updates (`PATCH /api/auth-domains/:slug`)

Only `provider_config` is mutable. The PATCH body shape is constrained by `patchAuthDomainRequestSchema(currentProviderType)` so provider type cannot be changed in place.

- If `client_secret` is included for an OIDC row, it is re-encrypted into `oidc_client_secret_ciphertext` in place and stripped from `provider_config`.
- The DB save and `cognito.UpdateIdentityProvider` happen inside one transaction; on failure the response is `502` `/problems/upstream-error` with no DB changes.
- Audit `AUTH_DOMAIN_UPDATED` on success; `COGNITO_SYNC_FAILED` (`phase: 'update'`) on failure.

### 7.5 Deletion (`DELETE /api/auth-domains/:slug`)

- For `cognito_native` (no Cognito IdP): immediately set `deactivated_at`, `sync_status = 'inactive'`, audit `AUTH_DOMAIN_DELETED`.
- Otherwise: set `sync_status = 'deprovisioning'`, remove the IdP from the app client's `SupportedIdentityProviders`, then call `cognito.DeleteIdentityProvider`, then set `deactivated_at` + `inactive`. All inside a transaction; rollback + `502` on Cognito failure. Detach failures audit `COGNITO_SYNC_FAILED` with `phase: 'detach'`.

### 7.6 Drift reconciliation (`POST /api/internal/auth-domains/reconcile`)

[AuthDomainSyncService.listDrift](../apps/api/src/services/authDomainSync/AuthDomainSyncService.ts) lists all `active` `auth_domain` rows where (a) `cognito_idp_name` does not appear in Cognito's IdP list (`issue: cognito_idp_missing`), (b) the IdP exists in the pool but is not on the staff app client (`issue: cognito_idp_unattached`), or (c) the IdP exists in the pool but is not on the assistant app client (`issue: cognito_idp_unattached_assistant`). The assistant check is skipped when no assistant client is configured.

[AuthDomainSyncService.repairAppClientIdpAttachments](../apps/api/src/services/authDomainSync/AuthDomainSyncService.ts) re-attaches every `cognito_idp_unattached` row on the staff client and every `cognito_idp_unattached_assistant` row on the assistant client. Each client that changes writes `COGNITO_IDP_REATTACHED`. Details hold `cognitoIdpName`, `client` (`staff` or `assistant`), and `trigger` (`boot` or `reconcile`). It does **not** recreate IdPs missing from the pool (`cognito_idp_missing` — use Verify again).

**Boot:** [app.ts](../apps/api/src/app.ts) calls `repairAppClientIdpAttachments` before routes mount, then [registerPassportStrategies](../apps/api/src/services/auth/registerPassportStrategies.ts) logs stderr warnings for any remaining drift.

**Reconcile endpoint:** runs repair, then `listDrift`, and returns `{ drift, repaired, errors }`. Operators can also click **Reconcile** in the auth-domain admin UI.

### 7.7 Login-time resolution

When a user enters their email at `POST /auth/initiate`:

1. [AuthDomainResolver.resolveByEmail](../apps/api/src/services/auth/AuthDomainResolver.ts) extracts the lowercase email domain.
2. Looks up the `auth_domain` row with `domain = <input>`, `deactivated_at IS NULL`, `sync_status = 'active'`.
3. If found, builds `${COGNITO_OAUTH_BASE_URL}/oauth2/authorize?client_id=...&response_type=code&scope=openid email profile&redirect_uri=...&state=...` and adds `identity_provider=<cognitoIdpName>` for non-native providers.

Any other state (`unverified`, `verifying`, `verified`, `provisioning`, `deprovisioning`, `inactive`) is treated as "no active auth domain", and `redirectUrl` returns `null`.

---

## 8. Audit & HIPAA logging

### 8.1 Three insertion paths, one row shape

| Caller                     | API                                                 | When                                                              |
| -------------------------- | --------------------------------------------------- | ----------------------------------------------------------------- |
| Controller in HTTP context | `req.audit.log(event, principal)`                   | Most actions on `/api/*`                                          |
| Pre-login / non-HTTP code  | `recordAuditEvent({ dataSource, request? }, event)` | Login failures, callback errors                                   |
| Standalone (jobs)          | `appendAuditEvent(dataSource, eventWithIp)`         | Maintenance scripts; scheduled CDR harvest (`actor_user_id` null) |

[recordAuditEvent](../apps/api/src/services/audit/recordAuditEvent.ts) is the recommended entry point: it prefers a bound writer, then falls back to `req.audit`, then to building a row directly from the request, then finally to `appendAuditEvent` if there is neither request nor writer (in which case `ipAddress` must be provided explicitly).

All paths converge on [insertAppendOnlyAuditLogRow](../apps/api/src/services/audit/AuditLogWriter.ts), which uses [getAppendOnlyAuditLogRepository](../apps/api/src/repositories/auditLogRepository.ts) — a wrapper that intentionally omits `update` and `delete` on the repository.

### 8.2 Captured fields per row

For HTTP-context events, [buildAuditLogRowFromHttpRequest](../apps/api/src/services/audit/AuditLogWriter.ts) extracts:

- `actorUserId` from `principal.homeUserId` (the signed-in user, not the impersonated target).
- `actingAsUserId` from `principal.actingAsUserId` when impersonating, unless the event sets `actingAsUserId`. Presenter session end and server finalize set it from the session row (the user who was being acted as when that session started), not from the request that happened to close it.
- `actorOrgId` from the principal's home org (`homeOrgId`).
- `effectiveOrgId` from the principal (= effective user's home org when not cross-org), unless the event sets `effectiveOrgId`. An event sets it only when the row records something that happened in an org other than the caller's effective org. Today the one use is the server finalizing a presenter session the same user left open in another org, so that org's audit holds its own session and no other org's ids.
- `userAgent` from `User-Agent` header, truncated to 512 chars.
- `requestPath` from `req.originalUrl`, query stripped, truncated to 2048 chars.
- `requestMethod` truncated to 16 chars.
- `ipAddress` from [clientIpFromRequest](../apps/api/src/util/request.ts) (`X-Forwarded-For` first hop, or `req.ip`, or `'0.0.0.0'`).
- `details` — the caller-supplied payload, redacted, with a generated `requestId` injected.

### 8.3 Redaction & request-id injection

[redactDetails](../apps/api/src/services/audit/AuditLogWriter.ts) replaces values with `'[REDACTED]'` for any key matching `/password|token|secret|^(.*_secret)$/i` or whose lowercased name contains `password` / `token` / `secret`. Nested objects are redacted one level deep. Arrays pass through unchanged.

`requestId` is taken from the `X-Request-Id` header when present; otherwise a fresh 8-byte hex value is generated. It is added to `details` so two audit rows produced by the same request can be correlated.

The reserved keys `effectiveOrgId`, `userAgent`, `requestPath`, `requestMethod` are stripped from `details` if a caller accidentally sets them, since those have dedicated columns.

### 8.4 Canonical action names

Action strings are short upper-snake-case identifiers. The set currently emitted by the system:

- Auth: `LOGIN_SUCCESS`, `LOGIN_FAILURE`, `LOGIN_REJECTED_DEACTIVATED`, `COGNITO_SUB_LINKED`, `LOGOUT`.
- Authorization: `AUTHZ_FORBIDDEN`, `ACCESS_DENIED`, `CROSS_ORG_DENIED`.
- Org: `ORG_CREATED`, `ORG_UPDATED`, `ORG_DEACTIVATED`. `ORG_UPDATED` adds `grantCellsRekeyed` and `providerFlagsSet` / `providerFlagsCleared` when a practice-group role re-key runs. `ORG_DEACTIVATED` details add `edgesDeactivated` (context-code keys; `0`, `2`, `6`, and `7` always present) and `clinicalSupportServicesWithoutBa`.
- Relationship: `RELATIONSHIP_CREATED`, `RELATIONSHIP_UPDATED`, `RELATIONSHIP_DELETED`. Migration `1745645100133` writes `ORG_RELATIONSHIP_EDGE_BACKFILL` with the same `edgesDeactivated` keys, `orgsTouched` (deactivated orgs only), and `systemActor` `1745645100133-SoftDeleteEdgesOfDeactivatedOrgs`, using the platform org as `actor_org_id` and a null user. A run that updates nothing writes no row.
- User: `USER_CREATED`, `USER_UPDATED`, `USER_DEACTIVATED`. JIT-provisioned users emit `USER_CREATED` with `details.provisionedVia = 'jit'`, `authDomainSlug`, `providerType`, and `targetOrgSlug`. `USER_UPDATED` records structured `before` / `after` values for changed role and non-clinical scope fields.
- Membership: `MEMBERSHIP_ADDED`, `MEMBERSHIP_UPDATED`, `MEMBERSHIP_REMOVED` (admin grants or revokes `user_org_membership` rows; `MEMBERSHIP_UPDATED` records structured `before` / `after` values for changed role and non-clinical scope fields).
- Session: `ACTIVE_ORG_CHANGED` when the user selects a different home org (`POST /api/me/active-org`). The same action is written when a chosen membership is no longer active: `details.reason` is `membership_revoked`, `fromOrgId` is the cleared hat, `fromOrgSlug` is included only when that org row still exists, and there is no to-org.
- Location: `LOCATION_CREATED`, `LOCATION_UPDATED`, `LOCATION_DEACTIVATED`. Bulk paste import also emits `LOCATION_IMPORT_COMMITTED` (batch summary) and stamps `details.source = 'import'` plus `importBatchId` on per-row create/update events (equipment: `EQUIPMENT_*` + `EQUIPMENT_IMPORT_COMMITTED`).
- Auth domain: `AUTH_DOMAIN_CREATED`, `AUTH_DOMAIN_UPDATED`, `AUTH_DOMAIN_DELETED`, `DOMAIN_VERIFY_ATTEMPTED`, `DOMAIN_VERIFIED`, `DOMAIN_VERIFY_FAILED`, `COGNITO_SYNC_FAILED`, `COGNITO_IDP_REATTACHED`, `AUTH_DOMAIN_MEMBERSHIP_ADDED`, `AUTH_DOMAIN_MEMBERSHIP_UPDATED`, `AUTH_DOMAIN_MEMBERSHIP_REMOVED`. `COGNITO_IDP_REATTACHED` details are `cognitoIdpName`, `client` (`staff` or `assistant`), and `trigger` (`boot` or `reconcile`). Boot rows use a null actor and the system audit org.
- Feature assignments & visibility: `FEATURE_ASSIGNMENT_GRANTED`, `FEATURE_ASSIGNMENT_UPDATED`, `FEATURE_ASSIGNMENT_REVOKED` (carry slugs, `featureKey`, `reasonCode`, and `practices` / `beforePractices` / `afterPractices`; never carry free-text `note`; system pruning sets `details.systemActor` and `revoked_via = 'system'`). Metadata reads emit `USER_ACCESS_READ`, `ORG_FEATURE_HOLDERS_READ`, and `USER_ACCESS_HISTORY_READ` with org/user slugs, filters, and counts only.
- Feature access: `FEATURE_DEFAULT_UPDATED`, `FEATURE_OVERRIDE_UPDATED` (defaults vs per-org overrides; `details` carries before/after where applicable), `PRACTICE_GROUP_ROLES_BACKFILL` (always written by migration `1745645100139` whenever a platform org exists, including all-zero runs; `actor_user_id = null`, `actor_org_id` = platform org, `details` carries `systemActor: '1745645100139-PracticeGroupRoles'`, `orgsRekeyed`, `membershipsSetToProvider`, and `membershipsLostIwms`), `IWMS_NETWORK_ASSIGNED_FLIP` (written by forward-only migration `1745645100141` with counts only and zero user IDs).
- Impersonation: `IMPERSONATION_STARTED`, `IMPERSONATION_STOPPED`.
- Patient cohort recompute: `RPT_PATIENT_COHORTS_RECOMPUTE_INTENT`, `RPT_PATIENT_COHORTS_RECOMPUTE_COMPLETED`, `RPT_PATIENT_COHORTS_RECOMPUTE_SKIPPED`. The intent is written before cohort membership changes. `RPT_PATIENT_COHORTS_RECOMPUTED` is no longer emitted. The resource type is `rpt_org_monthly_cohort_materialized` and the resource id is the org. Details carry `runSlug` and the month window. They do not carry a patient identifier or the lock holder. Job rows pass `actingAsUserId` into `appendAuditEvent` when the queued run has one. Unattended rows set `details.systemActor` to the job name plus environment.
- Assistant: `assistant.connect`, `assistant.disconnect`, `assistant.mcp`, `assistant.api`. A verified assistant-token denial stays `LOGIN_FAILURE` with `details.via = assistant_bearer`. `bad_token` writes at most one such row per IP per minute. `actingAsUserId` is null. Details carry the grant slug and a reason, never a token. An inner composed request writes no `assistant.api` row and no `assistant.mcp` row. The one exception is the org-context denial on that composed request: `ACCESS_DENIED` or `CROSS_ORG_DENIED`. A successful tool call writes one `assistant.mcp` from the outer `POST /mcp`, using the effective org of the first composed call that completed, and omits `details.result`. A finished tool error writes one `assistant.mcp` row with `details.result` set to `error`. A cross-org denial also writes one `assistant.mcp` row with `details.result` set to `denied` and `details.effectiveOrgSlug` set to the org that stayed bound. A tool call whose composed principal or slug is missing returns an internal-error tool result and writes no `assistant.mcp` row. A direct allowlisted GET writes `assistant.api`. Confirmed agent mutations stamp `details.confirmed = true`, `details.stateFingerprint`, and `details.payloadHash` from a server-private WeakMap on every entity audit row (stripping caller-supplied copies). Lossless structured `before` / `after` diffs are recorded on org updates, `grant-practice-wide`, template apply (`FEATURE_OVERRIDE_UPDATED` per changed org), and reporting-hours writes.

### 8.5 Reads

Access-change history for a user is served by `GET /api/users/:slug/access-history`, and platform-wide security-event summaries and paginated event listings (denials, impersonation, assistant writes, and access changes — never exposing `details` payloads, PHI action rows, or patient IDs) are served to Platform operators by `GET /api/operator/security-events/summary` and `GET /api/operator/security-events`. Both use the shared keyset-paginated `queryAuditLogs` repository helper backed by the `(action, created_at)` index in addition to the indexes below. There is still no general-purpose `GET /api/audit-logs` route; broader ad-hoc queries run against `audit_log`. Indexes on `audit_log` (see §2.6) include:

- "what did user X do" — `(actor_user_id, created_at)`
- "who touched resource Y" — `(resource_type, resource_id, created_at)`
- "everything in org Z" — `(actor_org_id, created_at)` and `(effective_org_id, created_at)`
- "who acted on behalf of user Y" — `(acting_as_user_id, created_at)`

---

## 9. API surface map

All `/api/*` routes are mounted behind the **principal → impersonation → org-context** middleware stack in [apps/api/src/app.ts](../apps/api/src/app.ts). All `/auth/*` and `/health*` routes are mounted outside it.

### 9.1 Public

| Method | Path                  | Purpose                                              |
| ------ | --------------------- | ---------------------------------------------------- |
| GET    | `/health`, `/healthz` | Liveness + DB ping                                   |
| POST   | `/auth/initiate`      | Email-first IdP routing (rate-limited, time-uniform) |
| GET    | `/auth/callback`      | OAuth code exchange, session creation                |

### 9.2 Authenticated (any role)

| Method | Path                  | Purpose                                                |
| ------ | --------------------- | ------------------------------------------------------ |
| GET    | `/auth/session`       | `{ principal, impersonation }` for the current session |
| POST   | `/auth/token/refresh` | Rotate Cognito tokens                                  |
| POST   | `/auth/logout`        | Revoke + destroy session                               |

All `/api/me/*` routes sit behind the same `/api` principal + impersonation + org-context stack as other authenticated APIs.

| Method | Path                                 | Purpose                                                                                       |
| ------ | ------------------------------------ | --------------------------------------------------------------------------------------------- |
| GET    | `/api/me`                            | Session principal plus optional `impersonation` block for the SPA banner                      |
| GET    | `/api/me/orgs`                       | Caller's active org memberships (org switcher / login picker)                                 |
| POST   | `/api/me/active-org`                 | Body `{ orgSlug }` — sets `session.activeOrgId`; audits `ACTIVE_ORG_CHANGED`                  |
| GET    | `/api/me/feature-access`             | `{ features, decisions }` for the acting user's own org                                       |
| GET    | `/api/me/impersonate/candidates`     | Operator only — paginated user search in a selected org                                       |
| POST   | `/api/me/impersonate`                | Operator only — start impersonation (`{ userId }`); sets session field                        |
| DELETE | `/api/me/impersonate`                | Operator or impersonated session — stop impersonation                                         |
| GET    | `/api/me/assistant-grant`            | Cookie session. `{ enabled: false }` when the flag is off; otherwise status and setup details |
| POST   | `/api/me/assistant-grant/disconnect` | Revoke the caller's assistant grant. 404 when the flag is off; 204 when on                    |

Assistant browser, token, discovery, and MCP routes are outside `/api`. They are listed in [Assistant MCP — architecture](assistant-mcp-architecture.md). While `platform.assistant_mcp` is off they answer 404, except the GET above.

### 9.3 Org administration (`requireFeature` — `org-admin.users.manage` / `org-admin.locations.manage`)

| Method               | Path                                                        | Purpose                                                                                                |
| -------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| GET                  | `/api/users/invite-eligible-orgs`                           | Orgs eligible for invite by email domain (shared auth domains)                                         |
| GET                  | `/api/users/invite-domains`                                 | Active auth domains the effective org may invite onto                                                  |
| GET                  | `/api/users/location-options`                               | Work-location labels (`{ id, slug, name, deactivatedAt }`) for user pickers (`org-admin.users.manage`) |
| POST                 | `/api/users/invite-from-ehr`                                | Invite unmatched EHR staff (`ehrUserSlug`) as an `invited` user                                        |
| GET / POST           | `/api/users`                                                | List / invite users in `effectiveOrg` (by membership)                                                  |
| GET / PATCH / DELETE | `/api/users/:slug`                                          | Read / update / soft-delete a user                                                                     |
| GET / POST           | `/api/users/:slug/memberships`                              | List / add org memberships for a user visible in `effectiveOrg`                                        |
| PATCH / DELETE       | `/api/users/:slug/memberships/:orgSlug`                     | Update flags / deactivate a membership (409 if home org)                                               |
| GET / POST           | `/api/users/:slug/memberships/:orgSlug/feature-assignments` | List / grant per-person regular-Network feature assignments (no self-assignment)                       |
| PATCH                | `/api/feature-assignments/:slug`                            | Update assigned practices on an active assignment (no self-assignment)                                 |
| POST                 | `/api/feature-assignments/:slug/revoke`                     | Soft-revoke a feature assignment (idempotent)                                                          |
| GET                  | `/api/users/:slug/access`                                   | Effective per-hat access and plain-language reasons (admin-scoped)                                     |
| GET                  | `/api/users/:slug/access-history`                           | Paginated access-change history for a user (admin-scoped)                                              |
| GET                  | `/api/orgs/:slug/feature-holders`                           | Who holds each feature (or a specific feature / practice) in an administered org                       |
| GET / POST           | `/api/locations`                                            | List / create locations in `effectiveOrg`                                                              |
| GET / PATCH / DELETE | `/api/locations/:slug`                                      | Read / update / soft-delete a location                                                                 |

### 9.4 Platform operator routes (`requireOperator`)

These routes require a **platform operator** (see §6.1). They are **not** gated by customer feature keys.

| Method               | Path                                           | Purpose                                                                        |
| -------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------ |
| GET / POST           | `/api/orgs`                                    | List / create orgs                                                             |
| GET / PATCH / DELETE | `/api/orgs/:slug`                              | Read / update / soft-delete                                                    |
| GET                  | `/api/orgs/:slug/relationships`                | Edges incident to this org                                                     |
| GET / POST           | `/api/orgs/:orgSlug/auth-domains`              | List / create auth domains for an org                                          |
| GET / PATCH / DELETE | `/api/auth-domains/:slug`                      | Read / update / soft-delete                                                    |
| GET / POST           | `/api/auth-domains/:slug/memberships`          | List / add co-tenant org memberships                                           |
| GET                  | `/api/auth-domains/:slug/users`                | Users whose email domain matches this auth domain (cross-org roster)           |
| PUT                  | `/api/users/:slug/home-org`                    | Move a user's home org (operator only; target must be an affiliated co-tenant) |
| PATCH / DELETE       | `/api/auth-domains/:slug/memberships/:orgSlug` | Update JIT flags / remove co-tenant                                            |
| POST                 | `/api/auth-domains/:slug/verify`               | DNS-verify and provision                                                       |
| GET / POST           | `/api/org-relationships`                       | List / create relationships                                                    |
| GET / PATCH / DELETE | `/api/org-relationships/:slug`                 | Read / update / soft-delete (every context sets `deactivated_at`)              |

`GET /api/auth-domains` exists as a placeholder that returns `[]`; per-org listing via `GET /api/orgs/:orgSlug/auth-domains` is the supported surface today.

### 9.5 Internal maintenance (`requireOperator`)

| Method | Path                                       | Purpose                             |
| ------ | ------------------------------------------ | ----------------------------------- |
| POST   | `/api/internal/auth-domains/reconcile`     | List rows that drifted from Cognito |
| GET    | `/api/internal/feature-access/defaults`    | Read global feature defaults        |
| PUT    | `/api/internal/feature-access/defaults`    | Upsert defaults                     |
| DELETE | `/api/internal/feature-access/defaults`    | Clear all default rows              |
| GET    | `/api/orgs/:slug/feature-access/overrides` | Read per-org overrides              |
| PUT    | `/api/orgs/:slug/feature-access/overrides` | Upsert per-org overrides            |
| DELETE | `/api/orgs/:slug/feature-access/overrides` | Clear overrides for one org         |

**Source:** [apps/api/src/routes/](../apps/api/src/routes/), [apps/api/src/controllers/](../apps/api/src/controllers/).

---

## 10. Configuration & runtime

### 10.1 Environment variables

All env reads go through [apps/api/src/config/env.ts](../apps/api/src/config/env.ts). Required variables throw at startup if missing.

| Variable                                                      | Required                                | Default                                   | Used for                                                                                                                                  |
| ------------------------------------------------------------- | --------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `AWS_REGION` (or `AWS_DEFAULT_REGION`)                        | no                                      | `us-east-2`                               | All AWS SDK clients                                                                                                                       |
| `COGNITO_USER_POOL_ID`                                        | yes                                     | —                                         | JWKS URL, IdP CRUD                                                                                                                        |
| `COGNITO_APP_CLIENT_ID`                                       | yes                                     | —                                         | OAuth `client_id`, JWT `aud` claim                                                                                                        |
| `COGNITO_OAUTH_BASE_URL`                                      | yes                                     | —                                         | Authorize / token / revoke endpoints, no path                                                                                             |
| `QUIVER_ENV` (or `ENV_NAME`)                                  | no                                      | `dev`                                     | Secrets Manager name prefix                                                                                                               |
| `API_PUBLIC_BASE_URL`                                         | no                                      | `http://localhost:3000`                   | `redirect_uri`, cookie defaults                                                                                                           |
| `SPA_BASE_URL`                                                | no                                      | `http://localhost:3001`                   | Default `next`                                                                                                                            |
| `AUTH_REDIRECT_HOST_ALLOWLIST`                                | no                                      | `localhost,localhost:3000,localhost:3001` | `next` validation                                                                                                                         |
| `AUTH_DEFAULT_NEXT_PATH`                                      | no                                      | `/`                                       | Fallback `next` path                                                                                                                      |
| `SESSION_COOKIE_NAME`                                         | no                                      | `quiver.sid`                              | Session cookie                                                                                                                            |
| `SESSION_COOKIE_DOMAIN`                                       | no                                      | unset                                     | Session cookie `Domain` attr                                                                                                              |
| `SESSION_SECRET`                                              | conditional                             | —                                         | If ≥ 32 chars, used directly; otherwise loaded from Secrets Manager                                                                       |
| `COGNITO_APP_CLIENT_SECRET`                                   | conditional                             | —                                         | Used only when the app client is confidential and Secrets Manager is unavailable                                                          |
| `COGNITO_ASSISTANT_APP_CLIENT_ID`                             | no                                      | unset                                     | Fallback assistant Cognito app client id when the assistant secret has no id. Unset, with no secret id, skips assistant-client IdP attach |
| `COGNITO_ASSISTANT_APP_CLIENT_SECRET`                         | conditional                             | —                                         | Local fallback for the assistant client secret                                                                                            |
| `ASSISTANT_OAUTH_REDIRECT_URIS`                               | no                                      | empty                                     | Exact https connector redirect allowlist, `uri\|Display Name`, comma-separated. Empty allows no connector. Validated at boot              |
| `PLATFORM_ASSISTANT_MCP`                                      | no                                      | unset                                     | Exact `true` or `false` overrides the platform setting. Anything else is ignored                                                          |
| `AUTH_SYSTEM_AUDIT_ORG_ID`                                    | no                                      | `1`                                       | `actor_org_id` for pre-login audit rows                                                                                                   |
| `TRUST_PROXY`                                                 | no                                      | unset                                     | When `1`/`true`, sets Express `trust proxy` to `1`                                                                                        |
| `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` / `DB_NAME` | yes (in production via Secrets Manager) | —                                         | TypeORM connection                                                                                                                        |
| `APP_FIELDS_KMS_KEY_ARN`                                      | yes                                     | —                                         | Per-environment app-fields CMK for org-scoped encrypted columns (ADR-0005)                                                                |

### 10.2 Secrets Manager paths

Names are constructed by static helpers on [SecretsLoader](../apps/api/src/services/secrets/SecretsLoader.ts):

| Helper                                     | Name template                               | Contents                                                         |
| ------------------------------------------ | ------------------------------------------- | ---------------------------------------------------------------- |
| `secretNameDbCredentials(env)`             | `quiver/{env}/db-credentials`               | DB user / password (JSON)                                        |
| `secretNameSessionSecret(env)`             | `quiver/{env}/session-secret`               | Express session signing secret                                   |
| `secretNameCognitoAppClient(env)`          | `quiver/{env}/cognito-app-client`           | `{ clientId, clientSecret }` JSON                                |
| `secretNameCognitoAssistantAppClient(env)` | `quiver/{env}/cognito-assistant-app-client` | Assistant client `{ clientId, clientSecret }` JSON. Central CMK. |

Only **system-wide** secrets live here. There is deliberately no helper for a per-org or per-auth-domain name: org-scoped values (OIDC client secrets, EHR bearer tokens, portal passwords) are encrypted columns instead — see [Secrets and encryption](secrets-and-encryption.md).

`SecretsLoader` caches values in-process for 5 minutes (configurable). Call `clearCache()` after a rotation, or pass `forceRefresh: true` per call.

### 10.3 AWS resources used at runtime

- **Cognito User Pool** — single pool per environment. Holds the central App Client and one IdP per active non-native auth domain. Region-locked to `us-east-2` / `us-west-2` for HIPAA workloads (per [../AWS_ARCHITECTURE.md](../AWS_ARCHITECTURE.md) §4).
- **Secrets Manager** — session secret, DB credentials, Cognito app client. System-wide values only.
- **KMS** — Customer Managed Key (see [../AWS_ARCHITECTURE.md](../AWS_ARCHITECTURE.md) §3) protects S3-stored audit-trail copies (CloudTrail). The application's database encryption is the RDS / Aurora KMS key. A separate per-environment **app-fields** key backs the encrypted columns, including each auth domain's OIDC client secret.
- **DNS (public)** — read-only TXT lookups against the customer's domain at `_quiver-verify.<domain>` (no AWS resource).

### 10.4 Identity (IAM)

The API runs under an ECS task role; there are no IAM users or static access keys. The role's permissions are the union of:

- `cognito-idp:DescribeUserPool`, `cognito-idp:CreateIdentityProvider`, `UpdateIdentityProvider`, `DeleteIdentityProvider`, `DescribeIdentityProvider`, `ListIdentityProviders` on the configured user pool.
- `cognito-idp:InitiateAuth` (used for refresh-token flow when the app client is confidential).
- `secretsmanager:GetSecretValue` on the system-wide name patterns above. The role no longer needs `CreateSecret` or `PutSecretValue`: nothing in a request path writes a secret any more.
- `kms:Encrypt`, `kms:Decrypt`, `kms:DescribeKey` on the per-environment app-fields key, subject to the required encryption context.
- Standard logging permissions to CloudWatch Logs.

Reference policy fragment: [../docs/iam/api-task-role.policy.json](iam/api-task-role.policy.json).

### 10.5 Platform settings

Non-secret **global operational tunables** live in the `platform_setting` table (`setting_key` PK, plaintext `value_json`). Operators administer them at **Platform admin → Platform settings** via:

| Method   | Path                              | Effect                                                                                        |
| -------- | --------------------------------- | --------------------------------------------------------------------------------------------- |
| `GET`    | `/api/internal/platform-settings` | Effective values, per-key `sources` (`env` \| `database` \| `default`), and `rejectedSources` |
| `PUT`    | `/api/internal/platform-settings` | Replace every catalog key in the DB                                                           |
| `DELETE` | `/api/internal/platform-settings` | Clear all rows (revert to env / catalog defaults)                                             |

All three routes require `requireOperator()`. Audit actions: `platform_setting.updated`, `platform_setting.cleared` (`resourceType: platform_setting`, `resourceId: 0`). Audit `details` carry `{ mode, changes, envOverriddenKeys }`. `changes` is the **stored** (DB or catalog-default) before/after per key, so a write that environment is currently shadowing is still recorded. `envOverriddenKeys` lists keys that remain env-sourced after the write.

**Resolution precedence per key:** (1) environment variable when it is set and, for a json key, schema-valid, (2) a schema-valid DB row, (3) catalog default in `@quiver/types`. An invalid json environment value is not an override. Suno and json overrides are read in `config/env.ts`. The NOAH ES integer readers still read `process.env` inside the settings service. That is existing debt; new keys use `config/env.ts`.

**Cache:** in-process, default **60 seconds**, busted on successful PUT/DELETE in the writing task. With more than one ECS task, other tasks converge within the TTL — accepted tradeoff. An in-flight CDR harvest finishes on the values it started with.

**Storage boundary:** `value_json` is plaintext and operator-visible on purpose. Secrets never belong here — system-wide secrets stay in Secrets Manager (§10.2); org-scoped secrets stay in KMS-encrypted columns (ADR-0005 / [Secrets and encryption](secrets-and-encryption.md)). Scalar keys are strings, numbers, or booleans. Json keys are closed, non-secret objects. Each json key names a Zod schema used for the write, the environment override, and the database read. `bullseye.defaultChart` is `{ rings, breakpoints }`. A row or environment value that fails that schema is rejected: the effective value falls back, `rejectedSources` lists `database` and/or `env`, and the raw rejected value is neither returned nor copied into audit details. Audit `before` for a rejected row is `{ invalid: true, reason: 'schema' }`.

The catalog includes the Suno API client tunables, background-work and NOAH ES tunables, `bullseye.defaultChart`, and the boolean `platform.assistant_mcp` (default false). `getAssistantMcp()` does not use the 60-second cache: an exact `true` or `false` environment value wins, otherwise the database row, otherwise the catalog default. Scalar keys stay schema-less on read. A json catalog entry requires a schema.

---

## 11. Operational error model

All structured error responses are RFC 7807 Problem Details JSON. The full type vocabulary is in [apps/api/src/middleware/problemJson.ts](../apps/api/src/middleware/problemJson.ts):

| Type URI                           | Status range | Meaning                                                                           |
| ---------------------------------- | ------------ | --------------------------------------------------------------------------------- |
| `/problems/auth-required`          | 401          | No session, deactivated session, or missing credentials                           |
| `/problems/forbidden`              | 403          | Authenticated but role check failed                                               |
| `/problems/cross-org-denied`       | 403          | `X-Org-Context` resolution failed                                                 |
| `/problems/active-org-unavailable` | 403          | The customer's chosen organization is no longer a live membership                 |
| `/problems/phi-restricted-context` | 403          | PHI route blocked (`requirePhiAccess`); see §6.1                                  |
| `/problems/bad-request`            | 400          | Body or query failed validation                                                   |
| `/problems/conflict`               | 409          | Duplicate slug / email / relationship                                             |
| `/problems/not-found`              | 404          | Resource missing or hidden                                                        |
| `/problems/upstream-error`         | 502          | Cognito or other upstream failed; DB rolled back                                  |
| `/problems/domain-not-allowed`     | 422          | User email domain not in this org's active auth domains                           |
| `/problems/invalid-role`           | 422          | e.g. `is_provider` set for an org that is neither a practice nor a practice group |
| `/problems/holding-cycle`          | 409          | Proposed `holding` edge would create a cycle in the network hierarchy             |

Common preset responses (DRY) are in [apps/api/src/middleware/problemFactories.ts](../apps/api/src/middleware/problemFactories.ts) (`problems.orgNotFound`, `problems.duplicateEmail`, `problems.domainNotAllowed`, `problems.relationshipExists`, `problems.invalidRole`, `problems.holdingCycle`).

The `Content-Type` of every problem response is `application/problem+json`.

---

## 12. Known limitations

These are factual gaps in the current implementation, not aspirational items.

- **No general audit-log read API.** Per-user access history is exposed via `GET /api/users/:slug/access-history` (backed by `queryAuditLogs`), while broader `audit_log` queries still use SQL until a global `GET /api/audit-logs` surface is added. The four indexes are sized for that future surface.
- **`GET /api/auth-domains` returns `[]`.** Per-org listing via `GET /api/orgs/:orgSlug/auth-domains` is the supported surface; a global list endpoint is reserved for future pagination.
- **Cross-org context senders.** `X-Org-Context` is honored by the API and audited on denial. Senders today: (1) platform operators browsing `/admin/orgs/:slug/...` (URL-driven; session hydration uses the same admin slug via `useAdminOrgContext`); (2) customer Clinical Review and Bullseye Viewer via the portfolio practice gate (`ClinicalPracticeProvider` → `useOrgContext`). There is **no** global customer act-as and **no** IWMS header — those surfaces keep the Network hat and use `ownerPracticeSlug` / `resolveOpsScope` instead. Impersonation remains separate.
- **Cognito sync is synchronous and best-effort.** There is no background queue or scheduled reconciler. The reconcile endpoint and the boot-time stderr warning are the drift signals; remediation is manual.
- **No retry on Cognito write failures.** A failed `CreateIdentityProvider` reverts the row to `verified` and audits `COGNITO_SYNC_FAILED`. The admin must call `POST /api/auth-domains/:slug/verify` again to retry.
- **Boot repair of app-client identity providers is a read-then-write.** Two API tasks starting together, or a boot during verify, can overwrite one update. Drift shows the loss, and the next boot or Reconcile repairs it.
- **Org deactivation soft-deletes incident relationship edges.** Reactivation does not restore them. The last-BA 400 still applies only when an operator deletes the relationship itself.
- **Email-domain enforcement applies only at user creation.** A subsequent change to an org's auth domains does not retroactively invalidate existing users.
- **Audit-log retention is not enforced by the application.** Retention is governed at the AWS layer (CloudTrail S3 lifecycle rules); the application does not delete or archive `audit_log` rows.
- **Refresh-token reuse is detected only via Cognito's response.** If `refreshWithRefreshToken` fails, the session keeps its (now-stale) refresh token until the next attempt. Logout still clears it.
- **JIT provisioning does not import group or role memberships.** JIT-created users always start with `is_admin = false` and no location assignments. Admins must manually promote a JIT user or assign locations after their first login.
- **Existing Cognito IdPs lack `AttributeMapping` until next PATCH.** IdPs created before the `AttributeMapping` change (migration 1745644800005) will not have email/name claims mapped. Trigger a `PATCH /api/auth-domains/:slug` update to backfill, or JIT will fail with `id_token_missing_email` for those providers.

---

_End of architectural reference. For day-to-day operations and plain-language terminology for organizations and relationships, see the [Identity & Authentication — Operations & Admin Guide](identity-and-auth-operations.md)._
