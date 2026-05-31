---
name: cdr visit harvest phase2
overview: Activate the deferred `cdr_visit` table, add a new `cdr_appointment_type` reference table, add Suno `/v1/appointments/` + `/v1/clinics/{id}/appointment-types/` adapters, and introduce a per-org `harvest_state` JSON cursor on `org_ehr_connection` so visit harvest does dual-window (forward catch-up + backward backfill) pulls under Suno's new mandatory `from_moment` constraint.
todos:
  - id: schema-activation
    content: Edit deferred phase-2 migration to drop the visit block; create `1745645100008-CdrVisitAndAppointmentType.ts` (cdr_appointment_type + cdr_visit); move `CdrVisit` out of deferred with new columns (scheduledEndAt, providerEhrUserId, ehrProviderId, appointmentTypeId, ehrAppointmentTypeId, ehrStatusCode, ehrOutcomeCode, notes, ehrUpdatedAt); add new `CdrAppointmentType` entity; register entities + migration.
    status: completed
  - id: harvest-state-column
    content: New migration `1745645100009-OrgEhrConnectionHarvestState.ts` adding a `harvest_state` JSON NULL column on `org_ehr_connection`; extend the `OrgEhrConnection` entity with the typed field.
    status: completed
  - id: audit-actions
    content: Add `cdr_appointment_type.create/.update/.deactivate` strings to `CDR_AUDIT_ACTIONS`.
    status: completed
  - id: suno-appointment-type-adapter
    content: Add `sunoAppointmentTypeHashRecipe.ts` + `sunoAppointmentTypeProjections.ts` (HH:MM:SS → seconds, raw general_type/patient_visibility) and re-export from adapter index.
    status: completed
  - id: suno-appointment-adapter
    content: Add `sunoAppointmentHashRecipe.ts` and `sunoAppointmentProjections.ts` (status-timeline parsing for started_at/ended_at, ehr_appointment_type_id extraction); re-export from adapter index.
    status: completed
  - id: suno-client
    content: Add a windowed `listAppointments({ fromMoment, toMoment, pageSize? })` iterator (requires `fromMoment`, threads ISO datetime params through pagination) and a bare-array `listAppointmentTypesForClinic(clinicEhrId)` helper to `SunoClient`; extend `paginate()` to accept extra query params.
    status: completed
  - id: harvest-state-helpers
    content: Add `harvestState.ts` helpers (Zod-validated parse + safe merge for the JSON shape) and `appointmentHarvestWindows.ts` (computes forward + backward windows from cursors, NOW, OVERLAP_DAYS, MAX_WINDOW_DAYS, EARLIEST_BACKFILL_EPOCH).
    status: completed
  - id: harvest-service
    content: Extend `HarvestKind`, `HARVEST_ORDER`, `KindCounts`, `hashForKind`, `iteratorForKind`, and `projectFactRow` to handle `appointment_type` (per-clinic iteration, practice-global dedup) and `visit` (windowed pull from forward + backward cursors, inline upsert of patient/location/provider/type from embedded payloads, skip-on-unresolvable-patient, per-window cursor advance, errors_summary visit_windows[] entry).
    status: completed
  - id: api-and-dto
    content: Extend `CdrPatientDetailResponse` with a `visits` array including `appointmentType` ref (PHI-gated notes / capture); load + project recent visits in `cdrPatientController.get`; extend `OrgEhrConnectionResponse` with `appointmentsHarvestState` (forwardThrough/backfillFrom/backfillCompletedAt + earliestBackfillEpoch).
    status: completed
  - id: web-visits-card
    content: Add `VisitsCard.tsx` to the patient detail view with location / provider / type name resolution (and color chip) and PHI-gated notes popover. Surface the appointments harvest state on the EHR connection panel ("Current through …", "History backfilled through …", or "Backfill complete").
    status: completed
  - id: tests
    content: Unit tests for appointment + appointment-type projections + hash recipes; `appointmentHarvestWindows` test covering first-ever-run, steady-state forward, backward backfill, epoch stop; harvest service tests for order, per-clinic appointment-type iteration with cross-clinic dedup, inline upsert, skip-on-unresolved-patient, cursor advance across two consecutive runs; integration tests asserting dedup + PHI gating on notes and that the second run only pulls the forward overlap window.
    status: completed
  - id: docs
    content: Update `docs/cdr-deferred-clinical-entities.md`, `docs/clinical-data-repository-architecture.md`, and `docs/suno-cdr-patient-sync.md` to reflect visit + appointment-type activation, the new 6-step harvest order, the new record-kind hash recipes, and the windowed appointment-harvest cursor model.
    status: completed
isProject: false
---

# CDR phase 2 — `cdr_visit` + `cdr_appointment_type` harvest from Suno

## Goals

- Activate [`cdr_visit`](apps/api/src/entities/deferred/CdrVisit.ts) and introduce a brand-new **`cdr_appointment_type`** reference table in this slice. `cdr_patient_device`, `cdr_invoice`, `cdr_line_item`, `cdr_patient_measure` stay in the deferred migration with no entity / adapter / route. Each gets its own activation slice later.
- Harvest order grows from 4 to 6: `clinic → ehr_user → appointment_type → patient → patient_policy → visit`.
- **Windowed appointment harvest under Suno's new constraint.** Suno's `/v1/appointments/` now **requires** `from_moment` (ISO-8601 datetime); if `to_moment` is omitted, `from_moment` must be within the last 180 days. We adopt a dual-window strategy per harvest run: a **forward catch-up window** from the last-known cursor to `now`, plus **one backward backfill chunk** stepping further into history. Cursors live in a per-org `harvest_state` JSON column on [`org_ehr_connection`](apps/api/src/entities/OrgEhrConnection.ts), forward-compatible to other kinds without further migrations. Single operator button ("Run sync now") drives both phases; steady state once history is complete = forward only.
- `cdr_appointment_type` is treated as **practice-global** even though Suno exposes it under `/v1/clinics/{clinic_id}/appointment-types/`. The harvest iterates the org's `location` rows to discover the endpoint URLs, but writes one row per `(org_id, ehr_system, ehr_id)` — identical payloads observed across clinics dedupe naturally via `cdr_source_capture`.
- Patient detail in Clinical Data Review starts showing recent visits with resolved provider, location, and appointment-type names.
- Existing reservations hold: `cdr_visit.create / .update / .deactivate` actions in [`CDR_AUDIT_ACTIONS`](apps/api/src/audit/cdrAuditActions.ts), `APPOINTMENT_STATUSES` keys in [`@quiver/types`](packages/types/src/appointmentStatuses.ts), `SUNO_APPOINTMENT_STATUS_BY_CODE` mapping in [`sunoCodeSets.ts`](apps/api/src/cdr/adapters/suno/sunoCodeSets.ts). New audit reservations `cdr_appointment_type.create / .update / .deactivate` are added in this slice.

## Appointment harvest cursor model

Stored in `org_ehr_connection.harvest_state` JSON, shaped so future kinds can adopt the same pattern without a migration:

```ts
type HarvestState = {
  appointments?: {
    /** Earliest moment whose appointments we have ingested. NULL = backfill never started. Advances backward (toward older). */
    backfillFromMoment: string | null
    /** Latest moment whose appointments we have ingested. NULL = forward never started. Advances forward to `now` each run. */
    forwardThroughMoment: string | null
    /** Set once `backfillFromMoment <= EARLIEST_BACKFILL_EPOCH`; later runs skip the backward phase. */
    backfillCompletedAt: string | null
  }
  // Reserved for future kinds (patients, policies, …) — none populated in this slice.
}
```

### Constants

| Name                       | Default   | Notes                                                                                                          |
| -------------------------- | --------- | -------------------------------------------------------------------------------------------------------------- |
| `MAX_WINDOW_DAYS`          | 180       | Hard cap to comply with Suno's no-`to_moment` rule and to keep response sizes bounded when `to_moment` is set. |
| `FORWARD_OVERLAP_DAYS`     | 14        | The forward window starts `forwardThroughMoment − OVERLAP_DAYS` to catch edits to recently-touched rows.       |
| `EARLIEST_BACKFILL_EPOCH`  | `now - 5y` | Backward backfill stops once `backfillFromMoment <= EARLIEST_BACKFILL_EPOCH`. Configurable per-env via `SUNO_APPOINTMENT_BACKFILL_EARLIEST_EPOCH`. |

### Per-run window computation (pure function `computeAppointmentHarvestWindows`)

```mermaid
flowchart TD
  Start([Start visit kind]) --> Check{forwardThrough<br/>= null?}
  Check -->|yes: first ever run| First["Pull one 180d window:<br/>from = now - 180d<br/>to = now<br/>Then set both cursors<br/>(forwardThrough = now, backfillFrom = now - 180d)"]
  Check -->|no| Forward["Forward window(s):<br/>from = forwardThrough - 14d<br/>to = now<br/>chunked at &le;180d if needed"]
  Forward --> BackCheck{backfillCompletedAt<br/>set?}
  BackCheck -->|yes| Done([No backward chunk])
  BackCheck -->|no| Backward["One backward window:<br/>from = max(backfillFrom - 180d, EPOCH)<br/>to = backfillFrom<br/>If from = EPOCH, set backfillCompletedAt = now"]
  Backward --> Done2([Run windows in order])
  First --> Done3([Run window])
```

Per-window dedup is identical to today (`cdr_source_capture` UNIQUE on `(org_id, ehr_system, ehr_record_kind, ehr_record_id, hash_version, payload_hash)`). Overlap days are intentional; duplicate captures cost one `ON DUPLICATE KEY UPDATE` per row.

### Cursor advance (atomic per window)

- After a window completes successfully (full pagination iterated, no fatal error), the corresponding cursor is moved.
- A failed window (Suno error after retries) does **not** advance the cursor. The same window is re-pulled next run — cheap because dedup absorbs the repeat.
- `cdr_ingestion_run.errors_summary.appointment_windows[]` records each `{ from, to, phase: 'forward' | 'backward', seen, written, status }` for ops debugging.

## Column shape for `cdr_visit`

Three buckets, called out in advance per your ask. Columns that already exist in [the deferred entity](apps/api/src/entities/deferred/CdrVisit.ts) are marked **(existing)**; everything else is new in this slice.

### Quiver-normalized (no prefix)

| Column                      | Type                                                    | Source                                                  | Notes                                                                                                                                          |
| --------------------------- | ------------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                        | `bigint` PK                                             | —                                                       | (existing)                                                                                                                                     |
| `org_id`                    | `int` FK→`org`                                          | run                                                     | (existing)                                                                                                                                     |
| `slug`                      | `varchar(24)`                                           | `BeforeInsert`                                          | (existing)                                                                                                                                     |
| `patient_id`                | `int` FK→`cdr_patient`                                  | resolved                                                | (existing)                                                                                                                                     |
| `location_id`               | `int` FK→`location` NULL                                | resolved via `(org_id, ehr_system, clinic.id)`          | (existing)                                                                                                                                     |
| `provider_ehr_user_id`      | `int` FK→`cdr_ehr_user` NULL `ON DELETE SET NULL`       | resolved via `(org_id, ehr_system, staff_member.id)`    | **new**                                                                                                                                        |
| `appointment_type_id`       | `int` FK→`cdr_appointment_type` NULL `ON DELETE SET NULL` | resolved via `(org_id, ehr_system, type.id)`          | **new**                                                                                                                                        |
| `source_capture_id`         | `bigint` FK→`cdr_source_capture` NOT NULL               | upsert                                                  | (existing)                                                                                                                                     |
| `scheduled_at`              | `datetime(3)` NULL                                      | Suno `start_moment`                                     | (existing) — semantics clarified: this is the scheduled window start, not actual arrival                                                       |
| `scheduled_end_at`          | `datetime(3)` NULL                                      | Suno `end_moment`                                       | **new** — separates scheduled window from actual realized times                                                                                |
| `started_at`                | `datetime(3)` NULL                                      | `min(statuses[].created_at where value=5 (Arrived))`    | (existing) — populated only when the timeline carries an Arrived event                                                                         |
| `ended_at`                  | `datetime(3)` NULL                                      | `min(statuses[].created_at where value=99 (Completed))` | (existing) — populated only when the timeline carries a Completed event                                                                        |
| `status`                    | `varchar(20)` NULL                                      | `sunoAppointmentStatusToVisitStatusKey(payload.status)` | (existing) — stores Quiver string key (`confirmed`, `completed`, …)                                                                            |
| `notes`                     | `text` NULL                                             | Suno `notes`                                            | **new** — PHI-adjacent free text; gated through the same `principal.canAccessPhi` rules as `raw_payload` (see [§ API](#phase-e--api-and-dtos)) |
| `deactivated_at`            | `datetime(3)` NULL                                      | Suno `is_active === false` (or derived `cancelled`)     | (existing)                                                                                                                                     |
| `created_at` / `updated_at` | `datetime(3)`                                           | TypeORM                                                 | (existing)                                                                                                                                     |

### Vendor-discrete `ehr_*`

| Column                      | Type                                                       | Source                                                                                                                                                          |
| --------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ehr_system`                | `tinyint unsigned` NULL                                    | run                                                                                                                                                             |
| `ehr_id`                    | `varchar(128)` NULL, UNIQUE `(org_id, ehr_system, ehr_id)` | Suno `id`                                                                                                                                                       |
| `ehr_provider_id`           | `varchar(128)` NULL                                        | `staff_member.id` — kept alongside `provider_ehr_user_id` so a visit can render the source id even if the staff member wasn't pre-harvested                     |
| `ehr_appointment_type_id`   | `varchar(40)` NULL                                         | Suno `type.id` — kept alongside `appointment_type_id` for the same reason (denormalized source id; survives `cdr_appointment_type` lookup misses)               |
| `ehr_status_code`           | `tinyint unsigned` NULL                                    | raw Suno `status` integer (`99`, `7`, …) — preserves origin even when the key map can't resolve                                                                 |
| `ehr_outcome_code`          | `tinyint unsigned` NULL                                    | raw Suno `outcome` integer                                                                                                                                      |
| `ehr_updated_at`            | `datetime(3)` NULL                                         | `updated_at` / `modified_at`                                                                                                                                    |

Note: `ehr_appointment_type_name` is **no longer** stored on `cdr_visit` — the appointment-type name lives on `cdr_appointment_type.name` and is reached via JOIN on `appointment_type_id`. If the type lookup fails, the visit's `ehr_appointment_type_id` still records the source id.

### Raw-payload-only (no `cdr_visit` column)

Stays inside `cdr_source_capture.raw_payload` until a real use case promotes it.

- `statuses[]` history array (transitions other than first `arrived` / `completed`)
- `referral_source` block (+ its `children`)
- `rescheduled_appointment_id`, `needs_reschedule`, `physician_referral`, `is_opportunity`
- `should_notify`, `notification_method`, `allow_overlap`, `source`, `schedule`, `extra`, `title`
- `start_date_display`, `start_time`, `end_time` (UI display strings — `start_moment`/`end_moment` are the canonical times)
- Embedded `patient`, `clinic`, `staff_member`, `type` objects (we resolve these to FKs; the originals stay in the capture for round-tripping)

## Column shape for `cdr_appointment_type` (new table)

### Quiver-normalized

| Column                         | Type                                                  | Source                                                                                                                                                                                          |
| ------------------------------ | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                           | `int` PK                                              | —                                                                                                                                                                                               |
| `org_id`                       | `int` FK→`org` `RESTRICT`                             | run                                                                                                                                                                                             |
| `slug`                         | `varchar(24)` UNIQUE                                  | `BeforeInsert`                                                                                                                                                                                  |
| `source_capture_id`            | `bigint` FK→`cdr_source_capture` NOT NULL `RESTRICT`  | upsert                                                                                                                                                                                          |
| `name`                         | `varchar(255)` NOT NULL                               | Suno `name` (e.g. `Test & Evaluation, Existing`)                                                                                                                                                |
| `color`                        | `char(7)` NULL                                        | Suno `color` (CSS hex like `#7ed321`) — kept normalized because the UI renders a chip with this color                                                                                           |
| `default_duration_seconds`     | `int unsigned` NULL                                   | parsed from Suno `default_duration` (`HH:MM:SS`)                                                                                                                                                |
| `is_web_schedule`              | `tinyint(1)` NOT NULL DEFAULT 0                       | Suno `is_web_schedule`                                                                                                                                                                          |
| `quiver_appointment_type_key`  | `varchar(40)` NULL                                    | **reserved** — the future Quiver-standardized appointment-type vocabulary key. Stays NULL until the SME list lands and the mapping is populated; see [§ Future mapping](#future-quiver-appointment-type-vocabulary). |
| `deactivated_at`               | `datetime(3)` NULL                                    | reserved for future Suno soft-delete; no current Suno signal                                                                                                                                    |
| `created_at` / `updated_at`    | `datetime(3)`                                         | TypeORM                                                                                                                                                                                         |
| `ehr_updated_at`               | `datetime(3)` NULL                                    | `updated_at` / `modified_at` if Suno provides it later                                                                                                                                          |

### Vendor-discrete `ehr_*`

| Column                       | Type                                                       | Source                                                                                            |
| ---------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `ehr_system`                 | `tinyint unsigned` NULL                                    | run                                                                                               |
| `ehr_id`                     | `varchar(128)` NULL, UNIQUE `(org_id, ehr_system, ehr_id)` | Suno `id`                                                                                         |
| `ehr_general_type`           | `tinyint unsigned` NULL                                    | raw Suno `general_type` (1/2/3/4/99/100) — no Quiver vocabulary in v1; preserved for analytics    |
| `ehr_patient_visibility`     | `tinyint unsigned` NULL                                    | raw Suno `patient_visibility` (tinyint) — no Quiver vocabulary in v1                              |

### Raw-payload-only (no `cdr_appointment_type` column)

Stays in `cdr_source_capture.raw_payload` until a use case promotes it.

- `ws_title`, `ws_description`, `ws_configuration` (web-scheduler config)
- `is_clinic_schedule`, `limit_to_appointment_blocks` (scheduling-grid flags)

**Practice-global assumption (documented).** Identical Suno `id` observed in multiple clinics is treated as the same type. The capture row hashes only the *type payload* (not the surrounding clinic context), so cross-clinic copies of the same definition collapse into one `cdr_source_capture` row and one `cdr_appointment_type` row via `UNIQUE (org_id, ehr_system, ehr_id)`. If a future Suno change makes the same id semantically different per clinic, this is an open follow-up — caller would need to upgrade the schema to `(org_id, ehr_system, location_id, ehr_id)`.

## Future Quiver appointment-type vocabulary

Vendor appointment types are practice-configurable free text — every Suno practice can name them whatever they want (`"Test & Evaluation, Existing"`, `"QTC Block"`, `"Lunch Block"`, `"Hear.com Test & Dispense"`). For analytics and cross-practice operations we'll want a closed Quiver vocabulary (e.g. `hearing_test`, `dispense`, `follow_up`, `cerumen_removal`, `admin_block`, …) — that list is **pending from SMEs**.

This slice **reserves the schema and the projection seam** so the mapping can land later as a pure-data change with no migration:

- The column `cdr_appointment_type.quiver_appointment_type_key varchar(40) NULL` is added now and stays NULL on every row in this slice.
- The index `(org_id, quiver_appointment_type_key)` ships now to support future "show all hearing tests for this org" queries.
- The projection (`projectCdrAppointmentTypeFromSunoV1`) does **not** attempt to derive a Quiver key from Suno's `general_type` or `name` — leaving the field NULL is the explicit signal that the row has not yet been mapped.

When the SME list arrives:

1. Add `packages/types/src/appointmentTypes.ts` mirroring the [`APPOINTMENT_STATUSES`](packages/types/src/appointmentStatuses.ts) shape (`{ key, name, description }` per entry, `APPOINTMENT_TYPE_BY_KEY`, `isAppointmentTypeKey`).
2. Decide between per-row mapping (operator/SME assigns `quiver_appointment_type_key` to each existing `cdr_appointment_type` row via a small admin UI or batch script) vs. derived mapping (one-time conversion from `(ehr_system, ehr_general_type, name)` heuristics). Per-row is the recommended path because Suno's `general_type` is too coarse and per-practice naming varies.
3. Backfill `quiver_appointment_type_key` on existing rows.
4. Optionally extend the projection to **suggest** a default mapping for new vendor types (e.g. by `general_type` → `key` heuristic) which the operator can confirm or override.
5. The `cdr_appointment_type.update` reserved audit action ([`CDR_AUDIT_ACTIONS`](apps/api/src/audit/cdrAuditActions.ts)) covers the mapping write path with no further reservation needed.

Out-of-scope here: the vocabulary itself, the mapping UI / script, the suggestion heuristic. Only the column, index, and seam are added in this slice.

## Dataflow

```mermaid
flowchart LR
  Run([CdrIngestionRun start]) --> Clinic[1 clinic]
  Clinic --> EhrUser[2 ehr_user]
  EhrUser --> ApptType[3 appointment_type]
  ApptType --> Patient[4 patient]
  Patient --> Policy[5 patient_policy]
  Policy --> Visit[6 visit windowed]
  Visit --> Finish([Finalize: persist cursors + visit_windows summary])

  ApptType --> IterLocs["iterate already-harvested locations<br/>for this org, call<br/>/v1/clinics/{ehr_id}/appointment-types/<br/>(bare array per clinic)"]

  Visit --> Windows["computeAppointmentHarvestWindows<br/>(harvest_state, now, constants)<br/>=> ordered forward + optional backward chunk"]
  Windows --> ForEach["for each window:<br/>client.listAppointments({fromMoment, toMoment})<br/>then dedup + project + advance cursor"]

  ForEach --> ResolvePatient["resolve patient<br/>by (org_id, ehr_system, patient.id)"]
  ForEach --> ResolveLoc["resolve location<br/>by (org_id, ehr_system, clinic.id)"]
  ForEach --> ResolveProv["resolve provider<br/>by (org_id, ehr_system, staff_member.id)"]
  ForEach --> ResolveType["resolve appointment_type<br/>by (org_id, ehr_system, type.id)"]
  ResolvePatient -->|missing & embedded| InlinePatient[inline upsert cdr_patient]
  ResolveLoc -->|missing & embedded| InlineLoc[inline upsert location]
  ResolveProv -->|missing & embedded| InlineProv[inline upsert cdr_ehr_user]
  ResolveType -->|missing & embedded| InlineType[inline upsert cdr_appointment_type]
```

Reference resolution mirrors the existing policy → patient inline-upsert pattern in [`CdrHarvestService.projectFactRow`](apps/api/src/services/cdr/CdrHarvestService.ts). If a patient cannot be resolved even after inline attempt the visit is skipped (`counts.visit.skipped++`); missing location/provider/type degrade to NULL on the visit row but the visit is still written (`ehr_appointment_type_id` still records the source id).

## Implementation outline

### Phase A — Schema activation

1. **Edit** [`apps/api/src/migrations/deferred/1745645100004-CdrClinicalEntitiesPhase2.ts`](apps/api/src/migrations/deferred/1745645100004-CdrClinicalEntitiesPhase2.ts): remove the `CREATE TABLE cdr_visit` block and its `DROP TABLE` in `down()`. The four remaining deferred tables (`cdr_patient_device`, `cdr_invoice`, `cdr_line_item`, `cdr_patient_measure`) stay; `cdr_patient_measure`'s `FK_cdr_patient_measure_visit` already points at `cdr_visit(id)` and continues to work since visit ships first. Header comment updated to reflect the smaller scope.
2. **New migration** [`apps/api/src/migrations/1745645100008-CdrVisitAndAppointmentType.ts`](apps/api/src/migrations/1745645100008-CdrVisitAndAppointmentType.ts) — single migration, two `CREATE TABLE` statements (appointment_type first, then visit referencing it):
   - **`cdr_appointment_type`** with all columns from the table above (including the reserved `quiver_appointment_type_key`). Indexes:
     - `UNIQUE (slug)`, `UNIQUE (org_id, ehr_system, ehr_id)` (multiple NULL `ehr_id` allowed)
     - `(org_id, deactivated_at)`, `(org_id, created_at)` (tenant-leading list keys)
     - `(org_id, quiver_appointment_type_key)` — ships unused; will drive "all hearing-test types for this org" reads once the SME vocabulary lands
     - FKs: `org` `RESTRICT`, `cdr_source_capture` `RESTRICT`
   - **`cdr_visit`** with the column shape above. Indexes:
     - `UNIQUE (slug)`, `UNIQUE (org_id, ehr_system, ehr_id)`
     - `(org_id, deactivated_at)`, `(org_id, created_at)`
     - `(org_id, patient_id, scheduled_at DESC)` — drives "recent visits for this patient"
     - `(org_id, location_id)`, `(org_id, provider_ehr_user_id)`, `(org_id, appointment_type_id)`
     - FKs: `org` `RESTRICT`, `cdr_patient` `RESTRICT`, `location` `SET NULL`, `cdr_ehr_user` `SET NULL` on `provider_ehr_user_id`, `cdr_appointment_type` `SET NULL` on `appointment_type_id`, `cdr_source_capture` `RESTRICT`
   - `down()` drops in reverse FK order (visit, then appointment_type).
3. **New migration** [`apps/api/src/migrations/1745645100009-OrgEhrConnectionHarvestState.ts`](apps/api/src/migrations/1745645100009-OrgEhrConnectionHarvestState.ts) — `ALTER TABLE org_ehr_connection ADD COLUMN harvest_state json NULL`. Down drops the column. Kept separate from the visit/appointment-type table creation because the cursor model is a generic addition that future kinds will also use.
4. **New entity** [`apps/api/src/entities/CdrAppointmentType.ts`](apps/api/src/entities/CdrAppointmentType.ts) mirroring [`CdrEhrUser`](apps/api/src/entities/CdrEhrUser.ts) (FK to `Org` + `CdrSourceCapture`, `@BeforeInsert setSlugIfEmpty`).
5. **Move + extend** [`apps/api/src/entities/deferred/CdrVisit.ts`](apps/api/src/entities/deferred/CdrVisit.ts) → `apps/api/src/entities/CdrVisit.ts` with the new columns (`scheduledEndAt`, `providerEhrUserId`, `appointmentTypeId`, `ehrProviderId`, `ehrAppointmentTypeId`, `ehrStatusCode`, `ehrOutcomeCode`, `notes`, `ehrUpdatedAt`). Add `@ManyToOne` relations to `CdrEhrUser` and `CdrAppointmentType`.
6. **Extend** [`apps/api/src/entities/OrgEhrConnection.ts`](apps/api/src/entities/OrgEhrConnection.ts) with `@Column({ type: 'json', nullable: true, name: 'harvest_state' }) harvestState!: HarvestState | null` typed against the `HarvestState` shape exported from `@quiver/types`.
7. Re-export new entities from [`apps/api/src/entities/index.ts`](apps/api/src/entities/index.ts); add to `entities` + `migrations` arrays in [`apps/api/src/db/data-source.ts`](apps/api/src/db/data-source.ts).
8. Update [`apps/api/src/entities/deferred/README.md`](apps/api/src/entities/deferred/README.md) to drop visit from the quarantine list.

### Phase B — Audit reservations

In [`apps/api/src/audit/cdrAuditActions.ts`](apps/api/src/audit/cdrAuditActions.ts) add a new sibling block alongside `ehrUser` / `patient`:

```ts
appointmentType: {
  create: 'cdr_appointment_type.create',
  update: 'cdr_appointment_type.update',
  deactivate: 'cdr_appointment_type.deactivate',
},
```

Existing `visit.*` strings stay as-is (already reserved).

### Phase C — Suno adapters

Under [`apps/api/src/cdr/adapters/suno/`](apps/api/src/cdr/adapters/suno/):

**Appointment type** (mirrors `sunoClinic*`):

- **`sunoAppointmentTypeHashRecipe.ts`** — `SUNO_APPOINTMENT_TYPE_V1_HASH_VERSION = 1`. Allowlist: `id`, `name`, `color`, `default_duration`, `general_type`, `is_web_schedule`, `patient_visibility`, `is_clinic_schedule`, `limit_to_appointment_blocks`, `ws_title`, `ws_description`, `ws_configuration` (canonicalized). Excluded: nothing currently — type payload is small and the user-supplied sample shows no obvious noise fields. Reuses `canonicalizeJson`.
- **`sunoAppointmentTypeProjections.ts`**:
  - `projectCdrAppointmentTypeFromSunoV1(payload): Partial<CdrAppointmentType>` — fills `ehrId`, `name`, `color`, `defaultDurationSeconds`, `isWebSchedule`, `ehrGeneralType`, `ehrPatientVisibility`. **Does not** set `quiverAppointmentTypeKey` — the SME-driven mapping is deferred (see [§ Future mapping](#future-quiver-appointment-type-vocabulary)); the field stays NULL on every harvested row.
  - `parseHmsToSeconds("HH:MM:SS"): number | null` helper for `default_duration` (returns `null` for invalid input; e.g. `"01:00:00"` → `3600`, `"00:15:00"` → `900`).

**Appointment** (mirrors `sunoPatient*`):

- **`sunoAppointmentHashRecipe.ts`** — `SUNO_APPOINTMENT_V1_HASH_VERSION = 1`. Allowlist (top-level keys): `id`, `start_moment`, `end_moment`, `status`, `statuses` (canonicalized: only `{value, created_at}` per entry, sorted by `created_at`), `type` (pruned to `{id}` only — the rest is captured under `cdr_appointment_type`), `patient` (pruned to `{id}`), `clinic` (pruned to `{id}`), `staff_member` (pruned to `{id}`), `notes`, `outcome`, `is_opportunity`, `needs_reschedule`, `rescheduled_appointment_id`. Reuses `canonicalizeJson`. Excluded: `start_date_display`, `start_time`, `end_time`, `status_display`, `referral_source.children`, `should_notify`, `notification_method`, `allow_overlap`, `source`, `extra`.
- **`sunoAppointmentProjections.ts`**:
  - `projectCdrVisitFromSunoAppointmentV1(payload): Partial<CdrVisit>` — returns the visit row **without** resolved FKs; the harvest service fills `patientId` / `locationId` / `providerEhrUserId` / `appointmentTypeId` after lookup.
  - Helpers: `extractSunoAppointmentPatientEhrId`, `extractSunoAppointmentClinicEhrId`, `extractSunoAppointmentProviderEhrId`, `extractSunoAppointmentTypeEhrId`. Mirror [`extractSunoPolicyPatientEhrId`](apps/api/src/cdr/adapters/suno/sunoPatientProjections.ts).
  - Status-timeline parsing: scan `payload.statuses` for first entry with `value === 5` → `startedAt`, first with `value === 99` → `endedAt`; both fall back to `null` when absent.
  - `status` column: `sunoAppointmentStatusToVisitStatusKey(payload.status)` (already exported from [`sunoCodeSets.ts`](apps/api/src/cdr/adapters/suno/sunoCodeSets.ts)).
  - `ehrStatusCode` / `ehrOutcomeCode`: raw integer when present.

Re-export everything from [`apps/api/src/cdr/adapters/suno/index.ts`](apps/api/src/cdr/adapters/suno/index.ts).

### Phase D — Suno client

In [`SunoClient.ts`](apps/api/src/cdr/adapters/suno/SunoClient.ts):

**Extend `paginate()`** to accept an `extraQuery: Record<string, string>` argument that is merged into the initial request URL. Subsequent pages follow the `next` link verbatim — Suno's pagination preserves the original query params on its `next` URL, so we never need to re-stamp them.

**Windowed appointments iterator** (required `fromMoment`, optional `toMoment`):

```ts
async *listAppointments(params: {
  fromMoment: Date
  toMoment?: Date
  pageSize?: number
}): AsyncIterable<unknown> {
  const extra: Record<string, string> = {
    from_moment: params.fromMoment.toISOString(),
  }
  if (params.toMoment != null) extra.to_moment = params.toMoment.toISOString()
  yield* this.paginate('/v1/appointments/', params.pageSize, extra)
}
```

The Suno 180-day rule is enforced one layer up by `computeAppointmentHarvestWindows` (see Phase F); the client itself accepts any pair of `Date`s and reports Suno's 4xx if a caller violates the rule. ISO format: `Date.prototype.toISOString()` produces `YYYY-MM-DDTHH:mm:ss.sssZ` (UTC, with `Z`) which Suno's docs accept as a valid ISO-8601 datetime — the example offset format `-04:00` in the spec is illustrative, not required.

**Bare-array appointment-type helper** (one GET per clinic, no pagination):

```ts
async listAppointmentTypesForClinic(clinicEhrId: string): Promise<unknown[]> {
  const url = this.buildUrl(`/v1/clinics/${encodeURIComponent(clinicEhrId)}/appointment-types/`)
  const data = await this.requestJson<unknown>(url)
  if (!Array.isArray(data)) {
    throw new SunoClientError(
      `Expected appointment-types array, got ${typeof data}`,
      400,
      sunoRequestContextFromUrl(url),
    )
  }
  return data
}
```

`listAppointmentTypesForClinic` deliberately returns a `Promise<unknown[]>` (not an async iterator) because the endpoint is a bare array — there is no `next` cursor and the per-clinic type list is small (sample shows ~36 entries). Same `requestJson` retry/backoff as paginated calls.

### Phase E — Harvest-state helpers

Two pure modules under [`apps/api/src/services/cdr/`](apps/api/src/services/cdr/) keep the windowing logic testable in isolation:

**`harvestState.ts`** — `HarvestState` shape + parse/merge helpers:

- Define `HarvestState` and `AppointmentsHarvestState` types in [`packages/types/src/cdr/harvestState.ts`](packages/types/src/cdr/harvestState.ts) with Zod schemas; re-export from `@quiver/types`.
- `parseHarvestState(raw: unknown): HarvestState` — defensive parse with Zod; unknown shape returns `{}`. Tolerant to forward-compatible additions (e.g. future `patients` key).
- `mergeAppointmentsState(current: HarvestState | null, patch: Partial<AppointmentsHarvestState>): HarvestState` — immutable merge that preserves unknown sibling keys (so a future kind's state added by another process isn't clobbered).

**`appointmentHarvestWindows.ts`** — pure window-computation function used by the harvest service:

```ts
export type AppointmentWindow = {
  fromMoment: Date
  toMoment: Date
  phase: 'forward' | 'backward'
}

export type AppointmentHarvestPlan = {
  windows: AppointmentWindow[]
  /** State to persist if every window completes successfully. */
  nextStateAfterAllSuccess: AppointmentsHarvestState
}

export function computeAppointmentHarvestWindows(params: {
  current: AppointmentsHarvestState | undefined
  now: Date
  maxWindowDays?: number          // default 180
  forwardOverlapDays?: number     // default 14
  earliestBackfillEpoch: Date     // env-configurable; default now − 5y
}): AppointmentHarvestPlan
```

Rules implemented in `computeAppointmentHarvestWindows` (test surface):

1. If `current.forwardThroughMoment == null` (first ever run): emit one window `[now − 180d, now]` phase `forward`. `nextStateAfterAllSuccess = { forwardThroughMoment: now, backfillFromMoment: now − 180d, backfillCompletedAt: null }`.
2. Else, emit a **forward window** `[max(forwardThrough − overlap, now − maxWindow), now]`. (Forward windows are always ≤180d by construction because forward catch-up tail latency is small in steady state. If the cursor is somehow ancient, the window is capped at 180d and the rest will be filled by subsequent runs.)
3. **Backward chunk** (only when `backfillCompletedAt == null` and `backfillFromMoment != null` and `backfillFromMoment > earliestBackfillEpoch`): emit `[max(backfillFrom − 180d, epoch), backfillFrom]` phase `backward`. If `from === epoch`, set `nextStateAfterAllSuccess.backfillCompletedAt = now`.
4. `nextStateAfterAllSuccess.forwardThroughMoment` is always `now`.
5. `nextStateAfterAllSuccess.backfillFromMoment` is the **earliest** moment touched (either the backward window's `from` or, on first ever run, the forward window's `from`).
6. Windows are returned in **execution order**: forward first (fresh data prioritized), then backward.

This separation lets tests cover every cursor edge case without spinning up the harvest service.

### Phase F — Harvest service

In [`CdrHarvestService.ts`](apps/api/src/services/cdr/CdrHarvestService.ts):

1. Extend `HarvestKind = 'clinic' | 'ehr_user' | 'appointment_type' | 'patient' | 'patient_policy' | 'visit'` and `HARVEST_ORDER = ['clinic', 'ehr_user', 'appointment_type', 'patient', 'patient_policy', 'visit']`.
2. Extend `KindCounts` / `emptyKindCounts()` for both new kinds.
3. `hashForKind('appointment_type', payload)` → `hashSunoAppointmentTypeV1Payload`; `hashForKind('visit', payload)` → `hashSunoAppointmentV1Payload`.
4. **Appointment-type iterator is special** (per-clinic URL, but practice-global write semantics). `iteratorForKind` returns a normal async iterator for clinic/ehr_user/patient/etc., but for `'appointment_type'` we introduce a new path:

   ```ts
   private async *iterateAppointmentTypes(org: Org, client: SunoClient): AsyncIterable<unknown> {
     const locations = await this.deps.dataSource.getRepository(Location).find({
       where: { orgId: org.id, ehrSystem: org.ehrSystem!, deactivatedAt: IsNull() },
       select: { id: true, ehrId: true },
     })
     for (const loc of locations) {
       if (loc.ehrId == null) continue
       const types = await client.listAppointmentTypesForClinic(loc.ehrId)
       for (const t of types) yield t
     }
   }
   ```

   The capture dedup key (`UNIQUE (org_id, ehr_system, 'appointment_type', ehr_id, hash_version, payload_hash)`) collapses identical payloads from different clinics into one capture row; the fact-row upsert via `UNIQUE (org_id, ehr_system, ehr_id)` on `cdr_appointment_type` collapses different-payload-but-same-id observations into one row (last-write-wins on the most recent definition).

5. **Visit kind is windowed.** Replace the simple `for await (const payload of client.listAppointments())` with a custom `harvestVisitKind(org, run, connection, client, counts)` that:

   ```ts
   private async harvestVisitKind(
     org: Org,
     run: CdrIngestionRun,
     connection: OrgEhrConnection,
     client: SunoClient,
     counts: KindCounts,
   ): Promise<{ windows: AppointmentWindowResult[]; nextState: AppointmentsHarvestState }> {
     const current = parseHarvestState(connection.harvestState).appointments
     const plan = computeAppointmentHarvestWindows({
       current,
       now: new Date(),
       earliestBackfillEpoch: getSunoAppointmentBackfillEarliestEpoch(),
     })

     const windowResults: AppointmentWindowResult[] = []
     let cursorState = { ...(current ?? {}) } as AppointmentsHarvestState

     for (const window of plan.windows) {
       let windowSeen = 0
       let windowWritten = 0
       try {
         for await (const payload of client.listAppointments({
           fromMoment: window.fromMoment,
           toMoment: window.toMoment,
         })) {
           counts.visit.seen++
           windowSeen++
           // …practice match, capture upsert, project fact row, inline-upsert references…
           if (wasNew) {
             counts.visit.written++
             windowWritten++
           }
         }
         // Window succeeded — advance the matching cursor.
         if (window.phase === 'forward') {
           cursorState.forwardThroughMoment = window.toMoment.toISOString()
         } else {
           cursorState.backfillFromMoment = window.fromMoment.toISOString()
           if (window.fromMoment <= getSunoAppointmentBackfillEarliestEpoch()) {
             cursorState.backfillCompletedAt = new Date().toISOString()
           }
         }
         windowResults.push({ ...window, seen: windowSeen, written: windowWritten, status: 'ok' })
       } catch (e) {
         windowResults.push({ ...window, seen: windowSeen, written: windowWritten, status: 'failed', error: serializeError(e) })
         // Do not advance the cursor for this window. Break or continue depending on policy.
         throw e // Surface to the kind-level catch so other kinds still finalize, matching today's partial-failure semantics.
       }
     }

     return { windows: windowResults, nextState: cursorState }
   }
   ```

   - Per-window cursor advance happens **before** moving to the next window so a mid-run failure on the backward chunk doesn't undo forward progress.
   - The per-window `try/catch` re-throws so the existing `kindErrors[]` plumbing in `executeHarvestBackground` records the failure and the run finishes with `status = 'partial'`.
   - On successful completion of the visit kind, the finalize block writes `connection.harvest_state = mergeAppointmentsState(connection.harvestState, cursorState)` inside the same transaction that updates `last_sync_at` / `last_sync_run_id` / `last_sync_status`.
   - The `windowResults` array is written into `cdr_ingestion_run.errors_summary.appointment_windows`.

6. New `projectFactRow` branches:

   **`'appointment_type'`**:
   - Project via `projectCdrAppointmentTypeFromSunoV1`.
   - Call `upsertFact(manager, CdrAppointmentType, ...)` (reuses the existing fact-row helper).
   - Optional audit on `wasNew`: `CDR_AUDIT_ACTIONS.appointmentType.create`.

   **`'visit'`** (called from the window loop above for each payload):
   - Project via `projectCdrVisitFromSunoAppointmentV1`.
   - Resolve `patient` by `(orgId, ehrSystem, patientEhrId)` → if missing and `payload.patient` present and `practiceIdMatches`, inline-upsert via existing `projectCdrPatientFromSunoV1`.
   - Resolve `location` by `(orgId, ehrSystem, clinicEhrId)` → if missing and `payload.clinic` present, inline-upsert via `projectLocationFromSunoClinicV1` + `upsertHarvestLocation`.
   - Resolve `provider` (`CdrEhrUser`) by `(orgId, ehrSystem, providerEhrId)` → if missing and `payload.staff_member` present, inline-upsert via `projectCdrEhrUserFromSunoV1`.
   - Resolve `appointmentType` (`CdrAppointmentType`) by `(orgId, ehrSystem, typeEhrId)` → if missing and `payload.type` present, inline-upsert via `projectCdrAppointmentTypeFromSunoV1`.
   - If patient resolution fails, increment `counts.visit.skipped` and return `false`. Missing location / provider / appointment_type stay NULL on the row.
   - Otherwise `upsertFact(manager, CdrVisit, ..., { ...partial, patientId, locationId, providerEhrUserId, appointmentTypeId })`.
   - Optional audit on `wasNew`: `CDR_AUDIT_ACTIONS.visit.create`.

7. **Env config** ([`apps/api/src/config/env.ts`](apps/api/src/config/env.ts)): add `getSunoAppointmentBackfillEarliestEpoch(): Date` reading `SUNO_APPOINTMENT_BACKFILL_EARLIEST_EPOCH` (ISO datetime); default `now - 5 years` computed at process start.

### Phase G — API and DTOs

- **Extend** [`packages/types/src/api/cdrPatients.ts`](packages/types/src/api/cdrPatients.ts):
  - New `CdrAppointmentTypeRef = { slug, name, color, defaultDurationSeconds }`.
  - New `CdrPatientVisitItem` shape: `{ slug, scheduledAt, scheduledEndAt, startedAt, endedAt, status, ehrStatusCode, ehrOutcomeCode, location: CdrPatientClinicRef | null, provider: CdrPatientProviderRef | null, appointmentType: CdrAppointmentTypeRef | null, ehrAppointmentTypeId: string | null, notes: string | null, latestCapture: CdrSourceCaptureSummary | null }`. `notes` and `latestCapture.rawPayload` are PHI — present only when `rawPayloadAccess === 'granted'`.
  - Add `visits: CdrPatientVisitItem[]` to `CdrPatientDetailResponse`. Initial cap: 50 most-recent (`ORDER BY scheduled_at DESC, slug DESC`). Pagination deferred — when a patient exceeds 50 the UI shows a "Showing 50 most recent" footer.
- **Extend** [`packages/types/src/api/orgEhrConnections.ts`](packages/types/src/api/orgEhrConnections.ts):
  - Add `appointmentsHarvestState: { forwardThroughMoment: string | null, backfillFromMoment: string | null, backfillCompletedAt: string | null, earliestBackfillEpoch: string } | null` to `OrgEhrConnectionResponse`. `earliestBackfillEpoch` is included so the UI can render progress (e.g. "12 of 60 months backfilled") without depending on env config.
  - The recent-runs list item in `OrgEhrConnectionRunSummary` already carries `errors_summary` JSON; surface a small `appointmentWindows: AppointmentWindowResult[] | null` field projected out of `errors_summary` so the panel can show per-window detail without parsing raw JSON.
- **Extend** [`cdrPatientController.get`](apps/api/src/controllers/cdrPatientController.ts) with a `CdrVisit` query + batch loads of `Location`, `CdrEhrUser`, and `CdrAppointmentType` (`findBy({ id: In([...]) })` — same pattern as existing capture batch load). Strip `notes` when `canPhi === false`.
- **Extend** [`orgEhrConnectionController`](apps/api/src/controllers/) to project `harvest_state` into `appointmentsHarvestState` on the GET response (no separate route).
- **API client** ([`packages/api-client/src/`](packages/api-client/src/)): no new route; `getPatient` and `getOrgEhrConnection` typings pick up the new fields automatically via DTO regeneration.

### Phase H — Web

- Add [`apps/web/src/components/clinicalReview/PatientDetail/VisitsCard.tsx`](apps/web/src/components/clinicalReview/PatientDetail/VisitsCard.tsx): table of `scheduled_at`, type name (with a `color` swatch rendered from `appointmentType.color`), status badge, location.name, provider.fullName, default duration (derived from `defaultDurationSeconds`). Notes rendered as a popover when PHI access is granted. Render after `PoliciesCard` in [`PatientDetailView.tsx`](apps/web/src/components/clinicalReview/PatientDetailView.tsx).
- **Surface harvest state** on [`EhrConnectionPanel.tsx`](apps/web/src/components/admin/orgs/EhrConnectionPanel.tsx). Below the existing status row (`Token`, `Last test`, `Last sync`), add an "Appointments harvest" row with three states:
  - First-ever run not done: `Not yet harvested.`
  - In progress: `Current through {forwardThroughMoment, relative}. History backfilled through {backfillFromMoment, absolute date} ({months covered}/{months to epoch}).`
  - Backfill complete: `Current through {forwardThroughMoment, relative}. Full history backfilled to {earliestBackfillEpoch}.`
- The recent-runs table grows a small expandable cell for visit-kind runs showing the `appointmentWindows[]` entries (`from → to`, `phase`, `seen/written`, `status`).
- The patient list page does not change.

### Phase I — Tests

- **Unit** under [`apps/api/src/cdr/adapters/suno/__tests__/`](apps/api/src/cdr/adapters/suno/__tests__/):
  - `sunoAppointmentTypeHashRecipe.test.ts` — uses the user-supplied appointment-types sample; allowlist stability, identical payload re-hash is stable, two appointment types with same id but different colors hash differently.
  - `sunoAppointmentTypeProjections.test.ts` — `parseHmsToSeconds("01:00:00") === 3600`, `parseHmsToSeconds("00:15:00") === 900`, invalid inputs → null; `general_type === 100` (web-scheduler auto-created) preserved on `ehr_general_type`; **`quiverAppointmentTypeKey` is NEVER set by the projection** (regression test against accidentally deriving it from `general_type` or `name`).
  - `sunoAppointmentHashRecipe.test.ts` — allowlist stability, `statuses[]` canonicalization (reorder by created_at), status_display / referral noise removed.
  - `sunoAppointmentProjections.test.ts` — uses real records from `_sandbox/hub-api-responses/appointments_list.json`: status mapping (99 → `completed`, 7 → `rescheduled`, 3 → `canceled`), `startedAt` from `value=5` event, `endedAt` from `value=99` event, `ehrAppointmentTypeId` extraction from `type.id`, `notes` pass-through.
  - `SunoClient.test.ts` extension — `listAppointments` requires `fromMoment`, threads `from_moment`/`to_moment` query params through the first page request, pagination preserves them via the `next` link (mocked).
- **Pure-function tests** under [`apps/api/src/services/cdr/__tests__/`](apps/api/src/services/cdr/__tests__/):
  - `appointmentHarvestWindows.test.ts` — covers (a) first-ever run produces one 180d forward window with cursors initialized correctly, (b) steady-state run with `forwardThrough = now - 1h` produces a tight forward window plus one backward chunk, (c) `backfillFromMoment` already at `earliestBackfillEpoch` ⇒ no backward window emitted and `backfillCompletedAt` set, (d) the planned `nextStateAfterAllSuccess.backfillFromMoment` is the earlier of all windows touched.
  - `harvestState.test.ts` — `parseHarvestState` tolerates unknown sibling keys; `mergeAppointmentsState` preserves them.
- **Service**: extend `CdrHarvestService.test.ts` to assert:
  - `HARVEST_ORDER` is exactly `['clinic', 'ehr_user', 'appointment_type', 'patient', 'patient_policy', 'visit']`.
  - Appointment-type harvest iterates each `location` for the org and calls `listAppointmentTypesForClinic` per `ehr_id`; same type id observed from two clinics produces one `cdr_appointment_type` row and one `cdr_source_capture` row (cross-clinic dedup).
  - Locations without `ehr_id` are skipped in the iterator (no spurious requests).
  - **Two consecutive runs**: first run with `harvest_state = NULL` calls `listAppointments` with `fromMoment ≈ now-180d`, advances cursors to `{ forwardThroughMoment: now1, backfillFromMoment: now1 - 180d }`. Second run a small wall-clock interval later calls `listAppointments` with `fromMoment ≈ now1 - 14d` (forward overlap) **and** a second call with the next backward 180d chunk; final `backfillFromMoment` is `now1 - 360d`.
  - **Failed window does not advance cursor**: when the backward window's `listAppointments` throws after retries, `harvest_state.backfillFromMoment` is unchanged, but the forward window's `forwardThroughMoment` is still committed if it ran first and succeeded.
  - **Backfill stop**: when `backfillFromMoment - 180d <= earliestBackfillEpoch`, the next run emits a clipped backward window ending exactly at the epoch and sets `backfillCompletedAt`. Subsequent runs emit no backward window.
  - Visit harvest inline-upserts an embedded patient/clinic/staff/type when not pre-existing.
  - Visit skipped (`counts.visit.skipped++`) when patient unresolvable.
  - Provider/location/appointment_type stay NULL when their embedded payload is absent but visit is still written.
  - `wasNew` dedup behavior unchanged across kinds.
- **Integration** ([`tests/integration/cdr/harvest.test.ts`](tests/integration/cdr/harvest.test.ts)): seed Suno fixtures including clinics, appointment types (under two different clinics with overlapping ids), and appointments. Run twice. Assert `counts.appointment_type.written` reflects unique-by-id count, `counts.visit.written` increases on the second run only by the new-window-only count, second-run capture rows for already-seen appointments collapsed via dedup (no new captures), `cdr_visit` rows have correct FK resolution to `cdr_appointment_type`, `harvest_state.appointments` cursors advance on each run, and the `clinicalReview.test.ts` PHI gating on notes still holds.

### Phase J — Docs

- Update [`docs/cdr-deferred-clinical-entities.md`](docs/cdr-deferred-clinical-entities.md): visit moves from the phase-2 list to "activated"; new `cdr_appointment_type` row added to a small "Reference data introduced this slice" section, with a note that `quiver_appointment_type_key` ships reserved-but-unused pending the SME vocabulary; phase-2 deferred list narrows to device / invoice / line_item / measure. Note the deferred migration was edited to drop the visit block.
- Update [`docs/suno-cdr-patient-sync.md`](docs/suno-cdr-patient-sync.md) and [`docs/clinical-data-repository-architecture.md`](docs/clinical-data-repository-architecture.md):
  - Add `appointment → cdr_visit` and `appointment_type → cdr_appointment_type` record kinds, hash recipes, projection tables.
  - Document the per-clinic iteration for appointment-types and the practice-global dedup contract (with the caveat about future per-clinic divergence).
  - Update the harvest-order diagram from 4 steps to 6.
  - **New section** "Appointment harvest windowing": Suno's `from_moment` requirement and the 180-day rule, the dual-window strategy, the `harvest_state` JSON shape (presented as forward-compatible to future kinds), constants (`MAX_WINDOW_DAYS`, `FORWARD_OVERLAP_DAYS`, `EARLIEST_BACKFILL_EPOCH`), per-window cursor advance, and the failure-doesn't-advance contract.
- Update [`docs/cdr-ingest-and-clinical-review-operations.md`](docs/cdr-ingest-and-clinical-review-operations.md) (the operator runbook): explain how to read the appointments harvest row on the EHR connection panel, and that hitting "Run sync now" repeatedly is the supported way to advance backfill.
- Update [`README.md`](README.md) if the visits surface is called out under Clinical data.

## Out of scope (explicit)

- `cdr_patient_device`, `cdr_invoice`, `cdr_line_item`, `cdr_patient_measure` activation — each gets its own follow-up slice.
- Manual UI entry of visits or appointment types (`mechanism = manual_ui`).
- Scheduled / nightly harvest runs (button-only here; same as today's slice).
- Windowed harvest for **other kinds** (patients, policies, etc.) — only appointments adopt the cursor model in this slice; the `harvest_state` JSON shape is reserved-but-unused for future kinds.
- A dedicated "Backfill more history" button / endpoint — single "Run sync now" drives both phases in this slice.
- `rescheduled_appointment_id` → FK promotion on `cdr_visit`.
- Per-clinic divergence model for appointment types (`location_id` on the table, or a junction table) — flagged as a follow-up if Suno's data ever requires it.
- The **Quiver-standardized appointment-type vocabulary itself** — the closed list of keys, the per-row mapping UI / batch script, the suggestion heuristic from Suno `general_type`. Only the `quiver_appointment_type_key` column, its index, and the projection seam are added in this slice; values stay NULL until SMEs deliver the list.
- Quiver vocabularies for `general_type` and `patient_visibility` — kept as raw `ehr_*` columns until a second vendor justifies a normalization.
- Visit / appointment-type list / search endpoints beyond the per-patient embed.
- Editing visit or appointment-type fields, deactivating manually.
