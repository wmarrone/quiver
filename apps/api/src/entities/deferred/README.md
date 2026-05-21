# Deferred CDR entities (phase 2)

TypeORM entity classes for `cdr_visit`, `cdr_invoice`, `cdr_line_item`, `cdr_patient_device`, and `cdr_patient_measure`. They are **not** registered in `data-source.ts` and are **not** exported from `entities/index.ts` until the phase-2 migration runs.

When activating: move these files back to `entities/`, export them, register `CdrClinicalEntitiesPhase2` from `migrations/deferred/`, and run migrations.
