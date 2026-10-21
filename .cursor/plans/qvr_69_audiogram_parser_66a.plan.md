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
- Sound-field, bone, binaural, and `OTHER` never feed AC scoring. Sound-field never feeds ASI. An unknown `StimulusSignalOutput` never classifies as `AC`. A missing or empty one never classifies as `AC` either (BH-69-3).
- The backfill re-derives stimulus type from the live vendor payload wherever that payload has a token. It never reads `cdr_source_capture` to do that. Only a row whose type still cannot be determined is written unset and leaves Bullseye and ASI. The summary count is `audg_stimulus_undetermined`. Mark, 2026-10-14 15:58 CT. Counts only, no patient data.
- Prod release of the commit-2b image onto the service, and the writing backfill, are one Mark-gated step. There is no production window where the new scorer is live and the stored rows are still the old projection. The prod dry run is earlier, on a one-off task, and does not change scores.
- On `AudgDataV1`, a new field is optional. A new enum value has a tolerant-parse mapping and ships web-first. QVR-70, QVR-71, and QVR-72 follow that rule on this file.
- Chart symbols for sound field and binaural are owned here. QVR-68's key entries wrap these kinds. They do not declare a second enum.
- One fixture directory. Later slices add expected-result fields. They do not copy the XML or the `.bin` files. The id list is also published from `@quiver/types` with no paths and no XML.
- Stored rows are rewritten only by `CdrHarvestService.runClinicalMeasuresBackfill`. No prior-values table, no restore, and no purge. Recovery is fix the code and re-run that same backfill. The prod dry run does not need Mark's go. The writing run does. The card note is counts, with no patient data.
- TypeScript only.

## Review notes folded in

**Bob — first commit is a no-behaviour move.** Commit 1 moves the AUDG Zod objects and the inferred types into `@quiver/types` and switches both current declarations to imports. `audgStimulusOutputSchema` stays `AC|BC|OTHER`. The ear enum stays `left|right|unknown`. `parseAudgData` stays a strict parse. Projection output does not change. Reviewers should be able to read that commit as a move.

**Bob — schema-file rule.** On `audgDataV1.ts`, every new field is optional, so a row written before the field existed still parses. Every new enum value has a tolerant-parse mapping in `parseAudgData` and ships in the web image before the API image writes it. `SF`, `binaural`, and `transducer` follow that rule. QVR-70, QVR-71, and QVR-72 follow it when they extend this file.

**Bob — characterize before the fix.** The inline-XML test that asserts today's wrong D1–D3 values is its own commit, and it lands before the classifier commit. It is green on unfixed code: `AirConductor*` → `OTHER`, `FreeField*` → `OTHER` with an AC symbol, `Binaural` → `unknown`. Commit 2b replaces those expectations with the corrected values. The named business-rule assertions are added in that same commit, beside the updated snapshot.

**Bob — split the behavior commit.** Commit 2a is the web: widened schema, tolerant parse, symbols, and labels. Commit 2b is the API: the classifier and the scoring switch. 2a deploys before 2b.

**Bob — QVR-61 must not import an API test file.** QVR-61 is not in this repo, so it cannot be confirmed to live in `apps/api`. The id list is published from `@quiver/types` (ids and record names only). The XML, the `.bin` paths, and the defect flags stay in the `apps/api` test manifest, which imports the ids. QVR-61 imports `@quiver/types`.

**Mark, 2026-10-14 — HIMSA fixture licence approval.** Mark approved committing the HIMSA synthetic audiogram test pack to the private quiver repo. That approval is the licence for these fixtures. The pack is committed. There is no re-scope. Do not `it.skip`, `describe.skipIf`, `existsSync`, or an env flag that lets CI pass without the 31 records. A missing pack fails the test.

**BH-69-1 — sanitize before logging.** The unrecognized token is vendor data. Before it is handed to a logger, strip C0 and C1 controls (U+0000–U+001F and U+007F–U+009F, including CR, LF, TAB, and ESC), strip U+2028 and U+2029, and strip the bidi controls U+200E, U+200F, U+202A–U+202E, and U+2066–U+2069 (BH-69-1a). Then cap the result at 64 characters. Log that sanitized string only. Do not log the conditions object, the XML, a patient id, an org id, or a measure slug. The classifier stays pure (R3.4, R10.6): it returns the sanitized value and calls an injected `onUnrecognized` hook. Tests pass a spy, including a token that contains a line separator and a bidi override. Do not add a new bare `console.*` in the new module. R7.1's structured logger is not in the tree yet; thread the hook to the logger instance the harvest already holds, the same `Pick<Console, 'warn'>` shape [SunoClient](apps/api/src/cdr/adapters/suno/SunoClient.ts) already accepts.

**BH-69-3 — a missing stimulus is not air conduction.** This overrides the earlier note that an unset `stimulusOutput` stays in the score. `isAcScoringEar` is true only when `stimulusOutput` is the literal `AC` and `earSide` is `left` or `right`. Null conditions, a missing field, `''`, and whitespace are not `AC`. They are not stored as `AC`.

The named test is `missing StimulusSignalOutput is not air conduction`. It is pure. It does not read `created_at`, a deploy instant, or a database row. It calls the Bullseye extractor in [bullseyeMeasureExtract.ts](apps/api/src/services/bullseye/bullseyeMeasureExtract.ts) and the ASI extractor in [asiMeasureExtract.ts](apps/api/src/services/arrowSpeechIndex/asiMeasureExtract.ts) with three synthetic payloads: the field missing, `''`, and whitespace. Both return no thresholds for that ear.

Today those rows do count as AC, at `bullseyeMeasureExtract.ts` line 69 and `asiMeasureExtract.ts` line 53, because `!= null` lets an omitted field through. [sunoNoahHimsaProjections.ts](apps/api/src/cdr/adapters/suno/sunoNoahHimsaProjections.ts) lines 199 and 217 are what write the omission. Commit 2b deletes that scoring behavior.

**Legacy rows — Mark, 2026-10-14 15:58 CT.** The 15:42 acceptance (a source with no stimulus may be written unset) stands only for a row the live payload cannot classify. The backfill re-derives the stimulus type from the raw vendor record wherever it can: the HIMSA `StimulusSignalOutput` or the private-blob `StimulusOutput` on the live re-fetch. A stored `OTHER` or a stored omission whose live payload has `AirConductor` is rewritten to `AC` and stays in Bullseye and ASI. The backfill never rebuilds that type from `cdr_source_capture`. Re-projection does not invent `AC` when the live payload has no token. The summary integer is `audg_stimulus_undetermined`. Counts only. No patient data. The tests are in [Backfill](#backfill).

**Deploy-instant note. Not a test.** This slice adds no scoring exception keyed on `created_at`. If a later change proposes one, it may treat a missing stimulus as AC only when `cdr_patient_measure.created_at` is strictly before the prod deploy of commit 2b. `updated_at` is not the cutoff, because the backfill itself changes it. The BH-69-3 test does not encode that rule.

**One Mark-gated prod step.** The prod release of the commit-2b image onto the service, and the writing `runClinicalMeasuresBackfill`, are one step. Mark's go covers that writing run. It does not cover the dry run. Web commit 2a may ship earlier. It does not change scores. Do not put the 2b API image on the service and write the backfill later.

That closes this window. If 2b were live before the backfill, rows stored as `OTHER` from `AirConductor*` would stay out of Bullseye and ASI until the writing run re-derives them from the live payload, and a row the live payload cannot classify would leave both scores immediately, because the new extractor no longer treats an omission as AC. There is no production window between the release and the writing backfill.

**BH-69-2 — OTHER never reaches Bullseye or ASI from the web.** The tolerant parse maps an unknown stimulus enum to `OTHER` so the chart does not crash. That `OTHER` ear must not become an AC scoring input on the client either. `isAcScoringEar` lives next to the schema in `@quiver/types`. Both extractors use it. A web test parses a payload whose stimulus token is not in the enum, asserts the tolerant parse yields `OTHER`, and asserts `isAcScoringEar` is false. The same test asserts `toChartSeries` does not assign an `ac_*` symbol to that ear. [buildAudgFromEarFreqMap](apps/web/src/components/bullseye/bullseyeAudgUtils.ts) keeps hardcoding `stimulusOutput: 'AC'` and only reads the already-filtered left/right map; the test shows an empty map (the result when every threshold was `OTHER`) produces no ears.

**BH-66-3 — Done-when, with a test.** An unknown `StimulusSignalOutput` never classifies as `AC`. It fails closed to `OTHER` and stays out of Bullseye and ASI. The current `includes('ac')` match is the bug this test locks: a token such as `Acoustic` contains those letters and must still be `OTHER`. This is not optional.

**BH-66-1 — synthetic only.** The regression input and the snapshot hold synthetic or sanitized data. No names, dates of birth, dates of service, or real patient numbers. Prefer the HIMSA synthetic records over any Arrow export. If an Arrow-derived seed is ever required, record on the card that it was scrubbed before commit. REM values and initials are allowed under Mark's ruling. This plan does not use an Arrow export.

**Bob — backfill conventions QVR-70, QVR-71, and QVR-72 copy.** One `dryRun` flag, the count names, the re-derive rule, `audg_stimulus_undetermined`, the re-run test, the prod gates, BH-66-7, and BH-66-8 are defined once in [Backfill](#backfill). Those three cards inherit that section. They do not add a second flag or rename the counts.

**Backfill.** The only writer is the existing `runClinicalMeasuresBackfill` on [CdrHarvestService.ts](apps/api/src/services/cdr/CdrHarvestService.ts) (line 517), which already ends in `executeClinicalMeasuresBackfillBackground` and `upsertMeasureRow`. Do not add a second writer. Post the counts on the card. No patient slugs, names, or payloads. This plan does not run the backfill.

**BH-66-6 — summary.** The existing `patient_measure_backfill` object records the operator (the actor's public slug already on the ingestion run, not a display name and not a patient), the environment from [getEnvName](apps/api/src/config/env.ts), start and end in UTC (`startedAt`, `finishedAt`), the commit SHA, the missing-stimulus counts, and `audg_stimulus_undetermined`. The writing run also records a link to Mark's go. A prod dry run does not start when `getEnvName()` is prod and the commit SHA, the operator, or the environment is missing. It does not require the go link. A prod writing run does not start when any of those three is missing or the go link is missing. The card note stays the counts. The summary stays in the run row.

**Rollback waiver.** Mark, 2026-10-14 15:42 CT: no rollback for the QVR-69, QVR-70, and QVR-71 backfills. Mark, 2026-10-14 16:01 CT: stored rows get the Weber and AdditionalMasking backfill. It is the same Mark-gated run, and there is no rollback. Recovery is fix the code and re-run the corrected backfill through this same writer. Do not add `cdr_audg_projection_prior`, a migration, a restore mode, or a purge mode. BH-66-6b, BH-66-6c, and the prior-table column list are dropped. The audit summary and the dry-run count stay.

`commitSha` is not on the API task today. `QUIVER_VERSION` is, and on prod that value is the calver tag, not the git SHA. Putting the SHA on the task touches these files:

- [infra/envs/test/ecs_service.tf](infra/envs/test/ecs_service.tf) and [infra/envs/prod/ecs_service.tf](infra/envs/prod/ecs_service.tf) — add `QUIVER_COMMIT_SHA` to the `environment` map, next to `QUIVER_VERSION = var.api_version`.
- [infra/envs/test/variables.tf](infra/envs/test/variables.tf) and [infra/envs/prod/variables.tf](infra/envs/prod/variables.tf) — a variable next to `api_version`.
- [infra/modules/ecs_service/main.tf](infra/modules/ecs_service/main.tf) — `aws_ecs_task_definition.api` already copies `var.environment` into the container. No new resource. The module changes only if that copy stops being a straight pass-through.
- [.github/workflows/deploy-test.yml](.github/workflows/deploy-test.yml) and [.github/workflows/release-prod.yml](.github/workflows/release-prod.yml) — pass the new variable the same way they pass `api_version`. Both workflows already have `GITHUB_SHA` (the test image tag is `sha-${GITHUB_SHA}-r…`; the prod workflow prints `Tag commit: ${GITHUB_SHA}`).

The backfill runs in the API process, so this task definition is the one that must carry the variable. The summary reads `QUIVER_COMMIT_SHA`. It does not parse the image tag.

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

`isAcScoringEar` is true only when `stimulusOutput` is the literal `AC` and `earSide` is `left` or `right`. `SF`, `BC`, `OTHER`, a missing or empty stimulus, `binaural`, and `unknown` are false. Both extractors replace the `!= null && !== 'AC'` check with this function. A missing stimulus is not given an AC default. The backfill classifies from the live vendor payload. A known token is written as that class. A token that is not a known class is `OTHER`. A live payload with no token is unset, counted as `audg_stimulus_undetermined`, and leaves Bullseye and ASI (BH-69-3, Mark 2026-10-14 15:58 CT).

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
3. Post the prod dry-run count from the one-off ECS `RunTask` defined in [Backfill](#backfill). The command is `node dist/jobs/clinical-measures-backfill/run.js`. The service stays on the current image. That dry run is gated on the commit SHA, the operator, and the environment. It does not require Mark's go. Then release the 2b image onto the service and run the writing backfill as one Mark-gated step, only after the web image is serving. The writing run re-derives stimulus type from the live payload. Only `audg_stimulus_undetermined` leaves Bullseye and ASI. Mark, 2026-10-14 15:58 CT.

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

Mark's HIMSA fixture licence approval, 2026-10-14, is what allows this pack in the private quiver repo. QVR-61 does not read the XML and does not import this test directory.

The test runs every manifest record through the real `projectAudgFromHimsa`, and through `enrichAudgFromPrivateBlob` when that record has a private blob. It then runs `extractBullseyeMeasurements` and `extractAsiMeasurements`. Format 100 and 200 are not given a new binary parser. Their XML export is what `projectAudgFromHimsa` sees, which is the same shape Noah ES returns after `dataFmt=500`. For `Measure6.4.0`, `OtometricsMeasure6.4.0`, and `Unity6.4.0` the XML is Otometrics LocalSession, so the audiogram is read from the `.bin`. On commit, inspect those three files. If the `.bin` contains HIMSA 500 XML, feed that XML to the existing parser. If it does not, record that on the card and do not invent a binary parser in this slice. The manifest still lists the file, and the test asserts the documented input. It does not skip the record.

Snapshots store parsed `stimulusOutput`, `earSide`, `transducer`, symbol kind, point status, and the Bullseye and ASI frequency maps. They do not store raw XML or `pt:PublicData` (BH-66-4). Timestamps stay UTC (BH-B1); this slice does not change timestamp handling.

The characterization is its own commit, before the classifier, and it uses inline synthetic XML rather than the pack. It asserts today's wrong values: `AirConductor*` → `OTHER`, `FreeField*` → `OTHER` with an AC symbol, and `Binaural` → `unknown`. It is green on unfixed code. Commit 2b updates those expectations to the corrected values. If a pack record does not reproduce a defect, say so on the card rather than forcing the snapshot. The named assertions below sit beside the snapshot and are what would fail on the old code (R10.1, R10.2, R10.4). A regenerated snapshot alone is not the proof.

Named assertions:

- An `AirConductor*` record and an `InsertPhone*` record with the same thresholds produce the same Bullseye map and the same ASI map.
- The insert-phone map equals the pre-fix insert-phone map. Insert already classifies as `AC` via `phone` / `insert`, so this fix must not move it.
- A `FreeField*` record contributes no ASI thresholds.
- `SF`, `BC`, `binaural`, and `OTHER` contribute no AC scoring thresholds.
- `missing StimulusSignalOutput is not air conduction`: a missing field, `''`, and whitespace each yield no thresholds from `bullseyeMeasureExtract` and no thresholds from `asiMeasureExtract` (BH-69-3). The test does not mention `created_at`.
- A binaural point's `earSide` is `binaural`, not `unknown`.
- Every manifest record that has both a HIMSA body and a private blob gets the same `stimulusOutput` and `earSide` from both paths.
- `Acoustic` (contains `ac`, is not a known token) is `OTHER`, is logged only as the sanitized value, and is absent from both scores (BH-66-3, BH-69-1).
- The web tolerant parse accepts `SF`, `binaural`, and an unknown stimulus; the unknown one becomes `OTHER` and fails `isAcScoringEar` (BH-69-2).

The inline XML is the characterization commit and the named rules. The 31-record test is still required CI. It is not replaced by the inline cases. The pack is committed in this slice under Mark's 2026-10-14 HIMSA fixture licence approval.

## Backfill

Do not run prod from the implementation PR. QVR-70, QVR-71, and QVR-72 copy this section. The flag and the count names are defined here once.

`runClinicalMeasuresBackfill` takes one `dryRun` flag. There is no second mode name.

- `dryRun: true` uses the same projector. The summary integer is `audg_projection_would_change`. BH-66-7 below is the side-effect rule.
- `dryRun: false` is the writing run. The summary integer is `audg_projection_changed`. The writer compares stored AUDG `data` with the projected value and does not update the row when the two are byte-identical.

The backfill re-fetches live through `harvestAllNoahClinicalPatients` ([CdrHarvestService.ts](apps/api/src/services/cdr/CdrHarvestService.ts) lines 1130–1140) and never rebuilds from `cdr_source_capture`, so a re-run only reproduces the result exactly while the vendor's data is unchanged.

**Mark, 2026-10-14 15:58 CT — re-derive, then count what is left.** During the backfill, re-derive the stimulus type from the raw vendor record wherever that record has a token. The raw record is the live re-fetch: HIMSA `StimulusSignalOutput`, or the private-blob `StimulusOutput` when that is the raw field. `cdr_source_capture.raw_payload` is not an input. A stored `OTHER` or a stored omission is rewritten to the class the live payload classifies to, and an `AC` ear with `earSide` `left` or `right` stays in Bullseye and ASI. Only a row whose live payload still has no determinable type (missing, non-string, `''`, or whitespace) is written unset and drops out. The summary integer for that remainder is `audg_stimulus_undetermined`. The same integer is on the dry run and on the write. The summary carries the integer and no patient slug, name, or payload.

Two tests, both with the vendor payload on the client and a `cdr_source_capture` row that does not contain that payload:

- `live payload re-derives a stored OTHER ear`. The stored ear is `OTHER`. The client returns `AirConductorLeft` with thresholds. The writing run stores `AC`, `earSide` `left`, and `transducer` `headphone`. Both extractors return those thresholds. `audg_stimulus_undetermined` does not include the row.
- `undetermined stimulus stays out of Bullseye and ASI`. The client returns no `StimulusSignalOutput`. The writing run stores unset. `audg_stimulus_undetermined` is 1. Both extractors return no thresholds for that ear. The summary has no patient data.

Re-run safety test, named `second backfill leaves data byte-identical`. With the vendor payload held fixed, a second writing backfill reports `audg_projection_changed = 0` and leaves `cdr_patient_measure.data` byte-identical to the bytes from the first run. That test is what forces the compare before the update. QVR-70 and QVR-72 cite this name.

After the code is in test, an operator runs `dryRun: true`, then the writing run, for a synthetic test org. `patient_measure_backfill` records, next to `patientsProcessed`, `batchCount`, and `decodeFailures`, and with no patient data (BH-66-6):

- `operatorSlug` — the actor's public slug already stored on the ingestion run
- `environment` — [getEnvName](apps/api/src/config/env.ts) (`QUIVER_ENV`, else `ENV_NAME`)
- `startedAt` and `finishedAt` — UTC, the timestamps the run row already writes
- `commitSha` — `QUIVER_COMMIT_SHA` on the task, the full `GITHUB_SHA`
- `markGoUrl` — the link to Mark's go on this card. Required on the writing run only. The dry run starts without it.
- `missingStimulusBefore` — stored omissions that score as AC under today's guard.
- `missingStimulusAfter` — those stored omissions whose live payload still has no token, so they stay unset.
- `audg_stimulus_undetermined` — every ear whose live vendor payload has no determinable stimulus type. This includes `missingStimulusAfter`. Mark, 2026-10-14 15:58 CT. Counts only.
- `audg_tone_status_unrecognized` — QVR-70 BH-70-3. Tone points whose status is absent, not a string, or not a known status word. The same integer is on the dry run and the write. The token, level, frequency, and patient id are not logged.
- `audg_projection_would_change` on the dry run, or `audg_projection_changed` on the write. Not both names on one run.

A prod dry run is refused when `getEnvName()` is prod and the commit SHA, the operator, or the environment is missing. `markGoUrl` is not part of that check. The service stays on the current image. Do not call `syncClinicalMeasures` on the running service for this dry run, because that process is still the current image.

A prod writing run is refused when the commit SHA, the operator, or the environment is missing, or when `markGoUrl` is missing. End is written when the run finishes. The implementation PR does not fire either job. The card comment is those integers and nothing else.

**BH-66-7 — the prod dry run has no side effects.** Its only durable write is the ingestion-run summary row (`patient_measure_backfill` on `cdr_ingestion_run`). It still re-fetches from the vendor. It does not call `upsertNoahClinicalAction`, so it does not call `upsertCdrSourceCapture` ([noahClinicalUpsert.ts](apps/api/src/services/cdr/noahClinicalUpsert.ts) line 231) and it does not call `supersedePriorNoahEsCaptures` ([CdrCaptureUpsert.ts](apps/api/src/services/cdr/CdrCaptureUpsert.ts) line 120), which sets an older Noah ES `raw_payload` to null. It does not run the `OrgEhrConnection` update in `executeClinicalMeasuresBackfillBackground` ([CdrHarvestService.ts](apps/api/src/services/cdr/CdrHarvestService.ts) lines 1182–1187), so `harvestState`, `lastSyncAt`, `lastSyncRunId`, and `lastSyncStatus` stay as they were. It does not call `measureRepo.save`. The org ingest lease may be taken so the dry run does not overlap a live harvest, and it is released before the process exits.

Named test: `dry run leaves captures, harvest state, and measures unchanged`. Seed a capture whose `raw_payload` is non-null, a connection `harvestState` with a cursor, and a measure `data` blob. Run `dryRun: true` against a client that returns a different audiogram. Afterwards the capture's `raw_payload`, `superseded_at`, and `seen_count` are unchanged, `harvestState` and `lastSyncAt` are unchanged, the measure `data` is byte-identical, and no lease row remains. The new ingestion-run summary contains `audg_projection_would_change`.

**BH-66-8 — scope the one-off prod RunTask.** [scripts/cd/run-cdr-harvest-task.sh](scripts/cd/run-cdr-harvest-task.sh) is the harvest, not this backfill. Its container command is `node dist/jobs/cdr-harvest/run.js`, and `CDR_HARVEST_DRY_RUN` only skips `runScheduledHarvestTick`. It never calls `runClinicalMeasuresBackfill`.

The dry run is a Terraform task definition in [infra/envs/test/cdr_harvest.tf](infra/envs/test/cdr_harvest.tf) and [infra/envs/prod/cdr_harvest.tf](infra/envs/prod/cdr_harvest.tf), family `quiver-<env>-api-clinical-measures-backfill`, image set to the commit-2b digest. Applying that definition does not change the API service. The `RunTask` `containerOverrides` are only:

- `command`: `["node", "dist/jobs/clinical-measures-backfill/run.js", "--org", "<org-slug>"]`
- `CLINICAL_MEASURES_BACKFILL_DRY_RUN` = `true`
- `CLINICAL_MEASURES_BACKFILL_OPERATOR` = a `user.slug`
- `QUIVER_COMMIT_SHA` = the commit-2b SHA

`--org` is an argument of that command because `runClinicalMeasuresBackfill` takes one org. It is not a fifth environment override. The new entrypoint is [apps/api/src/jobs/clinical-measures-backfill/run.ts](apps/api/src/jobs/clinical-measures-backfill/run.ts). It loads the operator slug, requires a `user` row with that `slug` and `deactivatedAt` null, and exits non-zero before the vendor call and before inserting the run row when no such user exists. It then calls `runClinicalMeasuresBackfill(orgId, userId, { dryRun: true })`.

The task role is the existing harvest role `quiver-<env>-cdr-harvest-task` ([cdr_harvest.tf](infra/envs/prod/cdr_harvest.tf)), with the policy in [docs/iam/harvest-task-role.policy.json](docs/iam/harvest-task-role.policy.json). Nothing broader, and not `quiver-<env>-api-task`. That role already has `kms:Decrypt` on the app-fields CMK (`AppFieldsKms` in the policy, and `AllowProdHarvestTaskRoleDirectCrypto` / the test twin in [app_fields_kms.tf](infra/security-audit/app_fields_kms.tf)). `resolveBearerToken` decrypts `org_ehr_connection.bearer_token_ciphertext` with purpose `org_ehr_connection.bearer_token` and subject the org slug. That ciphertext is the vendor credential the re-fetch needs. The Suno base URL is a platform setting in the database. No new Suno secret is added.

Database credentials stay in the task definition `secrets` block, `valueFrom` the existing `db-credentials` secret (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`), the same mapping `module.cdr_harvest` uses. The execution role stays `module.ecs_service.execution_role_arn`. Secrets are not `RunTask` overrides, command arguments, log lines, or fields on the run row. The entrypoint does not log `process.env` or the decrypted bearer token.

`ecs:RunTask` on this task family, conditioned on `ecs:cluster`, and `iam:PassRole` for the harvest task role and that execution role, are granted only to `github-actions-deploy-test` ([infra/envs/test/iam_github.tf](infra/envs/test/iam_github.tf)) and `github-actions-deploy-prod` ([infra/envs/prod/iam_github.tf](infra/envs/prod/iam_github.tf)). The EventBridge scheduler role that launches `node dist/jobs/cdr-harvest/run.js` does not receive this family. Those deploy roles already have `AdministratorAccess`; this slice does not add that managed policy and does not remove it. The explicit statement is the grant that remains when that policy is tightened.

The task runs in `module.network.private_subnet_ids` with the harvest task security group and `assignPublicIp` false, the same network block as the scheduled harvest target in [ecs_scheduled_precompute/main.tf](infra/modules/ecs_scheduled_precompute/main.tf).

The card gets `audg_projection_would_change`, `missingStimulusBefore`, `missingStimulusAfter`, and `audg_stimulus_undetermined` from the prod dry run before anyone writes. Releasing the 2b image onto the service and running the writing pass are one Mark-gated step, only after the web image is serving. The writing pass records `audg_projection_changed`, `missingStimulusBefore`, `missingStimulusAfter`, and `audg_stimulus_undetermined` from the rows it saw. The dry run counts `audg_stimulus_undetermined` from the same live payload and does not write the re-derived ear (BH-66-7).

## Rollback waiver

Mark, 2026-10-14 15:42 CT: no rollback for the QVR-69, QVR-70, and QVR-71 backfills. Mark, 2026-10-14 16:01 CT: stored rows get the Weber and AdditionalMasking backfill. It is the same Mark-gated run, and there is no rollback. If a prod run writes the wrong projection, fix the code and re-run `runClinicalMeasuresBackfill`. Do not add `cdr_audg_projection_prior`, a TypeORM migration for it, a restore mode, or a purge mode. BH-66-6b, BH-66-6c, and the prior-table list (backfill-only insert, column set, idempotent restore, 30-day purge) are out. The audit summary and the dry-run count stay.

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

BH-69-1, BH-69-1a, BH-69-2, and BH-69-3 are specified above. BH-66-3 and the BH-66-6 summary are done-whens. BH-66-6b and BH-66-6c are waived.

## What QVR-70, QVR-71, and QVR-72 extend

They branch from `feature/qvr-69-audiogram-parser-66a`. They import the schema and the manifest. They do not copy `AudgDataV1`, the classifier, or the XML. A field they add is optional. An enum value they add has a tolerant-parse mapping and ships web-first. They inherit the one `dryRun` flag on `runClinicalMeasuresBackfill`, the re-derive rule, and the count names defined in [Backfill](#backfill): `audg_projection_would_change` for the dry run, `audg_projection_changed` for the write, and `audg_stimulus_undetermined` for a live payload with no determinable stimulus type.

| Card | Extends | Leaves alone |
| --- | --- | --- |
| QVR-70 CNT/DNT/NotMeasurable | `audgTonePointV1Schema.status` in [audgDataV1.ts](packages/types/src/audiogram/audgDataV1.ts). Today it is a free string (`TonePointStatus`). The no-response arrow and `isNoResponseStatus` in [audg-data.ts](packages/core-ui/src/components/audiogram/audg-data.ts). Expected status fields on `HIMSA_13_RECORDS` snapshots. | The stimulus classifier. Symbol kinds for AC, BC, SF, and binaural. |
| QVR-71 SPL→HL | A level unit beside `levelDb` on `audgTonePointV1Schema`. `levelDb` is the raw `StimulusLevel` with no unit. `clampAudiogramDbHl` stays display-only. Expected HL columns on the same snapshots. The numbers `extractBullseyeMeasurements` and `extractAsiMeasurements` read. | Transducer labels. The AC scoring predicate. This slice must not convert units. |
| QVR-72 Weber/masking | `earSide: 'binaural'` from this slice, for Weber. A Weber collection on `AudgDataV1` in the same schema file. `masked` and `maskingLevelDb`, which already exist on the tone point, and the existing `bc_*_masked` symbol kinds. Stored rows get the same Mark-gated backfill. Mark, 2026-10-14 16:01 CT: there is no rollback. | Measure-level `EarSideKey`. A binaural point must still not become the measure ear. This slice must not reinterpret masking. A prior-values table for that backfill. |

QVR-68 adds key entries for the `sf` and `binaural` kinds declared here. It does not declare a parallel `AudiogramSymbolKind`.

QVR-61 imports `HIMSA01`–`HIMSA31` from `@quiver/types` (`himsa13Ids.ts`). It does not import `apps/api` test files. QVR-61 is not in this repo, so the package export is the id list either way.

## Commit order

1. Move `AudgDataV1` to `@quiver/types` with the enums unchanged. API and core-ui import it. Tests stay green. No classifier change.
2. Inline synthetic XML that asserts today's wrong D1–D3 values. Its own commit. Green on unfixed code. Lands before the classifier.
2a. Web only. Widen the schema, add the tolerant parse, and add symbols and labels. The API does not write `SF`, `binaural`, or `transducer` in this commit, and it does not switch scoring.
2b. API. One classifier, delete both old functions, and switch scoring to `isAcScoringEar` (literal `AC` only). Update the characterization expectations to the corrected values. Add `missing StimulusSignalOutput is not air conduction`, covering a missing field, `''`, and whitespace, against both extractors, with no `created_at`.
3. The HIMSA pack, the id list in `@quiver/types`, the test manifest, the 31-record CI test, and the BH-66-2a size test. Committed under Mark's 2026-10-14 HIMSA fixture licence approval. Do not skip the test.
4. Docs, `pnpm updocs`, and the coverage includes.

The implementation PR states the web-then-API deploy order (2a before 2b), that the prod dry run is a one-off ECS `RunTask` on the 2b image while the service stays on the current image and does not require Mark's go, and that the service release and the writing backfill are one Mark-gated step. It states Mark's 2026-10-14 15:58 CT rule: re-derive stimulus type from the live vendor payload, never from `cdr_source_capture`, and leave Bullseye and ASI only for `audg_stimulus_undetermined`. It states the rollback waiver. Mark, 2026-10-14 16:01 CT: the QVR-72 backfill is the same Mark-gated run, and there is no rollback.

## Out of scope

CNT/DNT/NotMeasurable (QVR-70), SPL→HL (QVR-71), Weber/masking (QVR-72), the display key (QVR-68), new measures (QVR-67), QA seeding (QVR-61). Changes to Bullseye or ASI scoring formulas. A native 100/200 parser. A second backfill writer. A prior-values table, restore, or purge for the QVR-69, QVR-70, QVR-71, or QVR-72 backfills. Any Python.

## Done when

The card's done-when list, plus the notes above. In particular: the pack is committed under Mark's 2026-10-14 HIMSA fixture licence approval, and the CI fixture test is never skipped; BH-66-3 and BH-69-3 each have a named test, and the BH-69-3 test has no `created_at`; the backfill re-derives stimulus type from the live vendor payload and never from `cdr_source_capture`; `live payload re-derives a stored OTHER ear` and `undetermined stimulus stays out of Bullseye and ASI` both pass; `audg_stimulus_undetermined` is the count of rows that still drop out, with `missingStimulusBefore` and `missingStimulusAfter` kept; a second writing backfill with the vendor payload held fixed reports `audg_projection_changed = 0` and leaves `data` byte-identical; `runClinicalMeasuresBackfill` has one `dryRun` flag, the dry run counts `audg_projection_would_change`, and the write counts `audg_projection_changed`; the dry run's only durable write is the summary row, and `dry run leaves captures, harvest state, and measures unchanged` passes; the prod dry run command is `node dist/jobs/clinical-measures-backfill/run.js` on the harvest task role, in private subnets, with no public IP, and `run-cdr-harvest-task.sh` is not that command; the prod dry run is refused without the commit SHA, the operator, or the environment, and it does not require `markGoUrl`; the service release and the writing run are one Mark-gated step, and the writing run is also refused without `markGoUrl`; there is no prior-values table, including for the QVR-72 backfill, which Mark ruled on 2026-10-14 at 16:01 CT is the same Mark-gated run and has no rollback; the prod step has not been run; the card note is counts only.
