---
name: Suno ingest and Clinical Data Review
overview: Build the operator-only EHR-connection admin panel (Secrets-Manager-backed bearer token with first-4/last-4 preview, test, on-demand sync), add `cdr_clinic` + `cdr_ehr_user` tables, the Suno HTTP client + harvest pipeline that ingests in order (clinics → EHR users → patients → patient insurance policies), and a feature-gated "Clinical Data Review" feature with patient search/list + comprehensive PHI-gated detail (demographics + policies + raw-payload viewer, plus resolved clinic/provider names).
todos:
  - id: entity-org-ehr-connection
    content: Add OrgEhrConnection entity (incl. bearer_token_preview) + migration for org_ehr_connection table; register in data-source.ts
    status: completed
  - id: entity-cdr-clinic-user
    content: Add CdrClinic + CdrEhrUser entities + migration for cdr_clinic and cdr_ehr_user tables (standard org_id + source_capture_id + ehr_id columns and indexes); register in data-source.ts
    status: completed
  - id: secrets-and-iam
    content: Add OrgEhrSecretWriter, extend SecretsLoader with bearer-token name helper, update IAM task role policy doc
    status: completed
  - id: audit-actions
    content: Reserve org_ehr_connection.* and cdr_clinic/cdr_ehr_user audit action strings in audit/cdrAuditActions.ts
    status: completed
  - id: adapter-clinic-user
    content: Add Suno projection + hash recipe modules for clinics (sunoClinicProjections.ts + sunoClinicHashRecipe.ts) and EHR users (sunoEhrUserProjections.ts + sunoEhrUserHashRecipe.ts); export from suno adapter index
    status: completed
  - id: suno-client
    content: Build SunoClient with bearer auth, retries, paginated iterators for clinics, users, patients, and insurance-policies, plus verifyCredentials
    status: completed
  - id: capture-upsert
    content: Build CdrCaptureUpsert helper implementing INSERT ... ON DUPLICATE KEY UPDATE with wasNew detection
    status: completed
  - id: harvest-service
    content: Build CdrHarvestService with fire-and-forget background runs that iterate record kinds in order (clinic, ehr_user, patient, patient_policy); practice-id mismatch skip, run counters + finalize
    status: completed
  - id: types-and-feature
    content: Add Zod schemas + DTOs in packages/types for ehr-connection (with bearerTokenPreview), ingestion-runs, cdr-patients (with resolved clinic + provider names); add cdr.clinical-review.read feature key
    status: completed
  - id: api-routes
    content: Mount operator-only /api/orgs/:slug/ehr-connection/* and feature-gated /api/cdr/* routes; controllers + validation
    status: completed
  - id: api-client
    content: Extend @quiver/api-client with orgEhrConnections and cdr modules
    status: completed
  - id: ui-ehr-panel
    content: Build EhrConnectionPanel on /admin/orgs/:slug with token preview chip, rotate-token dialog, test button, sync button, recent runs table (counts per record kind)
    status: completed
  - id: ui-clinical-review
    content: Build /clinical-review list + detail (practice shell) + admin shell mirror routes; PatientList, DemographicsCard (with resolved clinic + provider names), PoliciesCard, RawPayloadViewer; nav item in ShellSelector
    status: completed
  - id: tests
    content: Unit tests for SunoClient, CdrCaptureUpsert, CdrHarvestService (order + per-kind counts), OrgEhrSecretWriter, clinic/user projections + hash recipes; integration tests for ehr-connection routes (token preview), clinical-review routes (clinic/provider resolution), end-to-end harvest dedup across all record kinds; web tests for EhrConnectionPanel and clinical review
    status: completed
  - id: docs
    content: Update CDR architecture doc with new record kinds + ingest order + ingest pipeline section; update Suno sync doc with vendor checklist (clinic/user endpoints) + env var; new operations runbook; README link
    status: completed
isProject: false
---

## Goals

- **Operator-managed, write-only Suno credentials with a non-secret preview.** Bearer tokens live in AWS Secrets Manager. Only a `firstFour…lastFour` preview (e.g. `abcd…wxyz`) is stored in MySQL and returned to the UI — never the full token.
- **Reference data before facts.** Harvest order is **clinic → ehr_user → patient → patient_policy** so cross-references (`cdr_patient.preferred_clinic_ehr_id`, `cdr_patient.preferred_provider_ehr_id`, patient-policy → patient) can be resolved against locally-stored rows at read time.
- **On-demand harvest, in-process for v1.** No EventBridge/scheduler in this slice; storing schedule cadence deferred.
- **Idempotent ingest** using the existing `cdr_source_capture` dedup key (`UNIQUE (org_id, ehr_system, ehr_record_kind, ehr_record_id, hash_version, payload_hash)`). New `ehr_record_kind` values `clinic` and `ehr_user` plug into the same dedup mechanism with their own hash recipes; existing `sunoPatient*` and `sunoInsurancePolicy*` recipes/projections are reused unchanged.
- **Reuse, do not duplicate.** Mirror the locations/users CRUD stack on the backend and the auth-domain credential UX on the frontend. New API resources live under `/api/orgs/:slug/ehr-connection/*` and `/api/cdr/*`.
- **Comprehensive patient detail.** Demographics + policies + resolved clinic/provider names + collapsible raw-payload viewer of the latest `cdr_source_capture.raw_payload`, gated on `principal.canAccessPhi`.

## Architecture

```mermaid
flowchart LR
  subgraph operator [Operator admin]
    UI1["EhrConnectionPanel\n/admin/orgs/:slug"]
  end
  subgraph practice [Practice users]
    UI2["Clinical Data Review\n/clinical-review/*"]
  end
  subgraph api [API]
    EhrCtrl["orgEhrConnectionController\n(operator-only)"]
    CdrCtrl["cdrPatientController\n(feature-gated)"]
    Harvest["CdrHarvestService"]
    SunoClient["SunoClient (HTTP)"]
    SecretWriter["OrgEhrSecretWriter"]
  end
  subgraph aws [AWS]
    SM["Secrets Manager\nquiver/{env}/org/{slug}/ehr/suno/bearer_token"]
  end
  subgraph db [MySQL]
    OEC["org_ehr_connection\n(arn + preview + status)"]
    Runs["cdr_ingestion_run"]
    Caps["cdr_source_capture"]
    Fact["cdr_clinic\ncdr_ehr_user\ncdr_patient\ncdr_patient_policy"]
  end
  UI1 -->|PUT token| EhrCtrl --> SecretWriter --> SM
  UI1 -->|POST /test| EhrCtrl --> SunoClient
  UI1 -->|POST /sync| EhrCtrl --> Harvest
  Harvest --> SunoClient
  Harvest --> Runs
  Harvest --> Caps
  Harvest --> Fact
  UI2 --> CdrCtrl --> Fact
  CdrCtrl --> Caps
```

```mermaid
flowchart LR
  Start([Start run]) --> Clinics["1. clinics\n/v1/clinics/"]
  Clinics --> EhrUsers["2. ehr_users\n/v1/users/"]
  EhrUsers --> Patients["3. patients\n/v1/patients/"]
  Patients --> Policies["4. patient policies\n/v1/insurance-policies/"]
  Policies --> Finish([Finalize run])
```

## Phase 1 — Per-org EHR connection storage

**New entity `OrgEhrConnection`** ([apps/api/src/entities/OrgEhrConnection.ts](apps/api/src/entities/OrgEhrConnection.ts)) — 1:1 to `org`, holds operational state only. Bearer token lives in Secrets Manager; only the ARN is in MySQL.

Columns:

- `id` int PK, `slug` char(24)
- `org_id` int FK → `org` UNIQUE, `ON DELETE RESTRICT, ON UPDATE CASCADE`
- `bearer_token_secret_arn` varchar(2048) NOT NULL
- `bearer_token_preview` varchar(16) NOT NULL — first 4 + ellipsis + last 4 chars of the bearer token (e.g. `abcd…wxyz`). Set on every PUT alongside the secret write; cleared on DELETE with the row. **Not** considered a secret per HIPAA; safe to log and display.
- `bearer_token_rotated_at` datetime(3) NULL
- `last_test_at` datetime(3) NULL, `last_test_status` varchar(16) NULL (`success` / `failed`), `last_test_error` text NULL
- `last_sync_at` datetime(3) NULL, `last_sync_run_id` bigint NULL FK → `cdr_ingestion_run`, `last_sync_status` varchar(16) NULL
- `created_at`, `updated_at`

**Bearer token format requirements** (enforced in Zod): minimum 16 chars (real Suno tokens are far longer). Below this we refuse the PUT — a too-short preview would leak too much of the token. Preview format: exactly `<first4>…<last4>` using the single `…` ellipsis character (U+2026).

Note: `org.ehr_system` + `org.ehr_practice_id` stay on `org` (already migrated in [1745645100002-OrgEhrConnectionFields.ts](apps/api/src/migrations/1745645100002-OrgEhrConnectionFields.ts)) — `org_ehr_connection` only exists when a token has been configured.

**Migration** `1745645100003-OrgEhrConnection.ts` adds the table, additive-only. `down()` drops in reverse FK order.

**Secrets**:

- Extend [SecretsLoader.ts](apps/api/src/services/secrets/SecretsLoader.ts) with `secretNameOrgEhrBearerToken(env, orgSlug, ehrKey)` → `quiver/<env>/org/<orgSlug>/ehr/<ehrKey>/bearer_token`.
- New `OrgEhrSecretWriter` ([apps/api/src/services/cdr/OrgEhrSecretWriter.ts](apps/api/src/services/cdr/OrgEhrSecretWriter.ts)) — mirrors [AuthDomainSecretWriter.ts](apps/api/src/services/authDomainSync/AuthDomainSecretWriter.ts). Methods: `putBearerToken(orgSlug, ehrKey, token) → arn`, `getBearerToken(arn)`, `deleteBearerToken(arn)`.
- Extend [api-task-role.policy.json](docs/iam/api-task-role.policy.json) — add `secretsmanager:CreateSecret / PutSecretValue / GetSecretValue / DescribeSecret / DeleteSecret / TagResource` on `arn:aws:secretsmanager:us-east-2:*:secret:quiver/<env>/org/*/ehr/*`. KMS `kms:Decrypt` on the workspace CMK already permitted.

**Audit actions** reserved in [audit/cdrAuditActions.ts](apps/api/src/audit/cdrAuditActions.ts):

- `org_ehr_connection.upserted`, `org_ehr_connection.deleted`
- `org_ehr_connection.test_succeeded`, `org_ehr_connection.test_failed`

Existing `cdr_ingestion_run.start` / `.finish` reused for harvest.

## Phase 2 — New CDR entities: clinics and EHR users

Two new fact tables, both following the established CDR pattern (org-scoped, `source_capture_id` NOT NULL, idempotent `(org_id, ehr_system, ehr_id)` unique on non-null `ehr_id`).

**Naming**: `cdr_clinic` (Suno's "clinic" = a physical location inside a practice); `cdr_ehr_user` (vendor user accounts — providers, audiologists, front-desk staff; the `ehr_` prefix is necessary because Quiver already owns the unqualified `user` table). Per the CDR naming convention, columns drop the redundant entity-name word.

### `cdr_clinic`

| Column | Notes |
|---|---|
| `id` int PK, `slug` char(24) | standard |
| `org_id` int FK → `org` | tenant scope |
| `source_capture_id` bigint FK → `cdr_source_capture` **NOT NULL** | provenance per the architecture rule |
| `ehr_system` tinyint, `ehr_id` varchar(128) nullable | UNIQUE `(org_id, ehr_system, ehr_id)` where `ehr_id` non-null |
| `name` varchar(255) | Suno `name` / `display_name` |
| `address_line1`, `address_line2` varchar(255), `city` varchar(100), `state` varchar(100), `country` char(2), `postal_code` varchar(20) | normalized address |
| `phone` varchar(40), `phone_type` tinyint NULL (`PHONE_TYPES`) | |
| `email` varchar(320) NULL | |
| `ehr_updated_at` datetime(3) NULL | vendor mtime when present |
| `deactivated_at` datetime(3) NULL | mirrors vendor inactive state |
| `created_at`, `updated_at` | |

Indexes: `(org_id, deactivated_at)`, `(org_id, created_at)`, `UNIQUE (org_id, ehr_system, ehr_id)`.

### `cdr_ehr_user`

| Column | Notes |
|---|---|
| `id` int PK, `slug` char(24) | standard |
| `org_id` int FK → `org` | tenant scope |
| `source_capture_id` bigint FK → `cdr_source_capture` **NOT NULL** | |
| `ehr_system` tinyint, `ehr_id` varchar(128) nullable | UNIQUE `(org_id, ehr_system, ehr_id)` |
| `given_name`, `family_name` varchar(255) NULL, `full_name` varchar(512) NULL | display name fallback |
| `email` varchar(320) NULL, `phone` varchar(40) NULL | |
| `title` varchar(40) NULL | raw vendor string (e.g. `Dr.`, `Ms.`) — **not** the `PERSON_TITLES` enum (staff vocabulary is broader than the patient one) |
| `credentials` varchar(120) NULL | e.g. `AuD, CCC-A` |
| `role_code` varchar(40) NULL | raw vendor role string (e.g. `provider`, `front_desk`) — kept raw in v1; a `Quiver` vocabulary can be derived later |
| `is_provider` tinyint(1) NOT NULL DEFAULT 0 | vendor-flagged clinician (needed for patient detail "provider" lookup) |
| `ehr_updated_at` datetime(3) NULL, `deactivated_at` datetime(3) NULL | |
| `created_at`, `updated_at` | |

Indexes: `(org_id, deactivated_at)`, `(org_id, created_at)`, `(org_id, is_provider)`, `UNIQUE (org_id, ehr_system, ehr_id)`.

**Migration** `1745645100004-CdrClinicAndEhrUser.ts`, additive-only, `down()` drops in reverse FK order. Both entities registered in [data-source.ts](apps/api/src/db/data-source.ts) and re-exported from [entities/index.ts](apps/api/src/entities/index.ts).

**Audit actions** reserved (no implementation in this slice beyond ingest):

- `cdr_clinic.create / .update / .deactivate`
- `cdr_ehr_user.create / .update / .deactivate`

### Suno adapter additions

New record kinds and recipes/projections under [apps/api/src/cdr/adapters/suno/](apps/api/src/cdr/adapters/suno/), exported via [`index.ts`](apps/api/src/cdr/adapters/suno/index.ts):

- `sunoClinicProjections.ts` → `projectCdrClinicFromSunoV1(payload): Partial<CdrClinic>`
- `sunoClinicHashRecipe.ts` → `SUNO_CLINIC_V1_HASH_VERSION = 1`, `buildSunoClinicV1HashInput`, `hashSunoClinicV1Payload`
- `sunoEhrUserProjections.ts` → `projectCdrEhrUserFromSunoV1(payload): Partial<CdrEhrUser>`
- `sunoEhrUserHashRecipe.ts` → `SUNO_EHR_USER_V1_HASH_VERSION = 1`, `buildSunoEhrUserV1HashInput`, `hashSunoEhrUserV1Payload`

The `ehr_record_kind` strings used in `cdr_source_capture`: `'clinic'` and `'ehr_user'` (plus existing `'patient'` and `'patient_policy'`).

## Phase 3 — Suno HTTP client

**New file `apps/api/src/cdr/adapters/suno/SunoClient.ts`**.

- Bearer auth via `Authorization: Bearer <token>`; base URL from env `SUNO_API_BASE_URL` (configured per env in ECS secrets; documented default is the Suno partner host TBC with Suno).
- Constructor takes `{ baseUrl, token, fetchImpl?, logger }` — `fetchImpl` injectable for tests.
- Public methods:
  - `verifyCredentials(): Promise<{ practice: { id: string, name?: string } }>` — hits a low-impact endpoint (likely `/v1/patients/?page_size=1`) and returns the embedded `practice` block from the first result; surfaces 401/403 as `SunoAuthError`. Open Suno-confirmation item documented (see Phase 8).
  - `*listClinics({ pageSize, cursor? }): AsyncIterable<SunoClinic>` — paginates `/v1/clinics/`. Endpoint name TBC with Suno.
  - `*listUsers({ pageSize, cursor? }): AsyncIterable<SunoEhrUser>` — paginates `/v1/users/`. Endpoint name TBC with Suno (could be `/v1/providers/` — see Phase 8 checklist).
  - `*listPatients({ pageSize, cursor? }): AsyncIterable<SunoPatient>` — paginates `/v1/patients/`. Pagination shape held behind a small `SunoPaginatedResponse<T>` helper so we can swap cursor/page-number once Suno confirms.
  - `*listInsurancePolicies({ pageSize, cursor? }): AsyncIterable<SunoInsurancePolicy>` — paginates `/v1/insurance-policies/`.
- Retry policy: 3 retries on 429 / 5xx with exponential backoff + jitter; surfaces a request id in every log line; never logs token or response body PHI.
- Errors: `SunoAuthError`, `SunoRateLimitError`, `SunoServerError`, `SunoClientError` (all extending `SunoError`).

## Phase 4 — Harvest orchestrator

**New service `apps/api/src/services/cdr/CdrHarvestService.ts`** — vendor-agnostic shell that dispatches by `ehr_system`.

`runHarvest({ orgId, actorUserId }): Promise<{ runSlug }>`:

1. `assertOrgEligibleForCdrWrite(orgId)` ([cdrAccess.ts](apps/api/src/services/cdrAccess.ts))
2. Load `org.ehr_system` + `org.ehr_practice_id` + `org_ehr_connection.bearer_token_secret_arn`. 409 if any missing.
3. Insert `cdr_ingestion_run` (`import_mechanism = api_harvest`, `ehr_system = 1`, `actor_user_id`, `source_ref = 'suno-on-demand'`, `status = 'running'`, `started_at = NOW(3)`). Audit `cdr_ingestion_run.start`.
4. Return run slug immediately; continue in a fire-and-forget Promise (background) so the HTTP request doesn't block. UI polls `GET /runs`.
5. Background work — executed **strictly in order** so cross-references resolve at read time:

   ```mermaid
   flowchart LR
     R1["1 · clinic\nlistClinics → cdr_clinic"] --> R2["2 · ehr_user\nlistUsers → cdr_ehr_user"] --> R3["3 · patient\nlistPatients → cdr_patient"] --> R4["4 · patient_policy\nlistInsurancePolicies → cdr_patient_policy"]
   ```

   For each record kind:

   - Iterate the matching `SunoClient` async iterator
   - For each record: validate `payload.practice.id === org.ehr_practice_id` when `practice` is present (else `records_skipped++` with reason). Records without a `practice` block (clinic/user list responses may not embed it) fall back to the practice scope established by the bearer token — documented as the secondary safeguard.
   - Call `CdrCaptureUpsert.upsertCapture({ ehrRecordKind, ehrRecordId, payloadHash, hashVersion, rawPayload })`
   - On `wasNew`: re-project the fact row via the matching `project*FromSunoV1` function and upsert into the corresponding `cdr_*` table, then set `source_capture_id` to the just-written capture id.
   - **Failure containment**: if a record kind fails (e.g. Suno returns 5xx after retries), set `status = 'partial'` and continue to the next kind so we still get fresh patients even if policies are flaky. Record the kind + error in `errors_summary`.

6. Finalize run: counts (`records_seen`, `records_written`, `records_skipped`) plus a `records_seen_by_kind` / `records_written_by_kind` map written into `errors_summary` JSON (the existing `cdr_ingestion_run` count columns are aggregate; per-kind detail lives in JSON to avoid schema churn). Final `status` is `succeeded` (all kinds ok), `partial` (≥1 kind failed but ≥1 succeeded), or `failed` (no records written). `finished_at = NOW(3)`. Audit `cdr_ingestion_run.finish` with per-kind counts in `details`.
7. Update `org_ehr_connection.last_sync_*` columns from the run result.

**`CdrCaptureUpsert` helper** ([apps/api/src/services/cdr/CdrCaptureUpsert.ts](apps/api/src/services/cdr/CdrCaptureUpsert.ts)) — pure write-path, kind-agnostic:

```ts
INSERT INTO cdr_source_capture (org_id, ehr_system, ehr_record_kind, ehr_record_id,
                                 payload_hash, hash_version, raw_payload,
                                 first_run_id, last_run_id, first_seen_at, last_seen_at, seen_count)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(3), NOW(3), 1)
ON DUPLICATE KEY UPDATE
  last_seen_at = NOW(3),
  last_run_id = VALUES(last_run_id),
  seen_count = seen_count + 1
```

Returns `{ captureId, wasNew }` via `result.insertId` + `affectedRows === 1` (new) vs `=== 2` (existing). Fact-row projection only runs when `wasNew`.

**Known limitation**: in-process runs leave `status = 'running'` if the API restarts mid-harvest. Document in ops doc; reserve a future `markStaleRunsFailed` startup hook (out of scope here).

## Phase 5 — API routes and contracts

**Operator-only EHR connection** — new file [apps/api/src/routes/orgEhrConnections.ts](apps/api/src/routes/orgEhrConnections.ts), mounted under `/api/orgs/:slug/ehr-connection`. All routes use `requireOperator()` ([operatorAccess.ts](apps/api/src/services/authz/operatorAccess.ts)).

- `GET /api/orgs/:slug/ehr-connection` → `OrgEhrConnectionResponse` containing:
  - `bearerTokenConfigured: boolean`
  - `bearerTokenPreview: string | null` — the stored `abcd…wxyz` value (no ARN, no full token)
  - `bearerTokenRotatedAt: string | null`
  - `lastTest: { at, status, error? } | null`
  - `lastSync: { at, status, runSlug, countsByKind: { clinic, ehr_user, patient, patient_policy } } | null`
- `PUT /api/orgs/:slug/ehr-connection` body `{ bearerToken }` — Zod-validated `min(16)`; creates or replaces secret; recomputes and writes `bearer_token_preview`; bumps `bearer_token_rotated_at`. Audit `org_ehr_connection.upserted` (details: `bearerTokenPreview`, `rotated: true|false`; **never** the raw token — the AuditLog redactor already strips `bearerToken` but we belt-and-suspenders by only passing the preview into `details`).
- `DELETE /api/orgs/:slug/ehr-connection` — deletes secret + row; audit `org_ehr_connection.deleted`
- `POST /api/orgs/:slug/ehr-connection/test` → `{ status: 'success', practice: { id, name? } }` or 502 with details; updates `last_test_*`
- `POST /api/orgs/:slug/ehr-connection/sync` → 202 `{ runSlug }`; spawns background harvest
- `GET /api/orgs/:slug/ehr-connection/runs?limit=20` → list of recent `cdr_ingestion_run` rows for this org (slug, status, started/finished, aggregate counts + per-kind counts pulled from `errors_summary`)

**Feature-gated Clinical Data Review** — new file [apps/api/src/routes/cdr.ts](apps/api/src/routes/cdr.ts), mounted under `/api/cdr`. Uses `requireFeatureOrOperator(dataSource, 'cdr.clinical-review.read')` ([featureGuards.ts](apps/api/src/services/authz/featureGuards.ts)).

- `GET /api/cdr/patients?q=&limit=&cursor=&includeDeactivated=` — list/search by name/EHR id/member id, tenant-scoped to `principal.effectiveOrgId` (X-Org-Context honored)
- `GET /api/cdr/patients/:slug` → `{ patient, policies, preferredClinic, preferredProvider, latestCapture }`:
  - `preferredClinic: { slug, name } | null` — resolved via `LEFT JOIN cdr_clinic ON (org_id, ehr_system, ehr_id = patient.preferred_clinic_ehr_id)`
  - `preferredProvider: { slug, fullName } | null` — same join against `cdr_ehr_user` on `preferred_provider_ehr_id`
  - `latestCapture.rawPayload` is included **only** when `principal.canAccessPhi === true`. Otherwise the field is omitted and a `rawPayloadAccess: 'denied'` marker is set.

**Token preview helper** ([apps/api/src/services/cdr/bearerTokenPreview.ts](apps/api/src/services/cdr/bearerTokenPreview.ts)) — pure function `previewBearerToken(token: string): string` returning `${token.slice(0,4)}…${token.slice(-4)}`. Exported for tests.

**Validation + DTOs** in [packages/types/src/](packages/types/src/):

- `packages/types/src/api/orgEhrConnections.ts` — DTOs + Zod schemas (`putBearerTokenSchema` with `min(16)`, `OrgEhrConnectionResponse` including `bearerTokenPreview`, `OrgEhrConnectionTestResponse`)
- `packages/types/src/api/cdrIngestionRuns.ts` — list shape including `countsByKind`
- `packages/types/src/api/cdrPatients.ts` — list + detail shapes including `preferredClinic` / `preferredProvider`
- `packages/types/src/featureCatalog.ts` — add `cdr.clinical-review.read` feature key
- Re-export from [packages/types/src/index.ts](packages/types/src/index.ts)

**API client** — extend [packages/api-client/src/](packages/api-client/src/) with `orgEhrConnections` and `cdr` modules.

## Phase 6 — Frontend

### Operator: EHR connection panel on `/admin/orgs/:slug`

New component [apps/web/src/components/admin/orgs/EhrConnectionPanel.tsx](apps/web/src/components/admin/orgs/EhrConnectionPanel.tsx), rendered on the existing org detail page next to `OrgOverviewPanel`. Hidden unless `org.ehrSystem` is set (otherwise shows a "Configure EHR system + practice id first" link to `OrgForm`).

UX mirrors the auth-domain credential pattern ([ProviderConfigFields.tsx](apps/web/src/components/admin/authDomains/ProviderConfigFields.tsx) + [DnsVerificationStep.tsx](apps/web/src/components/admin/authDomains/DnsVerificationStep.tsx)):

- **Bearer token preview chip**: a small monospaced badge showing `abcd…wxyz` (the `bearerTokenPreview` from the API). Tooltip: "Showing the first and last 4 characters of the stored token." When no token is configured, render an outlined "Not configured" badge instead.
- Status row: `Token: abcd…wxyz (rotated 3d ago) · Last test: success 2m ago · Last sync: succeeded (12 clinics, 8 users, 1,234 patients, 5,678 policies) 1h ago`
- "Set / rotate bearer token" dialog — write-only `type="password"` field with `minLength=16`, helper text "Stored encrypted in AWS Secrets Manager. Never displayed back. Only the first 4 and last 4 characters are stored for identification."
- "Test connection" button — calls test endpoint, shows toast + updates status row
- "Run sync now" button — disabled while a run is `running`; on click polls `GET /runs` every 2s and shows progress (current record kind from `countsByKind`)
- "Delete connection" destructive button — confirm dialog
- Recent runs table — slug, status badge, started, finished, per-kind counts (clinic / ehr_user / patient / patient_policy), link to ingestion run details (link only; details page deferred)

### Practice user: Clinical Data Review

New routes registered in [apps/web/src/App.tsx](apps/web/src/App.tsx) inside the practice shell:

- `/clinical-review` — patient list + search
- `/clinical-review/:patientSlug` — patient detail (3 cards: Demographics, Insurance Policies, Raw Payload viewer)

Mirror routes in admin shell:

- `/admin/orgs/:slug/clinical-review` — same list (uses `X-Org-Context` via [useOrgContext.ts](apps/web/src/hooks/useOrgContext.ts))
- `/admin/orgs/:slug/clinical-review/:patientSlug` — same detail

Components in [apps/web/src/components/clinicalReview/](apps/web/src/components/clinicalReview/):

- `PatientList.tsx` — Table with name, DOB, EHR id, last updated; debounced search bar; deactivated toggle; cursor pagination (mirrors `LocationList.tsx`)
- `PatientDetail/DemographicsCard.tsx` — Quiver-normalized fields from `cdr_patient`. Renders `preferredClinic.name` and `preferredProvider.fullName` (resolved on the API) instead of raw `preferred_clinic_ehr_id` / `preferred_provider_ehr_id` strings. Falls back to "Unknown clinic (EHR id: …)" when the lookup misses.
- `PatientDetail/PoliciesCard.tsx` — list of `cdr_patient_policy` rows
- `PatientDetail/RawPayloadViewer.tsx` — collapsible JSON viewer of `latestCapture.rawPayload`; replaced by a "PHI access required" message when `rawPayloadAccess === 'denied'`

Hooks: `useCdrPatients.ts`, `useCdrPatient.ts`, `useOrgEhrConnection.ts` (mirror `useLocations.ts` shape, React Query, `queryKey` includes `xOrgContext`).

Nav: add Clinical Data Review item in [ShellSelector.tsx](apps/web/src/routes/ShellSelector.tsx) when `canAccessFeature('cdr.clinical-review.read')`.

## Phase 7 — Tests

- **Unit** ([apps/api/src/cdr/adapters/suno/**tests**/](apps/api/src/cdr/adapters/suno/__tests__/) + service tests):
  - `SunoClient.test.ts` — fetch-mocked retries, 401 → `SunoAuthError`, pagination iterator for each of the four list methods
  - `sunoClinicProjections.test.ts` / `sunoClinicHashRecipe.test.ts` — projection + hash stability
  - `sunoEhrUserProjections.test.ts` / `sunoEhrUserHashRecipe.test.ts` — same
  - `bearerTokenPreview.test.ts` — `abcd…wxyz` format, edge cases (exact 16-char input)
  - `CdrCaptureUpsert.test.ts` — `wasNew` detection from `affectedRows`
  - `CdrHarvestService.test.ts` — mocked client + DB, **asserts strict ingest order** (clinic → ehr_user → patient → patient_policy), practice-id mismatch skip path, per-kind counts, partial-failure containment (one kind fails, others succeed → `status = 'partial'`)
  - `OrgEhrSecretWriter.test.ts` — Secrets Manager client mocked
- **Integration** ([tests/integration/cdr/](tests/integration/cdr/)):
  - `orgEhrConnection.test.ts` — PUT/DELETE/test/sync, operator-only gate, asserts `bearerTokenPreview` returned on GET, never the full token
  - `clinicalReview.test.ts` — patient list + detail with PHI / non-PHI principals, asserts `preferredClinic` / `preferredProvider` resolved via JOIN
  - `harvest.test.ts` — end-to-end against mocked Suno HTTP, asserts (a) records ingested in correct order, (b) dedup (same payload twice = no new capture rows) for all four record kinds, (c) `last_sync_*` and `countsByKind` populated, (d) patient detail can resolve clinic/provider names after a full run
- **Web** ([apps/web/src/**tests**/clinicalReview/](apps/web/src/__tests__/clinicalReview/) + `admin/EhrConnectionPanel.test.tsx`):
  - List + search render, detail PHI gating behavior, resolved clinic/provider name rendering
  - EhrConnectionPanel: preview chip renders, write-only token input, sync button polls runs with per-kind progress

## Phase 8 — Documentation

- **Update** [docs/clinical-data-repository-architecture.md](docs/clinical-data-repository-architecture.md):
  - Add `cdr_clinic` and `cdr_ehr_user` to the schema reference + ER diagram.
  - Add an "Ingest pipeline" section covering `CdrHarvestService`, ingest order rationale, capture upsert SQL, fire-and-forget background run, partial-failure semantics, in-process limitation.
- **Update** [docs/suno-hub-cdr-patient-sync.md](docs/suno-hub-cdr-patient-sync.md):
  - Add clinic + EHR-user record kinds, projection field tables, hash recipes.
  - Confirm-with-Suno checklist items: exact endpoint names for clinics and users (`/v1/clinics/` and `/v1/users/` are the assumed names — Suno may use `/v1/providers/` instead), whether clinic/user list responses embed a `practice` block, pagination params (cursor vs page-number, default page size), exact `verifyCredentials` endpoint, base URL for partner v1.
  - Document the `SUNO_API_BASE_URL` env var.
- **New** [docs/cdr-ingest-and-clinical-review-operations.md](docs/cdr-ingest-and-clinical-review-operations.md) — operator runbook: set bearer token (incl. preview format), test, run sync (per-kind progress), read run results, rotate token, delete connection, "what to do if a run stuck in `running`".
- **Update** [docs/iam/api-task-role.policy.json](docs/iam/api-task-role.policy.json) — add `secretsmanager:*` for `quiver/<env>/org/*/ehr/*`.
- **Update** [README.md](README.md) — add "Clinical Data Review" link under the Clinical data section.

## Out of scope (explicit)

- Scheduled / nightly harvest (button-only here; schedule cadence config deferred).
- Background job runner (EventBridge / BullMQ / SQS) — runs are in-process Promises in this slice.
- Stale-run sweeper on API startup.
- Suno `/api/patients?query=…` overlay fetching (projections exist but harvest only consumes `/v1/`).
- Manual UI entry of `cdr_patient` rows (`mechanism = manual_ui`).
- CDR write surfaces (edit/deactivate patient) — review is read-only.
- S3 archival worker for `cdr_source_capture.raw_payload`.
- Cross-EHR patient deduplication / matching.
