# QVR-219 run log: HIMSA §3.16 Read Standard Audiogram Formats

> Working log for QVR-219. Kept locally and uploaded to the QVR-219 card. Relaying Mark (via Thomas): Mark is fine with the log living on QVR-219 (AC7).
> **Never in this file:** PHI, patient values, GUIDs, pack values, levels or thresholds, reference-zero or calibration figures, account, tenant or AWS IDs, hostnames, credentials or screenshots. Record names, counts, dates, SHAs and Pass/Fail only.

## Header

| Field                                   | Value                                                                                                                       |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Tester                                  | Thomas O'Brien                                                                                                              |
| Run started (CT)                        | 2026-11-24 11:14 CT                                                                                                         |
| Last updated (CT)                       | 2026-11-30 09:48 CT                                                                                                         |
| Worksheet version                       | 1.2.3 (July 2026)                                                                                                           |
| All Test Records download date          | 2026-11-24 (verified from `noah-es-certification-july2026` handoff pack, Mark-confirmed)                                    |
| Zip filename or version                 | `TestAudRecordsJuly9_2027.zip`                                                                                              |
| Quiver master short SHA under test      | `75ab0ac1`                                                                                                                  |
| QVR-60 merged on that SHA (PR 163)      | yes                                                                                                                         |
| Import method                           | Noah ES Client import of `All_Records.nhax` (Mark-confirmed: yes)                                                           |
| Patients in download                    | 31                                                                                                                          |
| Patients in QA account after import     | 31                                                                                                                          |
| Refresh grant result                    | Connected — full (patient list probe ok, chart detail probe ok)                                                             |
| Harvest status                          | partial (all 31 patients and all 32 `AUDG` measures written; 4 patients had non-audiogram companion action fetch errors)    |
| Harvest counts                          | patients seen: 31; patients failed: 4; actions captured: 112; measures: 55 (32 AUDG, 23 REMS); capture only: 57; skipped: 0 |
| Harvest rejection reasons (with counts) | None (all `parseRejected` reasons = 0; `measuresFailed` = 0)                                                                |

## Step results

| Step | What                                                                           | Result (Pass / Fail / N/A / Not run) | Date (CT)  | Notes                                                                                                                                                                                                                                                              |
| ---- | ------------------------------------------------------------------------------ | ------------------------------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | Download the current All Test Records zip                                      | Pass                                 | 2026-11-24 | `TestAudRecordsJuly9_2027.zip` (31 records + per-record `.docx` reports + `All_Records.nhax` + `Template.docx`) verified against pinned archive                                                                                                                    |
| 2    | Import All_Records into the QA Noah ES account, then refresh grant and harvest | Pass                                 | 2026-11-24 | Imported 31 patients via `All_Records.nhax`; Refresh grant `Connected — full`; Harvest finished (`partial`: 31 patients seen, all 31 patients and all 32 `AUDG` measures written, 0 parse rejections; 10 non-audiogram companion actions failed across 4 patients) |
| 3    | Confirm the QVR-60 support matrix for this cert                                | Pass                                 | 2026-11-24 | Verified `docs/research/QVR-60/audiogram-data-standard-support-matrix-2026-11-19.md` (baseline `268aaf6d`); flagged `QVR-189` vs live `?dataFmt=500` down-conversion and `[125, 8000]` Hz chart axis domain check                                                  |
| 4    | Open Quiver on the logged SHA, connected to the QA account                     | Pass                                 | 2026-11-24 | Connected local Quiver (`75ab0ac1`, `HIMSA_NOAH_ES_TARGET=qa`) to QA Noah ES account; all 31 imported patients present with `AUDG` measures                                                                                                                        |
| 5    | Select an imported patient with audiometric actions                            | Pass                                 | 2026-11-24 | All 31 imported patients verified present in Quiver with audiometric (`AUDG`) measures (32 `AUDG` measures total; 2 on `INNOFORCEENTstatistics6.0.1934`)                                                                                                           |
| 6    | Score each record on the audiogram chart and speech table (default all-on key) | In progress                          | 2026-11-24 | Per record, below                                                                                                                                                                                                                                                  |
| 7    | Repeat 5 and 6 for every imported record                                       | In progress                          | 2026-11-24 | Every record has a row (31 total)                                                                                                                                                                                                                                  |
| 8    | Create and save measurement data                                               | Not run                              |            | Expected N/A; confirm in the app                                                                                                                                                                                                                                   |
| 9    | Check the Noah ES session list for a Quiver-created action                     | Not run                              |            | N/A if step 8 is N/A                                                                                                                                                                                                                                               |
| 10   | Fill a test report per record (hand to QVR-65 only after AC6)                  | Not run                              |            | Use `Template.docx`; hold until Mark confirms (AC6)                                                                                                                                                                                                                |

## Import and harvest notes (step 2)

- Import errors or skipped records (record name and count only): 0 import errors (all 31 patients imported); during Harvest (`?dataFmt=500`), 10 non-audiogram companion actions failed across 4 patients (`actionsFailed: 10` of 122 seen, `actionsCaptured: 112`, `measuresFailed: 0`, `parseRejected: 0`), while all 32 audiogram (`AUDG`) measures across all 31 patients harvested cleanly
- Gap between patients seen and the import count, and which records: 0 gap (`patientsSeen: 31` vs 31 imported; all 31 patients created in Quiver with `AUDG` measures)

## Quick scoring cheat sheet (QVR-60 matrix)

Only `AudiogramChart` (with the default all-on legend) and `AudiogramSpeechTable` count toward `Visible`. Ignore REM/HIT/AHA actions, raw Noah XML views, and the records details panel (`QVR-210`).

### 1. Decision rule (`Pass` vs `Limitation` vs `Fail`)

| Verdict        | When to use                                                                                                                                                                                             | Required in `Note (no values)`                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| **Pass**       | All supported chart curves/markers and speech rows in the `.docx` appear on the right ear and transducer, and the record does not hit an unrendered/omitted block.                                      | Short confirmation (e.g., `Chart and speech table match report`)        |
| **Limitation** | Supported data matches, **and** the record contains a matrix-declared limitation below (do not score silently—Mark/Flo will rule whether `Limitation` maps to `Pass` with note on the final worksheet). | Name which limitation applied (no pack numbers/levels)                  |
| **Fail**       | Supported `HL` tone points, `MCL`/`UCL`, `NR`, `CNT`/`DNT`, ear/transducer mapping, or speech rows are missing, swapped, misplotted, or hidden by an undeclared UI/parser gap.                          | Describe the structural mismatch (no values) and link an `AC4` bug card |

### 2. What MUST be visible (`Supported: [x], Visible: [x]`)

| Data in `.docx` report                                                    | Expected in Quiver (`Visible` surface)                                                            |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **Tone Threshold (`dB HL`)** — Air (headphone), Insert, Bone, Sound field | Plotted on `AudiogramChart` for Left, Right, and Binaural; aided vs unaided sound field separated |
| **Masked tone points**                                                    | Masked symbol variant shown on `AudiogramChart`                                                   |
| **No Response (`NR`)**                                                    | No-response marker shown on the point on `AudiogramChart`                                         |
| **`CouldNotTest` / `DidNotTest` / `NotMeasurable`**                       | Shown as status markers at the bottom of `AudiogramChart` (not plotted as threshold points)       |
| **Uncomfortable Level (`UCL`, `dB HL`)**                                  | Shown as **`U`** on `AudiogramChart`                                                              |
| **Most Comfortable (`MCL`, `dB HL`)**                                     | Shown as **`M`** on `AudiogramChart`                                                              |
| **Audiometer make / model / calibration (`ToneNotes`)**                   | Shown beside `AudiogramChart` when present                                                        |
| **Speech Discrimination**                                                 | Listed in `AudiogramSpeechTable` (Left / Right / Binaural across Air, Insert, Bone, Sound field)  |
| **Speech Reception Threshold (`SRT`)**                                    | Listed in `AudiogramSpeechTable`                                                                  |
| **Speech Most Comfortable (`Speech MCL`)**                                | Listed in `AudiogramSpeechTable`                                                                  |
| **Speech Uncomfortable (`Speech UCL`)**                                   | Listed in `AudiogramSpeechTable`                                                                  |
| **Format 500 `Weber` & `Additional masking`**                             | Listed in `AudiogramSpeechTable` when present in Format 500 XML                                   |

### 3. Declared matrix limitations & active watchouts (log in `Note`, not silent)

| Item in `.docx` report                                                     | Matrix status (`QVR-60`) & live Quiver behavior                                                                                            |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Numeric masking level on tone points**                                   | Matrix `Other Info`: masked symbol is shown, numeric masking level is **not** shown                                                        |
| **`dB SPL` or unrecognized weighting (`QVR-204`)**                         | Matrix `Other Info`: `dB SPL` and unrecognized weighting stay **off** the `dB HL` chart by design                                          |
| **Format 502 `Weber` & nested `Additional masking` (`QVR-189`)**           | Matrix `Other Info`: declared not parsed; live Harvest (`?dataFmt=500`) also strips them on `#11`, `#12`, `#15`, `#18`, `#21`              |
| **Specific transducer model (`TDH39`, `EARTONE3A`, `B71`, etc.)**          | Matrix `Other Info`: transducer model not read; curves labeled headphone / insert / bone / sound field from `Signal Output`                |
| **Signal / presentation subtype (`Warble`, `Pulsed`, `NarrowBand`, etc.)** | Matrix `Other Info`: accepted (`All Below`), not drawn as separate subtype labels                                                          |
| **Tone-average frequency lists & `SupplementaryData`**                     | Matrix `Other Info`: not drawn on `AudiogramChart` or `AudiogramSpeechTable`                                                               |
| **`Unknown` / `NoSignalOutput` / `User Defined` signal output**            | Unticked in matrix: not plotted                                                                                                            |
| **Extended high frequencies above standard chart axis (`> 8 kHz` watch)**  | **Watchout (not declared in `QVR-60` `Other Info`):** check `#2, #5, #7, #11, #12, #15, #17, #21, #23, #25, #26, #30, #31` for axis cutoff |

## Per-record results (steps 5 to 7)

Scoring follows the QVR-60 Visible rule: only the audiogram chart and speech table count, under the default all-on display key. The Noah tab, raw views and the records details panel don't count. A matrix-declared limitation is an open ruling, so write it in the note and don't score it silently.

| #   | Record name                                                             | Found in Quiver (step 5) | Result (Pass / Fail / Limitation) | Note (no values) | Failure card (AC4) |
| --- | ----------------------------------------------------------------------- | ------------------------ | --------------------------------- | ---------------- | ------------------ |
| 1   | `ACAM5_5.22.23`                                                         | yes                      |                                   |                  |                    |
| 2   | `Affinity Suite 2.21.0`                                                 | yes                      |                                   |                  |                    |
| 3   | `AudiologyEdge1.0.0`                                                    | yes                      |                                   |                  |                    |
| 4   | `AudioscanNoahModule26.1.1`                                             | yes                      |                                   |                  |                    |
| 5   | `Avant Audiometer 3.2`                                                  | yes                      |                                   |                  |                    |
| 6   | `Baha Fitting Software 6.0.6 AUD`                                       | yes                      |                                   |                  |                    |
| 7   | `Callisto Suite 1.20.0`                                                 | yes                      |                                   |                  |                    |
| 8   | `Expressfit 6.4`                                                        | yes                      |                                   |                  |                    |
| 9   | `Format 100 Test Audiogram`                                             | yes                      |                                   |                  |                    |
| 10  | `Format500CNTDNT`                                                       | yes                      |                                   |                  |                    |
| 11  | `Format502AudSample`                                                    | yes                      |                                   |                  |                    |
| 12  | `GSI Suite 2.11`                                                        | yes                      |                                   |                  |                    |
| 13  | `INNOFORCEENTstatistics6.0.1934`                                        | yes                      |                                   |                  |                    |
| 14  | `Jabra Enhance v1.0.0`                                                  | yes                      |                                   |                  |                    |
| 15  | `KUDUwave 1.2.0.0`                                                      | yes                      |                                   |                  |                    |
| 16  | `Maestro 1.26.1`                                                        | yes                      |                                   |                  |                    |
| 17  | `Measure6.4.0`                                                          | yes                      |                                   |                  |                    |
| 18  | `MedRx Studio 1.3`                                                      | yes                      |                                   |                  |                    |
| 19  | `Noah4AudiogramModule1.5`                                               | yes                      |                                   |                  |                    |
| 20  | `Oscilla AudioConsole 4.5.0`                                            | yes                      |                                   |                  |                    |
| 21  | `OtoAccess2.2`                                                          | yes                      |                                   |                  |                    |
| 22  | `OtoKiosk 1.0`                                                          | yes                      |                                   |                  |                    |
| 23  | `OtometricsMeasure6.4.0`                                                | yes                      |                                   |                  |                    |
| 24  | `OtoPad 1.0`                                                            | yes                      |                                   |                  |                    |
| 25  | `Otosuite 4.92.3.386`                                                   | yes                      |                                   |                  |                    |
| 26  | `Primus 4.0.0.0`                                                        | yes                      |                                   |                  |                    |
| 27  | `SentiSentieroNoahConnectorOtomotricsBioLogicNoahConnector 2.0.0.19113` | yes                      |                                   |                  |                    |
| 28  | `SHOEBOX5.2AUD`                                                         | yes                      |                                   |                  |                    |
| 29  | `Symphony 3.0 IP`                                                       | yes                      |                                   |                  |                    |
| 30  | `Synergy 4.0.8`                                                         | yes                      |                                   |                  |                    |
| 31  | `Unity6.4.0`                                                            | yes                      |                                   |                  |                    |

## Failures and follow-up cards (AC4)

| Record | What failed (no values) | Card |
| ------ | ----------------------- | ---- |

## Open items for Mark or Flo

- [ ] How to score a matrix-declared limitation
- [ ] Matrix staleness & live `?dataFmt=500` behavior (step 3): Nov 19 matrix (`268aaf6d`) states Format 502 Weber and nested additional masking are not parsed (`QVR-189`); `master` (`75ab0ac1`) parses Format 502 XML directly, while live Noah ES Harvest requests `?dataFmt=500` (`noahEsHarvestHttp.ts`), causing Noah ES to down-convert all 10 Format 502 records to `noahStandardVersion: "500"` without Format 502 Weber / nested additional masking (`Format502AudSample`, `GSI Suite 2.11`, `KUDUwave 1.2.0.0`, `MedRx Studio 1.3`, `OtoAccess2.2`). Also confirm whether `AudiogramChart` `[125, 8000]` Hz x-axis bound needs an `Other Info` note for extended high-frequency records
- [ ] AC6: Mark confirms the results in Linear, then the reports go to QVR-65
