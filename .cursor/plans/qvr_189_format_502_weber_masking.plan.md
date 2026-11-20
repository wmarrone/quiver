---
name: QVR-189 format 502 Weber masking
overview: "Teach the existing Weber and additional-masking projection the format 502 element shape, and un-park HIMSA42, HIMSA43, and HIMSA50 against the literals already in the test. KUDUwave and MedRx spec-literal assertions wait on a follow-up card. Plan only."
todos:
  - id: weber-502
    content: Format 502 WeberPoints shape, PointStatus map, and unrecognized-shape diagnostic (AC3–AC5, R1).
    status: pending
  - id: masking-502
    content: Nested AdditionalMaskingPoint under the two walked parents, whole-collection omit for any other parent, Normal-only listing (AC6–AC7, R2).
    status: pending
  - id: licensed-checks
    content: Confirm PointStatus, keep a classified transducer on the literal, and un-park HIMSA42/43/50 (AC1–AC2).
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

Plan only. Implementation is a later change. This commit edits this file and nothing else.

Base: master `268aaf6d` (merge of the QVR-190 parse-cap work). Every `path:line` below was read on that commit. There is no `docs/research/QVR-189.md`. The mapper landed in `3d09bb1c` (QVR-72). The parked-set pin landed in `79b3b13b` (QVR-88).

The card is in Reviewing Build Plan. Plan review R1 (Flo, Bob, Blackhat) approved with the fold-ins below. Flo owns the spec. Reviewers are Bob and Blackhat. This page maps her acceptance criteria and rulings R1–R4 onto the code. It does not reopen QVR-72.

No guessed value is stored. A missing tree stays missing. A tree that is not one of the two known shapes is omitted, and the diagnostic names the field and a closed shape label only.

## Where the code is today

`projectAudgFromHimsa` (`audgHimsaProject.ts:39`) calls `mapWeberAndAdditionalMasking(std, onUnrecognized)` at line 72 and copies a present `weber` or `additionalMasking` onto the audiogram at lines 111–114. That is the only call. Suno and NOAH ES both reach it through `buildMeasureCaptureFromClinicalAction`. NOAH ES calls that builder at `noahEsActionProject.ts:34`. Suno passes `warnUnrecognized` (`sunoPatientMeasureProjections.ts:95-97`), which today logs `CDR NOAH unrecognized ${field} token=${token}`. The stimulus-token branch of that line stays as it is.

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
3. Top-level `WeberPoints` is present and `Weber`/`weber` is absent: format 502 when the children are `WeberPoint` records read by `PointStatus`. The section lives on `std.WeberPoints`, not under `std.Weber`. `StimulusLevel` is dropped. Ear stays `binaural`. Transducer is classified from that section's Signal Output the same way format 500 does: `classifyStimulusSignalOutput` on `AudMeasurementConditions`, and the first classified transducer is kept (`audgWeberMasking.ts:120-124`). If the section classifies one, the projected `weber` keeps `transducer`. Do not drop the field so the object matches today's literal, which has no transducer.
4. Anything else that is present: both keys, or a top-level `WeberPoints` tree that is not `WeberPoint` plus `PointStatus`. Omit `weber`. Diagnostic below. No points are invented. When the document also mixes the additional-masking shapes, omit that collection too. The first-failing synthetic test is `omits weber and additionalMasking when format 500 and format 502 trees are both present`.

`PointStatus` uses its own map. Do not reuse the format 500 table (`audgWeberMasking.ts:22-28`), which also maps `middle` and `midline`. Whole token, trimmed, case-insensitive: `Left` → `left`, `Right` → `right`, `Center` → `midline`. Every other token, including `AudibleButCantTellWhichSide`, `NoResponse`, `middle`, and `midline`, stores `unknown`. R1: this map stands. The speech table already shows that value as "Unknown". Do not add enum members.

Before any other coding, Thomas confirms on the licensed HIMSA42, HIMSA43, and HIMSA50 records that `Left`, `Right`, and `Center` live in `PointStatus` and that no separate laterality element carries the side. If another field carries it, stop and flag Flo. This plan does not record what those records contain.

### Additional masking

1. No top-level `AdditionalMasking`/`additionalMasking`, and no `AdditionalMaskingPoint` under any audiogram section below: no `additionalMasking`, no diagnostic.
2. The top-level key only: format 500, unchanged. Level stays `MaskingLevel` or `MaskingDBLevel`. `AdditionalMaskingLevel` is not read on this path.
3. Nested `AdditionalMaskingPoint` only, and every such point sits under a walked parent: format 502. The walked parents are `ToneThresholdAudiogram` → `TonePoints` → `AdditionalMaskingPoint`, and `SpeechDiscriminationAudiogram` → `SpeechDiscriminationPoints` → `AdditionalMaskingPoint`.
4. Any `AdditionalMaskingPoint` under an unwalked parent, any mix of the top-level key and a nested point, or a nested point outside both walked parents: omit the whole `additionalMasking` collection and emit the unrecognized diagnostic. Do not list the walked-parent points and drop the others. Unwalked parents are `SpeechReceptionThresholdAudiogram`, `UncomfortableLevel`, `MostComfortableLevel`, `SpeechMostComfortableLevel`, and `SpeechUncomfortableLevel`. `SupplementaryData` stays unread and is not scanned.

The named synthetic test for case 4 is `omits additionalMasking when a nested point also sits under an unwalked parent` in `audgWeberMasking.test.ts`. The fixture has a Normal nested point under a tone threshold and another nested point under speech reception. It asserts the collection is absent, the diagnostic is `{ field: 'AdditionalMasking', shape: 'unrecognized' }`, and the tone point's `maskingLevelDb` is unchanged. Add it before the mapper change. Today's mapper fails it by listing the tone point and ignoring the speech-reception point.

A format 502 point takes `AdditionalMaskingLevel` as `maskingLevelDb`. Frequency is the parent point's `StimulusFrequency`. Ear, stimulus, and transducer come from the parent section's `AudMeasurementConditions`, through the same classifier `maskerFields` uses today. The nested element is not copied onto the tone point or the speech point. `mapTonePointsFromHimsa` and `mapSpeechPoint` stay as they are, so a tone point's `maskingLevelDb` still comes only from `MaskingLevel` or `MaskingDBLevel`. Additional masking remains the sibling array on `AudgDataV1`.

R2: list a nested point only when `AdditionalMaskingPointStatus` is the whole token `Normal` (trim, case-insensitive). A missing status, a blank status, and the other named statuses (AlwaysResponse, NotMeasurable, CouldNotTest, NoResponse, DidNotTest) are omitted. One diagnostic carries the count of omitted points. The status is not stored on the model. If the HIMSA42 sample point already named in the test is not `Normal`, stop. Do not change the literal, do not list that point, and flag it for Flo in the implementation report. The assertion compares that one token to `Normal`, so a failure does not dump the record.

A known shape that yields no points is omitted with no unrecognized diagnostic, matching today's empty format 500 section. The R2 count is still emitted when omitted points exist and the listed set is empty.

`SupplementaryData` is never copied. The existing tests that require it to stay off the parsed object remain.

## Diagnostic

Replace `UnrecognizedTokenLog` (`stimulusSignalOutput.ts:32-35`) with a discriminated union on `field`, so a shape event has no `token` property:

- Token variant, unchanged: `field` is `StimulusSignalOutput` or `StimulusdBWeighting`, and `token` is a string.
- Shape variant: `field` is `Weber` or `AdditionalMasking`, `shape` is `unrecognized` or `non-normal-status`, and `omittedCount` is an optional number only for `non-normal-status` when the count is greater than zero.

`shape` is a constant in code, not a string taken from the document. Callers that pass `{ field, token }` stay on the token variant. A reader that assumes every event has `token` narrows on `field` first.

`warnUnrecognized` (`sunoPatientMeasureProjections.ts:95-97`) branches on that union. The token branch keeps today's line, `CDR NOAH unrecognized ${field} token=${token}`. The shape branch logs `CDR NOAH unrecognized ${field} shape=${shape}`, and appends ` omittedCount=${omittedCount}` only when that number is present. It never interpolates `token`, so it cannot print `token=undefined`. It does not add a patient, session, action, or org identifier, a frequency, a level, a status word, or an element body. An unrecognized Weber lateralization on the format 500 path is still not reported. NOAH ES uses this same builder (`noahEsActionProject.ts:34`), so its stimulus-token warnings stay on the unchanged branch.

The closed line goes to the same stdout as today: `console.warn` in the API process. No new sink, no new log group, and no retention change. An unrecognized shape omits the collection and returns the rest of the audiogram. The mapper does not throw, so the document cannot become an exception or a tracker payload.

The no-PHI test spies on that production `console.warn` through `buildMeasureCaptureFromClinicalAction`, the same way `harvest unrecognized stimulus` does in `stimulusSignalOutput.test.ts` (the sanitized-token case near `:594`). Name it `logs a shape diagnostic with field, shape, and count and no token`. Use a synthetic fixture only. Cover both shape labels. Assert the fixed field, shape, and count text, assert the line contains no `token=`, and assert it contains no marker planted in the fixture. The existing token cases in that describe stay green.

## Licensed checks

`HIMSA_13_LICENSED_VALUE_CHECKS` parks three rows (`manifest.ts:916-974`): HIMSA42 (Format502AudSample), HIMSA43 (GSI Suite 2.11), and HIMSA50 (OtoAccess2.2). The pin expects exactly those three ids (`himsa13Records.test.ts:1053-1058`). The spec object in the next test (`:1061-1132`) already holds the literals, taken from Format502AudSample.docx, GSI Suite 2.11.docx, and OtoAccess2.2.docx. While the rows are parked, that test expects `weber` and `additionalMasking` to be absent, so the pin fails as soon as the parser starts filling them.

AC1 and AC2:

- Set those three rows to `status: 'active'` and drop the `defect` text.
- Change the pin to an empty list. Parking any id, including these three, fails it.
- Give each id a runner in `ACTIVE_LICENSED_VALUE_RUNNERS`. The runner projects the licensed record through the existing helper and asserts the spec object: HIMSA42 `weber` equals the literal and `additionalMasking` contains the named sample; HIMSA43 and HIMSA50 `weber` equal the literal and `additionalMasking` is absent. The active loop at `:1016` only checks that a runner exists and that a projection comes back, so the value assertions have to live in the runners.
- Keep one copy of the literals. Do not retype them into this plan or into a second object.
- If a format 502 Weber section classifies a transducer from Signal Output, extend that existing literal with `transducer`. Compare the projection to the extended literal. Do not delete `transducer` from the projection to match the object as it stands today.

AC3: every current test in `audgWeberMasking.test.ts` stays green, including the format 500 `<Weber>` / `<AdditionalMasking>` cases and `<Weber><WeberPoints>` with `WeberValue`. Add synthetic cases on that file for the format 502 Weber map, the ignored `PointStatus` on a format 500 point, a format 502 document with no wrapping `Weber`, `keeps a format 502 Weber transducer classified from Signal Output` (bone from Signal Output, ear still binaural), nested additional masking that does not change tone `maskingLevelDb`, a non-Normal point omitted with a count, and a document with neither tree. Two first-failing cases are named above and here: `omits additionalMasking when a nested point also sits under an unwalked parent`, and `omits weber and additionalMasking when format 500 and format 502 trees are both present`. The mixed-shape fixture carries a format 500 Weber tree and a top-level `WeberPoints` tree, plus a top-level `AdditionalMasking` tree and a nested `AdditionalMaskingPoint`. It asserts both collections are absent and each field gets `shape: 'unrecognized'`. Add it before the mapper change. Today's mapper fails it by projecting the format 500 trees. `audgWeberMasking.ts` is in the per-file coverage list (`audiogramDisplayKeyBoundary.test.ts:96-97`). The new branches need tests so that bar still holds.

AC7: other licensed format 502 rows stay active and their current runners stay green. HIMSA45 (KUDUwave 1.2.0.0) is already active at `manifest.ts:938`. HIMSA47 (MedRx Studio 1.3) is already active at `manifest.ts:950`. `:947` is HIMSA46. For every licensed format 502 record, assert from the parsed document, without printing it: no `WeberPoints` means `weber` is absent; no additional-masking tree means `additionalMasking` is absent. Where KUDUwave or MedRx nests `AdditionalMaskingPoint` under a walked parent, `additionalMasking` is filled from those elements under the R2 rule and is not invented elsewhere. A nested point under an unwalked parent omits the whole collection instead of listing the walked points. Do not invent either collection.

R3: this card does not add spec-literal additional-masking assertions for HIMSA45 or HIMSA47. Flo accepts landing without them. A follow-up card carries those literals, taken from `KUDUwaveNoahModule1.2.0.0.docx` and `MedRx Studio 1.3.docx`. The builder does not open those reports. Existing threshold assertions on those two runners stay. AC7 still fills `additionalMasking` from nested points under a walked parent.

## Docs

AC8: in `docs/noah-clinical-measures.md`, the format 500 bullets (`:49-50`) and the projection paragraph (`:117`) name both shapes. Format 500 is `Weber` with `WeberValue`, `WeberLocation`, and `Lateralization`, plus top-level `AdditionalMasking`. Format 502 is top-level `WeberPoints` / `WeberPoint` / `PointStatus`, plus nested `AdditionalMaskingPoint` / `AdditionalMaskingLevel`. Keep the sentences that neither collection is scored or drawn, and that Weber and additional masking appear in the table under the chart. Say that a non-Normal additional-masking point is left out. Do not add a pack value, a patient field, or a link to a repo-only path.

Run `pnpm updocs` so `apps/api/content/operator-docs/noah-clinical-measures.md` is the same page. Extend the copy check in `audiogramDisplayKeyBoundary.test.ts:114-129` so both files mention the format 500 names and the format 502 names.

## QVR-60 (AC9)

PR 163 (`feat/QVR-60`) is open and not merged. Its matrix is a working copy on that branch under `docs/research/QVR-60/`, not on master. T1 Other Info says format 502 Weber and nested additional masking are not parsed yet, and the evidence note says HIMSA42, HIMSA43, and HIMSA50 stay parked and expect those fields absent.

This branch does not edit `feat/QVR-60`, the `.doc`, the PDF, or the evidence file. After this fix is on master, Thomas removes that limitation from T1 Other Info and from the evidence D6 row on the QVR-60 branch. If that matrix is rewritten before then, the limitation is not written. AC9 is that handoff. It is not a second copy of the matrix on this branch.

## Backfill (R4)

No new backfill path. Stored audiograms are rewritten by `runClinicalMeasuresBackfill` (`CdrHarvestService.ts:545`), which re-projects through `buildMeasureCaptureFromClinicalAction` (`noahClinicalHarvest.ts:212`) and skips an unchanged audiogram (`CdrHarvestService.ts:1182`). That is the same builder, so the backfill emits the same closed diagnostic on stdout. The summary already counts a weber-only or masking-only row that did not exist before (`audgBackfillAccounting.ts:154-158` and `:216-227`). A format 502 row that already has tone points is an update, not one of those create counters. Mark decides when that run happens after release. Until it runs, stored format 502 rows keep the empty fields.

## Tests to run

`audgWeberMasking.test.ts` (including the two named first-failing cases and the transducer case), `stimulusSignalOutput.test.ts` (the production `console.warn` spy), `himsa13Records.test.ts`, and `audiogramDisplayKeyBoundary.test.ts`. The licensed suite is the check that HIMSA42, HIMSA43, and HIMSA50 match the literals and that the other active rows stay green. Do not print a licensed document in the output that gets committed or posted.

## Open questions

| Question | Owner | What stays open |
| --- | --- | --- |
| KUDUwave and MedRx spec-literal additional-masking assertions (R3) | Flo | She accepts this card landing without those assertions. A follow-up card holds the literals. AC7 still stands: if those records nest `AdditionalMaskingPoint` under a walked parent, `additionalMasking` is filled from those elements. |
| When the existing clinical-measures backfill runs after release (R4) | Mark | This card does not run it. Stored format 502 rows stay empty until that run. The run emits the same closed diagnostic. |

Conditional stop, not an open question yet: if the HIMSA42 sample point is not `Normal`, the builder stops and flags Flo. R2 already says what happens then.

## Risks

- Reusing the format 500 lateralization table for `PointStatus` would turn `middle` into midline. The 502 map is only Left, Right, and Center.
- Adding `AdditionalMaskingPoint` to the parser's array list would change every document's parse shape. The mapper wraps one object locally instead.
- A record that contains both shapes could be merged into a plausible wrong list. Both collections are omitted, and `omits weber and additionalMasking when format 500 and format 502 trees are both present` locks that.
- Listing walked-parent masking points while an unwalked parent also has a point would hide the rest. The whole collection is omitted, and `omits additionalMasking when a nested point also sits under an unwalked parent` locks that.
- A non-Normal level is hidden on purpose. The HIMSA42 stop exists so that hide cannot swallow the named sample quietly.
- Clinicians do not see the new values on rows already stored until Mark runs the existing backfill. That run writes the same closed line to today's stdout.
- The QVR-60 matrix still describes the gap until Thomas edits that branch. Submitting it unchanged would report a limitation this card removes.

## Out of scope

Drawing or listing changes. Scoring on Bullseye or the Arrow Speech Index. Parsing `SupplementaryData`. `StimulusLevel` on a Weber point, or status and stimulus-level fields on `AudgAdditionalMaskingPointV1` (QVR-212). A new backfill, and running the existing one. QVR-190. Reopening QVR-72. Editing `feat/QVR-60` or filling the matrix here. Changing `sunoNoahXmlDecode.ts`, the ingest-guard allowlist, CI, or required checks. ANSI, ISO, or RETSPL reference numbers, pack values, and the spec literals themselves: they stay in the test, not in this plan.
