---
name: QVR-70 audiogram parser 66b
overview: "Slice 66b of the HIMSA audiogram parser. CouldNotTest, DidNotTest, and NotMeasurable stay on AudgDataV1 and are never plotted or scored as thresholds. This page extends QVR-69. It does not copy AudgDataV1, the classifier, or the HIMSA manifest."
todos:
  - id: status-enum
    content: Add one tone-point status enum and a tolerant canonicalizer on the shared AudgDataV1
    status: pending
  - id: exclude-scores
    content: Keep non-threshold points out of Bullseye and ASI without changing the scoring formulas
    status: pending
  - id: markers
    content: Draw one status marker, break the threshold line, and leave the NoResponse arrow as it is
    status: pending
  - id: fixture
    content: Extend the shared manifest expectations for the 10 D4 records, including Format500CNTDNT
    status: pending
  - id: web-first-backfill
    content: Ship the tolerant web parse first, then re-project stored rows only through runClinicalMeasuresBackfill
    status: pending
  - id: tests-docs
    content: Named business-rule tests, 90% floor on new and changed modules, docs, and updocs
    status: pending
isProject: false
---

# QVR-70 — Audiogram parser 66b

Slice 2 of 4. It branches from `feature/qvr-69-audiogram-parser-66a` and lands after that slice's shared schema, classifier, and manifest. QVR-71 (SPL→HL) and QVR-72 (Weber/masking) import the status enum from the same file. They do not declare another one. QVR-68 wraps the status marker this slice owns. QVR-67 waits. QVR-61 keeps importing only the manifest ids.

No application code lands with this plan. The Python port stays out of quiver and out of noah-tools. Do not add a `.py` file, including under `_sandbox/`.

No new PHI surface. Parse and display stay behind the existing PHI gate. Fixtures are the HIMSA synthetic records from QVR-69, plus inline synthetic points for the rule below (BH-66-1). Do not commit names, dates of birth, dates of service, real patient numbers, raw XML, or `pt:PublicData` into snapshots, logs, audit `details`, or the Linear card.

## What is wrong today

Checked on `feature/qvr-69-audiogram-parser-66a` at `e79a2581`. The parser citations match that tree. QVR-69 moves the schema and does not change this defect.

`mapTonePointsFromHimsa` in [sunoNoahHimsaProjections.ts](apps/api/src/cdr/adapters/suno/sunoNoahHimsaProjections.ts) (line 231) copies `TonePointStatus` onto the point as a free string (line 246). A point is dropped only when frequency or level is missing (line 239). `CouldNotTest`, `DidNotTest`, and `NotMeasurable` are stored and then treated as hearing thresholds at whatever placeholder `StimulusLevel` the vendor sent. That is D4: 10 records, including HIMSA's `Format500CNTDNT`.

[isNoResponseStatus](packages/core-ui/src/components/audiogram/audg-data.ts) (line 165) is the only status special case. [toChartSeries](packages/core-ui/src/components/audiogram/audg-data.ts) (line 230) keeps every finite level, and [audiogram-symbols.tsx](packages/core-ui/src/components/audiogram/audiogram-symbols.tsx) draws the no-response arrow on top of the ordinary symbol (line 180). The chart [Line](packages/core-ui/src/components/audiogram/audiogram-chart.tsx) (line 248) connects those points. A CNT, DNT, or NotMeasurable point is drawn on the intensity scale at its placeholder level, and the line runs through it.

[extractAudiogramFromAudg](apps/api/src/services/bullseye/bullseyeMeasureExtract.ts) (line 62) and [extractAudiogramAtFrequencies](apps/api/src/services/arrowSpeechIndex/asiMeasureExtract.ts) (line 43) pass every tone point's `levelDb` through. Neither reads `status`. Bullseye resolves with [levelAtRemFrequency](apps/api/src/cdr/adapters/suno/remTargetSpl.ts) (line 129). ASI resolves with [resolveLevelAtFrequency](apps/api/src/services/arrowSpeechIndex/asiInterpolation.ts) (line 53), which will also interpolate from a placeholder if the point stays in the array. The placeholder becomes a Bullseye column and an ASI measured or interpolated input.

The private-blob path writes only `NoResponse` or `Normal` ([sunoNoahPrivateAudiogramProjections.ts](apps/api/src/cdr/adapters/suno/sunoNoahPrivateAudiogramProjections.ts) line 75). It has no CNT, DNT, or NotMeasurable token. [mergeAudgProjections](apps/api/src/cdr/adapters/suno/sunoNoahPrivateAudiogramProjections.ts) (line 133) already keeps the HIMSA point when the frequency exists. [pickBetterAudg](apps/api/src/cdr/adapters/suno/sunoNoahPrivateAudiogramProjections.ts) (line 162) can still replace the whole HIMSA document with the private one, which would turn a non-threshold status into `Normal`.

`status` is `z.string()` on both current declarations ([sunoNoahHimsaProjections.ts](apps/api/src/cdr/adapters/suno/sunoNoahHimsaProjections.ts) line 40, [audg-data.ts](packages/core-ui/src/components/audiogram/audg-data.ts) line 8). QVR-69 moves that field, still a string, into [packages/types/src/audiogram/audgDataV1.ts](packages/types/src/audiogram/audgDataV1.ts). This slice edits that moved field. It does not add a third `AudgDataV1`.

## Locked

- One status enum on the tone point QVR-69 already moved. `audgTonePointV1Schema.status` becomes that enum. Speech-point `status` stays a free string. Speech point status is a different HIMSA vocabulary.
- One canonicalizer, `canonicalizeTonePointStatus`, lives next to the schema in `@quiver/types`. The HIMSA projection, the private-blob projection, and `parseAudgData` all call it. No second table.
- `Normal` and `NoResponse` are thresholds. `CouldNotTest`, `DidNotTest`, `NotMeasurable`, and `Unrecognized` are not. A non-threshold point stays on the ear, is omitted from the threshold line, and is omitted from the Bullseye and ASI inputs.
- An unknown status string is `Unrecognized`. It is not a threshold. The point stays. `parseAudgData` still returns the document. A new vendor status never blanks the chart and never deletes the measure.
- An absent `TonePointStatus` is not an unknown status. The level is the threshold the vendor sent. Canonical value is `Normal`. Scoring of those points stays as it is today.
- `NoResponse` keeps the current arrow, the current place on the line, and its current place in scoring. `isNoResponseStatus` remains the matcher for that word, including the existing substring check, so a status that already drew an arrow still draws it.
- The chart marker for the three non-threshold HIMSA statuses is owned here. One symbol kind, `status_marker`, with the labels `CNT`, `DNT`, and `NM`. The marker sits in a status lane at the bottom of that frequency column. Its Y is not `levelDb`. QVR-68's key wraps this kind. It does not declare a second kind.
- The threshold line breaks at a non-threshold frequency. Neighboring real thresholds do not connect across it.
- Bullseye and ASI scoring formulas stay as they are. The non-threshold point is removed from the point array before `levelAtRemFrequency` and `resolveLevelAtFrequency`. ASI may still interpolate a gap between remaining real thresholds. That interpolation is the existing gap rule. The placeholder `levelDb` is not an input to it.
- HIMSA non-threshold status wins at that frequency over a private-blob `Normal` or `NoResponse`. The private path does not grow a CNT parser.
- The insert-phone regression snapshot from QVR-69 stays byte-identical (BH-66-1). This slice does not regenerate it.
- Stored rows are rewritten only by `CdrHarvestService.runClinicalMeasuresBackfill`. No new script. Test first. Prod only after Mark's go on this card. The card note is a count, with no patient data.
- TypeScript only.

## Review notes folded in

**Bob — tolerant enum, unknown is not a threshold, the measure stays.** `status` is `z.string()` today. This slice makes it an enum. The parse that accepts it is tolerant, in the same place QVR-69 makes the stimulus and ear parses tolerant: `parseAudgData` preprocesses, then parses. A string outside the known HIMSA tokens becomes `Unrecognized` and the rest of the document is kept. `Unrecognized` is not a threshold, so it is not plotted as one and it is not scored. The tone point is still on the ear. `projectAudgFromHimsa` still returns the measure when every point on an ear is non-threshold. A Zod failure on status must not be the reason `parseAudgData` returns null.

Absence is a different case from an unknown string. `mapTonePointsFromHimsa` today stores the sentinel `'Unknown'` when `TonePointStatus` is not a string, and the extractors still score that level. Those points are real thresholds with no status word. Canonical value is `Normal`. An explicit status string that does not match, including the literal `Unknown`, is `Unrecognized` and is not a threshold. A test covers both. The absent-element case still appears in the Bullseye and ASI maps. The explicit unknown string appears in neither, and the parsed document still contains the point.

**Bob — web ships first.** The web image that contains the tolerant status parse, the line break, and the status marker is deployed before the API image that writes `CouldNotTest`, `DidNotTest`, `NotMeasurable`, or `Unrecognized`. Stored rows already use `normal` and `Normal`. The tolerant parse accepts both, plus the spaced forms (`No Response`, `Could Not Test`, `Did Not Test`, `Not Measurable`), before the enum is applied. Old web plus a new API still parses, because today's schema is `z.string()`, and it still draws the placeholder as a threshold. That is the failure mode this order avoids. New web plus the current API canonicalizes the strings already stored and stops drawing them as thresholds.

If QVR-69's web image is not serving yet, one web image carries that slice's stimulus and ear tolerance and this slice's status tolerance. There is still one `parseAudgData`. There is no third parser.

**Card — backfill through the existing writer, test first, prod after Mark.** Prod re-projection is Mark-gated on this card, including when QVR-69's go has already happened. The only writer is `runClinicalMeasuresBackfill` on [CdrHarvestService.ts](apps/api/src/services/cdr/CdrHarvestService.ts) (line 517), which already ends in `executeClinicalMeasuresBackfillBackground` (line 1116) and the existing measure upsert. Do not add a script. Run it in a test org first. Run it in prod only after Mark gives the go on QVR-70, because live Bullseye and ASI scores change. Post a before/after count of changed AUDG measures on the card. The count is the integer QVR-69 adds as `audg_projection_changed` on the existing `patient_measure_backfill` summary (next to `patientsProcessed`, `batchCount`, and `decodeFailures`). A status-only change increments that same integer. Do not add a second summary key. No patient slugs, names, or payloads. This plan does not run the backfill.

**Blackhat — nothing open.** Status stays on `AudgDataV1`. The named assertion is that CNT, DNT, and NotMeasurable are never plotted as thresholds and never scored. BH-66-1 applies to the regression snapshot. The backfill is the Mark gate above. No new surface.

**BH-66-1 — synthetic only.** The regression input and the snapshot hold the HIMSA synthetic records, or inline synthetic points with fake levels. No names, dates of birth, dates of service, or real patient numbers. This plan does not use an Arrow export.

## Status enum

Edit the schema QVR-69 placed in [packages/types/src/audiogram/audgDataV1.ts](packages/types/src/audiogram/audgDataV1.ts). Do not edit a leftover copy in the API or in core-ui. Those files import the schema.

```ts
audgTonePointStatusSchema =
  Normal | NoResponse | CouldNotTest | DidNotTest | NotMeasurable | Unrecognized
```

`canonicalizeTonePointStatus(raw)` returns one of those six. Match after stripping whitespace and lowercasing. Order:

| Input | Result | Threshold |
| --- | --- | --- |
| Absent or non-string, at the projection call site only | `Normal` | yes |
| Normalized form contains `noresponse` (`isNoResponseStatus`) | `NoResponse` | yes |
| `normal` | `Normal` | yes |
| `couldnottest` | `CouldNotTest` | no |
| `didnottest` | `DidNotTest` | no |
| `notmeasurable` | `NotMeasurable` | no |
| Any other string, including `Unknown`, `CNT`, `DNT`, and a future vendor token | `Unrecognized` | no |

The abbreviations `CNT`, `DNT`, and `NM` are chart labels. They are not extra accepted status strings. A vendor that sends the letters `CNT` as `TonePointStatus` is `Unrecognized` until a fixture shows the pack uses that token. If the pack does, add that exact token to the row above and record it on the card. Do not substring-match `could`, `did`, or `not`.

`isToneThreshold(status)` is true only for `Normal` and `NoResponse`. It lives next to `isAcScoringEar` in `@quiver/types`. Extractors keep the QVR-69 ear predicate, then keep points for which `isToneThreshold` is true. Do not fold status into `isAcScoringEar`.

`levelDb` stays on the stored point, including a non-threshold placeholder, so the vendor value is not thrown away. Scoring and the threshold line do not read it for those statuses. A non-threshold point that has a frequency and no level stays on the ear with `levelDb` omitted. Characterize the pack. If every D4 point has a level, leave `levelDb` required on threshold points and optional only when the canonical status is not a threshold. A `Normal` or `NoResponse` point with no level is not given a made-up level.

`mapTonePointsFromHimsa` calls the canonicalizer. It does not drop a point because of status. A point with no frequency is still dropped. The private-blob writer calls the same function on the boolean it already has: no-response becomes `NoResponse`, otherwise `Normal`.

When `enrichAudgFromPrivateBlob` returns, a HIMSA point whose canonical status is not a threshold is still that status at that frequency. If `pickBetterAudg` would have returned the private document alone, overlay those HIMSA statuses onto the result. Do not change `scoreAudgProjection`. Keeping the point on the ear is what keeps that score stable.

## Chart

Owned in [audg-data.ts](packages/core-ui/src/components/audiogram/audg-data.ts) and drawn from [audiogram-symbols.tsx](packages/core-ui/src/components/audiogram/audiogram-symbols.tsx).

`toChartSeries` splits each ear:

- Threshold points (`Normal`, `NoResponse`) stay on the line at `levelDb`, with the symbol kind QVR-69 assigned. `NoResponse` still sets `noResponse` and [NoResponseArrow](packages/core-ui/src/components/audiogram/audiogram-symbols.tsx) still draws. Do not move the arrow into the status lane.
- `CouldNotTest`, `DidNotTest`, `NotMeasurable`, and `Unrecognized` become status markers. `symbolKind` is `status_marker`. The labels are `CNT`, `DNT`, `NM`, and `Unrecognized`. They do not receive `ac_*`, `bc_*`, `sf`, `binaural`, or `unknown_*`.

The marker is drawn in a lane along the bottom of the grid, at that frequency's X and at a fixed Y inside the plot, not at the placeholder level. The threshold `Line` does not use the placeholder as `dataKey`. Insert a null level at that frequency and set `connectNulls` to false so the line breaks. Today's points are all numeric, so that flag does not move an existing audiogram until a non-threshold frequency exists. The null point draws no threshold dot. The marker is a separate mark, the same way the speech-dot layer is separate from the line.

[hasPlottableAudiogram](packages/core-ui/src/components/audiogram/audg-data.ts) (line 155) is true when an ear has a threshold point or a status marker. A CNT-only record still opens the chart and shows the markers. The empty copy in [audiogram-chart.tsx](packages/core-ui/src/components/audiogram/audiogram-chart.tsx) (line 172) remains for a document with neither.

The tooltip ([audiogram-nearest-tooltip.tsx](packages/core-ui/src/components/audiogram/audiogram-nearest-tooltip.tsx) line 19) and the sr-only table ([audiogram-chart.tsx](packages/core-ui/src/components/audiogram/audiogram-chart.tsx) line 281) name the status for a marker and do not present the placeholder as dB HL. A `NoResponse` point still shows its level and the words `No response`. [findNearestPlottedPoint](packages/core-ui/src/components/audiogram/audiogram-chart-utils.ts) (line 55) keeps searching threshold points by level. A status marker is not a candidate at the placeholder Y.

Mark's open question was one marker with a label, or three glyphs. This plan locks one kind and three labels so QVR-68 has one entry to wrap. If Mark wants three glyphs before the implementation PR merges, the drawing in `AudiogramSymbol` splits. The status enum and `isToneThreshold` stay. Do not block the scoring work on the glyph.

The count-the-dots overlay reads the ASI curve, not raw tone points. Once the extractor drops the placeholder, the overlay follows. Do not add a second filter in `asi-count-the-dots.ts`.

## Scores

In both extractors, build the frequency list from `ear.tonePoints.filter(isToneThreshold)` after the QVR-69 `isAcScoringEar` check. Pass that list to `levelAtRemFrequency` and to `tonePointsToFreqLevels`. A placeholder must not be the measured value, the nearest-frequency snap, or an interpolation anchor.

The named score assertion compares the Bullseye map and the ASI map of an ear that contains CNT, DNT, and NotMeasurable points with the maps of the same ear after those points are removed. The two maps are equal. `NoResponse` remains in the second map. An absent `TonePointStatus` remains in the second map. `Unrecognized` is absent from both.

Do not edit `bullseyeEngine.ts` or `asiEngine.ts`. Do not edit [bullseyeAudgUtils.ts](apps/web/src/components/bullseye/bullseyeAudgUtils.ts). That helper still builds a display audiogram from the already filtered left and right maps.

`UncomfortableLevel` uses the same tone-point schema, so its status is canonical too. Bullseye and ASI do not read it. This slice does not plot UCL. `ptaAverages` stays the XML list. Do not recompute a pure-tone average from the points.

## Fixture

Extend the one directory QVR-69 adds: [apps/api/src/cdr/adapters/suno/__tests__/himsa13/](apps/api/src/cdr/adapters/suno/__tests__/himsa13/). Do not copy the XML or the `.bin` files. Do not add a second manifest.

On `HIMSA_13_RECORDS` snapshots, the 10 records the matrix marks D4 gain expected tone-point status and expected absence of those frequencies' placeholder levels from the Bullseye and ASI maps. `Format500CNTDNT` is one of the 10 and must pass by that record name. The other nine ids come from the manifest QVR-69 already checked in. This plan does not invent them. If a listed D4 record does not reproduce, say so on the card rather than forcing the snapshot.

The insert-phone regression snapshot QVR-69 locks stays unchanged. Re-run it. If canonicalization would edit that snapshot, stop and record that on the card. Do not update the snapshot to make the test pass.

Inline synthetic XML, with fake frequencies and fake levels, proves the named assertion before the pack is consulted. The 31-record test still runs. It is not replaced by the inline cases, and it is not skipped.

Snapshots store canonical status, symbol kind or `status_marker`, and the score maps (BH-66-4, already the QVR-69 rule). They do not store raw XML or `pt:PublicData`.

Named assertions, each of which fails on today's code (R10.1, R10.2, R10.4, R10.5):

- A point with `CouldNotTest`, `DidNotTest`, or `NotMeasurable` is on the parsed ear, is absent from the Bullseye map and the ASI map, and `toChartSeries` assigns `status_marker` rather than an `ac_*` symbol at that level.
- The threshold series does not connect the neighboring numeric levels across that frequency.
- `NoResponse` still sets `noResponse`, still uses its conduction symbol, and still contributes its level to both maps.
- A missing `TonePointStatus` canonicalizes to `Normal` and still contributes its level.
- The status string `VendorFutureStatus` canonicalizes to `Unrecognized`, `parseAudgData` returns the ear, and both score maps omit that level.
- `Format500CNTDNT` matches the extended manifest expectation.
- The insert-phone Bullseye map and ASI map equal the QVR-69 snapshot.
- After `enrichAudgFromPrivateBlob`, a HIMSA `CouldNotTest` at a frequency the private blob would store as `Normal` is still `CouldNotTest`, and that level is absent from both scores.

## Web, then API

Deploy order, written in the implementation PR and in [docs/noah-clinical-measures.md](docs/noah-clinical-measures.md), beside the QVR-69 paragraph:

1. Release the web image that contains the tolerant status parse, the line break, and `status_marker`.
2. Release the API image that writes the canonical status values and filters the extractors only after that web image is serving.
3. If the QVR-69 web image is not serving yet, that same web release carries both tolerances. The API that writes `SF`, `binaural`, and these status values waits until that web is serving.

There is no changelog file in the repo. The PR body is the release note. The person who tags the release copies that deploy-order paragraph into the tag message. Do not add a changelog.

## Backfill

Do not run prod from the implementation PR. Do not run the test-org backfill from the implementation PR either. The PR names the operator step.

After the API image is in the test environment, an operator runs `runClinicalMeasuresBackfill` for a test org. That is the same function the operator route already calls. The card comment is the `audg_projection_changed` integer and nothing else. When Mark says go on QVR-70, the same function is the prod run.

A read-path filter in the extractors changes scores for rows that already store the HIMSA status strings. The backfill is still required. It rewrites stored AUDG rows so the persisted status is the canonical enum, including rows a private-blob replace would otherwise leave as `Normal`. One writer does both.

## Docs and coverage

Update, then `pnpm updocs`, because each of these is in the operator-docs manifest:

- [docs/noah-clinical-measures.md](docs/noah-clinical-measures.md) §6.1 — tone-point status is the enum above, CNT, DNT, and NotMeasurable are stored and are not thresholds, `NoResponse` still plots with its arrow, and the web-then-API sentence for status.
- [docs/arrow-speech-index-engineering.md](docs/arrow-speech-index-engineering.md) and [docs/bullseye-engineering.md](docs/bullseye-engineering.md) — the extractor skips points for which `isToneThreshold` is false. Scoring formulas do not change.

No new route, no new feature key, no `packages/api-client` method. The AUDG payload already travels on the patient-detail and Bullseye/ASI responses. The UI change is the chart in `@quiver/core-ui`, which those screens already import. No new PHI read, so no new `req.audit.log` call. The harvest audit stays the one the backfill already emits. No PHI in `details`.

Coverage (R9.3, R10.3). The floor is 90% statements, branches, functions, and lines, `perFile: true`, on every new or changed module that holds this behavior. Do not turn the floor on for a whole package, and do not lower a threshold that already exists. QVR-69 already adds [audgDataV1.ts](packages/types/src/audiogram/audgDataV1.ts), the two extractors, [audg-data.ts](packages/core-ui/src/components/audiogram/audg-data.ts), and [audiogram-symbols.tsx](packages/core-ui/src/components/audiogram/audiogram-symbols.tsx) to the coverage includes. This slice's predicate and marker live in those files, so the same includes cover them. Leave `contentDisposition.ts`, `bullseye-chart.tsx`, and `marketingListName.ts` on their lists.

The line-break and marker list are data `toChartSeries` returns. [audiogram-chart.tsx](packages/core-ui/src/components/audiogram/audiogram-chart.tsx) only draws that model. Keep new branches in `audg-data.ts` and `audiogram-symbols.tsx`, which are on the floor. Do not add the whole chart module to the include for a wiring change, and do not add `sunoNoahHimsaProjections.ts` for a call to the canonicalizer. The rule is in the types module (R3.4, R10.6). Do not add assertion-free tests to push a number up (R10.4).

## What this slice leaves for the others

| Card | Relationship to this slice |
| --- | --- |
| QVR-69 | Owns `AudgDataV1`, `classifyStimulusSignalOutput`, `isAcScoringEar`, and `HIMSA_13_RECORDS`. This slice edits `status` on that schema and adds expected fields on those snapshots. |
| QVR-71 SPL→HL | Reads `levelDb` on threshold points only. A non-threshold placeholder is not converted and not scored. The unit field goes on the same tone point. This slice does not add it. |
| QVR-72 Weber/masking | Uses `masked` and `maskingLevelDb` on threshold points, and `earSide: 'binaural'` from QVR-69. A CNT, DNT, or NotMeasurable status is not a masking flag. |
| QVR-68 | Wraps `status_marker` in the key. Hiding the marker is that card. This slice always draws it. |

## Commit order

1. Status enum, `canonicalizeTonePointStatus`, `isToneThreshold`, and the tolerant `parseAudgData`, with the projection and both extractors calling them. Inline synthetic XML proves D4, the absent-element case, and `VendorFutureStatus`. `NoResponse` tests stay green.
2. Chart series split, line break, and `status_marker`. The no-response arrow test stays green.
3. Manifest expectations for the 10 D4 records, including `Format500CNTDNT`, and the unchanged insert-phone snapshot assertion. This commit uses the pack QVR-69 committed. It does not skip the fixture test.
4. Docs, `pnpm updocs`, and a check that the QVR-69 coverage includes still name the files this slice edited.

The implementation PR states the web-then-API deploy order and the Mark gate on the QVR-70 prod backfill.

## Out of scope

Stimulus classification, sound-field and binaural symbols (QVR-69). SPL→HL (QVR-71). Weber and masking (QVR-72). Hiding markers in the key (QVR-68). New measures (QVR-67). QA seeding (QVR-61). Changes to Bullseye or ASI scoring formulas, including a special hole in ASI interpolation beyond dropping the placeholder from the input. A native 100/200 parser. A second backfill writer. Speech-point status. Plotting UCL. Any Python.

## Done when

The card's done-when list, plus the notes above. In particular: the 10 D4 manifest expectations are extended and `Format500CNTDNT` passes; the named assertion shows CNT, DNT, and NotMeasurable are never scored and never plotted as thresholds; status markers render and the NoResponse arrow is unchanged; the insert-phone regression snapshot is unchanged; an unknown status parses, stays on the measure, and is not a threshold; the prod backfill has not been run; the test-org run, when it happens, is `runClinicalMeasuresBackfill`; the card note is the `audg_projection_changed` integer only.
