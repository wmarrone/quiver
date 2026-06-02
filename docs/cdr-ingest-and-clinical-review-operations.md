# CDR ingest and Clinical Data Review — operations

Operator runbook for per-practice Suno API credentials, on-demand sync, and reviewing synced patients.

## Prerequisites

- Organization type: **Audiology Practice** or **ENT Practice**
- `EHR system` and **EHR practice id** configured on the org (Platform admin → Organizations → org detail → Edit)
- Suno partner API base URL set in the API environment as `SUNO_API_BASE_URL` (defaults to `https://prod.suno.tech` in dev)
- Optional rate-limit tuning: `SUNO_API_PAGE_DELAY_MS` (default `1000`, pause between list pages), `SUNO_API_RATE_LIMIT_MAX_RETRIES` (default `12`, honors `Retry-After` on 429)

## Configure bearer token

1. Open **Platform admin → Organizations → {practice}**.
2. In **EHR connection**, click **Set bearer token** (or **Rotate bearer token**).
3. Paste the Suno partner bearer token (minimum 16 characters).
4. Save.

The full token is stored in **AWS Secrets Manager** at:

`quiver/{env}/org/{orgSlug}/ehr/suno/bearer_token`

Only a **preview** is stored in MySQL and shown in the UI, e.g. `abcd…wxyz` (first 4 + last 4 characters).

## Test connection

Click **Test connection**. A successful test confirms the token works and returns the Suno `practice.id` embedded in the API response. Compare that id to the org’s configured **EHR practice id**.

## Run sync (on-demand)

Click **Run sync now**. The API starts a background harvest and returns immediately; the **Recent sync runs** table polls every 2 seconds while a run is `running`.

### Ingest order

Each run processes record kinds **in order** (Suno list pagination uses `limit` / `offset`; follow the absolute `next` URL on each page):

1. **Clinics** (`/v1/clinics/`) → upserts org **`location`** rows (EHR id + source capture)
2. **EHR users** (`/v1/staff/`) → upserts **`cdr_ehr_user`**
3. **Appointment types** (`/v1/clinics/{id}/appointment-types/`) → upserts **`cdr_appointment_type`**
4. **Patients** (`/v1/patients/`)
5. **Patient insurance policies** (`/v1/insurance-policies/`)
6. **Visits / appointments** (`/v1/appointments/?from_moment=…`) → upserts **`cdr_visit`** (windowed; see below)
7. **Devices** (`/v1/devices/`) → upserts **`cdr_patient_device`**

**Clinical measures** are **not** part of **Run sync now**. Use **Sync all clinical measures** (org-wide onboarding) or **Sync from EHR** on a patient in Clinical Data Review (platform operators).

This order ensures patient detail can resolve preferred clinic, provider, and appointment-type names from locally stored reference rows.

### Appointments harvest state

After the first sync that reaches the visit kind, the **EHR connection** panel shows an **Appointments harvest** line:

- **Not yet harvested** — no `forwardThroughMoment` cursor
- **In progress** — current through {relative time}; history backfilled through {date}
- **Backfill complete** — full history backfilled to configured epoch

Repeated **Run sync now** advances historical backfill one 180-day chunk per run (plus a forward overlap window). Per-window detail appears under **Recent sync runs → Errors** when no kind-level error is present.

### Sync appointments from date

Use **Sync appointments from date** when you need to pull visit history for a specific start date in one background job (for example, backfilling from clinic opening day). This runs **visits only** — it does not re-harvest clinics, staff, patients, or policies.

1. Click **Sync appointments from date**.
2. Choose a start date (maximum lookback **10 years**; must not be in the future).
3. Click **Start sync**.

The API splits the range from your date through today into **180-day-or-less windows** and processes them sequentially. Window rows appear in **Recent sync runs** with phase `range`. This path does **not** update the automatic `harvest_state` cursors used by **Run sync now** — use it for operator-driven gap fill or initial history load, then rely on **Run sync now** for ongoing catch-up.

### Sync all clinical measures

Use **Sync all clinical measures** when onboarding a new clinic and you need every patient's NOAH history in one job. This runs **clinical measures + NOAH device enrichment only** — it does not re-harvest clinics, staff, patients, visits, or the practice-wide device inventory.

1. Run **Run sync now** at least once so patients (and ideally devices) exist locally.
2. Click **Sync all clinical measures**.
3. Confirm **Start sync**.

The API processes every synced patient in internal batches (default **10 patients** per batch via `SUNO_NOAH_PATIENT_BATCH_SIZE`) until the org pass completes. Per-patient stats appear in `cdr_ingestion_run.errors_summary.patient_measure_patients[]`. On completion, `harvest_state.patientMeasures.fullPassCompletedAt` is set.

### Sync measures for one patient

On a patient detail page in Clinical Data Review, platform operators see **Sync from EHR** on the Measures card. This pulls that patient’s NOAH sessions only (`POST /api/cdr/patients/:slug/sync-clinical-measures`). It does not advance the org-wide measures cursor.

### Clinical measures harvest state

The **EHR connection** panel shows a **Clinical measures harvest** line:

- **Not yet harvested** — no full pass completed and no batch cursor
- **In progress** — round-robin cursor mid-pass (from **Run sync now**)
- **All patients harvested** — full pass completed; incremental sync continues from the top

### Run statuses

| Status      | Meaning                                                       |
| ----------- | ------------------------------------------------------------- |
| `running`   | Harvest in progress (in-process; see stuck runs below)        |
| `succeeded` | All kinds completed without fatal errors                      |
| `partial`   | At least one kind failed after retries, but others wrote data |
| `failed`    | No new captures written                                       |

Per-kind counts appear in the runs table and in `cdr_ingestion_run.errors_summary` JSON.

### Audit footprint of a harvest run

Harvested **clinics** emit identity-side audit events (`LOCATION_CREATED` / `LOCATION_UPDATED` / `LOCATION_DEACTIVATED`) on the same `audit_log` table as the manual `/api/locations` admin UI, with `details.source = 'harvest'`. Audit rows fire **only when the capture's payload hash changed** for that clinic, so a no-op nightly re-sync over an unchanged Suno dataset does not bloat the audit log. New **appointment types** and **visits** emit `cdr_appointment_type.create` and `cdr_visit.create` respectively when the source capture is new. Harvested **staff/patient/policy** rows do not currently emit per-record audit events — the `cdr_ingestion_run` row is the audit footprint for those kinds.

## Clinical Data Review (practice users)

Users with the **Clinical Data Review** feature (`cdr.clinical-review.read`) can open **Clinical Data Review** in the practice shell:

- **Patients** — `/clinical-review` — list / search patients; patient detail with demographics, policies, visits, **invoices**, devices, measures
- **Invoices** — `/clinical-review/invoices` — org-wide invoice browse; filter by patient, location, or staff (`?patient=`, `?location=`, `?staff=`); invoice detail at `/clinical-review/invoices/{slug}`
- **Line items** — `/clinical-review/line-items` — flat line-item browse with CPT, tax, cost, and paid amounts

Platform operators reach the same UI from **Platform admin → Organizations → {practice} → Clinical Data Review** on the org detail page (Audiology / ENT practices), or directly at `/admin/orgs/{slug}/clinical-review` (uses `X-Org-Context`).

After deploying billing projection changes, **re-upload** the Line Items CSV (same file is fine — capture dedupes, fact rows re-project).

## Rotate or delete token

- **Rotate:** use **Rotate bearer token**; only the Secrets Manager value and preview change.
- **Delete:** **Delete connection** removes the secret and `org_ehr_connection` row. Sync history (`cdr_ingestion_run`) is retained.

## Stuck runs (`running`)

Harvest runs execute in-process on the API task. If the API restarts mid-run, the run may remain `running` with no `finished_at`. **Remediation (manual):** mark the run failed in the database or trigger a new sync after the API is healthy. A future startup sweeper is planned but not implemented in v1.

## FAQ

**Why is a run `partial`?**  
At least one ingest phase threw an error after others wrote data. Check **Recent sync runs → Errors** (or `cdr_ingestion_run.errors_summary.kind_errors`). A common case is **ehr_user** failing when Suno’s staff endpoint is unavailable — clinics/patients/policies may still sync.

**Suno rate limit (429) during sync?**  
Large practices issue many paginated requests. The client waits between pages (`SUNO_API_PAGE_DELAY_MS`) and retries 429s with exponential backoff (and Suno’s `Retry-After` when present). If a kind still fails, re-run sync later or increase `SUNO_API_PAGE_DELAY_MS` (e.g. `1500`).

**Policies in Suno but empty `cdr_patient_policy`?**  
Harvest always stores captures in `cdr_source_capture` (`ehr_record_kind = patient_policy`). Rows land in `cdr_patient_policy` when the policy links to a patient in `cdr_patient`, or when Suno embeds a `patient` object on the policy (we upsert that patient from the embed if they were missing from the `/v1/patients/` harvest). Check API logs for `CDR harvest patient_policy skipped`. Re-run sync — projection runs even when the capture already exists.

**Why don’t I see patients after sync?**

1. **Feature access:** practice users need `cdr.clinical-review.read` (enabled by default for practice_manager / practice_provider / practice_pcc after migration `CdrClinicalReviewFeature1745645100005`). Impersonation uses the target user’s features, not operator bypass.
2. **Where to look:** `/clinical-review` in the practice shell, or `/admin/orgs/{slug}/clinical-review` as a platform operator (with `X-Org-Context`, not impersonating).
3. **Data:** confirm test connection practice id matches `org.ehr_practice_id`; check run status and per-kind counts; policies require a matching patient row first.

**Who can configure the token?**  
Platform operators only (`/admin/orgs/:slug`).

**Can practice admins set the token?**  
Not in v1; customer org-admin EHR settings are deferred.

## Import billing CSV

Billing is **not** part of "Run sync now". Operators import Suno **Line Items** exports separately.

1. In Suno: **Reports → Sales → Line Items** → turn off all report filters → download CSV.
2. In Quiver: **Platform admin → Organizations → {practice} → Data file imports**.
3. Click **Import billing CSV** and choose the file.
4. Watch **Recent file imports** in the same section (or **Recent EHR Sync Runs** for all ingestion activity) — billing runs use `import_mechanism = batch_file` and show `invoice` / `line_item` counts.

**Prerequisites:** run clinical sync first so `cdr_patient` rows exist. Invoices whose `Patient ID` is unknown are skipped (check `records_skipped`).

**Re-import:** unchanged invoices dedupe; changed invoices re-project; lines removed from an invoice group get `deactivated_at`.

**Clinical Data Review:** patient detail shows an **Invoices** card (50 most recent) when `cdr.clinical-review.read` is enabled.

Limitations: [clinical-data-repository-architecture.md § Billing CSV limitations](./clinical-data-repository-architecture.md#billing-csv-limitations-v1).

## Import payments CSV

Payments are imported separately from line items.

1. In Suno: **Reports → Payments** → enable **Refunds** and **Credit Payments** filters → include all columns → download CSV.
2. In Quiver: **Platform admin → Organizations → {practice} → Data file imports**.
3. Click **Import payments CSV** and choose the file.
4. **Recent file imports** shows `payment` counts (uses `countsSeenByKind`, so re-uploads appear even when captures dedupe).

**Prerequisites:** clinical sync for patients; line-items import recommended so `invoice_id` and `line_item_id` FKs resolve. Unknown `Patient ID` rows are skipped.

**Line-item linking:** import matches `Product Type` / `Product Subtype` / `Description` from the payments CSV to `Type` / `Subtype` / `Item` on line items within the same invoice. Ambiguous or invoice-level payments (`Multiple`/`Multiple`) stay unlinked.

**Clinical Data Review:** **Payments** tab plus a **Payments** card on patient detail (50 most recent).

Limitations: [clinical-data-repository-architecture.md § Payments CSV limitations](./clinical-data-repository-architecture.md#payments-csv-limitations-v1).

## Import NOAH KB export

Bulk-hydrate clinical measures (AUDG, REMS, TYMP, SPCH) from a NOAH ES Knowledge Base practice XML export without Suno API throttling.

1. **Prerequisite:** Run **Sync now** so patients exist in CDR (org-wide Noah measure sync not required).
2. Export practice KB from NOAH ES (one XML file per upload, max 50 MB).
3. **Platform admin → Organizations → {practice} → Data file imports** → **Import NOAH KB export**.
4. Review **Recent file imports** — type **NOAH KB export**.

**Patient matching:** primary `NOAHPatientGUID` → `cdr_patient.noah_patient_guid`; first import bootstraps GUID via normalized name + DOB when exactly one Suno patient matches. Unmatched patients are skipped (see run stats).

**After import:** use per-patient **Sync from EHR** (clinical measures) for deltas, USLG, and `privateBlob` enrichment.

Full reference: [noah-kb-export-import.md](./noah-kb-export-import.md). Future options (FITG import flag, multi-file upload): same doc §Future options.
