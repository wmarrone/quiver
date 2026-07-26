---
name: Operations data capture
overview: Add an operations/IWMS data layer to Quiver using traditional normalized TypeORM entities (not the prototype's noun/attribute engine), anchored to the existing Org (practice) and Location hierarchy. Deliver locations, equipment, and contracts first; then a new ops-task module; then documents/attachments as a separate, deliberately-scoped effort.
todos:
  - id: vocab-types
    content: Add operational vocabularies to @quiver/types (clinic_type, tenure [leased/owned], operating_schedule, day_of_week for hours, operational_status, equipment_category, audiology/business equipment_type, equipment_condition, contract_type, insurance_type, billing_frequency, contract_status, scope, license_type) as coded BY_CODE/BY_KEY vocabularies with type guards; add api/ DTOs and schemas/ Zod files. No OEM/vendor_account_type.
    status: completed
  - id: location-ehr-link
    content: "Fix Location<->EHR coupling: create location_ehr_link entity (org_id, location_id, ehr_system, ehr_id, source_capture_id, ehr snapshot; unique on org+ehr_system+ehr_id, index on org+location_id) so one Location can map to many EHR clinic records. Backfill from location.ehr_* columns; retarget upsertHarvestLocation, CDR fact location resolution, appointment-type iteration, and all Location.ehrId/ehrSystem readers; contract-drop the inline ehr columns + UQ_location_org_ehr in a follow-up migration."
    status: completed
  - id: location-enhance
    content: "Enhance Location entity + migration: clinic_type, fax, website, tax_id, square_footage, treatment_room_count, internal_code, time_zone, tenure (leased/owned) + has_mortgage, occupied_since, operating_schedule, operational_status, acquired_date; add structured location_hours child table (day_of_week, opens_at, closes_at, is_closed) instead of a text block; NO brand (handled via practice groups). Update LocationController + schemas/DTOs + web LocationList."
    status: completed
  - id: master-data
    content: Build Contacts & Vendors master data as org-owned CRUD entities (Contact, Vendor) with practice-group read-elevation (members read/assign Network-owned rows; writes stay on effectiveOrgId). No cross-org identity/dedup; optional identity_id deferred. No dedicated feature key — routers gated behind operational.facilities.manage / operational.equipment.manage (operators pass). API-only this session. Unblocks OrgOperationalProfile and VendorContract FKs.
    status: completed
  - id: org-profile
    content: Create OrgOperationalProfile 1:1 entity (org_id unique) for practice-level attributes (legal/DBA names, tax_id, entity_structure, year_founded, HQ address, acquisition_date, notes) + owner_contact_id / primary_contact_id FKs to Contact + migration + controller/routes behind operational.facilities.manage + web surface. Contact FK validation must use resolveMasterDataScopeOrgIds (visible scope), not strict org_id equality.
    status: completed
  - id: equipment
    content: Create Equipment entity (org-scoped, category discriminator, shared columns incl. assigned_to_user_id for ANY category, audiology-only calibration fields) and equipment_location M:N join + migrations; controller/routes behind operational.equipment.manage; replace EquipmentManagementView placeholder with real CRUD.
    status: completed
  - id: contracts
    content: Create VendorContract (vendor_id -> Vendor, contact_id -> Contact, + vendor_contract_location join) and OpsLicense entities + migrations; controllers/routes behind operational.facilities.manage; replace FacilitiesManagementView placeholder with real CRUD. Skip OEM/vendor_account entirely in first cut. Vendor/contact FK validation must use resolveMasterDataScopeOrgIds.
    status: completed
  - id: ops-tasks
    content: "Build the standalone ops-task module: OpsTask (polymorphic host), OpsTaskAssignee, OpsTaskComment entities + migrations; per-record task panels + aggregated location/practice worklist queries; API + web. Unrelated to Workflow* system."
    status: pending
  - id: documents-spec
    content: "Operational documents (S3): polymorphic Document entity + presigned upload/download API + DocumentsPanel + org registry. Infra in docs/operational-documents-storage.md. SharePoint/CRM path deferred."
    status: completed
isProject: false
---

# Operations data capture & management (IWMS)

> **This is the umbrella / north-star plan.** It defines the overall scope, data model, and sequencing but is intentionally larger than one work session. Implementation happens across **multiple sessions**, and **each session gets its own focused sub-plan** (scoped to one todo/workstream below) rather than executing this document top-to-bottom in a single pass. Keep this plan as the durable reference; update it when scope or decisions change, and link each session's sub-plan back to the relevant workstream here.

## Progress

| Workstream | Status | Notes |
| --- | --- | --- |
| Location ↔ EHR link (`location-ehr-link`) | **Done** | Expand + harvest/CDR retarget + contract drop of inline `ehr_*` on `location`. Seed-then-operator field ownership. |
| Contacts & Vendors (`master-data`) | **Done** | Entities, migration `1745645100043`, `/api/contacts` + `/api/vendors`, practice-group read-elevation via `resolveMasterDataScopeOrgIds`. Web UI under flat Facilities nav (`/operational/facilities/contacts`, `/operational/facilities/vendors`). Contact multipart name (`prefix`/`firstName`/`lastName`/`suffix` + `displayName`). No dedicated feature key — gated behind consuming `operational.facilities.manage` / `operational.equipment.manage`. |
| Vocabularies + Location field enhancements (`vocab-types`, `location-enhance`) | **Done** | Location-only vocabs + `US_TIME_ZONES`; Location columns + `location_hours`; migration `1745645100044`; API key↔code mapping; LocationForm/LocationList updated (incl. tenure/hours/sq ft columns; split-shift hours in form). Equipment/contract vocabs deferred to their sessions. |
| OrgOperationalProfile (`org-profile`) | **Done** | Entity + migration `1745645100045`; `/api/org-profile` behind `operational.facilities.manage`; contact FKs validated via `resolveMasterDataScopeOrgIds`; web form at `/org-profile` (Practice profile nav under org-admin, not a Facilities tab). Soft-delete via `DELETE /api/org-profile`. |
| Equipment (`equipment`) | **Done** | Vocabs + entity + `equipment_location` M:N; migration `1745645100046`; `/api/equipment` behind `operational.equipment.manage`; web CRUD. Assignee picker uses unified Users+EHR roster; EHR-only picks provision a platform User via `POST /api/users/from-ehr-user`. |
| Contracts family (`contracts`) | **Done** | Vocabs + `vendor_contract` / `ops_license` + applies-to joins; migration `1745645100047`; `/api/vendor-contracts` + `/api/ops-licenses` behind `operational.facilities.manage`; vendor/contact FKs via visible scope; flat Facilities nav (Contracts / Licenses / Contacts / Vendors) rather than a tabbed Facilities view. |
| Network/portfolio scoping | **Done** | Downward `resolveOpsScope`; `network` scope + applies-to-practices joins; aggregated lists; per-record owner picker; nav gating via `operationalScopeOrgCount`. Guide: [docs/iwms-operations-and-portfolio-scoping.md](../../docs/iwms-operations-and-portfolio-scoping.md). |
| Ops-tasks (`ops-tasks`) | Remaining | Next recommended session. |
| Documents (`documents-spec`) | **Done** (S3 app-layer) | Polymorphic `document` + migration `1745645100051`; `/api/documents` (presigned PUT/GET); `DocumentsPanel` on practice/location/equipment/contract/license; org registry at `/operational/documents`. Infra: [docs/operational-documents-storage.md](../../docs/operational-documents-storage.md). SharePoint/CRM path still deferred. |

## Goal & framing

Build the **operations** half of the acquisition→integration→operations feature set: capture and manage a practice's operational, facilities, and equipment data as the permanent source of truth. We are **not** building the acquisition (CRM/deal) or integration-phase surfaces now, and we are **not** adopting the prototype's noun/attribute/schema engine — we use normal normalized tables/models.

This work is the IWMS build-out already anticipated as **Phase 6** in [org_evolution_roadmap](.cursor/plans/org_evolution_roadmap_2435628f.plan.md) and [org-multi-capacity-and-lifecycle.md](docs/org-multi-capacity-and-lifecycle.md) §9.2. It lives behind the existing, already-seeded feature keys `operational.facilities.manage` and `operational.equipment.manage` ([featureCatalog.ts](packages/types/src/featureCatalog.ts)), whose web views are currently placeholders.

## How the prototype maps onto Quiver's org hierarchy

The prototype's "Practice ▸ Location" is Quiver's **Org (practice type) ▸ Location**. We keep Quiver's hierarchy and relationships intact:

- Prototype **Practice** = an `Org` of practice type (the PHI/EHR boundary). Networks/Holdings/Portfolio relationships and rollups are unchanged.
- Prototype **Location** = the existing [Location.ts](apps/api/src/entities/Location.ts) entity (`org_id` → `Org`). We enhance it.
- Operational entities are **org-scoped**. Practice-owned rows use `org_id` = the practice. **Network-scoped** contracts/licenses use `org_id` = the Network with optional applies-to-practices. See [docs/iwms-operations-and-portfolio-scoping.md](../../docs/iwms-operations-and-portfolio-scoping.md).
- Access flows through the existing `CrossOrgAccessResolver` + `X-Org-Context`; external facilities partners reach these via **Support Service** relationships (subtype `facilities`, typically non-BA). No patient data — operational only.
- Aggregated portfolio lists use downward `resolveOpsScope` (portfolio + holding BFS). Nav hides IWMS when `operationalScopeOrgCount === 0`.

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

## Network / portfolio scoping — DONE

Shipped with `resolveOpsScope`, `network` scope, `vendor_contract_practice` / `ops_license_practice`, aggregated controller reads, targeted writes with full cross-org access, session `operationalScopeOrgCount`, and Owner picker UI. Operator guide: [docs/iwms-operations-and-portfolio-scoping.md](../../docs/iwms-operations-and-portfolio-scoping.md).

## Location ↔ EHR location mapping — DONE

Shipped as `LocationEhrLink` / `location_ehr_link` with expand + contract migrations. Harvest and CDR location resolution go through the link table; descriptive Location fields are seeded on first create only (operator-owned thereafter). Inline `ehr_system` / `ehr_id` / `source_capture_id` have been dropped from `location`.

### Entity: `LocationEhrLink` (`location_ehr_link`) — shipped
- Columns: `id`, `slug`, `org_id`, `location_id` (FK → `location`), `ehr_system`, `ehr_id`, `source_capture_id` (FK → `cdr_source_capture`, nullable), per-link EHR snapshot (`ehr_name`, `ehr_updated_at`, `ehr_created_at`), `deactivated_at`, timestamps.
- **`UNIQUE (org_id, ehr_system, ehr_id)`**; **`INDEX (org_id, location_id)`** → `Location 1 ─── N LocationEhrLink`.

### Field ownership — DECIDED & implemented
- Identity/provenance on the link; descriptive fields on `location` are **operator-owned** after first-create seed from EHR.

### Sequencing
Done **before** Location field enhancements (`location-enhance`) so enhancement work builds on the corrected shape.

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

## Master data: Contacts & Vendors — DONE

People (owner/principal, primary contacts, vendor-side contacts) and vendor companies are **reusable records**, not re-typed strings. Shipped as:

- **`Contact`** — multipart name (`prefix`/`firstName`/`lastName`/`suffix`) with computed `displayName`, plus `email`, `phone`, `title`, `notes`; org-owned; soft-delete. Referenced by `org_operational_profile.owner_contact_id` / `primary_contact_id` and `vendor_contract.contact_id`.
- **`Vendor`** — `name`, `website`, `phone`, discrete address fields, `notes`, optional `default_contact_id` → Contact (`ON DELETE SET NULL`). Referenced by `vendor_contract.vendor_id`.
- APIs: `/api/contacts`, `/api/vendors` (CRUD, slug-addressed). **No dedicated feature key** — routers use `requireAnyFeatureOrOperator` on `operational.facilities.manage` / `operational.equipment.manage` (operators pass). **Web UI shipped** under flat Facilities nav.
- Helper: [`resolveMasterDataScopeOrgIds`](apps/api/src/services/masterData/resolveMasterDataScope.ts) — reused by consuming FK validation.

### Cross-org model — DECIDED (updated)
- Each row is **owned by one org** (`org_id`). No cross-org identity, dedup, or merge. Optional `identity_id` deferred (additive later).
- **Practice-group exception (read-elevation):** when the effective org is a member of a practice group (Network with `is_practice_group` + active `portfolio` edge), members can **list/get/assign** contacts and vendors owned by that Network. Writes (`create`/`patch`/`delete`) still only affect rows owned by `effectiveOrgId` — create shared rows by operating as the Network. Assignment/join rows stay member-owned and may reference Network-owned master rows (intentional cross-org FK).
- Sibling sharing outside practice groups remains out of scope. Re-parenting/cleanup when an org leaves a practice group is deferred.

Contacts & Vendors no longer block `OrgOperationalProfile` / `VendorContract` — those sessions should validate contact/vendor FKs against **visible scope**, not `org_id === effectiveOrgId`.

## Ops-task module (in v1, but after the core entities) — brand new, standalone

A **new** operational task/worklist system, explicitly unrelated to the existing `Workflow*` entities (those are external/patient-facing). Generic and polymorphic so any ops record can carry tasks:
- `ops_task`: `org_id`, polymorphic host (`host_type` tinyint + `host_id`), optional denormalized `location_id` for filtering, `title`, `description`, `status` (open/in-progress/done), `priority`, `due_date`, timestamps.
- `ops_task_assignee` (M:N to `user`) and `ops_task_comment` (author user, body, created_at).
- Per-record task panels plus aggregated location/practice worklist queries (renewal dates, calibration-due, license expirations become task sources later). Assignment respects the same feature gate + org context.

## Documents / attachments — S3 app-layer shipped; SharePoint deferred

S3 operational documents are implemented (polymorphic `document` entity, presigned upload/download, per-record panels + org registry). Infra posture: [docs/operational-documents-storage.md](../../docs/operational-documents-storage.md). Session plan: `.cursor/plans/operational_documents_s3_*.plan.md`.

Still deferred: SharePoint-exposed references for CRM/deal-pipeline documents, soft-delete hard purge / lifecycle, S3 additional checksums (SHA-256) on confirm.

## Sequencing & authorization notes

- Ship order: (1) ~~Location↔EHR link fix~~ **done**, (2) ~~Contacts & Vendors master data~~ **done** (with practice-group read-elevation), (3) ~~types/vocabularies + Location enhancements~~ **done** (location-only vocabs; structured hours; tenure+has_mortgage), (4) ~~OrgOperationalProfile~~ **done** (with contact FKs + visible-scope validation), (5) ~~Equipment~~ **done**, (6) ~~Contracts family~~ **done** (vendor/contact FKs; OEM out), (7) Ops-tasks — **next**, (8) ~~Documents (S3)~~ **done** (SharePoint/CRM still deferred).
- Note: original sequencing put Contacts after Location enhancements; they were pulled forward because they unblock profile/contracts and are independent of Location field work.
- Feature gating: facilities/equipment routes use existing `operational.*` keys. Contacts/Vendors have no dedicated key but are gated behind those same consuming features (`requireAnyFeatureOrOperator`); operators pass.
- All data access through `CrossOrgAccessResolver`/`X-Org-Context` where applicable; partner access via Support Service edges. Keep everything non-PHI/operational.
- HIPAA/workspace rules: us-east-2/us-west-2, S3 CMK, IAM roles only, no `_sandbox` in tests, synthetic fixtures only.
