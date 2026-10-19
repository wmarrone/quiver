# QVR-75 research brief: audiogram SPL-to-HL conversion

Research only. This page records what the code does today and what a conversion step would have to extend. It recommends where that step runs and what it stores. It does not choose JSON key names, and it does not authorize a release.

Measured on `master` at `24cfeb48`. The design-fit review re-checked these cites against `master` at `00f5d0f5` and reported that the only change since `24cfeb48` is the QVR-81 plan file, so the cites still hold. The interim SPL labelling is the open pull request 42 (`cursor/qvr-71-audiogram-parser-66c-9c73` at `82ae5585`), not a commit on `master`. The QVR-71 plan is `.cursor/plans/qvr_71_audiogram_parser_66c.plan.md` on `feature/qvr-71-audiogram-parser-66c` at `23e5a853` (plan pull request 27). That plan file is not on `master`. Linear was not connected for this run, so card comments and linked issues were not read. The starting approach was the card text supplied with the work order. This revision folds the design-fit send-back and the security review of this brief at `1c35d24`.

This page is not in the operator-docs manifest. `apps/api/src/operatorDocs/manifest.ts` lines 4–8 and 16–17 copy only listed root-level `docs/*.md` files. `docs/research/` is outside that list.

No reference-table values from ANSI/ASA S3.6 or ISO 389-7 are written here. The editions named below are ANSI/ASA S3.6-2025 and ISO 389-7:2019. Buying either standard is not a software-use grant. Nothing in the repo records such a grant.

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

The Bullseye ring itself is real-ear insertion gain, not the audiogram. The clinical units table says dB HL is not used directly in the score (`docs/bullseye-clinical.md:49–55`). The engine still returns the audiogram map beside the gain maps (`apps/api/src/services/bullseye/bullseyeEngine.ts:142–154`). A wrong audiogram scale changes that displayed map. It does not change the ring math. The Bullseye preview is the same reader: `loadBullseyeMeasureContext` calls `extractBullseyeMeasurements` (`apps/api/src/services/bullseye/bullseyeComputeLoad.ts:177`) and the preview handler returns that draft plus the chart (`apps/api/src/controllers/bullseyeController.ts:125–182`).

The Arrow Speech Index does use the audiogram as hearing level. Unaided, aided-to-target, and actual-aided all start from `AUDG dB HL → SPL` (`docs/arrow-speech-index-engineering.md:195–203`). The engine calls `hlToEquivalentThresholdSpl` (`apps/api/src/services/arrowSpeechIndex/asiEngine.ts:158`). A second function, `buildBandInputsFromThresholdHl`, calls the same offset (`apps/api/src/services/arrowSpeechIndex/siiEngine.ts:291–308`, the call at line 301). A search of this tree finds no caller of `buildBandInputsFromThresholdHl` outside that file. It is still a reader of a hearing-level threshold. A raw SPL number treated as HL shifts the score on either call.

Sound-field points can be drawn. `resolvePointSymbol` returns the sound-field symbol when `stimulusOutput` is `SF` (`audg-data.ts:184`). They stay out of both score maps because they are not `AC`.

### Interim labelling on pull request 42, not on master

Pull request 42 adds an optional `levelUnit` of `hl`, `spl`, or `unknown` beside `levelDb` (`packages/types/src/audiogram/audgDataV1.ts:11–17` on that branch). `levelDb` stays the raw stimulus level. `hearingLevelDb` returns that raw number for a missing unit and for `hl`, and returns null for `spl` and `unknown` (`audgDataV1.ts:88–104` on that branch). The comment says a later conversion extends this function and that callers keep using it. The chart calls that function (`packages/core-ui/src/components/audiogram/audg-data.ts` on pull request 42, lines 170 and 303).

`readStimulusDbWeighting` lives in the existing classifier module (`apps/api/src/cdr/adapters/suno/stimulusSignalOutput.ts:109–128` on that branch). An absent element is `hl`. A whole token `HL` or `SPL`, any case, stores that unit. An empty element, whitespace, a non-string, or any other token is `unknown`. The HIMSA projection reads the element from `AudMeasurementConditions` and stamps every tone point on that ear (`sunoNoahHimsaProjections.ts:251–252` on that branch). The private projection reads it from `Parameters` (`sunoNoahPrivateAudiogramProjections.ts:60–81` on that branch). Speech points still have no unit (`audgDataV1.ts:32–36` on that branch).

`toChartSeries` drops a point whose `hearingLevelDb` is null (`packages/core-ui/src/components/audiogram/audg-data.ts:297–307` on that branch). The axis stays dB HL. `withheldLevelNote` counts withheld SPL points and unrecognised units (`audg-data.ts:192–199` on that branch). A second screen-reader table can list the raw SPL levels (`withheldSplRows`, `audg-data.ts:208–222` on that branch). The ASI info popover says SPL is labelled and left off the dB HL chart, and that an unrecognised unit is left off and out of the score (`packages/core-ui/src/components/arrowSpeechIndex/asi-audiogram-panel.tsx:157–160` on that branch).

Both extractors call `hearingLevelDb` only after `isAcScoringEar` (`bullseyeMeasureExtract.ts:55–71` and `asiMeasureExtract.ts:37–60` on that branch). An SPL or unknown air-conduction point contributes no threshold. Sound field, bone, binaural, `OTHER`, and a missing stimulus still do not score, including when the unit is `hl`. The clinical page on that branch says SPL is not converted (`docs/noah-clinical-measures.md:111–113` on that branch). The Bullseye preview uses that same extractor (`bullseyeComputeLoad.ts:177`).

The private-blob merge still does not copy a private point onto a HIMSA point at the same frequency, except to fill a missing masking level (`sunoNoahPrivateAudiogramProjections.ts:142–148` on that branch). A private `levelUnit` does not replace the public point's unit.

`master` has none of this. On `master`, an SPL-labelled point is not excluded from the chart or from scoring, because the label does not exist.

## 2. Endpoints, database tables/columns, and permissions

No new route is required. The converted hearing level, once stored on the audiogram document, travels on the responses that already return that document. Readers are listed here so one stored result covers every one of them.

| Surface | Route | Guard | Client |
| --- | --- | --- | --- |
| Patient chart, including `measures[].data` when PHI is allowed | `GET /api/cdr/patients/:slug` (`apps/api/src/app.ts:392`, `apps/api/src/routes/cdr.ts:66`) | `cdr.clinical-review.read` or `bullseye.viewer`, plus `requirePhiAccess` (`cdr.ts:31–33`) | `packages/api-client/src/cdr.ts:287` |
| Bullseye compute | `POST /api/bullseye/compute` (`app.ts:393`, `apps/api/src/routes/bullseye.ts:21`) | `bullseye.viewer` plus `requirePhiAccess` | `packages/api-client/src/bullseye.ts:26–30` |
| Bullseye preview | `POST /api/bullseye/preview` (`app.ts:393`, `apps/api/src/routes/bullseye.ts:22`) | `bullseye.viewer` plus `requirePhiAccess`. The handler reads the patient and returns the preview, including the extracted audiogram map, plus the chart (`bullseyeController.ts:125–182`, load at `bullseyeComputeLoad.ts:177`) | `packages/api-client/src/bullseye.ts:32–36` |
| Arrow Speech Index compute | `POST /api/arrow-speech-index/compute` (`app.ts:394`, `apps/api/src/routes/arrowSpeechIndex.ts:13`) | `bullseye.viewer` plus `requirePhiAccess` | `packages/api-client/src/arrowSpeechIndex.ts:25–30` |
| Simulator routes | `POST /api/bullseye/simulate`, `POST /api/arrow-speech-index/simulate` | `bullseye.simulator`. These take client-supplied measurements and do not read a patient row (`bullseye.ts:23–24`, `arrowSpeechIndex.ts:14–15`) | same client files |

`asiEngine.ts:158` and `siiEngine.ts:301` are not routes. Both call `hlToEquivalentThresholdSpl` on a hearing-level threshold. They are readers of the same stored value as the Arrow Speech Index compute route.

When `canAccessPhi` is false, the patient response omits `measures[].data` (`apps/api/src/controllers/cdrPatientController.ts:347–363`).

The row is `cdr_patient_measure`. The projection is the `data` JSON column (`apps/api/src/entities/CdrPatientMeasure.ts:74–78`). `data_schema_version` is written as `1` (`sunoPatientMeasureProjections.ts:146`). `noah_source`, `ehr_id`, and `ehr_session_id` identify the channel and the NOAH action (`CdrPatientMeasure.ts:54–66`). A conversion that adds optional keys inside `data` does not need a new column. A conversion that overwrites `levelDb` would destroy the raw stimulus number. Pull request 42 does not add a converted column and does not overwrite `levelDb`.

### Backfill already in the tree

QVR-69's writer is on `master`. `runClinicalMeasuresBackfill` re-fetches live Suno NOAH actions and re-projects them (`apps/api/src/services/cdr/CdrHarvestService.ts:1136–1163`). The comparison is stored `data` against that new projection (`apps/api/src/services/cdr/noahClinicalHarvest.ts:212–220`). Unchanged audiogram bytes are skipped (`apps/api/src/services/cdr/noahClinicalUpsert.ts:277–283`). The dry-run count name is `audg_projection_would_change`. The write count name is `audg_projection_changed` (`apps/api/src/services/cdr/clinicalMeasuresBackfillGate.ts:79–82`). The summary also carries `audg_stimulus_undetermined` (`apps/api/src/services/cdr/audgBackfillAccounting.ts:99–128`, written at `CdrHarvestService.ts:1167–1180`). Prod refuses to start without the commit SHA and the operator. A writing prod run also needs Mark's go link, unless the operator UI has confirmed (`clinicalMeasuresBackfillGate.ts:93–105`, the UI substitute at line 103). The HTTP start is `POST /api/orgs/:slug/ehr-connection/sync-clinical-measures`, `requireOperator` (`apps/api/src/routes/orgs.ts:58`). The one-off task is `node dist/jobs/clinical-measures-backfill/run.js` (`apps/api/src/jobs/clinical-measures-backfill/run.ts:1–10`). There is no prior-values table in this writer.

Pull request 42 does not add a second writer. It adds integer counts `audg_level_unit_spl` and `audg_level_unit_unknown` on ear tone points only (`audgBackfillAccounting.ts:1–20` and `138–147` on that branch). The pull request body says that labelling backfill has not been run. This tree cannot show whether the QVR-69 prod write has been run.

A converted hearing level stored beside `levelDb` changes projection bytes, so this same writer is what rewrites it. A conversion that runs inside `hearingLevelDb` at read time would change the chart and the scores on deploy, without a backfill, and would put the reference table in the browser, because the chart calls that function (section 1). Stored rows that have never been rewritten have no `levelUnit`. On the pull request 42 rule, a missing unit is treated as hearing level, so those rows do not enter an SPL branch until a projection writes `levelUnit`. Rows written before that unit exists are never converted.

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

Nothing in the tree asserts the order below. Each row is an acceptance check. The failing change is the edit that must make that check fail.

| Id | Check | Fails when |
| --- | --- | --- |
| AC-1 | A device-supplied value wins. | ANSI/ASA S3.6-2025 is used when the device value exists. |
| AC-2 | A non-sound-field point uses ANSI/ASA S3.6-2025. | ISO 389-7:2019 is used for that point. |
| AC-3 | A sound-field point uses ISO 389-7:2019. | ANSI/ASA S3.6-2025 is used for that point. |
| AC-4 | A missing transducer or frequency stays `spl` and stays out of Bullseye and both Arrow Speech Index maps. | The code interpolates a frequency or substitutes another transducer. |
| AC-5 | Raw `levelDb` stays byte-identical after conversion. | Conversion overwrites `levelDb`. |
| AC-6 | The stored point carries the source, the standard edition, the table version, and the lookup key, beside the raw level. | Any of those four is dropped. |
| AC-7 | The chart and the help text name the source. | The displayed point does not say which outcome applied. |
| AC-8 | `packages/core-ui` and `apps/web` do not import the reference table. | Either package imports it. |
| AC-9 | The web image ships before the API image that writes the new outcome. | The API image ships first. |
| AC-10 | Backfill summaries count converted rows, rows left as SPL, and rows whose table version changed. | A count is not an integer, or the summary includes a level or a patient id. |
| AC-11 | A bone point stays `spl`. | A sound-pressure table converts it. |

A fixture for AC-1 cannot be the current stand-in pack. It has to be inline synthetic XML that names the element the parser is taught to read. Until that element is identified, a test can only pin the absence of a reader. AC-2 and AC-3 can use a stub table of invented offsets in the test file. That stub must not embed licensed numbers. The existing speech-index constants are the wrong stub: see section 4.

Golden tests against the published reference values are a later gate, not a permanent waiver. They arrive with the licensed table, an SME reviews them, and they stay blocked until the software-use grant in question 1 exists. A loader test rejects an unknown transducer, frequency, or edition.

`hearingLevelDb` is the function pull request 42's comment tells a later card to extend (`audgDataV1.ts:88–104` on that branch). There is no second resolver on that branch, and there is no resolver on `master`. Extending that function would run the conversion in `@quiver/types`, which the chart calls (section 1). Section 5 does not recommend that.

## 4. Risks, security, and PHI

### Clinical correctness

Treating SPL as HL, or applying the wrong reference, moves the audiogram on the dB HL axis and moves the Arrow Speech Index, because that index adds a reference offset to the threshold (`asiEngine.ts:158`, `siiEngine.ts:301`, `docs/arrow-speech-index-engineering.md:199–203`). The Bullseye ring math does not use the audiogram (`docs/bullseye-clinical.md:53`). The Bullseye viewer still shows the audiogram map (`bullseyeEngine.ts:146–147`). The Bullseye preview returns the same map (`bullseyeComputeLoad.ts:72`, sent at `bullseyeController.ts:182`).

The speech-index constants already in the repo do not apply to this conversion. Going from SPL to HL subtracts the same offset that going from HL to SPL adds, so direction is not the reason. `SII_RETSPL_DB` is the speech-index octave shortcut from audiometric dB HL to equivalent SPL (`apps/api/src/services/arrowSpeechIndex/asiConfig.ts:42–46` and `77–81`). `SII_THIRD_OCTAVE_RETSPL` is documented as an HL-to-SPL offset from a different source, "ISO 389 / Table 3", with an SME check against the licensed ANSI S3.5 file (`apps/api/src/services/arrowSpeechIndex/asiThirdOctaveConfig.ts:1–4` and `35`). The header on that file says the ANSI S3.5 values were "Transcribed from the standard (Google/MATLAB reference implementations)". Neither table is keyed by transducer. Neither is ANSI/ASA S3.6 or ISO 389-7. Reusing them would apply a speech-index offset and would not fail closed on a missing frequency. The S3.5 constants are not a licence precedent for committing S3.6 or ISO 389-7 values: the ASA S3-79 working group publishes an SII program (`https://sii.to/programs.html`, linked from `https://asastandards.org/working-groups-home/working-groups-portal/s3wg79/`), and this review found no public equivalent for S3.6 or ISO 389-7. This brief does not copy the speech-index numbers, and it does not treat the existing S3.5 constants as a defect.

`isAcScoringEar` does not look at the unit. A successful conversion of an air-conduction SPL point would let that point into both score maps. A successful conversion of a sound-field point would put it on the dB HL chart and would still leave it out of the score maps. That split is what the current predicate does. Changing it is a product decision, not something this code has already made.

The private merge can hide a private weighting when the public ear already has that frequency (section 1). If a device reference lives only on the private trace, the merged public point can keep the public unit.

A bone-conduction reference is a force level, not a sound-pressure level. Earlier editions are commonly cited that way. Whether ANSI/ASA S3.6-2025 still states it that way was not verified from public sources (question 5). Until an SME confirms a sound-pressure column for bone, a bone point marked `spl` has no SPL table to convert with. Converting it with an air-conduction column would be the wrong reference family.

ANSI/ASA S3.6-2025 was published on 2025-08-14 and replaces S3.6-2018 (R2023) (`https://store.accuristech.com/standards/asa-s3-6-2025?product_id=3026191`, `https://blog.ansi.org/ansi/asa-ansi-s3-6-2025-audiometers/`). ISO 389-7:2019 is edition 3, confirmed in 2025 (`https://www.iso.org/standard/77365.html`). The ANSI blog says the S3.6 changes are not retroactive and that the version prevailing at manufacture and calibration should be stated. An audiometer calibrated to an older edition may need that edition's values. A table that is not keyed by edition cannot show which licensed edition produced a displayed hearing level.

### Licence

Buying ANSI/ASA S3.6-2025 or ISO 389-7:2019 does not by itself allow the values in software. Whether bare numbers are protected by copyright in the United States is a legal question this brief does not answer. The ISO licence is a contract the buyer accepts, so its terms bind either way.

ISO's End Customer Licence Agreement, updated 2026-05-29 (`https://www.iso.org/terms-conditions-licence-agreement.html`):

- Section 4 lets a buyer read the standard and apply it internally. It does not include reproduction, distribution, adaptation, incorporation, or digital integration.
- Section 6(b) requires an additional licence for integration, embedding, encoding, or structuring inside any digital or software environment. It names software applications, databases, data models, structured datasets, and automated decision-making tools. That applies wherever a real table would live: repo, object store, database, or config.
- Section 7(b) bars, without a separate licence, embedding, prompting, querying, or otherwise enabling an AI or machine-learning system to ingest, reproduce, or restate outputs derived from the ISO publication. It also opts out of the EU text-and-data-mining exception.
- Sections 1 and 10 make the licence edition-specific.

Under ISO's POCOSA, ISO members (ANSI in the United States) can license a third party to reproduce ISO content in software (`https://smlouvy.gov.cz/smlouva/soubor/40214072/ISO%20POCOSA%202017_EN.PDF`, section 7.2). Permission requests go to copyright@iso.org or to the national member (`https://www.iso.org/copyright.html`).

ASA's copyright policy says no portion of an ASA-copyrighted standard may be reused, redistributed, reproduced, or sold without permission from ASA. Store copies are a single-user licence, and copying and networking are prohibited. Permission is requested on ASA's form, and commercial reuse carries a fee (`https://acousticalsociety.org/wp-content/uploads/2019/10/2019-ASA-Catalog-10242019.pdf`, `https://asastandards.org/permission-request-for-reuse-of-asa-copyrighted-material/`, `https://acousticalsociety.org/wp-content/uploads/2018/01/Permission-to-Reprint-Material-from-an-ASA-Standard-1.pdf`). ASA permission covers a specific edition, and ASA generally does not grant use of a superseded edition. Whether ASA grants permission to embed table values in commercial software is unverified: the published policy is written for reprinting in publications. ASA's published terms do not mention AI. How ASA treats agent access is unverified. Only a written ASA answer settles either point.

Quiver is built and reviewed by agents that read the repo. ISO 389-7 values committed to the repo, pasted into a pull request, a Linear card, or an agent chat, or a purchased PDF handed to an agent to transcribe, would be an AI use the base ISO licence does not allow. Until a grant covers that use, agents use only a synthetic test table of invented offsets. A person keys real values from the purchased copy. The purchased PDFs stay out of the repo and out of agent chats.

### Where values would live, and how to trace the source

Today the only stored level is raw `levelDb` inside `data`. Pull request 42 adds `levelUnit` in that same JSON and does not store a converted hearing level. `hearingLevelDb` is pure: no request, no log, no table version (`audgDataV1.ts:88–104` on that branch). Nothing in the response says "device", "S3.6", or "ISO 389-7", because no conversion runs.

The only `recordAuditEvent` call in `bullseyeController.ts` is on preview, at lines 168–177: `FITTING_DATA_VIEWED`, with `details: { surface: 'fitting-viewer' }`. The details do not include levels or a unit. Bullseye compute does not call `recordAuditEvent`. Arrow Speech Index compute checks `canAccessPhi` and then returns the score with no `recordAuditEvent` and no `req.audit.log` (`apps/api/src/controllers/arrowSpeechIndexController.ts:74–136`). `apps/api/src/middleware/auditContext.ts:11–13` attaches the writer and does not itself log the read. The Arrow Speech Index gap is already on `master`. This card makes the score depend more on the audiogram. It does not create the gap. Closing it is a separate card: the same `recordAuditEvent` call as Bullseye preview, resource `cdr_patient`, details showing the surface only, no levels. Mark, as privacy officer, decides the priority. It is not a blocker for this brief.

Patient read audits `cdr_patient` and, when PHI is allowed, returns the whole measure document, levels included (`cdrPatientController.ts:347–363`). A conversion source string in that document is visible to a PHI-cleared caller. A level, a patient id, or a vendor token does not belong in audit `details` or in a harvest log. The weighting reader on pull request 42 already follows that limit: the unrecognized-token log carries the field name and a sanitized token, capped at 64 characters, and it does not log a blank (`stimulusSignalOutput.ts:28–35` and `113–127` on that branch).

`platform_setting.value_json` is plaintext and operator-editable (`apps/api/src/entities/PlatformSetting.ts:3–13`, `docs/secrets-and-encryption.md:13–19`). A reference table stored there can change without a reviewed diff. The speech-index coefficients live as source constants next to an SME-verify comment. That is the existing pattern for a reviewed clinical table that is already in the repo. It is not a pattern for an unlicensed table, and it is not by itself permission to commit ANSI/ASA S3.6-2025 or ISO 389-7:2019.

### PHI in fixtures and errors

The stand-ins and the inline parser tests use synthetic levels and synthetic ids. The manifest says they are not the licensed pack (`manifest.ts:3–8`). The QVR-69 plan forbids patient names, raw XML, and `pt:PublicData` in snapshots (`.cursor/plans/qvr_69_audiogram_parser_66a.plan.md:35`). The fidelity note describes HIMSA shape and names extra condition fields such as `MaskingPresentationType` (`docs/dev/noah-suno-data-fidelity.md:196`). It does not name a weighting element or a reference-equivalent element. This brief does not repeat sample session identifiers from that note.

A wrong conversion is a clinical-display and ASI-score defect. It is not, by itself, a new authorization path. The patient payload, Bullseye compute, Bullseye preview, and Arrow Speech Index compute are already PHI-gated.

## 5. Recommended scope

These are recommendations for the product owner. They are not a decision. They replace the earlier recommendation that conversion run inside `hearingLevelDb`.

### Must

- Land on top of the `levelUnit` read from pull request 42, or include that read. On `master` there is no unit to convert from. A missing `StimulusdBWeighting` is the format-500 hearing-level default only after that read exists (`stimulusSignalOutput.ts:109–117` on that branch). Do not treat a missing unit on an old stored row as SPL, and do not convert it. Rows written before that unit exists are never converted.
- Keep raw `levelDb` and `levelUnit` unchanged. Store the converted hearing level beside the raw value, never in its place. On that same stored point, store the source (device, ANSI/ASA S3.6-2025, or ISO 389-7:2019), the standard edition, the table version, and the lookup key (edition, transducer, frequency, and any further key the table requires). `hearingLevelDb` only reads that stored hearing level. It does not convert. This brief still does not choose the JSON key names.
- Convert on the API, at projection time, with one pure function. Recommended name: `convertStimulusLevel`. It takes a tone point, that point's ear context, and a table, and it returns a hearing level plus its source, or "left as SPL" with a reason. It does not read a request and it does not write a log. Controllers, extractors, and the chart do not compute. They read the stored result. The function does not live in `@quiver/types`, and it does not run in the chart or in the browser. The readers it must cover are the patient chart, Bullseye compute, Bullseye preview, both score extractors, `asiEngine.ts:158`, and `siiEngine.ts:301`.
- Apply this order inside that function. A device-supplied conversion that the parser has actually read wins (AC-1). Otherwise a point that is not sound field uses ANSI/ASA S3.6-2025 (AC-2). A sound-field point uses ISO 389-7:2019 (AC-3). A point the chosen rule cannot convert stays `spl`, stays off the dB HL series, and stays out of both score maps. No substitute transducer. No interpolated frequency. No silent default (AC-4). A bone point stays `spl` (AC-11), because the bone reference is a force level and question 5 has not confirmed a sound-pressure column for S3.6-2025.
- Do not change `isAcScoringEar`. Bone, sound field, binaural, `OTHER`, and a missing stimulus stay out of Bullseye and the Arrow Speech Index even when a sound-field point is converted for the chart.
- Key the table by edition, transducer, and frequency. The transducer enum is already `headphone`, `insert`, `bone`, and `sound_field` (`audgDataV1.ts:9` on `master`). A key the table does not contain fails closed. The loader test rejects an unknown key.
- Cover AC-1 through AC-11 with tests that fail in the way the table in section 3 names. Use inline synthetic XML and a stub table of invented offsets. Do not commit licensed ANSI/ASA S3.6-2025 or ISO 389-7:2019 numbers. Do not call `SII_RETSPL_DB` or `SII_THIRD_OCTAVE_RETSPL`. Golden tests against the published values are the later gate in section 3.
- Say, in the clinical docs and in the existing ASI help popover, which source was used (device value, ANSI/ASA S3.6-2025, ISO 389-7:2019) and when the point stays SPL (AC-7). The chart and the help text read the stored source. They do not carry a table. Run `pnpm updocs` when those operator pages change. The popover today only describes withholding (`asi-audiogram-panel.tsx:157–160` on pull request 42).
- Recompute a stored hearing level only through the existing clinical-measures backfill. A new table version is a rewrite through that same writer: same dry-run flag, same prod gates, no second writer, and no prior-values table. A deploy by itself does not change a stored hearing level. The summary adds integer counts only, for rows converted, rows left as SPL, and rows whose table version changed (AC-10). Do not put levels or patient identifiers in the summary.
- Ship the web image that understands the new stored outcome before the API image that writes it (AC-9). An old chart ignores `levelUnit` and draws the raw number on the dB HL axis (`docs/noah-clinical-measures.md:119` on pull request 42). `packages/core-ui` and `apps/web` do not import the reference table (AC-8).

### Where the table lives

Until a written grant exists for the specific editions, the only table in software is a synthetic test table of invented offsets. Real values are nowhere in the product, the repo, or agent context. A point that needs a real table stays `spl`.

If a written grant covers software use and also covers keeping the values in the repo and letting agents read them, the values live in a versioned module on the API, one file per standard and edition, with an id such as `ansi-s3.6-2025`. The module is not in `@quiver/types`. A path next to `hearingLevelDb` would ship the table to every browser, because the chart imports that package. The file header cites the permission or licence reference number, not the document text. The module is keyed by edition, transducer, and frequency. A loader test rejects an unknown key. That module arrives in its own pull request, which Mark merges, and an SME checks it against the purchased copy. It is not this research brief.

If the grant covers use in the product and does not cover GitHub storage or agent access, the values stay out of the repo. They live in a private file that the API loads at startup. The security review's concrete form of that file is a versioned object in the prod application account, encrypted at rest with the central CMK, readable only by the API role. The repo holds the schema, the loader, the synthetic test table, and a pinned SHA-256 of the approved file. If the file is missing, or the hash does not match, conversion stays off: the point stays `spl`, off the chart and off the scores. A person places the file. Secrets Manager is the wrong store, because the values are licensed content, not credentials.

The table is never stored in `platform_setting`. Real values never go into a Linear card, pull-request text, or an agent chat. The purchased PDFs never go into the repo or into an agent chat.

Agents only ever build and test against the synthetic table and the loader. A person keys real values from the purchased copy. An agent does not transcribe the standard, does not read the PDF, and does not restate the table. The ISO request in question 1 has to ask for agent access explicitly before the repo-module path above is available. ASA's terms do not mention AI, so that request has to be answered in writing as well.

### Could

- Teach the private merge to keep a device unit when the public point has no device value. Today the merge drops it (section 1).

### Out

- Conversion inside `hearingLevelDb`, inside `@quiver/types`, or anywhere the chart or the browser runs.
- Committing ANSI/ASA S3.6-2025 or ISO 389-7:2019 numbers before a written software-use grant for those editions.
- An agent ingesting, transcribing, or restating either standard. The purchased PDFs in the repo or in an agent chat.
- Reusing the speech-index constants. They are not keyed by transducer, and they come from a different source (section 4).
- Storing the reference table in `platform_setting`, in a Linear card, in pull-request text, or in an agent chat.
- A new SQL column, a second backfill writer, or a prior-values table.
- A native format 100 or 200 parser. The out-of-scope line is `.cursor/plans/qvr_69_audiogram_parser_66a.plan.md:380` ("A native 100/200 parser"). Line 53 is the `dataFmt=500` sentence ("Native format 100 and 200 do not need a Quiver parser") and only supports that exclusion indirectly.
- Speech-point units, uncomfortable-level scoring, PTA recomputation, the Bullseye ring formula, and the Arrow Speech Index formula. Speech points have no unit field. Uncomfortable level is mapped like a tone ear but is not on the score maps (`audgBackfillAccounting.ts:138` on pull request 42).
- The Arrow Speech Index compute audit gap. It is already on `master` (section 4). It belongs on a separate card. Mark decides the priority.
- Guessing a scale, a transducer, a frequency, an earphone model, or a sound-field listening setup that the table does not list.

## 6. Open questions

The code does not answer these.

1. Do we hold software-use permission for the specific editions, ANSI/ASA S3.6-2025 and ISO 389-7:2019? Buying a standard is not enough. ISO sections 4 and 6(b) require an additional licence before the values can be integrated into software, a database, or an automated tool. ISO section 7(b) requires a further licence before an AI system may ingest the publication. ASA requires written permission before any reuse, and that permission is edition-specific. Whether ASA will grant embedding in commercial software, and how ASA treats agent access, are unverified. Mark or counsel sends one ASA permission request (`https://asastandards.org/permission-request-for-reuse-of-asa-copyrighted-material/`) and one ISO digital-integration request, through ANSI or copyright@iso.org. The ISO request asks for agent access explicitly. Nothing in the repo records either grant. Until a written grant exists, the rule in section 5 stands: synthetic test table only.
2. Whether the licensed Format 100 Test Audiogram is SPL, and whether it carries a device reference or an already-converted hearing level. `HIMSA12` is a format-500-shaped bone-conduction stand-in with no weighting element (section 3). If that licensed file is later needed, it goes through the QVR-88 ruling: licensed pack as fixtures only as far as the HIMSA licence allows, and a security review before commit.
3. Which HIMSA or private-blob element, if any, is the device-supplied conversion or RETSPL. The parsers never read one. The stand-in pack does not contain one. The fidelity note does not name one (`docs/dev/noah-suno-data-fidelity.md:196`). Until that element is named, AC-1 has nowhere to read.
4. Whether a tone-point sibling that older harvests dropped is still available from the live vendor payload. Stored JSON cannot answer that. The backfill re-fetches; this brief did not call the vendor.
5. What the purchased copies actually contain, confirmed by an SME, not from public summaries. Three checks belong here. First, does ANSI/ASA S3.6-2025 include a sound-field table? Earlier editions are commonly cited as having one. That was not verified for the 2025 edition from public sources. If it does, one ASA permission might cover every transducer and ISO's AI clause might not apply, which would change AC-3. Second, bone conduction is specified as a reference equivalent threshold force level, not SPL. That too was not verified for S3.6-2025 from public sources. If the purchased copy confirms it, a bone point marked `spl` has no SPL table and stays `spl` (AC-11). What an "SPL" bone point means is part of that check. Third, ANSI/ASA S3.6 reference values depend on the earphone model and the coupler, for example supra-aural earphones versus inserts. The transducer enum only says `headphone` or `insert` (`audgDataV1.ts:9`). The lookup key may need the device model. Where that model would be read from is not in the current mappers. An audiometer calibrated to an older edition may need that edition's table. Which edition a stored point uses, when calibration predates S3.6-2025, is part of this question.
6. What to do when `stimulusOutput` is `SF` and `transducer` is not `sound_field`, or the reverse. No rule compares them.
7. Whether speech-reception, speech-discrimination, and uncomfortable-level levels are in scope. The card text reviewed here is the pure-tone audiogram. The schema gives speech points a level and no unit.
8. Whether the QVR-69 production backfill has already been run, and whether pull request 42 will merge before this conversion. The gates are in code. The run state is not.
9. Linear comments, linked cards, and the QVR-33 note the QVR-71 plan mentions (`qvr_71_audiogram_parser_66c.plan.md:161–163` on the plan branch) were not read. Linear was not connected.
10. Which ISO 389-7:2019 listening setup applies. The values depend on free field versus diffuse field, and on one ear versus both. Until that setup is named, a sound-field point has no lookup key and stays `spl` under AC-4.
11. Whether "the same gated backfill" requires Mark's go on the operator-UI path as well. The writing-run gate accepts `uiConfirmed` in place of `markGoUrl` (`clinicalMeasuresBackfillGate.ts:103`). If this rewrite is Mark-gated, the UI path may need the same link. This brief does not change that gate.
