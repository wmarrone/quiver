# NOAH KB export import

Reference for importing NOAH ES Knowledge Base XML exports into the Clinical Data Repository (CDR). Bullseye reads stored `cdr_patient_measure.data` JSON only.

> **This is a historical, one-off import path, not the primary source.** NOAH ES is the primary source for diagnostic and fitting data (ADR-0016). The KB export tool has hard size limits and omits each action's private data slot, so it is not a long-term ingest path. It stays supported for historical imports, and KB-imported rows may feed Bullseye and Arrow Speech Index **only for a practice with no NOAH ES connection**. Once a practice connects to NOAH ES, its KB rows are either confirmed and taken over by NOAH ES or retired. The "dual ingest" workflow with Suno below describes how the import was built; Suno measure harvest is being retired and is not a path to plan new work on.

Related: [NOAH clinical measures](./noah-clinical-measures.md) (payloads and measure fields), [cdr-ingest-and-clinical-review-operations.md](./cdr-ingest-and-clinical-review-operations.md) (operator workflow), [clinical-data-repository-architecture.md](./clinical-data-repository-architecture.md) (schema).

## Overview

Suno Partner API clinical-measures harvest is throttled (~7 hours for ~800 patients at default pacing). NOAH KB practice exports contain the same HIMSA XML as Suno `noah-sessions`, often with **more actions** and richer audiogram subtrees, without per-patient API pagination.

**Dual ingest (v1):**

| Path                          | When to use                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------- |
| **NOAH KB batch import**      | Bulk AUDG/REMS/TYMP/SPCH for a practice; stamp `noah_patient_guid` on first import          |
| **Suno API per-patient sync** | Deltas after export, USLG, `privateBlob` audiogram enrichment, patients missing from export |

```mermaid
flowchart TD
  ExportFile["NOAH KB XML file"]
  Parse["noahKbExportParser"]
  Match["noahKbExportPatientResolve"]
  Adapt["adaptNoahKbExportAction"]
  Upsert["noahClinicalUpsert"]
  Measure["cdr_patient_measure"]
  ExportFile --> Parse --> Match --> Adapt --> Upsert --> Measure
```

## Operator path

1. **Prerequisite:** Run **Sync now** (Suno patient/visit/device harvest) so `cdr_patient` rows exist. Org-wide Noah measure API backfill is **not** required.
2. Export practice KB from NOAH ES (practice-wide XML).
3. Platform admin → org → **Data file imports** → **Import NOAH KB export**.
4. Upload **one XML file** per import (50 MB limit). Multi-file practice exports: run import once per file.
5. Review **Recent file imports** — type **NOAH KB export**; run stats in `errors_summary.noah_kb_import`.

**API:** `POST /api/orgs/:slug/ehr-connection/import-noah-kb-xml`  
Body: raw XML. Header: `X-Import-Filename`. `import_mechanism = batch_file`.

## Patient matching

`cdr_patient.ehr_id` is the Suno numeric list id, not the Noah patient GUID.

| Step          | Rule                                                                                                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Primary**   | `cdr_patient.noah_patient_guid = export NOAHPatientGUID`                                                                                                                 |
| **Bootstrap** | When GUID null: normalized `FirstName` + `LastName` + `DateofBirth` ↔ `given_name` + `family_name` + `date_of_birth` (UTC date-only). **Exactly one** Suno row required. |
| **Write**     | On unique bootstrap match, set `noah_patient_guid` (idempotent).                                                                                                         |
| **Skip**      | Zero matches, 2+ matches, or export missing DOB                                                                                                                          |

**Also hydrated from Suno:** `noah-sessions` → `session.patient_id` / `session_data.patientId` during API clinical-measures harvest.

## Measure routing

Export `TypeOfData` + HIMSA XML root → same routes as Suno numeric `data_type`:

| Export / root                                      | Route         | v1 import                    |
| -------------------------------------------------- | ------------- | ---------------------------- |
| Audiogram / `HIMSAAudiometricStandard`             | AUDG          | ✓                            |
| Real Ear / `HIMSARemStandard`                      | REMS          | ✓                            |
| Impedance / `AcousticImpedanceCompleteMeasurement` | TYMP          | ✓                            |
| Speech / QuickSIN                                  | SPCH          | ✓                            |
| Fitting / Selection                                | FITG + device | Skipped (see Future options) |
| Journal / Questionnaire / Remote                   | skip          | —                            |
| Suno USLG (137)                                    | USLG          | API only — not in export     |

## ehr_id assignment

| Source    | `ehr_id`                                                                                      |
| --------- | --------------------------------------------------------------------------------------------- |
| Suno API  | Noah `action_id` UUID (canonical). FITG: `{action_id}:fitg`                                   |
| KB export | Always `noah-kb:{hash}` — export has **no action GUID**                                       |
| Legacy    | One-time migration `1745645100020-NoahMeasureEhrIdToActionGuid` rewrites numeric Suno row ids |

**Cross-source dedup** is identity, then rank. Lookup order: (1) `observedAt ± 60s` for the same patient and `typeCode` — a hash match in that window is a replay (`contentDedupSkips`); a **single** row with different content is the same action (adopt its `ehr_id`, then source rank writes). Two or more unmatched rows in the window are left alone so a new `noah-kb:*` row is not glued onto the wrong UUID. (2) content-hash fallback across all active measures for that patient/type (legacy 6h offset duplicates and identical re-imports) — hash-only, so it never adopts a thinner Suno row. When ±60s identity finds a different-content Suno UUID, rank merge runs — KB outranks Suno, so the export blob replaces the harvest blob.

## Run stats (`errors_summary.noah_kb_import`)

| Counter                                                | Meaning                                                      |
| ------------------------------------------------------ | ------------------------------------------------------------ |
| `patientsSeen` / `patientsMatched` / `patientsSkipped` | Patient blocks processed                                     |
| `patientsAmbiguous` / `patientsMissingDob`             | Bootstrap failures                                           |
| `noahPatientGuidWritten`                               | Demographics bootstrap GUID stamps                           |
| `actionsSeen` / `actionsProjectable`                   | Clinical actions seen / projected                            |
| `measuresWritten`                                      | Fact row saved — rank skip and same-hash replay do not count |
| `contentDedupSkips`                                    | Skipped — matching Suno row already has same content         |
| `actionsSkippedByScope`                                | FITG/device skipped in v1                                    |

## Dual-source workflow

KB is the higher-ranked source. A later Suno harvest may fill missing top-level `data` keys and null visit/device links; it must not thin a populated KB blob.

**New practices:** Suno patient sync → KB upload (bulk measures) → per-patient Suno sync when the patient is seen (fills only).

**Existing orgs:** Optional GUID backfill via re-import or per-patient Suno sync. If a harvest already overwrote a KB measure (same `ehr_id`, thinner `data`), restore by **re-importing the KB XML** after ranked writes are deployed. A scoping check that lists zero overwrite candidates is not “no re-import needed” — historical “export not richer → skip” rows never grew a KB capture on that id, and practice-wide re-import covers both overwrites and skips.

**Residual:** a later KB import full-applies and can replace keys that came from Suno's `privateBlob` on an overlapping action. Those keys are not Suno-only data: `privateBlob` is NOAH's private data passed through, and audiogram masking levels and bone conduction are also in the export's public `HIMSAAudiometricStandard`, which the projection reads. Re-harvest of that action will fill a key back only if it is missing at the top level of `data`.

## Spike findings (locked)

- Export action envelope: only `TypeOfData`, `Description`, `ActionDate`, `LastModifiedDate`, `PublicData` — **0/6049** action UUIDs.
- Org 8 demographics bootstrap: **745/879** unique name+DOB matches; **89** missing export DOB; **3** ambiguous.
- Suno `noah-sessions` `patient_id` = export `NOAHPatientGUID` (verified 5/5 live pairs).

## Limitations (v1)

- No S3 automation; no incremental `LastModifiedDate` filter
- No multi-file/zip upload
- No FITG / device enrichment from export (see Future options)
- `ActionDate` is practice-local wall time (no `Z`). Import resolves timezone from Suno patient capture `practice.timezone` (requires patient sync first). Falls back to UTC with `timezoneWarning` in run stats when unavailable.
- ~5% patients may not match on first import (not in Suno sync or name/DOB drift)

## Local duplicate cleanup (dev only)

If KB import ran before timezone-aware parsing, the same measure may exist twice: one Suno UUID row and one `noah-kb:*` row with identical projected `data` but `observed_at` offset by the practice UTC offset (e.g. 6 hours for US Central).

**Not a production migration.** For local databases only:

```bash
# preview duplicates for org 8
npx tsx scripts/cdr/cleanup-kb-measure-duplicates.ts --org-id 8

# delete noah-kb:* rows that match a canonical Suno measure by content hash
npx tsx scripts/cdr/cleanup-kb-measure-duplicates.ts --org-id 8 --apply
```

## Future options

Permanent roadmap for deferred capabilities (not tracked in temporary plan files):

### `includeFittingHistory` (FITG + device from export)

- **Motivation:** Export often has 5–10× more fitting/selection actions than API harvest. `PrivateFittingData` is not cleartext: it is base64 of a manufacturer envelope with a bzip2 payload, which the XCEED decoder does not accept (see [NOAH clinical measures §4](./noah-clinical-measures.md#4-manufacturer-private-data)). NOAH ES fitting capture supersedes this flag for connected practices.
- **v1 workaround:** Org-wide or per-patient Suno API harvest for FITG; re-import later when flag exists.
- **Intended shape:** `POST import-noah-kb-xml?includeFittingHistory=true` or request body flag → `{ fitgMeasures: true, deviceEnrichment: true }`; admin UI checkbox default off.

### Multi-file / zip upload

- **Motivation:** Practice exports often split across 4–5 XML files (~50 MB total).
- **v1 workaround:** One file per upload (same as multiple billing CSVs).

### S3 drop automation

- **Motivation:** Unattended ingest from practice-export bucket.
- **v1 workaround:** Manual admin upload.

### Incremental import by `LastModifiedDate`

- **Motivation:** Re-upload only changed actions after initial bulk import.
- **v1 workaround:** Full file re-import (capture hash dedupes unchanged rows).

### Demographics tie-breakers (missing DOB)

- **Motivation:** 89/879 org-8 export patients lack `DateofBirth`.
- **v1 workaround:** Skip until Suno sync + per-patient API provides GUID via `noah-sessions`.

## Code map

| Component                  | Path                                                                                               |
| -------------------------- | -------------------------------------------------------------------------------------------------- |
| XML parser                 | [`noahKbExportParser.ts`](../apps/api/src/cdr/adapters/suno/noahKbExportParser.ts)                 |
| Practice timezone          | [`sunoPracticeTimezone.ts`](../apps/api/src/cdr/adapters/suno/sunoPracticeTimezone.ts)             |
| TypeOfData routing         | [`noahExportTypeMap.ts`](../apps/api/src/cdr/adapters/suno/noahExportTypeMap.ts)                   |
| Source-agnostic action     | [`noahClinicalAction.ts`](../apps/api/src/cdr/adapters/suno/noahClinicalAction.ts)                 |
| Patient resolve            | [`noahKbExportPatientResolve.ts`](../apps/api/src/cdr/adapters/suno/noahKbExportPatientResolve.ts) |
| Shared upsert              | [`noahClinicalUpsert.ts`](../apps/api/src/services/cdr/noahClinicalUpsert.ts)                      |
| Import service             | [`CdrNoahKbExportImportService.ts`](../apps/api/src/services/cdr/CdrNoahKbExportImportService.ts)  |
| Suno harvest (API path)    | [`noahClinicalHarvest.ts`](../apps/api/src/services/cdr/noahClinicalHarvest.ts)                    |
| `noah_patient_guid` column | [`CdrPatient.ts`](../apps/api/src/entities/CdrPatient.ts), migration `1745645100019`               |
| Canonical ehr_id migration | migration `1745645100020`                                                                          |

## Suno API vs KB import

|                  | Suno API harvest                                        | KB import                                  |
| ---------------- | ------------------------------------------------------- | ------------------------------------------ |
| Speed            | Throttled per patient                                   | Single file, no API                        |
| Coverage         | Recent + USLG + privateBlob                             | Bulk history; no USLG                      |
| Patient key      | Suno list `ehr_id` + `noah_patient_guid` after sessions | `NOAHPatientGUID` + demographics bootstrap |
| Measure `ehr_id` | Noah `action_id` UUID                                   | `noah-kb:{hash}`                           |
