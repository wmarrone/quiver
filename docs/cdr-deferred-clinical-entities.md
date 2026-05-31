# CDR — Deferred clinical entities (phase 2)

> Companion to [Clinical Data Repository — Architectural Reference](clinical-data-repository-architecture.md) and [Suno — CDR patient sync](suno-cdr-patient-sync.md).

## Activated in this slice

| Table                  | Migration                                                                                                               | Notes                                                                                                      |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `cdr_appointment_type` | [`1745645100008-CdrVisitAndAppointmentType.ts`](../apps/api/src/migrations/1745645100008-CdrVisitAndAppointmentType.ts) | Practice-global Suno appointment types; `quiver_appointment_type_key` reserved (NULL until SME vocabulary) |
| `cdr_visit`            | same                                                                                                                    | Suno `/v1/appointments/` windowed harvest; FKs to patient, location, provider, appointment type            |
| `cdr_patient_device`   | [`1745645100010-CdrPatientDevice.ts`](../apps/api/src/migrations/1745645100010-CdrPatientDevice.ts)                     | Suno `/v1/devices/` inventory + NOAH selection/fitting enrichment; `observed_at` for lifecycle             |
| `cdr_patient_measure`  | [`1745645100011-CdrPatientMeasure.ts`](../apps/api/src/migrations/1745645100011-CdrPatientMeasure.ts)                   | Suno NOAH sessions per patient; JSON-normalized captures; optional `visit_id` + `device_id` FKs            |
| `cdr_invoice`          | [`1745645100014-CdrInvoiceAndLineItem.ts`](../apps/api/src/migrations/1745645100014-CdrInvoiceAndLineItem.ts)           | Suno **Line Items report CSV** via `import_mechanism = batch_file` (not `api_harvest`)                     |
| `cdr_line_item`        | same                                                                                                                    | Synthetic line `ehr_id` with occurrence index; grouped invoice capture                                     |
| `cdr_payment`          | [`1745645100016-CdrPayment.ts`](../apps/api/src/migrations/1745645100016-CdrPayment.ts)                                 | Suno **Payments report CSV** via `batch_file`; optional FKs to invoice + line item                         |

Harvest cursors live in `org_ehr_connection.harvest_state` JSON ([`1745645100009-OrgEhrConnectionHarvestState.ts`](../apps/api/src/migrations/1745645100009-OrgEhrConnectionHarvestState.ts)):

- `appointments` — visit backfill / forward windows
- `patientMeasures` — round-robin NOAH batch cursor (`nextPatientId`, default 10 patients/run)

**Billing ingest is separate:** operator CSV upload on **Data file imports** (`POST …/import-billing-csv` and `POST …/import-payments-csv`). See [Import billing CSV](cdr-ingest-and-clinical-review-operations.md#import-billing-csv) and [Import payments CSV](cdr-ingest-and-clinical-review-operations.md#import-payments-csv).

## Still deferred

All phase-2 CDR fact tables are now live. The deferred migration stub [`1745645100004-CdrClinicalEntitiesPhase2.ts`](../apps/api/src/migrations/deferred/1745645100004-CdrClinicalEntitiesPhase2.ts) is a no-op; billing DDL moved to `1745645100014`.

Future work (not deferred tables): API-based billing harvest when Suno ships partner endpoints — see [Billing — path to API harvest](clinical-data-repository-architecture.md#billing--path-to-api-harvest).

## Phase 1 vs phase 2

| Phase  | Tables                                                                         | Status                        |
| ------ | ------------------------------------------------------------------------------ | ----------------------------- |
| **1**  | `cdr_ingestion_run`, `cdr_source_capture`, `cdr_patient`, `cdr_patient_policy` | Live                          |
| **2a** | `cdr_appointment_type`, `cdr_visit`                                            | Live                          |
| **2b** | `cdr_patient_device`, `cdr_patient_measure`                                    | Live (clinical harvest slice) |
| **2c** | `cdr_invoice`, `cdr_line_item`                                                 | Live (CSV `batch_file` v1)    |
| **2d** | `cdr_payment`                                                                  | Live (Payments CSV v1)        |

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
  subgraph phase2b [Phase 2b live]
    Dev[cdr_patient_device]
    Mea[cdr_patient_measure]
  end
  subgraph phase2c [Phase 2c live]
    Inv[cdr_invoice]
    Li[cdr_line_item]
  end
  Run --> Cap
  Cap --> Pat
  Pat --> Pol
  Cap --> ApptType
  Pat --> Vis
  ApptType --> Vis
  Pat --> Dev
  Pat --> Mea
  Vis --> Mea
  Dev --> Mea
  Pat --> Inv
  Inv --> Li
```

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
- `MEASURE_CLASSES`, `MEASURE_TYPES` — `cdr_patient_measure` (`AUDG`, `REMS`, `TYMP`, `SPCH`, `USLG`, …)
- `EAR_SIDES` — `cdr_patient_device.ear`
- Invoice status keys (`completed`, `ready_to_bill`, …) mapped from CSV in [`sunoInvoiceProjections.ts`](../apps/api/src/cdr/adapters/suno/sunoInvoiceProjections.ts); no `@quiver/types` vocabulary yet
- Future: `APPOINTMENT_TYPES` vocabulary + `cdr_appointment_type.quiver_appointment_type_key` mapping (pending SMEs)

## Further reading

- Full target design: [clinical-data-repository-architecture.md](clinical-data-repository-architecture.md)
- Suno sync: [suno-cdr-patient-sync.md](suno-cdr-patient-sync.md)
- Deferred entity folder (empty): [`apps/api/src/entities/deferred/README.md`](../apps/api/src/entities/deferred/README.md)
