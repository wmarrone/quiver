# Clinical Data Repository (CDR) — Operations & Admin Guide

> Last reviewed against code: 2026-08-17
>
> Audience: business analysts, customer success, platform administrators, and deployment engineers.
>
> Related: [Clinical Data Repository — Architectural Reference](clinical-data-repository-architecture.md), [Identity & Authentication — Operations Guide](identity-and-auth-operations.md), [../README.md](../README.md).

This guide explains **what** the CDR stores, **who** may have clinical data, and **how** imports relate to runs and captures. For table columns and indexes, use the architectural reference.

**V1 scope:** clinics, vendor staff, patients, insurance policies, visits, devices, and audiologic measures via **API harvest** _or_ **NOAH KB XML batch import**; **billing via the nightly SFTP feed** (`sale`, `line_item`, `payment`, `refund`, `adjustment`) plus break-glass Line Items / Payments UI-report uploads. See [noah-kb-export-import.md](./noah-kb-export-import.md) for KB file import.

> **Live (Phase 6).** The bulk billing path is the nightly SFTP feed. UI-report Line Items / Payments exports stay break-glass and, after any remap stamp, cannot seed invoices, lines, or payments. Patients and appointments are file-plus-watermarked-API. The glossary below is the live model. See [Suno file feed — architecture](./suno-file-feed-architecture.md).

Two structural notes that often come up in scoping:

- **Clinics land on the same `location` table everyone else uses.** Suno-harvested clinics attach through `location_ehr_link` (`ehr_system` / `ehr_id` on the link, not on `location`). Manually created Locations have no link until an EHR clinic is mapped. There is no separate `cdr_clinic` table. See [IWMS operations §1a](iwms-operations-and-portfolio-scoping.md#1a-location-vs-ehr-clinic).
- **Quiver users and vendor staff are kept separate, and can be linked.** Quiver `user` is the platform login (Cognito-backed, globally unique email). `cdr_ehr_user` is the per-org vendor staff roster pulled from the EHR. When a Quiver login also exists in the vendor roster, the per-org `user_org_membership` row can carry an optional pointer to that vendor staff record.

---

## Table of contents

1. [What the CDR gives the business](#1-what-the-cdr-gives-the-business)
2. [Which organizations may hold clinical data](#2-which-organizations-may-hold-clinical-data)
3. [Runs, captures, and fact rows](#3-runs-captures-and-fact-rows)
4. [Why full nightly exports do not bloat us](#4-why-full-nightly-exports-do-not-bloat-us)
5. [Patient measurements (class vs type)](#5-patient-measurements-class-vs-type)
6. [Glossary](#6-glossary)
7. [Raw payload vs discrete fields](#7-raw-payload-vs-discrete-fields)
8. [Adding a new EHR vendor or measure type](#8-adding-a-new-ehr-vendor-or-measure-type)
9. [FAQ](#9-faq)

---

## 1. What the CDR gives the business

- **Single tenant-scoped home** for clinic locations, vendor staff, patients, visits, invoices, line items, hearing devices, insurance policies, and structured audiologic measurements — all tied to an **organization** (practice).
- **Provenance:** every import session is tracked (`cdr_ingestion_run`), and every distinct version of a vendor payload is tracked (`cdr_source_capture`) with optional long-term archive hooks.
- **Stable public identifiers (`slug`)** so URLs and support tickets never expose database row numbers.
- **One identity story per concept:** clinics live in `location` (shared with manually created locations; EHR identity on `location_ehr_link`); Quiver logins live in `user`; vendor staff live in `cdr_ehr_user`. The CDR never duplicates a Quiver concept just because the EHR also names it.

---

## 2. Which organizations may hold clinical data

Only **Audiology Practice** and **ENT Practice** org types may receive CDR writes. The API enforces this via [`assertOrgEligibleForCdrWrite`](../apps/api/src/services/cdrAccess.ts); other org types receive a **422** problem response (`cdr-org-not-eligible`).

Networks, investors, support-service orgs, etc. **cannot** store rows in `cdr_*` tables through Quiver’s write path.

---

## 3. Runs, captures, and fact rows

| Concept            | Plain language                                                                                                             |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| **Ingestion run**  | “We imported this file / ran this sync at 2am.” One row per attempt.                                                       |
| **Source capture** | “This exact version of vendor record X.” Same payload re-seen updates counters, not row count.                             |
| **Fact row**       | Quiver’s extracted view: patient, vendor staff, visit, invoice, etc. For harvested clinics the “fact row” is a `location`. |

**Ingest order (per run):** clinics → vendor staff → patients → patient insurance policies. Each kind upserts a Quiver-side row (or in the clinic case, a `location` row) and links it back to the capture that produced it. Manual entry through the UI still creates a minimal run + capture so provenance stays complete.

**Audit:** every harvested clinic that materially changes the `location` row emits a `LOCATION_CREATED` / `LOCATION_UPDATED` / `LOCATION_DEACTIVATED` audit event, the same actions used by the manual `/api/locations` admin UI. No-op re-runs of an unchanged payload do **not** emit audit rows.

---

## 4. Why full nightly exports do not bloat us

Many vendors send a **full dump every night**. Most rows are unchanged. Quiver hashes a **recipe-selected** subset of each payload; if the hash matches yesterday’s, we **update timestamps and counters** on the existing capture instead of inserting a duplicate row. That keeps Aurora storage and write IOPS predictable.

---

## 5. Patient measurements (class vs type)

- **Class** answers _why_ we measured (e.g. diagnostic vs verification).
- **Type** answers _what_ we measured (e.g. audiogram vs real-ear).

The **shape of the JSON** in the `data` column depends on **type**, not class. Examples:

| class_code | type_code | Meaning (illustrative)                                                                                                                                                                                                      |
| ---------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VERI`     | `REMS`    | Real-ear verification of a fitting; **Bullseye** scores **REIG @ 65 dB SPL** vs NAL **REIG** targets (`TargetGain`). See [Bullseye clinical](./bullseye-clinical.md) and [Bullseye engineering](./bullseye-engineering.md). |
| `DIAG`     | `AUDG`    | Diagnostic audiogram                                                                                                                                                                                                        |
| `PROM`     | `PROM`    | Patient questionnaire / outcomes form                                                                                                                                                                                       |

Authoritative lists: `MEASURE_CLASSES`, `MEASURE_TYPES` in `@quiver/types` (see architecture doc §7).

---

## 6. Glossary

| Term                    | Meaning                                                                                                                                                                                        |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Run**                 | `cdr_ingestion_run` — one import / sync session.                                                                                                                                               |
| **Capture**             | `cdr_source_capture` — one unique payload version of a vendor record.                                                                                                                          |
| **Slug**                | 24-character public id; safe to paste into URLs and tickets.                                                                                                                                   |
| **EHR id**              | Vendor’s identifier for an entity (`ehr_id` column on the matching table).                                                                                                                     |
| **Archived**            | Future: payload moved to S3; DB row kept with pointer (`archive_uri`).                                                                                                                         |
| **Measure class**       | `class_code` — clinical purpose of a test.                                                                                                                                                     |
| **Measure type**        | `type_code` — modality / JSON schema selector.                                                                                                                                                 |
| **REMS measure `data`** | JSON schema v1 for real-ear measures; field semantics in [NOAH clinical measures](./noah-clinical-measures.md#62-rems) §6.2 REMS.                                                              |
| **REUR**                | Real-ear unaided response — SPL measured in the ear canal without amplification.                                                                                                               |
| **REAR**                | Real-ear aided response — SPL measured in the ear canal with the hearing instrument active.                                                                                                    |
| **REIG**                | Real-ear insertion gain — target or measured gain provided by the aid (Noah `TargetGain`; not SPL). Bullseye: [clinical](./bullseye-clinical.md), [engineering](./bullseye-engineering.md).    |
| **Quiver user**         | A login on the platform (`user` table). One per human; not tied to a single org.                                                                                                               |
| **Vendor staff**        | A staff record harvested from the EHR (`cdr_ehr_user`). Per-org. May or may not have a corresponding Quiver login.                                                                             |
| **Hybrid `location`**   | The single `location` table holds both manually entered locations and EHR-harvested clinics. Vendor clinic identity lives on `location_ehr_link` (`ehr_system` / `ehr_id`), not on `location`. |
| **`batch_file` run**    | An ingestion run created by operator file upload (e.g. Suno Line Items CSV). Distinct from **`api_harvest`** (bearer-token sync).                                                              |

---

## 7. Raw payload vs discrete fields

- **`raw_payload` on captures:** the vendor’s **complete** record as received (subject to your PHI policies). Used for audit, replay, and future field extraction.
- **Discrete columns on fact tables:** Quiver-normalized fields plus optional `ehr_*` mirrors of vendor-specific columns.
- **`data` on `cdr_patient_measure`:** structured **Quiver** payload for that measure type/version — not the same as `raw_payload`.

### Vendor code sets vs Quiver vocabularies

Some EHR vendors hand us **fixed numeric ids** for things like phone type, honorific, marital status, preferred contact channel, and lifecycle segment (Suno: `phone_type`, `title`, `marital_status`, `preferred_communication_method`, `crm_segment`). Those are **vendor namespaces** — different vendors will reuse the same numbers with different meanings — so the adapter translates them to Quiver-normalized codes before writing. The CDR column on `cdr_patient` always holds a **Quiver** code (see [`PHONE_TYPES`](../packages/types/src/phoneTypes.ts), [`PERSON_TITLES`](../packages/types/src/personTitles.ts), [`MARITAL_STATUSES`](../packages/types/src/maritalStatuses.ts), [`COMMUNICATION_METHODS`](../packages/types/src/communicationMethods.ts), [`CRM_SEGMENTS`](../packages/types/src/crmSegments.ts)), while the original vendor integer remains on the capture's `raw_payload`. Suno's exact mapping table lives in [Suno — CDR patient sync](./suno-cdr-patient-sync.md#suno-code-sets).

---

## 8. Adding a new EHR vendor or measure type

- **New EHR:** add one entry to `EHR_SYSTEMS` in [`packages/types/src/ehrSystems.ts`](../packages/types/src/ehrSystems.ts) with the next numeric `code`. No string literals like `'suno'` in services — import the map.
- **New vendor code set:** when a new EHR exposes its own numeric enumeration for a column already modeled in `cdr_patient` (phone type, title, marital status, contact preference, CRM segment, …), create a `<vendor>CodeSets.ts` alongside its adapter that maps vendor codes to the existing Quiver vocabulary keys. Extend the Quiver vocabulary in `@quiver/types` first if the vendor has a value Quiver does not yet model.
- **New import channel:** extend `CDR_IMPORT_MECHANISMS` if you introduce a mechanism beyond file / API / manual.
- **New measure class or modality:** extend `MEASURE_CLASSES` or `MEASURE_TYPES` in `@quiver/types`. DB already stores 4-char codes; add Zod schemas beside adapters when you implement ingest.

---

## 9. FAQ

**Can we re-run the same CSV safely?**  
Yes — captures dedupe on the hash key; unchanged rows bump `seen_count` instead of duplicating.

**What happens when we soft-delete a patient?**  
Set `deactivated_at`. Hard deletes are reserved for legal/retention workflows, not day-to-day.

**When will raw JSON leave the database?**  
Only when the future archival worker uploads to S3 and nulls `raw_payload` per policy. The capture **row** remains for FK integrity.

**Who can see raw payloads?**  
Same PHI rules as the rest of the chart — role-gated in the application layer (not yet implemented in this slice).

**Where do clinics from the EHR end up?**  
In the same `location` table the admin UI uses. Harvest creates or reuses a Location and upserts a `location_ehr_link` with `ehr_system`, `ehr_id`, and a pointer to the capture. Manually created Locations have no link until an EHR clinic is mapped. Patient detail resolves “preferred clinic” by looking up `(org_id, ehr_system, preferred_clinic_ehr_id)` on `location_ehr_link`, then the linked Location.

**Can a Quiver user be linked to their EHR staff record?**  
Yes — per org, via the optional `user_org_membership.cdr_ehr_user_id` pointer to `cdr_ehr_user`. The link is per-membership (so the same person joining two practices can be linked twice with different vendor identities). If we delete the vendor staff row, the membership pointer is automatically cleared (`ON DELETE SET NULL`) and the Quiver login itself is untouched. On the Users roster, **Invite** on an unmatched EHR staff row creates that link and pre-provisions an `invited` Quiver user when the email is on an active auth domain.

**Why don't invoices appear after sync?**  
Billing is not part of API harvest. Invoices come from the nightly `sale` file — use **Import pending files now** on the EHR connection when a drop is already here. **Import billing CSV** (Suno Reports → Line Items) stays under **Break-glass UI-report CSVs** on **Data file imports**; after remap it cannot seed invoices. The patient must already exist.

**Can I re-upload the same billing file?**  
Yes — unchanged invoices dedupe at the capture layer; changed rows re-project; lines removed from an invoice group get `deactivated_at`.

**Can I upload overlapping date ranges?**  
Yes — unchanged invoices dedupe (no duplicate fact rows). Each upload creates a new run; `records_written` reflects only new/changed captures.

**What's missing vs Suno for billing?**  
Intra-day payment and invoice creates wait on tonight’s drop (or break-glass UI-report upload). Watermarked sale-item harvest attaches lines after remap. There is no Partner payments endpoint.
