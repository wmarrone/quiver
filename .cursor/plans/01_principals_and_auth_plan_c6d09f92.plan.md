---
name: Principals and Auth Plan
overview: Define the core data models (Organization, User, Location, AuthDomain, OrgRelationship), their interconnections, SSO authentication flows via Cognito, authorization policies including cross-org access, admin screens for platform and org-level management, and required AWS integrations.
todos:
  - id: shared-types
    content: Define shared TypeScript types and constants (ORG_TYPES lookup, RelationshipContext, HIERARCHICAL_CONTEXTS, LocationType) in packages/types
    status: pending
  - id: typeorm-entities
    content: Create TypeORM entities and migrations for Org, OrgRelationship, AuthDomain, User, Location, AuditLog
    status: pending
  - id: cognito-service
    content: Build CognitoProvisioningService wrapping AWS SDK for IdP CRUD operations
    status: pending
  - id: auth-flow
    content: Implement /auth/* endpoints, Passport.js strategies, email-first domain routing, session management
    status: pending
  - id: authz-middleware
    content: "Build authorization middleware: is_admin + org type checking, org scoping, cross-org access resolution from relationship graph"
    status: pending
  - id: org-api
    content: Organization CRUD API endpoints with audit logging
    status: pending
  - id: auth-domain-api
    content: Auth Domain API endpoints with Cognito sync protocol (create IdP, rollback on failure)
    status: pending
  - id: org-relationship-api
    content: Organization Relationship CRUD API endpoints with audit logging
    status: pending
  - id: user-api
    content: User management API endpoints (pre-provisioning, is_admin assignment) with audit logging
    status: pending
  - id: location-api
    content: Location CRUD API endpoints with audit logging
    status: pending
  - id: platform-admin-ui
    content: "Platform admin UI screens: org management, relationships, auth domain config with Cognito sync status"
    status: pending
  - id: org-admin-ui
    content: "Org admin UI screens: user management (invite/edit/deactivate), location management"
    status: pending
  - id: api-client-pkg
    content: Typed API client package in packages/api-client for use by React app and extension
    status: pending
  - id: integration-tests
    content: "E2E and integration tests: auth flow, Cognito sync, cross-org access, admin CRUD operations"
    status: pending
isProject: false
---

# Principals, Auth Domains & Authentication

## Scope

This plan covers the foundational "who and how" of Audtastic: the core identity entities, their relationships, how users authenticate via external SSO (brokered by Cognito), and the admin tooling to manage it all. It does **not** cover patient data, clinical workflows, or detailed RBAC policies beyond the initial fixed role set.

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
| 0 | `platform` | Platform (the Audtastic operator org) |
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

### 2.1 Cognito Topology

- **Single User Pool** for all of Audtastic
- **Multiple Identity Providers** configured in the pool (one per AuthDomain record)
- **App Clients**: one per application surface (web app, Chrome extension, future surfaces); not per-organization
- **Cognito Hosted UI** as the default; fall back to custom login UI only if email-first routing cannot be achieved cleanly with Hosted UI (see ADR queue)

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
- **Session store**: Express sessions backed by Aurora (or Redis if latency requires it -- ADR candidate). Session contains `userId`, `orgId`, `orgType`, `isAdmin`, `cognitoSub`.
- **Auth middleware**: Validates session on every API request. Extracts `orgId`, `orgType`, and `isAdmin` into `req.principal` for downstream use.
- **Token refresh**: Cognito refresh tokens stored server-side (never sent to client). Middleware transparently refreshes expired access tokens.

### 2.4 Logout

- Clear Express session
- Revoke Cognito refresh token via `RevokeToken` API
- Redirect to Cognito logout endpoint (which handles IdP logout if supported)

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

### 5.1 Service Layer: `CognitoProvisioningService`

A dedicated service in the API that wraps AWS SDK v3 calls (`@aws-sdk/client-cognito-identity-provider`). All Cognito mutations go through this service.

**Key operations:**

- `createIdentityProvider(domain, providerType, providerConfig)` -- creates an IdP in the User Pool
- `updateIdentityProvider(cognitoIdpName, providerConfig)` -- updates IdP config (metadata URL, attribute mapping)
- `deleteIdentityProvider(cognitoIdpName)` -- removes IdP from User Pool
- `describeIdentityProvider(cognitoIdpName)` -- reads current config for verification

### 5.2 Auth Domain Sync Protocol

When an admin creates or updates an auth domain:

```mermaid
flowchart TD
    AdminAction[AdminCreatesAuthDomain]
    ValidateInput[ValidateInput]
    CheckDomain["CheckDomainUniqueness DB"]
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
    CheckDomain --> CreateCognitoIdP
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

**Google Workspace (OIDC):**
- Provider type: OIDC
- Issuer: `https://accounts.google.com`
- Client ID/Secret: Obtained from Google Cloud Console (stored encrypted, never in code)
- Scopes: `openid email profile`
- Attribute mapping: `email` -> `email`, `sub` -> `username` (or custom)

**Microsoft Entra (OIDC or SAML):**
- Preferred: OIDC (simpler token flow)
- Issuer: `https://login.microsoftonline.com/{tenantId}/v2.0`
- Client ID/Secret: From Entra app registration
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
- **Lambda triggers**: Consider a Pre-Authentication trigger to check the user's `deactivated_at` status in Aurora before allowing token issuance (prevents race condition between deactivation and token use)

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
- **`org_relationship.is_hipaa_ba`** -- `true` if the source org is acting as a HIPAA business associate to the target org in this specific relationship. A BAA must exist between Audtastic and the BA org (tracked externally or via relationship metadata for now). Same technical controls as covered entity apply to BA data access.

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

- All API traffic over TLS (enforced at load balancer / CloudFront)
- Aurora encryption at rest (AWS-managed KMS key, or CMK if required by policy)
- Cognito tokens never stored in localStorage; session cookie is `HttpOnly`, `Secure`, `SameSite=Strict`

---

## 8. Shared Packages

Following the Turborepo monorepo layout in [system-architecture.md](planning/context/system-architecture.md):

- **`packages/types`**: Shared TypeScript types and constants (`ORG_TYPES` lookup with code/name/description, `RelationshipContext` enum, `LocationType`, `HIERARCHICAL_CONTEXTS` set). Used by both API and client.
- **`packages/api-client`**: Typed REST client wrapping all endpoints defined above. Used by the React app (and future Chrome extension).
- **`apps/web`**: React + Vite + shadcn/ui admin screens.
- **`apps/api`**: Express server with TypeORM entities, auth middleware, Cognito integration service, and admin route handlers.

---

## 9. Infrastructure and CI/CD Alignment

This plan should be implemented in lock-step with the AWS/GitHub infrastructure plan in [aws-github-cicd-infra_32eaab02.plan.md](.cursor/plans/aws-github-cicd-infra_32eaab02.plan.md).

### 9.1 Release model dependency
- Use trunk-based development on `master` with production promotion from release tags (`v*`).
- Non-production deploys auto-run from `master`; production deploys are gated and tag-driven.

### 9.2 Migration safety contract for auth schema
- All migrations in this plan (`org`, `org_relationship`, `auth_domain`, `user`, `location`, `audit_log`) must follow **N-1 compatibility**.
- Use `expand -> migrate/backfill -> contract` sequencing for any schema change that can affect active runtime behavior during rolling deploys.
- Do not pair destructive contract changes with code that may still be hit by previous app tasks.

### 9.3 Pipeline gates required for this plan
- PR CI must run lint, typecheck, tests, and migration compatibility checks.
- Release pipeline must block production if auth migrations violate N-1 safety rules.
- Post-deploy smoke tests must verify:
  - `/auth/initiate` domain routing for Google/Microsoft/native paths,
  - `/auth/session` and logout flow behavior,
  - deactivated user rejection and `cognito_sub` consistency checks.

---

## 10. Key Decisions and ADR Candidates

These items need explicit decisions before or during implementation:

1. **Cognito Hosted UI vs Custom Login**: Can the Hosted UI support the email-first, domain-routing UX? If not, build a custom login page. Recommend prototyping with Hosted UI first.
2. **OIDC vs SAML for Microsoft Entra**: OIDC is simpler; SAML may be required by some Entra tenants. Recommend OIDC as default, SAML as fallback.
3. **Session store**: Express sessions in Aurora (simpler) vs Redis (faster). Start with Aurora; move to Redis if session latency becomes an issue.
4. **Pre-Authentication Lambda**: Whether to use a Cognito Lambda trigger to check `deactivated_at` in Aurora before token issuance. Adds latency but closes a deactivation race condition.
5. **Org context switching UX**: Dropdown/switcher in the app header vs explicit navigation. Depends on how frequently users switch.
6. **Audit log retention and export**: Retention period, whether to archive to S3, and how to make logs available for compliance review.
7. **JIT user provisioning**: Whether to auto-create User records on first SSO login for configured orgs, or always require pre-provisioning.

---

## 11. Implementation Sequence

Ordered by dependency (each step builds on the previous):

1. **Infrastructure dependency check** -- Confirm CI/CD + Terraform scaffolding from infra plan is in place before backend rollout.
2. **Shared types** -- Constants and interfaces in `packages/types` (`ORG_TYPES`, `RelationshipContext`, `HIERARCHICAL_CONTEXTS`)
3. **TypeORM entities and migrations** -- All 7 tables in Aurora (`org`, `org_relationship`, `auth_domain`, `user`, `location`, `audit_log`)
4. **Cognito provisioning service** -- AWS SDK wrapper for IdP CRUD
5. **Auth flow** -- `/auth/*` endpoints, Passport.js strategies, session management
6. **Authorization middleware** -- `is_admin` + org type checking, org scoping, cross-org access resolution
7. **Org CRUD API** -- Endpoints + audit logging
8. **Auth Domain API** -- Endpoints with Cognito sync protocol
9. **Org Relationship API** -- Endpoints + audit logging
10. **User API** -- Endpoints + audit logging
11. **Location API** -- Endpoints + audit logging
12. **Platform admin UI** -- Org management, relationships, auth domains
13. **Org admin UI** -- User management, locations
14. **API client package** -- Typed client for all endpoints
15. **Integration testing** -- Auth flow E2E, Cognito sync, cross-org access
