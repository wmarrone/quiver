---
name: QVR-70 audiogram parser 66b
overview: "Slice 66b of the HIMSA audiogram parser. CouldNotTest, DidNotTest, and NotMeasurable stay on AudgDataV1 and are never plotted or scored as thresholds. A point with no TonePointStatus is not a threshold and is not scored. This page extends the QVR-69 plan at 9bfb3625. It does not copy AudgDataV1, the classifier, the HIMSA manifest, or that plan's Backfill section."
todos:
  - id: characterize
    content: Land the inline-XML test of today's wrong D4 plotting and scoring as its own commit, before the fix
    status: pending
  - id: web-1a
    content: Commit 1a is web only — tolerant status parse, line break, status marker — and deploys as 2a
    status: pending
  - id: api-1b
    content: Commit 1b is the API status write and the scoring switch, and deploys as 2b
    status: pending
  - id: missing-status-ruling
    content: "Mark 2026-10-14 4:03 PM CT — a status-less point is not a threshold and is excluded from scoring"
    status: pending
  - id: fixture
    content: Extend the shared manifest expectations for the 10 D4 records, including Format500CNTDNT
    status: pending
  - id: backfill-summary
    content: Link to QVR-69 Backfill; a status change uses those counts and adds none
    status: pending
  - id: tests-docs
    content: Named business-rule tests, including missing stimulus is not AC, 90% floor, docs, and updocs
    status: pending
isProject: false
---

# QVR-70 — Audiogram parser 66b

Slice 2 of 4. It branches from `feature/qvr-69-audiogram-parser-66a` and lands after that slice's shared schema, classifier, and manifest. The QVR-69 plan this page follows is `9bfb3625`. QVR-71 (SPL→HL) and QVR-72 (Weber/masking) import the status enum from the same file. They do not declare another one. QVR-68 wraps the status marker this slice owns. QVR-67 waits. QVR-61 imports the id list from `@quiver/types`. It does not import an `apps/api` test file.

No application code lands with this plan. The Python port stays out of quiver and out of noah-tools. Do not add a `.py` file, including under `_sandbox/`.

No new PHI surface. Parse and display stay behind the existing PHI gate. Fixtures are the HIMSA synthetic records QVR-69 commits under Mark's 2026-10-14 HIMSA fixture licence approval, plus inline synthetic points for the rules below (BH-66-1). Do not commit names, dates of birth, dates of service, real patient numbers, raw XML, or `pt:PublicData` into snapshots, logs, audit `details`, or the Linear card.

## What is wrong today

Checked against the QVR-69 plan at `9bfb3625`. The parser citations match that tree. QVR-69 moves the schema and does not change this defect.

`mapTonePointsFromHimsa` in [sunoNoahHimsaProjections.ts](apps/api/src/cdr/adapters/suno/sunoNoahHimsaProjections.ts) (line 231) copies `TonePointStatus` onto the point as a free string (line 246). A point is dropped only when frequency or level is missing (line 239). `CouldNotTest`, `DidNotTest`, and `NotMeasurable` are stored and then treated as hearing thresholds at whatever placeholder `StimulusLevel` the vendor sent. That is D4: 10 records, including HIMSA's `Format500CNTDNT`.

[isNoResponseStatus](packages/core-ui/src/components/audiogram/audg-data.ts) (line 165) is the only status special case. [toChartSeries](packages/core-ui/src/components/audiogram/audg-data.ts) (line 230) keeps every finite level, and [audiogram-symbols.tsx](packages/core-ui/src/components/audiogram/audiogram-symbols.tsx) draws the no-response arrow on top of the ordinary symbol (line 180). The chart [Line](packages/core-ui/src/components/audiogram/audiogram-chart.tsx) (line 248) connects those points. A CNT, DNT, or NotMeasurable point is drawn on the intensity scale at its placeholder level, and the line runs through it.

[extractAudiogramFromAudg](apps/api/src/services/bullseye/bullseyeMeasureExtract.ts) (line 62) and [extractAudiogramAtFrequencies](apps/api/src/services/arrowSpeechIndex/asiMeasureExtract.ts) (line 43) pass every tone point's `levelDb` through. Neither reads `status`. Bullseye resolves with [levelAtRemFrequency](apps/api/src/cdr/adapters/suno/remTargetSpl.ts) (line 129). ASI resolves with [resolveLevelAtFrequency](apps/api/src/services/arrowSpeechIndex/asiInterpolation.ts) (line 53), which will also interpolate from a placeholder if the point stays in the array. The placeholder becomes a Bullseye column and an ASI measured or interpolated input.

The same extractors, at [bullseyeMeasureExtract.ts](apps/api/src/services/bullseye/bullseyeMeasureExtract.ts) line 69 and [asiMeasureExtract.ts](apps/api/src/services/arrowSpeechIndex/asiMeasureExtract.ts) line 53, treat a missing `stimulusOutput` as air conduction because the guard is `!= null && !== 'AC'`. QVR-69's BH-69-3 removes that. This slice must not put it back.

The private-blob path writes only `NoResponse` or `Normal` ([sunoNoahPrivateAudiogramProjections.ts](apps/api/src/cdr/adapters/suno/sunoNoahPrivateAudiogramProjections.ts) line 75). It has no CNT, DNT, or NotMeasurable token. [mergeAudgProjections](apps/api/src/cdr/adapters/suno/sunoNoahPrivateAudiogramProjections.ts) (line 133) already keeps the HIMSA point when the frequency exists. [pickBetterAudg](apps/api/src/cdr/adapters/suno/sunoNoahPrivateAudiogramProjections.ts) (line 162) can still replace the whole HIMSA document with the private one, which would turn a non-threshold status into `Normal`.

`status` is `z.string()` on both current declarations ([sunoNoahHimsaProjections.ts](apps/api/src/cdr/adapters/suno/sunoNoahHimsaProjections.ts) line 40, [audg-data.ts](packages/core-ui/src/components/audiogram/audg-data.ts) line 8). QVR-69 moves that field, still a string, into [packages/types/src/audiogram/audgDataV1.ts](packages/types/src/audiogram/audgDataV1.ts). This slice edits that moved field. It does not add a third `AudgDataV1`.

## Locked

- One status enum on the tone point QVR-69 already moved. `audgTonePointV1Schema.status` becomes that enum. Speech-point `status` stays a free string. Speech point status is a different HIMSA vocabulary.
- One canonicalizer, `canonicalizeTonePointStatus`, lives next to the schema in `@quiver/types`. The HIMSA projection, the private-blob projection, and `parseAudgData` all call it. No second table.
- On `audgDataV1.ts`, a new field is optional. A new enum value has a tolerant-parse mapping and ships web-first. This slice follows that QVR-69 rule. `CouldNotTest`, `DidNotTest`, `NotMeasurable`, and `Unrecognized` are the new values.
- `Normal` and `NoResponse` are thresholds. `CouldNotTest`, `DidNotTest`, `NotMeasurable`, and `Unrecognized` are not. A non-threshold point stays on the ear, is omitted from the threshold line, and is omitted from the Bullseye and ASI inputs.
- An unknown status string is `Unrecognized`. It is not a threshold. The point stays. `parseAudgData` still returns the document. A new vendor status never blanks the chart and never deletes the measure.
- A missing `TonePointStatus` is not a threshold and is not scored. Mark, 2026-10-14 4:03 PM CT. The format-502 schema requires the element, so a missing value is a malformed point and has no default. This matches BH-69-3: a missing input is not treated as the ordinary case. The point stays on the ear. The measure stays.
- `NoResponse` keeps the current arrow, the current place on the line, and its current place in scoring. `isNoResponseStatus` remains the matcher for that word, including the existing substring check, so a status that already drew an arrow still draws it.
- A missing or empty `StimulusSignalOutput` stays QVR-69 BH-69-3. This slice does not restore the `!= null` guard.
- The chart marker for the three non-threshold HIMSA statuses is owned here. One symbol kind, `status_marker`, with the labels `CNT`, `DNT`, and `NM`. The marker sits in a status lane at the bottom of that frequency column. Its Y is not `levelDb`. QVR-68's key wraps this kind. It does not declare a second kind.
- The threshold line breaks at a non-threshold frequency. Neighboring real thresholds do not connect across it.
- Bullseye and ASI scoring formulas stay as they are. The non-threshold point is removed from the point array before `levelAtRemFrequency` and `resolveLevelAtFrequency`. ASI may still interpolate a gap between remaining real thresholds. That interpolation is the existing gap rule. The placeholder `levelDb` is not an input to it.
- HIMSA non-threshold status wins at that frequency over a private-blob `Normal` or `NoResponse`. The private path does not grow a CNT parser.
- The insert-phone regression snapshot from QVR-69 stays byte-identical (BH-66-1). This slice does not regenerate it.
- Prod release of this slice's API image onto the service (deploy name 2b) and the writing backfill are one Mark-gated step, as [QVR-69 Backfill](qvr_69_audiogram_parser_66a.plan.md#backfill) defines it. The prod dry run is earlier and does not change scores. There is no production window where the new scorer is live on the service and the stored rows are still the old projection.
- Stored rows are rewritten only by the writer in [QVR-69 Backfill](qvr_69_audiogram_parser_66a.plan.md#backfill). This slice adds no flag, no count, and no writer.
- TypeScript only.

## Review notes folded in

**Bob — split commit 1 into 1a and 1b.** Commit 1a is the web. Commit 1b is the API. Deploy names are QVR-69's: 1a deploys as 2a, and 1b deploys as 2b. 2a is serving before 2b.

**Bob — QVR-61 imports from `@quiver/types`.** QVR-61 imports `HIMSA01`–`HIMSA31` from `himsa13Ids.ts`. It does not import the `apps/api` test manifest. This slice adds expected status fields on that manifest. It does not publish a second id list.

**Bob — score window.** Follow QVR-69. The prod release of the commit-1b image onto the service (deploy name 2b) and the writing backfill are one Mark-gated step. The gates and the one-off task are in [QVR-69 Backfill](qvr_69_audiogram_parser_66a.plan.md#backfill). Web deploy 2a may ship earlier. It does not change scores. Do not put the 2b image on the service and write the backfill later. If 2b were on the service first, CNT, DNT, and NotMeasurable placeholders, and a point stored with no status, would drop out of Bullseye and ASI on read while the stored status strings were still the old projection.

**Bob — link the backfill, do not copy it.** The flag, the count names, the live re-fetch, the stimulus re-derive, `audg_stimulus_undetermined`, the re-run test, the prod gates, BH-66-7, and BH-66-8 are defined once in [QVR-69 Backfill](qvr_69_audiogram_parser_66a.plan.md#backfill). This page links there. A status change uses those counts. This slice adds no integer of its own.

**Mark — a status-less point is not a threshold.** Ruling, 2026-10-14 4:03 PM CT, in [Missing status](#missing-status). `TonePointStatus` is required by the format-502 schema. A point with no status has no default. It is excluded from scoring, consistent with BH-69-3. The named test is `a status-less point is excluded from scoring`.

**Bob — tolerant enum, unknown is not a threshold, the measure stays.** `status` is `z.string()` today. This slice makes it an enum. `parseAudgData` preprocesses, then parses, in the same place QVR-69 makes the stimulus and ear parses tolerant. A string outside the known HIMSA tokens becomes `Unrecognized` and the rest of the document is kept. `Unrecognized` is not a threshold. The tone point stays on the ear. `projectAudgFromHimsa` still returns the measure when every point on an ear is non-threshold. A Zod failure on status is not a reason `parseAudgData` returns null. An empty string is a string that matches no known token, so it is `Unrecognized`.

**BH-70-2 — status filtering does not score a missing stimulus.** `isAcScoringEar` and the test `missing StimulusSignalOutput is not air conduction` stay QVR-69's BH-69-3. This slice does not restore the `!= null` guard. A CNT point, and a status-less point, on an ear with a missing stimulus are also absent from both score maps.

**Blackhat — BH-66-1.** The regression input and the snapshot hold the HIMSA synthetic records, or inline synthetic points with fake levels. No names, dates of birth, dates of service, or real patient numbers. This plan does not use an Arrow export.

## Missing status

`TonePointStatus` is required in the format-502 schema. A point with no status is malformed. Mark, 2026-10-14 4:03 PM CT: do not assume a default. The point counts as not-a-threshold and is excluded from scoring, consistent with BH-69-3.

`mapTonePointsFromHimsa` today stores `'Unknown'` when `TonePointStatus` is not a string (line 246), and the extractors still score that level. That default is what this ruling removes.

An absent element and a non-string value canonicalize to `Unrecognized`. The point stays on the ear. It is a status marker, not a threshold symbol. Both extractors omit that level. `parseAudgData` still returns the document. `projectAudgFromHimsa` still returns the measure. An explicit unknown string, including `''`, the literal `Unknown`, and `CNT`, is the same `Unrecognized` result.

Named test: `a status-less point is excluded from scoring`. The fixture is a synthetic ear with one tone point that has a frequency and a finite level and no `TonePointStatus`, and a second point whose status is a non-string. Both canonical statuses are `Unrecognized`. `toChartSeries` assigns `status_marker`. The Bullseye map and the ASI map omit both levels. An explicit `Normal` on the same ear is still scored.

The insert-phone regression snapshot stays unchanged. If this ruling would edit that snapshot, stop and record that on the card.

## Status enum

Edit the schema QVR-69 placed in [packages/types/src/audiogram/audgDataV1.ts](packages/types/src/audiogram/audgDataV1.ts). Do not edit a leftover copy in the API or in core-ui. Those files import the schema.

```ts
audgTonePointStatusSchema =
  Normal | NoResponse | CouldNotTest | DidNotTest | NotMeasurable | Unrecognized
```

`canonicalizeTonePointStatus(raw)` returns one of those six. Match after stripping whitespace and lowercasing. Order:

| Input | Result | Threshold |
| --- | --- | --- |
| Absent or non-string | `Unrecognized` | no |
| Normalized form contains `noresponse` (`isNoResponseStatus`) | `NoResponse` | yes |
| `normal` | `Normal` | yes |
| `couldnottest` | `CouldNotTest` | no |
| `didnottest` | `DidNotTest` | no |
| `notmeasurable` | `NotMeasurable` | no |
| Any other string, including `''`, `Unknown`, `CNT`, `DNT`, and a future vendor token | `Unrecognized` | no |

The abbreviations `CNT`, `DNT`, and `NM` are chart labels. They are not extra accepted status strings. A vendor that sends the letters `CNT` as `TonePointStatus` is `Unrecognized` until a fixture shows the pack uses that token. If the pack does, add that exact token to the row above and record it on the card. Do not substring-match `could`, `did`, or `not`.

`isToneThreshold(status)` is true only for `Normal` and `NoResponse`. It lives next to `isAcScoringEar` in `@quiver/types`. Extractors apply `isAcScoringEar` first, then keep points for which `isToneThreshold` is true. Do not fold status into `isAcScoringEar`.

`levelDb` stays on the stored point, including a non-threshold placeholder, so the vendor value is not thrown away. Scoring and the threshold line do not read it for those statuses. A non-threshold point that has a frequency and no level stays on the ear with `levelDb` omitted. `levelDb` on a threshold point stays required. A `Normal` or `NoResponse` point with no level is not given a made-up level. Omitting `levelDb` on a non-threshold point is an optional field, which is the QVR-69 schema rule.

`mapTonePointsFromHimsa` calls the canonicalizer. It does not drop a point because of status. A point with no frequency is still dropped. The private-blob writer calls the same function on the boolean it already has: no-response becomes `NoResponse`, otherwise `Normal`.

When `enrichAudgFromPrivateBlob` returns, a HIMSA point whose canonical status is not a threshold is still that status at that frequency. If `pickBetterAudg` would have returned the private document alone, overlay those HIMSA statuses onto the result. Do not change `scoreAudgProjection`. Keeping the point on the ear is what keeps that score stable.

## Chart

Owned in [audg-data.ts](packages/core-ui/src/components/audiogram/audg-data.ts) and drawn from [audiogram-symbols.tsx](packages/core-ui/src/components/audiogram/audiogram-symbols.tsx). Commit 1a owns this. Commit 1b does not.

`toChartSeries` splits each ear:

- Threshold points (`Normal`, `NoResponse`) stay on the line at `levelDb`, with the symbol kind QVR-69 assigned. `NoResponse` still sets `noResponse` and [NoResponseArrow](packages/core-ui/src/components/audiogram/audiogram-symbols.tsx) still draws. Do not move the arrow into the status lane.
- `CouldNotTest`, `DidNotTest`, `NotMeasurable`, and `Unrecognized` become status markers. `symbolKind` is `status_marker`. The labels are `CNT`, `DNT`, `NM`, and `Unrecognized`. They do not receive `ac_*`, `bc_*`, `sf`, `binaural`, or `unknown_*`.

The marker is drawn in a lane along the bottom of the grid, at that frequency's X and at a fixed Y inside the plot, not at the placeholder level. The threshold `Line` does not use the placeholder as `dataKey`. Insert a null level at that frequency and set `connectNulls` to false so the line breaks. Today's points are all numeric, so that flag does not move an existing audiogram until a non-threshold frequency exists. The null point draws no threshold dot. The marker is a separate mark, the same way the speech-dot layer is separate from the line.

[hasPlottableAudiogram](packages/core-ui/src/components/audiogram/audg-data.ts) (line 155) is true when an ear has a threshold point or a status marker. A CNT-only record still opens the chart and shows the markers. The empty copy in [audiogram-chart.tsx](packages/core-ui/src/components/audiogram/audiogram-chart.tsx) (line 172) remains for a document with neither.

The tooltip ([audiogram-nearest-tooltip.tsx](packages/core-ui/src/components/audiogram/audiogram-nearest-tooltip.tsx) line 19) and the sr-only table ([audiogram-chart.tsx](packages/core-ui/src/components/audiogram/audiogram-chart.tsx) line 281) name the status for a marker and do not present the placeholder as dB HL. A `NoResponse` point still shows its level and the words `No response`. [findNearestPlottedPoint](packages/core-ui/src/components/audiogram/audiogram-chart-utils.ts) (line 55) keeps searching threshold points by level. A status marker is not a candidate at the placeholder Y.

Mark's open question was one marker with a label, or three glyphs. This plan locks one kind and three labels so QVR-68 has one entry to wrap. If Mark wants three glyphs before the implementation PR merges, the drawing in `AudiogramSymbol` splits. The status enum and `isToneThreshold` stay. Do not block the scoring work on the glyph.

The count-the-dots overlay reads the ASI curve, not raw tone points. Once the extractor drops the placeholder, the overlay follows. Do not add a second filter in `asi-count-the-dots.ts`.

## Scores

Commit 1b. In both extractors, build the frequency list from `ear.tonePoints.filter(isToneThreshold)` after `isAcScoringEar`. Pass that list to `levelAtRemFrequency` and to `tonePointsToFreqLevels`. A placeholder must not be the measured value, the nearest-frequency snap, or an interpolation anchor.

The named score assertion compares the Bullseye map and the ASI map of an ear that contains CNT, DNT, and NotMeasurable points with the maps of the same ear after those points are removed. The two maps are equal. `NoResponse` remains in the kept map. `Unrecognized` is absent from both. `a status-less point is excluded from scoring` covers the absent element and the non-string.

Do not edit `bullseyeEngine.ts` or `asiEngine.ts`. Do not edit [bullseyeAudgUtils.ts](apps/web/src/components/bullseye/bullseyeAudgUtils.ts). That helper still builds a display audiogram from the already filtered left and right maps.

`UncomfortableLevel` uses the same tone-point schema, so its status is canonical too. Bullseye and ASI do not read it. This slice does not plot UCL. `ptaAverages` stays the XML list. Do not recompute a pure-tone average from the points.

## Fixture

Extend the one directory QVR-69 adds: [apps/api/src/cdr/adapters/suno/__tests__/himsa13/](apps/api/src/cdr/adapters/suno/__tests__/himsa13/). The manifest imports ids from `@quiver/types`. Do not copy the XML or the `.bin` files. Do not add a second manifest or a second id list.

On the snapshots, the 10 records the matrix marks D4 gain expected tone-point status and expected absence of those frequencies' placeholder levels from the Bullseye and ASI maps. `Format500CNTDNT` is one of the 10 and must pass by that record name. The other nine ids come from the manifest QVR-69 already checked in. This plan does not invent them. If a listed D4 record does not reproduce, say so on the card rather than forcing the snapshot.

The insert-phone regression snapshot QVR-69 locks stays unchanged. Re-run it. If canonicalization would edit that snapshot, stop and record that on the card. Do not update the snapshot to make the test pass.

The characterization commit uses inline synthetic XML, with fake frequencies and fake levels, and asserts today's wrong behavior: those three statuses are plotted as thresholds and their levels are in both score maps. It is green on unfixed code. Commit 1b updates those expectations to the corrected values. The 31-record test still runs. It is not replaced by the inline cases, and it is not skipped. Mark's 2026-10-14 HIMSA fixture licence approval is what puts the pack in the repo.

Snapshots store canonical status, symbol kind or `status_marker`, and the score maps (BH-66-4, already the QVR-69 rule). They do not store raw XML or `pt:PublicData`.

Named assertions (R10.1, R10.2, R10.4, R10.5). The characterization commit locks the wrong values. Commit 1b locks the corrected ones:

- A point with `CouldNotTest`, `DidNotTest`, or `NotMeasurable` is on the parsed ear, is absent from the Bullseye map and the ASI map, and `toChartSeries` assigns `status_marker` rather than an `ac_*` symbol at that level.
- The threshold series does not connect the neighboring numeric levels across that frequency.
- `NoResponse` still sets `noResponse`, still uses its conduction symbol, and still contributes its level to both maps.
- The status string `VendorFutureStatus` canonicalizes to `Unrecognized`, `parseAudgData` returns the ear, and both score maps omit that level.
- QVR-69's `missing StimulusSignalOutput is not air conduction` still passes. A status-less point on that ear is also absent from both maps.
- `a status-less point is excluded from scoring`: absent `TonePointStatus` and a non-string status are `Unrecognized`, draw `status_marker`, and are absent from both score maps. An explicit `Normal` beside them is scored.
- `Format500CNTDNT` matches the extended manifest expectation.
- The insert-phone Bullseye map and ASI map equal the QVR-69 snapshot.
- After `enrichAudgFromPrivateBlob`, a HIMSA `CouldNotTest` at a frequency the private blob would store as `Normal` is still `CouldNotTest`, and that level is absent from both scores.

## Web, then API

Deploy names are QVR-69's, written in the implementation PR and in [docs/noah-clinical-measures.md](docs/noah-clinical-measures.md), beside that slice's paragraph:

1. Release the web image from commit 1a. Its deploy name is 2a: tolerant status parse, line break, and `status_marker`. This commit does not write the new status values and does not switch scoring.
2. Release the API image from commit 1b. Its deploy name is 2b: the projection writes the canonical statuses and the extractors filter. 2a is serving before this image.
3. If QVR-69's web image is not serving yet, one web image carries that slice's stimulus and ear tolerance and this slice's status tolerance. There is still one `parseAudgData`.
4. Post the prod dry-run count, then release the commit-1b image onto the service and run the writing backfill as one Mark-gated step. The gates, the one-off task, and the counts are [QVR-69 Backfill](qvr_69_audiogram_parser_66a.plan.md#backfill). This slice's image is the commit-1b image (deploy name 2b).

Stored rows already use `normal` and `Normal`. The tolerant parse accepts both, plus the spaced forms (`No Response`, `Could Not Test`, `Did Not Test`, `Not Measurable`), before the enum is applied. Old web plus a new API still parses, because today's schema is `z.string()`, and it still draws the placeholder as a threshold. That is why 2a ships first.

There is no changelog file in the repo. The PR body is the release note. The person who tags the release copies that deploy-order paragraph into the tag message. Do not add a changelog.

## Backfill

Do not run prod from the implementation PR. The flag, the count names, the live re-fetch, the stimulus re-derive, `audg_stimulus_undetermined`, the re-run test, the prod gates, BH-66-7, and BH-66-8 are defined once in [QVR-69 Backfill](qvr_69_audiogram_parser_66a.plan.md#backfill). This slice links there. It does not copy that section, add a flag, or rename a count.

A status change is one of those counts. Canonicalizing `CouldNotTest`, `DidNotTest`, or `NotMeasurable`, and excluding a status-less point, moves `audg_projection_would_change` on the dry run and `audg_projection_changed` on the write. This slice adds no status-specific integer. The image for this slice's step is the commit-1b image, deploy name 2b.

## Docs and coverage

Update, then `pnpm updocs`, because each of these is in the operator-docs manifest:

- [docs/noah-clinical-measures.md](docs/noah-clinical-measures.md) §6.1 — tone-point status is the enum above, CNT, DNT, and NotMeasurable are stored and are not thresholds, a status-less point is not a threshold, `NoResponse` still plots with its arrow, and the 2a-then-2b sentence. Recovery for a bad backfill is the re-run [QVR-69 Backfill](qvr_69_audiogram_parser_66a.plan.md#backfill) already records.
- [docs/arrow-speech-index-engineering.md](docs/arrow-speech-index-engineering.md) and [docs/bullseye-engineering.md](docs/bullseye-engineering.md) — the extractor skips points for which `isToneThreshold` is false, including a status-less point. Scoring formulas do not change. The missing-stimulus rule stays QVR-69's BH-69-3.

No new route, no new feature key, no `packages/api-client` method. The AUDG payload already travels on the patient-detail and Bullseye/ASI responses. The UI change is the chart in `@quiver/core-ui`, which those screens already import. No new PHI read, so no new `req.audit.log` call. The harvest audit stays the one the backfill already emits. No PHI in `details`.

Coverage (R9.3, R10.3). The floor is 90% statements, branches, functions, and lines, `perFile: true`, on every new or changed module that holds this behavior. Do not turn the floor on for a whole package, and do not lower a threshold that already exists. QVR-69 already adds [audgDataV1.ts](packages/types/src/audiogram/audgDataV1.ts), the two extractors, [audg-data.ts](packages/core-ui/src/components/audiogram/audg-data.ts), and [audiogram-symbols.tsx](packages/core-ui/src/components/audiogram/audiogram-symbols.tsx) to the coverage includes. This slice's predicate and marker live in those files, so the same includes cover them. Leave `contentDisposition.ts`, `bullseye-chart.tsx`, and `marketingListName.ts` on their lists.

The line-break and marker list are data `toChartSeries` returns. [audiogram-chart.tsx](packages/core-ui/src/components/audiogram/audiogram-chart.tsx) only draws that model. Keep new branches in `audg-data.ts` and `audiogram-symbols.tsx`, which are on the floor. Do not add the whole chart module to the include for a wiring change, and do not add `sunoNoahHimsaProjections.ts` for a call to the canonicalizer. The rule is in the types module (R3.4, R10.6). Do not add assertion-free tests to push a number up (R10.4).

## What this slice leaves for the others

| Card | Relationship to this slice |
| --- | --- |
| QVR-69 | Owns `AudgDataV1`, `classifyStimulusSignalOutput`, `isAcScoringEar`, `himsa13Ids.ts`, the test manifest, and [Backfill](qvr_69_audiogram_parser_66a.plan.md#backfill), including `audg_stimulus_undetermined`, BH-66-7, and BH-66-8. This slice edits `status` on that schema and adds expected fields on those snapshots. It keeps BH-69-3. It does not restate that backfill. |
| QVR-71 SPL→HL | Reads `levelDb` on threshold points only. A non-threshold placeholder is not converted and not scored. The unit field goes on the same tone point. This slice does not add it. |
| QVR-72 Weber/masking | Uses `masked` and `maskingLevelDb` on threshold points, and `earSide: 'binaural'` from QVR-69. A CNT, DNT, or NotMeasurable status is not a masking flag. |
| QVR-68 | Wraps `status_marker` in the key. Hiding the marker is that card. This slice always draws it. |
| QVR-61 | Imports `HIMSA01`–`HIMSA31` from `@quiver/types`. It does not import this slice's test manifest. |

## Commit order

1. Inline synthetic XML that asserts today's wrong D4 values: CNT, DNT, and NotMeasurable are plotted as thresholds and scored. Its own commit. Green on unfixed code. Lands before 1a.
1a. Web only. Deploy name 2a. Tolerant status parse, line break, and `status_marker`. The API does not write the new status values in this commit, and it does not switch scoring. The no-response arrow test stays green.
1b. API. Deploy name 2b. Projection writes canonical status. Extractors filter with `isToneThreshold` after `isAcScoringEar`. Update the characterization expectations. Add `a status-less point is excluded from scoring`. QVR-69's `missing StimulusSignalOutput is not air conduction` stays green.
2. Manifest expectations for the 10 D4 records, including `Format500CNTDNT`, and the unchanged insert-phone snapshot assertion. This commit uses the pack QVR-69 committed. It does not skip the fixture test.
3. Docs, `pnpm updocs`, and a check that the QVR-69 coverage includes still name the files this slice edited.

The implementation PR states the 2a-before-2b deploy order, that a status-less point is excluded from scoring, and that the prod dry run and the writing backfill follow [QVR-69 Backfill](qvr_69_audiogram_parser_66a.plan.md#backfill). It does not restate that section.

## Out of scope

Stimulus classification, sound-field and binaural symbols (QVR-69). SPL→HL (QVR-71). Weber and masking (QVR-72). Hiding markers in the key (QVR-68). New measures (QVR-67). QA seeding (QVR-61). Changes to Bullseye or ASI scoring formulas, including a special hole in ASI interpolation beyond dropping the placeholder from the input. A native 100/200 parser. A second backfill writer. A prior-values table, a restore mode, or a rollback proof. Speech-point status. Plotting UCL. Any Python.

## Done when

The card's done-when list, plus the notes above. In particular: the 10 D4 manifest expectations are extended and `Format500CNTDNT` passes; CNT, DNT, and NotMeasurable are never scored and never plotted as thresholds; status markers render and the NoResponse arrow is unchanged; the insert-phone regression snapshot is unchanged; an unknown status parses, stays on the measure, and is not a threshold; `a status-less point is excluded from scoring` passes for an absent element and a non-string, and that point is not stored as `Normal`; QVR-69's `missing StimulusSignalOutput is not air conduction` still passes; the prod dry run and the writing backfill are the ones in [QVR-69 Backfill](qvr_69_audiogram_parser_66a.plan.md#backfill), and a status change is counted there with no new integer; the prod step has not been run; the card note is counts only.
