---
name: Clinical CDR foundation
overview: Add the org-scoped `cdr_*` MySQL schema (TypeORM + migration) with a two-level provenance model, shared `@quiver/types` enums for EHR vendors and import mechanisms, and two documentation files mirroring the identity docs split.
todos:
  - id: types-enums
    content: Add EHR_SYSTEMS, CDR_IMPORT_MECHANISMS, MEASURE_CLASSES (DIAG/VERI/VALI/SCRN/MNTR), MEASURE_TYPES (AUDG/SPCH/TYMP/OAES/REMS/PROM), and EAR_SIDES (left/right/bilateral) vocabularies to packages/types (ORG_TYPES-style maps; 4-char codes for measure class/type); export from index.ts; add type guards
    status: completed
  - id: migration-cdr
    content: Author additive migration creating cdr_ingestion_run, cdr_source_capture (with payload_hash + hash_version dedup key + last_seen_at/seen_count + archived_at/archive_uri columns), and the seven clinical tables with org_id everywhere, datetime(3), bigint PKs on high-volume tables, FKs, composite indexes (including class_code/type_code/observed_at on measure), conditional uniqueness on (org_id, ehr_system, ehr_id), and cdr_patient_measure with class_code/type_code char(4) + data JSON + data_schema_version
    status: completed
  - id: entities-cdr
    content: Add TypeORM entities (slug BeforeInsert, org/parent relations, json column on capture, bigint cents on invoice/line_item money columns, decimal(12,3) on cdr_line_item.quantity); wire entities + migration in data-source.ts and entities/index.ts
    status: completed
  - id: practice-guard
    content: Add a small repository/service guard that rejects writes to any cdr_* table when the target org is not isPracticeOrgTypeCode; document it as the single enforcement seam
    status: completed
  - id: audit-actions
    content: Reserve cdr_* audit action strings (create/update/delete/import_run) in the existing audit_log writers so CDR mutations are logged consistently with identity actions
    status: completed
  - id: docs-cdr
    content: Write clinical-data-repository-architecture.md (includes ingest-time dedup section, archival lifecycle to S3, HIPAA retention note) + clinical-data-repository-operations.md; link from README under a Clinical data section and fix the migrations-path typo in README
    status: completed
  - id: optional-itest
    content: Optional integration test for one CDR unique constraint and the org-mismatch guard, gated on QUIVER_INTEGRATION_DB=1
    status: completed
isProject: false
---

# Clinical Data Repository (CDR) — base schema and documentation

Establishes the first slice of the CDR: tables, identifiers, provenance model, type vocabulary, enforcement seam, and two docs. No REST routes, SPA, parsers, or vendor adapters in this slice. The earlier `.cursor/plans/bad_clinical_oms_import_*.plan.md` is **discarded** and not referenced here.

## Goals

- **Org isolation, every row.** Every `cdr_*` row carries a NOT NULL `org_id` with FK to [`org`](apps/api/src/entities/Org.ts) (`ON DELETE RESTRICT`, `ON UPDATE CASCADE`). Composite indexes lead with `org_id` so single-tenant queries hit a covering prefix.
- **Practice-only.** CDR data is only valid for org types **Audiology Practice** (`aud_practice`) and **ENT Practice** (`ent_practice`). The DB does not enforce this (consistent with how `is_hipaa_ce` is handled today); a single repository/service guard reuses [`isPracticeOrgTypeCode`](packages/types/src/userRoles.ts) at every CDR write boundary and is the documented seam.
- **Public IDs are slugs, never numeric IDs.** Integer/bigint PK + 24-char `slug` via [`generateSlug`](packages/types/src/slug.ts) and `@BeforeInsert` (mirrors [`Org`](apps/api/src/entities/Org.ts), [`User`](apps/api/src/entities/User.ts), [`Location`](apps/api/src/entities/Location.ts)). The numeric `id` is internal-only; URLs, API responses, exports, audit `details` payloads all use `slug`. Documented as a hard rule.
- **Naming convention.**
  - Quiver-normalized columns use neutral names with no prefix.
  - Vendor-native discrete columns use **`ehr_*`** to make non-standardized origin obvious.
  - **Don't repeat the table's entity in column names.** When a column name would echo the singular noun already in the table name, drop the redundant word. So `cdr_patient.ehr_id` (not `ehr_patient_id`), `cdr_visit.ehr_id`, `cdr_patient_measure.class_code` and `.type_code` (not `measure_class_code`). The lone exception is `cdr_source_capture.ehr_record_id` — "record" is the generic concept that table represents, not the specific entity, so the qualifier carries meaning.
- **Provenance is a separate concern.** A two-level provenance model lives in dedicated tables and is referenced from fact rows. See [§ Provenance model](#provenance-model).
- **Authoritative EHR list.** A typed vocabulary in [`packages/types`](packages/types/src/) (mirroring [`ORG_TYPES`](packages/types/src/orgTypes.ts)) covers Suno, CounselEAR, Blueprint, Sycle. New vendors are added in one place; nothing in services or migrations should string-match `'suno'`.

## Provenance model

Two tables, both `cdr_*`, both `org_id`-scoped:

- **`cdr_ingestion_run`** — one row per file upload, scheduled API harvest, or manual ingestion session. Carries `ehr_system` (nullable for purely manual sessions), `import_mechanism` (`batch_file` / `api_harvest` / `manual_ui`), `source_ref` (file name, URL, screen identifier), `started_at`, `finished_at`, `status` (e.g. `running` / `succeeded` / `partial` / `failed`), counts (`records_seen`, `records_written`, `records_skipped`), `errors_summary` JSON, `actor_user_id` (nullable FK to [`user`](apps/api/src/entities/User.ts) for manual triggers).
- **`cdr_source_capture`** — one row per **unique payload version** of a source record. Carries `org_id`, `first_run_id` (FK to `cdr_ingestion_run`, NOT NULL — the run that first introduced this payload), `last_run_id` (FK, the most recent run that observed it), `ehr_system` (nullable for manual), `ehr_record_kind` (varchar — `patient`, `appointment`, etc., for round-trip reasoning), `ehr_record_id` (varchar, nullable), `payload_hash` `char(64)` NOT NULL (sha-256 hex over **canonicalized** JSON — sorted keys, fixed number formatting — to avoid spurious diffs from key reordering), `raw_payload` JSON nullable (nullable because archived rows have it removed; see [§ Archival lifecycle](#archival-lifecycle-future)), `first_seen_at` (= `created_at` for clarity), `last_seen_at`, `seen_count` int unsigned, `archived_at` datetime nullable, `archive_uri` varchar(1024) nullable.

**Manual entry, per entity (your choice):**

- `patient`, `visit`, `invoice`: `source_capture_id` is **NOT NULL**. A manual create still allocates a `cdr_ingestion_run` (`mechanism=manual_ui`, `actor_user_id=<user>`) and a `cdr_source_capture` (with the submitted form snapshot as `raw_payload`). Strong guarantee: every fact has a provenance row.
- `patient_policy`, `patient_measure`, `patient_device`, `line_item`: `source_capture_id` is **nullable** to allow lightweight edits / quick adds without forcing a capture per change.
- The architecture doc records this rule and the rationale (round-trip integrity vs. write overhead).

**Why split the row from the run.** Lets us answer "show all rows from this upload", "rollback this import", "which capture did this field come from", and "did the source change since last sync" (`payload_hash`) without scanning JSON or relying on `created_at` ranges.

## Ingest-time deduplication

Several EHR vendors deliver data as **nightly full exports**: 99%+ of records are identical to the previous night. We must not pay storage and write cost for these duplicates.

The `cdr_source_capture` table is keyed for dedup so the same payload from a recurring full export does not produce a new row:

- **Unique key**: `(org_id, ehr_system, ehr_record_kind, ehr_record_id, hash_version, payload_hash)`.
- **Write path**: every record streamed from a run is canonicalized → sha-256 → `INSERT ... ON DUPLICATE KEY UPDATE last_seen_at = NOW(3), last_run_id = VALUES(last_run_id), seen_count = seen_count + 1`. Unchanged records cost one upsert (no row created); changed records create exactly one new row.
- **Run counters**: `cdr_ingestion_run.records_seen` increments per source record; `records_written` only increments when the upsert produced a new row (use `ROW_COUNT() = 1` semantics).
- **Fact-row pointer**: `cdr_patient.source_capture_id` (and the other NOT-NULL `source_capture_id` FKs) points to the **most recent capture** that drove the current discrete-field values. When a new capture (different hash) appears, the fact row is updated to re-extract fields and re-point. Older captures remain queryable for that `(ehr_system, ehr_record_kind, ehr_record_id)` ordered by `first_seen_at` for full history.
- **No per-run join table.** Per-run observations beyond first/last are intentionally **not** persisted; `cdr_ingestion_run.records_seen` plus per-capture `seen_count` cover the operational need without storing N copies of the same row.
- **Hash discipline.** The hash is computed over a **canonicalized projection** of the payload, never the payload as-received. Canonicalization is per **(ehr_system, ehr_record_kind)** and authored by the vendor adapter — the source has noisy metadata (export timestamps, request ids, sync cursors, "last_modified" fields that change without clinical changes, ETag-style versions) that would defeat dedup if hashed.
- **Recipe shape (both allowlist and denylist supported per record kind):**
  - **Allowlist** (`include: [...]`) — hash only these JSON paths. Use for clinical fact records where most fields are noise, e.g. nightly patient roster exports.
  - **Denylist** (`exclude: [...]`) — hash everything except these JSON paths. Use when the source is small and known to be mostly clinical, with a handful of obvious noise fields.
  - Each record kind picks one (mutually exclusive). The adapter declares it once per `(ehr_system, ehr_record_kind)` and the recipe is reviewed when the vendor changes their schema.
  - Recipes also include **value normalization** (trim whitespace, lowercase identifiers, parse-and-reformat dates to ISO-8601 UTC) to absorb cosmetic variation without invalidating the hash.
- **`hash_version` column** on `cdr_source_capture` (`smallint unsigned NOT NULL DEFAULT 1`) records which revision of the recipe produced the hash. The unique dedup key includes `hash_version`, so when an adapter bumps its recipe (e.g. discovers a new noise field, or starts including a previously-ignored clinical field) old v1 rows stay quiescent and v2 rows accumulate going forward — no spurious "match" across recipe versions, and no need to bulk-rehash history. Fact-row pointers naturally re-point to the latest version on the next ingest.
- **Raw payload is always complete.** `raw_payload` stores the **unmodified** record as received from the vendor (subject to PHI handling rules); only the hash input is filtered. This keeps the door open to re-extract additional discrete fields later, and to re-derive the hash with a future recipe.
- **Documented noise-field examples** (architecture doc): export/run timestamps, request/response ids, internal version/ETag fields, last-synced-at, vendor-side soft-delete flags that toggle independent of the row's clinical content. Adapter authors review these for each new vendor before turning on nightly ingest.

This also makes import retries cheap: re-running the same file is idempotent at the capture layer.

## Archival lifecycle (future)

CDR raw payloads grow much faster than discrete data. The plan now reserves the schema and naming so the archival worker can be built later without a migration.

- **Storage tiers** for `cdr_source_capture`:
  - **Hot** — row + `raw_payload` in MySQL.
  - **Cold** — row in MySQL with `raw_payload = NULL`, `archived_at` set, `archive_uri` points at an S3 object containing the payload.
  - **Frozen** — row stays in MySQL forever (it is small without the payload); only the S3 object lifecycle moves through Standard → IA → Glacier → Deep Archive.
- **Never delete the row.** Fact-row FKs to `cdr_source_capture` (`patient.source_capture_id`, `visit.source_capture_id`, `invoice.source_capture_id`) stay intact through HIPAA retention. We only null the `raw_payload`. If HIPAA retention truly expires we'd revisit; documented as out of scope here.
- **Suggested S3 layout** (documented, not built): `s3://<archive-bucket>/cdr/captures/org_<org_id>/ehr_<ehr_system_key>/yyyy=YYYY/mm=MM/dd=DD/run_<ingestion_run_id>.jsonl.gz`. One JSONL line per capture row, including `capture_id`, `payload_hash`, and the original payload — enough to rehydrate by `archive_uri` without join.
- **Bucket policy.** Per workspace HIPAA rules: bucket lives in `us-east-2` (or `us-west-2`), encrypted with the CMK `arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b`, never SSE-S3, IAM access via roles only, all reads/writes routed through `AA-Org-Trail`. The architecture doc records this as the requirement the future archival worker must satisfy.
- **Archival eligibility.** Suggested default: `last_seen_at < NOW() - INTERVAL 90 DAY` and the capture is not the `source_capture_id` of any active (non-deactivated) fact row. Tunable per env.
- **Whole-run archival.** `cdr_ingestion_run` also gets `archived_at` / `archive_uri` so a completed run's metadata + per-record manifest can be packaged into one S3 object even if individual capture rows were already cold.
- **Out of scope here**: the archival worker, S3 bucket Terraform module, lifecycle rules, rehydration API.

## Tables

```mermaid
erDiagram
    org ||--o{ cdr_ingestion_run : org_id
    org ||--o{ cdr_source_capture : org_id
    cdr_ingestion_run ||--o{ cdr_source_capture : first_run_id
    cdr_ingestion_run ||--o{ cdr_source_capture : last_run_id
    org ||--o{ cdr_patient : org_id
    cdr_source_capture ||--o{ cdr_patient : source_capture_id
    cdr_patient ||--o{ cdr_patient_policy : patient_id
    cdr_patient ||--o{ cdr_patient_measure : patient_id
    cdr_patient ||--o{ cdr_patient_device : patient_id
    cdr_patient ||--o{ cdr_visit : patient_id
    cdr_patient ||--o{ cdr_invoice : patient_id
    cdr_invoice ||--o{ cdr_line_item : invoice_id
    cdr_visit ||--o{ cdr_patient_measure : visit_id
    location ||--o{ cdr_visit : location_id
```

| Table | PK width | Role and notable columns |
|-------|----------|--------------------------|
| **`cdr_ingestion_run`** | `bigint` | `org_id`, `slug`, `ehr_system` (tinyint, nullable), `import_mechanism` (tinyint), `source_ref` (varchar 1024), `actor_user_id` FK→`user` nullable, `started_at`, `finished_at` nullable, `status` varchar(16), `records_seen` int, `records_written` int (new captures only — duplicates do not increment), `records_skipped` int, `errors_summary` JSON nullable, `archived_at` datetime nullable, `archive_uri` varchar(1024) nullable. |
| **`cdr_source_capture`** | `bigint` | `org_id`, `slug`, `first_run_id` FK→`cdr_ingestion_run` NOT NULL, `last_run_id` FK→`cdr_ingestion_run` NOT NULL, `ehr_system` (tinyint, nullable), `ehr_record_kind` varchar(40), `ehr_record_id` varchar(128) nullable, `payload_hash` char(64) NOT NULL, `hash_version` smallint unsigned NOT NULL DEFAULT 1, `raw_payload` JSON nullable (null after archival; always the **complete** unfiltered record when present), `first_seen_at`, `last_seen_at`, `seen_count` int unsigned default 1, `archived_at` datetime nullable, `archive_uri` varchar(1024) nullable. |
| **`cdr_patient`** | `int` | `org_id`, `slug`, `source_capture_id` FK→`cdr_source_capture` **NOT NULL**, `ehr_system`, `ehr_id` varchar nullable, normalized scaffolding (`given_name`, `family_name`, `date_of_birth`, `sex` nullable, `email` nullable, `phone` nullable), `deactivated_at` nullable. |
| **`cdr_patient_policy`** | `int` | `org_id`, `slug`, `patient_id` FK→`cdr_patient`, `source_capture_id` nullable, `ehr_system`, `ehr_id` nullable, normalized payer/member fields (kept minimal in v1), `deactivated_at`. |
| **`cdr_patient_measure`** | `bigint` | `org_id`, `slug`, `patient_id` FK→`cdr_patient`, `visit_id` FK→`cdr_visit` nullable, `source_capture_id` nullable, `ehr_system`, `ehr_id` nullable, **`class_code` char(4) NOT NULL** (e.g. `DIAG`, `VERI`, `VALI`), **`type_code` char(4) NOT NULL** (e.g. `AUDG`, `TYMP`, `REMS`, `PROM`), **`data` JSON NOT NULL** (typed payload whose shape is determined by `type_code`), **`data_schema_version` smallint unsigned NOT NULL DEFAULT 1** (revision of the per-type JSON schema), `observed_at`, `deactivated_at`. |
| **`cdr_patient_device`** | `int` | `org_id`, `slug`, `patient_id`, `source_capture_id` nullable, `ehr_system`, `ehr_id` nullable, `serial_number` nullable, `model` nullable, `ear` enum-as-tinyint nullable (values from `EAR_SIDES` in `@quiver/types`), `deactivated_at`. |
| **`cdr_visit`** | `bigint` | `org_id`, `slug`, `patient_id`, `location_id` FK→`location` nullable (same-org enforced by guard), `source_capture_id` NOT NULL, `ehr_system`, `ehr_id` nullable, `scheduled_at` nullable, `started_at` nullable, `ended_at` nullable, `status` varchar(20), `deactivated_at`. |
| **`cdr_invoice`** | `bigint` | `org_id`, `slug`, `patient_id` NOT NULL, `source_capture_id` NOT NULL, `ehr_system`, `ehr_id` nullable, `issued_at`, `total_amount_cents` `bigint`, `currency` char(3) default `'USD'`, `status` varchar(20), `deactivated_at`. |
| **`cdr_line_item`** | `bigint` | `org_id` denormalized, `slug`, `invoice_id` FK→`cdr_invoice`, `source_capture_id` nullable, `ehr_system`, `ehr_id` nullable, `description` varchar(255), `quantity` decimal(12,3), `unit_amount_cents` bigint, `total_amount_cents` bigint, `deactivated_at`. |

Notes:

- All timestamps are `datetime(3)` to match identity tables. Money is stored as integer cents (`bigint`) to avoid float drift.
- Every fact table FK to its parent uses `ON DELETE RESTRICT, ON UPDATE CASCADE`. Soft-delete via `deactivated_at` is the supported "remove" path; hard delete is reserved for HIPAA-mandated purges and is out of scope here.
- `cdr_line_item` denormalizes `org_id` (cheap tenant filter; identity uses the same idea on `audit_log`).

## Indexing and constraints (performance)

- **Tenant-leading composite indexes**, on every `cdr_*` table: `(org_id, deactivated_at)` and `(org_id, created_at)` for list endpoints (where a table has no `deactivated_at`, substitute the closest operational end state — e.g. `cdr_ingestion_run` uses `(org_id, finished_at)` instead of `deactivated_at`); `(org_id, patient_id)` on patient-child tables; `(org_id, last_run_id)` and `(org_id, first_run_id)` on `cdr_source_capture`, plus `(org_id, created_at)` on `cdr_source_capture` for tenant-scoped recency; `(org_id, invoice_id)` on `cdr_line_item`; `(org_id, patient_id, class_code, type_code, observed_at)` on `cdr_patient_measure` for "all audiograms for this patient" / "all verification measures in date range" reads.
- **Idempotent upsert keys** on `(org_id, ehr_system, ehr_id)` with `ehr_id` non-null (MySQL UNIQUE allows multiple NULLs, which intentionally lets manual rows coexist). One per entity table that has a vendor id: patient / visit / invoice / line_item / device / policy / measure.
- **Capture dedup key** (the critical one for nightly full exports): `UNIQUE (org_id, ehr_system, ehr_record_kind, ehr_record_id, hash_version, payload_hash)` on `cdr_source_capture`. Same payload re-imported under the same recipe = `ON DUPLICATE KEY UPDATE` of `last_seen_at` / `last_run_id` / `seen_count`, no new row. A recipe revision (`hash_version` bump) deliberately starts a new dedup namespace for that record so old captures stay queryable for history.
- **History lookup index**: `(org_id, ehr_system, ehr_record_kind, ehr_record_id, first_seen_at)` on `cdr_source_capture` for the "show all known versions of this record" query.
- **`raw_payload` storage discipline.** JSON lives only on `cdr_source_capture`; fact rows never hold a duplicate of the JSON. After archival the `raw_payload` is set to NULL on the same row (the row itself is preserved). If we later need to query into JSON we'll add MySQL **virtual generated columns + indexes** rather than scanning. Document this as the supported pattern; do not add JSON indexes pre-emptively.
- **Locking under upsert.** Bulk imports run in transactions per N-record chunk and use `INSERT ... ON DUPLICATE KEY UPDATE` against the unique tuples above. Document the chunk-size knob; don't implement it yet.
- **PK width**: `bigint` for `cdr_ingestion_run`, `cdr_source_capture`, `cdr_visit`, `cdr_invoice`, `cdr_line_item`, `cdr_patient_measure` (all expected to grow into the hundreds of millions across multi-tenant production); `int` for the smaller dimension-style tables (`cdr_patient`, `cdr_patient_policy`, `cdr_patient_device`).

## Cross-row org consistency

MySQL FKs cannot enforce that, e.g., `cdr_visit.org_id = cdr_patient.org_id`. The architecture doc states the rule and the enforcement seam:

- All CDR writes go through a small repository helper that validates target `org_id` matches the parent rows it joins (patient/invoice/source_capture).
- Bulk imports do this check once at chunk boundaries, not per-row, since all rows in a run share an org.
- Optional follow-up (not in this slice): a periodic integrity check job that asserts no row is org-mismatched.

## Audit logging

CDR mutations reuse the existing [`audit_log`](apps/api/src/entities/AuditLog.ts) table. Reserve action strings now so they read consistently:

- `cdr_patient.create` / `.update` / `.deactivate`, plus the same suffixes for `cdr_visit`, `cdr_invoice`, `cdr_patient_device`, `cdr_patient_policy`, `cdr_patient_measure`, `cdr_line_item`.
- `cdr_ingestion_run.start` / `.finish` (with counts in `details`, including dedup ratios — `records_seen`, `records_written`, `records_skipped`).
- `cdr_source_capture.archive` (per-row or per-run batch event) for the future archival worker — reserved name only, no implementation in this slice.
- `details` references rows by `slug`, never by numeric `id`.

## Patient measure: class, type, and JSON shape

`cdr_patient_measure` carries two orthogonal axes plus a typed payload (table is `cdr_patient_measure`, so columns drop the redundant `measure_` per the naming convention):

- **`class_code`** (4-char) — the **clinical purpose** of the measurement: diagnostic vs. verification vs. validation vs. screening vs. monitoring. Same physical test can serve different purposes on different visits.
- **`type_code`** (4-char) — the **measurement modality** (audiogram, tympanometry, real ear, PROM, …). Determines the JSON shape of `data`.
- **`data` JSON** — the structured measurement, schema chosen per `type_code`.
- **`data_schema_version`** — bumped per measure type when its JSON shape evolves; old rows stay at v1, new rows at v2 (parallel reasoning to `hash_version` on captures).

Class and type are deliberately **independent** — types are not nested inside classes. The vocabulary may later add an `applicableClasses?` constraint on a per-type basis (e.g. an OAE screening might only ever be `SCRN`/`DIAG`), but the column shape doesn't need to change for that.

**Naming clarification.** The measure's `data` JSON is the **extracted, normalized** payload in our schema for that measure type — it is **not** the same as `cdr_source_capture.raw_payload`, which holds the unmodified vendor record. Both can coexist on the same logical observation: the capture preserves the original; the measure stores the typed projection.

## Type vocabulary in `@quiver/types`

Mirror the [`ORG_TYPES`](packages/types/src/orgTypes.ts) shape so every consumer gets the same code/key/name triple.

- `EHR_SYSTEMS` (suggested file `packages/types/src/ehrSystems.ts`):
  - codes assigned now: `1=suno`, `2=counselear`, `3=blueprint`, `4=sycle`, with room left for future additions
  - exports: `EHR_SYSTEMS`, `EHR_SYSTEM_BY_CODE`, `EHR_SYSTEM_BY_KEY`, `EhrSystemKey`, `EhrSystemDefinition`, `isEhrSystemKey(value): value is EhrSystemKey`
- `CDR_IMPORT_MECHANISMS` (file `packages/types/src/cdrImportMechanisms.ts`):
  - `1=batch_file`, `2=api_harvest`, `3=manual_ui`
  - same export shape with `isCdrImportMechanismKey`
- `MEASURE_CLASSES` (file `packages/types/src/measureClasses.ts`) — `char(4)` codes:
  - seed: `DIAG` Diagnostic · `VERI` Verification · `VALI` Validation · `SCRN` Screening · `MNTR` Monitoring
  - exports: `MEASURE_CLASSES`, `MEASURE_CLASS_BY_CODE`, `MeasureClassCode`, `MeasureClassDefinition`, `isMeasureClassCode`
- `MEASURE_TYPES` (file `packages/types/src/measureTypes.ts`) — `char(4)` codes:
  - seed: `AUDG` Audiogram (pure-tone) · `SPCH` Speech audiometry · `TYMP` Tympanometry · `OAES` Otoacoustic emissions · `REMS` Real ear measurement · `PROM` Patient-reported outcome / survey
  - each entry: `{ code, name, description, applicableClasses?: readonly MeasureClassCode[] }` (omit `applicableClasses` to allow any class)
  - exports: `MEASURE_TYPES`, `MEASURE_TYPE_BY_CODE`, `MeasureTypeCode`, `MeasureTypeDefinition`, `isMeasureTypeCode`
- `EAR_SIDES` (file `packages/types/src/earSides.ts`):
  - codes: `1=left`, `2=right`, `3=bilateral` — stored in `cdr_patient_device.ear` as tinyint unsigned
  - exports: `EAR_SIDES`, `EAR_SIDE_BY_CODE`, `EAR_SIDE_BY_KEY`, `EarSideKey`, `EarSideDefinition`, `isEarSideKey(value): value is EarSideKey`
- `PHONE_TYPES` (file `packages/types/src/phoneTypes.ts`):
  - codes: `1=mobile`, `2=landline`, `3=work` — stored in `cdr_patient.phone_type` and `cdr_patient.secondary_phone_type` as tinyint unsigned
  - exports follow the standard `<NAME>`, `<NAME>_BY_CODE`, `<NAME>_BY_KEY`, `is<Name>Key`, plus definition + key types
- `PERSON_TITLES` (file `packages/types/src/personTitles.ts`):
  - codes: `1=dr`, `2=mr`, `3=mrs`, `4=ms` — stored in `cdr_patient.title`
  - same export shape; extensible as new vendor honorifics arrive
- `MARITAL_STATUSES` (file `packages/types/src/maritalStatuses.ts`):
  - codes: `1=single`, `2=married`, `3=divorced`, `4=domestic_partner`, `5=legally_separated`, `6=widowed`, `7=other` — stored in `cdr_patient.marital_status`
  - Suno `99=Other` maps to Quiver `7` via the adapter; Quiver numbers stay dense and sequential
- `COMMUNICATION_METHODS` (file `packages/types/src/communicationMethods.ts`):
  - codes: `1=text_sms`, `2=email`, `3=voice_call`, `4=direct_mail`, `5=do_not_contact`, `6=fax` — stored in `cdr_patient.preferred_communication_method`
  - `do_not_contact` is a stated preference; the boolean `do_not_email` / `do_not_message` columns remain the enforcement signal
- `CRM_SEGMENTS` (file `packages/types/src/crmSegments.ts`):
  - codes: `1=prospect`, `2=not_converted`, `3=ha_user`, `4=end_of_warranty` — stored in `cdr_patient.crm_segment`
  - seeded from Suno's hearing-aid lifecycle; grow when other vendors bring richer states
- Re-export everything from [`packages/types/src/index.ts`](packages/types/src/index.ts).

**The rule (documented):**

- For **EHR system**, **import mechanism**, **ear side**, **phone type**, **person title**, **marital status**, **communication method**, and **CRM segment**: DB stores the numeric Quiver code, API/UI use the string key. Adding a value is a one-file change.
- For **measure class** and **measure type**: DB stores the 4-char code directly (human-readable in raw queries, easier to grow without coordinating numeric assignments). Adding a value is a one-file change in `@quiver/types`. Per-type JSON schemas (e.g. via Zod) live next to the measure type definition when we start authoring them — out of scope for this slice, but the file layout makes that straightforward.

### Vendor-fixed code sets (e.g. Suno)

Some EHR vendors expose **non-clinic-modifiable** numeric enumerations on patient payloads (Suno today: `phone_type`, `secondary_phone_type`, `title`, `marital_status`, `preferred_communication_method`, `crm_segment`). These are vendor namespaces — different vendors will collide on the same integers — so we **never** persist a raw vendor code in a `cdr_*` column.

- The vendor's frozen tables and Suno → Quiver mappings live in [`apps/api/src/cdr/adapters/suno/sunoCodeSets.ts`](apps/api/src/cdr/adapters/suno/sunoCodeSets.ts) (each entry: `{ sunoCode, label, quiverKey }`), with `sunoXxxToQuiverCode` / `sunoXxxToQuiverKey` helpers used by [`sunoPatientProjections.ts`](apps/api/src/cdr/adapters/suno/sunoPatientProjections.ts).
- Unknown vendor values project to `NULL`; the original integer remains on `cdr_source_capture.raw_payload` so re-projection is always possible.
- `SUNO_CODE_SET_VERSION` is bumped when Suno publishes a new value; if there is no Quiver equivalent, extend the Quiver vocabulary first.
- New EHR vendors slot in with their own `<vendor>CodeSets.ts` that fans into the same Quiver vocabularies above — no new CDR columns required.

### Weak Suno code-set mappings (pending confirmation)

Running list of Suno → Quiver code-set mappings in [`apps/api/src/cdr/adapters/suno/sunoCodeSets.ts`](apps/api/src/cdr/adapters/suno/sunoCodeSets.ts) that need vendor or production-data confirmation. Each entry should be promoted out of this list (with a `SUNO_CODE_SET_VERSION` bump) once we either receive a Suno code-set reference or accumulate enough captured payloads to enumerate the live range.

- [ ] **`SUNO_POLICY_TYPES`** (insurance-policy `policy_type`) — provisional 1–12 mapping captured from the Suno Hub UI form labels in Apr 2026. Confirm via Suno doc or representative `cdr_source_capture.raw_payload` samples; current entries:
  - 1=Commercial, 2=PPO, 3=HMO, 4=EPO, 5=POS, 6=SNP, 7=Medicaid, 8=Workers Compensation, 9=Third Party, 10=Medicare, 11=Supplement, 12=HDHP.
- [ ] **`SUNO_POLICY_RANKS`** (insurance-policy `type`) — provisional Apr 2026 UI capture: 1=Primary, 2=Secondary, 3=Tertiary, 99=Other. Confirm with Suno doc; verify there are no other sparse codes (e.g. dependent rank variants).
- [ ] **`SUNO_COVERAGE_TYPES`** (insurance-policy `coverage_type`) — only Suno code `99` ("Other") observed in production captures so far, and that mapping is itself inferred from the lone sample (`"OON Benefit … HSA Policy"` notes alongside `coverage_type: 99`). Capture additional payloads with non-99 values and extend the Suno table; expand the Quiver `COVERAGE_TYPES` seed as new keys are confirmed.
- [ ] **`SUNO_POLICYHOLDER_RELATIONSHIPS`** (insurance-policy `policyholder_relationship`) — only Suno code `0` ("Self") observed and mapped from a single sample where policyholder name/birthdate matched the patient. Other relationship codes (spouse, child, other) are seeded in the Quiver vocabulary but **have no Suno-side entries yet**; confirm Suno's full enumeration before relying on dependent policies. Note Suno uses `0`-based codes for this field, which is unusual relative to other Suno enums (`1`-based) — worth verifying explicitly.

**Promotion checklist (each entry):**

1. Receive Suno doc or capture ≥ N payloads exercising the previously-unobserved codes.
2. Update the relevant `SUNO_*` array in [`sunoCodeSets.ts`](apps/api/src/cdr/adapters/suno/sunoCodeSets.ts); add Quiver vocabulary entries where new semantic categories appear.
3. Bump `SUNO_CODE_SET_VERSION` (currently `2`).
4. Add a projection test exercising at least one previously-unmapped code → expected Quiver code.
5. Update the Suno code-sets table in [`docs/suno-hub-cdr-patient-sync.md`](docs/suno-hub-cdr-patient-sync.md).
6. Tick the box above and remove the corresponding `TODO(suno-codes)` markers from the Quiver vocabulary files.

## Implementation touchpoints

1. **TypeORM entities** under [`apps/api/src/entities/`](apps/api/src/entities/), one file per table, exported from [`apps/api/src/entities/index.ts`](apps/api/src/entities/index.ts). Use the `@BeforeInsert setSlugIfEmpty` pattern from [`Org`](apps/api/src/entities/Org.ts).
2. **Migration** in [`apps/api/src/migrations/`](apps/api/src/migrations/) named `1745644800009-CdrInitialSchema.ts` (next sequential timestamp), additive-only. Includes all indexes/uniques above. `down()` drops in reverse FK order.
3. **Register entities and migration** in [`apps/api/src/db/data-source.ts`](apps/api/src/db/data-source.ts) (the same pattern as the existing list).
4. **Practice-only guard** as a small helper (e.g. `apps/api/src/services/cdrAccess.ts`) that takes `(orgId, dataSource)`, loads org type, and throws a typed problem-json error when not a practice. Every CDR controller/service calls it before mutating writes. Read paths can rely on the same helper for symmetry.
5. **Type package**: add the two new modules and exports.
6. **Audit reservations**: extend whichever map / utility names audit actions today (or just document the constants — current code may build the strings ad-hoc; we'll co-locate CDR strings in one file under `apps/api/src/audit/` if needed).
7. **README fix**: [README.md](README.md) currently says "Migrations live in `apps/api/src/db/migrations/`" — they actually live in [`apps/api/src/migrations/`](apps/api/src/migrations/). Correct that line while adding the new docs links.

## Documentation

Mirror the identity split. Both files cite concrete file paths and use mermaid where the diagrams help.

- **[`docs/clinical-data-repository-architecture.md`](docs/clinical-data-repository-architecture.md)** — engineers, security, architects.
  Sections: Overview & system context · Data model (full table/column tables, ER diagrams, idempotent upsert keys, indexing strategy) · Provenance model (run vs capture, payload hash, manual-entry rule per entity) · **Ingest-time deduplication** (canonical hashing rules, allowlist/denylist recipe per `(ehr_system, ehr_record_kind)`, value normalization, `hash_version` semantics, ON DUPLICATE KEY UPDATE pattern, retry idempotency, common noise-field examples) · **Archival lifecycle** (hot/cold/frozen tiers, S3 layout, CMK + region rule, eligibility criteria, never-delete-the-row rule) · **Patient measure model** (class vs type, JSON payload + `data_schema_version`, capture `raw_payload` vs measure `data` distinction) · Type & enum vocabulary (`EHR_SYSTEMS`, `CDR_IMPORT_MECHANISMS`, `MEASURE_CLASSES`, `MEASURE_TYPES`, `EAR_SIDES`) · Identifier rules (slug vs numeric id) · Naming conventions (`ehr_*` vs normalized) · Org scoping & practice-only enforcement seam · Cross-row org consistency · Audit logging · HIPAA / encryption / region notes (Aurora encryption, CMK in `us-east-2` per workspace rule, append-only audit) · Known limitations.

- **[`docs/clinical-data-repository-operations.md`](docs/clinical-data-repository-operations.md)** — analysts, customer success, ops.
  Sections: What the CDR stores in plain language · Which org types may hold clinical data and why · How an import becomes records (run → capture → fact rows) · Why nightly full exports don't bloat storage (dedup explained without jargon) · How patient measurements are organized (class vs type, with examples) · Glossary (run, capture, EHR id, slug, archived, measure class, measure type) · What "raw payload" means and who can see it · Adding a new EHR vendor or measure type (the one-file change in `@quiver/types`) · FAQ (re-importing, manual edits, soft delete vs purge, archival).

Add a short **Clinical data** section to [README.md](README.md) linking these two files (parallel to **Identity & authentication**).

## Out of scope (explicit)

- REST routes, SPA UI, CSV parsers, vendor adapters, bulk-upsert worker.
- The S3 archival worker and bucket Terraform module (schema + naming reserved here so this is purely additive code later).
- Triggers / CHECK constraints to enforce org type or cross-row org match.
- Encryption beyond what Aurora provides at rest; field-level encryption.
- Patient deduplication across EHR systems / cross-org patient identity.
- Broadening clinical data to org types beyond audiology/ENT.
