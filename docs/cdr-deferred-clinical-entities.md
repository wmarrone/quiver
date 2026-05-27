# CDR — Deferred clinical entities (phase 2)

> Companion to [Clinical Data Repository — Architectural Reference](clinical-data-repository-architecture.md) and [Suno — CDR patient sync](suno-cdr-patient-sync.md).

## Activated in this slice

| Table                  | Migration                                                                                                               | Notes                                                                                                      |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `cdr_appointment_type` | [`1745645100008-CdrVisitAndAppointmentType.ts`](../apps/api/src/migrations/1745645100008-CdrVisitAndAppointmentType.ts) | Practice-global Suno appointment types; `quiver_appointment_type_key` reserved (NULL until SME vocabulary) |
| `cdr_visit`            | same                                                                                                                    | Suno `/v1/appointments/` windowed harvest; FKs to patient, location, provider, appointment type            |

Harvest cursors for appointments live in `org_ehr_connection.harvest_state` JSON ([`1745645100009-OrgEhrConnectionHarvestState.ts`](../apps/api/src/migrations/1745645100009-OrgEhrConnectionHarvestState.ts)).

## Still deferred

| Table                 | PK     | `source_capture_id` | Notable columns                                                                                                            |
| --------------------- | ------ | ------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `cdr_patient_device`  | int    | nullable            | `serial_number`, `model`, `ear` (tinyint → `EAR_SIDES` in `@quiver/types`)                                                 |
| `cdr_invoice`         | bigint | **NOT NULL**        | `issued_at`; `total_amount_cents`, `currency` (default `USD`); money in **cents** (`bigint`)                               |
| `cdr_line_item`       | bigint | nullable            | `invoice_id` → `cdr_invoice`; denormalized `org_id`; `quantity` decimal(12,3); `unit_amount_cents`, `total_amount_cents`   |
| `cdr_patient_measure` | bigint | nullable            | `visit_id` → `cdr_visit` (nullable); `class_code`, `type_code` (char 4); `data` JSON; `data_schema_version`; `observed_at` |

DDL remains in [`apps/api/src/migrations/deferred/1745645100004-CdrClinicalEntitiesPhase2.ts`](../apps/api/src/migrations/deferred/1745645100004-CdrClinicalEntitiesPhase2.ts) (visit block removed — visit ships in `1745645100008`).

## Phase 1 vs phase 2

| Phase  | Tables                                                                         | Status                                    |
| ------ | ------------------------------------------------------------------------------ | ----------------------------------------- |
| **1**  | `cdr_ingestion_run`, `cdr_source_capture`, `cdr_patient`, `cdr_patient_policy` | Live                                      |
| **2a** | `cdr_appointment_type`, `cdr_visit`                                            | Live (this slice)                         |
| **2b** | `cdr_patient_device`, `cdr_invoice`, `cdr_line_item`, `cdr_patient_measure`    | Deferred migration + quarantined entities |

```mermaid
flowchart LR
  subgraph phase1 [Phase 1]
    Run[cdr_ingestion_run]
    Cap[cdr_source_capture]
    Pat[cdr_patient]
    Pol[cdr_patient_policy]
  end
  subgraph phase2a [Phase 2a live]
    ApptType[cdr_appointment_type]
    Vis[cdr_visit]
  end
  subgraph phase2b [Phase 2b deferred]
    Dev[cdr_patient_device]
    Inv[cdr_invoice]
    Li[cdr_line_item]
    Mea[cdr_patient_measure]
  end
  Run --> Cap
  Cap --> Pat
  Pat --> Pol
  Cap --> ApptType
  Pat --> Vis
  ApptType --> Vis
  Pat --> Dev
  Pat --> Inv
  Inv --> Li
  Pat --> Mea
  Vis --> Mea
```

## Activation checklist (remaining phase-2 tables)

1. Implement ingest (or manual UI) for the entity with a concrete EHR source.
2. Move [`apps/api/src/migrations/deferred/1745645100004-CdrClinicalEntitiesPhase2.ts`](../apps/api/src/migrations/deferred/1745645100004-CdrClinicalEntitiesPhase2.ts) to `apps/api/src/migrations/`; bump timestamp if newer migrations exist.
3. Register the migration class in [`apps/api/src/db/data-source.ts`](../apps/api/src/db/data-source.ts).
4. Move entity files from [`apps/api/src/entities/deferred/`](../apps/api/src/entities/deferred/) to `entities/`; export from `entities/index.ts`; add to `data-source` `entities` array.
5. Run `pnpm migration:run` in each environment.
6. Wire repository, `assertOrgEligibleForCdrWrite`, and audit writers using reserved actions in [`apps/api/src/audit/cdrAuditActions.ts`](../apps/api/src/audit/cdrAuditActions.ts).

Deferred migration create order: device → invoice → line_item → measure (measure FK references visit).

## Reserved audit actions

| Entity           | Actions                                                 |
| ---------------- | ------------------------------------------------------- |
| Appointment type | `cdr_appointment_type.create`, `.update`, `.deactivate` |
| Visit            | `cdr_visit.create`, `.update`, `.deactivate`            |
| Invoice          | `cdr_invoice.create`, `.update`, `.deactivate`          |
| Line item        | `cdr_line_item.create`, `.update`, `.deactivate`        |
| Device           | `cdr_patient_device.create`, `.update`, `.deactivate`   |
| Measure          | `cdr_patient_measure.create`, `.update`, `.deactivate`  |

## Type vocabulary (already in repo)

- `APPOINTMENT_STATUSES` — `cdr_visit.status` stores Quiver **string keys**; Suno integers map via `sunoAppointmentStatusToVisitStatusKey`
- `MEASURE_CLASSES`, `MEASURE_TYPES` — future `cdr_patient_measure`
- `EAR_SIDES` — future `cdr_patient_device.ear`
- Future: `APPOINTMENT_TYPES` vocabulary + `cdr_appointment_type.quiver_appointment_type_key` mapping (pending SMEs)

## Further reading

- Full target design: [clinical-data-repository-architecture.md](clinical-data-repository-architecture.md)
- Suno sync: [suno-cdr-patient-sync.md](suno-cdr-patient-sync.md)
- Quarantined entities: [`apps/api/src/entities/deferred/README.md`](../apps/api/src/entities/deferred/README.md)
