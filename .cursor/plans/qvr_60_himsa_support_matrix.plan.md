---
name: QVR-60 HIMSA support matrix
overview: "Fill the official HIMSA Audiogram Data Standard Support Matrix from the Oct 14 draft, checked against master, and store the filled file with an evidence table. Plan only. This commit does not fill the matrix or change Quiver."
todos:
  - id: obtain-draft
    content: Flo hands over the v2 Oct 14 markdown once Mark names its location. Do not rebuild it (AC13).
    status: pending
  - id: confirm-template
    content: Mark confirms the blank template. The repo fixture and the July cert-pack copy match in body text (AC1).
    status: pending
  - id: flo-supported
    content: Flo records what Supported means for native formats 100, 200, and 500. The three ticks follow that meaning (AC2).
    status: pending
  - id: fill-and-evidence
    content: Fill every row in one pass, strip metadata, and store the .doc, PDF, and evidence table (AC2–AC12).
    status: pending
  - id: verify-deliverable
    content: Run the verification checks described in this plan. Do not add that script in the plan commit.
    status: pending
  - id: review
    content: Bob, Blackhat, and Flo review. LeBron routes. The QVR-65 owner points that card at the finished file (AC14–AC15).
    status: pending
isProject: false
---

# QVR-60 — Fill the HIMSA Audiogram Data Standard Support Matrix

Plan only. The fill is a later run. No Quiver parser, chart, test, or docs change. Gaps found while filling become new cards.

Base for every `path:line` below: master `268aaf6d` (merge of the QVR-190 parse-cap work, 2026-11-18). The v2 draft was written against `c4f09a15` (2026-10-06). Re-record the master short SHA at fill time. That SHA is the baseline the answers describe.

The card is in Reviewing Build Plan. Assignee Thomas O'Brien. Reviewers Bob, Blackhat, and Flo. LeBron routes. Mark signs off before anything goes to HIMSA. QVR-59 (Done) blocks this card. This card blocks QVR-65. There is no `docs/research/QVR-60.md`.

## R1 fold-ins

Reviewed at `eb1881fb`. OK with fold-ins from Blackhat, Bob, and Flo.

| Id | Where it landed |
| --- | --- |
| BH60P-1 | AC11 and the AC14 check |
| BH60P-2 | One sentence in the AC11 fill step |
| BH60P-3 | Review notes, Blackhat paragraph |
| Flo, QVR-59 C/D | QVR-59 section. Dropped from Open questions. AC9 unchanged |
| Flo, template | Draft and template |
| Flo, draft handover | Draft and template, AC13, Open questions |
| Flo, All Below | Five columns, and the Other Info list |
| Flo, speech weighting | Five columns, speech rows |
| Flo, stage line | Opening status. Removed from Blockers |
| Bob 1 | Native formats. Open question for Flo |
| Bob 2 | Five columns |
| Bob 3 | Visible rule. Removed from Blockers and Review notes |
| Bob 4 | Seven test rows, D1–D5, Open questions |
| Bob 5 | Verification |
| Bob 6 | Licensed pack files, evidence-table source mark |

## Draft and template

**Draft.** Not in this repo. QVR-67 and QVR-68 still point at `quiver-pm/FEAT-50/himsa-1.3-audiogram-matrix.md` (v2, 14 Oct 2026). QVR-59 points at `/workspace/quiver-pm/FEAT-50/himsa-1.3-audiogram-matrix.md`, and that path is gone. Flo holds the v2 markdown and will hand it over once Mark names where it lives. Do not rebuild it. If she cannot hand it over, Mark decides how AC6 and AC13 are met.

**Template.** The tracked fixture is `apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/Audiogram Data Standard Support Matrix.doc`, listed in `HIMSA_13_PACK_LEVEL_FILES` (`manifest.ts:39-44`). It arrived with the QVR-88 pack (`dbdfc93a`) and tests do not parse it. Flo compared it with the July cert-pack copy: the body text matches, the difference is SharePoint metadata on the fixture, and neither copy has ticks or a date, so both look blank. Mark still confirms which file is the blank official template. AC1 copies the confirmed file's bytes and leaves the git fixture unchanged. A re-typed look-alike does not satisfy AC1. The fill may open this one `.doc`.

## Licensed pack files

Current rule, until Thomas and Mark confirm Mark's 18 Nov 2026 ruling that Arrow-paid HIMSA material may be used freely: do not open licensed `.xml`, `.bin`, `.nhax`, or `.nha` pack files. Cite them by test or fixture name. The evidence table marks each row as resting on a synthetic stand-in test or on a real pack record. Never write ANSI S3.6, ISO 389-7, or RETSPL numeric values into the matrix, the evidence table, the card, or the comments.

## Ten rows

The template has three native-format boxes and seven test rows. The fill writes every box in one pass. Where the draft disagrees with the code, the code wins and the evidence table notes the change.

### Native formats (AC2)

Flo records one meaning of Supported before these three boxes are ticked. The two meanings on the table are:

1. Quiver reads audiogram data for a record the manifest labels with that format.
2. Quiver has a dedicated decoder for that native format.

What the tests show on `268aaf6d`, either way:

| Box | What the tests show | Dedicated decoder |
| --- | --- | --- |
| 100 | HIMSA12 (synthetic, inside the 2026-10-14 tally) and HIMSA40 (licensed, outside it) are the format 100 ids (`himsa13Records.test.ts`, `keeps HIMSA12 as the only in-tally format 100 record while HIMSA40 is outside the tally`). That test runs HIMSA12 through `projectAudgFromHimsa` and gets tone points whose unit is `hl` because the body has no weighting element. The published tally is 1×100 (`himsa13Records.test.ts:810-812`). | None. The body that projects is `HIMSAAudiometricStandard`. |
| 200 | HIMSA53 is format 200, licensed, and an active check (`manifest.ts`, the HIMSA53 rows). `checks all 58 + 3 record payloads and parses HIMSA53 under the 4 MiB parse cap` parses its audiometric XML. The active-check test runs it through `projectAudgFromHimsa`. | None. The body that parses is HIMSA audiometric XML. |
| 500 | `projectAudgFromHimsa` (`audgHimsaProject.ts:39-46`) reads `HIMSAAudiometricStandard` and defaults a missing version to `500`. NOAH ES action reads request `dataFmt=500` (`docs/noah-clinical-measures.md:19-23`). The published tally includes format 500. | This is the schema the projector implements. |

Once Flo picks the meaning, tick or leave unticked all three boxes together and write the one-line reason that follows from that meaning and from the table. Meaning 1 ticks 100, 200, and 500, because those tests project the labelled records. Meaning 2 leaves 100 and 200 unticked with reason "no dedicated decoder; the body that arrives is HIMSA XML" and ticks 500. Format 502 is not one of these three boxes.

### Seven test rows (AC3–AC6)

Copy the printed titles for T1, T2, T4, and T5 from the template `.doc`. QVR-67 binds T3, T6, and T7 to tone MCL, speech MCL, and speech UCL. Match each template title to the measure below by the title's words. If a title does not match that measure, the template title wins and the evidence table says so.

| Template row | Measure | HIMSA element | Supported on `268aaf6d` | Drawn when present |
| --- | --- | --- | --- | --- |
| Title from the template | Tone threshold | `ToneThresholdAudiogram` | Parsed into `ears`. The draft filled the five columns on this row only. | Chart series (`acThresholds`, `bcThresholds`, `soundField`, `binaural`) |
| Title from the template | Tone UCL | `UncomfortableLevel` | Parsed (`audgHimsaProject.ts:65-68`) | Glyph `U` (`audiogram-comfort-series.ts`) |
| T3 | Tone MCL | `MostComfortableLevel` | Parsed. The draft said unsupported. | Glyph `M` |
| Title from the template | Speech discrimination | `SpeechDiscriminationAudiogram` | Parsed (`audgHimsaProject.ts:53-58`) | Speech table column |
| Title from the template | SRT | `SpeechReceptionThresholdAudiogram` | Parsed (`audgHimsaProject.ts:59-64`) | Speech table column `srt` |
| T6 | Speech MCL | `SpeechMostComfortableLevel` | Parsed. The draft said unsupported. | Speech table column `speechMcl` |
| T7 | Speech UCL | `SpeechUncomfortableLevel` | Parsed. The draft said unsupported. | Speech table column `speechUcl` |

QVR-68 names tone UCL, speech discrimination, and SRT as the set behind T2, T4, and T5. The template, not the draft, supplies those three titles and T1's title.

Parser entry for T3, T6, and T7: `mapComfortLevels` (`audgComfortLevels.ts:24-50`), called from `projectAudgFromHimsa` (`audgHimsaProject.ts:70`). Landed in `2847cc1f`. Evidence today is the synthetic test `QVR-67-AC1: tone MCL, speech MCL, and speech UCL keep conditions and status` in `audgComfortLevels.test.ts`. Mark that row as a synthetic stand-in. The licensed-name test `QVR-67-AC4: licensed comfort names are absent until QVR-88` still expects those short names to be missing, so it is not evidence that a licensed record contains comfort data.

Display entry: `AUDIOGRAM_DISPLAY_KEY_IDS` (`audiogram-display-key.ts:8-23`) and `ALL_ON_AUDIOGRAM_DISPLAY_KEY` (`:47-62`). Tone MCL and tone UCL are plotted only when `hearingLevelDb` returns a finite level inside the chart domain (`audiogram-comfort-series.ts:26-31`). Speech MCL, speech UCL, SRT, speech discrimination, and Weber are rows of `audiogram-speech-table.tsx`. Operator text: `docs/noah-clinical-measures.md:109-123`.

### Five columns on every Supported row (AC4)

The same code behaviour gets the same answer on every Supported row. Tone rows share one pattern. Speech rows share that pattern except for dB weighting.

| Column | Code | Answer |
| --- | --- | --- |
| Signal output | `classifyStimulusSignalOutput` (`stimulusSignalOutput.ts:60-89`) accepts AirConductor, InsertPhone, BoneConductor, and FreeField, each with left, right, or binaural. | Those classes. A blank token stays unset. Any other token is `OTHER` and is not a ticked class. |
| Signal type | Not classified. The raw conditions object is kept (`audgSectionMap.ts:158`, `:224`). | All Below. |
| Presentation type | Same as signal type. | All Below. |
| Transducer type | `StimulusTransducerType` is not read. The ear transducer is taken from the signal-output token (`stimulusSignalOutput.ts:14-19`): headphone, insert, bone, or sound field. | Unknown. The model names on the template are not classified. |
| dB weighting, tone rows | `readStimulusDbWeighting` (`stimulusSignalOutput.ts:113-128`). Absent means `hl`. The token `spl` is stored and withheld from the chart. Any other token is `unknown`. | HL, SPL, and Unknown. |
| dB weighting, speech rows | Speech points have no unit field. | Unknown. Do not tick HL. |

Other Info states once: All Below on signal type and presentation type means accepted and kept, not interpreted. Other Info also states that speech levels are not unit-checked. A row that is not Supported is N/A with the reason (AC5).

## Stale draft versus `268aaf6d`

The draft is `c4f09a15`. Re-check each AC7 item at fill time. These notes are the starting reading. D1–D5 are the defects named by the cards below, not the decision numbers in later plans.

**T3, T6, T7.** `mapComfortLevels` parses tone MCL, speech MCL, and speech UCL. The QVR-67-AC1 test locks conditions and status. The draft's unsupported answer is replaced. Supported follows this code. Visible follows the one rule in the next section.

**Weber and AdditionalMasking.** Quiver reads both. `mapWeberAndAdditionalMasking` (`audgWeberMasking.ts:183`), called at `audgHimsaProject.ts:72`. Synthetic coverage is `audgWeberMasking.test.ts` (landed in `3d09bb1c`). Weber is a column in the speech table. Additional masking is listed under that table when the masking entry is on (`audiogram-speech-table.tsx:150-154`; `docs/noah-clinical-measures.md:117`). Other Info mentions both, and mentions this limitation: the three format 502 value checks HIMSA42, HIMSA43, and HIMSA50 stay `parked` (`himsa13Records.test.ts:1053-1058`). While parked, that test expects `weber` and `additionalMasking` to be absent. QVR-189 tracks the format 502 element shape. Do not copy parked expected points into the matrix. Mark the Weber rows that rest on `audgWeberMasking.test.ts` as synthetic stand-ins, and mark HIMSA42, HIMSA43, and HIMSA50 as real pack records whose checks are parked.

| Id | Card that defines it | Reading on `268aaf6d` | Other Info |
| --- | --- | --- | --- |
| D1 | QVR-69 (`52f024fb`). Air-conductor tokens classify as AC. | Fixed. The manifest still records which tokens the old classifier missed. `himsa13Records.test.ts` pins the corrected output. | No limitation if the re-check agrees. |
| D2 | QVR-69. Sound-field tokens classify. | Fixed. | No limitation if the re-check agrees. |
| D3 | QVR-69. One `AudgDataV1`, including binaural. | Fixed. The manifest test asserts no record still carries D3 (`himsa13Records.test.ts:833`). | No limitation if the re-check agrees. |
| D4 | QVR-70. CouldNotTest, DidNotTest, and NotMeasurable stay off Bullseye and the Arrow Speech Index. | Fixed. `d4TonePointStatusCharacterization.test.ts` and the active D4 rows in `HIMSA_13_LICENSED_VALUE_CHECKS`. | No limitation if the re-check agrees. |
| D5 | QVR-71 labelled SPL and withheld it (`f747defd`). QVR-75 (`35bb51bc`) removed conversion. QVR-204 parks conversion. | Open as conversion. `hearingLevelDb` (`audgDataV1.ts:210-227`) withholds `spl` and `unknown`. The chart stays dB HL. `docs/noah-clinical-measures.md:121-123`. HIMSA40's active check is the format 100 weighting check. | Limitation: SPL is recognized, labelled, and left off the dB HL chart. It is not converted. |

## Visible rule (AC8)

One rule, one pass, every row answered. Flo's default applies unless Mark overrides it: a measure Quiver parses and does not draw is Supported ticked and Visible unticked, with that sentence in Other Info. The evidence table records the rule and that Mark may override it. Before the fill, Thomas checks this proposed rule against the HIMSA template and guidance. The fill uses the rule that check leaves in place, still one rule, still overridable. On `268aaf6d` the seven measures are drawn when the point is present and, for a tone point, when `hearingLevelDb` returns a level. An SPL or unknown tone point is the parsed-but-not-drawn case inside a row that is otherwise drawn. The delivered form has every Visible box answered.

## QVR-59 (AC9)

LeBron, 2026-10-14, on QVR-59: HIMSA does not publish names for data types 127 and 128. None of the nine flagged §1.3 rows maps to them, so those rows keep their ticks. No footnote. The filled file does not name 127 or 128. The evidence table links that comment. LeBron has since confirmed that QVR-59 changed no rows. "C/D" is a stale v1 label. AC9 stands as written.

## Acceptance criteria

1. Copy the blank template Mark confirms. The repo fixture and the July cert-pack copy have the same body text and neither has ticks or a date. Compare the stored original with that file's bytes. The fixture file in git stays unmodified.
2. After Flo records the meaning of Supported, tick or leave unticked format 100, 200, and 500 together. Put the one-line reason in Other Info or the evidence table.
3. Tick or leave unticked Supported and Visible on all seven test rows in the same pass, under the Visible rule above.
4. On each Supported row, choose a value in all five columns, using the table above. All Below is used for signal type and presentation type only.
5. Mark each non-Supported row N/A and give the reason.
6. Every tick cites a code path or a named test or fixture, the draft row it came from, and the master short SHA at fill time. A draft answer the code replaces is noted. The evidence table marks synthetic stand-in versus real pack record. T1, T2, T4, and T5 titles come from the template. If the v2 draft cannot be recovered, Mark decides how the draft-row cite in this criterion is met.
7. Re-check T3, T6, T7, Weber, AdditionalMasking, and D1–D5 as in the stale section. D1–D5 use the card definitions above. Each item that is still open is one limitation sentence in Other Info.
8. Apply the one Visible rule to every row in a single pass. Record it as overridable.
9. Apply the QVR-59 comment. Do not name data types 127 or 128. Do not add a footnote. Link the comment. Leave every existing tick as it is.
10. The completion date is the date the file is actually filled.
11. Open and fill the template with macros off, and confirm the saved copy has no macro project and no added embedded objects. Deliver the filled `.doc` and a PDF review copy. Add a `.docx` only if Mark overrides Flo's default (question 2). Before storing or sending, accept all changes, remove comments, and clear document properties on the `.doc` and the PDF: author, last saved by, company, edit time, revision count, template path, and local path, plus the PDF author and creator fields. The PDF is the ticked template, not a screenshot of a patient chart.
12. Store the files and the evidence table at the location Mark names (question 3), under a stable name that includes the fill date. Write that path on QVR-60. No patient data, secrets, or account details in the file, the table, or the card.
13. Flo hands over the v2 markdown once Mark names its location. Save that file there and replace the gone path on the card. Do not rebuild the draft. If she cannot hand it over, follow Mark's decision on how this criterion is met.
14. Bob checks the citations against code. Blackhat checks that the `.doc`, the PDF, the evidence table, and the card contain no patient data, secrets, account details, or chart screenshots, and that the AC11 metadata clear and the macro check were done. Flo signs the clinical meaning of each row. LeBron routes.
15. The owner of QVR-65 updates that card to point at the finished file. This work does not edit QVR-65.

## Verification

Described here. Not implemented in this commit. The fill runs it against the stored deliverable, and a miss fails the check:

- The stored original template bytes equal the tracked fixture bytes.
- The ticked grid read back from the `.doc` matches the evidence table, including Supported, Visible, the five column choices, and N/A rows.
- Every cited `path:line` resolves at the master SHA stamped on the evidence table.
- A content scan of the `.doc`, the PDF, and the evidence table finds no patient data, secrets, account details, or patient or account identifiers.

## Open questions

| Question | Who answers | What the fill does until then |
| --- | --- | --- |
| What Supported means for native formats 100, 200, and 500 | Flo | The three boxes are written together after she answers, from the test table above. |
| Visible rule (question 1): raw Noah tab, or only Quiver's chart and tables | Mark | Flo's default, one pass, recorded as overridable. Thomas checks it against the HIMSA template and guidance before the fill. |
| Also emit a `.docx`? (question 2) | Mark | `.doc` as supplied, plus a PDF. |
| Where the filled file, the PDF, and the evidence table live, and who owns them (question 3) | Mark | AC12 waits on the path. |
| Is the tracked `.doc` the blank official template? Both copies look blank. | Mark | AC1 copies the file he confirms. |
| Who certifies, dates, and submits to HIMSA? | Mark | Out of scope until he names a submitter. |
| If the v2 draft cannot be recovered, how are AC6 and AC13 met? | Mark | Flo expects to hand the file over once the location is named. |
| Confirm the 18 Nov 2026 ruling that Arrow-paid HIMSA material may be used freely | Thomas and Mark | The fill does not open licensed `.xml`, `.bin`, `.nhax`, or `.nha` files. |

## Blockers

- Mark names the storage location and owner before the file is stored (question 3).
- Mark confirms the blank template before AC1 copies it.
- Flo records the Supported meaning before the three format boxes are ticked, so those ticks match one meaning.

## Out of scope

Code changes. New cards for any gap, including QVR-189 (format 502 Weber and additional masking) and QVR-204 (SPL conversion). Renaming or footnoting data types 127 and 128. Editing QVR-65. Submitting to HIMSA. Re-running the HIMSA record inventory past the checks named above. Rebuilding the v2 draft. ANSI S3.6, ISO 389-7, or RETSPL numeric values. Patient data, secrets, account details, or chart screenshots on the card or in the file.

## Review notes

Bob: citations are `path:line` on `268aaf6d`. The fill re-checks them and stamps the SHA it actually used. The verification section is the end check.

Blackhat: the filled `.doc`, the PDF, the evidence table, and the card contain no patient data, secrets, account details, or chart screenshots. The AC11 clear covers comments and document properties on both files.

Flo: T3, T6, and T7 are parsed. D5 stays a limitation because SPL is labelled and not converted. Signal type and presentation type are All Below. Speech-row dB weighting is Unknown.
