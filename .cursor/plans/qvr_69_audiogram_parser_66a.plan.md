---
name: QVR-69 audiogram parser 66a
overview: "Slice 66a of the HIMSA audiogram parser. One shared synthetic fixture, one StimulusSignalOutput classifier, and one AudgDataV1 in @quiver/types, fixing D1–D3. This page is the build contract. QVR-70, QVR-71, and QVR-72 extend the files named below; they do not copy them."
todos:
  - id: move-schema
    content: Move AudgDataV1 into @quiver/types with the enums unchanged, as the first commit
    status: pending
  - id: characterize
    content: Land the inline-XML test of today's wrong D1–D3 values as its own commit, before the classifier
    status: pending
  - id: web-first
    content: Commit 2a is web only — widened schema, tolerant parse, labels — and deploys before the API
    status: pending
  - id: classifier
    content: Commit 2b is the API classifier and the scoring switch; missing stimulus is never AC
    status: pending
  - id: fixture-gate
    content: Check in the HIMSA pack Mark approved; publish ID-only ids from @quiver/types; never skip the CI test
    status: pending
  - id: scores-and-labels
    content: Keep SF, BC, binaural, OTHER, and a missing stimulus out of AC scoring, and label headphone versus insert
    status: pending
  - id: tests-docs
    content: Named business-rule tests, 90% floor on new and changed modules, docs, and updocs
    status: pending
isProject: false
---

# QVR-69 — Audiogram parser 66a

Slice 1 of 4. It ships first. QVR-70 (CNT/DNT/NotMeasurable), QVR-71 (SPL→HL), and QVR-72 (Weber/masking) branch from `feature/qvr-69-audiogram-parser-66a` and extend the types and files named in [What QVR-70, QVR-71, and QVR-72 extend](#what-qvr-70-qvr-71-and-qvr-72-extend). QVR-68 wraps the symbols this slice owns. QVR-67 and the rest of the blocked chain wait. QVR-61 runs in parallel and imports only the id list published from `@quiver/types`. It does not import an `apps/api` test file.

No application code lands with this plan. The Python port that produced the original matrix stays out of quiver and out of noah-tools. Do not add a `.py` file, including under `_sandbox/`.

No new PHI surface. Parse and display stay behind the existing PHI gate. Fixtures are HIMSA's synthetic records (BH-66-1). Do not commit names, dates of birth, dates of service, real patient numbers, raw XML, or `pt:PublicData` into snapshots, logs, audit `details`, or the Linear card.

## What is wrong today

Checked on master `9c2e6933`. The citations in the card still match.

`stimulusOutputFromAudMeasurementConditions` in [sunoNoahHimsaProjections.ts](apps/api/src/cdr/adapters/suno/sunoNoahHimsaProjections.ts) (line 196) substring-matches. `AirConductorLeft` and `AirConductorRight` contain neither `phone`, `insert`, `earphone`, nor the letters `ac`, so they become `OTHER`. That is D1: 23 of 31 records. Bullseye ([bullseyeMeasureExtract.ts](apps/api/src/services/bullseye/bullseyeMeasureExtract.ts) line 69) and ASI ([asiMeasureExtract.ts](apps/api/src/services/arrowSpeechIndex/asiMeasureExtract.ts) line 53) drop every ear whose `stimulusOutput` is set and is not `AC`, so those headphone audiograms leave both scores, and [earDisplayLabel](packages/core-ui/src/components/audiogram/audg-data.ts) prints `Left OTHER`.

The same two lines treat a missing value as air conduction. The condition is `ear.stimulusOutput != null && ear.stimulusOutput !== 'AC'`. When the field is omitted, the `!= null` check fails and the ear is scored. The writer produces that omission: line 199 returns `undefined` when `AudMeasurementConditions` is null, and line 217 returns `undefined` when `StimulusSignalOutput` is empty. That is the behavior BH-69-3 removes.

`FreeField*` also falls through to `OTHER`. [resolvePointSymbol](packages/core-ui/src/components/audiogram/audg-data.ts) treats every non-`BC` value as air conduction, so sound-field points draw with AC ear symbols. That is D2: 17 records.

[earFromHimsaSide](apps/api/src/cdr/adapters/suno/sunoNoahHimsaProjections.ts) returns the fallback unless the string contains `left` or `right`. `Binaural` contains neither, so the point is stored as `unknown`. That is D3: 11 records.

A second classifier, `normalizeStimulusOutput` in [sunoNoahPrivateAudiogramProjections.ts](apps/api/src/cdr/adapters/suno/sunoNoahPrivateAudiogramProjections.ts) (line 61), accepts only the exact strings `AC` and `BC`. `enrichAudgFromPrivateBlob` can therefore disagree with the HIMSA projection on the same measure.

`AudgDataV1` is declared twice, with the same closed enums (`AC|BC|OTHER`, `left|right|unknown`): the API file above (line 168) and [audg-data.ts](packages/core-ui/src/components/audiogram/audg-data.ts) (line 57). `parseAudgData` uses a strict Zod parse, so any new enum value fails the whole document and the chart disappears.

The projection runs when the CDR harvest writes. Stored AUDG rows keep the wrong values until they are written again. Noah ES already requests `dataFmt=500` ([noahEsHarvestHttp.ts](apps/api/src/services/noahEs/noahEsHarvestHttp.ts), [noahEsEventHref.ts](apps/api/src/services/noahEs/noahEsEventHref.ts)). Native format 100 and 200 do not need a Quiver parser.

## Ford's check of PR 18 and v2026.10.13.1

Done before this plan, against master `9c2e6933`. The card's basis commit was `c4f09a15`. Bob re-checked `1d4adff` on 2026-10-13. Neither the tag nor PR 18 has edited the parser since then.

- Tag `v2026.10.13.1` is commit `832c888a`, the merge of PR #20 (infra push hardening). The tag does not touch the audiogram parser, `AudgDataV1`, the Bullseye or ASI extractors, or the chart.
- The diff of the parser, both extractors, `audg-data.ts`, and `sunoNoahXmlDecode.ts` from `1d4adff` to `HEAD`, and from `1d4adff` to the tag, is empty. Bob's line numbers still match.
- PR #18 (`feature/feat-50-noah-es-cert-followup`, head `dd752263`, draft) does not modify the classifiers, either `AudgDataV1`, `projectAudgFromHimsa`, `audg-data.ts`, `bullseyeMeasureExtract.ts`, or `asiMeasureExtract.ts`.

PR 18 does change files next to this work. Do not edit those hunks.

| File | What PR 18 changes | What 66a does |
| --- | --- | --- |
| [bullseyeComputeLoad.ts](apps/api/src/services/bullseye/bullseyeComputeLoad.ts) and [asiComputeLoad.ts](apps/api/src/services/arrowSpeechIndex/asiComputeLoad.ts) | Load the patient through `resolveChartPatient`. Hide deactivated measures with `activeMeasureSql` and `deactivatedAt: IsNull()`. | Leave the loaders alone. Scoring rules stay in the extractors. |
| [noahClinicalHarvest.ts](apps/api/src/services/cdr/noahClinicalHarvest.ts) | Eligible patients go through `activePatientSql`. | Leave it alone. |
| [noahClinicalUpsert.ts](apps/api/src/services/cdr/noahClinicalUpsert.ts) | Measure updates use `repository.update`. Noah GUID stamps go through `stampNoahPatientGuid`. | Leave the writer alone. Re-projection uses this existing writer. |
| [MeasuresCard.tsx](apps/web/src/components/clinicalReview/PatientDetail/MeasuresCard.tsx) | Props narrow to `CdrPatientLiveDetailResponse`. | Do not edit this file. Transducer labels live on the shared chart, which the card already renders. |

## Locked

- One classifier. `stimulusOutputFromAudMeasurementConditions` and `normalizeStimulusOutput` are deleted. HIMSA projection and the private-blob path both call `classifyStimulusSignalOutput`.
- One schema. `AudgDataV1` lives in `@quiver/types`. The API and core-ui import it. The first commit moves the schema with the enums unchanged. Widening comes after that commit.
- `SF` and `binaural` widen closed enums. That is not an additive change. The web image that tolerates the new values, and an unknown value, is deployed before the API image that writes them.
- Headphone (`AirConductor*`) and insert (`InsertPhone*`) both score as `AC`. The chart and the Bullseye and ASI views label which transducer took the reading. No new symbol set for that distinction.
- Sound-field, bone, binaural, and `OTHER` never feed AC scoring. Sound-field never feeds ASI. An unknown `StimulusSignalOutput` never classifies as `AC`. A missing or empty one never classifies as `AC` either (BH-69-3). Legacy rows are corrected by the backfill, not by a scoring exception.
- On `AudgDataV1`, a new field is optional. A new enum value has a tolerant-parse mapping and ships web-first. QVR-70, QVR-71, and QVR-72 follow that rule on this file.
- Chart symbols for sound field and binaural are owned here. QVR-68's key entries wrap these kinds. They do not declare a second enum.
- One fixture directory. Later slices add expected-result fields. They do not copy the XML or the `.bin` files. The id list is also published from `@quiver/types` with no paths and no XML.
- Stored rows are rewritten only by `CdrHarvestService.runClinicalMeasuresBackfill`. No new script. Test first, including one rollback proof. Prod only after Mark's go on the card. The card note is a count, with no patient data.
- TypeScript only.

## Review notes folded in

**Bob — first commit is a no-behaviour move.** Commit 1 moves the AUDG Zod objects and the inferred types into `@quiver/types` and switches both current declarations to imports. `audgStimulusOutputSchema` stays `AC|BC|OTHER`. The ear enum stays `left|right|unknown`. `parseAudgData` stays a strict parse. Projection output does not change. Reviewers should be able to read that commit as a move.

**Bob — schema-file rule.** On `audgDataV1.ts`, every new field is optional, so a row written before the field existed still parses. Every new enum value has a tolerant-parse mapping in `parseAudgData` and ships in the web image before the API image writes it. `SF`, `binaural`, and `transducer` follow that rule. QVR-70, QVR-71, and QVR-72 follow it when they extend this file.

**Bob — characterize before the fix.** The inline-XML test that asserts today's wrong D1–D3 values is its own commit, and it lands before the classifier commit. It is green on unfixed code: `AirConductor*` → `OTHER`, `FreeField*` → `OTHER` with an AC symbol, `Binaural` → `unknown`. Commit 2b replaces those expectations with the corrected values. The named business-rule assertions are added in that same commit, beside the updated snapshot.

**Bob — split the behavior commit.** Commit 2a is the web: widened schema, tolerant parse, symbols, and labels. Commit 2b is the API: the classifier and the scoring switch. 2a deploys before 2b.

**Bob — QVR-61 must not import an API test file.** QVR-61 is not in this repo, so it cannot be confirmed to live in `apps/api`. The id list is published from `@quiver/types` (ids and record names only). The XML, the `.bin` paths, and the defect flags stay in the `apps/api` test manifest, which imports the ids. QVR-61 imports `@quiver/types`.

**Mark approved the fixtures (2026-10-14).** The synthetic HIMSA pack is committed. There is no licence re-scope. Do not `it.skip`, `describe.skipIf`, `existsSync`, or an env flag that lets CI pass without the 31 records. A missing pack fails the test.

**BH-69-1 — sanitize before logging.** The unrecognized token is vendor data. Before it is handed to a logger, strip C0 and C1 controls (U+0000–U+001F and U+007F–U+009F, including CR, LF, TAB, and ESC), strip U+2028 and U+2029, and strip the bidi controls U+200E, U+200F, U+202A–U+202E, and U+2066–U+2069 (BH-69-1a). Then cap the result at 64 characters. Log that sanitized string only. Do not log the conditions object, the XML, a patient id, an org id, or a measure slug. The classifier stays pure (R3.4, R10.6): it returns the sanitized value and calls an injected `onUnrecognized` hook. Tests pass a spy, including a token that contains a line separator and a bidi override. Do not add a new bare `console.*` in the new module. R7.1's structured logger is not in the tree yet; thread the hook to the logger instance the harvest already holds, the same `Pick<Console, 'warn'>` shape [SunoClient](apps/api/src/cdr/adapters/suno/SunoClient.ts) already accepts.

**BH-69-3 — a missing stimulus is not air conduction.** This overrides the earlier note that an unset `stimulusOutput` stays in the score. `isAcScoringEar` is true only when `stimulusOutput` is the literal `AC` and `earSide` is `left` or `right`. Null conditions, a missing field, `''`, and whitespace are not `AC`. They are not stored as `AC`. The named test is `missing StimulusSignalOutput is not air conduction`. It runs both extractors.

Today those rows do count as AC, at [bullseyeMeasureExtract.ts](apps/api/src/services/bullseye/bullseyeMeasureExtract.ts) line 69 and [asiMeasureExtract.ts](apps/api/src/services/arrowSpeechIndex/asiMeasureExtract.ts) line 53, because `!= null` lets an omitted field through. [sunoNoahHimsaProjections.ts](apps/api/src/cdr/adapters/suno/sunoNoahHimsaProjections.ts) lines 199 and 217 are what write the omission. Commit 2b deletes that scoring behavior.

Legacy rows are corrected by `runClinicalMeasuresBackfill`, which writes an explicit `stimulusOutput`. There is no scoring exception of the form "no stimulus value means AC". The old-row rule is named in the test `a measure created before the QVR-69 deploy does not score a missing stimulus as AC`. One case uses `cdr_patient_measure.created_at` before a fixed deploy instant. One uses `created_at` at that instant. Both contribute no AC thresholds. `updated_at` is not the cutoff: the backfill itself changes it.

This slice adds no exception. If a later change proposes one, it may treat a missing stimulus as AC only when `created_at` is strictly before the deploy instant of the API image that contains commit 2b, and the named test above must still fail a row written at or after that instant. A pre-deploy row is still fixed by the backfill, not left on the exception.

**BH-69-2 — OTHER never reaches Bullseye or ASI from the web.** The tolerant parse maps an unknown stimulus enum to `OTHER` so the chart does not crash. That `OTHER` ear must not become an AC scoring input on the client either. `isAcScoringEar` lives next to the schema in `@quiver/types`. Both extractors use it. A web test parses a payload whose stimulus token is not in the enum, asserts the tolerant parse yields `OTHER`, and asserts `isAcScoringEar` is false. The same test asserts `toChartSeries` does not assign an `ac_*` symbol to that ear. [buildAudgFromEarFreqMap](apps/web/src/components/bullseye/bullseyeAudgUtils.ts) keeps hardcoding `stimulusOutput: 'AC'` and only reads the already-filtered left/right map; the test shows an empty map (the result when every threshold was `OTHER`) produces no ears.

**BH-66-3 — Done-when, with a test.** An unknown `StimulusSignalOutput` never classifies as `AC`. It fails closed to `OTHER` and stays out of Bullseye and ASI. The current `includes('ac')` match is the bug this test locks: a token such as `Acoustic` contains those letters and must still be `OTHER`. This is not optional.

**BH-66-1 — synthetic only.** The regression input and the snapshot hold synthetic or sanitized data. No names, dates of birth, dates of service, or real patient numbers. Prefer the HIMSA synthetic records over any Arrow export. If an Arrow-derived seed is ever required, record on the card that it was scrubbed before commit. REM values and initials are allowed under Mark's ruling. This plan does not use an Arrow export.

**Backfill.** Prod re-projection is Mark-gated. The only writer is the existing `runClinicalMeasuresBackfill` on [CdrHarvestService.ts](apps/api/src/services/cdr/CdrHarvestService.ts) (line 517), which already ends in `executeClinicalMeasuresBackfillBackground` and `upsertMeasureRow`. Do not add a script. Run it in test first, including the rollback proof in [Backfill](#backfill). Run it in prod only after Mark gives the go on this card, because live Bullseye and ASI scores change. Post a before/after count of changed AUDG measures on the card. The count is an integer. No patient slugs, names, or payloads. This plan does not run the backfill.

**BH-66-6 — summary and rollback, before the prod go.** The existing `patient_measure_backfill` object records the operator (the actor's public slug already on the ingestion run, not a display name and not a patient), the environment from [getEnvName](apps/api/src/config/env.ts), start and end in UTC (`startedAt`, `finishedAt`), the commit SHA, and a link to Mark's go. The SHA is the `GITHUB_SHA` the deploy workflow already bakes into the image tag (`sha-<GITHUB_SHA>-r…` in [deploy-test.yml](.github/workflows/deploy-test.yml)). Thread that SHA into the task next to `QUIVER_VERSION`. A prod run does not start when `getEnvName()` is prod and the link or the SHA is missing. The card note stays the count. The summary stays in the run row.

Rollback does not add a second copy of projected JSON. The vendor body already stays on `cdr_source_capture`. Rollback is redeploy the previous API image and run the same `runClinicalMeasuresBackfill`, so the old classifier rewrites `data`. Prove that once in test, on a synthetic org, before asking Mark for the prod go. The proof note is pass/fail plus the two counts. If the re-backfill does not restore the pre-change projection, stop. Do not invent a new store for the old `data`.

**BH-66-2, BH-66-2a, and BH-66-4** stay nice-to-have. They are in [Security notes](#security-notes). BH-69-1a is folded into BH-69-1 above.

## Classifier

New module: [apps/api/src/cdr/adapters/suno/stimulusSignalOutput.ts](apps/api/src/cdr/adapters/suno/stimulusSignalOutput.ts).

`classifyStimulusSignalOutput(raw)` returns `{ stimulusOutput, earSide, transducer, logValue }`.

Match a whole token, case-insensitive, never a substring.

| Token | stimulusOutput | earSide | transducer |
| --- | --- | --- | --- |
| `AirConductor`, plus optional `Left`, `Right`, or `Binaural` | `AC` | from the suffix, or unset when there is no suffix | `headphone` |
| `InsertPhone`, plus the same suffixes | `AC` | from the suffix, or unset | `insert` |
| `BoneConductor`, plus the same suffixes | `BC` | from the suffix, or unset | `bone` |
| `FreeField`, plus the same suffixes | `SF` | from the suffix, or unset | `sound_field` |
| Exact `AC`, `BC`, or `SF` | that value | unset | unset |
| Anything else, including strings that merely contain `ac`, `bc`, `phone`, or `bone` | `OTHER` | unset | unset |
| Missing, non-string, `''`, or whitespace after trim | unset | unset | unset |

The private-blob path today stores `StimulusOutput` as `AC` or `BC` and the side on `StimulusSide` ([sunoNoahPrivateAudiogramProjections.test.ts](apps/api/src/cdr/adapters/suno/__tests__/sunoNoahPrivateAudiogramProjections.test.ts)). The exact short codes keep that behavior. The side still comes from `StimulusSide` when the classifier leaves `earSide` unset. A HIMSA token with a suffix wins over a missing `EarSide`.

`earFromHimsaSide` learns `binaural` as a whole word, for an `EarSide` element whose text is `Binaural`. It must not treat `binaural` as `left` or `right`, and it must not map the audiogram value onto the device catalog. Device [EarSideKey](packages/types/src/earSides.ts) stays `left|right|bilateral`. Measure-level [EarSideKey](apps/api/src/cdr/adapters/suno/sunoEarSide.ts) stays `left|right|unknown`.

[deriveMeasureEarSideFromAudg](apps/api/src/cdr/adapters/suno/sunoNoahPrivateAudiogramProjections.ts) may return only `left` or `right`. A binaural point is not a measure ear. A binaural-only record stays `unknown` on the measure row. The point's own `earSide` is `binaural`. QVR-72's Weber work depends on that split.

`isAcScoringEar` is true only when `stimulusOutput` is the literal `AC` and `earSide` is `left` or `right`. `SF`, `BC`, `OTHER`, a missing or empty stimulus, `binaural`, and `unknown` are false. Both extractors replace the `!= null && !== 'AC'` check with this function. A missing stimulus is not given an AC default. Rows that omitted the field are corrected when the backfill writes an explicit value (BH-69-3). A newly classified unknown token is `OTHER`, which is out.

## Schema

New file: [packages/types/src/audiogram/audgDataV1.ts](packages/types/src/audiogram/audgDataV1.ts), exported from [packages/types/src/index.ts](packages/types/src/index.ts).

Commit 1 copies these objects unchanged and deletes the duplicates:

- `audgStimulusOutputSchema`, `audgTonePointV1Schema`, `audgEarV1Schema`, `audgSpeechPointV1Schema`, `audgSpeechSectionV1Schema`, `audgDataV1Schema`
- `AudgDataV1`, `AudgEarV1`

The API file keeps `RemsDataV1`, `TympDataV1`, `SpchDataV1`, and `UslgDataV1`. Those are not part of this move. `SpchDataV1` references `audgSpeechSectionV1Schema`; after the move it imports that schema from `@quiver/types`.

Commit 2a, after the move is reviewable and after the characterization commit, widens:

- Stimulus: `AC | BC | SF | OTHER`
- Ear, on ears and on speech sections: `left | right | binaural | unknown`
- Optional `transducer`: `headphone | insert | bone | sound_field`

`transducer` is optional so rows written before this slice still parse. Any later field on this file is optional too. Any later enum value gets a `parseAudgData` mapping and a web-first deploy. Do not bump a v2. The card asks for one `AudgDataV1`. Name the audiogram ear type `AudgEarSide`. Do not reuse `EarSideKey`.

`conditions` stays an open record of the raw `AudMeasurementConditions`. Scoring and labels read `stimulusOutput`, `earSide`, and `transducer`, not that bag.

## Web, then API

[parseAudgData](packages/core-ui/src/components/audiogram/audg-data.ts) today returns null when Zod rejects one enum. Commit 2a preprocesses, then parses:

- A stimulus string outside `AC|BC|SF|OTHER` is replaced with `OTHER` and the rest of the document is kept.
- An ear string outside `left|right|binaural|unknown` is replaced with `unknown`.
- `SF` and `binaural` parse as themselves.

The chart still draws. An unknown stimulus does not throw and does not become `AC`.

Deploy order, written in the implementation PR and in [docs/noah-clinical-measures.md](docs/noah-clinical-measures.md):

1. The commit-1 move is behaviour-neutral and may ship with either image.
2. Release the web image from commit 2a (tolerant parse, symbols, labels).
3. Release the API image from commit 2b (classifier and scoring switch) only after that web image is serving.

There is no changelog file in the repo. The PR body is the release note. The person who tags the release copies that deploy-order paragraph into the tag message, the same way `v2026.10.13.1` carries its note. Do not add a new changelog.

Old web plus a new API is the failure mode: `parseAudgData` returns null and the audiogram card goes blank. New web plus the current API still renders `AC`, `BC`, and `OTHER`.

## Symbols and labels

Owned in [audg-data.ts](packages/core-ui/src/components/audiogram/audg-data.ts) and drawn in [audiogram-symbols.tsx](packages/core-ui/src/components/audiogram/audiogram-symbols.tsx).

Add symbol kinds:

- `sf` — the ASHA sound-field S. Sound-field points use this, not an AC circle or cross.
- `binaural` — one mark that is not an AC symbol and not a BC bracket.

`OTHER` and a still-unknown ear keep the existing `unknown_*` kinds. A known output never uses those, and never produces a label that contains `OTHER`.

[earDisplayLabel](packages/core-ui/src/components/audiogram/audg-data.ts) and the point tooltip ([audiogram-nearest-tooltip.tsx](packages/core-ui/src/components/audiogram/audiogram-nearest-tooltip.tsx), fed by `seriesLabel` in [audiogram-chart-utils.ts](packages/core-ui/src/components/audiogram/audiogram-chart-utils.ts)) show:

- `Left AC, headphone` or `Left AC, insert` when `transducer` is set. Same symbols as today.
- `Left SF` for sound field. `Binaural` for a binaural series, not `Ear N`.
- Bone labels stay `Left BC` / `Right BC`.

Bullseye's audiogram card ([BullseyeChartsPanel.tsx](apps/web/src/components/bullseye/BullseyeChartsPanel.tsx)) and the ASI panel ([asi-audiogram-panel.tsx](packages/core-ui/src/components/arrowSpeechIndex/asi-audiogram-panel.tsx)) already render `toChartSeries`. The label and tooltip are the transducer context the card asks for. No `MeasuresCard` edit.

The ASI popover is the in-app help. Add one sentence: sound-field thresholds can appear on the chart and are not part of the Arrow Speech Index. The same sentence goes in [docs/arrow-speech-index-clinical.md](docs/arrow-speech-index-clinical.md).

## Fixture

One directory: [apps/api/src/cdr/adapters/suno/__tests__/himsa13/](apps/api/src/cdr/adapters/suno/__tests__/himsa13/).

- [packages/types/src/audiogram/himsa13Ids.ts](packages/types/src/audiogram/himsa13Ids.ts) exports `HIMSA_13_RECORD_IDS`: id `HIMSA01` through `HIMSA31` and the record name. No file path, no XML, no expected defects. This is what QVR-61 imports.
- `manifest.ts` imports those ids and adds the XML path, format, `.bin` path or null, and which of D1–D3 that record showed on the unfixed code.
- `records/` holds the 31 XML exports and the 29 `.bin` files. Pack facts, checked 2026-10-14: 1 format 100, 7 format 200, 11 format 500, 10 format 502. `Measure6.4.0` and `OtometricsMeasure6.4.0` share `1_500_OtometricsMeasure6.4.0.bin`. INNOFORCE ENTstatistics 6.0 has no `.bin`. 31 records = 29 with their own `.bin`, plus 1 sharing, plus 1 XML-only.

Mark approved committing these fixtures on 2026-10-14. QVR-61 does not read the XML and does not import this test directory.

The test runs every manifest record through the real `projectAudgFromHimsa`, and through `enrichAudgFromPrivateBlob` when that record has a private blob. It then runs `extractBullseyeMeasurements` and `extractAsiMeasurements`. Format 100 and 200 are not given a new binary parser. Their XML export is what `projectAudgFromHimsa` sees, which is the same shape Noah ES returns after `dataFmt=500`. For `Measure6.4.0`, `OtometricsMeasure6.4.0`, and `Unity6.4.0` the XML is Otometrics LocalSession, so the audiogram is read from the `.bin`. On commit, inspect those three files. If the `.bin` contains HIMSA 500 XML, feed that XML to the existing parser. If it does not, record that on the card and do not invent a binary parser in this slice. The manifest still lists the file, and the test asserts the documented input. It does not skip the record.

Snapshots store parsed `stimulusOutput`, `earSide`, `transducer`, symbol kind, point status, and the Bullseye and ASI frequency maps. They do not store raw XML or `pt:PublicData` (BH-66-4). Timestamps stay UTC (BH-B1); this slice does not change timestamp handling.

The characterization is its own commit, before the classifier, and it uses inline synthetic XML rather than the pack. It asserts today's wrong values: `AirConductor*` → `OTHER`, `FreeField*` → `OTHER` with an AC symbol, and `Binaural` → `unknown`. It is green on unfixed code. Commit 2b updates those expectations to the corrected values. If a pack record does not reproduce a defect, say so on the card rather than forcing the snapshot. The named assertions below sit beside the snapshot and are what would fail on the old code (R10.1, R10.2, R10.4). A regenerated snapshot alone is not the proof.

Named assertions:

- An `AirConductor*` record and an `InsertPhone*` record with the same thresholds produce the same Bullseye map and the same ASI map.
- The insert-phone map equals the pre-fix insert-phone map. Insert already classifies as `AC` via `phone` / `insert`, so this fix must not move it.
- A `FreeField*` record contributes no ASI thresholds.
- `SF`, `BC`, `binaural`, and `OTHER` contribute no AC scoring thresholds.
- `missing StimulusSignalOutput is not air conduction`: null conditions, a missing field, `''`, and whitespace contribute no Bullseye thresholds and no ASI thresholds. The same omission on a measure whose `created_at` is before the deploy instant also contributes none (BH-69-3).
- A binaural point's `earSide` is `binaural`, not `unknown`.
- Every manifest record that has both a HIMSA body and a private blob gets the same `stimulusOutput` and `earSide` from both paths.
- `Acoustic` (contains `ac`, is not a known token) is `OTHER`, is logged only as the sanitized value, and is absent from both scores (BH-66-3, BH-69-1).
- The web tolerant parse accepts `SF`, `binaural`, and an unknown stimulus; the unknown one becomes `OTHER` and fails `isAcScoringEar` (BH-69-2).

The inline XML is the characterization commit and the named rules. The 31-record test is still required CI. It is not replaced by the inline cases. The pack is committed in this slice. Mark approved it on 2026-10-14.

## Backfill

Do not run prod from the implementation PR.

After the code is in test, an operator runs the existing clinical-measures backfill for a synthetic test org. `patient_measure_backfill` gains `audg_projection_changed`, an integer, next to the counts that function already stores (`patientsProcessed`, `batchCount`, `decodeFailures`). It also records, with no patient data (BH-66-6):

- `operatorSlug` — the actor's public slug already stored on the ingestion run
- `environment` — [getEnvName](apps/api/src/config/env.ts) (`QUIVER_ENV`, else `ENV_NAME`)
- `startedAt` and `finishedAt` — UTC, the timestamps the run row already writes
- `commitSha` — the full `GITHUB_SHA` from the image tag the deploy workflow already builds
- `markGoUrl` — the link to Mark's go on this card

A prod start is refused when `getEnvName()` is prod and `markGoUrl` or `commitSha` is empty. The implementation PR does not fire the job. The card comment is the integer and nothing else.

Rollback, proved once in test before the prod go. Do not copy the projected JSON aside. `cdr_source_capture` already keeps the vendor body. The proof uses a synthetic org:

1. On the previous image, project one synthetic `AirConductor` record and record that it stored `OTHER`.
2. Deploy the commit-2b image. Run `runClinicalMeasuresBackfill`. The summary has the operator, environment, start, end, commit SHA, and Mark's link, and `audg_projection_changed` counts that row.
3. Redeploy the previous image and run the same backfill. The rewritten `stimulusOutput` is `OTHER` again, matching step 1.
4. Post pass/fail and the two counts on the card. No payloads.

If step 3 does not restore the pre-change projection, stop and do not ask for the prod go. Do not add a column or a second table to hold the old `data`. When Mark says go, the same function is the prod run, and the summary's `markGoUrl` points at that go.

## Docs and coverage

Update, then `pnpm updocs`, because each of these is in the operator-docs manifest:

- [docs/noah-clinical-measures.md](docs/noah-clinical-measures.md) §6.1 — `AC` means headphone and insert, `SF` and `binaural` exist, `transducer` is the label, sound field is excluded from ASI, and the web-then-API deploy order.
- [docs/arrow-speech-index-clinical.md](docs/arrow-speech-index-clinical.md) — sound-field readings are excluded from ASI. This is a done-when.
- [docs/arrow-speech-index-engineering.md](docs/arrow-speech-index-engineering.md) and [docs/bullseye-engineering.md](docs/bullseye-engineering.md) — the extractor uses `isAcScoringEar`. Scoring formulas do not change.

No new route, no new feature key, no `packages/api-client` method. The AUDG payload already travels on the patient-detail and Bullseye/ASI responses. The UI change is the chart in `@quiver/core-ui`, which those screens already import.

Coverage (R9.3, R10.3). The floor is 90% statements, branches, functions, and lines, `perFile: true`, on every new or changed module. Do not turn the floor on for a whole package, and do not lower a threshold that already exists.

- [apps/api/vitest.config.ts](apps/api/vitest.config.ts) today includes only `src/http/contentDisposition.ts`, and `apps/api/package.json` runs coverage only for that test. Add the new classifier module and the changed extractors to `coverage.include`, and extend that coverage invocation so those tests actually run. Leave `contentDisposition.ts` on the list.
- [packages/core-ui/vitest.config.ts](packages/core-ui/vitest.config.ts) already has a coverage config. The card asked for one; it is already there and it only includes `bullseye-chart.tsx`. Add `audg-data.ts` and `audiogram-symbols.tsx`. Leave the Bullseye chart on the list.
- [packages/types/vitest.config.ts](packages/types/vitest.config.ts) includes only `marketingListName.ts`. Add the new audiogram schema file once its tests clear 90%. Leave the marketing file on the list.

If a large existing file such as `sunoNoahHimsaProjections.ts` would miss 90% because of untouched REM and tymp branches, keep the new behaviour in the new module so the floor applies there. Do not omit a changed module by lowering the number, and do not add assertion-free tests to push the number up (R10.4).

## Security notes

BH-66-2, nice-to-have. The parser behind `projectAudgFromHimsa` is `parseNoahXmlToJson` in [sunoNoahXmlDecode.ts](apps/api/src/cdr/adapters/suno/sunoNoahXmlDecode.ts) (`fast-xml-parser` 5.8). Set `processEntities: false` so DTDs and entity expansion do not run. Before parse, reject a string longer than the existing [NOAH_ES_CAPTURE_STRING_CAP_BYTES](apps/api/src/cdr/adapters/noahEs/noahEsLimits.ts) (256 KiB) by returning null. One inline synthetic fixture covers a DOCTYPE document and one oversized document. Both return null and do not throw. Do not add a second parser. This parser is shared with REM and speech; the cap and the entity flag apply to all of them.

BH-66-2a, nice-to-have. The same byte cap has a test, `every HIMSA 1.3 record fits the XML byte cap`. It measures all 31 XML records, and the HIMSA 500 XML read out of the three LocalSession `.bin` files when that is the audiogram input, and asserts each is at or under `NOAH_ES_CAPTURE_STRING_CAP_BYTES`. The oversized synthetic document from BH-66-2 still returns null.

BH-66-4, nice-to-have. Snapshots are parsed values, symbols, and statuses. No raw XML. No `pt:PublicData`.

BH-69-1, BH-69-1a, BH-69-2, and BH-69-3 are specified above. BH-66-3 and BH-66-6 are done-whens.

## What QVR-70, QVR-71, and QVR-72 extend

They branch from `feature/qvr-69-audiogram-parser-66a`. They import the schema and the manifest. They do not copy `AudgDataV1`, the classifier, or the XML. A field they add is optional. An enum value they add has a tolerant-parse mapping and ships web-first.

| Card | Extends | Leaves alone |
| --- | --- | --- |
| QVR-70 CNT/DNT/NotMeasurable | `audgTonePointV1Schema.status` in [audgDataV1.ts](packages/types/src/audiogram/audgDataV1.ts). Today it is a free string (`TonePointStatus`). The no-response arrow and `isNoResponseStatus` in [audg-data.ts](packages/core-ui/src/components/audiogram/audg-data.ts). Expected status fields on `HIMSA_13_RECORDS` snapshots. | The stimulus classifier. Symbol kinds for AC, BC, SF, and binaural. |
| QVR-71 SPL→HL | A level unit beside `levelDb` on `audgTonePointV1Schema`. `levelDb` is the raw `StimulusLevel` with no unit. `clampAudiogramDbHl` stays display-only. Expected HL columns on the same snapshots. The numbers `extractBullseyeMeasurements` and `extractAsiMeasurements` read. | Transducer labels. The AC scoring predicate. This slice must not convert units. |
| QVR-72 Weber/masking | `earSide: 'binaural'` from this slice, for Weber. A Weber collection on `AudgDataV1` in the same schema file. `masked` and `maskingLevelDb`, which already exist on the tone point, and the existing `bc_*_masked` symbol kinds. | Measure-level `EarSideKey`. A binaural point must still not become the measure ear. This slice must not reinterpret masking. |

QVR-68 adds key entries for the `sf` and `binaural` kinds declared here. It does not declare a parallel `AudiogramSymbolKind`.

QVR-61 imports `HIMSA01`–`HIMSA31` from `@quiver/types` (`himsa13Ids.ts`). It does not import `apps/api` test files. QVR-61 is not in this repo, so the package export is the id list either way.

## Commit order

1. Move `AudgDataV1` to `@quiver/types` with the enums unchanged. API and core-ui import it. Tests stay green. No classifier change.
2. Inline synthetic XML that asserts today's wrong D1–D3 values. Its own commit. Green on unfixed code. Lands before the classifier.
2a. Web only. Widen the schema, add the tolerant parse, and add symbols and labels. The API does not write `SF`, `binaural`, or `transducer` in this commit, and it does not switch scoring.
2b. API. One classifier, delete both old functions, and switch scoring to `isAcScoringEar` (literal `AC` only). Update the characterization expectations to the corrected values. Add the named tests, including `missing StimulusSignalOutput is not air conduction` and `a measure created before the QVR-69 deploy does not score a missing stimulus as AC`.
3. The HIMSA pack, the id list in `@quiver/types`, the test manifest, the 31-record CI test, and the BH-66-2a size test. Mark approved the fixtures on 2026-10-14. Do not skip the test.
4. Docs, `pnpm updocs`, and the coverage includes.

The implementation PR states the web-then-API deploy order (2a before 2b) and the Mark gate on the prod backfill, including the test rollback proof.

## Out of scope

CNT/DNT/NotMeasurable (QVR-70), SPL→HL (QVR-71), Weber/masking (QVR-72), the display key (QVR-68), new measures (QVR-67), QA seeding (QVR-61). Changes to Bullseye or ASI scoring formulas. A native 100/200 parser. A second backfill writer. Any Python.

## Done when

The card's done-when list, plus the notes above. In particular: the pack is committed (Mark approved it on 2026-10-14) and the CI fixture test is never skipped; BH-66-3 and BH-69-3 each have a named test; a missing stimulus is not AC, including on a row created before the deploy; the backfill summary has the operator, environment, start, end, commit SHA, and Mark's link; rollback was proved once in test; the prod backfill has not been run; the card note, when the test run happens, is a count only.
