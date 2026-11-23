---
name: QVR-60 HIMSA support matrix
overview: "Fill the HIMSA Audiogram Data Standard Support Matrix from the v2 draft, checked against master 268aaf6d. The branch holds a working copy. Mark still names the store, confirms the template, and decides the remaining open questions."
todos:
  - id: obtain-draft
    content: Mark names a durable home for the v2 text Flo and LeBron already hold (AC13). Do not rebuild it.
    status: pending
  - id: confirm-template
    content: Mark confirms the blank template. The working copy was made from the tracked fixture (AC1).
    status: pending
  - id: fill-and-evidence
    content: Working copy filled for AC2–AC11 under Mark's Visible rule. AC12 still waits on Mark's store and owner.
    status: pending
  - id: verify-deliverable
    content: Verification checks were run against the working copy during the fill.
    status: completed
  - id: review
    content: Bob, Blackhat, and Flo review. LeBron routes. The QVR-65 owner points that card at the finished file (AC14–AC15).
    status: pending
isProject: false
---

# QVR-60 — Fill the HIMSA Audiogram Data Standard Support Matrix

The card is in Building. The fill is on this branch as a working copy under `docs/research/QVR-60/`, dated 2026-11-19. That folder is outside the operator-docs manifest and is not the durable store. Mark has not named the location or the owner. No Quiver parser, chart, test, or operator-doc change. Gaps stay on QVR-189 and QVR-204.

Base for every `path:line` below: master `268aaf6d` (merge of the QVR-190 parse-cap work, 2026-11-18). The v2 draft was written against `c4f09a15` (2026-10-06) from a Python port of `projectAudgFromHimsa`, not from the TypeScript projector. The fill stamped that same SHA. Where the draft and the TypeScript disagree, the code on that SHA wins and the evidence table notes the change.

Assignee Thomas O'Brien. Reviewers Bob, Blackhat, and Flo. LeBron routes. Mark signs off before anything goes to HIMSA. QVR-59 (Done) blocks this card. This card blocks QVR-65.

## Build

Mark closed the Visible question on 2026-11-19. The rule and the grid are in `docs/research/QVR-60/evidence-2026-11-19.md`. The filled `.doc` and the markdown review copy sit beside it. The PDF review copy was dropped because ingest-guard blocks PDFs. The tracked fixture was not modified. F1 and F2 are unticked. F3 is ticked. T1–T7 are Supported and Visible. Still open, and not guessed: template confirmation, the durable store and owner, a home for the v2 text, whether a `.docx` is also required, and who submits to HIMSA.

Code review R1, at the fill head, asked for one change to the ticks. Transducer Type is All Below on T1–T7. The four curve labels stay in Other Info. Flo's other wording changes are in that same cell: masked thresholds, where ToneNotes appear, the status-marker lane, and format 500 Weber shown before the format 502 limit.

## R1 fold-ins

Reviewed at `eb1881fb`. OK with fold-ins from Blackhat, Bob, and Flo. Later notes from LeBron and Flo are in the same table.

| Id | Where it landed |
| --- | --- |
| BH60P-1 | AC11 and the AC14 check |
| BH60P-2 | One sentence in the AC11 fill step |
| BH60P-3 | Review notes, Blackhat paragraph |
| Flo, QVR-59 C/D | QVR-59 section. Dropped from Open questions. AC9 unchanged |
| Flo, template | Draft and template |
| Flo, draft handover | Draft and template, AC13. Recovery is no longer a blocker |
| Flo, All Below | Five columns, and the Other Info list |
| Flo, speech weighting | Five columns, speech rows |
| Flo, stage line | Opening status. Removed from Blockers |
| Bob 1 | Native formats. Closed by Flo, native formats |
| Bob 2 | Five columns. Closed by Flo, named column values |
| Bob 3 | Visible rule. Removed from Blockers and Review notes |
| Bob 4 | Seven test rows, D1–D6, Open questions |
| Bob 5 | Verification |
| Bob 6 | Licensed pack files, evidence-table source mark |
| LeBron, v2 draft | Draft and template, the row map, D1–D6, AC6 |
| Flo, native formats | Native formats, AC2, Other Info. Removed from Open questions and Blockers |
| Flo, named column values | Five columns. Replaces the draft's Transducer All Below |

## Draft and template

**Draft.** The v2 draft (QVR-60 comment by LeBron, Nov 19) is the source for row labels and defect numbers. LeBron recovered the 14 Oct 2026 FEAT-50 text and posted it on the card. Flo and LeBron hold that text. It is not in the repo. AC6 cites its row keys. AC13 still needs Mark to name a durable home; the fill stores the text there and replaces the gone path on the card. Do not rebuild it, and do not copy its historical box paths, vendor inventory, or pack-derived contents into this plan or into the matrix.

The draft's own gaps, and what this plan does with them: D1–D5 were waiting on a real TypeScript test (the tests named below are that check, at `268aaf6d`). It was not re-checked against later releases (this page is that re-check). Sound-field and binaural symbols were not checked visually (the fill does not treat a visual pass as done). Data types 127 and 128 were unnamed (AC9: do not name them).

**Template.** The tracked fixture is `apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/Audiogram Data Standard Support Matrix.doc`, listed in `HIMSA_13_PACK_LEVEL_FILES` (`manifest.ts:39-44`). It arrived with the QVR-88 pack (`dbdfc93a`) and tests do not parse it. Flo compared it with the July cert-pack copy: the body text matches, the difference is SharePoint metadata on the fixture, and neither copy has ticks or a date, so both look blank. Mark still confirms which file is the blank official template. AC1 copies the confirmed file's bytes and leaves the git fixture unchanged. A re-typed look-alike does not satisfy AC1. The fill may open this one `.doc`.

Row keys in the v2 draft, which match the template's ten rows. Each test row has Supported, Visible, five columns (Signal Output, Signal Type, Presentation Type, Transducer Type, dB Weighting, each of which allows All Below), and Other Info.

| Key | Template row |
| --- | --- |
| F1 | Natively reads format 100 |
| F2 | Natively reads format 200 |
| F3 | Natively reads format 500 |
| T1 | Tone Threshold |
| T2 | Uncomfortable Level |
| T3 | Most Comfortable |
| T4 | Speech Discrimination |
| T5 | Speech Reception Threshold |
| T6 | Speech Most Comfortable |
| T7 | Speech Uncomfortable |

## Licensed pack files

Current rule, until Thomas and Mark confirm Mark's 18 Nov 2026 ruling that Arrow-paid HIMSA material may be used freely: do not open licensed `.xml`, `.bin`, `.nhax`, or `.nha` pack files. Cite them by test or fixture name. The evidence table marks each row as resting on a synthetic stand-in test or on a real pack record. Never write ANSI S3.6, ISO 389-7, or RETSPL numeric values into the matrix, the evidence table, the card, or the comments.

## Ten rows

The fill writes every box in one pass.

### Native formats (AC2)

Flo's ruling: a tick means Quiver reads that native format itself. Leave F1 and F2 unticked. Tick F3 only. HIMSA12 (format 100) and HIMSA53 (format 200) pass through `projectAudgFromHimsa` because their bodies arrive as format 500 XML, not because Quiver decodes format 100 or 200. Other Info states once: "Records first stored in formats 100 and 200 are read once Noah serves them as format 500." If the fill finds a format 100 or 200 body that is not 500 XML reaching the parser, file a new card and leave the box unticked.

What the tests show on `268aaf6d`, which is why those two boxes stay unticked:

| Box | Tests | Tick |
| --- | --- | --- |
| F1 | HIMSA12 (synthetic, inside the 2026-10-14 tally) and HIMSA40 (licensed, outside it) are the format 100 ids. `keeps HIMSA12 as the only in-tally format 100 record while HIMSA40 is outside the tally` runs HIMSA12 through `projectAudgFromHimsa`. The published tally is 1×100 (`himsa13Records.test.ts:810-812`). The body is `HIMSAAudiometricStandard`. There is no format-100 decoder. | Unticked. |
| F2 | HIMSA53 is format 200, licensed, and an active check. `checks all 58 + 3 record payloads and parses HIMSA53 under the 4 MiB parse cap` parses its audiometric XML, and the active-check test runs it through `projectAudgFromHimsa`. There is no format-200 decoder. | Unticked. |
| F3 | `projectAudgFromHimsa` (`audgHimsaProject.ts:39-46`) reads `HIMSAAudiometricStandard` and defaults a missing version to `500`. NOAH ES action reads request `dataFmt=500` (`docs/noah-clinical-measures.md:19-23`). | Ticked. |

The draft at `c4f09a15` already left F1 and F2 unticked and ticked F3, with format 502 read as 500-compatible. That format answer still holds. Format 502 is not its own box. Weber on format 502 is D6, not a reason to untick F3.

### Seven test rows (AC3–AC6)

Titles are the draft keys above, which name the template rows. AC6 cites the draft row (T1–T7 or F1–F3) for each tick.

| Draft row | Measure | HIMSA element | Draft at `c4f09a15` | On `268aaf6d` |
| --- | --- | --- | --- | --- |
| T1 Tone Threshold | Tone threshold | `ToneThresholdAudiogram` | Supported, with D1–D5, and Visible via `toChartSeries` | Supported. `toChartSeries` still draws thresholds. D1, D2, and D4 are fixed; D3 is a re-check; D5 stays a limitation. |
| T2 Uncomfortable Level | Tone UCL | `UncomfortableLevel` | Parsed, not drawn (raw Noah tab only) | Parsed (`audgHimsaProject.ts:65-68`) and drawn as `U` (`audiogram-comfort-series.ts`). Code wins on Visible under the chart-and-table rule. |
| T3 Most Comfortable | Tone MCL | `MostComfortableLevel` | Not read | Parsed by `mapComfortLevels`. Code wins. |
| T4 Speech Discrimination | Speech discrimination | `SpeechDiscriminationAudiogram` | Parsed, not drawn | Parsed (`audgHimsaProject.ts:53-58`) and listed in the speech table. Code wins on Visible under the chart-and-table rule. |
| T5 Speech Reception Threshold | SRT | `SpeechReceptionThresholdAudiogram` | Parsed, not drawn | Parsed (`audgHimsaProject.ts:59-64`) and listed as `srt`. Code wins on Visible under the chart-and-table rule. |
| T6 Speech Most Comfortable | Speech MCL | `SpeechMostComfortableLevel` | Not read | Parsed by `mapComfortLevels`. Code wins. |
| T7 Speech Uncomfortable | Speech UCL | `SpeechUncomfortableLevel` | Not read | Parsed by `mapComfortLevels`. Code wins. |

Parser entry for T3, T6, and T7: `mapComfortLevels` (`audgComfortLevels.ts:24-50`), called from `projectAudgFromHimsa` (`audgHimsaProject.ts:70`). Landed in `2847cc1f`. Evidence today is the synthetic test `QVR-67-AC1: tone MCL, speech MCL, and speech UCL keep conditions and status` in `audgComfortLevels.test.ts`. Mark that row as a synthetic stand-in. The licensed-name test `QVR-67-AC4: licensed comfort names are absent until QVR-88` still expects those short names to be missing, so it is not evidence that a licensed record contains comfort data.

Display entry: `AUDIOGRAM_DISPLAY_KEY_IDS` (`audiogram-display-key.ts:8-23`) and `ALL_ON_AUDIOGRAM_DISPLAY_KEY` (`:47-62`). Tone MCL and tone UCL are plotted only when `hearingLevelDb` returns a finite level inside the chart domain (`audiogram-comfort-series.ts:26-31`). Speech MCL, speech UCL, SRT, speech discrimination, and Weber are rows of `audiogram-speech-table.tsx`. Operator text: `docs/noah-clinical-measures.md:109-123`.

### Five columns on every Supported row (AC4)

Code review R1 replaced the earlier plan ruling that kept All Below off Transducer. AC4 stands. The same code behaviour gets the same answer on every Supported row. Tone rows share one pattern. Speech rows share that pattern except for dB weighting. All Below is used on Signal Type, Presentation Type, and Transducer Type.

| Column | Code | Answer |
| --- | --- | --- |
| Signal output | `classifyStimulusSignalOutput` (`stimulusSignalOutput.ts:60-89`) accepts AirConductor, InsertPhone, BoneConductor, and FreeField, each with left, right, or binaural. | Those classes. A blank token stays unset. Any other token is `OTHER` and is not a ticked class. |
| Signal type | Not classified. The raw conditions object is kept (`audgSectionMap.ts:158`, `:224`). | All Below. |
| Presentation type | Same as signal type. | All Below. |
| Transducer type | `StimulusTransducerType` is not read to set any field. `classifyStimulusSignalOutput` derives headphone, insert, bone, or sound field from the signal-output token (`stimulusSignalOutput.ts:14-19` and `:60-89`). The raw conditions may still keep the model, the same kept-not-interpreted pattern as signal type and presentation type. | All Below. The four labels are one Other Info sentence, not ticked model names. |
| dB weighting, tone rows | `readStimulusDbWeighting` (`stimulusSignalOutput.ts:113-128`). Absent means `hl`. The token `spl` is stored and withheld from the chart. Any other token is `unknown`. | HL, SPL, and Unknown. |
| dB weighting, speech rows | Speech points have no unit field. | Unknown. HL is not ticked. |

Other Info states once: All Below on signal type and presentation type means accepted and kept, not interpreted. It also states once that the transducer model is not read and that Quiver labels each curve from Signal Output. Other Info also states that speech levels are not unit-checked. A row that is not Supported is N/A with the reason (AC5). F1 and F2 are that case: not parsed as that native format.

## Stale draft versus `268aaf6d`

The card's AC7 names D1–D5. The v2 draft also defines D6. The fill re-checks all six. The draft said NR (NoResponse) was already handled; `isNoResponseStatus` still treats it as a no-response marker, so it is not a new limitation.

**T3, T6, T7.** The draft said these were not read. `mapComfortLevels` parses them. The QVR-67-AC1 test locks conditions and status. Supported follows the code. Visible follows the one rule in the next section.

**D6, Weber, AdditionalMasking, and SupplementaryData.** The draft said all three were ignored and only on the raw display. Weber and additional masking are now read. `mapWeberAndAdditionalMasking` (`audgWeberMasking.ts:183`), called at `audgHimsaProject.ts:72`. Synthetic coverage is `audgWeberMasking.test.ts` (landed in `3d09bb1c`). Weber is a column in the speech table. Additional masking is listed under that table when the masking entry is on (`audiogram-speech-table.tsx:150-154`; `docs/noah-clinical-measures.md:117`). Other Info mentions both. Limitation: the three format 502 value checks HIMSA42, HIMSA43, and HIMSA50 stay `parked` (`himsa13Records.test.ts:1053-1058`). While parked, that test expects `weber` and `additionalMasking` to be absent. QVR-189 tracks the format 502 element shape. Do not copy parked expected points into the matrix. Mark the Weber rows that rest on `audgWeberMasking.test.ts` as synthetic stand-ins, and mark HIMSA42, HIMSA43, and HIMSA50 as real pack records whose checks are parked.

SupplementaryData was re-checked at the fill. `keeps SupplementaryData text off the parsed object` in `audgWeberMasking.test.ts` still asserts the text is absent from the projection. Other Info says SupplementaryData is not retained on the parsed audiogram.

| Id | What the draft meant | Who fixed it | Reading on `268aaf6d` | Other Info |
| --- | --- | --- | --- | --- |
| D1 | AirConductor thresholds classified `OTHER`, not AC, and dropped from the Bullseye and Arrow Speech Index extracts. The draft named `stimulusOutputFromAudMeasurementConditions`. | QVR-69 (`52f024fb`). That helper is gone. `classifyStimulusSignalOutput` maps AirConductor to AC and headphone (`stimulusSignalOutput.test.ts`). | Looks fixed. The manifest still records which tokens the old classifier missed. `himsa13Records.test.ts` pins the corrected output. | No limitation if the re-check agrees. |
| D2 | FreeField became `OTHER` and was drawn with AC symbols. | QVR-69. FreeField maps to SF and sound field (`stimulusSignalOutput.test.ts`, `audgStimulusCharacterization.test.ts`). | Looks fixed. | No limitation if the re-check agrees. |
| D3 | Binaural outputs got `earSide` unknown. | QVR-69 is the card that owns binaural on the one `AudgDataV1`. | Passed at the fill. `classifiedToneEar` takes the classifier ear, then `audgEarSideFromHimsaText`, which returns binaural for the word Binaural. `earFromHimsaSide` still maps that word to the fallback ear (`audgSectionMap.ts:44`) and is not that path. The manifest test asserts no record still carries the label D3 (`himsa13Records.test.ts:833`). | No limitation. |
| D4 | CouldNotTest, DidNotTest, and NotMeasurable plotted as real thresholds. | QVR-70. | Looks fixed. They stay off Bullseye and the Arrow Speech Index. `d4TonePointStatusCharacterization.test.ts` and the active D4 rows in `HIMSA_13_LICENSED_VALUE_CHECKS`. | No limitation if the re-check agrees. |
| D5 | SPL weighting not converted and not flagged. | QVR-71 (`f747defd`) flags it and withholds it. QVR-75 (`35bb51bc`) removed conversion. QVR-204 parks conversion. | Open as conversion. Code wins on the flag: `hearingLevelDb` (`audgDataV1.ts:210-227`) withholds `spl` and `unknown`. The chart stays dB HL. `docs/noah-clinical-measures.md:121-123`. HIMSA40's active check is the format 100 weighting check. | Limitation: SPL is recognized, labelled, and left off the dB HL chart. It is not converted. |
| D6 | Weber, AdditionalMasking, and SupplementaryData ignored. | QVR-72 reads Weber and additional masking (`3d09bb1c`). | Weber and additional masking are read and shown, with the parked format 502 checks on QVR-189. SupplementaryData is the re-check above. | Weber and additional masking, plus the QVR-189 limitation. SupplementaryData only if it is still omitted. |

## Visible rule (AC8)

Mark closed this on 2026-11-19. A field is ticked Visible only when Quiver renders it on the clinical audiogram view, `AudiogramChart` or `AudiogramSpeechTable`, under the default all-on display key. The CDR Noah tab and the raw XML inspector do not count. Parsed and not rendered is Supported ticked and Visible unticked, with one Other Info sentence. The fill applied that rule in one pass. Every Visible box is answered.

On `268aaf6d` the seven measures are drawn when the point is present and, for a tone point, when `hearingLevelDb` returns a level, so T1–T7 are Supported and Visible. An SPL or unknown tone point stays off the dB HL chart inside a row that is otherwise drawn. ToneNotes render beside the chart, not inside those two components, so they stay in Other Info. The frequencies used for tone averages and per-point masking levels are parsed and not drawn there. Format 502 Weber and nested additional masking are not parsed yet (QVR-189).

## QVR-59 (AC9)

LeBron, 2026-10-14, on QVR-59: HIMSA does not publish names for data types 127 and 128. None of the nine flagged §1.3 rows maps to them, so those rows keep their ticks. No footnote. The filled file does not name 127 or 128. The evidence table links that comment. LeBron has since confirmed that QVR-59 changed no rows. "C/D" is a stale v1 label. AC9 stands as written. The draft's gap that those names were unknown is closed by this outcome.

## Acceptance criteria

1. Copy the blank template Mark confirms. The repo fixture and the July cert-pack copy have the same body text and neither has ticks or a date. Compare the stored original with that file's bytes. The fixture file in git stays unmodified.
2. Leave F1 and F2 unticked. Tick F3. Put Flo's one-line reason in Other Info. A format 100 or 200 body that is not 500 XML becomes a new card and does not tick the box.
3. Tick or leave unticked Supported and Visible on T1–T7 in the same pass, under the Visible rule above. The draft's "not read" on T3, T6, and T7 is replaced by the code.
4. On each Supported row, choose a value in all five columns, using the table above. All Below is used for signal type, presentation type, and transducer type. Name the signal-output and dB-weighting values the code classifies. The transducer labels go in Other Info.
5. Mark F1, F2, and any other non-Supported row N/A and give the reason.
6. Every tick cites a code path or a named test or fixture, the v2 draft row (F1–F3 or T1–T7), and the master short SHA at fill time. A draft answer the code replaces is noted. The evidence table marks synthetic stand-in versus real pack record.
7. Re-check T3, T6, T7, Weber, AdditionalMasking, SupplementaryData, and D1–D6 as in the stale section. The card names D1–D5; the draft also defines D6. Each item that is still open is one limitation sentence in Other Info.
8. Apply Mark's Visible rule to every row in a single pass. The question is closed.
9. Apply the QVR-59 comment. Do not name data types 127 or 128. Do not add a footnote. Link the comment. Leave every existing tick as it is.
10. The completion date is the date the file is actually filled.
11. Open and fill the template with macros off, and confirm the saved copy has no macro project and no added embedded objects. Deliver the filled `.doc` and a markdown review copy at `docs/research/QVR-60/audiogram-data-standard-support-matrix-2026-11-19.md`. The PDF review copy was dropped because ingest-guard blocks PDFs. Add a `.docx` only if Mark overrides Flo's default (question 2). Before storing or sending, accept all changes, remove comments, and clear document properties on the `.doc`: author, last saved by, company, edit time, revision count, template path, and local path. The review copy is the ticked template, not a screenshot of a patient chart.
12. Store the files and the evidence table at the location Mark names (question 3), under a stable name that includes the fill date. Write that path on QVR-60. No patient data, secrets, or account details in the file, the table, or the card.
13. Mark names a durable home for the v2 text Flo and LeBron hold. Save it there and replace the gone path on the card. Do not rebuild the draft.
14. Bob checks the citations against code. Blackhat checks that the `.doc`, the markdown review copy, the evidence table, and the card contain no patient data, secrets, account details, or chart screenshots, and that the AC11 metadata clear and the macro check were done. The PDF review copy was dropped because ingest-guard blocks PDFs. Flo signs the clinical meaning of each row. LeBron routes.
15. The owner of QVR-65 updates that card to point at the finished file. This work does not edit QVR-65.

## Verification

Run against the working copy during the fill. A miss would have failed the fill.

- The tracked fixture bytes are unchanged. The filled file is a separate copy.
- The ticked grid read back from the `.doc` matches the evidence table, including Supported, Visible, the five column choices, and the unticked F1 and F2 rows.
- Every cited `path:line` resolves at `268aaf6d`.
- A content scan of the `.doc`, the markdown review copy, and the evidence table found no patient data, secrets, account details, or patient or account identifiers. Author, last saved by, company, template name, edit time, and revision count are clear. No macro stream. Embedded object count stayed 0. The PDF review copy was dropped because ingest-guard blocks PDFs.

## Open questions

| Question | Who answers | What the fill does until then |
| --- | --- | --- |
| Visible rule (question 1) | Closed by Mark, 2026-11-19 | Chart or speech table under the all-on key. Applied in the fill. |
| Also emit a `.docx`? (question 2) | Mark | `.doc` as supplied, plus the markdown review copy. The PDF was dropped because ingest-guard blocks PDFs. |
| Where the filled file, the markdown review copy, and the evidence table live, and who owns them (question 3) | Mark | AC12 waits on the path. The PDF was dropped because ingest-guard blocks PDFs. |
| Where the v2 draft text lives (AC13) | Mark | Flo and LeBron hold the text. Citations use the card comment until the file is stored. |
| Is the tracked `.doc` the blank official template? Both copies look blank. | Mark | AC1 copies the file he confirms. |
| Who certifies, dates, and submits to HIMSA? | Mark | Out of scope until he names a submitter. |
| Confirm the 18 Nov 2026 ruling that Arrow-paid HIMSA material may be used freely | Thomas and Mark | The fill does not open licensed `.xml`, `.bin`, `.nhax`, or `.nha` files. |

## Blockers

- Mark names the storage location and owner (question 3). The branch working copy is not that store.
- Mark confirms the blank template (AC1). The working copy was made from the tracked fixture, which looks blank.
- Mark names a durable home for the v2 text (AC13).
- Mark decides whether a `.docx` is also required (question 2). This fill does not add one.
- Mark names who certifies, dates, and submits to HIMSA.

## Out of scope

Code changes. New cards for any gap, including QVR-189 (format 502 Weber and additional masking) and QVR-204 (SPL conversion). Renaming or footnoting data types 127 and 128. Editing QVR-65. Submitting to HIMSA. Re-running the HIMSA record inventory past the checks named above. Rebuilding the v2 draft. Copying the draft's box paths or vendor inventory into the matrix. ANSI S3.6, ISO 389-7, or RETSPL numeric values. Patient data, secrets, account details, or chart screenshots on the card or in the file.

## Review notes

Bob: citations are `path:line` on `268aaf6d`. The fill re-checks them and stamps the SHA it actually used. The verification section is the end check. Flo's two rulings close findings 1 and 2.

Blackhat: the filled `.doc`, the markdown review copy, the evidence table, and the card contain no patient data, secrets, account details, or chart screenshots. The AC11 clear covers comments and document properties on the `.doc`. The PDF review copy was dropped because ingest-guard blocks PDFs.

Flo: F1 and F2 stay unticked. F3 is ticked. T3, T6, and T7 are parsed. D5 stays a limitation because SPL is labelled and not converted. Signal type, presentation type, and transducer type are All Below. Speech-row dB weighting is Unknown. Mark later closed the Visible rule, and the fill uses that ruling. Code review R1 put All Below back on Transducer after the evidence showed the model column is not read.
