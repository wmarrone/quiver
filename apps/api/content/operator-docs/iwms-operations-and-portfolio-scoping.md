# IWMS operations & portfolio scoping

> Last reviewed against code: 2026-12-10
>
> Audience: product, customer-success, and engineers working on facilities, equipment, contracts, and licenses.
>
> Related: [Identity & Authentication — Operations](identity-and-auth-operations.md), [Identity & Authentication — Architecture](identity-and-auth-architecture.md), [Operational documents storage](operational-documents-storage.md), [Organization multi-capacity, collections, and lifecycle](org-multi-capacity-and-lifecycle.md), [Clinical Data Repository — Architectural Reference](clinical-data-repository-architecture.md) (money convention), [VCP Planner — data sources and location attribution](vcp-planner-data-and-attribution.md), [IWMS bulk import skill docs](skills/iwms-bulk-import/).

This document describes Quiver's **IWMS** (integrated workplace / facilities management) data layer: what it stores, how records relate to **practices** vs **networks**, and how portfolio and Support Service users author and view operational data.

---

## 1. What the IWMS layer stores

IWMS is the **operations** half of acquisition → integration → operations. It does not store patient PHI (staff credential tables `staff_profile` and `staff_license` are conservatively classified `phi` in the database sanitizer map so provider identifiers are scrubbed in non-production copies). Feature keys:

| Feature key                     | Surfaces                                                                                                                                      |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `operational.facilities.manage` | Portfolio Practices + Locations (list/detail), contracts, licenses, documents, external credentials, contacts, vendors, practice self-profile |
| `operational.equipment.manage`  | Audiology / business equipment (and equipment-hosted external credentials)                                                                    |
| `operational.staff.manage`      | Staff directory, provider NPI numbers, provider state licenses & renewals queue, and per-org license copy uploads                             |
| `org-admin.locations.manage`    | Practice-shell Admin → Locations (scheduling / provider hours); also authorizes `/api/locations`                                              |

`/api/locations` accepts **either** `org-admin.locations.manage` or `operational.facilities.manage` so practice admins and portfolio IWMS users share the same practice-owned Location rows.

Portfolio Operational nav leads with **Practices** and **Locations**, then Agreements / Equipment / Staff / Directory subheadings. Practice Operational nav uses the same groups, with **Practice** (self dashboard) instead of **Practices**. **Staff** (`operational.staff.manage`) renders **Staff** (`/operational/staff`) and **Licensure** (`/operational/licensure`), and stays visible even when an organization has zero managed practices (for example a Support Service organization managing its own providers).

| Entity                    | Ownership                                         | Notes                                                                                                                                                 |
| ------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Location**              | Practice org only                                 | Physical facility in IWMS UI; network create requires `ownerPracticeSlug`. See §1a.                                                                   |
| **Operating unit**        | Practice (leaf) or practice-group Network (group) | Exclusive partition of locations — two altitudes, see §2a                                                                                             |
| **Location tag**          | Practice org only                                 | Overlapping labels on locations; filter-only, never a reconciling rollup (see §2a)                                                                    |
| **OrgOperationalProfile** | One per org                                       | Self profile for practices and practice-group Networks; portfolio uses `ownerPracticeSlug`                                                            |
| **Contact / Vendor**      | Org-owned master data                             | Practice-group read-elevation: members can read Network-owned rows                                                                                    |
| **Equipment**             | Practice or network                               | Optional allocation to one or more locations (`equipment_location`)                                                                                   |
| **VendorContract**        | Practice or network                               | Scope: location / practice / **network**                                                                                                              |
| **OpsLicense**            | Practice or network                               | Business operating permits and registrations; same scope pattern as contracts                                                                         |
| **StaffProfile**          | Person-anchored (`user_id`; sanitize class `phi`) | Optional 10-digit CMS-Luhn-validated NPI number; shared across practices where the provider holds an active membership                                |
| **StaffLicense**          | Person-anchored (`user_id`; sanitize class `phi`) | Provider state license (audiologist, hearing aid dispenser, other) with expiration/renewal tracking; one active row per `(user, state, license_type)` |
| **Document**              | Polymorphic host                                  | S3-backed attachments (including per-org `staff` license copies); see [operational-documents-storage.md](operational-documents-storage.md)            |
| **ExternalCredential**    | Polymorphic host                                  | Portal username/password; password in KMS-encrypted column; see [external-credentials.md](external-credentials.md)                                    |

The contracts list (**Agreements → Contracts**, and the contracts section on a practice, location, or operating-unit dashboard) opens a read-only sheet when you click a row or press Enter on it. Docs, Credentials, Edit, and Deactivate stay on the row and do not open that sheet. Edit in the sheet opens the existing contract form and is unavailable when the contract is deactivated. Description, End date, Renewal date, and Auto-renew are columns so rows of the same type can be told apart. Description is plain text, shortened in the cell. End date and Renewal date sort with a blank date last in either direction. Auto-renew shows Yes or is blank, and the list can be limited to auto-renewing contracts. The list also shows a **Contract type** filter beside Operating unit and Location tag, a **Doc** column, and a **Documents** filter. Contract type uses the fixed catalog and stays visible when a practice has used only some types. Operating unit and Location tag are omitted after their lists load empty. Location tag is an overlapping filter: a location can carry more than one. **Doc** is the number of stored files on that contract: status stored, not removed, host type vendor contract, and the file’s organization equal to the contract’s organization. A pending upload appears as a Pending marker and is not part of the number. **Has document** keeps contracts with a stored count above zero. **No document** keeps contracts whose stored count is zero, including one whose only file is still pending.

The licenses list shows Type, Issuing authority, Number, and Expiration, then owner, scope, status, and active. It sorts by expiration soonest first. A license with no expiration stays at the bottom when that column is sorted in either direction.

The audiology equipment list (**Equipment → Audiology**, standalone page only — not the business equipment list or embedded practice, location, and operating-unit equipment tables) includes a sortable **Calibration due** column immediately after **Type**. Dates are displayed and compared by UTC calendar day: active rows due within 30 days (including today) show a warning icon with descriptive text and a tooltip, overdue active rows show a danger icon, rows due more than 30 days out or deactivated rows (when **Load deactivated** is on) show the date with no icon, and rows with no calibration due date show an em dash (`—`) and sort last in either direction. This matches the KPI calibration overdue and due-within-30 counts; the dashboard **Needs attention** panel's separate 0–14-day critical threshold is unchanged.

A contract or license carries the name of its vendor and contact, so it shows names wherever it appears, including when a practice's records roll up to a Network. The contracts list, the contract sheet, the contract and license edit forms, and the contract choices in the document and credential dialogs read those names from the record. They do not depend on the vendor or contact being in your own Contacts and Vendors lists. A contact shows as its display name, followed by its title when it has one. A vendor or contact that has been deactivated shows **(deactivated)** after its name. If a name cannot be found, the screen shows **Unknown vendor** or **Unknown contact**, never an internal identifier. The practice profile's owner and primary contact follow the same rule. Only the name and title travel with the record. Email, phone, notes, and vendor address stay on the contact or vendor itself. The Contacts and Vendors lists themselves do not roll up: a Network still sees only its own rows there (plus practice-group elevation, §3), not its practices' rows.

A contract's vendor and contact, and a license's contact, come from the record's owner. For a practice-owned record, that is the practice's own vendors and contacts, plus its practice-group Network's when it belongs to one (§3). For a network-owned record, it is the Network's own. The vendor and contact choices on the contract and license forms show that owner's active list, not your own Contacts and Vendors lists. A Network editing a practice's contract therefore sees the practice's vendors. A Support Service editing a covered practice's record also sees the practice's vendors, never its own. A Network that is not a practice group cannot put its own vendor or contact on a practice's record. **Add new vendor** and **Add new contact** appear only when the new row would land in the owner's list, which means you are working in that practice or in its practice group. Otherwise the form says the vendor or contact is added at the practice, and names the practice to switch to.

Saving a record that keeps its current vendor and contact always works, even when one of them has since been deactivated. Choosing a different vendor or contact needs an active one from the owner's list. Moving a record to another practice needs a vendor and contact that the new practice can use, so the form marks them **Choose a vendor for this practice** or **Choose a contact for this practice** until you pick one. A vendor or contact that does not exist, belongs to another organization, or is deactivated is refused with the same **Vendor not found** or **Contact not found** message, so the message does not reveal which case applied. When the owner's list cannot load, the form says so, keeps the current name, and can still save the record unchanged.

The practice profile's owner and primary contact choices come from the profile being edited. They follow the same access rule as saving the profile, so someone who cannot save a profile is not shown its contact list either.

A change of vendor or contact on a contract or license is recorded on the update audit as the previous and new identifiers. Names are not copied into the audit.

Contract, insurance, and license types are catalogs. The database stores a numeric code. The API and the screens use the catalog key. Adding a type does not migrate stored rows. A code that is not in the catalog does not fail the contract or license list or the single-record read. That row's type is shown as `Unknown (code N)`, where N is the stored code. An update that changes contract type, insurance type, or license type records the previous and new keys on the update audit. Those keys are vocabulary, not clinical data.

### 1a. Location vs EHR clinic

A **Location** is a physical site — a building or suite — used for facilities, leases, licenses, and equipment. Admin → Locations & scheduling can still mark a row `type = virtual` for service areas; IWMS copy treats Locations as physical. EHR clinics are not a second location table. Harvest maps vendor clinic records onto Locations through `location_ehr_link`.

- **Location 1 ← N EHR clinics** still holds. One physical Location can absorb several vendor clinic ids (duplicates, a rename, a second EHR).
- **One EHR clinic → many Locations** is also allowed (the same Suno clinic at different buildings on different days) via extra links. Exactly one of those links is the **CDR primary**. Extra links are **IWMS-only**.
- Harvest creates a Location the first time it sees a new clinic id and does **not** match by name. Re-harvest updates every matching link’s snapshot (`ehr_name`, timestamps, `source_capture_id`) and does not create another Location. Weekly hours stay on Admin → Locations & scheduling and are not overwritten by harvest. **Suggest from appointments** on Provider hours can seed weekly hours, door hours, opened-on, and full-time vs part-time from the visit envelope; harvest still does not overwrite those fields.
- Soft-deactivating a link (`location_ehr_link.deactivated_at`) retires that vendor clinic mapping. It does not deactivate the Location. A first insert of a clinic that is already inactive in the EHR creates the Location already deactivated, so a long-closed clinic does not appear as a live IWMS site.
- **Visits, billing, and preferred-clinic lookup follow the primary.** Attach does **not** split visit history by weekday. Setting a new primary does **not** rewrite historical `cdr_visit.location_id`.

Attach, set-primary, and merge are **platform operator** actions on `/admin/orgs/:slug/locations`. Operational Locations authors create extra buildings, then **ask a platform operator** to attach the clinic id. Practice-admin Locations and Operational Locations do not expose those controls. Holding `org-admin.locations.manage` or `operational.facilities.manage` is not enough to attach or merge.

The Operational Locations page documents this for operators (help next to the heading). The Operational Operating units page uses the same CircleHelp pattern for leaf vs group units. Practice and operating-unit dashboards use a **Locations** section (not Sites).

---

## 2. Ownership vs coverage

Two concepts that used to be conflated:

- **Owner (`org_id`)** — which org “owns” the row (balance sheet / legal subject). May be a **practice** or a **Network**.
- **Coverage** — which practices or locations the record applies to.

```mermaid
flowchart TB
  net["Network owner for network scope"]
  pA["Practice A owner for practice or location scope"]
  pB["Practice B"]
  locA1["Location A1"]
  ncontract["network-scoped VendorContract"]
  pcontract["practice-scoped VendorContract"]

  net -->|portfolio| pA
  net -->|portfolio| pB
  pA --> locA1
  ncontract -.->|"applies-to-practices empty = all"| pA
  ncontract -.-> pB
  pcontract -.->|"applies-to-locations empty = all"| locA1
```

### Scope tiers (`OPS_SCOPES`)

| Scope key  | Owner                           | Coverage                                                                                         |
| ---------- | ------------------------------- | ------------------------------------------------------------------------------------------------ |
| `location` | Practice that owns the location | Single `location_id`                                                                             |
| `practice` | A practice                      | Optional applies-to-locations (empty = all of that practice’s locations)                         |
| `network`  | A Network                       | Optional applies-to-practices (empty = all portfolio practices). No per-location targeting in v1 |

Equipment has no scope enum: it is org-scoped. Network-owned equipment may allocate to locations belonging to portfolio practices (validated against the reachable set).

### 2a. Within-practice grouping (operating units & tags)

Portfolio and holding edges group **above** the practice. When one EHR practice org covers multiple operating brands or regions, grouping must also live **below** it. The New organization wizard steers those in-practice slices here — do not create extra Networks for region or brand. IWMS uses two primitives:

| Primitive          | Membership                                                                                  | Rollup                                                                                                                                                                                                                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Operating unit** | Exclusive at each altitude — a location (or leaf unit) belongs to at most one unit          | Reconciling: leaf unit = sum of its locations; practice = unit totals + locations with no unit + Unattributed (activity with no location only); group unit = union of member leaf locations (plus optional unassigned sites). See [VCP Planner attribution](vcp-planner-data-and-attribution.md) |
| **Location tag**   | Overlapping — many-to-many (region, market, pilot, etc. are naming conventions, not schema) | **Filter-only** — never presented as parts that sum to a practice total                                                                                                                                                                                                                          |

Lists for locations, contracts, licenses, and equipment accept operating-unit and tag filters so operators can slice a practice without inventing extra orgs. Practice and operating-unit dashboards sit alongside the existing Practices / Locations Operational nav.

**Same table, two altitudes.** Leaf and group units are both `operating_unit` rows. Kind is **derived** from the owning org — it is not a column on the unit. A practice org owns a **leaf** unit. A practice-group Network (`is_practice_group`) owns a **group** unit. Regular (non-group) Networks cannot own operating units. This is not a recursive tree: a group unit cannot contain another group unit.

A practice-group Network wraps member practices (one per EHR). Riverton-across-EHRs is a group unit on that Network plus a leaf unit on each member practice — not a shadow Network:

```mermaid
flowchart TB
  pgNet[Practice group Network]
  groupOu[Group unit Riverton]
  leafA[Leaf Riverton on Suno practice]
  leafB[Leaf Riverton on CounselEAR practice]
  locA1[Location A]
  locA2[Location B]
  locB1[Location C]
  pgNet --> groupOu
  groupOu --> leafA
  groupOu --> leafB
  leafA --> locA1
  leafA --> locA2
  leafB --> locB1
```

|                          | Leaf unit                                                                                                             | Group unit                                                                                             |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| **Who owns it**          | An Audiology or ENT practice                                                                                          | The practice-group Network only                                                                        |
| **How locations attach** | `location.operating_unit_id` (exclusive)                                                                              | Join tables: member leaf units first; unassigned locations only as an exception                        |
| **What it rolls up to**  | Sum of its locations; practice = unit totals + locations with no unit + Unattributed (activity with no location only) | Union of member leaf locations (plus optional unassigned sites). A **cross-cut**, not a practice total |
| **Who creates it**       | Working as that practice, or as a Network choosing that practice as Owner                                             | Working as the practice-group Network (owner **This practice group**, omit `ownerPracticeSlug`)        |

- **Leaf units** group the locations assigned to them inside one EHR practice. Practice total = those unit totals + locations with no unit + Unattributed, and Unattributed is only activity with no location.
- **Group units** compose **leaf-first** from member practices’ leaf units (Riverton on Suno plus Riverton on CounselEAR). Direct location members are only for sites with no leaf unit. A leaf unit or a direct location belongs to at most one group unit.

Location forms and paste import still assign only leaf units of the location’s practice. Clearing `is_practice_group` is blocked while any group units exist on that Network. Turning `is_practice_group` **on** later upgrades that Network’s memberships still at `none` to entire-group so users are not locked out of IWMS.

**Group-unit membership cascade.** Member rows stay valid only while the leaf’s (or location’s) owning org is still in the practice-group’s ops scope (portfolio and holding, with no hop cap). Removing a Portfolio or Holding edge, or deactivating a member practice, **prunes** memberships that would otherwise keep non-clinical access to the departed practice. Deactivating a location also deletes its direct group-unit membership so another group can claim it and reactivation does not silently rejoin the old group. Pruning is **lossy**: reactivating the practice, location, or relationship does not restore the join rows — re-add members after the graph is valid again. Deactivating the practice-group Network itself does **not** wipe its own composition (so a later reactivate still has the units).

**Operating units are optional.** CDR harvest can create Location rows from EHR clinics automatically. Harvest-created locations arrive with no operating unit. That is a normal state for a practice with one location or many. Quiver does not default a unit. **Deactivating a leaf unit** clears `location.operating_unit_id` for its members, drops that leaf from any group-unit membership, unbinds VCP plan units that targeted it, and nulls the unit's `code`. **Deactivating a group unit** soft-deletes it, clears grants and plan binds, and deletes join rows. It does **not** clear `location.operating_unit_id` on member sites. Deactivating a location tag removes its assignments.

**Tags are not a VCP plan-unit binding target.** Plan units may bind to a practice, a location, or an operating unit — never a tag. Plan targets are additive across units; overlapping tags would silently double-count a shared location. Authors who want a tag-shaped plan create one location-bound unit per member under a plan group (hand-maintained membership). Full rationale: [VCP Planner attribution](vcp-planner-data-and-attribution.md).

**Access subdivision (operating-unit grants vs regular Network per-person assignments).** Non-clinical surfaces (IWMS, user admin, VCP planner actuals, reporting hours, financial nav) are row-filtered by an explicit grant on each **practice or practice-group** membership (`user_org_membership.nonclinical_scope` plus `user_operating_unit_grant`). Empty grant (`none`) denies business access (fail-closed). **Entire practice** / **Entire practice group** covers current and future units, including unassigned locations. **Selected units** on a practice hat lists that practice’s leaf units; on a practice-group hat it lists that Network’s **group** units only (expanded to member locations). Unassigned locations are excluded from a units grant. Tags stay filter-only and are not an access grant. On **regular Networks** (`is_practice_group = false`), IWMS features (`operational.facilities.manage` and `operational.equipment.manage`) require an active per-person `user_feature_assignment` within the role eligibility ceiling, scoped either to the entire network (`all_practices = true`, required for `networkWide` contracts/licenses/equipment) or to specific practices (lists filter to assigned practices; single-record reads/writes on uncovered practices return `404`; downward `X-Org-Context` into an uncovered practice returns `403 practice-not-assigned`). VCP Planner bind targets use dedicated `GET /api/vcp/planner/bind-targets` (`requireFeature('vcp.planner')`) rather than `/api/locations`. Support Service users and platform operators stay unrestricted by operating-unit grants. A unit-scoped practice-group grant is **preserved** under downward `X-Org-Context` (intersected with the target practice’s locations) — operators not impersonating stay unrestricted. Clinical surfaces (CDR, Bullseye, charts, guest workflows) stay practice-wide — fragmenting a chart is clinically worse than not scoping it. Accepted residual: a unit manager with `cdr.clinical-review.read` can reconstruct another unit’s activity record-by-record inside one covered entity. See [Identity operations](identity-and-auth-operations.md) for how to grant unit vs practice-wide access, per-person Network assignments, and the go-live checklist.

---

## 3. How a practice experiences IWMS

When the active org is an Audiology or ENT practice:

- Lists show only that practice’s rows (plus any network-owned master data visible via practice-group elevation for contacts/vendors).
- Scope options are **Location** and **Practice**.
- The owner picker is hidden when there is only one practice and network-wide is not available.
- Locations belong to the practice; creating a location uses the effective practice org when `ownerPracticeSlug` is omitted.
- Practice profile edits the effective org’s `OrgOperationalProfile` (no owner picker).

Behavior matches the original single-org model: `resolveOpsScope` returns `scopeOrgIds = [self]` and `operationalScopeOrgCount = 1`. `GET /api/ops-scope/practices` surfaces the practice itself (`isSelf: true`) so the same drill-in dashboard works for practice users.

### Practice Operational nav

The practice shell uses the same Operational grouping as portfolio (Agreements / Equipment / Directory), with practice-specific anchors:

- **Operational → Practice** (`/operational/practices/:selfSlug`) — the practice’s own facilities dashboard (metric strip, needs-attention, Locations / Contracts / Licenses / Equipment / Documents, collapsed Practice profile). No Practices list; the breadcrumb back to `/operational/practices` is omitted when `isSelf`.
- **Operational → Locations** (`/operational/locations`) — facilities card grid for the practice’s locations (same page as portfolio; owner links hidden when scope is a single practice).
- **Admin → Locations & scheduling** (`/locations`) — remains the scheduling / provider-hours / appointment-types lens; not replaced by the facilities Locations entry.

There is no standalone **Practice profile** nav link for practice users; profile editing lives on the practice dashboard.

---

## 4. How a network / portfolio experiences IWMS

When the active org is a **Network** with portfolio (and/or holding) practices underneath:

### Aggregated lists

Contracts, licenses, equipment, and locations list across the effective org **and** reachable practices (`WHERE org_id IN scopeOrgIds`). Each row carries `ownerOrgSlug` / `ownerName` so the UI can show an **Owner** / **Practice** column (practice name, or `Network-wide` for network-scoped rows).

Contracts, licenses, and equipment tables include an **Owner** filter derived strictly from the currently loaded rows with no extra API call. It offers **All owners**, **Network-wide** first when network-scoped rows are present, and then distinct practices sorted A–Z (disambiguating exact name collisions by appending the practice slug in parentheses). The filter is hidden on practice, location, and operating-unit pages and whenever zero or one distinct owner is loaded. Changing it combines with all other filters across the full loaded dataset and resets pagination to page 1. Operational Locations keeps its existing **Practice** filter.

Host-scoped document lists (`GET /api/documents?hostType=...&hostSlug=...`) for non-staff hosts (`vendor_contract`, `ops_license`, `equipment`, `location`, and `org`) resolve the host through the caller's readable IWMS scope and filter document rows by the resolved host's owning organization (`host.orgId`). Parents (Networks, practice groups, and Support Service partners) therefore see stored and pending documents on covered child records from their own session without sending `X-Org-Context`, matching the document counts shown in the list and the assistant MCP `list_iwms_records` tool. Uncovered, deactivated-edge, stakeholder-only, unassigned, deactivated-host, and out-of-unit requests return `404`. Empty host document panels display `No documents yet.` alongside the upload drop area. The `staff` host branch keeps its separate multi-org staff scope and blocks assistant tokens with `403` before host lookup.

### Portfolio Practices and Locations (Operational)

The portfolio shell exposes facilities-manager dashboards (client-derived signals from the unpaginated list endpoints — no extra APIs):

- **Operational → Practices** (`/operational/practices`) — portfolio KPI strip (practices, annual run-rate, equipment value, needs-attention) plus a card grid; each card summarizes locations, spend, asset value, and attention items. Drill-in at `/operational/practices/:slug` is a single-scroll dashboard (metric strip, needs-attention panel, and collapsible-header sections for Locations / Contracts / Licenses / Equipment / Documents / Practice profile — the header toggles the section; the body is the management table or form).
- **Operational → Locations** (`/operational/locations`) — same strip + card grid for locations; drill-in at `/operational/locations/:slug` mirrors the practice dashboard with a Facilities card and location-scoped collapsible-header sections. Operating-unit detail (`/operational/operating-units/:slug`) uses the same pattern; its Locations / Members section stays always expanded. The list view includes a **Zip** column. **Download CSV** on this page (and on the practice Locations section) exports the loaded listing: address including postal code, plus the location’s phone, extension, phone type, email, fax, and website. Table search is not applied to the file.

Attention signals include license/contract expiry, cancellation notice windows (`endDate − cancellationNoticeDays`), calibration/warranty readiness, coverage gaps (leased location without rent, missing insurance, no licenses). The contracts list has a sortable Auto-renew column that shows Yes or is blank and can be limited to those contracts, and a facilities attention notice can be the auto-renew cancellation deadline. Neither surface provider hours or appointment-type mapping (those remain practice-admin under **Admin → Locations & scheduling**). Location create/edit uses `OwnerPracticePicker` + `ownerPracticeSlug` and omits weekly hours, opened-on, and time zone; operating-unit and tag assignment live on the location form. Org-hosted practice documents list via `GET /api/documents?ownerPracticeSlug=`.

### Per-record practice picker

On create/edit, a leading **Owner** control offers:

- Each portfolio practice (and, when applicable, “Network-wide” for contracts/licenses/equipment).
- Choosing a practice authors a **practice-owned** location/practice-scoped row (`org_id` = that practice), as if staff were acting inside that practice.
- Choosing **Network-wide** authors a **network-scoped** row (`scope = network`, `org_id` = the Network) with optional applies-to-practices.
- **Locations** never use Network-wide ownership; create requires a practice owner (`ownerPracticeSlug` when the session is a Network).

The Owner control is **never hidden** for a Network / Support Service / multi-practice session:

- **Zero practices** — empty copy (nothing to attach the record to); do not render the rest of the create form (name, address, submit).
- **One practice** — locked field showing that practice’s **name**, and the create POST sends that practice’s slug (never the Network slug).
- **Many practices** — required select, empty until chosen.
- **Network-wide** (contracts, licenses, equipment) is only sent when the user **chooses** that option. An empty owner does not fall through to the Network hat.

Do **not** prefill `ownerPracticeSlug` from `principal.orgSlug` when the hat is a Network (a single-practice portfolio still has `operationalScopeOrgCount === 1` but `orgSlug` is the Network). Auto-select only a reachable **practice** slug from `/api/ops-scope/practices`.

**Location create field order:** Practice (Owner), then Name, address, and the rest, with Operating unit in the lower section. The field is optional for unrestricted users and required for unit-scoped users.

Cross-org writes into a practice from a **Network** require **full** access along the portfolio / holding path (`CrossOrgAccessResolver`). Denials return `403` `/problems/cross-org-denied`. Document create, confirm, update, and delete use that same host-org rule after the row is loaded, including a request that sends no `X-Org-Context`. A portfolio read edge is refused. A portfolio admin, a Support Service grant, and a same-org write are allowed.

### Support Service partners

When the active org is a **Support Service** with a forward Support Service edge to a practice or to a client Network:

- `resolveOpsScope` includes those practices (direct target, or the Network’s portfolio / holding descendants). Coverage Networks are included in `scopeOrgIds` so network-owned contracts, licenses, and equipment are visible.
- The portfolio Operational shell lights up the same way (`operationalScopeOrgCount` is the practice count). Facilities partners stay in the Support Service org — they do **not** receive practice memberships.
- Practice-owned writes (`ownerPracticeSlug`) need the practice in ops scope, the IWMS feature, and **any** cross-org grant. HIPAA BA (`restricted`) and non-admin (`read`) still write — IWMS is non-PHI.
- **Network-wide** create/update is allowed only when there is **exactly one** coverage Network; the row is owned by that Network, never by the Support Service org. Multiple client Networks: practice-owned writes only (no owner-network picker).
- Stakeholder (investor) edges are not an IWMS parent path.

### Practice profiles

- Regular Networks edit child practice profiles from **Operational → Practices → detail → Profile** (`ownerPracticeSlug`).
- **Practice-group** Networks (`is_practice_group`) keep a self **Practice profile** nav link (legal entity on the Network).
- Practice-shell users edit profile from their practice dashboard (no separate nav link). Profile nav otherwise lives under Operational, not Admin.

### Nav gating

`SessionPrincipal.operationalScopeOrgCount` is the number of practice orgs in IWMS scope (1 when the effective org is itself a practice; 0 when a Network or Support Service has **no** reachable practices). `SessionPrincipal.isPracticeGroup` is true when the effective org is a practice-group Network.

When the count is **0**, the SPA hides the Operational groups (Practices/Practice, Locations, Agreements, Equipment, Directory). A Network with an empty portfolio, or a Support Service with no client edges, does not see the operational feature set.

Both **practice** and **portfolio** shells build Operational via the same grouped layout in `buildFeatureNavGroups`; only the leading Practice(s) anchor differs. The operator shell keeps the legacy flat facilities links.

---

## 5. Downward scope resolver

Implementation: [`apps/api/src/services/operational/resolveOpsScope.ts`](../apps/api/src/services/operational/resolveOpsScope.ts).

- Walks **forward** `portfolio` and `holding` edges (source → target), depth ≤ 5 (same ceiling as cross-org access).
- Also walks **forward** `support_service` edges from the effective org: a practice target is included directly; a Network target is a coverage Network and continues through portfolio/holding (remaining depth). Stakeholder is ignored.
- Collects practice-typed orgs; continues through Network→Network holdings.
- Mirror of upward [`resolveMasterDataScopeOrgIds`](../apps/api/src/services/masterData/resolveMasterDataScope.ts) (practice-group contact/vendor elevation).

API surface for the picker: `GET /api/ops-scope/practices` (gated by facilities, equipment, `vcp.calculator`, or `vcp.planner` — VCP uses the count for From clinic actuals visibility).

---

## 6. Portfolio change cleanup

| Event                                                   | Effect                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Practice leaves portfolio (portfolio edge soft-deleted) | Practice-owned IWMS rows stay on the practice. Network-scoped applies-to-practices join rows that pointed at that practice remain until cleaned; empty applies-to means “all **current** portfolio practices,” so the departed practice is excluded from “all” coverage automatically. Explicit join rows may still reference the departed org until edited. |
| Practice org hard-deleted                               | `ON DELETE CASCADE` on `vendor_contract_practice` / `ops_license_practice` removes coverage join rows.                                                                                                                                                                                                                                                       |

Re-parenting / automatic prune of stale applies-to-practice rows when a portfolio edge is soft-deleted is a known follow-up (same family as per-practice exclusion under network-level support-service edges in the identity docs).

---

## 7. Money convention (USD cents)

Operational money matches the CDR convention: **signed integer USD cents** stored as MySQL `bigint`, exposed on the API as digit **strings** (optional leading `-`; TypeORM bigint mapping), never as floating-point dollars. Negatives are allowed for credits, rebates, refunds, and write-downs (same idea as CDR payment refunds).

| Column                | Table             | API field           |
| --------------------- | ----------------- | ------------------- |
| `purchase_cost_cents` | `equipment`       | `purchaseCostCents` |
| `current_value_cents` | `equipment`       | `currentValueCents` |
| `amount_cents`        | `vendor_contract` | `amountCents`       |

- Zod: `moneyCentsField` / `optionalNullableMoneyCents` in [`packages/types/src/schemas/_fields.ts`](../packages/types/src/schemas/_fields.ts) (signed integer; absolute max `99_999_999_999` cents — former `decimal(12,2)` ceiling).
- Display: `formatUsdFromCents` / `formatUsdCompactFromCents` in [`apps/web/src/lib/format.ts`](../apps/web/src/lib/format.ts) (both preserve sign for negatives).
- Forms: dollar strings (optional leading minus, at most two decimal places) validated by `optionalDollarFormField`; convert once via [`apps/web/src/lib/money.ts`](../apps/web/src/lib/money.ts) integer arithmetic (no float multiply) before the API.
- **Currency:** all Quiver money is USD. CDR invoices carry an explicit `currency` code only because the source EHR supplies it; IWMS tables do not. See [Clinical Data Repository — Architectural Reference](clinical-data-repository-architecture.md) §2.3.

---

## 8. String data standards

IWMS (and related staff-entered) string fields share normalizers in [`packages/types/src/normalize/`](../packages/types/src/normalize/) and Zod helpers in [`packages/types/src/schemas/_fields.ts`](../packages/types/src/schemas/_fields.ts). Formats are enforced on write (API schemas, harvest projection, sample seed, workflow recipient contact). CDR patient/EHR phone and address stay raw — see [Guest Workflow Platform](guest-workflow-platform.md) for knowledge-factor vs `recipientPhone`.

| Kind              | Storage                             | Input accepted                                                                  | Notes                                                                                                                                                                                                                                                                                                   |
| ----------------- | ----------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phone             | E.164 (`+16145551234`)              | National / `+1` / punctuation; extensions `x` / `ext` / `#`                     | Extension stored in `phone_ext` (`varchar(10)`) on `location`, `contact`, `vendor`. Inline extensions in `phone` are promoted into `phoneExt` when that field is omitted/empty (`withPhoneExtPromotion`); an explicit `phoneExt` (including `null` clear) wins. No `fax_ext`. Display: `formatUsPhone`. |
| US state          | 2-letter code                       | Code or full name (case-insensitive)                                            | Enforced only when `country` / `hqCountry` is `US`; otherwise trimmed free text. Vocabulary: [`US_STATES`](../packages/types/src/usStates.ts) (50 + DC + territories).                                                                                                                                  |
| Postal code       | ZIP5 or ZIP+4                       | `43215`, `43215-1234`, `432151234`                                              | US-only enforcement (same country gate as state).                                                                                                                                                                                                                                                       |
| Email             | lowercase trimmed                   | RFC-practical regex (`emailField`)                                              | Includes `Location.email`, `Contact.email`, `WorkflowAssignment.recipientEmail`.                                                                                                                                                                                                                        |
| URL               | Absolute `http(s)`                  | Scheme default `https://`; host lowercased; bare-origin trailing slash stripped | Caps: location/vendor website 512; contract/license `portalUrl` 2048.                                                                                                                                                                                                                                   |
| Tax ID (EIN)      | 9 digits                            | Digits or `XX-XXXXXXX`                                                          | Display: `formatEin`.                                                                                                                                                                                                                                                                                   |
| Dates             | `YYYY-MM-DD`                        | Shared `isoDateField`                                                           | Used across IWMS schemas and VCP plan start/end.                                                                                                                                                                                                                                                        |
| Names / addresses | Trim + collapse internal whitespace | —                                                                               | Identifiers (`internalCode`, `serialNumber`, `accountNumber`, `licenseNumber`) are trim-only.                                                                                                                                                                                                           |

Also exposed on Location (previously harvest-only): `email`, `phoneType` (keys from [`PHONE_TYPES`](../packages/types/src/phoneTypes.ts)).

---

## 9. Bulk paste import (Locations & Equipment)

Portfolio and practice users can paste spreadsheet rows into a review grid, then commit creates/updates in batches (≤ 500 rows).

### Endpoints

| Method | Path                                       | Gate                                                                |
| ------ | ------------------------------------------ | ------------------------------------------------------------------- |
| `POST` | `/api/locations/import`                    | `org-admin.locations.manage` **or** `operational.facilities.manage` |
| `POST` | `/api/equipment/import`                    | `operational.equipment.manage`                                      |
| `GET`  | `/api/operational/import/template/:entity` | Any of the three features above (`locations` \| `equipment` TSV)    |
| `GET`  | `/api/operational/import/cowork-skill`     | Same — downloads `quiver-import-prep.skill` (zip)                   |

Import body: `{ dryRun, ownerPracticeSlug?, rows, actions? }`. When `dryRun` is `false`, `actions` is required (`create` \| `skip` \| `update` + `targetSlug` for updates). Response is per-row (`status`, `normalized`, `changedFields`, `issues`, `duplicateCandidates`) plus `importBatchId` and summary counts.

### Dry-run → commit

1. Paste TSV (or map columns in the UI) → `dryRun: true`.
2. Review validation errors, normalization badges (cells show normalized values; badge shows original), and duplicate candidates.
3. Commit with explicit per-row actions (`dryRun: false`). Each row is its own transaction; the batch continues after row failures.

**Update semantics:** commit `update` applies **provided columns only** (empty / unmapped cell = leave unchanged). Equipment cannot clear location links via an empty `locations` cell. Create still defaults omitted location `country` to `US` and omitted `isSpare` to `false`.

### Dedup & hours

- **Locations:** `internalCode` is the upsert key when present; otherwise dry-run flags name and/or address+ZIP soft candidates. Within-batch duplicate `internalCode` values are also flagged.
- **Equipment:** matching `serialNumber` is a soft duplicate warning (`reason: serialNumber`), including within-batch collisions.
- **Hours:** weekly `hours[]` are **not** imported — edit after import under Admin → Locations & scheduling.

### Agent / Cowork assets

Column contract, templates, and generated JSON Schema: [`docs/skills/iwms-bulk-import/`](skills/iwms-bulk-import/). Cowork skill source: [`.claude/skills/quiver-import-prep/`](../.claude/skills/quiver-import-prep/) (template **copies** under `reference/`, not symlinks — Docker has no `.claude/` tree). `pnpm import-schemas:sync` regenerates JSON Schema and refreshes `apps/api/content/iwms-import/` for authenticated downloads.

---

## 10. Operator / support checklist

1. Confirm Network ↔ practice **Portfolio** (or Holding → Network → Portfolio) edges are active. For a facilities partner, confirm a **Support Service** edge from the partner org to the practice or its Network.
2. Confirm the parent user’s session shows `operationalScopeOrgCount > 0` (`GET /auth/session` / `GET /api/me`).
3. Confirm feature grants `operational.facilities.manage` / `operational.equipment.manage` for the Network or Support Service org type / roles.
4. For network-wide contracts: create with Owner = Network-wide, scope = Network, optional applies-to practices (Network caller, or Support Service covering exactly one Network).
5. For a single clinic’s lease: Owner = that practice, scope = Location or Practice.

---

## 11. Source map

| Concern                        | Path                                                                                                                             |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Group-unit membership cascade  | [`apps/api/src/services/operational/groupMembershipCascade.ts`](../apps/api/src/services/operational/groupMembershipCascade.ts)  |
| Scope vocabulary               | [`packages/types/src/opsScopes.ts`](../packages/types/src/opsScopes.ts)                                                          |
| Downward resolver              | [`apps/api/src/services/operational/resolveOpsScope.ts`](../apps/api/src/services/operational/resolveOpsScope.ts)                |
| Write targeting + access       | [`apps/api/src/services/operational/opsScopeWriteTarget.ts`](../apps/api/src/services/operational/opsScopeWriteTarget.ts)        |
| Applies-to-practices joins     | `vendor_contract_practice`, `ops_license_practice`                                                                               |
| Session count / practice group | `operationalScopeOrgCount`, `isPracticeGroup` on [`SessionPrincipal`](../packages/types/src/api/session.ts)                      |
| Nav gating                     | [`apps/web/src/shells/buildFeatureNavGroups.ts`](../apps/web/src/shells/buildFeatureNavGroups.ts)                                |
| Owner picker UI                | [`apps/web/src/components/operational/OwnerPracticePicker.tsx`](../apps/web/src/components/operational/OwnerPracticePicker.tsx)  |
| Practice profile targeting     | [`orgProfileController.ts`](../apps/api/src/controllers/orgProfileController.ts) `ownerPracticeSlug`                             |
| Money (USD cents)              | [`moneyCentsField`](../packages/types/src/schemas/_fields.ts), `equipment.*_cents`, `vendor_contract.amount_cents`               |
| String normalizers             | [`packages/types/src/normalize/`](../packages/types/src/normalize/), `phoneField` / `withUsAddressNormalization` in `_fields.ts` |
| Bulk import row Zod            | [`packages/types/src/schemas/import.ts`](../packages/types/src/schemas/import.ts)                                                |
| Import services                | `locationImportService.ts`, `equipmentImportService.ts` under `apps/api/src/services/operational/`                               |
| Agent column docs / templates  | [`docs/skills/iwms-bulk-import/`](skills/iwms-bulk-import/)                                                                      |
| Cowork skill download          | `GET /api/operational/import/cowork-skill` → content from `apps/api/content/iwms-import/`                                        |

---

_End of IWMS operations & portfolio scoping guide._
