---
name: Operating units and location tags
overview: Add two within-practice grouping primitives — a non-overlapping `operating_unit` partition of locations and overlapping `location_tag`s — then generalize the VCP Planner actuals path from a single location id to a location set so unit and tag rollups are exact, and surface both as filters and dashboards in IWMS.
todos:
  - id: types-layer
    content: "In packages/types/src: add api/operatingUnits.ts and api/locationTags.ts DTOs, schemas/operatingUnits.ts and schemas/locationTags.ts (strict Zod, no orgId), extend LocationResponse/Create/Patch with operatingUnitSlug and tagSlugs, extend VcpPlannerActualsQuery with operatingUnitSlug/tagSlug plus a scope metadata block on VcpPlannerActualsResponse, and update vcpPlanUnitScopeKey to emit org:{id}:ou:{id}. Export everything from index.ts."
    status: completed
  - id: migration-entities
    content: "Create migration 1745645100065: operating_unit table (org-scoped, slug, name, optional code, soft-delete), location_tag table, location_tag_assignment join (unique on tag+location, cascade delete), location.operating_unit_id nullable FK with index, and vcp_plan_unit.operating_unit_id nullable FK. Add OperatingUnit, LocationTag, LocationTagAssignment entities plus the new Location and VcpPlanUnit columns; register entities and the migration class in entities/index.ts and db/data-source.ts."
    status: completed
  - id: api-grouping-crud
    content: "Build /api/operating-units and /api/location-tags controllers and routers following locationController.ts: list/get/create/patch/delete, reads via resolveOpsScopeOrgIds carrying ownerOrgSlug, writes via resolveOpsWriteTarget, soft-delete, duplicate-slug 409, inline audit events. Gate with requireAnyFeatureOrOperator on operational.facilities.manage plus operational.equipment.manage; mount in app.ts. Reject assigning an operating unit that belongs to a different org than the location."
    status: completed
  - id: api-location-assignment
    content: "Extend locationController.ts to read, set, and clear operatingUnitSlug and tagSlugs (replace-semantics for tags), emitting LOCATION_UPDATED with the changed fields. Add an operatingUnit column to the locations bulk import: server-side resolution and validation in the import service, plus the field definition in apps/web/src/components/import/importConfigs/locations.ts."
    status: completed
  - id: vcp-actuals-set
    content: Generalize the planner actuals path from locationId to a location id set. Change GetActualsOptions and windowParams in vcpPlannerActualsService.ts, replace assertLocationInScope with a set-based assertLocationsInScope, convert the seven post-filter metric files from equality to set membership, convert the seven SQL-bind metric files from = ? to IN (?), and thread the set through vcpPatientCohortQueries.ts, countMembersAtLocation in vcpPatientOpportunityQueries.ts, and sumRollupLocationHoursForMonths in rptProviderHoursService.ts. Preserve the UNATTRIBUTED_LOCATION_ID = 0 sentinel behavior.
    status: completed
  - id: vcp-snapshot-merge
    content: Extend getActualsFromSnapshot in vcpPlannerMetricSnapshot.ts to load N location slices and fold them with mergePrimitives, requiring every member slice to be fresh and month-key aligned or returning a miss so the live path takes over. Keep the practice-slice path (-1) untouched. Populate the new scope metadata (kind, location count, unattributed exclusion) on both the snapshot and live responses.
    status: completed
  - id: vcp-controller-scope
    content: Extend vcpPlannerController.ts to accept operatingUnitSlug or tagSlug alongside locationId, reject combinations, resolve each to a location id set scoped to the practice rollup, and return 404 with a clear problem detail when a unit or tag is out of scope or resolves to zero locations.
    status: completed
  - id: vcp-plan-binding
    content: "Support operating-unit-bound plan units: extend resolveBinding in vcpPlanService.ts to validate operatingUnitId against the target org, emit the org:{id}:ou:{id} scope key, and keep the unique (plan_id, scope_key) guard. Add the binding picker to the add/edit unit dialog in VcpPlanStructureTree.tsx (currently label-only) and extend unitScopeLabel to render unit bindings."
    status: completed
  - id: vcp-planner-ui
    content: Add a scope picker to VcpPlannerView.tsx (Practice / operating unit / location / tag) and thread the selection through useVcpPlannerActuals.ts into the query key and request, since the hook currently sends only horizon. Surface the unattributed-exclusion disclosure when a unit or tag scope is active.
    status: completed
  - id: iwms-lens
    content: Extend OpsListContext in opsListContext.ts with operatingUnitSlug and tagSlug plus matchers, add the filters to OperationalLocationList, VendorContractList, OpsLicenseList, and EquipmentManagementView, add an operating-unit dashboard route mirroring routes/operational/practices/[slug].tsx with a nav entry via navRegistry.tsx and buildFeatureNavGroups, add operating-unit and tag controls to LocationForm.tsx, and add a needs-assignment signal in opsSignals.ts for locations with no operating unit.
    status: completed
  - id: api-client-hooks
    content: Add packages/api-client/src/operatingUnits.ts and locationTags.ts modules registered on ApiClient, plus apps/web/src/hooks/useOperatingUnits.ts and useLocationTags.ts following the useLocations.ts pattern with xOrgContext in the query keys and list invalidation on mutation.
    status: completed
  - id: tests
    content: Extend vcpPlannerSnapshotReconciliation.test.ts and vcpLocationAttributionReconciliation.test.ts to assert a two-location operating-unit rollup equals the sum of its members and that unit plus unattributed equals the practice total. Add IN-bind assertions for the seven SQL-filtered metric files (several have no location-filter test today, including close rate, new patient channel, repurchase rate, and TNS). Add controller tests for the new scope params and 404 paths, integration tests for the two new routers under QUIVER_INTEGRATION_DB=1, and update vcpPlanStatusTransitions.test.ts for the scope-key signature change.
    status: completed
  - id: docs
    content: "Update both mirrored copies (docs/ and apps/api/content/operator-docs/) of iwms-operations-and-portfolio-scoping.md and vcp-planner-data-and-attribution.md: insert operating unit into the location/practice/holding ladder, document tags as filter-only and non-reconciling and explicitly not bindable as a VCP plan unit (with the additive-double-count reason and the location-bound-units-in-a-group workaround), document the unattributed exclusion and the needs-assignment state for harvest-created locations, and record the deferred access-subdivision semantics including the accepted aggregate-versus-record residual."
    status: completed
isProject: false
---

# Operating units and location tags (within-practice grouping)

## Why this shape

One Suno instance pins AudHQ and Waterloo to a single practice org, so grouping must live *below* the practice. Quiver today has grouping only *above* it (Network / Portfolio / Holding via [resolveOpsScope.ts](apps/api/src/services/operational/resolveOpsScope.ts)), and the planner docs define the ladder as "practice = sum of locations" with nothing in between.

Two primitives, per the settled design:

- **`operating_unit`** — non-overlapping partition of a practice's locations. Because it is non-overlapping, membership is a single nullable FK on `location`, not a join table. This is what guarantees unit totals reconcile to the practice total.
- **`location_tag`** — overlapping, many-to-many, filter-only. Region and market are naming conventions, not schema.

```mermaid
flowchart TB
  org["Org (practice)"]
  ou1["operating_unit AudHQ"]
  ou2["operating_unit Waterloo"]
  locA["location A"]
  locB["location B"]
  locC["location C"]
  tag1["location_tag Ohio"]
  tag2["location_tag TPA pilot"]

  org --> ou1
  org --> ou2
  ou1 --> locA
  ou1 --> locB
  ou2 --> locC
  tag1 -.-> locA
  tag1 -.-> locC
  tag2 -.-> locB
  tag2 -.-> locC
```

Solid edges are the exclusive partition (reconciles); dotted edges are tags (may overlap, never presented as a reconciling rollup).

## Why the VCP half is cheap

Planner actuals are stored as **additive primitives per location slice** in `rpt_org_planner_metric_snapshot` (one row per location, plus a practice slice at `-1`), combined by a pure field-wise sum:

```209:216:apps/api/src/services/vcp/vcpPlannerPrimitives.ts
export function mergePrimitives(a: PlannerPrimitives, b: PlannerPrimitives): PlannerPrimitives {
  if (a.monthKeys.length !== b.monthKeys.length) {
    throw new Error('mergePrimitives: window length mismatch')
  }
  return {
    monthKeys: a.monthKeys,
    revenueCents: a.revenueCents + b.revenueCents,
```

Pooled rates (ATP, close rate) are stored as separate numerator/denominator counters and divided only in `assemblePlannerActuals`, so a subset sum is **exact, not approximate**. Attribution already assigns each patient to exactly one location per month, so unit totals reconcile.

Critically, **the nightly precompute in [precomputeVcpPlanner.ts](apps/api/src/services/vcp/precomputeVcpPlanner.ts) does not change.** Unit rollups are a read-time merge over slices that already exist.

## The real work: single id becomes a set

`getActualsFromSnapshot` today loads exactly one slice for location scope and never merges multiple, and 17 per-metric query files hard-code a single id. Generalizing to a set is mechanical but wide:

- **Post-filter files** (`.filter(row => row.locationId === params.locationId)`): revenue, unit, ATP, TPA economics, used provider hours, visit time, test appointment outcomes.
- **SQL-bind files** (`AND x.location_id = ?` becomes `IN (?)`): active database, active database decline, close rate, new patient channel, repurchase rate, TNS, opportunistic testing.
- **Delegated helpers**: `vcpPatientCohortQueries.ts`, `countMembersAtLocation` in `vcpPatientOpportunityQueries.ts`, and `sumRollupLocationHoursForMonths` in [rptProviderHoursService.ts](apps/api/src/services/rpt/rptProviderHoursService.ts).

Two sentinels must be preserved: `UNATTRIBUTED_LOCATION_ID = 0` (real bucket, addressable) and `PRACTICE_SLICE_LOCATION_ID = -1` (snapshot practice slice only).

## Two UI gaps that widen scope

Both discovered during research and both net-new, not retrofits:

- **The planner has no location picker.** [useVcpPlannerActuals.ts](apps/web/src/hooks/useVcpPlannerActuals.ts) sends only `{ horizon }` even though `VcpPlannerActualsQuery` already carries an optional `locationId`. A scope picker is required for AudHQ-vs-Waterloo-vs-consolidated views.
- **Plan units have no binding UI.** [VcpPlanStructureTree.tsx](apps/web/src/components/vcp/VcpPlanStructureTree.tsx) sends only `{ label, groupSlug }`; `targetOrgId` / `locationId` exist on the API type but no picker sets them. `unitScopeLabel` renders bindings read-only.

## Honesty requirements to build in, not bolt on

- **Unattributed data is excluded from unit and tag rollups**, so group totals will not sum to the practice total when the bucket is non-empty. Return scope metadata (kind, location count, unattributed exclusion) on the actuals response so the UI can disclose the delta rather than silently mislead.
- **Harvest creates locations automatically** — `CdrHarvestService` upserts Suno clinics into `location`, so new sites arrive with `operating_unit_id` null. Surface that as an explicit "needs assignment" signal in [opsSignals.ts](apps/web/src/components/operational/opsSignals.ts); never default silently in either direction.
- **Tags must never render next to a practice total** in a way implying the parts sum to the whole.
- **Tags are not a plan-unit binding target.** A plan unit may bind to an org, a location, or an operating unit — never a tag. Plan units are additive (`planBaseline` and `planTopLevers` sum across units), and because tags may overlap, two units bound to intersecting tags would double-count a shared location's targets. The unique `(plan_id, scope_key)` guard catches a repeated binding but cannot detect two distinct tags sharing a location, so the error would be silent. Tags scope **actuals reads and IWMS filters only**; the non-overlapping `operating_unit` is the sub-practice planning target. Authors who want a tag-shaped plan create one location-bound unit per member under a `VcpPlanGroup`, accepting hand-maintained membership.

## Deliberately deferred: access subdivision

Access today is purely org-scoped — `Principal` carries no location dimension, and `user_location` has never filtered a read. Making `operating_unit` an access boundary is the first intra-org row filter in the system, touching 43 files that scope by `effectiveOrgId`.

Settled semantics to record in docs now, build later as its own spec: operating unit narrows **non-clinical** surfaces only (IWMS, staff, planner actuals, financial dashboards); CDR clinical review and patient records stay practice-wide, because `cdr_patient` has no location (only a nullable `preferred_clinic_ehr_id`) and fragmenting a chart is clinically worse than not scoping it. Accepted residual: a unit manager with practice-wide chart access could tally another unit's activity record by record — impractical, inside one covered entity, and documented rather than discovered.

## Conventions to follow

- Migration `1745645100065` (current head is `1745645100064-ExternalCredential.ts`); register the class in both the import block and the `migrations` array of [data-source.ts](apps/api/src/db/data-source.ts), and export entities from [entities/index.ts](apps/api/src/entities/index.ts) plus the `entities` array.
- Indexes `IX_*` / `UQ_*`; org FK `ON DELETE RESTRICT ON UPDATE CASCADE`; `slug varchar(24)` with `@BeforeInsert` `generateSlug()`; soft-delete via `deactivated_at`.
- Operational scope pattern (not master-data): `resolveOpsScopeOrgIds` for reads, `resolveOpsWriteTarget` for writes, mirroring [locationController.ts](apps/api/src/controllers/locationController.ts).
- No new feature key. Authoring sits behind `operational.facilities.manage`; the planner reads behind the existing `vcp.planner`.
- Audit actions are inline literals: `OPERATING_UNIT_CREATED` / `_UPDATED` / `_DEACTIVATED`, and reuse `LOCATION_UPDATED` when assignment changes.
- Operator docs exist as **two mirrored copies** (`docs/` and `apps/api/content/operator-docs/`); both need the same edits.
