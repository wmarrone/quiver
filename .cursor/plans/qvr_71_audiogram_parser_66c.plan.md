---
name: QVR-71 audiogram parser 66c
overview: "Slice 66c of the HIMSA audiogram parser. SPL is labelled and kept off the HL chart and out of scoring first. Conversion to HL comes later, in the same classifier module, once the licensed reference table is under review. This page is the build contract. It extends QVR-69; it does not copy AudgDataV1, the classifier, or the fixture."
todos:
  - id: schema-and-chart
    content: Add levelUnit beside levelDb on the existing AudgDataV1 tone point, and stop drawing SPL or unknown units as HL
    status: pending
  - id: weighting-read
    content: Read StimulusdBWeighting inside stimulusSignalOutput.ts and ship the interim (label, exclude, fail closed)
    status: pending
  - id: reference-table
    content: After the licence yes, add the cited reference table under review and convert; a missing transducer stays interim
    status: pending
  - id: tests-docs
    content: Named business-rule tests, 90% floor, clinical docs, in-app help, and updocs
    status: pending
isProject: false
---

# QVR-71 — Audiogram parser 66c

Slice 3 of 4. QVR-69 (66a) ships first and owns the schema, the classifier, and the manifest. This slice branches from `feature/qvr-69-audiogram-parser-66a` and extends those three. QVR-70 (status) and QVR-72 (Weber/masking) are not parents and are not dependencies. Rebase onto 66a if that branch is still moving. If QVR-70 has already added fields on the same tone-point object, keep those fields and add the level fields beside them.

No application code lands with this plan. The Python port that produced the original matrix stays out of quiver and out of noah-tools.

No new PHI surface. Parse and display stay behind the existing PHI gate. Fixtures are the HIMSA synthetic records from QVR-69, plus inline synthetic XML with fake levels. Do not commit names, dates of birth, dates of service, real patient numbers, raw XML, or `pt:PublicData` into snapshots, logs, audit `details`, Linear, or the pull request description.

The ANSI S3.6-2018 and ISO 389-7 tables are licensed. Their values live only in the code file named below, after Mark confirms Arrow may commit them. They do not appear in this plan, in Linear, in a pull request description, or in operator docs.

## What is wrong today

Aligned with the 66a plan at `b5307988`. Parser citations still match master `9c2e6933`. QVR-69 has not created its files yet. This slice edits those files after they exist. It does not add a second schema, a second classifier, or a second copy of the XML.

`mapTonePointsFromHimsa` in [sunoNoahHimsaProjections.ts](apps/api/src/cdr/adapters/suno/sunoNoahHimsaProjections.ts) (line 231) stores `StimulusLevel` as `levelDb` (line 245) and never reads a unit. The ear copy of `AudMeasurementConditions` (line 273) keeps `StimulusdBWeighting` in the open `conditions` bag. Format 100 Test Audiogram is the record that shows this. That is D5.

[toChartSeries](packages/core-ui/src/components/audiogram/audg-data.ts) (line 230) plots every finite `levelDb`. The Y axis is hard-coded `Intensity (dB HL)` in [audiogram-chart.tsx](packages/core-ui/src/components/audiogram/audiogram-chart.tsx) (line 239). The tooltip in [audiogram-nearest-tooltip.tsx](packages/core-ui/src/components/audiogram/audiogram-nearest-tooltip.tsx) (line 20) and the screen-reader table (line 287) both say dB HL. An SPL threshold is drawn as if it were hearing level.

[extractAudiogramFromAudg](apps/api/src/services/bullseye/bullseyeMeasureExtract.ts) (line 69) and [extractAudiogramAtFrequencies](apps/api/src/services/arrowSpeechIndex/asiMeasureExtract.ts) (line 53) copy `levelDb` into the audiogram maps whenever the ear is air conduction. ASI then treats that number as dB HL inside `hlToEquivalentThresholdSpl`. Bullseye's ring score is still REM gain ([bullseye-clinical.md](docs/bullseye-clinical.md) units table); the extracted audiogram map is what the viewer and the compute payload show. Both maps must refuse an unconverted SPL point.

`clampAudiogramDbHl` in [audg-data.ts](packages/core-ui/src/components/audiogram/audg-data.ts) (line 128) only clamps the count-the-dots overlay. It is not an SPL-to-HL conversion, and this slice does not turn it into one.

`SII_RETSPL_DB` in [asiConfig.ts](apps/api/src/services/arrowSpeechIndex/asiConfig.ts) (line 46) and `THIRD_OCTAVE_RETSPL` in [asi-count-the-dots.ts](packages/core-ui/src/components/arrowSpeechIndex/asi-count-the-dots.ts) are ANSI S3.5 speech-band coefficients. They are the wrong reference for a pure-tone audiogram. This slice does not call them.

## Wait for QVR-69's files

Do not start the implementation commits until these paths from the 66a plan exist on the branch:

- [packages/types/src/audiogram/audgDataV1.ts](packages/types/src/audiogram/audgDataV1.ts) — the only `AudgDataV1`
- [packages/types/src/audiogram/himsa13Ids.ts](packages/types/src/audiogram/himsa13Ids.ts) — `HIMSA_13_RECORD_IDS`, ids and record names only
- [apps/api/src/cdr/adapters/suno/stimulusSignalOutput.ts](apps/api/src/cdr/adapters/suno/stimulusSignalOutput.ts) — the only classifier
- [apps/api/src/cdr/adapters/suno/__tests__/himsa13/manifest.ts](apps/api/src/cdr/adapters/suno/__tests__/himsa13/manifest.ts) — the only fixture index, importing those ids

Until then this card stays plan-only. Do not recreate those files here, and do not copy the XML or the `.bin` files into a second directory.

## Locked

- One weighting read. It is a function in `stimulusSignalOutput.ts`, next to `classifyStimulusSignalOutput`. HIMSA projection and the private-blob path both call it. There is no `stimulusDbWeighting.ts` and no second classifier.
- `levelDb` stays the raw `StimulusLevel`. Conversion writes a separate hearing-level number. It does not overwrite `levelDb`.
- Interim ships before any reference table exists. Explicit SPL is labelled dB SPL, omitted from the HL chart, and omitted from the Bullseye and ASI audiogram maps. An unrecognised weighting token fails closed the same way. Explicit `HL` is hearing level. A missing `StimulusdBWeighting` element is hearing level because that is the HIMSA format 500 default, pending Mark/LeBron ruling: keep HL vs fail closed.
- Conversion stays blocked until Mark confirms Arrow may commit ANSI S3.6-2018 and ISO 389-7 into this private repo. A licence "no" stops the conversion commit. It does not skip interim, and it does not get a guessed table.
- Priority when conversion is allowed: the device's own reference values when the record has them; otherwise ANSI S3.6-2018 for a transducer the table lists (TDH-39, TDH-49/50, ER-3A, bone vibrator, high-frequency earphones); otherwise ISO 389-7 for sound field; otherwise the point stays on the interim behaviour.
- A converted point records `device`, `ansi_s3_6_2018`, or `iso_389_7`. A point that was already HL has no reference.
- `headphone` from QVR-69 does not select TDH-39, TDH-49/50, or a high-frequency earphone. `insert` does not select ER-3A. Sound field selects ISO 389-7. Bone selects the bone-vibrator row. Anything the table does not list stays interim. No default transducer and no borrowed frequency.
- `isAcScoringEar` stays QVR-69's predicate: literal `AC` and a left or right ear. A missing or empty `StimulusSignalOutput` never counts as AC (BH-71-3), including when the level unit is HL. Sound field and bone stay out of the AC maps after conversion. Conversion changes the plotted hearing level. It does not make those ears air conduction.
- Chart symbols, transducer labels, CNT/DNT/NotMeasurable, and Weber/masking stay with their own slices.
- Stored rows are rewritten only by `CdrHarvestService.runClinicalMeasuresBackfill` ([CdrHarvestService.ts](apps/api/src/services/cdr/CdrHarvestService.ts) line 517). It re-fetches live from the vendor. It does not read `cdr_source_capture`. No new script. The score window applies once per backfill: prod commit 2b and the interim backfill are one step, and the conversion release and its backfill are a separate one step. Each has a prod dry run before the writing run. The dry run calls `runClinicalMeasuresBackfill` with the single `dryRun` flag QVR-69 adds, and it is gated on the commit SHA, the operator, and the environment. In prod it is a one-off ECS `RunTask` of the new image, the same shape as [scripts/cd/run-cdr-harvest-task.sh](scripts/cd/run-cdr-harvest-task.sh), while the service stays on the current image. Only the writing run is also gated on Mark's go link. Mark, 2026-10-14 15:42 CT: no rollback. Recovery is fix the code and re-run the corrected backfill. The card note is counts, with no patient data.
- TypeScript only.

## Review notes folded in

**Bob — the weighting read lives in the 66a module.** `readStimulusDbWeighting` sits in [stimulusSignalOutput.ts](apps/api/src/cdr/adapters/suno/stimulusSignalOutput.ts) and returns the unit plus the sanitized unrecognized token. The projection passes the string value in. It does not pass the conditions object. The web and the extractors never parse `StimulusdBWeighting` themselves. They read the fields this projection writes.

**Bob — interim ships before the table.** Commit 2a keeps SPL off the HL chart. Commit 2b writes the unit, drops SPL from scoring, and fails closed on an unknown weighting. Neither converts. Conversion is a later commit, and it does not open until the table commit is allowed. Interim is a shippable checkpoint. The card is done only after conversion is in as well, unless the split below moves conversion off this card.

**Bob — one score window per backfill. Use the 2a/2b names.** Commit 2a is the web: optional level fields, the tolerant parse, and the chart caption. It does not change scores and may ship first. Commit 2b is the API: the weighting read in the existing classifier, and the extractor gate. Prod release of 2b and the interim backfill are one Mark-gated step. There is no production window where 2b is scoring SPL as HL, or where stored rows still lack `levelUnit`, after that step. The conversion release and the conversion backfill are a second one-step window. The score window applies once per backfill, interim and conversion. They are not the same run.

**Bob — splitting conversion into its own card is pending a LeBron/Mark ruling.** Until that ruling, conversion stays specified on this card and stays out of interim 2b. If the ruling splits it, the conversion section moves with the new card. Interim still ships from this one.

**BH-71-1 — the table is a reviewed file, and a miss stays interim.** When the licence allows it, add [splToHlReference.ts](apps/api/src/cdr/adapters/suno/splToHlReference.ts). The file header cites ANSI S3.6-2018 and ISO 389-7, including the edition. `stimulusSignalOutput.ts` is the only caller. A transducer key that is not in the table, and a frequency that is not in that transducer's row, leave the point on interim behaviour: `levelUnit: 'spl'`, no `levelDbHl`, not plotted as HL, not scored. The lookup returns a miss. It does not substitute another transducer, a neighbour frequency, or `SII_RETSPL_DB`.

**BH-71-2 — the audit summary, and a dry-run count. No rollback.** The interim backfill and the conversion backfill both inherit QVR-69's `patient_measure_backfill` summary: `operatorSlug`, `environment` from [getEnvName](apps/api/src/config/env.ts), `startedAt` and `finishedAt` in UTC, `commitSha` (`QUIVER_COMMIT_SHA`, the full `GITHUB_SHA`), and `markGoUrl` on the writing run. The conversion run most of all uses that same summary, because that is the run that changes hearing levels.

Mark, 2026-10-14 15:42 CT: there is no rollback for these backfills. Recovery is fix the code and re-run the corrected backfill. Do not add a prior-values table, a restore mode, or a changed-source-record proof.

The prod dry run is gated on `commitSha`, `operatorSlug`, and `environment`. It does not require `markGoUrl`. It is a one-off ECS `RunTask` of the new image while the service stays on the current image. The writing run uses the same three gates and is also gated on `markGoUrl`. Prod refuses that write when the commit SHA, the operator, or the environment is missing, or when `markGoUrl` is missing. Both modes are the same `runClinicalMeasuresBackfill`, selected by the single `dryRun` flag from QVR-69. There is no second dry-run path. `dryRun: true` reports `audg_projection_would_change` and does not write. The write reports `audg_projection_changed`. Interim has one of each. Conversion has its own pair. Both counts are integers on the card. No patient data. The implementation pull request does not fire the dry run or the write.

**BH-71-3 — a missing or empty stimulus is never AC.** `isAcScoringEar` is true only for the literal `AC` on a left or right ear, the rule QVR-69's commit 2b already locks. This slice does not put the `!= null && !== 'AC'` check back. Null conditions, a missing `StimulusSignalOutput`, `''`, and whitespace contribute no Bullseye thresholds and no ASI thresholds. An HL level, including the missing-weighting default below, does not turn that ear into AC. The named test is `missing StimulusSignalOutput is not air conduction`. It is pure. It does not read `created_at`. It calls both extractors with the field missing, `''`, and whitespace, and once more with the field missing and `levelUnit: 'hl'`.

**HIMSA default for a missing weighting element. Pending Mark/LeBron ruling: keep HL vs fail closed.** HIMSA Audiogram format 500 (`http://www.himsa.com/Measurement/Audiogram`) is the XML translation of format 200 (`AUDDEF.H`, `TAudioSession`). On `AudMeasurementConditions`, `StimulusdBWeighting` is optional, and the format 500 schema default for that element is `HL`. An omitted element is hearing level. The named test is `missing StimulusdBWeighting is HL`. An empty element is not that default: `''` and whitespace are `unknown` and fail closed. If the ruling is fail closed, the omitted element becomes `unknown` and the named test is rewritten to that result. Until the ruling, the projection stores `hl`.

**BH-66-3 — unknown weighting fails closed.** A non-empty token that is not an exact HL token and not an exact SPL token is `unknown`. It is labelled as unrecognised, omitted from the HL chart, and omitted from both audiogram maps. Matching is a whole token, case-insensitive, after trim. `HLX` and `SPLHL` are unknown. So is any token that merely contains `hl` or `spl`.

**BH-69-1 — reuse the sanitizer already in the classifier module.** An unrecognized weighting token is vendor data. The same private sanitizer QVR-69 uses strips C0 and C1 controls, U+2028 and U+2029, and the bidi controls U+200E, U+200F, U+202A–U+202E, and U+2066–U+2069 (BH-69-1a), then caps the result at 64 characters. `readStimulusDbWeighting` returns that string. The projection passes it to the injected `onUnrecognized` hook QVR-69 already threads to the harvest logger. Tests pass a spy, including a token that contains a line separator and a bidi override. Do not log the conditions object, the XML, a patient id, an org id, or a measure slug. Do not add a logger call inside the module. The chart does not print the raw token.

**BH-66-1 — synthetic only.** Inline fixtures use fake frequencies and fake levels. The 31-record test uses the manifest QVR-69 checks in. No Arrow export.

**Licensed numbers stay in the code file.** The conversion pull request describes the file path, the edition citation, and the miss test. It does not paste table rows. Operator docs name the standards and the order of precedence. They do not list reference-equivalent thresholds. Linear comments, including the QVR-33 note, do not either.

**Backfill.** Specified under [Backfill](#backfill). This plan does not run it.

## Schema

Edit the tone point on `audgTonePointV1Schema` in [audgDataV1.ts](packages/types/src/audiogram/audgDataV1.ts). QVR-69 already moved it. Do not bump a v2.

- `levelDb` — unchanged. Raw `StimulusLevel`.
- `levelUnit` — optional `hl | spl | unknown`. Absent means a stored row this slice has not rewritten yet. A newly projected record with no weighting element stores `hl` under the HIMSA default above.
- `levelDbHl` — optional number. Present only when this slice converted SPL to hearing level. Absent on native HL and on interim SPL.
- `hlReference` — optional `device | ansi_s3_6_2018 | iso_389_7`. Present only when `levelDbHl` was produced by conversion.

`hearingLevelDb` lives next to the schema in `@quiver/types`, beside `isAcScoringEar`, so the web and both extractors share one rule (R3.5, R10.6):

- A finite `levelDbHl` is the hearing level.
- Otherwise `levelUnit` absent or `hl` uses `levelDb`.
- `spl` and `unknown` return null.

The chart, the Bullseye map, and both ASI maps call `hearingLevelDb`. A null drops that point. `isAcScoringEar` still runs first, and this slice does not change it.

`parseAudgData` preprocesses, then parses, the same way QVR-69 tolerates an unknown stimulus: a `levelUnit` string outside the enum becomes `unknown`, and the rest of the document is kept. An unknown unit does not throw and does not become HL. The API schema stays a strict enum. Extractors already drop a document that fails `safeParse`.

`conditions` stays the raw bag. Scoring, the chart, and labels do not read `StimulusdBWeighting` from it.

Speech points keep `stimulusLevelDb` with no unit. This slice does not reinterpret speech, masking levels, or `ptaAverages`. Uncomfortable-level sections go through the same tone-point mapper, so they store `levelUnit` too. The chart and the extractors read `ears` only.

## Weighting read

`readStimulusDbWeighting(raw)` in `stimulusSignalOutput.ts`:

| Input | levelUnit |
| --- | --- |
| Element absent | `hl` (HIMSA format 500 default). Pending Mark/LeBron ruling: keep HL vs fail closed |
| `''`, whitespace, or a non-string | `unknown` |
| Whole token `HL`, any case | `hl` |
| Whole token `SPL`, any case | `spl` |
| Any other non-empty token | `unknown` |

The HIMSA call site reads `AudMeasurementConditions.StimulusdBWeighting` (and the camel-case key the existing XML decoder already produces for sibling elements). The private-blob call site reads the weighting element on `Parameters` when the format-100 record or another manifest record shows one. If that element is absent, the point stores `hl` under the same default. Both call sites pass a string, or the absence of one, into the one function.

When the 31-record run finds another exact token, add that token as an alias in this function and name the manifest id in the test. Do not add a substring rule to absorb it.

The projection copies the unit onto every tone point in that section. `levelDb` is still the raw number. Interim does not set `levelDbHl` or `hlReference`.

A test with `levelUnit: 'spl'` and a conditions bag that still says `HL` shows the structured field wins. A test that leaves `levelUnit` unset and puts `SPL` only in the bag shows the chart and the extractors still treat the point as legacy HL. That is the proof there is no second reader.

## Chart and scores (interim)

`toChartSeries` plots a point only when `hearingLevelDb` returns a number, and that number is the Y value. An SPL point's raw `levelDb` never becomes a plotted Y, a tooltip value, or a cell under `Level (dB HL)`.

The axis label stays `Intensity (dB HL)`. The screen-reader table keeps that header and lists only plotted points.

`withheldLevelNote` in [audg-data.ts](packages/core-ui/src/components/audiogram/audg-data.ts) returns a short caption. SPL points produce "dB SPL" and the count withheld. Unknown points produce "level unit not recognised" and the count withheld. The caption does not include the vendor token. A second screen-reader table, headed `Level (dB SPL)`, may list withheld SPL levels. Those rows are absent from the dB HL table.

`AudiogramChart` takes the caption as an optional prop. The three callers that already use `toChartSeries` pass it: [audiogram-dialog.tsx](packages/core-ui/src/components/audiogram/audiogram-dialog.tsx), [BullseyeChartsPanel.tsx](apps/web/src/components/bullseye/BullseyeChartsPanel.tsx), and [asi-audiogram-panel.tsx](packages/core-ui/src/components/arrowSpeechIndex/asi-audiogram-panel.tsx). An SPL-only record leaves the HL series empty and shows the caption. `hasPlottableAudiogram` is true only when some point has a hearing level, so an SPL-only record does not look like a blank failure.

The tooltip appends the reference name only when `hlReference` is set: device reference, ANSI S3.6-2018, or ISO 389-7. Interim points have none.

Both extractors skip a point whose `hearingLevelDb` is null. They store the hearing level, never the raw SPL, when conversion has filled `levelDbHl`.

`clampAudiogramDbHl` stays the speech-overlay clamp.

Deploy order, written in the implementation pull request and in [docs/noah-clinical-measures.md](docs/noah-clinical-measures.md), after QVR-69's own web-then-API note:

1. Release commit 2a, the web image that omits `spl` and `unknown` from the HL series, plots `levelDbHl` when it is present, and shows the caption. 2a does not change scores.
2. Release commit 2b, the API image that writes `levelUnit`, in the same Mark-gated step as the interim backfill. Do not put 2b in prod and backfill later.

Old web plus a new API is the failure mode: the old chart ignores `levelUnit` and draws raw SPL on the HL axis. New web plus the current API still draws today's points, because `levelUnit` is absent.

There is no changelog file. The pull request body is the release note. The person who tags the release copies the deploy-order paragraph into the tag message.

## Reference table and conversion

This commit waits on Mark, and on the LeBron/Mark ruling about splitting it onto its own card. The open question from the card stands: Arrow's shared box has ANSI S3.5-2007 (`ANSI-SII-2007.pdf` under `_released/FEAT-25`) and no S3.6 copy. If Arrow does not already hold ANSI S3.6-2018 and ISO 389-7, those are purchased before this commit. A licence "no" stops the commit. Interim stays as it shipped. A split ruling moves this section; it does not pull conversion into interim 2b.

[splToHlReference.ts](apps/api/src/cdr/adapters/suno/splToHlReference.ts) holds the numbers and the edition citation. The header says the values are licensed and are not copied into Linear, pull request text, or docs. The lookup takes a transducer key and a frequency and returns either an offset or a miss.

Keys: `tdh_39`, `tdh_49_50`, `er_3a`, `bone`, `high_frequency_earphone`, `sound_field`. The first five cite ANSI S3.6-2018. `sound_field` cites ISO 389-7.

`applySplToHl` stays in `stimulusSignalOutput.ts`. Formula, with no table digits: hearing level equals the raw stimulus level minus the reference offset. The function sets `levelDbHl` and `hlReference` together. A miss returns the point unchanged, still interim.

Device reference wins over the table when the record carries one. Before coding that branch, read the format-100 manifest record and any other manifest record whose audiometer or conditions block carries calibration, and write the element names on the card. The note names elements. It does not include offsets, patient data, or standard-table digits. If no record has a device reference, the device path is an inline synthetic fixture only, and the format-100 record takes whichever of the ANSI, ISO, or interim paths its own transducer and weighting support.

The synthetic device fixture uses a sentinel offset of 100. That value is not a reference-equivalent threshold. The test sets raw `levelDb` to 40 and expects `levelDbHl` of -60, `hlReference: 'device'`, and `levelDb` still 40. Those three numbers are the fixture, not a standard.

Transducer selection:

| Record says | Table key |
| --- | --- |
| Sound field (`FreeField*`, or QVR-69 `transducer: sound_field`) and the unit is SPL | `sound_field` |
| Bone, and the unit is SPL | `bone` |
| The record names TDH-39 | `tdh_39` |
| The record names TDH-49 or TDH-50 | `tdh_49_50` |
| The record names ER-3A | `er_3a` |
| The record names a high-frequency earphone the table lists | `high_frequency_earphone` |
| Air conduction or insert with no model, or a model the table does not list | miss, stay interim |

The model element name comes from the same fixture pass as the device-reference elements. Do not invent it, and do not treat QVR-69's `headphone` or `insert` as a model.

A frequency the chosen row does not list is a miss for that point only. Sibling points on the same ear still convert. No interpolation.

Sound-field and bone points that convert receive `levelDbHl` for the chart and stay out of the AC maps because `isAcScoringEar` is still false. Headphone and insert points that convert enter the maps through `hearingLevelDb`, which returns `levelDbHl`.

The conversion pull request asks the reviewer to compare `splToHlReference.ts` to the licensed PDF. The tests that lock a real offset import the lookup; they do not copy a second grid into the test file or the pull request body. The miss tests need no table digits.

## Fixture

Use [HIMSA_13_RECORDS](apps/api/src/cdr/adapters/suno/__tests__/himsa13/manifest.ts). Do not copy a record into a new directory.

The format-100 test selects the one manifest row whose format is 100 and puts that id in the test name. It runs `projectAudgFromHimsa` on that row. Interim asserts the `levelUnit` the record's weighting token produces, and asserts an SPL result is absent from `toChartSeries` and from both audiogram maps. After conversion, the same test asserts `hlReference` for the path that record actually takes.

Inline synthetic XML covers HL, SPL, a missing weighting element, an empty weighting element, `HLX`, a missing stimulus, the sentinel device offset, each table key, a missing transducer (`SyntheticPhone`), and a missing frequency. The manifest imports [himsa13Ids.ts](packages/types/src/audiogram/himsa13Ids.ts). The manifest test is additional CI, not a replacement for the inline cases, and it is not skipped. Mark's 2026-10-14 HIMSA fixture licence approval is what puts the pack in the repo.

Snapshots gain `levelUnit`, and after conversion `levelDbHl` and `hlReference`. They still do not store raw XML or `pt:PublicData`.

## Backfill

Do not run prod from the implementation pull request. The only writer is `runClinicalMeasuresBackfill`. Add no second writer and no prior-values table.

Both the interim run and the conversion run re-fetch live from the vendor. [executeClinicalMeasuresBackfillBackground](apps/api/src/services/cdr/CdrHarvestService.ts) already calls `harvestAllNoahClinicalPatients` with a live client. It does not read `cdr_source_capture`. That live re-fetch reproduces the stored projection exactly only while the vendor's data is unchanged. The dry run and the write are the same function: `runClinicalMeasuresBackfill` with the single `dryRun` flag QVR-69 adds. There is no second path. `dryRun: true` uses that live fetch, reports `audg_projection_would_change`, and does not call the measure writer. `dryRun: false` is the writing run and reports `audg_projection_changed`.

Each writing run records QVR-69's summary fields: `operatorSlug`, `environment`, `startedAt`, `finishedAt`, `commitSha`, and `markGoUrl`. The prod dry run records the same fields except that `markGoUrl` is not required. A prod dry run is refused when `getEnvName()` is prod and `commitSha`, `operatorSlug`, or `environment` is missing. `markGoUrl` is not part of that check. A prod write is refused when the commit SHA, the operator, or the environment is missing, or when `markGoUrl` is missing.

In prod the dry run is a one-off ECS `RunTask` of the new image, with that image's `QUIVER_COMMIT_SHA`, the same shape as [scripts/cd/run-cdr-harvest-task.sh](scripts/cd/run-cdr-harvest-task.sh): register that image and run it once. The service stays on the current image. Do not call `syncClinicalMeasures` on the running service for this dry run, because that process is still the current image. The one-off process calls `runClinicalMeasuresBackfill` with `dryRun: true`. The writing run is the existing attended backfill on the service after that image is released, and it is the only run also gated on Mark's go link.

The score window applies once per run.

1. Interim. After commit 2b is in test, call `runClinicalMeasuresBackfill` with `dryRun: true`, then a second writing pass on the same synthetic rows. Post the test counts. In prod, `RunTask` the new image while the service stays on the current image, and post `audg_projection_would_change`. Mark's go, then prod release of 2b and the write, together. The write reports `audg_projection_changed`. SPL rows leave the maps in that one step.
2. Conversion. The same sequence on its own image: test `dryRun: true`, re-run proof, prod `RunTask` of that image with `audg_projection_would_change`, then a separate go and the write with `audg_projection_changed`. Some SPL rows return as hearing level. This run does not share the interim window.

Re-run proof, for each of those two writers. On a synthetic org, run the writing backfill a second time without changing the vendor body. `audg_projection_changed` is 0, and each rewritten measure's `data` is byte-identical to the first write. The test fails if the second pass changes a byte. That identity holds only while the vendor's data is unchanged.

Mark, 2026-10-14 15:42 CT: neither run has a rollback. If a write is wrong, fix the code and re-run the corrected backfill, dry-run count first. Do not restore from a saved prior, and do not read `cdr_source_capture` to rebuild the projection. The card notes are the integers and nothing else.

## QVR-33

After the format-100 row has been projected, comment on QVR-33. The comment says whether that row's `levelUnit` is `spl`, and whether D5 explains the card. Include the manifest id and the unit. Omit levels, names, and every reference-table digit. This plan does not post the comment. The implementation does, once the projection result is known. The comment does not close QVR-33 by itself.

## Docs, help, and coverage

Update, then `pnpm updocs`. Each of these is in the operator-docs manifest:

- [docs/noah-clinical-measures.md](docs/noah-clinical-measures.md) §6.1 — `levelDb` is the raw stimulus level, `levelUnit` says which scale, unconverted SPL is withheld, and the web-then-API order for this slice.
- [docs/arrow-speech-index-clinical.md](docs/arrow-speech-index-clinical.md) — SPL thresholds are excluded until converted; the index reads hearing level only. Name the precedence (device, then ANSI S3.6-2018 by transducer, then ISO 389-7 for sound field, otherwise SPL). Interim copy says conversion is not active yet. The conversion commit updates that sentence.
- [docs/bullseye-clinical.md](docs/bullseye-clinical.md) — the units table stays accurate: the ring score is dB gain. Add that an SPL audiogram is labelled and omitted from the displayed audiogram map until it is hearing level.
- [docs/arrow-speech-index-engineering.md](docs/arrow-speech-index-engineering.md) and [docs/bullseye-engineering.md](docs/bullseye-engineering.md) — the extractors call `hearingLevelDb`. Pure-tone conversion does not use `SII_RETSPL_DB`.

Operator docs do not link to this plan or to `AGENTS.md`.

In-app help is the existing ASI popover in [asi-audiogram-panel.tsx](packages/core-ui/src/components/arrowSpeechIndex/asi-audiogram-panel.tsx) (the count-the-dots info button) plus the chart caption above. One short paragraph: SPL is labelled and left off the dB HL chart, an unrecognised unit is left off and out of the score, and conversion uses the device reference, then ANSI S3.6-2018 for a named transducer, then ISO 389-7 for sound field, and otherwise stays SPL. Interim says the conversion step is not active yet.

No new route, no new feature key, no `packages/api-client` method. The AUDG payload already travels on the patient-detail and Bullseye/ASI responses. The UI change is the shared chart those screens already render.

Coverage (R9.3, R10.3). The floor is 90% statements, branches, functions, and lines, `perFile: true`, on every new or changed module. QVR-69 adds `stimulusSignalOutput.ts`, the extractors, `audg-data.ts`, and `audgDataV1.ts` to the existing include lists. This slice keeps those entries and, in the conversion commit only, adds `splToHlReference.ts` to [apps/api/vitest.config.ts](apps/api/vitest.config.ts) and to the coverage invocation in [apps/api/package.json](apps/api/package.json). Leave `contentDisposition.ts` on the list. Do not lower a threshold. Do not add assertion-free tests (R10.4).

`hearingLevelDb` and `applySplToHl` switch exhaustively (R3.6). The module stays free of `Request` and of logger calls (R3.4).

## Tests that would fail on today's code

Write these against the requirement (R10.1, R10.2, R10.5). A regenerated snapshot is not the proof.

Interim:

- An SPL point is absent from `toChartSeries`, from the dB HL screen-reader column, and from the tooltip. The axis still says dB HL. The caption says dB SPL.
- The same SPL point is absent from the Bullseye audiogram map and from both ASI audiogram maps. An HL point with the same raw number is present in all three.
- `HLX` and a missing-but-nonempty garbage token are `unknown`, labelled unrecognised, not scored, and not drawn as HL. The spy receives only the sanitized token, including one token that contains a line separator and a bidi override.
- `missing StimulusdBWeighting is HL`: an omitted element is plotted and scored as hearing level. `''` and whitespace are `unknown` and are not. Pending Mark/LeBron ruling: keep HL vs fail closed.
- `missing StimulusSignalOutput is not air conduction`: a missing field, `''`, whitespace, and a missing field paired with `levelUnit: 'hl'` contribute no Bullseye thresholds and no ASI thresholds (BH-71-3). The test does not read `created_at`.
- Explicit `HL` stays plotted and scored.
- A second interim backfill on unchanged synthetic vendor data reports `audg_projection_changed` of 0, and the stored `data` is byte-identical to the first write. The conversion writer has the same proof.
- The format-100 manifest id is asserted by name.
- Structured `levelUnit` wins over a contradictory `conditions` bag.

Conversion, after the licence yes:

- Sentinel device offset 100 on raw 40 yields hearing level -60, reference `device`, raw `levelDb` unchanged, and the table is not consulted.
- Each table key sets the matching `hlReference` (`ansi_s3_6_2018` or `iso_389_7` for sound field). `levelDbHl` equals raw minus the offset from `splToHlReference.ts`.
- `SyntheticPhone`, and a frequency the chosen row does not list, stay interim (BH-71-1).
- A converted sound-field point can plot and still fails `isAcScoringEar`, so it stays out of both AC maps.
- A converted insert or headphone point enters the maps as `levelDbHl`, not as the raw SPL.

## Commit order

2a. Web only. Optional `levelUnit`, `levelDbHl`, and `hlReference` on the existing tone point. Tolerant parse. Chart omission, caption, and `hearingLevelDb`. The API does not write `levelUnit` in this commit, and it does not change scoring.
2b. API. `readStimulusDbWeighting` in the existing classifier module, both projection call sites, and the extractor gate. Named tests: `missing StimulusdBWeighting is HL`, `missing StimulusSignalOutput is not air conduction`, and the re-run proof (`audg_projection_changed` is 0 and `data` is byte-identical). Format-100 manifest assertion. Docs for the interim behaviour, `pnpm updocs`. Prod 2b and the interim write are one step, after the one-off dry run of the new image posts `audg_projection_would_change`. That dry run is gated on the commit SHA, the operator, and the environment.
3. Stop until Mark allows ANSI S3.6-2018 and ISO 389-7 in the repo, until the fixture pass has named the device-reference and transducer-model elements, and until LeBron and Mark rule on splitting this commit onto its own card. Then add `splToHlReference.ts`, `applySplToHl`, the BH-71-1 miss test, the per-path tests, the conversion re-run proof, the doc sentence that conversion is active, and `pnpm updocs`. That release and the conversion write are one step, after their own one-off dry run of that image, gated the same way. The pull request body cites the file and the edition and does not paste values.

The implementation pull request states the 2a-then-2b order, the one score window per backfill, the live vendor re-fetch, the single `dryRun` flag, the two count names, the dry-run gate (commit SHA, operator, and environment) against the write's extra `markGoUrl` gate, and Mark's no-rollback decision. It does not fire either backfill.

## Out of scope

QVR-69's classifier tokens, symbols, and the literal-`AC` predicate, except the BH-71-3 test that the predicate still holds. CNT/DNT/NotMeasurable (QVR-70). Weber and masking levels (QVR-72). The display key (QVR-68). New measures (QVR-67). QA seeding (QVR-61), which imports `himsa13Ids.ts` and does not import this slice's tests. Speech-point units. PTA recomputation. Bullseye or ASI scoring formulas. A native format 100/200 binary parser. A second backfill writer. A prior-values table, a restore mode, or a changed-source rollback proof. Using `SII_RETSPL_DB` as the audiogram reference. Any Python. Any copy of the licensed tables outside `splToHlReference.ts`.

## Done when

The card's done-when list, plus the notes above. In particular: SPL is never drawn as HL; unknown weighting is labelled and not scored; `missing StimulusdBWeighting is HL` cites the format 500 default and is marked pending Mark/LeBron ruling: keep HL vs fail closed; `missing StimulusSignalOutput is not air conduction` passes for a missing field, an empty field, and a missing field with an HL unit; a transducer missing from the table stays interim; the reference file cites its source and edition and its values are absent from Linear and from pull request text; clinical docs and the in-app help describe the precedence and when values stay SPL; QVR-33 has the comment; each backfill has one score window; the prod dry run is a one-off ECS `RunTask` of the new image while the service stays on the current image, gated on the commit SHA, the operator, and the environment, and it reports `audg_projection_would_change` through the single `dryRun` flag; the write reports `audg_projection_changed` and is also gated on Mark's go link; a second backfill changes nothing only while the vendor's data is unchanged; both runs re-fetch live from the vendor and do not read `cdr_source_capture`; the writing summary has the operator, environment, start, end, commit SHA, and Mark's link; there is no rollback; both prod writes are still waiting on Mark; the card notes are counts only.
