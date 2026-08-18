# Features, roles, shells, and operator access

> Audience: business users, customer success, and platform support staff.  
> Related: [Identity & Authentication — Operations](identity-and-auth-operations.md), [Identity & Authentication — Architecture](identity-and-auth-architecture.md), [Organization multi-capacity, collections, and lifecycle](org-multi-capacity-and-lifecycle.md) (clinical vs business feature families — design).

This document explains **who can see and do what** in Quiver beyond a simple “admin vs not admin.” It covers organization types, **practice personas**, the **features-only** access model (no separate “Apps” layer), **default access** vs **per-organization overrides**, how **platform operators** use the product (operator shell + impersonation), and how the **web UI shell** (operator / practice / portfolio) is chosen from org type.

---

## 1. Three layers

1. **Who someone is in their organization** — the **Organization admin** and **Clinical provider** flags on the user record (see §3).
2. **Which capabilities are on** — **Features** (stable keys such as `acquisitions.summary`, `org-admin.users.manage`). The catalog is fixed per release; **defaults** and optional **per-org overrides** live in the database.
3. **How the product is framed in the browser** — **Shells** (layout + navigation): **Operator** (Quiver staff admin tools), **Practice** (audiology / ENT practice orgs), **Portfolio** (network, support service, investor). Shell choice follows org type and whether the user is a non-impersonating platform operator.

Engineering also defines **feature sets** in the catalog (legacy key groupings). The **Feature Access** admin UI and sidebar use **nav categories** (Admin, Financial, Operational, Clinical) and **nav sections** (e.g. Acquisitions, Organization admin) instead — not persisted rows.

**Product families:** Feature Access is grouped by two **product families** (clinical tooling vs business tooling), aligned with `a:ClinicalSuite` / `a:BusinessSuite` (+ `a:IWMS`). The family is **derived** via `productFamilyForFeature()` from each feature's existing nav category (`clinical` → clinical; `operational` / `financial` / `admin` → business) rather than stored as a new per-feature field. See [org-multi-capacity-and-lifecycle.md](org-multi-capacity-and-lifecycle.md) §8 and §11.4.

---

## 2. Organizations and org types

Every user belongs to exactly one **home organization**. That org has a **type** (Platform, Network, Audiology Practice, ENT Practice, Support Service, Investor). Types drive relationship rules, cross-organization access, and **default** product access.

**Locations** are practice-owned physical locations with two UI lenses:

- **Practice shell:** Admin → Organization admin → Locations (`org-admin.locations.manage`, default grant: `practice_manager`). Includes links to provider hours and appointment types.
- **Portfolio shell:** Operational → Locations (`operational.facilities.manage`) — dashboard cards with spend/attention rollups and a single-scroll detail for facilities attributes, contracts, licenses, equipment, and documents.

Both lenses call `/api/locations`, which accepts either feature.

**Practices** (portfolio shell) lead the Operational nav alongside Locations. The Practices list is a mini-dashboard card grid; `/operational/practices/:slug` is a single-scroll facilities dashboard (not tabbed CRUD). Practice orgs and practice-group Networks keep a self **Practice profile** link; regular portfolio Networks no longer use a parent-org profile picker page. Attention/spend signals are computed client-side from existing list payloads.

Portfolio Operational nav is grouped with subheadings: Operational (Practices, Locations), Agreements (Contracts, Licenses, Documents), Equipment, Directory (Contacts, Vendors).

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

**Operating-unit grants** are a row filter on top of features, not a new feature key. A `p:Manager` (Organization admin) can be limited to selected operating units — they keep the same feature keys but IWMS / user admin / planner actuals only show those units. Empty grant hides business-family nav even when the keys are on. Clinical features stay practice-wide. See [IWMS §2a](iwms-operations-and-portfolio-scoping.md) and [Identity operations](identity-and-auth-operations.md) §9.2.1.

### 3.3 Non-practice customer orgs

| Persona          | Organization admin |
| ---------------- | ------------------ |
| **Org admin**    | Yes                |
| **Regular user** | No                 |

Clinical provider stays off.

### 3.4 Platform org

- **Platform operator** — Platform org type **and** Organization admin **and** not **impersonating** another user. Sees the **Operator** shell with platform admin navigation plus **standalone tools** enabled in Feature Access for `platform_admin` (see §4). Org-scoped customer features (users, locations, clinical review) still require impersonation.
- **Platform user** — Platform org member **without** the admin flag, not impersonating. Same **Operator** shell; sidebar shows standalone tools only when enabled for `platform_user`. **Admin** routes and APIs remain gated by `homeIsAdmin`.

---

## 4. Features (catalog)

Capabilities are **feature keys** only (examples):

| Area               | Examples (human label)                                  |
| ------------------ | ------------------------------------------------------- |
| Acquisitions       | Acquisition summary, P&L summary, P&L detail/parameters |
| Organization admin | Manage users, Manage locations                          |

Exact keys live in `@quiver/types` (`FEATURE_KEYS`, `FEATURE_SETS`). **Operator tools** (cross-tenant admin APIs) are **not** feature-flagged; they are gated as **platform operator** in the API.

Some features are marked **`platformStandalone`** in the catalog (`acquisitions.*`, `vcp.calculator`, `bullseye.simulator`). They resolve for non-impersonating platform home users via the same Feature Access matrix and can appear under **Tools** in the operator-shell nav when enabled for `platform_admin` / `platform_user`.

---

## 5. Defaults and overrides

### 5.1 Defaults

**Global defaults** (`feature_default`): for each **organization type** and **role**, which features are explicitly **on**. Cells not saved as “on” are **off** at the default layer (no row).

### 5.2 Per-organization overrides

**Overrides** (`org_feature_override`): for one customer org, optional rows keyed by feature and role (or org-wide `*`).

### 5.3 Precedence

For a signed-in user **in their home org**:

1. Role-specific per-org overrides (any matching role **unions** “on”).
2. Org-wide override (`*` role column) if no role-specific row decided.
3. Global default for that org type and role keys.
4. Otherwise **off**.

When the user is acting **cross-org** (`X-Org-Context` is another org they can reach):

1. Target-org overrides are a **deny-only kill switch** (a practice can turn Bullseye off for everyone looking in).
2. Then the same override / default lookup runs against the acting user’s **home** org (`orgId` / `orgType` — the Network, Investor, or Support Service they belong to), not the practice they opened.
3. Do not use Passport `homeOrg*` here; that is the operator while impersonating.

The New organization wizard writes `*` overrides from the **clinical / financial / operational** access families. Defaults: covered-entity practices and practice-group Networks all-on; ownership Networks clinical-off (financial + operational on); Support Service operational-only; Investor financial-only. Operators can still check Clinical on (Support Service then requires a HIPAA BA **and** at least one client edge). Existing orgs without those overrides keep type defaults. Clinical nav appears in the **practice** shell when the feature is granted and PHI allows, and in the **operator** shell for standalone clinical tools (Bullseye Simulator, questionnaires). In the **portfolio** shell it appears for practice-group CEs and for **Support Service** orgs (same grant + PHI check). Regular ownership Networks and Investor do **not** see clinical nav on the portfolio sidebar — that is intentional; open a member practice to work in the practice shell. The Support Service arm relies on the server invariant that clinical features are only granted when every outgoing Support Service edge is a HIPAA BA.

There is **no parent “app”** gate — only features matter for customers.

### 5.4 Platform operators and impersonation

- While **not** impersonating, `GET /api/me/feature-access` returns only **`platformStandalone`** features enabled for the platform org and role (not org-admin, CDR, or `bullseye.viewer`).
- **Impersonate user** (session-backed impersonation) sets the **effective** user to a target customer; feature access then resolves the full customer catalog for that user’s org and roles. Auditing records **who** acted (`actor_user_id` / home user) and **on behalf of whom** (`acting_as_user_id`) on each row after impersonation starts. Start/stop events are explicit audit actions.

### 5.5 Audit

Changes to defaults and overrides emit audit rows with structured **feature** diffs (no app matrix). Clearing defaults or overrides logs counts and mode.

---

## 6. Shells (web)

| Shell         | When                                                               |
| ------------- | ------------------------------------------------------------------ |
| **Operator**  | Home org is Platform, **not** impersonating (admin and non-admin). |
| **Practice**  | Effective org type is Audiology Practice or ENT Practice.          |
| **Portfolio** | Other customer org types (network — including practice-group CEs — support service, investor). |

Within the **Operator** shell, **navigation items** depend on `homeIsAdmin` and resolved **features**; route and API guards are unchanged.

**Sidebar headings** use two levels in `@quiver/types`:

1. **Nav categories** (`NAV_CATEGORIES`) — **Admin**, **Financial**, **Operational**, **Clinical**. Empty categories (e.g. Operational today) are omitted.
2. **Nav sections** (`NAV_SECTIONS`) — product/task labels under a category (e.g. Acquisitions and VCP under Financial; Bullseye and Clinical data under Clinical; Organizations, Identity, Access, and Organization admin under Admin). Bullseye includes its fitting-quality chart and Arrow Speech Index panels under `bullseye.viewer` / `bullseye.simulator`: [clinical overview](./bullseye-clinical.md), [engineering spec](./bullseye-engineering.md), [ASI engineering](./arrow-speech-index-engineering.md).

They are **not** shell or org-type names (no “Platform admin”, “Practice”, or “Tools” in the sidebar). Each feature has an explicit `navSection`; that can match its Feature Access **set** (e.g. acquisitions) or differ (e.g. `cdr.clinical-review.read` under **Clinical data**). **Feature sets** remain for the Feature Access admin matrix only.

Shells (`operator` / `practice` / `portfolio`) still choose which sections can appear (for example practice vs portfolio practice-profile labeling, Admin vs Operational Locations, and hiding facilities nav when the portfolio has no practices).

Route guards still enforce **features** on the server; shells and nav sections only control **navigation** layout.

---

## 7. Common scenarios

**A practice manager cannot see Users.**  
Confirm Organization admin, then **Manage users** in defaults or overrides for that org type / org.

**A platform operator needs to debug a customer issue.**  
Use **Impersonate user**, pick the org and user, then work in the **Practice** or **Portfolio** shell with that user’s feature access.

**A support-service partner wants an extra capability.**  
Use **per-org overrides** (or widen **defaults** if all orgs of that type should get it). Clinical access also requires a HIPAA BA on every outgoing Support Service edge (and at least one client). With that invariant in place, a Support Service org that holds clinical features sees Clinical on the portfolio sidebar.

**A network admin cannot see Clinical after opening a practice.**  
Cross-org features come from the **Network** org’s families/overrides, not the practice’s manager defaults. Re-save the Network in the wizard or turn clinical features on in Feature Access. Ownership Networks still only see Clinical after opening a member practice (practice shell) — they do not get Clinical on the portfolio sidebar. Practice-group CEs see Clinical on the portfolio sidebar when the feature is granted and PHI allows.

---

## 8. Where to go for more

- **[Identity & Authentication — Operations](identity-and-auth-operations.md)** — cross-org header, impersonation workflow, audit queries.
- **[Identity & Authentication — Architecture](identity-and-auth-architecture.md)** — middleware order, `Principal` fields, API routes.
