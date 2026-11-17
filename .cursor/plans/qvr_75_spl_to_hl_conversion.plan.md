---
name: QVR-75 audiogram SPL-to-HL conversion
overview: "Convert SPL audiogram points to hearing level on the API at projection time and store the result beside the raw level with provenance. Speech-audibility charts stay on the dB HL audiogram. A data-correctness fix for those charts is specified as AC19 and waits on Mark. Plan only. No application code, tests, or migrations in this change."
todos:
  - id: schema-web-first
    content: Optional conversion keys on the AUDG tone point, hearingLevelDb reads them, and the clinical dB HL chart marks converted points. Web ships first. No dB SPL speech chart.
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
  - id: asi-readers
    content: State how each ASI reader consumes converted HL. Production ASI stays off converted HL until Mark accepts R-1 or QVR-107 lands. Pin the formula with invented fixture offsets.
    status: pending
  - id: ac19-pending-mark
    content: "Pending Mark: per-condition threshold series, unaided extractor, withheld missing gain, server dB HL plot coordinates, offScale flag, delete the browser offset copy. AudiogramSpeechDotsLayer stays."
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
  - QVR-75-AC19
  - QVR-75-AC20
  - QVR-75-AC21
  - QVR-75-AC22
  - QVR-75-AC23
  - QVR-75-AC24
  - QVR-75-AC25
  - QVR-75-AC26
---

# QVR-75 — Audiogram SPL-to-HL conversion

Plan only. No application code, tests, or migrations in this change.

Checked against master `a00a852f9fdda76278394741f0d32e871e3bb564` (merge of PR #124). Every file and line cited below was re-read on that SHA. QVR-108 (ingest guard and gitleaks) is on master.

The research brief `docs/research/QVR-75.md` is **not** on master. It was read from commit `94f8fc16` (branch `cursor/qvr-75-spl-hl-research-11d2`, merged into `feature/noah-cert-prep-2026` via `1e62f50b`, formerly PR #45). The brief was measured on an older master where the interim SPL labelling was still open PR 42. That labelling is now on master (QVR-71). Where the brief cites "on that branch", this plan cites the master line instead.

**This plan is conditional on QVR-88.** If the licensed HIMSA records show that SPL audiograms do not arrive at all, the conversion half of this card may close.

**Revision R3.** Plan R2 at `fdbdda23` was approved by Bob, Blackhat, and LeBron. Mark then ruled on 2026-11-16 at 4:07 PM CT (Linear comments `dc1758ba` and `48163f61`): QVR-75 is SPL-to-HL conversion only. This revision cuts the plan back to that ruling and records the later reader trace. It does not reopen the R1/R2 fold-ins.

No PHI, patient or account GUIDs, or HIMSA pack values in this file. No ANSI/ASA S3.6, ISO 389-7, or speech-index reference-table values anywhere, including values that already appear in code. Examples and tests use an invented stub table only. Real values stay out until Arrow has a written software-use grant for the exact editions. Licensed pack files (`.xml`, `.bin`, `.nhax`, `.nha`) are not opened by this plan or by its tests.

## What changed since R2

R3 fold-ins: BH75P-7 (AC10 allowlist), BH75P-8 (AC26 gate pinned).

R2 remains the conversion baseline. This revision only cuts scope and records how the existing speech-index readers consume a converted level.

**Removed, or moved to [Out of scope → QVR-192](#out-of-scope--qvr-192):**

- Decision D10 and the whole "speech-audibility chart in dB SPL" section, including `SpeechAudibilitySplChart` and a louder-up SPL domain.
- Any dB SPL axis on the speech charts. AC16's dB SPL unit-label assertion goes with that redraw. Explicit unit labels stay for what remains (AC9, `Intensity (dB HL)`).
- AC17, whose only job was to prove that SPL redraw did not change the audible-dot fraction.
- Deletion of `AudiogramSpeechDotsLayer`. The layer stays. This agrees with QVR-68 D7.
- AC18, the off-scale marker change. The top-edge clamp pile-up is a known rendering issue handed to QVR-192. This card does not design a new marker.
- The old AC19, which redrew aided cards as a visual redesign (aided thresholds plus an unaided reference as a new chart).

**Question status:**

- Q11 (louder-up / fixed SPL domain) is moot. There is no SPL chart.
- Q12 is resolved. The dots layer stays.
- Q14, the scope extension, is resolved by Mark's ruling. Not confirmed.
- Q10 is effectively yes, pending Mark's own words: the clinical audiogram stays dB HL.

**Kept:**

- All conversion work: store the converted level beside raw `levelDb`, provenance, carry-forward, backfill counts, the unfinished outcome.
- Bob M1: the formula and the literal-value tests, including the same-table round trip.
- BH75P-1: tolerant-parse pairing and closed enums.
- BH75P-2: `missing_earphone_model`, fail closed, no default earphone.
- BH75P-3: stub under `__tests__/fixtures/`, and AC24.
- BH75P-5: converted-point marker and legend on the dB HL audiogram, the same mark on the measurements table, and `audgConversionReference` on the backfill summary. Every remaining chart keeps an explicit unit label. The clinical chart's label is dB HL.
- Mark gates that stay open: Q8 (blocks implementation), Q2, Q5, and R-1.

**Rewritten:**

- AC19 is a data-correctness fix on the existing dB HL charts. It is flagged pending Mark and may move to QVR-192 or a bug card. `AudiogramSpeechDotsLayer` is not deleted.
- The reader table now says how each speech-index reader consumes converted hearing level. Those readers are not out of scope.
- R-1 names the double-offset gap and blocks production conversion for ASI consumers until Mark accepts it or QVR-107 lands.
- The ASI panel popover has two copy branches, on AC9 (the criterion that already owns that popover). AC8 stays the provenance pair rule. If AC19 stays, the popover explains per-condition thresholds. If Mark defers AC19, it states that the O/X marks are the unaided audiogram on all three charts.
- The no-reference-table rule stays AC10. QVR-107 AC1 deletes the same browser offset copy. That conflict is resolved on AC19(d): the copy is removed only together with server dB HL coordinates, and only if AC19 stays. The AC19(d) test fails if any core-ui or web module still contains or imports a RETSPL table.

## What is wrong today

The card names the conversion gap. A read-only trace on the same master SHA found two further facts about the speech-index path. Neither fact is a reason to redraw those charts on a dB SPL axis. Mark ruled that they stay on the dB HL audiogram.

### 1. SPL points are labelled and dropped, never converted

- `readStimulusDbWeighting` (`apps/api/src/cdr/adapters/suno/stimulusSignalOutput.ts:113-128`) stores `levelUnit` `hl`, `spl`, or `unknown` on every tone point. The HIMSA mapper stamps it at `sunoNoahHimsaProjections.ts:256-257`. The private-blob mapper stamps it at `sunoNoahPrivateAudiogramProjections.ts:68` and `:87`.
- `hearingLevelDb` (`packages/types/src/audiogram/audgDataV1.ts:198-218`) returns the raw `levelDb` for absent or `hl`, and null for `spl` and `unknown`. Its comment (`:196`) says a later conversion extends it. The operator doc says the same (`docs/noah-clinical-measures.md:116`).
- Every reader goes through that one function:
  - Chart: `chartHearingLevel` (`packages/core-ui/src/components/audiogram/audg-data.ts:242-248`) and `toChartSeries` (`:404-465`).
  - Bullseye map: `bullseyeMeasureExtract.ts:60-95`. The Bullseye preview reads the same map: `bullseyeComputeLoad.ts:177`, `bullseyeController.ts:125-182`, `routes/bullseye.ts:22`.
  - ASI maps: `asiMeasureExtract.ts:43-74`.
- So an SPL point is never drawn, never scored, and never converted.

### 2. The speech charts share one threshold series, and the score adds a different offset than the conversion will subtract

The Bullseye page shows `ArrowSpeechIndexCard` above three condition charts (`AsiAudiogramPanel`). Both render from `BullseyeAsiResultsPanel.tsx:58-63`.

**Shared series.** `asi-audiogram-panel.tsx:108` builds one `series = toChartSeries(audg)`. Lines `:186-191` pass that same series into every condition chart (Unaided, Aided to target, Actual aided). Every chart's O/X marks are that one series, normally the unaided air-conduction points. `toChartSeries` does not look at `hearingInstrumentCondition`: the label helper (`audg-data.ts:374-388`) ignores it, and the series key (`:453`) is ear, stimulus, and index. An aided ear in the same file is drawn with the unaided symbol on all three charts.

**One score map.** `extractAudiogramAtFrequencies` (`asiMeasureExtract.ts:62-69`) keeps every air-conduction left or right ear and lets a later ear overwrite an earlier one at the same frequency. It does not prefer unaided. All three conditions score that one map (`asiEngine.ts:353-354` and `:361-362` for the left ear; the right ear repeats it at `:378-384`).

**Missing aided gain.** `buildAllBandInputsFromSourcedThresholds` (`siiEngine.ts:332-340`) treats a missing gain entry as a present gain. Aided speech-dot overlays then fall back to the unaided threshold. The chart still draws, because `available` is true when any threshold exists (`asiEngine.ts:387-389`, and the panel draws at `asi-audiogram-panel.tsx:89`). The aided headline shows "Data needed" when coverage is empty: `isBandCoveredForAided` (`siiEngine.ts:221-226`) rejects a band whose gain source is missing, so `binaural.percent` is null and the card badge renders (`arrow-speech-index-card.tsx:73-86`). The strict octave builder already returns no inputs when an aided gain band is missing (`asiEngine.ts:148-151`). The overlay path is the one that fills the gap.

**The cards themselves are per condition.** `ConditionCard` reads `result.conditions[conditionKey]` (`arrow-speech-index-card.tsx:56-57`). `ArrowSpeechIndexCard` maps each condition to its own card (`:149-151`). The bug is the shared threshold input and the shared chart series, not the card shell.

**Where the speech-chart Y comes from.** `AsiAudiogramPanel` does not compute a level at `:184-196`. That block is the three-chart grid, and it is where the single series is handed to every chart. Vertical positions are computed earlier: `ConditionAudiogramChart` calls `buildCountTheDots` (`asi-audiogram-panel.tsx:56-63`). That helper shifts speech SPL down with a browser copy of the one-third-octave offsets, `THIRD_OCTAVE_RETSPL` in `asi-count-the-dots.ts`, using an invented numeric fallback when the frequency is missing (`:46-48`), applied to the dashed curve (`:136`) and to each dot (`:161`). `AudiogramSpeechDotsLayer` then clamps those levels onto `AUDIOGRAM_DB_HL_DOMAIN` (`audiogram-speech-dots.tsx:40` and `:62`, via `clampAudiogramDbHl`). Dots that fall outside the domain pile up on the top edge. This card does not change that clamp into a new marker.

**The browser copy and the server offsets disagree when a frequency is missing.** The server 18-band lookup (`siiEngine.ts:339`) uses a different silent numeric fallback from the browser helper (`asi-count-the-dots.ts:46-48`). This plan does not quote either constant. AC19(d) removes the browser copy and places dots from server coordinates, so the two fallbacks cannot diverge. No new copy of either array is added in web or core-ui.

**Once conversion lands, the score does not undo it.** See residual R-1. A converted point has already had the transducer offset taken off. The ASI adds a different family back on. Those readers stay in this plan so the conversion states what they will do. Re-keying the server arrays is QVR-107.

The bug in the shared series, the extractor overwrite, the missing-gain overlay, and the browser offset copy was introduced on 2026-07-07. `dddfb4c6` added the ASI score path. `bcfc1efe` added the panel, the browser offset copy, the speech-dots layer, and the 18-band offset add.

### Cards

`ArrowSpeechIndexCard` lists each band's frequency and source only (`arrow-speech-index-card.tsx:118-133`). Nothing on the card says whether a threshold was measured in HL, converted from SPL, or withheld. This card adds those counts. It does not add per-band dB SPL levels, and it does not put the speech charts on a dB SPL axis.

## Decision ledger

| Id | Decision | Source |
| --- | --- | --- |
| D1 | Convert on the API at projection time. Store the converted hearing level beside raw `levelDb`. Raw `levelDb` and `levelUnit` stay byte-identical. | Bob / Blackhat on PR 45. Card. |
| D2 | One pure function, `convertStimulusLevel(point, earContext, table)`. It returns `{ value, conversion }` or `{ leftAsSpl, reason }`. It reads no request and writes no log. Controllers, extractors, and the chart never compute. **Formula:** for a table source, `hearingLevelDbConverted = levelDb + offsetDb`, where `offsetDb = lookupOffsetDb(table, conversion.lookup)` is the signed table entry for the stored lookup key. For a device source, `hearingLevelDbConverted = deviceHearingLevelDb` and no offset applies. No rounding in the converter; display rounds. The stored lookup key must reproduce the raw level: `levelDb === hearingLevelDbConverted − lookupOffsetDb(table, conversion.lookup)`. The signed offset is the amount that takes the transducer reference off the raw SPL. | Bob on PR 45, item 3. R3.4. Bob plan R1 M1. |
| D3 | Order inside that function: (1) a device value the parser actually reads, (2) bone stays SPL, (3) AC on `headphone` or `insert` uses ANSI S3.6-2025, (4) SF uses ISO 389-7:2019, (5) anything else stays SPL. No interpolation, no substitute transducer, no silent default. **No default earphone:** where the edition's table is keyed by earphone or coupler model for that transducer and the point names none, the point stays SPL with `missing_earphone_model`. The converter never chooses a model. | Card (Mark agreed). BH-71-1. Blackhat plan R1 BH75P-2. |
| D4 | A point is bone when `stimulusOutput` is `BC` **or** `transducer` is `bone`. The short token `BC` sets no transducer (`stimulusSignalOutput.ts:79-82`), so transducer alone would miss it. | Brief §5. |
| D5 | `hearingLevelDb` returns a converted value only when `levelUnit` is `spl` and both `hearingLevelDbConverted` and a schema-valid `conversion` are present. One without the other reads as withheld SPL. It never takes a table. `@quiver/types` holds no table, only the closed enums of source and edition names. | PR 45 design. Blackhat plan R1 BH75P-1. |
| D6 | Stored provenance per converted point: source and edition from closed enums, table id, table version, and the lookup key (frequency, transducer, optional earphone model). | Card. Blackhat R-3. BH75P-1. |
| D7 | Table home now: invented stub only, under `__tests__/fixtures/`, never imported by a production module, with the pinned hash `null`. After a grant: either a versioned API module outside `@quiver/types` merged by Mark, or a private encrypted file with a pinned SHA-256. Real values never appear in Linear, PR text, agent chats, or repo history before the written grant. Mark answers Q8 on the card before implementation starts. | Blackhat table-home ruling. BH75P-3. |
| D8 | Table missing or hash mismatch means conversion is off. Harvest and backfill must not revert a converted row (carry-forward, D11). | Bob send-back C. |
| D9 | Recompute only through the existing gated clinical-measures backfill. A deploy alone changes no stored value. Rows from before QVR-71 (no `levelUnit`) are never converted. | Bob on PR 45, item 2. |
| D11 | `carryForwardStoredHearingLevel` runs before the byte skip in `upsertMeasureRow` and before `accountAudgPair` in the harvest, so the dry run and the write see the same bytes. | Brief AC-12. |
| D12 | The clinical audiogram chart (dialog, Bullseye audiogram card, measurements table row) stays in dB HL. It is the clinical audiogram, and this card's purpose is to put converted SPL points onto it. Converted points carry a distinct marker and a "converted from dB SPL" legend entry there and in the measurements table. Every remaining chart keeps an explicit unit label. The speech charts are not moved onto a dB SPL axis. Q10 is effectively yes, pending Mark's own words. | This plan. BH75P-5. Mark, 2026-11-16. |
| D13 | `AudiogramSpeechDotsLayer` stays. Speech dots remain a layer on the dB HL audiogram, which agrees with QVR-68 D7. This card does not delete the layer, does not add a dB SPL speech chart, and does not add an off-scale marker. If Mark keeps AC19 here, the layer plots server-provided dB HL coordinates and the browser offset copy is removed in that same change. | Mark, 2026-11-16. QVR-68 D7. |
| D14 | Web image before API image. A release check, not a test. | Card. |
| D15 | No new route, no new `packages/api-client` method, no feature key, no migration. New fields are optional keys inside the existing AUDG `data` JSON and optional fields on the existing ASI response. | Done bar: explicit API-only note. |
| D16 | Production ASI does not consume converted HL until Mark accepts R-1 or QVR-107 lands. Until then a converted SPL point stays withheld on the ASI path even though `hearingLevelDb` would return it for the clinical chart. The formula those readers will use once the gate opens is pinned with invented fixture offsets (AC26). The shipped gate is pinned false by `QVR-75-AC26: shipped ASI conversion gate is false`. | This plan. R-1. QVR-107. BH75P-8. |

D10 from R2 (speech-audibility charts drawn in dB SPL) is withdrawn. It is listed under out of scope, with the rest of the SPL redraw, and the shared layered chart component is QVR-192.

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
- `ArrowSpeechIndexProcedure.thresholdReference?: { tableId: string; verified: boolean }` — names the HL→SPL table the engine used, so the card can say when it is unverified (residual R-1). The response carries the table id and the flag, not the table.

Band `thresholdSplDb` and `speechSplDb` already exist (`:24-35`). They stay the score's band fields. This card does not add a chart that plots them on a dB SPL axis.

If Mark keeps AC19, the same response gains pre-computed plot coordinates, per condition and per band, already in dB HL: the speech-dot positions and the dashed threshold curve. Each point carries `frequencyHz`, `levelDbHl`, and `offScale`. Dots also carry `audible`. `offScale` is true when `levelDbHl` is outside `AUDIOGRAM_DB_HL_DOMAIN`. The coordinates are values for one patient band, computed with the same offset the score used. They are not a copy of either reference array, and `@quiver/types` still holds no array.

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

## Speech charts stay on the dB HL audiogram

Mark's ruling: the speech-audibility charts stay built on the dB HL audiogram. Speech dots stay a layer on that audiogram. `AudiogramSpeechDotsLayer` is not deleted. There is no dB SPL axis, no `SpeechAudibilitySplChart`, and no off-scale marker change on this card.

The only change to these charts is AC19, and only if Mark keeps it here. It is a data fix: each condition gets its own threshold series, missing aided gain is withheld, and the dots are placed from server dB HL coordinates. The chart component and the layer stay.

The top-edge pile-up (dots clamped flat by `audiogram-speech-dots.tsx:40` and `:62`) is a known rendering issue. It is handed to QVR-192 with the shared chart component. AC19, if it stays, only flags those dots in the server coordinates (`offScale`). It does not draw a new marker.

## Card consistency

`ArrowSpeechIndexCard` (`arrow-speech-index-card.tsx`):

- Under the condition headline, from `audiogramLevelSources`: "N thresholds converted from dB SPL (ANSI S3.6-2025 / ISO 389-7:2019 / device)" and "N thresholds withheld (dB SPL, not convertible)". The source names come from the stored provenance via the API. The card holds no table.
- The band grid does not gain per-band dB SPL levels. That was the visual unit extension Mark did not confirm.
- When `procedure.thresholdReference.verified` is false: "Hearing level is converted to SPL for this index with a reference table that is pending clinical verification." No Linear id in product text. This note is how R-1 stays visible. It does not quote a table value.

The clinical audiogram (dialog, Bullseye audiogram card) keeps the dB HL axis and its explicit `Intensity (dB HL)` label.

- A converted point plots there at its stored hearing level.
- It uses a distinct marker: the ear's symbol with an added ring. `toChartSeries` sets `converted: true` on the series point from the stored `conversion`.
- When at least one converted point is drawn, a legend entry "converted from dB SPL" appears.
- Its tooltip and screen-reader row name the source (`audiogram-nearest-tooltip.tsx:24-26`, `audiogram-chart.tsx:318-342`).
- `withheldLevelNote` and `withheldSplRows` (`audg-data.ts:284-335`) count `spl` points without a valid pair.

**ASI panel popover (AC9), two branches.** The popover is `asi-audiogram-panel.tsx:146-160`. Today it says SPL is labelled and left off the dB HL chart. After conversion, a point that converted is on the clinical dB HL chart, and a point that could not convert stays off. The popover says that, in either branch. The branch itself follows Mark's call on AC19:

- **AC19 kept on this card.** The popover explains that each condition chart's O/X marks are that condition's thresholds, and that a labelled unaided reference, when drawn, is the clinical unaided series and not the aided series.
- **AC19 deferred.** The popover states that the O/X marks are the unaided audiogram on all three charts.

The implementation pull request ships the branch Mark confirmed. Both wordings are specified here so the copy is not left to the builder. The test for the other branch is not the done bar.

**Measurements table.** In `BullseyeMeasurementsTable`, the `Audiogram (dB HL)` row (`BullseyeMeasurementsTable.tsx:72`) marks converted cells the same way: a ring glyph plus an accessible label "converted from dB SPL (source)". The table's cell data is a plain number map, so the marking comes from a new optional `audiogramConverted?: Record<ear, Record<frequency, AudgConversionSource>>` on `BullseyeComputeResponse.measurements` (`packages/types/src/api/bullseye.ts:102-112`). `bullseyeMeasureExtract` fills it from the stored `conversion`. It holds source names only, no levels beyond those the map already carries.

**Units.** The clinical chart keeps an explicit `Intensity (dB HL)` label. AC9 asserts that label. Speech charts are not given a dB SPL axis, so there is no AC16 label assertion.

## Readers covered

Each row says how that reader consumes a converted hearing level. The speech-index rows are in scope for that consumption. Re-keying their offset arrays is not. `isAcScoringEar` (`audgDataV1.ts:186-192`) is unchanged: it still means literal air conduction on a left or right ear. Preferring unaided among those ears, if AC19 stays, is the extractor (AC19(b)), not a new scoring formula.

| Reader | Path | How converted HL is consumed |
| --- | --- | --- |
| Clinical audiogram chart | `toChartSeries` via `hearingLevelDb` | Plots the stored converted level, with the converted marker and legend entry. Tooltip names the source. Axis stays `Intensity (dB HL)`. |
| Measurements table | `BullseyeMeasurementsTable.tsx:72` | Converted cells are marked from `audiogramConverted`. |
| Bullseye audiogram map | `bullseyeMeasureExtract.ts:60-95` | Converted AC points enter the map through `hearingLevelDb`. No code change in the extractor. This map does not add a speech-index offset. |
| `POST /api/bullseye/preview` | `bullseyeController.ts:125-182` → `bullseyeComputeLoad.ts:177` | Same map. Covered by the extractor test. |
| ASI threshold map | `asiMeasureExtract.ts:54-74`, overwrite at `:62-69` | While the R-1 gate is closed (D16), a converted SPL point stays withheld here and does not enter the map, even though `hearingLevelDb` would return it for the clinical chart. When the gate is open, the map uses `hearingLevelDb` (the converted level). If AC19 stays, the map also keeps the unaided air-conduction threshold and never lets an aided ear overwrite it. |
| 18-band ASI | `siiEngine.ts:339-340` | Adds `SII_THIRD_OCTAVE_RETSPL` from `asiThirdOctaveConfig.ts:35-38` (the band table's `retsplDb`, looked up by `retsplByFrequency`). Line 339 substitutes a silent numeric fallback when the frequency is missing. Line 340 adds that offset to the hearing level and subtracts gain. This array is not the S3.6 transducer offset. |
| 6-band SII | `asiEngine.ts:158` and `siiEngine.ts:301` | Both add `SII_RETSPL_DB` from `asiConfig.ts:46-53` through `hlToEquivalentThresholdSpl` (`asiConfig.ts:77-81`). That array is not keyed by transducer. The live strict inputs are built at `asiEngine.ts:158`. The same addition is written at `siiEngine.ts:301` inside `buildBandInputsFromThresholdHl`. |
| Speech-dot Y, today | `asi-count-the-dots.ts` | A browser `THIRD_OCTAVE_RETSPL` copy, with an invented numeric fallback at `:46-48`, subtracted at `:136` (dashed curve) and `:161` (dots). Separate from both server arrays, and a different missing-frequency fallback from `siiEngine.ts:339`. |
| Speech-dot clamp | `audiogram-speech-dots.tsx:40` and `:62` | Clamps the plotted Y to `AUDIOGRAM_DB_HL_DOMAIN`. No new marker on this card. If AC19 stays, the server coordinate's `offScale` flag records the clamp for QVR-192. |
| Panel render | `asi-audiogram-panel.tsx:108`, `:56-63`, `:89`, `:184-196` | `:108` builds one series. `:56-63` turns the condition bands into dots with the browser copy. `:89` draws the chart whenever `available` is true. `:184-196` renders all three charts from that one series. The panel does not compute a Y of its own at `:184-196`. If AC19 stays, each chart receives its own series, and the dots are the server dB HL coordinates. |
| ASI card | `ArrowSpeechIndexCard` `:56-57`, `:149-151` | Each card reads its own condition headline. Provenance counts are added. Per-band dB SPL levels are not. |

`isAcScoringEar` stays as it is. A converted sound-field point plots on the clinical chart and stays out of both score maps.

## Acceptance criteria

Ids go in the test title or an ancestor `describe`. Reverting the named change turns the test red (R10.1, R10.2). Expected values are literals from the stub table ("Stub table and worked examples") or from the invented fixtures named in AC19 and AC26, not imported constants (R10.4). The conversion stub lives under `__tests__/fixtures/` and is never imported by production code (AC24). A test that checks only `conversion.source` does not satisfy a conversion AC. Each conversion AC also asserts the literal number. No test fixture copies a published reference array or a value from the server offset arrays.

AC16, AC17, and AC18 are not criteria of this card. They belonged to the SPL redraw and the off-scale marker. See out of scope.

| Id | Requirement | Test entry point | Fails when |
| --- | --- | --- | --- |
| QVR-75-AC1 | Device value wins. | `convertStimulusLevel.test.ts` — `QVR-75-AC1: device value wins over the S3.6 stub` | The S3.6 offset is used when a device value is present. |
| QVR-75-AC2 | AC `headphone`/`insert` uses S3.6. | same file — `QVR-75-AC2: air conduction uses the S3.6 stub` (asserts the insert 4000 Hz literal 26 and `source: 'ansi_s3_6'`) | The ISO stub is used for an AC point, or the value is not 26. |
| QVR-75-AC3 | Sound field uses ISO 389-7. | same file — `QVR-75-AC3: sound field uses the ISO stub` (asserts the literal 25 and `source: 'iso_389_7'`) | The S3.6 stub is used for an SF point, or the value is not 25. |
| QVR-75-AC4 | Bone stays SPL, both signals. | same file — `QVR-75-AC4: bone stays spl for transducer bone and short token BC` | Either case is converted. |
| QVR-75-AC5 | A missing transducer, frequency, or required earphone model stays SPL and out of both maps. | same file — `QVR-75-AC5: missing key stays spl`, `QVR-75-AC5: headphone point with no earphone model stays spl when the table is model-keyed` (expects `missing_earphone_model` and no `hearingLevelDbConverted`); `bullseyeMeasureExtract.test.ts` — `QVR-75-AC5: unconverted spl stays out of the bullseye map`; new `asiMeasureExtract.test.ts` — `QVR-75-AC5: unconverted spl stays out of the asi maps` | A neighbouring frequency is interpolated, another transducer or a default earphone model is substituted, or the point enters a map. |
| QVR-75-AC6 | Raw `levelDb` and `levelUnit` stay byte-identical. | `sunoNoahHimsaProjections.test.ts` and `sunoNoahPrivateAudiogramProjections.test.ts` — `QVR-75-AC6: conversion leaves levelDb and levelUnit unchanged` | Conversion overwrites either field. |
| QVR-75-AC7 | Source, edition, table id and version, and lookup key are stored. | same two suites — `QVR-75-AC7: stores provenance on the converted point` | Any provenance field is dropped. |
| QVR-75-AC8 | Converted values reach both maps through `hearingLevelDb`, only with a valid pair. The ASI map is the exception in D16 while the R-1 gate is closed. | `audgDataV1.test.ts` — `QVR-75-AC8: hearingLevelDb reads the stored converted value`, `QVR-75-AC8: a converted number without conversion reads as null`; Bullseye extractor suite | `hearingLevelDb` returns null for a valid converted point, returns a value for a lone half, or computes instead of reading. |
| QVR-75-AC9 | The clinical chart and help text name the source, mark converted points, and label the unit. The ASI popover uses the AC19 branch Mark confirmed. | `audg-data.test.ts`, `audiogram-chart.test.tsx`, and `asi-audiogram-panel.test.tsx` — `QVR-75-AC9: names the stored conversion source`, `QVR-75-AC9: converted points use the converted marker and the "converted from dB SPL" legend entry`, `QVR-75-AC9: clinical chart axis reads Intensity (dB HL)`, `QVR-75-AC9: popover matches the AC19 decision` | The tooltip, screen-reader row, or popover omits the source; a converted point uses the plain symbol or the legend entry is missing; the unit label is missing or is not dB HL; the popover still says every SPL point is left off the dB HL chart; or the popover does not match the branch below. |
| QVR-75-AC10 | core-ui and web hold no conversion reference table. If AC19 stays, they also hold no speech-index offset table. See AC19(d) for the QVR-107 coordination. The AC10 boundary test scans `packages/core-ui/src` and `apps/web/src` for any reference or offset map and allows exactly one entry: `THIRD_OCTAVE_RETSPL` in `packages/core-ui/src/components/arrowSpeechIndex/asi-count-the-dots.ts`. Any other map, or a second file, fails. The allowlist entry is deleted in the change that lands AC19(d) or QVR-107 AC1. Test: `QVR-75-AC10: only the allowlisted browser offset copy exists`. | `packages/core-ui/src/__tests__/reference-table-import-boundary.test.ts` and `apps/web/src/__tests__/reference-table-import-boundary.test.ts` — `QVR-75-AC10: holds no conversion reference table`, `QVR-75-AC10: only the allowlisted browser offset copy exists` | Either tree imports `splConversion` or defines a new offset map. A second reference or offset map, or the allowlisted copy in any other file, fails `QVR-75-AC10: only the allowlisted browser offset copy exists`. If AC19 stayed and the browser copy was removed, the companion AC19(d) test fails when any core-ui or web module still contains or imports a RETSPL table. |
| QVR-75-AC11 | Loader rejects unknown keys and fails closed. | `referenceTable.test.ts` — `QVR-75-AC11: rejects unknown edition, transducer, frequency, and key`; `QVR-75-AC11: missing file or hash mismatch turns conversion off` | An unknown key parses, or a bad hash yields a table. |
| QVR-75-AC12 | Backfill counts are integers and match the rows. The summary names the reference applied. | `audgBackfillAccounting.test.ts` — `QVR-75-AC12: converted, left-as-spl, and changed-version counts match the rows`; `clinicalMeasuresBackfill.test.ts` — `QVR-75-AC12: summary records edition, table id, and version and no values` | A count is non-integer, off by one, or carries a level; `audgConversionReference` is missing, or carries any number other than those identifiers. |
| QVR-75-AC13 | The unfinished outcome is asserted. | `clinicalMeasuresBackfill.test.ts` — `QVR-75-AC13: held conversions leave the run partial and the full-pass marker unchanged` | Status is `succeeded`, or `fullPassCompletedAt` advances, with `audg_conversion_held > 0`. |
| QVR-75-AC14 | Carry-forward uses the stored lookup key, pairs by ear and frequency, and defines two points at one frequency. | `noahClinicalUpsert.rank.test.ts` — `QVR-75-AC14: carries forward only on matching raw level, unit, and lookup key`, `QVR-75-AC14: two points at one frequency are stored unconverted`; `noahClinicalHarvest.test.ts` — `QVR-75-AC14: dry run and write agree when the table is unavailable`; `noahEsActionLocator.test.ts` — `QVR-75-AC14: noah es write keeps a matching conversion when the table is unavailable` | A match is cleared, an old level lands on a new raw value or a different earphone model, or dry-run bytes differ from written bytes. |
| QVR-75-AC15 | Pre-QVR-71 rows with no unit are never converted. | `applySplConversion.test.ts` — `QVR-75-AC15: a point with no levelUnit is untouched` | A unitless point gains conversion keys. |
| QVR-75-AC19 | Pending Mark. Data correctness on the existing dB HL charts. Full text below. | See the AC19 section. | See the AC19 section. |
| QVR-75-AC20 | The ASI card shows conversion and withheld counts. | `arrow-speech-index-card.test.tsx` — `QVR-75-AC20: provenance counts render`, and `QVR-75-AC19: each card shows its own headline` when AC19 stays | A converted or withheld count is missing, or the unverified-reference note is absent when `verified` is false. |
| QVR-75-AC21 | Deploy order. | **Release check, not a test.** The implementation pull request body and the tag message state web before API. | — |
| QVR-75-AC22 | The conversion arithmetic is exact, and the stored lookup key reproduces the raw SPL. | `convertStimulusLevel.test.ts` — `QVR-75-AC22: headphone stub-earphone-a 1000 Hz 70 dB SPL converts to 59 dB HL`, `QVR-75-AC22: headphone stub-earphone-a 4000 Hz 70 dB SPL converts to 48 dB HL`, `QVR-75-AC22: device value 42 is stored as 42`, `QVR-75-AC22: same-table round trip recovers the raw SPL from the stored lookup key` | The offset is subtracted, skipped, or taken from another frequency, so a number differs from the literal even though `conversion.source` is right; or the round trip does not give back 70. |
| QVR-75-AC23 | A corrupted `conversion` reads as null and is counted as withheld. | `audgDataV1.test.ts` — `QVR-75-AC23: corrupted conversion drops the pair and the document still parses`; `audg-data.test.ts` — `QVR-75-AC23: corrupted conversion is listed as withheld spl`; `asiMeasureExtract.test.ts` — `QVR-75-AC23: corrupted conversion counts in withheldSpl` | A lone `hearingLevelDbConverted` survives the parse, the whole document is rejected, an unknown `source` or `edition` parses, or the point is not counted as withheld. |
| QVR-75-AC24 | The stub stays in test fixtures, and conversion is off in production. | `apps/api/src/cdr/audiogram/splConversion/__tests__/stubTableBoundary.test.ts` — `QVR-75-AC24: no production module imports the stub fixture`, `QVR-75-AC24: pinned reference table hash is null` | A non-test file under `apps/api/src`, `packages/`, or `apps/web/src` imports `__tests__/fixtures/stubReferenceTable`, or `AUDG_REFERENCE_TABLE_SHA256` is not `null`. |
| QVR-75-AC25 | The measurements table marks converted audiogram cells. | `apps/web/src/components/bullseye/__tests__/BullseyeMeasurementsTable.test.tsx` — `QVR-75-AC25: converted audiogram cells carry the converted marker and label`; `bullseyeMeasureExtract.test.ts` — `QVR-75-AC25: audiogramConverted names the source per cell` | A converted cell renders like a measured one, or `audiogramConverted` is missing or wrong for that cell. |
| QVR-75-AC26 | A converted point's ASI band threshold is the converted HL plus the server offset, and production ASI does not consume converted HL until R-1 is accepted or QVR-107 lands. `QVR-75-AC26: shipped ASI conversion gate is false` asserts the exported gate constant is `false`. It fails when the constant is true, so turning ASI conversion on has to edit this test in the change that cites Mark's acceptance of R-1 or the QVR-107 landing. | `siiEngine.test.ts` — `QVR-75-AC26: converted HL plus invented server offset`, using converted HL **59** and invented offset **77**, expecting band threshold **136**. `asiMeasureExtract.test.ts` — `QVR-75-AC26: closed gate withholds converted spl from the asi map`, `QVR-75-AC26: shipped ASI conversion gate is false` | The band threshold is the raw SPL, the unconverted level, or any value other than 136 for that fixture; the test reads a production offset array; a closed gate lets `hearingLevelDbConverted` into the ASI map; or the exported gate constant is `true`. |

**Later gate (not this card's done bar):** golden tests against the published S3.6-2025 and ISO 389-7:2019 values. They arrive with the licensed table in its own pull request, an SME reviews them, and they stay blocked until the written software-use grant exists.

### QVR-75-AC19 — condition data on the existing dB HL charts

**PENDING MARK CONFIRMATION (may move to QVR-192 or a bug card).**

This is a pre-existing correctness bug on the same values QVR-75 converts. It was introduced on 2026-07-07 in `bcfc1efe` and `dddfb4c6`. Mark may approve it on this card or redirect it. It is not a layout or component redesign. The three charts stay on the existing dB HL audiogram inside `AudiogramChart`. `AudiogramSpeechDotsLayer` stays. There is no new chart component and no dB SPL axis.

The evidence is the trace in "What is wrong today", re-read on master `a00a852f`.

**(a) Each condition chart gets its own threshold series.** The unaided chart plots unaided air-conduction thresholds. Each aided chart plots that condition's thresholds as computed on the server, not the unaided series. The clinical unaided series may also be drawn on an aided chart as a labelled reference. It is optional, and its label says it is the unaided reference. The three charts are not passed one shared series. `toChartSeries` (or a sibling that filters by condition) has to stop ignoring `hearingInstrumentCondition` for this split. The existing aided/unaided test is `isAidedHearingInstrumentCondition` (`sunoNoahHimsaProjections.ts:748`).

**(b) The score map prefers unaided.** `extractAudiogramAtFrequencies` selects the unaided air-conduction threshold at each frequency. When both an unaided ear and an aided ear have a level there, the unaided level is the one kept, whichever ear comes first. An aided ear never overwrites it. `isAcScoringEar` is not redefined.

**(c) A missing aided gain band is withheld.** The overlay does not treat a missing gain entry as a present gain. That band gets no dots and is marked data-needed. It is not drawn at the unaided threshold. The strict builder's existing fail-closed path (`asiEngine.ts:148-151`) stays. The headline rule `isBandCoveredForAided` stays. This is overlay placement, not a new scoring formula.

**(d) Dots and the dashed curve come from the server, in dB HL.** The API returns pre-computed per-condition, per-band plot coordinates: speech-dot positions and the dashed threshold curve. They are computed with the same offset the score used for that band, then expressed in dB HL. The client plots those numbers. It does not add or subtract a local table. The browser `THIRD_OCTAVE_RETSPL` copy and its missing-frequency fallback are removed in the same change, and that change deletes the AC10 allowlist entry. No new offset array is added in web or core-ui.

This is the same deletion QVR-107 AC1 names (`THIRD_OCTAVE_RETSPL` in `asi-count-the-dots.ts`). QVR-75 does it only together with the server coordinates, because Mark ruled the charts stay on the dB HL audiogram: deleting the copy without the coordinates would leave the overlay with no placement source. If Mark defers AC19, this card does not delete the copy, and QVR-107 AC1 remains the deletion. The two cards must not delete it in conflicting ways. Whichever change lands, AC19(d) or QVR-107 AC1, it deletes the AC10 allowlist entry along with the copy. The no-reference-table rule is this plan's AC10. AC10 always forbids importing the conversion module or adding a new offset map. The stronger "no module contains or imports a RETSPL table" assertion is the AC19(d) test, and it is in force only when AC19 stays.

**(e) Clamped dots are flagged, not restyled.** Pending Mark, same as the rest of AC19. A coordinate whose `levelDbHl` is outside `AUDIOGRAM_DB_HL_DOMAIN` is still returned, and `offScale` is true. The existing clamp in `audiogram-speech-dots.tsx` may still pin the drawn Y. This card does not add a marker, a new glyph, or a domain change. QVR-192 uses `offScale` when it renders the pile-up. The known issue is recorded under out of scope.

**Tests, invented fixture numbers only.** None of these read the production offset arrays.

- A fixture with unaided air-conduction at **41** dB HL and aided at **62** dB HL, same frequency. Each chart's plotted O/X matches its condition and differs from the other. A labelled unaided reference, if present, is not the aided series.
- A test that fails if any of the three charts is passed one shared series, and fails if an aided chart's condition series is the unaided series.
- An extractor test with unaided **41** and aided **62** in either order. The map returns **41**.
- An `siiEngine` / panel test: a missing aided gain band yields no dots for that band, not dots at the unaided level.
- A render test for `ArrowSpeechIndexCard`: each card shows its own headline.
- AC19(d): no module under `packages/core-ui` or `apps/web` contains or imports a RETSPL table. `QVR-75-AC19: no browser reference table`.
- AC19(e): a coordinate outside `AUDIOGRAM_DB_HL_DOMAIN` is returned with `offScale` true, and the chart test does not require a new marker.

If Mark defers AC19, none of these tests are on this card's done bar. The popover then uses the deferred branch in AC9, and the browser offset copy stays for QVR-107.

## Coverage

90% statements, branches, functions, and lines, `perFile: true`. Thresholds never move down (R9.3, R10.3).

- `apps/api/vitest.config.ts:38-45`: add the three `splConversion` modules and the carry-forward module if it is split out. If the R-1 gate or AC19 edits `asiMeasureExtract.ts`, `asiEngine.ts`, or `siiEngine.ts`, add those files to the same include list. They are not on it today.
- `packages/core-ui/vitest.config.ts:14-18`: do not add a speech-audibility SPL chart. `audg-data.ts` is already listed. If AC19 stays, add `asi-count-the-dots.ts` and `asi-audiogram-panel.tsx`.
- `packages/types/vitest.config.ts`: `audgDataV1.ts` is already listed; extend its tests for the pair preprocess and the closed enums.
- `apps/web`: `BullseyeMeasurementsTable.tsx` gains the AC25 suite.

## Docs

Update, then run `pnpm updocs`. Each page is on the operator-docs manifest (`apps/api/src/operatorDocs/manifest.ts:94-117`, `:160-165`). Do not quote reference-table values. Do not link to this plan, `AGENTS.md`, or Linear.

- `docs/noah-clinical-measures.md` §6.1 — replace `:116` ("A later conversion extends `hearingLevelDb`") with: the conversion order, the stored provenance, bone stays SPL, a missing key stays SPL (including a missing earphone model on a model-keyed table), a converted value is shown only with its provenance, the table is off until a reviewed table exists, the new backfill counts, the `audgConversionReference` summary field, and the unfinished outcome.
- `docs/arrow-speech-index-clinical.md` — `:55` currently says SPL is not converted. Replace that sentence with the conversion rules: which source was used, and that a point stays SPL when no listed source covers it. The speech charts stay on the dB HL audiogram. Leave the existing plot-floor section in place. Do not describe a dB SPL axis. If AC19 stays, add that each condition chart uses that condition's thresholds and that a missing aided gain band is withheld. If AC19 is deferred, say that the O/X marks on all three charts are the unaided audiogram.
- `docs/arrow-speech-index-engineering.md` — leave the count-the-dots description and the plot-floor section. Do not replace them with an SPL builder. If AC19 stays, say the overlay is placed from server dB HL coordinates, the browser offset copy is removed, and `offScale` records dots outside the audiogram domain for a later chart change. Name QVR-192 as the owner of that rendering, without a new marker design here. State R-1 in words: the conversion offset and the speech-index offset are different families, production ASI does not consume converted HL until that residual is accepted or QVR-107 re-keys the server arrays, and this page does not list those array values.
- `docs/bullseye-clinical.md` — `:57`: converted SPL thresholds appear in the audiogram map with their source.

## Deploy order

No migration. No feature flag. No backfill run in the implementation pull request. `platform_setting` is not used for the R-1 gate. The gate is a boolean next to the ASI extractor, false in this card, set true only by a later change that cites Mark's acceptance of R-1 or the QVR-107 landing.

1. **Web image.** Schema keys, tolerant parse, `hearingLevelDb` reading the stored value, the converted-point marker and legend on the clinical dB HL chart, the measurements-table mark, and the card's provenance counts. Speech charts stay on the existing dB HL audiogram. `AudiogramSpeechDotsLayer` stays. If AC19 stays, this image plots server coordinates when they are present and does not recompute them with a local table. Against the current API, which has no coordinates, the overlay is omitted rather than shifted by a new client copy. Provenance counts render only when present. The popover uses the AC19 branch Mark confirmed.
2. **API image**, only after step 1 is serving. Conversion module (off: hash pin is `null`), carry-forward, counts, `audiogramLevelSources` / `thresholdReference`, and the R-1 gate held closed. If AC19 stays: per-condition series inputs, withheld missing-gain bands, and the dB HL coordinates with `offScale`.
3. Later, after a written grant: the table pull request, which Mark merges. The clinical chart can then show converted points. ASI still does not consume them until Mark accepts R-1 or QVR-107 lands. Then the gated backfill (dry run, then Mark's go).

If the API image ships first, an old web image reads converted points as withheld SPL. That is safe and stale. The old chart keeps today's clamped dots.

## Attack surface

- No new route, guard, or PHI surface. The fields ride the existing PHI-gated responses (`routes/cdr.ts:66`, `routes/bullseye.ts:21-22`, `routes/arrowSpeechIndex.ts:13`). `canAccessPhi === false` still omits `measures[].data` (`cdrPatientController.ts:363`).
- No level, frequency, patient id, or vendor token in logs, audit `details`, or backfill summaries. The loader logs a failure category only.
- The conversion table is never sent to a browser (AC10). The speech-index offset arrays are not sent either. Plot coordinates, if AC19 stays, are per-band levels on the existing ASI response, plus a boolean `offScale`.
- ISO 389-7 §7(b): agents never read, transcribe, or restate either standard. A person keys real values from the purchased copy into the private file or the Mark-merged module. The same bar applies to the speech-index arrays: this card does not transcribe them.

## Residuals

- **R-1. Double offset. Mark gate. Blocks production conversion for ASI consumers.** Under D2, a table conversion stores hearing level as raw SPL plus a signed offset. That signed offset is what takes the transducer reference off the measured SPL (S3.6 for air conduction, ISO 389-7 for sound field, or the device value when one was stored). The ASI then builds the band threshold by adding a different, untraced reference family:
  - 18-band: `siiEngine.ts:339-340` adds `SII_THIRD_OCTAVE_RETSPL` (`asiThirdOctaveConfig.ts:35-38`). A missing frequency takes a silent numeric fallback at line 339.
  - 6-band: `asiEngine.ts:158` and `siiEngine.ts:301` add `SII_RETSPL_DB` (`asiConfig.ts:46-53`) through `hlToEquivalentThresholdSpl`. That array is not tied to a transducer.
  The two families do not cancel. The SPL the server scores is not the measured SPL. Licensing and re-keying of the server arrays stay with QVR-107 (Blackhat plan R1 BH75P-6). This card does not copy, replace, or quote them.
  QVR-75 must not turn production conversion on for ASI consumers until Mark accepts R-1 on the card or QVR-107 lands. The shipped gate is pinned false by `QVR-75-AC26: shipped ASI conversion gate is false` (D16, BH75P-8). Until that happens, D16 holds: the ASI map withholds a converted SPL point. The clinical dB HL chart may still show the converted value once the conversion table itself is allowed (Q8 and the hash pin). AC26 pins the arithmetic the gate is about, with invented fixture offsets only: band threshold SPL equals the converted HL plus the fixture server offset. The speech-dot coordinates, if AC19 stays, use that same score path, so they do not consume converted HL while the gate is closed either.
- **R-2.** The ASI compute route writes no audit event (QVR-92). Unchanged here.
- **R-3.** The two server ASI offset arrays (`asiThirdOctaveConfig.ts:35-38`, `asiConfig.ts:46-53`) are already on master, flagged unverified, with no established source or licence. This card does not delete them and does not transcribe them. If AC19 stays, the browser copy is the one that goes, and only because the server coordinates replace it. Git history keeps the browser copy. Licensing of the server arrays stays with QVR-107 (BH75P-6).

## Open questions and blockers

Not resolved by this plan. **Mark gates that stay open: Q8 (blocks implementation), Q2, Q5, and R-1.** Q10 is effectively yes and still wants Mark's own words. Q11, Q12, and Q14 are closed below.

1. **QVR-88.** Do real HIMSA records arrive as SPL at all, and do they name the earphone model? Is the licensed Format 100 Test Audiogram SPL? If no SPL arrives, the conversion half may close.
2. **Earphone model key. Mark gate.** The transducer enum is `headphone`, `insert`, `bone`, `sound_field` only (`audgDataV1.ts:9`). S3.6 values depend on the earphone and coupler. Which element would carry the model?
3. **ISO 389-7 listening condition.** Free field or diffuse field, monaural or binaural. Until named, an SF point has no lookup key and stays SPL.
4. **Does S3.6-2025 have its own sound-field table?** If so, AC3's source may change.
5. **Licensing. Mark gate.** Written software-use permission for ANSI/ASA S3.6-2025 and ISO 389-7:2019, and agent-ingestion permission (ISO §7(b)). Nothing in the repo records either. The speech-index arrays are a separate licence question and stay with QVR-107.
6. **Backfill gate.** Does the operator-UI confirmation path (`clinicalMeasuresBackfillGate.ts:127`, `uiConfirmed`) also need Mark's go for this rewrite?
7. **HIMSA id numbering** between QVR-61 (HIMSA01–31 seeds) and QVR-88 (HIMSA01–04 become licensed records; new records take HIMSA32–58). Any fixture reference waits for that mapping to land.
8. **Conflict with Mark's rulings. Blocks implementation.** On 2026-10-20 Mark said "never building medical software against made up standards" and "never official reference data" in synthetic form. The QVR-88 ruling says agents may use licensed products Arrow bought. This plan follows the stub-only instruction for its tests. Mark answers on the card before implementation starts, not only before the table pull request.
9. **`SF` stimulus with a non-`sound_field` transducer**, or the reverse. This plan stores it as SPL with `sf_transducer_mismatch`. Confirm.
10. **Clinical audiogram scale.** Effectively yes, pending Mark's own words: the clinical audiogram (dialog, Bullseye audiogram card, measurements table row `BullseyeMeasurementsTable.tsx:72`) stays in dB HL (D12). This plan does not move it.
11. **SPL chart orientation.** Moot. There is no dB SPL speech chart on this card (Mark, 2026-11-16).
12. **Order with QVR-68.** Resolved. `AudiogramSpeechDotsLayer` stays, which agrees with QVR-68 D7. Speech dots remain a layer on the dB HL audiogram.
13. **Uncomfortable-level and speech points** are not converted (no unit on speech points). Confirm they stay out.
14. **Scope extension.** Resolved by Mark, 2026-11-16, 4:07 PM CT (Linear comments `dc1758ba` and `48163f61`). The extension is not confirmed. QVR-75 is SPL-to-HL conversion only. The single shared audiogram chart component is QVR-192. R-1 remains its own Mark gate, above.

## Out of scope → QVR-192

Moved here by Mark's ruling, or recorded as a known issue for that card:

- The dB SPL speech-audibility chart (R2's D10), `SpeechAudibilitySplChart`, and a louder-up SPL domain (Q11).
- The speech-chart SPL redraw and any dB SPL axis on those charts, including AC16 and AC17.
- Deleting `AudiogramSpeechDotsLayer`. It stays on this card.
- AC18, the off-scale marker. The known issue: speech dots whose computed level is outside `AUDIOGRAM_DB_HL_DOMAIN` are clamped flat onto the top edge (`audiogram-speech-dots.tsx:40` and `:62`). QVR-192 owns the rendering. If AC19 stays on QVR-75, the only data this card adds is `offScale` on the server coordinates, and that flag is itself pending Mark.
- The old AC19 visual redesign (aided cards redrawn as a new layout). The data-only rewrite is pending above, and Mark may still move it here or to a bug card.
- The single shared audiogram chart component that takes every layer (thresholds, aided and unaided, speech dots, markers). That component is QVR-192.

Also out of scope for this card, without moving to QVR-192:

Real conversion-table values. Opening or parsing licensed pack files. Re-keying or replacing the server speech-index offset arrays (QVR-107). Transcribing those arrays. The ASI audit gap (QVR-92). Changing `isAcScoringEar` or the SII formula. A second backfill writer or prior-values table. `platform_setting`. A native format 100/200 parser. Speech-point units. Any Python.

The speech-index readers are not in this list. How they consume converted HL is in the reader table, D16, R-1, and AC26.

## Left to a human

Merging this plan, merging the implementation, the table pull request, the backfill go, accepting R-1 (or pointing it at QVR-107), confirming or redirecting AC19, and tagging are Mark's. The person who tags copies the deploy order into the tag message.
