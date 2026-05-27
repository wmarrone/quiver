# CDR — Deferred clinical entities (phase 2)

> Companion to [Clinical Data Repository — Architectural Reference](clinical-data-repository-architecture.md) and [Suno Hub — CDR patient sync](suno-hub-cdr-patient-sync.md).

## Why deferred

The first production slice is **Suno patient ingest** (provenance + `cdr_patient` + `cdr_patient_policy`). Visits, billing, devices, and audiologic measures have no adapters or ingest paths yet. Appointments are explicitly deferred in the Suno sync doc (nested scheduling → `cdr_visit` later).

Phase 1 migration: [`apps/api/src/migrations/1745645100001-CdrInitialSchema.ts`](../apps/api/src/migrations/1745645100001-CdrInitialSchema.ts).

## Phase 1 vs phase 2

| Phase | Tables                                                                                   | Status                                          |
| ----- | ---------------------------------------------------------------------------------------- | ----------------------------------------------- |
| **1** | `cdr_ingestion_run`, `cdr_source_capture`, `cdr_patient`, `cdr_patient_policy`           | Registered migration + active TypeORM entities  |
| **2** | `cdr_patient_device`, `cdr_visit`, `cdr_invoice`, `cdr_line_item`, `cdr_patient_measure` | DDL in deferred migration; entities quarantined |

```mermaid
flowchart LR
  subgraph phase1 [Phase 1]
    Run[cdr_ingestion_run]
    Cap[cdr_source_capture]
    Pat[cdr_patient]
    Pol[cdr_patient_policy]
  end
  subgraph phase2 [Phase 2]
    Dev[cdr_patient_device]
    Vis[cdr_visit]
    Inv[cdr_invoice]
    Li[cdr_line_item]
    Mea[cdr_patient_measure]
  end
  Run --> Cap
  Cap --> Pat
  Pat --> Pol
  Pat --> Dev
  Pat --> Vis
  Pat --> Inv
  Inv --> Li
  Pat --> Mea
  Vis --> Mea
```

## Per-table summary (phase 2)

| Table                 | PK     | `source_capture_id` | Notable columns                                                                                                                 |
| --------------------- | ------ | ------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `cdr_patient_device`  | int    | nullable            | `serial_number`, `model`, `ear` (tinyint → `EAR_SIDES` in `@quiver/types`)                                                      |
| `cdr_visit`           | bigint | **NOT NULL**        | `location_id` → `location` (nullable; same table as Suno-harvested clinics); `scheduled_at`, `started_at`, `ended_at`, `status` |
| `cdr_invoice`         | bigint | **NOT NULL**        | `issued_at`; `total_amount_cents`, `currency` (default `USD`); money in **cents** (`bigint`)                                    |
| `cdr_line_item`       | bigint | nullable            | `invoice_id` → `cdr_invoice`; denormalized `org_id`; `quantity` decimal(12,3); `unit_amount_cents`, `total_amount_cents`        |
| `cdr_patient_measure` | bigint | nullable            | `visit_id` → `cdr_visit` (nullable); `class_code`, `type_code` (char 4); `data` JSON; `data_schema_version`; `observed_at`      |

Shared conventions (all phase-2 fact tables): `org_id`, `slug`, `ehr_system`, `ehr_id`, `deactivated_at`, `created_at`, `updated_at`; `UNIQUE (org_id, ehr_system, ehr_id)` when `ehr_id` is non-null.

**Manual capture rule** (from architecture doc): `visit` and `invoice` require a capture row on create; `device`, `measure`, and `line_item` allow null `source_capture_id` for lightweight edits.

**Measure model:** `class_code` = clinical purpose (DIAG, VERI, …); `type_code` = modality (AUDG, TYMP, …); `data` = normalized Quiver JSON (not the same as `cdr_source_capture.raw_payload`). See `MEASURE_CLASSES` and `MEASURE_TYPES` in `@quiver/types`.

## Activation checklist

1. Implement ingest (or manual UI) for the entity with a concrete EHR source.
2. Move [`apps/api/src/migrations/deferred/1745645100004-CdrClinicalEntitiesPhase2.ts`](../apps/api/src/migrations/deferred/1745645100004-CdrClinicalEntitiesPhase2.ts) to `apps/api/src/migrations/`; bump timestamp if newer migrations exist.
3. Register the migration class in [`apps/api/src/db/data-source.ts`](../apps/api/src/db/data-source.ts).
4. Move entity files from [`apps/api/src/entities/deferred/`](../apps/api/src/entities/deferred/) to `entities/`; export from `entities/index.ts`; add to `data-source` `entities` array.
5. Run `pnpm migration:run` in each environment.
6. Wire repository, `assertOrgEligibleForCdrWrite`, and audit writers using reserved actions in [`apps/api/src/audit/cdrAuditActions.ts`](../apps/api/src/audit/cdrAuditActions.ts).

Create order in the deferred migration: device → visit → invoice → line_item → measure (measure FK references visit).

## Reserved audit actions (tables not migrated yet)

| Entity    | Actions                                                |
| --------- | ------------------------------------------------------ |
| Visit     | `cdr_visit.create`, `.update`, `.deactivate`           |
| Invoice   | `cdr_invoice.create`, `.update`, `.deactivate`         |
| Line item | `cdr_line_item.create`, `.update`, `.deactivate`       |
| Device    | `cdr_patient_device.create`, `.update`, `.deactivate`  |
| Measure   | `cdr_patient_measure.create`, `.update`, `.deactivate` |

Constants live in `CDR_AUDIT_ACTIONS` — do not remove; use when phase-2 tables go live.

## Type vocabulary (already in repo)

These ship in `@quiver/types` without phase-2 tables:

- `MEASURE_CLASSES`, `MEASURE_TYPES` — `cdr_patient_measure` columns
- `EAR_SIDES` — `cdr_patient_device.ear`
- `APPOINTMENT_STATUSES` — `cdr_visit.status` stores Quiver **string keys** (e.g. `confirmed`); Suno appointment `status` integers map via `sunoAppointmentStatusToVisitStatusKey`
- `CONTACT_RELATIONSHIPS` — for future emergency / responsible-party columns (distinct from `POLICYHOLDER_RELATIONSHIPS`)
- `EHR_SYSTEMS`, `CDR_IMPORT_MECHANISMS` — used by provenance and all fact rows

## Further reading

- Full target design: [clinical-data-repository-architecture.md](clinical-data-repository-architecture.md)
- Foundation plan (historical): [`.cursor/plans/clinical_cdr_foundation_bb04e58c.plan.md`](../.cursor/plans/clinical_cdr_foundation_bb04e58c.plan.md)
- Quarantined entities: [`apps/api/src/entities/deferred/README.md`](../apps/api/src/entities/deferred/README.md)
