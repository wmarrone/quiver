---
name: Principals and Auth Plan
overview: Architectural source of truth for the core data models (Organization, User, Location, AuthDomain, OrgRelationship), SSO authentication flows via Cognito, authorization policies including cross-org access, admin screens for platform and org-level management, and required AWS integrations. Implementation is split across plans 02-13 - see "Implementation index" at the bottom of this document.
todos: []
isProject: false
---

# Principals, Auth Domains & Authentication

## Scope

This plan covers the foundational "who and how" of Quiver: the core identity entities, their relationships, how users authenticate via external SSO (brokered by Cognito), and the admin tooling to manage it all. It does **not** cover patient data, clinical workflows, or detailed RBAC policies beyond the initial fixed role set.

---

## 1. Data Models

### 1.1 Entity Relationship Overview

```mermaid
erDiagram
    Org ||--o{ User : employs
    Org ||--o{ Location : has
    Org ||--o{ AuthDomain : "authenticates via"
    Org ||--o{ OrgRelationship : "source of"
    Org ||--o{ OrgRelationship : "target of"
    OrgRelationship }o--|| RelationshipContext : "typed by"
    User }o--|| Org : "belongs to"
```

### 1.2 Org

The foundational entity. Everything is scoped to an org.

| Column | Type | Notes |
|---|---|---|
| `id` | `int` AUTO_INCREMENT | Internal PK, never exposed |
| `slug` | `varchar(24)` UNIQUE | Public identifier (opaque, CSPRNG-generated, lowercase alphanumeric) |
| `name` | `varchar(255)` | Display name |
| `type` | `tinyint` | See **Org Types** below |
| `is_hipaa_ce` | `boolean` | `true` if this org is a HIPAA covered entity |
| `deactivated_at` | `datetime` NULL | NULL = active; set to timestamp when deactivated (soft delete) |
| `created_at` | `datetime` | |
| `updated_at` | `datetime` | |

**Org Types** -- stored as `tinyint` in the DB. A shared TS constant (`ORG_TYPES`) maps each numeric code to a `{ code, name, description }` object. Adding a new type requires a code change only (no migration needed for the column itself).

| Code | Key | Name |
|---|---|---|
| 0 | `platform` | Platform (the Quiver operator org) |
| 1 | `network` | Network (a network of orgs operating under shared governance or branding) |
| 2 | `aud_practice` | Audiology Practice |
| 3 | `ent_practice` | ENT Practice |
| 4 | `buying_group` | Buying Group |
| 5 | `support_service` | Support Service |
| 6 | `franchisor` | Franchisor |

**Indexes:** `slug` (unique), `type`, `deactivated_at`.

### 1.3 OrgRelationship

Models the directed many-to-many graph between orgs. Direction matters: `source_org` acts upon or has authority over `target_org` in hierarchical contexts.

| Column | Type | Notes |
|---|---|---|
| `id` | `int` AUTO_INCREMENT | Internal PK |
| `slug` | `varchar(24)` UNIQUE | Public identifier |
| `source_org_id` | `int` FK | The org that "has" the relationship (e.g. parent, vendor, franchisor) |
| `target_org_id` | `int` FK | The org that is acted upon (e.g. child practice, client) |
| `context` | `tinyint` | See **Relationship Contexts** below |
| `is_hipaa_ba` | `boolean` | `true` if the source org is acting as a HIPAA business associate to the target org in this relationship |
| `deactivated_at` | `datetime` NULL | NULL = active; set to timestamp when deactivated |
| `metadata` | `json` | Optional context-specific data (contract dates, notes, etc.) |
| `created_at` | `datetime` | |
| `updated_at` | `datetime` | |

**Relationship Contexts** -- stored as `tinyint` in the DB. A shared TS constant (`RELATIONSHIP_CONTEXTS`) maps each numeric code to a `{ code, name, description, isHierarchical }` object. The `isHierarchical` flag is part of the constant so both API and client can reason about authority semantics without scattering logic.

| Code | Key | Name | Hierarchical | Typical source org type |
|---|---|---|---|---|
| 0 | `owner` | Owner | Yes | (any) |
| 1 | `franchise` | Franchise | Yes | `franchisor` |
| 2 | `support_service` | Support Service | Yes | `support_service` |
| 3 | `buying_group` | Buying Group | Yes | `buying_group` |
| 4 | `vendor` | Vendor | No | (any) |
| 5 | `partner` | Partner | No | (any) |

**HIPAA BA tracking:** The `is_hipaa_ba` flag lives on the relationship (not the org) because an org may act as a business associate to one covered entity but not another. For example, a support services org might be a BA for Practice A but have a non-HIPAA vendor relationship with Buying Group B.

**Constraint:** `UNIQUE(source_org_id, target_org_id, context)` -- only one relationship of a given context between the same pair.

**Indexes:** `(source_org_id, deactivated_at)`, `(target_org_id, deactivated_at)`, `context`.

### 1.4 AuthDomain

Maps an email domain to an organization and its Cognito IdP configuration. An organization can have multiple auth domains (even on different providers).

| Column | Type | Notes |
|---|---|---|
| `id` | `int` AUTO_INCREMENT | Internal PK |
| `slug` | `varchar(24)` UNIQUE | Public identifier |
| `org_id` | `int` FK | Owning organization |
| `domain` | `varchar(255)` UNIQUE | Email domain (e.g. `acmehearing.com`) |
| `provider_type` | `varchar(30)` | `google_workspace`, `microsoft_entra`, `cognito_native`, `saml_generic`, `oidc_generic` |
| `cognito_idp_name` | `varchar(255)` | The IdP identifier configured in the Cognito User Pool |
| `provider_config` | `json` | Provider-specific metadata (SAML metadata URL, OIDC client ID, attribute mappings, etc.) |
| `deactivated_at` | `datetime` NULL | NULL = active; set to timestamp when deactivated |
| `created_at` | `datetime` | |
| `updated_at` | `datetime` | |

**Constraint:** `domain` is globally unique -- a domain can only belong to one org. This is essential for unambiguous email-first routing.

**Indexes:** `domain` (unique), `(org_id, deactivated_at)`.

### 1.5 User

A user is identified by email and belongs to exactly one org. Cross-org data access is derived from org relationships, not user-level membership.

| Column | Type | Notes |
|---|---|---|
| `id` | `int` AUTO_INCREMENT | Internal PK |
| `slug` | `varchar(24)` UNIQUE | Public identifier |
| `email` | `varchar(255)` UNIQUE | Primary identifier, matches auth domain |
| `first_name` | `varchar(100)` | |
| `last_name` | `varchar(100)` | |
| `org_id` | `int` FK | Home org |
| `is_admin` | `boolean` | Default `false`. Admins can manage their org's users, locations, and settings. Users in the `platform` org type with `is_admin = true` are platform admins with full system access. |
| `cognito_sub` | `varchar(255)` UNIQUE NULL | Cognito user pool `sub` claim, populated on first login |
| `deactivated_at` | `datetime` NULL | NULL = active; set to timestamp when deactivated |
| `last_login_at` | `datetime` NULL | |
| `created_at` | `datetime` | |
| `updated_at` | `datetime` | |

**Admin model:** The two-tier admin system is derived from `is_admin` + the user's org type:

- **Platform admin** = `is_admin: true` + org type `platform` -- full system access across all orgs
- **Org admin** = `is_admin: true` + any other org type -- manages own org's users, locations, settings
- **Regular user** = `is_admin: false` -- standard access within own org; cross-org access derived from org relationships

**Indexes:** `email` (unique), `cognito_sub` (unique), `(org_id, deactivated_at)`.

### 1.6 Location

A physical or virtual place where an org operates.

| Column | Type | Notes |
|---|---|---|
| `id` | `int` AUTO_INCREMENT | Internal PK |
| `slug` | `varchar(24)` UNIQUE | Public identifier |
| `org_id` | `int` FK | Owning org |
| `name` | `varchar(255)` | |
| `type` | `varchar(20)` | `physical` or `virtual` |
| `address_line1` | `varchar(255)` NULL | |
| `address_line2` | `varchar(255)` NULL | |
| `city` | `varchar(100)` NULL | |
| `state` | `varchar(50)` NULL | |
| `postal_code` | `varchar(20)` NULL | |
| `country` | `varchar(2)` | ISO 3166-1 alpha-2, default `US` |
| `phone` | `varchar(20)` NULL | |
| `deactivated_at` | `datetime` NULL | NULL = active; set to timestamp when deactivated |
| `created_at` | `datetime` | |
| `updated_at` | `datetime` | |

**Indexes:** `slug` (unique), `(org_id, deactivated_at)`.

### 1.7 AuditLog

Append-only log for security-sensitive admin actions. Required for HIPAA compliance.

| Column | Type | Notes |
|---|---|---|
| `id` | `bigint` AUTO_INCREMENT | Internal PK |
| `actor_user_id` | `int` NULL FK | Who performed the action (null for system actions) |
| `actor_org_id` | `int` FK | Org context of the actor |
| `action` | `varchar(50)` | e.g. `org.create`, `user.deactivate`, `auth_domain.create` |
| `resource_type` | `varchar(50)` | e.g. `organization`, `user`, `auth_domain` |
| `resource_id` | `int` | Internal ID of affected resource |
| `details` | `json` | Before/after snapshot or relevant context |
| `ip_address` | `varchar(45)` | |
| `created_at` | `datetime` | Immutable timestamp |

**No UPDATE or DELETE operations** on this table. Retention policy TBD.

**Indexes:** `(actor_user_id, created_at)`, `(resource_type, resource_id, created_at)`, `(actor_org_id, created_at)`.

---

## 2. Authentication Architecture

### 2.0 Account, Region, and Service Placement

All identity and auth workloads are PHI-adjacent and run in the **`AA-HIPAA-Production`** account (`3680...`) under the `HIPAARegionRestriction` SCP.

| Service | Placement |
|---|---|
| Cognito User Pool | `us-east-2`, HIPAA-Prod |
| Aurora MySQL | `us-east-2`, HIPAA-Prod, Multi-AZ |
| ECS Fargate (API) | `us-east-2`, HIPAA-Prod, private subnets |
| Secrets Manager | `us-east-2`, HIPAA-Prod |
| ACM cert for Cognito auth domain | `us-east-1` (CloudFront metadata only — no PHI flows through us-east-1; see 2.1) |

**CloudTrail coverage:** All Cognito/IAM/KMS API calls are automatically captured by the org-wide `AA-Org-Trail` and stored in `aa-central-audit-logs-2026` (Security-Audit account, CMK-encrypted). This is separate from the application `audit_log` table — see Section 7.4.

**DR:** Single-region (`us-east-2`) multi-AZ for v1. Cross-region warm standby (`us-west-2`) is ADR-deferred — see Section 10.

---

### 2.1 Cognito Topology

- **Single User Pool** for all of Quiver, provisioned in `us-east-2` (HIPAA-Prod account)
- **Multiple Identity Providers** configured in the pool (one per AuthDomain record)
- **App Clients**: one per application surface (web app, Chrome extension, future surfaces); not per-organization
- **AWS Managed Login** on a custom auth domain (e.g., `auth.<brand>.com`). AWS Managed Login is the customizable, branded successor to Cognito Hosted UI and supports the email-first domain-routing UX required. A custom auth domain requires an ACM certificate provisioned in `us-east-1` (a Cognito requirement because the login pages are fronted by CloudFront); this is acceptable in the HIPAA-Prod account because **no PHI or PII traffic flows through `us-east-1`** — the cert is CloudFront configuration metadata only, while the user pool, tokens, IdP assertions, and all admin API calls remain in `us-east-2`.
- **VPC connectivity:** Fargate tasks reach the Cognito control-plane (`cognito-idp`) via a **VPC interface endpoint** in the API private subnets. No NAT gateway egress is needed for Cognito API calls. See Section 9.4 for the full endpoint list.

### 2.2 Sign-in Flow

```mermaid
sequenceDiagram
    participant U as User
    participant App as React App
    participant API as Express API
    participant DB as Aurora MySQL
    participant Cog as Cognito
    participant IdP as External IdP

    U->>App: Enter email address
    App->>API: POST /auth/initiate (email)
    API->>DB: SELECT from auth_domain WHERE domain = extracted_domain
    DB-->>API: AuthDomain record (provider_type, cognito_idp_name, org_id)

    alt Federated SSO (Google / Microsoft / other)
        API-->>App: { method: "federated", authorizationUrl, idpHint }
        App->>Cog: Redirect to Cognito authorize endpoint with idp_identifier hint
        Cog->>IdP: SAML or OIDC redirect to external IdP
        IdP-->>Cog: Assertion / token response
        Cog-->>App: Redirect to callback URL with authorization code
    else Cognito Native (email/password)
        API-->>App: { method: "native" }
        App->>App: Show password form
        App->>Cog: Cognito SDK InitiateAuth (USER_PASSWORD_AUTH or SRP)
        Cog-->>App: Tokens
    end

    App->>API: POST /auth/callback (authorization code or tokens)
    API->>Cog: Verify / exchange tokens
    Cog-->>API: Validated JWT (sub, email, claims)
    API->>DB: Lookup User by email, verify not deactivated, update cognito_sub + last_login_at
    API-->>App: Set session cookie, return user context (org slug, is_admin, accessible orgs)
```

**Key behaviors:**

- **Domain not found**: Return an error indicating the email domain is not configured. Do not reveal whether the domain exists in the system to unauthenticated callers (return a generic "check your email" or similar depending on UX decision).
- **User not found**: After successful Cognito auth, if no matching User record exists in Aurora, reject the login. Users must be pre-provisioned by an admin. JIT provisioning is a future enhancement.
- **User deactivated**: If the User record has a non-null `deactivated_at`, reject the login with appropriate error.
- **`cognito_sub` linking**: On first successful login, persist the Cognito `sub` on the User record. On subsequent logins, validate that the `sub` matches. This prevents email reassignment attacks.

### 2.3 Express Integration

- **Passport.js** with `passport-openidconnect` strategy for federated flows and `passport-custom` for Cognito-native token validation
- **AWS SDK authentication:** All AWS SDK calls (Cognito, Secrets Manager) authenticate via the **ECS task role** attached to the Fargate task definition. No IAM users, no static access keys, and no credentials baked into the container image (IAM Identity Center governs AWS console/CLI access separately — see Section 7.5).
- **Secrets at runtime:** Session secret, Cognito app client secret, DB credentials, and per-IdP client secrets are read at task startup from **AWS Secrets Manager** (CMK-encrypted). They are injected into the Express process via the ECS secrets injection mechanism, never stored in environment variables baked into the image or passed through GitHub Actions.
- **Session store**: Express sessions backed by Aurora (or Redis if latency requires it — ADR candidate). Session contains `userId`, `orgId`, `orgType`, `isAdmin`, `cognitoSub`.
- **Auth middleware**: Validates session on every API request. Extracts `orgId`, `orgType`, and `isAdmin` into `req.principal` for downstream use.
- **Token refresh**: Cognito refresh tokens stored server-side (never sent to client). Middleware transparently refreshes expired access tokens.

### 2.4 Logout

- Clear Express session
- Revoke Cognito refresh token via `RevokeToken` API
- Redirect to Cognito logout endpoint (which handles IdP logout if supported)

### 2.5 Auth Surface Hardening

- **Rate limiting:** `/auth/initiate` must be rate-limited per source IP and per email domain (e.g., 10 requests/minute per IP). Apply at the ALB WAF layer and/or Express middleware.
- **Timing uniformity:** Responses for "domain not found", "no user record", and other pre-auth failure cases must use uniform response timing to prevent enumeration of configured domains and provisioned users.
- **User existence opacity:** `/auth/initiate` MUST NOT reveal whether a User row exists in Aurora. Return the same generic response for both "domain configured but user not provisioned" and "domain not configured".

---

## 3. Authorization Model

### 3.1 Within-Org Access

Two-tier admin gating. Middleware checks `req.principal.isAdmin` and `req.principal.orgType` to determine access.

| Principal | Org's own data | Admin functions |
|---|---|---|
| Platform admin (`is_admin` + org type `platform`) | Full | Full (all orgs, auth domains, relationships) |
| Org admin (`is_admin` + any other org type) | Full | Own org only (users, locations) |
| Regular user (not `is_admin`) | Read/write within org (scoped by feature) | None |

### 3.2 Cross-Org Access

A user's home org may have relationships with other orgs. The relationship graph determines what data in other orgs the user can see. Access is **derived**, not explicitly assigned per user.

**Resolution logic** (implemented in an authorization service, not scattered):

1. Load the user's home org relationships (both as source and target, excluding deactivated)
2. For each related org, determine access level based on:
   - **Relationship context** (hierarchical contexts grant more access than partnerships)
   - **Relationship direction** (source of a hierarchical relationship = authority)
   - **User's `is_admin` flag** (admins get more cross-org access)
3. Return a `CrossOrgAccess[]` structure: `{ orgId, orgSlug, accessLevel, relationshipContext }`

**Access levels** (initial, simple): `full`, `read`, `none`

**Example policy** (configurable in a policy module, not hardcoded per endpoint):

- Admin in source org of `owner` relationship -> `full` access to target org
- Non-admin in source org of `owner` relationship -> `read` access to target org
- Any user in source org of `vendor` relationship -> `read` access to target org (scoped further by feature)
- User in target org of any relationship -> no automatic access to source org's data (unless the reverse relationship exists)

### 3.3 Org Context Switching

The UI needs a mechanism for users with cross-org access to switch between org contexts. The API should accept an `X-Org-Context` header (or query param) specifying the target org slug. The authorization middleware validates that the user has access to that org before proceeding.

Default context is always the user's home org.

---

## 4. API Endpoints

All endpoints use the standard error envelope (RFC 7807). Resources are addressed by slug, never internal ID. All mutating admin endpoints write to AuditLog.

### 4.1 Auth

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/auth/initiate` | None | Accept email, return auth method + redirect info |
| `GET` | `/auth/callback` | None | Handle Cognito redirect callback |
| `POST` | `/auth/token` | None | Exchange code for session (Cognito native flow) |
| `POST` | `/auth/logout` | Authenticated | End session, revoke tokens |
| `GET` | `/auth/session` | Authenticated | Return current session info (user, org, role, cross-org access) |

### 4.2 Organizations (platform_admin)

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/orgs` | List orgs (filterable by type, is_hipaa_ce, active/deactivated; paginated) |
| `POST` | `/api/orgs` | Create org |
| `GET` | `/api/orgs/:slug` | Get org detail (includes relationship + auth domain counts) |
| `PATCH` | `/api/orgs/:slug` | Update org |
| `DELETE` | `/api/orgs/:slug` | Deactivate org (sets `deactivated_at`) |

### 4.3 Organization Relationships (platform_admin)

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/orgs/:slug/relationships` | List relationships where this org is source or target |
| `POST` | `/api/org-relationships` | Create relationship (source slug, target slug, context) |
| `GET` | `/api/org-relationships/:slug` | Get relationship detail |
| `PATCH` | `/api/org-relationships/:slug` | Update relationship (context, metadata, is_hipaa_ba, deactivation) |
| `DELETE` | `/api/org-relationships/:slug` | Deactivate relationship (sets `deactivated_at`) |

### 4.4 Auth Domains (platform_admin)

These endpoints coordinate Aurora writes with Cognito IdP configuration. See section 5 for the sync protocol.

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/orgs/:slug/auth-domains` | List auth domains for org |
| `POST` | `/api/orgs/:slug/auth-domains` | Add auth domain + configure Cognito IdP |
| `GET` | `/api/auth-domains/:slug` | Get auth domain detail |
| `PATCH` | `/api/auth-domains/:slug` | Update auth domain + update Cognito IdP |
| `DELETE` | `/api/auth-domains/:slug` | Deactivate auth domain (sets `deactivated_at`) + remove Cognito IdP |

### 4.5 Users (org admin for own org; platform admin for any org)

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/orgs/:slug/users` | List users in org (paginated, filterable by is_admin/active) |
| `POST` | `/api/orgs/:slug/users` | Create user (pre-provision; does NOT create Cognito user -- that happens on first SSO login) |
| `GET` | `/api/users/:slug` | Get user detail |
| `PATCH` | `/api/users/:slug` | Update user (is_admin, name, deactivation) |
| `DELETE` | `/api/users/:slug` | Deactivate user |

### 4.6 Locations (org admin for own org; platform admin for any org)

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/orgs/:slug/locations` | List locations for org |
| `POST` | `/api/orgs/:slug/locations` | Create location |
| `GET` | `/api/locations/:slug` | Get location detail |
| `PATCH` | `/api/locations/:slug` | Update location |
| `DELETE` | `/api/locations/:slug` | Deactivate location (sets `deactivated_at`) |

---

## 5. AWS Cognito Integration

> AWS substrate reference: [AWS_ARCHITECTURE.md](AWS_ARCHITECTURE.md). All Cognito resources live in `us-east-2`, `AA-HIPAA-Production` account.

### 5.0 Service Placement

| Resource | Account | Region | Notes |
|---|---|---|---|
| Cognito User Pool | HIPAA-Prod | `us-east-2` | Single pool for all of Quiver |
| Cognito App Clients | HIPAA-Prod | `us-east-2` | One per app surface |
| Cognito IdPs | HIPAA-Prod | `us-east-2` | One per active AuthDomain |
| ACM cert (auth domain) | HIPAA-Prod | `us-east-1` | CloudFront metadata only; no PHI flows through us-east-1 |

The API Fargate task role is granted permissions scoped to the specific User Pool ARN only. No `Resource: "*"` on any Cognito statement.

### 5.1 Service Layer: `CognitoProvisioningService`

A dedicated service in the API that wraps AWS SDK v3 calls (`@aws-sdk/client-cognito-identity-provider`). All Cognito mutations go through this service. SDK calls authenticate automatically via the **ECS task role** (no static credentials).

**Key operations:**

- `createIdentityProvider(domain, providerType, providerConfig)` -- creates an IdP in the User Pool
- `updateIdentityProvider(cognitoIdpName, providerConfig)` -- updates IdP config (metadata URL, attribute mapping)
- `deleteIdentityProvider(cognitoIdpName)` -- removes IdP from User Pool
- `describeIdentityProvider(cognitoIdpName)` -- reads current config for verification

**ECS task role policy (Cognito statements):**

```json
[
  {
    "Effect": "Allow",
    "Action": [
      "cognito-idp:CreateIdentityProvider",
      "cognito-idp:UpdateIdentityProvider",
      "cognito-idp:DeleteIdentityProvider",
      "cognito-idp:DescribeIdentityProvider",
      "cognito-idp:ListIdentityProviders",
      "cognito-idp:GetIdentityProviderByIdentifier",
      "cognito-idp:AdminGetUser",
      "cognito-idp:AdminUpdateUserAttributes",
      "cognito-idp:RevokeToken"
    ],
    "Resource": "arn:aws:cognito-idp:us-east-2:<hipaa-prod-account-id>:userpool/<pool-id>"
  },
  {
    "Effect": "Allow",
    "Action": ["secretsmanager:GetSecretValue"],
    "Resource": [
      "arn:aws:secretsmanager:us-east-2:<hipaa-prod-account-id>:secret:quiver/<env>/db-credentials-*",
      "arn:aws:secretsmanager:us-east-2:<hipaa-prod-account-id>:secret:quiver/<env>/session-secret-*",
      "arn:aws:secretsmanager:us-east-2:<hipaa-prod-account-id>:secret:quiver/<env>/cognito-app-client-*",
      "arn:aws:secretsmanager:us-east-2:<hipaa-prod-account-id>:secret:quiver/<env>/auth-domain/*"
    ]
  },
  {
    "Effect": "Allow",
    "Action": ["kms:Decrypt", "kms:GenerateDataKey"],
    "Resource": "arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b"
  }
]
```

Terraform for this role lives in `infra/modules/ecs_service`. The pool ARN and secret ARNs are passed as module variables — not hardcoded.

### 5.2 Auth Domain Sync Protocol

When an admin creates or updates an auth domain:

```mermaid
flowchart TD
    AdminAction[AdminCreatesAuthDomain]
    ValidateInput[ValidateInput]
    CheckDomain["CheckDomainUniqueness DB"]
    VerifyOwnership["VerifyDomainOwnership DNS TXT challenge"]
    OwnershipOk{OwnershipVerified?}
    CreateCognitoIdP["CreateIdPInCognito AWS SDK"]
    CognitoSuccess{CognitoSuccess?}
    SaveAuthDomain["SaveAuthDomainRecord Aurora"]
    DBSuccess{DBSuccess?}
    RollbackCognito["DeleteIdPFromCognito rollback"]
    AuditLog[WriteAuditLog]
    ReturnSuccess[ReturnSuccess]
    ReturnError[ReturnError]

    AdminAction --> ValidateInput
    ValidateInput --> CheckDomain
    CheckDomain --> VerifyOwnership
    VerifyOwnership --> OwnershipOk
    OwnershipOk -- No --> ReturnError
    OwnershipOk -- Yes --> CreateCognitoIdP
    CreateCognitoIdP --> CognitoSuccess
    CognitoSuccess -- Yes --> SaveAuthDomain
    CognitoSuccess -- No --> ReturnError
    SaveAuthDomain --> DBSuccess
    DBSuccess -- Yes --> AuditLog
    AuditLog --> ReturnSuccess
    DBSuccess -- No --> RollbackCognito
    RollbackCognito --> ReturnError
```

**Ordering rationale:** Create in Cognito first, then persist to DB. If DB write fails, roll back Cognito. This way, a dangling Cognito IdP (which is inert without a matching DB record to route to it) is less harmful than a DB record pointing to a nonexistent IdP (which would break login for that domain).

**Idempotency:** The admin endpoint should be idempotent. Re-submitting the same domain + config should either succeed silently (if already consistent) or update to match. Use the `cognitoIdpName` as the correlation key.

### 5.3 Provider Configuration

**Secret storage:** Per-IdP client secrets are stored in **AWS Secrets Manager**, encrypted with the central CMK (`arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b`). The naming convention is:

```
quiver/<env>/auth-domain/<auth-domain-slug>/client_secret
```

Secrets are read by the Fargate task at startup and never stored in container images, source code, or GitHub secrets.

**Google Workspace (OIDC):**
- Provider type: OIDC
- Issuer: `https://accounts.google.com`
- Client ID/Secret: Obtained from Google Cloud Console, stored in Secrets Manager
- Scopes: `openid email profile`
- Attribute mapping: `email` -> `email`, `sub` -> `username` (or custom)

**Microsoft Entra (OIDC or SAML):**
- Preferred: OIDC (simpler token flow)
- Issuer: `https://login.microsoftonline.com/{tenantId}/v2.0`
- Client ID/Secret: From Entra app registration, stored in Secrets Manager
- Scopes: `openid email profile`
- Attribute mapping: similar to Google

**Cognito Native (email/password):**
- No external IdP needed
- Users authenticate directly against the Cognito User Pool
- MFA configuration: per product decision (recommend TOTP as optional)

### 5.4 Cognito User Pool Configuration

- **Password policy**: Minimum 12 characters, require mixed case + number + symbol (or align with org security policy)
- **MFA**: Optional TOTP (can be made mandatory per-org via app-level enforcement, not Cognito-level, to keep the pool simple)
- **Token expiration**: Access token 1 hour, ID token 1 hour, Refresh token 30 days
- **Custom attributes**: None needed initially; all application data lives in Aurora
- **Lambda triggers**: Consider a Pre-Authentication trigger to check the user's `deactivated_at` status in Aurora before allowing token issuance (prevents race condition between deactivation and token use). If adopted, the Lambda runs in `us-east-2`, HIPAA-Prod, with VPC config to reach Aurora, under a separate execution role with least-privilege Aurora read access.

### 5.5 Domain Ownership Verification

Before an `auth_domain` record can be activated and before Cognito IdP creation is attempted, the platform admin must prove DNS control of the email domain.

**Protocol:**

1. Admin submits domain to the create-auth-domain API.
2. API generates a CSPRNG verification token and stores it on the (pending, unverified) auth domain record.
3. API returns the token and the required DNS TXT record: `_quiver-verify.<domain> TXT "<token>"`.
4. Admin adds the TXT record to their DNS zone.
5. Admin calls `POST /api/auth-domains/:slug/verify`. API performs a DNS TXT lookup; if the token is found, the domain transitions to `verified` state.
6. Only verified domains may proceed to Cognito IdP provisioning (step 5.2 flow).

**Rationale:** Prevents a platform admin from claiming `gmail.com` or another domain they do not control, which would route all users with that email domain through a rogue IdP.

**ADR:** Verification flow may be synchronous (block the verify endpoint until DNS resolves, with timeout) or async (poll/webhook). See Section 10.

### 5.6 Disaster Recovery Posture

- **v1:** Single-region (`us-east-2`) multi-AZ. Cognito has no native cross-region replication.
- **DR path (deferred):** A warm-standby pool in `us-west-2` (also allowed by the HIPAA SCP) would require dual-write IdP provisioning from the `CognitoProvisioningService` and a failover cut-over procedure. Tracked as an ADR — see Section 10.

---

## 6. Admin UI

All admin screens use shadcn/ui components + Tailwind. Each screen must handle loading, empty, and error states.

### 6.1 Platform Admin Screens

Accessible only to platform admins (`is_admin` + org type `platform`).

**Org Management:**
- **List view**: Searchable, filterable table (by type, is_hipaa_ce, active/deactivated). Columns: name, type, HIPAA CE badge, status, auth domain count, user count, created date. Row click navigates to detail.
- **Create/Edit form**: Name, type (dropdown from `ORG_TYPES` constant), HIPAA covered entity toggle, deactivation control. Validation: name required, type required.
- **Detail view**: Org summary card + tabbed sections for Relationships, Auth Domains, Users (counts + links to sub-views).

**Org Relationships:**
- **List view**: Displayed as a sub-tab on the org detail page. Shows both "outgoing" (this org is source) and "incoming" (this org is target) relationships. Columns: related org name, context, direction indicator (hierarchical icon for hierarchical contexts), HIPAA BA badge, status.
- **Create dialog**: Select target org (searchable dropdown), select context (dropdown grouped into "Hierarchical" and "Partnership" sections), HIPAA BA toggle, optional metadata fields.
- **Edit/deactivate**: Inline or dialog.

**Auth Domain Management:**
- **List view**: Sub-tab on org detail page. Columns: domain, provider type (with icon), Cognito status indicator, active.
- **Create dialog**: Domain input, provider type dropdown. On provider type selection, show provider-specific config fields (OIDC: issuer, client ID, client secret; SAML: metadata URL). Submit triggers the sync protocol (section 5.2). Show progress/result of Cognito provisioning.
- **Edit**: Update provider config. Shows diff of what will change in Cognito.
- **Delete**: Confirmation dialog explaining that users on this domain will no longer be able to log in. Triggers Cognito IdP removal.
- **Status indicator**: A small badge showing whether the Cognito IdP config matches the DB record (verified via periodic or on-demand `describeIdentityProvider` calls).

### 6.2 Org Admin Screens

Accessible to any admin (`is_admin`), scoped to the admin's own org (or any org for platform admins).

**User Management:**
- **List view**: Searchable table. Columns: name, email, admin badge, status, last login.
- **Create (invite) form**: Email, first name, last name, admin toggle. Note: this pre-provisions the user in Aurora only. The user will authenticate via their org's configured SSO on first login. The email domain must match one of the org's auth domains. Org admins cannot grant `is_admin` to users in `platform`-type orgs.
- **Edit**: Change is_admin, name, deactivation.
- **Deactivate**: Sets `deactivated_at` with confirmation. Deactivated users cannot log in.

**Location Management:**
- **List view**: Table with columns: name, type, city/state, status.
- **Create/Edit form**: Name, type (physical/virtual), address fields (conditional on type=physical), phone.
- **Deactivate**: Sets `deactivated_at` with confirmation.

---

## 7. HIPAA Considerations

### 7.1 HIPAA Classification

HIPAA status is tracked in two places:

- **`org.is_hipaa_ce`** -- `true` if the org is a HIPAA covered entity. Full HIPAA controls apply: all data access by/for this org is audited, PHI-related features are enabled.
- **`org_relationship.is_hipaa_ba`** -- `true` if the source org is acting as a HIPAA business associate to the target org in this specific relationship. A BAA must exist between Quiver and the BA org (tracked externally or via relationship metadata for now). Same technical controls as covered entity apply to BA data access.

Orgs with `is_hipaa_ce = false` and no BA relationships have standard security controls. PHI features are disabled or inaccessible for these orgs.

### 7.2 Audit Logging

All mutating admin actions (create/update/deactivate on org, user, auth domain, relationship, location) are logged to `AuditLog`. The middleware captures:
- Actor (user ID and org ID)
- Action (verb + resource type)
- Resource affected (type + ID)
- Before/after state (for updates)
- IP address and timestamp

Audit log is **append-only**. No API endpoint for deletion. A `GET /api/audit-logs` endpoint (platform_admin only) with filtering by actor, resource type, date range, and org.

### 7.3 Data in Transit and at Rest

- All API traffic over TLS (enforced at ALB; CloudFront for the web app)
- **Aurora encryption at rest:** CMK `arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b` via cross-account key policy grant from Security-Audit account to HIPAA-Prod. **No AWS-managed key (SSE-KMS with `aws/rds`)** — per HIPAA workspace rule, CMK is required for sensitive data.
- **Secrets Manager:** All application secrets (DB creds, IdP client secrets, session secret) encrypted with the same central CMK. **No SSE-S3 / default encryption** for any S3 buckets created by this plan — same CMK required.
- **Cognito tokens** never stored in `localStorage`; session cookie attributes: `HttpOnly`, `Secure`, **`SameSite=Lax`**. (`SameSite=Strict` would drop the session on the cross-site redirect-back from the external IdP during OIDC/SAML flows.)

### 7.4 Application Audit Log vs CloudTrail

These two audit mechanisms are **complementary, not interchangeable**. Both are required for HIPAA.

| Layer | What it captures | Primary consumer |
|---|---|---|
| `audit_log` table (this plan) | Application-level admin actions: org/user/auth_domain/relationship/location CRUD, actor, org context, before/after state | Compliance review, Quiver platform admins |
| `AA-Org-Trail` (org-wide CloudTrail) | AWS control-plane calls: Cognito IdP create/delete, KMS key use, IAM role assumptions, Secrets Manager access, ECS API calls | Security team, AWS Security Hub, GuardDuty |

The `AA-Org-Trail` trail ships to `aa-central-audit-logs-2026` (S3, Security-Audit account), encrypted with the central CMK and with auto-rotation enabled. Application code does not need to write to CloudTrail — all AWS SDK calls from the ECS task role are automatically captured.

### 7.5 Identity Center Boundary

**App `is_admin`** (including platform admin) governs access to the Quiver UI and REST API. This is an application-layer principal system backed by the `User.is_admin` column and `Org.type`.

**AWS console/CLI access** is governed by **IAM Identity Center** (`aa-mark-admin` and future named principals). These are intentionally separate systems:

- A Quiver platform admin cannot use their app credentials to access the AWS console.
- An IAM Identity Center user (`aa-mark-admin`) has no automatic access to Quiver application data.
- The two systems MUST NOT be federated or bridged without an explicit ADR.

---

## 8. Shared Packages

Following the Turborepo monorepo layout in [system-architecture.md](planning/context/system-architecture.md):

- **`packages/types`**: Shared TypeScript types and constants (`ORG_TYPES` lookup with code/name/description, `RelationshipContext` enum, `LocationType`, `HIERARCHICAL_CONTEXTS` set). Used by both API and client.
- **`packages/api-client`**: Typed REST client wrapping all endpoints defined above. Used by the React app (and future Chrome extension).
- **`apps/web`**: React + Vite + shadcn/ui admin screens.
- **`apps/api`**: Express server with TypeORM entities, auth middleware, Cognito integration service, and admin route handlers.

---

## 9. Infrastructure and CI/CD Alignment

This plan should be implemented in lock-step with the AWS/GitHub infrastructure plan in [aws-github-cicd-infra_32eaab02.plan.md](.cursor/plans/00_aws-github-cicd-infra_32eaab02.plan.md).

### 9.1 Release model and account/region dependency

- Use trunk-based development on `master` with production promotion from release tags (`v*`).
- Non-production deploys auto-run from `master`; production deploys are gated and tag-driven.
- **Production account:** `AA-HIPAA-Production`, region `us-east-2`. All auth/identity infra is pinned here.
- **Non-production account/region:** TBD by infra plan; must be within the `RegionDenyPolicy` allowed set (`us-east-1`, `us-east-2`, `us-west-1`, `us-west-2`). Recommend `AA-Standard-Workloads` (`us-east-2`) for non-prod to keep Aurora/Cognito config parity.

### 9.2 Migration safety contract for auth schema

- All migrations in this plan (`org`, `org_relationship`, `auth_domain`, `user`, `location`, `audit_log`) must follow **N-1 compatibility**.
- Use `expand -> migrate/backfill -> contract` sequencing for any schema change that can affect active runtime behavior during rolling deploys.
- Do not pair destructive contract changes with code that may still be hit by previous app tasks.

### 9.3 Fargate task role requirements

The ECS task role for the API service must include the three policy statements defined in Section 5.1:

1. Cognito IdP management — scoped to the single User Pool ARN
2. Secrets Manager `GetSecretValue` — scoped to the specific secret ARN prefixes for this environment
3. KMS `Decrypt` + `GenerateDataKey` — scoped to the central CMK ARN

No `Resource: "*"` on any of these statements. Terraform for the role lives in `infra/modules/ecs_service`; pool ARN and secret ARN prefixes are module input variables.

### 9.4 Required VPC interface endpoints

The API Fargate service runs in private subnets with no public IPs. To reach AWS services without NAT gateway, the API VPC requires the following endpoints:

| Endpoint | Type | Purpose |
|---|---|---|
| `com.amazonaws.us-east-2.cognito-idp` | Interface | CognitoProvisioningService SDK calls |
| `com.amazonaws.us-east-2.secretsmanager` | Interface | Secret loading at task startup |
| `com.amazonaws.us-east-2.kms` | Interface | CMK decryption for Secrets Manager |
| `com.amazonaws.us-east-2.logs` | Interface | CloudWatch Logs (container stdout) |
| `com.amazonaws.us-east-2.monitoring` | Interface | CloudWatch Metrics |
| `com.amazonaws.us-east-2.ecr.api` | Interface | ECR image pull (API layer) |
| `com.amazonaws.us-east-2.ecr.dkr` | Interface | ECR image pull (Docker layer) |
| `com.amazonaws.us-east-2.s3` | Gateway | ECR layer storage, S3 integration data |

All interface endpoints are provisioned in the private subnets with security group rules permitting HTTPS (443) ingress from the ECS task security group only. Terraform for these lives in `infra/modules/network`. Detailed Terraform is owned by the infra plan.

### 9.5 Migration runner placement

Database migrations (TypeORM) **must not** run from a developer laptop or GitHub Actions runner against the production Aurora cluster. Migrations targeting HIPAA-Prod Aurora must run from inside the HIPAA-Prod VPC using one of:

- An ECS one-shot task (same VPC, dedicated migration task definition, separate IAM role with RDS access only)
- A CodeBuild project running inside the VPC
- A Lambda function with VPC config (only suitable for short-duration migration workloads)

The migration runner role has least-privilege Aurora access (`rds-data:ExecuteStatement` or direct MySQL access via DB credentials from Secrets Manager). It does not carry Cognito or application-user permissions.

### 9.6 Pipeline gates required for this plan

- PR CI must run lint, typecheck, tests, and migration compatibility checks.
- Release pipeline must block production if auth migrations violate N-1 safety rules.
- Post-deploy smoke tests must verify:
  - `/auth/initiate` domain routing for Google/Microsoft/native paths,
  - `/auth/session` and logout flow behavior,
  - deactivated user rejection and `cognito_sub` consistency checks.

---

## 10. Key Decisions and ADR Candidates

These items need explicit decisions before or during implementation:

1. **AWS Managed Login vs fully custom login UI**: AWS Managed Login is the chosen path (supports email-first domain routing, is customizable, and avoids maintaining a bespoke auth UI). A fully custom login UI remains an option if Managed Login cannot support required UX; document as an ADR if this path is taken.
2. **OIDC vs SAML for Microsoft Entra**: OIDC is simpler; SAML may be required by some Entra tenants. Recommend OIDC as default, SAML as fallback.
3. **Session store**: Express sessions in Aurora (simpler) vs Redis (faster). Start with Aurora; move to Redis if session latency becomes an issue.
4. **Pre-Authentication Lambda vs Pre-Token-Generation Lambda**: Pre-Authentication checks `deactivated_at` before token issuance (closes a deactivation race condition, adds VPC latency). Pre-Token-Generation Lambda can inject `org_id`/`is_admin` as custom Cognito claims, reducing Aurora lookups per session. These are complementary; decide which to implement in v1.
5. **Org context switching UX**: Dropdown/switcher in the app header vs explicit navigation. Depends on how frequently users switch.
6. **Audit log retention and export**: Retention period, whether to archive to S3 (same CMK), and how to make logs available for compliance review.
7. **JIT user provisioning**: Whether to auto-create User records on first SSO login for configured orgs, or always require pre-provisioning.
8. **Cross-region DR for Cognito user pool**: Accept single-region (`us-east-2`) outage exposure in v1, or maintain a warm-standby pool in `us-west-2` (allowed by HIPAA SCP). Warm standby requires dual-write IdP provisioning and a failover cut-over procedure. Deferred for v1.
9. **AuthDomain DNS-TXT verification flow**: Synchronous (block the verify endpoint until DNS resolves, with a timeout + retry) vs asynchronous (issue challenge, poll via a background job or webhook). Synchronous is simpler; async is better UX for slow DNS propagation.
10. **SES for invitation emails**: When platform/org admins invite users (pre-provisioning), email delivery requires Amazon SES in `us-east-2`, HIPAA-eligible config, template management, and the central CMK for any stored content. Out of scope for v1 if invites are surfaced in-app only (show credentials on-screen).
11. **Per-account vs central CMK for Aurora encryption**: Default is the central CMK in Security-Audit (`828078129782`), accessed via a cross-account key policy grant. Revisit if cross-account grant management becomes operationally complex; alternative is a per-account CMK in HIPAA-Prod with its own rotation policy.

---

## 11. Implementation Index

This plan is the architectural source of truth. Implementation is split across 12 sequentially-numbered sub-plans, each scoped to fit a single LLM context window. Each sub-plan opens with a "Source of truth" block citing the sections of this document it implements, and contains its own todo list. Begin with the AWS substrate readiness checklist (immediately below) before starting Plan 02.

### 11.0 AWS substrate readiness checklist

Before any sub-plan code lands, confirm the following are in place in HIPAA-Prod (`us-east-2`) per Sections 2.0, 5.1, and 9.4:

- VPC with private subnets across ≥2 AZs
- VPC interface endpoints: `cognito-idp`, `secretsmanager`, `kms`, `logs`, `monitoring`, `ecr.api`, `ecr.dkr`, and the `s3` gateway endpoint
- Cognito User Pool shell (pool ID known for task role policy)
- Secrets Manager secret paths created (empty/placeholder), names matching `quiver/<env>/...` convention
- ECS cluster + API task role with the policy from Section 5.1 (Cognito + Secrets Manager + KMS statements, all resource-scoped)
- Central CMK cross-account grant enabling HIPAA-Prod to use `arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-...`
- Aurora cluster endpoint accessible from private subnets (used by both the API task and the migration runner)
- Migration runner (ECS one-shot task or CodeBuild project) with separate IAM role scoped to Aurora only

This work is owned by the infra plan, [00_aws-github-cicd-infra_32eaab02.plan.md](.cursor/plans/00_aws-github-cicd-infra_32eaab02.plan.md), not by the sub-plans below.

### 11.1 Sub-plan index

| # | Plan | Scope | Implements sections |
|---|---|---|---|
| 02 | [02_foundations_types_entities.plan.md](.cursor/plans/02_foundations_types_entities.plan.md) | Shared types in `packages/types`, TypeORM entities, initial expand-only migrations | 1, 8, 9.2 |
| 03 | [03_cognito_service_layer.plan.md](.cursor/plans/03_cognito_service_layer.plan.md) | `CognitoProvisioningService`, JWT/JWKS verifier, Secrets Manager loader, IAM policy doc | 5.0, 5.1, 5.3, 5.4, 5.6 |
| 04 | [04_auth_flow_session.plan.md](.cursor/plans/04_auth_flow_session.plan.md) | `/auth/*` endpoints, Passport strategies, Aurora session store, hardening | 2.1–2.5, 4.1, 7.3 |
| 05 | [05_authorization_middleware.plan.md](.cursor/plans/05_authorization_middleware.plan.md) | `req.principal`, within-org guards, cross-org resolver, `X-Org-Context`, audit writer | 3, 7.2, 7.4 |
| 06 | [06_org_and_relationship_apis.plan.md](.cursor/plans/06_org_and_relationship_apis.plan.md) | Platform-admin org and relationship CRUD with audit | 4.2, 4.3, 7.2 |
| 07 | [07_auth_domain_api.plan.md](.cursor/plans/07_auth_domain_api.plan.md) | Auth domain CRUD, Cognito sync orchestration, DNS TXT verification | 4.4, 5.2, 5.5 |
| 08 | [08_user_and_location_apis.plan.md](.cursor/plans/08_user_and_location_apis.plan.md) | Org-admin user and location CRUD with domain-match validation | 4.5, 4.6, 7.2 |
| 09 | [09_api_client_package.plan.md](.cursor/plans/09_api_client_package.plan.md) | Typed `packages/api-client` covering plans 04, 06, 07, 08 | 8, 4.x |
| 10 | [10_platform_admin_ui_orgs_relationships.plan.md](.cursor/plans/10_platform_admin_ui_orgs_relationships.plan.md) | Platform admin SPA: orgs and relationships | 6.1 (orgs, relationships) |
| 11 | [11_platform_admin_ui_auth_domains.plan.md](.cursor/plans/11_platform_admin_ui_auth_domains.plan.md) | Platform admin SPA: auth domain management with DNS verification flow | 6.1 (auth domains) |
| 12 | [12_org_admin_ui_users_locations.plan.md](.cursor/plans/12_org_admin_ui_users_locations.plan.md) | Org admin SPA: users and locations | 6.2 |
| 13 | [13_integration_and_smoke_tests.plan.md](.cursor/plans/13_integration_and_smoke_tests.plan.md) | E2E suites and the post-deploy smoke runner | 9.6, 2, 3 |

### 11.2 Dependency graph

```mermaid
flowchart TD
    P02[02 Foundations]
    P03[03 Cognito Service]
    P04[04 Auth Flow]
    P05[05 Authz Middleware]
    P06[06 Org and Relationship APIs]
    P07[07 Auth Domain API]
    P08[08 User and Location APIs]
    P09[09 API Client Package]
    P10[10 Platform Admin UI Orgs and Relationships]
    P11[11 Platform Admin UI Auth Domains]
    P12[12 Org Admin UI]
    P13[13 Integration and Smoke Tests]

    P02 --> P03
    P02 --> P04
    P02 --> P05
    P03 --> P04
    P03 --> P07
    P04 --> P05
    P05 --> P06
    P05 --> P07
    P05 --> P08
    P06 --> P09
    P07 --> P09
    P08 --> P09
    P09 --> P10
    P09 --> P11
    P09 --> P12
    P10 --> P13
    P11 --> P13
    P12 --> P13
```
