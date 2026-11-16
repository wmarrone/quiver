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
  - QVR-75-AC22
  - QVR-75-AC23
  - QVR-75-AC24
  - QVR-75-AC25
---

# QVR-75 — Audiogram SPL-to-HL conversion and consistent SPL speech-audibility visuals

Plan only. No application code, tests, or migrations in this change.

Checked against master `a00a852f9fdda76278394741f0d32e871e3bb564` (merge of PR #124). Every file and line cited below was re-read on that SHA. QVR-108 (ingest guard and gitleaks) is on master.

The research brief `docs/research/QVR-75.md` is **not** on master. It was read from commit `94f8fc16` (branch `cursor/qvr-75-spl-hl-research-11d2`, merged into `feature/noah-cert-prep-2026` via `1e62f50b`, formerly PR #45). The brief was measured on an older master where the interim SPL labelling was still open PR 42. That labelling is now on master (QVR-71). Where the brief cites "on that branch", this plan cites the master line instead.

**This plan is conditional on QVR-88.** If the licensed HIMSA records show that SPL audiograms do not arrive at all, the conversion half of this card may close. The visual-consistency half (sections "Speech-audibility chart in dB SPL" and "Card consistency") stands on its own, because it fixes how existing hearing-level data is drawn.

**Revision R2.** Folds in plan R1: Bob M1 (the conversion formula and literal-value tests), Blackhat BH75P-1 (no converted value without provenance), BH75P-2 (no default earphone), BH75P-3 (licensing gates before build), and BH75P-5 (units and provenance on every surface). BH75P-4 (Mark's own confirmation of the visual scope) and BH75P-6 (reference data already on master) need no plan text change. They are listed under open questions and residuals.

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
| D2 | One pure function, `convertStimulusLevel(point, earContext, table)`. It returns `{ value, conversion }` or `{ leftAsSpl, reason }`. It reads no request and writes no log. Controllers, extractors, and the chart never compute. **Formula:** for a table source, `hearingLevelDbConverted = levelDb + offsetDb`, where `offsetDb = lookupOffsetDb(table, conversion.lookup)` is the signed table entry for the stored lookup key. For a device source, `hearingLevelDbConverted = deviceHearingLevelDb` and no offset applies. No rounding in the converter; display rounds. The stored lookup key must reproduce the raw level: `levelDb === hearingLevelDbConverted − lookupOffsetDb(table, conversion.lookup)`. | Bob on PR 45, item 3. R3.4. Bob plan R1 M1. |
| D3 | Order inside that function: (1) a device value the parser actually reads, (2) bone stays SPL, (3) AC on `headphone` or `insert` uses ANSI S3.6-2025, (4) SF uses ISO 389-7:2019, (5) anything else stays SPL. No interpolation, no substitute transducer, no silent default. **No default earphone:** where the edition's table is keyed by earphone or coupler model for that transducer and the point names none, the point stays SPL with `missing_earphone_model`. The converter never chooses a model. | Card (Mark agreed). BH-71-1. Blackhat plan R1 BH75P-2. |
| D4 | A point is bone when `stimulusOutput` is `BC` **or** `transducer` is `bone`. The short token `BC` sets no transducer (`stimulusSignalOutput.ts:79-82`), so transducer alone would miss it. | Brief §5. |
| D5 | `hearingLevelDb` returns a converted value only when `levelUnit` is `spl` and both `hearingLevelDbConverted` and a schema-valid `conversion` are present. One without the other reads as withheld SPL. It never takes a table. `@quiver/types` holds no table, only the closed enums of source and edition names. | PR 45 design. Blackhat plan R1 BH75P-1. |
| D6 | Stored provenance per converted point: source and edition from closed enums, table id, table version, and the lookup key (frequency, transducer, optional earphone model). | Card. Blackhat R-3. BH75P-1. |
| D7 | Table home now: invented stub only, under `__tests__/fixtures/`, never imported by a production module, with the pinned hash `null`. After a grant: either a versioned API module outside `@quiver/types` merged by Mark, or a private encrypted file with a pinned SHA-256. Real values never appear in Linear, PR text, agent chats, or repo history before the written grant. Mark answers Q8 on the card before implementation starts. | Blackhat table-home ruling. BH75P-3. |
| D8 | Table missing or hash mismatch means conversion is off. Harvest and backfill must not revert a converted row (carry-forward, D11). | Bob send-back C. |
| D9 | Recompute only through the existing gated clinical-measures backfill. A deploy alone changes no stored value. Rows from before QVR-71 (no `levelUnit`) are never converted. | Bob on PR 45, item 2. |
| D10 | Speech-audibility charts on the Bullseye page and the Simulator plot in **dB SPL**, using SPL numbers the server already computed. The browser never converts between HL and SPL. | Thomas, 2026-11-16. Card done-when (visuals consistent with data). |
| D11 | `carryForwardStoredHearingLevel` runs before the byte skip in `upsertMeasureRow` and before `accountAudgPair` in the harvest, so the dry run and the write see the same bytes. | Brief AC-12. |
| D12 | The clinical audiogram chart (dialog, Bullseye audiogram card, measurements table row) stays in dB HL. It is the clinical audiogram, and this card's purpose is to put converted SPL points onto it. Converted points carry a distinct marker and a "converted from dB SPL" legend entry there and in the measurements table. Every chart keeps an explicit unit label. Moving the clinical chart is open question Q10. | This plan. BH75P-5. |
| D13 | Delete `THIRD_OCTAVE_RETSPL`, `retsplForFrequency`, and the HL path for speech dots from core-ui. The SPL chart needs no RETSPL in the browser. | PR 45 AC-8. QVR-107 AC1. |
| D14 | Web image before API image. A release check, not a test. | Card. |
| D15 | No new route, no new `packages/api-client` method, no feature key, no migration. New fields are optional keys inside the existing AUDG `data` JSON and optional fields on the existing ASI response. | Done bar: explicit API-only note. |

## Data model

### AUDG tone point (`packages/types/src/audiogram/audgDataV1.ts:78-95`)

Optional keys beside `levelDb` and `levelUnit`:

- `hearingLevelDbConverted?: number` — finite only. Present only when `levelUnit` is `spl`.
- `conversion?` — `.strict()` discriminated union on `source`. Source and edition are closed enums (`AUDG_CONVERSION_SOURCES`, `AUDG_CONVERSION_EDITIONS` in `@quiver/types`). The API loader imports the same enums, so a stored row cannot name a standard the loader does not know.
  - `{ source: 'ansi_s3_6'; edition: 'ansi_s3_6_2025'; tableId; tableVersion; lookup: { frequencyHz; transducer: 'headphone' | 'insert'; earphoneModel? } }`
  - `{ source: 'iso_389_7'; edition: 'iso_389_7_2019'; tableId; tableVersion; lookup: { frequencyHz; transducer: 'sound_field' } }`
  - `{ source: 'device'; lookup: { frequencyHz; transducer } }` — no edition or table fields.
  - `tableId`, `tableVersion`, and `earphoneModel` are bounded tokens (`^[a-z0-9_.-]{1,64}$`), never free text.
- `conversionWithheld?: { reason: 'bone' | 'missing_transducer' | 'missing_frequency' | 'missing_earphone_model' | 'missing_edition' | 'stimulus_not_convertible' | 'sf_transducer_mismatch' | 'table_unavailable' }` — `.strict()`.

**The pair rule (no converted value without provenance).** `hearingLevelDbConverted` and `conversion` are a pair. Both require `levelUnit === 'spl'`. `conversionWithheld` is exclusive with them.

- **Read side.** A point-level preprocess inside `audgDataV1Schema` drops both keys when either is missing, invalid, or present on a non-`spl` point. The point then reads as withheld SPL. The preprocess is in the shared schema, not only in core-ui. The API extractors parse the whole document strictly (`bullseyeMeasureExtract.ts:50-53`, `asiMeasureExtract.ts:28-31`). If the check were only a rule that fails the document, one corrupted point would drop the whole audiogram.
- **Write side.** `applySplConversion` validates its output with a strict write schema that rejects a lone half. So the writer can never produce one.
- **Function.** `hearingLevelDb` re-checks the pair itself (`audgToneConversionSchema.safeParse`), so a caller that bypasses the schema still gets null.

`hearingLevelDb` (`:198-218`) becomes:

- absent or `hl`: raw `levelDb` (unchanged)
- `spl` with a finite `hearingLevelDbConverted` **and** a schema-valid `conversion`: that value
- `spl` otherwise, and `unknown`: null (unchanged)

The switch stays exhaustive (R3.6). The comment at `:196` changes to say the function reads a stored value and never converts.

`tolerateTonePoint` (`audg-data.ts:146-155`) keeps the same rule as the shared preprocess: it drops the pair together and drops an unparseable `conversionWithheld`, so one bad point never rejects the document. "Withheld" everywhere (`withheldSplRows`, `audiogramLevelSources.withheldSpl`) means an `spl` point with no valid pair, so a dropped pair is counted as withheld.

### ASI response (`packages/types/src/api/arrowSpeechIndex.ts`)

Optional, additive:

- `ArrowSpeechIndexPreviewResponse.audiogramLevelSources?: { measuredHl: number; convertedFromSpl: { device: number; ansi_s3_6: number; iso_389_7: number }; withheldSpl: number; withheldUnknown: number }` — integer counts of AC scoring-ear threshold points the extractor saw. No levels.
- `ArrowSpeechIndexProcedure.thresholdReference?: { tableId: string; verified: boolean }` — names the HL→SPL table the engine used, so the card can say when it is unverified (residual R-1).

Band `thresholdSplDb` and `speechSplDb` already exist (`:24-35`) and are what the SPL chart plots.

## API: conversion

New module `apps/api/src/cdr/audiogram/splConversion/`:

- `convertStimulusLevel.ts` — the pure function in D2 and D3. It reads `stimulusOutput`, `transducer`, and the frequency off the point and the ear. It builds the lookup key from edition, transducer, and frequency, plus the earphone model when the table keys on it. A missing key returns `leftAsSpl` with the matching reason. It also exports `lookupOffsetDb(table, lookup)`, which returns the signed offset or null and is the only way the module reads an offset.
  - **Contract.** `hearingLevelDbConverted = levelDb + lookupOffsetDb(table, lookup)` for table sources. `hearingLevelDbConverted = deviceHearingLevelDb` for a device source. The table stores each entry as the signed amount added to raw dB SPL to give dB HL. The loader schema's doc comment states that sign. The person who keys real values follows it, and the later golden tests check it.
  - **Earphone model.** For each edition and transducer, the table declares `keyedBy: 'frequency' | 'frequency_and_earphone_model'`. When it is model-keyed and the point has no `earphoneModel`, the result is `leftAsSpl` with `missing_earphone_model`. The function never picks the first, the only, or a "typical" model row.
- `referenceTable.ts` — Zod schema (`.strict()` at every level, closed transducer and edition enums shared with `@quiver/types`, finite numbers only, `earphoneModel` required on every row of a model-keyed section), the SHA-256 check, and `loadAudgReferenceTable()`. The pinned hash is the exported constant `AUDG_REFERENCE_TABLE_SHA256`. It is `null` on this card, so production conversion is off until a grant exists and Mark merges the table pull request. The file path comes from `config/env.ts` (R6.1). A missing path, missing file, hash mismatch, or schema failure all return `null`, which means off. The loader logs only the failure category, never a value.
- `applySplConversion.ts` — walks `audg.ears[].tonePoints`. For each point whose `levelUnit` is `spl`, it calls `convertStimulusLevel` and writes the D6 keys. `hl`, `unknown`, and absent points are untouched. `uncomfortableLevel` sections are out of scope (Q7).

Single call site: the AUDG case of `buildMeasureCaptureFromClinicalAction` (`sunoPatientMeasureProjections.ts:94-117`), after `enrichAudgFromPrivateBlob`. That one function feeds Suno harvest, NOAH ES (`noahEsActionProject.ts:30`), and the KB import (`noahClinicalUpsert.ts:418`). The table is read from the boot-loaded singleton. Tests pass the stub table directly to `convertStimulusLevel` and `applySplConversion`.

Device values (D3 step 1): no HIMSA or private-blob element is read today (brief question 3). The function takes an optional `deviceHearingLevelDb` on the point context and the code path exists, but no mapper fills it until the element is named. AC1 pins the order with that input. It does not invent an element name.

### Stub table and worked examples

The stub lives at `apps/api/src/cdr/audiogram/splConversion/__tests__/fixtures/stubReferenceTable.ts`. Its offsets are obviously invented: whole numbers with repeated digits, keyed at two frequencies only. They are not, and do not resemble, any published value. Its edition names are the real enum members so the loader schema accepts it. Its `tableId` is `stub_not_a_standard`.

| Section (invented) | Keyed by | 1000 Hz | 4000 Hz |
| --- | --- | --- | --- |
| `ansi_s3_6_2025` / `headphone` / model `stub-earphone-a` | frequency and earphone model | −11 | −22 |
| `ansi_s3_6_2025` / `insert` | frequency | −33 | −44 |
| `iso_389_7_2019` / `sound_field` | frequency | −55 | −66 |

Worked examples, which the AC22 tests use as literals:

- headphone, model `stub-earphone-a`, 1000 Hz, `levelDb` 70 dB SPL: 70 + (−11) = **59** dB HL
- the same, at 4000 Hz: 70 + (−22) = **48** dB HL. This catches a frequency key swap.
- insert, 4000 Hz, 70 dB SPL: **26** dB HL
- sound field, 1000 Hz, 80 dB SPL: **25** dB HL
- a device value of 42 with stub offsets present: **42**, `source: 'device'`
- round trip: 59 − `lookupOffsetDb(stub, storedLookup)` = **70**, the original raw SPL

A flipped sign gives 81, a skipped offset gives 70, and the wrong frequency gives 48 in place of 59. Each of those fails a literal assertion, even when `conversion.source` is right.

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

**Reference applied.** The run summary (`backfillMeta`, `CdrHarvestService.ts:1167-1179`) gains `audgConversionReference: { edition, tableId, tableVersion } | null`. It names the loaded table, and it is `null` when conversion is off. It sits beside the counts, not inside `clinicalMeasuresAudgSummaryCounts`, because that record is numbers only. It holds no table values and no levels. It goes into the same summary JSON, so no migration is needed.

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

The clinical audiogram (dialog, Bullseye audiogram card) keeps the dB HL axis and its explicit `Intensity (dB HL)` label.

- A converted point plots there at its stored hearing level.
- It uses a distinct marker: the ear's symbol with an added ring. `toChartSeries` sets `converted: true` on the series point from the stored `conversion`.
- When at least one converted point is drawn, a legend entry "converted from dB SPL" appears.
- Its tooltip and screen-reader row name the source (`audiogram-nearest-tooltip.tsx:24-26`, `audiogram-chart.tsx:318-342`).
- `withheldLevelNote` and `withheldSplRows` (`audg-data.ts:284-335`) count `spl` points without a valid pair.

**Measurements table.** In `BullseyeMeasurementsTable`, the `Audiogram (dB HL)` row (`BullseyeMeasurementsTable.tsx:72`) marks converted cells the same way: a ring glyph plus an accessible label "converted from dB SPL (source)". The table's cell data is a plain number map, so the marking comes from a new optional `audiogramConverted?: Record<ear, Record<frequency, AudgConversionSource>>` on `BullseyeComputeResponse.measurements` (`packages/types/src/api/bullseye.ts:102-112`). `bullseyeMeasureExtract` fills it from the stored `conversion`. It holds source names only, no levels beyond those the map already carries.

**Units.** Every chart has an explicit unit label: the clinical chart in dB HL, and the speech-audibility chart in dB SPL. The AC9 and AC16 tests assert the label text.

## Readers covered

| Reader | Path | What changes |
| --- | --- | --- |
| Clinical audiogram chart | `toChartSeries` via `hearingLevelDb` | Converted points plot with the converted marker and legend entry. Tooltip names source. |
| Measurements table | `BullseyeMeasurementsTable.tsx:72` | Converted cells are marked from `audiogramConverted`. |
| Bullseye audiogram map | `bullseyeMeasureExtract.ts:60-95` | Converted AC points enter the map through `hearingLevelDb`. No code change in the extractor. |
| `POST /api/bullseye/preview` | `bullseyeController.ts:125-182` → `bullseyeComputeLoad.ts:177` | Same map. Covered by the extractor test. |
| ASI maps | `asiMeasureExtract.ts:43-74` | Same function. Adds `audiogramLevelSources` counting. |
| SII offsets | `asiEngine.ts:158`, `siiEngine.ts:301`, `siiEngine.ts:339-340` | Unchanged math. Residual R-1. `thresholdReference` reported. |
| Speech-audibility charts | `AsiAudiogramPanel` | dB SPL from server values. No browser table. |
| ASI card | `ArrowSpeechIndexCard` | Units and provenance. |

`isAcScoringEar` (`audgDataV1.ts:186-192`) is unchanged. A converted sound-field point plots on the clinical chart and stays out of both score maps.

## Acceptance criteria

Ids go in the test title or an ancestor `describe`. Reverting the named change turns the test red (R10.1, R10.2). Expected values are literals from the stub table ("Stub table and worked examples"), not imported constants (R10.4). The stub lives under `__tests__/fixtures/` and is never imported by production code (AC24). A test that checks only `conversion.source` does not satisfy a conversion AC. Each conversion AC also asserts the literal number.

| Id | Requirement | Test entry point | Fails when |
| --- | --- | --- | --- |
| QVR-75-AC1 | Device value wins. | `convertStimulusLevel.test.ts` — `QVR-75-AC1: device value wins over the S3.6 stub` | The S3.6 offset is used when a device value is present. |
| QVR-75-AC2 | AC `headphone`/`insert` uses S3.6. | same file — `QVR-75-AC2: air conduction uses the S3.6 stub` (asserts the insert 4000 Hz literal 26 and `source: 'ansi_s3_6'`) | The ISO stub is used for an AC point, or the value is not 26. |
| QVR-75-AC3 | Sound field uses ISO 389-7. | same file — `QVR-75-AC3: sound field uses the ISO stub` (asserts the literal 25 and `source: 'iso_389_7'`) | The S3.6 stub is used for an SF point, or the value is not 25. |
| QVR-75-AC4 | Bone stays SPL, both signals. | same file — `QVR-75-AC4: bone stays spl for transducer bone and short token BC` | Either case is converted. |
| QVR-75-AC5 | A missing transducer, frequency, or required earphone model stays SPL and out of both maps. | same file — `QVR-75-AC5: missing key stays spl`, `QVR-75-AC5: headphone point with no earphone model stays spl when the table is model-keyed` (expects `missing_earphone_model` and no `hearingLevelDbConverted`); `bullseyeMeasureExtract.test.ts` — `QVR-75-AC5: unconverted spl stays out of the bullseye map`; new `asiMeasureExtract.test.ts` — `QVR-75-AC5: unconverted spl stays out of the asi maps` | A neighbouring frequency is interpolated, another transducer or a default earphone model is substituted, or the point enters a map. |
| QVR-75-AC6 | Raw `levelDb` and `levelUnit` stay byte-identical. | `sunoNoahHimsaProjections.test.ts` and `sunoNoahPrivateAudiogramProjections.test.ts` — `QVR-75-AC6: conversion leaves levelDb and levelUnit unchanged` | Conversion overwrites either field. |
| QVR-75-AC7 | Source, edition, table id and version, and lookup key are stored. | same two suites — `QVR-75-AC7: stores provenance on the converted point` | Any provenance field is dropped. |
| QVR-75-AC8 | Converted values reach both maps through `hearingLevelDb`, only with a valid pair. | `audgDataV1.test.ts` — `QVR-75-AC8: hearingLevelDb reads the stored converted value`, `QVR-75-AC8: a converted number without conversion reads as null`; extractor suites | `hearingLevelDb` returns null for a valid converted point, returns a value for a lone half, or computes instead of reading. |
| QVR-75-AC9 | The clinical chart and help text name the source, mark converted points, and label the unit. | `audg-data.test.ts`, `audiogram-chart.test.tsx`, and new `asi-audiogram-panel.test.tsx` — `QVR-75-AC9: names the stored conversion source`, `QVR-75-AC9: converted points use the converted marker and the "converted from dB SPL" legend entry`, `QVR-75-AC9: clinical chart axis reads Intensity (dB HL)` | The tooltip, screen-reader row, or popover omits the source; a converted point uses the plain symbol or the legend entry is missing; the unit label is missing or wrong; or the popover still says SPL is left off a dB HL chart. |
| QVR-75-AC10 | No reference table or RETSPL constant in core-ui or web. | `packages/core-ui/src/__tests__/reference-table-import-boundary.test.ts` and `apps/web/src/__tests__/reference-table-import-boundary.test.ts` — `QVR-75-AC10: holds no reference table` | Either tree imports `splConversion`, defines a RETSPL map, or reintroduces `THIRD_OCTAVE_RETSPL`. |
| QVR-75-AC11 | Loader rejects unknown keys and fails closed. | `referenceTable.test.ts` — `QVR-75-AC11: rejects unknown edition, transducer, frequency, and key`; `QVR-75-AC11: missing file or hash mismatch turns conversion off` | An unknown key parses, or a bad hash yields a table. |
| QVR-75-AC12 | Backfill counts are integers and match the rows. The summary names the reference applied. | `audgBackfillAccounting.test.ts` — `QVR-75-AC12: converted, left-as-spl, and changed-version counts match the rows`; `clinicalMeasuresBackfill.test.ts` — `QVR-75-AC12: summary records edition, table id, and version and no values` | A count is non-integer, off by one, or carries a level; `audgConversionReference` is missing, or carries any number other than those identifiers. |
| QVR-75-AC13 | The unfinished outcome is asserted. | `clinicalMeasuresBackfill.test.ts` — `QVR-75-AC13: held conversions leave the run partial and the full-pass marker unchanged` | Status is `succeeded`, or `fullPassCompletedAt` advances, with `audg_conversion_held > 0`. |
| QVR-75-AC14 | Carry-forward uses the stored lookup key, pairs by ear and frequency, and defines two points at one frequency. | `noahClinicalUpsert.rank.test.ts` — `QVR-75-AC14: carries forward only on matching raw level, unit, and lookup key`, `QVR-75-AC14: two points at one frequency are stored unconverted`; `noahClinicalHarvest.test.ts` — `QVR-75-AC14: dry run and write agree when the table is unavailable`; `noahEsActionLocator.test.ts` — `QVR-75-AC14: noah es write keeps a matching conversion when the table is unavailable` | A match is cleared, an old level lands on a new raw value or a different earphone model, or dry-run bytes differ from written bytes. |
| QVR-75-AC15 | Pre-QVR-71 rows with no unit are never converted. | `applySplConversion.test.ts` — `QVR-75-AC15: a point with no levelUnit is untouched` | A unitless point gains conversion keys. |
| QVR-75-AC16 | Speech-audibility charts plot server SPL values with no browser conversion, under an explicit dB SPL label. | new `speech-audibility-spl.test.ts` — `QVR-75-AC16: dots, disturbance line, and thresholds equal the server dB SPL values`; new `speech-audibility-spl-chart.test.tsx` — `QVR-75-AC16: axis reads Level (dB SPL)` | Any plotted Y differs from `speechSplDb`, the disturbance formula, or `thresholdSplDb`; or the unit label is missing or says dB HL. |
| QVR-75-AC17 | The audible-dot fraction still equals band audibility. | same file — `QVR-75-AC17: audible fraction tracks audibility` | The SPL change shifts audibility. |
| QVR-75-AC18 | Off-scale values are marked, not silently pinned. | same file — `QVR-75-AC18: an out-of-domain value is flagged and listed at its real level` | A value is clamped with no marker or listed at the clamped level. |
| QVR-75-AC19 | Aided cards show the aided threshold and a labelled unaided reference. | `asi-audiogram-panel.test.tsx` — `QVR-75-AC19: aided card draws condition thresholds and the unaided reference` | An aided card draws only raw unaided `O`/`X`. |
| QVR-75-AC20 | The ASI card shows dB SPL units and conversion counts. | new `arrow-speech-index-card.test.tsx` — `QVR-75-AC20: band levels carry dB SPL and provenance counts render` | A unit or a count is missing, or the unverified-reference note is absent when `verified` is false. |
| QVR-75-AC21 | Deploy order. | **Release check, not a test.** The implementation pull request body and the tag message state web before API. | — |
| QVR-75-AC22 | The conversion arithmetic is exact, and the stored lookup key reproduces the raw SPL. | `convertStimulusLevel.test.ts` — `QVR-75-AC22: headphone stub-earphone-a 1000 Hz 70 dB SPL converts to 59 dB HL`, `QVR-75-AC22: headphone stub-earphone-a 4000 Hz 70 dB SPL converts to 48 dB HL`, `QVR-75-AC22: device value 42 is stored as 42`, `QVR-75-AC22: same-table round trip recovers the raw SPL from the stored lookup key` | The offset is subtracted, skipped, or taken from another frequency, so a number differs from the literal even though `conversion.source` is right; or the round trip does not give back 70. |
| QVR-75-AC23 | A corrupted `conversion` reads as null and is counted as withheld. | `audgDataV1.test.ts` — `QVR-75-AC23: corrupted conversion drops the pair and the document still parses`; `audg-data.test.ts` — `QVR-75-AC23: corrupted conversion is listed as withheld spl`; `asiMeasureExtract.test.ts` — `QVR-75-AC23: corrupted conversion counts in withheldSpl` | A lone `hearingLevelDbConverted` survives the parse, the whole document is rejected, an unknown `source` or `edition` parses, or the point is not counted as withheld. |
| QVR-75-AC24 | The stub stays in test fixtures, and conversion is off in production. | `apps/api/src/cdr/audiogram/splConversion/__tests__/stubTableBoundary.test.ts` — `QVR-75-AC24: no production module imports the stub fixture`, `QVR-75-AC24: pinned reference table hash is null` | A non-test file under `apps/api/src`, `packages/`, or `apps/web/src` imports `__tests__/fixtures/stubReferenceTable`, or `AUDG_REFERENCE_TABLE_SHA256` is not `null`. |
| QVR-75-AC25 | The measurements table marks converted audiogram cells. | `apps/web/src/components/bullseye/__tests__/BullseyeMeasurementsTable.test.tsx` — `QVR-75-AC25: converted audiogram cells carry the converted marker and label`; `bullseyeMeasureExtract.test.ts` — `QVR-75-AC25: audiogramConverted names the source per cell` | A converted cell renders like a measured one, or `audiogramConverted` is missing or wrong for that cell. |

**Later gate (not this card's done bar):** golden tests against the published S3.6-2025 and ISO 389-7:2019 values. They arrive with the licensed table in its own pull request, an SME reviews them, and they stay blocked until the written software-use grant exists.

## Coverage

90% statements, branches, functions, and lines, `perFile: true`. Thresholds never move down (R9.3, R10.3).

- `apps/api/vitest.config.ts:38-45`: add the three `splConversion` modules and the carry-forward module if it is split out.
- `packages/core-ui/vitest.config.ts:14-18`: add the SPL builder and `SpeechAudibilitySplChart`.
- `packages/types/vitest.config.ts`: `audgDataV1.ts` is already listed; extend its tests for the pair preprocess and the closed enums.
- `apps/web`: `BullseyeMeasurementsTable.tsx` gains the AC25 suite.

## Docs

Update, then run `pnpm updocs`. Each page is on the operator-docs manifest (`apps/api/src/operatorDocs/manifest.ts:94-117`, `:160-165`).

- `docs/noah-clinical-measures.md` §6.1 — replace `:116` ("A later conversion extends `hearingLevelDb`") with: the conversion order, the stored provenance, bone stays SPL, a missing key stays SPL (including a missing earphone model on a model-keyed table), a converted value is shown only with its provenance, the table is off until a reviewed table exists, the new backfill counts, the `audgConversionReference` summary field, and the unfinished outcome.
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
- **R-3.** The two server ASI tables (`asiThirdOctaveConfig.ts:35-38`, `asiConfig.ts:46-53`) are already on master, flagged unverified, with no established source or licence. Deleting the browser copy here removes one copy. Git history keeps it. Licensing of the server tables stays with QVR-107 (Blackhat plan R1 BH75P-6).

## Open questions and blockers

Not resolved by this plan.

1. **QVR-88.** Do real HIMSA records arrive as SPL at all, and do they name the earphone model? Is the licensed Format 100 Test Audiogram SPL? If no SPL arrives, the conversion half may close.
2. **Earphone model key.** The transducer enum is `headphone`, `insert`, `bone`, `sound_field` only (`audgDataV1.ts:9`). S3.6 values depend on the earphone and coupler. Which element would carry the model?
3. **ISO 389-7 listening condition.** Free field or diffuse field, monaural or binaural. Until named, an SF point has no lookup key and stays SPL.
4. **Does S3.6-2025 have its own sound-field table?** If so, AC3's source may change.
5. **Licensing.** Written software-use permission for ANSI/ASA S3.6-2025 and ISO 389-7:2019, and agent-ingestion permission (ISO §7(b)). Nothing in the repo records either.
6. **Backfill gate.** Does the operator-UI confirmation path (`clinicalMeasuresBackfillGate.ts:127`, `uiConfirmed`) also need Mark's go for this rewrite?
7. **HIMSA id numbering** between QVR-61 (HIMSA01–31 seeds) and QVR-88 (HIMSA01–04 become licensed records; new records take HIMSA32–58). Any fixture reference waits for that mapping to land.
8. **Conflict with Mark's rulings. Blocks implementation.** On 2026-10-20 Mark said "never building medical software against made up standards" and "never official reference data" in synthetic form. The QVR-88 ruling says agents may use licensed products Arrow bought. This plan follows the stub-only instruction for its tests. Mark answers on the card before implementation starts, not only before the table pull request.
9. **`SF` stimulus with a non-`sound_field` transducer**, or the reverse. This plan stores it as SPL with `sf_transducer_mismatch`. Confirm.
10. **Should the clinical audiogram itself move to dB SPL** (dialog, Bullseye audiogram card, measurements table row `BullseyeMeasurementsTable.tsx:72`)? This plan keeps it in dB HL (D12).
11. **SPL chart orientation and domain.** Louder up and a fixed domain are proposed. An SME confirms.
12. **Order with QVR-68.** QVR-68 D7 keeps `AudiogramSpeechDotsLayer`. This plan deletes it. Which ships first?
13. **Uncomfortable-level and speech points** are not converted (no unit on speech points). Confirm they stay out.
14. **Mark's own confirmation of the visual scope.** The extension (SPL units and chart verticality) rests on Thomas's report of an agreement with Mark. Mark confirms it on the card in his own words. He also confirms, or moves to a follow-up card, three items that reach past units and verticality: AC19 (aided cards draw aided thresholds plus an unaided reference), the deletion of `AudiogramSpeechDotsLayer` (Q12), and the off-scale marker (AC18). He also confirms that residual R-1 is accepted for this card.

## Out of scope

Real table values. Opening or parsing licensed pack files. Re-keying the ASI tables (QVR-107). The ASI audit gap (QVR-92). Scoring formulas and `isAcScoringEar`. A second backfill writer or prior-values table. `platform_setting`. A native format 100/200 parser. Speech-point units. Any Python.

## Left to a human

Merging this plan, merging the implementation, the table pull request, the backfill go, and tagging are Mark's. The person who tags copies the deploy order into the tag message.
