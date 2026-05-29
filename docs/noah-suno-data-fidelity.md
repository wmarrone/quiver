# NOAH ES → Suno API → Quiver CDR: data fidelity review

This document compares three layers for a single patient using local sandbox captures (not committed to git):

| Layer                      | File                                                                                   | Role                                                                  |
| -------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| NOAH Knowledge Base export | `_sandbox/hub-api-responses/noah-export-kb.xml`                                        | Ground truth from NOAH ES (legacy XML export)                         |
| Suno Partner API           | `_sandbox/hub-api-responses/noah_sessions_for_patient.json`                            | `GET /v1/patients/{id}/noah-sessions/` (+ nested actions)             |
| Quiver processing          | `apps/api/src/cdr/adapters/suno/*`, `apps/api/src/services/cdr/noahClinicalHarvest.ts` | Decode, route, project → `cdr_patient_measure` / `cdr_patient_device` |

**Counts for this patient (2026-05-28 analysis):**

| Source                           | Sessions / blocks                 | Actions                   |
| -------------------------------- | --------------------------------- | ------------------------- |
| NOAH XML export                  | 55 `pt:Patient` blocks (18 empty) | **663**                   |
| Suno API                         | **15** sessions                   | **103** actions           |
| XML in Suno API date window only | —                                 | **334** (still 3.2× Suno) |

Suno API coverage: `2024-12-20` → `2025-12-22`. NOAH export: `2024-10-15` → `2026-02-04`.

```mermaid
flowchart LR
  subgraph noah [NOAH ES export]
    P[pt:Patient demographics]
    A[pt:Action metadata]
    PD[pt:PublicData HIMSA XML inline]
  end
  subgraph suno [Suno API]
    S[session + session_data]
    AD[action_data stub]
    DD[detail_data payloads]
    DEC[decoded_detail_data optional]
  end
  subgraph quiver [Quiver CDR]
    DECODE[decodeSunoNoahAction]
    ROUTE[routeSunoNoahDataType]
    PROJ[measure/device projections]
    CAP[slim capture + hash]
  end
  noah --> suno
  suno --> DECODE
  DECODE --> ROUTE
  ROUTE --> PROJ
  PROJ --> CAP
```

---

## 1. NOAH export (`noah-export-kb.xml`): what exists

### 1.1 Patient-level fields (`pt:Patient`)

Demographics and chart metadata present in the export (not returned on the noah-sessions endpoint):

| Field                                                                           | Notes                               |
| ------------------------------------------------------------------------------- | ----------------------------------- |
| `NOAHPatientId`, `NOAHPatientGUID`, `NOAHPatientNumber`                         | Legacy numeric id + ES GUID         |
| `FirstName`, `LastName`, `MiddleName`, `Title`, `Salutation`                    | PHI                                 |
| `Gender`, `DateofBirth`                                                         |                                     |
| `ActivePatient`                                                                 |                                     |
| `CreatedBy`, `UserId`, `CreateDate`                                             |                                     |
| Address / phone / email / insurance / physician / referral / `Other1`, `Other2` | Often empty but present as elements |

Suno sessions only carry `patient_id` (GUID) and `session_data.legacyPatientId` — not the full demographic block.

### 1.2 Action envelope (`pt:Action`)

Every clinical action in the export uses the same envelope:

| Field                            | Purpose                                                                                       |
| -------------------------------- | --------------------------------------------------------------------------------------------- |
| `TypeOfData`                     | Human-readable category (see §1.3)                                                            |
| `Description`                    | Free-text label (e.g. "Pure tone audiometry, Speech audiometry", "Follow-up fitting (Right)") |
| `ActionDate`, `LastModifiedDate` | Timestamps (local, no `Z` suffix in export)                                                   |
| `PublicData`                     | **Inline HIMSA / vendor XML** — cleartext, not base64                                         |

**Important:** This export contains **no `PrivateData` elements** (0 occurrences). Legacy “private” audiometry/fitting content that exists in the live ES stack is either promoted into `PublicData` in the KB export, stored only in Suno’s `privateBlob`, or omitted from export entirely.

### 1.3 `TypeOfData` distribution (663 actions)

| `TypeOfData`                 | Count | Typical `PublicData` root                                 |
| ---------------------------- | ----- | --------------------------------------------------------- |
| Hearing Instrument Fitting   | 261   | `HearingInstrumentFitting` (+ often `PrivateFittingData`) |
| Hearing Instrument Selection | 249   | `HearingInstrumentSelection`                              |
| Impedance measurements       | 62    | `AcousticImpedanceCompleteMeasurement`                    |
| Audiogram                    | 42    | `HIMSAAudiometricStandard`                                |
| Real Ear Messurement         | 45    | `HIMSARemStandard`                                        |
| Journal Entry                | 2     | `HIMSAJournalStandard`                                    |
| Questionaire Information     | 1     | (questionnaire payload)                                   |
| Remote Control Selection     | 1     | `RemoteControlSelection`                                  |

### 1.4 `PublicData` clinical payloads (HIMSA & related)

#### `HIMSAAudiometricStandard` (Audiogram)

Common structures in export:

- **`ToneThresholdAudiogram[]`** — pure-tone thresholds per ear/conduction
  - `AudMeasurementConditions` — signal type, transducer, output (insert/bone), weighting, aided/unaided, etc.
  - `TonePoints[]` — `StimulusFrequency`, `StimulusLevel`, `TonePointStatus`, optional `MaskingFrequency`, **`MaskingLevel`**
- **`SpeechDiscriminationAudiogram[]`** — word recognition (`StimulusLevel`, `ScorePercent`, `SpeechPointStatus`)
- **`SpeechReceptionThresholdAudiogram[]`** — SRT points
- **`UncomfortableLevel[]`** — UCL audiograms (full `AudMeasurementConditions` + `TonePoints`)
- **`FrequenciesUsedForToneAverage`** — left/right PTA frequency lists
- **`ToneNotes`** — audiometer make/model/serial, last calibration (when present)

Bone-conduction points in export include masking levels at 500 Hz / 4000 Hz, etc.

#### `HIMSARemStandard` (Real-ear)

- `RealEarData` with aided/unaided/occluded/insertion response curves (`Point` / `Target` arrays)
- Manufacturer/fitting metadata (`MeasurementConditions`, `FittingRule`, battery, vent, etc.)
- ~75 distinct leaf paths observed in export

#### `AcousticImpedanceCompleteMeasurement` (Tympanometry)

- `TympanogramTest` — compliance, pressure, peak, ear side, etc.
- `Reflex[]` — reflex threshold / presence by frequency

#### `HearingInstrumentSelection` / `HearingInstrumentFitting`

- Selection: instrument type, serial, battery, vent, ear side, category codes
- Fitting: `PrivateFittingData`, gains/targets, `@ValidatedByNOAH`, `@ConvertedFromDataStandard`, large structured tuning trees (thousands of `Target` / `Point` nodes in export)

#### Other roots

- `HIMSAJournalStandard` — journal entries (2 actions in export)
- `RemoteControlSelection` — remote control pairing (1 action)

---

## 2. Suno API (`noah_sessions_for_patient.json`): what exists vs export

### 2.1 Session object

| Field                                             | In export?       | Notes                                                                           |
| ------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------- |
| `id`, `patient_id`, `session_id`, `session_date`  | Partial          | Export has no explicit “session” entity; actions are flat under patient         |
| `session_data.created/updated`                    | No               |                                                                                 |
| `session_data.legacySessionId`, `legacyPatientId` | Implicit         | Maps to NOAH legacy ids (this patient: 15 sessions, legacy session ids 182–872) |
| `error_message`                                   | No               | Empty for all sessions in sample                                                |
| `noah_actions[]`                                  | Yes (as actions) | **Far fewer** than export                                                       |

### 2.2 Action object (top level)

| Field                               | Available | Notes                                                                  |
| ----------------------------------- | --------- | ---------------------------------------------------------------------- |
| `id`                                | Yes       | Suno action row id                                                     |
| `action_id`                         | Yes       | NOAH ES action GUID                                                    |
| `action_date`, `action_description` | Yes       | Aligns with `pt:ActionDate` / `pt:Description` when same action exists |
| `data_type`                         | Yes       | Numeric NOAH type code (see §2.4)                                      |
| `data_type_display`                 | Yes       | Human-readable                                                         |
| `module_id`                         | Yes       | Not in KB export envelope                                              |
| `error_message`                     | Yes       | Empty in sample                                                        |
| `action_data`                       | Yes       | **Summary stub** — see §2.3                                            |
| `detail_data`                       | Yes       | **Full payload** — see §2.3                                            |
| `decoded_detail_data`               | Sometimes | Suno-pre-parsed JSON; **53/103** actions in sample                     |

### 2.3 Encoded payloads (`detail_data` / `action_data`)

**These are encoding/compression wrappers, not encryption.**

| Mechanism                   | Field(s)                                        | `dataFmt` / `privateBlobFormat`                       | Content                                                                                                                                                    |
| --------------------------- | ----------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HIMSA public XML            | `detail_data.data.legacyData.base64EncodedData` | `dataFmt: 500`                                        | Base64 → UTF-8 XML (`HIMSAAudiometricStandard`, `HIMSARemStandard`, `AcousticImpedanceCompleteMeasurement`, etc.) — **same schema as export `PublicData`** |
| Legacy private / vendor     | `detail_data.privateBlob`                       | `dataFmt: 100`, `privateBlobFormat: 300` (61 actions) | Base64 → **XCEED bzip2** wrapper: XML header `<compression compression_version='300' …/>` then binary BZh payload                                          |
| Uncompressed vendor wrapper | `detail_data.privateBlob`                       | `privateBlobFormat: 3`                                | Base64 → `ArrayOfAction` XML; inner `Data` is **another** base64 layer → `PuretoneAudiometry` / `PrivateDataAudiogram_Rev5` / etc.                         |
| Other formats               | `privateBlobFormat` 0, 2, 8                     | Mixed                                                 | Often paired with `decoded_detail_data` when Suno successfully expanded them                                                                               |
| Placeholder                 | `data.publicDataContent`                        | `dataFmt: 502` in `action_data`                       | Literal `"LegacyActionContent"` with **`base64EncodedData: null`** — must read `detail_data`, not `action_data`                                            |

**Sample counts (103 actions):**

- `decoded_detail_data` present: **53**
- `detail_data.data.legacyData.base64EncodedData` present: **54**
- `detail_data.privateBlob` present: **81**
- `action_data` has null b64 but `detail_data` has b64: **54** (always use `detail_data` for harvest)
- **No payload at all** (no decoded, no b64, no blob): **11** — all `data_type` **137** (Instrument logging / USLG): metadata only from Suno

**Suno decode gap (same patient):**

- `privateBlobFormat: 300` + **no** `decoded_detail_data`: **39** actions (mostly fitting/selection types 129–132)
- Device-related actions without `decoded_detail_data`: **31** — still have `privateBlob`, but Quiver’s base64→XML path **does not decompress XCEED** (see §4.2)

### 2.4 Numeric `data_type` ↔ export `TypeOfData` (this patient)

| `data_type`   | Count | Maps to export                         | `decoded_detail_data` roots (when present)                               |
| ------------- | ----- | -------------------------------------- | ------------------------------------------------------------------------ |
| 1             | 2     | Audiogram                              | `HIMSAAudiometricStandard`                                               |
| 3, 4          | 6     | Real Ear Measurement                   | `HIMSARemStandard`                                                       |
| 16            | 1     | Impedance                              | `AcousticImpedanceCompleteMeasurement`                                   |
| 125, 126      | 9     | Speech / QuickSIN / personal profile   | `OtherMeasurementData` / exam XML (126 includes "Personal profile data") |
| 129–133       | 75    | Selection / fitting / follow-up        | `HearingInstrumentSelection`, `HearingInstrumentFitting` (when decoded)  |
| 137           | 7     | (usage logging — not in export sample) | **None** — no blob in API                                                |
| 256, 257, 259 | 3     | System / non-clinical                  | Not decoded                                                              |

Export types **not observed** in Suno response for this patient: **Journal Entry**, **Questionaire Information**, **Remote Control Selection** (3 actions in export).

### 2.5 Audiogram: export vs Suno decoded (HIMSA)

For actions where both exist, **`legacyData` base64 decodes to the same HIMSA schema as `pt:PublicData`**. Example PTA session (`legacySessionId` 872): 2× `ToneThresholdAudiogram` (10 points per ear) + `ToneNotes` (audiometer serial/calibration) — matches export structure.

**Present in export `PublicData` but absent from Suno `decoded_detail_data` for audiograms in this sample:**

- `SpeechDiscriminationAudiogram`, `SpeechReceptionThresholdAudiogram`
- `UncomfortableLevel`
- `FrequenciesUsedForToneAverage`
- Extra condition fields (e.g. `MaskingPresentationType`)

Suno may still carry speech/UCL in the **same** base64 HIMSA blob in `detail_data` for combined descriptions (e.g. "Pure tone audiometry, Speech audiometry"); if Suno’s decoder drops subtrees, they won’t appear in `decoded_detail_data`.

**`privateBlob` for audiograms (format 3):** Vendor `ArrayOfAction` / `PuretoneAudiometry` trace data — AC/BC, `HACondition`, per-point `MaskingDBLevel`, etc. Suno exposes this in `detail_data.privateBlob`; Quiver can decode it when enrichment heuristics trigger (`enrichAudgFromPrivateBlob`).

### 2.6 Volume gap: Suno vs NOAH export

Even restricting export actions to Suno’s date window (**334** actions), Suno returns only **103**. Roughly **231 actions** in the window exist in NOAH export but not in the API response — overwhelmingly **fitting (155)** and **selection (143)** in the window counts (actions can belong to multiple categories in overlapping sessions).

Likely causes (not mutually exclusive):

1. **API retention / pagination** — only 15 sessions synced to Suno for this list patient id
2. **Session model mismatch** — export flattens 55 patient blocks; Suno groups into 15 sessions
3. **Actions never synced** from NOAH ES to Suno’s store (especially pre-2024-12 or post-2025-12)
4. **Compressed private blobs** — Suno stores blob but does not always populate `decoded_detail_data` (39× format 300)

---

## 3. Quiver CDR processing: what we keep vs drop

Entry points:

- `collectNoahSessionsForPatient` → `flattenNoahActions`
- `decodeSunoNoahAction` (`sunoNoahXmlDecode.ts`)
- `routeSunoNoahDataType` (`sunoNoahDataTypeMap.ts`)
- `buildMeasureCaptureFromNoahAction` / `buildNoahDeviceEnrichmentFromAction`
- `buildSunoNoahActionSlimCapture` + `hashSunoNoahActionV1Capture`

### 3.1 Decode (`decodeSunoNoahAction` + `sunoNoahBlobDecode.ts`)

All available sources are parsed and **deep-merged** (`mergeNoahNormalized`): richer subtrees win; missing keys are backfilled across sources. `sourceUsed` may be composite (e.g. `decoded_detail_data+legacy_b64`).

1. `decoded_detail_data`
2. `detail_data.data.legacyData.base64EncodedData` → HIMSA XML
3. `detail_data.privateBlob` → plain XML, `ArrayOfAction` wrapper, or **XCEED bzip2** (`privateBlobFormat: 300`) via `decompressXceedWrappedBlob`

**Still not used:** `action_data` stub (`publicDataContent: "LegacyActionContent"` only).

### 3.2 Routing (what we ingest at all)

| Route                 | `data_type`                                          | Result                                                                             |
| --------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **Measure**           | 1 AUDG, 3/4 REMS, 16 TYMP, 125/126 SPCH, 137 USLG    | `cdr_patient_measure`                                                              |
| **Measure (fitting)** | 129–133                                              | `cdr_patient_measure` **`FITG`** (full decoded tree, `ehr_id` = `{actionId}:fitg`) |
| **Device**            | 129–133                                              | `cdr_patient_device` enrichment (serial/model/ear)                                 |
| **Skip**              | 256, 257, 259; 126 “Personal profile”; unknown types | Ignored                                                                            |

**This patient:** 103 actions → **25** measure routes + **75** device routes + **3** system skip. **11** USLG actions have no decodable body → `metadata_only` USLG or skip projection.

Export types **Journal / Questionnaire / Remote** have no mapped `data_type` in Suno sample → **never harvested**.

### 3.3 Slim capture (stored in `cdr_source_capture`)

`buildSunoNoahActionSlimCapture` **retains:**

- Action ids, date, description, `data_type`, `_session` meta
- **`normalized`** decode result only (not raw base64 blobs)

**Dropped from Suno payload permanently in capture:**

- Raw `detail_data.privateBlob`, `legacyData.base64EncodedData`
- `action_data` duplicate / `creatorUserInfo`, `actionReferences`, `module_id`, `deviceType`, `actionGroup`, `legacyActionId`, etc.
- Full `decoded_detail_data` when equivalent normalized is stored — **re-parsing Suno-only subtrees lost if our projection ignored them**

Hash input (`sunoNoahActionHashRecipe.ts`): `id`, `action_id`, `action_date`, `data_type`, session/patient ids, **`normalized`** — raw blob changes won’t invalidate hash if not in `normalized`.

### 3.4 Measure projections (field-level loss)

#### AUDG (`projectAudgFromHimsa` + `enrichAudgFromPrivateBlob`)

**Kept:** per-ear `tonePoints` (freq, level, status, masked, optional `maskingLevelDb`), AC/BC, aided condition, audiometer notes, `conditions`, **`speechDiscrimination` / `speechReception` / `uncomfortableLevel`**, **`ptaAverages`**. Private blob merge adds BC ears, masking levels, and missing ears when HIMSA is incomplete.

**Still not in AUDG v1:** raw vendor-only fields outside HIMSA/private trace shapes.

#### REMS (`projectRemsFromHimsa`)

**Field semantics (Noah HIMSA → REMS v1):**

| Noah HIMSA                              | Meaning                                 | REMS v1 field                                      |
| --------------------------------------- | --------------------------------------- | -------------------------------------------------- |
| `Targets.TargetGain`                    | REIG target (dB gain)                   | `targetGains[].levelDb`                            |
| `RealEarUnaidedResponse.Point.Output`   | REUR SPL                                | `curves[kind=unaided]`                             |
| `RealEarAidedResponse.Point.Output`     | REAR SPL                                | `curves[kind=aided]` + `curves[].signalLevelDbSpl` |
| `RealEarInsertionResponse.Point.Output` | Measured insertion gain                 | `curves[kind=insertion]`                           |
| `Targets.SignalLevel`                   | Presentation level for the target curve | `signalLevelDbSpl`                                 |
| `MeasurementConditions.SignalLevel`     | Per-response test level                 | `curves[].signalLevelDbSpl`                        |

**Kept:** all `RealEar*` response curves (`Point`/`Output`); **one** `Targets` block selected by `SignalLevel` (default **65 dB SPL** for Bullseye); `targetGains`, computed `targetSpl` (`REUR + REIG` when unaided exists), `targetMode` (`spl` \| `gain`), per-curve `measurementConditions` subset; optional top-level `measurementConditions`.

**Parse fidelity vs semantics:** Numeric harvest matches Noah/Suno (`Output`, `TargetGain`) — verified on multi-level sessions. Prior bug: storing gain in `targets[].levelDb` and comparing to aided SPL. Legacy `targets[]` is an alias for `targetGains` on read.

**Multi-block sessions:** Noah often ships separate `<Targets>` at 50 and 65 dB and multiple aided runs (e.g. 65 and 80 dB). Quiver keeps all curves for charting; Bullseye and `targetGains` use the block/curve closest to 65 dB unless configured otherwise.

**Ear side:** HIMSA `RealEarData.EarSide` when present; otherwise Suno `data_type` (3 = left REM, 4 = right REM).

**v1 limitation:** Unaided/occluded may use a different `SignalLevel` than aided (e.g. 70 dB pink noise vs 65 dB speech-shaped). `targetSpl = REUR + REIG` does not normalize across unlike stimulus levels.

**Deprecated:** `targets[]` on new harvests (use `targetGains` / `targetSpl`).

**Dropped:** non-point fitting metadata not mapped to `measurementConditions`; merging all `Targets` blocks or insertion-response `Target` nodes into one list.

Implementation reference: [`remTargetSpl.ts`](../apps/api/src/cdr/adapters/suno/remTargetSpl.ts).

#### TYMP (`projectTympFromHimsa`)

**Kept:** `tympanogram` as open map (most test fields), `reflexes[]` when parseable.

**Dropped:** non-tymp fields in admittance standard if present.

#### SPCH (`projectSpchFromVendor` + `projectSpchFromHimsaAudiogram`)

**Kept:** QuickSIN vendor payloads; **HIMSA speech sections** on `SPCH` measures when present in merged decode (`sections[]`).

**Dropped:** vendor speech shapes not matching QuickSIN or HIMSA speech audiogram nodes.

#### USLG (`projectUslgFromMetadata`)

When Suno sends **no blob** (7/7 in sample): only `description` + `payloadStatus: metadata_only` — **all usage hours/percentages lost**.

### 3.5 Device path (fitting / selection)

`buildNoahDeviceEnrichmentFromAction` still extracts **serial, model, ear** for `cdr_patient_device`.

**Added:** `buildFittingMeasureFromNoahAction` writes **`FITG`** measures with the **full** `HearingInstrumentFitting` / `HearingInstrumentSelection` / `PrivateFittingData` subtree in `data.payload` (after XCEED decompress + merge decode).

---

## 4. Summary matrix

| Data category            | NOAH export                                  | Suno API                                          | Quiver CDR                                                        |
| ------------------------ | -------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------- |
| Patient demographics     | Full `pt:Patient`                            | Not on noah-sessions                              | Not ingested here                                                 |
| Action inventory         | 663 actions                                  | 103 actions                                       | 28 measure writes + device touches per harvest rules              |
| HIMSA audiogram (PTA/BC) | `PublicData` XML                             | `legacyData` b64 + optional `decoded_detail_data` | AUDG v1 (subset of HIMSA + optional private traces)               |
| Speech/UCL/PTA average   | In export `PublicData`                       | May be omitted from `decoded_detail_data`         | Not projected unless in HIMSA branches we read                    |
| REM                      | `PublicData`                                 | Yes when in session                               | REMS v1 curves, `targetGains`/`targetSpl`, per-curve signal level |
| Tymp/reflex              | `PublicData`                                 | 1 session in sample                               | TYMP v1                                                           |
| Fitting/selection        | 510 actions in export                        | 75 actions                                        | **FITG** full tree + device serial/model/ear                      |
| Compressed private (300) | May appear as `PrivateFittingData` in export | Blob present; Suno decode sometimes missing       | **XCEED decompress** in Quiver                                    |
| Usage logging (137)      | N/A in export sample                         | Metadata only, no blob                            | `metadata_only`                                                   |
| Journal / questionnaire  | 3 in export                                  | Not in API sample                                 | Skipped                                                           |

---

## 5. Remaining recommendations

1. **Ask Suno** why many format-300 actions lack `decoded_detail_data` while blob is present, and why only 15 sessions vs 334 in-window export actions.
2. **Store raw blobs** in `cdr_source_capture` if forensic replay of exact Suno bytes is required (slim `normalized` is lossy by design).
3. **Map journal/questionnaire types** if Suno exposes numeric codes on other patients.
4. **USLG** when Suno sends no blob — still metadata-only.

---

## 6. Reference: key code paths

| Concern                             | File                                                                                                   |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Decode + merge + XCEED              | `apps/api/src/cdr/adapters/suno/sunoNoahXmlDecode.ts`, `sunoNoahBlobDecode.ts`                         |
| Type routing                        | `apps/api/src/cdr/adapters/suno/sunoNoahDataTypeMap.ts`                                                |
| AUDG/REMS/TYMP/SPCH/USLG projection | `apps/api/src/cdr/adapters/suno/sunoNoahHimsaProjections.ts`, `sunoNoahPrivateAudiogramProjections.ts` |
| FITG projection                     | `apps/api/src/cdr/adapters/suno/sunoNoahFittingProjections.ts`, `sunoFittingMeasureProjections.ts`     |
| Measure harvest                     | `apps/api/src/cdr/adapters/suno/sunoPatientMeasureProjections.ts`                                      |
| Device + FITG harvest               | `apps/api/src/cdr/adapters/suno/sunoNoahDeviceEnrichment.ts`, `noahClinicalHarvest.ts`                 |
| Batch ingest                        | `apps/api/src/services/cdr/noahClinicalHarvest.ts`                                                     |

---

_Generated from sandbox analysis of patient `58ea7789-fc4a-4d34-a29a-be3d2ff1491b` / legacy NOAH patient id 202. Re-run counts if Suno backfills sessions or decoding._
