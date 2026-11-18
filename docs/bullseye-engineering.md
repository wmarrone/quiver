# Bullseye — engineering specification

Audience: engineers and analysts reproducing or validating Bullseye and Arrow Speech Index scores.

For clinical meaning and chart interpretation, see [Bullseye — clinical overview](./bullseye-clinical.md).

---

## Classification legend

| Tag                       | Meaning                                                                                        |
| ------------------------- | ---------------------------------------------------------------------------------------------- |
| **Standard**              | REIG / NAL-NL2 / REM definitions; 65 dB SPL verification level.                                |
| **Proprietary (Arrow)**   | Frequency weights, band Hz ranges, ring breakpoints, highlight-band logic, operator overrides. |
| **Proprietary (planned)** | SII-based delta weighting (internal brief)—**not implemented** in v1.                          |

---

## Code map

| Responsibility                                                         | Module                                                                                                                                                                                                |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REIG primitives (`gainDb`, `reigDb`, `reigFromSplComponents`)          | [`packages/types/src/bullseye/remGainMath.ts`](../packages/types/src/bullseye/remGainMath.ts)                                                                                                         |
| REM curve selection, REIG derivation, REMS point → Bullseye Hz columns | [`apps/api/src/cdr/adapters/suno/remTargetSpl.ts`](../apps/api/src/cdr/adapters/suno/remTargetSpl.ts)                                                                                                 |
| Load AUDG/REMS from CDR (shared by preview + compute)                  | [`apps/api/src/services/bullseye/bullseyeComputeLoad.ts`](../apps/api/src/services/bullseye/bullseyeComputeLoad.ts)                                                                                   |
| Preview diagnostics (`issues`, `canCompute`)                           | [`apps/api/src/services/bullseye/bullseyeDiagnostics.ts`](../apps/api/src/services/bullseye/bullseyeDiagnostics.ts)                                                                                   |
| AUDG + REMS → measurement maps, target fallback                        | [`apps/api/src/services/bullseye/bullseyeMeasureExtract.ts`](../apps/api/src/services/bullseye/bullseyeMeasureExtract.ts)                                                                             |
| Scoring engine                                                         | [`apps/api/src/services/bullseye/bullseyeEngine.ts`](../apps/api/src/services/bullseye/bullseyeEngine.ts)                                                                                             |
| Defaults (frequencies, weights, bands, rings)                          | [`apps/api/src/services/bullseye/bullseyeConfig.ts`](../apps/api/src/services/bullseye/bullseyeConfig.ts)                                                                                             |
| HTTP API                                                               | [`apps/api/src/controllers/bullseyeController.ts`](../apps/api/src/controllers/bullseyeController.ts), [`apps/api/src/routes/bullseye.ts`](../apps/api/src/routes/bullseye.ts)                        |
| Response types                                                         | [`packages/types/src/api/bullseye.ts`](../packages/types/src/api/bullseye.ts)                                                                                                                         |
| Chart UI                                                               | [`packages/core-ui/src/components/bullseye/bullseye-chart.tsx`](../packages/core-ui/src/components/bullseye/bullseye-chart.tsx)                                                                       |
| Viewer (preview on select, partial data UI)                            | [`apps/web/src/components/bullseye/BullseyeView.tsx`](../apps/web/src/components/bullseye/BullseyeView.tsx), [`BullseyeIssuesAlert.tsx`](../apps/web/src/components/bullseye/BullseyeIssuesAlert.tsx) |
| Embedded ASI results                                                   | [`BullseyeAsiResultsPanel.tsx`](../apps/web/src/components/bullseye/BullseyeAsiResultsPanel.tsx), [`arrow-speech-index-engineering.md`](./arrow-speech-index-engineering.md)                          |

**Tests:** [`bullseyeEngine.test.ts`](../apps/api/src/services/bullseye/__tests__/bullseyeEngine.test.ts) (ring 0, exact zero, and each breakpoint edge), [`bullseye-chart.test.tsx`](../packages/core-ui/src/components/bullseye/__tests__/bullseye-chart.test.tsx), [`bullseyeMeasureExtract.test.ts`](../apps/api/src/services/bullseye/__tests__/bullseyeMeasureExtract.test.ts), [`bullseyeDiagnostics.test.ts`](../apps/api/src/services/bullseye/__tests__/bullseyeDiagnostics.test.ts), [`remTargetSpl.test.ts`](../apps/api/src/cdr/adapters/suno/__tests__/remTargetSpl.test.ts), [`remGainMath.test.ts`](../packages/types/src/bullseye/__tests__/remGainMath.test.ts).

---

## End-to-end pipeline

Quiver does **not** call Noah or receive raw HIMSA REM XML directly. Clinical measures enter CDR via **Suno API harvest** and/or **NOAH KB batch import**; Bullseye reads stored measure JSON only.

```mermaid
flowchart TD
  subgraph noahSide [Noah ecosystem]
    Noah[Noah patient record]
  end
  subgraph sunoSide [Suno Partner API]
    Sessions["GET /v1/patients/{id}/noah-sessions/"]
    Actions["noah_actions per session"]
    Payload["decoded_detail_data and/or legacy base64 HIMSA XML / privateBlob"]
    Noah --> Sessions
    Sessions --> Actions
    Actions --> Payload
  end
  subgraph quiverIngest [Quiver CDR ingest]
    Harvest[harvestNoahClinicalBatch]
    Decode[decodeSunoNoahAction]
    Route["route by data_type"]
    ProjectRem[projectRemsFromHimsa]
    ProjectAudg[projectAudgFromHimsa]
    RemsV1["cdr_patient_measure REMS v1"]
    AudgV1["cdr_patient_measure AUDG v1"]
    Payload --> Harvest
    Harvest --> Decode
    Decode --> Route
    Route -->|data_type 3 or 4| ProjectRem
    Route -->|data_type 1| ProjectAudg
    ProjectRem --> RemsV1
    ProjectAudg --> AudgV1
  end
  subgraph bullseye [Bullseye API]
    Load[loadBullseyeMeasureContext]
    Extract[extractBullseyeMeasurements]
    Diagnose[buildBullseyeIssues]
    Preview[BullseyePreviewResponse]
    Engine[computeBullseye]
    Score[BullseyeComputeResponse]
    RemsV1 --> Load
    AudgV1 --> Load
    Load --> Extract
    Extract --> Diagnose
    Diagnose --> Preview
    Extract --> Engine
    Engine --> Score
  end
```

| Stage               | What happens                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Suno ↔ Noah**     | Suno maintains the Noah integration; REM lives in Noah actions that Suno surfaces as session/action payloads (not Quiver’s integration).                                                                                                                                                                                                                                                                                                                                     |
| **Harvest**         | [`harvestNoahClinicalBatch`](../apps/api/src/services/cdr/noahClinicalHarvest.ts) calls [`collectNoahSessionsForPatient`](../apps/api/src/cdr/adapters/suno/sunoNoahPatientId.ts) → `GET /v1/patients/{id}/noah-sessions/`. REM actions use Suno `data_type` **3** (left) or **4** (right).                                                                                                                                                                                  |
| **Decode**          | [`decodeSunoNoahAction`](../apps/api/src/cdr/adapters/suno/sunoNoahXmlDecode.ts) merges `decoded_detail_data`, legacy base64 HIMSA XML, and `privateBlob` into one normalized tree. See [NOAH clinical measures](./noah-clinical-measures.md) §2–§4.                                                                                                                                                                                                                         |
| **Route + project** | [`buildMeasureCaptureFromNoahAction`](../apps/api/src/cdr/adapters/suno/sunoPatientMeasureProjections.ts) routes by Suno `data_type`: REM (**3** left, **4** right) → [`projectRemsFromHimsa`](../apps/api/src/cdr/adapters/suno/sunoNoahHimsaProjections.ts); audiogram (**1**) → AUDG projection. At REM ingest, [`pickRemTargetsBySignalLevel`](../apps/api/src/cdr/adapters/suno/remTargetSpl.ts)(blocks, **65**) picks one `<Targets>` block into stored `targetGains`. |
| **Load**            | [`loadBullseyeMeasureContext`](../apps/api/src/services/bullseye/bullseyeComputeLoad.ts) resolves patient + measure slugs, sibling REMS, target fallback—shared by **preview** and **compute**.                                                                                                                                                                                                                                                                              |
| **Extract**         | [`extractBullseyeMeasurements`](../apps/api/src/services/bullseye/bullseyeMeasureExtract.ts) reads **stored** AUDG + REMS (or simulator maps), resolves curves at 65 dB, derives REIG. Uses **already stored** `targetGains`—no XML target re-selection at compute time.                                                                                                                                                                                                     |
| **Preview**         | [`buildBullseyeIssues`](../apps/api/src/services/bullseye/bullseyeDiagnostics.ts) + `canComputeBullseye` → measurement maps and `issues[]` without scoring.                                                                                                                                                                                                                                                                                                                  |
| **Score**           | [`computeBullseye`](../apps/api/src/services/bullseye/bullseyeEngine.ts) runs only when `canCompute === true`.                                                                                                                                                                                                                                                                                                                                                               |

Bullseye **never** parses Suno responses or Noah XML at preview/compute time—only CDR `data` JSON (and optional target fallback across prior REM measures).

**Bullseye Viewer flow:** On measure selection, the web app calls the Bullseye **preview** endpoint
once. One **Compute score** action runs each engine whose inputs are sufficient and displays the
fitting-quality and speech-audibility assessments together. ASI can therefore return an unaided-only
result when Bullseye cannot score, without a duplicate patient-data read.

---

## Input extraction

### Standard frequencies

```ts
BULLSEYE_FREQUENCIES = [250, 500, 1000, 1500, 2000, 3000, 4000, 6000, 8000]
BULLSEYE_INPUT_LEVEL_DB_SPL = 65
```

### REMS point → Bullseye column mapping (**Standard** ingest rule + Quiver tolerance)

REMS frequency points originate from HIMSA REM shapes inside Suno noah-session actions; at Bullseye time we only read REMS v1 `curves` / `targetGains` point lists.

- Exact Hz match, or within **1 Hz** absolute difference.
- Otherwise nearest REMS point if relative distance ≤ **`BULLSEYE_REM_NEAREST_MAX_RELATIVE_DELTA` (0.15)** — e.g. 1587 Hz → 1500 Hz column.

Implemented in `pointAtRemFrequency` ([`remTargetSpl.ts`](../apps/api/src/cdr/adapters/suno/remTargetSpl.ts)).

### Ingest: NAL targets at 65 dB (not re-run at Bullseye)

During [`projectRemsFromHimsa`](../apps/api/src/cdr/adapters/suno/sunoNoahHimsaProjections.ts), all `<Targets>` blocks are collected, then **`pickRemTargetsBySignalLevel(targetBlocks, 65)`** stores the closest-level block as REMS v1 **`targetGains`** (+ `signalLevelDbSpl`). Bullseye reads that array as-is.

If ingest stored empty `targetGains` but curves exist, compute-time fallback may merge targets from a prior REM measure (below).

### Curve selection at Bullseye (`resolveRemsForBullseye`)

For each `RemsDataV1` ear record:

| Output             | Selection rule                                                                   |
| ------------------ | -------------------------------------------------------------------------------- |
| `targetGains`      | Stored `targetGains` or legacy `targets[]` (already 65 dB–picked at ingest)      |
| `aidedCurve`       | `kind === 'aided'`, closest `signalLevelDbSpl` to session level (default **65**) |
| `unaidedCurve`     | `kind === 'unaided'`, closest to **65** (or first unaided)                       |
| `insertionCurve`   | `kind === 'insertion'`, same level preference                                    |
| `signalLevelDbSpl` | From REMS or default 65                                                          |

### REIG derivation (**Standard**)

Per frequency `f`:

```text
REUG(f) = unaidedOutput(f) − unaidedInput(f)
REAG(f) = aidedOutput(f) − aidedInput(f)
REIG(f) = REAG(f) − REUG(f)
```

Primitives ([`remGainMath.ts`](../packages/types/src/bullseye/remGainMath.ts)):

```ts
gainDb(output, input) = output - input
reigDb(reag, reug) = reag - reug
reigFromSplComponents(unaidedIn, unaidedOut, aidedIn, aidedOut)
  → reigDb(gainDb(aidedOut, aidedIn), gainDb(unaidedOut, unaidedIn))
```

**Fallback order** in `reigAtFrequency` ([`remTargetSpl.ts`](../apps/api/src/cdr/adapters/suno/remTargetSpl.ts)):

1. All four I/O values present → `reigFromSplComponents`.
2. Else REAG and REUG from `gainAtFrequency` on aided/unaided curves → `reigDb(reag, reug)`.
3. Else precomputed **insertion** curve (`RealEarInsertionResponse` output = REIG).
4. Else legacy: aided output SPL − unaided output SPL (no input normalization).

**Target for Bullseye:** `targetRem[f] = targetGains[f].levelDb` (NAL **REIG** target in dB gain). `targetRemUnit` is always `'gain'`.

**Actual for Bullseye:** `actualRem[f] = reigAtFrequency(resolved, f)`.

Auxiliary maps: `reugGain`, `reagGain`, `reurSpl`, `rearSpl` for tables/UI on **CDR `/compute`** paths. **`/simulate`** supplies only audiogram + target/actual maps via `earFreqMapsToMeasurements`—REUG/REAG/REUR/REAR are empty objects in the response.

Bullseye always compares **`targetRem`** from `targetGains` (gain mode). REMS `targetMode: 'spl'` / `targetSpl` are for other views; scoring does not use SPL targets if `targetGains` is empty.

### Target fallback when session lacks targets

If the user-selected REM measure(s) have aided data but **no** stored `targetGains`, `resolveRemsWithTargetFallback`:

1. For each ear’s REM without targets, find the **most recent** prior REM for the same patient/ear with targets.
2. Prior REM must be on or after the current audiogram (`audgObservedAt`) and not after the selected REM session date.
3. Merge `targetGains` from that prior session into the current REM payload (`mergeTargetGainsFromFallback`).
4. Set `targetProvenance.source = 'prior_session'` with slug/date of the donor measure.

Do **not** synthesize NAL targets from audiogram in v1.

### Audiogram extract

From **AUDG** v1: air-conduction tone thresholds at `BULLSEYE_FREQUENCIES` per ear, and only when `isAcScoringEar` is true (literal `AC`, left or right). Sound field, bone, binaural, `OTHER`, and a missing stimulus are not scored. The extractor then skips points for which `isToneThreshold` is false, including `CouldNotTest`, `DidNotTest`, `NotMeasurable`, `Unrecognized`, and a point with no status. It then calls `hearingLevelDb` and skips a point whose `levelUnit` is `spl` or `unknown`. Absent `levelUnit` and `hl` use the raw `levelDb`. Used for display only in v1 scoring. Scoring formulas do not change. The missing-stimulus rule is unchanged: a missing or empty stimulus is not air conduction.

---

## Scoring engine (`computeBullseye`)

### Per frequency, per ear

Let `actual = actualRem[e,f]`, `target = targetRem[e,f]`. Skip ear/frequency if either is missing.

```text
diff      = actual − target
absError  = |diff|
wNorm_f   = weight_f / Σ_k weight_k
wtError   = absError × wNorm_f
sign      = over  if diff > 0
            under if diff < 0
            perfect if diff = 0
```

Default weight sum: **1.0** (see table below).

Only **over** and **under** signs add to band accumulators; **perfect** contributes 0.

### Frequency weights (Arrow grouping of ANSI S3.5 band importance)

The weights come from the average-speech band-importance function in ANSI S3.5-1997 (R2007) Table 3, which gives importance for 18 one-third-octave bands. Arrow regrouped those bands onto the nine Bullseye frequencies. Each weight is the sum of the Table 3 bands assigned to that frequency, and the 630 Hz band is split evenly between 500 and 1000 Hz. The grouping is Arrow's choice, so the table stays classified as Proprietary (Arrow); the numbers are not independent of the standard.

| Hz (column) | Table 3 bands summed (Hz)      |
| ----------- | ------------------------------ |
| 250         | 160, 200, 250                  |
| 500         | 315, 400, 500, and half of 630 |
| 1000        | half of 630, 800, 1000         |
| 1500        | 1250, 1600                     |
| 2000        | 2000                           |
| 3000        | 2500, 3150                     |
| 4000        | 4000                           |
| 6000        | 5000, 6300                     |
| 8000        | 8000                           |

The resulting weights:

| Hz (column) | `weight_f` |
| ----------- | ---------- |
| 250         | 0.0328     |
| 500         | 0.16335    |
| 1000        | 0.18555    |
| 1500        | 0.1726     |
| 2000        | 0.0898     |
| 3000        | 0.1712     |
| 4000        | 0.0771     |
| 6000        | 0.0891     |
| 8000        | 0.0185     |

Source: `BULLSEYE_DEFAULT_WEIGHTS` in [`bullseyeConfig.ts`](../apps/api/src/services/bullseye/bullseyeConfig.ts). A test derives these from the Arrow Speech Index third-octave importance table, so the two cannot drift apart silently.

| Route                         | `config` overrides (`rings`, `breakpoints`, `weights`)                                                                                                                                                                           |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/bullseye/simulate` | Any principal with **`bullseye.simulator`**                                                                                                                                                                                      |
| `POST /api/bullseye/compute`  | **`isOperator`** only (platform home admin, not impersonating). Practice users are scored on the platform default chart. A request `config` is bounded (at most 10 breakpoints, each in [-200, 200]) before that operator check. |

**Planned:** replace or augment with **SII-based** weighting (**Proprietary (planned)**)—not in v1.

### Proprietary (Arrow) — bands

`bandIdForFrequency(freq)` assigns each column frequency to exactly one band:

| `bandId` | Name             | Inclusive Hz range | Column frequencies     |
| -------- | ---------------- | ------------------ | ---------------------- |
| `low`    | Low Frequency    | 250–750            | 250, 500               |
| `mid`    | Medium Frequency | 1000–2000          | 1000, 1500, 2000       |
| `high`   | High Frequency   | 3000–8000          | 3000, 4000, 6000, 8000 |

**Both ears** feed the **same** `bandAccum[bandId].over` and `.under`:

```text
if sign == over:  band.over  += wtError
if sign == under: band.under += wtError
band.total = band.over + band.under
```

### Proprietary (Arrow) — highlight band and sign

Bands are visited in fixed order **low → mid → high**. Highlight updates only when `band.total > bestTotal` (strict), so **ties keep the earlier band** (low beats mid beats high).

```text
highlightBandId = bandId with maximum band.total (tie → earlier band in low → mid → high order)
selectedError   = over  if band.over > band.under
                  under if band.under > band.over
                  over  if band.over == band.under
totalError      = highlightBand.total
highlightSign   = that band's selectedError, including when totalError == 0
ring            = ringForError(totalError, breakpoints)
```

`computeBullseye` is the only place that decides this. A scored fit always visits low, mid, and high, so a band is always selected. When every band total is 0, low / over is only the tie-break default: the earlier band wins, and equal sides choose over. It is not a measured overfit. `bandId` and `sign` stay null only when that loop never selects. An unscored preview uses that empty highlight and does not invent a band.

### Proprietary (Arrow) — ring index and chart mapping

Catalog fallback, used only when no valid platform setting or environment override is present: `rings = 3`, `breakpoints = [5, 10, 15]`. `BULLSEYE_DEFAULT_RINGS` and `BULLSEYE_DEFAULT_BREAKPOINTS` are that fallback. Scoring (`calcEar`, `ringForError`, highlight-band selection, weight normalization, and `BULLSEYE_DEFAULT_WEIGHTS`) does not change when the chart changes. Given the same breakpoints, the ring index and weighted errors stay the same.

```text
function ringForError(totalError, breakpoints):
  if totalError <= 0: return 0
  for i in 0 .. breakpoints.length-1:
    if totalError <= breakpoints[i]: return i
  return breakpoints.length
```

Examples with default breakpoints:

| `totalError` | `ring` | Meaning                                                            |
| ------------ | ------ | ------------------------------------------------------------------ |
| 0            | 0      | Selected band kept. All-zero tie → low / over, a tie-break default |
| 4            | 0      | Inside the first bucket (the catalog first breakpoint is 5)        |
| 7            | 1      | Middle bucket                                                      |
| 20           | 3      | Above all breakpoints (`breakpoints.length`)                       |

**Naming:** Config **`rings`** is the number of breakpoint slots; [`bullseye-chart.tsx`](../packages/core-ui/src/components/bullseye/bullseye-chart.tsx) renders **`rings + 1`** concentric SVG zones (indices 0…`rings`).

**UI:** `BullseyeChartsPanel` passes a highlight when `bandId` and `sign` are set. The chart lights that band’s wedge in the matching ring, including ring 0, through the same cell check as the outer rings. A scored total of 0 keeps the band. On a perfect fit the low / over highlight is only the tie-break default. An unscored preview has a null band, and the center disk stays unselected.

`resolveBullseyeConfig` resizes the breakpoint list to `rings` without rewriting carried values. An empty override list starts from the base chart. The step is the last finite positive gap, otherwise the seed chart's step. An appended value that would pass 200 dB is capped at 200, and a further ring at the cap repeats 200. Appended values stay finite. The platform default is `GET /api/bullseye/defaults` (`bullseye.viewer` or `bullseye.simulator`, no PHI guard of its own, `Cache-Control: private, no-store`, no success audit). `canAccessPhi === false` still fails the feature check because both keys are PHI features. Preview includes that `chart` and does not score. Compute and simulate without `config` score on the same chart.

`PUT /api/internal/platform-settings` requires the `bullseye` group. A body that omits it, sends null, or fails the chart schema is 400 and does not replace stored rows.

A future Care Report snapshot should record the rings, the breakpoints, and the setting `updated_at` with the score. This increment does not store a score row.

Web is published before the API task in the release pipelines. For a short window the new web can call an API that does not know `bullseye` yet: defaults 404, preview has no `chart`, and the strict settings response fails to parse, so the settings page shows its load error and cannot save or reset. A tab that already has the form open can still submit and receive 400 until refresh, because `bullseye` is required. Once Bullseye has production users, a later web/API contract change needs a compatibility path, or the pipelines need to publish the SPA after the API. This increment does not reorder the pipelines.

Rolling the API back past this slice after a chart has been saved drops that chart row on the next settings save, and the audit will not name it.

**Wedge angles** (`BAND_SECTORS` in `bullseye-chart.tsx`): each band has upper (over) and lower (under) sectors—low 180°–240° / 120°–180°, mid 240°–300° / 60°–120°, high 300°–360° / 0°–60°.

---

## Validation anchor — prototype fixture

`prototypeBullseyeMeasurements()` in [`bullseyeEngine.ts`](../apps/api/src/services/bullseye/bullseyeEngine.ts) drives [`bullseyeEngine.test.ts`](../apps/api/src/services/bullseye/__tests__/bullseyeEngine.test.ts).

### 4000 Hz — right ear (test assertion)

| Field                   | Value                                           |
| ----------------------- | ----------------------------------------------- |
| `targetRem.right[4000]` | 40.9                                            |
| `actualRem.right[4000]` | 1.3                                             |
| `diff`                  | 1.3 − 40.9 = **−39.6**                          |
| `absError`              | **39.6** (asserted with `toBeCloseTo(39.6, 1)`) |
| `sign`                  | `under`                                         |
| `weight`                | 0.0771                                          |
| `wNorm`                 | 0.0771 / 1.0 = **0.0771**                       |
| `wtError`               | 39.6 × 0.0771 ≈ **3.05**                        |

### 4000 Hz — left ear (clinical doc example)

| Field                  | Value                    |
| ---------------------- | ------------------------ |
| `targetRem.left[4000]` | 41.4                     |
| `actualRem.left[4000]` | −3.1                     |
| `diff`                 | **−44.5**                |
| `absError`             | **44.5**                 |
| `wtError`              | 44.5 × 0.0771 ≈ **3.43** |

### Full prototype expectations

| Assertion                               | Expected                                                                                     |
| --------------------------------------- | -------------------------------------------------------------------------------------------- |
| `highlight.bandId`                      | `'high'`                                                                                     |
| `highlight.sign`                        | `'under'`                                                                                    |
| `bands.high.total`                      | Greater than `bands.low.total` and `bands.mid.total`                                         |
| Perfect fit (actual = target all freqs) | `bandId` `low`, `sign` `over`, `ring` 0, `totalError` 0. low / over is the tie-break default |
| `targetRemUnit`                         | `'gain'`                                                                                     |
| `inputLevelDbSpl`                       | `65`                                                                                         |

Run: `npx vitest run src/services/bullseye/__tests__/bullseyeEngine.test.ts` from `apps/api`.

---

## API

Base path: **`/api/bullseye`** ([`routes/bullseye.ts`](../apps/api/src/routes/bullseye.ts))

### `POST /api/bullseye/preview`

| Requirement | Detail                                                                             |
| ----------- | ---------------------------------------------------------------------------------- |
| Feature     | `bullseye.viewer`                                                                  |
| PHI         | `principal.canAccessPhi === true`                                                  |
| Body        | Same as compute: `patientSlug`, `audgMeasureSlug`, `remsMeasureSlug` (no `config`) |

Always returns **200** with `BullseyePreviewResponse` when patient and measures exist (404/400
otherwise). Does **not** run `computeBullseye`. A successful preview records one
`FITTING_DATA_VIEWED` audit event for the patient; subsequent Bullseye and ASI compute requests do
not duplicate that event.

| Field              | Meaning                                                                                               |
| ------------------ | ----------------------------------------------------------------------------------------------------- |
| `measurements`     | Same shape as compute response `measurements` (audiogram, target/actual REIG, REUG, REAG, REUR, REAR) |
| `chart`            | Platform default `{ rings, breakpoints }` used to draw the ring scale before a score exists           |
| `issues`           | `BullseyeIssue[]` — `code`, `severity` (`error` \| `warning`), `message`                              |
| `canCompute`       | `true` when no error-level issues and at least one frequency has both target and actual REIG          |
| `targetProvenance` | Optional prior-session target merge metadata                                                          |

**Issue codes** ([`bullseyeDiagnostics.ts`](../apps/api/src/services/bullseye/bullseyeDiagnostics.ts)):

| `code`              | Typical cause                                                          |
| ------------------- | ---------------------------------------------------------------------- |
| `missing_rem_data`  | Extract returned null (no plottable REM)                               |
| `missing_targets`   | No NAL `targetGains` after fallback, or ear has actuals but no targets |
| `missing_actual`    | Targets present but no derivable actual REIG for an ear                |
| `partial_frequency` | Some frequencies have only target or only actual                       |

### `POST /api/bullseye/compute`

| Requirement | Detail                                                                                  |
| ----------- | --------------------------------------------------------------------------------------- |
| Feature     | `bullseye.viewer`                                                                       |
| PHI         | `principal.canAccessPhi === true`                                                       |
| Body        | `patientSlug`, `audgMeasureSlug`, `remsMeasureSlug`, optional `config` (operators only) |

Uses [`loadBullseyeMeasureContext`](../apps/api/src/services/bullseye/bullseyeComputeLoad.ts) (same load path as preview).

**Sibling REM measures:** If the selected REM has a `visitId`, the loader includes other **REMS** on that visit. When capture `rawPayload` exposes a Noah session id, only measures from the **same session** as the selected REM are included—so both ears from one REM visit can score together.

**Target fallback:** If any selected REM lacks `targetGains`, the loader searches all patient REMS and runs `resolveRemsWithTargetFallback` (audiogram `observedAt` as lower bound).

**422 responses** (RFC 7807 problem JSON):

| Condition              | `title`                                 | Typical `detail`                                                    |
| ---------------------- | --------------------------------------- | ------------------------------------------------------------------- |
| Extract returned null  | Unable to extract bullseye measurements | No plottable REM data                                               |
| `canCompute === false` | Unable to compute bullseye score        | Primary error issue message (e.g. missing NAL targets at 65 dB SPL) |

Use **preview** first to show measurement tables when compute would 422 for missing targets.

### `POST /api/bullseye/simulate`

| Requirement | Detail                                                                                               |
| ----------- | ---------------------------------------------------------------------------------------------------- |
| Feature     | `bullseye.simulator`                                                                                 |
| Body        | `measurements.{audiogram,targetRem,actualRem}` ear×freq maps; optional `config` (any simulator user) |

Does not read CDR. REUG/REAG/REUR/REAR in the response are empty.

The Simulator sends the same manual measurement maps to `POST /api/arrow-speech-index/simulate`
in the same debounced cycle. Both endpoints require `bullseye.simulator`.

### Response types ([`packages/types/src/api/bullseye.ts`](../packages/types/src/api/bullseye.ts))

**`BullseyePreviewResponse`** — preview only (see above).

**`BullseyeComputeResponse`** — full score:

| Field                         | Meaning                                                       |
| ----------------------------- | ------------------------------------------------------------- |
| `measurements`                | Echo of audiogram, target/actual REIG, REUG, REAG, REUR, REAR |
| `perFrequency[hz].left/right` | `diff`, `absError`, `wtError`, `sign`, `normalizedWeight`     |
| `bands`                       | `over`, `under`, `total`, `selectedError` per band            |
| `highlight`                   | `bandId`, `sign`, `ring`, `totalError`                        |
| `chart`                       | `rings`, `breakpoints`                                        |
| `targetProvenance`            | Optional prior-session target merge metadata                  |

---

## Proprietary vs standard summary

| Concept                           | Classification            | Notes                                                                             |
| --------------------------------- | ------------------------- | --------------------------------------------------------------------------------- |
| `gainDb`, `reigDb`, REIG from I/O | **Standard**              | [`remGainMath.ts`](../packages/types/src/bullseye/remGainMath.ts)                 |
| NAL `targetGains` as REIG         | **Standard**              | Noah `TargetGain`                                                                 |
| 65 dB curve/target selection      | **Standard**              | Quiver convention                                                                 |
| Nearest-frequency 15% tolerance   | **Quiver ingest**         | Not audiology standard                                                            |
| Frequency weight table            | **Proprietary (Arrow)**   | § above                                                                           |
| Band Hz boundaries                | **Proprietary (Arrow)**   | § above                                                                           |
| Pooled over/under band sums       | **Proprietary (Arrow)**   | Both ears                                                                         |
| Highlight = max `band.total`      | **Proprietary (Arrow)**   | Ties → low &gt; mid &gt; high                                                     |
| Ring breakpoints                  | **Proprietary (Arrow)**   | Platform setting; catalog fallback 5, 10, 15; selected-band wedge includes ring 0 |
| SII weighting                     | **Proprietary (planned)** | Not in v1                                                                         |

---

## Known gaps (doc maintenance)

| Topic                                         | Status                                                                              |
| --------------------------------------------- | ----------------------------------------------------------------------------------- |
| Ear side when HIMSA `EarSide` missing         | Suno `data_type` fallback; vendor ordering not fully documented                     |
| Multi-manufacturer REM XML                    | See fidelity doc; Inventis reference path in production                             |
| Unaided vs aided stimulus level mismatch      | Documented in [noah-clinical-measures.md](./noah-clinical-measures.md#62-rems) §6.2 |
| REMS with only `targetSpl` / no `targetGains` | Scoring fails; ingest should populate `targetGains` at 65 dB                        |
| SII weighting                                 | **Proprietary (planned)** — use frequency weights until implemented                 |

---

## Related documentation

- [Bullseye — clinical overview](./bullseye-clinical.md)
- [NOAH clinical measures](./noah-clinical-measures.md)
- [Clinical Data Repository — operations](./clinical-data-repository-operations.md)
