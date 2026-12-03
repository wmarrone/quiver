# Features, roles, shells, and operator access

> Audience: business users, customer success, and platform support staff.  
> Related: [Identity & Authentication — Operations](identity-and-auth-operations.md), [Identity & Authentication — Architecture](identity-and-auth-architecture.md), [Organization multi-capacity, collections, and lifecycle](org-multi-capacity-and-lifecycle.md) (clinical vs business feature families — design).

This document explains **who can see and do what** in Quiver beyond a simple “admin vs not admin.” It covers organization types, **practice personas**, the **features-only** access model (no separate “Apps” layer), **type templates** vs **per-organization grants**, how **platform operators** use the product (operator shell + impersonation), and how the **web UI shell** (operator / practice / portfolio) is chosen from org type. Feature catalog as authorization — org type is not a permission — is ADR-0004.

---

## 1. Three layers

1. **Who someone is in their organization** — the **Organization admin** and **Clinical provider** flags on the user record (see §3).
2. **Which capabilities are on** — **Features** (stable keys such as `vcp.calculator`, `org-admin.users.manage`). The catalog is fixed per release; each org holds an explicit **grant checklist**. Type **templates** (`feature_default`) seed new orgs and can be applied later by an operator.
3. **How the product is framed in the browser** — **Shells** (layout + navigation): **Operator** (Quiver staff admin tools), **Practice** (audiology / ENT practice orgs), **Portfolio** (network, support service, investor). Shell choice follows org type and whether the user is a non-impersonating platform operator.

Engineering also defines **feature sets** in the catalog (legacy key groupings). The **Feature Access** admin UI and sidebar use **nav categories** (Admin, Financial, Operational, Clinical) and **nav sections** (e.g. VCP, Organization admin) instead — not persisted rows.

**Product families:** Feature Access is grouped by two **product families** (clinical tooling vs business tooling), aligned with `a:ClinicalSuite` / `a:BusinessSuite` (+ `a:IWMS`). The family is **derived** via `productFamilyForFeature()` from each feature's existing nav category (`clinical` → clinical; `operational` / `financial` / `admin` → business) rather than stored as a new per-feature field. See [org-multi-capacity-and-lifecycle.md](org-multi-capacity-and-lifecycle.md) §8 and §11.4.

---

## 2. Organizations and org types

Every user belongs to exactly one **home organization**. That org has a **type** (Platform, Network, Audiology Practice, ENT Practice, Support Service, Investor). Types drive relationship rules, cross-organization access, and **default** product access.

**Locations** are practice-owned physical locations with two UI lenses:

- **Practice shell:** Admin → Organization admin → Locations (`org-admin.locations.manage`, default grant: `practice_manager`). Includes links to provider hours and appointment types. **Suggest from appointments** opens the same wizard from Provider hours, from Locations (on the hours step), and from Appointment types (on the mapping step).
- **Portfolio shell:** Operational → Locations (`operational.facilities.manage`) — dashboard cards with spend/attention rollups and a single-scroll detail for facilities attributes, contracts, licenses, equipment, and documents.

Both lenses call `/api/locations`, which accepts either feature.

**Practices** (portfolio shell) lead the Operational nav alongside Locations. The Practices list is a mini-dashboard card grid; `/operational/practices/:slug` is a single-scroll facilities dashboard (not tabbed CRUD). Practice orgs and practice-group Networks keep a self **Practice profile** link; regular portfolio Networks no longer use a parent-org profile picker page. Attention/spend signals are computed client-side from existing list payloads.

Portfolio Operational nav is grouped with subheadings: Operational (Practices, Locations, Operating units, Location tags, and Triage worklists when the matching financial dashboard key is on and the session may see PHI), Agreements (Contracts, Licenses, Documents), Equipment, Staff (Staff, Licensure), Directory (Contacts, Vendors). Practice Operational nav uses the same groups, with **Practice** (self dashboard) instead of **Practices**. Triage worklists can appear without IWMS facilities — practice providers and PCCs get an Operational group that contains only that link. The page is gated by the financial dashboard keys, not by `operational.facilities.manage`. Likewise, **Staff** (`operational.staff.manage`) can appear independently of facilities and equipment.

---

## 3. People in an organization

### 3.1 Two flags on every user

- **Organization admin** — can perform admin tasks allowed by their **features** (for example **Manage users** when that feature is on). On regular Networks, IWMS features (**Facilities management**, **Equipment management**, and **Staff management**) are **not** granted automatically by role. The practice dashboard, the portfolio dashboard, VCP Calculator, and VCP Planner are not granted automatically by role on any hat. The org checklist sets which roles are **eligible**, and an access administrator grants each person an assignment.
- **Clinical provider** — meaningful for **practice** org types (Audiology Practice, ENT Practice) and **practice-group Networks** (`is_practice_group = true`); identifies clinical staff. The system rejects (`422`) turning this on for regular Networks, Support Services, Investors, and Platform.

On the **Platform** org, the same admin flag means **platform operator** (Quiver staff with administrative rights).

### 3.2 Practice and practice-group personas

Applies to Audiology Practice, ENT Practice, and Network organizations with `is_practice_group = true`:

| Persona                            | Organization admin | Clinical provider | Role keys                               |
| ---------------------------------- | ------------------ | ----------------- | --------------------------------------- |
| **Manager**                        | Yes                | No                | `practice_manager`                      |
| **Provider**                       | No                 | Yes               | `practice_provider`                     |
| **Patient Care Coordinator (PCC)** | No                 | No                | `practice_pcc`                          |
| **Manager who also provides**      | Yes                | Yes               | `practice_manager`, `practice_provider` |

Where defaults differ by manager vs provider, the effective user may have **multiple role keys**; feature resolution **unions** enabled features across those roles.

**Operating-unit grants** are a row filter on top of features, not a new feature key. A `p:Manager` (Organization admin) can be limited to selected operating units — they keep the same feature keys but IWMS / user admin / planner actuals only show those units. Empty grant hides business-family nav even when the keys are on. Clinical features stay practice-wide. See [IWMS §2a](iwms-operations-and-portfolio-scoping.md) and [Identity operations](identity-and-auth-operations.md) §9.2.1.

### 3.3 Regular Networks and other non-practice customer orgs

Applies to regular Networks (`is_practice_group = false`), Support Service, and Investor organizations:

| Persona          | Organization admin | Role key    |
| ---------------- | ------------------ | ----------- |
| **Org admin**    | Yes                | `org_admin` |
| **Regular user** | No                 | `org_user`  |

Clinical provider stays off.

### 3.4 Platform org

- **Platform operator** — Platform org type **and** Organization admin **and** not **impersonating** another user. Sees the **Operator** shell with platform admin navigation plus features granted to `platform_admin` on the Platform org. Capability comes from those real grants — operators are not a universal bypass. Staff-only routes (orgs, auth domains, impersonation) still use the operator identity check.
- **Platform user** — Platform org member **without** the admin flag, not impersonating. Same **Operator** shell; sidebar shows standalone tools only when enabled for `platform_user`. **Admin** routes and APIs remain gated by `homeIsAdmin`.

---

## 4. Features (catalog)

Capabilities are **feature keys** only (examples):

| Area               | Examples (human label)                                                                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| VCP                | VCP Calculator, VCP Planner                                                                                                                                                                |
| Organization admin | Manage users, Manage locations                                                                                                                                                             |
| Marketing          | Support lists (`marketing.support_lists`, default off; no platform_admin auto-grant)                                                                                                       |
| Guest workflows    | Guest workflows (`guest-workflow-access`); covers intake forms, consent records, and signatures. Consent document authoring/publishing uses org admin (`requireAdmin`) or operator access. |

Exact keys live in `@quiver/types` (`FEATURE_KEYS`, `FEATURE_SETS`). **Operator tools** (cross-tenant admin APIs) are **not** feature-flagged; they are gated as **platform operator** in the API.

Some features are marked **`platformStandalone`** in the catalog (`vcp.calculator`, `bullseye.simulator`). They resolve for non-impersonating platform home users via the same Feature Access matrix and are the only **catalog** features that appear in the operator-shell nav (for example **Bullseye Simulator**). **VCP Plans** is not a third standalone feature — it is a companion link next to Calculator when calculator (or planner) is visible. **Metric definitions** is a companion link in Financial, shown when any VCP or financial dashboard feature is visible. Opening a site from Plan Details (`/vcp/plans/:slug/units/:unitSlug`, and the same path under `/admin/orgs/:slug`) uses that plans grant, calculator or planner. The blank calculator at `/vcp` stays `vcp.calculator` only. Org-scoped clinical tools (**Bullseye Viewer**, **Clinical Data Review**) stay on the `/admin/orgs/:slug` nav. **NOAH ES** is an operator practice page next to EHR connection, not a catalog feature. See [NOAH ES connection — operations](noah-es-connection-operations.md).

---

## 5. Templates and per-org grants

### 5.1 Type template

**Global template** (`feature_default`): for each **organization type** and **role**, which features are **on**. Absence means off. Template edits never cascade to existing orgs. Applying a template to selected orgs is an explicit operator action with a per-org preview of every key it will turn off.

Network (`org_type = 1`) holds two distinct role groups in `feature_default` and in the **Feature Access → Defaults** editor: **Network** (`org_admin`, `org_user`) for regular Networks and **Practice group** (`practice_manager`, `practice_provider`, `practice_pcc`) for practice-group Networks (`is_practice_group = true`).

| Practice-group role | Initial template defaults                                                                                                                                                                                |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `practice_manager`  | Matches Network `org_admin` defaults (portfolio dashboards, VCP, clinical review, user admin, and IWMS `operational.facilities.manage`, `operational.equipment.manage`, and `operational.staff.manage`). |
| `practice_provider` | Matches Network `org_user` defaults **except** IWMS (`operational.facilities.manage`, `operational.equipment.manage`, `operational.staff.manage`) is off by default.                                     |
| `practice_pcc`      | Matches Network `org_user` defaults **except** IWMS (`operational.facilities.manage`, `operational.equipment.manage`, `operational.staff.manage`) is off by default.                                     |

`operational.staff.manage` follows the Manager-only IWMS default on practices and practice groups, is eligible for `org_admin` only on regular Networks (with per-person practice assignment), and is off by default for Support Service and Investor organizations unless explicitly enabled via overrides.

### 5.2 Per-organization grants

**Grants** (`org_feature_grant`): one explicit true/false row per **org × role × feature**. There is no `*` / All Roles column and no inherit. Creating an org materializes the full checklist from the template (filtered by the wizard family preset when used). Practice groups materialize only `practice_manager`, `practice_provider`, and `practice_pcc` rows, and `PUT /api/orgs/:slug/feature-access/overrides` rejects foreign role keys (such as `org_admin` or `org_user` on a practice group) with HTTP `400`.

On **regular Networks** (`is_practice_group = false`), IWMS keys (`operational.facilities.manage`, `operational.equipment.manage`, and `operational.staff.manage`) treat `org_feature_grant` as the **role eligibility ceiling**. A member whose role is enabled still needs an active **per-person feature assignment** (`user_feature_assignment`) for the entire network or a selected list of practices. Those three keys stay role-only on every other hat.

`financial.dashboard.practice`, `financial.dashboard.portfolio`, `vcp.calculator`, and `vcp.planner` use the same per-person row on every hat: regular Network, practice, practice group, Support Service, Investor, and Platform. The role ceiling is unchanged. A Network or practice group can still limit a financial or VCP assignment to selected practices. A practice, Support Service, Investor, or Platform assignment covers the whole organization. The practice dashboard key still does not apply to a non-practice home, and the portfolio dashboard key still does not apply to a practice or Platform home.

### 5.3 How a request is decided

`GET /api/me/feature-access` and every route guard call the same function. It returns `features` (granted keys) plus `decisions` (`granted`, `visible`, optional `reason`).

For a signed-in **member**, capability is the acting user’s **own org** checklist, plus an active `user_feature_assignment` when the feature requires one (IWMS on a regular Network, and the four financial and VCP keys on every hat). Any matching role with `enabled = true` passes the role gate. Cross-org **tenancy** (may I set `X-Org-Context` to B), **row scope**, and **PHI** remain B’s business. “B does not have this key” is not a visitor deny — except on a Network or practice group with a practice-scoped assignment, where switching `X-Org-Context` to a practice outside the assignment returns `practice-not-assigned`.

**Guests** are outside this model. A guest resolves against the **invited org** with the **guest role**, never through “acting user’s own org.”

Org-type inputs (the practice vs portfolio dashboard split) read the **home org**, never the `X-Org-Context` target. A Network user acting in a member practice keeps the portfolio dashboard and does not acquire the practice one.

Not every reason is enforcing:

- **Enforcing** (`granted = false`): `not-granted`, `not-assigned`, `practice-not-assigned`, `phi-restricted`, `org-type-not-applicable`. Route guards 403 on these.
- **Advisory** (`visible = false`, `granted = true`): `scope-none`, `no-operational-scope`. Nav hides the item so a user with no locations or units can still create the first one.

Networks may hold clinical grants (`cdr.clinical-review.read`, `bullseye.viewer`). `bullseye.simulator` stays platform-only. Support Service clinical still requires a HIPAA BA on every outgoing Support Service edge. There is **no parent “app”** gate. Regular Networks get Clinical nav when those grants are on, but CDR/Bullseye lists stay empty until the user selects a **practice** on the clinical practice gate (patients live on practices; the Network hat is not a clinic). Grants stay on the Network.

### 5.4 Platform operators and impersonation

Operators hold real Platform-org grants. `/api/me/feature-access` is honest — no truncated standalone-only list, no operator feature bypass. Staff tooling (orgs, auth domains, relationships, impersonation) stays on `requireOperator`.

**Impersonate user** sets the effective user to a target customer; feature access then resolves that user’s org checklist. Impersonation and the operator cross-org grant can elevate PHI; the session payload includes `phiElevated` when that happens. Auditing records **who** acted and **on behalf of whom**.

### 5.5 Audit

Changes to the template and per-org grants emit audit rows with structured **feature** diffs. Resetting an org to the template logs the prior grant count and mode.

### 5.6 Seeing access, feature holders, and access history

Authorized user administrators (`org-admin.users.manage`) and platform operators can inspect who has access to what across three read surfaces, each scoped strictly to organizations the caller administers (plus operating-unit scope for unit-scoped customer admins) and each recording a metadata-only read audit row (`USER_ACCESS_READ`, `ORG_FEATURE_HOLDERS_READ`, `USER_ACCESS_HISTORY_READ`):

- **A person’s effective access** (`GET /api/users/:slug/access`, shown on **User detail → Access**): Lists every active membership hat visible to the caller together with the live effective state for every catalog feature, computed through the same resolver that guards routes. Denied entries show a plain-language reason (`Not granted to role`, `Role not eligible`, `Not assigned`, `Practice not assigned`, or `PHI restricted`); regular-Network assigned features also show whether access covers the entire network or specific practices.
- **Who holds a feature** (`GET /api/orgs/:slug/feature-holders`, shown in the **Users** list **Has feature** / **Practice** filters and the **Holders** column on **Feature Access → Org overrides**): Returns current holders for an organization and optional `featureKey` / `practiceSlug` filters. In **Feature Access → Org overrides**, each feature row links its holder count directly to the filtered **Users** list (showing `…` while loading and `—` with a retry notice if counts fail to load, never `0`).
- **Access history** (`GET /api/users/:slug/access-history`, shown on **User detail → Access**): Paginated timeline of membership additions, updates, and removals, role-flag and non-clinical scope edits (`USER_UPDATED` when role or non-clinical scope changed — profile name, email, and work-location edits are excluded), per-person feature assignments/edits/revocations, and org-level feature override changes (`FEATURE_OVERRIDE_UPDATED`) for the user’s visible organizations. Each entry labels the change channel (`web`, `assistant`, or `system`) and never exposes slugs for organizations outside the caller’s administered boundary.

---

## 6. Shells (web)

| Shell         | When                                                                                           |
| ------------- | ---------------------------------------------------------------------------------------------- |
| **Operator**  | Home org is Platform, **not** impersonating (admin and non-admin).                             |
| **Practice**  | Effective org type is Audiology Practice or ENT Practice.                                      |
| **Portfolio** | Other customer org types (network — including practice-group CEs — support service, investor). |

The Operator sidebar uses **night-500** so platform chrome is distinct from the Nightfall Practice and Portfolio sidebars. While an operator is inside a specific organization (`/admin/orgs/:slug`), that org’s nav block uses **night-100** in the same gray family.

Platform orgs have no locations or hours. Operator Admin therefore shows a flat **Platform Users** link (not the practice **Organization admin** collapsible, and not Locations). Operator Clinical is **Bullseye Simulator** and **Questionnaires** only. Operator Financial is flat **VCP Calculator**, **VCP Plans**, and **Metric definitions**. Standalone Plans (`/vcp/plans`) are the Platform-hat sandbox: empty calculator plans, no clinic actuals. **From clinic actuals** appears only when the effective org has practices in operational scope and `vcp.planner` is granted. Practice org-detail still has **VCP Plans** at `/admin/orgs/:slug/vcp/plans` and loads that org’s plans; the standalone VCP Plans item is omitted only when that org-detail item is already present. Network and Support Service org-detail do not emit VCP Plans, so standalone VCP Plans stays their door.

Within the **Operator** shell, **navigation items** depend on `homeIsAdmin` and resolved **features**; route and API guards are unchanged.

**Sidebar headings** use two levels in `@quiver/types`:

1. **Nav categories** (`NAV_CATEGORIES`) — **Admin**, **Financial**, **Operational**, **Clinical**. Empty categories (e.g. Operational today) are omitted. The Operator shell relabels Admin to **Administration** and orders groups **Administration**, **Clinical**, **Financial**.
2. **Nav sections** (`NAV_SECTIONS`) — product/task labels under a category (e.g. VCP and Dashboard under Financial; Bullseye and Clinical data under Clinical; Organizations, Identity, Access, and Organization admin under Admin). Bullseye includes its fitting-quality chart and Arrow Speech Index panels under `bullseye.viewer` / `bullseye.simulator`: [clinical overview](./bullseye-clinical.md), [engineering spec](./bullseye-engineering.md), [ASI engineering](./arrow-speech-index-engineering.md).

They are **not** shell or org-type names (no “Platform admin”, “Practice”, or “Tools” in the sidebar). Each feature has an explicit `navSection`; that can match its Feature Access **set** (e.g. VCP) or differ (e.g. `cdr.clinical-review.read` under **Clinical data**). **Feature sets** remain for the Feature Access admin matrix only.

Shells (`operator` / `practice` / `portfolio`) choose labels, grouping, and order. They do **not** veto reachability. Nav reads `decisions[key].visible`. Empty nav lands on `/no-access`, never a PHI tool.

Route guards enforce **`granted`** only. If the UI shows a door, the API opens it.

---

## 7. Common scenarios

**A practice manager cannot see Users.**  
Confirm Organization admin, then **Manage users** on that org’s grant checklist (or apply the type template if the org should match the current defaults).

**A platform operator needs to debug a customer issue.**  
Use **Impersonate user**, pick the org and user, then work in the **Practice** or **Portfolio** shell with that user’s feature access. Cross-org administration without impersonation uses the operator’s own Platform grants plus `X-Org-Context`.

**A support-service partner wants an extra capability.**  
Turn the key on in that org’s grant grid (or apply the template if every org of that type should get it). Clinical access also requires a HIPAA BA on every outgoing Support Service edge (and at least one client).

**A network admin cannot see Clinical after opening a practice.**  
Capability comes from the **Network** org’s checklist, not the practice’s. Grant `cdr.clinical-review.read` and/or `bullseye.viewer` on the Network (or apply the Network template). The simulator stays platform-only. If the grant is on but PHI is restricted, the decision reason is `phi-restricted`. With the grant on, Clinical Review / Bullseye still require selecting a reachable practice (portfolio practice gate / `X-Org-Context`); empty copy is “Select a practice…”, not “run EHR sync.”

---

## 8. Where to go for more

- **[Identity & Authentication — Operations](identity-and-auth-operations.md)** — cross-org header, impersonation workflow, audit queries.
- **[Identity & Authentication — Architecture](identity-and-auth-architecture.md)** — middleware order, `Principal` fields, API routes.
