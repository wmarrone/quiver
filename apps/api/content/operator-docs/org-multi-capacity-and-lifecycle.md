# Organization multi-capacity, collections, and lifecycle — design & implementation guide

> Status: **design guidance** (not fully implemented). Last updated: 2026-08-17.
>
> Audience: platform admins, product, and engineers extending tenancy, access, CRM, and IWMS.
>
> Related (implemented today):
> [Identity & Authentication — Operations](identity-and-auth-operations.md),
> [Identity & Authentication — Architecture](identity-and-auth-architecture.md),
> [Features, roles & shells](features-roles-and-shells.md),
> [Apps registry](registry/apps.md),
> [Personas registry](registry/personas.md).

This document captures how Quiver should model **Arrow Audiology–style** realities: one person, many capacities; clinics viewed on multiple axes (ownership, earnout, brand, investor packs); partner companies; PE/VC visibility; clinical vs business feature families; and acquisition → integration → operations (CRM + IWMS). It also specifies **implementation guidelines** and a plan to make **admin documentation and UX** good enough that platform staff create the right org types and relationships without tribal knowledge.

---

## Table of contents

1. [Problem summary](#1-problem-summary)
2. [Design principles](#2-design-principles)
3. [What already exists](#3-what-already-exists)
4. [Same login, multiple capacities](#4-same-login-multiple-capacities)
5. [Acquired clinics on multiple axes](#5-acquired-clinics-on-multiple-axes)
6. [Partner companies](#6-partner-companies)
7. [Investor / PE groupings](#7-investor--pe-groupings)
8. [Feature families: clinical vs business](#8-feature-families-clinical-vs-business)
9. [CRM and IWMS lifecycle](#9-crm-and-iwms-lifecycle)
10. [Reference: Arrow operating model](#10-reference-arrow-operating-model)
11. [Implementation guidelines](#11-implementation-guidelines)
12. [Admin documentation & UX enhancements](#12-admin-documentation--ux-enhancements)
13. [Phased delivery](#13-phased-delivery)
14. [Anti-patterns](#14-anti-patterns)
15. [Glossary](#15-glossary)

---

## 1. Problem summary

Arrow Audiology (and similar customers) need Quiver to support:

| Challenge                             | Example                                                                                            |
| ------------------------------------- | -------------------------------------------------------------------------------------------------- |
| **Multiple capacities, one identity** | Same MS365 email; retail clinic manager one day, ENT department lead or consulting analyst another |
| **Multi-axis clinic management**      | Acquired clinic tracked for ops, seller earnout, brand president, and exec rollups at once         |
| **Partner coverage**                  | HR, insurance, facilities vendors over all or part of the owned portfolio                          |
| **Investor packs**                    | VC/PE groups seeing custom groupings that are not the legal org tree                               |
| **Product families**                  | Clinical tooling vs business tooling as the primary feature-access lens                            |
| **Lifecycle products**                | Full CRM + IWMS from acquisition through integration into BAU operations                           |

These are mostly **modeling and product-surface** problems on top of the existing org graph—not a reason to replace Cognito, memberships, or relationship-based cross-org access.

---

## 2. Design principles

1. **One human identity, many hats.** A Quiver `user` (globally unique email / Cognito sub) may hold multiple `user_org_membership` rows. Capacity = **active membership** (and optionally relationship-based org context), not a single mega-org with toggles.
2. **Practice org = PHI / EHR boundary.** Keep Audiology/ENT practice orgs 1:1 with EHR practice instances. Never merge retail + ENT + consulting into one CE org for convenience.
3. **Network = governance and rollup of practice orgs.** Use Network + Portfolio + Holding when grouping **separate practices** (each still an EHR / PHI boundary) under shared ownership. Do **not** create Network/Holding layers for region, brand, or prior-ownership slices **inside one practice** — those are [operating units and location tags](iwms-operations-and-portfolio-scoping.md#2a-within-practice-grouping-operating-units--tags). Do not invent new org types for temporary reporting cuts.
4. **Relationships = structural access.** Portfolio, Holding, Support Service, Stakeholder answer “who may act in whose tenancy.” They are not CRM deal records.
5. **Overlay grouping = last-resort access; edges first.** Ad hoc reporting / management sets (earnout baskets, PE packs, brand groupings) should **first be attempted as read-only graph structure** (a lightweight Network that holds the set) so they reuse the resolver, hop limit, `canAccessPhi`, and audit for free. Only when the set is a genuinely **arbitrary cross-tree cut** that edges cannot express do we introduce a **collection** overlay—and even then it resolves **through `CrossOrgAccessResolver`**, read-only and non-PHI by construction, not as a parallel access path bolted onto reporting controllers.
6. **Lifecycle data hangs off the graph.** Earnouts, integration checklists, leases, and assets live in CRM/IWMS entities keyed to orgs/locations—not in `org_relationship.metadata`.
7. **Partners and investors stay outside practice memberships.** Prefer Support Service / Investor orgs + relationships (and, if needed, collections) so BA posture, shells, and audit stay honest.
8. **Features stay one key space, and families are derived.** Clinical vs business is an **admin grouping derived from the existing nav category** (`clinical` → clinical tooling; `operational` / `financial` / `admin` → business tooling), not a second flag system and not a third stored taxonomy that can drift from each feature's `navSection`.
9. **Every access path funnels through one resolver.** Memberships, relationship walks, and any future collection grants must all flow through `CrossOrgAccessResolver` so the `canAccessPhi` invariant and audit are enforced in exactly one place.

---

## 3. What already exists

Use this as the spine; extend rather than replace.

| Need                            | Mechanism today                                                                                | Primary docs / code                                                                                                                                  |
| ------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Multi-hat login                 | `user_org_membership` + `/auth/select-org` + `session.activeOrgId`                             | [identity-and-auth-architecture.md](identity-and-auth-architecture.md) §2.2.1                                                                        |
| Shared email domain across orgs | Auth domain owner + co-tenants (`auth_domain_org_membership`)                                  | [identity-and-auth-operations.md](identity-and-auth-operations.md) §6.7                                                                              |
| Own / operate clinics           | Network → Portfolio → practice; Holding for network tiers                                      | [relationshipContexts.ts](../packages/types/src/relationshipContexts.ts), [relationshipTypeRules.ts](../packages/types/src/relationshipTypeRules.ts) |
| Partners                        | Support Service org + relationship (network or practice); optional HIPAA BA                    | Same                                                                                                                                                 |
| Investors                       | Investor org + Stakeholder (read-only; PHI limited)                                            | Same                                                                                                                                                 |
| Multi-EHR one business          | Network + `is_practice_group`                                                                  | [Org.ts](../apps/api/src/entities/Org.ts), ops guide §2.3                                                                                            |
| Product surfacing               | Features + shells (operator / practice / portfolio)                                            | [features-roles-and-shells.md](features-roles-and-shells.md)                                                                                         |
| Product registry                | `a:ClinicalSuite`, `a:BusinessSuite`, `a:IWMS`                                                 | [registry/apps.md](registry/apps.md)                                                                                                                 |
| Cross-org act-as                | `X-Org-Context` (API); SPA: operator `/admin/orgs/:slug/...` + customer clinical practice gate | Architecture §6.3 / §12                                                                                                                              |

**Allowed relationship pairings (enforced):**

| Context         | Leading → receiving                             |
| --------------- | ----------------------------------------------- |
| Portfolio       | Network → Aud/ENT practice                      |
| Holding         | Network → Network                               |
| Support service | Support service → Network or practice           |
| Stakeholder     | Investor → Network or practice (never HIPAA BA) |

---

## 4. Same login, multiple capacities

### 4.1 Model

Treat each capacity as an **org membership**, not a role flag on one home org.

Illustrative Arrow shape:

| Org                               | Type               | Purpose                                                                                                  |
| --------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------- |
| Arrow Audiology Network           | Network            | Owned retail (and shared governance)                                                                     |
| Regional / brand Holding children | Network            | Regional presidents, brand rollups                                                                       |
| Clinic A, Clinic B, …             | Aud / ENT practice | PHI + EHR instances                                                                                      |
| Arrow Consulting                  | Network (internal) | Staff-hat home for consulting analysts (membership only). Client-practice access is deferred — see §4.2. |
| Arrow Corporate Ops               | Network (internal) | HR / finance / integration staff without a clinic home; one internal Network per function                |
| Partner HR Co, Facilities Co, …   | Support service    | External vendors                                                                                         |
| Fund / PE vehicle                 | Investor           | Stakeholder visibility                                                                                   |

A person who is clinic manager Monday and consulting analyst Tuesday:

1. Signs in once via Entra (shared auth domain; Arrow orgs as owner + co-tenants).
2. Chooses **active org** at `/auth/select-org` (or switches via `POST /api/me/active-org`).
3. Receives that membership’s `is_admin` / `is_provider` and feature defaults for that org type / shell.

> **Caveat — "capacity = membership" assumes distinct tenancy.** The role vocabulary is small and fixed (`roleKeysForUser` in `@quiver/types`): practice orgs and practice-group Networks (`is_practice_group = true`) get `practice_manager` / `practice_provider` / `practice_pcc`; regular Networks (`is_practice_group = false`) and every other customer type keep the `org_admin` / `org_user` binary. There is **no functional/department dimension** inside a single org, and feature defaults key on `org_type × role` (with Network `org_type = 1` holding separate `org_admin`/`org_user` and `practice_*` template columns). This is clean when each hat is a **separate org** (retail clinic vs ENT department vs Consulting), but it strains the moment corporate staff need multiple _functional_ hats **inside one corporate org** (e.g. HR **and** integration analyst in "Arrow Corporate"). Prefer **separate internal Networks per function** (Arrow Corporate, Arrow Consulting, Arrow Integration) so each hat is its own membership—do **not** invent a department axis or overload the admin/user binary to fake one.

### 4.2 Consulting clients (deferred)

**Not current product.** The New organization wizard no longer offers a Consulting client scenario. A later dedicated workflow should let a consulting or Support Service org **create or associate** the practices they are working with. Relationship type and BA rules are **not decided** — design them then, not by stretching today’s pairings.

**What we tried:** a one-shot New org card that created a standalone client practice (or Network) and asked the admin to attach Arrow Consulting afterward. That card created **no relationship**.

**Why it was wrong:**

- The written follow-up — Arrow Consulting as an internal **Network**, then a **Support Service** edge to the client — is illegal. Support Service edges must start from a Support Service org ([relationshipTypeRules.ts](../packages/types/src/relationshipTypeRules.ts)).
- A Network can only attach a practice via **Portfolio**, which reads as ownership, not an engagement.
- Reusing Support Service for consulting also collides with the vendor/partner access matrix we actually enforce today.

**Constraints that still hold** (keep these when we redo the feature):

- A client practice is its **own org** — never a location under an Arrow CE practice. Collapsing that boundary collapses PHI / BA.
- Do **not** reuse Portfolio to mean “we are consulting them.”
- Arrow Consulting (or any function Network) remains a valid **staff-hat** home; that is membership, not client-org access.
- Guest **Arrow Apex** intake can still gather pre-org / pre-engagement questionnaires; it is not a substitute for the create-or-associate workflow, and it does not mint the client org.

### 4.3 UX requirement

Membership switch is the primary hat change. Relationship-based **org context** (`X-Org-Context`) is secondary (“I’m in Arrow Network looking into Clinic X”). Platform admin UX must expose both clearly (see §12).

### 4.4 Assigning a user to multiple orgs / roles (the process)

This is **already implemented at the API layer** ([userOrgMembershipController.ts](../apps/api/src/controllers/userOrgMembershipController.ts), [UserOrgMembershipService.ts](../apps/api/src/services/users/UserOrgMembershipService.ts)). The direction is to keep memberships as the single source of a user's hats and to add the missing admin UI (§12.2)—not to invent a new mechanism.

**Data:** one `user_org_membership(user_id, org_id, is_admin, is_provider, deactivated_at)` row **per hat**; `user.org_id` is the **default** hat and its `is_admin` / `is_provider` are mirrored onto the `user` row.

**Admin API** (all behind `org-admin.users.manage`, or a platform operator acting via `X-Org-Context`):

| Action                    | Call                                                                      | Audit                                     |
| ------------------------- | ------------------------------------------------------------------------- | ----------------------------------------- |
| List a user's hats        | `GET /api/users/:slug/memberships`                                        | —                                         |
| Add (or reactivate) a hat | `POST /api/users/:slug/memberships` `{ orgSlug, isAdmin?, isProvider? }`  | `MEMBERSHIP_ADDED` / `MEMBERSHIP_UPDATED` |
| Change per-org role flags | `PATCH /api/users/:slug/memberships/:orgSlug` `{ isAdmin?, isProvider? }` | `MEMBERSHIP_UPDATED`                      |
| Remove a hat (soft)       | `DELETE /api/users/:slug/memberships/:orgSlug`                            | `MEMBERSHIP_REMOVED`                      |

**Guards enforced today** (know these before scripting bulk assignment):

1. **Prerequisite — target org must be a co-tenant of the user's email domain.** Add fails `422 /problems/domain-not-allowed` unless the org has the user's `@arrowaudiology.com` domain as an **active auth domain** (`assertEmailMatchesOrgAuthDomain`). So configure every Arrow org as a co-tenant of the Entra domain **first** (§11.1); that co-tenant set is effectively the boundary of which hats a user can be given.
2. **Visibility — you can only manage a user who already shares your effective org** (`loadUserInEffectiveOrg`). Org admins manage within their own org; **platform operators** reach any org via `X-Org-Context`, which is the practical way to grant a user their _first_ second hat in an unrelated Arrow org.
3. **`is_provider` only on Aud/ENT practice orgs** (else `422 /problems/invalid-role`).
4. **No duplicate active membership** (`409`); **cannot remove a user's last active membership** (`409`)—every user keeps ≥ 1 hat.
5. Editing the **default-org** membership's flags also syncs `user.is_admin` / `user.is_provider`.

**Runtime — how the active hat is chosen:** after login a single membership auto-sets `session.activeOrgId`; multiple send the user to `/auth/select-org`. They switch anytime via `POST /api/me/active-org` (audits `ACTIVE_ORG_CHANGED`) or the **Working as** section in the account menu (header). The principal's `roleKeys` / flags always come from the **active** membership. Platform operators do not use a global act-as org control — they **impersonate** a user (or browse `/admin/orgs/:slug` which sets `X-Org-Context` from the URL). While impersonating, they use the same **Working as** switcher against the target’s memberships (start resets to the target’s default org; the impersonation banner shows the current org name).

**Direction / gaps:**

- **Memberships admin UI is shipped.** A **Memberships** panel on the user-detail page manages org memberships and per-org Admin/Provider flags over `/api/users/:slug/memberships` (§4.4 / §12.2).
- **Authz nuance to revisit for multi-tenant.** `create` checks user-visibility + domain match but **not** that the caller administers the _target_ org—so the shared-domain co-tenant set is the de-facto tenant boundary. That is correct and convenient for single-company Arrow; tighten it before opening membership assignment across unrelated customers.

---

## 5. Acquired clinics on multiple axes

Split three concepts that feel similar but must not share one table:

### A. Legal / operating structure → org graph

- Acquired clinic = practice org(s) under the buying Network via **Portfolio**.
- Seller staying as regional / brand president = **membership** on the regional Network (or Holding child), not a special user type.
- Integration period = same graph; **status** lives in CRM (§9), not a new org type.

### B. Economic / earnout goals → CRM / deal objects

Earnout KPIs, holdbacks, and brand-president scorecards are **deal/performance entities** keyed to practice/network orgs. Structural edges grant _who can see_; they must not store earnout math in `org_relationship.metadata`.

### C. Reporting / management collections → overlay (the one missing primitive)

Ad hoc sets (“these 12 clinics for Brand President Smith’s earnout + these 4 for PE Fund B”) are **not** ownership. This is the single genuinely missing capability, and it also underlies partner "all-but-two" coverage (§6) and investor packs (§7). Solve it once—but **conservatively**, in this order:

**Step 1 — try graph edges first.** A management collection or investor pack is very often just "a Network that holds these practices for read-only reporting." Model it as a lightweight **Network** whose members are attached by read-only edges, with the exec / investor holding a membership in that Network. This reuses `CrossOrgAccessResolver` (no hop cap), `canAccessPhi`, and audit **with no new code**. Most of Arrow's rollup needs fit here.

**Step 2 — add a `collection` overlay only for genuinely arbitrary cross-tree cuts** that edges cannot express (e.g. a set spanning multiple unrelated Networks that must not imply any ownership). Even then, keep it minimal and route it **through the resolver**:

| Field                     | Intent                                                                |
| ------------------------- | --------------------------------------------------------------------- |
| `slug`, `name`            | Public id + display                                                   |
| `purpose`                 | e.g. `earnout`, `integration`, `brand`, `investor_pack`, `ops_region` |
| `member_org_ids`          | Practices and/or networks in the set                                  |
| `grantee`                 | Users and/or orgs granted **read-only** visibility of the set         |
| `valid_from` / `valid_to` | Time-bound (earnout window); collections default to bounded           |
| `owner_org_id`            | Network or Platform that administers the collection                   |

**Non-negotiable constraints on the collection overlay:**

- **Read-only, non-PHI, non-write by construction.** No `access_level` knob that can escalate to write or PHI. A collection never replaces Portfolio for admin of a practice's users/locations.
- **Resolved _inside_ `CrossOrgAccessResolver`**, as an additional grant source in the same BFS/union—**not** a parallel `∪ collection_grants(user)` in reporting controllers. This keeps one choke point for the PHI invariant and audit.
- **`canAccessPhi` stays `false`** on any path that includes a collection or stakeholder hop. A collection must never be a side door that re-enables PHI for an investor/exec session (compare the stakeholder guard in [crossOrgPolicy.ts](../apps/api/src/services/authz/crossOrgPolicy.ts)).
- **Soft-delete + time-bounds**, not hard-delete. Earnout-linked sets need a recoverable history (see §11.3 on aligning relationship deletes to soft-delete too).

**Access composition (conceptual):**

```text
effective_scope = CrossOrgAccessResolver(
  membership + relationship walk + (read-only) collection grants
)   // one traversal, one canAccessPhi, one audit path
```

Related documented gap: **per-practice exclusion** under network-level support-service edges ([identity-and-auth-operations.md](identity-and-auth-operations.md) §2.5). It is the **same family of problem**: prefer an exclusion on the edge, or a collection of the _included_ practices—do not create a shadow Network per carve-out.

---

## 6. Partner companies

Map partners to **Support Service** orgs + Support Service relationships:

- **Subtype = typed enum, not metadata.** Add a `support_service_subtype` enum in `@quiver/types` (`hr`, `insurance`, `facilities`, `rcm`, `it`, …) surfaced on the edge. HR ≠ insurance ≠ facilities for **feature defaults and PHI posture**, so this needs to be a first-class typed field the UI and API validate—**not** free-form `org_relationship.metadata`. Note: relationship context codes **4 (`vendor`) and 5 (`partner`) are reserved-but-unused** ([identity-and-auth-architecture.md](identity-and-auth-architecture.md) §3.2), but prefer a **subtype attribute** over burning those codes, because the cross-org _access semantics_ of all these partners are identical—only the product/feature defaults differ.
- **Target:** Network when the contract is portfolio-wide; practice when carve-outs exist.
- **HIPAA BA** only when the partner truly needs PHI (facilities usually no; RCM / insurance often yes).
- **Feature defaults** for `support_service`: IWMS / HR / finance-style business features on; clinical features off unless BA + explicit override.

Partners should almost never receive `user_org_membership` inside Arrow practices. Cross-org access through the relationship keeps audit (`effective_org_id`) and BA posture correct.

When a partner covers “all but two clinics,” use **relationship exclusions** (future) or a **collection of the included practices** (§5C)—do not create a shadow Network per vendor.

---

## 7. Investor / PE groupings

- **Structural visibility:** Investor org + **Stakeholder** to Network (preferred) or practice. Read-only; health-information views limited when the path is Stakeholder-only.
- **Custom packs:** a read-only Network holding the set (preferred, §5C step 1), or a `collection` with purpose `investor_pack` when the cut is a genuinely arbitrary cross-tree cut.
- **PHI invariant:** a pack must **never re-enable PHI**. Any path that includes a stakeholder or collection hop keeps `canAccessPhi = false`—investors use financial-rollup surfaces that omit `requirePhiAccess`, full stop.
- **Do not** give investors practice home memberships. Keep Investor org type so shells stay Portfolio and clinical tools stay gated.

---

## 8. Feature families: clinical vs business

Board / registry products already split Clinical Suite vs Business Suite (+ IWMS). Nav categories are Clinical / Operational / Financial / Admin. Access remains **features-only**.

**Direction: derive the family, don't store it.** You already have a taxonomy that lines up almost perfectly—every feature declares a `navSection` → `NavCategory` ([featureCatalog.ts](../packages/types/src/featureCatalog.ts)). The two families are a coarser grouping **above** nav categories:

| Family               | Derivation (nav category)             | Examples                                                                                         |
| -------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **Clinical tooling** | `clinical`                            | Bullseye, Arrow Speech Index, CDR clinical review, care workflows, clinical questionnaires       |
| **Business tooling** | `operational` + `financial` + `admin` | Acquisitions / VCP, dashboards, org-admin, IWMS / facilities, CRM / integration, Apex consulting |

Prefer a **derived** `productFamilyForFeature()` helper over adding a stored `productFamily` field to each catalog entry. A stored field is a **third parallel taxonomy** that will drift from `navSection` on every new feature; deriving it keeps one source of truth. Add a stored override **only** if a feature ever needs a family that differs from its nav category (none does today: CDR review is clinical; IWMS/facilities is operational → business; dashboards are financial → business).

Keep families as a **grouping for the Feature Access admin UI + a lens for seeding defaults**, not a new gate—access stays features-only. Defaults become thinkable as **org type × family** (practices: both; investors: business-read; support partners: business subset). Shells still frame the UI.

Regular **Networks** may receive Clinical nav when `cdr.clinical-review.read` / `bullseye.viewer` are granted, but they do **not** own CDR rows — patients stay on member practices; Network users pick a practice context to read clinical data.

IWMS sits under business tooling for Feature Access, with nav under Operational (facilities / equipment)—consistent with [registry/apps.md](registry/apps.md) and current `NAV_SECTIONS`.

---

## 9. CRM and IWMS lifecycle

Treat CRM and IWMS as **Business Suite / IWMS products on top of the org graph**, not new tenancy types.

> **`crm_segment` is a red herring.** [crmSegments.ts](../packages/types/src/crmSegments.ts) (`prospect` / `not_converted` / `ha_user` / `end_of_warranty`) is the **patient** lifecycle inside the CDR, **not** the M&A deal lifecycle. Deal CRM is **greenfield**—do not overload the patient-segment vocabulary for deals.

### 9.1 CRM (M&A / deal) lifecycle — greenfield (illustrative)

Owned by a Network (or Platform for Quiver-operated deals). Model the stage as a typed enum in `@quiver/types`, the same pattern as the other vocabularies:

```text
Prospect → LOI → Diligence → Closed → Integrating → Stabilized / BAU
```

Link to:

- Target practice org(s). These can exist as **stubs before EHR binding**—the `org` row supports null `ehr_system` / `ehr_practice_id` ([Org.ts](../apps/api/src/entities/Org.ts)), which matters because acquisitions often run Sycle / Blueprint / CounselEAR ([registry/systems.md](registry/systems.md)), bound at or after close.
- Seller contacts / brand-president memberships.
- **Earnout plans** — this is where §5B economics live (keyed to practice/network), **not** `org_relationship.metadata` and **not** the collection overlay.
- Integration checklist (EHR bind, auth domain co-tenant, locations, staff invites, Sage, IWMS assets).
- Primary persona: `p:Integrator` ([personas.md](registry/personas.md)).

Guest Apex / questionnaires fit **pre-org** consulting intake; post-close work moves to authenticated org context.

**HIPAA:** keep PHI **out** of CRM. It holds business-sensitive deal data; **link to CDR patient rows** rather than copying clinical payloads, so the CE / BA boundary and `requirePhiAccess` guarding stay meaningful.

### 9.2 IWMS

`a:IWMS` / `p:OpsSupport`: assets, leases, utilities attach to **locations** (and thus practice orgs). Features `operational.facilities.manage` / `operational.equipment.manage` already exist. External facilities firms work from their Support Service org: `resolveOpsScope` follows Support Service edges into client practices (and a client Network’s portfolio), and IWMS writes require any cross-org grant (not `full`) because the data is non-PHI. Partners do not receive practice memberships. See [IWMS operations & portfolio scoping](iwms-operations-and-portfolio-scoping.md).

---

## 10. Reference: Arrow operating model

```text
Identity:  one Entra user  →  many memberships (hats)
Access:    CrossOrgAccessResolver(
             membership (home)
             + relationship walk (structural)
             + read-only collection grants (overlay, last resort)
           )  → one accessLevel, one canAccessPhi, one audit path
Data:      practice org = PHI / EHR boundary
           network = governance & rollup
           CRM / IWMS = lifecycle & facilities records hanging off those orgs
Product:   clinical family vs business family (derived from nav category)
```

```mermaid
flowchart TB
  subgraph identity [Identity]
    user[User MS365 email]
    m1[Membership Arrow Network]
    m2[Membership Clinic A]
    m3[Membership Arrow Consulting]
    user --> m1
    user --> m2
    user --> m3
  end

  subgraph structure [Structural graph]
    net[Arrow Network]
    region[Region East Network]
    clinicA[Clinic A practice]
    clinicB[Clinic B practice]
    hr[Partner HR Support Service]
    fund[PE Fund Investor]

    net -->|Holding| region
    region -->|Portfolio| clinicA
    region -->|Portfolio| clinicB
    hr -->|Support service| net
    fund -->|Stakeholder| net
  end

  subgraph overlay [Collections overlay - last resort, read-only]
    earnout[Earnout collection Brand X]
    pack[Investor pack Q3]
    earnout -.-> clinicA
    earnout -.-> clinicB
    pack -.-> region
  end
```

---

## 11. Implementation guidelines

### 11.1 Tenancy and auth (near-term, mostly configuration)

1. **Model the real graph first** in admin before building any overlay: Networks, Holdings, practices, Support Services, Investors; shared Entra auth domain with co-tenants for every Arrow org that shares `@arrow…` email.
2. **Multi-hat staff** get memberships on the orgs that represent each capacity; set `is_admin` / `is_provider` **per membership**.
3. **Default org** (`user.org_id`) = the membership used when no `activeOrgId` is set—pick the most common day-to-day hat, not “corporate parent” by reflex.
4. **JIT:** keep invite-first for Arrow internal orgs unless a single Primary JIT target is intentional; multi-org shared domains already support co-tenant invites ([ops §6.7](identity-and-auth-operations.md)).
5. **Audit:** hat switches (`ACTIVE_ORG_CHANGED`) and cross-org context must remain first-class; any collection access denial should audit similarly to relationship denial (it flows through the same resolver).

### 11.2 Overlay grouping (only after edges are exhausted)

**Step 1 first:** for most rollup needs, create a read-only **Network** and attach members via edges + a grantee membership (§5C). No new tables, no new resolver path.

**Step 2 — `collection` overlay**, only for arbitrary cross-tree cuts:

**Suggested API shape (illustrative):**

- `POST /api/collections` — create (platform admin; later network admin for owned collections)
- `GET /api/collections/:slug` — read if grantee or structural admin of owner org
- `PATCH /api/collections/:slug` — members / grantees / validity

**Rules (enforce in code, not just docs):**

- **Resolve through `CrossOrgAccessResolver`.** Add collection grants as an additional edge source inside the existing BFS/union—**do not** add a parallel `∪ collection_grants(user)` in reporting/CRM controllers. One traversal, one `canAccessPhi`, one audit path (design principle 9).
- **Read-only, non-PHI, non-write by construction.** No `access_level` escalation knob. A collection never grants **write** admin of practice users/locations and never sets `canAccessPhi = true`.
- **`canAccessPhi` stays `false`** on any path with a collection or stakeholder hop.
- **Soft-delete + time-bound** (`valid_from` / `valid_to`); never hard-delete an earnout-linked set.
- Enforce max member count / hop clarity in UI so collections do not become unbounded ACL dumps.

**Types package:** add the `purpose` enum next to org/relationship vocabularies in `@quiver/types` so API and SPA share one source of truth.

### 11.3 Relationship metadata / exclusions / delete model

- Add a typed **`support_service_subtype`** enum (§6) on relationship create/edit UI + API validation—not `metadata`.
- Plan **`exclude_org_ids`** (or an include-only collection) for network-targeted Support Service edges—document in ops when shipped.
- Keep `metadata` JSON for non-authz annotations only; do not put earnout formulas there.
- **Relationship deletes are soft-delete for every context.** `DELETE /api/org-relationships/:slug` sets `deactivated_at` on portfolio, holding, support service, and stakeholder edges ([orgRelationshipController.ts](../apps/api/src/controllers/orgRelationshipController.ts) `remove`). The row stays, so the same pair can be created again. Creating an edge whose source or target is deactivated returns 400. Readers, including the org-network graph, skip a deactivated edge and do not walk through a deactivated org. `DELETE /api/orgs/:slug` soft-deletes every incident edge. Reactivating an org does not restore those edges. That is the product rule. Relationship DELETE returns 400 when it would leave a clinical support service with no BA edge; org deactivation still soft-deletes that edge, because a deactivated client must not keep an access path, and the operator clears the clinical grant afterward.

### 11.4 Feature families

1. Add a **derived** `productFamilyForFeature()` helper in [featureCatalog.ts](../packages/types/src/featureCatalog.ts) that maps nav category → family (`clinical` → clinical; `operational` / `financial` / `admin` → business). Do **not** add a stored `productFamily` field per feature—that is a third taxonomy that drifts from `navSection` (§8). Add a stored override map only if a feature's family must ever differ from its nav category.
2. Feature Access admin UI: group by family first; keep nav categories for sidebar.
3. Seed / review `feature_default` rows so org types get sensible family defaults (investors: no clinical; practices: both; support_service: business subset).
4. Do not gate operator-only APIs behind features—unchanged from [features-roles-and-shells.md](features-roles-and-shells.md).

### 11.5 CRM / IWMS

- New tables are **org-scoped** (`owner_org_id` / `practice_org_id` / `location_id`) with slug public IDs, as stated in the Public identifiers section of the repo-only page docs/architecture/system-architecture.md.
- Authorization: structural access first; a read-only Network (or collection grant, §5C) for read rollups; Integrator persona features under business family.
- Guest Apex remains INFRA guest platform; promote to authenticated CRM records at close.
- HIPAA: CRM may hold business-sensitive data; any PHI fields require CE/BA analysis and audit—prefer linking to CDR patients rather than duplicating clinical payloads in CRM.

### 11.6 Testing

- Prefer synthetic fixtures; never `_sandbox/` or production Hub captures in tests ([workspace rule](../.cursor/rules/no-sandbox-in-tests.mdc)).
- Add integration tests for: multi-membership active-org switch; collection grant resolved **through `CrossOrgAccessResolver`** (not a controller-side union) without Portfolio; collection/Stakeholder paths keep `canAccessPhi = false`; Support Service BA vs non-BA; relationship soft-delete hidden from the resolver.

### 11.7 Compliance posture

- HIPAA workloads remain us-east-2 / us-west-2; no IAM users—roles only (workspace AWS rules).
- Investor / Stakeholder paths must not silently gain PHI via collections.
- Partner BA flag must match real BAA; facilities partners default non-BA.

---

## 12. Admin documentation & UX enhancements

Platform admins today can create orgs and relationships, but choosing the **right** types and edges still requires reading long ops prose. Documentation and UX should converge on **guided scenarios**.

### 12.1 Documentation enhancements

| Deliverable                                              | Purpose                                                                                                          |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **This document**                                        | Design + implementation north star                                                                               |
| **Scenario cookbook** (section in ops or linked runbook) | “I need X → create these orgs/edges/memberships” tables                                                          |
| **Decision tree**                                        | Org type picker: CE clinic? → practice; group of clinics? → network; vendor? → support service; fund? → investor |
| **Arrow reference graph**                                | Named example (anonymized or internal) matching §10                                                              |
| **Cross-links**                                          | Ops §8 onboarding → this doc; Feature Access UI help → clinical/business families                                |

Suggested cookbook rows (expand in ops when implementing UX):

| Intent                                 | Create                                                                                                                             | Relate                                                                                    | Memberships                                                                                                                                                                        |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Own a new clinic                       | Aud/ENT practice via **Single EHR instance** from the owning Network’s Overview (or list-create the practice, then **Set parent**) | **Portfolio** from that Network → practice (`parentOrgSlug` when created from the parent) | Clinic staff in practice; network users per access families                                                                                                                        |
| Multi-EHR one legal practice           | Network via **Multiple EHR instances** (`is_practice_group`)                                                                       | Portfolio from that Network → each practice                                               | Owners on Network. Leaf units on each member practice; **group units** on the Network compose those leaves (Riverton-across-EHRs = group unit + Network hat, not a shadow Network) |
| Region / brand **inside one practice** | — (do not create a Network)                                                                                                        | —                                                                                         | Operating units (exclusive + grants) or location tags (filter-only) after locations exist                                                                                          |
| Region of **practice orgs**            | Child Network only if those practices need their own home org                                                                      | Holding from parent Network; Portfolio to those practices                                 | Regional president on the child Network                                                                                                                                            |
| RCM / HR / facilities vendor           | Support service org                                                                                                                | Support service → Network or practice; **BA required if clinical family is on**           | Vendor users in Support service org only                                                                                                                                           |
| PE visibility                          | Investor org                                                                                                                       | Stakeholder → Network                                                                     | Investor users in Investor org only. Financial family only; no clinical, no IWMS writes                                                                                            |
| Earnout / custom pack                  | **Investor** for financial-only packs; do not use a Network as a PE folder                                                         | Stakeholder to the set                                                                    | Investor users in the Investor org                                                                                                                                                 |
| Same email, two hats                   | —                                                                                                                                  | Shared auth domain co-tenants (prereq)                                                    | Two `user_org_membership` rows via `POST /api/users/:slug/memberships` (§4.4); set Admin/Provider per hat                                                                          |

### 12.2 In-product UX enhancements (priority order)

**P0 — Guided org creation**

- Scenario-first wizard (shipped, interaction-model):
  1. Sectioned picker: **Practices** (single vs multiple EHR) / **Ownership network** / **Financial visibility** / **Support services**. Advanced stays a footer button.
  2. Access families (clinical / financial / operational) except Investor (locked financial-only).
  3. List launch creates a standalone org (no upward parent). Optional **downward** related orgs (members, owned practices) can still be picked or created in the same `POST /api/orgs/from-scenario`.
  4. Create a child from the parent org’s Overview / Relationships / Network. The wizard sends `parentOrgSlug` and attaches Portfolio or Holding automatically.
  5. Ownership-network copy steers region/brand **inside a practice** to operating units and location tags — not extra Networks.

**P0 — Relationship creation guidance**

- Keep rule-derived actions from [relationshipCreationActions.ts](../apps/web/src/components/admin/orgs/relationshipCreationActions.ts), labeled as **link existing** (“Link existing practice”, “Set parent network”) so they are distinct from **Create practice** / **Create practice group**.
- HIPAA BA: explain in-dialog when the toggle appears; block BA on Stakeholder (already forbidden).

**P1 — Multi-org / hat UX**

- **User Memberships admin.** **Memberships** on the user-detail page adds/removes org memberships and sets per-org **Admin / Provider** flags (`/api/users/:slug/memberships`, §4.4). Surface guard failures inline: "org not a co-tenant of this domain" (domain-not-allowed), "Provider only on practice orgs" (invalid-role), "can't remove the last membership."
- Persistent **“Working as {org}”** switcher in the account menu for users with >1 membership (not only post-login select-org). Platform operators impersonate rather than using a global act-as control; while impersonating they share that Working as switcher for the target’s hats.
- Clear copy distinguishing **switch home org (membership)** vs **act in related org (X-Org-Context)**.
- Platform operator: finish SPA affordance for org context (known limitation today).

**P1 — Graph literacy**

- Org detail: short “How this org connects” summary (counts by relationship type).
- Org network graph: filters by scenario presets (“ownership only”, “partners”, “investors”).
- Empty states that link to the matching cookbook scenario.

**P2 — Collections admin** (only if the collection overlay ships; §5C)

- CRUD UI under Network (or Platform) with purpose tags, member picker, grantee picker, validity dates.
- **Steer to edges first:** when the set maps cleanly to ownership/rollup, prompt "this is better as a read-only Network / Portfolio / Holding" before creating a collection.
- Make read-only / non-PHI explicit in the UI so admins never expect a collection to grant write or clinical access.

**P2 — Feature Access**

- Group matrix by Clinical / Business families; show Product registry shortcodes in help text (`a:ClinicalSuite`, `a:BusinessSuite`, `a:IWMS`).

**P2 — Onboarding checklists**

- After creating a practice: checklist widget (EHR ids, locations, Portfolio edge, auth domain co-tenant, invite managers).
- After creating Support service: checklist (target Network/practice, BA, feature overrides, partner users).

### 12.3 Success criteria for admin UX

A new platform admin can, without asking an engineer:

1. Stand up an owned clinic under an existing Network with Portfolio + staff invites.
2. Attach an HR partner to a Network with non-BA Support Service and correct feature defaults.
3. Give a PE fund Stakeholder visibility to a Network (not practice memberships).
4. Invite one Arrow employee into two capacities (Network + Consulting) on one Entra login.
5. Build an earnout reporting set as a read-only Network (or, once collections ship, a collection) without creating a fake **ownership** Network.

---

## 13. Phased delivery

| Phase | Scope                                                                | Outcome                                                                                                                                                                                                                                                                                                                                             |
| ----- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0** | Docs + Arrow graph configuration (config-only)                       | This doc; ops cookbook stub; real Arrow Holding/Division tree, Corporate (and other function) Networks as **staff-hat** homes, Entra co-tenant auth domain, multi-hat memberships. Solves #1 and most of the structural half of #2–#4 with **zero code**. Consulting-client create-or-associate is **deferred** (§4.2) — not a Phase 0 config gate. |
| **1** | Admin UX P0/P1                                                       | Scenario org wizard; richer relationship copy/warnings; Memberships admin UI (shipped); Working-as switcher                                                                                                                                                                                                                                         |
| **2** | Feature families (small)                                             | **Derived** `productFamilyForFeature()`; Feature Access UI regroup; default review                                                                                                                                                                                                                                                                  |
| **3** | Overlay primitive                                                    | Edges-first (read-only rollup Networks); **collection v1 only if** arbitrary cross-tree cuts remain—resolved through `CrossOrgAccessResolver`, read-only/non-PHI, soft-delete/time-bound                                                                                                                                                            |
| **4** | Relationship exclusions + support subtypes + **soft-delete cleanup** | Partner carve-outs without shadow Networks; typed `support_service_subtype`; relationship deletes and org deactivation use `deactivated_at`, and reactivation does not restore edges                                                                                                                                                                |
| **5** | CRM lifecycle MVP                                                    | Deal stages, earnout entities, links to practices, integrator checklist                                                                                                                                                                                                                                                                             |
| **6** | IWMS build-out                                                       | Location-scoped facilities/assets; partner Support Service access                                                                                                                                                                                                                                                                                   |

Phases 5–6 can proceed in parallel with 3–4 once org-graph literacy (0–1) is solid. Phase 2 is deliberately small and can land early.

---

## 14. Anti-patterns

| Don’t                                                                                    | Do instead                                                                                  |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Encode every axis (earnout, PE pack, brand) as a new **org type**                        | Network/Holding for structure; read-only Network/collection for overlays; CRM for economics |
| Merge retail + ENT + consulting into one org with feature toggles                        | Separate orgs + memberships (hats); separate internal Networks per function                 |
| Give partners or investors **home memberships** in practices “for convenience”           | Support Service / Stakeholder (+ collections)                                               |
| Store earnout formulas in `org_relationship.metadata`                                    | CRM earnout entities                                                                        |
| Store partner subtype (hr/insurance/…) in `org_relationship.metadata`                    | Typed `support_service_subtype` enum                                                        |
| Create an **ownership** Network per temporary PE reporting pack                          | Read-only rollup Network, or a `collection` (`investor_pack`)                               |
| Add a parallel `∪ collection_grants(user)` in reporting controllers                      | Resolve collections **inside** `CrossOrgAccessResolver`                                     |
| Widen Stakeholder/collection paths to PHI via side doors                                 | Keep investor/collection paths `canAccessPhi = false` unless a deliberate BA design         |
| Build a second feature-flag system (or a third stored taxonomy) for clinical vs business | One feature catalog; family **derived** from nav category                                   |

---

## 15. Glossary

| Term                     | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Hat / capacity**       | An active `user_org_membership` (and its role flags) for a session                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Structural access**    | Authorization from membership + relationship graph walk (via `CrossOrgAccessResolver`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Rollup Network**       | A read-only Network created to group orgs for reporting; the **preferred** overlay (edges-first)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Collection**           | Named set of orgs with read-only grantees; last-resort overlay for arbitrary cross-tree cuts, resolved through `CrossOrgAccessResolver` (non-PHI, non-write)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Practice group**       | Network flagged `is_practice_group` for one legal practice on multiple EHR instances; also a HIPAA covered entity (`is_hipaa_ce`). Uses practice roles (`practice_manager`, `practice_provider`, `practice_pcc`) and allows the `is_provider` flag while staying in the portfolio shell. May own **group** operating units that compose leaf units across member practices. Flipping `is_practice_group` on upgrades `none` memberships to entire-group, re-keys grants from `org_admin`/`org_user` to `practice_*` (stripping IWMS from Provider and PCC), and marks existing non-admins Provider; flipping off or changing a practice group to a non-practice type (such as Support Service or Investor) runs a fail-closed off re-key (`org_user = Provider && PCC`) and clears `is_provider`; changing a practice group to a plain practice keeps `practice_*` grants and `is_provider` intact; plain-practice type changes are not re-keyed |
| **Group operating unit** | Operating unit whose `org_id` is a practice-group Network; members are leaf units (preferred) plus optional unassigned locations. Exclusive with other group units. Memberships are **pruned** when a member practice leaves ops scope (edge remove or practice deactivate); reactivation does not restore them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Product family**       | Clinical vs business grouping **derived** from a feature's nav category (admin/defaults lens only)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Lifecycle CRM**        | Deal/integration records hanging off Network/practice orgs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **IWMS**                 | Facilities / leases / assets product (`a:IWMS`), location-scoped                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

---

## Document history

| Date       | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-07-08 | Initial design: multi-capacity, overlay collections, partners/investors, feature families, CRM/IWMS, admin UX/docs plan                                                                                                                                                                                                                                                                                                                                                                                                    |
| 2026-07-08 | Refinement: overlay is edges-first with a last-resort `collection` resolved **through** `CrossOrgAccessResolver` (read-only/non-PHI); feature families **derived** from nav category (no stored `productFamily`); decisive consulting stance + function/department caveat; typed `support_service_subtype`; relationship soft-delete cleanup; CRM `crm_segment` red-herring note + stub orgs. Admin docs & UX (§12) preserved.                                                                                             |
| 2026-08-14 | Parked consulting-client org creation: removed the New org wizard scenario and current-path cookbook/graph edges. §4.2 is now deferred assessment (illegal Network→Support Service follow-up; later create-or-associate workflow). Staff-hat function Networks stay.                                                                                                                                                                                                                                                       |
| 2026-08-14 | Removed franchisor / franchise and buying_group org type and relationship from current-path catalogs, wizard, and docs. Codes left unused.                                                                                                                                                                                                                                                                                                                                                                                 |
| 2026-08-14 | New org wizard is interaction-first (four sections + access families + pick-or-create related orgs). Network vs operating unit vs location tag: region/brand inside one practice is not a Network. Operating units still cannot span practice-group member practices (deferred; **superseded 2026-08-17** — group units on `is_practice_group` Networks now compose leaf units across member EHRs).                                                                                                                        |
| 2026-08-14 | List-launched org create has no upward parent. Children are created from the parent org (Overview / Relationships / Network) via `parentOrgSlug`.                                                                                                                                                                                                                                                                                                                                                                          |
| 2026-08-17 | §9.2: Support Service IWMS access is implemented (`resolveOpsScope` follows SS edges; writes need any grant, not `full`).                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2026-08-17 | Practice-group operating units: group units on `is_practice_group` Networks compose leaf units across member EHRs. Riverton-across-EHRs is a group unit + Network hat, not a shadow Network.                                                                                                                                                                                                                                                                                                                               |
| 2026-08-17 | Group-unit membership cascade on portfolio/holding remove and practice deactivate (lossy on reactivate). Practice-group flip-on backfills `nonclinical_scope`. Support Service clinical nav on the portfolio shell; regular ownership Networks may get Clinical nav when grants are on, but CDR rows stay on member practices (pick-a-practice clinical gate — no Network-owned CDR). Franchise/buying-group retirement migration writes no `audit_log` rows and `down()` is a no-op — compliance sign-off still required. |
| 2026-08-23 | Portfolio work surface: IWMS practice-owned creates always name a practice (Owner never hidden); customer Clinical Review / Bullseye send `X-Org-Context` via practice gate only (not IWMS, not global).                                                                                                                                                                                                                                                                                                                   |
