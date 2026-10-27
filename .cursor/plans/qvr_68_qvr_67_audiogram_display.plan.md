---
name: QVR-68 QVR-67 audiogram chart and MCL/UCL
overview: "Bundle B5, in order QVR-68 then QVR-67. One display key and one chart/table renderer, then the HIMSA parse and store for tone MCL, speech MCL, and speech UCL. Plan only. No application code in this change."
todos:
  - id: display-key
    content: Typed AudiogramDisplayKey, all-on preset, present-entry filter, and the CI import boundary
    status: pending
  - id: renderers
    content: M and U dashed series, speech table, interactive legend, session reset, three surfaces
    status: pending
  - id: schema-web-first
    content: Optional AudgDataV1 fields and tolerant parse ship in the web image before the API writes them
    status: pending
  - id: mapper
    content: One mapper for the three HIMSA elements, array paths, and private-wins retention
    status: pending
  - id: tests-docs
    content: Named acceptance tests, 90% floor on new and changed modules, operator doc, and updocs
    status: pending
isProject: false
criteria:
  - QVR-68-AC1
  - QVR-68-AC2
  - QVR-68-AC3
  - QVR-68-AC4
  - QVR-68-AC5
  - QVR-68-AC6
  - QVR-68-AC7
  - QVR-68-AC8
  - QVR-68-AC9
  - QVR-68-AC10
  - QVR-68-AC11
  - QVR-68-AC12
  - QVR-68-AC13
  - QVR-68-AC14
  - QVR-67-AC1
  - QVR-67-AC2
  - QVR-67-AC3
  - QVR-67-AC4
  - QVR-67-AC5
  - QVR-67-AC6
  - QVR-67-AC7
  - QVR-67-AC8
  - QVR-67-AC9
  - QVR-67-AC10
  - QVR-67-AC11
---

# QVR-68 QVR-67 — Audiogram chart and MCL/UCL measures

Plan only. No application code in this change.

Checked against master `e10e31d2e146916cb6125745d99fa243d736127a` (merge of PR #61). There is no `docs/research/QVR-68.md` and no `docs/research/QVR-67.md`. The merged plans for the parser slices are the schema contract this bundle extends: [QVR-69](qvr_69_audiogram_parser_66a.plan.md), [QVR-70](qvr_70_audiogram_parser_66b.plan.md), [QVR-71](qvr_71_audiogram_parser_66c.plan.md), and [QVR-72](qvr_72_audiogram_parser_66d.plan.md). The card copy is the acceptance cross-check. Where that copy cites a line that is not what this SHA contains, this plan cites the SHA and records the difference under the decision ledger. It does not treat the stale line as a second product rule.

Bundle order is QVR-68, then QVR-67. QVR-68 owns `AudiogramDisplayKey` and every renderer, including the three entries QVR-67 fills. QVR-67 parses, stores, and wires data into those entries. One implementation pull request may contain both, in two deployable commits. This page is the build contract.

No new PHI surface. The fields ride the existing AUDG payload. The chart stays inside the views that already require PHI access. The key holds no patient data. Clinical values stay out of logs, audit `details`, and error payloads (R7.2).

TypeScript only. The Python port that produced the original matrix stays out of quiver and out of noah-tools.

## What is wrong today

`projectAudgFromHimsa` in [sunoNoahHimsaProjections.ts](apps/api/src/cdr/adapters/suno/sunoNoahHimsaProjections.ts) reads `ToneThresholdAudiogram`, the two speech audiograms, `UncomfortableLevel`, PTA, Weber, and AdditionalMasking (`:339-371`). It never reads `MostComfortableLevel`, `SpeechMostComfortableLevel`, or `SpeechUncomfortableLevel`.

`audgDataV1Schema` already has optional `speechDiscrimination`, `speechReception`, `uncomfortableLevel`, `weber`, and `additionalMasking` ([audgDataV1.ts](packages/types/src/audiogram/audgDataV1.ts) `:148-170`). It has no `mostComfortableLevel`, `speechMostComfortableLevel`, or `speechUncomfortableLevel`. `audgSpeechPointV1Schema` (`:133-137`) has no `maskingLevelDb`.

`toChartSeries` walks `audg.ears` only (`:404-465`). `uncomfortableLevel` is parsed and then not drawn. `hasPlottableAudiogram` (`:250-260`) is true only when an ear has a chartable tone point, so a speech-only or Weber-only record does not open the chart. `AudiogramChart` draws the series it is given, a Recharts `Legend` of those series (`audiogram-chart.tsx:289`), and the status-marker layer (`:368-397`). It has no display key and no speech-results table.

`AudiogramSpeechDotsLayer` ([audiogram-speech-dots.tsx](packages/core-ui/src/components/audiogram/audiogram-speech-dots.tsx) `:1-96`) is the in-coordinate count-the-dots overlay. It stays that overlay.

The three production callers precompute series and pass them in:

| Surface | Call site on this SHA | What it passes |
| --- | --- | --- |
| Bullseye | [BullseyeChartsPanel.tsx](apps/web/src/components/bullseye/BullseyeChartsPanel.tsx) `:50` and `:85-89` | `series` from `toChartSeries` |
| ASI | [asi-audiogram-panel.tsx](packages/core-ui/src/components/arrowSpeechIndex/asi-audiogram-panel.tsx) `:90-97` and `:108` | `series` plus speech dots |
| Clinical review | [MeasuresCard.tsx](apps/web/src/components/clinicalReview/PatientDetail/MeasuresCard.tsx) `:327-339` → [AudiogramTrigger.tsx](apps/web/src/components/clinicalReview/PatientDetail/AudiogramTrigger.tsx) `:10-24` → [audiogram-dialog.tsx](packages/core-ui/src/components/audiogram/audiogram-dialog.tsx) `:66-143` | `series` from `toChartSeries` (`:76`, chart at `:124`) |

`AudiogramTrigger` returns null unless `hasPlottableAudiogram` is true (`:13-15`). MeasuresCard already wraps that trigger in `canPhi` (`:327`).

`arrayPaths` in [sunoNoahXmlDecode.ts](apps/api/src/cdr/adapters/suno/sunoNoahXmlDecode.ts) `:24-49` does not list the MCL or speech-UCL element names, and it does not list `SpeechDiscriminationPoints` or `SpeechReceptionPoints`. `processEntities` is already false (`:22`).

`pickBetterAudg` ([sunoNoahPrivateAudiogramProjections.ts](apps/api/src/cdr/adapters/suno/sunoNoahPrivateAudiogramProjections.ts) `:176-198`) keeps HIMSA Weber and AdditionalMasking on the private-wins path via `retainHimsaWeberAndMasking` ([audgWeberMasking.ts](apps/api/src/cdr/adapters/suno/audgWeberMasking.ts) `:197-210`). A spread of the HIMSA object happens only on the merge path (`:164-173`). Anything this bundle adds has to be copied on the private-wins path or that path drops it.

`scoreAudgProjection` (`:121-133`) scores ears and the two existing speech collections. It does not score Weber. Comfort levels must not start scoring either.

Bullseye reads `audg.ears` through `isAcScoringEar` and `toneThresholdPoints` ([bullseyeMeasureExtract.ts](apps/api/src/services/bullseye/bullseyeMeasureExtract.ts) `:84-87`). ASI parses with the same schema ([asiMeasureExtract.ts](apps/api/src/services/arrowSpeechIndex/asiMeasureExtract.ts) `:28-30`) and does not name the new fields. Neither file names `AudiogramDisplayKey`. `apps/api` does not import `@quiver/core-ui`.

The checked-in HIMSA pack is 31 synthetic stand-ins under `apps/api/src/cdr/adapters/suno/__tests__/himsa13/records/`. None of those XML files contains `MostComfortableLevel`, `SpeechUncomfortableLevel`, or `UncomfortableLevel`. [himsa13Ids.ts](packages/types/src/audiogram/himsa13Ids.ts) `:14-37` names HIMSA05–HIMSA31 `synthetic-05` through `synthetic-31`. The licensed vendor names are not on that list. The QVR-72 guard that waits for licensed names is [himsa13Records.test.ts](apps/api/src/cdr/adapters/suno/__tests__/himsa13/himsa13Records.test.ts) `:204-229`, not `:144-166`. Lines `:144-166` are the per-record stimulus assertion and the injected Weber score-equality check.

`AUDIOGRAM_EAR_COLORS` (`audg-data.ts:118-121`) is `#0000FF` left and `#FF0000` right. It has no binaural key. `seriesColor` (`:390-396`) returns those two hexes for left and right, and `#333333` for binaural and for an unknown ear past the second one. Sound-field color follows the ear side, because SF is a stimulus, not an ear. This plan uses that function. It does not add a second palette.

Storage is the existing AUDG `data` written by `upsertMeasureRow` ([noahClinicalUpsert.ts](apps/api/src/services/cdr/noahClinicalUpsert.ts) `:277-284`). There is no new table and no new writer.

## Decision ledger

| Id | Decision | Where it is locked |
| --- | --- | --- |
| D1 | One `AudgDataV1`. The three new fields are optional. There is no `AudgDataV1V2`. | QVR-69 schema rule. QVR-67-AC2. |
| D2 | QVR-68 owns the key and every renderer, including `toneMcl`, `speechMcl`, and `speechUcl`. QVR-67 only parses, stores, and fills those entries. | Bundle order. |
| D3 | The key and its presets live in `@quiver/core-ui`. `apps/api` and the scoring modules do not import them. | QVR-68-AC6. |
| D4 | Default is every present element on. A code prop can change the starting state. Toggles are React state. They reset on each view. They are not an org setting, a user preference, or a feature flag. | Mark, 2026-10-14 and 2026-10-21. QVR-68-AC3, AC8, AC12. |
| D5 | Tone MCL is the glyph `M`. Tone UCL is the glyph `U`. Color comes from `seriesColor`. The join is dashed. Speech MCL, speech UCL, SRT, and discrimination are text in one table under the chart. | Mark, 2026-10-21. QVR-68-AC9. |
| D6 | `seriesColor` stays the only ear-color function. Left `#0000FF`, right `#FF0000`, binaural and unhinted unknown `#333333`. An SF point keeps the color of its ear, the same as an SF threshold. The card's parenthetical that `AUDIOGRAM_EAR_COLORS` already stores `#333333` at `:118-121` does not match this SHA. | `audg-data.ts:118-121` and `:390-396`. |
| D7 | `AudiogramSpeechDotsLayer` is untouched. The speech audiometry table is a new component rendered by `AudiogramChart`. | `audiogram-speech-dots.tsx:1-96`. |
| D8 | One section mapper. Tone MCL goes through `mapAudiogramEarSections`. Speech MCL and speech UCL go through `mapSpeechSections`. Those two functions move into a new module so the projections file does not grow. They are not copied. | Bob, 2026-10-14, on QVR-67. R3.5. |
| D9 | The five HIMSA condition columns stay on the existing `conditions` record. `StimulusSignalOutput` still goes through `classifyStimulusSignalOutput`. Tone `StimulusdBWeighting` still goes through `readStimulusDbWeighting`. Speech points do not gain `levelUnit`. | QVR-69 and QVR-71. |
| D10 | Optional `maskingLevelDb` on `audgSpeechPointV1Schema`, from `MaskingLevel` or `MaskingDBLevel`. The same mapper feeds AUDG and the SPCH sections that already use that schema (`sunoNoahHimsaProjections.ts:129` and `:614-640`). | QVR-67-AC2. |
| D11 | Plot a tone comfort point only when `hearingLevelDb` returns a finite number inside `AUDIOGRAM_DB_HL_DOMAIN` `[-10, 120]`. Out-of-range numbers and `spl` / `unknown` stay on the point and are not plotted. | QVR-67-AC6. `hearingLevelDb` at `audgDataV1.ts:199-218`. |
| D12 | Non-numeric `Normal` or `NoResponse` comfort points are the open item Q1. This plan does not weaken `audgTonePointV1Schema` (`:78-95`) while that question is open. | Questions for LeBron. |
| D13 | `scoreAudgProjection` does not gain points for the new fields. `deriveMeasureEarSideFromAudg` does not read them. Bullseye and ASI do not read them. | QVR-72 exclusion, applied here. QVR-67-AC9. |
| D14 | Private-wins keeps HIMSA comfort levels when the private object omitted them. Merge already spreads the HIMSA object. | `pickBetterAudg` `:183-186`, `mergeAudgProjections` `:164`. |
| D15 | Web image first, API image second. No migration. No new route. No `packages/api-client` method. No feature key. | QVR-67-AC2. Done bar, explicit API-only note for the route and the client. |
| D16 | Production clinical-measures backfill is not run and is not extended. Mark, 2026-10-21, on QVR-66: production has no stored audiograms, so that backfill is declined unless production stores audiograms before this code is serving. The 2026-10-14 backfill ruling stays on the slices already merged. This bundle does not add a second run. | QVR-67 card. Deploy safety. |
| D17 | No invented ANSI, ISO, or other official reference values. `M` and `U` are the glyphs Mark approved. Tests use synthetic levels. HIMSA05–HIMSA31 are not given made-up vendor MCL values. Licensed-name assertions wait on QVR-88, on the QVR-72 guard pattern. | Mark, 2026-10-20. QVR-67-AC4, AC8. |
| D18 | BH-68-1 is not in force. It becomes blocking if the key ever moves to org admin configuration. This plan does not build that configuration. | Blackhat, 2026-10-14. QVR-68-AC12. |
| D19 | No server feature flag. Mark locked all-on display, and the key is not configuration. The regression proof is a record with no new fields drawing the same threshold series as today. | D4. Craft flag rule, answered here so it is not silent. |
| D20 | The HIMSA matrix file named on the card is not in this repo. Operator-doc sentences in `docs/noah-clinical-measures.md` are the in-repo record that those rows are supported and visible. | QVR-68-AC14, QVR-67-AC11. |

## Open questions

One. It is also in the pull request under Questions for LeBron.

**Q1. A non-numeric comfort level on a `Normal` or `NoResponse` point.**

BH-67-1 says a non-numeric MCL or UCL level is kept on the parsed object with its status, and the chart still renders. The same card says the new tone sections use `audgEarV1Schema`. That schema's point rule (`audgDataV1.ts:78-95`) requires a finite `levelDb` when the status is `Normal` or `NoResponse`, and `levelDb` is a number. A non-numeric level cannot sit on that point and still parse.

Until LeBron rules, the implementation does not change that schema. Out-of-range finite numbers stay on `levelDb` and are not plotted (D11). `spl` and `unknown` stay on the point and are not plotted, because `hearingLevelDb` returns null (`:209-211`). A non-numeric level is removed from that point before Zod. If the status is then `Normal` or `NoResponse` and no finite level remains, that point is dropped so the rest of the document still parses and the chart renders. The dropped point is not retained. The test for retention of a non-numeric `Normal` point is not written until Q1 is answered. Every other row in this plan is buildable without that answer.

## Invariants

- One schema, one classifier, one tone-section mapper, one speech-section mapper, one ear-color function, one speech-results table, one display-key type.
- `toChartSeries` keeps iterating `audg.ears` only. Comfort series are a separate pure function. Hiding a key entry filters before draw. It does not retarget a point at a threshold symbol.
- A status marker that is turned off is omitted. It is not drawn as a circle, cross, bracket, or other threshold glyph (BH-68-2).
- A no-response point that is turned off is omitted. It is not drawn as a response threshold without its arrow.
- `AudiogramSymbol`'s default branch stays the threshold fallback it is today (`audiogram-symbols.tsx:199-200`). `M` and `U` are not new members of `AudiogramSymbolKind`, so they cannot fall through that branch.
- The legend's visible labels are the fourteen literals in [Key](#key). They are not read from `conditions`, `hearingInstrumentCondition`, point status, or any other payload string (BH-68-3).
- The speech table renders React text children. It does not set `innerHTML` or `dangerouslySetInnerHTML`. It does not render `conditions`, `hearingInstrumentCondition`, audiometer serial, or `SupplementaryData`.
- Toggling does not write the AUDG payload, a preference, or a score. The `audg` object the chart received is unchanged after a toggle.
- Empty collections are omitted, not stored as `[]`. A document that still has no ears, no existing speech, no UCL, no Weber, no AdditionalMasking, and no comfort section still returns null from `projectAudgFromHimsa`.
- `isAcScoringEar` and the Bullseye and ASI formulas stay as they are. `hearingLevelDb` stays the only admission function for a dB HL value. The domain check is an additional plot filter. It does not convert SPL.
- `apps/api/src` does not import `@quiver/core-ui`. The scoring files do not name the three new fields.
- No Python. No new dependency. No migration. No backfill invocation. Coverage thresholds are not lowered.

## Key

New module `packages/core-ui/src/components/audiogram/audiogram-display-key.ts`. Pure. No React. No import from `apps/api`, Bullseye, or ASI.

`AudiogramDisplayKey` is an object of fourteen booleans:

| Id | Legend label | Present when the parsed record has |
| --- | --- | --- |
| `acThresholds` | AC thresholds | an ear point whose `resolvePointSymbol` is an AC kind and whose status is a threshold |
| `bcThresholds` | BC thresholds | the same for a BC kind |
| `soundField` | Sound field | the `sf` kind |
| `binaural` | Binaural | the `binaural` kind |
| `masking` | Masking | a tone point with `masked === true` or a finite `maskingLevelDb`, or a non-empty `additionalMasking` |
| `noResponse` | No response | a threshold point with `isNoResponseStatus` |
| `statusMarkers` | Status markers | a point whose symbol kind is `status_marker` |
| `toneUcl` | Tone UCL | a point on `uncomfortableLevel` |
| `toneMcl` | Tone MCL | a point on `mostComfortableLevel` |
| `srt` | SRT | a point on `speechReception` |
| `speechDiscrimination` | Speech discrimination | a point on `speechDiscrimination` |
| `speechMcl` | Speech MCL | a point on `speechMostComfortableLevel` |
| `speechUcl` | Speech UCL | a point on `speechUncomfortableLevel` |
| `weber` | Weber | a Weber point |

`ALL_ON_AUDIOGRAM_DISPLAY_KEY` sets all fourteen to true. An entry that is not present is not rendered and is not in the legend, whether the boolean is true or false. A present entry with the boolean false is in the legend as off and is not drawn.

Classification order for a tone point matches `resolvePointSymbol` (`audg-data.ts:348-372`): binaural ear, then SF stimulus, then BC, then AC. A point is in one primary bucket. Masking and no-response are overlays on a threshold point. A status marker is only `statusMarkers`.

Filter rules:

- Primary bucket off: omit the point.
- `noResponse` off: omit the no-response point. Do not redraw it.
- `statusMarkers` off: omit the status point. Do not redraw it.
- `masking` off: keep the threshold point, force the unmasked symbol for that ear and stimulus, and omit masking levels and `additionalMasking` rows from the table. `additionalMasking` is not drawn on the intensity axis. QVR-72 left it undrawn. This bundle lists it as text.
- Comfort point off, or not plottable under D11: no glyph and no dashed segment. A section that exists still makes the legend entry present, including a section whose levels are all withheld.

`hasPlottableAudiogram` returns true when today's ear rule is true, or when any of `uncomfortableLevel`, `mostComfortableLevel`, the four speech collections, or `weber.points` has a retained point. A record that is only withheld SPL on `ears`, with no comfort, speech, or Weber point, stays false. The existing test "labels an unrecognised level unit and leaves it off the HL series" ([audg-data.test.ts](packages/core-ui/src/components/audiogram/__tests__/audg-data.test.ts) `:335-364`) includes an `uncomfortableLevel` point, so `hasPlottableAudiogram` becomes true. `toChartSeries` for that payload stays empty. That assertion change is this rule, not a drive-by.

`AudiogramDialog` resets the key to the preset when `open` becomes true. Bullseye and ASI reset when the panel mounts. Nothing is written to `localStorage`, a query cache, or the server.

## Renderers

New modules, each under the line caps (file ≤ 500, function ≤ 60, component ≤ 300):

- `audiogram-comfort-series.ts` — pure. Builds one dashed series per ear for tone MCL and one for tone UCL, from plottable points only. Color is `seriesColor`, exported from `audg-data.ts` without a second copy of the hexes. `audg-data.ts` is 487 lines. The export is a rename of the existing function. The file stays ≤ 500.
- `audiogram-comfort-layer.tsx` — SVG text `M` or `U` and a `strokeDasharray` polyline. Rendered inside the existing `LineChart`, the same way the status layer is. Not a new `AudiogramSymbolKind`.
- `audiogram-speech-table.tsx` — one HTML table under the chart. Rows are Right, Left, Binaural, and SF. SF is its own row when `stimulusOutput === 'SF'`. Other rows are the ear side. Unknown uses `earDisplayLabel`, not a payload string. Columns are the legend labels for SRT, speech discrimination, speech MCL, speech UCL, and Weber. A column whose entry is off or absent is omitted. Cell text is the numeric level, the numeric score, and the typed Weber lateralization (`Left`, `Right`, `Midline`, `Unknown`) with its frequency. A discrimination cell shows the score and the presentation level when both exist. Additional masking, when the masking entry is on, is rows in this same table: frequency and level as numbers. Weber values sit on the Binaural row; a Weber-only record still shows that row.
- `audiogram-display-legend.tsx` — one button per present entry. `aria-pressed` follows the boolean. The accessible name is the legend label in the table above.

`AudiogramChart` gains optional `audg` and optional `displayKeyPreset` (default all-on). When `audg` is set, the chart derives threshold series, comfort series, the table, and the legend from `audg` and the key, and does not use the `series` prop for those measures. `speechDots` and `speechThresholdCurve` still come from props. Callers that pass only `series` keep today's chart. The early return at `audiogram-chart.tsx:219-221` stays for a series-only chart with no caption. When `audg` has table or comfort content, that return does not hide it.

`AudiogramChartBody` stays ≤ 300 lines. The new layers are children. `audiogram-chart.tsx` stays ≤ 500 lines. It is 405 today.

Call sites that pass `audg` and `displayKeyPreset={ALL_ON_AUDIOGRAM_DISPLAY_KEY}`:

- `AudiogramDialog`
- `AsiAudiogramPanel` / `ConditionAudiogramChart`
- `BullseyeChartsPanel`

`AudiogramTrigger` stays a thin opener. It picks up speech-only, comfort-only, and Weber-only records because `hasPlottableAudiogram` changes. The barrel [index.ts](packages/core-ui/src/components/audiogram/index.ts) exports the key type and the all-on preset. `apps/web` is in this bundle because Bullseye builds series itself (`:50`) and would keep dropping comfort levels, speech, and Weber if it did not pass `audg`. The launch named `packages/types`, `apps/api`, and `packages/core-ui` as the owning packages. The Bullseye file is the caller the AC names.

`audiogram-speech-dots.tsx` is not edited.

## Schema and the web image

Commit 1a. Edit [audgDataV1.ts](packages/types/src/audiogram/audgDataV1.ts) only for the schema:

- `mostComfortableLevel: z.array(audgEarV1Schema).optional()`
- `speechMostComfortableLevel: z.array(audgSpeechSectionV1Schema).optional()`
- `speechUncomfortableLevel: z.array(audgSpeechSectionV1Schema).optional()`
- `maskingLevelDb: z.number().optional()` on `audgSpeechPointV1Schema`

Re-export the new object schemas from [packages/types/src/index.ts](packages/types/src/index.ts) next to the existing audiogram exports (`:1772-1805`). The API file already re-exports the shared schema (`sunoNoahHimsaProjections.ts:55-64`). It does not declare a second one.

`tolerateAudgEnums` (`audg-data.ts:217-231`) treats `mostComfortableLevel` like `uncomfortableLevel` (tone section) and the two new speech keys like `speechDiscrimination` (speech section). A non-numeric `maskingLevelDb` is dropped in that preprocess so one bad masking value does not reject the document. A document that omits the new keys parses as it does today.

Commit 1a does not write the keys from the API. The display work of QVR-68 ships in this commit, including the renderers, which show nothing until the keys exist.

## Mapper

Commit 1b. New module `apps/api/src/cdr/adapters/suno/audgSectionMap.ts` receives the private helpers that today sit at `sunoNoahHimsaProjections.ts:173-321`: `classifiedToneEar`, `mapTonePointsFromHimsa`, `mapAudiogramEarSections`, and `mapSpeechSections`, plus a `mapSpeechPoint` extract so `mapSpeechSections` stays ≤ 60 lines. `projectAudgFromHimsa` and `projectSpchFromHimsaAudiogram` import them. Behavior of threshold and existing speech mapping stays, except speech points gain optional `maskingLevelDb` when `MaskingLevel` or `MaskingDBLevel` parses as a finite number.

New module `apps/api/src/cdr/adapters/suno/audgComfortLevels.ts`:

- `mapComfortLevels` reads `MostComfortableLevel` through `mapAudiogramEarSections`, and the two speech elements through `mapSpeechSections`.
- Speech point aliases are `SpeechMostComfortablePoint` and `SpeechMostComfortablePoints`, and `SpeechUncomfortablePoint` and `SpeechUncomfortablePoints`. One section may use either spelling. The first key that is present wins for that section.
- Absent or empty sections omit the key.
- `retainHimsaComfortLevels` copies the three HIMSA keys onto the chosen object when the chosen object omitted them. Same shape as `retainHimsaWeberAndMasking`. It does not score.

`projectAudgFromHimsa` calls `mapComfortLevels` and copies the result. The empty-document check (`:373-380`) counts the three new collections, so a comfort-only document returns an `AudgDataV1` with `ears: []`. A document with none of the collections still returns null.

`pickBetterAudg` calls `retainHimsaComfortLevels` on the private-wins return, beside `retainHimsaWeberAndMasking`. `scoreAudgProjection` is not given new weights. `deriveMeasureEarSideFromAudg` (`:320-333`) keeps reading ears, `speechDiscrimination`, and `speechReception` only.

`sunoNoahHimsaProjections.ts` is 779 lines. After the move it is no larger than that. The new modules stay under 500.

`arrayPaths` gains these names, and no others: `MostComfortableLevel`, `SpeechMostComfortableLevel`, `SpeechMostComfortablePoint`, `SpeechMostComfortablePoints`, `SpeechUncomfortableLevel`, `SpeechUncomfortablePoint`, `SpeechUncomfortablePoints`, `SpeechDiscriminationPoints`, `SpeechReceptionPoints`. `asArray` already wraps a single object. The projected point list for a one-point speech section stays one point. The new assertion is that the decoded JSON holds an array for one element and for two.

## Deploy order

No migration. No column. No feature flag. No backfill run in the implementation pull request.

1. Release the web image from commit 1a. It accepts the optional keys, draws them when they are present, and shows the key. The API image still serving does not write the keys. Existing charts keep drawing thresholds.
2. Release the API image from commit 1b only after that web image is serving. It writes the keys into existing AUDG `data` on the next normal CDR upsert. It does not start `runClinicalMeasuresBackfill`.

If the web image ships and the API image does not, nothing already stored is rewritten, and the new measures are not shown. If the API image ships first, the previous web image drops unknown keys in Zod and still draws the threshold chart. The new measures are stored and not shown until the web image catches up. That is the failure this order avoids. There is no changelog file. The implementation pull request body is the release note. The person who tags the release copies this order into the tag message.

A later run of the existing clinical-measures writer would re-project through `projectAudgFromHimsa` and would then include the new fields. This card does not run that writer. A production write still waits for Mark, and only if production is storing audiograms before this code is serving (D16).

## Traces

Each row is the path from the HIMSA element to the screen. "Today" is this SHA. "Change" is the module that starts owning the step.

| Measure | XML element today | Schema today | Drawn today | Change |
| --- | --- | --- | --- | --- |
| AC / BC / SF / binaural thresholds | `ToneThresholdAudiogram` via `mapAudiogramEarSections` `:240-272` | `ears` | `toChartSeries` `:404-465`, symbols `:59-183` | Key filter. Same symbols. |
| Masked tone symbol and tone `maskingLevelDb` | point `Masked` / `MaskingLevel` `:201-210` | on the tone point | masked symbol kinds `:361-371` | Key overlay. Off uses the unmasked symbol. |
| Additional masking | `AdditionalMasking` via `audgWeberMasking.ts` | `additionalMasking` | not drawn (QVR-72) | Text rows in the speech table when the masking entry is on. Still not on the axis. |
| No response | status on the tone point | `NoResponse` | arrow `:21-56` and `:223-225` | Off omits the point. |
| CNT / DNT / NM / Unrecognized | status | `status_marker` lane `:368-397` | that layer | Off omits the point. No threshold fallback. |
| Tone UCL | `UncomfortableLevel` `:365-368`, schema `:161` | `uncomfortableLevel` | not drawn | `toneUcl`, glyph `U`, dashed join. |
| Tone MCL | not read | absent | not drawn | `MostComfortableLevel` → `mostComfortableLevel` → `toneMcl`, glyph `M`, dashed join. |
| SRT | `SpeechReceptionThresholdAudiogram` `:359-363` | `speechReception` | not listed | `srt` column. |
| Speech discrimination | `SpeechDiscriminationAudiogram` `:353-357` | `speechDiscrimination` | not listed | `speechDiscrimination` column. |
| Speech MCL | not read | absent | not listed | `SpeechMostComfortableLevel` → `speechMostComfortableLevel` → `speechMcl` column. |
| Speech UCL | not read | absent | not listed | `SpeechUncomfortableLevel` → `speechUncomfortableLevel` → `speechUcl` column. |
| Weber | `Weber` via `mapWeberAndAdditionalMasking` | `weber` `:168` | not listed | `weber` column on the Binaural row. |
| Count-the-dots | not an AUDG element | ASI props | `audiogram-speech-dots.tsx` | No change. |

Scoring trace, unchanged: `extractBullseyeMeasurements` and `extractAsiMeasurements` read AC threshold ears only. A document that differs only by the three new keys, by `weber`, or by `additionalMasking` produces the same frequency maps. `isAcScoringEar` (`audgDataV1.ts:187-192`) stays the literal-`AC` predicate.

Storage trace: `projectAudgFromHimsa` → existing clinical upsert → `cdr_patient_measure.data` for type `AUDG`. No new writer.

## Attack surface

BH-68-1 stays dormant (D18). There is no admin write, no `platform_setting`, no new route, and no audit of a toggle, because a toggle is not stored. The moment a later card stores the key, that card has to add the admin-only write, schema validation that rejects unknown keys, org scope, and an audit row. This plan's AC12 fails if a route or a setting for the key appears.

BH-68-2 is the filter rule above. The status and no-response points are omitted, not reclassified.

BH-68-3 and BH-67-2: React text and SVG attributes only. The new modules do not call `innerHTML` or `dangerouslySetInnerHTML`. The mapper and the chart do not log a level, a score, a frequency, a status token, or a patient id. Unrecognized stimulus tokens keep using the existing sanitized hook inside `classifyStimulusSignalOutput`. This bundle does not log a second copy.

BH-67-1: the plot filter is D11. Out-of-range and non-HL values cannot move the axis or throw. Q1 is the non-numeric `Normal` case. A comfort level outside the domain does not enter Bullseye or ASI, because those readers do not see the new fields, and `hearingLevelDb` already withholds `spl` and `unknown`.

BH-67-3 and BH-66-1: inline XML uses fake frequencies and a fixed non-clinical token. No names, dates of birth, dates of service, or real patient numbers. No Arrow export. No `_sandbox/` or `_localdata/`. The 31 stand-ins are the files already checked in. This bundle does not add a second copy of the pack and does not invent MCL values on `synthetic-05` through `synthetic-31`.

`SupplementaryData` stays unparsed. `conditions` can carry vendor free text and is not rendered in the new table. Speech-point `status` is still a free string (the operator doc already says so). It may appear as a React text child in the table. It is not a legend label and it is not logged.

`arrayPaths` does not turn on entity processing. `processEntities: false` stays.

The private-wins copy cannot drop a HIMSA comfort section that the private projection simply omitted. `scoreAudgProjection` cannot start preferring a projection because a comfort section exists.

No new IAM, KMS, bucket, or secret. No PHI in the pull request, the commit message, or the operator doc beyond the field names already used for other audiogram measures.

Residual: a later manual backfill would write the new fields. D16 says this card does not run it.

## How each acceptance criterion is proven

Ids are the full token, in the test title or an ancestor `describe`. A criterion that only restates another row still has its own title. Reverting the named change turns that test red (R10.1, R10.2). Assertions use literals from this plan, not an imported constant (R10.4).

There is no new HTTP route. The entry points are the chart, the three surfaces, `projectAudgFromHimsa`, `parseNoahXmlToJson`, and `pickBetterAudg`.

| Id | Requirement | Entry | The change that makes it red |
| --- | --- | --- | --- |
| QVR-68-AC1 | UCL, SRT, discrimination, and Weber are listed or drawn. Tone MCL and speech MCL/UCL are too, when present. | `AudiogramChart` with an `audg` prop | Remove the comfort layer or the table and the glyphs or the cell text disappear. |
| QVR-68-AC2 | The key type has all fourteen ids, including the three QVR-67 ids. | The key module, rendered through the legend | Delete `toneMcl`, `speechMcl`, or `speechUcl` from the type and the legend test fails. |
| QVR-68-AC3 | Bullseye, ASI, and the dialog start all-on. The preset prop can start a surface with one entry off. | `BullseyeChartsPanel`, `AsiAudiogramPanel`, `AudiogramDialog` | Drop the preset or default a surface to all-off. |
| QVR-68-AC4 | A toggle changes drawing only. | `AudiogramDialog` plus `extractBullseyeMeasurements` and `extractAsiMeasurements` | The toggle mutates the payload, or the score maps change. |
| QVR-68-AC5 | Each entry off hides that measure. The legend lists only present entries. | `AudiogramChart` | One off-toggle still draws its measure, or an absent entry still has a button. |
| QVR-68-AC6 | `apps/api` and scoring do not import the key. | Source scan of `apps/api/src` and of the display-key module, run by Vitest | An `apps/api` file contains `@quiver/core-ui` or `AudiogramDisplayKey`, or a scoring file names a new field, or the key module imports `apps/api`. |
| QVR-68-AC7 | The 31 stand-ins, plus synthetic comfort, speech, status, no-response, and Weber records, render under all-on. | `AudiogramChart` after `projectAudgFromHimsa` for the 31, and inline objects for the rest | A record throws, or a synthetic measure is missing. |
| QVR-68-AC8 | Toggles reset on each view and are not stored. | `AudiogramDialog` close/open, and a remount of `AsiAudiogramPanel` | The off state survives reopen, or a write is issued. |
| QVR-68-AC9 | `M` and `U` use the ear hex and a dashed join. Speech values are in the table. | `AudiogramChart` | The glyph is a threshold symbol, the stroke is solid, or the table cell is missing. |
| QVR-68-AC10 | Status markers and no-response markers, when off, are gone and are not redrawn as thresholds. | `AudiogramChart` | The CNT point becomes a circle, or the no-response point loses only its arrow. |
| QVR-68-AC11 | Speech text is React text. The legend names are the fourteen literals. | The new components' source, and the rendered legend | `dangerouslySetInnerHTML` or `innerHTML` appears, or a payload string becomes a legend name. |
| QVR-68-AC12 | No admin write of the key. | Source scan of `apps/api/src` for a route or `platform_setting` that names the key | Such a write exists without the BH-68-1 controls. This plan's code has no write, so the scan stays green only while that stays true. |
| QVR-68-AC13 | 90% lines and branches on the key, legend, speech table, comfort layer, and chart file. | `packages/core-ui/vitest.config.ts` | The include drops one of those files, or `perFile` / `90` moves down. |
| QVR-68-AC14 | T2, T4, and T5 are described as visible. | `docs/noah-clinical-measures.md` after `pnpm updocs` | The sentences are missing from the page or from the synced copy. |
| QVR-67-AC1 | The three elements are read, with conditions and point status. `arrayPaths` lists the nine names. | `projectAudgFromHimsa` and `parseNoahXmlToJson` | Delete one element read or one path name. |
| QVR-67-AC2 | Optional schema fields and `maskingLevelDb`. The web parse keeps them. Web ships before the API write. | `parseAudgData`, and the implementation PR's deploy paragraph | Zod strips a known new key, or commit 1b is not described as after commit 1a. |
| QVR-67-AC3 | Existing AUDG writer. Private-wins retains HIMSA comfort levels. | `pickBetterAudg` | The private-wins return omits a HIMSA comfort section the private object never had. |
| QVR-67-AC4 | Synthetic XML asserts values, conditions, and statuses. Stand-ins do not grow the three keys. Licensed names stay on the guard. | `projectAudgFromHimsa` and `HIMSA_13_RECORD_IDS` | A stand-in gains an invented comfort section, or a licensed name can appear without a parsed-value assertion. |
| QVR-67-AC5 | Parsed comfort values show through the three key entries. | `AudiogramChart` given the object `projectAudgFromHimsa` returned | The table or the glyph does not show the literal level from the XML. |
| QVR-67-AC6 | Out-of-range and non-HL values stay on the object, are not plotted, and the chart renders. | `parseAudgData` and `AudiogramChart` | The document fails to parse, the out-of-range glyph is drawn, or an SPL comfort point is drawn on the HL axis. The non-numeric `Normal` retention test waits on Q1. |
| QVR-67-AC7 | No `innerHTML` in the new rendering, and no measure values in logs. | Source scan of the new modules plus a mapper call with a log spy | A level from the fixture appears in a log line, or `innerHTML` appears. |
| QVR-67-AC8 | Fixtures are the synthetic stand-ins or inline XML. | The new test files | A path under `_sandbox/` or `_localdata/` is read, or a licensed XML body is invented. |
| QVR-67-AC9 | Bullseye and ASI maps are unchanged. | `extractBullseyeMeasurements` and `extractAsiMeasurements` | The maps differ when only the three new keys differ. |
| QVR-67-AC10 | 90% on every new or changed module that this bundle puts on a coverage include. | The three `vitest.config.ts` files | A new module is missing from the include, or the floor moves down. |
| QVR-67-AC11 | The operator doc says tone MCL, speech MCL, and speech UCL are parsed and shown, and `pnpm updocs` has been run. | `docs/noah-clinical-measures.md` and the synced copy | The §3.1 or §6.1 sentences are missing. |

QVR-68-AC14 and QVR-67-AC11 do not edit a matrix file outside this repo. The operator page is the record operators read at `/admin/docs`.

## Tests in

Write these before the behavior they lock. Fixtures are inline synthetic XML or the 31 files already in the repo. Levels in the inline XML are the literals `40`, `55`, `80`, and `90` for plottable points, and `500` for the out-of-range point. Those are fake measurements, not a standard table.

| Id | Title and file | Entry | Fails when |
| --- | --- | --- | --- |
| QVR-68-AC1, AC9 | `audiogram-display-key.test.tsx` — `QVR-68-AC1: comfort glyphs and speech table list the measures` | `AudiogramChart` | Text `M` or `U` is absent, the MCL stroke has no `strokeDasharray`, or the table lacks `40`, `80`, or `Left`. |
| QVR-68-AC2, AC5 | Same file — `QVR-68-AC2: legend lists only the fourteen present entries` | The legend buttons | A missing measure still has a button, or `Tone MCL` is not a button when that section exists. |
| QVR-68-AC5, AC10 | Same file — `QVR-68-AC5: turning one entry off hides that measure` | A button click per entry | AC off still shows the AC glyph, status off still shows `CNT`, or no-response off still shows the point. |
| QVR-68-AC10 | Same file — `QVR-68-AC10: hidden status and no-response points are not thresholds` | The SVG after those two toggles | A `circle`, `polygon`, or bracket path appears for the hidden CNT or no-response frequency. |
| QVR-68-AC3 | `audiogram-surfaces.test.tsx` — `QVR-68-AC3: three surfaces start all-on and the preset can start one off` | `BullseyeChartsPanel`, `AsiAudiogramPanel`, `AudiogramDialog` | A surface hides `Tone UCL` on first paint, or a preset of tone UCL off still draws `U`. |
| QVR-68-AC4, AC8 | `audiogram-dialog` test — `QVR-68-AC8: reopening the dialog restores all-on` | `AudiogramDialog` | After close and open, `Tone UCL` stays off. The `audg` object is not the same JSON after the toggle. |
| QVR-68-AC4, QVR-67-AC9 | `himsa13Records.test.ts` — `QVR-67-AC9: comfort fields do not change Bullseye or ASI maps` | `extractBullseyeMeasurements`, `extractAsiMeasurements` | The maps differ. This replaces a no-op score test of the display key. The key itself is proved absent by AC6. |
| QVR-68-AC6, AC11, AC12, QVR-67-AC7 | `audiogramDisplayKeyBoundary.test.ts` in `apps/api` — `QVR-68-AC6: api and scoring do not import the display key` | Reads the source files. It does not import `@quiver/core-ui`. | Any file under `apps/api/src` contains `@quiver/core-ui` or `AudiogramDisplayKey`. `bullseyeMeasureExtract.ts`, `bullseyeEngine.ts`, `asiMeasureExtract.ts`, or `asiEngine.ts` contains `mostComfortableLevel`, `speechMostComfortableLevel`, or `speechUncomfortableLevel`. A new comfort or legend file contains `innerHTML`, `dangerouslySetInnerHTML`, or an import from `apps/api`. A route file assigns the key into a setting. |
| QVR-68-AC7 | `himsa13-all-on-render.test.tsx` in `packages/core-ui` — `QVR-68-AC7: thirty-one stand-ins and synthetic measures render` | `projectAudgFromHimsa` then `AudiogramChart` | One of the 31 throws. The import of the projector is test-only. `packages/core-ui/package.json` does not gain an `apps/api` dependency. Inline synthetics cover UCL, tone MCL, both speech comfort sections, CNT, DNT, NM, no-response, and Weber. |
| QVR-67-AC1, AC4, AC5, AC8 | `audgComfortLevels.test.ts` — `QVR-67-AC1: tone MCL, speech MCL, and speech UCL keep conditions and status` | `projectAudgFromHimsa` with inline XML | The ear side, stimulus, the five condition values on `conditions`, the point status, or the literal levels `40` / `80` / `90` are wrong. A stand-in projection has any of the three new keys. |
| QVR-67-AC1 | `sunoNoahXmlDecode` test — `QVR-67-AC1: one comfort element and two are both arrays` | `parseNoahXmlToJson` | A single `MostComfortableLevel` or a single `SpeechDiscriminationPoints` child is not an array. |
| QVR-67-AC2 | `audg-data.test.ts` — `QVR-67-AC2: omitted comfort keys still parse and present keys are kept` | `parseAudgData` | An old document fails, or `mostComfortableLevel` is stripped. |
| QVR-67-AC3 | private-projection test — `QVR-67-AC3: private win keeps HIMSA comfort levels` | `pickBetterAudg` | The retained levels are missing, or `scoreAudgProjection` changes because the section exists. |
| QVR-67-AC3 | same area — `QVR-67-AC3: comfort-only document returns a projection and an unknown measure ear` | `projectAudgFromHimsa`, `deriveMeasureEarSideFromAudg` | The comfort-only document returns null, or the measure ear becomes `left` from a speech-MCL row. |
| QVR-67-AC4 | `himsa13Records.test.ts` — `QVR-67-AC4: licensed comfort names are absent until QVR-88` | `HIMSA_13_RECORD_IDS` | The test expects the vendor names from the card (`ACAM5`, `Affinity`, `Avant`, `Callisto`, `Format 100`, `GSI`, `Maestro`, `MedRx`, `Noah4`, `Oscilla`, `OtoAccess`, `Otosuite`, `Primus`, `Symphony`, `Synergy`, `Unity/Measure`) to be absent. It fails closed when one of those exact names appears and no parsed-value assertion has been added. It does not invent a level. Exact-name matching can miss a spelling variant. That limit stays visible in the test title's neighbor comment, the same way the Weber guard states it (`himsa13Records.test.ts:212-216`). |
| QVR-67-AC6 | `audiogram-display-key.test.tsx` — `QVR-67-AC6: out-of-range and non-HL comfort levels are kept and not plotted` | `parseAudgData`, `AudiogramChart` | `500` is not on the parsed point, an SVG text `U` is drawn for it, or the `spl` point is drawn. The chart still shows the in-range `M`. |
| QVR-67-AC7 | mapper test — `QVR-67-AC7: comfort mapping does not log the level` | `mapComfortLevels` with a spy on the process logger | The spy saw `40`, `80`, `90`, or `500`. |
| QVR-68-AC13, QVR-67-AC10 | config test — `QVR-68-AC13: coverage include lists the new audiogram modules at 90` | The three Vitest configs, read as source | A listed file is absent, or `statements`, `branches`, `functions`, or `lines` is not `90`, or `perFile` is not true. |
| QVR-68-AC14, QVR-67-AC11 | docs assertion in the API doc test if one already reads the synced copy; otherwise the implementation PR's `pnpm updocs` diff is the proof, and a test reads `docs/noah-clinical-measures.md` for the sentences | The markdown source | §3.1 does not name the three elements, or §6.1 still says Weber and additional masking are not drawn without saying the display key now lists them. |

The AC7 render test lives in `packages/core-ui` so `apps/api` does not import the chart. If importing `projectAudgFromHimsa` into that Vitest process pulls a server-only module, stop and split the pure projector import. Do not point `packages/core-ui` at `apps/api` in package.json, and do not move the render test into `apps/api`.

`QVR-67-AC6` does not include the non-numeric `Normal` retention assertion until Q1 is answered. The chart-does-not-throw half for a non-numeric level is included: after the preprocess, the in-range sibling point still renders.

## Tests out

- The Archimedes calculator smoke test. It is the known flake QVR-99. Do not edit it. Re-run and point at QVR-99 if it fails.
- A second copy of the HIMSA XML, or invented MCL values on `synthetic-05` through `synthetic-31`.
- A no-op test that imports a score function and asserts it equals itself under a display-key toggle. AC6 and AC9 are the proofs.
- An edit to `audiogram-speech-dots.tsx`, `isAcScoringEar`, `hearingLevelDb`'s SPL rule, or the Bullseye or ASI formulas.
- A new `AudiogramSymbolKind` for `M` or `U`.
- A feature flag, a migration, a backfill run, a new route, or a `packages/api-client` method.
- `platform_setting` or any persisted key.
- Drawing `additionalMasking` on the dB HL axis.
- Parsing `SupplementaryData`.
- A Python port, a new npm dependency, or dependency-cruiser. The boundary test is the source scan. This repo has no dependency-cruiser config.
- Lowering a coverage threshold, or adding `sunoNoahHimsaProjections.ts` to the per-file floor. The new behavior is in the new modules. Call sites are covered by the named tests (R10.4).
- Hand-edited files under `apps/api/content/operator-docs`. `pnpm updocs` writes those.
- Deleting the existing chart tests that pass `series` only. They stay green.
- QVR-61 seeding, care-workflow presets, and org-admin configuration.

## Coverage

R9.3 and R10.3. The floor stays 90% statements, branches, functions, and lines, `perFile: true`. Do not turn the floor on for a whole package.

- Add the new core-ui modules and `audiogram-chart.tsx` to the `include` list in [packages/core-ui/vitest.config.ts](packages/core-ui/vitest.config.ts) `:14-18`. `audg-data.ts` and `audiogram-symbols.tsx` stay on that list. `audiogram-chart.tsx` is not on it today. Putting it on the floor means the branches this bundle touches, and any branch the threshold then requires, need real assertions. Do not add empty tests to move the number.
- Add `audgComfortLevels.ts` and `audgSectionMap.ts` to the `include` list in [apps/api/vitest.config.ts](apps/api/vitest.config.ts) `:38-45`, beside `audgWeberMasking.ts`. Leave the existing entries.
- [packages/types/vitest.config.ts](packages/types/vitest.config.ts) already includes `audgDataV1.ts`. Extend the schema tests so the file still clears 90%.

`sunoNoahHimsaProjections.ts`, `sunoNoahPrivateAudiogramProjections.ts`, and `sunoNoahXmlDecode.ts` stay off the per-file floor.

## Docs

Update [docs/noah-clinical-measures.md](docs/noah-clinical-measures.md), then `pnpm updocs`. The page is on the operator-docs manifest (`apps/api/src/operatorDocs/manifest.ts:161-165`).

- §3.1 — name `MostComfortableLevel`, `SpeechMostComfortableLevel`, and `SpeechUncomfortableLevel` as public elements, next to `UncomfortableLevel` (`:43`). Speech MCL and speech UCL use the speech point aliases from [Mapper](#mapper).
- §6.1 — the projection keeps the three optional collections and optional `maskingLevelDb` on a speech point. Bullseye and the Arrow Speech Index do not read them. Tone MCL and tone UCL are drawn as `M` and `U` in ear colour with a dashed join. SRT, speech discrimination, speech MCL, speech UCL, and Weber are listed in the table under the chart. The viewing user can hide a present element for that view. The choice is not stored. The web image that accepts the keys ships before the API image that writes them. This bundle does not run the clinical-measures backfill.

The sentence at `:114` that Weber and additional masking are not drawn needs a following sentence: Weber is listed in the table, and additional masking is listed there when that entry is on. Neither is a threshold series.

Operators read the page in `/admin/docs`. Complete sentences. Do not link a Linear card, `AGENTS.md`, or this plan.

Bullseye and ASI formulas do not change, so their engineering pages stay as they are.

## Commit order

This pull request contains only this plan.

The implementation pull request, after this plan is merged:

1a. Web. Optional schema fields, tolerant parse, display key, renderers, the three call sites, and the core-ui tests. The API does not write the keys.
1b. API. `audgSectionMap.ts`, `audgComfortLevels.ts`, the `arrayPaths` names, private-wins retention, the API tests, the operator doc, and `pnpm updocs`. Deploys only after 1a is serving.

The implementation pull request states the deploy order and states that the production backfill is not run (D16). It names Q1 if LeBron has not answered it, and it does not weaken the tone-point schema in that case.

## Out of scope

Care-workflow presets and org-admin configuration of the key. Per-user preference UI. Using MCL or UCL in fitting, Bullseye, ASI, or a care workflow. Parser defects D1–D6 (already merged). QA-tenant seeding (QVR-61). A native format 100/200 binary parser. A second backfill writer. Converting SPL to HL. Speech-point `levelUnit`. Editing `audiogram-speech-dots.tsx`. Any Python.

## Left to a human

No step in the card is marked `Human step:`.

Merging this plan, merging the implementation, and tagging the release are Mark's. This plan does not do them. The person who tags copies the deploy order into the tag message.

## Done when

The criteria table above is green, including the dependency scan, the private-wins retention test, the stand-in "no invented comfort section" assertions, the licensed-name guard, the reset-on-reopen test, the BH-68-2 hidden-point test, and the 90% floor on the modules named under Coverage. Q1 is either answered and its test added, or still open and the non-numeric `Normal` point is dropped rather than stored. The operator doc and the synced copy describe the fields. The implementation pull request states web before API and does not run the backfill.
