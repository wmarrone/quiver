# CDR ingest and Clinical Data Review — operations

Operator runbook for per-practice Suno API credentials, on-demand sync, and reviewing synced patients.

> Nightly Suno CSVs are **split** into per-practice files and logged at platform **Suno inbound** (`/admin/suno-inbound`). Patient, appointment, and billing practice files **apply on the scheduled harvest tick**. Dual-written kinds timestamp-merge. Live buttons: **Hydrate metadata**, **Import pending files now** (File pipeline and EHR connection), **Refresh API data**, and **Break-glass full harvest**. **Bring current** is gone. Practice file history is **File pipeline**. Day 0 is configure → test → hydrate → enable the tick immediately. See [Suno file feed — architecture](./suno-file-feed-architecture.md).

## Prerequisites

- Organization type: **Audiology Practice** or **ENT Practice**
- **EHR system** configured on the org (Platform admin → Organizations → org detail → **Edit binding**) so you can store a bearer token. **EHR practice id** is required for a _successful_ test and for auto-sync. If it is still blank, run **Test connection** first — an unbound result shows the Suno practice id to copy into Edit binding, then re-test. Do not guess an id.
- Suno partner API client settings administered at **Platform admin → Platform settings** (base URL, page delay, retries). Defaults: base URL `https://prod.suno.tech`, page delay `1000` ms, max retries `5`, rate-limit max retries `12`. Environment variables `SUNO_API_BASE_URL`, `SUNO_API_PAGE_DELAY_MS`, `SUNO_API_MAX_RETRIES`, and `SUNO_API_RATE_LIMIT_MAX_RETRIES` remain as break-glass overrides when explicitly set on the API task.

## Configure bearer token

1. Open **Platform admin → Organizations → {practice}**.
2. In **EHR connection**, click **Set bearer token** (or **Rotate bearer token**).
3. Paste the Suno partner bearer token (minimum 16 characters).
4. Save.

The full token is **encrypted into the `org_ehr_connection` row** (`bearer_token_ciphertext`) using the per-environment app-fields KMS key. Tokens are capped at 512 characters (measured Suno tokens are 42 characters; ~12× headroom), so an oversized paste is rejected as a `400` at the API edge rather than failing inside KMS. See [Secrets and encryption](secrets-and-encryption.md).

Only a **preview** is stored in cleartext and shown in the UI, e.g. `abcd…wxyz` (first 4 + last 4 characters). There is **no reveal** for this token: harvest and **Test connection** are the only plaintext reads, and both stay on the server. Deleting the connection destroys the ciphertext with the row.

## Test connection

Click **Test connection**. The API probes Suno in parallel (`GET /v1/clinics/?limit=1`, `/v1/staff/`, `/v1/patients/`) with harvest retries turned off so the operator is not left hanging.

**Success** (`lastTestStatus = success`) requires clinics HTTP 200, a first clinic row (`results[0]`, not `count`), a nested `practice.id`, and that id matching the org’s configured **EHR practice id**. Only then can you enable scheduled incremental sync.

**Unbound** (HTTP 200, `lastTestStatus = unbound`): the token and clinics probe worked, but this org has no EHR practice id yet. The panel shows the Suno practice id, name, and timezone. Copy the id into **Edit binding** on this org, then Test again. Unbound is not success — auto-sync stays off.

**Failure** (HTTP 502, `lastTestStatus = failed`): clinics 401/403, empty clinics, missing practice id, decrypt or network errors, or a **practice id mismatch** (the token is scoped to a different Hub practice). A mismatch blocks auto-sync. Staff and patient probes are diagnostics only; they never flip overall success or failure.

Test connection never writes `org.ehr_practice_id`. Operators set that only on the org **Edit binding** form. Changing the EHR system or practice id on that form clears last-test so scheduled harvest skips until you re-test.

Decrypt failure does not call Suno (`Failed to decrypt stored token; Suno was not called.`). Network errors include the request URL and `cause.code` when present (`ENOTFOUND`, `ETIMEDOUT`, …).

The last-test error or warning string is shown on the panel. A success with staff or patient warnings still counts as success for auto-sync — key off status, not “an error string is present.”

## Hydrate metadata (Day 0 reference data)

**Hydrate metadata** sits on the connection card **after Test connection**. It pulls clinics, staff, appointment types, tags, managed-care plans, and referral sources only — **not patients**. It is not a full sync and does not walk the roster.

Day 0 on a new practice is four explicit steps: configure the bearer token → Test connection → **Hydrate metadata** → enable scheduled incremental sync. Test connection never starts a hydrate. If tonight’s files are already inbound, click **Import pending files now** so the next harvest wake applies them (up to ~30 minutes — not instant). **Refresh API data** stays disabled until the first patient file applies at least one row.

```mermaid
flowchart LR
  Config["Configure bearer"] --> Test["Test connection"]
  Test --> Hydrate["Hydrate metadata"]
  Hydrate --> Enable["Enable scheduled tick"]
  Enable --> Files["Import pending or wait for tonight"]
  Files --> Gate["Gate opens on applied patient rows"]
```

```mermaid
flowchart TD
  q[Where is my data?] --> night{Tonight's drop on inbound?}
  night -->|No| inbox[Suno inbound inbox]
  night -->|Yes| applied{Practice file consumed?}
  applied -->|parent_not_consumed| wait[Same-night parent still pending]
  applied -->|Deferred rows| defer[Hard-edge rows in this file]
  applied -->|Row errors| rowerr[Row fate]
  applied -->|Consumed| apiq{Need intra-day residual?}
  apiq -->|Gate open| refresh[Refresh API data]
  apiq -->|Gate closed| importNow[Import pending files now]
  apiq -->|Recovery| glass[Break-glass full harvest]
```

A hydrate run does **not** write `lastSyncAt` / `lastSyncStatus`. **Recent sync runs** still list it (`source_ref = suno-metadata-hydrate`); do not read last-sync as “hydrate failed” or “hydrate was empty.” The panel shows **Last metadata hydrate** when the metadata prefix has finished at least once (including a `partial` run that still completed the prefix). Scheduled incremental and **Refresh API data** also set that timestamp when they finish the same prefix, so a practice that has been syncing for months already has it.

Existing practices that need historical `clinic_id` resolution (closed clinics whose `updated_at` is behind the clinic watermark) should **Hydrate once** before the file importers land. Incremental clinic harvest will not backfill those rows.

`POST /api/orgs/:slug/ehr-connection/hydrate-metadata` returns `202` with `{ runSlug }` and uses the same busy lock as other attended ingest (`409` if a run is already in progress).

## EHR lists (harvested catalogs)

Platform operators can browse the three Phase 3 catalogs on the practice **Clinical data** nav: **EHR lists** (`/admin/orgs/{slug}/ehr-lists`). Tabs are **Tags**, **Managed care plans**, and **Referral sources**. This is a read-only view of harvested EHR/Suno reference rows — not a mapping screen, and **not** Administration → Location tags (those are IWMS `location_tag` rows).

The lists default to **active** rows. Harvest still stores inactive rows so historical CSV names resolve — turn on **Show inactive** to see them. Empty tabs mean that catalog has not been written yet — run **Hydrate metadata** on **EHR connection**. Tag color shows as a dot when the vendor sent a hex; type is the stored vendor `tag_type` string. Referral sources show a parent name when `parent_ehr_id` matches another row in the same catalog.

`GET /api/cdr/ehr-lists` is platform-operator only (`requireOperator`). Catalogs are not patient rows.

## Run sync (on-demand)

**Refresh API data** starts an **incremental** background harvest and returns immediately; the **Recent sync runs** table polls every 2 seconds while a run is `running`. It is watermarked API residual (minutes). It does **not** import practice files. While the patient CSV gate is closed the button is disabled and the API returns 422. **Break-glass full harvest** is recovery: it re-pulls list data without `updated_at__gte` and, on success, **advances succeeded kinds' watermarks** to the run start time. Use it only when you mean recovery for the named practice. The unwatermarked sale-item service-date sweep is this path after the gate is open, not a refresh.

A run status of **`partial`** means some **API kinds** failed after writes. File consume vs defer vs row error lives on **File pipeline** (`/admin/orgs/{slug}/file-pipeline`). The page is one table (not Upcoming / Imported night cards). UI **phase** is `not started` / `in progress` / **Held** / consumed / gap — not a file state named `error`. Default filter is open rows (not started, in progress, held).

- **Held** — walked to EOF; leftovers or an older same-kind night is still open. Cursor is null. Not mid-file work.
- **Already imported** — hash no-ops from a re-walk. After a leftover retry this is most of the file; **Applied** is this pass only — do not read `0` applied as “nothing landed.”
- **No patient** — appointment rows with a blank or non-numeric `patient_id`. Valid vendor data we do not attach. Not a row error. Does not hold consume.
- `wait: parent_not_consumed` — the same-night parent file is still pending. Not “this file has deferred rows.”
- `wait: older_window_pending` — an older same-kind night is still importing, so this night cannot consume.
- `wait: patient_gate_closed` — the patient CSV gate is closed, so tonight’s hearing-aid file is not applied yet.
- `wait: billing_remap_pending` — billing identity remap is still running, so the hearing-aid file is not applied yet.
- `wait: drop_not_ok` — the parent drop is not `ok`; this slice is not an import candidate. Repair the drop on Suno inbound.
- `deferredRowCount` — rows inside this file left behind a hard edge (patient exists in Suno, not in `cdr_patient` yet); the file may stay held.
- `rowErrorCount` — broken rows only (missing id, foreign practice, bad discarded-at). Not “no patient.”

Existing nights that stored blank appointment `patient_id` as deferred reclassify on the next ordinary harvest — no manual SQL. After that pass they consume and Import pending can clear.

Hearing-aid unique columns (sale link, in-use, active, discarded) apply from the nightly `hearing_aid` file once the gate is open and remap is not in flight. Serial, model, and ear still come from **Refresh API data** (`/v1/devices/`). The Clinical Review **Devices** card shows those columns; invoice navigation reuses the existing invoice detail page. A consumed hearing-aid file is not “Phase 5b not applied.”

Empty File pipeline (Suno-bound org, no files) means waiting on tonight’s drop. Unbound orgs and practices bound to another EHR (CounselEAR, Blueprint, Sycle) have distinct empty states — this page is the Suno nightly feed only. If the inbound-files GET returns `error`, the inbound read failed — do not treat that as an empty night. A connection GET failure does not invent a closed gate; wait reasons on the rows still come from the server. EHR connection still shows last-file-per-kind counts and links here. **Import pending files now** is on File pipeline and on EHR connection.

`POST /api/orgs/:slug/ehr-connection/sync` body: `{ "mode": "incremental" }` (default) or `{ "mode": "full" }`.

### Ingest order

Each run processes record kinds **in order** (Suno list pagination uses `limit` / `offset`; follow the absolute `next` URL on each page):

1. **Clinics** (`/v1/clinics/`) → upserts org **`location`** rows (EHR id + source capture)
2. **EHR users** (`/v1/staff/`) → upserts **`cdr_ehr_user`**
3. **Appointment types** (`/v1/clinics/{id}/appointment-types/`) → upserts **`cdr_appointment_type`** (full per-clinic pull)
4. **Tags** (`/v1/tags/`) → upserts **`cdr_tag`** (full catalog every run; includes inactive)
5. **Managed-care plans** (`/v1/managed-care-plans/`) → upserts **`cdr_managed_care_plan`** (full catalog every run)
6. **Referral sources** (`/v1/referral-sources/`) → upserts **`cdr_referral_source`** (full catalog every run)
7. **Patients** (`/v1/patients/`) — on a **watermarked incremental** walk (both `patient` and `patient_policy` watermarks set), after each patient row commits, harvest also fetches that patient's policies (`/v1/insurance-policies/?patient={ehrId}`). Unscoped incremental walks, first patient-CSV apply, and full walks are list-only. A nested 500 skips that patient, increments `patient_policy` skipped, logs `CDR harvest nested patient_policy failed`, records `nested_patient_policy_failures` on the run, and continues the walk. It does **not** hold the patient watermark, put `patient_policy` in `kind_errors`, or mark the run `partial` by itself. Failed nested ids are retried on a later watermarked incremental tick (or cleared when this run's unscoped/full policy list succeeds).
8. **Patient insurance policies** (`/v1/insurance-policies/`) — practice-wide list. Incremental uses `updated_at__gte` after both one-shot catch-ups: when `harvest_state.policyListSource` is not yet `practice_wide`, and again when the patient-CSV gate is open and `policyCatchUpAfterCsvGate` is missing. This kind owns `patient_policy.updatedThrough`. A successful catch-up finishes with the stamp (or `policyListSource`) and a live run-start watermark, not a null one.
9. **Visits / appointments** → upserts **`cdr_visit`** (incremental `updated_at__gte` in Refresh API data; windowed bootstrap on first run)
10. **Devices** (`/v1/devices/`) → upserts **`cdr_patient_device`**
11. **Sale items / line items** (`/v1/sale-items/`) → upserts **`cdr_line_item`** when parent invoice exists (attach-only; see [Suno sync § Sale items](./suno-cdr-patient-sync.md#sale-items--api-harvest))

**Hydrate metadata** stops after step 6. Scheduled incremental and **Refresh API data** still run the full order.

In **incremental** mode, kinds 1–2, 7–8, and 9–11 pass `updated_at__gte` from their watermark (when set) plus `ordering=updated_at`. Nested policy fetches on a watermarked incremental patient walk do **not** send `updated_at__gte`. Sale items additionally sweep service-date windows (≤365 days each) on every run. Tags, plans, and referral sources always pull the full catalog (no incremental watermark).

**Clinical measures** are **not** part of **Refresh API data**. Use **Sync all clinical measures** (org-wide onboarding) or **Sync from EHR** on a patient in Clinical Data Review (platform operators).

This order ensures patient detail can resolve preferred clinic, provider, and appointment-type names from locally stored reference rows.

### Incremental sync watermarks

The **EHR connection** panel shows **Incremental sync watermarks** — per-kind `updatedThrough` timestamps from the last successful incremental run (`harvest_state.incremental`).

After each kind completes without error, its watermark advances to the run start time (both **Refresh API data** and **Break-glass full harvest**). Failed kinds retain the previous watermark so the next run retries from the last good point. **The policy list owns `patient_policy.updatedThrough`.** The first run after the practice-wide list shipped is an unscoped policy-list catch-up (not a full patient walk). The first patient-CSV apply does the same (`policyCatchUpAfterCsvGate`; crash retries while that stamp is missing; a successful finish advances the policy watermark to run start). Already-gated practices missing the stamp take that one-time unscoped list on the next incremental. Later watermarked incrementals use `updated_at__gte` and nest `?patient=` for patients yielded this tick, and retry nested fetches that 500'd on a previous watermarked incremental.

**Billing + API line items:** invoices come from the nightly `sale` file (or break-glass **Import billing CSV**). If **Refresh API data** ran before invoices existed, API sale items were skipped as orphans and will not reappear on incremental runs unless their `updated_at` advances past the watermark. After invoices exist, run **Break-glass full harvest** to attach those lines and establish a current watermark.

Run summaries show **created / updated** counts per kind (e.g. `12 new, 340 updated patients`).

### Historical appointment backfill state

When **Sync appointments from date** has run, the panel may show **Historical appointment backfill** progress via `harvest_state.appointments` (`backfillFromMoment`, `backfillCompletedAt`). Ongoing visit catch-up during **Refresh API data** uses the visit incremental watermark, not a forward cursor.

### Sync appointments from date

Use **Sync appointments from date** when you need to pull visit history for a specific start date in one background job (for example, backfilling from clinic opening day). This runs **visits only** — it does not re-harvest clinics, staff, patients, or policies.

1. Click **Sync appointments from date**.
2. Choose a start date (maximum lookback **10 years**; must not be in the future).
3. Click **Start sync**.

The API splits the range from your date through today into **180-day-or-less windows** and processes them sequentially. Window rows appear in **Recent sync runs** with phase `range`. This path updates `harvest_state.appointments` backfill cursors only — it does **not** replace incremental visit watermarks used by **Refresh API data**.

After visits are in, open **Provider hours → Suggest from appointments** to confirm who is a provider (Suno does not send that flag), seed location office hours / opened-on / full-time vs part-time, guess appointment-type maps, and create starting provider × location weekly hours. Nightly `appointment.csv` alone is not enough for provider identity — that field is API-owned. Apply writes only what you confirm; it does not overwrite existing hours or maps unless you choose Replace.

### Sync all clinical measures

Use **Sync all clinical measures** when onboarding a new clinic and you need every patient's NOAH history in one job. This runs **clinical measures + NOAH device enrichment only** — it does not re-harvest clinics, staff, patients, visits, or the practice-wide device inventory.

1. Run **Refresh API data** at least once so patients (and ideally devices) exist locally.
2. Click **Sync all clinical measures**.
3. Confirm **Start sync**.

The API processes every synced patient in internal batches (default **10 patients** per batch via `SUNO_NOAH_PATIENT_BATCH_SIZE`) until the org pass completes. Per-patient stats appear in `cdr_ingestion_run.errors_summary.patient_measure_patients[]`. On completion, `harvest_state.patientMeasures.fullPassCompletedAt` is set.

### Sync measures for one patient

On a patient detail page in Clinical Data Review, platform operators see **Sync from EHR** on the Measures card. This pulls that patient’s NOAH sessions only (`POST /api/cdr/patients/:slug/sync-clinical-measures`). It does not advance the org-wide measures cursor.

### Clinical measures harvest state

The **EHR connection** panel shows a **Clinical measures harvest** line:

- **Not yet harvested** — no full pass completed and no batch cursor
- **In progress** — round-robin cursor mid-pass (from dedicated clinical measures sync)
- **All patients harvested** — full pass completed; incremental sync continues from the top

### Run statuses

| Status      | Meaning                                                       |
| ----------- | ------------------------------------------------------------- |
| `running`   | Harvest in progress (in-process; see stuck runs below)        |
| `succeeded` | All kinds completed without fatal errors                      |
| `partial`   | At least one kind failed after retries, but others wrote data |
| `failed`    | No new captures written                                       |

Per-kind counts (created / updated per kind) appear in the runs table and in `cdr_ingestion_run.errors_summary` JSON (`records_created_by_kind`, `records_updated_by_kind`, `records_unchanged_by_kind`).

### Audit footprint of a harvest run

Harvested **clinics** emit identity-side audit events (`LOCATION_CREATED` / `LOCATION_UPDATED` / `LOCATION_DEACTIVATED`) on the same `audit_log` table as the manual `/api/locations` admin UI, with `details.source = 'harvest'`. Audit rows fire **only when the capture's payload hash changed** for that clinic, so a no-op nightly re-sync over an unchanged Suno dataset does not bloat the audit log. New **appointment types**, **visits**, and **patient policies** emit `cdr_appointment_type.create`, `cdr_visit.create`, and `cdr_patient_policy.create` when the source capture and fact row are new (`ehrId` in `details`, no PHI). Harvested **staff/patient** rows do not currently emit per-record audit events — the `cdr_ingestion_run` row is the audit footprint for those kinds. Queueing or cancelling a scheduled full resync emits `org_ehr_connection.full_resync_queued` / `org_ehr_connection.full_resync_cancelled`.

## Clinical Data Review (practice users)

Users with the **Clinical Data Review** feature (`cdr.clinical-review.read`) can open **Clinical Data Review** in the practice shell:

- **Patients** — `/clinical-review` — search (2+ characters), index-backed sort, and a real page-of-N pager; patient detail with demographics, policies, paged visits/invoices/payments/devices, and measures (first 500)
- **Noah** — `/clinical-review/noah` — patients Quiver has stored from a NOAH ES harvest or a delivered change. Refresh grant does not add a patient. Patient detail shows the demographic columns already on the patient, then each stored action as a label, a date, and either a readable public document or a note that the action is private or not displayed. The chart capture itself is not shown. **Open clinical chart** returns to the existing patient page.
- **Appointments** — `/clinical-review/appointments` — org-wide visit browse (`GET /api/cdr/visits`). First paint is **upcoming** (from local start of today, `scheduledAt ASC`). **Past** shows history through now (`scheduledAt DESC`). Filter by patient, location, staff, or status (`?patient=`, `?location=`, `?staff=`, `?status=`). Patient-detail **View all appointments** opens this table for that patient with no date bound. There is no appointment detail page — the patient name opens patient detail.
- **Invoices** — `/clinical-review/invoices` — org-wide invoice browse with the same pager; filter by patient, location, or staff (`?patient=`, `?location=`, `?staff=`); page/sort live in the URL; invoice detail at `/clinical-review/invoices/{slug}`
- **Line items** — `/clinical-review/line-items` — paged line-item browse with CPT, serial, delivery/return/exchange dates, tier/referral under description, tax, cost, and paid amounts
- **Payments** — `/clinical-review/payments` — paged payment browse; filter by patient, invoice, line item, location, or staff

Platform operators reach the same UI from **Platform admin → Organizations → {practice} → Clinical Data Review** on the org detail page (Audiology / ENT practices), or directly at `/admin/orgs/{slug}/clinical-review` (uses `X-Org-Context`).

### Patient intake view (kill switch & rollout)

The read-only **Patient Intake** card on patient detail (both `/clinical-review/{slug}` and `/admin/orgs/{orgSlug}/clinical-review/{slug}`) is gated by the DB-only platform setting `platform.patient_intake_view_enabled` (**Platform admin → Platform settings → Patient intake view**).

- **Off by default, fail-closed, DB-only:** the switch defaults to `false`, returns `false` if unreadable, and ignores environment variables so every change stays an audited Platform settings update. No separate feature key is required; users who already hold `cdr.clinical-review.read` and `canAccessPhi` see the card once enabled.
- **Per-practice rollout:** individual practices only receive imported Suno intake snapshots once an operator assigns that practice's Suno form ID. Practices without a form assignment display **Intake not connected**; connected practices without a submitted intake for a patient display **No intake on file**; environments where the intake import reader is not yet wired display **Intake import is not yet active.**
- **Read-only display:** snapshots render strictly as plain text pinned to their stamped template version. Unverified concepts display **Not available**; mapped unanswered concepts display **Not answered**; missing clinically required concepts appear in an **Incomplete: missing …** banner; Section V consents render as **Imported from Suno** records (never writing Care `consent_decision` rows).

After deploying billing projection changes, **re-upload** the Line Items CSV (same file is fine — capture dedupes, fact rows re-project).

## Rotate or delete token

- **Rotate:** use **Rotate bearer token**; only the stored ciphertext and preview change.
- **Delete:** **Delete connection** removes the `org_ehr_connection` row (and its ciphertext with it). Sync history (`cdr_ingestion_run`) is retained.

## Stuck runs (`running`) and `interrupted`

Attended harvest still runs in-process on the API task. On graceful shutdown (`SIGTERM` / deploy), in-flight runs are marked **`interrupted`** and **that task’s** per-org ingest leases are released before the database connection closes (each API task has its own holder, so one task exiting does not drop leases owned by the others). A live harvest heartbeats the run row (`updated_at` plus progress counts, about every 30 seconds) and renews **that org’s** lease, including attended clicks. The **stale sweeper** on API boot and on each scheduled-harvest tick marks leftover `running` rows as `interrupted` only when the last heartbeat is older than **6 hours** — a live 12-hour full walk is not interrupted. Taking over an expired lease also leaves a still-heartbeating run alone. A dead task stops heartbeating and is still swept.

Do **not** hand-edit the database. Re-run **Refresh API data** (or wait for the next scheduled tick for opted-in orgs). A failed or interrupted **scheduled** run stays due until it succeeds, or until three consecutive scheduled failures **pause** auto-sync (clear the pause from the EHR connection panel after fixing the cause).

## Scheduled incremental sync

Opted-in practices receive unattended incremental harvest without an operator click. **Import pending files now** also runs on this same Fargate task — never as an HTTP call into the API.

**How it works**

1. **EventBridge Scheduler** fires every **30 minutes** (`rate(30 minutes)`, `America/Chicago`) in the HIPAA region.
2. It starts a **one-off Fargate task** (`node dist/jobs/cdr-harvest/run.js`) from the same API image — the same pattern as VCP Planner precompute. It does **not** call an HTTP endpoint on the API. Overlapping fires are allowed: tick 2 may harvest practice B while tick 1 is still walking A.
3. The job selects orgs with `auto_sync_enabled`, a successful last Test connection, and a due clock: due-now flags, weekday 06:00–21:00 Chicago when the patient CSV gate is open, otherwise last success + interval (overnight / weekend / ungated). It acquires a **per-org** lease under a cluster-wide cap, then awaits harvest for each acquired org. Incrementals acquire first; only `pending_full_resync_at` sits in the `fulls` wave. File-import-only orgs stay incremental. Lease class `full` is only for in-progress feed import or remap. Caps are `suno.scheduledHarvestMaxConcurrent` (default 2) and `suno.scheduledHarvestMaxConcurrentHeavy` (default 1) on **Platform settings** — they protect the Aurora writer shared with live traffic, not Suno. Lowering a cap does not kill in-flight work.
4. Scheduled runs use `source_ref = suno-scheduled-incremental` and `mode: incremental`. `actor_user_id` is null. Appointment history, clinical measures, and billing/payments CSV stay manual and take `class = attended` (outside the cap). **Refresh API data** still 409s if that practice is already running; the same lease backs the click and the tick.
5. Skip reasons `already-running`, `concurrency-cap`, and `heavy-cap` leave the due clock and failure streak unchanged. They log `status=skipped`, not `status=failed`. The per-org `[cdr-harvest] … status=skipped skip=…` line (and a tick-level `tick-all-skipped` when every due org was cap/busy skipped) feed distinct CloudWatch metrics on the harvest log group (`CdrHarvestSkipConcurrencyCap`, `CdrHarvestSkipHeavyCap`, `CdrHarvestSkipAlreadyRunning`, `CdrHarvestTickAllSkipped`). Filters require `[cdr-harvest]` so the tick summary (`  - org=… skip=`) does not double-count. They are **not** the harvest failure alarm, which still matches `status=failed` / `status=interrupted` only. If a heartbeat renew finds the lease gone, that org’s run is **`interrupted`** (`lost_lease`) and is not a pause-after-3 failure. When due practices exist, the 30-minute harvest activates a scheduled-priority gate on `cdr_ingest_acquire_latch` so in-flight 5-minute visit-window runs yield newly freed cap slots instead of starving scheduled runs (no reserved slot and no pre-emption).

**Import pending files now**

1. Auto-sync must be enabled, unpaused, and last Test connection successful. The panel rejects the queue otherwise (400, not the Refresh 422). Enabling scheduled sync is not enough — first-night files stay on the ordinary 20-minute walker until this is clicked.
2. On the org **EHR connection** panel, click **Import pending files now** and confirm. This sets `pending_file_import_at` and makes the org **due immediately** each harvest wake. The next wake (up to ~30 minutes) starts a CSV-first drain that can run hours. Cancel restores the **next** wake; it does not abort an in-flight drain.
3. A drain tick applies practice files first under the drain budget, persists dual-write watermarks as soon as the patient gate opens, then runs metadata. Residual API (patient / visit / policy / device / sale-item) runs unless `skipResidual` (`budgetStopped` or the walker ran longer than 20 minutes). The flag clears only when remaining **drain** candidates are empty **and** `errors_summary.feed_drain.skipResidual` is explicitly false. A drain tick does not import held leftovers (`importing` + null cursor), so a leftover-only remaining list is a short no-op and `skipResidual` stays false. Ordinary ticks still walk held files. Missing `feed_drain`, skip, lost-lease, interrupted, and failed retain. Not-started or mid-file candidates retain, including billing not started while remap is null. If split Get is unavailable the walker does not run, but the tick still writes `feed_drain` with `skipResidual: false` so an empty remaining drain list can clear. The flag does not clear `pending_full_resync_at` by itself.
4. **Refresh API data** is 422 while the queue is set. Break-glass full harvest, appointment backfill, and clinical measures stay clickable (409 if a drain is in flight).
5. **Cancel file import queue** restores the ordinary cadence on the next wake.
6. If auto-sync later **pauses**, the flag stays set but the job will not pick it up. The panel shows **queued, but auto-sync is paused** — clear the pause after fixing the cause.

`PATCH /full-resync` remains as an API escape hatch. It is not on the panel.

**Clinical measures backfill.** `scripts/cd/run-clinical-measures-backfill-task.sh <test|prod> --org <org-slug>` runs the existing `quiver-<env>-api-clinical-measures-backfill` task. It does not register a task definition. Subnets come from the Terraform output `private_subnet_ids` and the security group from `task_security_group_id`. `assignPublicIp` is `DISABLED`, and the script does not accept a subnet or public-IP override. The container overrides are `--org`, `CLINICAL_MEASURES_BACKFILL_DRY_RUN` (default true), `CLINICAL_MEASURES_BACKFILL_OPERATOR`, `QUIVER_COMMIT_SHA`, and, for a writing run, `CLINICAL_MEASURES_BACKFILL_MARK_GO_URL` (https on github.com or linear.app). The task entrypoint treats an unset or empty `CLINICAL_MEASURES_BACKFILL_DRY_RUN` as a dry run. A writing run sets that variable to `false` or `0`. Secrets stay on the task definition. The operator slug on the task is checked against an active platform admin; the authoritative actor is the RunTask principal in CloudTrail. The org EHR panel starts the same backfill as a dry run; a production write also requires the operator to type that organization's slug. An impersonated session cannot start it. A dry run writes only the ingestion-run summary. That summary, on the dry run and on the write, includes `audg_tone_status_unrecognized`: how many tone points have an absent, non-string, or unknown status. The summary does not include the token, the level, the frequency, or a patient id.

**Forced one-off.** `CDR_HARVEST_ORG=<slug>` (via `scripts/cd/run-cdr-harvest-task.sh`) still ignores the due clock so you can run one practice now. It **honors the caps** — a forced full walk skips `heavy-cap` or `concurrency-cap` rather than stacking on live incrementals. Off-hours forcing is no longer required to protect other practices. To force through a full cluster, lower the cap on Platform settings (or wait). Pass `TASK_ROLE_ARN` from `cdr_harvest_task_role_arn` (`quiver-<env>-cdr-harvest-task`), not `api_task_role_arn`. The API role can no longer Get split or archive; a one-off with that role and `FILE_RELAY_BACKEND=s3` fails AccessDenied on feed import. Prod one-offs that should import feeds also set `FILE_RELAY_BUCKET` and `FILE_RELAY_BACKEND=s3`. Omit those on test (no relay bucket).

**Operator setup**

1. Configure bearer token and run **Test connection** successfully (matching practice id — not unbound).
2. On the org **EHR connection** panel, enable **Scheduled incremental sync**. Optionally override the overnight / weekend / ungated interval (minutes); blank uses the platform default (`suno.autoSyncIntervalMinutes`, default 240). The override cannot be faster than **30 minutes** — that is the EventBridge Scheduler tick. A leftover platform default of 15 still loads on **Platform settings** so you can raise it; saving requires 30 or more. Weekday gated practices harvest every ~30-minute job from 06:00–21:00 Chicago.
3. Rotating the bearer, or changing the EHR system / practice id on **Edit binding**, clears last-test status — auto-sync may stay enabled but scheduled runs **skip** until you re-test (“re-test required”). Unbound and failed last tests are not success. You can still change the interval while a re-test is outstanding; only turning auto-sync back on from off requires a successful test.
4. Three consecutive scheduled failures **pause** auto-sync. Clear the pause after fixing the token or waiting out a Suno outage, either by running **Test connection** successfully or by switching auto-sync off and back on. Saving an interval does not clear a pause. A queued file import that fails three times is then stuck until the pause is cleared.

**Observability:** Recent sync runs show `Scheduled`, `Visit window`, `Visit window (catch-up)`, or `Operator` via `source_ref`. Each scheduled tick and each non-empty visit-window tick writes `audit_log` for tick start and per-org terminal (`cdr_scheduled_harvest.tick_start` / `org_terminal`; no PHI in `details`). Both `cdr_harvest` (30 min) and `cdr_visit_window` (5 min) report heartbeats among the **8** scheduled jobs on `/admin/status`. Interrupted / failed runs feed a CloudWatch alarm on the harvest log group (`cdr_harvest_failed`), except visit-window time-budget cutoffs, which never emit `interrupted` or `failed` log tokens. Cap / already-running skips on `[cdr-harvest]` are visible as separate 30-minute metrics (including `CdrHarvestTickAllSkipped`) and are not mapped to `status=failed`. Visit-window skips log under `[cdr-visit-window]` so those four 30-minute metrics remain pure. On `/admin/status`, `ehr_sync_stale` reflects overall EHR **data freshness** (`org_ehr_connection.last_sync_at`, updated by scheduled, visit-window, and attended syncs), while the `cdr_harvest` heartbeat monitors 30-minute scheduler liveness.

**Checking the schedule without running it:** a one-off task with `CDR_HARVEST_DRY_RUN=true` (via `scripts/cd/run-cdr-harvest-task.sh`) lists the orgs a real tick would harvest. A dry run is read-only: it takes no latch, no leases, and writes nothing. `CDR_HARVEST_ORG=<slug>` forces one org, ignoring the due clock but still honoring pause, re-test, leases, and caps.

## Visit-window refresh

Opted-in practices with upcoming or recently ended visits receive faster Suno refreshes without raising the 30-minute baseline schedule.

**How it works**

1. **EventBridge Scheduler** fires every **5 minutes** (`rate(5 minutes)`, `America/Chicago`) on the `quiver-<env>-cdr-visit-window` schedule group, launching the existing `cdr-harvest` Fargate task definition with command override `node dist/jobs/cdr-harvest/run.js --visit-window`.
2. A single-tick lock (`cdr_visit_window_tick_lease`, `id = 1`, 5-minute TTL, 30-second renewal capped at 270 seconds with a 285-second hard-exit watchdog that performs a short-timeout best-effort release of the tick lock and any held practice leases before exiting) ensures overlapping fires exit immediately without racing the roster scan.
3. The tick reads the Quiver database only (`cdr_visit` + `cdr_appointment_type.default_duration_seconds`, zero Suno calls for idle practices) for practices with `auto_sync_enabled`, unpaused, and last test success:
   - **Tier 2 (`suno-visit-window-tier2`):** open from **2 hours before** a counting visit's `scheduled_at` through **2 hours after** its effective end (`scheduled_end_at`, else `scheduled_at + default_duration_seconds`, else `scheduled_at + 60 min`) at **any hour**, including quiet hours and weekends.
   - **Weekday `06:00 CT` catch-up (`suno-visit-window-catch-up`):** during Mon–Fri `06:00–06:10 America/Chicago` wall time, runs once for practices with an open Tier 1 (`±36 h`) or Tier 2 window if neither a 30-minute scheduled harvest nor a visit-window run has started since today's `06:00 CT`.
4. Eligible practices share `suno.scheduledHarvestMaxConcurrent` and per-org `cdr_org_ingest_lease` (`class = incremental`, 90-second lease TTL renewed every 30 seconds for fast crash takeover). Tier 2 runs oldest-refreshed first; catch-up runs earliest today-visit first. Total tick budget is **240 seconds** (stops new launches with `< 15 s` left). Unserved practices are skipped, never queued.
5. **Isolation:** Visit-window runs never import pending nightly files, never overwrite `lastScheduledSuccessAt` or `lastScheduledFinishedAt`, and never reset `scheduledFailureStreak`. Only Suno HTTP `401`/`403` auth errors short-circuit the run, log `status=failed`, and increment `scheduledFailureStreak` (pausing at 3). Non-auth failures (5xx/timeout) log `status=failed` without bumping the streak.
6. **Kill switch:** **Visit-window refresh** (`suno.visitWindowRefreshEnabled`, default on, no environment override) lives under **Platform admin → Platform settings → Suno integration**. Turning it off stops new 5-minute refreshes and the visit-day intake pull from the next 5-minute tick with no deploy; the 30-minute scheduled harvest keeps running. Clicking **Reset to defaults** deletes all DB overrides and turns **Visit-window refresh** back on.

### Visit-window refresh runbook

**Skip reasons and lookup queries**

Every visit-window skip writes a `cdr_scheduled_harvest.org_terminal` row to `audit_log` (no skip rows in `cdr_ingestion_run`) and a `[cdr-visit-window] org=<slug> status=skipped skip=<reason>` log line:

| `skipReason`         | Plain-language meaning                                                                                                                   | Operator action                                                                                    |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `scheduled-active`   | A 30-minute scheduled harvest for this practice is currently running (live heartbeat) or started in the last 5 minutes.                  | Normal deduplication; no action needed.                                                            |
| `scheduled-priority` | A 30-minute scheduled harvest tick is acquiring cap slots; visit-window yielded newly freed slots so scheduled harvest is never starved. | Normal coordination; visit-window resumes on the next tick.                                        |
| `already-running`    | Another harvest or attended sync already holds the per-org ingest lease for this practice.                                               | Normal mutex; check **Recent sync runs** only if stuck > 90 s (visit-window) or > 6 h (scheduled). |
| `concurrency-cap`    | All `suno.scheduledHarvestMaxConcurrent` cluster slots are in use.                                                                       | Expected under peak load; consider raising `suno.scheduledHarvestMaxConcurrent` if frequent.       |
| `pending-import`     | The practice has `pending_file_import_at` or `pending_full_resync_at` queued for the 30-minute harvest.                                  | Normal; resumes automatically once the queued import/resync clears.                                |
| `full-lease-needed`  | The practice has an in-progress nightly feed import or pending billing ID remap requiring a `full` lease.                                | Normal; 30-minute harvest handles `full` leases.                                                   |
| `already-caught-up`  | During Mon–Fri `06:00–06:10 CT`, a scheduled harvest or visit-window run already started at or after `06:00 CT` today.                   | Normal once-per-morning catch-up deduplication.                                                    |
| `time-budget`        | The 5-minute tick reached its 240-second budget (either before launching this practice or mid-pull).                                     | Self-recovering on the next tick. Investigate only if repeated (`repeated-time-budget-cutoff`).    |

Lookup commands:

- **Audit log (SQL):** `SELECT created_at, effective_org_id, details FROM audit_log WHERE action = 'cdr_scheduled_harvest.org_terminal' AND JSON_UNQUOTE(JSON_EXTRACT(details, '$.sourceRef')) LIKE 'suno-visit-window-%' ORDER BY created_at DESC LIMIT 50;`
- **CloudWatch Logs Insights (harvest log group):** `fields @timestamp, @message | filter @message like /\[cdr-visit-window\]/ | sort @timestamp desc | limit 100`
- **Repeated budget cutoffs:** filter for `[cdr-visit-window] repeated-time-budget-cutoff` (quiet non-paging line emitted when 3 or more consecutive ticks record `timeBudgetSkips > 0`) or inspect `timeBudgetSkips` in `cdr_visit_window` on `/admin/status`.

**Red `interrupted` badge in Recent sync runs**

When a visit-window pull hits the 240-second tick budget mid-harvest, `cdr_ingestion_run` closes with `status = 'interrupted'` and `errors_summary.interrupted_reason = 'time_budget'`. The **Recent sync runs** panel renders all `interrupted` rows with a red badge, even though `time_budget` is an expected, non-paging cutoff: completed record kinds keep their advanced watermarks, the aborted kind's watermark stays unadvanced, `last_sync_status` is untouched, and the next 5-minute tick recovers cleanly with no duplicates.

**20-row Recent sync runs window**

During active Tier 2 clinic hours (~12 runs per hour), the 20-row **Recent sync runs** table covers roughly 1.5–2 hours of history. To inspect older runs (for example earlier overnight or 30-minute runs), query `cdr_ingestion_run` filtered by `org_id` and `source_ref` or query `audit_log` for `cdr_scheduled_harvest.org_terminal`.

**Half-deploy emergency fallback**

During the short deploy window after Terraform creates the 5-minute schedule and before new API ECS tasks finish replacing old tasks, an old API task rejects `suno.visitWindowRefreshEnabled` on `PUT /api/internal/platform-settings` with HTTP `400`. If an emergency stop is needed during that half-deploy window, disable the EventBridge schedule directly (`aws scheduler update-schedule --name quiver-<env>-cdr-visit-window --group-name quiver-<env>-cdr-visit-window --state DISABLED` or via the AWS Console — **never** hand-edit `platform_setting` in the database), then re-enable via Terraform once the API deploy completes.

**First-deploy `job_overdue` expectation**

Because `/admin/status` marks a never-run job key `job_overdue` immediately, expect a brief `job_overdue` warning for `cdr_visit_window` of about **5 minutes** right after first deploy until the first 5-minute EventBridge tick finishes and writes a `platform_job_run` heartbeat.

**Hung-tick watchdog signal**

A hung visit-window tick shows as the failure log line (`[cdr-harvest] Failed: visit-window hard-exit watchdog expired`, feeding the harvest failure alarm) plus at most one busy tick (`singleFlightBusy: 1`), not `job_overdue` on `/admin/status`. Before exiting, the 285-second watchdog runs a best-effort release of the tick lock and any held practice leases bounded by a 5-second timeout so a hung database cannot block exit.

## FAQ

**Why is a run `partial`?**  
At least one ingest phase threw an error after others wrote data. Check **Recent sync runs → Errors** (or `cdr_ingestion_run.errors_summary.kind_errors`). A common case is **ehr_user** failing when Suno’s staff endpoint is unavailable — clinics/patients/policies may still sync.

**Suno rate limit (429) during sync?**  
Large practices issue many paginated requests. The client waits between pages (`suno.pageDelayMs` / `SUNO_API_PAGE_DELAY_MS`) and retries 429s with exponential backoff (and Suno's `Retry-After` when present). Tune these under **Platform admin → Platform settings** (visible within ~60 seconds on each API task; an in-flight harvest finishes on the values it started with). If a kind still fails, re-run sync later or increase page delay (e.g. `1500`). Environment variables still win when set.

**Policies in Suno but empty `cdr_patient_policy`?**  
Policies come from the practice-wide `GET /v1/insurance-policies/` list. The first incremental after the list shipped is an unscoped catch-up (one endpoint, paginated — minutes-to-longer, not a 6-hour patient walk). The first patient-CSV apply forces the same unscoped catch-up (`harvest_state.policyCatchUpAfterCsvGate`) and does **not** nest; crash retries while the stamp is missing. After a successful catch-up the stamp is present and the policy watermark is the run start. Already-gated practices that do not yet have the stamp take that unscoped list once on the next incremental. After both catch-ups, only policies whose `updated_at` moved are re-listed; a **watermarked** incremental also nests `?patient=` for patients yielded this tick. Harvest stores captures in `cdr_source_capture` (`ehr_record_kind = patient_policy`). Rows land in `cdr_patient_policy` when the policy links to a patient in `cdr_patient`, or when Suno embeds a `patient` object on the policy. A nested 500 increments skipped counts, logs `CDR harvest nested patient_policy failed`, and records `nested_patient_policy_failures` on the run; it does **not** put `patient_policy` in `kind_errors` or mark the run `partial` by itself — look at that count, skipped counts, and harvest logs. Harvest retries those patients' nested fetches on a later watermarked incremental tick. A successful unscoped or full policy list on the same run covers the catalog and clears the retry list. A failed **list** kind is a `patient_policy` kind error and holds the policy watermark; do not queue a full patient walk to heal policies.

**Why don’t I see patients after sync?**

1. **Feature access:** practice users need `cdr.clinical-review.read` (enabled by default for practice_manager / practice_provider / practice_pcc after migration `CdrClinicalReviewFeature1745645100005`). Impersonation uses the target user’s features, not operator bypass.
2. **Where to look:** `/clinical-review` in the practice shell, or `/admin/orgs/{slug}/clinical-review` as a platform operator (with `X-Org-Context`, not impersonating).
3. **Data:** confirm test connection practice id matches `org.ehr_practice_id`; check run status and per-kind counts; policies require a matching patient row first.

**Who can configure the token?**  
Platform operators only (`/admin/orgs/:slug`).

**Can practice admins set the token?**  
Not in v1; customer org-admin EHR settings are deferred.

## Import billing CSV

Nightly `sale.csv` / `line_item.csv` are the bulk writers. **Import billing CSV** is break-glass: a Suno **Reports → Sales → Line Items** export, not the nightly file. After any `billing_ids_remapped_at` stamp it is update-only and cannot seed invoices or lines. The API sale-items harvest can attach lines on invoices that already exist.

The buttons sit behind **Break-glass UI-report CSVs** (closed by default) on **Data file imports**. Prefer **Import pending files now** on the EHR connection when a drop is already here.

1. In Suno: **Reports → Sales → Line Items** → turn off all report filters → download CSV.
2. In Quiver: **Platform admin → Organizations → {practice} → Data file imports**.
3. Expand **Break-glass UI-report CSVs**, click **Import billing CSV**, and choose the file.
4. Watch **Recent file imports** in the same section (or **Recent EHR Sync Runs** for all ingestion activity) — billing runs use `import_mechanism = batch_file` and show `invoice` / `line_item` counts.

**Prerequisites:** run clinical sync first so `cdr_patient` rows exist. Invoices whose `Patient ID` is unknown are skipped (check `records_skipped`).

**Re-import:** unchanged invoices dedupe; changed invoices re-project; lines removed from an invoice group get `deactivated_at`.

**Clinical Data Review:** patient detail shows a paged **Invoices** card (25 per page, index-backed sort by service date) when `cdr.clinical-review.read` is enabled. Expanding a row loads that invoice’s line items. **View all invoices** opens the org invoice table filtered to the patient.

Limitations: [clinical-data-repository-architecture.md § Billing CSV limitations](./clinical-data-repository-architecture.md#billing-csv-limitations-v1).

## Import payments CSV

Nightly `payment.csv` / `refund.csv` are the bulk writers. **Import payments CSV** is break-glass (Suno **Reports → Payments**). After remap it is update-only.

1. In Suno: **Reports → Payments** → enable **Refunds** and **Credit Payments** filters → include all columns → download CSV.
2. In Quiver: **Platform admin → Organizations → {practice} → Data file imports**.
3. Expand **Break-glass UI-report CSVs**, click **Import payments CSV**, and choose the file.
4. **Recent file imports** shows `payment` counts (uses `countsSeenByKind`, so re-uploads appear even when captures dedupe).

**Prerequisites:** clinical sync for patients; line-items import recommended so `invoice_id` and `line_item_id` FKs resolve. Unknown `Patient ID` rows are skipped.

**Line-item linking:** import matches `Product Type` / `Product Subtype` / `Description` from the payments CSV to `Type` / `Subtype` / `Item` on line items within the same invoice. Ambiguous or invoice-level payments (`Multiple`/`Multiple`) stay unlinked.

**Clinical Data Review:** **Payments** tab plus a paged **Payments** card on patient detail (25 per page, sort by paid date). **View all payments** opens the org payment table filtered to the patient.

Limitations: [clinical-data-repository-architecture.md § Payments CSV limitations](./clinical-data-repository-architecture.md#payments-csv-limitations-v1).

## Import NOAH KB export

Bulk-hydrate clinical measures (AUDG, REMS, TYMP, SPCH) from a NOAH ES Knowledge Base practice XML export without Suno API throttling.

1. **Prerequisite:** Run **Refresh API data** so patients exist in CDR (org-wide Noah measure sync not required).
2. Export practice KB from NOAH ES (one XML file per upload, max 50 MB).
3. **Platform admin → Organizations → {practice} → Data file imports** → **Import NOAH KB export**.
4. Review **Recent file imports** — type **NOAH KB export**.

**Patient matching:** primary `NOAHPatientGUID` → `cdr_patient.noah_patient_guid`; first import bootstraps GUID via normalized name + DOB when exactly one Suno patient matches. Unmatched patients are skipped (see run stats).

**After import:** use per-patient **Sync from EHR** (clinical measures) for deltas, USLG, and `privateBlob` enrichment.

Full reference: [noah-kb-export-import.md](./noah-kb-export-import.md). Future options (FITG import flag, multi-file upload): same doc §Future options.

## VCP Planner nightly precompute (operators)

Planner actuals can be served from a nightly precomputed snapshot (hours + cohort membership + `rpt_org_planner_metric_snapshot`). The writer deletes location slices that drop out of the gather set each run. See [vcp-planner-performance.md](./vcp-planner-performance.md) for flags and rollout order.

**Manual / one-off (local):**

```bash
pnpm --filter @quiver/api precompute:run
pnpm --filter @quiver/api precompute:run -- --org <slug|id> --trailing-months 13 --dry-run
```

A run with no arguments is the only nightly path: 13 trailing months, the build constant, and no receipt. Environment variables do not change the orgs, the months, or the version. Any other argument is a manual run, and an unknown flag, a repeated flag, a positional, or a value that is itself a flag stops the command before it writes. `--dry-run` with `--org` prints the planned org and month counts, then records a receipt and writes no cohort rows. The operator screen records that receipt without printing counts. Applying the manual run consumes the receipt, and only the user who recorded it can consume an operator receipt. The receipt expires after 24 hours or one use. A planner rebuild on the work queue carries one of three origins: `timezone-save`, `operator`, or `operator-follow-on`. Origin `operator` needs the receipt. The other two do not. Before a planner rebuild runs, the worker checks again that the people who asked for it still have the access the origin requires. For `operator` and `operator-follow-on`, the requester must still be an active platform operator who was not impersonating. For `timezone-save`, the requester must still be an active member of the practice with full location access, or an active platform operator. When the save was made while impersonating, the operator must still be a platform administrator and the impersonated user must still be an active member of the practice with full location access. A rebuild that fails any check, has no requesting user, or carries an origin that is not allowed writes no cohort rows and records a failed completion. An interrupted planner rebuild is not queued again; the queue records a failed completion. A time-zone save stores who was being impersonated, and that id is copied onto the follow-on and onto both audit entries. Cohort rows and planner snapshots store `definition_version`. A snapshot whose version is missing or not the deployed constant is ignored and the read uses live data. After a deploy, every org reads live until its next precompute, which is the nightly run at 2 AM Central or a manual run. The audit pair records the stored version and the deployed version. When the job is running in ECS, the audit start also records the task id from the container metadata endpoint. A failed lookup leaves that id empty and does not change the run. The audit row does not store an account id.

**Manual / one-off (ECS):** `scripts/cd/run-precompute-task.sh <test|prod> <image-uri>` (same env wiring as the migration runner; logs under `/aws/ecs/quiver-<env>/precompute`).

**Nightly:** EventBridge Scheduler cron `0 2 * * ? *` America/Chicago → ECS Fargate task `node dist/jobs/precompute/run.js`. Toggle via Terraform `module.vcp_precompute` `enabled`.

**Backfill after deploy:** run precompute once for each practice (or all orgs) so the always-on snapshot read path is warm. In prod `VCP_PLANNER_LAZY_MATERIALIZE` defaults to `false` — it only affects hours fills on the API task, never this job, which always fills hours and cohorts. Planner reads never fill cohort months in any environment, so run precompute (or the admin recompute) after a fresh seed or deploy. If a snapshot slice is missing or stale, the API falls back to live CDR, logs `[vcp-planner] snapshot miss`, and the planner UI shows a one-shot warning toast.

## Pre-launch billing reprocess (operators)

This job has been run. The two practices that had billing content were purged and their inbound files were re-driven. Invoiced, delivered, and collected dollars now have consumers, so do not run `cdr-billing-reprocess` in production again (ADR-0009). A later feed defect that needs replay is the `applyCsvOnlyFeedRow` stamp guard, not another purge.

The rest of this section is the record of that one-time job. It hard-deletes billing facts for **one org** and re-queues that practice’s inbound files. Patients, visits, devices, measures, IWMS, and `location_ehr_link` are untouched. Named exception: ADR-0009 (pre-launch, one org, billing facts and billing captures only).

**Dry-run first** (prints per-table counts, writes nothing):

```bash
# local
pnpm --filter @quiver/api cdr-billing-reprocess:run -- --org <slug|id> --dry-run

# prod ECS (HIPAA-Prod SSO; same env wiring as the migration runner)
CDR_BILLING_REPROCESS_ORG=<slug> CDR_BILLING_REPROCESS_DRY_RUN=true \
  scripts/cd/run-cdr-billing-reprocess-task.sh prod <image-uri>
```

**Purge and reset** (one org; `--org` is required):

```bash
CDR_BILLING_REPROCESS_ORG=<slug> \
  scripts/cd/run-cdr-billing-reprocess-task.sh prod <image-uri>
```

The job deletes `cdr_payment`, `cdr_adjustment`, `cdr_line_item`, then `cdr_invoice`, then the billing capture kinds (`invoice_feed`, `line_item_feed`, `payment_feed`, `refund_feed`, `adjustment_feed`, `hearing_aid_feed`, harvest `line_item`, break-glass `invoice` / `payment`) **in the same transaction** as the inbound-file reset. Device rows stay; `hearing_aid_feed` must be deleted so the overlay can restore `invoice_id` / `line_item_id` after `ON DELETE SET NULL`. It then clears `import_status` on that practice’s `sale`, `line_item`, `payment`, `refund`, `adjustment`, and `hearing_aid` files and sets `reprocess_requested_at` so a multi-tick replay of the Sep 4 backfill cannot age itself into `gap`. Files are keyed by `suno_practice_id` (= `org.ehr_practice_id`), not `org_id`.

**Re-drive the CSV feed.** That is the rebuild for invoices and cash. Nothing new is needed:

1. On the org **File pipeline** card, click **Import pending files now** (or `PATCH /api/orgs/:slug/ehr-connection/pending-file-import`).
2. To skip the 30-minute schedule: `CDR_HARVEST_ORG=<slug> scripts/cd/run-cdr-harvest-task.sh prod <image-uri>`.
3. Watch the same pipeline card. Oldest-first is already enforced.

An HTTP **Refresh API data** after the files reach `consumed` is optional. It hydrates line-item payer-split fields only. It is **not** how invoices or payments return. Do not run it until the `deliveredAt` null-wipe fix is deployed.

**Then rebuild VCP Planner snapshots** so actuals are not $0:

```bash
scripts/cd/run-precompute-task.sh prod <image-uri>
```

Verify the org’s May–Jul 2026 invoiced dollars are non-zero and `cdr_line_item.delivered_at` coverage has moved off the pre-fix 57-row floor before treating the dashboard as testable.

## Suno patient intake assignment & unmatched queue

Platform operators manage Suno patient intake connections per practice at **Organizations → <Practice> → Intake assignment** (`/admin/orgs/:slug/intake-assignment`). These operator endpoints are on the never-agent route list and require a non-impersonating platform operator.

1. Enter the practice's Suno form ID (alphanumeric, `_`, `-` only) and click **Fetch schema & propose** to inspect the Suno form definition without reading any patient submissions.
2. Review and adjust concept mappings against the pinned `arrow-patient-intake` template, header name/email roles, and Section V consent mappings, then click **Save mapping version**. Saving appends a new immutable mapping version; earlier imported snapshots retain the version they were imported under.
3. Monitor the status badge (**Not connected**, **Active**, or **Drifted**) and the **Recent schema drift findings** card (counts and question IDs only — never patient answers). Saving a new mapping version after drift returns the status to **Active**.
4. Click **Deactivate assignment** to stop all future Suno form pulls for that practice. Previously imported snapshots and existing **Unmatched intake** rows remain visible to authorized staff while `platform.patient_intake_view_enabled` is enabled.

Staff with `cdr.clinical-review.read` and PHI access view imported snapshots on the patient chart and monitor unlinked submissions on the view-only **Clinical review → Unmatched intake** tab (hidden while `platform.patient_intake_view_enabled` is off). To resolve an unmatched intake, update the patient link in Suno; the submission attaches to the patient chart automatically on the next sync (within the 30-day automatic retry window).
