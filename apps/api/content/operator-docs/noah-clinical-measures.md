# NOAH clinical measures — HIMSA payloads and Quiver projections

How NOAH diagnostic and fitting data is shaped, what Quiver keeps from it, and what each `cdr_patient_measure` type means. This is the field-level reference that Bullseye, Arrow Speech Index, and Clinical Data Review read against.

Related: [CDR architecture](./clinical-data-repository-architecture.md) (schema and `noah_source`), [NOAH ES connection — operations](./noah-es-connection-operations.md), [NOAH KB export/import](./noah-kb-export-import.md), [Bullseye — engineering](./bullseye-engineering.md).

## 1. Sources

**NOAH ES is the primary source for diagnostic and fitting data** (ADR-0016). Every payload on this page originates in NOAH, whichever channel delivered it:

- **NOAH ES API** — the direct connection, and the only go-forward source. Quiver captures every action body exactly as HIMSA returns it and adds projections against those captures over time.
- **NOAH KB export** — a supported one-off historical import. Its rows may feed Bullseye and Arrow Speech Index only for a practice with no NOAH ES connection.
- **Suno pass-through** — Suno re-serves NOAH data, often with an incomplete decode of the public XML. Suno measure harvest is being retired. Suno stays the source for patients, visits, and billing, and for linking a Suno patient id to a NOAH patient GUID.

Each measure row records the channel that last wrote it in `noah_source`. The source rank in [CDR architecture](./clinical-data-repository-architecture.md) still runs in code today. Once a practice is connected to NOAH ES it becomes a one-time migration step, not steady-state behavior.

## 2. Action types and payload roots

Every NOAH action carries a data type, a description, an action date, a last-modified date, and a public data body. The public body is HIMSA-standard XML. NOAH ES returns it base64-encoded in `data.legacyData.base64EncodedData` when the action is requested with `dataFmt=500`. The KB export inlines it as cleartext.

| Type of data                 | Public data root                                             |
| ---------------------------- | ------------------------------------------------------------ |
| Audiogram                    | `HIMSAAudiometricStandard`                                   |
| Real Ear Measurement         | `HIMSARemStandard`                                           |
| Impedance measurements       | `AcousticImpedanceCompleteMeasurement`                       |
| Hearing Instrument Fitting   | `HearingInstrumentFitting` (often with `PrivateFittingData`) |
| Hearing Instrument Selection | `HearingInstrumentSelection`                                 |
| Journal Entry                | `HIMSAJournalStandard`                                       |
| Questionnaire Information    | Questionnaire payload                                        |
| Remote Control Selection     | `RemoteControlSelection`                                     |

A NOAH action also has a separate **private data slot**, written by the module that created the action. The KB export omits that slot entirely. Suno's `privateBlob` is that slot, passed through. NOAH ES holds that slot; Suno reads it from NOAH ES. Quiver requests each action in the public-XML format and stores the whole response, so the slot is captured whenever that response carries it. Processing it on the NOAH ES path, and counting how often it is present, is planned; until then only Suno-sourced audiograms use it.

## 3. Public HIMSA payloads

### 3.1 `HIMSAAudiometricStandard` (audiogram)

- **`ToneThresholdAudiogram[]`** — pure-tone thresholds per ear and conduction.
  - `AudMeasurementConditions` — signal type, transducer, output (insert or bone), weighting, aided or unaided.
  - `TonePoints[]` — `StimulusFrequency`, `StimulusLevel`, `TonePointStatus`, and optional `MaskingFrequency` and **`MaskingLevel`** (or `MaskingDBLevel`). How those fields set the stored `masked` flag is in §6.1.
- **`SpeechDiscriminationAudiogram[]`** — word recognition (`StimulusLevel`, `ScorePercent`, `SpeechPointStatus`).
- **`SpeechReceptionThresholdAudiogram[]`** — speech reception threshold points.
- **`UncomfortableLevel[]`** — UCL audiograms with full conditions and tone points.
- **`MostComfortableLevel[]`** — most comfortable level audiograms, with the same conditions and tone points as uncomfortable level.
- **`SpeechMostComfortableLevel[]`** — speech most comfortable level. Points are read from `SpeechMostComfortablePoint` or `SpeechMostComfortablePoints`. When a section has both, the first of those elements that is present is the one that is read.
- **`SpeechUncomfortableLevel[]`** — speech uncomfortable level. Points are read from `SpeechUncomfortablePoint` or `SpeechUncomfortablePoints`. When a section has both, the first of those elements that is present is the one that is read.
- **Speech placeholder outputs.** A speech discrimination, speech reception, speech MCL, or speech UCL section whose `StimulusSignalOutput` is `Unknown` or `NoSignalOutput` is not projected. Details in §6.1.
- **`FrequenciesUsedForToneAverage`** — left and right pure-tone-average frequency lists.
- **`ToneNotes`** — audiometer make, model, serial, and last calibration, when present.
- **`Weber`** — format 500 writes `Weber` with `WeberValue`, `WeberLocation`, and `Lateralization`. Format 502 writes top-level `WeberPoints` with `WeberPoint` and `PointStatus`. The projection keeps either shape as optional `weber`. The collection ear is `binaural`, and lateralization (where the patient heard the tone) is a separate field on each point. `PointStatus` values `Left`, `Right`, and `Center` are stored as left, right, and midline. Any other `PointStatus` is stored as unknown.
- **`AdditionalMasking`** — format 500 writes a top-level `AdditionalMasking` element. Format 502 writes `AdditionalMaskingPoint` and `AdditionalMaskingLevel` nested under a tone point or a speech-discrimination point. The projection keeps either shape as optional `additionalMasking` points, each with a frequency and a masking level. This collection is separate from the masking level on a tone point. A nested point is listed only when its status is Normal. Any other status is left out.
- **`SupplementaryData`** stays on the raw capture. The projection does not parse it.

**Masking levels and bone conduction are public data.** They are part of `HIMSAAudiometricStandard`, and the public projection reads them. Suno's private-blob enrichment existed because Suno's decode of this XML often drops whole subtrees, not because the detail exists only in private data.

### 3.2 `HIMSARemStandard` (real-ear)

- `RealEarData` with aided, unaided, occluded, and insertion response curves (`Point` and `Target` arrays).
- Measurement and fitting metadata — `MeasurementConditions`, `FittingRule`, battery, vent.

### 3.3 `AcousticImpedanceCompleteMeasurement` (tympanometry)

- `TympanogramTest` — compliance, pressure, peak, ear side.
- `Reflex[]` — reflex threshold or presence by frequency.

### 3.4 `HearingInstrumentSelection` and `HearingInstrumentFitting`

- **Selection** — instrument type, serial, battery, vent, ear side, category codes.
- **Fitting** — product name, instrument type, side, gains and targets, `@ValidatedByNOAH` (validated by NOAH), `@ConvertedFromDataStandard` (converted from data standard), large structured tuning trees, and usually a `PrivateFittingData` element (§4).

## 4. Manufacturer private data

`PrivateFittingData` is the fitting software's own record of the session, nested inside the public `HearingInstrumentFitting` element. No manufacturer publishes these formats. Quiver maps them over time, so **every one is captured whole even before Quiver can read it**.

Observed layout (Starkey Inspire and ProFit, from KB sample exports):

1. **Base64** of a binary envelope.
2. **Envelope header** — about 21 zero bytes, then the NOAH data type (131 or 132), then an **uncompressed XML header** naming the fitting software's object model (for example `Starkey.Inspire.OfficeSystem.OfficeSystemInfo`), with product, session date, and side.
3. **A bzip2 stream** that decompresses to XML (root `ProFit.OfficeSystem.OfficeSystemFitting` or `Starkey.Inspire.OfficeSystem.OfficeSystemFitting`).

| Measure                | Compressed (base64) | Decompressed XML |
| ---------------------- | ------------------- | ---------------- |
| Median                 | about 17 KB         | about 340 KB     |
| Largest in the samples | about 50 KB         | about 720 KB     |

The decompressed content includes the hearing aid's usage data log, real-ear coupler difference and unaided gain, fitting formula options, firmware configuration, device serial number, self-check history, and clinician fitting comments.

Rules for this content:

- **Capture compressed, as delivered.** Never store a decompressed copy. A projector decompresses in memory and keeps only the fields it uses.
- **Classify by the envelope header**, which is readable without decompressing. That signature is how Quiver counts which formats it holds and which still have no projector.
- **It is PHI.** Fitting comments are free text and a device serial number is an identifier. Neither appears in logs, run errors, or audit details.
- **Readers are per manufacturer.** Other manufacturers use their own envelopes, and some may encrypt.

The current decoder handles Suno's compression wrapper only, not this envelope, so `PrivateFittingData` is stored but not yet read on any path.

The Noah review tree labels `PrivateFittingData` Encrypted. It does not decompress that element, and it does not count toward Visible. Visible remains the audiogram chart and the speech table.

### 4.1 Readable views

The Noah review screen shows a readable view of an action when Quiver has one for that action's type. It reads the public XML only, and it shows only the elements named below. Other elements are counted, not shown.

- **Admittance** (15 left ear, 16 right ear) — tympanometry by ear side, and each Reflex with its frequency, level, and presence. Tympanogram values wait on HIMSA element names.
- **Hearing instrument selection** (129, 130) — instrument type and serial number.
- **Hearing instrument fitting** (131, 132) — product name, instrument type, side, validated by NOAH, and converted from data standard. `PrivateFittingData` shows as one Encrypted notice with no body. Gains and targets wait on HIMSA element names.
- **Audiogram and real-ear** — the view points to the existing chart rather than repeating it.
- **Every other type** shows "Not displayed" with the reason that no readable view exists for that record yet.

Fitting and selection are readable on this screen but are still not projected on NOAH ES (§7). A readable view is a display, not a projection: it writes no measure or device row.

### 4.2 Record structure labels

The expandable Record structure outline maps reviewed XML element and attribute names to sentence-case clinician labels. Labels come only from recorded element names, never from values. An element without a reviewed label displays its recorded element name in a muted style with a "not labeled yet" hint. When a parent and child would show the same label, they collapse to one node.

| XML element or attribute                                                                | Label                        |
| --------------------------------------------------------------------------------------- | ---------------------------- |
| `HIMSAAudiometricStandard`                                                              | Audiogram                    |
| `ToneThresholdAudiogram`                                                                | Pure-tone thresholds         |
| `EarSide`                                                                               | Ear side                     |
| `AudMeasurementConditions`                                                              | Measurement conditions       |
| `StimulusSignalOutput`                                                                  | Transducer                   |
| `StimulusdBWeighting`                                                                   | Level unit                   |
| `TonePoints`                                                                            | Tone point                   |
| `TonePointStatus`                                                                       | Response                     |
| `SpeechDiscriminationAudiogram`                                                         | Speech discrimination        |
| `SpeechReceptionThresholdAudiogram`                                                     | Speech reception threshold   |
| `UncomfortableLevel`                                                                    | Tone UCL                     |
| `MostComfortableLevel`                                                                  | Tone MCL                     |
| `SpeechMostComfortableLevel`                                                            | Speech MCL                   |
| `SpeechUncomfortableLevel`                                                              | Speech UCL                   |
| `Weber`                                                                                 | Weber                        |
| `WeberPoint`                                                                            | Weber point                  |
| `AdditionalMasking`                                                                     | Additional masking           |
| `MaskingLevel`                                                                          | Masking                      |
| `StimulusLevel`                                                                         | Stimulus level               |
| `ClinicNote`                                                                            | Clinic note                  |
| `@Version`                                                                              | Format version               |
| `HIMSARemStandard`                                                                      | Real ear measurement         |
| `RealEarUnaidedResponse`                                                                | Unaided                      |
| `RealEarAidedResponse`                                                                  | Aided                        |
| `RealEarOccludedResponse`                                                               | Occluded                     |
| `RealEarInsertionResponse`                                                              | Insertion                    |
| `AcousticImpedanceCompleteMeasurement`, `HIMSAAdmittanceStandard`, `AdmittanceStandard` | Admittance                   |
| `TympanogramTest`                                                                       | Tympanometry                 |
| `Reflex`                                                                                | Reflex                       |
| `StimulusFrequency`                                                                     | Frequency                    |
| `ReflexPresent`                                                                         | Presence                     |
| `HearingInstrumentFitting`                                                              | Hearing instrument fitting   |
| `ProductName`                                                                           | Product name                 |
| `Side`                                                                                  | Side                         |
| `@ValidatedByNOAH`                                                                      | Validated by NOAH            |
| `@ConvertedFromDataStandard`                                                            | Converted from data standard |
| `HearingInstrumentSelection`                                                            | Hearing instrument selection |
| `InstrumentTypeName`                                                                    | Instrument type              |
| `SerialNumber`                                                                          | Serial number                |
| `HIMSAJournalStandard`, `Journal`                                                       | Journal entry                |

## 5. Routing

| Route             | NOAH `data_type`                                  | Result                                                                 |
| ----------------- | ------------------------------------------------- | ---------------------------------------------------------------------- |
| Measure           | 1 AUDG, 3/4 REMS, 16 TYMP, 125/126 SPCH, 137 USLG | `cdr_patient_measure`                                                  |
| Measure (fitting) | 129–133                                           | `cdr_patient_measure` `FITG` on the Suno path; capture-only on NOAH ES |
| Device            | 129–133                                           | `cdr_patient_device` enrichment (serial, model, ear) on the Suno path  |
| Skip              | 256, 257, 259; unknown types                      | Not projected. On NOAH ES the action is still captured                 |

## 6. Measure projections

### 6.1 AUDG

**Kept:** per-ear `tonePoints` (frequency, level, status, masked, optional `maskingLevelDb`), air and bone conduction, aided condition, audiometer notes, `conditions`, `speechDiscrimination`, `speechReception`, `uncomfortableLevel`, optional `mostComfortableLevel`, optional `speechMostComfortableLevel`, optional `speechUncomfortableLevel`, optional `maskingLevelDb` on a speech point, and `ptaAverages`.

On the Suno path, a private-blob merge adds bone-conduction ears, masking levels, and missing ears when Suno's public decode is incomplete. A HIMSA `CouldNotTest`, `DidNotTest`, `NotMeasurable`, or `Unrecognized` status is copied onto the private ear that matches side, stimulus, and aided or unaided. When no ear is in that aided class, the status is copied onto every ear with the same side and stimulus. When the HIMSA stimulus cannot be determined, the status is not copied onto an air-conduction ear. On NOAH ES that detail is expected in the public XML (§3.1).

`AC` covers headphone and insert air conduction. Sound field is `SF`. A binaural point uses ear side `binaural`. `transducer` is `headphone`, `insert`, `bone`, or `sound_field`, and that value is the chart label. Sound-field thresholds can appear on the chart and are not part of the Arrow Speech Index.

Bullseye and the Arrow Speech Index score an ear only when the stimulus is the literal value `AC` and the ear is left or right. Bone, sound field, binaural, `OTHER`, and a missing stimulus do not score. A hearing-level unit does not turn a missing stimulus into air conduction.

**Tone-point masked flag.** When the HIMSA tone point carries an explicit `Masked` boolean, that value wins. Otherwise the point is `masked: true` only when a finite `MaskingLevel` or `MaskingDBLevel` is present, including zero. A positive `MaskingFrequency` alone does not set the flag: Format 500 often omits that element or stores `0` even when masking was applied, and some unmasked points still emit a frequency. `maskingLevelDb` is stored as recorded. Rows written before this rule need a re-harvest (or the clinical-measures backfill) to pick it up.

**Speech placeholder outputs.** A speech discrimination, speech reception, speech MCL, or speech UCL section whose `StimulusSignalOutput` is `Unknown` or `NoSignalOutput` (case-insensitive, trimmed) is not projected. Real `OTHER` sections still project. Those placeholders are not plotted and must not appear as zero-filled speech-table rows.

The projection also keeps optional `weber` and `additionalMasking`. Format 500 reads `Weber` with `WeberValue`, `WeberLocation`, and `Lateralization`, and it reads top-level `AdditionalMasking`. Format 502 reads top-level `WeberPoints`, `WeberPoint`, and `PointStatus`, and it reads nested `AdditionalMaskingPoint` and `AdditionalMaskingLevel`. Weber's ear is `binaural`, and lateralization is stored separately from that ear. Additional masking is a sibling of the masking already stored on a tone point. A nested additional-masking point is listed only when its status is Normal. Any other status is left out. Neither collection is scored, and neither is drawn on the chart. Weber is listed in the table under the chart, and additional masking is listed there when that entry is on. Neither is a threshold series. The tone-point `masked` rule above is separate from this collection.

Bullseye and the Arrow Speech Index do not read `mostComfortableLevel`, `speechMostComfortableLevel`, or `speechUncomfortableLevel`. Tone MCL and tone UCL are drawn as `M` and `U` in the ear colour. Threshold comfort points are joined with a dashed line; the line breaks across non-threshold statuses (`CouldNotTest`, `DidNotTest`, `NotMeasurable`, `Unrecognized`), across levels outside the dB HL chart domain, and across missing hearing-level values. A comfort `NoResponse` point keeps the glyph and draws the no-response arrow. Overlapping left and right comfort marks at the same frequency are offset horizontally so both stay readable. Unmasked bone conduction uses ANSI/ASHA chevrons (`<` / `>`) with a horizontal ear offset; masked bone conduction uses brackets. SRT, speech discrimination, speech MCL, speech UCL, and Weber are listed in the table under the chart. Each speech row is keyed by ear side, stimulus, transducer, and aided or unaided, so air, bone, sound field, and aided rows do not collapse into one label. The speech table uses the same ear labels as the chart legend, including conduction detail on binaural rows. The viewing user can hide a present element for that view. The choice is not stored.

**Frequency axis.** The default chart domain is 125 Hz to 8 kHz. When a plotted hearing-level point sits above 8 kHz, the axis stretches to 16 kHz, and when a point sits above 16 kHz it stretches to 20 kHz. Frequencies above 20 kHz do not stretch the axis further; those points stay in the series but fall outside the domain and are clipped with no out-of-range marker. Axis padding keeps edge symbols and offset bone marks inside the plot.

Ship the web image that accepts these keys before the API image that writes them. This bundle does not run the clinical-measures backfill.

`levelDb` is the raw stimulus level from `StimulusLevel`. `levelUnit` is `hl`, `spl`, or `unknown`. A stored row that has not been rewritten has no `levelUnit`, and that absence means hearing level. A newly projected record with no `StimulusdBWeighting` element stores `hl`, the HIMSA format 500 default for that element. An empty element, whitespace, or any token other than a whole `HL` or `SPL` stores `unknown`. An empty element or whitespace is not written to the unrecognized-token log. Any other unrecognized token is sanitized, and the log names the field it came from: `StimulusSignalOutput` or `StimulusdBWeighting`.

An SPL point is labelled dB SPL and left off the dB HL chart. An unrecognized unit is labelled and left off the same chart. Neither enters the Bullseye audiogram map or either Arrow Speech Index audiogram map. The chart axis stays dB HL. SPL is not converted to hearing level.

The clinical-measures backfill summary records `audg_level_unit_spl` and `audg_level_unit_unknown`. Each is an integer count of projected ear tone points with that unit, and neither count carries patient data. The dry run and the writing run record both counts from the same projection, so the dry run shows how many points leave the maps before a write.

Tone-point status is `Normal`, `NoResponse`, `CouldNotTest`, `DidNotTest`, `NotMeasurable`, or `Unrecognized`. `CouldNotTest`, `DidNotTest`, `NotMeasurable`, and `Unrecognized` are stored on the point and are not thresholds. A point with no status is `Unrecognized` and is not a threshold. The chart draws those four with one status marker and the labels CNT, DNT, NM, and Unrecognized, in a lane at the bottom of the frequency column, and the threshold line breaks there. `NoResponse` is the exact word, ignoring spaces. A longer status that only contains those letters is `Unrecognized`. It is not scored, and the chart draws it as a status marker. The exact `NoResponse` word still plots on the threshold line with its arrow and still scores. A `Normal` or `NoResponse` point requires a level. A non-threshold point may omit the level. A placeholder level stays on the stored point and is left out of Bullseye and the Arrow Speech Index. Speech-point status stays a free string.

The clinical-measures backfill summary records `audg_tone_status_unrecognized` on both the dry run and the writing run, next to `audg_stimulus_undetermined`. That integer is how many tone points have an absent status, a non-string status, or a status word that is not one of the six above. It does not log the token, the level, the frequency, or a patient id. `CouldNotTest`, `DidNotTest`, and `NotMeasurable` are known words and are not part of that count.

Ship the web image that accepts `SF`, `binaural`, and `transducer` before the API image that writes those values. An API image that writes them while the web image still rejects them blanks the audiogram chart. The same order applies to tone-point status: ship the web image that parses these statuses (deploy 2a) before the API image that writes them and stops scoring the non-threshold points (deploy 2b). Releasing that API image onto the service and running the clinical-measures backfill are one step, and only after the web image is serving. A bad status backfill is corrected by fixing the projection and running that same backfill again. There is no separate restore.

Ship the web image that omits `spl` and `unknown` from the dB HL series and shows the withheld-level caption before the API image that writes `levelUnit`. Release that API image in the same step as the clinical-measures labelling backfill. Do not put the API image in production and run the backfill later. An old web image ignores `levelUnit` and would draw raw SPL on the dB HL axis. The backfill is the existing clinical-measures writer. It has no rollback: if a run writes the wrong projection, fix the code and run the corrected backfill. The production write waits for an explicit go.

Ship the web image that retains `weber` and `additionalMasking` before the API image that writes those keys. An API image that writes them while the web image still drops unknown keys removes Weber and additional masking on the client. The chart itself still draws from the ears.

Stored audiogram rows are rewritten by the same clinical-measures backfill as the other audiogram slices. Mark ruled on 2026-10-14 at 16:01 CT that this run is gated and that there is no rollback.

A document that has only Weber, only additional masking, or both, and no tone points, speech points, uncomfortable-level points, or PTA averages, becomes an audiogram row that did not exist before. The backfill summary counts those new rows as `audg_weber_only_created`, `audg_masking_only_created`, and `audg_weber_and_masking_only_created`. The same rows are included in `audg_projection_would_change` on a dry run and in `audg_projection_changed` on a writing run. They add nothing to Bullseye or the Arrow Speech Index.

### 6.2 REMS

**Field semantics (NOAH HIMSA → REMS v1):**

| NOAH HIMSA                              | Meaning                                 | REMS v1 field                                      |
| --------------------------------------- | --------------------------------------- | -------------------------------------------------- |
| `Targets.TargetGain`                    | REIG target (dB gain)                   | `targetGains[].levelDb`                            |
| `RealEarUnaidedResponse.Point.Output`   | REUR SPL                                | `curves[kind=unaided]`                             |
| `RealEarAidedResponse.Point.Output`     | REAR SPL                                | `curves[kind=aided]` + `curves[].signalLevelDbSpl` |
| `RealEarInsertionResponse.Point.Output` | Measured insertion gain                 | `curves[kind=insertion]`                           |
| `Targets.SignalLevel`                   | Presentation level for the target curve | `signalLevelDbSpl`                                 |
| `MeasurementConditions.SignalLevel`     | Per-response test level                 | `curves[].signalLevelDbSpl`                        |

**Kept:** all `RealEar*` response curves; **one** `Targets` block selected by `SignalLevel` (default **65 dB SPL** for Bullseye); `targetGains`; computed `targetSpl` (`REUR + REIG` when an unaided curve exists); `targetMode` (`spl` or `gain`); a per-curve `measurementConditions` subset; and optional top-level `measurementConditions`.

**Gain versus SPL:** `TargetGain` is insertion gain, not SPL. An earlier bug stored gain in `targets[].levelDb` and compared it to aided SPL. Legacy `targets[]` is read as an alias for `targetGains`, and is not written on new projections.

**Multi-block sessions:** NOAH often ships separate `<Targets>` blocks at 50 and 65 dB and several aided runs (for example 65 and 80 dB). Quiver keeps every curve for charting. Bullseye and `targetGains` use the block and curve closest to 65 dB unless configured otherwise.

A real-ear measure stores the NOAH session id on `ehr_session_id`, next to the action id. Bullseye and Arrow Speech Index group the curves from one visit by that column. They do not open the raw capture to find the session. When the column is empty, every real-ear curve in the visit is still grouped together.

**Ear side:** HIMSA `RealEarData.EarSide` when present; otherwise the NOAH data type (3 = left, 4 = right).

**Stimulus-level mismatch (v1 limitation):** unaided and occluded runs may use a different `SignalLevel` than aided (for example 70 dB pink noise versus 65 dB speech-shaped). `targetSpl = REUR + REIG` does not normalize across unlike stimulus levels.

**Dropped:** non-point fitting metadata not mapped to `measurementConditions`, and merging every `Targets` block or insertion-response `Target` node into one list.

### 6.3 TYMP

**Kept:** `tympanogram` as an open map of the test fields, and `reflexes[]` when parseable.

### 6.4 SPCH

**Kept:** QuickSIN vendor payloads, and HIMSA speech sections when present (`sections[]`).

**Dropped:** vendor speech shapes that match neither QuickSIN nor the HIMSA speech audiogram nodes.

### 6.5 USLG

Usage logging. When the delivering channel sends no body — Suno in every sampled case — only the description is kept, with `payloadStatus: metadata_only`, and usage hours are not available. The fitting software's own usage data log is also inside `PrivateFittingData` (§4).

## 7. Fitting and devices

On the Suno path, `FITG` measures hold the fitting or selection subtree in `data.payload`, and device enrichment takes serial, model, and ear for `cdr_patient_device`. On NOAH ES, fitting and selection actions are captured but not yet projected. A NOAH ES fitting projection will keep selected fields rather than the whole tree (§4).
