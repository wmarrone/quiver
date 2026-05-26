# CDR ingest and Clinical Data Review — operations

Operator runbook for per-practice Suno API credentials, on-demand sync, and reviewing synced patients.

## Prerequisites

- Organization type: **Audiology Practice** or **ENT Practice**
- `EHR system` and **EHR practice id** configured on the org (Platform admin → Organizations → org detail → Edit)
- Suno partner API base URL set in the API environment as `SUNO_API_BASE_URL` (defaults to `https://api.suno.tech` in dev)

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

Each run processes record kinds **in order**:

1. **Clinics** (`/v1/clinics/`)
2. **EHR users** (`/v1/users/`)
3. **Patients** (`/v1/patients/`)
4. **Patient insurance policies** (`/v1/insurance-policies/`)

This order ensures patient detail can resolve preferred clinic and provider names from locally stored reference rows.

### Run statuses

| Status      | Meaning                                                       |
| ----------- | ------------------------------------------------------------- |
| `running`   | Harvest in progress (in-process; see stuck runs below)        |
| `succeeded` | All kinds completed without fatal errors                      |
| `partial`   | At least one kind failed after retries, but others wrote data |
| `failed`    | No new captures written                                       |

Per-kind counts appear in the runs table and in `cdr_ingestion_run.errors_summary` JSON.

## Clinical Data Review (practice users)

Users with the **Clinical Data Review** feature (`cdr.clinical-review.read`) can open **Clinical Data Review** in the practice shell:

- **List / search** — `/clinical-review`
- **Patient detail** — demographics, insurance policies, and (with PHI access) raw vendor JSON from the latest capture

Platform operators can mirror the same UI under `/admin/orgs/{slug}/clinical-review` (uses `X-Org-Context`).

## Rotate or delete token

- **Rotate:** use **Rotate bearer token**; only the Secrets Manager value and preview change.
- **Delete:** **Delete connection** removes the secret and `org_ehr_connection` row. Sync history (`cdr_ingestion_run`) is retained.

## Stuck runs (`running`)

Harvest runs execute in-process on the API task. If the API restarts mid-run, the run may remain `running` with no `finished_at`. **Remediation (manual):** mark the run failed in the database or trigger a new sync after the API is healthy. A future startup sweeper is planned but not implemented in v1.

## FAQ

**Why don’t I see patients after sync?**  
Confirm test connection practice id matches `org.ehr_practice_id`. Check run status and per-kind counts; policies require a matching patient row first.

**Who can configure the token?**  
Platform operators only (`/admin/orgs/:slug`).

**Can practice admins set the token?**  
Not in v1; customer org-admin EHR settings are deferred.
