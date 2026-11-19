---
name: QVR-189 format 502 Weber masking
overview: "Teach the existing Weber and additional-masking projection the format 502 element shape, un-park HIMSA42, HIMSA43, and HIMSA50 against the literals already in the test, and add KUDUwave and MedRx additional-masking checks once Flo supplies those literals. Plan only."
todos:
  - id: weber-502
    content: Format 502 WeberPoints shape, PointStatus map, and unrecognized-shape diagnostic (AC3–AC5, R1).
    status: pending
  - id: masking-502
    content: Nested AdditionalMaskingPoint, Normal-only listing, tone maskingLevelDb unchanged (AC6–AC7, R2).
    status: pending
  - id: licensed-checks
    content: Un-park HIMSA42/43/50 and add the KUDUwave and MedRx literals Flo supplies (AC1–AC2, R3).
    status: pending
  - id: docs
    content: Describe both shapes in the clinical-measures page and the operator-docs copy (AC8).
    status: pending
  - id: qvr60-handoff
    content: Leave feat/QVR-60 untouched; name the T1 Other Info sentence Thomas removes after this merges (AC9).
    status: pending
isProject: false
---

# QVR-189 — Format 502 Weber and additional masking

Plan only. This commit adds this file and nothing else. No parser, test, doc, or matrix edit in this commit.

Base: master `268aaf6d` (merge of the QVR-190 parse-cap work). Every `path:line` below was read on that commit. There is no `docs/research/QVR-189.md`. The mapper landed in `3d09bb1c` (QVR-72). The parked-set pin landed in `79b3b13b` (QVR-88).

The card is in Specifying Requirements. Flo owns the spec. Reviewers are Bob and Blackhat. This page maps her acceptance criteria and rulings R1–R4 onto the code. It does not reopen QVR-72.

No guessed value is stored. A missing tree stays missing. A tree that is not one of the two known shapes is omitted, and the diagnostic names the field and a closed shape label only.

## Where the code is today

`projectAudgFromHimsa` (`audgHimsaProject.ts:39`) calls `mapWeberAndAdditionalMasking(std, onUnrecognized)` at line 72 and copies a present `weber` or `additionalMasking` onto the audiogram at lines 111–114. That is the only call. NOAH ES reaches it through `buildMeasureCaptureFromClinicalAction` (`noahEsActionProject.ts:34`). Suno passes `warnUnrecognized` (`sunoPatientMeasureProjections.ts:95-97`), which logs `CDR NOAH unrecognized ${field} token=${token}`.

`mapWeber` (`audgWeberMasking.ts:110-134`) reads `std.Weber ?? std.weber` and nothing else. Inside that section, `weberPointList` (`:103-108`) accepts `TonePoints`, `WeberPoint`, or `WeberPoints`. Lateralization comes from `WeberValue`, then `WeberLocation`, then `Lateralization` (`firstLateralization`, `:60-64`). `PointStatus` is not read. An unrecognized token becomes `unknown` and is not reported (`:12-14`, and `lateralizationFromToken` at `:54-58`). The format 500 table (`:22-28`) maps left, right, center, midline, and middle.

`mapAdditionalMasking` (`:165-181`) reads `std.AdditionalMasking ?? std.additionalMasking`. A point needs `MaskingLevel` or `MaskingDBLevel` (`:155-162`). `AdditionalMaskingLevel` is not read.

Tone-point `maskingLevelDb` is set in `mapTonePointsFromHimsa` from `MaskingLevel ?? MaskingDBLevel` (`audgSectionMap.ts:94`). A speech point does the same (`:178`). Those functions do not look at `AdditionalMaskingPoint`.

The stored model is already the right shape. `AudgWeberLateralization` is `left | right | midline | unknown` (`audgDataV1.ts:98`). A Weber point is frequency plus lateralization (`:100-103`). There is no stimulus-level field. An additional-masking point is frequency, `maskingLevelDb`, and optional ear, stimulus, and transducer (`:116-122`). There is no status field. Do not add either field. QVR-212, which this card blocks, is the follow-up for first-class "can't tell which side" and "no response".

`AudiogramSpeechTable` already lists Weber on the binaural row and labels `unknown` as "Unknown" (`audiogram-speech-table.tsx:17-22` and `:106-112`). Additional masking is a line under the table when the masking entry is on (`:150-154`). Neither collection is drawn on the chart. This card does not change that listing.

The XML parser forces `WeberPoint`, `WeberPoints`, and `AdditionalMasking` to arrays (`sunoNoahXmlDecode.ts:55-57`). `AdditionalMaskingPoint` is not in that list. Leave the parser config alone. The mapper already wraps a single object with `asArray`.

## Shape detection

Decide from element names on `std`. Do not branch on `@Version`. Format 500 and format 502 can both carry `@Version`, and a missing version already defaults to `500` (`audgHimsaProject.ts:46`). A format 500 record must not start reading format 502 names, and a format 502 record must not need a wrapping `Weber` or a `WeberValue`.

### Weber

1. Neither `Weber`/`weber` nor top-level `WeberPoints`: no `weber`, no diagnostic. A format 502 record with no `WeberPoints` stays in this case.
2. `Weber` or `weber` is present and top-level `WeberPoints` is absent: format 500, unchanged. That includes `<Weber><WeberPoints>` with `WeberValue`, which `audgWeberMasking.test.ts` already projects. `PointStatus` on that path is ignored, so a format 500 point whose only side token is `PointStatus` does not become left, right, or midline.
3. Top-level `WeberPoints` is present and `Weber`/`weber` is absent: format 502 when the children are `WeberPoint` records read by `PointStatus`. The section lives on `std.WeberPoints`, not under `std.Weber`. `StimulusLevel` is dropped. Ear stays `binaural`. Transducer still comes from that section's `AudMeasurementConditions` through the existing classifier.
4. Anything else that is present: both keys, or a top-level `WeberPoints` tree that is not `WeberPoint` plus `PointStatus`. Omit `weber`. Diagnostic below. No points are invented.

`PointStatus` uses its own map, not the format 500 table. Whole token, trimmed, case-insensitive: `Left` → `left`, `Right` → `right`, `Center` → `midline`. Every other token, including `AudibleButCantTellWhichSide`, `NoResponse`, `middle`, and `midline`, stores `unknown`. R1: this map stands. The speech table already shows that value as "Unknown". Do not add enum members.

### Additional masking

1. No top-level `AdditionalMasking`/`additionalMasking`, and no `AdditionalMaskingPoint` under the two parents below: no `additionalMasking`, no diagnostic.
2. The top-level key only: format 500, unchanged. Level stays `MaskingLevel` or `MaskingDBLevel`. `AdditionalMaskingLevel` is not read on this path.
3. Nested `AdditionalMaskingPoint` only: format 502. Walk only `ToneThresholdAudiogram` → `TonePoints` → `AdditionalMaskingPoint`, and `SpeechDiscriminationAudiogram` → `SpeechDiscriminationPoints` → `AdditionalMaskingPoint`. Do not walk speech reception, uncomfortable level, comfortable level, or `SupplementaryData`.
4. Both the top-level key and a nested point, or an `AdditionalMaskingPoint` whose only parent is outside those two sections: omit `additionalMasking` and use the unrecognized diagnostic. Do not merge the two shapes.

A format 502 point takes `AdditionalMaskingLevel` as `maskingLevelDb`. Frequency is the parent point's `StimulusFrequency`. Ear, stimulus, and transducer come from the parent section's `AudMeasurementConditions`, through the same classifier `maskerFields` uses today. The nested element is not copied onto the tone point or the speech point. `mapTonePointsFromHimsa` and `mapSpeechPoint` stay as they are, so a tone point's `maskingLevelDb` still comes only from `MaskingLevel` or `MaskingDBLevel`. Additional masking remains the sibling array on `AudgDataV1`.

R2: list a nested point only when `AdditionalMaskingPointStatus` is the whole token `Normal` (trim, case-insensitive). A missing status, a blank status, and the other named statuses (AlwaysResponse, NotMeasurable, CouldNotTest, NoResponse, DidNotTest) are omitted. One diagnostic carries the count of omitted points. The status is not stored on the model. If the HIMSA42 sample point already named in the test is not `Normal`, stop. Do not change the literal, do not list that point, and flag it for Flo in the implementation report. The assertion compares that one token to `Normal`, so a failure does not dump the record.

A known shape that yields no points is omitted with no unrecognized diagnostic, matching today's empty format 500 section. The R2 count is still emitted when omitted points exist and the listed set is empty.

`SupplementaryData` is never copied. The existing tests that require it to stay off the parsed object remain.

## Diagnostic

Keep the one `onUnrecognized` callback. Add a shape event beside the existing stimulus event (`UnrecognizedTokenLog` at `stimulusSignalOutput.ts:32-35`):

- `field`: `Weber` or `AdditionalMasking`
- `shape`: `unrecognized` or `non-normal-status`
- `omittedCount`: present only for `non-normal-status`, and only when the count is greater than zero

Those three are the whole event. `shape` is a constant in code, not a string taken from the document. `warnUnrecognized` logs field, shape, and the count. It does not log a token for a shape event, and it does not log a frequency, a level, a status word, an element body, or a patient field. Stimulus warnings stay `field` plus `token`. An unrecognized Weber lateralization on the format 500 path is still not reported.

A synthetic test plants a marker string in the fixture and asserts the callback argument equals that fixed object and that the logged line does not contain the marker.

## Licensed checks

`HIMSA_13_LICENSED_VALUE_CHECKS` parks three rows (`manifest.ts:916-974`): HIMSA42 (Format502AudSample), HIMSA43 (GSI Suite 2.11), and HIMSA50 (OtoAccess2.2). The pin expects exactly those three ids (`himsa13Records.test.ts:1053-1058`). The spec object in the next test (`:1061-1132`) already holds the literals, taken from Format502AudSample.docx, GSI Suite 2.11.docx, and OtoAccess2.2.docx. While the rows are parked, that test expects `weber` and `additionalMasking` to be absent, so the pin fails as soon as the parser starts filling them.

AC1 and AC2:

- Set those three rows to `status: 'active'` and drop the `defect` text.
- Change the pin to an empty list. Parking any id, including these three, fails it.
- Give each id a runner in `ACTIVE_LICENSED_VALUE_RUNNERS`. The runner projects the licensed record through the existing helper and asserts the spec object: HIMSA42 `weber` equals the literal and `additionalMasking` contains the named sample; HIMSA43 and HIMSA50 `weber` equal the literal and `additionalMasking` is absent. The active loop at `:1016` only checks that a runner exists and that a projection comes back, so the value assertions have to live in the runners.
- Keep one copy of the literals. Do not retype them into this plan or into a second object.

AC3: every current test in `audgWeberMasking.test.ts` stays green, including the format 500 `<Weber>` / `<AdditionalMasking>` cases and `<Weber><WeberPoints>` with `WeberValue`. Add synthetic cases on that file for the format 502 Weber map, the ignored `PointStatus` on a format 500 point, a format 502 document with no wrapping `Weber`, the unrecognized-shape callback, nested additional masking that does not change tone `maskingLevelDb`, a non-Normal point omitted with a count, and a document with neither tree. `audgWeberMasking.ts` is in the per-file coverage list (`audiogramDisplayKeyBoundary.test.ts:96-97`). The new branches need tests so that bar still holds.

AC7: other licensed format 502 rows stay active and their current runners stay green. HIMSA45 (KUDUwave 1.2.0.0) and HIMSA47 (MedRx Studio 1.3) are already active (`manifest.ts:939` and `:947`). For every licensed format 502 record, assert from the parsed document, without printing it: no `WeberPoints` means `weber` is absent; no top-level `AdditionalMasking` and no `AdditionalMaskingPoint` under the two parents means `additionalMasking` is absent. Do not invent either collection.

R3: extend the HIMSA45 and HIMSA47 runners with additional-masking checks under the R2 rule. The literals are not in the repo. Flo supplies them from the licensed vendor reports already named as those rows' sources: `KUDUwaveNoahModule1.2.0.0.docx` and `MedRx Studio 1.3.docx`. The builder does not open those reports, and does not open any licensed `.xml`, `.bin`, `.nhax`, `.nha`, or `.docx` to invent a number. Existing threshold assertions on those two runners stay. A point Flo names that is not `Normal` is omitted, and the check must expect that omission rather than a listed level.

## Docs

AC8: in `docs/noah-clinical-measures.md`, the format 500 bullets (`:49-50`) and the projection paragraph (`:117`) name both shapes. Format 500 is `Weber` with `WeberValue`, `WeberLocation`, and `Lateralization`, plus top-level `AdditionalMasking`. Format 502 is top-level `WeberPoints` / `WeberPoint` / `PointStatus`, plus nested `AdditionalMaskingPoint` / `AdditionalMaskingLevel`. Keep the sentences that neither collection is scored or drawn, and that Weber and additional masking appear in the table under the chart. Say that a non-Normal additional-masking point is left out. Do not add a pack value, a patient field, or a link to a repo-only path.

Run `pnpm updocs` so `apps/api/content/operator-docs/noah-clinical-measures.md` is the same page. Extend the copy check in `audiogramDisplayKeyBoundary.test.ts:114-129` so both files mention the format 500 names and the format 502 names.

## QVR-60 (AC9)

PR 163 (`feat/QVR-60`) is open and not merged. Its matrix is a working copy on that branch under `docs/research/QVR-60/`, not on master. T1 Other Info says format 502 Weber and nested additional masking are not parsed yet, and the evidence note says HIMSA42, HIMSA43, and HIMSA50 stay parked and expect those fields absent.

This branch does not edit `feat/QVR-60`, the `.doc`, the PDF, or the evidence file. After this fix is on master, Thomas removes that limitation from T1 Other Info and from the evidence D6 row on the QVR-60 branch. If that matrix is rewritten before then, the limitation is not written. AC9 is that handoff. It is not a second copy of the matrix on this branch.

## Backfill (R4)

No new backfill path. Stored audiograms are rewritten by `runClinicalMeasuresBackfill` (`CdrHarvestService.ts:545`), which re-projects through the same builder and skips an unchanged audiogram (`:1182`). The summary already counts a weber-only or masking-only row that did not exist before (`audgBackfillAccounting.ts:154-158` and `:216-227`). A format 502 row that already has tone points is an update, not one of those create counters. Mark decides when that run happens after release. Until it runs, rows already stored keep the empty fields.

## Tests to run

`audgWeberMasking.test.ts`, `himsa13Records.test.ts`, and `audiogramDisplayKeyBoundary.test.ts`. The licensed suite is the check that HIMSA42, HIMSA43, and HIMSA50 match the literals and that the other active rows stay green. Do not print a licensed document in the output that gets committed or posted.

## Open questions

| Question | Owner | Until it is answered |
| --- | --- | --- |
| The KUDUwave and MedRx additional-masking spec literals (R3) | Flo | Parser work can land. The two new assertions cannot. Do not invent the values. |
| When the existing clinical-measures backfill runs after release (R4) | Mark | This card does not run it and does not add a path. |

Conditional stop, not an open question yet: if the HIMSA42 sample point is not `Normal`, the builder stops and flags Flo. R2 already says what happens then.

## Risks

- Reusing the format 500 lateralization table for `PointStatus` would turn `middle` into midline. The 502 map is only Left, Right, and Center.
- Adding `AdditionalMaskingPoint` to the parser's array list would change every document's parse shape. The mapper wraps one object locally instead.
- A record that contains both shapes could be merged into a plausible wrong list. Both shapes omit the collection.
- A non-Normal level is hidden on purpose. The HIMSA42 stop exists so that hide cannot swallow the named sample quietly.
- Clinicians do not see the new values on rows already stored until Mark runs the existing backfill.
- The QVR-60 matrix still describes the gap until Thomas edits that branch. Submitting it unchanged would report a limitation this card removes.

## Out of scope

Drawing or listing changes. Scoring on Bullseye or the Arrow Speech Index. Parsing `SupplementaryData`. `StimulusLevel` on a Weber point, or status and stimulus-level fields on `AudgAdditionalMaskingPointV1` (QVR-212). A new backfill, and running the existing one. QVR-190. Reopening QVR-72. Editing `feat/QVR-60` or filling the matrix here. Changing `sunoNoahXmlDecode.ts`, the ingest-guard allowlist, CI, or required checks. ANSI, ISO, or RETSPL reference numbers, pack values, and the spec literals themselves: they stay in the test, not in this plan.
