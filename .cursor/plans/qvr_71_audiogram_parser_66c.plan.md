---
name: QVR-71 audiogram parser 66c
overview: "Slice 66c of the HIMSA audiogram parser. SPL is labelled and kept off the HL chart and out of scoring. This page is the build contract. It extends QVR-69; it does not copy AudgDataV1, the classifier, the fixture, or the backfill section."
todos:
  - id: schema-and-chart
    content: Add levelUnit beside levelDb on the existing AudgDataV1 tone point, and stop drawing SPL or unknown units as HL
    status: pending
  - id: weighting-read
    content: Read StimulusdBWeighting inside stimulusSignalOutput.ts and ship labelling, exclusion, and fail-closed unknown tokens
    status: pending
  - id: tests-docs
    content: Named business-rule tests, 90% floor, clinical docs, in-app help, and updocs
    status: pending
isProject: false
---

# QVR-71 — Audiogram parser 66c

Slice 3 of 4. QVR-69 (66a) ships first and owns the schema, the classifier, the manifest, and the backfill. This slice branches from `feature/qvr-69-audiogram-parser-66a` and extends those. QVR-70 (status) and QVR-72 (Weber/masking) are not parents and are not dependencies. Rebase onto 66a if that branch is still moving. If QVR-70 has already added fields on the same tone-point object, keep those fields and add the level field beside them.

SPL-to-HL conversion is QVR-75.

No application code lands with this plan. The Python port that produced the original matrix stays out of quiver and out of noah-tools.

No new PHI surface. Parse and display stay behind the existing PHI gate. Fixtures are the HIMSA synthetic records from QVR-69, plus inline synthetic XML with fake levels. Do not commit names, dates of birth, dates of service, real patient numbers, raw XML, or `pt:PublicData` into snapshots, logs, audit `details`, Linear, or the pull request description.

## What is wrong today

Aligned with the 66a plan at `9bfb3625`. Parser citations still match master `9c2e6933`. QVR-69 has not created its files yet. This slice edits those files after they exist. It does not add a second schema, a second classifier, or a second copy of the XML.

`mapTonePointsFromHimsa` in [sunoNoahHimsaProjections.ts](apps/api/src/cdr/adapters/suno/sunoNoahHimsaProjections.ts) (line 231) stores `StimulusLevel` as `levelDb` (line 245) and never reads a unit. The ear copy of `AudMeasurementConditions` (line 273) keeps `StimulusdBWeighting` in the open `conditions` bag. Format 100 Test Audiogram is the record that shows this. That is D5.

[toChartSeries](packages/core-ui/src/components/audiogram/audg-data.ts) (line 230) plots every finite `levelDb`. The Y axis is hard-coded `Intensity (dB HL)` in [audiogram-chart.tsx](packages/core-ui/src/components/audiogram/audiogram-chart.tsx) (line 239). The tooltip in [audiogram-nearest-tooltip.tsx](packages/core-ui/src/components/audiogram/audiogram-nearest-tooltip.tsx) (line 20) and the screen-reader table (line 287) both say dB HL. An SPL threshold is drawn as if it were hearing level.

[extractAudiogramFromAudg](apps/api/src/services/bullseye/bullseyeMeasureExtract.ts) (line 69) and [extractAudiogramAtFrequencies](apps/api/src/services/arrowSpeechIndex/asiMeasureExtract.ts) (line 53) copy `levelDb` into the audiogram maps whenever the ear is air conduction. ASI then treats that number as dB HL inside `hlToEquivalentThresholdSpl`. Bullseye's ring score is still REM gain ([bullseye-clinical.md](docs/bullseye-clinical.md) units table); the extracted audiogram map is what the viewer and the compute payload show. Both maps must refuse an SPL point and an unknown unit.

`clampAudiogramDbHl` in [audg-data.ts](packages/core-ui/src/components/audiogram/audg-data.ts) (line 128) only clamps the count-the-dots overlay. It is not an SPL-to-HL conversion, and this slice does not turn it into one.

## Wait for QVR-69's files

Do not start the implementation commits until these paths from the 66a plan exist on the branch:

- [packages/types/src/audiogram/audgDataV1.ts](packages/types/src/audiogram/audgDataV1.ts) — the only `AudgDataV1`
- [packages/types/src/audiogram/himsa13Ids.ts](packages/types/src/audiogram/himsa13Ids.ts) — `HIMSA_13_RECORD_IDS`, ids and record names only
- [apps/api/src/cdr/adapters/suno/stimulusSignalOutput.ts](apps/api/src/cdr/adapters/suno/stimulusSignalOutput.ts) — the only classifier
- [apps/api/src/cdr/adapters/suno/__tests__/himsa13/manifest.ts](apps/api/src/cdr/adapters/suno/__tests__/himsa13/manifest.ts) — the only fixture index, importing those ids

Until then this card stays plan-only. Do not recreate those files here, and do not copy the XML or the `.bin` files into a second directory.

## Locked

- One weighting read. It is a function in `stimulusSignalOutput.ts`, next to `classifyStimulusSignalOutput`. HIMSA projection and the private-blob path both call it. There is no `stimulusDbWeighting.ts` and no second classifier.
- `levelDb` stays the raw `StimulusLevel`. This card does not overwrite it and does not write a converted hearing level beside it.
- Explicit SPL is labelled dB SPL, omitted from the HL chart, and omitted from the Bullseye and ASI audiogram maps. An unrecognised weighting token fails closed the same way. Explicit `HL` is hearing level. A missing `StimulusdBWeighting` element is hearing level because that is the HIMSA format 500 default. Mark, 2026-10-14 4:01 PM CT.
- `isAcScoringEar` stays QVR-69's predicate: literal `AC` and a left or right ear. A missing or empty `StimulusSignalOutput` never counts as AC (BH-71-3), including when the level unit is HL. Sound field and bone stay out of the AC maps. Labelling changes which points are drawn and scored. It does not make those ears air conduction.
- Chart symbols, transducer labels, CNT/DNT/NotMeasurable, and Weber/masking stay with their own slices.
- Stored rows are rewritten only by the backfill QVR-69 already owns. This card adds no writer. The score window applies once: prod commit 2b and this labelling backfill are one step. The card note is counts, with no patient data. The run itself is [Backfill](#backfill).
- TypeScript only.

## Review notes folded in

**Bob — the weighting read lives in the 66a module.** `readStimulusDbWeighting` sits in [stimulusSignalOutput.ts](apps/api/src/cdr/adapters/suno/stimulusSignalOutput.ts) and returns the unit plus the sanitized unrecognized token. The projection passes the string value in. It does not pass the conditions object. The web and the extractors never parse `StimulusdBWeighting` themselves. They read the field this projection writes.

**Bob — link the backfill, do not copy it.** Gates, the `dryRun` flag, the count names, the live re-fetch, re-derive, `audg_stimulus_undetermined`, BH-66-7, and BH-66-8 are defined once in QVR-69. This plan points at that section.

**Bob — one score window. Use the 2a/2b names.** Commit 2a is the web: optional `levelUnit`, the tolerant parse, and the chart caption. It does not change scores and may ship first. Commit 2b is the API: the weighting read in the existing classifier, and the extractor gate. Prod release of 2b and the labelling backfill are one Mark-gated step. There is no production window where 2b is scoring SPL as HL, or where stored rows still lack `levelUnit`, after that step.

**Mark, 2026-10-14 4:01 PM CT — a missing weighting element stays HL.** HIMSA Audiogram format 500 (`http://www.himsa.com/Measurement/Audiogram`) is the XML translation of format 200 (`AUDDEF.H`, `TAudioSession`). On `AudMeasurementConditions`, `StimulusdBWeighting` is optional, and the format 500 schema default for that element is `HL`. An omitted element is hearing level. The named test is `missing StimulusdBWeighting is HL`. That test pins the omitted element only. Commit 2b does not wait on a further ruling.

**BH-66-3 — unknown weighting fails closed, and that branch has its own named test.** A non-empty token that is not an exact HL token and not an exact SPL token is `unknown`. `''` and whitespace are `unknown` too. An empty element is not the HIMSA default. `unknown` is labelled as unrecognised, omitted from the HL chart, and omitted from both audiogram maps. Matching is a whole token, case-insensitive, after trim. `HLX` and `SPLHL` are unknown. So is any token that merely contains `hl` or `spl`. The named test is `unknown StimulusdBWeighting fails closed`.

**BH-71-2 — inherit the audit summary. No rollback.** The labelling backfill uses QVR-69's `patient_measure_backfill` summary and the same dry run. Mark, 2026-10-14 15:42 CT: there is no rollback for this backfill. Recovery is fix the code and re-run the corrected backfill. Do not add a prior-values table, a restore mode, or a changed-source-record proof. Details live in the linked backfill section. This plan does not restate them.

**BH-71-3 — a missing or empty stimulus is never AC.** `isAcScoringEar` is true only for the literal `AC` on a left or right ear, the rule QVR-69's commit 2b already locks. This slice does not put the `!= null && !== 'AC'` check back. Null conditions, a missing `StimulusSignalOutput`, `''`, and whitespace contribute no Bullseye thresholds and no ASI thresholds. An HL level, including the missing-weighting default, does not turn that ear into AC. The named test is `missing StimulusSignalOutput is not air conduction`. It is pure. It does not read `created_at`. It calls both extractors with the field missing, `''`, and whitespace, and once more with the field missing and `levelUnit: 'hl'`.

**BH-69-1 — reuse the sanitizer already in the classifier module.** An unrecognized weighting token is vendor data. The same private sanitizer QVR-69 uses strips C0 and C1 controls, U+2028 and U+2029, and the bidi controls U+200E, U+200F, U+202A–U+202E, and U+2066–U+2069 (BH-69-1a), then caps the result at 64 characters. `readStimulusDbWeighting` returns that string. The projection passes it to the injected `onUnrecognized` hook QVR-69 already threads to the harvest logger. Tests pass a spy, including a token that contains a line separator and a bidi override. Do not log the conditions object, the XML, a patient id, an org id, or a measure slug. Do not add a logger call inside the module. The chart does not print the raw token.

**BH-66-1 — synthetic only.** Inline fixtures use fake frequencies and fake levels. The 31-record test uses the manifest QVR-69 checks in. No Arrow export.

## Schema

Edit the tone point on `audgTonePointV1Schema` in [audgDataV1.ts](packages/types/src/audiogram/audgDataV1.ts). QVR-69 already moved it. Do not bump a v2.

- `levelDb` — unchanged. Raw `StimulusLevel`.
- `levelUnit` — optional `hl | spl | unknown`. Absent means a stored row this slice has not rewritten yet. A newly projected record with no weighting element stores `hl`.

`hearingLevelDb` lives next to the schema in `@quiver/types`, beside `isAcScoringEar`, so the web and both extractors share one rule (R3.5, R10.6):

- `levelUnit` absent or `hl` uses `levelDb`.
- `spl` and `unknown` return null.

The chart, the Bullseye map, and both ASI maps call `hearingLevelDb`. A null drops that point. `isAcScoringEar` still runs first, and this slice does not change it.

`parseAudgData` preprocesses, then parses, the same way QVR-69 tolerates an unknown stimulus: a `levelUnit` string outside the enum becomes `unknown`, and the rest of the document is kept. An unknown unit does not throw and does not become HL. The API schema stays a strict enum. Extractors already drop a document that fails `safeParse`.

`conditions` stays the raw bag. Scoring, the chart, and labels do not read `StimulusdBWeighting` from it.

Speech points keep `stimulusLevelDb` with no unit. This slice does not reinterpret speech, masking levels, or `ptaAverages`. Uncomfortable-level sections go through the same tone-point mapper, so they store `levelUnit` too. The chart and the extractors read `ears` only.

## Weighting read

`readStimulusDbWeighting(raw)` in `stimulusSignalOutput.ts`:

| Input | levelUnit |
| --- | --- |
| Element absent | `hl` (HIMSA format 500 default). Mark, 2026-10-14 4:01 PM CT |
| `''`, whitespace, or a non-string | `unknown` |
| Whole token `HL`, any case | `hl` |
| Whole token `SPL`, any case | `spl` |
| Any other non-empty token | `unknown` |

The HIMSA call site reads `AudMeasurementConditions.StimulusdBWeighting` (and the camel-case key the existing XML decoder already produces for sibling elements). The private-blob call site reads the weighting element on `Parameters` when the format-100 record or another manifest record shows one. If that element is absent, the point stores `hl`. Both call sites pass a string, or the absence of one, into the one function.

When the 31-record run finds another exact token, add that token as an alias in this function and name the manifest id in the test. Do not add a substring rule to absorb it.

The projection copies the unit onto every tone point in that section. `levelDb` is still the raw number.

A test with `levelUnit: 'spl'` and a conditions bag that still says `HL` shows the structured field wins. A test that leaves `levelUnit` unset and puts `SPL` only in the bag shows the chart and the extractors still treat the point as legacy HL. That is the proof there is no second reader.

## Chart and scores

`toChartSeries` plots a point only when `hearingLevelDb` returns a number, and that number is the Y value. An SPL point's raw `levelDb` never becomes a plotted Y, a tooltip value, or a cell under `Level (dB HL)`.

The axis label stays `Intensity (dB HL)`. The screen-reader table keeps that header and lists only plotted points.

`withheldLevelNote` in [audg-data.ts](packages/core-ui/src/components/audiogram/audg-data.ts) returns a short caption. SPL points produce "dB SPL" and the count withheld. Unknown points produce "level unit not recognised" and the count withheld. The caption does not include the vendor token. A second screen-reader table, headed `Level (dB SPL)`, may list withheld SPL levels. Those rows are absent from the dB HL table.

`AudiogramChart` takes the caption as an optional prop. The three callers that already use `toChartSeries` pass it: [audiogram-dialog.tsx](packages/core-ui/src/components/audiogram/audiogram-dialog.tsx), [BullseyeChartsPanel.tsx](apps/web/src/components/bullseye/BullseyeChartsPanel.tsx), and [asi-audiogram-panel.tsx](packages/core-ui/src/components/arrowSpeechIndex/asi-audiogram-panel.tsx). An SPL-only record leaves the HL series empty and shows the caption. `hasPlottableAudiogram` is true only when some point has a hearing level, so an SPL-only record does not look like a blank failure.

Both extractors skip a point whose `hearingLevelDb` is null.

`clampAudiogramDbHl` stays the speech-overlay clamp.

Deploy order, written in the implementation pull request and in [docs/noah-clinical-measures.md](docs/noah-clinical-measures.md), after QVR-69's own web-then-API note:

1. Release commit 2a, the web image that omits `spl` and `unknown` from the HL series and shows the caption. 2a does not change scores.
2. Release commit 2b, the API image that writes `levelUnit`, in the same Mark-gated step as the labelling backfill. Do not put 2b in prod and backfill later.

Old web plus a new API is the failure mode: the old chart ignores `levelUnit` and draws raw SPL on the HL axis. New web plus the current API still draws today's points, because `levelUnit` is absent.

There is no changelog file. The pull request body is the release note. The person who tags the release copies the deploy-order paragraph into the tag message.

## Fixture

Use [HIMSA_13_RECORDS](apps/api/src/cdr/adapters/suno/__tests__/himsa13/manifest.ts). Do not copy a record into a new directory.

The format-100 test selects the one manifest row whose format is 100 and puts that id in the test name. It runs `projectAudgFromHimsa` on that row. It asserts the `levelUnit` the record's weighting token produces, and asserts an SPL result is absent from `toChartSeries` and from both audiogram maps.

Inline synthetic XML covers HL, SPL, a missing weighting element, an empty weighting element, `HLX`, and a missing stimulus. The manifest imports [himsa13Ids.ts](packages/types/src/audiogram/himsa13Ids.ts). The manifest test is additional CI, not a replacement for the inline cases, and it is not skipped. Mark's 2026-10-14 HIMSA fixture licence approval is what puts the pack in the repo.

Snapshots gain `levelUnit`. They still do not store raw XML or `pt:PublicData`.

## Backfill

Do not run prod from the implementation pull request. This card adds no writer and no prior-values table.

The labelling backfill inherits QVR-69's [Backfill](qvr_69_audiogram_parser_66a.plan.md#backfill): the single `dryRun` flag, `audg_projection_would_change`, `audg_projection_changed`, `audg_stimulus_undetermined`, the live re-fetch, the re-derive rule, BH-66-7, BH-66-8, the prod gates, and the rollback waiver. This plan does not restate that section.

The score window applies once. After commit 2b is in test, run that backfill's dry run, then the writing pass, on the same synthetic rows. Prod release of 2b and the write are one step. SPL rows leave the maps in that step. The write reports `audg_projection_changed`. The re-run proof in the linked section covers this writer.

## QVR-33

After the format-100 row has been projected, comment on QVR-33. The comment says whether that row's `levelUnit` is `spl`, and whether D5 explains the card. Include the manifest id and the unit. Omit levels and names. This plan does not post the comment. The implementation does, once the projection result is known. The comment does not close QVR-33 by itself.

## Docs, help, and coverage

Update, then `pnpm updocs`. Each of these is in the operator-docs manifest:

- [docs/noah-clinical-measures.md](docs/noah-clinical-measures.md) §6.1 — `levelDb` is the raw stimulus level, `levelUnit` says which scale, SPL is withheld, and the web-then-API order for this slice.
- [docs/arrow-speech-index-clinical.md](docs/arrow-speech-index-clinical.md) — SPL thresholds are excluded. The index reads hearing level only.
- [docs/bullseye-clinical.md](docs/bullseye-clinical.md) — the units table stays accurate: the ring score is dB gain. Add that an SPL audiogram is labelled and omitted from the displayed audiogram map.
- [docs/arrow-speech-index-engineering.md](docs/arrow-speech-index-engineering.md) and [docs/bullseye-engineering.md](docs/bullseye-engineering.md) — the extractors call `hearingLevelDb`.

Operator docs do not link to this plan or to `AGENTS.md`.

In-app help is the existing ASI popover in [asi-audiogram-panel.tsx](packages/core-ui/src/components/arrowSpeechIndex/asi-audiogram-panel.tsx) (the count-the-dots info button) plus the chart caption above. One short paragraph: SPL is labelled and left off the dB HL chart, and an unrecognised unit is left off and out of the score.

No new route, no new feature key, no `packages/api-client` method. The AUDG payload already travels on the patient-detail and Bullseye/ASI responses. The UI change is the shared chart those screens already render.

Coverage (R9.3, R10.3). The floor is 90% statements, branches, functions, and lines, `perFile: true`, on every new or changed module. QVR-69 adds `stimulusSignalOutput.ts`, the extractors, `audg-data.ts`, and `audgDataV1.ts` to the existing include lists. This slice keeps those entries. Leave `contentDisposition.ts` on the list. Do not lower a threshold. Do not add assertion-free tests (R10.4).

`hearingLevelDb` switches exhaustively (R3.6). The module stays free of `Request` and of logger calls (R3.4).

## Tests that would fail on today's code

Write these against the requirement (R10.1, R10.2, R10.5). A regenerated snapshot is not the proof.

- An SPL point is absent from `toChartSeries`, from the dB HL screen-reader column, and from the tooltip. The axis still says dB HL. The caption says dB SPL.
- The same SPL point is absent from the Bullseye audiogram map and from both ASI audiogram maps. An HL point with the same raw number is present in all three.
- `unknown StimulusdBWeighting fails closed`: `''`, whitespace, `HLX`, and `SPLHL` are `unknown`, labelled unrecognised, not scored, and not drawn as HL. The spy receives only the sanitized token, including one token that contains a line separator and a bidi override.
- `missing StimulusdBWeighting is HL`: an omitted element is plotted and scored as hearing level. Mark, 2026-10-14 4:01 PM CT.
- `missing StimulusSignalOutput is not air conduction`: a missing field, `''`, whitespace, and a missing field paired with `levelUnit: 'hl'` contribute no Bullseye thresholds and no ASI thresholds (BH-71-3). The test does not read `created_at`.
- Explicit `HL` stays plotted and scored.
- The format-100 manifest id is asserted by name.
- Structured `levelUnit` wins over a contradictory `conditions` bag.

## Commit order

2a. Web only. Optional `levelUnit` on the existing tone point. Tolerant parse. Chart omission, caption, and `hearingLevelDb`. The API does not write `levelUnit` in this commit, and it does not change scoring.
2b. API. `readStimulusDbWeighting` in the existing classifier module, both projection call sites, and the extractor gate. Named tests: `missing StimulusdBWeighting is HL`, `unknown StimulusdBWeighting fails closed`, and `missing StimulusSignalOutput is not air conduction`. Format-100 manifest assertion. Docs for the labelling behaviour, `pnpm updocs`. Prod 2b and the labelling write are one step, after the dry run in QVR-69's [Backfill](qvr_69_audiogram_parser_66a.plan.md#backfill).

The implementation pull request states the 2a-then-2b order, the one score window, and that the backfill is the one QVR-69 defines. It does not fire the backfill.

## Out of scope

QVR-69's classifier tokens, symbols, and the literal-`AC` predicate, except the BH-71-3 test that the predicate still holds. CNT/DNT/NotMeasurable (QVR-70). Weber and masking levels (QVR-72). The display key (QVR-68). New measures (QVR-67). QA seeding (QVR-61), which imports `himsa13Ids.ts` and does not import this slice's tests. Speech-point units. PTA recomputation. Bullseye or ASI scoring formulas. A native format 100/200 binary parser. A second backfill writer. A prior-values table, a restore mode, or a changed-source rollback proof. Any Python.

## Done when

The card's done-when list, plus the notes above. In particular: SPL is never drawn as HL; `unknown StimulusdBWeighting fails closed` passes for an empty element, whitespace, and a non-exact token; `missing StimulusdBWeighting is HL` pins the omitted element as hearing level; `missing StimulusSignalOutput is not air conduction` passes for a missing field, an empty field, and a missing field with an HL unit; clinical docs and the in-app help say SPL is labelled and withheld; QVR-33 has the comment; the labelling backfill has one score window and inherits QVR-69's [Backfill](qvr_69_audiogram_parser_66a.plan.md#backfill); there is no rollback; the prod write is still waiting on Mark; the card notes are counts only.
