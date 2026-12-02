# Suno file feed — architecture

> Audience: platform operators, engineers, and security reviewers.
>
> Related: [Suno CDR patient sync](suno-cdr-patient-sync.md), [CDR architecture](clinical-data-repository-architecture.md), [CDR ingest operations](cdr-ingest-and-clinical-review-operations.md), [CDR operations](clinical-data-repository-operations.md), [SFTP file relay](sftp-relay-operations.md), [NOAH KB export/import](noah-kb-export-import.md), [NOAH clinical measures](noah-clinical-measures.md).

This is the live contract for the nightly SFTP CSV feed. [Suno CDR patient sync](suno-cdr-patient-sync.md) is the HTTP harvest companion — field maps and watermarks, not a second contract. A code disagreement is a **defect against this page**.

Patient, appointment, billing, and hearing-aid practice files apply on the scheduled harvest tick. Hearing-aid unique columns overlay `cdr_patient_device`; serial, model, and ear stay API-owned. Devices are not on the equal-trust triplet. Open residuals live in [§16 Known limitations](#16-known-limitations).

## Table of contents

1. [Identity (confirmed)](#1-identity-confirmed)
2. [Why the scheduled tick survives](#2-why-the-scheduled-tick-survives)
3. [Pipeline and prefixes](#3-pipeline-and-prefixes)
4. [Manifest and state machine](#4-manifest-and-state-machine)
5. [Gap detection](#5-gap-detection)
6. [Source map](#6-source-map)
7. [Two precedence regimes](#7-two-precedence-regimes)
8. [Dependency graph](#8-dependency-graph)
9. [Metadata (live)](#9-metadata-live)
10. [Locked importer rules](#10-locked-importer-rules)
11. [Residual API](#11-residual-api)
12. [Operator surface](#12-operator-surface)
13. [Schema inventory](#13-schema-inventory)
14. [Invariants](#14-invariants)
15. [How the feed landed](#15-how-the-feed-landed)
16. [Known limitations](#16-known-limitations)

---

## 1. Identity (confirmed)

CSV ids are the same database ids the API returns. There is **no mapping layer**. Row timestamps are the record’s own created/updated values, not stamps applied by the export job. Both channels parse to absolute instants in the Suno timestamp helper; comparison happens on instants only — never on strings.

**Confirmed.** Identity equality and record-stamp provenance are known (2026-08-31). **CSV datetimes are UTC** (2026-09-01). Do not ask Suno whether the ids match, whether `*_updated_at` is an export-job stamp, or whether CSV datetimes are UTC, and do not build a mapping layer. A bare CSV datetime **is** UTC — `new Date(naiveUtcString)` on Fargate is the correct CSV read. API `created_at` / `updated_at` stay UTC `Z`; API business datetimes (`start_moment` / `end_moment`) stay clinic-local. Calendar dates stay plain calendar dates, with no time or zone. If identity equality or record-stamp provenance is later disproven, that needs a successor decision record, not a silent mapping layer on this page.

## 2. Why the scheduled tick survives

Three reasons, all first-class:

1. **Intra-day freshness** on the dual-written three (patient, visit, line item) and on API-only kinds. Watermarked incremental stays on the tick.
2. **The deferral retry loop.** An unmet hard edge retries on the next run. A long per-org interval makes deferral resolution slow.
3. **Kinds with no full CSV file** — insurance policies, NOAH sessions, and API-owned device identity (serial/model/ear). Unique hearing-aid columns apply from `hearing_aid.csv`. Retiring the tick would drop the residual API kinds.

How “due” is decided stays a **time** predicate — still not a files-pending disjunct. Files can wait; nothing is lost; the inbound-file row persists.

1. Auto-sync on, unpaused, last test success.
2. Due-now if `pending_file_import_at` or `pending_full_resync_at` is set (24/7).
3. Else if Monday–Friday 06:00–21:00 `America/Chicago` (inclusive start, exclusive end) **and** `patient_csv_imported_at` is set → due every EventBridge wake (~30 minutes). The per-org interval does **not** apply during this window.
4. Else last success + interval (default 240 minutes) — overnight, weekend, and ungated orgs.

Caps still apply; a skipped org waits until the next wake. Harvest stays on overnight — the job is the nightly CDR apply. The interval picker is overnight / weekend / ungated only. `nextDueAt` on the panel is “next job we expect” (a Chicago `:00` / `:30` approximation), not a reconstruction of EventBridge `rate(30 minutes)`. **Import pending files now** is the operator escape hatch: due-now **and** a CSV-first drain (not a 20-minute nudge). Enabling scheduled sync is not enough for first-night. Overnight-off is a [known limitation](#16-known-limitations).

## 3. Pipeline and prefixes

Four prefixes, so the EventBridge rule cannot fire on the accountant folder, on our split writes, or on archive:

| Role     | Prefix                          | Rule                                                                                                                                                                                                                                                             |
| -------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Drop     | `partners/suno/inbound/`        | The only rule source. Inbox: work not yet `ok`                                                                                                                                                                                                                   |
| Split    | `cdr/suno/split/`               | Locked. Must not sit under the drop or under Sage outbound                                                                                                                                                                                                       |
| Archive  | `cdr/suno/archive/`             | Our write after an `ok` drop. **Not** a rule source                                                                                                                                                                                                              |
| Outbound | `partners/sage/outbound/input/` | Sage/Wipfli SFTP pickup. The publisher is the only application writer, and it Puts only here. After the drop, Sage owns `/input/`, `/processing/`, `/error/`, and `/output/` under `partners/sage/outbound/`. Splitter never writes this home. Not a rule source |

Writing split or archive outputs back under the drop would re-enter the splitter on every write, forever. Idempotency on key plus version id does not break that loop. Archive must not sit under inbound or under Sage outbound. **Archive is not the Sage feed** — it is the original vendor object, all practices including BA clients.

```mermaid
flowchart TB
  subgraph inbound [Nightly file path]
    Suno["Suno nightly export"] --> SFTPGo["SFTPGo relay"]
    SFTPGo --> Raw["S3 partners/suno/inbound/"]
    Raw -->|"EventBridge Object Created"| Split["Preprocessor task"]
    Split --> Sorted["S3 cdr/suno/split/ID/kind/window"]
    Split -->|"ok only"| Archive["S3 cdr/suno/archive/"]
    Split --> Manifest["Inbound-file rows"]
    Raw -.->|"failed / incomplete stay"| Raw
  end
  subgraph perPractice [Per-practice pipeline]
    Meta["1. Metadata refresh, never gated"] --> Csv["2. CSV import"]
    Csv --> Gate{"patient.csv applied ≥1 row?"}
    Gate -->|no| Stop["Policies, devices, NOAH, sale-items deferred"]
    Gate -->|yes| Api["3. Patient-dependent API harvest by watermark"]
  end
  subgraph queuedDrain [Import pending queued tick]
    DrainCsv["Walker first, drain budget"] --> DrainMeta["Metadata still runs"]
    DrainMeta --> DrainSkip{"skipResidual?"}
    DrainSkip -->|yes| DrainKeep["Keep flag, no residual"]
    DrainSkip -->|no| DrainApi["Residual API"]
  end
  Manifest --> Csv
  Manifest --> DrainCsv
```

The mermaid’s steady-state order is metadata → CSV → residual. **Import pending queued** is the exception: walker first under the drain budget, metadata after the walker, residual only when `skipResidual` is false.

**Output naming.** Vendor files arrive as `<report_type>_report_MM_DD_YYYY_HH_MM_SS.csv` with a UTC **job-start** stamp (confirmed). The stamp is **per file**, not one shared night suffix — a single drop can have `04_02_30` on line items and `04_02_39` on patients. Kind and night key come from the **basename**. Live SFTP uses spaces in two tokens (`line item_report_…`, `hearing aid_report_…`); the parser maps spaces to underscores so those resolve to internal kinds `line_item` and `hearing_aid`. Underscore names still parse. Nested keys under inbound work (observed: `uploads/<kind>/`); `uploads/` is not required — a flat drop under `partners/suno/inbound/` still parses. Do not read kind from a folder name. **Our** `deliveryId` (drop row and split basename) is the same instant reordered to `YYYY_MM_DD_HH_MM_SS`. The inbound object key keeps the vendor `MM_DD_YYYY` stamp. The practice path segment is `encodeURIComponent(sunoPracticeId)` (no `practice=` prefix) so a slash in the id cannot fork the prefix. Example: `cdr/suno/split/1333/hearing_aid/2026_09_04_04_02_40_<versionId>.csv`. The walker decodes that segment. **Trap:** because Suno's pipeline auto-backfills from the last successful run, a file stamped 08/31 may cover several nights — the filename date is not a covered day. **Anti-pattern:** naming from min/max of the rows’ updated timestamps — it looks like coverage and describes opening hours. Do not chain continuity across observed bounds either.

**Object stability.** Process on stability, not arrival: wait until the current object's `LastModified` is at least 90s old, then require a clean end of file (last byte is a newline; unclosed quotes or leftover mid-line are incomplete). An incomplete object writes a retryable `failed` drop (`failure_reason=incomplete`) and is retried every catch-up. After `suno.fileFeedMissingTypeGraceHours` the job logs `[suno-split] failed … reason=incomplete_stale`, which matches the CloudWatch alarm. EventBridge often starts a task inside that 90s window; those runs no-op. The **15-minute catch-up is the reliable drain**. A same-window replacement carrying a new version id is a **repair**, not a continuity violation.

**Idempotency** is on source key **plus** version id. The Suno SFTP user holds overwrite on a versioned bucket, so a corrected re-upload fires Object Created for a key already in the manifest. Nested keys are allowed (that user may create directories); do not parse meaning out of intermediate path segments.

**Kind detection.** The vendor filename declares the kind (`<report>_report_MM_DD_YYYY_HH_MM_SS.csv`). Spaces in the report token (`line item`, `hearing aid`) normalize to underscores before lookup; encoded `%20` is decoded first. Headers verify that kind’s required-column subset (extra columns are ignored) and, for bulk kinds, that the most-specific entity key present (`adjustment_id` > `refund_id` > `payment_id` > `sale_item_id` > `sale_id` > `appointment_id` > `patient_id`) matches the declared kind. Real vendor files carry foreign keys of other kinds, so “exactly one subset match” is the wrong test. If Suno later adds a _key_ column to a file (for example `payment_id` on `line_item`), the result is a loud `kind_disagreement`, not a silent mislabel. Hearing-aid skips the bulk-key cross-check and matches its Title Case subset. Strip a trailing carriage return from every field unconditionally (the samples are CRLF; which column is last varies by file). Streaming is a correctness requirement at the harvest task size (1024 CPU / 2048 MB); buffering a 200k-row file will kill the task. Practice slices are written under `/tmp` with at most 512 files open (LRU reopen with append) and a hard ceiling of 4096 practices; those temp files contain PHI and live on Fargate ephemeral storage (AWS-managed key, not the central CMK).

**Local development.** The splitter can read a filesystem bucket root instead of S3: set `FILE_RELAY_BACKEND=fs`, an absolute `FILE_RELAY_ROOT` (the bucket root — `partners/` and `cdr/` sit beside each other), and `FILE_RELAY_BUCKET` as the **local fingerprint name** (not the terraform relay bucket). Split writes under `cdr/suno/split/` and archive writes under `cdr/suno/archive/`, beside `partners/`. Prod and test stay on `FILE_RELAY_BACKEND=s3` and the terraform bucket.

**Splitter operations.** Debounce the nightly event burst (seven bulk kinds plus hearing-aid). Recognize `hearing aid_report` (live; `hearing_aid_report` still parses) from the filename and verify its Title Case required subset including `Practice Id`, then **split** it by practice the same way as bulk kinds. The splitter never applies facts; harvest does. Row-level errors log ids only, never patient names. The task role gets Get on the drop, Put on the split, Put on the archive, and inbound `DeleteObject` (delete marker when current still matches) plus `DeleteObjectVersion` (processed version only when a newer current won), with encrypt only via the KMS service condition — never a no-ViaService Encrypt statement to “fix” a permission error. Versioned Get as well as current Get, or overwrite-as-repair fails at the moment someone is fixing a bad file. Do not version-delete the current inbound object: that resurrects the previous version into the inbox.

**Archive after `ok`.** Commit the drop first, then server-side Copy the processed version to `cdr/suno/archive/<relative inbound path>/<encodeURIComponent(versionId)>`. If current still is that version, `DeleteObject` without VersionId (a delete marker) so the inbox listing empties. If a newer overwrite won, version-delete only the processed version and leave current. `failed` / `incomplete` stay inbound for retry. Historical `parked` is not archived. If archive fails, the drop stays `ok` and the next catch-up heals: skip `already-logged` with status `ok` retries the move. Source already gone is success, not `archive_failed`. Log `archive_failed` with key + version only (no PHI). `/admin/suno-inbound` keeps the original `source_key` as history, not a live path. Extra PHI copy in the same bucket/CMK is an accepted cost (R0) until inbound versions age out.

**Unclaimed practices** are onboarding lag, not unauthorized PHI. Suno sends only practices Arrow owns or that participate in a BAA with Arrow as service provider. Claiming is unique on `(ehr_system, ehr_practice_id)` — the walker joins `org.ehr_practice_id`. Who may list the split log: platform as the effective org and `requireOperator`. The screen is filenames, practice ids, counts, paths, status, and optional Quiver org name — not CSV cells or patient names — so it does not mount `requirePhiAccess`. Audit carries the practice id rather than names. An unclaimed practice id must never surface in another org’s UI. Hearing-aid split objects carry Patient Name and serial numbers — the same unclaimed-practice listing applies; operators will see those practice files (often Unbound) on `/admin/suno-inbound`. Retain-versus-drop for practices that will never be onboarded is a [known limitation](#16-known-limitations).

**Sage republish.** Sage/Wipfli collect a nightly **merged** set from `partners/sage/outbound/input/`. That is not the splitter and not a copy of archive. A dedicated publisher reads `ok` slices under `cdr/suno/split/`, keeps practice ids whose org slug is on the **Sage-export allowlist**, concatenates per kind (one header, raw row text), and Puts vendor-shaped files Sage already knows how to pick up. EventBridge stays inbound-only, so an outbound Put does not re-enter the splitter. The splitter task must not gain outbound Put. The Sage SFTP user must not read split or archive. The SFTPGo task role is prefix-scoped to those same partner homes and must not Get split or archive.

Sage inclusion is the **allowlist**, fail closed — not a walk of Arrow’s portfolio tree. An Arrow-owned practice does **not** go to Sage unless it is on the list. BA clients in the dump do not go unless they are on the list (they should not be, by default). Include a `practice_id` only when it is bound on `org.ehr_practice_id` (Suno) to exactly one org whose opaque slug is listed. Org type is not this discriminator ([features, roles, and shells](features-roles-and-shells.md)). `is_hipaa_ce` is not this discriminator. **Claimed is ingest tenancy, not Sage inclusion.** Exclude: not on the list, unclaimed ids, orgs with no Suno practice id, duplicate `ehr_practice_id` claims. Empty list publishes nothing — do not fall back to “all Arrow.” The public handle on the list is the org slug, never the numeric Suno id. Unique `(ehr_system, ehr_practice_id)` holds. Duplicates fail closed. Typeahead is `GET /api/orgs`. The graph must not hint membership and must not decide.

Default kinds are the billing five (`sale`, `line_item`, `payment`, `refund`, `adjustment`) — `SAGE_BILLING_KINDS`. Patient, appointment, and hearing-aid stay out until an owner decides minimum necessary. **Per-kind:** publish each billing kind as soon as that kind has a parent drop `ok`. When allowlisted slices exist, concat (one header, raw row text). When the allowlist is **non-empty** and slices are empty (header-only inbound, or only non-allowlisted practices), Put a **header-only** outbound receipt from the persisted inbound `header_line` + terminator — never Get a non-allowlisted split key. A missing kind is skip. Empty allowlist Puts nothing. Do not wait for sibling kinds. Do not wait for missing-type grace. The 15-minute tick is the only debounce. When two `ok` drops share a night+kind (repair / re-export), **latest `receivedAt` (then `id`) wins** — do not concat both. Window is `receivedAt >= inboundListSince(now)` — the same rolling 90-day clock as the split-log GET. Already-`ok` drops written before `header_line` stay `NULL` until the next split of that kind (new version, or delete the drop row). Does not write CDR facts. Operators edit the list on `/admin/suno-inbound`.

**Accepted residual.** Sage may see `sale_report` in outbound before `line_item_report` exists that night. Pickup is a set per night, not the first file. A header-only outbound object is a **delivered empty night**, not a defect. Silence still means no `ok` drop. Revisit if Sage’s client consumes on first appearance and never re-lists.

**Outbound naming.** Canonical per night+kind so a late file overwrites rather than piling up: `partners/sage/outbound/input/<report>_report_<MM_DD_YYYY>_02_00_00.csv`. `<report>` uses the live vendor token (`sale`, `line item`, `payment`, `refund`, `adjustment`). Date is the nightKey. Stamp is the expected job hour, not min/max row timestamps.

## 4. Manifest and state machine

The inbound-file row is the coupling between the org-agnostic preprocessor and the org-scoped importer: practice id, kind, received-at, S3 key **and** version id, row count, nullable `min_source_updated_at` / `max_source_updated_at` (observed activity bounds from the same streaming pass), status, nullable window-from / window-to (unpopulated — do not build the continuity ledger), and a delivery identifier populated from the vendor filename’s job-start stamp. There is **no `org_id`** on the file row — the walker joins `org.ehr_practice_id` to `suno_practice_id` with `ehr_system = suno`. When the UI addresses a file, the public handle is an **opaque file slug**.

`max_source_updated_at` is a valid CSV-channel watermark. Neither bound is evidence of coverage.

**Apply is not consume.** Three rules that have to hold together:

1. Apply good rows immediately. Nothing waits for its neighbours.
2. Do not mark the window consumed while hard-edge pending remains. Consumed is the continuity claim.
3. Retry by re-reading the split object. We still hold the bytes; capture-hash makes already-applied rows no-ops.

A pending-row table is optional. If one is kept for operator visibility, it is PHI and inherits retention, audit, and ids-only views.

### File versus row states

Do not conflate these.

**File states:** `received` → `importing` → `consumed`, plus `failed` and `gap`.

**`deferred` as a file state** is only the two file-level waits:

- the patient gate (whole-kind precondition — `patient_csv_imported_at` unset until a feed patient import applied ≥1 row; not “`cdr_patient` nonempty”);
- same-night “the parent file for this window is not yet consumed” (a missing parent window after header-only / send-empty proceeds — do not wait forever on omit).

**Row-level hard-edge pending is not a file `deferred`.** The file stays `importing` (not consumed) if there is no pending-row table.

**Appointment blank `patient_id` is unattached, not a row error.** Empty or non-numeric appointment `patient_id` is vendor-valid (draft/canceled slots with no patient attached). CDR visit requires a patient, so those rows are **no patient** — they do not apply, do not defer, and do **not** hold consume. A parsed id whose `cdr_patient` is still missing stays **deferred** (hard edge). `row_error` is broken data only (missing `appointment_id`, foreign `practice_id`, unparseable `discarded_at`). Unattached is persisted as `unattached_row_count`. Three-count is `rowCount === applied + deferred + rowErrors + skipped + unattached`. Billing still defers on blank `patient_id`; hearing-aid empty patient stays a row error — do not widen unattached beyond appointment without a successor.

**Held vs consumed.** After EOF, `deferred > 0` or an older same-kind pending night (`canConsumeWindow`) keeps `import_status = importing` and **nulls the cursor** — **held**. Unattached leftovers alone do not hold consume. Held is walked leftovers or an older-window wait, not mid-file work.

Remaining pending ages to **`gap`** (file, continuity) **14 days after the night key** (`delivery_id` → UTC midnight — not first-import time), or to **row error** (row fate). `PENDING_AGES_TO_GAP_MS` is that constant — not a platform setting. Do not invent a file state named `error` next to `failed`. A permanently missing parent must not hold a kind’s window chain open forever.

**Billing aging exception.** Billing windows held for 6a must **not** age from the night key. There is no billing aging until `org_ehr_connection.billing_ids_remapped_at` is set, and a billing file whose `import_status` was never `importing` still does not age from that night. Clock for billing is first import attempt. First EOF of a held billing file after a successful apply is `consumed`, not `gap`, even when the night key is older than 14 days.

**Hearing-aid aging exception (accepted tradeoff).** Hearing-aid windows never age from the night key — null or `importing`. A budget-stop persist must not `gap` the Sep 4 backfill on the next tick. Cost: a night that stays `importing` because sale/line FKs never resolve never becomes `gap`; `canConsumeWindow` still uses that un-aged pending window, so a later HA night cannot consume until the older one does. After the remap stamp a **mid-file** HA night still counts toward the full lease; **held** leftovers (`importing` + null cursor) do not. Overlay on later nights still applies. Visible on the pipeline card (`importing` + deferred count), not silent. Do not restore night-key aging for this kind. Revisit when aging can start from first persist, or when a stuck file blocks later consume past the next remap window.

**Which states the stability rule may consume from.** Only a pass that reached a clean end of file. A truncated pass must not consume. A same-window new version id is a repair of that window, not a new continuity claim.

## 5. Gap detection

Absence of rows for a period is normal. Clinics close evenings, weekends, and holidays. The data cannot detect its own gaps. There is no threshold on observed activity that separates a closed clinic from a lost file.

**Accepted risk.** Billing (`sale` / `payment` / `refund` / `adjustment`) moves to the feed without a declared-window ledger. A header-only file is a delivered empty night, not coverage proof. A file that is generated but lost, or that arrives complete while the vendor diff dropped rows, is still undetected. Under a delta that loss is permanent for billing rows that never change again. Compensating controls:

1. **Missing nightly drop warning (the detector we build).** Vendor naming is `<report_type>_report_MM_DD_YYYY_HH_MM_SS.csv` with a UTC job-start stamp, so kind and night key come free. **Observed send-empty (2026-09-08):** a quiet type has been seen as a header-only file; omit is disproved. After `suno.fileFeedMissingTypeGraceHours`, warn for each feed kind that has no `ok`/`parked` drop that night. A header-only `ok` drop **clears** that kind. `noDrop` is only when **no** feed kind arrived. A later genuine omit is an accepted false-alarm residual. `incomplete_stale` stays for a file that started and never finished.
2. **Suno's auto-backfill** from the last successful run date, which covers their pipeline failing.
3. **Re-export of any window on request**, already confirmed.
4. **Human observation** — practice staff and managers notice a missing day.

**Delivery evidence (stored, not alarming).** The splitter already streams every row to key it by `practice_id`. In the same pass, record:

- **Row count** per practice per kind on the inbound-file row (already one row per split object).
- **Observed activity bounds** — nullable `min_source_updated_at` / `max_source_updated_at`. `max` is a valid CSV-channel watermark.
- **Three-count integrity reconciliation — the one detector that may alarm.** Rows for a practice in the drop file, rows written to its split object, rows applied plus deferred plus row error plus skipped plus unattached by the importer. These three must agree. A mismatch is our defect, not a vendor question. It cannot detect Suno's loss; it fully detects ours. No false positives.
- **Vendor-debug rollup.** Practice by kind by row count by observed bounds for a night — a query over inbound-file rows, not a new table. This is the artifact that goes into an email to Suno. Because their pipeline auto-backfills from the last successful run, a file stamped 08/31 can legitimately cover several nights — wide bounds are recovery working, not evidence of a problem.

**Prohibition.** Counts and bounds are displayed to a human and shared with the vendor. They **never raise an automated density alarm.** A holiday weekend, a practice closed for a conference, and a slow January all produce the same signal as a lost file. Do not chain continuity across observed bounds.

Counts and timestamps are not PHI. The ids-only rule for row-level errors is unchanged; no patient identifier enters the rollup.

**Non-claim.** The warning and the row counts prove delivery, not coverage. A file that arrives complete while their diff dropped rows is undetected.

**Not-built options (not deleted).** Two stronger detectors stay named so a later phase can pick one up without rediscovering them:

- **Declared-window continuity** — revive if Suno echoes the from-timestamp they already use for the diff, next to the job-start stamp. That is the only mechanism that proves coverage, including the quiet parts, and the only one that covers the CSV-only billing entities.
- **API count probe** (`limit=0` on a window) — revive if a coverage question arises on the dual-written three. Covers nothing for sale, payment, refund, or adjustment.

On a detected gap, request a re-export for that window. The replacement flows through the normal path; the replay invariant makes overlap harmless.

## 6. Source map

Which **file** owns which **entity**. Not a column map.

**Dual-written (CSV and API both carry the entity) — only three:**

| Entity    | Feed file         | API               |
| --------- | ----------------- | ----------------- |
| Patient   | `patient.csv`     | Patients list     |
| Visit     | `appointment.csv` | Appointments list |
| Line item | `line_item.csv`   | Sale-items list   |

**CSV-only (no API endpoint exists):**

| Entity                      | Feed file                    |
| --------------------------- | ---------------------------- |
| Invoice                     | `sale.csv`                   |
| Payment (including refunds) | `payment.csv` / `refund.csv` |
| Adjustment (new table)      | `adjustment.csv`             |

**API-only:** insurance policies, clinical measures (three ranked sources — no CSV channel), reference data (clinics, staff, appointment types, tags, managed-care plans, referral sources). Chart notes are unimplemented and parked.

**Third bucket — devices (not API-only, not on the equal-trust triplet):**

| Owner                    | Fields                                                                                                                                                                                                                                                                            |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API (`GET /v1/devices/`) | Identity and display: `ehr_id` (`Product Id` / v1 `id`), `patientId` (last-writer-wins; CSV does not re-parent), serial, model, ear, type, subtype, warranties, name, `deactivated_at` only from parseable `returned_at`. Harvest may set `source_capture_id`.                    |
| CSV (`hearing_aid.csv`)  | Unique columns: `has_sale`, `is_in_use`, `is_active`, `discarded_at` (patient-feed parser), `invoice_id` / `line_item_id` (same-org `ehr_id` only). Overlay existing rows; thin-insert when the API never listed that `Product Id`. Overlay must not replace `source_capture_id`. |

`hearing aid_report` is hearing-aid device inventory with `Practice Id` / `Clinic Id` (Title Case). `Is Active` is a CSV-owned boolean — it is **not** mapped onto `deactivated_at`. Absence from tonight’s file is not a tombstone. There is no `sale → hearing_aid` graph edge.

### Header inventory

Names from the sampled headers. This is not a mapping and is not complete.

- Every **bulk** file (the seven sampled kinds) carries `practice_id`, `clinic_id`, `patient_id`, and its own entity key (`appointment_id`, `sale_id`, `sale_item_id`, `payment_id`, `refund_id`, `adjustment_id`). Those seven also carry `*_created_at`, `*_updated_at`, and `*_discarded_at`. `hearing aid_report` is Title Case: required `Product Id`, `Patient Id`, `Hearing Aid`, `Practice Id`. `Clinic Id` is present and is not a split key. Unique columns overlay from the feed; serial/model/ear stay API-owned.
- Staff arrives as a name under four labels: `provider_full_name` (patient, appointment, sale, line item, payment), `patient_preferred_provider` (patient), `refunded_by` (refund), `staff` (adjustment).
- `patient.csv` also carries `patient_is_active`, `patient_primary_insurer`, `patient_managed_care_plan`, and `*_display` rollups (`patient_last_audio`, `patient_last_ha_purchase`, hearing-loss and hearing-aid purchase displays, `patient_last_outcome`). Those display fields are **not** projected as fact columns.
- `appointment.csv` carries `appointment_date`, `appointment_start_time`, `appointment_end_time` as three columns (not an instant), plus `hearing_test_conducted`, `outcome`, `outcome_reason`, `is_opportunity`, companion and feedback fields. Appointment type is a **name**.
- `sale.csv` money rollups: `total`, `payments`, `adjustments`, `refunds`, `balance`. Not projected as the invoice amount.
- `line_item.csv`: `item_amount`, `item_price`, `item_quantity`, `item_cpt_code`, `item_taxable`, `item_tax_amount`, `item_type`, `item_subtype`, `product_tier`, `serial_number`, `supplier_price`, `amount_paid`, `amount_adjusted`, `item_delivered_at`, `item_returned_at`, `item_exchanged_at`, `referral_source`, `sub_referral_source`, `sale_assigned_tags`, warranty expirations (`patient_product_manufacturer_warranty_expiration_date`, `patient_product_loss_damage_warranty_expiration_date`). `amount_adjusted` is a rollup explained by `adjustment.csv` — not a fact column. Payer-split fields (`patient_responsibility`, `insurer_responsibility`, `billable`) are API-owned and exist on no CSV header. The nightly feed stores the vendor label and writes `type_code` / `subtype_code` from `item_type` / `item_subtype` when that label maps.
- `payment.csv` carries `sale_item_id` directly. `refund.csv` carries `refund_reason`, `refunded_by`, `refunded_to`. Insurer is a name string on patient, payment, refund, and adjustment.
- Trailing column varies: updated-at is last on patient, appointment, and sale; the four billing files end with a created-by column.

Type coercion, empty-string meaning, and refund field confirmation against a live file are live importer rules.

### Field ownership (dual-written three)

Each column on patient, visit, and line item is `csv`, `api`, or `shared`. One declarative module, not scattered through projections.

**API-owned (may only be written by the API):**

- Line item: payer split (`patient_responsibility_cents`, `insurer_responsibility_cents`, `billable`) — three API-owned columns. They exist on no CSV header; the feed must not project them.
- Patient overlay: `preferredCommunicationMethod`, `doNotEmail`, `doNotMessage`, `photoUrl`, `crmSegment`, `unreadInboundMessageCount`, referral/PCP (`referralSourceEhrId`, `referralSourceName`, `subReferralSourceEhrId`, `subReferralSourceName`, `primaryCarePhysicianName`, `referringPhysicianName`), plus `preferredClinicEhrId` / `preferredProviderEhrId` (harvest already writes them; CSV is a clinic id / a name). Emergency-contact fields and NOAH linkage stay API-owned and are not columns yet except `noahPatientGuid`.
- Visit: notes, staff **id** (`providerEhrUserId`; CSV gives only `provider_full_name`), API ids (`ehrProviderId`, `ehrAppointmentTypeId`), `ehrStatusCode`, `ehrOutcomeCode` (live column; harvest writes `payload.outcome`), `startedAt` / `endedAt` (API timeline-only). There is no visit `title` column.

**CSV-owned (may only be written by the feed / UI-report):** visit outcome and companion fields (not the live `ehrOutcomeCode`); line-item type/subtype/tier/serial/referral/paid-style including `costCents`, `taxableAmountCents`, `lineAmountReturnedCents`. `lineAmountAdjustedCents` is a live UI-report column classified `csv` with `feedMustNotProject` — the feed must not project `amount_adjusted` (rollup vs `adjustment.csv`). Patient display rollups are not columns at all.

**UI-report vs feed on csv-owned is last-writer-wins.** UI-report has no record stamp and cannot advance `csv_source_updated_at`. Nightly feed re-applies csv-owned over a break-glass upload. That is intended, not a merge bug.

**Shared:** a field both channels carry. Written by whichever source’s **row timestamp** is newer. Visit scheduled-at is shared in meaning but not in shape — see locked importer rules. Line-item `deliveredAt`, `returnedAt`, and `exchangedAt` are shared. The API projector must omit those keys when Partner v1 does not send the field — an explicit `null` is copied by equal-trust and would wipe a CSV delivery date. `null` is reserved for an explicit clear. Do not treat run order as a mitigation: a harvest that lands first with a later stamp rejects the CSV shared fields entirely.

Nightly feed column names are exact after BOM/CR/whitespace trim. There is no case folding or space-to-underscore rewrite. Header name, hash participation, and required-header validation come from one per-kind column table (types hold header + required; the API layer holds the entity field map). `item_amount` is required on `line_item` so a missing money column parks the file instead of importing null dollars.

Do not project vendor rollups as fact columns. If a snapshot is ever wanted it is an explicitly named vendor snapshot that may disagree with the detail files, never the invoice’s amount.

## 7. Two precedence regimes

A field only one source carries may only be written by that source. The regimes differ on a field several sources carry.

**Equal trust — timestamp decides** for the dual-written three. Neither channel is more accurate; they disagree on freshness. The nightly CSV is always roughly a day stale relative to incremental API harvest.

Mechanism: the ownership map above; a shared merge helper used by both channels; three columns on each of the three tables — per-source last-applied row timestamp (`csv_source_updated_at`, `api_source_updated_at`) and `shared_fields_source_updated_at` (the timestamp of the write that last set the shared columns). The third is not `max()` of the other two: a source that writes only its owned columns after losing the shared comparison would advance the max and wrongly reject a newer write from the other source.

The helper **replaces** last-writer-wins on those three tables for API harvest **and** the UI-report **line-item** importer. It does not sit beside them. Manual Reports uploads write the same line-item rows; leaving that importer on last-writer-wins makes break-glass a third channel. Those uploads stay a different **capture kind** and keep the stale-line sweep (they are a full export of a group). They still must not blind-assign over feed- or API-owned fields.

The payments UI-report importer is the same last-writer-wins **habit**, not the timestamp-triplet **regime** — payments are CSV-only (feed versus UI-report). Stop that importer from blind-assigning over feed-owned payment fields. Do **not** put payments on the triplet.

Give each channel its own capture kind so dedupe is per channel. Reserved feed kinds: `patient_feed`, `visit_feed`, `line_item_feed`. Live harvest/UI-report invoice capture stay `patient` / `visit` / `line_item` / `invoice`. Sharing `ehr_record_kind = 'patient'` with the feed is hash churn. Replay of identical bytes writes nothing on API/feed. A later window with discarded-at set still applies — discarded-at is an ordinary field under the timestamp rule, not a side channel. UI-report always merges (identical-hash re-import still undeletes).

API harvest already uses the helper.

Do not reuse the triplet for measures.

**Ranked trust — source rank decides** for clinical measures. Timestamp is actively wrong here: a newer Suno action carrying a thinner projection must not overwrite an older KB-export or future HIMSA record. Ranked best to worst: HIMSA NOAH ES > NOAH KB file upload > Suno pass-through. Lower rank may fill missing top-level data keys and null visit/device links; it never downgrades a populated key. Higher rank full-applies. Intra-rank revision is capture hash, not action date. NOAH ES is the primary clinical source and Suno measure harvest is being retired, so for a practice connected to NOAH ES this rank is a one-time migration step, not steady state. See [NOAH clinical measures](noah-clinical-measures.md) and [NOAH KB export/import](noah-kb-export-import.md). Do not rebuild the mechanics here.

## 8. Dependency graph

Order and dependencies are declared in one module and derived. The hand-maintained harvest kind list is replaced by a topological sort of that graph. The patient gate is an **edge**, not a special case: “sale-item depends on patient” reads the same on day one and day one thousand. Hard edges carry a wait discriminator so the gate is **`patient_csv_imported_at`**, not roster nonempty: `patient → policy` / `device` / `noah_clinical` / `sale_item` / `hearing_aid` wait on that stamp (file-level). Other hard edges wait on the parent **row**. Same-night parent _file_ wait is a separate predicate — a missing synthetic window (header-only inbound, zero practice slices) proceeds.

**Hard edges defer the row, not the file.** Soft edges write null and backfill. Clinic → patient is soft (an unresolved clinic leaves location null; making it hard would defer the entire roster and starve the gate). Appointment → sale is soft (walk-in accessories, warranty replacements, and phone orders legitimately have no visit). Line item → sale is hard.

**Clinic primary link.** Several Locations may share a vendor clinic id. Resolution uses the **primary** link. Unresolved still means null + backfill.

Staff is one edge under four column names (see header inventory). Appointment type → appointment is soft (name). Insurer is a name string on four files and there is no insurers catalog endpoint — the named degrade is soft-resolve against policy carrier name. Unresolved names stay null.

**Cross-night.** Pending windows apply in window-from order per kind. A newer window must not be consumed until every older pending window for that kind is consumed or explicitly marked gap (14 days from that night’s key). Shared-field precedence is order-independent; tombstones are not. The “or marked gap” clause stops one missing night from blocking every later night forever.

**Satisfaction strategy may differ by trigger.** The edge means the same thing everywhere. A batch trigger defers. A single-patient webhook (the future HIMSA track) may fetch that one patient on demand, then proceed. One patient over HTTP is bounded; deferring would leave a real clinical measure invisible until a nightly file happened to carry that patient. HIMSA is named in prose only here — it is a parallel track, not this numbered sequence.

```mermaid
flowchart LR
  subgraph meta [Metadata, never gated]
    Staff[staff]
    Ref[referral_source]
    Plan[managed_care_plan]
    Tag[tag]
    Clinic[clinic]
    ApptType[appointment_type]
    Insurer["insurer (carrier_name degrade)"]
  end
  Patient[patient CSV]
  Appt[appointment CSV]
  Sale[sale CSV]
  Line[line_item CSV]
  Payment[payment CSV]
  Refund[refund CSV]
  Adj[adjustment CSV]
  HearingAid[hearing_aid CSV]
  Policy[policy API]
  Device[device API]
  Noah[noah API]
  SaleItem[sale_item API]

  Clinic -.-> Patient
  Clinic -.-> Appt
  Clinic -.-> Sale
  Clinic -.-> Payment
  ApptType -.-> Appt
  ApptType -.-> Patient
  Insurer -.-> Payment
  Insurer -.-> Refund
  Insurer -.-> Adj
  Patient --> Appt
  Patient --> Sale
  Patient --> Policy
  Patient --> Device
  Patient --> Noah
  Patient --> SaleItem
  Patient --> HearingAid
  Sale --> Line
  Sale --> Payment
  Sale --> Refund
  Sale --> Adj
  Sale --> SaleItem
  Appt -.-> Sale
  Line -.-> Payment
  Line -.-> Refund
  Line -.-> Adj
  Staff -.-> Appt
  Staff -.-> Sale
  Staff -.-> Patient
  Staff -.-> Line
  Staff -.-> Payment
  Staff -.-> Refund
  Staff -.-> Adj
  Insurer -.-> Patient
  Ref -.-> Patient
  Ref -.-> Appt
  Plan -.-> Patient
  Tag -.-> Patient
```

Solid arrows are hard (defer the row). Dotted are soft (null + backfill). `hearing_aid` waits the patient gate (not a sale edge). Unique columns overlay `cdr_patient_device`; thin-insert when the API never listed that `Product Id`. Devices stay off the equal-trust triplet.

## 9. Metadata (live)

**Hydrate metadata** and scheduled metadata-as-prefix already ship. Clinics, staff, appointment types, tags, managed-care plans, and referral sources resolve the name strings the files carry. Operators browse the three catalogs on **EHR lists**. There is no fourth reference table for insurers — see the carrier-name degrade above.

Day 0 today: configure the bearer token, test the connection, hydrate metadata, enable scheduled sync. That sequence stays. The tick idles until files arrive and the gate opens on the **first successful apply of one or more patient rows**. A 0-row `ok` patient drop is a file and must not open the gate.

Metadata is never gated. On an **Import pending** drain tick the walker runs first; the metadata prefix still runs afterward, including after a long drain walker. Appointment-type harvest is per-clinic and can add real time — that is accepted. Do not skip the prefix to “save” the drain budget.

## 10. Locked importer rules

Not column maps. Per-kind maps live with the importers.

- **Re-check row `practice_id`.** Every bulk feed apply (patient, appointment, sale, line_item, payment, refund, adjustment) parses `practice_id` and treats empty or foreign values as a **row error** — not apply, not hash-skip. That does not hold the night open (`fileApplyOutcome` consumes from deferred only) and a mismatched patient row must not open the patient CSV gate. Remap catalog rows (split **and** archive) **skip** a foreign `practice_id` — archive is the full vendor dump, so other practices are expected. Do not reuse Hub `practiceIdMatches` (fail-open nested JSON).
- **Tombstones from discarded-at only.** Absence from tonight’s file is not deletion. The UI-report stale-line sweep is correct for a full export of a group and catastrophic on a delta — copying it would tombstone essentially the entire billing history on the first night and report success. The UI-report path keeps that sweep; the feed does not inherit it.
- **Two capture dialects, two kinds.** The UI report produces one capture per invoice with lines embedded. The feed splits sale and line item. Sharing one kind means the same vendor id carries two legitimately different hashes.
- **Visit scheduled-at** is composed as a **UTC instant** from `appointment_date` + `appointment_start_time` / `appointment_end_time` (12-hour AM/PM; `12:xx AM` → hour 0; `12:xx PM` → hour 12). Empty date or empty clock omits that stamp — do not write null over an API instant. Do **not** apply the clinic zone to the CSV triple. The API supplies one instant that is clinic-local (`start_moment` / `end_moment`). Shared meaning, two shapes. If `scheduledAt` disagrees with API `start_moment` by exactly the clinic offset, that is a compose bug — successor decision, do not apply clinic zone.
- **`hearing_test_conducted` is not projected** until a product owner decides. Default: do not. The two signals (vendor flag vs derived clinical events) can disagree.
- **Refunds stay on the payment table** with transaction type `refund`. Four rules: nullable refund-only columns; namespace payment vs refund ids (`payment:{id}` / `refund:{id}`) because the two sequences are independent and would collide; store the CSV amount as given and let transaction type determine direction; one shared direction helper that every aggregate must use, covering `credit_payment` and failing loud on an unknown fourth. No separate refund table — a future payment-summing consumer would compile fine and overstate revenue.
- **Adjustments get their own table.** Same foreign keys as payment (invoice, line item, patient, location), adjustment type instead of payment method, no charge id. An adjustment is a ledger correction, not a card transaction.
- **Billing UI** is an extension of invoice detail in Clinical Review under the existing clinical-review read feature. Invoice GET stays without `requirePhiAccess()`; when `canAccessPhi === false`, redact descriptions, `refund_reason`, and patient identity. Amounts, dates, status, type, slugs, and `ehrId` stay. The done bar still applies to new fields and any new route.
- **Identity remap (6a).** Lines and payments start as three-way identity (API numeric id, UI-report synthetic key, feed stable id). Catalog walk is `ok` file + `ok` parent drop, kinds `line_item` / `payment` / `refund`, ids only. In-place rewrite when the target `ehr_id` is free; unique collision is merge-then-deactivate onto the **active** occupant (revive a deactivated occupant rather than leaving no live row; never `UPDATE` onto the unique index). Tight residual: exactly one unmatched synthetic on that invoice. Stamp `billing_ids_remapped_at` only when the catalog walk finished this tick. **Facts exist and the catalog list is empty → wait, do not stamp** (same outcome as a missing catalog: billing must not apply numeric ids next to still-synthetic UI-report rows). Split Get 404 falls back to streaming archive Get; 404 on both fails the tick with no stamp. Resume is a file+row cursor on `org_ehr_connection` (`billing_remap_cursor_row = -1` means that file is done and is not Get again). A 6a budget-stop does **not** return before the walker; leftover time on the shared `deadlineMs` is used for patient/appointment. Steady-state `deadlineMs` is 20 minutes. **Import pending** drain uses the drain wall-clock budget (~5h50m). A remap `budget-stop` is walker `budgetStopped`. A tick that spends the full budget in 6a still skips those files that tick (`now >= deadlineMs`). The cursor makes that a finite number of ticks, not a livelock. Residual API after `importPendingFeedFiles` still runs **unless** `skipResidual` (`drainUntilEmpty && (budgetStopped || walkerElapsedMs > 20 minutes)`). Do not start 6a or a new first-night billing file during the 2am America/Chicago VCP hour.
- **Accepted 6a residuals (do not “fix” without a successor).** Resume Gets and parses prefix rows of the current file, then skips `dataRowIndex <= cursor`; `-1` avoids re-Get of finished files. That finishes ~469k; it is not a free seek. `orgNeedsBillingRemapFullLease` stays true while waiting-catalog (facts exist, catalog empty) so a no-op wait cannot run under an incremental lease — slightly heavy if inbound billing stays non-`ok` for a long time, safer than the old empty-list stamp. Tight residual (wrong-product attach when one leftover remains) and archive-all-practices fallback stay. Archive Get is **harvest-only** (`quiver-<env>-cdr-harvest-task`); the interactive API role has inbound List only. App `assertSplitGetKey(key, claimedPracticeId)` binds split Get to the practice path segment; archive Get stays prefix-only and refuses inbound.
- **Chunked transactions** plus the existing heartbeat. A single transaction over 200k patient rows will not survive.
- **First-night heavy cap** is not the steady-state cap. Serialize full backfills. **Do not land first-night backfills on the 2am America/Chicago VCP precompute hour.**
- **Walker is job-only.** `runHarvest(..., { importPendingFeedFiles: true, splitGet })` comes from `harvestDueOrg` (scheduled tick and `cdr-harvest --org`). Default off. **Refresh API data** and **Hydrate metadata** never pass it.
- **Lease class is `full`** while this practice has any patient or appointment **drain** candidate (`rowCount >= 1`, drop+file `ok`, `import_status` not `consumed`/`gap`, and not **held** — `importing` with a null cursor). Mid-file (cursor set) and not-started files still take `full`. Held leftovers retry on the ordinary 20-minute walker / incremental lease. `mode` and `sourceRef` stay incremental even when `pendingFullResyncAt` is set — queued work is due-now watermarked incremental, not a mode change. The feed never sets or clears that flag.
- **Mid-file `import_cursor_row` is the last committed flush.** A thrown apply rolls back the open chunk, persists that cursor, and stops the pass so the next tick retries uncommitted rows. A row that always throws is not a `row_error`; the file does not reach EOF; the practice keeps the heavy lease. Do not write the cursor onto the failing row in the same chunk.
- **Consume uses cumulative deferred/applied** (prefix plus this pass), not this-pass stream counts.
- **Observed timestamp dialects.** Offset `*_updated_at` (`…+00:00`), US date `patient_created_at` (`MM/DD/YYYY`), US date+24h `appointment_created_at`, 12-hour AM/PM compose (`12:xx AM` → hour 0; `12:xx PM` → hour 12). Empty date or clock omits that stamp. Status labels include `Noshow` → `no_show`.

## 11. Residual API

Watermarked incremental of patient, appointment, and line-item **stays** on the tick unless an Import-pending drain sets `skipResidual`. When this tick opens the gate, initialize those watermarks to the patient file’s `max_source_updated_at` when that max is non-null, otherwise `run.startedAt`, and **persist `harvest_state` immediately after the walker** — do not wait for residual or for an empty candidate list. If the gate was already open and a dual-write watermark is still null, fill with `run.startedAt` only. Never overwrite a non-null watermark. A later empty drain tick must not fill `run.startedAt` over a watermark this already set. Do not use continuity `window_to` (unpopulated). A null watermark is break-glass, not scheduled incremental.

**Practice-wide policy list.** Canonical harvest is `GET /v1/insurance-policies/` with `updated_at__gte` after a one-shot catch-up (`harvest_state.policyListSource = practice_wide` plus a nulled `patient_policy.updatedThrough`). Nested `?patient=` is **watermarked incremental overlap** (both `patient` and `patient_policy` watermarks set) plus the helper for a later HIMSA/webhook single-patient refresh. Full walks, unscoped patient walks, and the first patient-CSV apply do not nest. The first CSV apply (gate open, `policyCatchUpAfterCsvGate` missing) nulls `patient_policy.updatedThrough` in memory and pulls the unscoped list once; a successful finish keeps the stamp and advances the watermark to run start. Crash retries while the stamp is missing. The same one-shot runs for any already-gated practice that does not yet have the stamp. Watermark-init-on-gate-open for the dual-written three, embedded-create-off, and the `pending_full_resync_at` meaning are live. Hydrate metadata does not stamp the channel flag.

Embedded patient create on the policy path is **off**. Missing `cdr_patient` stays skip. The one remaining on-demand patient **create** exception is the HIMSA webhook (one patient, bounded).

Suno-NOAH investment is the has-noah-data narrowing plus the stats-array cap only. The completeness gap is not a performance problem. The rank fix already shipped.

Sale-items stays for intra-day freshness **and** payer-split hydration and must use the merge helper (those three columns are API-owned). Getting the payer-split columns onto the line-item file would drop the gap-fill reason only — not the incremental harvest itself.

**Queued full resync.** Queued `pending_full_resync_at` means due-now **watermarked incremental** (metadata plus residual of the dual-written three and API-only kinds), never an unwatermarked patient walk. The flag clears only when `patient`, `visit`, or `line_item` is in `kindsSucceeded`. Unwatermarked / full-history walks are reachable only through the separately confirmed attended Full path.

**In-flight queued-full flags** take that meaning (metadata + watermarked residual). Honor-once-as-old-scope would restart the 6-hour walk; clear would drop operator-queued work with no signal.

Chart notes stay parked.

## 12. Operator surface

Live actions on the org EHR connection. Runbooks live on the operations pages.

Live actions:

- **Hydrate metadata** — attended, in-process. Day 0 step.
- **Import pending files now** — due-now **and** CSV-first drain. Lives on **File pipeline** (`/admin/orgs/{slug}/file-pipeline`) and on EHR connection. Reaches harvest by a flag, not `ecs:RunTask`. Cancel restores the next wake; it does not abort an in-flight drain. Enabling scheduled sync is not enough for first-night. Residual may wait until the next wake after a long walker.
- **Refresh API data** — watermarked incremental of the dual-written three plus API-only kinds. Minutes. Does not import files. Disabled (UI + 422) while the patient gate is closed **or** Import pending is queued. Break-glass, appointment backfill, and clinical measures stay clickable while queued (409 if a drain is in flight).
- **Break-glass full harvest** — unwatermarked walk, hours at 200k, behind a confirmation that names the practice. Recovery, not refresh.
- **Data file imports** — **Import NOAH KB export** stays visible. **Import billing CSV** and **Import payments CSV** sit behind **Break-glass UI-report CSVs** (closed by default). Nightly feed is the billing path; after remap those uploads are update-only.

**Bring current** is removed, not renamed. A button that cannot bring a practice current must not claim to.

```mermaid
flowchart LR
  sftp[Suno SFTP drop] --> inbound[partners/suno/inbound]
  inbound --> split[Splitter]
  split --> files[Per-practice files]
  files --> tick[Harvest Fargate]
  tick --> pipeline[File pipeline page]
  tick --> api[Watermarked API residual]
```

```mermaid
flowchart LR
  Config["Configure bearer token"] --> Test["Test connection"]
  Test --> Hydrate["Hydrate metadata"]
  Hydrate --> Enable["Enable scheduled tick"]
  Enable --> ImportPending["Import pending files now if a drop is already here"]
  Enable --> Idle["Tick no-ops until files arrive"]
  Idle --> GateOpen["Gate opens on first applied patient rows"]
  GateOpen --> Weekday["Weekday 06:00–21:00 CT: due every wake"]
```

```mermaid
flowchart TD
  patient[patient.csv] --> appointment[appointment.csv]
  patient --> sale[sale.csv]
  sale --> line[line_item.csv]
  sale --> payment[payment.csv]
  sale --> refund[refund.csv]
  sale --> adj[adjustment.csv]
  patient --> hearing[hearing_aid.csv]
```

```mermaid
flowchart TD
  q[Where is my data?] --> night{Tonight's drop on inbound?}
  night -->|No| inbox[Suno inbound inbox / noDrop]
  night -->|Yes| applied{Practice file consumed?}
  applied -->|Wait parent_not_consumed| wait[Same-night parent still pending]
  applied -->|Wait older_window_pending| older[Older same-kind night still importing]
  applied -->|Deferred rows| defer[Hard-edge rows in this file — held]
  applied -->|No patient unattached| unattached[Blank appointment patient_id — does not hold consume]
  applied -->|Row errors| rowerr[Row fate — not a file state named error]
  applied -->|Held leftovers| held[Walked; cursor null; not drain work]
  applied -->|Consumed| apiq{Need intra-day residual?}
  apiq -->|Yes and gate open| refresh[Refresh API data]
  apiq -->|Gate closed| importNow[Import pending files now]
  apiq -->|Recovery| glass[Break-glass full harvest]
```

A **split-log readout** is built at platform **`/admin/suno-inbound`**: a live **Inbox** list of current objects under `partners/suno/inbound/` (keys, sizes, last modified — no CSV cells), then inbound CSVs (kind, version, size, row count, status, failure reason, in-inbox vs archived) and the practice files we wrote (practice id, optional Quiver org name when `org.ehr_practice_id` matches, path, row count). Inbox List is capped at `SUNO_INBOUND_INBOX_LIST_CAP` (400); the split-log GET is capped at `SUNO_INBOUND_DROP_LIST_CAP` (400) over the same 90-day window — both return `truncated` / `listedCount` and the page shows a loud banner. After grace: a **noDrop** warning when nothing arrived (“Did Suno’s job run?”); otherwise list the **missing kinds**. An `incomplete` drop is visible and retries every 15 minutes. The **Sage export** section on the same page is the allowlist and last-publish log. Scope of this GET: no CSV download, no deferred-row list, no inbound header line. Import history for one practice is **File pipeline** (`/admin/orgs/{slug}/file-pipeline`) — one table with UI phases `not_started` / `in_progress` / `held` / `consumed` / `gap` (do not add a file state named `error`). Default filter is open rows so leftovers stay visible. Columns include applied (this pass), already imported (hash no-ops, derived), deferred, **no patient** (`unattached_row_count`), and row errors. Wait includes same-night parent, `drop_not_ok`, and `older_window_pending` (older same-kind night still importing). EHR connection keeps last-file-per-kind plus gate / next due and uses the same phase language (held leftovers, not “pending”). Missing kinds and inbox stay here. Min/max `*_updated_at` on a practice file are vendor-debug only. Archive listing stays `aws s3 ls`.

`partial` on a harvest run means some **API kinds** failed after writes. File consume vs defer vs row error is on File pipeline, not a second run-status enum.

**Day 0:** configure, test, hydrate, enable the tick immediately (diagrams above). There is no deferred “come back tomorrow and enable sync” step. The gate holds API residual until the first patient **rows** apply.

## 13. Schema inventory

**Live (Phase 2 split log).** `cdr_inbound_drop` (one inbound CSV: key + version fingerprint, kind or `unknown`, `delivery_id`, counts, `status` `ok` / `parked` / `failed`, nullable `failure_reason`, nullable `header_line` (TEXT — live `patient_report` headers exceed 1024) and newline/terminator from the parsed inbound header — column names only, not on the admin GET), `cdr_inbound_file` (one practice CSV we wrote: practice id, path, row count, nullable min/max `*_updated_at`, `status` `ok` / `failed`), and `cdr_suno_split_lease`. No `org_id` on the log. No archive path column — the archive key is derived from inbound key + version. Feed import requires the **parent drop is `ok`** and the file row is `ok` — a `put_failed` / `count_mismatch` drop can still have `ok` children, and those are not import candidates. `FEED_DISPATCH_KINDS` is all eight `SUNO_FEED_KINDS` (Phase 5b). Sage / remap catalogs stay on the billing five / seven bulk kinds. A never-imported file (`import_status` null) does **not** age from the night key — that includes Sep 4 hearing-aid backfill and first-night billing. Hearing-aid windows also do **not** age from the night key after the first `importing` persist (a mid-file budget stop must not `gap` leftover unique columns on the next tick). Billing still ages from the night key after remap + `importing`. Historical `parked` HA drops stay non-candidates. Retry hard-deletes and replaces `cdr_inbound_file` rows (file slugs change); the split log is not audit-adjacent. `parked` remains a valid status for historical HA drops written before the split; those rows stay terminal until deleted. Catch-up skips the same key+version until the drop row is deleted or a new version id arrives, and when that skip is `already-logged` with status `ok` it retries the inbound→archive move if the object is still in the inbox. Already-`ok` drops do not grow `header_line`; Sage receipts start on the next split of that kind.

**Live (Phase 2c Sage republish).** `sage_export_allowlist_entry` (opaque slug, unique `org_id`, `created_by_user_id`, soft-delete `deleted_at`), `sage_export_publish` (night, kind, outbound key, source fingerprint, row count, status), and `sage_export_publish_lease`. Public handle is the org slug. Empty allowlist is valid and publishes nothing.

`failure_reason` values: terminal `unknown_kind` / `kind_disagreement` / `record_too_large` (skip later catch-ups; recover by deleting the drop row or having Suno re-upload); retryable `incomplete` / `byte_mismatch` / `count_mismatch` / `put_failed` / `internal_error` / `too_many_practices`. Integrity is a byte-length check against `GetObject` `ContentLength` plus a quote-aware record recount of each practice file during `PutObject` (same `splitSunoCsvCompletedRecords` as inbound — a newline inside quotes is not a row), not a tautology over a single pass of counters.

**Live (Phase 5 claim and importer columns).** Unique `(ehr_system, ehr_practice_id)` on `org` (multiple NULLs stay insertable). `cdr_inbound_file` still has **no `org_id`** — the walker joins `org.ehr_practice_id` to `suno_practice_id` with `ehr_system = suno`. Importer columns on that file row: `import_status` (`importing` / `consumed` / `gap`; splitter leaves null), `imported_at`, `applied_row_count`, `deferred_row_count`, `row_error_count`, `unattached_row_count` (appointment blank `patient_id`; splitter leaves null), `import_cursor_row`. Window columns stay unpopulated. A pending-row store is [not built](#16-known-limitations).

**Live (Phase 6 / 6a billing facts).** `cdr_invoice` adds `claim_status`, nullable `visit_id`, `referral_source`, `sub_referral_source`, `created_by_name`. `cdr_line_item` adds `item_type`, `item_subtype`, warranty expirations, `assigned_tags`, `legacy_ehr_id` (6a-only; unique index stays `(org, ehr_system, ehr_id)`). `cdr_payment` adds refund-only columns (`refund_reason`, `refunded_to`, `region`, `payment_reference`, `description`) and `legacy_ehr_id`. `ehr_id` on write is `payment:{id}` / `refund:{id}`. New table `cdr_adjustment` (payment-like FKs, `adjustment_type`, no `charge_id`). Stamp `org_ehr_connection.billing_ids_remapped_at`. Resume cursor: `billing_remap_cursor_file_id` + `billing_remap_cursor_row` (`-1` = that catalog file is done). Harvest task IAM Gets `cdr/suno/archive/` (and versioned Get). The task-role Decrypt statement does not add a `kms:ViaService` condition; the central CMK key policy still requires ViaService S3. Still no inbound Get. Sale-item harvest skips while the stamp is null and billing facts exist. After any stamp (including no-op), UI-report cannot seed invoices, lines, or payments — update-only via `legacy_ehr_id`, and payments also join on charge-id / namespaced / un-namespaced `ehr_id`. Sale clinic / staff / visit soft-miss writes `null` so an update can clear a stale FK. Harvest **skips** policy / device / sale-item / NOAH when the **patient** gate is null (Phase 7 Live). HTTP-first orgs with non-null patient/visit watermarks still harvest those two kinds.

Already live: reference tables for tags, managed-care plans, and referral sources; source rank on clinical measures.

**Built (Phase 4).** Precedence triplet (`csv_source_updated_at`, `api_source_updated_at`, `shared_fields_source_updated_at`) on `cdr_patient`, `cdr_visit`, `cdr_line_item`.

**Live (Phase 5 gate setter; Phase 7 enforcement).** `org_ehr_connection.patient_csv_imported_at` is set when a feed patient import applied ≥1 patient row. A header-only / 0-applied file must not set it. Harvest skips `patient_policy` / `device` / `line_item` / NOAH when the column is null.

**Live (Phase 8).** `org_ehr_connection.pending_file_import_at` is the Import-pending due-now flag **and** the CSV-first drain switch. It clears only when remaining **drain** candidates are 0 **and** `errors_summary.feed_drain.skipResidual` is explicitly false (missing `feed_drain` retains). Held leftovers (`importing` + null cursor) are not drain candidates — a drain tick does not import them — and do not keep the flag. Ordinary 20-minute ticks still walk held files. A queued tick that cannot run CSV (`splitGet` unavailable) still writes `feed_drain` with `skipResidual: false` so honor-once / empty remaining can clear. The connection GET nests last-file-per-kind pipeline (slugs, counts including `unattachedRowCount`, timestamps — no `splitS3Key`). `GET /api/orgs/:slug/ehr-connection/inbound-files` lists the 90-day practice history for a Suno-claimed org (empty when unbound or another EHR): open and gap uncapped, consumed capped at `SUNO_ORG_INBOUND_FILE_LIST_CAP`. Wait on that GET includes `older_window_pending`. File pipeline polls that GET while ingest is running or Import pending is queued, and refetches when the connection goes idle so a short drain does not leave stale open rows. Weekday gated orgs are due every EventBridge wake.

**Live (Phase 7 payer split).** `cdr_line_item` adds nullable `patient_responsibility_cents`, `insurer_responsibility_cents` (bigint), and `billable` (boolean). API-owned; the feed omits them. Invoice detail renders null split / billable as empty, not `$0` / false.

**Live (Phase 5b hearing-aid unique columns).** `cdr_patient_device` adds nullable `has_sale`, `is_in_use`, `is_active`, `discarded_at`, `invoice_id` → `cdr_invoice` (`ON DELETE SET NULL`), `line_item_id` → `cdr_line_item` (`ON DELETE SET NULL`). Indexes `(org_id, invoice_id)` / `(org_id, line_item_id)`. Capture kind `hearing_aid_feed` (not in `SUNO_FEED_CAPTURE_KINDS`). Pipeline wait reasons include `patient_gate_closed`, `billing_remap_pending`, and `drop_not_ok`.

**Live (Phase 5 visit csv-owned columns).** Fourteen visit columns, not `ehrOutcomeCode`: `outcome`, `outcome_reason`, `outcome_notes`, `is_opportunity`, `companion_present`, `hearing_aid_demo_performed`, `companion_type`, `companion_name`, `patient_feedback_rating`, `patient_feedback_text`, `referral_source_name`, `sub_referral_source_name`, `created_by_name`, `assigned_tags`. Deliberately unprojected appointment headers: `hearing_test_conducted`, `patient_full_name`, `provider_full_name`, `practice_name`. Store; never log companion, referral, created-by, tags, or feedback text.

Deliberately not built: no second refund table. No second practice-id column.

## 14. Invariants

Regression assertions the code must keep.

- The Sage prefix does not start the splitter, and the split prefix does not start the splitter. The archive prefix does not start the splitter; EventBridge stays inbound-only.
- A practice id not on the Sage-export allowlist never appears in a Sage outbound file, including an Arrow-owned portfolio child. An unclaimed practice id never appears. An empty allowlist publishes no outbound objects. An archive object is never copied to outbound.
- An `ok` drop moves the processed inbound version to `cdr/suno/archive/`; `failed` / `incomplete` stay inbound. A leftover `ok` object is archived on the next skip. Delete-marker when current still matches — version-deleting current (resurrecting the previous version into the inbox) is a fail.
- A truncated object followed by the complete one does not skip rows, and does not leave the window marked consumed from the partial pass.
- One orphaned row does not defer a whole file.
- An unclaimed practice id never appears in another org’s UI.
- A lower-ranked NOAH write cannot clear a populated field.
- After grace, a night with some kinds present and others absent **does** raise a missing-type warning for the absent kinds (`noDrop: false`). A night with **no** feed drop after grace still warns (`noDrop`). A header-only `ok` drop does not list that kind.
- The graph is acyclic and the derived order satisfies every declared edge.
- Replay of identical bytes writes nothing, but a later window with discarded-at set still applies.
- A payment and a refund carrying the same numeric id both persist.
- A refund does not increase a payment total, and a credit-payment is not silently treated as a refund (plus a loud failure on an unknown fourth).
- The API path cannot clear a CSV-owned populated field.
- A delta consume does not deactivate rows merely missing from the file.
- A clinic or staff name that resolves to nothing does not close the patient gate.
- Claiming is unique on `(ehr_system, ehr_practice_id)`, and multiple unconnected stubs with NULLs remain insertable.
- A repair read of a specific object version succeeds.
- A late file does not raise a missing-type warning (grace has not elapsed). A missing sibling kind after grace **does** warn. A header-only inbound CSV splits as `ok`, `rowCount=0`, zero practice files, and persists `header_line` plus terminator. Header-only inbound → Sage outbound exists **iff** the allowlist is non-empty. A missing kind → no outbound. Empty allowlist → no outbound. Empty outbound never Gets a non-allowlisted split key.
- Two `ok` drops for the same night+kind publish only the later drop’s practice lines. A gone split key fails that night+kind with no outbound Put.
- A three-count mismatch (rows received, rows split, rows applied plus deferred plus row error plus skipped plus unattached) alarms.
- A `hearing aid_report` splits by `Practice Id`. `hearing_aid` is a dispatch candidate iff drop+file are `ok`. The walker has an explicit `hearing_aid` branch — it never falls through to the billing writer. Overlay writes unique columns only (never serial/model/ear). An empty or unparseable `Patient Id` is a row error; a parsed id whose `cdr_patient` is missing defers. A named sale/line that is missing defers that row. Empty `Has Sale` plus a populated `Sale Id` attaches. Cross-org `Sale Id` does not attach. Patient-id mismatch still overlays and does not re-parent. Absence from tonight’s file does not tombstone (importer EOF: a device not in the file is not written). Hearing-aid windows never age from the night key (null or `importing`); a stuck `importing` file stays on the pipeline card and blocks later HA consume until it consumes. Held leftovers (`importing` + null cursor) do not take the post-stamp full lease; mid-file HA still does. Remap in flight skips starting HA and excludes `hearing_aid` from the in-progress feed lease; after stamp, HA counts. Gate closed skips HA and the pipeline `wait` is `patient_gate_closed`. API harvest omits `deactivatedAt` unless `returned_at` parses and cannot clear CSV-owned fields. `canAccessPhi=false` omits serial, model, discardedAt, invoice/line slugs, and the new flags from the devices JSON.
- Feed import requires the parent drop is `ok` and the file row is `ok`. A failed drop’s `ok` children are not import candidates. File slugs after a retry are new rows.
- A thrown apply inside an open chunk (apply, apply, throw before flush) does not advance `import_cursor_row` past uncommitted rows; the next tick retries them. A repeated throw stays at the last committed cursor and is not counted as `row_error` — do not write the cursor onto the failing row in that chunk.
- Resume-to-EOF with prefix `deferred > 0` stays `importing` and nulls the cursor.
- A pending window younger than 14 days from its night key stays pending; at 14 days it ages to `gap`.
- A billing file whose `import_status` is still null does **not** age from the night key, including first EOF after a successful apply of a night older than 14 days. Do not restore night-key aging for those files.
- Facts exist and the 6a catalog file list is empty → no stamp (wait). Split 404 + archive 404 still fails the tick with no stamp.
- 6a budget-stop does not return before the walker. Leftover time applies patient/appointment; a full-budget 6a still skips them that tick. Remap `budget-stop` is walker `budgetStopped`. Residual API still runs unless `skipResidual`. The remap cursor makes that finite.
- A completed remap-cursor file is not Get again; mid-file resume does not re-apply already committed catalog rows.
- Merge onto a deactivated occupant revives that occupant and deactivates the source (one active row remains).
- After stamp, payments UI-report finds the remapped row by charge-id / namespaced / un-namespaced `ehr_id` when `legacy_ehr_id` is the old invoice occurrence, not the charge id.

## 15. How the feed landed

Historical labels only. This is not a work queue. Mechanics live in §§1–14.

| Slice       | What shipped                                                                                 |
| ----------- | -------------------------------------------------------------------------------------------- |
| 1           | Per-practice parallel harvest (Shape B, leases, caps)                                        |
| 1b          | NOAH source rank — lower rank cannot clear a populated field                                 |
| 2           | Landing zone, splitter, split log, gap warning (`v2026.09.10.1`)                             |
| 2c          | Sage nightly allowlist republish (billing five)                                              |
| 3 / 3b / 3c | Metadata harvest, Hydrate metadata, location attach/merge, EHR lists                         |
| 4           | Graph, gate column, timestamp merge helper on API and UI-report line items                   |
| 5           | Patient and appointment feed importers; unique claim; gate setter                            |
| 5b          | Hearing-aid unique columns on `cdr_patient_device`                                           |
| 6 / 6a      | Billing chain importers and identity remap                                                   |
| 7           | Full-walk hygiene, watermark-init-on-gate-open, payer split, 503 bisect                      |
| 8           | Operator surface: Import pending, Refresh API data, pipeline card; **Bring current** removed |

## 16. Known limitations

Do not reopen these as a numbered phase of this page.

- **Vendor asks.** Id-column formatting, echo the from-timestamp, upload-completion signal. Zero-row is observed send-empty (2026-09-08; omit disproved — not “always send empty”). A later genuine omit is an accepted false-alarm residual for the per-kind missing-type warning.
- **Parked product.** `hearing_test_conducted` — default do not project; the vendor flag and derived clinical events can disagree. Chart notes on-demand — candidate, not a commitment.
- **Named not-built.** Declared-window continuity; API `limit=0` count probe; overnight-off harvest; immediate `ecs:RunTask` (Import pending is a due-now flag); pending-row table; in-place billing replay after launch (ADR-0009).
- **Pre-launch billing purge.** The purge and CSV re-drive have been run for the two practices that had billing content. Do not run `cdr-billing-reprocess` again: invoiced, delivered, and collected dollars now have consumers (ADR-0009). Purge-and-reprocess of billing facts was a named hard-delete exception (also listed in the identity architecture soft-delete vs hard-delete summary). It is not an in-place replay. Dual-written kinds (`patient`, `visit`, `line_item`) already stamp-guard via `applyFeedRow` → `mergeEqualTrust`. CSV-only kinds (`invoice`/`sale`, `payment`, `refund`, `adjustment`) use `applyCsvOnlyFeedRow` with a blind `Object.assign` and no stamp comparison — that is the post-launch replay gap. Hearing-aid is an overlay (`applyHearingAidFeedRow`), not either path: the purge deletes `hearing_aid_feed` captures (not device rows) so a file reset can relink invoice/line FKs instead of hash-skipping.
- **Unclaimed-practice retain-versus-drop.** The 90-day bucket lifecycle exists. There is no explicit never-onboarded policy beyond that clock.
- **HIMSA NOAH ES.** Parallel track — different vendor, auth, and execution shape. It retires the Suno NOAH pass-through as a primary source; it does not retire the KB file upload. The rank member is reserved; the write path is not live. Watched-practice configuration is designed on that track, not here. Named in prose only — do not treat this page as the ES contract.

## 17. Platform status findings

Platform status (`/admin/status`) and `get_platform_status` evaluate the Suno file feed, Sage publish, and EHR sync continuously and surface these finding codes:

- `inbound_drop_failed` (critical) — one or more inbound split drops failed in the last 7 days.
- `inbound_count_mismatch` (warning) — one or more inbound drops had row-count mismatches in the last 7 days.
- `inbound_missing_type` (warning) — one or more expected nightly feed file types are missing past grace.
- `inbound_inbox_backlog` (warning) — unprocessed objects in the Suno inbox older than 2 hours.
- `inbound_file_import_failed` (warning) — one or more claimed practice feed files failed to import.
- `sage_publish_failed` (warning) — one or more Sage nightly publishes failed.
- `ehr_test_failed` (warning) — a practice's latest EHR connection test failed.
- `ehr_sync_failed` (warning) — a practice's latest EHR sync failed.
- `ehr_sync_stale` (warning) — an auto-sync-enabled practice has no recent successful sync within 2× its effective interval. This measures overall EHR **data freshness** (`org_ehr_connection.last_sync_at`, updated by scheduled, visit-window, and attended syncs), while the `cdr_harvest` job heartbeat monitors 30-minute scheduler liveness.
