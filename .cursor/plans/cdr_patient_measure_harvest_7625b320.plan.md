---
name: CDR patient measure harvest
overview: Activate `cdr_patient_measure` and `cdr_patient_device`, harvest devices from Suno `/v1/devices/` then NOAH sessions per patient for measures (+ device enrichment), decode to normalized JSON, link measures to devices and visits.
todos:
  - id: schema-activation
    content: Split cdr_patient_measure + cdr_patient_device out of deferred migration (1745645100010 + 1745645100011); add device_id FK + observed_at on device; move entities; register in data-source
    status: completed
  - id: api-contract-validation
    content: Confirm with Suno that /v1/devices/ and /v1/patients/{id}/noah-sessions/ contracts (pagination, filters, response size) are stable for production ingest (harvest client is wired)
    status: pending
  - id: types-vocabulary
    content: Add USLG (instrument usage logging) to MEASURE_TYPES in @quiver/types; confirm SPCH covers QuickSIN
    status: completed
  - id: noah-decode
    content: Add fast-xml-parser dep; implement sunoNoahXmlDecode + sunoNoahDataTypeMap; decode XML to JSON at ingest; buildSunoNoahActionSlimCapture() persists metadata + normalized JSON only (never privateBlob, never base64 XML)
    status: completed
  - id: measure-projections
    content: Implement sunoNoahHimsaProjections + sunoPatientMeasureProjections with Zod v1 schemas for AUDG, REMS, TYMP, SPCH (QuickSIN), USLG (instrument logging); sunoNoahActionHashRecipe hashes normalized JSON
    status: completed
  - id: device-projections
    content: Implement sunoDeviceProjections + sunoDeviceHashRecipe for GET /v1/devices/ (primary inventory); sunoNoahDeviceEnrichment for NOAH selection/fitting merge by serial+ear
    status: completed
  - id: visit-device-resolvers
    content: Add resolveVisitForMeasure + resolveDeviceForMeasure (serial match first, else ear + delivered_at/observed_at window)
    status: completed
  - id: suno-client-harvest
    content: Add listDevices + listNoahSessionsForPatient to SunoClient; harvest order device (practice-wide) then noah_clinical (per-patient batch); batch cursor default 10
    status: completed
  - id: api-ui
    content: Extend CdrPatientDetailResponse with measures + devices arrays; MeasuresCard + DevicesCard in Clinical Data Review
    status: completed
  - id: tests
    content: Unit tests for decode, measure/device projections, hash, visit resolver, harvest routing; integration test for PHI gating
    status: completed
  - id: docs
    content: Update cdr-deferred-clinical-entities.md, clinical-data-repository-architecture.md, suno-cdr-patient-sync.md
    status: completed
isProject: false
---

# CDR phase 2b — clinical harvest (`cdr_patient_device` + `cdr_patient_measure`)

## Goals

- Activate [`cdr_patient_measure`](apps/api/src/entities/deferred/CdrPatientMeasure.ts) and [`cdr_patient_device`](apps/api/src/entities/deferred/CdrPatientDevice.ts) in one slice (invoice/line_item stay deferred).
- Harvest **devices first** from Suno **`GET /v1/devices/`** (practice-wide paginated list — sample: 2,413 rows, small payloads), then **NOAH sessions** per patient for measures and device enrichment.
- **Decode at ingest to JSON** — never persist bloated XML, base64 blobs, or embedded patient PHI blobs in captures.
- Capture clinical measures from NOAH: audiograms, REM, tympanometry, QuickSIN, instrument usage logging.
- Link measures to devices (`device_id` FK) and visits (`visit_id` FK).
- Extend Clinical Data Review with measures + devices cards.

## Device sources (two-tier)

```mermaid
flowchart LR
  subgraph primary [Primary — Suno devices API]
    DevAPI["GET /v1/devices/"]
    DevRow["cdr_patient_device\n ehr_id = Suno device id"]
  end
  subgraph enrich [Enrichment — NOAH actions]
    NoahSel["129/130 selection"]
    NoahFit["131/132 fitting"]
  end
  DevAPI --> DevRow
  NoahSel -->|"merge by serial + ear"| DevRow
  NoahFit -->|"update model / observed_at"| DevRow
```

### Tier 1: `/v1/devices/` (authoritative inventory)

Sample: [`devices_list.json`](_sandbox/hub-api-responses/devices_list.json). Query params:

| Param | Use |
|-------|-----|
| `limit` / `offset` | Standard pagination (like patients) |
| `patient` | Optional filter when fetching per-patient in noah pass |
| `serial_number` | Dedup / lookup helper |
| `search` | Not used in v1 harvest |
| `ordering` | Default `-display_purchase_date,pk` — accept Suno default |

**SunoClient:** `listDevices({ pageSize?, patientEhrId? })` → `GET /v1/devices/`

**Projection → `cdr_patient_device`:**

| Quiver column | Suno field | Notes |
|---------------|------------|-------|
| `ehr_id` | `id` | String(Suno device id) — stable, unique per org |
| `patient_id` | `patient.id` | Resolve via `cdr_patient`; skip if patient missing |
| `serial_number` | `serial_number` | e.g. `"241757767"` |
| `model` | `description` or `display_name` | e.g. `"Starkey Genesis AI 24 MRIC R Demo(#472579)"` |
| `ear` | `ear` | Map `"L"` / `"R"` → `EAR_SIDES` (`left`/`right`) |
| `observed_at` | `delivered_at` ?? `purchase_date` | When device entered patient use |
| `deactivated_at` | `returned_at` or `is_active === false` | Returned/demo pulled |

**Capture payload (slim JSON):** device fields + `{ patient: { id } }` only — **strip** embedded full patient object (PHI). Store lifecycle fields in normalized JSON: `delivered_at`, `returned_at`, `status`, `type`, `is_in_use`, warranty dates, `notes`.

**Harvest kind:** `device` — practice-wide paginated iterator (same pattern as `patient` / `patient_policy`). Runs **before** `noah_clinical` in `HARVEST_ORDER`.

### Tier 2: NOAH selection/fitting (enrichment only)

NOAH device actions (129–132) **do not create standalone inventory rows** when a Suno device match exists. Instead:

1. Match existing `cdr_patient_device` by `(org_id, patient_id, ear, serial_number)` when NOAH decode yields serial
2. Else match by `(org_id, patient_id, ear, model)` fuzzy/normalized description
3. Else **create** device row from NOAH (serial + model from selection decode) — covers devices not yet in Suno `/v1/devices/`

NOAH still writes its own `cdr_source_capture` per action for provenance; fact row is merged into inventory.

Remove types 129–132 from standalone device creation when Suno API row already exists — prevents duplicate "Follow-up fitting (Right)" rows.

## Source data model (Suno → NOAH)

```mermaid
flowchart TD
  subgraph suno [Suno API]
    Sessions["GET /v1/patients/{id}/noah-sessions/"]
  end
  subgraph session [Each session result]
    SessionMeta["session_id, session_date, session_data"]
    Actions["noah_actions[]"]
  end
  subgraph action [Each noah_action]
    ActionMeta["id, action_id, action_date, data_type, action_description"]
    Detail["detail_data.action_data"]
    Decoded["decoded_detail_data (nullable — Suno-side HIMSA JSON when present)"]
    LegacyB64["detail_data.data.legacyData.base64EncodedData (HIMSA XML)"]
    PrivateBlob["privateBlob (base64 → ArrayOfAction XML wrapper)"]
  end
  Sessions --> SessionMeta
  Sessions --> Actions
  Actions --> ActionMeta
  Actions --> Detail
  Detail --> Decoded
  Detail --> LegacyB64
  Detail --> PrivateBlob
```

Sample stats (single patient, 15 sessions, 103 actions):

| Signal                                      | Count | Notes                                                                              |
| ------------------------------------------- | ----: | ---------------------------------------------------------------------------------- |
| Actions with `decoded_detail_data`          |    53 | Suno pre-parsed HIMSA JSON when available                                          |
| Actions with `privateBlob`                  |    81 | Base64 → UTF-8 XML (`ArrayOfAction` wrapper); inner `<Data>` often vendor-specific |
| Actions with `legacyData.base64EncodedData` |    54 | Direct HIMSA XML (preferred source)                                                |

**Extraction priority** (implement in `sunoNoahXmlDecode.ts`):

1. `legacyData.base64EncodedData` → HIMSA XML (Audiogram / REM / Admittance standards)
2. Suno `decoded_detail_data` when non-null (use as parsed input, skip XML step)
3. `privateBlob` → base64 decode → parse `ArrayOfAction` → inner `<Data>` base64/XML (vendor format; lower priority, used when HIMSA path missing)

`privateBlob` is **not encrypted** — base64-encoded XML in practice. Do not attempt crypto.

## Granularity and identity

| Field                        | Value                                                                                               |
| ---------------------------- | --------------------------------------------------------------------------------------------------- |
| Harvest kind                 | `patient_measure` (new 7th kind)                                                                    |
| `HARVEST_ORDER` placement    | After `visit` (needs patient + optional visit FK)                                                   |
| `ehr_record_kind` (capture)  | `patient_measure`                                                                                   |
| `ehr_record_id` (capture)    | String(Suno action numeric `id`, e.g. `"3058275"`)                                                  |
| `cdr_patient_measure.ehr_id` | Same action `id`                                                                                    |
| `observed_at`                | `action_date` (fallback `session_date`)                                                             |
| Capture payload              | Full `noah_action` object plus `{ _session: { session_id, session_date, patient_id } }` for lineage |

**Capture ingestible only, JSON-normalized payload:** Upsert `cdr_source_capture` for actions routed to a measure or device projection. Skip journal/questionnaire/personal-profile-only actions. Write fact rows when projection succeeds; metadata-only rows allowed when payload is thin (e.g. logging actions with description only).

### Capture payload shape (JSON only — no bloated XML)

Decode XML/base64 **at ingest**; persist **normalized JSON**, never raw XML strings or `privateBlob`:

```ts
// buildSunoNoahActionSlimCapture(action, sessionMeta, normalized?)
{
  id, action_id, action_date, action_description, data_type, data_type_display,
  _session: { session_id, session_date, patient_id },
  normalized,   // decoded HIMSA/vendor JSON after XML parse — the canonical capture body
  sourceUsed,   // 'decoded_detail_data' | 'legacy_b64' | 'private_blob' | 'metadata_only'
  // NEVER: privateBlob, legacyData.base64EncodedData, PrivateFittingData blobs
}
```

`cdr_patient_measure.data` / device columns hold the Quiver projection; `raw_payload.normalized` preserves re-projection input without vendor bloat. Hash recipe operates on `normalized` + stable ids.

Sample impact (one patient, 103 actions) with **expanded ingestible set** (17 measures + 75 devices ≈ 92 actions):

| Strategy | Capture rows | raw_payload total (est.) |
|----------|-------------:|-------------------------:|
| Full action JSON | 103 | **16.2 MB** |
| Ingestible only, full JSON | ~92 | ~15 MB |
| Ingestible only, **JSON-normalized slim** | ~92 | **~1–2 MB** |

The dominant win remains dropping `privateBlob` and storing parsed JSON (~10 KB REM) instead of 2.5 MB blobs. Fitting `PrivateFittingData` in decoded JSON is also discarded — extract `ProductName` / `Side` text only.

## Suno `data_type` → Quiver routing

Add [`sunoNoahDataTypeMap.ts`](apps/api/src/cdr/adapters/suno/sunoNoahDataTypeMap.ts) with `target: 'measure' | 'device' | 'skip'`:

### Measures (`cdr_patient_measure`)

| Suno `data_type` | Display (sample) | `type_code` | `class_code` | Notes |
| ---------------- | ------------------ | ----------- | ------------ | ----- |
| 1 | Audiograms | `AUDG` | `DIAG` / `VERI` if aided | HIMSA ToneThresholdAudiogram |
| 3, 4 | Real Ear Measurements (L/R) | `REMS` | `VERI` | Prefer `decoded_detail_data` |
| 16 | Admittance / impedance | `TYMP` | `DIAG` | TympanogramTest |
| 125 | Other measurements (QuickSIN) | `SPCH` | `DIAG` | Parse nested QuickSIN trace from vendor XML; SNR/score fields when present |
| 126 | Other measurements (L/R) | `SPCH` or skip | — | **Skip** "Personal profile data" (fitting software profile, not clinical) unless payload is speech-test shaped |
| 137 | Other fitting — instrument logging | `USLG` | `MNTR` | **New** `MEASURE_TYPES` entry; sample often metadata-only (see below) |

### Devices — routing summary

| Source | `data_type` / endpoint | Role |
|--------|------------------------|------|
| **`GET /v1/devices/`** | — | **Primary** inventory harvest (`device` kind) |
| NOAH | 129, 130 | Enrich/create by serial + ear |
| NOAH | 131, 132 | Enrich model / `observed_at` on matched device |
| NOAH | 133 | Accessory — enrich or create if no match |

### Skip (no capture row)

| Suno `data_type` | Reason |
| ---------------- | ------ |
| 256, 257, 259 | Journal / misc / questionnaire — defer to `PROM` slice |
| 126 (profile) | Fitting software personal profile, not clinical |

**Instrument logging caveat:** In the sample, all 7 `data_type=137` actions have **empty payloads** (no `privateBlob`, no `legacyData`, no `decoded_detail_data`) — only `action_description: "Instrument logging data"`. Still capture as `USLG` measure with metadata + session lineage; flag `data.payloadStatus: 'metadata_only'` so we can enrich when richer examples appear or Suno exposes more fields.

**QuickSIN decode path:** `detail_data` carries ~3 KB vendor XML wrapping a base64 `QuickSIN_Trace` — parse at ingest to JSON (`lists`, `snrLoss`, `material`, `earSide`, device identifier). Do not store the wrapper XML in capture.

Ear side: derive from `data_type`, `data_type_display`, or parsed JSON using [`EAR_SIDES`](packages/types/src/earSides.ts) keys in measure/device context.

## Normalized JSON schemas (`data_schema_version = 1`)

Define Zod schemas next to projections in [`sunoPatientMeasureProjections.ts`](apps/api/src/cdr/adapters/suno/sunoPatientMeasureProjections.ts) (and export types from `@quiver/types` if needed for API DTOs):

### `AUDG` v1 (from `HIMSAAudiometricStandard` / ToneThresholdAudiogram)

Aligned with [Audiogram 502 spec](https://himsafiles.com/DataStandards/DataStandards/Aud/502htmldocs/Audiogram-1-502.html):

```ts
{
  noahStandardVersion: string          // e.g. "500" | "502"
  audiometer?: { makeModel?, serialNumber?, lastCalibration? }
  ears: Array<{
    earSide: 'left' | 'right' | 'unknown'
    hearingInstrumentCondition?: string  // UnAided, Aided, etc.
    conditions: { stimulusSignalType?, maskingSignalType?, transducer?, ... }
    tonePoints: Array<{
      frequencyHz: number
      levelDb: number
      status: string                   // Normal, NoResponse, ...
      masked: boolean
    }>
  }>
}
```

### `REMS` v1 (from `HIMSARemStandard` / RealEarData)

Aligned with [`RealEarMeasurement-3-4-502.xsd`](_sandbox/noah-specs/RealEarMeasurement-3-4-502.xsd):

```ts
{
  noahStandardVersion: string
  earSide: 'left' | 'right' | 'unknown'
  targets?: Array<{ frequencyHz, levelDb, ... }>
  curves: Array<{
    kind: 'aided' | 'unaided' | 'occluded' | 'insertion' | 'other'
    points: Array<{ frequencyHz, levelDb }>
  }>
}
```

### `TYMP` v1 (from `AcousticImpedanceCompleteMeasurement` / TympanogramTest)

Aligned with [Admittance 501 spec](https://himsafiles.com/DataStandards/DataStandards/IMP/Admittance501html/Admittance-15-16-501rev4.html):

```ts
{
  noahStandardVersion: string
  earSide: 'left' | 'right' | 'unknown'
  tympanogram: {
    peakPressureDaPa?, staticCompliance?, earCanalVolume?, gradient?, ...
  }
  reflexes?: Array<{ frequencyHz, levelDb, present: boolean }>
}
```

### `SPCH` v1 — QuickSIN (from vendor `QuickSIN_Trace` / speech exam XML)

```ts
{
  examType: 'quick_sin' | 'speech_audiometry' | 'unknown'
  earSide: 'left' | 'right' | 'unknown'
  lists?: Array<{ listNumber: number, snrLossDb?: number, ... }>
  material?: string
  device?: { make?, model?, serialNumber? }
  payloadStatus?: 'complete' | 'partial' | 'metadata_only'
}
```

### `USLG` v1 — instrument usage logging (`data_type` 137)

```ts
{
  description: string              // e.g. "Instrument logging data"
  payloadStatus: 'complete' | 'metadata_only'
  usage?: {
    hoursOn?, hoursInUse?, percentUsed?, environmentMinutes?, ...  // when decode yields them
  }
  device?: { productName?, serialNumber?, side? }
}
```

Add `USLG` to [`MEASURE_TYPES`](packages/types/src/measureTypes.ts): "Instrument usage logging — HA datalogging / wear time when available."

### Device projection — durable inventory

**Primary key for upsert:** `(org_id, ehr_system, ehr_id)` where `ehr_id` = Suno device `id` from `/v1/devices/`.

**Secondary merge key (NOAH enrichment):** `(org_id, patient_id, ear, serial_number)` when serial present.

| Column | Primary source | NOAH enrichment |
|--------|----------------|-----------------|
| `model` | `description` / `display_name` | `InstrumentTypeName` / `ProductName` if newer |
| `serial_number` | `serial_number` | `SerialNumber` from selection decode |
| `ear` | `ear` (`L`/`R`) | data_type / Side |
| `observed_at` | `delivered_at` ?? `purchase_date` | Latest selection/fitting `action_date` |
| `ehr_id` | Suno device `id` | Only on NOAH-only create (no Suno row) — use synthetic `{ear}:{serial}` |

Each source writes its own **`cdr_source_capture`** (`ehr_record_kind`: `patient_device` or NOAH action capture) for provenance.

## Measure ↔ device association

Add nullable `device_id` FK on `cdr_patient_measure` → `cdr_patient_device(id) ON DELETE SET NULL`.

Helper [`resolveDeviceForMeasure.ts`](apps/api/src/services/cdr/resolveDeviceForMeasure.ts) — runs during `noah_clinical` **after** `device` kind has populated inventory for the org:

```mermaid
flowchart TD
  Start([measure + patient]) --> Serial{serial in measure data?}
  Serial -->|yes| SerialMatch["Match device by patient + serial_number"]
  Serial -->|no| Aided{aided REM / USLG / aided AUDG?}
  Aided -->|no| Null["device_id = NULL"]
  Aided -->|yes| EarTime["Match patient + ear where delivered_at/observed_at <= measure.observed_at"]
  SerialMatch --> Link["device_id = match"]
  EarTime --> Pick["Most recent by observed_at"]
  Pick --> Link
```

- Prefer **serial match** when audiometer/HA serial appears in measure normalized JSON.
- Else **ear + time** for REMS, USLG, aided AUDG.
- Inventory from `/v1/devices/` gives accurate `delivered_at` for time-window matching.

## Visit association

Pure helper [`resolveVisitForMeasure.ts`](apps/api/src/services/cdr/resolveVisitForMeasure.ts):

```mermaid
flowchart TD
  Start([observed_at + patient visits]) --> InProgress{started_at and ended_at both set?}
  InProgress -->|yes| Window["Match visit where started_at <= observed_at <= ended_at"]
  InProgress -->|no| SameDay["Match visit where scheduled_at same local calendar day"]
  Window --> Single{exactly one match?}
  SameDay --> Single
  Single -->|yes| Link["visit_id = match"]
  Single -->|no / zero| Null["visit_id = NULL"]
```

- Load candidate visits for the patient within ±1 day of `observed_at` (indexed read on `cdr_visit`).
- Prefer in-progress window match; tie-break by smallest `|scheduled_at - observed_at|`.
- Never fail harvest on ambiguous visit — leave `visit_id` null.

Bump `data_schema_version` per type when JSON contract changes (parallel to `hash_version` on captures).

## Schema activation

Mirror the visit slice pattern from [`cdr_visit_harvest_phase2_625709e5.plan.md`](.cursor/plans/cdr_visit_harvest_phase2_625709e5.plan.md):

1. **Edit** [`1745645100004-CdrClinicalEntitiesPhase2.ts`](apps/api/src/migrations/deferred/1745645100004-CdrClinicalEntitiesPhase2.ts): remove `CREATE TABLE cdr_patient_measure` **and** `cdr_patient_device` blocks.
2. **Create** `1745645100010-CdrPatientDevice.ts` (with new `observed_at` column) and `1745645100011-CdrPatientMeasure.ts` (with new nullable `device_id` FK → device).
3. **Move** entities → `apps/api/src/entities/`; register in data-source + entities/index.
4. Device migration ships **before** measure migration (measure FK depends on device table).

**New columns (this slice):**

| Table | Column | Type | Notes |
|-------|--------|------|-------|
| `cdr_patient_device` | `observed_at` | `datetime(3) NULL` | Latest event date for this inventory row |
| `cdr_patient_measure` | `device_id` | `bigint NULL` FK → `cdr_patient_device` | SET NULL on device delete |

Replace device unique constraint — keep `UQ (org_id, ehr_system, ehr_id)` with Suno device id as `ehr_id`. App-level secondary lookup on `(org_id, patient_id, ear, serial_number)` for NOAH merge only.

Audit actions already reserved for both entities in [`cdrAuditActions.ts`](apps/api/src/audit/cdrAuditActions.ts).

## Harvest pipeline

### SunoClient

```ts
listDevices({ pageSize?, patientEhrId? }): AsyncIterable<SunoDevicePayload>
// GET /v1/devices/?limit=&offset= [&patient=]

listNoahSessionsForPatient(patientEhrId: string, { pageSize? }): AsyncIterable<NoahSessionPayload>
// GET /v1/patients/{patientEhrId}/noah-sessions/
```

### Harvest order

```
clinic → ehr_user → appointment_type → patient → patient_policy → visit → device → noah_clinical
```

| Kind | Scope | Source | Notes |
|------|-------|--------|-------|
| **`device`** | Practice-wide paginated | `GET /v1/devices/` | ~2.4k rows/practice; small payloads; standard `harvestKind` loop |
| **`noah_clinical`** | Per-patient batch (10/run) | `GET .../noah-sessions/` | Measures + NOAH device enrichment; two passes per patient |

### `device` kind (new)

Standard `harvestKind` pattern (like `patient`):

1. `client.listDevices()` — paginate full practice inventory
2. `hashSunoDeviceV1Payload` — allowlist device fields + `patient.id` only
3. `projectCdrPatientDeviceFromSunoV1` → upsert by `(org_id, ehr_system, ehr_id)`
4. Skip when patient not in `cdr_patient` (or inline upsert patient from embedded stub if practice matches — prefer skip)

### `noah_clinical` kind (measures + enrichment)

Per-patient batch; **requires `device` kind to have run first** (or prior run) so inventory exists for linking.

Within each patient's NOAH fetch, two passes:

```mermaid
flowchart TD
  Fetch["Fetch noah-sessions for patient"] --> Sort["Sort actions by action_date"]
  Sort --> Pass1["Pass 1: NOAH device actions → enrich cdr_patient_device by serial+ear"]
  Pass1 --> Pass2["Pass 2: measure actions → cdr_patient_measure + resolve device_id + visit_id"]
```

Optional optimization: `GET /v1/devices/?patient={id}` during noah pass to refresh that patient's inventory — defer to v1.1; practice-wide `device` kind is sufficient for v1.

### Cursor (`harvest_state.patientMeasures`)

Extend [`packages/types/src/cdr/harvestState.ts`](packages/types/src/cdr/harvestState.ts):

```ts
patientMeasures?: {
  /** Next CdrPatient.id to start from (round-robin). NULL = start at beginning. */
  nextPatientId: number | null
  /** ISO timestamp when a full org pass completed. */
  fullPassCompletedAt: string | null
  /** Per-patient watermark: max session_date seen (for skip-if-unchanged optimization). */
  lastSessionDateByPatientEhrId?: Record<string, string>
}
```

Per run: process up to **`PATIENT_MEASURE_BATCH_SIZE`** patients (default **10**, env `SUNO_NOAH_PATIENT_BATCH_SIZE`) starting at `nextPatientId`, wrapping after last patient. Default 10 not 50 — sample shows ~16 MB API response per patient; batch of 50 ≈ 800 MB per sync click.

**Per-patient processing budget:** after fetching sessions, filter actions to projectable `data_type` **before** building slim captures (avoid serializing 94 skip-only actions). Drop the in-memory response before moving to the next patient.

**Watermark (steady state):** if a patient's max `session_date` equals `lastSessionDateByPatientEhrId[patientEhrId]`, skip re-fetch (optional v1.1 — implement if Suno response lacks cheap change signal). Always re-fetch on first pass or when watermark missing.

When the batch wraps past the final patient, set `fullPassCompletedAt`. Dedup absorbs overlap on re-pull.

Add `mergePatientMeasuresState()` in [`harvestState.ts`](apps/api/src/services/cdr/harvestState.ts).

Record per-run stats in `errors_summary.patient_measure_patients[]`: `{ patientEhrId, responseBytes, sessions, actionsSeen, actionsProjectable, measuresWritten, skipped, decodeFailures, status }`.

### Adapter modules (new)

| File                               | Purpose                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------ |
| `sunoNoahActionSlimCapture.ts`     | Strip blobs; attach `normalized` JSON + `sourceUsed`                         |
| `sunoNoahActionHashRecipe.ts`      | Hash `normalized` + stable ids (never privateBlob/XML)                       |
| `sunoNoahXmlDecode.ts`             | XML/base64 → JSON at ingest (`fast-xml-parser`)                              |
| `sunoNoahDataTypeMap.ts`           | Suno `data_type` → measure / device / skip                                   |
| `sunoNoahHimsaProjections.ts`      | HIMSA JSON → normalized measure `data` per type_code                         |
| `sunoPatientMeasureProjections.ts` | Orchestrate decode + map → `CdrPatientMeasure` partial                       |
| `sunoDeviceProjections.ts`         | `/v1/devices/` → `CdrPatientDevice`                                          |
| `sunoDeviceHashRecipe.ts`          | Hash slim device JSON (strip embedded patient PHI)                             |
| `sunoNoahDeviceEnrichment.ts`      | NOAH 129–132 → merge into existing device rows                                 |

**Hash recipe:** operates on `normalized` JSON body. Bump hash versions independently for measure vs device captures.

Re-export from [`cdr/adapters/suno/index.ts`](apps/api/src/cdr/adapters/suno/index.ts).

Wire into [`CdrHarvestService.ts`](apps/api/src/services/cdr/CdrHarvestService.ts) via `harvestNoahClinicalKind`.

Updated harvest order (if using single kind):

```
clinic → ehr_user → appointment_type → patient → patient_policy → visit → device → noah_clinical
```

(`noah_clinical` writes measures + NOAH device enrichments; run summary reports device + measure counts separately.)

## API and UI

### Types ([`packages/types/src/api/cdrPatients.ts`](packages/types/src/api/cdrPatients.ts))

Add `CdrPatientMeasureItem`:

```ts
{
  slug: string
  classCode: string
  typeCode: string
  observedAt: string | null
  visitSlug: string | null
  deviceSlug: string | null   // resolved device inventory row
  dataSchemaVersion: number
  /** Structured measure payload — PHI */
  data?: Record<string, unknown>
  latestCapture: CdrSourceCaptureSummary | null
}
```

Extend `CdrPatientDetailResponse` with `measures: CdrPatientMeasureItem[]` and `devices: CdrPatientDeviceItem[]` (recent N each). Gate `data` / device details + capture `rawPayload` on `principal.canAccessPhi`.

```ts
// CdrPatientDeviceItem (new)
{
  slug: string
  model: string | null
  serialNumber: string | null
  ear: number | null          // EAR_SIDES code
  observedAt: string | null   // from action_date via capture lineage
  latestCapture: CdrSourceCaptureSummary | null
}
```

### Web

Add `MeasuresCard.tsx` and `DevicesCard.tsx` in Clinical Data Review patient detail:

- **Measures:** type, class, observed date, visit link, QuickSIN SNR summary, usage logging status (`metadata_only` badge when applicable)
- **Devices:** model, serial, ear, date — fitting/selection description visible even without serial
- PHI denial state when `rawPayloadAccess === 'denied'`

## Tests (synthetic fixtures only — no `_sandbox/` imports)

Per [`no-sandbox-in-tests` rule](.cursor/rules/no-sandbox-in-tests.mdc):

- Inline minimal NOAH action fixtures in `sunoNoahXmlDecode.test.ts` (base64 HIMSA audiogram snippet derived from spec structure, fake IDs).
- Projection tests: AUDG two-ear PTA, REMS curves, TYMP, **QuickSIN SNR parse**, **USLG metadata-only logging**.
- Device projection: selection with serial, fitting with description-only fallback.
- Hash recipe: stable across equivalent JSON (ignores blob fields).
- Harvest: routes measure vs device vs skip; JSON-only capture; no double API fetch per patient.
- Integration: patient detail returns measures + devices with PHI gating.

## Docs

Update [`docs/cdr-deferred-clinical-entities.md`](docs/cdr-deferred-clinical-entities.md) (move measure + device to "Activated"), [`docs/clinical-data-repository-architecture.md`](docs/clinical-data-repository-architecture.md), [`docs/suno-cdr-patient-sync.md`](docs/suno-cdr-patient-sync.md).

## Out of scope (follow-up slices)

- Full fitting programming data (`PrivateFittingData` blobs, manufacturer-specific tuning)
- PROM/questionnaire (259), journal entries (256)
- Full audiogram/REM chart rendering
- Incremental NOAH sync beyond patient batch round-robin + session_date watermark
- Remaining deferred tables: invoice, line_item
- Rich usage analytics UI (wear-time charts) — store data first, visualize later

## Performance (from sample data)

Observed in [`noah_sessions_for_patient.json`](_sandbox/hub-api-responses/noah_sessions_for_patient.json) — one patient, 15 sessions, 103 actions:

| Metric | Value | Implication |
|--------|------:|-------------|
| Full API response | **~16 MB** | Single patient fetch is heavy; must not hold many in memory |
| Actions > 1 MB | 6 (all REM) | `privateBlob` dominates; never persist it |
| Actions > 100 KB | 10 (94% of bytes) | Tail latency driver |
| Projectable actions (original v1) | 9 (8.7%) | AUDG/REMS/TYMP only |
| **Ingestible actions (expanded v1)** | **~92 (89%)** | +QuickSIN, logging, HA selection/fitting |
| JSON-normalized slim capture | **~1–2 MB/patient** | vs 16 MB full response |
| Org extrapolation (840 pts, slim) | **~1–2 GB** | vs 13.6 GB full capture |

### Mitigations (required in v1)

1. **JSON-normalized capture** — decode XML/base64 at ingest; store parsed JSON in `raw_payload.normalized`; never persist `privateBlob`, `base64EncodedData`, or `PrivateFittingData` blobs.
2. **Capture ingestible types only** — skip journal/questionnaire/profile actions (~11/patient in sample).
3. **Small batch size** — default `PATIENT_MEASURE_BATCH_SIZE=10` (~160 MB API per sync click; slim DB writes ~10–20 MB).
4. **Filter before serialize** — route by `data_type` before decode/hash/capture.
5. **Prefer Suno `decoded_detail_data`** — use when present; parse vendor XML only when needed (QuickSIN, compressed fitting without decode).
6. **Extract text from fitting decode** — pull `ProductName`/`Side` only; discard binary `PrivateFittingData`.
7. **Decode timeout guard** — cap XML parse at 5s/action; count `decodeFailures` in run summary.
8. **Single API pass per patient** — one `noah_clinical` harvest kind (or cached sessions if split kind counts).
9. **Metadata-only rows OK** — instrument logging may have no payload in API; still capture with `payloadStatus: 'metadata_only'`.

### What we explicitly do NOT do in v1

- Store raw XML, base64 blobs, or `privateBlob` in `cdr_source_capture` (convert to JSON at ingest).
- Store `PrivateFittingData` binary from fitting decode (extract product name / side text only).
- Re-fetch NOAH sessions twice per patient in one harvest run.
- Default batch of 50 patients (~800 MB API per click at sample rates).

## Risk notes

- **API volume:** one NOAH sessions call per patient per batch — rate-limit via existing `pageDelayMs`; default batch 10.
- **Payload size:** mitigated by slim capture; monitor `responseBytes` and `decodeFailures` in run summary.
- **Suno `decoded_detail_data`:** treat as primary decode path; fallback to small `legacyData.base64EncodedData`; parse `privateBlob` in-process only when both missing (rare for projectable types in sample).
- **Endpoint shape drift:** confirm pagination params and response size during contract validation task.
- **MySQL JSON column:** `raw_payload` stays under ~50 KB per capture with slim strategy; alert if any capture exceeds 256 KB post-ingest.
