# QVR-75 research brief: audiogram SPL-to-HL conversion

Research only. This page records what the code does today and what a conversion step would have to extend. It does not choose the table, the field names, or the release.

Measured on `master` at `24cfeb48`. The interim SPL labelling is the open pull request 42 (`cursor/qvr-71-audiogram-parser-66c-9c73` at `82ae5585`), not a commit on `master`. The QVR-71 plan is `.cursor/plans/qvr_71_audiogram_parser_66c.plan.md` on `feature/qvr-71-audiogram-parser-66c` at `23e5a853` (plan pull request 27). That plan file is not on `master`. Linear was not connected for this run, so card comments and linked issues were not read. The approach below is the card text supplied with the work order.

This page is not in the operator-docs manifest. `apps/api/src/operatorDocs/manifest.ts` lines 4–8 and 16–17 copy only listed root-level `docs/*.md` files. `docs/research/` is outside that list.

No ANSI S3.6 or ISO 389-7 reference numbers are written here. Licensing is unconfirmed.

## 1. What exists today

### Parse, store, and draw on master

An audiogram becomes one JSON document on `cdr_patient_measure.data`. Both the Suno harvest and the NOAH ES stored-action path call `buildMeasureCaptureFromClinicalAction` (`apps/api/src/cdr/adapters/suno/sunoPatientMeasureProjections.ts:65–159`, `apps/api/src/cdr/adapters/noahEs/noahEsActionProject.ts:23–38`). For type `AUDG`, the public XML is `projectAudgFromHimsa`. A Suno action may then merge a private blob through `enrichAudgFromPrivateBlob` (`sunoPatientMeasureProjections.ts:93–114`). NOAH ES does not decode a Suno private blob (`noahEsActionProject.ts:23–25`).

`levelDb` is the raw stimulus number. The HIMSA mapper reads `StimulusLevel`, then `Level`, and stores that number with no unit (`apps/api/src/cdr/adapters/suno/sunoNoahHimsaProjections.ts:180–198`). The private-blob mapper reads `StimulusDBLevel`, then `StimulusLevel`, then `Level` (`apps/api/src/cdr/adapters/suno/sunoNoahPrivateAudiogramProjections.ts:66–77`). The tone-point schema is frequency, level, status, masked, and optional masking level (`packages/types/src/audiogram/audgDataV1.ts:11–17`). There is no `levelUnit` on `master`.

Stimulus class and transducer come from one classifier, `classifyStimulusSignalOutput`, in `apps/api/src/cdr/adapters/suno/stimulusSignalOutput.ts:54–81`. Whole tokens map as follows (`stimulusSignalOutput.ts:14–20`):

| Token base | `stimulusOutput` | `transducer` |
| --- | --- | --- |
| `AirConductor` | `AC` | `headphone` |
| `InsertPhone` | `AC` | `insert` |
| `BoneConductor` | `BC` | `bone` |
| `FreeField` | `SF` | `sound_field` |

A side suffix (`Left`, `Right`, `Binaural`) sets `earSide` (`stimulusSignalOutput.ts:22–26`). Short tokens `AC`, `BC`, and `SF` set the stimulus and no transducer (`stimulusSignalOutput.ts:73–76`). A missing or blank token leaves the stimulus unset (`stimulusSignalOutput.ts:58–60`). Anything else is `OTHER`. The HIMSA path reads that token from `AudMeasurementConditions.StimulusSignalOutput` (`sunoNoahHimsaProjections.ts:164–167` and `209–223`). The private path reads `Parameters.StimulusOutput` and `Parameters.StimulusSide` (`sunoNoahPrivateAudiogramProjections.ts:54–59`).

Frequency is `StimulusFrequency`, then `Frequency` (`sunoNoahHimsaProjections.ts:186`, private mapper line 66). The chart keeps a point only when the frequency is finite and greater than zero (`packages/core-ui/src/components/audiogram/audg-data.ts:233–248`).

The chart treats every kept `levelDb` as hearing level. `toChartSeries` copies `levelDb` onto the series (`audg-data.ts:246–248`). The axis label is `Intensity (dB HL)` (`packages/core-ui/src/components/audiogram/audiogram-chart.tsx:239`). The tooltip says `dB HL` (`packages/core-ui/src/components/audiogram/audiogram-nearest-tooltip.tsx:20`). The screen-reader column is `Level (dB HL)` (`audiogram-chart.tsx:287`). `clampAudiogramDbHl` only clamps the count-the-dots overlay onto the plot range `[-10, 120]` (`audg-data.ts:91–95`). It is not an audiogram SPL-to-HL conversion.

`AudMeasurementConditions` is stored whole on the ear as `conditions` (`sunoNoahHimsaProjections.ts:253`, schema `audgDataV1.ts:24`). Named reads from that object are the stimulus token and the hearing-instrument condition (`sunoNoahHimsaProjections.ts:164–177`). `ToneNotes` contributes audiometer make, serial, and last calibration (`sunoNoahHimsaProjections.ts:370–382`). The private exam contributes `DeviceCalibrationDate` as that same calibration string (`sunoNoahPrivateAudiogramProjections.ts:96–102`). None of those reads is a reference-equivalent threshold or a second, already-converted level.

### What scoring excludes on master

Bullseye and the Arrow Speech Index take a threshold only from an ear that passes `isAcScoringEar`: stimulus exactly `AC`, ear `left` or `right` (`audgDataV1.ts:71–79`). Bone, sound field, binaural, `OTHER`, and a missing stimulus do not score. Bullseye copies `levelDb` at its frequency list (`apps/api/src/services/bullseye/bullseyeMeasureExtract.ts:62–77`). The Arrow Speech Index does the same for both band sets (`apps/api/src/services/arrowSpeechIndex/asiMeasureExtract.ts:37–62`). There is no SPL check. An air-conduction point whose raw number is SPL is scored as if it were dB HL.

The Bullseye ring itself is real-ear insertion gain, not the audiogram. The clinical units table says dB HL is not used directly in the score (`docs/bullseye-clinical.md:49–55`). The engine still returns the audiogram map beside the gain maps (`apps/api/src/services/bullseye/bullseyeEngine.ts:142–154`). A wrong audiogram scale changes that displayed map. It does not change the ring math.

The Arrow Speech Index does use the audiogram as hearing level. Unaided, aided-to-target, and actual-aided all start from `AUDG dB HL → SPL` (`docs/arrow-speech-index-engineering.md:195–203`). The engine calls `hlToEquivalentThresholdSpl` (`apps/api/src/services/arrowSpeechIndex/asiEngine.ts:158`). A raw SPL number treated as HL shifts the score.

Sound-field points can be drawn. `resolvePointSymbol` returns the sound-field symbol when `stimulusOutput` is `SF` (`audg-data.ts:184`). They stay out of both score maps because they are not `AC`.

### Interim labelling on pull request 42, not on master

Pull request 42 adds an optional `levelUnit` of `hl`, `spl`, or `unknown` beside `levelDb` (`packages/types/src/audiogram/audgDataV1.ts:11–17` on that branch). `levelDb` stays the raw stimulus level. `hearingLevelDb` returns that raw number for a missing unit and for `hl`, and returns null for `spl` and `unknown` (`audgDataV1.ts:88–104` on that branch). The comment says a later conversion extends this function and that callers keep using it.

`readStimulusDbWeighting` lives in the existing classifier module (`apps/api/src/cdr/adapters/suno/stimulusSignalOutput.ts:109–128` on that branch). An absent element is `hl`. A whole token `HL` or `SPL`, any case, stores that unit. An empty element, whitespace, a non-string, or any other token is `unknown`. The HIMSA projection reads the element from `AudMeasurementConditions` and stamps every tone point on that ear (`sunoNoahHimsaProjections.ts:251–252` on that branch). The private projection reads it from `Parameters` (`sunoNoahPrivateAudiogramProjections.ts:60–81` on that branch). Speech points still have no unit (`audgDataV1.ts:32–36` on that branch).

`toChartSeries` drops a point whose `hearingLevelDb` is null (`packages/core-ui/src/components/audiogram/audg-data.ts:297–307` on that branch). The axis stays dB HL. `withheldLevelNote` counts withheld SPL points and unrecognised units (`audg-data.ts:192–199` on that branch). A second screen-reader table can list the raw SPL levels (`withheldSplRows`, `audg-data.ts:208–222` on that branch). The ASI info popover says SPL is labelled and left off the dB HL chart, and that an unrecognised unit is left off and out of the score (`packages/core-ui/src/components/arrowSpeechIndex/asi-audiogram-panel.tsx:157–160` on that branch).

Both extractors call `hearingLevelDb` only after `isAcScoringEar` (`bullseyeMeasureExtract.ts:55–71` and `asiMeasureExtract.ts:37–60` on that branch). An SPL or unknown air-conduction point contributes no threshold. Sound field, bone, binaural, `OTHER`, and a missing stimulus still do not score, including when the unit is `hl`. The clinical page on that branch says SPL is not converted (`docs/noah-clinical-measures.md:111–113` on that branch).

The private-blob merge still does not copy a private point onto a HIMSA point at the same frequency, except to fill a missing masking level (`sunoNoahPrivateAudiogramProjections.ts:142–148` on that branch). A private `levelUnit` does not replace the public point's unit.

`master` has none of this. On `master`, an SPL-labelled point is not excluded from the chart or from scoring, because the label does not exist.

## 2. Endpoints, database tables/columns, and permissions

No new route is required for a conversion that runs inside the existing projection and `hearingLevelDb`. The audiogram already travels on these responses:

| Surface | Route | Guard | Client |
| --- | --- | --- | --- |
| Patient chart, including `measures[].data` when PHI is allowed | `GET /api/cdr/patients/:slug` (`apps/api/src/app.ts:392`, `apps/api/src/routes/cdr.ts:66`) | `cdr.clinical-review.read` or `bullseye.viewer`, plus `requirePhiAccess` (`cdr.ts:31–33`) | `packages/api-client/src/cdr.ts:287` |
| Bullseye compute | `POST /api/bullseye/compute` (`app.ts:393`, `apps/api/src/routes/bullseye.ts:21`) | `bullseye.viewer` plus `requirePhiAccess` | `packages/api-client/src/bullseye.ts:26–30` |
| Arrow Speech Index compute | `POST /api/arrow-speech-index/compute` (`app.ts:394`, `apps/api/src/routes/arrowSpeechIndex.ts:13`) | `bullseye.viewer` plus `requirePhiAccess` | `packages/api-client/src/arrowSpeechIndex.ts:25–30` |
| Simulator routes | `POST /api/bullseye/simulate`, `POST /api/arrow-speech-index/simulate` | `bullseye.simulator`. These take client-supplied measurements and do not read a patient row (`bullseye.ts:23–24`, `arrowSpeechIndex.ts:14–15`) | same client files |

When `canAccessPhi` is false, the patient response omits `measures[].data` (`apps/api/src/controllers/cdrPatientController.ts:347–363`).

The row is `cdr_patient_measure`. The projection is the `data` JSON column (`apps/api/src/entities/CdrPatientMeasure.ts:74–78`). `data_schema_version` is written as `1` (`sunoPatientMeasureProjections.ts:146`). `noah_source`, `ehr_id`, and `ehr_session_id` identify the channel and the NOAH action (`CdrPatientMeasure.ts:54–66`). A conversion that adds optional keys inside `data` does not need a new column. A conversion that overwrites `levelDb` would destroy the raw stimulus number. Pull request 42 does not add a converted column and does not overwrite `levelDb`.

### Backfill already in the tree

QVR-69's writer is on `master`. `runClinicalMeasuresBackfill` re-fetches live Suno NOAH actions and re-projects them (`apps/api/src/services/cdr/CdrHarvestService.ts:1136–1163`). The comparison is stored `data` against that new projection (`apps/api/src/services/cdr/noahClinicalHarvest.ts:212–220`). Unchanged audiogram bytes are skipped (`apps/api/src/services/cdr/noahClinicalUpsert.ts:277–283`). The dry-run count name is `audg_projection_would_change`. The write count name is `audg_projection_changed` (`apps/api/src/services/cdr/clinicalMeasuresBackfillGate.ts:79–82`). The summary also carries `audg_stimulus_undetermined` (`apps/api/src/services/cdr/audgBackfillAccounting.ts:99–128`, written at `CdrHarvestService.ts:1167–1180`). Prod refuses to start without the commit SHA and the operator. A writing prod run also needs Mark's go link, unless the operator UI has confirmed (`clinicalMeasuresBackfillGate.ts:93–105`). The HTTP start is `POST /api/orgs/:slug/ehr-connection/sync-clinical-measures`, `requireOperator` (`apps/api/src/routes/orgs.ts:58`). The one-off task is `node dist/jobs/clinical-measures-backfill/run.js` (`apps/api/src/jobs/clinical-measures-backfill/run.ts:1–10`). There is no prior-values table in this writer.

Pull request 42 does not add a second writer. It adds integer counts `audg_level_unit_spl` and `audg_level_unit_unknown` on ear tone points only (`audgBackfillAccounting.ts:1–20` and `138–147` on that branch). The pull request body says that labelling backfill has not been run. This tree cannot show whether the QVR-69 prod write has been run.

A conversion that changes projection bytes will be rewritten by this same writer the next time it runs. A conversion that only changes `hearingLevelDb` at read time changes scores and the chart on deploy, and leaves stored `levelDb` as the raw number. Stored rows that have never been rewritten have no `levelUnit`. On the pull request 42 rule, a missing unit is treated as hearing level, so those rows would not enter the SPL branch until a projection writes `levelUnit`.

Point-level siblings of `StimulusLevel` are not stored. The mapper copies only the fields listed above (`sunoNoahHimsaProjections.ts:186–198`). A device conversion element that is a child of `TonePoints` is dropped at harvest. One that is a child of `AudMeasurementConditions` remains inside `conditions`, unread. The private path does not keep a conditions bag (`sunoNoahPrivateAudiogramProjections.ts:83–90`). Seeing a dropped point-level element again requires the live payload, which this backfill re-fetches, plus a new read in the mapper.

## 3. Related tests and gaps

### What the tests cover today

On `master`, stimulus and transducer tests are inline synthetic XML in `apps/api/src/cdr/adapters/suno/__tests__/stimulusSignalOutput.test.ts` and `audgStimulusCharacterization.test.ts`. `isAcScoringEar` is denied for sound field, bone, binaural, `OTHER`, blank, and missing stimulus (`packages/types/src/audiogram/__tests__/audgDataV1.test.ts:4–16`). The chart test covers sound-field and binaural symbols (`packages/core-ui/src/components/audiogram/__tests__/audg-data.test.ts`). None of these assert a weighting element. A search of `master` for `levelUnit`, `StimulusdBWeighting`, and `hearingLevelDb` in TypeScript and Markdown finds no matches.

The HIMSA stand-ins are 31 synthetic XML files under `apps/api/src/cdr/adapters/suno/__tests__/himsa13/records/`. The only element names in those XML files are `HIMSAAudiometricStandard`, `ToneThresholdAudiogram`, `EarSide`, `AudMeasurementConditions`, `StimulusSignalOutput`, `TonePoints`, `StimulusFrequency`, `StimulusLevel`, and `TonePointStatus`. There is no `StimulusdBWeighting`, no calibration element, and no second level. The manifest comment says the files are not the licensed pack (`manifest.ts:3–8`). `privateBlobFile` is null on every row (`manifest.ts:21–22` and `56`).

### Format 100 stand-in

`formatForNumber` assigns format `100` to record number 12, which is `HIMSA12` (`manifest.ts:31–36` and `66`). The file itself is `<HIMSAAudiometricStandard Version="500">` with `BoneConductorRight` and one 1000 Hz point (`records/HIMSA12.xml:1–13`). The published tally `{ 100: 1, 200: 7, 500: 11, 502: 10 }` is a count of those assigned numbers (`manifest.ts:66`), not a count of `Version` attributes. Every stand-in XML root, including `HIMSA12.xml` and `HIMSA12.bin`, says `Version="500"`.

Pull request 42's test `HIMSA12 format 100 stores hl, has no SPL point, and stays out of both audiogram maps` (`himsa13Records.test.ts:163–185` on that branch) asserts three things the stand-in can support: the id whose manifest format is 100 is `HIMSA12`, the XML does not contain `StimulusdBWeighting`, and the projected unit is therefore `hl`. The point stays off both audiogram maps because the stimulus is bone, not because it is SPL (`isAcScoringEar` is false). The test cannot show that the licensed Format 100 Test Audiogram is SPL. It also cannot show a device reference table. The plan's format-100 test was written to assert the weighting token on that row (`qvr_71_audiogram_parser_66c.plan.md:143–149` on the plan branch). The stand-in has no such token.

Pull request 42 covers the labelling rules with inline XML: missing element is `hl`, explicit `HL` and `SPL`, empty and unknown tokens fail closed, a private-blob SPL trace stays out of both score maps and out of `toChartSeries`, and structured `levelUnit` wins over a contradictory conditions bag. Those tests do not convert.

### What is missing for the conversion order

Nothing in the tree asserts this order:

1. A device-supplied conversion or reference value, when the record actually carries one, is the value used.
2. Otherwise a non-sound-field point uses ANSI S3.6.
3. A sound-field point uses ISO 389-7.
4. A transducer or frequency that the chosen table does not contain stays `spl`, stays labelled, and stays out of Bullseye and both Arrow Speech Index maps. No other transducer is substituted. No frequency is interpolated.
5. The chart and the help text name which of those four outcomes applied.

A fixture for (1) cannot be the current stand-in pack. It has to be inline synthetic XML that names the element the parser is taught to read. Until that element is identified, a test can only pin the absence of a reader. A fixture for (2) and (3) can use a stub table with invented offsets in the test file. It must not embed the licensed numbers. The existing SII constants are the wrong stub: see section 4.

`hearingLevelDb` is the single function pull request 42 tells a later card to extend. There is no second resolver on that branch, and there is no resolver on `master`.

## 4. Risks, security, and PHI

### Clinical correctness

Treating SPL as HL, or applying the wrong reference, moves the audiogram on the dB HL axis and moves the Arrow Speech Index, because that index adds a reference offset to the threshold (`asiEngine.ts:158`, `docs/arrow-speech-index-engineering.md:199–203`). The Bullseye ring math does not use the audiogram (`docs/bullseye-clinical.md:53`). The Bullseye viewer still shows the audiogram map (`bullseyeEngine.ts:146–147`).

The SII tables already in the repo are a different conversion, in the other direction. `SII_RETSPL_DB` is documented as the offset from audiometric dB HL to equivalent SPL for the speech-index octave shortcut (`apps/api/src/services/arrowSpeechIndex/asiConfig.ts:42–46` and `77–81`). `SII_THIRD_OCTAVE_RETSPL` is documented as an HL-to-SPL offset "ISO 389 / Table 3", with an SME check against the licensed ANSI S3.5 file (`apps/api/src/services/arrowSpeechIndex/asiThirdOctaveConfig.ts:1–4` and `35`). The code does not identify either table as ANSI S3.6 or as ISO 389-7, and it does not key either table by transducer. Reusing those constants for this card would apply a speech-index offset, not a transducer-specific audiometric reference, and it would not fail closed on a missing frequency. This brief does not copy their numbers.

`isAcScoringEar` does not look at the unit. A successful conversion of an air-conduction SPL point would let that point into both score maps. A successful conversion of a sound-field point would put it on the dB HL chart and would still leave it out of the score maps. That split is what the current predicate does. Changing it is a product decision, not something this code has already made.

The private merge can hide a private weighting when the public ear already has that frequency (section 1). If a device reference lives only on the private trace, the merged public point can keep the public unit.

### Where values would live, and how to trace the source

Today the only stored level is raw `levelDb` inside `data`. Pull request 42 adds `levelUnit` in that same JSON and does not store a converted hearing level. `hearingLevelDb` is pure: no request, no log, no table version (`audgDataV1.ts:88–104` on that branch). Nothing in the response says "device", "S3.6", or "ISO 389-7", because no conversion runs.

Bullseye compute writes one audit event, `FITTING_DATA_VIEWED`, with `details: { surface: 'fitting-viewer' }` (`apps/api/src/controllers/bullseyeController.ts:168–177`). The details do not include levels or a unit. Arrow Speech Index compute checks `canAccessPhi` and then returns the score with no `recordAuditEvent` and no `req.audit.log` (`apps/api/src/controllers/arrowSpeechIndexController.ts:74–136`). Patient read audits `cdr_patient` and, when PHI is allowed, returns the whole measure document, levels included (`cdrPatientController.ts:347–363`). A conversion source string in that document is visible to a PHI-cleared caller. A level, a patient id, or a vendor token does not belong in audit `details` or in a harvest log. The weighting reader on pull request 42 already follows that limit: the unrecognized-token log carries the field name and a sanitized token, capped at 64 characters, and it does not log a blank (`stimulusSignalOutput.ts:28–35` and `113–127` on that branch).

`platform_setting.value_json` is plaintext and operator-editable (`apps/api/src/entities/PlatformSetting.ts:3–13`, `docs/secrets-and-encryption.md:13–19`). A reference table stored there can change without a reviewed diff. The SII coefficients live as source constants next to an SME-verify comment. That is the existing pattern for a reviewed clinical table. It is not a pattern for an unlicensed table, and it is not a pattern for this card's transducer-specific standard.

### PHI in fixtures and errors

The stand-ins and the inline parser tests use synthetic levels and synthetic ids. The manifest says they are not the licensed pack (`manifest.ts:3–8`). The QVR-69 plan forbids patient names, raw XML, and `pt:PublicData` in snapshots (`.cursor/plans/qvr_69_audiogram_parser_66a.plan.md:35`). The fidelity note describes HIMSA shape and names extra condition fields such as `MaskingPresentationType` (`docs/dev/noah-suno-data-fidelity.md:307`). It does not name a weighting element or a reference-equivalent element. This brief does not repeat sample session identifiers from that note.

A wrong conversion is a clinical-display and ASI-score defect. It is not, by itself, a new authorization path. The patient payload, Bullseye compute, and Arrow Speech Index compute are already PHI-gated.

## 5. Recommended scope

These are recommendations for the product owner. They are not a decision.

### Must

- Land on top of the `levelUnit` read from pull request 42, or include that read. On `master` there is no unit to convert from. A missing `StimulusdBWeighting` is the format-500 hearing-level default only after that read exists (`stimulusSignalOutput.ts:109–117` on that branch). Do not treat a missing unit on an old stored row as SPL, and do not convert it.
- Keep `levelDb` as the raw stimulus number. Extend `hearingLevelDb` so chart and both extractors stay on that one function. Do not add a second resolver.
- Apply the card's order inside that function: a device-supplied conversion that the parser has actually read, then ANSI S3.6 for a point that is not sound field, then ISO 389-7 for a sound-field point. A point the chosen rule cannot convert stays `spl`, stays off the dB HL series, and stays out of both score maps. No substitute transducer. No interpolated frequency. No silent default.
- Do not change `isAcScoringEar`. Bone, sound field, binaural, `OTHER`, and a missing stimulus stay out of Bullseye and the Arrow Speech Index even when a sound-field point is converted for the chart.
- Key the reviewed table by transducer and frequency. The transducer enum is already `headphone`, `insert`, `bone`, and `sound_field` (`audgDataV1.ts:9`). A key the table does not contain fails closed.
- Cover that order with tests that fail if a branch is removed. Use inline synthetic XML and a stub table of invented offsets. Do not commit licensed ANSI S3.6 or ISO 389-7 numbers, and do not call `SII_RETSPL_DB` or `SII_THIRD_OCTAVE_RETSPL`.
- Say, in the clinical docs and in the existing ASI help popover, which source was used (device value, S3.6, ISO 389-7) and when the point stays SPL. Run `pnpm updocs` when those operator pages change. The popover today only describes withholding (`asi-audiogram-panel.tsx:157–160` on pull request 42).
- If stored projection bytes change, rewrite them with the existing clinical-measures backfill, same dry-run flag, same prod gates, counts only, no second writer, and no prior-values table. Add integer counts for converted points and points left SPL. Do not put levels or patient identifiers in the summary.
- Ship the web image that understands the new outcome before the API image that writes it, for the same reason pull request 42 ships the chart before the writer: an old chart ignores `levelUnit` and draws the raw number on the dB HL axis (`docs/noah-clinical-measures.md:119` on that branch).

### Could

- Store an optional provenance field on the tone point: source id and table version, not the converted number in place of `levelDb`. The chart and the help text can then name the source without a second lookup. A later table revision does not silently rewrite history.
- Keep the licensed numbers, once a licence is confirmed, in a versioned module or data file reviewed in the same pull request, with a test that the loader rejects an unknown transducer or frequency. That matches how the SII coefficients are reviewed, without putting them in `platform_setting`.
- Teach the private merge to keep a device unit when the public point has no device value. Today the merge drops it (section 1).

### Out

- Committing ANSI S3.6 or ISO 389-7 numbers before a licence is confirmed.
- Reusing the SII HL-to-SPL constants.
- Storing the reference table in `platform_setting`.
- A new SQL column, a second backfill writer, or a prior-values table.
- A native format 100 or 200 parser. QVR-69 left that out (`.cursor/plans/qvr_69_audiogram_parser_66a.plan.md:53` and `380`).
- Speech-point units, uncomfortable-level scoring, PTA recomputation, the Bullseye ring formula, and the Arrow Speech Index formula. Speech points have no unit field. Uncomfortable level is mapped like a tone ear but is not on the score maps (`audgBackfillAccounting.ts:138` on pull request 42).
- Guessing a scale, a transducer, or a frequency that the table does not list.

## 6. Open questions

The code does not answer these.

1. Whether Arrow holds licences for ANSI S3.6 and ISO 389-7. Nothing in the repo records that.
2. Whether the licensed Format 100 Test Audiogram is SPL, and whether it carries a device reference or an already-converted hearing level. `HIMSA12` is a format-500-shaped bone-conduction stand-in with no weighting element (section 3).
3. Which HIMSA or private-blob element, if any, is the device-supplied conversion or RETSPL. The parsers never read one. The stand-in pack does not contain one. The fidelity note does not name one. Until that element is named, the first branch of the conversion order has nowhere to read.
4. Whether a tone-point sibling that older harvests dropped is still available from the live vendor payload. Stored JSON cannot answer that. The backfill re-fetches; this brief did not call the vendor.
5. Which transducer columns the licensed tables contain (supra-aural, insert, bone, sound field), and whether bone uses a different reference family than air conduction. The code has the four transducer values and no table.
6. What to do when `stimulusOutput` is `SF` and `transducer` is not `sound_field`, or the reverse. No rule compares them.
7. Whether speech-reception, speech-discrimination, and uncomfortable-level levels are in scope. The card text reviewed here is the pure-tone audiogram. The schema gives speech points a level and no unit.
8. Whether the QVR-69 production backfill has already been run, and whether pull request 42 will merge before this conversion. The gates are in code. The run state is not.
9. Linear comments, linked cards, and the QVR-33 note the QVR-71 plan mentions (`qvr_71_audiogram_parser_66c.plan.md:161–163` on the plan branch) were not read. Linear was not connected.
