# Clinical Data Repository (CDR) — Architectural Reference

> Last reviewed against code: 2026-08-31
>
> Audience: engineers, architects, and security reviewers who need a faithful description of the CDR schema and conventions.
>
> Related: [Clinical Data Repository — Operations & Admin Guide](clinical-data-repository-operations.md), [Identity & Authentication — Architectural Reference](identity-and-auth-architecture.md), [../README.md](../README.md).

This document describes the Clinical Data Repository **as implemented in the repository**. If the code disagrees with the prose, the code wins.

### Implementation status

| Phase         | Tables                                                                                                                                                                                    | Migration / entities                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1 (live)**  | `cdr_ingestion_run`, `cdr_source_capture`, `cdr_patient`, `cdr_patient_policy`, `cdr_ehr_user`; Suno clinics → **`location`** via **`location_ehr_link`** (N EHR clinic IDs per location) | [`1745645100001-CdrInitialSchema.ts`](../apps/api/src/migrations/1745645100001-CdrInitialSchema.ts) + [`1745645100004-CdrClinicAndEhrUser.ts`](../apps/api/src/migrations/1745645100004-CdrClinicAndEhrUser.ts) + [`1745645100006-LocationEhrProjectionAndDropCdrClinic.ts`](../apps/api/src/migrations/1745645100006-LocationEhrProjectionAndDropCdrClinic.ts) + [`1745645100041-LocationEhrLink.ts`](../apps/api/src/migrations/1745645100041-LocationEhrLink.ts) + [`1745645100042-LocationDropInlineEhrIdentity.ts`](../apps/api/src/migrations/1745645100042-LocationDropInlineEhrIdentity.ts); active `Cdr*` + `LocationEhrLink` entities in [`entities/`](../apps/api/src/entities/) |
| **2a (live)** | `cdr_appointment_type`, `cdr_visit`                                                                                                                                                       | Migrations `1745645100008`, `1745645100009`; entities in [`entities/`](../apps/api/src/entities/)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **2b (live)** | `cdr_patient_device`, `cdr_patient_measure`                                                                                                                                               | Migrations `1745645100010`, `1745645100011`; Suno `/v1/devices/` + NOAH sessions harvest                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **2c (live)** | `cdr_invoice`, `cdr_line_item`                                                                                                                                                            | Migration [`1745645100014-CdrInvoiceAndLineItem.ts`](../apps/api/src/migrations/1745645100014-CdrInvoiceAndLineItem.ts); Suno Line Items CSV via `batch_file` — see [§ Billing import (CSV v1)](#billing-import-csv-v1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **2d (live)** | `cdr_payment`                                                                                                                                                                             | Migration [`1745645100016-CdrPayment.ts`](../apps/api/src/migrations/1745645100016-CdrPayment.ts); Suno Payments CSV via `batch_file`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **3 (live)**  | `cdr_tag`, `cdr_managed_care_plan`, `cdr_referral_source`; `org_ehr_connection.metadata_hydrated_at`; one EHR clinic → N Locations via `location_ehr_link.is_cdr_primary`                 | Migrations [`1745645100083-CdrMetadataReferenceTables.ts`](../apps/api/src/migrations/1745645100083-CdrMetadataReferenceTables.ts), [`1745645100084-LocationEhrLinkCdrPrimary.ts`](../apps/api/src/migrations/1745645100084-LocationEhrLinkCdrPrimary.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                   |

All phase-2 CDR fact tables are live. Phase rollout:

| Phase  | Tables                                                                         |
| ------ | ------------------------------------------------------------------------------ |
| **1**  | `cdr_ingestion_run`, `cdr_source_capture`, `cdr_patient`, `cdr_patient_policy` |
| **2a** | `cdr_appointment_type`, `cdr_visit`                                            |
| **2b** | `cdr_patient_device`, `cdr_patient_measure`                                    |
| **2c** | `cdr_invoice`, `cdr_line_item`                                                 |
| **2d** | `cdr_payment`                                                                  |
| **3**  | `cdr_tag`, `cdr_managed_care_plan`, `cdr_referral_source`                      |

Sections below describe the **full target model** including live billing tables.

---

## Table of contents

1. [Overview & system context](#1-overview--system-context)
2. [Data model](#2-data-model)
3. [Provenance: ingestion run vs source capture](#3-provenance-ingestion-run-vs-source-capture)
4. [Ingest-time deduplication](#4-ingest-time-deduplication)
5. [Archival lifecycle (future)](#5-archival-lifecycle-future)
6. [Patient measures: class, type, and JSON](#6-patient-measures-class-type-and-json)
7. [Type & enum vocabulary](#7-type--enum-vocabulary)
8. [Identifiers & naming](#8-identifiers--naming)
9. [Org scoping & practice-only writes](#9-org-scoping--practice-only-writes)
10. [Cross-row org consistency](#10-cross-row-org-consistency)
11. [Audit logging](#11-audit-logging)
12. [HIPAA, encryption, and region](#12-hipaa-encryption-and-region)
13. [Known limitations](#13-known-limitations)

---

## 1. Overview & system context

The CDR stores **org-scoped clinical and billing facts** (patients, visits, invoices, devices, policies, audiologic measures) plus a **two-level provenance** model for external ingestion: an ingestion **run** (one file, one API sync, or one manual session) and many **source captures** (one row per unique payload version of a vendor record).

- **Database:** MySQL-compatible (Aurora MySQL in production), accessed via TypeORM ([`apps/api/src/db/data-source.ts`](../apps/api/src/db/data-source.ts)).
- **Tables:** All clinical repository tables are prefixed `cdr_`. Phase 1: [`1745645100001-CdrInitialSchema.ts`](../apps/api/src/migrations/1745645100001-CdrInitialSchema.ts).
- **Entities:** [`apps/api/src/entities/`](../apps/api/src/entities/) — all active `Cdr*` classes including billing (`CdrInvoice`, `CdrLineItem`).

```mermaid
flowchart TB
  subgraph provenance [Provenance]
    Run[cdr_ingestion_run]
    Cap[cdr_source_capture]
  end
  subgraph facts [Clinical facts]
    Pat[cdr_patient]
    Pol[cdr_patient_policy]
    Ehu[cdr_ehr_user]
    Dev[cdr_patient_device]
    Vis[cdr_visit]
    Inv[cdr_invoice]
    Li[cdr_line_item]
    Mea[cdr_patient_measure]
  end
  Org[(org)]
  Loc[(location<br/>hybrid: manual + EHR-projected)]
  Usr[(user)]
  Mem[(user_org_membership)]
  Org --> Run
  Org --> Cap
  Run --> Cap
  Cap --> Pat
  Cap --> Ehu
  Cap -.harvest projection.-> Loc
  Pat --> Pol
  Pat --> Dev
  Pat --> Vis
  Pat --> Inv
  Inv --> Li
  Pat --> Mea
  Vis --> Mea
  Loc --> Vis
  Org --> Loc
  Org --> Mem
  Usr --> Mem
  Ehu -.optional link.-> Mem
```

**Reading the diagram:** the CDR proper is everything prefixed `cdr_` plus the two-level provenance backbone. Two Quiver-native tables interact with CDR data without being moved into it:

- **`location`** is hybrid. Manual locations and Suno-harvested clinics share the same table; EHR clinic identity lives on `location_ehr_link` (N vendor clinic ids per Location) and points at the `cdr_source_capture` that produced the link. See §2.4 and §9.
- **`user_org_membership`** can optionally point at a `cdr_ehr_user` row, linking a Quiver login to its vendor staff identity inside one org. The platform `user` table stays untouched by ingest.

---

## 2. Data model

### 2.1 `cdr_ingestion_run`

One logical import or harvest session per org.

| Column             | Type             | Notes                                                               |
| ------------------ | ---------------- | ------------------------------------------------------------------- |
| `id`               | bigint PK        | Internal only                                                       |
| `slug`             | varchar(24) UQ   | Public identifier                                                   |
| `org_id`           | int FK → `org`   | Tenant                                                              |
| `ehr_system`       | tinyint unsigned | Nullable when session is not vendor-scoped (e.g. some manual flows) |
| `import_mechanism` | tinyint unsigned | Code from `CDR_IMPORT_MECHANISMS` in `@quiver/types`                |
| `source_ref`       | varchar(1024)    | File name, URL, or UI context                                       |
| `actor_user_id`    | int FK → `user`  | Nullable; who triggered manual imports                              |
| `started_at`       | datetime(3)      |                                                                     |
| `finished_at`      | datetime(3)      | Nullable while running                                              |
| `status`           | varchar(16)      | e.g. `running`, `succeeded`, `failed`                               |
| `records_seen`     | int              | Count of source records observed                                    |
| `records_written`  | int              | New `cdr_source_capture` rows only (dedup hits do not increment)    |
| `records_skipped`  | int              |                                                                     |
| `errors_summary`   | json             | Nullable aggregate errors                                           |
| `archived_at`      | datetime(3)      | Reserved for cold storage workflow                                  |
| `archive_uri`      | varchar(1024)    | Reserved S3 pointer                                                 |
| `created_at`       | datetime(3)      |                                                                     |
| `updated_at`       | datetime(3)      |                                                                     |

**Source:** [`apps/api/src/entities/CdrIngestionRun.ts`](../apps/api/src/entities/CdrIngestionRun.ts).

### 2.2 `cdr_source_capture`

One row per **unique payload version** of a vendor record (dedup key includes `payload_hash` and `hash_version`).

| Column            | Type              | Notes                                                                |
| ----------------- | ----------------- | -------------------------------------------------------------------- |
| `id`              | bigint PK         |                                                                      |
| `slug`            | varchar(24) UQ    | Public identifier                                                    |
| `org_id`          | int FK → `org`    |                                                                      |
| `first_run_id`    | bigint FK → run   | Run that first created this capture                                  |
| `last_run_id`     | bigint FK → run   | Most recent run that observed this payload                           |
| `ehr_system`      | tinyint unsigned  | Nullable for manual-only payloads                                    |
| `ehr_record_kind` | varchar(40)       | e.g. `patient`, `appointment` — adapter vocabulary                   |
| `ehr_record_id`   | varchar(128)      | Nullable when the vendor has no stable id                            |
| `payload_hash`    | char(64)          | sha-256 hex over **canonicalized projection** (see §4)               |
| `hash_version`    | smallint unsigned | Recipe revision; part of dedup unique key                            |
| `raw_payload`     | json              | Nullable after archival; when present = **complete** vendor snapshot |
| `first_seen_at`   | datetime(3)       |                                                                      |
| `last_seen_at`    | datetime(3)       | Bumped on duplicate re-ingest                                        |
| `seen_count`      | int unsigned      | Times this payload was seen                                          |
| `archived_at`     | datetime(3)       | Reserved                                                             |
| `archive_uri`     | varchar(1024)     | Reserved                                                             |

**Unique (dedup):** `(org_id, ehr_system, ehr_record_kind, ehr_record_id, hash_version, payload_hash)`.

**Source:** [`apps/api/src/entities/CdrSourceCapture.ts`](../apps/api/src/entities/CdrSourceCapture.ts).

### 2.3 Clinical fact tables

| Table                 | Phase | PK     | `source_capture_id` | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------- | ----- | ------ | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cdr_patient`         | **1** | int    | **NOT NULL**        | Demographics + Suno discrete fields ([suno-cdr-patient-sync.md](./suno-cdr-patient-sync.md)); `ehr_id` vendor id                                                                                                                                                                                                                                                                                                                                                                                                          |
| `cdr_patient_policy`  | **1** | int    | nullable            | Payer fields (`carrier_name`, `plan_name`, `plan_notes`, `member_id`, `group_number`), benefit money in cents (`hearing_benefit_amount_cents`, `deductible_amount_cents`, `copay_amount_cents`, `has_hearing_aid_benefit`), normalized enum codes (`policy_type`, `policy_rank`, `payer_type`, `policyholder_relationship`), dates (`effective_date`, `expiration_date`, `verified_at`, `ehr_updated_at`), `payer_id` (X12), `ehr_carrier_id`. Full Suno mapping: [suno-cdr-patient-sync.md](./suno-cdr-patient-sync.md). |
| `cdr_ehr_user`        | **1** | int    | **NOT NULL**        | Vendor staff roster (Suno `/v1/staff/`); resolves `cdr_patient.preferred_provider_ehr_id`. Optional link from `user_org_membership.cdr_ehr_user_id` → Quiver login per org.                                                                                                                                                                                                                                                                                                                                               |
| `cdr_visit`           | **2** | bigint | **NOT NULL**        | Optional `location_id` → `location` (manual or EHR-harvested clinic row)                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `cdr_invoice`         | **2** | bigint | **NOT NULL**        | Money in **signed cents** (`bigint`); `currency` default `USD`. Same signed integer-cents convention as IWMS operational money (`equipment.*_cents`, `vendor_contract.amount_cents`) — see [IWMS operations & portfolio scoping](iwms-operations-and-portfolio-scoping.md) §7. CDR alone carries an explicit `currency` column because the source EHR supplies it.                                                                                                                                                        |
| `cdr_line_item`       | **2** | bigint | nullable            | `quantity` decimal(12,3); cents columns; `type_code`, `subtype_code` (char 4; `PRODUCT_TYPES` / `PRODUCT_SUBTYPES`); sale-context `returned_at` / `exchanged_at` / `delivered_at`; CSV-only `serial_number`, `tier`, `referral_source`, `sub_referral_source` (line display labels — not `cdr_patient.referral_source_name` / `sub_referral_source_name`)                                                                                                                                                                 |
| `cdr_patient_device`  | **2** | int    | nullable            | API-owned identity: `serial_number`, `model`, `ear`, `type_code`, `subtype_code` (char 4; `EAR_SIDES`, `PRODUCT_TYPES`, `PRODUCT_SUBTYPES` in `@quiver/types`). CSV-owned unique columns (Phase 5b): `has_sale`, `is_in_use`, `is_active`, `discarded_at`, nullable `invoice_id` / `line_item_id` (`ON DELETE SET NULL`, same-org writes only). `deactivated_at` is API `returned_at` only — not CSV `Is Active`.                                                                                                         |
| `cdr_patient_measure` | **2** | bigint | nullable            | `class_code`, `type_code` (char 4); `data` json; `data_schema_version`                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

All fact tables include `org_id`, `slug`, `ehr_system`, `ehr_id` (nullable for manual rows), `deactivated_at` (soft delete), `created_at`, `updated_at`.

**Idempotent upsert (when `ehr_id` is non-null):** `UNIQUE (org_id, ehr_system, ehr_id)` per fact table.

**Manual capture rule:** `patient`, `visit`, and `invoice` require a capture row; `patient_policy`, `patient_measure`, `patient_device`, and `line_item` allow null `source_capture_id` for lightweight edits.

### 2.4 Hybrid identity-CDR table: `location`

`location` is **not** a `cdr_*` table — it is the same org-scoped table used by the manual `/api/locations` admin UI — but the Suno clinic harvest writes into it so we have one place to resolve "clinic" for every org type. EHR clinic identity is **not** stored on `location`. It lives on [`location_ehr_link`](../apps/api/src/entities/LocationEhrLink.ts):

| Column on `location_ehr_link`                  | Role                                                                                 |
| ---------------------------------------------- | ------------------------------------------------------------------------------------ |
| `ehr_system`, `ehr_id`                         | Identify the vendor clinic.                                                          |
| `location_id`                                  | The operational Location this clinic maps to (many links per Location).              |
| `is_cdr_primary`                               | CDR facts follow this link. First harvest insert is primary; extra attaches are not. |
| `cdr_primary_ehr_id`                           | STORED `IF(is_cdr_primary, ehr_id, NULL)`. Unique with org + `ehr_system`.           |
| `source_capture_id` → `cdr_source_capture`     | Capture that last projected this link; `RESTRICT` on delete.                         |
| `ehr_name`, `ehr_updated_at`, `ehr_created_at` | Vendor snapshot. Re-harvest updates the link, not Location descriptive fields.       |
| `deactivated_at`                               | Soft-deactivation of this EHR clinic mapping, not the Location.                      |

**Uniqueness:** `UNIQUE (org_id, ehr_system, ehr_id, location_id)` on the link — one vendor clinic may attach to several Locations. Exactly one of those links is the CDR primary (`UNIQUE (org_id, ehr_system, cdr_primary_ehr_id)`). A Location may have many clinic ids. There is no separate `cdr_clinic` table. Visits, billing, and preferred-clinic lookup resolve through the **primary** link. See §9 and [IWMS operations §1a](iwms-operations-and-portfolio-scoping.md#1a-location-vs-ehr-clinic).

### 2.5 Practice metadata reference tables

Hydrate metadata (and the prefix of every scheduled / Refresh API data harvest) writes three additive catalogs. There is **no** `cdr_clinic` and **no** `cdr_insurer`.

| Table                   | Role                                                                                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `cdr_tag`               | Vendor tags (`tag_type` is a stored string: Patient, Appointment, Sale, Fax, …). Inactive rows are harvested so historical names still resolve. |
| `cdr_managed_care_plan` | Managed-care plan catalog. `managed_care_provider_*` is the **payer/network** (`{ id, name }` such as TruHearing), not `cdr_ehr_user`.          |
| `cdr_referral_source`   | Referral / sub-referral catalog (`parent_ehr_id` for hierarchy; no self-FK).                                                                    |

Invoice / payment `managed_care_plan` and patient `referral_source_*` stay denormalized varchars. Insurer names soft-resolve against distinct `cdr_patient_policy.carrier_name`. `CdrTag` is not IWMS `LocationTag`.

**Read API:** `GET /api/cdr/ehr-lists` (`requireOperator`) returns all three catalogs for `effectiveOrgId`, including deactivated rows. Public handle is `slug` (no numeric id). Referral `parentName` is resolved in memory from `parent_ehr_id`. Platform operators browse the same payload at `/admin/orgs/:slug/ehr-lists`.

---

## 3. Provenance: ingestion run vs source capture

- **Run** answers: _who imported what file, when, and how did it finish?_
- **Capture** answers: _what exact payload (and hash) did we see for vendor record X, and how many times?_

Fact rows that require provenance point at the capture that last drove extracted fields; history is ordered by `first_seen_at` on captures sharing the same `(ehr_system, ehr_record_kind, ehr_record_id)`.

---

## 4. Ingest-time deduplication

Nightly **full exports** repeat unchanged payloads. The dedup unique key prevents a new capture row when the canonical hash matches.

1. Adapter chooses an **allowlist** or **denylist** recipe per `(ehr_system, ehr_record_kind)` to build the hash input (never hash raw vendor metadata noise such as export timestamps, request ids, or sync tokens).
2. Normalize values (trim, lowercase identifiers, ISO-8601 dates) then canonicalize JSON (stable key order).
3. Compute sha-256 → `payload_hash`; set `hash_version` when the recipe changes.
4. `INSERT ... ON DUPLICATE KEY UPDATE last_seen_at, last_run_id, seen_count = seen_count + 1` for duplicates.

`raw_payload` always stores the **full** vendor record for re-extraction; only the **hash input** is filtered.

---

## 5. Archival lifecycle (future)

Schema reserves `archived_at` and `archive_uri` on **runs** and **captures**. Planned behavior:

- **Hot:** row + `raw_payload` in Aurora.
- **Cold:** `raw_payload` nulled; payload lives in **S3** at `archive_uri` (JSONL.gz manifests per org/run).
- **Never delete the capture row** while fact rows still reference it — HIPAA retention; only strip inline JSON.

**HIPAA / AWS (AA-HIPAA):** archive buckets in **`us-east-2` or `us-west-2`**, SSE-KMS with CMK `arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b` (not SSE-S3), IAM **roles** only, access logged to **`AA-Org-Trail`**. The archival worker and Terraform are **not** implemented in this slice.

---

## 6. Patient measures: class, type, and JSON

- `class_code` (4 chars): diagnostic / verification / validation / screening / monitoring — see `MEASURE_CLASSES` in `@quiver/types`.
- `type_code` (4 chars): modality (audiogram, REM, …) — see `MEASURE_TYPES`; determines the JSON schema of `data`.
- `data_schema_version`: increment when a given `type_code`'s JSON contract evolves.
- `noah_source`: which NOAH channel last won the row (`suno_api`, `noah_kb_export`, or `noah_es_api`). Rank is HIMSA NOAH ES > KB export > Suno. Lower rank may fill missing top-level `data` keys and null visit/device links; it must not overwrite a populated key. Higher rank replaces `data` as a blob. Same-source revisions apply when the capture hash is new.
- **Direction (ADR-0016):** NOAH ES is the primary source for diagnostic and fitting data, and Suno measure harvest is being retired. For a practice connected to NOAH ES, no other channel writes or fills its measures, and the rank above becomes a one-time migration step. KB-imported rows may feed Bullseye and Arrow Speech Index only for a practice with no NOAH ES connection. Payload and field semantics per measure type: [NOAH clinical measures](./noah-clinical-measures.md).

`data` is **Quiver-normalized** projection data. Vendor-native columns elsewhere use the `ehr_` prefix per naming rules.

---

## 7. Type & enum vocabulary

| Vocabulary                   | Location                                                                                                | Used by                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `EHR_SYSTEMS`                | [`packages/types/src/ehrSystems.ts`](../packages/types/src/ehrSystems.ts)                               | `cdr_*.ehr_system`, `cdr_ingestion_run`, `org.ehr_system`                                            |
| `CDR_IMPORT_MECHANISMS`      | [`packages/types/src/cdrImportMechanisms.ts`](../packages/types/src/cdrImportMechanisms.ts)             | `cdr_ingestion_run.import_mechanism`                                                                 |
| `MEASURE_CLASSES`            | [`packages/types/src/measureClasses.ts`](../packages/types/src/measureClasses.ts)                       | `cdr_patient_measure.class_code` (char 4)                                                            |
| `MEASURE_TYPES`              | [`packages/types/src/measureTypes.ts`](../packages/types/src/measureTypes.ts)                           | `cdr_patient_measure.type_code` (char 4)                                                             |
| `EAR_SIDES`                  | [`packages/types/src/earSides.ts`](../packages/types/src/earSides.ts)                                   | `cdr_patient_device.ear`                                                                             |
| `PRODUCT_TYPES`              | [`packages/types/src/productTypes.ts`](../packages/types/src/productTypes.ts)                           | `cdr_patient_device.type_code`, `cdr_line_item.type_code` (char 4)                                   |
| `PRODUCT_SUBTYPES`           | [`packages/types/src/productSubtypes.ts`](../packages/types/src/productSubtypes.ts)                     | `cdr_patient_device.subtype_code`, `cdr_line_item.subtype_code` (char 4)                             |
| `PHONE_TYPES`                | [`packages/types/src/phoneTypes.ts`](../packages/types/src/phoneTypes.ts)                               | `cdr_patient.phone_type`, `cdr_patient.secondary_phone_type`                                         |
| `PERSON_TITLES`              | [`packages/types/src/personTitles.ts`](../packages/types/src/personTitles.ts)                           | `cdr_patient.title`                                                                                  |
| `MARITAL_STATUSES`           | [`packages/types/src/maritalStatuses.ts`](../packages/types/src/maritalStatuses.ts)                     | `cdr_patient.marital_status`                                                                         |
| `COMMUNICATION_METHODS`      | [`packages/types/src/communicationMethods.ts`](../packages/types/src/communicationMethods.ts)           | `cdr_patient.preferred_communication_method`                                                         |
| `CRM_SEGMENTS`               | [`packages/types/src/crmSegments.ts`](../packages/types/src/crmSegments.ts)                             | `cdr_patient.crm_segment`                                                                            |
| `POLICY_TYPES`               | [`packages/types/src/policyTypes.ts`](../packages/types/src/policyTypes.ts)                             | `cdr_patient_policy.policy_type`                                                                     |
| `POLICY_RANKS`               | [`packages/types/src/policyRanks.ts`](../packages/types/src/policyRanks.ts)                             | `cdr_patient_policy.policy_rank` (primary / secondary / tertiary / other)                            |
| `PAYER_TYPES`                | [`packages/types/src/payerTypes.ts`](../packages/types/src/payerTypes.ts)                               | `cdr_patient_policy.payer_type` (CMS program category; Suno field `coverage_type`)                   |
| `POLICYHOLDER_RELATIONSHIPS` | [`packages/types/src/policyholderRelationships.ts`](../packages/types/src/policyholderRelationships.ts) | `cdr_patient_policy.policyholder_relationship` (X12 convention from the patient's perspective)       |
| `CONTACT_RELATIONSHIPS`      | [`packages/types/src/contactRelationships.ts`](../packages/types/src/contactRelationships.ts)           | Future emergency / responsible-party columns (superset of policyholder; Suno `contact_relationship`) |
| `APPOINTMENT_STATUSES`       | [`packages/types/src/appointmentStatuses.ts`](../packages/types/src/appointmentStatuses.ts)             | Future `cdr_visit.status` (varchar **key**, not numeric code)                                        |

**DB storage:** `ehr_system` and `import_mechanism` use **numeric codes** from these tables. Measure `class_code` / `type_code`, and product `type_code` / `subtype_code` on `cdr_patient_device` and `cdr_line_item`, are stored as **4-character codes** in the database. `cdr_patient_device.ear`, `cdr_patient.title`, `cdr_patient.marital_status`, `cdr_patient.phone_type`, `cdr_patient.secondary_phone_type`, `cdr_patient.preferred_communication_method`, `cdr_patient.crm_segment`, `cdr_patient_policy.policy_type`, `cdr_patient_policy.policy_rank`, `cdr_patient_policy.payer_type`, and `cdr_patient_policy.policyholder_relationship` each store a **numeric Quiver code** from the vocabulary in the right-hand column above.

### 7.1 Vendor-fixed code sets (Suno today)

Some EHR vendors expose **non-clinic-modifiable** enumerations as bare numeric ids on patient and policy payloads (e.g. Suno's `phone_type`, `title`, `marital_status`, `preferred_communication_method`, `crm_segment`, `policy_type`, `type` (rank), `coverage_type` → Quiver `payer_type`, `policyholder_relationship`). These are **vendor namespaces**, not Quiver vocabularies; we must not persist a vendor's numbering directly in CDR columns because (a) different EHR vendors will collide on the same numbers with incompatible meanings, and (b) if a vendor renumbers later, history silently corrupts.

**Rule:** vendor code sets live in the vendor adapter and are translated to Quiver keys/codes at projection time.

- Suno's frozen code sets and their Suno → Quiver mappings: [`apps/api/src/cdr/adapters/suno/sunoCodeSets.ts`](../apps/api/src/cdr/adapters/suno/sunoCodeSets.ts). Each entry carries `{ sunoCode, label, quiverKey }`; convenience helpers (`sunoXxxToQuiverCode`, `sunoProductTypeToCode`, …) return the Quiver code ready to write. `SUNO_CODE_SET_VERSION` is **5** (Jun 2026 Suno code-set reference; 1-based product types).
- The adapter uses these helpers from [`sunoPatientProjections.ts`](../apps/api/src/cdr/adapters/suno/sunoPatientProjections.ts). Unknown Suno values project to `NULL` rather than leak through.
- **Naming:** Suno `coverage_type` is translated to `cdr_patient_policy.payer_type` (`PAYER_TYPES`) — payer program category (Medicare, Medicaid, …), distinct from `policy_type` (PPO, HMO, …) and `policy_rank`.
- New vendors (CounselEAR, Blueprint, Sycle) get their own `<vendor>CodeSets.ts` and fan into the same Quiver vocabularies.
- When Suno (or any vendor) publishes a new value, the adapter's code set is updated **and** `SUNO_CODE_SET_VERSION` is bumped so the change is auditable. If the new value has no Quiver equivalent, extend the Quiver vocabulary first.

---

## 8. Identifiers & naming

- **Numeric PKs** are internal only. **Public identifiers** are 24-char `slug` values from [`generateSlug`](../packages/types/src/slug.ts) (`@BeforeInsert` pattern matches `Org` / `User`).
- **Do not repeat the table entity in column names:** e.g. `cdr_patient.ehr_id` (not `ehr_patient_id`), `cdr_patient_measure.class_code` (not `measure_class_code`). Exception: `cdr_source_capture.ehr_record_id` because “record” is generic for that table.
- **Vendor-native discrete fields** use the `ehr_` prefix. **Normalized fields** have neutral names.

---

## 9. Org scoping & practice-only writes

Every `cdr_*` row has `org_id` FK → `org` with `ON DELETE RESTRICT`.

**Practice-only guard:** [`apps/api/src/services/cdrAccess.ts`](../apps/api/src/services/cdrAccess.ts) exports `assertOrgEligibleForCdrWrite(dataSource, orgId)` which requires an active org whose `type` satisfies [`isPracticeOrgTypeCode`](../packages/types/src/userRoles.ts) (Audiology or ENT practice). Controllers map failures via [`problems.cdrOrgNotEligible`](../apps/api/src/middleware/problemFactories.ts).

**Network readers drill in via practice context.** A Network (or Support Service) user with clinical grants keeps the Network hat for capability. Clinical Review and Bullseye Viewer send `X-Org-Context` for **one** reachable practice (customer practice gate). List/detail queries stay `WHERE org_id = effectiveOrgId` after that switch — they do **not** expand to `resolveOpsScope IN (...)`. Writes (ingest, harvest) remain practice-only. A cross-practice portfolio clinical union is **not** shipped.

Ingest implementations should treat optional **`org.ehr_system`** and **`org.ehr_practice_id`** (see [`Org`](../apps/api/src/entities/Org.ts) and [identity ops §2.2](./identity-and-auth-operations.md)) as the canonical **Quiver ↔ vendor practice** binding when present (e.g. assert Suno payload `practice.id` matches `ehr_practice_id` for that org).

**Hybrid `location` table:** [`location`](../apps/api/src/entities/Location.ts) is org-scoped for all org types (manual CRUD via `/api/locations`). For practice orgs, Suno harvest upserts a [`location_ehr_link`](../apps/api/src/entities/LocationEhrLink.ts) for each vendor clinic and seeds a Location on first create only. Rule: `UNIQUE (org_id, ehr_system, ehr_id, location_id)` on the **link**; a Location may have many links, and one clinic id may attach to several Locations. Exactly one link per clinic id is the CDR primary. Patient preferred clinic resolves via `(org_id, ehr_system, preferred_clinic_ehr_id)` → primary `location_ehr_link` → `location`, not a separate `cdr_clinic` table.

**Quiver users vs vendor staff:** [`user`](../apps/api/src/entities/User.ts) is the platform identity (Cognito, globally unique email). [`cdr_ehr_user`](../apps/api/src/entities/CdrEhrUser.ts) is the per-org vendor roster. Link them per membership with [`user_org_membership.cdr_ehr_user_id`](../apps/api/src/entities/UserOrgMembership.ts) when a login should map to a harvested staff record.

The database does **not** enforce org type for CDR rows.

---

## 10. Cross-row org consistency

MySQL cannot assert `cdr_visit.org_id = cdr_patient.org_id` via FK. All writes must go through repository helpers that verify matching `org_id` on parents (`patient`, `invoice`, `source_capture`, etc.). Bulk imports validate once per chunk (single org per run).

---

## 11. Audit logging

[`apps/api/src/audit/cdrAuditActions.ts`](../apps/api/src/audit/cdrAuditActions.ts) is the **canonical reservation** for CDR `audit_log.action` strings (e.g. `cdr_patient.create`, `cdr_ingestion_run.finish`, `cdr_source_capture.archive` for a future worker). Next-slice CDR services must import **`CDR_AUDIT_ACTIONS`** and the **`CdrAuditAction`** union type rather than passing ad-hoc action strings.

There is **no** `cdr_clinic.*` action — harvest writes to the hybrid `location` table use the identity-side `LOCATION_CREATED` / `LOCATION_UPDATED` / `LOCATION_DEACTIVATED` actions (same vocabulary as the manual `/api/locations` flow). [`CdrHarvestService.auditHarvestLocation`](../apps/api/src/services/cdr/CdrHarvestService.ts) emits these only when the capture's payload hash changed (`wasNew = true`) so a no-op nightly re-sync does not bloat the audit log, and uses `LOCATION_DEACTIVATED` when a previously active row transitions to inactive in the same upsert. `details` includes `{ slug, ehrSystem, ehrId, source: 'harvest' }`.

Unattended scheduled harvest writes two additional actions via `appendAuditEvent` (not `recordAuditEvent` — that helper does not forward `effectiveOrgId` on the no-request path). `actor_user_id` is null. `actor_org_id` is `AUTH_SYSTEM_AUDIT_ORG_ID`. Tick start uses `cdr_scheduled_harvest.tick_start` with `details` `{ holder, dueOrgCount }` and `effective_org_id` = the system audit org. Each org terminal uses `cdr_scheduled_harvest.org_terminal` with `effective_org_id` = the practice and `details` `{ orgSlug, status, sourceRef, runSlug?, skipReason? }` — no tokens, patient payloads, or EHR bodies. Dry-run writes no audit rows.

Saving an appointment-type mapping writes one `cdr_appointment_type.update` row before the mapping is saved. The resource id is the appointment type. `details.typeSlug` is the public slug. A missing audit writer, or a thrown insert, does not save the mapping. `appendAuditEvent` accepts an optional `actingAsUserId` and stores it. Callers that omit the argument still store null. Cohort recompute job rows use that argument for the acting-as user on the queued run.

**Rule:** put public **`slug`** values inside `details` JSON — do not expose numeric PKs to end users in external APIs or exports. The `AuditLogEvent` type documents this linkage ([`AuditLogWriter.ts`](../apps/api/src/services/audit/AuditLogWriter.ts)).

---

## 12. HIPAA, encryption, and region

- Aurora encryption at rest inherits the account baseline.
- **Archive / export buckets** (future) must follow workspace HIPAA rules: **`us-east-2` or `us-west-2`**, CMK above, no SSE-S3 for sensitive payloads, IAM roles (no long-lived IAM users), `AA-Org-Trail` visibility.
- `audit_log` remains append-only ([`auditLogRepository.ts`](../apps/api/src/repositories/auditLogRepository.ts)).

---

## 13. Ingest pipeline (Suno on-demand)

> **Live (Phase 8).** HTTP is residual. The nightly SFTP feed is the bulk path; watermarked incremental of patient, visit, and line-item stays on the tick. A null dual-write watermark is skip-on-null for scheduled incremental, not a 180-day visit bootstrap. See [Suno file feed — architecture](./suno-file-feed-architecture.md). The attended incremental button is **Refresh API data**.

Implemented in [`CdrHarvestService`](../apps/api/src/services/cdr/CdrHarvestService.ts) and [`SunoClient`](../apps/api/src/cdr/adapters/suno/SunoClient.ts).

**Credential storage:** per-org bearer token in a KMS-encrypted `bearer_token_ciphertext` column on `org_ehr_connection` (plus preview + last test/sync). See [CDR ingest operations](./cdr-ingest-and-clinical-review-operations.md) and [Secrets and encryption](./secrets-and-encryption.md).

**Run lifecycle:** `POST /api/orgs/:slug/ehr-connection/sync` accepts optional `{ mode: "incremental" | "full" }` (default `incremental`). Creates `cdr_ingestion_run` (`import_mechanism = api_harvest`, `sourceRef = suno-incremental-sync` or `suno-full-resync`), returns `202` with `runSlug`, and continues in a fire-and-forget Promise on the API task.

**Incremental sync:** per-kind `updated_at__gte` watermarks in `org_ehr_connection.harvest_state.incremental`. **Full resync** re-pulls without `updated_at__gte` filters and, on success, advances all succeeded kinds' watermarks to the run start time (same merge path as incremental). See [Suno — CDR patient sync § Incremental sync](./suno-cdr-patient-sync.md#incremental-sync-refresh-api-data).

**Order:** `clinic` → `ehr_user` → `appointment_type` → `tag` → `managed_care_plan` → `referral_source` → `patient` → `patient_policy` → `visit` → `device` → `line_item`. **Hydrate metadata** iterates only the six kinds through `referral_source`. **Invoices and payments are not in this order** — invoices via CSV; payments via CSV. See [§ Billing import (CSV v1)](#billing-import-csv-v1) and [Suno sync § Sale items — API harvest](./suno-cdr-patient-sync.md#sale-items--api-harvest). Clinics project into **`location`**; staff into **`cdr_ehr_user`**; appointment types into **`cdr_appointment_type`**; tags / plans / referral sources into the §2.5 catalogs; appointments into **`cdr_visit`**; sale-items into **`cdr_line_item`** (attach-only when parent invoice exists).

**Sale-items harvest:** sweeps service-date windows (≤365 days) with optional `updated_at__gte` watermark per window. Cannot create `cdr_invoice` rows — see [§ Outstanding API billing gaps](./suno-cdr-patient-sync.md#outstanding-api-billing-gaps).

**Visit harvest:** incremental mode uses `updated_at__gte` on `/v1/appointments/`; explicit historical backfill uses `from_moment` / `to_moment` via **Sync appointments from date**. See [Suno — CDR patient sync § Appointment harvest](./suno-cdr-patient-sync.md#appointment-harvest).

**Run counts:** `errors_summary` includes `records_created_by_kind`, `records_updated_by_kind`, and `records_unchanged_by_kind` per harvest kind (classify via capture dedup + fact upsert).

**Capture upsert:** [`CdrCaptureUpsert`](../apps/api/src/services/cdr/CdrCaptureUpsert.ts) — `INSERT … ON DUPLICATE KEY UPDATE` on the dedup unique key; fact-row projection runs only when `affectedRows === 1` (new capture).

**Partial failure:** a failing record kind sets run `status = partial` and records the error in `errors_summary.kind_errors`; later kinds still run.

**In-process limitation:** API restart mid-run may leave `status = running` without `finished_at`.

**Read API:** `GET /api/cdr/patients` and `GET /api/cdr/patients/:slug` (feature `cdr.clinical-review.read` or `bullseye.viewer`, plus `requirePhiAccess()`); raw payload omitted unless `principal.canAccessPhi`.

### Clinical Review list contract (offset + COUNT)

Index lists (`GET /patients`, `/visits`, `/invoices`, `/payments`, `/line-items`) and per-patient lists (`GET /patients/:slug/visits`, `/patients/:slug/devices`) return `{ items, page, pageSize, total }` — not a cursor. Query parameters:

| Param            | Default              | Notes                                                                                                              |
| ---------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `page`           | 1 (1-based)          | Out-of-range pages return `{ items: [], page, pageSize, total }` (not 404)                                         |
| `limit`          | 25                   | Capped at 100                                                                                                      |
| `sort` + `order` | Per-resource default | Unknown `sort` is **400**. The allowlist is only columns an index can order (or inherently small per-patient sets) |

**Sort allowlists and the indexes they depend on:**

| Resource              | Sortable columns      | Default                                                                         | Index                                                                                                                                                                                                |
| --------------------- | --------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Patients              | `familyName`, `ehrId` | `familyName ASC`                                                                | `IX_cdr_patient_org_family_given` `(org_id, family_name, given_name)`; `IX_cdr_patient_org_ehr_id` `(org_id, ehr_id)` — the unique key `(org_id, ehr_system, ehr_id)` cannot order by `ehr_id` alone |
| Invoices              | `issuedAt`            | `issuedAt DESC`                                                                 | `IX_cdr_invoice_org_issued`                                                                                                                                                                          |
| Payments              | `paidAt`              | `paidAt DESC`                                                                   | `IX_cdr_payment_org_paid_at`                                                                                                                                                                         |
| Line items            | `slug`                | `slug ASC`                                                                      | unique slug                                                                                                                                                                                          |
| Visits (org-wide)     | `scheduledAt`         | `scheduledAt ASC` when `scheduledFrom` is present, otherwise `scheduledAt DESC` | `IX_cdr_visit_org_scheduled_active` `(org_id, scheduled_at, deactivated_at)`                                                                                                                         |
| Visits (per patient)  | `scheduledAt`         | `scheduledAt DESC`                                                              | `IX_cdr_visit_patient_scheduled`                                                                                                                                                                     |
| Devices (per patient) | `observedAt`          | `observedAt DESC`                                                               | per-patient counts are tiny                                                                                                                                                                          |

Amount columns and joined `location.name` / `staff.fullName` are **not** sortable. The UI sets `enableSorting: false` on those headers.

**COUNT:** one filtered QueryBuilder is cloned for `COUNT(*)` so the pager cannot drift from the row query. Search `q` is a leading-wildcard `LIKE` and cannot use an index — the UI requires at least 2 characters before sending `q`. Deep OFFSET is acceptable because sort is index-ordered; search/sort is the path to a distant record, and the pager is the completeness guarantee. Revisit if a filtered set routinely exceeds tens of thousands of rows (then keyset + estimated totals). The OFFSET+COUNT tradeoff is recorded in the engineering-standards R0 register.

**Patient detail:** `GET /patients/:slug` embeds identity, policies, `latestCapture`, `rawPayloadAccess`, and **measures** (500 most recent; session grouping needs a persisted NOAH session id before measures can page). Visits, devices, invoices, and payments are **not** embedded — the UI loads them from the list routes above so first paint is not a single blocking PHI blob. Those card queries keep previous rows only when the **patient slug** (and other filters) match — a slug change must not paint another patient's rows. Invoice expand fetches `GET /line-items?invoiceSlug=` and pages when an invoice has more than 100 lines (the list max); it states the remainder rather than looking complete.

Index-list `page` / `pageSize` / `sort` live in the URL. Page and sort changes **push** history so Back/Forward walk pages. Filter-driven resets and clamping a stale `?page=` that sits past the last page **replace** the current entry. Out-of-range pages from the API stay `{ items: [], total }`; the UI then clamps to the last page.

**Audit:** PHI list reads emit `req.audit.log` with `page`, `pageSize`, `sort`, and `count` in `details`. No PHI in `details`. Invoice/payment rows still use `patientSummaryRef` when `canAccessPhi === false`.

---

## 14. Billing import (CSV v1)

> **Live (Phase 6).** Nightly `sale.csv` / `line_item.csv` are the bulk writers. This UI-report Line Items export (full group) stays break-glass. After any `billing_ids_remapped_at` stamp (including no-op) it is **update-only** via `legacy_ehr_id` and cannot seed invoices or lines. The stale-line sweep — `deactivated_at` on remapped lines removed from the invoice group — is correct here and catastrophic on a nightly **delta**. The feed must not inherit it; tombstones come from `*_discarded_at` only. See [Suno file feed — architecture](./suno-file-feed-architecture.md).

Implemented in [`CdrBillingCsvImportService`](../apps/api/src/services/cdr/CdrBillingCsvImportService.ts) and [`sunoLineItemsCsvParser.ts`](../apps/api/src/cdr/adapters/suno/sunoLineItemsCsvParser.ts). **Not** part of [`CdrHarvestService`](../apps/api/src/services/cdr/CdrHarvestService.ts).

| Aspect                | Behavior                                                                                                                                                                                                                                                                |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Mechanism**         | `import_mechanism = batch_file` (`CDR_IMPORT_MECHANISMS.batch_file`)                                                                                                                                                                                                    |
| **Operator path**     | `POST /api/orgs/:slug/ehr-connection/import-billing-csv` (raw CSV body, ~10 MB limit). UI: **Data file imports** → **Break-glass UI-report CSVs** (closed) → **Import billing CSV**.                                                                                    |
| **Source**            | Suno **Reports → Sales → Line Items** export, all filters off (42-column header, case-sensitive)                                                                                                                                                                        |
| **Capture kind**      | One `cdr_source_capture` row per **grouped invoice** (`ehr_record_kind = invoice`) with embedded `lines[]` in `raw_payload` — not one capture per CSV row                                                                                                               |
| **Hash**              | [`sunoInvoiceCsvHashRecipe`](../apps/api/src/cdr/adapters/suno/sunoInvoiceCsvHashRecipe.ts) v1 over header + canonical line fields + occurrence index                                                                                                                   |
| **Line `ehr_id`**     | Synthetic `{invoiceNo}:{occurrenceKey}` — `serial_number` is stored on the fact row and remains part of the occurrence hash; occurrence index disambiguates bilateral rows that still collide (same item/qty/price, no serial)                                          |
| **Line sale-context** | `returned_at` / `exchanged_at` / `delivered_at` from CSV and Partner sale-items; CSV-only `serial_number`, `tier`, `referral_source`, `sub_referral_source` (display labels, no EHR ids; distinct from `cdr_patient.referral_source_name` / `sub_referral_source_name`) |
| **Patient gate**      | Skip whole invoice when `Patient ID` not in `cdr_patient` (no inline patient create)                                                                                                                                                                                    |
| **Transaction**       | One invoice group per DB transaction                                                                                                                                                                                                                                    |
| **Re-import**         | Unchanged hash → capture bump (`last_seen_at` / `seen_count`); fact columns are still re-projected via `upsertFact` (idempotent). Changed hash → re-project invoice + lines; lines removed from group → `deactivated_at` on stale `cdr_line_item` rows                  |

Dedup uses the same `cdr_source_capture` unique key as API harvest. Overlapping uploads with identical invoice content do not duplicate fact rows.

---

## 15. Noah KB export import (v1)

KB batch import is **not** part of scheduled harvest. Both paths share the same measure upsert and **source rank** (`noah_source` on `cdr_patient_measure`): KB outranks Suno, so a later harvest fills gaps only and cannot thin a populated KB blob. The nightly SFTP feed is not a NOAH source and is not live here.

| Aspect               | Behavior                                                                              |
| -------------------- | ------------------------------------------------------------------------------------- |
| **Mechanism**        | `import_mechanism = batch_file`                                                       |
| **Operator path**    | `POST /api/orgs/:slug/ehr-connection/import-noah-kb-xml` (raw XML, 50 MB limit)       |
| **Patient key**      | `cdr_patient.noah_patient_guid` (migration `1745645100019`); bootstrap via name + DOB |
| **Measure `ehr_id`** | `noah-kb:{hash}` — export has no action GUID                                          |
| **Suno `ehr_id`**    | Noah `action_id` UUID (migration `1745645100020` from legacy numeric row id)          |
| **`noah_source`**    | Set from the winning write; KB import stamps `noah_kb_export`                         |
| **v1 scope**         | AUDG, REMS, TYMP, SPCH only — FITG/device deferred                                    |

Full operator + engineering reference: [noah-kb-export-import.md](./noah-kb-export-import.md). Future options (FITG flag, S3, multi-file): same doc §Future options.

---

## 15. Billing CSV limitations (v1)

| Limitation                    | Impact                                                                                                                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Manual operator workflow      | Nightly `sale.csv` creates **`cdr_invoice`** rows. UI-report Line Items upload is break-glass and, after remap, update-only                                                           |
| Partial API line-item harvest | **`GET /v1/sale-items/`** runs during **Refresh API data** but attach-only (needs existing invoice); see [Suno sync § Sale items](./suno-cdr-patient-sync.md#sale-items--api-harvest) |
| Patients must pre-exist       | Unknown `Patient ID` skips the invoice group                                                                                                                                          |
| CSV synthetic line `ehr_id`   | CSV lines use `{invoiceNo}:{occurrence}`; API lines use Suno numeric `id` — both may coexist                                                                                          |
| Fragile header contract       | Parser rejects files whose header ≠ exact 42 columns                                                                                                                                  |
| Export scope is opaque        | CSV reflects whatever the operator exported — use **Reports → Sales → Line Items** with all filters off for the most complete extract                                                 |
| Invoice total derived         | `total_amount_cents` = sum of line `Line Total` values                                                                                                                                |
| Clinic/staff name matching    | CSV has display names only — import resolves `location_id` / `staff_ehr_user_id` by case-insensitive name match against API-harvested rows; run clinical sync first                   |
| Re-upload refreshes facts     | Identical CSV re-import dedupes captures but still re-projects invoice/line fact columns (idempotent upsert)                                                                          |
| Invoice payment source only   | `payment_source` on invoice is not linked to `cdr_patient_policy`; individual transactions live in `cdr_payment`                                                                      |
| Re-import soft-deletes lines  | Absent lines get `deactivated_at`; never hard-deleted                                                                                                                                 |
| PHI in transit                | CSV contains patient names; slim capture strips names before persist                                                                                                                  |

Operator FAQ: [clinical-data-repository-operations.md § FAQ](./clinical-data-repository-operations.md#9-faq).

---

## 15b. Payments import (CSV v1)

> **Target (not live).** Re-import is upsert-only — no deactivation of absent payments. That asymmetry with §14 is the one to cite: the feed follows this half (upsert; tombstones only from `*_discarded_at`), not the line-item stale sweep. See [Suno file feed — architecture](./suno-file-feed-architecture.md).

Implemented in [`CdrPaymentsCsvImportService`](../apps/api/src/services/cdr/CdrPaymentsCsvImportService.ts) and [`sunoPaymentsCsvParser.ts`](../apps/api/src/cdr/adapters/suno/sunoPaymentsCsvParser.ts).

| Aspect            | Behavior                                                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Mechanism**     | `import_mechanism = batch_file`                                                                                                                  |
| **Operator path** | `POST /api/orgs/:slug/ehr-connection/import-payments-csv`. UI: **Data file imports** → **Break-glass UI-report CSVs** → **Import payments CSV**. |
| **Source**        | Suno **Reports → Payments** — enable Refunds + Credit Payments; all 29 columns                                                                   |
| **Capture kind**  | One `cdr_source_capture` row per payment row (`ehr_record_kind = payment`)                                                                       |
| **Line linking**  | `Product Type` / `Product Subtype` / `Description` → `cdr_payment.line_item_id` when uniquely matched within invoice                             |
| **Patient gate**  | Skip row when `Patient ID` not in `cdr_patient`                                                                                                  |
| **Re-import**     | Upsert only — no deactivation of absent payments                                                                                                 |

---

## 15c. Payments CSV limitations (v1)

| Limitation                 | Impact                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------ |
| Manual operator workflow   | Export **Reports → Payments** with Refunds + Credit Payments enabled                                   |
| No live Suno payments API  | CSV only — no bearer token                                                                             |
| Line-item link best-effort | ~28% of sample rows unmatched (invoice-level `Multiple` payments, refunds with narrative descriptions) |
| Empty Charge ID            | Synthetic `ehr_id` `{invoiceNo}:{occurrenceKey}` for cash/check/refunds                                |
| Tilled/QBO fields          | Capture only — not fact columns                                                                        |
| No payment deactivation    | Partial re-uploads do not tombstone missing rows                                                       |

---

## 16. Billing — path to API harvest

**Live (partial):** `GET /v1/sale-items/` — incremental `line_item` harvest during **Refresh API data** (attach-only; service-date window + `updated_at__gte` watermark). Implemented in [`CdrHarvestService`](../apps/api/src/services/cdr/CdrHarvestService.ts) + [`sunoSaleItemProjections.ts`](../apps/api/src/cdr/adapters/suno/sunoSaleItemProjections.ts).

**Still CSV-only / blocked:**

| Area                                        | Blocker                                     |
| ------------------------------------------- | ------------------------------------------- |
| **`cdr_invoice` create/enrich**             | No sales/invoices partner endpoint          |
| **`type_code`/`subtype_code` on API lines** | No products endpoint (`product` is bare id) |
| **`cdr_payment`**                           | No payments partner endpoint                |
| **Cost / paid / adjusted on API lines**     | Not in sale-items payload                   |
| **Serial / tier / referral on API lines**   | Not in sale-items payload (CSV only)        |

`returned_at` / `exchanged_at` / `delivered_at` are projected from sale-items when the capture hash is new. Unchanged API captures do not re-project existing rows.

Full gap table: [Suno sync § Outstanding API billing gaps](./suno-cdr-patient-sync.md#outstanding-api-billing-gaps).

When Suno ships sales/invoices, products, and payments endpoints, follow-up slices add full `api_harvest` billing. CSV import remains a valid fallback.

> **Live (Phase 6).** `sale.csv` is the invoices writer that the Partner API never shipped. Payments, refunds, and adjustments arrive as nightly files, not as new Partner list endpoints. UI-report CSV stays break-glass and, after the remap stamp, is update-only. Sale-item harvest skips until `billing_ids_remapped_at` when billing facts exist. See [Suno file feed — architecture](./suno-file-feed-architecture.md).

**Vendor ask:** sales/invoices endpoint, products catalog, payments list, documented status enums, OpenAPI spec.

**Engineering migration:** new hash recipes (`hash_version` bump); native line `ehr_id` may require coexistence strategy with CSV-sourced synthetic ids — do not bulk-delete CSV rows. See [suno-cdr-patient-sync.md § Billing — future API harvest](./suno-cdr-patient-sync.md#billing--future-api-harvest).

---

## 16b. Suno patient intake import (read-only snapshots)

Practices may opt into Suno patient intake form import by assigning a Suno form ID and an append-only mapping version pinned to the canonical `arrow-patient-intake` template (`cdr_intake_form_assignment` and `cdr_intake_mapping_version`). When no active assignment exists for a practice, scheduled harvest and visit-day ticks make zero Suno form requests.

- **Suno access:** strictly HTTP `GET` through `SunoClient` using the practice's existing EHR credentials (`GET /v1/forms/:formId/` and `GET /v1/forms/:formId/submissions/`). Form IDs are validated against a strict opaque-ID pattern and URL-encoded before requests; query parameters carry only non-PHI watermark/ordering/pagination keys. Never calls Jotform or NOAH.
- **Immutable snapshots & versioning:** raw submission payloads land in `cdr_source_capture` (`ehr_record_kind = 'intake_submission'`). Each distinct canonical answer set (`canonical_answers_sha256`, invariant to header-role reconfigurations and capture hash-recipe bumps) creates a new immutable `cdr_intake_snapshot` row (`snapshot_version` 1, 2, ...). Editing a mapping creates a new mapping version without mutating prior snapshots.
- **Mutable link & unmatched queue:** `cdr_intake_snapshot_link` holds one mutable link row per snapshot (`patient_id`, `visit_id`, `unmatched_reason`). Auto-attach matches exact active `cdr_patient` rows within the same practice and binds visits without overwriting `cdr_patient`, `cdr_patient_policy`, `consent_decision`, or `workflow_*` tables. Unmatched submissions appear in the view-only **Unmatched intake** queue (`patient_not_synced` or `missing_patient_id`) and auto-attach on subsequent syncs for up to 30 days.
- **Drift & DSSI-11:** unknown questions, missing mapped questions, or changed options never abort a submission; raw values are preserved in `unmapped_answers_json`, non-PHI drift counts and question IDs are recorded in `cdr_intake_drift_event`, and status derives as `drifted` until a new mapping version is saved. DSSI-11 scores are computed by `evaluateDssi11Outcome` only when the published reference text and option bands match verbatim (currently gated on published reference approval and returning `unavailable` until populated); wording/option drift returns `withheld` rather than failing the snapshot.
- **Deactivation retention & kill switch:** soft-deactivating an assignment stops all future Suno form reads while keeping previously imported snapshots and existing unmatched queue rows visible. Staff chart/visit/unmatched intake routes require `cdr.clinical-review.read`, `canAccessPhi`, fail-closed audit logging, and the DB-only `platform.patient_intake_view_enabled` switch (default off; returns `404` when off).

---

## 17. Known limitations

- Scheduled harvest is a one-off Fargate task (EventBridge every 30 minutes) for orgs that opt in. Due practices harvest concurrently under cluster-wide caps (`suno.scheduledHarvestMaxConcurrent` / `MaxConcurrentHeavy`); incrementals acquire before queued orgs (queued still sit in the `fulls` wave, then take an incremental lease). A queued `pending_full_resync_at` is due-now watermarked incremental on that same Fargate task — not `mode: full`. Attended Refresh API data / Break-glass full harvest, clinical measures, and billing CSV stay on-demand buttons and take a per-org lease (`class = attended`) outside those caps; that lease is unique per API task and is renewed while the run is live. **Bring current** is removed. See [Suno file feed — architecture](./suno-file-feed-architecture.md).
- No S3 archival worker, no rehydration API.
- No DB-level enforcement of org-type eligibility or cross-table `org_id` equality.
- No automated integrity job for org mismatches (optional follow-up).
- Suno `/api/patients?query=…` overlay not consumed by harvest (projections exist for future use).
