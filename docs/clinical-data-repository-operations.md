# Clinical Data Repository (CDR) — Operations & Admin Guide

> Last reviewed against code: 2026-05-12
>
> Audience: business analysts, customer success, platform administrators, and deployment engineers.
>
> Related: [Clinical Data Repository — Architectural Reference](clinical-data-repository-architecture.md), [Identity & Authentication — Operations Guide](identity-and-auth-operations.md), [../README.md](../README.md).

This guide explains **what** the CDR stores, **who** may have clinical data, and **how** imports relate to runs and captures. For table columns and indexes, use the architectural reference.

**V1 scope:** patients and insurance policies (via ingest). Visits, invoices, line items, devices, and audiologic measures are designed but not migrated yet — see [cdr-deferred-clinical-entities.md](./cdr-deferred-clinical-entities.md).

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

- **Single tenant-scoped home** for patients, visits, invoices, line items, hearing devices, insurance policies, and structured audiologic measurements — all tied to an **organization** (practice).
- **Provenance:** every import session is tracked (`cdr_ingestion_run`), and every distinct version of a vendor payload is tracked (`cdr_source_capture`) with optional long-term archive hooks.
- **Stable public identifiers (`slug`)** so URLs and support tickets never expose database row numbers.

---

## 2. Which organizations may hold clinical data

Only **Audiology Practice** and **ENT Practice** org types may receive CDR writes. The API enforces this via [`assertOrgEligibleForCdrWrite`](../apps/api/src/services/cdrAccess.ts); other org types receive a **422** problem response (`cdr-org-not-eligible`).

Networks, investors, support-service orgs, etc. **cannot** store rows in `cdr_*` tables through Quiver’s write path.

---

## 3. Runs, captures, and fact rows

| Concept            | Plain language                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------------- |
| **Ingestion run**  | “We imported this file / ran this sync at 2am.” One row per attempt.                           |
| **Source capture** | “This exact version of vendor record X.” Same payload re-seen updates counters, not row count. |
| **Fact row**       | Quiver’s extracted view: patient, visit, invoice, etc.                                         |

**Manual entry:** creating a patient, visit, or invoice through UI still creates a minimal run + capture so provenance stays complete. Some child rows (policy, device, measure, line item) may omit a capture when the UI allows quick edits.

---

## 4. Why full nightly exports do not bloat us

Many vendors send a **full dump every night**. Most rows are unchanged. Quiver hashes a **recipe-selected** subset of each payload; if the hash matches yesterday’s, we **update timestamps and counters** on the existing capture instead of inserting a duplicate row. That keeps Aurora storage and write IOPS predictable.

---

## 5. Patient measurements (class vs type)

- **Class** answers _why_ we measured (e.g. diagnostic vs verification).
- **Type** answers _what_ we measured (e.g. audiogram vs real-ear).

The **shape of the JSON** in the `data` column depends on **type**, not class. Examples:

| class_code | type_code | Meaning (illustrative)                |
| ---------- | --------- | ------------------------------------- |
| `VERI`     | `REMS`    | Real-ear verification of a fitting    |
| `DIAG`     | `AUDG`    | Diagnostic audiogram                  |
| `PROM`     | `PROM`    | Patient questionnaire / outcomes form |

Authoritative lists: `MEASURE_CLASSES`, `MEASURE_TYPES` in `@quiver/types` (see architecture doc §7).

---

## 6. Glossary

| Term              | Meaning                                                                    |
| ----------------- | -------------------------------------------------------------------------- |
| **Run**           | `cdr_ingestion_run` — one import / sync session.                           |
| **Capture**       | `cdr_source_capture` — one unique payload version of a vendor record.      |
| **Slug**          | 24-character public id; safe to paste into URLs and tickets.               |
| **EHR id**        | Vendor’s identifier for an entity (`ehr_id` column on the matching table). |
| **Archived**      | Future: payload moved to S3; DB row kept with pointer (`archive_uri`).     |
| **Measure class** | `class_code` — clinical purpose of a test.                                 |
| **Measure type**  | `type_code` — modality / JSON schema selector.                             |

---

## 7. Raw payload vs discrete fields

- **`raw_payload` on captures:** the vendor’s **complete** record as received (subject to your PHI policies). Used for audit, replay, and future field extraction.
- **Discrete columns on fact tables:** Quiver-normalized fields plus optional `ehr_*` mirrors of vendor-specific columns.
- **`data` on `cdr_patient_measure`:** structured **Quiver** payload for that measure type/version — not the same as `raw_payload`.

### Vendor code sets vs Quiver vocabularies

Some EHR vendors hand us **fixed numeric ids** for things like phone type, honorific, marital status, preferred contact channel, and lifecycle segment (Suno: `phone_type`, `title`, `marital_status`, `preferred_communication_method`, `crm_segment`). Those are **vendor namespaces** — different vendors will reuse the same numbers with different meanings — so the adapter translates them to Quiver-normalized codes before writing. The CDR column on `cdr_patient` always holds a **Quiver** code (see [`PHONE_TYPES`](../packages/types/src/phoneTypes.ts), [`PERSON_TITLES`](../packages/types/src/personTitles.ts), [`MARITAL_STATUSES`](../packages/types/src/maritalStatuses.ts), [`COMMUNICATION_METHODS`](../packages/types/src/communicationMethods.ts), [`CRM_SEGMENTS`](../packages/types/src/crmSegments.ts)), while the original vendor integer remains on the capture's `raw_payload`. Suno's exact mapping table lives in [Suno Hub — CDR patient sync](./suno-hub-cdr-patient-sync.md#suno-code-sets).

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
