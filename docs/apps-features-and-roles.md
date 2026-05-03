# Apps, features, and roles in Quiver

> Audience: business users, customer success, and platform support staff.  
> Related: [Identity & Authentication — Operations](identity-and-auth-operations.md), [Identity & Authentication — Architecture](identity-and-auth-architecture.md).

This document explains **who can see and do what** in the Quiver product beyond simple “admin vs not admin.” It covers organization types, **practice personas** (manager, provider, patient care coordinator), the **Apps and Features** model, **default access** vs **per-organization overrides**, and how platform administrators change access using the Feature Access screens.

---

## 1. What this document covers

Quiver separates three ideas:

1. **Who someone is in their organization** — set with two checkboxes on a user record (explained below).
2. **Which major product areas appear** — we call these **Apps** (for example Acquisitions, Organization admin, Platform admin).
3. **Which specific capabilities are on** — we call these **Features** (for example “Manage users,” “Manage locations,” “Edit P&L parameters”).

Engineers ship a fixed catalog of apps and features with each release. **Defaults** (who gets what by organization type and role) and **optional overrides** for a single customer org live in the database. Platform admins edit those defaults and overrides in the **Feature Access** admin UI.

---

## 2. Organizations and org types

Every user belongs to exactly one **home organization**. That org has a **type** (Platform, Network, Audiology Practice, ENT Practice, Buying Group, Support Service, Franchisor, Investor). Types exist so Quiver can enforce relationship rules, cross-organization access, and sensible **default** product access.

**Practices** (Audiology Practice and ENT Practice) are the only org types where **physical or virtual clinic locations** are a core part of day-to-day workflow. By default, the **Locations** capability is exposed mainly to **practice managers**; other org types do not see Locations in navigation unless a platform admin changes defaults or adds a **per-org override**. (Existing location data is not deleted if an override turns navigation off.)

For a fuller picture of the org network and relationships, see the **network of organizations** section in [Identity & Authentication — Operations](identity-and-auth-operations.md).

---

## 3. People in an organization

### 3.1 Two flags on every user

On each user, an administrator sets:

- **Organization admin** — the user can perform administrative tasks that their role and **feature access** allow (for example managing other users when the “Manage users” feature is on).
- **Clinical provider** — only meaningful for **practice** org types (Audiology Practice, ENT Practice). It identifies someone who delivers clinical care. It cannot be turned on for users whose home org is not a practice; the system rejects that combination.

Footnote for support tooling: internally these map to **is admin** and **is provider** on the user record. **Platform** org members use the same admin flag to mean **platform admin** when combined with the Platform org type.

### 3.2 Practice personas

In a **practice**, day-to-day personas combine the two flags like this:

| Persona                            | Organization admin | Clinical provider |
| ---------------------------------- | ------------------ | ----------------- |
| **Manager**                        | Yes                | No                |
| **Provider**                       | No                 | Yes               |
| **Patient Care Coordinator (PCC)** | No                 | No                |
| **Manager who also provides**      | Yes                | Yes               |

A manager who also provides gets **both** manager-level and provider-level default access where the product is configured to treat those separately (the system **unions** the two for feature resolution).

### 3.3 Non-practice customer orgs

For Networks, Buying Groups, Support Services, Franchisors, and Investors, there are only two personas from an access perspective:

| Persona          | Organization admin |
| ---------------- | ------------------ |
| **Org admin**    | Yes                |
| **Regular user** | No                 |

The **Clinical provider** flag does not apply; it stays off.

### 3.4 Platform org

Members of the **Platform** organization are Quiver staff. **Platform admin** means admin flag on a Platform-org user. **Platform user** means a Platform-org member without the admin flag.

Platform admins can operate across customer orgs (subject to existing cross-org and audit rules). **Feature access** additionally controls which **Platform admin** navigation items appear (for example Organizations, Auth Domains, Feature Access). Defaults can restrict some items to platform admins only.

---

## 4. Apps and features

### 4.1 Mental model

- An **App** is a **major area** of Quiver, often reflected in the app switcher or top-level navigation — for example **Acquisitions**, **Organization admin**, **Platform admin**. If an app is off for that user in that context, they should not see that app in the switcher at all.
- A **Feature** is a **capability inside an app** — a page, section, or action. If a feature is off, the rest of the app may still be visible, but that specific item is hidden or blocked. Examples: **Manage users**, **Manage locations**, **Acquisition summary**, **P&L summary**, **P&L parameters**, and platform-only tools such as **Manage organizations**, **Manage auth domains**, **Manage org relationships**, and **Manage feature access**.

### 4.2 Initial catalog (human terms)

| App                    | What it is                                                 | Example features                                                                            |
| ---------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **Acquisitions**       | Valuation and financial views for deals and rollups.       | Acquisition summary; P&L summary; P&L parameters (detail).                                  |
| **Organization admin** | Day-to-day administration of the **current** customer org. | Manage users; Manage locations.                                                             |
| **Platform admin**     | Operator tools across customers.                           | Manage organizations; Manage auth domains; Manage org relationships; Manage feature access. |

Exact technical keys and release-by-release changes live in engineering source; this document stays at the business level.

---

## 5. Defaults: who gets what out of the box

When a new release ships, **seed defaults** define, for each **organization type** and each **resolved role** (platform admin, platform user, practice manager, practice provider, practice PCC, org admin, org user), which apps and features are **on** or **off**. Anything not listed as enabled in the tables below is **off** for that role (no default row).

**Platform administrators (Quiver staff with the platform admin flag)** always receive **full app and feature access** in the product when resolving what they can do—including when they use cross-organization context to work inside a customer org. That is separate from the per-org-type matrix: it ensures operators are never locked out by a customer’s effective org type.

The following tables are the **initial seed** as of the Apps + Features foundation release. After your team edits defaults in **Feature Access**, the live database is authoritative; re-export or compare against audit history if you need to reconstruct a past state.

### Platform (org type code 0)

| Role           | Apps (enabled)                                   | Features (enabled)                                                                                                                                                           |
| -------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| platform_admin | Acquisitions, Organization admin, Platform admin | Acquisition summary; P&L summary; P&L parameters; Manage users; Manage locations; Manage organizations; Manage auth domains; Manage org relationships; Manage feature access |
| platform_user  | Acquisitions                                     | Acquisition summary; P&L summary; P&L parameters                                                                                                                             |

### Network (org type code 1)

| Role      | Apps (enabled)                   | Features (enabled)                                             |
| --------- | -------------------------------- | -------------------------------------------------------------- |
| org_admin | Acquisitions, Organization admin | Acquisition summary; P&L summary; P&L parameters; Manage users |
| org_user  | Acquisitions                     | Acquisition summary; P&L summary; P&L parameters               |

### Audiology Practice (org type code 2)

| Role              | Apps (enabled)                   | Features (enabled)                                                               |
| ----------------- | -------------------------------- | -------------------------------------------------------------------------------- |
| practice_manager  | Acquisitions, Organization admin | Acquisition summary; P&L summary; P&L parameters; Manage users; Manage locations |
| practice_provider | Acquisitions                     | Acquisition summary; P&L summary; P&L parameters                                 |
| practice_pcc      | Acquisitions                     | Acquisition summary; P&L summary; P&L parameters                                 |

### ENT Practice (org type code 3)

| Role              | Apps (enabled)                   | Features (enabled)                                                               |
| ----------------- | -------------------------------- | -------------------------------------------------------------------------------- |
| practice_manager  | Acquisitions, Organization admin | Acquisition summary; P&L summary; P&L parameters; Manage users; Manage locations |
| practice_provider | Acquisitions                     | Acquisition summary; P&L summary; P&L parameters                                 |
| practice_pcc      | Acquisitions                     | Acquisition summary; P&L summary; P&L parameters                                 |

### Buying Group (org type code 4)

| Role      | Apps (enabled)                   | Features (enabled)                                             |
| --------- | -------------------------------- | -------------------------------------------------------------- |
| org_admin | Acquisitions, Organization admin | Acquisition summary; P&L summary; P&L parameters; Manage users |
| org_user  | Acquisitions                     | Acquisition summary; P&L summary; P&L parameters               |

### Support Service (org type code 5)

| Role      | Apps (enabled)                   | Features (enabled)                                             |
| --------- | -------------------------------- | -------------------------------------------------------------- |
| org_admin | Acquisitions, Organization admin | Acquisition summary; P&L summary; P&L parameters; Manage users |
| org_user  | Acquisitions                     | Acquisition summary; P&L summary; P&L parameters               |

### Franchisor (org type code 6)

| Role      | Apps (enabled)                   | Features (enabled)                                             |
| --------- | -------------------------------- | -------------------------------------------------------------- |
| org_admin | Acquisitions, Organization admin | Acquisition summary; P&L summary; P&L parameters; Manage users |
| org_user  | Acquisitions                     | Acquisition summary; P&L summary; P&L parameters               |

### Investor (org type code 7)

| Role      | Apps (enabled)                   | Features (enabled)                                             |
| --------- | -------------------------------- | -------------------------------------------------------------- |
| org_admin | Acquisitions, Organization admin | Acquisition summary; P&L summary; P&L parameters; Manage users |
| org_user  | Acquisitions                     | Acquisition summary; P&L summary; P&L parameters               |

For day-to-day edits, platform staff use the **Defaults** tab in Feature Access; the grid is the source of truth after any change.

---

## 6. Overrides: changing access for one organization

### 6.1 Global defaults vs one org

- **Defaults** apply to **all orgs of a given type and role**. Use this when a whole class of customer should gain or lose something (carefully — it is broad impact).
- **Per-org overrides** apply to **one customer organization**. Use this for exceptions: “this MSO needs Locations,” or “hide Acquisitions for this buying group during onboarding.”

### 6.2 Feature Access UI (platform admin)

Platform admins open **Feature access** under Platform admin in the product. There are two main areas:

1. **Defaults** — edit the matrix of organization type and role vs apps and features.
2. **Per-org overrides** — pick an organization, then edit the grid: one column per canonical role key plus an **All roles (`*`)** column for org-wide overrides. Each cell is enabled, disabled, or inherit (no override row).

<!-- screenshot: Feature access — Defaults tab overview -->

When editing a cell, you typically choose **enabled**, **disabled**, or **inherit** (follow the default, which may itself be “off” if no row exists).

<!-- screenshot: toggling a single default cell -->

For per-org work, select the org, then adjust overrides in the grid.

<!-- screenshot: Per-org overrides — org picker -->

<!-- screenshot: Per-org overrides — role and org-wide columns -->

### 6.3 Precedence (plain English)

For a signed-in user in a given org context:

1. **Role-specific** per-organization overrides are evaluated first. If more than one applies to the same person (for example a practice manager who is also flagged as a provider and therefore has two role keys), **any enabled override among those roles turns the capability on**; only if none are enabled but at least one explicitly disables does the capability stay off for that layer.
2. If no role-specific override decides access, an **organization-wide** override (the “all roles” column) applies if present.
3. Otherwise the **global default** for that **effective** organization type and role applies.
4. If nothing says “on,” the capability is **off**.

For **features**, the parent **app** must also be on, or the feature is treated as off even if the feature toggle says on.

### 6.4 Audit

Changes to defaults and overrides write **audit** rows: who made the change, when, and structured **diffs** for bulk updates—**added** keys, **removed** keys, and **changed** keys with previous and new enabled values (with truncation if a change set is very large). Clearing all defaults or all overrides for an org logs a **cleared** mode with prior row counts. That helps answer “why did this customer lose Users yesterday?” Support can correlate with the audit trail described in the operations guide.

---

## 7. Common scenarios

**A new practice’s manager cannot see the Users page.**  
Check that they have **Organization admin** if they should manage users. Then check **Manage users** under defaults and any **per-org override** for that practice. Feature Access shows the effective picture for their role.

**An investor org reports they can see PHI.**  
Investor access is constrained by **relationship-based** rules and PHI flags in the architecture; feature access does not replace those safeguards. See the **PHI** discussion in [Identity & Authentication — Architecture](identity-and-auth-architecture.md) and cross-org sections in [Operations](identity-and-auth-operations.md).

**A buying group wants Acquisitions.**  
Use a **per-org override** (or, if all buying groups should get it, a **default** change) for the Acquisitions app and the specific features they need. Document the business approval in your change process.

**Temporarily turn off a person.**  
Use **user deactivation** (soft deactivate), documented in the operations guide. That is separate from feature toggles.

---

## 8. What this is not

- **Not A/B testing or staged rollout flags.** Apps and features here are **access control** tied to org type, role, and operator policy — not experiments on random subsets of users.
- **Not a full custom RBAC designer** for arbitrary roles. The model stays intentionally small: admin vs non-admin, provider for practices, plus cataloged apps/features and defaults/overrides.

---

## 9. Where to go for more

- **[Identity & Authentication — Operations](identity-and-auth-operations.md)** — cross-organization context header, auth domains, JIT provisioning, day-2 operations, troubleshooting.
- **[Identity & Authentication — Architecture](identity-and-auth-architecture.md)** — technical flow, audit log schema concepts, session and principal behavior, PHI routing.

When engineering adds new apps or features, they appear in the catalog and seed migrations; support should watch release notes for **matrix** changes that affect defaults.
