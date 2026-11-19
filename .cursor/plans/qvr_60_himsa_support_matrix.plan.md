---
name: QVR-60 HIMSA support matrix
overview: "Fill the official HIMSA Audiogram Data Standard Support Matrix from the Oct 14 draft, checked against master, and store the filled file with an evidence table. Plan only. This commit does not fill the matrix or change Quiver."
todos:
  - id: obtain-draft
    content: Put the v2 Oct 14 matrix markdown on a durable path and replace the gone path on QVR-60 (AC13).
    status: pending
  - id: confirm-template
    content: Confirm the tracked .doc fixture is the blank official template, then copy those bytes (AC1).
    status: pending
  - id: mark-rulings
    content: Record Mark's Visible rule, storage location, and whether a .docx is also required (questions 1–3).
    status: pending
  - id: fill-and-evidence
    content: Tick all 10 rows from code, write Other Info and the evidence table, and store the .doc and PDF (AC2–AC12).
    status: pending
  - id: review
    content: Bob, Blackhat, and Flo review. LeBron routes. The QVR-65 owner points that card at the finished file (AC14–AC15).
    status: pending
isProject: false
---

# QVR-60 — Fill the HIMSA Audiogram Data Standard Support Matrix

Plan only. This file is the only change. The fill is a later run, after the blockers below are closed. No Quiver parser, chart, test, or docs change. Gaps found while filling become new cards.

Base for every `path:line` below: master `268aaf6d` (merge of the QVR-190 parse-cap work, 2026-11-18). Flo's draft was written against `c4f09a15` (2026-10-06). Re-record the master short SHA at fill time. That SHA is the baseline the answers describe.

The card is in Specifying Requirements. Assignee Thomas O'Brien. Reviewers Bob, Blackhat, and Flo. LeBron routes. Mark signs off before anything goes to HIMSA. QVR-59 (Done) blocks this card. This card blocks QVR-65. There is no `docs/research/QVR-60.md`.

## Draft and template

**Draft: absent from this repo.** Searched the tree and GitHub code search on `arrow-audiology/quiver`. No `himsa-1.3-audiogram-matrix` file. QVR-67 and QVR-68 still point at `quiver-pm/FEAT-50/himsa-1.3-audiogram-matrix.md` (v2, 14 Oct 2026). QVR-59 points at `/workspace/quiver-pm/FEAT-50/himsa-1.3-audiogram-matrix.md`. Flo (2026-11-19): that path is gone. Prerequisite for AC6 and AC13: someone who still has the v2 markdown supplies it. Save that file to the durable repo or SharePoint path Mark agrees, and replace the path on this card. Do not rebuild the draft from cards or from memory.

**Template: present, as an unread fixture.** `apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/Audiogram Data Standard Support Matrix.doc`, listed in `HIMSA_13_PACK_LEVEL_FILES` (`manifest.ts:39-44`). It arrived with the QVR-88 pack (`dbdfc93a`) and tests do not parse it. AC1 copies those bytes and leaves the fixture unchanged. The fill may open this one `.doc` to tick boxes. Do not open or parse licensed `.xml`, `.bin`, `.nhax`, or `.nha` files. Cite them by test or fixture name only. No pack values in the matrix, the evidence table, the card, or the comments.

Prerequisite for AC1: Mark confirms this fixture is the blank official template. If it is a filled sample, stop and obtain the blank template from HIMSA. A re-typed look-alike does not satisfy AC1.

## Ten rows

The template has three native-format boxes and seven test rows. Tick from the code on the fill-time SHA. Where the draft disagrees, the code wins and the evidence table notes the change. The T-numbers below are the ones the cards pin. T1, T2, T4, and T5 are not pinned one-to-one; take those labels from the draft's own row titles before ticking.

### Native formats (AC2)

Quiver has no format-100 decoder and no format-200 decoder. `projectAudgFromHimsa` (`audgHimsaProject.ts:39-46`) reads `HIMSAAudiometricStandard` and defaults a missing version to `500`. NOAH ES action reads request `dataFmt=500` (`docs/noah-clinical-measures.md:19`).

| Box | Reading to verify at fill | Evidence | One-line reason |
| --- | --- | --- | --- |
| 100 | No native decoder. The manifest marks HIMSA12 (inside the 2026-10-14 tally) and HIMSA40 (outside it) as format 100. Both still go through the 500 XML projection when the body is `HIMSAAudiometricStandard`. | `himsa13Records.test.ts` test `keeps HIMSA12 as the only in-tally format 100 record while HIMSA40 is outside the tally`. Published tally is 1×100 (`himsa13Records.test.ts:810-812`). | Quiver does not decode native format 100. It reads HIMSA XML. |
| 200 | No native decoder. The manifest marks several ids as format 200, including HIMSA53, which parses as HIMSA XML under the cap raised in `268aaf6d`. | Same tally test. QVR-190 parse-cap test in `himsa13Records.test.ts` (`checks all 58 + 3 record payloads...`). | Quiver does not decode native format 200. It reads HIMSA XML. |
| 500 | This is the schema Quiver parses. | `projectAudgFromHimsa`; `docs/noah-clinical-measures.md:19-23`. | Quiver parses HIMSA audiometric XML and requests it as format 500. |

Format 502 is not one of these three boxes. It matters only for the Weber limitation below.

### Seven test rows (AC3–AC6)

Working map, confirmed against the draft before the ticks are copied:

| Draft row | Measure | HIMSA element | Supported on `268aaf6d` | Where a present HL point is drawn |
| --- | --- | --- | --- | --- |
| T1, confirm title | Tone threshold | `ToneThresholdAudiogram` | Parsed into `ears` since before the draft. Flo: this is the only row the draft filled to the five-column rule. | Chart series (`acThresholds`, `bcThresholds`, `soundField`, `binaural`) |
| One of T2, T4, T5 | Tone UCL | `UncomfortableLevel` | Parsed (`audgHimsaProject.ts:65-68`) | Glyph `U` on the chart (`audiogram-comfort-series.ts`) |
| T3 | Tone MCL | `MostComfortableLevel` | Parsed. The draft said unsupported. | Glyph `M` on the chart |
| One of T2, T4, T5 | Speech discrimination | `SpeechDiscriminationAudiogram` | Parsed (`audgHimsaProject.ts:53-58`) | Speech table column |
| One of T2, T4, T5 | SRT | `SpeechReceptionThresholdAudiogram` | Parsed (`audgHimsaProject.ts:59-64`) | Speech table column `srt` |
| T6 | Speech MCL | `SpeechMostComfortableLevel` | Parsed. The draft said unsupported. | Speech table column `speechMcl` |
| T7 | Speech UCL | `SpeechUncomfortableLevel` | Parsed. The draft said unsupported. | Speech table column `speechUcl` |

QVR-67 pins T3, T6, and T7. QVR-68 says T2, T4, and T5 are tone UCL, speech discrimination, and SRT, without a one-to-one order. The draft row title wins for which T-number is which of those three.

Parser entry for T3, T6, and T7: `mapComfortLevels` (`audgComfortLevels.ts:24-50`), called from `projectAudgFromHimsa` (`audgHimsaProject.ts:70`). Landed in `2847cc1f`. Inline test `QVR-67-AC1: tone MCL, speech MCL, and speech UCL keep conditions and status` in `audgComfortLevels.test.ts`. That test is the evidence. The licensed-name test `QVR-67-AC4: licensed comfort names are absent until QVR-88` still expects those short names to be missing, so it is not evidence that a licensed record contains comfort data. Do not open licensed XML to hunt for it.

Display entry: `AUDIOGRAM_DISPLAY_KEY_IDS` (`audiogram-display-key.ts:8-23`) and `ALL_ON_AUDIOGRAM_DISPLAY_KEY` (`:47-62`). Tone MCL and tone UCL are plotted only when `hearingLevelDb` returns a finite level inside the chart domain (`audiogram-comfort-series.ts:26-31`). Speech MCL, speech UCL, SRT, speech discrimination, and Weber are rows of `audiogram-speech-table.tsx`. Operator text: `docs/noah-clinical-measures.md:109-123`.

### Five columns on every Supported row (AC4)

The five `AudMeasurementConditions` fields, and what the code does with each:

| Column | What Quiver does | All Below |
| --- | --- | --- |
| `StimulusSignalOutput` | `classifyStimulusSignalOutput` (`stimulusSignalOutput.ts:60-89`) sets stimulus, ear, and transducer from the whole token. | No. Name the classes the classifier accepts. |
| `StimulusSignalType` | Not classified. The raw conditions object is kept on `conditions` (`audgSectionMap.ts:158`, `:224`). | No, unless the template's All Below means "stored and not interpreted." Record that reading. |
| `StimulusPresentationType` | Same as signal type. No reader. | Same rule. |
| `StimulusTransducerType` | Not read. Transducer on the model comes from the signal-output token (`stimulusSignalOutput.ts:14-19`). | No. |
| `StimulusdBWeighting` | Tone points only, via `readStimulusDbWeighting` (`stimulusSignalOutput.ts:113-128`). Absent means `hl`. Speech points have no unit field. | No on tone rows. On speech rows, say the column is not applied. |

`All Below` is allowed only where that column is truly ignored. Keeping the raw `conditions` object is not the same as supporting each listed value. A Supported row with a column Quiver does not interpret gets an explicit "not interpreted" choice if the template has one, and a sentence in Other Info. An unsupported row is N/A with the reason (AC5), for example "not parsed" for a native format Quiver does not decode.

## Stale draft versus `268aaf6d`

The draft is `c4f09a15`. These are the items AC7 names. Re-check each one at fill time; the notes here are the starting reading.

**T3, T6, T7.** `mapComfortLevels` parses tone MCL, speech MCL, and speech UCL. The QVR-67-AC1 test locks conditions and status. The draft's unsupported answer is replaced. Supported follows this code. Visible follows question 1.

**Weber and AdditionalMasking.** Quiver reads both. `mapWeberAndAdditionalMasking` (`audgWeberMasking.ts:183`), called at `audgHimsaProject.ts:72`. Synthetic coverage is `audgWeberMasking.test.ts` (landed in `3d09bb1c`). Weber is a column in the speech table. Additional masking is listed under that table when the masking entry is on (`audiogram-speech-table.tsx:150-154`; `docs/noah-clinical-measures.md:117`). Other Info mentions both, and mentions this limitation: the three format 502 value checks HIMSA42, HIMSA43, and HIMSA50 stay `parked` (`himsa13Records.test.ts:1053-1058`). While parked, that test expects `weber` and `additionalMasking` to be absent. QVR-189 tracks the format 502 element shape. Do not copy parked expected points into the matrix.

**D1–D5.** Numbering is the QVR-69..71 parser set, not the decision numbers in later plans.

| Id | Card | Reading on `268aaf6d` | Other Info |
| --- | --- | --- | --- |
| D1 | QVR-69, released (`52f024fb`) | Fixed. The manifest still records which tokens the old classifier missed. The corrected classifier is what the tests expect. `himsa13Records.test.ts` pins that corrected output. | No limitation if the re-check agrees. |
| D2 | QVR-69 | Fixed. Sound-field tokens classify. | No limitation if the re-check agrees. |
| D3 | QVR-69 | Fixed. One `AudgDataV1`. The manifest test asserts no record still carries D3 (`himsa13Records.test.ts:833`). Confirm the draft's D3 is this item. | No limitation if it is the same D3. |
| D4 | QVR-70, released | Fixed. CouldNotTest, DidNotTest, and NotMeasurable stay off the Bullseye and Arrow Speech Index maps. `d4TonePointStatusCharacterization.test.ts` and the active D4 rows in `HIMSA_13_LICENSED_VALUE_CHECKS`. | No limitation if the re-check agrees. |
| D5 | QVR-71 labelled it (`f747defd`). Conversion was later removed (`35bb51bc`, QVR-75) and parked on QVR-204. | Open as conversion. `hearingLevelDb` (`audgDataV1.ts:210-227`) withholds `spl` and `unknown`. The chart stays dB HL. `docs/noah-clinical-measures.md:121-123`. HIMSA40's active check is the format 100 weighting check. | Limitation: SPL is recognized, labelled, and left off the dB HL chart. It is not converted. |

Do not write reference-equivalent threshold numbers anywhere in the filled file or the evidence table.

## Visible rule (AC8)

Question 1 is Mark's. Apply one written rule to every row, and copy the rule into Other Info and the evidence table.

Flo's default, until Mark overrides: a measure Quiver parses and does not draw is Supported ticked and Visible unticked, with that sentence in Other Info. On `268aaf6d` the seven measures above are drawn when the point is present and, for a tone point, when `hearingLevelDb` returns a level. An SPL or unknown tone point is the parsed-but-not-drawn case. The raw Noah payload view is a different surface. Whether that view counts as Visible is the open question, not a second rule.

## QVR-59 (AC9)

LeBron, 2026-10-14, on QVR-59: HIMSA does not publish names for data types 127 and 128. None of the nine flagged §1.3 rows maps to them, so those rows keep their ticks. No footnote. The filled file does not name 127 or 128. The evidence table links that comment.

Open for LeBron or Thomas: which rows the QVR-59 title calls "C/D", and whether that card changed them. The title's "untick" outcome was not what landed. Do not untick a row from the title.

## Acceptance criteria

1. Copy the confirmed blank template. Compare the stored original with the fixture bytes. The fixture file in git stays unmodified.
2. Tick or leave unticked each of format 100, 200, and 500. Put the one-line reason from the table above in Other Info or the evidence table.
3. Tick or leave unticked Supported and Visible on all seven test rows, after question 1 is recorded.
4. On each Supported row, choose at least one value in all five columns. Use All Below only under the column rule above.
5. Mark each non-Supported row N/A and give the reason.
6. Every tick cites a code path or a named test or fixture, the draft row it came from, and the master short SHA at fill time. A draft answer the code replaces is noted in the evidence table.
7. Re-check T3, T6, T7, Weber, AdditionalMasking, and D1–D5 as in the stale section. Each item that is still open is one limitation sentence in Other Info.
8. Write the Visible rule once, then apply it to every row.
9. Apply the QVR-59 comment. Do not name data types 127 or 128. Do not add a footnote. Link the comment.
10. The completion date is the date the file is actually filled.
11. Deliver the filled `.doc` and a PDF review copy. Add a `.docx` only if Mark overrides Flo's default (question 2). The PDF is the ticked template, not a screenshot of a patient chart.
12. Store both files and the evidence table at the location Mark names (question 3), under a stable name that includes the fill date. Write that path on QVR-60. No PHI, secrets, or account details in the file, the table, or the card.
13. Save the v2 markdown to the durable path and replace the gone path on the card.
14. Bob checks the citations against code. Blackhat checks that the file, PDF, table, and card contain no sensitive content. Flo signs the clinical meaning of each row. LeBron routes.
15. The owner of QVR-65 updates that card to point at the finished file. This work does not edit QVR-65.

## Open questions

| # | Question | Who answers | Default until they do |
| --- | --- | --- | --- |
| 1 | What counts as Visible: the raw Noah tab, or only Quiver's chart and tables? | Mark | Flo: parsed and not drawn means Supported ticked, Visible unticked, noted in Other Info. |
| 2 | Also emit a `.docx`? | Mark | Flo: `.doc` as supplied, plus a PDF. No `.docx`. |
| 3 | Where do the filled file, the PDF, and the evidence table live, and who owns them? | Mark | None. AC12 waits on this. |
| — | Who certifies, dates, and submits to HIMSA? | Mark | Out of scope until Mark names a submitter. |
| — | Which rows does the QVR-59 title call "C/D", and did QVR-59 change them? | LeBron or Thomas | Do not untick from the title. Link LeBron's 2026-10-14 comment. |
| — | Is the tracked `.doc` fixture the blank official template? | Mark | AC1 waits on this. |

## Blockers

- The v2 markdown is not in the repo, and the old path is gone (AC6, AC13).
- Mark has not confirmed the tracked `.doc` is the blank template (AC1).
- Question 1 is open, so Visible cannot be ticked (AC8).
- Question 3 is open, so there is nowhere to store the result (AC12).
- The card is still in Specifying Requirements. This plan does not move it. Mark opens Ready to Plan and, later, Build Plan Approved.

## Out of scope

Code changes. New cards for any gap, including QVR-189 (format 502 Weber and additional masking) and QVR-204 (SPL conversion). Renaming or footnoting data types 127 and 128. Editing QVR-65. Submitting to HIMSA. Re-running the HIMSA record inventory past the checks named above. Opening licensed `.xml`, `.bin`, `.nhax`, or `.nha` files. Reference-equivalent threshold numbers. Rebuilding the missing draft. Patient data, secrets, or account details on the card or in the file.

## Review notes

Bob: citations are `path:line` on `268aaf6d`. The fill re-checks them and stamps the SHA it actually used.

Blackhat: evidence is code paths and test names. The filled `.doc`, the PDF, and the evidence table follow the same rule. No pack values, no patient data, no screenshots of charts, no account details.

Flo: T3, T6, and T7 move to parsed. D5 stays a limitation because SPL is labelled and not converted. The Visible column stays blank until question 1 is answered.
