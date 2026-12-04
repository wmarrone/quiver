# Identity & Authentication — Operations & Admin Guide

> Last reviewed against code: 2026-08-29
>
> Audience: business analysts, customer-success staff, platform administrators, deployment engineers, and on-call support.
>
> Related: [Identity & Authentication — Architectural Reference](identity-and-auth-architecture.md), [Features, roles & shells — access control for support](features-roles-and-shells.md), [Organization multi-capacity, collections, and lifecycle](org-multi-capacity-and-lifecycle.md) (design — hats, collections, CRM/IWMS, admin UX), [IWMS operations & portfolio scoping](iwms-operations-and-portfolio-scoping.md), [../README.md](../README.md), [../AWS_ARCHITECTURE.md](../AWS_ARCHITECTURE.md).

This document explains what Quiver's identity system does, how it is operated day-to-day, and what to do when something looks wrong. If you need byte-level detail (table columns, middleware order, exact env variable list), follow the link to the architectural reference above. Everything below describes the system as it is built today.

---

## Table of contents

1. [What this system gives the business](#1-what-this-system-gives-the-business)
2. [The network of organizations](#2-the-network-of-organizations)
3. [Roles & permissions matrix](#3-roles--permissions-matrix)
4. [Cross-organization access](#4-cross-organization-access)
5. [End-user login experience](#5-end-user-login-experience)
6. [Just-in-time user provisioning](#6-just-in-time-user-provisioning)
7. [Operating "as" another org (X-Org-Context)](#7-operating-as-another-org-x-org-context)
8. [Onboarding a new customer — step by step](#8-onboarding-a-new-customer--step-by-step)
9. [Day-2 operations](#9-day-2-operations)
10. [Audit trail](#10-audit-trail)
11. [Configuration reference (deployment-time)](#11-configuration-reference-deployment-time)
12. [Local development & smoke testing](#12-local-development--smoke-testing)
13. [FAQ / troubleshooting](#13-faq--troubleshooting)
14. [Glossary](#14-glossary)
15. [Scenario cookbook](#15-scenario-cookbook)
16. [Org-type decision tree](#16-org-type-decision-tree)
17. [Arrow graph configuration checklist](#17-arrow-graph-configuration-checklist)
18. [Compliance notes (prelaunch)](#18-compliance-notes-prelaunch)

---

## 1. What this system gives the business

Quiver's identity system delivers four capabilities:

- **Customer-branded sign-in.** When a customer sends their staff to log in, those staff see their own employer's identity provider — Google Workspace, Microsoft Entra, Okta, an in-house SAML/OIDC system, or a Quiver-hosted username/password — without Quiver needing per-customer URLs or per-customer code.
- **A shared map of who works with whom.** Every customer (and Quiver itself) is an "organization" in the same network. Relationships between them — portfolio (equity / legal control), support service, stakeholder (investor visibility) — are first-class data and drive who can see what.
- **Two clear administrative tiers.** Quiver staff can administer the platform; customer staff with the admin flag can administer their own organization. They use the same tools; the system enforces the boundary.
- **A complete audit trail.** Every authenticated action — login, login failure, role change, user creation, cross-organization access denial, identity-provider provisioning — is recorded with who, what, when, where, and which request, suitable for HIPAA review.

---

## 2. The network of organizations

An **organization** ("org") is the basic tenancy unit. Every user, location, and identity-provider mapping belongs to exactly one org. Orgs are tagged with a **type**. Types fall into a few **product categories** below; the compact reference table at the end of this section lists every type with its code role.

### 2.1 Platform

**Platform** is Quiver itself: the same `org` row type as customers, but used as the container for **system-wide administration** (platform admins). It stands alone at the top of the tenancy model.

### 2.2 Clinical foundation (HIPAA covered entities)

**Audiology Practice** and **ENT Practice** are the core of the system: HIPAA covered entities where patient care happens and PHI originates. In the admin UI, practice orgs always have **HIPAA covered entity** set (see [`OrgForm.tsx`](../apps/web/src/components/admin/orgs/OrgForm.tsx)). A **practice-group Network** (`is_practice_group`) is the same legal practice on multiple EHR instances, so it is also a covered entity — the flag is required and locked, same as a practice org.

**Practice (org) ↔ EHR practice instance (1:1).** A Quiver practice org corresponds **one-to-one** to a **practice instance in an EHR vendor system of record** (vendors such as Suno, Sycle, Blueprint, and Auditdata). Org-binding catalog background is the repo-only page docs/architecture/substrates.md. A real-world **business** "Practice" may map to **several** Quiver practice orgs when:

- the business runs on **more than one EHR vendor** (common after acquisitions), or
- the business runs **multiple instances inside the same vendor**, kept logically separate for geography, branding, or acquisition reasons.

When that happens, practice orgs can be grouped under a **Network** org using **Portfolio** relationships (§2.3) so administration, reporting, and access control can treat the business as one while each practice org remains the unit of clinical data and PHI scoping. Alternatively, if the practice is already part of a larger network, the practice orgs can be conceptually grouped through naming conventions and managed via the broader parent network.

The `org` row stores optional **`ehr_system`** (numeric code from `EHR_SYSTEMS` in `@quiver/types`) and **`ehr_practice_id`** (vendor tenant / practice identifier, e.g. Suno `practice.id`); see [`clinical-data-repository-architecture.md`](clinical-data-repository-architecture.md). When `ehr_practice_id` is set, `ehr_system` must be set so ingest can resolve the vendor. Platform and other non-practice org types typically leave both null.

When both are set, the Organizations list shows an **EHR** column (`Suno 1333`). Practice and org **display names** — headings, breadcrumbs, the hat switcher, Select org, active-org subcopy, org-context nav, practice cards, the Clinical Review picker, and location/unit/tag “owned by” subtitles — append `(Suno 1333)` after the legal name. Edit dialogs and stored names stay the legal name.

### 2.3 Networks

The **Network** org type is a generic way to **group practice orgs for administrative purposes**. It plays several related roles:

- **Ownership grouping** — multiple legally distinct **practice orgs** under shared governance (Portfolio to practices; Holding only when the child is also a Network of practices).
- **Single business, multiple EHR instances** — one real-world business whose Quiver representation is several practice orgs (per §2.2). Flag the wrapper Network `is_practice_group` and `is_hipaa_ce` (one legal covered entity). Leaf operating units stay on each member practice; **group units** on that Network compose leaf units across EHRs (see [IWMS §2a](iwms-operations-and-portfolio-scoping.md#2a-within-practice-grouping-operating-units--tags)). The Organizations list (and org overview Type field) shows **Practice Group** instead of **Network** for those rows; the catalog type remains Network.
- **Holding child for a set of practices** — only when someone needs a **home org** that reaches those practice orgs (e.g. a regional president). Do **not** create Holding children for region, brand, or prior-ownership slices **inside one practice** — use operating units (exclusive + grants) or location tags (filter-only).

Networks do not deliver clinical care themselves; they exist so other org types can attach **once** to a group of practices (portfolio, support service, stakeholder, or parent network) instead of repeating edges to every clinic row.

### 2.4 Administrative org types — financial investment in a network or practice

- **Investor** — direct ownership stake; **Stakeholder** relationships provide portfolio visibility (read-only in cross-org terms; paths that include only Stakeholder force `canAccessPhi: false`).

### 2.5 Administrative org types — care delivery / RCM participation (no ownership authority)

- **Support Service** — RCM, IT, billing, or other delegated back office. May target a **Network** or an individual **practice**.

Financial and clinical access levels for support services will be refined as those features are built. Today they use the same hierarchical cross-org model as other non-stakeholder contexts (`full` for org admins, `read` for non-admins, **`restricted`** when the relationship is marked **HIPAA BA**).

**Forward-looking:** real customers sometimes need **per-practice exclusion** inside a network-level support-service relationship (e.g. one clinic has a conflicting pre-existing contract). That is **not modeled yet**; see §4.

Orgs connect through **relationships** (next subsection). The admin UI and API enforce **which org types may use which relationship type** via [`relationshipTypeRules.ts`](../packages/types/src/relationshipTypeRules.ts).

### Relationship types (leading → receiving)

Each relationship has a **type** and a direction: one org is the **leading** party (listed first) and the other is the **receiving** party. Cross-org access follows the **leading → receiving** direction along that edge (the reverse is not granted by that edge alone):

| Relationship type | Roles (leading → receiving)              | Typical example                                                                                                                                                                        |
| ----------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Portfolio         | Portfolio parent → Practice in portfolio | Acme Network (parent) holds Acme Audiology in its portfolio.                                                                                                                           |
| Support Service   | Service provider → Client                | Acme RCM provides delegated back-office to North Hills Practice or Acme Network.                                                                                                       |
| Stakeholder       | Investor → Portfolio company             | Acme Capital invests in Acme Network or a practice (read-only; see §4 PHI note).                                                                                                       |
| Holding           | Parent network → Child network           | Acme National holds Northeast Region Network, which holds Acme Audiology Network. Enables regional tiers and national roll-ups. Cycles (A holds B holds A) are rejected at write time. |

**Portfolio vs support service:** **Portfolio** is equity / legal control of a **practice** by a **parent network**. **Support service** is delegated operations under contract (RCM, IT, billing, or an MSO that operates practices without owning them) without equity authority.

### Org types — quick reference

| Category            | Org type                         | What it means                                                                                |
| ------------------- | -------------------------------- | -------------------------------------------------------------------------------------------- |
| Platform            | Platform                         | Quiver operator org; platform administrators.                                                |
| Practice            | Audiology Practice, ENT Practice | HIPAA CE; clinical foundation; optional `ehr_system` / `ehr_practice_id` for vendor binding. |
| Network             | Network                          | Administrative grouping of practices (ownership parent, multi-instance business, etc.).      |
| Financial structure | Investor                         | Investment stake over a network (or stakeholder to a practice).                              |
| Operations partner  | Support Service                  | Support service may target a network or practice.                                            |

### Diagram — org-type taxonomy

Figures use a **top-to-bottom** layout so they stay readable on letter paper in **portrait** (narrow column). The last box lists **Investor** (financial structure, §2.4) and **Support Service** (operations partner, §2.5).

```mermaid
flowchart TB
  subgraph platformLayer [Platform]
    direction TB
    platform[Platform]
  end
  subgraph practiceLayer [Clinical foundation HIPAA CE]
    direction TB
    audPractice[Audiology Practice]
    entPractice[ENT Practice]
  end
  subgraph networkLayer [Administrative grouping]
    direction TB
    network[Network]
  end
  subgraph otherOrgTypes [Financial and operations org types]
    direction TB
    investor[Investor]
    supportService[Support Service]
  end
```

### Diagram — example ecosystem (Acme), portrait layout

Arrows show **relationship direction for cross-org access traversal** (leading → receiving), not legal ownership for every type. Practice nodes name the **EHR vendor** for illustration; the binding is the optional `ehr_system` / `ehr_practice_id` on `org` (see §2.2).

**Figure 2a — Acme Hearing (investor, practices, RCM)**

```mermaid
flowchart TB
  acmeCapital["Acme Capital Investor"]
  acmeNetwork["Acme Network Acme Hearing"]
  acmeEast["Acme Audiology East practice EHR Sycle"]
  acmeWest["Acme Audiology West practice EHR Suno"]
  acmeRcm["Acme RCM Support Service"]

  acmeCapital -->|Stakeholder| acmeNetwork
  acmeNetwork -->|Portfolio| acmeEast
  acmeNetwork -->|Portfolio| acmeWest
  acmeRcm -->|Support service HIPAA BA| acmeEast
  acmeRcm -->|Support service| acmeNetwork
```

### A worked example

> Acme Network owns Acme Audiology (portfolio). Acme RCM provides revenue-cycle support to Acme Audiology. Acme Capital holds a financial stake and needs read-only visibility across the portfolio.

Representative relationships:

- **Portfolio:** Acme Network (portfolio parent) → Acme Audiology (practice in portfolio).
- **Support service:** Acme RCM (service provider) → Acme Audiology (client).
- **Stakeholder:** Acme Capital (investor) → Acme Network (portfolio company); read-only cross-organization access, with health-information views limited when access is only through this relationship.

These relationships are what the system uses when an admin from one org tries to see, or operate on, data in another org. See §4.

---

## 3. Roles & permissions matrix

There are three effective roles. Two are explicit (the user has a flag); the third is implicit (the user does not have the flag).

| Role               | How you become one                                                                                                     |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| **Platform admin** | Member of the Platform-typed org with the "is admin" flag. Set by another platform admin, or seeded for the first one. |
| **Org admin**      | Member of any non-Platform org with the "is admin" flag. Set by a platform admin or another org admin in the same org. |
| **Regular user**   | Member of any org without the "is admin" flag.                                                                         |

What each can do:

| Capability                                                       | Platform admin       | Org admin                                    | Regular user      |
| ---------------------------------------------------------------- | -------------------- | -------------------------------------------- | ----------------- |
| Sign in to Quiver                                                | yes                  | yes                                          | yes               |
| See their own profile / session                                  | yes                  | yes                                          | yes               |
| Create / edit / deactivate **orgs**                              | yes                  | no                                           | no                |
| Create / edit / delete **org relationships**                     | yes                  | no                                           | no                |
| Create / verify / edit / deactivate **auth domains** for any org | yes                  | no                                           | no                |
| Trigger Cognito reconciliation                                   | yes                  | no                                           | no                |
| Create / edit / deactivate **users** in their own org            | yes                  | yes                                          | no                |
| Create / edit / deactivate **locations** in their own org        | yes                  | yes                                          | no                |
| Operate "as" another org (`X-Org-Context`)                       | yes (any active org) | yes (limited to relationship-reachable orgs) | not exposed today |
| Read another org's users/locations via cross-organization access | yes                  | yes (depending on relationship — see §4)     | depends           |

Regular users today have a session, can refresh and log out, and can read their own session info. There are no end-user-facing read APIs in this system yet — what regular users see is determined by the application surfaces built on top of Quiver, not by this subsystem.

**Practice providers and product surfacing.** Audiology and ENT practices can mark users as **clinical providers** (separate from the admin flag). That persona participates in **feature defaults** for practices. **Locations** navigation is driven by **feature access** and is on by default for **practice managers** (not necessarily for every “org admin” in non-practice org types). For the features-only model, defaults vs overrides, shells, and operator impersonation, see **[Features, roles & shells](features-roles-and-shells.md)**.

---

## 4. Cross-organization access

Cross-org **access levels** (`full`, `read`, `restricted`) are computed from **relationship contexts** (Portfolio, Support service, Stakeholder, Holding). Which contexts may exist between two org types is enforced separately by **org-type pairing rules** in [`relationshipTypeRules.ts`](../packages/types/src/relationshipTypeRules.ts) — that is why, for example, **Portfolio** relationships always target a practice, not a Network row.

When an admin from one org tries to act in another org, the system computes how much access the **network of relationships** allows. There are three levels:

| Level          | What it means in plain language                                                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Full**       | Read and write as if you were a regular admin of the other org. Reserved for "you actually run that org" relationships (e.g., Acme Holdings looking into Acme Audiology). |
| **Read**       | Look but don't touch — see users, locations, and other org-scoped data but not change it.                                                                                 |
| **Restricted** | Only the minimum needed to run a HIPAA Business-Associate workflow. Used whenever the relationship is flagged as a HIPAA Business Associate.                              |

The system walks the chain of relationships from your org to the other org. It only follows links in the **leading → receiving** direction (a **Portfolio** relationship gives the portfolio parent access to the practice in portfolio, not the other way around). The walk has no hop cap. When two paths exist, the system uses the more permissive access level. Platform admins always get **full** access to any active org without walking relationships.

**PHI vs financial / aggregate views:** If **every** granting path to the other org includes at least one **Stakeholder** relationship, the session's `canAccessPhi` flag is **false** — PHI-bearing API routes (guarded with `requirePhiAccess`) return `403`, and the SPA should hide PHI screens. Financial rollup endpoints omit that guard so investors can still see allowed aggregates.

#### Known limitations (forward-looking)

**Per-practice exclusion** under a network-level **Support service** (e.g. one clinic has a conflicting pre-existing vendor contract) is a known real-world case and is **not represented in data yet**. A future design might use an exclusion join table, JSON on `org_relationship`, or another mechanism; coordinate with engineering when the first workflow needs it.

### Example scenarios

**Scenario 1 — A support-service org with a HIPAA BA agreement.**

Setup: Acme RCM has a **Support service** relationship to North Hills Practice (service provider → client), marked HIPAA BA = true.

Result: An admin at Acme RCM gets **restricted** access in North Hills Practice — enough to do their support job but no more. Acme RCM's admin cannot, e.g., delete users in North Hills via the cross-organization channel.

**Scenario 2 — An investor viewing a portfolio (ownership / portfolio visibility, no clinical need).**

Setup: Acme Capital has a **Stakeholder** relationship to Acme Network, and Acme Network has a **Portfolio** relationship to North Hills Practice.

Result: An admin at Acme Capital can operate as North Hills Practice (e.g. request header `X-Org-Context: north-hills`) with **read** access, but **`canAccessPhi` is false** along that path — they should use financial / aggregate product surfaces, not PHI-heavy admin screens.

---

## 5. End-user login experience

What a customer's user actually sees:

1. **They visit the app and click "Sign in".** They land on a single email field. (See [`apps/web/src/routes/auth/AuthInitiatePage.tsx`](../apps/web/src/routes/auth/AuthInitiatePage.tsx).)
2. **They type their work email.** When they press Continue, the app asks the API to look up an identity route for the email's domain. The API responds with either a redirect URL or "no route found".
3. **No route found.** The user sees a generic "no identity route found" message. This happens when nobody has set up an auth domain for their email's domain, or when the auth domain is not yet fully active.
4. **Route found.** The browser is redirected to AWS Cognito's Managed Login. Cognito immediately forwards the user to whichever identity provider was configured (Google Workspace, Entra, an OIDC issuer, a SAML IdP) — or, for Quiver-hosted accounts, shows Cognito's own username/password page. The user authenticates there.
5. **Cognito redirects back.** The browser comes back to Quiver carrying an authorization code. Quiver exchanges that code for tokens, verifies the ID token, finds the local user record by email, marks first-login if necessary, and creates a session cookie.
6. **Organization picker (multi-org users only).** If the account has more than one active org membership, Quiver sends them to `/auth/select-org` to choose which organization to use for this session. A single-membership account skips this step; the API sets `session.activeOrgId` automatically.
7. **The user lands on the app.** They are now signed in. The session cookie is stored as `quiver.sid`, is HttpOnly + Secure + SameSite=Lax, and uses a **rolling** 24-hour idle TTL (each `/auth` or `/api` response resets the countdown). Users with multiple memberships can switch orgs later from the header switcher without signing out.
8. **Session refresh.** While authenticated, the SPA silently calls `POST /auth/token/refresh` on a timer (`useSessionKeepAlive`) so Cognito refresh tokens rotate and the rolling cookie keeps extending while the tab is open; users do not see this happen unless their refresh token has been revoked.
9. **Session expiry.** When the session cookie expires after idle (or the refresh fails with `401`), the SPA clears the full React Query cache (including PHI) and redirects the user to the email page, where they sign in again. Login failures from Cognito/callback bounce show as `?auth_error=` toasts on that page.
   Things the user **never** sees:

- ID tokens, access tokens, or refresh tokens — they never leave the API.
- Their domain's identity-provider name in Cognito — the SPA only ever has the rendered redirect URL.
- Whether their email is or is not provisioned — login failures look the same regardless of cause.

### 5.1 Assistant connection

This is separate from the SPA login above. Turning `platform.assistant_mcp` on does not change sign-in, the session cookie, or logout. The setting defaults to off. While it is off, the account menu has no Assistant item and `/settings/assistant` has no Connect link.

When it is on, **Assistant** in the account menu opens `/settings/assistant`. Connect starts at the API. Disconnect revokes only the assistant grant. The user stays signed in to Quiver.

Tax IDs and practice and location contact details are sent to the assistant host as sensitive business data (no PHI). IWMS reads add contact names, emails, and phones, and vendor-contract account numbers, in the same class. The connector addresses, the empty redirect allowlist, and how to add one exact URI are in [Assistant MCP — operations](assistant-mcp-operations.md).

There is no grace window on the connector's refresh token. A refresh that is retried after a timeout revokes the grant. The user connects again.

A person whose home organization is the platform organization cannot connect.

---

## 6. Just-in-time user provisioning

### 6.1 What it is

Just-in-time (JIT) provisioning lets a user from a customer's SSO domain log in to Quiver for the first time _without_ needing a platform admin to create their account in advance. On the first successful login, the API automatically creates a local `user` row for them.

JIT is **opt-in per auth domain** (controlled by the `allow_jit_provisioning` flag on the `auth_domain` row). It is only available for federated providers (`google_workspace`, `microsoft_entra`, `oidc_generic`, `saml_generic`). Cognito-native (username/password) auth domains are always invite-only.

### 6.2 What a JIT-provisioned account looks like

| Field          | Value                                                                                                                                          |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `is_admin`     | `false` — always invite-only to elevate                                                                                                        |
| `first_name`   | From the IdP's `given_name` claim; empty string if the claim is absent                                                                         |
| `last_name`    | From the IdP's `family_name` claim; falls back to the **email local-part** if the claim is absent                                              |
| `location_ids` | Empty list — must be assigned manually by an org admin                                                                                         |
| `org_id`       | The **primary JIT target** org from `auth_domain_org_membership` (see §6.7), or the sole eligible org when only one membership has JIT enabled |
| Membership     | A `user_org_membership` row in the JIT target org (`is_admin` / `is_provider` false, **non-clinical access `none`**)                           |
| `cognito_sub`  | Bound on the first login (same as pre-provisioned users)                                                                                       |

### 6.3 Enabling JIT for an auth domain

1. In the admin UI, open the auth domain and toggle **Allow just-in-time user provisioning** to on.
2. Via the API: `PATCH /api/auth-domains/:slug` with body `{ "providerConfig": {...}, "allowJitProvisioning": true }`.

**Pre-requisite:** the Cognito IdP for that domain must have correct attribute mappings for `email`, `given_name`, and `family_name`. These are automatically included when creating or updating IdPs after migration 1745644800005. If you have an older IdP, trigger a `PATCH` with the current `providerConfig` to push the attribute mapping to Cognito.

### 6.4 After a JIT user first logs in

The user has a valid session and can access the application, but:

- They have **no admin rights**. If they need org-admin access, a platform admin or org admin must flip `is_admin = true`.
- They are **not assigned to any locations**. Use `PATCH /api/users/:slug` with `locationIds` to assign them. Location assignment is “where they work” and does **not** grant IWMS / planner access.
- They have **no non-clinical grant** (`none`). Clinical features still work; Operational / user admin / VCP planner stay hidden until someone grants **Entire practice** or **Selected operating units**.
- Their `first_name` may be an empty string if the IdP did not send a `given_name` claim. The admin can update it.

### 6.5 Audit trail for JIT provisioning

Every JIT-created user emits a `USER_CREATED` audit row with:

```json
{
  "action": "USER_CREATED",
  "details": {
    "email": "alice@acme.com",
    "provisionedVia": "jit",
    "authDomainSlug": "acme-google",
    "providerType": "google_workspace",
    "targetOrgSlug": "acme-practice"
  }
}
```

This is immediately followed by `COGNITO_SUB_LINKED` and `LOGIN_SUCCESS` audit rows in the same login flow — the same sequence as any pre-provisioned user's first login.

### 6.6 Disabling JIT after it was on

Turning `allowJitProvisioning` off on an auth domain does not affect users already created via JIT — they keep working until explicitly deactivated. New first-time logins from that domain will receive `auth_error=not_provisioned` and need to be invited manually.

### 6.7 Shared domains and multiple organizations

Some customers operate more than one Quiver org under the same email domain (for example a support-service org and an investor org). Each auth domain still has **one owning org** (DNS + Cognito lifecycle). Additional orgs are **co-tenants** linked in the **Eligible organizations** section on the auth-domain admin page.

| Concept            | Meaning                                                                                                    |
| ------------------ | ---------------------------------------------------------------------------------------------------------- |
| Owner              | The org that created the auth domain; always listed; cannot be removed from eligibility                    |
| Co-tenant          | Another org allowed to invite users `@domain` and (optionally) receive JIT sign-ins                        |
| Primary JIT target | Exactly one co-tenant (or the owner) marked **Primary JIT** — first-time SSO users are created in that org |

**Invites:** when you add a user whose domain is shared, the invite form offers an organization picker if more than one eligible org applies.

**Ambiguous JIT:** if JIT is enabled on multiple memberships but none is primary, first-time login fails (audited as `jit_ambiguous`). Mark one membership as primary before enabling JIT on a second org.

---

## 7. Operating "as" another org (X-Org-Context)

Quiver lets an admin (with appropriate permissions) **operate as another organization** — make a request that runs **as if** they were in that org's tenancy. Under the hood this uses the HTTP request header `X-Org-Context: <org-slug>`, which the API consults on every authenticated request.

What happens when the header is set:

- The API verifies the target org exists and is active.
- The API checks whether you have access to it (you're a platform admin, or you have a path through allowed relationships).
- If allowed, the rest of the request runs against that org — listing users, creating locations, etc., are scoped to the target.
- If denied, the API responds `403` (`/problems/cross-org-denied`) and writes an audit row of action `CROSS_ORG_DENIED` (or `ACCESS_DENIED` when the target org doesn't exist or is inactive).

This is the **only** way to operate against another org's data. There is no implicit cross-organization leakage — without the header, every request is scoped to your home org.

Today this header is read by the API and exercised in tests; the production admin SPA does not yet expose a UI affordance for setting it dynamically. Platform admins who need to act in another org typically do so through the platform-admin endpoints that already accept an `:orgSlug` URL segment (e.g., `POST /api/orgs/:orgSlug/auth-domains`).

Every cross-organization action is audited with `effective_org_id` set to the target org, so audit reviewers can always tell when a platform admin operated in a customer org rather than in their own.

### 7.1 Acting as another user (platform impersonation)

**Org context** (`X-Org-Context`) switches which **organization** rows apply for a request, but the **user** is still the signed-in account.

**User impersonation** is for **platform operators** only: it swaps the **effective** user (and their home org / roles) for the rest of the session so the operator experiences Quiver **as that user**, including `GET /api/me/feature-access` and customer routes. It is driven by the server session (`actingAsUserId`), **not** a client header — start with `POST /api/me/impersonate` `{ "userId": <id> }`, stop with `DELETE /api/me/impersonate`. The SPA shows a banner (target email + **current org name**), an **Impersonate user…** dialog on the operator shell (org slug + email search via `GET /api/me/impersonate/candidates`), and a per-row Impersonate action on org user lists.

Operational rules:

- Targets must be **active** users in an **active** org; you cannot impersonate another **platform admin**.
- **Start** and **stop** write `IMPERSONATION_STARTED` / `IMPERSONATION_STOPPED` audit rows. While impersonating, other audit rows set **`actor_user_id`** to the operator and **`acting_as_user_id`** to the target so SQL can answer “who did what on behalf of whom.”
- **`GET /api/me/impersonate/candidates`** lists users in a chosen org (operator only) for the picker.
- **Active org (hats):** starting impersonation clears `session.activeOrgId` so the session begins on the target’s **default org**. Operators may then switch among the target’s memberships with `POST /api/me/active-org` or the account-menu **Working as** control (same as the customer). The principal’s roles/features follow the active membership; the banner and header show the current org. There is no `/auth/select-org` redirect while impersonating.

---

## 8. Onboarding a new customer — step by step

This walkthrough assumes you are a platform admin and the customer is a new org with no prior data.

For multi-hat staff, partner vendors, investor packs, earnout/reporting collections, and guided admin UX beyond this checklist, see **[Organization multi-capacity, collections, and lifecycle](org-multi-capacity-and-lifecycle.md)**. Intent → create → relate → memberships tables live in **§15 Scenario cookbook**; org-type picker guidance in **§16**; Arrow live-config checklist in **§17**.

### Step 1 — Create the organization

UI route: [`/admin/orgs/new`](../apps/web/src/routes/admin/orgs/new.tsx) (scenario-first wizard; Advanced still allows a manual type pick).

Provide:

- **Name** — what shows up in the admin UI.
- **Type** — pick via scenario or the closest fit from §2 / §16 (Audiology Practice, ENT Practice, Network, etc.).
- **Slug** (optional) — leave empty to let Quiver generate a URL-safe identifier.
- **HIPAA Covered Entity** — set when the org is itself a Covered Entity.

The API endpoint underneath is `POST /api/orgs`. Audit row: `ORG_CREATED`.

### Step 2 — Establish relationships

UI route: open the new org via [`/admin/orgs`](../apps/web/src/routes/admin/orgs/index.tsx) → click the org → "Relationships" tab. Component: [RelationshipsPanel](../apps/web/src/components/admin/orgs/RelationshipsPanel.tsx).

Decide what other orgs touch this one. Common patterns:

- A new audiology practice held by an existing **parent network** → add a **Portfolio** relationship from the network (portfolio parent) to the new practice (practice in portfolio). (**Not** HIPAA BA — portfolio parents aren't BAs of practices in their portfolio.)
- A new practice that receives RCM from a support-service org → add a **Support service** relationship from the RCM org to the new practice (or to the practice's parent **Network**). Mark **HIPAA BA = true** if the support service handles PHI under a Business-Associate Agreement.
- An investor needs portfolio read into a network or practice → create an **Investor**-typed org if needed, then add a **Stakeholder** relationship from that investor to each network or practice they should see. Stakeholder relationships **cannot** be HIPAA BA and always imply **read-only** cross-organization access with **health-information views limited** when viewing downstream orgs.

| Real-world situation                         | Relationship to create                                                         |
| -------------------------------------------- | ------------------------------------------------------------------------------ |
| Parent holds clinics in portfolio            | **Portfolio:** `network` org → `aud_practice` or `ent_practice`                |
| RCM / billing vendor (operates in your data) | **Support service:** `support_service` org → practice or `network`             |
| Fund / investor visibility                   | **Stakeholder:** `investor` org → `network`, `aud_practice`, or `ent_practice` |

Each relationship is created via `POST /api/org-relationships`. Audit row: `RELATIONSHIP_CREATED`.

### Onboarding an investor org

1. Create an org of type **Investor** (same admin form as other customer orgs).
2. Add **Stakeholder** relationships from that investor org to each network or practice they should see (read-only in cross-organization terms).
3. Do **not** expect HIPAA BA toggles on stakeholder relationships — the product treats investors as **non-PHI** viewers; use financial rollup UIs and APIs that omit `requirePhiAccess`.

### Step 3 — Create the auth domain

UI route: [`/admin/auth-domains`](../apps/web/src/routes/admin/auth-domains/index.tsx) → "New auth domain". The wizard ([AuthDomainCreateWizard](../apps/web/src/components/admin/authDomains/AuthDomainCreateWizard.tsx)) walks you through three steps.

**3a — Identify the domain.**

- Choose the **organization** whose users will sign in via this domain.
- Enter the **email domain** the customer's users actually use (e.g., `acme-audiology.com`). One auth domain per email domain.
- Pick the **provider type**:

| Provider type           | Use when                                                                                                                               |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Quiver (Cognito native) | The customer wants Quiver-hosted username/password accounts — no external IdP.                                                         |
| Generic OIDC            | A vanilla OIDC provider (Okta, Auth0, etc.). Requires `client_id`, `client_secret`, and the issuer URL.                                |
| Google Workspace        | The customer's email is on Google Workspace. Requires `client_id` + `client_secret` from a Google OAuth app. Issuer is fixed.          |
| Microsoft Entra         | The customer's email is on Microsoft 365 / Entra. Requires `client_id` + `client_secret` and either an explicit issuer or a tenant ID. |
| Generic SAML            | The customer has a SAML 2.0 IdP. Requires either a metadata URL or a metadata XML blob.                                                |

- Optionally provide a **slug**; otherwise Quiver generates one. The slug is used as the secret-store path key and (after truncation) the Cognito identity-provider name.
- For **Quiver (Cognito native)** only, you may enable **Email one-time passcode sign-in** so users can choose a code-by-email path in addition to Cognito’s hosted username/password page. This requires the Cognito module’s OTP Lambdas and SES configuration (see [infra/modules/cognito/README.md](../infra/modules/cognito/README.md)).

**3b — Provide provider-specific configuration.**

The wizard shows the right fields for the provider type chosen. When the provider is OIDC-flavored, the `client_secret` is sent up but **never stored in readable form** — the API encrypts it into a dedicated column and strips the raw value from the provider configuration it saves. Nothing reads it back for a human: list and detail responses contain neither the secret nor any pointer to it, and there is no reveal action. Only Cognito provisioning decrypts it, on the server.

The API endpoint underneath is `POST /api/orgs/:orgSlug/auth-domains`. Audit row: `AUTH_DOMAIN_CREATED`.

**3c — Verify domain ownership.**

The API returns a verification record on creation. The wizard ([DnsVerificationStep](../apps/web/src/components/admin/authDomains/DnsVerificationStep.tsx)) shows you:

- The **host** to add at the customer's DNS (always `_quiver-verify.<their-domain>`).
- The **value** to put in the TXT record (always begins with `quiver-verify=`).

Send these to the customer with instructions to publish the TXT record at their DNS provider. Once the customer confirms it's published, click **"I've added it — verify"**. Quiver's API does the DNS lookup synchronously (5-second timeout, up to 3 retries) and reports back. Audit rows: `DOMAIN_VERIFY_ATTEMPTED`, then either `DOMAIN_VERIFIED` (success) or `DOMAIN_VERIFY_FAILED` (with the records observed).

**3d — Add co-tenant organizations (optional).**

On the auth-domain detail page, use **Eligible organizations** → **Add organization** when the same email domain should serve users in more than one Quiver org. Set **JIT** and **Primary JIT** per row when first-time SSO should land in a specific org. The owning org's JIT toggle (auth-domain edit dialog) stays the master switch and keeps the owner membership in sync.

### Step 4 — Sync to Cognito (automatic on verify)

On a successful DNS verification, Quiver immediately tries to provision the matching identity provider in Cognito (or, for `cognito_native`, just marks the row active). For federated providers it also **enables that IdP on the central Cognito app client** (`SupportedIdentityProviders`), so Managed Login accepts `identity_provider=<cognitoIdpName>` without a manual console step. The status visible in the admin UI follows this progression — see [SyncStatusBadge](../apps/web/src/components/admin/authDomains/SyncStatusBadge.tsx):

| Status             | Meaning                                                                         |
| ------------------ | ------------------------------------------------------------------------------- |
| **Unverified**     | Row created. Customer hasn't proven domain ownership yet.                       |
| **Verifying**      | DNS lookup in progress.                                                         |
| **Verified**       | DNS check passed. Cognito provisioning is about to start (or has been retried). |
| **Provisioning**   | Quiver is calling Cognito to create the identity provider.                      |
| **Active**         | Done. Users on this email domain can sign in.                                   |
| **Deprovisioning** | Quiver is removing the identity provider from Cognito (during deletion).        |
| **Inactive**       | Row is soft-deleted.                                                            |

If Cognito returns an error during provisioning (including failure to attach the IdP to the app client after create), the row falls back to **Verified**, an audit row of action `COGNITO_SYNC_FAILED` is written with the underlying error and `details.phase` (`provision`, `attach`, or `attach_rollback`), and the operator can re-trigger by hitting verify again. The customer's DNS record does not have to be re-added.

### Step 5 — Add users and locations

For each end user the customer needs:

1. UI route: from the org detail page, click **Users** → opens [`/admin/orgs/:slug/users`](../apps/web/src/routes/admin/orgs/[slug]/users.tsx). The customer shell uses `/users`.
2. If the organization has **no active auth domain**, **Add user** is hidden. Operators see a link to configure the auth domain on the org; org admins are told a platform administrator must add one first. Finish §3–§4 (the domain must be **active**, not merely drafted) before inviting anyone. Platform is the exception: it can invite operator staff without an auth domain when that email is not bound to a customer domain.
3. Provide **email**, decide whether they are an org admin, and (optionally) assign them to one or more locations. Set **Non-clinical access** separately: **None** (default), **Entire practice**, or **Selected operating units**. Location checklists are “where they work” and do not change access.
4. On a practice roster, unmatched EHR staff rows show **Invite** when the staff record has an email on an eligible domain. That creates a linked Quiver user (`invited`) with the EHR name; they complete sign-in via SSO. Rows with no email keep Invite disabled.
5. The API enforces that the user's email domain matches an **active** auth domain and that the target org is in that domain's **eligible organizations** list. Platform is **not** a valid home org for a customer email domain. For shared domains, the invite dialog defaults to the **Primary JIT** organization; confirm or change it before saving. When the domain has exactly one eligible organization and you are working in a different one, the dialog names the organization the user will land in — the invite follows the email domain, not the page you are on. If you forgot to verify the auth domain first, this step will fail — finish §3–§4 first.

The auth-domain detail page lists every user whose email is on that domain, including their home org, with **Show deactivated** for users who have been soft-deleted. If a user was homed on the wrong org (or on Platform before the affiliation check), open them from that roster and use **Change home organization**. That action is platform-operator only. Removing the home-org membership is blocked until you move home first.

**Change home organization** keeps the user an admin if they were one, and moves you to the user's page under the new organization when you also remove the previous membership. Clinical provider is a practice-only role, so it is dropped when the destination is not a practice.

**Go-live grant checklist (before the first cohort signs in):**

1. For each practice, grant **Entire practice** to finance, exec, and practice-wide managers.
2. Grant **Selected operating units** to unit managers (e.g. Lakeside / Riverton) — including Organization admins who should not see the other unit.
3. Optional operator cutover: `POST /api/users/grant-practice-wide` grants practice-wide to all current members of the org (`requireOperator`). Use this once when turning the filter on for an already-populated practice; new invites still start at `none`.

The migration does **not** backfill. Existing members without a grant lose IWMS / planner / user-admin until granted. Clinical nav is unchanged.

For locations: [`/admin/orgs/:slug/locations`](../apps/web/src/routes/admin/orgs/[slug]/locations.tsx). Each location has a name, a type (`physical` or `virtual`), and optional address/phone fields.

User creation audits `USER_CREATED`. **Add user** still creates the row with placeholder name `"Pending User"`; the actual name fills in from identity-provider claims on first sign-in. **Invite** from an EHR staff row copies the EHR name instead; first sign-in can still overwrite names from those claims.

### Step 6 — Test end-user login

Send the customer's first user the SPA URL. They should be able to:

1. Type their work email on the sign-in page.
2. Be redirected to their identity provider (or to Cognito's username/password page for `cognito_native`).
3. Authenticate.
4. Land back in Quiver.

If anything fails, consult §13.

---

## 9. Day-2 operations

### 9.1 Deactivating an org

`DELETE /api/orgs/:slug` sets `deactivated_at`. The org is **soft-deleted**: data is preserved, the row is hidden from default queries, and any user under that org will be locked out on their next request (the principal middleware re-checks the org's active state every request). Audit: `ORG_DEACTIVATED`.

Deactivation also **prunes group-unit memberships** on practice-group Networks that could reach this org (portfolio and holding, with no hop cap), then **soft-deletes every active relationship edge** where the org is source or target, including retired context codes. It does **not** wipe the deactivated org’s own group-unit composition. `ORG_DEACTIVATED` details include `edgesDeactivated` (context-code keys) and `clinicalSupportServicesWithoutBa`, and no edge payload. When `clinicalSupportServicesWithoutBa` is greater than zero, list active support-service orgs with clinical grants still on and no active BA support-service edge, then turn clinical off or add a BA edge. The last-BA 400 still applies only to `DELETE /api/org-relationships/:slug`. Pruning is **lossy**: `PATCH` `{ "deactivatedAt": null }` does not restore the join rows.

To re-activate, `PATCH /api/orgs/:slug` with `{ "deactivatedAt": null }`. Reactivating an org does not restore its relationship edges. An operator creates the edge again. Until then the org has no IWMS scope and no cross-org access through those edges. That is the product rule.

Turning `is_practice_group` **on** via `PATCH /api/orgs/:slug` upgrades that org’s active memberships still at `nonclinical_scope = none` to entire-group so IWMS and other non-clinical surfaces do not 403, re-keys `org_feature_grant` from `org_admin`/`org_user` to `practice_manager`/`practice_provider`/`practice_pcc` (stripping IWMS `operational.facilities.manage` and `operational.equipment.manage` from Provider and PCC), and marks existing non-admin memberships (active and deactivated) plus the `user.is_provider` mirror as Provider. Audit writes `ORG_UPDATED` (with `practiceGroupEnabled`, `membershipsUpgraded`, `grantCellsRekeyed`, and `providerFlagsSet`) and `FEATURE_OVERRIDE_UPDATED`. Clearing `is_practice_group` (blocked with `400` while active group units exist) or changing a practice group to a non-practice type (such as Support Service or Investor) runs a fail-closed off re-key (`org_admin` ← `practice_manager`, `org_user` ← `practice_provider && practice_pcc`), clears `is_provider` on all memberships (active and deactivated) and the `user.is_provider` mirror, and audits `ORG_UPDATED` (`grantCellsRekeyed`, `providerFlagsCleared`) plus `FEATURE_OVERRIDE_UPDATED`. Changing a practice group to a plain Audiology or ENT Practice stays in the practice-role family and leaves `practice_*` grants and `is_provider` untouched. Changing a plain practice (`is_practice_group = false`) to or from a non-practice type does not re-key grants or change `is_provider` (roles still follow the new org type). Changing any customer organization to the Platform type (`type = 0`) is rejected with `403`.

### 9.2 Deactivating a user

`DELETE /api/users/:slug` sets `deactivated_at`. The user keeps their session cookie but the next API call rejects with `401` because principal reload sees the deactivation. Audit: `USER_DEACTIVATED`. Unit-scoped admins cannot deactivate a practice-wide user.

### 9.2.1 Granting non-clinical (operating-unit) access

On the user create/edit dialog and the memberships panel, **Non-clinical access** is separate from the Locations checklist. Grants apply on **practice** hats and **practice-group Network** hats. Regular (non-group) Networks stay unrestricted.

| Grant                                           | Effect                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **None** (default; new invites)                 | Clinical nav works. Operational, Financial dashboards, Admin users/locations, and VCP planner are hidden. APIs return `403 /problems/operating-unit-scope-required`. A practice admin on an org with no active operating units is the exception: that default resolves as entire practice until the first unit exists. A non-admin at `none` stays denied. |
| **Entire practice** / **Entire practice group** | Unrestricted within that hat, including future units and unassigned locations. Same stored enum (`practice`); UI label only.                                                                                                                                                                                                                               |
| **Selected operating units**                    | IWMS lists and planner actuals limited to those units’ locations. On a practice-group hat the checklist is **group units** only (expanded to member leaf locations). Unassigned locations are hidden. Plan CRUD and operating-unit create/deactivate stay unrestricted-only.                                                                               |

Who may write grants on a practice or practice-group membership:

- Operators and practice-wide (or entire-group) admins of that org: any value.
- Unit-scoped admins: only `units` whose set is a **subset of their own units**. Cannot set `practice`. Cannot assign a unit they do not hold. Cannot change flags/grants on a practice-wide / entire-group user.
- Non-admins: cannot write grants.

A Riverton manager can be Organization admin without seeing Lakeside. Regular Network hats do not use operating-unit grants; instead, business features marked `networkAssigned` (`operational.facilities.manage` and `operational.equipment.manage`) use per-person **Assigned features** on the regular Network membership row (see §9.2.3). A unit-scoped grant on a **practice-group** hat is **preserved** under downward `X-Org-Context` (intersected with the target practice’s locations) so drilling into Practice A with a Riverton group grant does not reveal Lakeside. Operators not impersonating stay unrestricted. Existing practice-group memberships were backfilled to entire-group when grants were turned on so those hats were not locked out. The same upgrade runs when an operator later flips `is_practice_group` on. A home grant of `none` on a practice-typed org now stays `none` under `X-Org-Context` (it used to become unrestricted).

### 9.2.3 Per-person feature assignments and access visibility

On a **regular Network** (`type = network`, `is_practice_group = false`), IWMS features (`operational.facilities.manage`, `operational.equipment.manage`, and `operational.staff.manage`) are not granted to everyone in a role automatically. The practice dashboard, the portfolio dashboard, VCP Calculator, and VCP Planner are also per person, on this hat and on every other hat:

1. **Role eligibility ceiling:** Under **Admin → Feature Access**, turning a person-assigned feature on for a role makes that role **eligible**. Turning it off immediately denies access even if an assignment row exists. The plain reason is **role not eligible**.
2. **Assigning features to a person:** Any holder of `org-admin.users.manage`, and operators, can assign. Open the user’s detail page (`/users/:userSlug` or `/admin/orgs/:slug/users/:userSlug`), go to **Memberships → Assigned features**, and click **Assign feature**. The section stays hidden when that membership has nothing to assign or show. On a Network or practice group the scope is a practice list, including when the organization has no active practices: choose **Entire network** or specific practices. On a practice, Support Service, Investor, or Platform, the assignment covers the whole organization. Pick a reason code, and optionally add a note. Nobody can assign or edit their own feature assignments, so the first admin of a new organization needs an operator or a second admin. A person added after ship, and a member who is reactivated, has none of the four financial and VCP keys until someone else assigns them.
3. **Inspecting access:** Open the **Access** tab on any user detail page to see effective per-hat capabilities with plain-language reasons (`granted by assignment`, `granted by role`, `not assigned`, `role not eligible`, `PHI restricted`) plus paginated **Access history**. On the **Users** list, use the **Has feature** (and on regular Networks, **Practice**) filter to answer “who has access to X?”; **Admin → Feature Access** shows clickable holder counts per feature linking directly to that filtered view.
4. **What revoking the four keys withholds:** Dashboards, KPI history, and VCP only. Equipment values, contract amounts, and clinical review amounts still show with the IWMS or clinical keys. Revoking the practice dashboard or the portfolio dashboard also removes Operational Triage worklists, because the catalog ties those worklists to the dashboard key. Saved plans contain clinic actuals and stay readable under either VCP key, so revoking only the planner does not hide planner-derived figures in an existing plan.
5. **Portfolio and hat changes:** Removing a practice from a Network or a practice group prunes that practice from selected-practice assignments and revokes an assignment left with zero practices. Changing organization type revokes a person row the new hat cannot keep, including a selected-practice financial or VCP row that would otherwise become the whole organization, and writes an audit row. Deactivating the organization, or removing the membership, revokes every active assignment (`revoked_via = system`).
6. **Rollback:** Roll the application back to the previous release first, then roll this migration back. `down()` deletes only the untouched all-practices system rows this migration created. It does not delete a row an admin has revoked or edited, and it does not delete `audit_log` rows. With the new code still deployed, rolling the migration back removes those rows and the four keys deny until the code is rolled back too.

### 9.2.2 Practice-group roles and Clinical Provider flag

Practice-group Networks (`is_practice_group = true`) use the same **Manager / Provider / PCC** role family as practices while remaining in the portfolio shell. Setting the **Clinical provider** flag (`is_provider = true`) is allowed on practice orgs and practice-group Networks, and rejected (`422`) on regular Networks, Support Services, Investors, and Platform.

- **Adding a new user or membership:** The inviter chooses Manager (`isAdmin`) and/or Provider (`isProvider`). Leaving Provider unchecked creates a PCC (`practice_pcc`).
- **JIT sign-in:** A user auto-provisioned into a practice group via an auth domain gets `isAdmin = false, isProvider = false` (PCC).
- **Home-org move:** Moving a user via `PUT /api/users/:slug/home-org` into a practice or practice group carries `isProvider = true` when the user already has it; moving to a regular Network, Support Service, Investor, or Platform clears it.
- Re-adding a member: tick Provider if they provide; the rollout Provider flag survives only a direct reactivation or a home-org move.

### 9.3 Deactivating a location

`DELETE /api/locations/:slug` sets `deactivated_at`. The location is hidden from default lists; assignments stay in the join table but only active locations show up in the user's `locationIds`. Direct **group-unit location membership** is deleted in the same transaction so another group can claim the site and reactivation does not silently rejoin the old group. Audit: `LOCATION_DEACTIVATED`.

### 9.4 Deleting a relationship

`DELETE /api/org-relationships/:slug` **soft-deletes every context** (portfolio, holding, support service, and stakeholder): `deactivated_at` is set and the row is preserved. That is what lets a portfolio practice be assigned to a new owner while keeping at most one _active_ owner, and it lets any other edge be created again. The audit row of action `RELATIONSHIP_DELETED` still carries a snapshot of the relationship in `details`. Audit any deletion explicitly before performing it.

After the edge is gone, Quiver **prunes group-unit memberships** on practice-group Networks that could reach the source org (including the source itself). Counts land on the same `RELATIONSHIP_DELETED` audit `details`. Removing the last HIPAA-BA Support Service client edge is rejected while that Support Service still has clinical access enabled. Creating an edge whose source or target org is deactivated returns 400, the same response as a missing org.

### 9.5 Reconciling Cognito drift

If you suspect that the Cognito user pool has been edited outside Quiver (manual deletion of an identity provider, or a Terraform apply that reset the app client's supported IdPs before `lifecycle.ignore_changes` was added), call `POST /api/internal/auth-domains/reconcile` or click **Reconcile** in the auth-domain admin UI. The endpoint **re-attaches** federated IdPs that exist in the pool but are unchecked on the app client, then returns `{ drift, repaired, errors }`. Remaining `cognito_idp_missing` rows need DNS **Verify** again to recreate the pool IdP.

### 9.6 Rotating an OIDC client secret

When a customer rotates their OIDC application's client secret, you can update Quiver without a full re-creation:

1. UI: open the auth domain in `/admin/auth-domains/:slug`, choose **Edit**, and supply the new `client_secret`.
2. API endpoint: `PATCH /api/auth-domains/:slug` with `{ "providerConfig": { ..., "client_secret": "<new>" } }`.
3. Quiver encrypts the new secret into the auth-domain row (replacing the old ciphertext in place), strips the raw value from the request, and tells Cognito to update the IdP's `client_secret`. Both happen in a single transaction; if Cognito fails, the DB is rolled back and the response is `502 /problems/upstream-error`.
4. Audit: `AUTH_DOMAIN_UPDATED` on success.

The secret is capped at 256 characters (measured IdP secrets are 41 characters; ~6× headroom); a longer value is rejected as a `400` before anything is stored. Because the value lives in the row rather than a cached Secrets Manager entry, the change takes effect immediately — there is no cache window in which a login could still use the old secret.

### 9.7 Rotating the API's session secret

Update the value at `quiver/{env}/session-secret` in Secrets Manager (or the `SESSION_SECRET` env var on the API task). Restart the API task. Existing sessions are invalidated and users will need to sign in again — this is intended; the secret is what proves the session cookie hasn't been forged.

### 9.8 Changing platform settings (Suno tunables)

UI: **Platform admin → Platform settings** ([`/admin/platform-settings`](../apps/web/src/routes/admin/platform-settings/index.tsx)).

Operators change **global operational tunables** here — starting with the Suno partner API client (base URL, page delay, retries). Save writes the `platform_setting` table. Running API tasks pick up the change within about 60 seconds; an in-flight harvest finishes on the values it started with. No Terraform apply or ECS task replacement is required.

Environment variables `SUNO_API_BASE_URL`, `SUNO_API_PAGE_DELAY_MS`, `SUNO_API_MAX_RETRIES`, and `SUNO_API_RATE_LIMIT_MAX_RETRIES` still win when **explicitly set** on the API task. That is break-glass, not the normal path — the UI badges those fields as **Overridden by environment**. Leave the variables unset so the page takes effect. See [Identity architecture §10.5](identity-and-auth-architecture.md#105-platform-settings) and [CDR ingest operations](cdr-ingest-and-clinical-review-operations.md).

---

## 10. Audit trail

### 10.1 What gets captured

Every authenticated mutation, every login attempt (successful or not), every cross-organization access attempt (granted or denied), and every auth-domain lifecycle event writes one or more rows to the `audit_log` table. The captured shape is:

- **actor_user_id** — who performed the action (null for pre-login events). When impersonating, this is the **operator**, not the impersonated user.
- **actor_org_id** — the actor's home org.
- **acting_as_user_id** — when impersonating, the **target** user the operator is acting for; otherwise null.
- **effective_org_id** — the org the action ran _in_. When equal to actor's home org, this is a normal action; when different, it tells you the actor was operating cross-organization.
- **action** — short stable string like `LOGIN_SUCCESS`, `USER_CREATED`, `CROSS_ORG_DENIED`. The full vocabulary is enumerated in the architecture doc (§8.4).
- **resource_type** + **resource_id** — what was acted on (e.g., `user`, `auth_domain`).
- **details** — a JSON blob with action-specific info (slug names, change diffs, denial reasons). **Sensitive keys** (anything matching `password`, `token`, `secret`, or `*_secret`) are replaced with `[REDACTED]` before insert.
- **request_id** — auto-generated (or sourced from `X-Request-Id`), placed inside `details.requestId`. Lets you correlate two audit rows produced by the same HTTP request.
- **request_path**, **request_method** — what URL was hit.
- **user_agent** — from the request header, truncated to 512 chars.
- **ip_address** — from `X-Forwarded-For` (first hop) or `req.ip`.
- **created_at** — when the row was inserted.

### 10.2 Who can read it

**Today, only people with database access.** There is no `GET /api/audit-logs` route yet. Until that ships:

- Use the database directly (read-only credentials are sufficient).
- Indexed read patterns include: by actor user, by resource (type + id), by actor org, by effective org, and by **acting_as_user_id** (impersonation). Filter by `created_at` to bound the time window.

### 10.3 Retention

Application code does not delete or archive `audit_log` rows. Database-level retention (vacuum, archival to S3, etc.) is governed at the AWS/Aurora layer per the deployment's compliance posture. CloudTrail covers AWS-side actions independently and is configured per [../AWS_ARCHITECTURE.md](../AWS_ARCHITECTURE.md) to land in a KMS-encrypted S3 bucket.

### 10.4 What you should expect to see for routine activity

- A single user signing in: `LOGIN_SUCCESS` (and possibly `COGNITO_SUB_LINKED` on first ever login).
- A user signing out: `LOGOUT`.
- An admin onboarding a customer: `ORG_CREATED`, several `RELATIONSHIP_CREATED`, `AUTH_DOMAIN_CREATED`, `DOMAIN_VERIFY_ATTEMPTED`, `DOMAIN_VERIFIED`, several `USER_CREATED`, several `LOCATION_CREATED`.
- An audit-worthy denial: `AUTHZ_FORBIDDEN` (non-admin tried an admin route), `ACCESS_DENIED` (non-platform-admin tried a platform-only route), `CROSS_ORG_DENIED` (admin tried to act in an org they had no path to).
- An IdP issue: `COGNITO_SYNC_FAILED` with `phase: provision | update | deprovision` and an underlying error code/message.

---

## 11. Configuration reference (deployment-time)

This section is for the engineer setting up a new environment (dev, staging, prod). Names and meanings come from [`apps/api/src/config/env.ts`](../apps/api/src/config/env.ts) and [`apps/api/src/services/secrets/SecretsLoader.ts`](../apps/api/src/services/secrets/SecretsLoader.ts).

### 11.1 Required at startup

| Variable                 | Why                                                                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `COGNITO_USER_POOL_ID`   | Identifies the Cognito user pool the API talks to; used for JWKS discovery and IdP CRUD.                                                                      |
| `COGNITO_APP_CLIENT_ID`  | The OAuth client used by the SPA flow; also the `aud` checked on ID tokens.                                                                                   |
| `COGNITO_OAUTH_BASE_URL` | The base URL of Cognito's hosted UI domain (or your custom domain), e.g., `https://your-domain.auth.us-east-2.amazoncognito.com`. No trailing slash, no path. |
| Database credentials     | Either via individual env (`DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` / `DB_NAME`) or via the `quiver/{env}/db-credentials` secret.                    |

### 11.2 Optional with sensible defaults

| Variable                               | Default                                   | Notes                                                                                                                                      |
| -------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `AWS_REGION` (or `AWS_DEFAULT_REGION`) | `us-east-2`                               | HIPAA workloads must use `us-east-2` or `us-west-2` per [../AWS_ARCHITECTURE.md](../AWS_ARCHITECTURE.md) §4.                               |
| `QUIVER_ENV` (or `ENV_NAME`)           | `dev`                                     | Used as the prefix for every Secrets Manager name.                                                                                         |
| `API_PUBLIC_BASE_URL`                  | `http://localhost:3000`                   | Public origin of the API; used to construct `redirect_uri`.                                                                                |
| `SPA_BASE_URL`                         | `http://localhost:3001`                   | Default origin for post-login redirect.                                                                                                    |
| `AUTH_REDIRECT_HOST_ALLOWLIST`         | `localhost,localhost:3000,localhost:3001` | Comma-separated hostnames the API will accept as `next` after login.                                                                       |
| `AUTH_DEFAULT_NEXT_PATH`               | `/`                                       | Path to send users to when no `next` is provided.                                                                                          |
| `SESSION_COOKIE_NAME`                  | `quiver.sid`                              | Override only if you have to.                                                                                                              |
| `SESSION_COOKIE_DOMAIN`                | unset                                     | Set when the SPA and API are on different subdomains of the same parent.                                                                   |
| `SESSION_SECRET`                       | (read from Secrets Manager)               | If ≥ 32 chars, used directly; otherwise loaded from `quiver/{env}/session-secret`.                                                         |
| `COGNITO_APP_CLIENT_SECRET`            | (read from Secrets Manager)               | Only when the app client is confidential **and** Secrets Manager is unavailable.                                                           |
| `AUTH_SYSTEM_AUDIT_ORG_ID`             | `1`                                       | Used as `actor_org_id` for pre-login audit rows (e.g., login failures by unknown users). Should be the platform org's id in production.    |
| `TRUST_PROXY`                          | unset                                     | Set to `1` (or `true`) when the API runs behind a load balancer / reverse proxy so `secure: true` cookies and IP detection work correctly. |
| `SUNO_API_BASE_URL`                    | unset (catalog `https://prod.suno.tech`)  | Break-glass override for Platform settings. Leave unset so **Platform admin → Platform settings** takes effect.                            |
| `SUNO_API_PAGE_DELAY_MS`               | unset (catalog `1000`)                    | Same — harvest page delay.                                                                                                                 |
| `SUNO_API_MAX_RETRIES`                 | unset (catalog `5`)                       | Same — 5xx / network retries.                                                                                                              |
| `SUNO_API_RATE_LIMIT_MAX_RETRIES`      | unset (catalog `12`)                      | Same — 429 retries.                                                                                                                        |

### 11.3 Secrets Manager paths

All three are read by the API at runtime, and all three are **system-wide** — one per environment, not one per customer:

| Path                                        | Contents                                                                                                                      |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `quiver/{env}/db-credentials`               | DB user / password JSON. Read at startup.                                                                                     |
| `quiver/{env}/session-secret`               | Express session signing secret. Read at startup; cached.                                                                      |
| `quiver/{env}/cognito-app-client`           | `{ clientId, clientSecret }` JSON for the central app client.                                                                 |
| `quiver/{env}/cognito-assistant-app-client` | `{ clientId, clientSecret }` JSON for the assistant app client. Central CMK. Written after Terraform apply, not by Terraform. |

Per-auth-domain OIDC client secrets used to live here, one Secrets Manager entry per domain. They are now encrypted columns on the auth-domain row, so there is nothing per-customer to find in Secrets Manager and nothing to clean up when a domain is deleted. See [Secrets and encryption](secrets-and-encryption.md).

### 11.4 Cognito user pool prerequisites

Before the API can finish handling any login, the user pool must:

- Have one App Client with `client_id = COGNITO_APP_CLIENT_ID`.
- Allow the OAuth flows: Authorization Code Grant.
- Allow the OAuth scopes: `openid email profile`.
- Have a callback URL of `${API_PUBLIC_BASE_URL}/auth/callback`.
- Have signed-out URL configured to the SPA's logged-out screen if you want a clean Cognito sign-out experience.
- For the assistant, a second app client whose callback is `${API_PUBLIC_BASE_URL}/auth/assistant/callback`, whose scopes are `openid` and `quiver/api.read`, and whose secret lives at `quiver/{env}/cognito-assistant-app-client`. The SPA client does not gain that scope. Leave `PLATFORM_ASSISTANT_MCP` unset; the catalog default is off.

The API does **not** create the user pool or its app client; those are infrastructure-as-code concerns and are described in [../AWS_ARCHITECTURE.md](../AWS_ARCHITECTURE.md). The API does manage **identity providers within** the pool — that is, the per-customer rows under "Sign-in experience → Federated identity provider sign-in".

### 11.5 IAM permissions for the API task role

The role needs:

- `cognito-idp` permissions for `Describe`, `List`, `Create`, `Update`, `Delete` on identity providers within the configured user pool; `DescribeUserPoolClient` and `UpdateUserPoolClient` on the same user pool (to attach new federated IdPs to the central app client after DNS verify); plus `InitiateAuth` for refresh-token flow.
- `secretsmanager:GetSecretValue` on the system-wide names above. `CreateSecret` and `PutSecretValue` are no longer needed — no request path writes a secret.
- `kms` permissions for `Encrypt`, `Decrypt`, and `DescribeKey` on the per-environment app-fields key, with the encryption context that key policy requires.
- Standard CloudWatch Logs write.

A reference policy is at [../docs/iam/api-task-role.policy.json](iam/api-task-role.policy.json).

Per workspace policy, the API runs only via IAM Roles — there are no IAM Users or static access keys involved.

---

## 12. Local development & smoke testing

For full local-bringup instructions, see [../README.md](../README.md) and [../apps/api/README.md](../apps/api/README.md). Brief pointers:

- **Dependencies:** `pnpm install` at the repo root.
- **Database:** local MySQL (the default `docker compose` setup brings one up). Migrations run via the API package's TypeORM CLI.
- **Cognito for local development:** point at a non-production user pool you control, with a non-confidential app client (or set `COGNITO_APP_CLIENT_SECRET` for confidential-client testing). DNS verification works against real public DNS — for testing, you can verify against a domain you actually control.
- **Integration tests:** `pnpm --filter @quiver/api test:integration` runs the integration suite under [../tests/integration/](../tests/integration/), which covers the whole flow with mocked Cognito and DNS resolvers ([../tests/integration/mocks/cognitoMock.ts](../tests/integration/mocks/cognitoMock.ts), [../tests/integration/mocks/dnsMock.ts](../tests/integration/mocks/dnsMock.ts)).

### 12.1 Impersonation-only auth domains (dev / test)

In **dev** and **test**, email domains that are **subdomains of `example.com`** (e.g. `my-clinic.example.com`, not the apex `example.com`) are treated as **impersonation-only**:

- Creating the auth domain skips DNS verification and Cognito provisioning; the row is immediately **active** with **Quiver (Cognito native)**.
- Operators can **pre-provision users** on that domain and **impersonate** them for UI walkthroughs.
- **Sign-in is blocked** for those emails — the email-first login route does not send users to Cognito.

In **production** (and other deployed envs), `*.example.com` auth domains are **rejected** at create.

**Workflow:** Admin → org → Auth domains → domain `demo-practice.example.com` → add users → Impersonate user from the operator shell.

### 12.2 Smoke testing a deployed API

After a deployment, run [../scripts/smoke.ts](../scripts/smoke.ts) to validate basic health and admin reachability. Documentation: [../scripts/README.smoke.md](../scripts/README.smoke.md).

In short:

```bash
export SMOKE_BASE_URL=https://api-nonprod.example.com
export QUIVER_SMOKE_SESSION_COOKIE='quiver.sid=s%3A....'   # platform admin session
pnpm test:smoke
```

The script exits non-zero on the first failure with a `[smoke] FAIL:` line on stderr. With no session cookie, it still validates `/healthz` and that anonymous `/auth/session` returns `401`.

---

## 13. FAQ / troubleshooting

### 13.0 "This email's domain is not configured for this organization."

The user's email domain must match an **active** auth domain and the target org must be on that domain's eligible-org list. In dev/test, create an impersonation-only domain (`something.example.com`) or complete normal DNS verification for a real domain. See §12.1.

### 13.1 "I logged in but I see nothing."

You signed in successfully, but the local user record is either deactivated, missing, or its org is deactivated. Check:

- Does the email exist in `user`? If not, the SPA sign-in will have surfaced the `auth_error=not_provisioned` query parameter.
- Is `user.deactivated_at` set? Re-activate via PATCH or in the admin UI.
- Is `user.org` (the joined org) active? If the org was deactivated, the principal middleware will return `401` on every request.

### 13.2 "DNS verification is stuck on Verifying."

There is **no** background process for verification — verification runs synchronously in response to the operator's "Verify" click. If the row appears stuck:

- Refresh the page; it should be back to `Unverified` (or `Verified`) by now.
- If the row is genuinely stuck on `verifying`, that means a previous verify call set `verifying` and then crashed before completing. Click verify again — the API treats `verifying` like `unverified` and re-runs the DNS check.
- Confirm the customer actually published the TXT record at `_quiver-verify.<their-domain>` with the exact value Quiver supplied. Use `dig +short TXT _quiver-verify.<domain>` to inspect what's live.

### 13.3 "Sync status is `failed` (or stuck on `verified`)."

This means DNS verification succeeded but Cognito provisioning could not complete. Check:

- The most recent `COGNITO_SYNC_FAILED` audit row — its `details.code` and `details.message` fields name the underlying problem (missing OIDC config, bad SAML metadata, AWS permission error).
- That the secret at `quiver/{env}/auth-domain/<slug>/client_secret` actually exists (for OIDC providers).
- That the API task role has the Cognito IdP CRUD permissions listed in §11.5.

After fixing the root cause, click **Verify** again — `provisionAfterVerify` will retry without requiring the customer to re-add DNS.

### 13.3a "Login option is not available" (Cognito Managed Login)

Users see this when Quiver passes `identity_provider=<cognitoIdpName>` but that IdP is **not enabled on the Cognito app client** that received the request (Login pages → Identity providers), even if the IdP still exists under Social and external providers. Staff sign-in uses the staff app client (`cognito_idp_unattached`). Assistant Connector uses the assistant app client (`cognito_idp_unattached_assistant`). The same pool IdP serves both. No second Microsoft 365 app is required.

1. Click **Reconcile** on the auth domain (or restart the API — boot self-heal runs the same repair). An assistant connect that shows this error is repaired the same way.
2. If `repaired` lists your IdP, retry sign-in.
3. If drift remains with `cognito_idp_unattached` or `cognito_idp_unattached_assistant`, check API task IAM for `UpdateUserPoolClient`.
4. If drift shows `cognito_idp_missing`, the pool IdP was deleted — click **Verify** again on the auth domain.

### 13.4 "A platform admin needs to act on a tenant's data."

Three patterns:

- Use the platform-admin endpoints that already accept an `:orgSlug` segment (org CRUD, auth-domain CRUD, listing relationships for an org).
- Set the `X-Org-Context: <target-slug>` header on user/location requests to act inside that org. Every action will be audited with `effective_org_id` set to the target.
- **Impersonate** a specific user (`POST /api/me/impersonate`) when you need the **customer** product surface and that user’s exact feature access — see §7.1.

### 13.5 "My session keeps logging me out / loop."

Common causes, in order of frequency:

- **Cookie is being dropped** (e.g., by a corporate proxy, an ad blocker, or an incorrect `Domain` attribute). Confirm `quiver.sid` is set in the browser dev tools after a successful login.
- **Time skew** between the API host and Cognito makes ID-token validation reject the token. The verifier allows a 5-second clock tolerance.
- **`TRUST_PROXY` is not set behind a load balancer** so Express thinks the request came from an internal IP and refuses to set a `secure: true` cookie over what it sees as HTTP.
- **Refresh token has been revoked** (e.g., user rotated their Cognito password, admin force-signed-them-out in Cognito). Force a full sign-in.

### 13.6 "How do I disable a customer immediately?"

Deactivate the org (`DELETE /api/orgs/:slug`). Within one request the principal middleware will reload that org and reject any session that resolves to it; users will be `401`'d on their next call. To go further (deny **future** logins on top of that), also deactivate the auth domain (`DELETE /api/auth-domains/:slug`); the auth-domain resolver requires `sync_status = active` to issue a redirect URL.

### 13.7 "Can I rename an org's slug?"

Yes — `PATCH /api/orgs/:slug` accepts a new `slug`. URLs that reference the old slug stop resolving once it's renamed; the audit log preserves the old slug in the `details.patch` field. Rename infrequently and only when no in-flight URLs depend on the old name.

### 13.8 "Can I change an auth domain's email domain or provider type?"

No. Both `domain` and `provider_type` are immutable on PATCH. To change either, delete the auth domain and re-create it (the customer will need to re-publish the DNS TXT record). This is intentional: changing either of those fields silently would affect every user signed in via that route.

### 13.9 "How many relationships can be chained for cross-organization access?"

There is no hop cap. All relationship types in use are hierarchical for traversal purposes. When two paths reach the same organization, the more permissive access level wins. A path that crosses a stakeholder edge stays read-only. The operator containment walk follows the same uncapped edges and stops when an organization has already been visited.

### 13.10 "How do I see who deleted a relationship?"

The audit row of action `RELATIONSHIP_DELETED` has the actor in `actor_user_id` / `actor_org_id` and a snapshot of the deleted relationship in `details`. The original row also remains, with `deactivated_at` set, and is visible via `includeDeactivated`.

### 13.11 "I tried to add a Holding relationship and got a 'cycle' error."

A **Holding** relationship between two Networks is rejected at write time if it would create a circular chain (A holds B that already holds A, directly or indirectly). Pick a different parent, or end the conflicting existing **Holding** edge first. The rejected attempt is captured in `audit_log` as `ACCESS_DENIED` with `details.reason = 'holding_cycle'`.

---

## 14. Glossary

- **App Client** — A Cognito User Pool concept. The OAuth client identity (and optional secret) the API uses to talk to Cognito.
- **Auth domain** — A row binding an email domain (e.g., `acme.com`) to an identity provider (e.g., Acme's Google Workspace). Has its own lifecycle from Unverified → Active.
- **Cognito IdP** — An identity provider configured _inside_ a Cognito user pool. Quiver creates and removes these automatically as auth domains move through their lifecycle.
- **Cross-organization access** — Permission for an admin from org A to see or operate on data in org B because A and B are connected by relationships.
- **`canAccessPhi`** — Session / principal flag: `false` when **every** granting cross-org path to the effective org includes at least one **Stakeholder** relationship; PHI routes should refuse or hide content when false.
- **DNS TXT record** — The text-based DNS record at `_quiver-verify.<domain>` that proves the customer controls their email domain before Quiver provisions an identity provider for it.
- **Effective org** — The org an action runs _in_. Equals the actor's home org most of the time; differs when `X-Org-Context` switches the context for cross-organization operations.
- **EHR practice instance** — The practice record inside an EHR vendor's system (e.g. Suno, Sycle, Blueprint, Auditdata) that a **Practice (org)** represents one-to-one by convention; identified in Quiver by optional `org.ehr_system` + `org.ehr_practice_id` when configured.
- **HIPAA BA** — HIPAA Business Associate. A relationship marked HIPAA BA constrains cross-organization access to "restricted" — enough to do the job, not enough to roam.
- **Home org** — The org the user actually belongs to (their `User.orgId`). Immutable for the duration of a request.
- **JIT provisioning** — Just-in-time user provisioning. When enabled on an auth domain, Quiver creates a local user row the first time a federated SSO user logs in, without requiring an admin invitation.
- **Managed Login** — AWS Cognito's hosted login experience (the renamed Hosted UI). Quiver redirects users into it and back out via OAuth2 Authorization Code.
- **Organization network** — All organizations and the directed relationships between them (portfolio, support service, stakeholder, holding). The word **Network** is overloaded: it also names the **`network` org type** used to group practices administratively (see §2).
- **Org type** — The tag that describes what kind of business an org is. Types are grouped in §2 into **Platform**, **Practice** (clinical foundation), **Network**, **Financial structure** (Investor), and **Operations partner** (Support Service). The `Platform` type is special and grants its admins platform-wide privileges.
- **Practice (business entity)** — A real-world hearing-care or ENT business; may correspond to one or more **Practice (org)** rows; when more than one, usually grouped under a **Network** with Portfolio relationships.
- **Practice (org)** — A Quiver org of type Audiology Practice or ENT Practice; HIPAA covered entity; models one EHR practice instance (1:1 by convention), with optional `ehr_system` / `ehr_practice_id` on the org row when bound to a vendor.
- **Relationship type** — The business meaning of a link between two orgs (Portfolio, Support service, Stakeholder, Holding). Each type defines a leading role and a receiving role.
- **Platform admin** — A user in the Platform-typed org with `is_admin = true`. Can administer everything.
- **Principal** — The server-side object the API builds from the session on each request: who you are, what org you're in (home and effective), whether you're an admin, whether you're operating cross-organization.
- **Problem JSON** — RFC 7807 error format, used for every structured error response. Type URIs look like `/problems/auth-required`.
- **Provider type** — Which kind of identity provider an auth domain points at: `cognito_native`, `oidc_generic`, `google_workspace`, `microsoft_entra`, or `saml_generic`.
- **Sync status** — The current lifecycle state of an auth domain row, one of: `unverified`, `verifying`, `verified`, `provisioning`, `active`, `deprovisioning`, `inactive`.
- **`X-Org-Context`** — HTTP header used by an admin to act in an org other than their home org. The API resolves access via the organization network and audits every denial.

---

## 15. Scenario cookbook

Use this table when you know the **business intent** but not which org types and edges to create. For design rationale (multi-hat, collections, clinical vs business families), see [Organization multi-capacity, collections, and lifecycle](org-multi-capacity-and-lifecycle.md).

| Intent                             | Create                                                                                                     | Relate                                                                                        | Memberships                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Own a new clinic                   | Aud/ENT practice via **Single EHR instance** from the owning Network (or list-create, then **Set parent**) | **Portfolio** from owning Network → practice (`parentOrgSlug` when created from the parent)   | Clinic staff in the practice; network users per the families chosen at create                                                                                                                                                                                                                                                                     |
| Multi-EHR one legal practice       | Network via **Multiple EHR instances** (`is_practice_group`)                                               | **Portfolio** from that Network → each practice                                               | Manager / Provider / PCC memberships on the practice-group Network (Admin and Provider flags supported per hat; IWMS defaults Manager-only). Leaf units on each member practice; **group units** on the Network compose those leaves (see [IWMS §2a](iwms-operations-and-portfolio-scoping.md#2a-within-practice-grouping-operating-units--tags)) |
| Region / brand inside one practice | — (do not create a Network)                                                                                | —                                                                                             | Operating units or location tags on that practice after locations exist                                                                                                                                                                                                                                                                           |
| Region of practice orgs            | Child Network only if those practices need their own home org                                              | **Holding** from parent; **Portfolio** to the practices                                       | Regional president on the child Network                                                                                                                                                                                                                                                                                                           |
| RCM / HR / facilities vendor       | Support service org                                                                                        | **Support service** → Network or practice; **HIPAA BA required if the clinical family is on** | Vendor users in the Support service org only — not practice memberships                                                                                                                                                                                                                                                                           |
| PE / investor visibility           | Investor org                                                                                               | **Stakeholder** → Network (preferred) or practice                                             | Investor users in the Investor org only. Financial visibility only                                                                                                                                                                                                                                                                                |
| Same email, two hats               | — (shared auth domain co-tenants first)                                                                    | Auth domain: every Arrow org that shares the email domain as owner or co-tenant               | Two+ `user_org_membership` rows via admin **Memberships** UI or `POST /api/users/:slug/memberships`; set Admin/Provider **per hat**                                                                                                                                                                                                               |

**Admin UI entry points**

| Step                              | Route                                                                                         |
| --------------------------------- | --------------------------------------------------------------------------------------------- |
| Create org (scenario wizard)      | [`/admin/orgs/new`](../apps/web/src/routes/admin/orgs/new.tsx) — list launch has no parent    |
| Create child from parent          | Org Overview / Relationships / Network — **Create practice** / **Create practice group**      |
| Relationships                     | Org detail → Relationships (link existing; **Set parent** for list-created orphans)           |
| Multi-hat memberships             | Org users → open user → **Memberships** tab (`/admin/orgs/:slug/users/:userSlug`)             |
| Auth domain co-tenants            | [`/admin/auth-domains`](../apps/web/src/routes/admin/auth-domains/)                           |
| Platform settings (Suno tunables) | [`/admin/platform-settings`](../apps/web/src/routes/admin/platform-settings/index.tsx) — §9.8 |

---

## 16. Org-type decision tree

Answer in order; stop at the first match.

1. **Is this Quiver itself (platform operators)?** → **Platform** (seeded; not creatable in admin).
2. **Is this a clinic / care delivery site that holds PHI and maps 1:1 to an EHR practice instance?** → **Audiology Practice** or **ENT Practice**. After create, slice locations with operating units or tags — do not add a Network for region/brand.
3. **Is this one legal practice on multiple EHR instances?** → **Practice-group Network** (`is_practice_group`). Leaf units stay per member practice; group units on the Network compose them.
4. **Are these separate practice orgs that need a shared home org / ownership parent?** → **Network**. Holding only when the child is also a Network of practices.
5. **Is this an external vendor (HR, RCM, facilities, IT) operating under contract?** → **Support Service**. Prefer targeting a Network when coverage is portfolio-wide. Clinical family requires HIPAA BA on every outgoing client edge (and at least one client). With that in place, Clinical appears on the Support Service portfolio sidebar.
6. **Is this a PE/VC fund that needs read-only financial visibility?** → **Investor** + Stakeholder edges (never practice home memberships).

**Use when / don’t use when (short)**

| Type            | Use when                                                               | Don’t use when                                                                                                |
| --------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Practice        | One EHR practice instance; PHI boundary                                | Merging retail + ENT + consulting into one org; using a Network for in-practice region/brand                  |
| Network         | Ownership of **separate practice orgs**, or a multi-EHR practice group | Region/brand/prior ownership **inside one practice** (use units/tags); PE financial-only packs (use Investor) |
| Support Service | External partner access                                                | Giving partners practice memberships “for convenience”                                                        |
| Investor        | Fund visibility                                                        | Expecting clinical / PHI tools or IWMS writes via Stakeholder                                                 |

---

## 17. Arrow graph configuration checklist

Operator / config work (no product code). Complete before relying on multi-hat staff or partner edges in production.

- [ ] **Holding / Division tree** — parent Networks + Holding edges for regional / brand structure.
- [ ] **Owned clinics** — each Aud/ENT practice under its owning Network via **Portfolio**.
- [ ] **Internal Networks** — Arrow Corporate Ops (and other function Networks as needed) as **staff-hat homes**; prefer separate Networks per function rather than one mega-org with toggles. Do not attach consulting-client practices to these Networks (see [org-multi-capacity §4.2](org-multi-capacity-and-lifecycle.md#42-consulting-clients-deferred)).
- [ ] **Entra auth domain** — one shared `@arrow…` domain; every Arrow org that should accept those emails is owner or **co-tenant**.
- [ ] **Multi-hat memberships** — staff who need multiple capacities get one membership per org (Admin/Provider per hat); default org = day-to-day hat.
- [ ] **Partners** — Support Service orgs + Support Service edges (BA only with a real BAA); no practice memberships for vendors.
- [ ] **Investors** — Investor orgs + Stakeholder to Network; no practice memberships.
- [ ] **Smoke** — one employee can switch hats (Working as); a clinic sits under Portfolio; a Support Service partner reaches the Network without practice membership.

Success gate matches [org-multi-capacity-and-lifecycle.md](org-multi-capacity-and-lifecycle.md) Phase 0.

---

## 18. Compliance notes (prelaunch)

**Franchise / buying-group retirement** (`1745645100068-RetireFranchiseAndBuyingGroup`) remaps leftover org types 4 and 6 to Network and soft-deletes franchise / buying-group relationship rows. It writes **no** `audit_log` rows — `actor_org_id` is required and those actions mean an operator principal; `typeorm_migrations` is the record. `down()` is a **no-op**, so the retirement is irreversible. **Compliance sign-off is still required** before this ships to a shared environment.

**Practice-group grant backfill** (`1745645100069-OperatingUnitGroupMembers`) upgrades every active practice-group membership still at `none` to entire-group. Before this branch that column was inert on those orgs, so a deliberate `none` cannot be distinguished from the default. `down()` does not revert the backfill. Access-policy sign-off is still required on that privilege widening.

## 19. Cross-channel account safety guards

Whether an administrator acts in the web app or through a connected assistant:

- **No self-deactivation or self-demotion.** You cannot deactivate your own account, clear your own admin flag, or remove your own admin membership (this also applies while impersonating).
- **Never remove the last active Platform admin.** Deactivating, demoting, or removing the Platform membership of the final active Platform administrator is blocked. Removing a customer organization's last admin remains allowed (the preview warns when that happens, and Platform status raises the `org_without_admin` finding).
- **Target-organization membership administration.** Adding, editing, or removing a user's membership in an organization requires being a Platform operator or holding `org-admin.users.manage` on that target organization.
- **Automatic assistant disconnect on operator status change.** Demoting a Platform admin, deactivating them, removing their Platform membership, or changing their home organization automatically revokes their connected assistant grants in the same transaction and logs `assistant.disconnect`.

---

_End of operations & admin guide. For implementation-level detail, see the [Identity & Authentication — Architectural Reference](identity-and-auth-architecture.md)._
