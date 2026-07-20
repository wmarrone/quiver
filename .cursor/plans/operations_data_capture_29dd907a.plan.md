---
name: Operations data capture
overview: Add an operations/IWMS data layer to Quiver using traditional normalized TypeORM entities (not the prototype's noun/attribute engine), anchored to the existing Org (practice) and Location hierarchy. Deliver locations, equipment, and contracts first; then a new ops-task module; then documents/attachments as a separate, deliberately-scoped effort.
todos:
  - id: vocab-types
    content: "Add operational vocabularies to @quiver/types (clinic_type, tenure [leased/owned], operating_schedule, day_of_week for hours, operational_status, equipment_category, audiology/business equipment_type, equipment_condition, contract_type, insurance_type, billing_frequency, contract_status, scope, license_type) as coded BY_CODE/BY_KEY vocabularies with type guards; add api/ DTOs and schemas/ Zod files. No OEM/vendor_account_type."
    status: pending
  - id: location-ehr-link
    content: "Fix Location<->EHR coupling: create location_ehr_link entity (org_id, location_id, ehr_system, ehr_id, source_capture_id, ehr snapshot; unique on org+ehr_system+ehr_id, index on org+location_id) so one Location can map to many EHR clinic records. Backfill from location.ehr_* columns; retarget upsertHarvestLocation, CDR fact location resolution, appointment-type iteration, and all Location.ehrId/ehrSystem readers; contract-drop the inline ehr columns + UQ_location_org_ehr in a follow-up migration."
    status: completed
  - id: location-enhance
    content: "Enhance Location entity + migration: clinic_type, fax, website, tax_id, square_footage, treatment_room_count, internal_code, time_zone, tenure (leased/owned) + has_mortgage, occupied_since, operating_schedule, operational_status, acquired_date; add structured location_hours child table (day_of_week, opens_at, closes_at, is_closed) instead of a text block; NO brand (handled via practice groups). Update LocationController + schemas/DTOs + web LocationList."
    status: pending
  - id: master-data
    content: "Build Contacts & Vendors master data as plain org-scoped CRUD entities (Contact, Vendor; org_id-owned, reusable within an org). DECIDED: no cross-org identity/sharing/dedup in first cut (disconnected orgs keep own copies naturally); leave room for an optional identity_id later. Land before/alongside OrgOperationalProfile and VendorContract so their contact/vendor FKs resolve."
    status: pending
  - id: org-profile
    content: Create OrgOperationalProfile 1:1 entity (org_id unique) for practice-level attributes (legal/DBA names, tax_id, entity_structure, year_founded, HQ address, acquisition_date, notes) + owner_contact_id / primary_contact_id FKs to Contact + migration + controller/routes behind operational.facilities.manage + web surface.
    status: pending
  - id: equipment
    content: Create Equipment entity (org-scoped, category discriminator, shared columns incl. assigned_to_user_id for ANY category, audiology-only calibration fields) and equipment_location M:N join + migrations; controller/routes behind operational.equipment.manage; replace EquipmentManagementView placeholder with real CRUD.
    status: pending
  - id: contracts
    content: "Create VendorContract (vendor_id -> Vendor, contact_id -> Contact, + vendor_contract_location join) and OpsLicense entities + migrations; controllers/routes behind operational.facilities.manage; replace FacilitiesManagementView placeholder with real CRUD. Skip OEM/vendor_account entirely in first cut."
    status: pending
  - id: ops-tasks
    content: "Build the standalone ops-task module: OpsTask (polymorphic host), OpsTaskAssignee, OpsTaskComment entities + migrations; per-record task panels + aggregated location/practice worklist queries; API + web. Unrelated to Workflow* system."
    status: pending
  - id: documents-spec
    content: Author a separate design spec for the documents/attachments system with pluggable backends (locked S3 with CMK vs SharePoint-exposed references) and a polymorphic attachment model; implement after approval.
    status: pending
isProject: false
---

# Operations data capture & management (IWMS)

> **This is the umbrella / north-star plan.** It defines the overall scope, data model, and sequencing but is intentionally larger than one work session. Implementation happens across **multiple sessions**, and **each session gets its own focused sub-plan** (scoped to one todo/workstream below) rather than executing this document top-to-bottom in a single pass. Keep this plan as the durable reference; update it when scope or decisions change, and link each session's sub-plan back to the relevant workstream here.

## Goal & framing

Build the **operations** half of the acquisition→integration→operations feature set: capture and manage a practice's operational, facilities, and equipment data as the permanent source of truth. We are **not** building the acquisition (CRM/deal) or integration-phase surfaces now, and we are **not** adopting the prototype's noun/attribute/schema engine — we use normal normalized tables/models.

This work is the IWMS build-out already anticipated as **Phase 6** in [org_evolution_roadmap](.cursor/plans/org_evolution_roadmap_2435628f.plan.md) and [org-multi-capacity-and-lifecycle.md](docs/org-multi-capacity-and-lifecycle.md) §9.2. It lives behind the existing, already-seeded feature keys `operational.facilities.manage` and `operational.equipment.manage` ([featureCatalog.ts](packages/types/src/featureCatalog.ts)), whose web views are currently placeholders.

## How the prototype maps onto Quiver's org hierarchy

The prototype's "Practice ▸ Location" is Quiver's **Org (practice type) ▸ Location**. We keep Quiver's hierarchy and relationships intact:

- Prototype **Practice** = an `Org` of practice type (the PHI/EHR boundary). Networks/Holdings/Portfolio relationships and rollups are unchanged.
- Prototype **Location** = the existing [Location.ts](apps/api/src/entities/Location.ts) entity (`org_id` → `Org`). We enhance it.
- Every new operational entity is **org-scoped** (`org_id` = the practice org) and references `location_id` (or an M:N join) where relevant — matching the "assets attach to locations and thus practice orgs" rule.
- Access flows through the existing `CrossOrgAccessResolver` + `X-Org-Context`; external facilities partners reach these via **Support Service** relationships (subtype `facilities`, typically non-BA). No patient data — operational only.

```mermaid
flowchart TB
  org["Org (practice)"]
  profile["OrgOperationalProfile (1:1)"]
  loc["Location (enhanced)"]
  ehrlink["LocationEhrLink (N per location)"]
  equip["Equipment (practice-owned)"]
  el["equipment_location (M:N)"]
  contract["VendorContract"]
  lic["OpsLicense"]
  contact["Contact (shared master data)"]
  vendor["Vendor (shared master data)"]
  task["OpsTask (polymorphic host)"]

  org --> profile
  org --> loc
  loc --> ehrlink
  ehrlink -.->|"unique (org, ehr_system, ehr_id)"| org
  org --> equip
  equip --> el
  el --> loc
  org --> contract
  contract -.->|"location- or practice-scoped"| loc
  org --> lic
  profile -.->|"owner / primary contact"| contact
  contract -.->|"vendor_id"| vendor
  contract -.->|"contact_id"| contact
  vendor -.-> contact
  task -.->|"host_type + host_id"| loc
  task -.-> equip
  task -.-> contract
```

## Location ↔ EHR location mapping (modeling fix — do this first)

Today the EHR identity is inlined on `location` (`ehr_system`, `ehr_id`, `source_capture_id`) with a **unique** key `UQ_location_org_ehr (org_id, ehr_system, ehr_id)`, which hard-codes a **1:1** between a physical Location and an EHR clinic record. That is wrong: a single operational Location can correspond to **multiple** EHR clinic records (e.g. several part-time sites billed as one EHR clinic to cut EHR seat cost, or a merged/duplicated clinic in the EHR). We normalize the EHR identity out of `location` into its own child table.

### New entity: `LocationEhrLink` (`location_ehr_link`)
- Columns: `id`, `slug`, `org_id`, `location_id` (FK → `location`), `ehr_system` (tinyint), `ehr_id` (varchar 128), `source_capture_id` (FK → `cdr_source_capture`, nullable), plus per-link EHR snapshot/provenance (`ehr_updated_at`, `ehr_created_at`, and the raw EHR-reported name/active flag for audit), `deactivated_at`, `created_at`, `updated_at`.
- **`UNIQUE (org_id, ehr_system, ehr_id)`** — each EHR clinic record still resolves to exactly one link, so harvest and CDR-fact attribution stay deterministic.
- **`INDEX (org_id, location_id)`** — a Location may own **many** links. This is the one-Location-to-many-EHR-records capability.
- Net cardinality: `Location 1 ─── N LocationEhrLink` (EHR side unique). Reverse direction (many physical sites sharing one EHR clinic) is represented as a single operational Location holding that one link; splitting those into separate operator-managed Locations later leaves the EHR-less siblings simply carrying no link.

### Field ownership after the split
- **Identity/provenance** (`ehr_system`, `ehr_id`, `source_capture_id`, EHR timestamps) moves to `location_ehr_link`.
- **Descriptive** Location fields (name, address, phone, email, etc.) become **operator-owned** on `location`. **DECIDED policy:** the EHR projection **seeds** a Location's descriptive fields **only when auto-creating a brand-new Location** on first harvest of a previously-unseen EHR clinic; thereafter the operator owns those fields and no later harvest (including additional links onto an existing Location) overwrites them. The per-link EHR snapshot on `location_ehr_link` retains the raw EHR-reported values for provenance/diffing.

### Migration (expand → contract, mirroring [1745645100006](apps/api/src/migrations/1745645100006-LocationEhrProjectionAndDropCdrClinic.ts))
1. Create `location_ehr_link`; backfill one link per `location` row where `ehr_id IS NOT NULL` (copy `ehr_system`, `ehr_id`, `source_capture_id`, EHR timestamps; `location_id` = that row).
2. Retarget code (dual-safe) to the link table:
   - `upsertHarvestLocation` ([CdrHarvestService.ts](apps/api/src/services/cdr/CdrHarvestService.ts) L1684) resolves an existing link by `(org, ehr_system, ehr_id)` → its `location`; else creates a Location **and** a link.
   - CDR fact `location_id` resolution ([CdrHarvestService.ts](apps/api/src/services/cdr/CdrHarvestService.ts) L1524-1540) looks up `location_ehr_link` instead of `Location.ehrId`.
   - Appointment-type iteration ([CdrHarvestService.ts](apps/api/src/services/cdr/CdrHarvestService.ts) L1002-1008) walks link `ehr_id`s.
   - Retarget every other `Location.ehrId`/`ehrSystem` reader (rpt/asi/bullseye/orgEhrConnection per the earlier grep).
3. Follow-up **contract** migration: drop `UQ_location_org_ehr`, `IX_location_org_source_capture`, the `FK_location_source_capture`, and columns `ehr_system` / `ehr_id` / `source_capture_id` from `location` once no code reads them.

### Sequencing
Do this **before** the Location field enhancements (`location-enhance`) so both Location migrations land in a clean order and the enhancement work builds on the corrected shape.

## Conventions (all new entities)

Follow the established pattern (see [Location.ts](apps/api/src/entities/Location.ts), [OrgEhrConnection.ts](apps/api/src/entities/OrgEhrConnection.ts)):

- 24-char `slug` public id via `generateSlug()` in `@BeforeInsert`; auto-increment `id` internal only.
- `org_id` scope column; nullable `deactivated_at` soft-delete; `created_at` / `updated_at`; snake_case column names; composite indexes like `IX_<t>_org_deactivated`.
- Register each entity in [entities/index.ts](apps/api/src/entities/index.ts) **and** the `entities`/`migrations` arrays in [db/data-source.ts](apps/api/src/db/data-source.ts).
- Migrations: `apps/api/src/migrations/{timestamp}-{Name}.ts`, raw `CREATE TABLE`, FK `ON DELETE RESTRICT` to `org`/`location`.
- Stable enums stored as `tinyint` codes, defined as rich vocabularies in `@quiver/types` (BY_CODE/BY_KEY maps + type guards) following [crmSegments.ts](packages/types/src/crmSegments.ts) / [relationshipContexts.ts](packages/types/src/relationshipContexts.ts).
- API layering mirrors locations: `routes/<r>.ts` (feature gate) → `controllers/<r>Controller.ts` → repo (add a `services/operational/*` only where logic is non-trivial), mounted in [app.ts](apps/api/src/app.ts). Request validation via Zod in `packages/types/src/schemas/*` + `parseBody`; response DTOs in `packages/types/src/api/*`.
- Web: replace placeholder [FacilitiesManagementView](apps/web/src/components/operational/FacilitiesManagementView.tsx) / [EquipmentManagementView](apps/web/src/components/operational/EquipmentManagementView.tsx) with real CRUD, mirroring the locations UI (`useLocations` hook + API client + `LocationList`). Nav is already wired in [navRegistry.tsx](apps/web/src/shells/navRegistry.tsx).

## Priority 1 — Locations, Equipment, Contracts

### Location enhancements ([Location.ts](apps/api/src/entities/Location.ts))
Add nullable columns (safe for EHR-projected rows; backfill not required) drawn from [location-fields.ts](../aquiops-prototype/src/schema/location-fields.ts):
- `clinic_type` (primary / satellite / mobile) — a **new** field distinct from the existing `type` (physical/virtual per [locationType.ts](packages/types/src/locationType.ts)); do not overload `type`.
- `fax`, `website` (single URL to start), `tax_id` (location-level EIN — Pattern B dual-level), `square_footage`, `treatment_room_count`, `internal_code`, `time_zone`, `operating_schedule`, `operational_status` (onboarding/active/closed), `acquired_date`.
- **Tenure:** `tenure` enum = `leased` / `owned` only; plus a separate `has_mortgage` boolean (meaningful only when `owned`). Lease and mortgage *details and documents* are captured as `vendor_contract` records (contract_type rent/lease and mortgage) + attachments — not as flat columns here.
- **Hours of operation (structured, not a text block):** replace the prototype's free-text `hoursOfOperation` with a structured daily/weekly schedule. Model as a `location_hours` child table (`location_id`, `day_of_week` 0-6, `opens_at` time, `closes_at` time, `is_closed` bool; allow multiple rows/day for split shifts) so hours are queryable/reportable. A JSON column is the fallback only if we decide querying isn't needed — default to the child table.
- Extend `LocationController` create/update + `@quiver/types` location schemas/DTOs for the new fields.
- **Out of scope:** **Brand** — handled via **practice groups** (Network + `is_practice_group`), not a Location field/entity. Also out: acquisition-only diligence fields and the `patientExperience`/`marketing` snapshots (integration/DD scope).

### OrgOperationalProfile (practice-level attributes) — new 1:1 entity
`org_operational_profile` keyed unique on `org_id`, holding data that doesn't belong on the lean core `Org`: `legal_names`, `dba_names`, `tax_id` (practice EIN), `entity_structure`, `year_founded`, `hq_address_*`, `acquisition_date`, `notes`. New controller/routes behind `operational.facilities.manage`.
- **Owner/principal and primary contact are not flat name/email/phone fields** — they are **references to `Contact` records** (`owner_contact_id`, `primary_contact_id` → `contact`). See the Master data section below. This depends on the Contacts subsystem, so it lands with (or just after) it.

### Equipment (practice-owned, assignable to many locations) — new entities
- Single normalized `equipment` table with a `category` tinyint discriminator (audiology / business) — avoids duplicated columns while preserving the distinct type enums; `org_id`-scoped ("owned by the practice / balance sheet").
- Shared columns (from `equipmentCore`): `make`, `model`, `serial_number`, `purchase_cost`, `current_value`, `purchase_date`, `warranty_expiration`, `condition`, `is_spare`, `notes`, `equipment_type` (validated against the audiology vs business enum per `category`), and `assigned_to_user_id` — **assignment applies to any equipment category** (computers, laptops, etc. as well as clinical gear), not business-only. Nullable; the staff/user link is deferrable since the staff module lands later.
- Audiology-only (nullable): `calibration_date`, `calibration_due_date`.
- `equipment_location` M:N join (`equipment_id`, `location_id`) for allocation to one-or-many locations.
- Controller/routes behind `operational.equipment.manage`; web equipment view.

### Contracts family — new entities (behind `operational.facilities.manage`)
- `vendor_contract`: `org_id`-scoped; `scope` (location / practice); `location_id` nullable (set when location-scoped); **`vendor_id` → `Vendor`** (the vendor company is a **shared master-data record**, not a free-text `vendor_name` — see Master data below); `contract_type` (rent/lease, mortgage, insurance, HVAC, security, utilities, telecom, cleaning, waste, equipment-maintenance, other), `insurance_type` (only when type=insurance), `description`, `amount`, `billing_frequency`, `start/end/renewal_date`, `auto_renew`, `cancellation_notice_days`, `account_number`, `contact_id` (→ `Contact`, the vendor-side contact), `portal_url`, `status`, `notes`. Practice-scoped "applies to" locations via a `vendor_contract_location` join (empty = all). `signed_contract` document slot and `applies_to_staff` are deferred to the documents effort / staff module respectively.
- `ops_license` (business/facility operating permits, sales-tax, occupancy, etc.) — same org-scoped + optional location + scope pattern, from the `license` noun in [integration/nouns.ts](../aquiops-prototype/src/schema/integration/nouns.ts).
**Vendors, contracts, and contacts are all core and fully in scope** — this workstream is exactly how we store/manage utilities, HVAC, commercial insurance, janitorial, waste, security, telecom, leases, etc. per practice/location.

- **The only exclusion is OEM (hearing-aid device manufacturers):** we are not building manufacturer-specific vendor tracking or workflows now. Concretely that means: no `vendor_account` noun and no OEM manufacturer ship-to/bill-to account-number handling. It does **not** narrow general vendor support in any way — ordinary service vendors are the primary use case here.

## Master data: Contacts & Vendors

People (owner/principal, primary contacts, vendor-side contacts) and vendor companies should be **reusable records within an org**, not re-typed strings scattered across profiles and contracts. Two new master-data entities:

- **`Contact`** — a person: `name`, `email`, `phone`, `title`, `notes`. Referenced by `org_operational_profile.owner_contact_id` / `primary_contact_id` and `vendor_contract.contact_id`.
- **`Vendor`** — a vendor company (**core, first-class**): `name`, `website`, `phone`, `address`, `notes`, optional default `contact_id`. Every practice/location has real vendors we must store and manage — utilities, HVAC, commercial insurance, janitorial/cleaning, waste, security, telecom, equipment maintenance, landlords, etc. Referenced by `vendor_contract.vendor_id` (and future licenses).

### Cross-org model — DECIDED: plain org-owned rows for the first cut
- Each `Contact`/`Vendor` row is **owned by an org** (`org_id`); that is the isolation boundary. Reuse is **within a single org** — the same contact/vendor is picked from a dropdown rather than re-typed.
- **No cross-org identity, sharing, dedup, or merge in the first cut.** Disconnected orgs naturally hold their own independent copies (which is the required behavior); connected orgs also keep separate rows for now. Visibility follows normal org scoping — no special graph resolution needed yet.
- **Deferred (explicitly not now):** a future shared-identity layer (`contact_identity` / `vendor_identity` resolving through the org graph) so **connected** orgs can recognize one logical person/company. Design it later; the current schema just needs to not paint us into a corner (org-owned rows with their own PKs make adding an optional `identity_id` later additive).

Because there's no shared-identity sub-system to build first, this **no longer blocks** the contact/vendor FKs — Contacts & Vendors are a straightforward org-scoped CRUD workstream that simply needs to land before (or alongside) `OrgOperationalProfile` and `VendorContract` so their FKs resolve.

## Ops-task module (in v1, but after the core entities) — brand new, standalone

A **new** operational task/worklist system, explicitly unrelated to the existing `Workflow*` entities (those are external/patient-facing). Generic and polymorphic so any ops record can carry tasks:
- `ops_task`: `org_id`, polymorphic host (`host_type` tinyint + `host_id`), optional denormalized `location_id` for filtering, `title`, `description`, `status` (open/in-progress/done), `priority`, `due_date`, timestamps.
- `ops_task_assignee` (M:N to `user`) and `ops_task_comment` (author user, body, created_at).
- Per-record task panels plus aggregated location/practice worklist queries (renewal dates, calibration-due, license expirations become task sources later). Assignment respects the same feature gate + org context.

## Documents / attachments — a separate, deliberately-scoped effort (last)

Per your guidance this is **complex and its own workstream**, not bundled with tasks. There is no file-storage infra in the API today. Design a pluggable attachment abstraction with (at least) two backends:
- **Locked/private storage:** S3 with the mandated CMK `arn:aws:kms:us-east-2:...` in us-east-2, IAM roles only, presigned access, full audit — for sensitive/controlled documents.
- **SharePoint-exposed references:** link/register documents that should live in a SharePoint site rather than be locked in S3.
A polymorphic `attachment` record (host_type + host_id + backend + storage-ref + document_type) sits over both. This deserves its own design spec before implementation; treat the entities above as ready to receive attachments once it lands.

## Sequencing & authorization notes

- Ship order: (1) Location↔EHR link fix, (2) types/vocabularies + Location enhancements (structured hours, tenure+has_mortgage), (3) Contacts & Vendors master data, (4) OrgOperationalProfile (with contact FKs), (5) Equipment, (6) Contracts family (vendor/contact FKs; OEM out), (7) Ops-tasks, (8) Documents effort (separate spec).
- All routes gated by the existing operational feature keys; all data access through `CrossOrgAccessResolver`/`X-Org-Context`; partner access via Support Service edges. Keep everything non-PHI/operational.
- HIPAA/workspace rules: us-east-2/us-west-2, S3 CMK, IAM roles only, no `_sandbox` in tests, synthetic fixtures only.