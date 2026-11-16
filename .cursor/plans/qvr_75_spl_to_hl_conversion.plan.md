---
name: QVR-75 audiogram SPL-to-HL conversion and consistent SPL speech-audibility visuals
overview: "Convert SPL audiogram points to hearing level on the API at projection time, store the result beside the raw level with provenance, and make the Bullseye and Arrow Speech Index visuals plot the same SPL numbers the score uses. Plan only. No application code, tests, or migrations in this change."
todos:
  - id: schema-web-first
    content: Optional conversion keys on the AUDG tone point, hearingLevelDb reads them, SPL speech-audibility chart and card read server SPL values. Web ships first.
    status: pending
  - id: convert-api
    content: One pure convertStimulusLevel, strict table loader with pinned hash (stub only), called once in the AUDG projection case
    status: pending
  - id: carry-forward
    content: carryForwardStoredHearingLevel ahead of the byte skip and the dry-run count, fail closed when the table is unavailable
    status: pending
  - id: backfill-counts
    content: Integer counts and the unfinished outcome through the existing gated clinical-measures backfill
    status: pending
  - id: drop-browser-retspl
    content: Delete the core-ui RETSPL copy and the dB HL clamp path for speech dots; boundary test that no reference table reaches core-ui or web
    status: pending
  - id: tests-docs
    content: Named acceptance tests, 90% per-file floor on new modules, clinical and engineering docs, pnpm updocs
    status: pending
isProject: false
criteria:
  - QVR-75-AC1
  - QVR-75-AC2
  - QVR-75-AC3
  - QVR-75-AC4
  - QVR-75-AC5
  - QVR-75-AC6
  - QVR-75-AC7
  - QVR-75-AC8
  - QVR-75-AC9
  - QVR-75-AC10
  - QVR-75-AC11
  - QVR-75-AC12
  - QVR-75-AC13
  - QVR-75-AC14
  - QVR-75-AC15
  - QVR-75-AC16
  - QVR-75-AC17
  - QVR-75-AC18
  - QVR-75-AC19
  - QVR-75-AC20
  - QVR-75-AC21
---

# QVR-75 — Audiogram SPL-to-HL conversion and consistent SPL speech-audibility visuals

Plan only. No application code, tests, or migrations in this change.

Checked against master `a00a852f9fdda76278394741f0d32e871e3bb564` (merge of PR #124). Every file and line cited below was re-read on that SHA. QVR-108 (ingest guard and gitleaks) is on master.

The research brief `docs/research/QVR-75.md` is **not** on master. It was read from commit `94f8fc16` (branch `cursor/qvr-75-spl-hl-research-11d2`, merged into `feature/noah-cert-prep-2026` via `1e62f50b`, formerly PR #45). The brief was measured on an older master where the interim SPL labelling was still open PR 42. That labelling is now on master (QVR-71). Where the brief cites "on that branch", this plan cites the master line instead.

**This plan is conditional on QVR-88.** If the licensed HIMSA records show that SPL audiograms do not arrive at all, the conversion half of this card may close. The visual-consistency half (sections "Speech-audibility chart in dB SPL" and "Card consistency") stands on its own, because it fixes how existing hearing-level data is drawn.

No PHI, patient or account GUIDs, or HIMSA pack values in this file. No ANSI/ASA S3.6 or ISO 389-7 table values anywhere. Examples and tests use an invented stub table only. Real values stay out until Arrow has a written software-use grant for the exact editions. Licensed pack files (`.xml`, `.bin`, `.nhax`, `.nha`) are not opened by this plan or by its tests.

## What is wrong today

There are two problems. The card names the first. The investigation on the Bullseye page found the second.

### 1. SPL points are labelled and dropped, never converted

- `readStimulusDbWeighting` (`apps/api/src/cdr/adapters/suno/stimulusSignalOutput.ts:113-128`) stores `levelUnit` `hl`, `spl`, or `unknown` on every tone point. The HIMSA mapper stamps it at `sunoNoahHimsaProjections.ts:256-257`. The private-blob mapper stamps it at `sunoNoahPrivateAudiogramProjections.ts:68` and `:87`.
- `hearingLevelDb` (`packages/types/src/audiogram/audgDataV1.ts:198-218`) returns the raw `levelDb` for absent or `hl`, and null for `spl` and `unknown`. Its comment (`:196`) says a later conversion extends it. The operator doc says the same (`docs/noah-clinical-measures.md:116`).
- Every reader goes through that one function:
  - Chart: `chartHearingLevel` (`packages/core-ui/src/components/audiogram/audg-data.ts:242-248`) and `toChartSeries` (`:404-465`).
  - Bullseye map: `bullseyeMeasureExtract.ts:60-95`. The Bullseye preview reads the same map: `bullseyeComputeLoad.ts:177`, `bullseyeController.ts:125-182`, `routes/bullseye.ts:22`.
  - ASI maps: `asiMeasureExtract.ts:43-74`.
- So an SPL point is never drawn, never scored, and never converted.

### 2. The speech-audibility charts mix two scales and do the RETSPL math in the browser

The Bullseye page shows the Arrow Speech Index card (`ArrowSpeechIndexCard`) above three condition charts (`AsiAudiogramPanel`). Both render from `BullseyeAsiResultsPanel.tsx:58-63`.

- **The score is SPL-consistent.** The engine converts each hearing-level threshold to SPL before comparing it with speech. The primary score adds the one-third-octave table at `siiEngine.ts:339-340`. The strict score adds the octave table at `asiEngine.ts:158` and `siiEngine.ts:301`. Speech levels are dB SPL. The response already carries each band's threshold and speech level in dB SPL (`packages/types/src/api/arrowSpeechIndex.ts:24-35`, rounded at `asiEngine.ts:116-120`).
- **The charts are drawn on a dB HL axis.** `AudiogramChart` fixes the Y axis to `AUDIOGRAM_DB_HL_DOMAIN` and labels it `Intensity (dB HL)` (`audiogram-chart.tsx:271-286`).
  - The patient's `O` and `X` thresholds are plotted at the raw stored number.
  - The speech dots and the dashed better-ear line are computed in dB SPL, then shifted down by a RETSPL copy that lives in the browser: `THIRD_OCTAVE_RETSPL` with an invented `?? 5.5` fallback (`packages/core-ui/src/components/arrowSpeechIndex/asi-count-the-dots.ts:5-25`, `:46-48`). The shift happens at `:134-137` (dashed line) and `:160-166` (dots).
- **Consequences on screen:**
  1. Quiet high-frequency speech goes below the HL plot floor and is pinned to it by `clampAudiogramDbHl` (`audg-data.ts:113-116`, called at `audiogram-speech-dots.tsx:40` and `:62`). The row of dots on the top line is a display artifact. `docs/arrow-speech-index-engineering.md:137` documents it as expected.
  2. All three condition charts receive the same **unaided** `O`/`X` series (`asi-audiogram-panel.tsx:184-196`). Only the dashed line moves with insertion gain. Readers see a gap between the symbols and the aided line and read it as a unit error.
  3. The browser copy and the server tables are separate copies of reference data. QVR-107 already flags both server tables as unverified (`asiThirdOctaveConfig.ts:35-38`, `asiConfig.ts:46-53`). PR 45's design rule says core-ui and web must never hold a reference table. QVR-107 AC1 says the core-ui copy must be deleted. Today's chart breaks both.
- **Once conversion lands, the scales stack.** A converted point is SPL minus the transducer's S3.6 value. The ASI engine then adds the speech-index table, a different reference family. The two do not cancel. QVR-107 AC7 owns making them one module. This plan makes the gap visible and keeps it out of the browser (residual R-1).

### Cards

`ArrowSpeechIndexCard` lists each band's frequency and source only (`arrow-speech-index-card.tsx:118-133`). It shows no level and no unit. Nothing on the card says whether a threshold was measured in HL, converted from SPL, or withheld.

## Decision ledger

| Id | Decision | Source |
| --- | --- | --- |
| D1 | Convert on the API at projection time. Store the converted hearing level beside raw `levelDb`. Raw `levelDb` and `levelUnit` stay byte-identical. | Bob / Blackhat on PR 45. Card. |
| D2 | One pure function, `convertStimulusLevel(point, earContext, table)`. It returns `{ value, source }` or `{ leftAsSpl, reason }`. It reads no request and writes no log. Controllers, extractors, and the chart never compute. | Bob on PR 45, item 3. R3.4. |
| D3 | Order inside that function: (1) a device value the parser actually reads, (2) bone stays SPL, (3) AC on `headphone` or `insert` uses ANSI S3.6-2025, (4) SF uses ISO 389-7:2019, (5) anything else stays SPL. No interpolation, no substitute transducer, no silent default. | Card (Mark agreed). BH-71-1. |
| D4 | A point is bone when `stimulusOutput` is `BC` **or** `transducer` is `bone`. The short token `BC` sets no transducer (`stimulusSignalOutput.ts:79-82`), so transducer alone would miss it. | Brief §5. |
| D5 | `hearingLevelDb` reads the stored converted value when `levelUnit` is `spl` and a conversion is stored. It never takes a table. `@quiver/types` holds no table. | PR 45 design. |
| D6 | Stored provenance per converted point: source (`device`, `ansi_s3_6`, `iso_389_7`), edition, table id, table version, and the lookup key (frequency, transducer, optional earphone model). | Card. Blackhat R-3. |
| D7 | Table home now: invented stub only, test files only. After a grant: either a versioned API module outside `@quiver/types` merged by Mark, or a private encrypted file with a pinned SHA-256. Never `platform_setting`, Linear, PR text, or agent chats. | Blackhat table-home ruling. |
| D8 | Table missing or hash mismatch means conversion is off. Harvest and backfill must not revert a converted row (carry-forward, D11). | Bob send-back C. |
| D9 | Recompute only through the existing gated clinical-measures backfill. A deploy alone changes no stored value. Rows from before QVR-71 (no `levelUnit`) are never converted. | Bob on PR 45, item 2. |
| D10 | Speech-audibility charts on the Bullseye page and the Simulator plot in **dB SPL**, using SPL numbers the server already computed. The browser never converts between HL and SPL. | Thomas, 2026-11-16. Card done-when (visuals consistent with data). |
| D11 | `carryForwardStoredHearingLevel` runs before the byte skip in `upsertMeasureRow` and before `accountAudgPair` in the harvest, so the dry run and the write see the same bytes. | Brief AC-12. |
| D12 | The clinical audiogram chart (dialog, Bullseye audiogram card, measurements table row) stays in dB HL. It is the clinical audiogram, and this card's purpose is to put converted SPL points onto it. Moving it is open question Q10. | This plan. |
| D13 | Delete `THIRD_OCTAVE_RETSPL`, `retsplForFrequency`, and the HL path for speech dots from core-ui. The SPL chart needs no RETSPL in the browser. | PR 45 AC-8. QVR-107 AC1. |
| D14 | Web image before API image. A release check, not a test. | Card. |
| D15 | No new route, no new `packages/api-client` method, no feature key, no migration. New fields are optional keys inside the existing AUDG `data` JSON and optional fields on the existing ASI response. | Done bar: explicit API-only note. |

## Data model

### AUDG tone point (`packages/types/src/audiogram/audgDataV1.ts:78-95`)

Optional keys beside `levelDb` and `levelUnit`:

- `hearingLevelDbConverted?: number` — finite only. Present only when `levelUnit` is `spl`.
- `conversion?: { source: 'device' | 'ansi_s3_6' | 'iso_389_7'; edition: string; tableId: string; tableVersion: string; lookup: { frequencyHz: number; transducer: AudgTransducer; earphoneModel?: string } }` — `.strict()`.
- `conversionWithheld?: { reason: 'bone' | 'missing_transducer' | 'missing_frequency' | 'missing_edition' | 'stimulus_not_convertible' | 'sf_transducer_mismatch' | 'table_unavailable' }` — `.strict()`.

Schema rule (superRefine): `hearingLevelDbConverted` and `conversion` appear together or not at all. Both require `levelUnit === 'spl'`. `conversionWithheld` is exclusive with them.

`hearingLevelDb` (`:198-218`) becomes:

- absent or `hl`: raw `levelDb` (unchanged)
- `spl` with a finite `hearingLevelDbConverted`: that value
- `spl` otherwise, and `unknown`: null (unchanged)

The switch stays exhaustive (R3.6). The comment at `:196` changes to say the function reads a stored value and never converts.

`tolerateTonePoint` (`audg-data.ts:146-155`) drops an unparseable `conversion` or `conversionWithheld` object and a non-finite `hearingLevelDbConverted`, so one bad point never rejects the document.

### ASI response (`packages/types/src/api/arrowSpeechIndex.ts`)

Optional, additive:

- `ArrowSpeechIndexPreviewResponse.audiogramLevelSources?: { measuredHl: number; convertedFromSpl: { device: number; ansi_s3_6: number; iso_389_7: number }; withheldSpl: number; withheldUnknown: number }` — integer counts of AC scoring-ear threshold points the extractor saw. No levels.
- `ArrowSpeechIndexProcedure.thresholdReference?: { tableId: string; verified: boolean }` — names the HL→SPL table the engine used, so the card can say when it is unverified (residual R-1).

Band `thresholdSplDb` and `speechSplDb` already exist (`:24-35`) and are what the SPL chart plots.

## API: conversion

New module `apps/api/src/cdr/audiogram/splConversion/`:

- `convertStimulusLevel.ts` — the pure function in D2 and D3. It reads `stimulusOutput`, `transducer`, and the frequency off the point and the ear. It looks up by edition, transducer, and frequency (plus earphone model when the table keys on it). A missing key returns `leftAsSpl` with the matching reason.
- `referenceTable.ts` — Zod schema (`.strict()` at every level, closed transducer and edition enums, finite numbers only), the SHA-256 check, and `loadAudgReferenceTable()`. The pinned hash is a repo constant. It is `null` on this card, so production conversion is off until a grant exists and Mark merges the table pull request. The file path comes from `config/env.ts` (R6.1). Missing path, missing file, hash mismatch, or schema failure all return `null`, which means off. The loader logs the failure category only, never a value.
- `applySplConversion.ts` — walks `audg.ears[].tonePoints`. For each point whose `levelUnit` is `spl`, it calls `convertStimulusLevel` and writes the D6 keys. `hl`, `unknown`, and absent points are untouched. `uncomfortableLevel` sections are out of scope (Q7).

Single call site: the AUDG case of `buildMeasureCaptureFromClinicalAction` (`sunoPatientMeasureProjections.ts:94-117`), after `enrichAudgFromPrivateBlob`. That one function feeds Suno harvest, NOAH ES (`noahEsActionProject.ts:30`), and the KB import (`noahClinicalUpsert.ts:418`). The table is read from the boot-loaded singleton. Tests pass the stub table directly to `convertStimulusLevel` and `applySplConversion`.

Device values (D3 step 1): no HIMSA or private-blob element is read today (brief question 3). The function takes an optional `deviceHearingLevelDb` on the point context and the code path exists, but no mapper fills it until the element is named. AC1 pins the order with that input. It does not invent an element name.

## API: carry-forward and fail closed

`carryForwardStoredHearingLevel(stored, projected, tableAvailable)` lives in `noahClinicalUpsert.ts`, next to `upsertMeasureRow` (`:206`).

- Called inside `upsertMeasureRow` before the byte skip (`:277-283`).
- Called in `harvestNoahClinicalBatch` on the projection before `accountAudgPair` (`noahClinicalHarvest.ts:211-221`).
- So the NOAH ES write (`noahEsActionWrite.ts:130`), the KB import (`CdrNoahKbExportImportService.ts:202`), the live harvest, and the backfill all pass through it.

Rules when the table is unavailable:

- **Ear pairing:** by `earSide`, `stimulusOutput`, `transducer`, and `hearingInstrumentCondition`. That is the merge key used at `sunoNoahPrivateAudiogramProjections.ts:136-137`, plus transducer.
- **Point pairing:** by `frequencyHz` within a paired ear.
- **Copy:** only when raw `levelDb`, `levelUnit`, and the **full stored `conversion.lookup`** (frequency, transducer, and earphone model when present) all match. Then copy `hearingLevelDbConverted` and `conversion` onto the projected point. The point keeps its old table version. Count `audg_conversion_held`.
- **Mismatch:** any of those differ. Store the point as unconverted SPL with `conversionWithheld.reason: 'table_unavailable'`. Count `audg_conversion_downgraded`. The old hearing level is never copied onto a new raw value.
- **Two points at one frequency** on either side of the pair: no carry-forward for that frequency. Both points are stored unconverted, and each counts once in `audg_conversion_downgraded`. No tie-break.
- Never-converted points stay SPL.

When the table is available, the function does nothing. Projection already reconverted.

## Backfill

Same writer, same gate, same dry-run flag. No second writer and no prior-values table (`CdrHarvestService.ts:1137-1243`, gate `clinicalMeasuresBackfillGate.ts:118-130`).

New integer counts in `AudgBackfillCounts` (`audgBackfillAccounting.ts:3-20`), added to `clinicalMeasuresAudgSummaryCounts` (`clinicalMeasuresBackfillGate.ts:91-107`) under the same name on both runs:

- `audg_spl_converted` — projected ear tone points with a stored conversion
- `audg_spl_left_as_spl` — projected `spl` points with `conversionWithheld`
- `audg_table_version_changed` — paired points whose stored `conversion.tableVersion` differs from the projected one
- `audg_conversion_held`, `audg_conversion_downgraded` — from carry-forward

No count carries a level, a frequency, or a patient id.

**The unfinished outcome:** a run with `audg_conversion_held > 0` is not finished.

- Run status becomes `partial` even with zero patient failures (`CdrHarvestService.ts:1181-1187`).
- `fullPassCompletedAt` is not advanced. The merge at `:1189-1195` keeps the prior value.
- The dry run reports the same status and still writes no harvest state (`:1215-1222`).
- The operator re-runs after the table is in place.

Pre-QVR-71 rows have no `levelUnit`. They enter conversion only after the backfill re-projects them and stores a unit. They are never converted at read time.

## Speech-audibility chart in dB SPL

Applies to the three condition charts on the Bullseye viewer and the Simulator (`AsiAudiogramPanel`).

New pure builder in core-ui, `buildSpeechAudibilitySpl(conditionResult, unaidedResult)`, replacing `buildCountTheDots`'s HL output:

- Speech dots: per band, spread over `speechSplDb ± 15`, audible when at or above the disturbance level `speechSplDb + 15 − 30 × audibility`. This is the same rule as today (`asi-count-the-dots.ts:65-74`), with no RETSPL subtraction. Field `levelDbSpl`.
- Dashed better-ear line: the disturbance level in dB SPL.
- Thresholds: each ear's band `thresholdSplDb` from the server. Measured and estimated bands get different markers (from `band.source`). Missing bands are not drawn.
- Aided cards: the condition's own `thresholdSplDb` is the effective aided threshold, and the unaided `thresholdSplDb` from `conditions.unaided` is drawn as a reference series with its own legend label. This replaces passing the raw unaided `O`/`X` into every card.

New chart component `SpeechAudibilitySplChart` in `packages/core-ui/src/components/arrowSpeechIndex/`:

- Y axis labelled `Level (dB SPL)`, domain constant `SPEECH_AUDIBILITY_DB_SPL_DOMAIN`. Louder is up (SPLogram convention; SME confirms in Q11).
- X axis: the same log frequency axis as the audiogram.
- A value outside the domain is not silently pinned. It is drawn at the edge with an off-scale marker and listed in the screen-reader table with its real value.
- Screen-reader table columns: band, ear, threshold (dB SPL), speech range (dB SPL), audible dots.

Removed from core-ui: `THIRD_OCTAVE_RETSPL`, `retsplForFrequency` (`asi-count-the-dots.ts:5-25`, `:46-48`), the `speechDots` and `speechThresholdCurve` props of `AudiogramChart` (`audiogram-chart.tsx:48-51`, `:308-311`), `audiogram-speech-dots.tsx`, `AudiogramSpeechDot` / `AudiogramSpeechThresholdPoint` (`audg-data.ts:73-83`), and `clampAudiogramDbHl` (`audg-data.ts:113-116`; its only caller is the speech layer). The barrel exports in `audiogram/index.ts:30-38` and `arrowSpeechIndex/index.ts:3-12` change to match.

This supersedes QVR-68 D7 ("`AudiogramSpeechDotsLayer` is untouched") if QVR-68 has not shipped first. Q12 asks for the order.

## Card consistency

`ArrowSpeechIndexCard` (`arrow-speech-index-card.tsx`):

- The band grid shows threshold and speech level per band, each suffixed `dB SPL`, beside the existing source badge.
- Under the condition headline, from `audiogramLevelSources`: "N thresholds converted from dB SPL (ANSI S3.6-2025 / ISO 389-7:2019 / device)" and "N thresholds withheld (dB SPL, not convertible)". The source names come from the stored provenance via the API. The card holds no table.
- When `procedure.thresholdReference.verified` is false: "Hearing level is converted to SPL for this index with a reference table that is pending clinical verification." No Linear id in product text.

`AsiAudiogramPanel` info popover (`asi-audiogram-panel.tsx:146-160`) replaces the "SPL is labelled and left off the dB HL chart" paragraph with:

- the chart is in dB SPL
- which conversion source was used, and that a point stays SPL when no listed source covers it

The clinical audiogram (dialog, Bullseye audiogram card) keeps the dB HL axis. A converted point plots there at its stored hearing level. Its tooltip and screen-reader row name the source (`audiogram-nearest-tooltip.tsx:24-26`, `audiogram-chart.tsx:318-342`). `withheldLevelNote` and `withheldSplRows` (`audg-data.ts:284-335`) count only SPL points without a conversion.

## Readers covered

| Reader | Path | What changes |
| --- | --- | --- |
| Clinical audiogram chart | `toChartSeries` via `hearingLevelDb` | Converted points plot. Tooltip names source. |
| Bullseye audiogram map | `bullseyeMeasureExtract.ts:60-95` | Converted AC points enter the map through `hearingLevelDb`. No code change in the extractor. |
| `POST /api/bullseye/preview` | `bullseyeController.ts:125-182` → `bullseyeComputeLoad.ts:177` | Same map. Covered by the extractor test. |
| ASI maps | `asiMeasureExtract.ts:43-74` | Same function. Adds `audiogramLevelSources` counting. |
| SII offsets | `asiEngine.ts:158`, `siiEngine.ts:301`, `siiEngine.ts:339-340` | Unchanged math. Residual R-1. `thresholdReference` reported. |
| Speech-audibility charts | `AsiAudiogramPanel` | dB SPL from server values. No browser table. |
| ASI card | `ArrowSpeechIndexCard` | Units and provenance. |

`isAcScoringEar` (`audgDataV1.ts:186-192`) is unchanged. A converted sound-field point plots on the clinical chart and stays out of both score maps.

## Acceptance criteria

Ids go in the test title or an ancestor `describe`. Reverting the named change turns the test red (R10.1, R10.2). Expected values are literals from the stub table, not imported constants (R10.4). The stub table uses obviously invented offsets keyed at two frequencies only. It lives under `__tests__/fixtures/` and is never imported by production code.

| Id | Requirement | Test entry point | Fails when |
| --- | --- | --- | --- |
| QVR-75-AC1 | Device value wins. | `convertStimulusLevel.test.ts` — `QVR-75-AC1: device value wins over the S3.6 stub` | The S3.6 offset is used when a device value is present. |
| QVR-75-AC2 | AC `headphone`/`insert` uses S3.6. | same file — `QVR-75-AC2: air conduction uses the S3.6 stub` | The ISO stub is used for an AC point. |
| QVR-75-AC3 | Sound field uses ISO 389-7. | same file — `QVR-75-AC3: sound field uses the ISO stub` | The S3.6 stub is used for an SF point. |
| QVR-75-AC4 | Bone stays SPL, both signals. | same file — `QVR-75-AC4: bone stays spl for transducer bone and short token BC` | Either case is converted. |
| QVR-75-AC5 | A missing transducer or frequency stays SPL and out of both maps. | same file — `QVR-75-AC5: missing key stays spl`; `bullseyeMeasureExtract.test.ts` — `QVR-75-AC5: unconverted spl stays out of the bullseye map`; new `asiMeasureExtract.test.ts` — `QVR-75-AC5: unconverted spl stays out of the asi maps` | A neighbouring frequency is interpolated, another transducer is substituted, or the point enters a map. |
| QVR-75-AC6 | Raw `levelDb` and `levelUnit` stay byte-identical. | `sunoNoahHimsaProjections.test.ts` and `sunoNoahPrivateAudiogramProjections.test.ts` — `QVR-75-AC6: conversion leaves levelDb and levelUnit unchanged` | Conversion overwrites either field. |
| QVR-75-AC7 | Source, edition, table id and version, and lookup key are stored. | same two suites — `QVR-75-AC7: stores provenance on the converted point` | Any provenance field is dropped. |
| QVR-75-AC8 | Converted values reach both maps through `hearingLevelDb`. | `audgDataV1.test.ts` — `QVR-75-AC8: hearingLevelDb reads the stored converted value`; extractor suites | `hearingLevelDb` returns null for a converted point, or computes instead of reading. |
| QVR-75-AC9 | Chart and help text name the source. | `audg-data.test.ts` and new `asi-audiogram-panel.test.tsx` — `QVR-75-AC9: names the stored conversion source` | The tooltip, screen-reader row, or popover omits the source, or still says SPL is left off a dB HL chart. |
| QVR-75-AC10 | No reference table or RETSPL constant in core-ui or web. | `packages/core-ui/src/__tests__/reference-table-import-boundary.test.ts` and `apps/web/src/__tests__/reference-table-import-boundary.test.ts` — `QVR-75-AC10: holds no reference table` | Either tree imports `splConversion`, defines a RETSPL map, or reintroduces `THIRD_OCTAVE_RETSPL`. |
| QVR-75-AC11 | Loader rejects unknown keys and fails closed. | `referenceTable.test.ts` — `QVR-75-AC11: rejects unknown edition, transducer, frequency, and key`; `QVR-75-AC11: missing file or hash mismatch turns conversion off` | An unknown key parses, or a bad hash yields a table. |
| QVR-75-AC12 | Backfill counts are integers and match the rows. | `audgBackfillAccounting.test.ts` — `QVR-75-AC12: converted, left-as-spl, and changed-version counts match the rows` | A count is non-integer, off by one, or carries a level. |
| QVR-75-AC13 | The unfinished outcome is asserted. | `clinicalMeasuresBackfill.test.ts` — `QVR-75-AC13: held conversions leave the run partial and the full-pass marker unchanged` | Status is `succeeded`, or `fullPassCompletedAt` advances, with `audg_conversion_held > 0`. |
| QVR-75-AC14 | Carry-forward uses the stored lookup key, pairs by ear and frequency, and defines two points at one frequency. | `noahClinicalUpsert.rank.test.ts` — `QVR-75-AC14: carries forward only on matching raw level, unit, and lookup key`, `QVR-75-AC14: two points at one frequency are stored unconverted`; `noahClinicalHarvest.test.ts` — `QVR-75-AC14: dry run and write agree when the table is unavailable`; `noahEsActionLocator.test.ts` — `QVR-75-AC14: noah es write keeps a matching conversion when the table is unavailable` | A match is cleared, an old level lands on a new raw value or a different earphone model, or dry-run bytes differ from written bytes. |
| QVR-75-AC15 | Pre-QVR-71 rows with no unit are never converted. | `applySplConversion.test.ts` — `QVR-75-AC15: a point with no levelUnit is untouched` | A unitless point gains conversion keys. |
| QVR-75-AC16 | Speech-audibility charts plot server SPL values with no browser conversion. | new `speech-audibility-spl.test.ts` — `QVR-75-AC16: dots, disturbance line, and thresholds equal the server dB SPL values` | Any plotted Y differs from `speechSplDb`, the disturbance formula, or `thresholdSplDb`. |
| QVR-75-AC17 | The audible-dot fraction still equals band audibility. | same file — `QVR-75-AC17: audible fraction tracks audibility` | The SPL change shifts audibility. |
| QVR-75-AC18 | Off-scale values are marked, not silently pinned. | same file — `QVR-75-AC18: an out-of-domain value is flagged and listed at its real level` | A value is clamped with no marker or listed at the clamped level. |
| QVR-75-AC19 | Aided cards show the aided threshold and a labelled unaided reference. | `asi-audiogram-panel.test.tsx` — `QVR-75-AC19: aided card draws condition thresholds and the unaided reference` | An aided card draws only raw unaided `O`/`X`. |
| QVR-75-AC20 | The ASI card shows dB SPL units and conversion counts. | new `arrow-speech-index-card.test.tsx` — `QVR-75-AC20: band levels carry dB SPL and provenance counts render` | A unit or a count is missing, or the unverified-reference note is absent when `verified` is false. |
| QVR-75-AC21 | Deploy order. | **Release check, not a test.** The implementation pull request body and the tag message state web before API. | — |

**Later gate (not this card's done bar):** golden tests against the published S3.6-2025 and ISO 389-7:2019 values. They arrive with the licensed table in its own pull request, an SME reviews them, and they stay blocked until the written software-use grant exists.

## Coverage

90% statements, branches, functions, and lines, `perFile: true`. Thresholds never move down (R9.3, R10.3).

- `apps/api/vitest.config.ts:38-45`: add the three `splConversion` modules and the carry-forward module if it is split out.
- `packages/core-ui/vitest.config.ts:14-18`: add the SPL builder and `SpeechAudibilitySplChart`.
- `packages/types/vitest.config.ts`: `audgDataV1.ts` is already listed; extend its tests.

## Docs

Update, then run `pnpm updocs`. Each page is on the operator-docs manifest (`apps/api/src/operatorDocs/manifest.ts:94-117`, `:160-165`).

- `docs/noah-clinical-measures.md` §6.1 — replace `:116` ("A later conversion extends `hearingLevelDb`") with: the conversion order, the stored provenance, bone stays SPL, a missing key stays SPL, the table is off until a reviewed table exists, and the new backfill counts and the unfinished outcome.
- `docs/arrow-speech-index-clinical.md` — `:54` and `:62-70`: the speech-audibility charts are in dB SPL, the "dots on the −10 dB HL line" section is removed, which conversion source was used, and when a threshold stays SPL.
- `docs/arrow-speech-index-engineering.md` — `:130-147`: the count-the-dots section describes the SPL builder. The plot-floor clamping section is removed. The browser holds no RETSPL.
- `docs/bullseye-clinical.md` — `:57`: converted SPL thresholds appear in the audiogram map with their source.

Operator docs do not link to this plan, `AGENTS.md`, or Linear.

## Deploy order

No migration. No feature flag. No backfill run in the implementation pull request.

1. **Web image.** Schema keys, tolerant parse, `hearingLevelDb` reading the stored value, the SPL speech-audibility chart, and the card. The chart uses `thresholdSplDb` and `speechSplDb`, which already exist, so it works against the current API. Provenance counts render only when present.
2. **API image**, only after step 1 is serving. Conversion module (off: hash pin is `null`), carry-forward, counts, and `audiogramLevelSources` / `thresholdReference`.
3. Later, after a written grant: the table pull request, which Mark merges. Then the gated backfill (dry run, then Mark's go).

If the API image ships first, an old web image reads converted points as withheld SPL. That is safe but stale. The old chart keeps the HL-clamped dots.

## Attack surface

- No new route, guard, or PHI surface. The fields ride the existing PHI-gated responses (`routes/cdr.ts:66`, `routes/bullseye.ts:21-22`, `routes/arrowSpeechIndex.ts:13`). `canAccessPhi === false` still omits `measures[].data` (`cdrPatientController.ts:363`).
- No level, frequency, patient id, or vendor token in logs, audit `details`, or backfill summaries. The loader logs a failure category only.
- The table is never sent to a browser (AC10). The response carries only the table id and a `verified` flag.
- ISO 389-7 §7(b): agents never read, transcribe, or restate either standard. A person keys real values from the purchased copy into the private file or the Mark-merged module.

## Residuals

- **R-1.** The ASI engine converts HL back to SPL with the speech-index tables (`siiEngine.ts:339-340`, `asiEngine.ts:158`), not with the S3.6 table used at ingest. A converted point therefore round-trips through two reference families. This card makes the gap visible (`thresholdReference`, card note) and keeps it server-side. QVR-107 AC7 closes it.
- **R-2.** The ASI compute route writes no audit event (QVR-92). Unchanged here.

## Open questions and blockers

Not resolved by this plan.

1. **QVR-88.** Do real HIMSA records arrive as SPL at all, and do they name the earphone model? Is the licensed Format 100 Test Audiogram SPL? If no SPL arrives, the conversion half may close.
2. **Earphone model key.** The transducer enum is `headphone`, `insert`, `bone`, `sound_field` only (`audgDataV1.ts:9`). S3.6 values depend on the earphone and coupler. Which element would carry the model?
3. **ISO 389-7 listening condition.** Free field or diffuse field, monaural or binaural. Until named, an SF point has no lookup key and stays SPL.
4. **Does S3.6-2025 have its own sound-field table?** If so, AC3's source may change.
5. **Licensing.** Written software-use permission for ANSI/ASA S3.6-2025 and ISO 389-7:2019, and agent-ingestion permission (ISO §7(b)). Nothing in the repo records either.
6. **Backfill gate.** Does the operator-UI confirmation path (`clinicalMeasuresBackfillGate.ts:127`, `uiConfirmed`) also need Mark's go for this rewrite?
7. **HIMSA id numbering** between QVR-61 (HIMSA01–31 seeds) and QVR-88 (HIMSA01–04 become licensed records; new records take HIMSA32–58). Any fixture reference waits for that mapping to land.
8. **Conflict with Mark's rulings.** On 2026-10-20 Mark said "never building medical software against made up standards" and "never official reference data" in synthetic form. The QVR-88 ruling says agents may use licensed products Arrow bought. This plan follows the stub-only instruction for its tests. Mark decides how the two fit.
9. **`SF` stimulus with a non-`sound_field` transducer**, or the reverse. This plan stores it as SPL with `sf_transducer_mismatch`. Confirm.
10. **Should the clinical audiogram itself move to dB SPL** (dialog, Bullseye audiogram card, measurements table row `BullseyeMeasurementsTable.tsx:72`)? This plan keeps it in dB HL (D12).
11. **SPL chart orientation and domain.** Louder up and a fixed domain are proposed. An SME confirms.
12. **Order with QVR-68.** QVR-68 D7 keeps `AudiogramSpeechDotsLayer`. This plan deletes it. Which ships first?
13. **Uncomfortable-level and speech points** are not converted (no unit on speech points). Confirm they stay out.

## Out of scope

Real table values. Opening or parsing licensed pack files. Re-keying the ASI tables (QVR-107). The ASI audit gap (QVR-92). Scoring formulas and `isAcScoringEar`. A second backfill writer or prior-values table. `platform_setting`. A native format 100/200 parser. Speech-point units. Any Python.

## Left to a human

Merging this plan, merging the implementation, the table pull request, the backfill go, and tagging are Mark's. The person who tags copies the deploy order into the tag message.
