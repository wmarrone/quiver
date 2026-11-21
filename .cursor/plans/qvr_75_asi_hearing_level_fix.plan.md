---
name: QVR-75 Arrow Speech Index hearing-level fix
overview: "Remove RETSPL from the Arrow Speech Index score and the count-the-dots overlay, place the overlay from server dB HL coordinates, and fix the per-condition chart data. The speech charts stay on the dB HL audiogram. The audiogram SPL-to-HL conversion is not part of this card."
todos:
  - id: ac19-asi-fix
    content: "Remove RETSPL from the score and the overlay (X' = X + T_HL). Keep per-condition series, unaided preference, withheld missing gain, and server dB HL coordinates. AudiogramSpeechDotsLayer stays. No layout change."
    status: completed
  - id: ac19-chart-colors
    content: "Red/blue marks are the actual audiogram on all three charts. The aided charts add a gray simulation of the aided thresholds (Mark, 44a025fd)."
    status: completed
  - id: tests-docs
    content: "Named AC19 tests, 90% per-file floor on the speech-index files, clinical and engineering docs, pnpm updocs"
    status: completed
isProject: false
criteria:
  - QVR-75-AC19
---

# QVR-75 — Arrow Speech Index hearing-level fix

The SPL-to-HL conversion design moved to QVR-204 (Mark, 2026-11-18). The prior version is at commit `cf0ae906`.

Checked against master `a00a852f9fdda76278394741f0d32e871e3bb564` (merge of PR #124). Locations added in R4 were read at `a9ce2af4` and are cited as `path:line@a9ce2af4`.

No PHI, patient or account GUIDs, or licensed-pack values in this file. No ANSI S3.5 or RETSPL table values anywhere, including values that already appear in code.

## Scope

QVR-75 now carries only the Arrow Speech Index hearing-level fix (AC19) and the chart color change (D18). SPL handling is exactly what QVR-71 shipped: every tone point carries `levelUnit`, and `hearingLevelDb` returns null for `spl` and `unknown`. Every reader goes through that one function, so an SPL point is never drawn as hearing level and never scored. This card does not change that.

## What changed in R4

Mark's finding (`5a3e078e`), kept on this card by Thomas (`b992bfe9`) and cleared to start before Q8 by Mark (`f3cd4d9e`):

- The speech-index engine and the count-the-dots overlay turn speech levels into dB HL by subtracting an earphone RETSPL table. ANSI S3.5 does not use RETSPL. Hearing loss enters as X' = X + T', with T' in dB HL. The internal-noise level X already contains the 0 dB HL reference.
- The overlay dots and the dashed curve therefore sit too high, and both the ASI and the Strict ANSI SII scores come out too low. Mark's check of a flat hearing loss against the standard disagrees with our score by a wide margin. This plan does not record either answer or any table entry. The overlay derives its disturbance from the engine's audibility, so the score and the dots are wrong together, and the dots do not line up with the patient's O/X marks.
- Decision D17 removes RETSPL from the SII/ASI path. Production ASI and Strict ANSI SII scores change for every scored patient. Scores go up.
- The speech charts stay on the dB HL audiogram. There is no layout change.

## What is wrong today

None of the facts below is a reason to redraw the speech charts on a dB SPL axis. Mark ruled that they stay on the dB HL audiogram.

### 1. The speech charts share one threshold series, and the score map does not prefer unaided

The Bullseye page shows `ArrowSpeechIndexCard` above three condition charts (`AsiAudiogramPanel`). Both render from `BullseyeAsiResultsPanel.tsx:58-63`.

**Shared series.** `asi-audiogram-panel.tsx:108` builds one `series = toChartSeries(audg)`. Lines `:186-191` pass that same series into every condition chart (Unaided, Aided to target, Actual aided). Every chart's O/X marks are that one series, normally the unaided air-conduction points. `toChartSeries` does not look at `hearingInstrumentCondition`: the label helper (`audg-data.ts:374-388`) ignores it, and the series key (`:453`) is ear, stimulus, and index. An aided ear in the same file is drawn with the unaided symbol on all three charts.

**One score map.** `extractAudiogramAtFrequencies` (`asiMeasureExtract.ts:62-69`) keeps every air-conduction left or right ear and lets a later ear overwrite an earlier one at the same frequency. It does not prefer unaided. All three conditions score that one map (`asiEngine.ts:353-354` and `:361-362` for the left ear; the right ear repeats it at `:378-384`).

**Missing aided gain.** `buildAllBandInputsFromSourcedThresholds` (`siiEngine.ts:332-340`) treats a missing gain entry as a present gain. Aided speech-dot overlays then fall back to the unaided threshold. The chart still draws, because `available` is true when any threshold exists (`asiEngine.ts:387-389`, and the panel draws at `asi-audiogram-panel.tsx:89`). The aided headline shows "Data needed" when coverage is empty: `isBandCoveredForAided` (`siiEngine.ts:221-226`) rejects a band whose gain source is missing, so `binaural.percent` is null and the card badge renders (`arrow-speech-index-card.tsx:73-86`). The strict octave builder already returns no inputs when an aided gain band is missing (`asiEngine.ts:148-151`). The overlay path is the one that fills the gap.

**The cards themselves are per condition.** `ConditionCard` reads `result.conditions[conditionKey]` (`arrow-speech-index-card.tsx:56-57`). `ArrowSpeechIndexCard` maps each condition to its own card (`:149-151`). The bug is the shared threshold input and the shared chart series, not the card shell.

**Where the speech-chart Y comes from.** `AsiAudiogramPanel` does not compute a level at `:184-196`. That block is the three-chart grid, and it is where the single series is handed to every chart. Vertical positions are computed earlier: `ConditionAudiogramChart` calls `buildCountTheDots` (`asi-audiogram-panel.tsx:56-63`). That helper shifts speech SPL down by a browser RETSPL copy, `THIRD_OCTAVE_RETSPL` (`asi-count-the-dots.ts:6-25@a9ce2af4`). `retsplForFrequency` (`:46-47@a9ce2af4`) substitutes a silent numeric fallback when the frequency is missing. The dashed curve subtracts it at `:136@a9ce2af4`. Each dot subtracts it at `:161@a9ce2af4`. The disturbance those positions use is recovered from the engine audibility at `:71-73@a9ce2af4`, so a wrong score and a wrong curve move together. `AudiogramSpeechDotsLayer` then clamps those levels onto `AUDIOGRAM_DB_HL_DOMAIN` (`audiogram-speech-dots.tsx:40` and `:62`, via `clampAudiogramDbHl`). Dots that fall outside the domain pile up on the top edge. This card does not change that clamp into a new marker.

The bug in the shared series, the extractor overwrite, the missing-gain overlay, and the RETSPL copy was introduced on 2026-07-07. `dddfb4c6` added the ASI score path. `bcfc1efe` added the panel, the browser offset copy, the speech-dots layer, and the 18-band offset add.

### 2. RETSPL is subtracted on the way to dB HL, and added on the way into the score

ANSI S3.5 does not use an earphone RETSPL table. Hearing loss enters as X' = X + T', with T' in dB HL. X, the internal-noise spectrum, already contains the 0 dB HL reference. This code does the opposite. It turns a hearing level into an equivalent SPL by adding RETSPL, and it turns a speech SPL into a plotted hearing level by subtracting RETSPL.

**Score.** `computeBandFromTable` sets `internalNoiseEquivalentDb = internalNoiseSpl + thresholdSplDb` (`siiEngine.ts:109@a9ce2af4`). The threshold that is added was already shifted by RETSPL:

- 18-band ASI. `buildAllBandInputsFromSourcedThresholds` (`siiEngine.ts:311@a9ce2af4`) looks up RETSPL at `:339@a9ce2af4` and sets `equivalentSpl = hlToEquivalentThresholdSplForBand(threshold.valueDb, retspl) - gain` at `:340@a9ce2af4`. The helper is `thresholdHlDb + retsplDb` (`asiBandConfig.ts:56-57@a9ce2af4`). The lookup map is `retsplByFrequency` (`asiBandConfig.ts:68-71@a9ce2af4`), filled from `SII_THIRD_OCTAVE_RETSPL` (`asiThirdOctaveConfig.ts:36@a9ce2af4`, stored as `retsplDb` at `:80@a9ce2af4`). The live caller passes that map at `asiEngine.ts:191@a9ce2af4`.
- Strict ANSI SII. `buildStrictBandInputs` (`asiEngine.ts:130@a9ce2af4`) sets `thresholdSplDb: hlToEquivalentThresholdSpl(th.valueDb, freq) - gain` at `:158@a9ce2af4`. That helper returns `thresholdHlDb + SII_RETSPL_DB[frequencyHz]` (`asiConfig.ts:77-82@a9ce2af4`). The octave table is `SII_RETSPL_DB` (`asiConfig.ts:46-53@a9ce2af4`), copied onto `SII_OCTAVE_BAND_TABLE.retsplDb` at `:61@a9ce2af4`.
- The same octave add is also written in `buildBandInputsFromThresholdHl` (`siiEngine.ts:291@a9ce2af4`, addition at `:301@a9ce2af4`). At this SHA nothing else calls that function. It still has to lose the RETSPL add, because it is the other caller of `hlToEquivalentThresholdSpl`.

Aided gain still reduces the hearing level before that level is added to X. RETSPL is not part of that step. An SPL point never reaches X' at all: `hearingLevelDb` returns null for it (QVR-71), so it is withheld. There is no conversion path inside the speech index.

**Who still uses the octave RETSPL constant.** At `a9ce2af4`, `SII_RETSPL_DB` and `hlToEquivalentThresholdSpl` are used by the definition, by `SII_OCTAVE_BAND_TABLE.retsplDb`, by the live strict builder, and by the uncalled `buildBandInputsFromThresholdHl`. The engineering doc names the constant at `docs/arrow-speech-index-engineering.md:177` (and the operator-docs copy of that page). `SII_OCTAVE_BAND_TABLE` itself stays. The octave score still passes it for speech level, importance, and internal noise (`siiEngine.ts:193@a9ce2af4`, `asiEngine.ts:305@a9ce2af4`). AC19 removes the RETSPL constant, the `retsplDb` field, and both helpers. It does not remove the rest of either band table.

**Overlay.** The browser copy is independent of both server tables. It subtracts RETSPL from the speech level and from the disturbance, as cited above. The plotted Y should be the speech level, plus or minus the band half-range, minus X, and the dashed curve should be D minus X. X is the same internal-noise spectrum. D is the disturbance in dB SPL. Those coordinates are computed on the server. The browser copy is deleted.

## Decision ledger

| Id | Decision | Source |
| --- | --- | --- |
| D13 | `AudiogramSpeechDotsLayer` stays. Speech dots remain a layer on the dB HL audiogram, which agrees with QVR-68 D7. This card does not delete the layer, does not add a dB SPL speech chart, and does not add an off-scale marker. AC19 stays on this card: the layer plots server-provided dB HL coordinates, and the browser RETSPL copy is removed in that same change. | Mark, 2026-11-16. QVR-68 D7. Thomas `b992bfe9`. |
| D17 | RETSPL is removed from the SII/ASI path (Mark `5a3e078e`, Thomas `b992bfe9`). The engine uses X' = X + T_HL. The overlay plots server coordinates at (E ± the band half-range) − X and D − X. Production ASI and Strict ANSI SII scores change for every scored patient. Scores go up. Whether that score change ships on its own, behind a flag, or with QVR-107 is open question 16. | Mark `5a3e078e`. Thomas `b992bfe9`. |
| D18 | Chart colors on the three condition charts. The red and blue O/X marks are the patient's actual audiogram air-conduction thresholds on every chart. The aided-to-target and actual-aided charts add gray, muted marks that simulate those thresholds with that condition's hearing-aid assistance, from the server-computed `conditionThresholdsHl`. The legend labels the gray marks as simulated. The aided charts had the two roles swapped before this change. | Mark, `44a025fd` (LeBron item 6). |

## ASI response

Optional, additive, on the existing PHI-gated response. No new route, no `packages/api-client` method, no feature key, and no migration. These are optional fields on the existing ASI response.

The response gains pre-computed plot coordinates, per condition and per band, already in dB HL: the speech-dot positions and the dashed threshold curve. Each point carries `frequencyHz`, `levelDbHl`, and `offScale`. Dots also carry `audible`. `offScale` is true when `levelDbHl` is outside `AUDIOGRAM_DB_HL_DOMAIN`. A dot's `levelDbHl` is (E ± the band half-range) − X. The curve's `levelDbHl` is D − X. E is the band speech level in dB SPL, X is the internal-noise spectrum level (the same X that already contains the 0 dB HL reference), and D is the disturbance level in dB SPL. The audible flag stays a comparison in the speech-level domain, so the audible fraction still matches the engine audibility. The coordinates are values for one patient band. They are not a copy of a reference array, and `@quiver/types` still holds no array.

Each condition also carries `conditionThresholdsHl`: the effective dB HL threshold per ear that the server used for that condition. The aided charts draw it as the gray simulation (D18).

Band `thresholdSplDb` and `speechSplDb` already exist. They stay the score's band fields. `thresholdSplDb` is documented as the hearing level added to internal noise, in dB HL, after aided gain when present.

## Speech charts stay on the dB HL audiogram

Mark's ruling: the speech-audibility charts stay built on the dB HL audiogram. Speech dots stay a layer on that audiogram. `AudiogramSpeechDotsLayer` is not deleted. There is no dB SPL axis, no `SpeechAudibilitySplChart`, and no off-scale marker change on this card.

The only change to these charts is AC19 and the color decision D18. It is a data fix: RETSPL comes off the score and the overlay, each condition gets its own chart data, missing aided gain is withheld, and the dots are placed from server dB HL coordinates. The chart component and the layer stay. There is no layout change.

The top-edge pile-up (dots clamped flat by `audiogram-speech-dots.tsx:40` and `:62`) is a known rendering issue. It is handed to QVR-192 with the shared chart component. AC19 only flags those dots in the server coordinates (`offScale`). It does not draw a new marker.

## Acceptance criteria

Ids go in the test title or an ancestor `describe`. Reverting the named change turns the test red (R10.1, R10.2). AC19's score pins are the one place where expected answers are not written in this plan. They come from the reference implementation at build time, after Mark confirms that use is allowed (open question 15). No test fixture copies a published reference array or a RETSPL table.

### QVR-75-AC19 — RETSPL removal and condition data on the existing dB HL charts

Thomas kept this fix on QVR-75 (`b992bfe9`). It does not move to QVR-192. It is not a layout or component redesign. The three charts stay on the existing dB HL audiogram inside `AudiogramChart`. `AudiogramSpeechDotsLayer` stays. There is no new chart component and no dB SPL axis.

The evidence is the trace in "What is wrong today". The RETSPL lines were read at `a9ce2af4`. The shared-series bug was introduced on 2026-07-07 in `bcfc1efe` and `dddfb4c6`.

**(a) Engine: X' = X + T_HL.** `buildAllBandInputsFromSourcedThresholds` and `buildStrictBandInputs` stop adding RETSPL. The hearing level added to the internal-noise spectrum X is the threshold in dB HL. Aided gain still reduces that hearing level when a gain entry is present. `buildBandInputsFromThresholdHl` loses the same add; at `a9ce2af4` it has no caller, and it is the other user of `hlToEquivalentThresholdSpl`. The speech index does not convert anything. A point recorded in SPL is withheld by `hearingLevelDb` and never reaches the score. `SII_THIRD_OCTAVE_RETSPL`, `hlToEquivalentThresholdSplForBand`, and `retsplByFrequency` are deleted with the add. Speech level, internal noise, and importance in `asiThirdOctaveConfig.ts` stay. Their expert check is out of scope here and stays with QVR-107.

**(b) Overlay: server coordinates, then delete the browser copy.** The API returns pre-computed per-condition, per-band plot coordinates on the existing PHI-gated ASI response. Each dot is plotted at (E ± the band half-range) − X. The dashed curve is plotted at D − X. E is the band speech level in dB SPL, X is the internal-noise spectrum level, and D is the disturbance level in dB SPL. The client plots those numbers. It does not add or subtract a local table. `THIRD_OCTAVE_RETSPL` and `retsplForFrequency` are deleted in the same change. `QVR-75-AC19: no browser reference table` fails if any module under `packages/core-ui` or `apps/web` still contains or imports a RETSPL table. No new offset array is added in web or core-ui. QVR-107 must not delete this copy a second time. Deleting the copy without the server coordinates would leave the overlay with no placement source, so both land together. The charts stay on the dB HL audiogram.

**(c) Octave RETSPL in `asiConfig.ts`.** `SII_RETSPL_DB` (`asiConfig.ts:46-53@a9ce2af4`) and `hlToEquivalentThresholdSpl` (`:77-82@a9ce2af4`) are removed. At `a9ce2af4` their users are the octave table's `retsplDb` field (`:61@a9ce2af4`), the live strict builder (`asiEngine.ts:158@a9ce2af4`), the uncalled `buildBandInputsFromThresholdHl` (`siiEngine.ts:301@a9ce2af4`), and the engineering doc (`docs/arrow-speech-index-engineering.md:177`, plus the operator-docs copy). `SII_OCTAVE_BAND_TABLE` stays for speech level, importance, and internal noise (`siiEngine.ts:193@a9ce2af4`, `asiEngine.ts:305@a9ce2af4`). The `retsplDb` field comes off `SiiBandTable` (`asiBandConfig.ts:16@a9ce2af4`) because neither band table keeps it. Tests that read `retsplDb` (`siiEngine.test.ts`, `asiArrowWeighting.test.ts`) are rewritten to the new input and do not keep a copy of the array.

**(d) Score and overlay tests.** Test titles start with `QVR-75-AC19:`. They pin the ASI and the Strict ANSI SII to known ANSI S3.5 reference answers, for example the Müsch `sii.m` reference implementation, including the flat hearing-loss case Mark checked in `5a3e078e`. A separate overlay test fails when the plotted dots do not line up with the patient's dB HL thresholds. This plan does not contain those answers or any S3.5 or RETSPL table value. The expected values come from the reference implementation at build time, after Mark confirms that using it is allowed (open question 15). Until that confirmation, the reference-answer tests are specified but not filled in.

**(e) Each condition chart gets its own data, and the colors say which is which (D18).** Every chart draws the actual audiogram air-conduction thresholds from the clinical audiogram in the red and blue ear colors. The unaided chart draws only that. Each aided chart adds a gray, muted simulation of the air-conduction thresholds with that condition's hearing-aid assistance, taken from the server's `conditionThresholdsHl` for that condition (or the aided clinical ears on actual-aided when the server sends none). The simulation is never drawn in the ear colors and never replaces the actual audiogram. The three charts are not passed one shared series. `toChartSeries` takes a condition option so it no longer ignores `hearingInstrumentCondition`. The aided/unaided test is `isAidedHearingInstrumentCondition`, which lives in `@quiver/types`.

**(f) The score map prefers unaided.** `extractAudiogramAtFrequencies` selects the unaided air-conduction threshold at each frequency. When both an unaided ear and an aided ear have a level there, the unaided level is the one kept, whichever ear comes first. An aided ear never overwrites it. `isAcScoringEar` is not redefined.

**(g) A missing aided gain band is withheld.** The overlay does not treat a missing gain entry as a present gain. That band gets no dots and is marked data-needed. It is not drawn at the unaided threshold. The strict builder's existing fail-closed path (`asiEngine.ts:148-151`) stays. The headline rule `isBandCoveredForAided` stays. This is overlay placement, not a new scoring formula.

**(h) Clamped dots are flagged, not restyled.** A coordinate whose `levelDbHl` is outside `AUDIOGRAM_DB_HL_DOMAIN` is still returned, and `offScale` is true. The existing clamp in `audiogram-speech-dots.tsx` may still pin the drawn Y. This card does not add a marker, a new glyph, or a domain change. QVR-192 uses `offScale` when it renders the pile-up. The known issue is recorded under out of scope.

**Tests that use invented fixture numbers.** These do not read a production RETSPL array, and they are not the reference-answer pins in (d).

- `QVR-75-AC19: every chart plots the actual audiogram (41) and the aided charts add a gray simulation (23, 62)`. Unaided air-conduction at **41** dB HL, simulated aided-to-target at **23**, and the aided clinical ear at **62**, same frequency. The unaided chart shows no simulated series. No red or blue series carries a simulated value. The test also fails if any of the three charts is passed one shared series.
- `QVR-75-AC19: colored series are the actual audiogram on every chart and gray series are the aided simulation`. The series builder returns the left and right actual audiogram in `#0000FF` and `#FF0000`, then the muted gray simulation.
- `QVR-75-AC19: unaided threshold wins over aided`. Unaided **41** and aided **62**, in either order. The map returns **41**.
- `QVR-75-AC19: missing aided gain draws no dots`. A missing aided gain band yields no dots for that band, not dots at the unaided level.
- `QVR-75-AC19: each card shows its own headline`.
- `QVR-75-AC19: popover matches the AC19 decision`. The popover says the red and blue marks are the actual audiogram, the gray marks on the aided charts are a simulation, and that SPL is labelled and left off the dB HL chart.
- `QVR-75-AC19: no browser reference table`.
- `QVR-75-AC19: off-scale coordinate is flagged`. A coordinate outside `AUDIOGRAM_DB_HL_DOMAIN` is returned with `offScale` true, and the chart test does not require a new marker.
- `QVR-75-AC19: ASI matches the reference implementation` and `QVR-75-AC19: strict SII matches the reference implementation`. Expected answers are filled from the reference implementation after open question 15, not from this plan.
- `QVR-75-AC19: speech dots line up with the hearing-level thresholds`.
- `QVR-75-AC19: clinical chart axis reads Intensity (dB HL)`.

The SPL guard tests are QVR-71's guard and carry no AC id: an SPL point stays off the clinical chart and out of the Bullseye and ASI maps.

## Coverage

90% statements, branches, functions, and lines, `perFile: true`. Thresholds never move down (R9.3, R10.3).

- `apps/api/vitest.config.ts`: AC19 edits `asiMeasureExtract.ts`, `asiEngine.ts`, `siiEngine.ts`, `asiConfig.ts`, `asiBandConfig.ts`, and `asiThirdOctaveConfig.ts`. Each of those files is on the coverage include list.
- `packages/core-ui/vitest.config.ts`: `audg-data.ts` is already listed. `asi-count-the-dots.ts` and `asi-audiogram-panel.tsx` are added. No speech-audibility SPL chart is added.

## Docs

Update, then run `pnpm updocs`. Each page is on the operator-docs manifest. Do not quote reference-table values. Do not link to this plan, `AGENTS.md`, or Linear.

- `docs/arrow-speech-index-clinical.md` — the speech charts stay on the dB HL audiogram. On every condition chart the red and blue marks are the actual audiogram, the aided charts add a gray simulation, and a missing aided gain band is withheld. The index reads hearing level only: an SPL threshold is labelled dB SPL and excluded from the score and the dB HL chart, and an unrecognized level unit is excluded the same way. The index uses the hearing level directly and does not apply an earphone RETSPL correction.
- `docs/arrow-speech-index-engineering.md` — replace the count-the-dots RETSPL sentence, including `:177` (`SII_RETSPL_DB` as the HL-to-SPL conversion). Hearing loss enters as X' = X + T_HL. The overlay is placed from server dB HL coordinates, (E ± the band half-range) − X for each dot and D − X for the dashed curve. The browser offset copy is removed. `offScale` records dots outside the audiogram domain for a later chart change. Name QVR-192 as the owner of that rendering, without a new marker design here. State the R-4 caveat: speech level, internal noise, and importance in `asiThirdOctaveConfig.ts` still need an expert check against the licensed S3.5 document, and that check is QVR-107. This page does not list those array values.

## Deploy order

No migration. No backfill run. This plan does not add a feature flag. Open question 16 asks whether the score change ships on its own, behind a flag, or with QVR-107. Do not invent that flag here.

1. **Web image.** Plots server coordinates when they are present and does not recompute them with a local table. Against an API that has no coordinates, the overlay is omitted rather than shifted by a new client copy.
2. **API image**, only after step 1 is serving. RETSPL removed from the score and the overlay, per-condition thresholds, withheld missing-gain bands, and the dB HL coordinates with `offScale`. This image changes production ASI and Strict ANSI SII scores. Scores go up. Ship it only in the way Mark answers open question 16.

## Attack surface

- No new route, guard, or PHI surface. The fields ride the existing PHI-gated ASI response (`routes/arrowSpeechIndex.ts:13`). `canAccessPhi === false` still omits `measures[].data` (`cdrPatientController.ts:363`).
- No level, frequency, patient id, or vendor token in logs or audit `details`.
- No RETSPL table is sent to a browser. Plot coordinates are per-band levels on the existing ASI response, plus a boolean `offScale`.
- Agents never transcribe the standard. The speech-index arrays stay as they are in `asiThirdOctaveConfig.ts` and `asiConfig.ts`, and this card does not transcribe them.

## Residuals

- **R-2.** The ASI compute route writes no audit event (QVR-92). Unchanged here.
- **R-3.** AC19 deletes the RETSPL columns and the browser copy (`asiThirdOctaveConfig.ts:36@a9ce2af4`, `asiConfig.ts:46-53@a9ce2af4`, `asi-count-the-dots.ts:6-25@a9ce2af4`). Git history keeps them. This card does not transcribe them. Licensing of what remains of the speech-index tables stays with QVR-107 (BH75P-6).
- **R-4. Unchecked speech, noise, and importance. Out of scope here. QVR-107.** The speech-level, internal-noise, and importance values in `asiThirdOctaveConfig.ts` still need an expert check against the licensed S3.5 document. AC19 does not change those columns and does not quote them. The same kind of column on the octave table (`asiConfig.ts`, speech level, internal noise, and importance) stays in the score and is the same unchecked input. That check is QVR-107.

## Open questions and blockers

15. **Reference implementation for the AC19 score pins. Mark gate.** May the AC19 tests pin ASI and Strict ANSI SII outputs to a known ANSI S3.5 reference implementation, for example the Müsch `sii.m` implementation, including the flat hearing-loss case in `5a3e078e`? The expected values are taken from that implementation at build time. They are not written in this plan. The tests stay unspecified until Mark confirms this use is allowed.
16. **How the score change ships. Mark gate. Answered in Linear comment `54b3914c`.** D17 changes production ASI and Strict ANSI SII scores for every scored patient. Scores go up. Does the RETSPL removal ship on its own, behind a flag, or together with QVR-107?
17. **Can the AC19 fix start before the conversion question is answered? Answered by Mark (`f3cd4d9e`): yes.** The engine change reads no conversion table, and the conversion work is no longer on this card.

## Out of scope → QVR-192

Moved here by Mark's ruling, or recorded as a known issue for that card:

- The dB SPL speech-audibility chart (R2's D10), `SpeechAudibilitySplChart`, and a louder-up SPL domain.
- The speech-chart SPL redraw and any dB SPL axis on those charts.
- Deleting `AudiogramSpeechDotsLayer`. It stays on this card.
- AC18, the off-scale marker. The known issue: speech dots whose computed level is outside `AUDIOGRAM_DB_HL_DOMAIN` are clamped flat onto the top edge (`audiogram-speech-dots.tsx:40` and `:62`). QVR-192 owns the rendering. The only data this card adds is `offScale` on the server coordinates.
- The old AC19 visual redesign (aided cards redrawn as a new layout). The data fix stays on this card. The layout does not change.
- The single shared audiogram chart component that takes every layer (thresholds, aided and unaided, speech dots, markers). That component is QVR-192.

Also out of scope for this card, without moving to QVR-192: re-keying speech level, internal noise, or importance (QVR-107, residual R-4), transcribing those columns or any RETSPL table, the ASI audit gap (QVR-92), changing `isAcScoringEar`, and replacing the SII formula with anything other than X' = X + T_HL.

## Left to a human

Merging this plan, merging the implementation, merging to master, and tagging are Mark's. The person who tags copies the deploy order into the tag message.
