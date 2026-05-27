# Deferred CDR entities (phase 2)

TypeORM entity classes for `cdr_invoice`, `cdr_line_item`, `cdr_patient_device`, and `cdr_patient_measure`. They are **not** registered in `data-source.ts` and are **not** exported from `entities/index.ts` until each activation slice runs.

`cdr_visit` and `cdr_appointment_type` were activated in migration `1745645100008-CdrVisitAndAppointmentType`.

When activating the remaining tables: move entity files back to `entities/`, export them, register `CdrClinicalEntitiesPhase2` from `migrations/deferred/`, and run migrations.
