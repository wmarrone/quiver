# Features, roles, shells, and operator access

> Audience: business users, customer success, and platform support staff.  
> Related: [Identity & Authentication — Operations](identity-and-auth-operations.md), [Identity & Authentication — Architecture](identity-and-auth-architecture.md).

This document explains **who can see and do what** in Quiver beyond a simple “admin vs not admin.” It covers organization types, **practice personas**, the **features-only** access model (no separate “Apps” layer), **default access** vs **per-organization overrides**, how **platform operators** use the product (operator shell + impersonation), and how the **web UI shell** (operator / practice / portfolio) is chosen from org type.

---

## 1. Three layers

1. **Who someone is in their organization** — the **Organization admin** and **Clinical provider** flags on the user record (see §3).
2. **Which capabilities are on** — **Features** (stable keys such as `acquisitions.summary`, `org-admin.users.manage`). The catalog is fixed per release; **defaults** and optional **per-org overrides** live in the database.
3. **How the product is framed in the browser** — **Shells** (layout + navigation): **Operator** (Quiver staff admin tools), **Practice** (audiology / ENT practice orgs), **Portfolio** (network, buying group, support service, franchisor, investor). Shell choice follows org type and whether the user is a non-impersonating platform operator.

Engineering also defines **feature sets** (e.g. Acquisitions, Organization admin) — presentation-only groupings for the Feature Access admin screens, not persisted rows.

---

## 2. Organizations and org types

Every user belongs to exactly one **home organization**. That org has a **type** (Platform, Network, Audiology Practice, ENT Practice, Buying Group, Support Service, Franchisor, Investor). Types drive relationship rules, cross-organization access, and **default** product access.

**Practices** are the org types where **locations** are a core workflow. **Manage locations** is a feature; navigation shows it in the **Practice** shell when the feature is enabled.

---

## 3. People in an organization

### 3.1 Two flags on every user

- **Organization admin** — can perform admin tasks allowed by their **features** (for example **Manage users** when that feature is on).
- **Clinical provider** — meaningful for **practice** org types only; identifies clinical staff. The system rejects turning this on for non-practice home orgs.

On the **Platform** org, the same admin flag means **platform operator** (Quiver staff with administrative rights).

### 3.2 Practice personas

| Persona                            | Organization admin | Clinical provider |
| ---------------------------------- | ------------------ | ----------------- |
| **Manager**                        | Yes                | No                |
| **Provider**                       | No                 | Yes               |
| **Patient Care Coordinator (PCC)** | No                 | No                |
| **Manager who also provides**      | Yes                | Yes               |

Where defaults differ by manager vs provider, the effective user may have **multiple role keys**; feature resolution **unions** enabled features across those roles.

### 3.3 Non-practice customer orgs

| Persona          | Organization admin |
| ---------------- | ------------------ |
| **Org admin**    | Yes                |
| **Regular user** | No                 |

Clinical provider stays off.

### 3.4 Platform org

- **Platform operator** — Platform org type **and** Organization admin **and** not **impersonating** another user. Sees the **Operator** shell with full platform admin navigation (orgs, auth domains, relationships, feature access, and tools such as Bullseye Simulator when enabled). **Customer features** (acquisitions, org-admin, etc.) are **not** resolved for operators via the feature catalog; operators use impersonation to work as a specific customer user when they need that product surface.
- **Platform user** — Platform org member **without** the admin flag, not impersonating. Uses the same **Operator** shell framing; sidebar links are limited to tools their **features** allow (for example Bullseye Simulator). **Admin** routes and APIs remain gated by the platform operator check (`homeIsAdmin`).

---

## 4. Features (catalog)

Capabilities are **feature keys** only (examples):

| Area               | Examples (human label)                                  |
| ------------------ | ------------------------------------------------------- |
| Acquisitions       | Acquisition summary, P&L summary, P&L detail/parameters |
| Organization admin | Manage users, Manage locations                          |

Exact keys live in `@quiver/types` (`FEATURE_KEYS`, `FEATURE_SETS`). **Operator tools** (cross-tenant admin APIs) are **not** feature-flagged; they are gated as **platform operator** in the API.

---

## 5. Defaults and overrides

### 5.1 Defaults

**Global defaults** (`feature_default`): for each **organization type** and **role**, which features are explicitly **on**. Cells not saved as “on” are **off** at the default layer (no row).

### 5.2 Per-organization overrides

**Overrides** (`org_feature_override`): for one customer org, optional rows keyed by feature and role (or org-wide `*`).

### 5.3 Precedence

For a signed-in user in an **effective** org context:

1. Role-specific per-org overrides (any matching role **unions** “on”).
2. Org-wide override (`*` role column) if no role-specific row decided.
3. Global default for **effective** org type and role keys.
4. Otherwise **off**.

There is **no parent “app”** gate — only features matter for customers.

### 5.4 Platform operators and impersonation

- While **not** impersonating, a platform operator’s **customer** feature list from `GET /api/me/feature-access` is **empty** by design.
- **Act as user** (session-backed impersonation) sets the **effective** user to a target customer; feature access then resolves for that user’s org and roles. Auditing records **who** acted (`actor_user_id` / home user) and **on behalf of whom** (`acting_as_user_id`) on each row after impersonation starts. Start/stop events are explicit audit actions.

### 5.5 Audit

Changes to defaults and overrides emit audit rows with structured **feature** diffs (no app matrix). Clearing defaults or overrides logs counts and mode.

---

## 6. Shells (web)

| Shell         | When                                                               |
| ------------- | ------------------------------------------------------------------ |
| **Operator**  | Home org is Platform, **not** impersonating (admin and non-admin). |
| **Practice**  | Effective org type is Audiology Practice or ENT Practice.          |
| **Portfolio** | Other customer org types (network, buying group, etc.).            |

Within the **Operator** shell, **navigation items** depend on `homeIsAdmin` and resolved **features**; route and API guards are unchanged.

Route guards still enforce **features** on the server; shells only control **navigation** grouping.

---

## 7. Common scenarios

**A practice manager cannot see Users.**  
Confirm Organization admin, then **Manage users** in defaults or overrides for that org type / org.

**A platform operator needs to debug a customer issue.**  
Use **Act as user**, pick the org and user, then work in the **Practice** or **Portfolio** shell with that user’s feature access.

**A buying group wants an extra capability.**  
Use **per-org overrides** (or widen **defaults** if all orgs of that type should get it).

---

## 8. Where to go for more

- **[Identity & Authentication — Operations](identity-and-auth-operations.md)** — cross-org header, impersonation workflow, audit queries.
- **[Identity & Authentication — Architecture](identity-and-auth-architecture.md)** — middleware order, `Principal` fields, API routes.
