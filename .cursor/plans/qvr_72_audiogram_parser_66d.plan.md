---
name: QVR-72 audiogram parser 66d
overview: "Slice 66d of the HIMSA audiogram parser. Weber and AdditionalMasking become optional fields on the AudgDataV1 QVR-69 owns. No display, no scoring, and SupplementaryData stays on the raw capture. This page is the build contract. It extends QVR-69's schema, classifier, and @quiver/types id list; it does not copy them."
todos:
  - id: schema
    content: Add optional weber and additionalMasking on the shared AudgDataV1, with Weber earSide binaural
    status: pending
  - id: mapper
    content: Commit 1b is the API mapper, including a masker with no stimulus value staying unset
    status: pending
  - id: web-first
    content: Commit 1a is web only — optional fields and the tolerant parse — and deploys before the API
    status: pending
  - id: three-records
    content: Assert the three ids imported from @quiver/types, and leave Bullseye and ASI snapshots unchanged
    status: pending
  - id: stored-rows
    content: Option (i) inherits QVR-69's dryRun flag, gates, and no-rollback reading
    status: pending
  - id: tests-docs
    content: Named business-rule tests, 90% floor on new and changed modules, docs, and updocs
    status: pending
isProject: false
---

# QVR-72 — Audiogram parser 66d

Slice 4 of 4. It branches from `feature/qvr-69-audiogram-parser-66a` and extends the files named in that plan's [What QVR-70, QVR-71, and QVR-72 extend](qvr_69_audiogram_parser_66a.plan.md#what-qvr-70-qvr-71-and-qvr-72-extend). QVR-69 ships the single `AudgDataV1`, the single `classifyStimulusSignalOutput`, and the id list `HIMSA_13_RECORD_IDS` from `@quiver/types` ([himsa13Ids.ts](packages/types/src/audiogram/himsa13Ids.ts)). The `apps/api` test manifest imports those ids and adds paths. This slice imports `@quiver/types`. It does not copy the schema, the classifier, the id list, or the XML.

QVR-69 commit 2a is the web image that accepts `binaural`. QVR-69 commit 2b is the API classifier and the scoring switch. This slice's commit 1a deploys after 2a. This slice's commit 1b deploys after 1a. On `audgDataV1.ts`, a new field is optional, and a new enum value has a tolerant-parse mapping and ships web-first. This slice follows that rule.

QVR-68 owns how Weber and masking are drawn. QVR-70 (point status) and QVR-71 (level unit) may land on the same schema file and the same snapshots before this implementation starts. This slice adds its own keys beside whatever those slices added. It leaves their columns alone.

No application code lands with this plan. The Python port that produced the original matrix stays out of quiver and out of noah-tools.

No new PHI surface. The fields ride the existing AUDG payload, behind the existing PHI gate. Fixtures are the HIMSA synthetic records QVR-69 checks in, plus inline synthetic XML (BH-72-1, below). Weber levels, lateralization, and masking levels are clinical values: they stay out of logs, audit `details`, and error payloads (R7.2).

## What is wrong today

`projectAudgFromHimsa` in [sunoNoahHimsaProjections.ts](apps/api/src/cdr/adapters/suno/sunoNoahHimsaProjections.ts) reads `ToneThresholdAudiogram`, the two speech audiograms, `UncomfortableLevel`, and `FrequenciesUsedForToneAverage`. It never reads `Weber`, `AdditionalMasking`, or `SupplementaryData`. Those elements survive only inside the raw Noah payload. That is D6, on three of the 31 synthetic records: `Format502AudSample`, `GSI 2.11`, and `OtoAccess 2.2`.

Tone-point masking is already parsed. `mapTonePointsFromHimsa` stores `masked` and `maskingLevelDb` from that point's own `Masked`, `MaskingFrequency`, and `MaskingLevel` / `MaskingDBLevel`. That is a different element from `AdditionalMasking`. This slice leaves the tone-point mapping as it is.

`pickBetterAudg` in [sunoNoahPrivateAudiogramProjections.ts](apps/api/src/cdr/adapters/suno/sunoNoahPrivateAudiogramProjections.ts) returns the private projection alone when its score is higher. A spread of the HIMSA object happens only on the merge path. Anything this slice adds to the HIMSA result has to be copied across on the private-wins path, or enrichment drops it.

After QVR-69 commit 2a, `parseAudgData` lives on the schema in `@quiver/types`. Zod strips keys the schema does not name. A web image that does not know `weber` and `additionalMasking` drops them and still draws the chart. Commit 1a teaches that parse to keep the keys. Commit 1b is the API image that writes them, and it ships only after 1a is serving. Display stays QVR-68's.

## Locked

- One schema. `weber` and `additionalMasking` are optional keys on the `AudgDataV1` in [packages/types/src/audiogram/audgDataV1.ts](packages/types/src/audiogram/audgDataV1.ts). The API file and [audg-data.ts](packages/core-ui/src/components/audiogram/audg-data.ts) keep importing that type from `@quiver/types`. There is no `AudgDataV2`. A new enum value on this file has a tolerant-parse mapping in commit 1a, before commit 1b writes it.
- Weber's ear is `binaural`, the value QVR-69 adds to `AudgEarSide`. Lateralization (where the patient heard the tone) is a separate field. A `Left` or `Right` suffix on Weber's `StimulusSignalOutput` does not become the Weber ear.
- One classifier. AdditionalMasking's transducer, stimulus, and masker ear come from `classifyStimulusSignalOutput`. This slice does not substring-match and does not revive `stimulusOutputFromAudMeasurementConditions` or `normalizeStimulusOutput`.
- Tone-point `masked` and `maskingLevelDb` stay the point's own masking. `AdditionalMasking` is a sibling collection. `bc_*_masked` symbol kinds stay the tone-point symbols QVR-69 left in place. This slice does not draw with them.
- Weber and AdditionalMasking are stored off `ears`. [deriveMeasureEarSideFromAudg](apps/api/src/cdr/adapters/suno/sunoNoahPrivateAudiogramProjections.ts) keeps reading ears and speech sections only. A binaural Weber point stays off the measure ear. Measure-level [EarSideKey](apps/api/src/cdr/adapters/suno/sunoEarSide.ts) stays `left|right|unknown`. Device [EarSideKey](packages/types/src/earSides.ts) stays `left|right|bilateral`.
- Bullseye and ASI do not read the new keys. Their frequency maps on the shared snapshot stay equal to the parent snapshot for all 31 records.
- SupplementaryData stays on the raw capture. The parsed object has no field for it.
- The three records are asserted by the id `HIMSA_13_RECORD_IDS` already assigns in `@quiver/types`. This slice does not copy the XML, the `.bin` files, or the id list. Mark approved the fixtures on 2026-10-14. There is no licence re-scope.
- Commit 1a (web) is deployed before commit 1b (API).
- Stored rows are an open choice, pending a Mark/LeBron ruling. Both options are in [Stored rows](#stored-rows). The implementation does not pick, and it does not run a backfill from the implementation PR.
- TypeScript only.

## Review notes folded in

**Bob.** Weber and AdditionalMasking are optional parsed fields. This slice adds no display and no scoring. The three records are asserted by the id imported from `@quiver/types`. The change stays that small: schema, one mapper, retention when the private projection wins, the web parse, the three expected-result rows, and the tests that lock the exclusions.

**Bob — split commit 1.** Commit 1a is the web: the optional keys and the tolerant parse. Commit 1b is the API: the mapper and the write. 1a deploys before 1b. Same shape as QVR-69's commits 2a and 2b.

**Bob — schema-file rule.** The new keys are optional, so a row written before them still parses. Lateralization and Weber's `earSide` have a tolerant-parse mapping in `parseAudgData`, and that mapping ships in commit 1a before commit 1b writes a value.

**BH-72-1.** BH-66-1 and BH-66-4 apply to this slice's fixture and snapshot extensions.

- **BH-66-1 — synthetic only.** Inline fixtures and the three-record expected values use the HIMSA synthetic pack, or inline XML with fake frequencies and a fixed non-clinical token. No names, dates of birth, dates of service, or real patient numbers. This slice does not use an Arrow export. REM values and initials stay under Mark's ruling from QVR-69; this slice does not add any.
- **BH-66-4 — parsed values only.** The snapshot extension stores `weber` and `additionalMasking` as parsed fields. It does not store raw XML, `SupplementaryData`, or `pt:PublicData`.

BH-66-2 (entity expansion and the capture-size cap) stays on the shared parser, where QVR-69 already specifies it. This slice does not open a second parser.

## Schema

Edit [packages/types/src/audiogram/audgDataV1.ts](packages/types/src/audiogram/audgDataV1.ts) only. Reuse `AudgEarSide`, the stimulus enum, and the optional `transducer` enum from that file.

`weber`, optional. Absent when the record has no Weber points. An empty array is not written.

```ts
weber?: {
  earSide: 'binaural'
  transducer?: 'headphone' | 'insert' | 'bone' | 'sound_field'
  points: Array<{
    frequencyHz: number
    lateralization: 'left' | 'right' | 'midline' | 'unknown'
  }>
}
```

`earSide` is the literal `binaural` on the collection, once. It is not repeated on each point, so a point cannot be stored as a left or right ear.

`additionalMasking`, optional. Absent when no point has both a frequency and a masking level.

```ts
additionalMasking?: Array<{
  frequencyHz: number
  maskingLevelDb: number
  earSide?: 'left' | 'right' | 'binaural' | 'unknown'
  stimulusOutput?: 'AC' | 'BC' | 'SF' | 'OTHER'
  transducer?: 'headphone' | 'insert' | 'bone' | 'sound_field'
}>
```

`earSide`, `stimulusOutput`, and `transducer` are omitted when the classifier leaves them unset. A missing masker side is not defaulted to left or right, and it does not use the tested-ear fallback inside `earFromHimsaSide`.

Rows written before this slice have neither key. Both keys are optional, so those rows still parse. `conditions` on tone ears stays the open `AudMeasurementConditions` bag QVR-69 specified. Scoring and labels keep reading `stimulusOutput`, `earSide`, and `transducer` on `ears`. They do not read `weber` or `additionalMasking`.

## Mapper

New module: [apps/api/src/cdr/adapters/suno/audgWeberMasking.ts](apps/api/src/cdr/adapters/suno/audgWeberMasking.ts).

`projectAudgFromHimsa` calls it and copies the result onto the object it already returns. The mapper is pure (R3.4, R10.6): it takes the `HIMSAAudiometricStandard` record and returns the two optional values. It does not log. An unrecognized lateralization becomes `unknown`. It is not passed to QVR-69's `onUnrecognized` hook, and it is not written to a logger. Clinical values stay out of logs (R7.2).

`mapWeber` reads `Weber` / `weber` on the standard. It accepts the shapes `fast-xml-parser` emits:

- One object or an array, wrapped with the existing `asArray` pattern.
- Point objects under `TonePoints`, `WeberPoint`, or `WeberPoints`, each with `StimulusFrequency` and a lateralization element.
- When no point objects exist, parallel `StimulusFrequency` and lateralization lists on the Weber object, zipped by index. Unequal lengths yield no points.

Lateralization is the first present of `WeberValue`, `WeberLocation`, and `Lateralization`. Match the whole token, case-insensitive, after trim.

| Token | lateralization |
| --- | --- |
| `Left` | `left` |
| `Right` | `right` |
| `Center`, `Midline`, `Middle` | `midline` |
| Anything else, including empty, `Binaural`, and strings that merely contain `left` or `right` | `unknown` |

`earSide` on the collection is `binaural` even when `AudMeasurementConditions.StimulusSignalOutput` is `BoneConductorLeft` or `BoneConductorRight`. `transducer` is set only when `classifyStimulusSignalOutput` returns one. A Weber section with no usable points omits `weber`.

`mapAdditionalMasking` reads `AdditionalMasking` / `additionalMasking`. Each section may carry `AudMeasurementConditions`. Points use `StimulusFrequency` or `MaskingFrequency` for `frequencyHz`, and `MaskingLevel` or `MaskingDBLevel` for `maskingLevelDb` — the same level aliases as the tone-point mapper, stored on this collection only. A point with `StimulusLevel` and no masking level is dropped. `StimulusLevel` is never copied into `maskingLevelDb`. The section's `StimulusSignalOutput` goes through `classifyStimulusSignalOutput` for `stimulusOutput`, `earSide`, and `transducer`. A masker with no stimulus value stays unset: null `AudMeasurementConditions`, a missing `StimulusSignalOutput`, `''`, and whitespace after trim leave `stimulusOutput`, `earSide`, and `transducer` off the point. The frequency and the masking level are still kept when both are present. The point is not stored as `AC`, and it does not take a left or right default from `earFromHimsaSide`. The named test is `a masker with no stimulus value stays unset`. It matches the missing-stimulus cases QVR-69 commit 2b locks for tone ears, applied here to the masker fields.

If `Format502AudSample` names a child element that is not in the lists above, add that name as one more alias in this same module and extend the assertion for that manifest id. One mapper, one alias list.

`SupplementaryData` is not read. A document that contains it projects with no extra key, and the element's text is absent from `JSON.stringify` of the parsed result.

A Weber-only or AdditionalMasking-only document still returns an `AudgDataV1` with `ears: []` and the collection set. Today `projectAudgFromHimsa` returns null when ears, speech, and uncomfortable level are all empty. The new collections count as content. A document with none of those, and no usable Weber or AdditionalMasking point, still returns null.

The existing `isArray` callback in [sunoNoahXmlDecode.ts](apps/api/src/cdr/adapters/suno/sunoNoahXmlDecode.ts) already forces arrays for repeated HIMSA children such as `TonePoints`. Add the repeated children this mapper reads (`AdditionalMasking`, and `WeberPoint` / `WeberPoints` when the records use them) to that same list, so one point and many points have one shape. `SupplementaryData` is not added. This is the same parser QVR-69 configures. There is no second parser.

## Private-blob retention

The private-blob path does not grow a Weber reader. Weber and AdditionalMasking are public HIMSA elements.

`mergeAudgProjections` already spreads the HIMSA object, so the new keys survive that path. `pickBetterAudg` does not. When it returns the private projection and a HIMSA projection exists, it keeps the HIMSA `weber` and `additionalMasking` whenever the private object omitted them. That copy lives in `retainHimsaWeberAndMasking` in the new module, called from `pickBetterAudg`.

`scoreAudgProjection` does not gain points for Weber or AdditionalMasking. A private projection must not lose a comparison, and a HIMSA projection must not win one, because these fields exist. `shouldEnrichFromPrivateBlob` does not treat a missing Weber as a reason to open the blob.

## Web, then API

[parseAudgData](packages/core-ui/src/components/audiogram/audg-data.ts) preprocesses, then parses, on top of the tolerant pass in QVR-69 commit 2a:

- A Weber `lateralization` outside `left|right|midline|unknown` is replaced with `unknown`. The rest of the document is kept.
- A Weber `earSide` other than `binaural` is replaced with `binaural`.
- An AdditionalMasking ear outside `AudgEarSide` uses the same replacement QVR-69 already applies to ears (`unknown`).
- A document that omits both keys parses as it does today.

`toChartSeries` keeps iterating `audg.ears` only. Weber and AdditionalMasking add no series, no symbol kind, and no label. `resolvePointSymbol`, `earDisplayLabel`, and [audiogram-symbols.tsx](packages/core-ui/src/components/audiogram/audiogram-symbols.tsx) stay as QVR-69 left them. QVR-68's key entries read these fields later. They do not declare a second enum, and this slice does not add a key entry for them.

Deploy order, added to the paragraph QVR-69 writes in the implementation PR and in [docs/noah-clinical-measures.md](docs/noah-clinical-measures.md):

1. QVR-69 commit 2a is already a precondition. That web image accepts `binaural`, which is the ear Weber stores. QVR-69 commit 2b may ship before or with this slice. It does not write `weber` or `additionalMasking`.
2. Release the web image from commit 1a. Its schema retains `weber` and `additionalMasking`, and `parseAudgData` applies the preprocess above.
3. Release the API image from commit 1b only after that web image is serving.

Old web plus commit 1b still draws the chart, because Zod strips unknown keys, and it drops Weber and AdditionalMasking on the client. That is the failure this order avoids. Commit 1a plus the current API still renders documents that lack the keys. There is no changelog file. The implementation PR body is the release note. The person who tags the release copies the deploy-order paragraph into the tag message.

## Stored rows

**Pending Mark/LeBron ruling.** Two ways to treat rows already stored. This plan records both. The implementation picks neither until Mark and LeBron rule, and it does not run a backfill from the implementation PR. The card then records which option, and the other one is dropped.

**(i) Mark-gated backfill.** This option inherits QVR-69's [Backfill](qvr_69_audiogram_parser_66a.plan.md#backfill). It does not add a second writer, a second flag, or different count names. `runClinicalMeasuresBackfill` takes that one `dryRun` flag.

- `dryRun: true` uses the same projector and does not call the measure writer. The summary integer is `audg_projection_would_change`.
- `dryRun: false` is the writing run. The summary integer is `audg_projection_changed`. The writer compares stored AUDG `data` with the projected value and does not update the row when the two are byte-identical.

The backfill re-fetches live through `harvestAllNoahClinicalPatients` ([CdrHarvestService.ts](apps/api/src/services/cdr/CdrHarvestService.ts) lines 1130–1140) and never rebuilds from `cdr_source_capture`, so a re-run only reproduces the result exactly while the vendor's data is unchanged.

The audit summary is the one in that section: operator, environment, start and end in UTC, `commitSha` from `QUIVER_COMMIT_SHA`, and `markGoUrl` on the writing run only. This slice does not add those fields a second time. A row whose `weber` or `additionalMasking` would appear, or does appear, is the count. The card comment is that integer and nothing else.

A prod dry run is refused when `getEnvName()` is prod and the commit SHA, the operator, or the environment is missing. `markGoUrl` is not part of that check. In prod the dry run is a one-off ECS `RunTask` on the commit-1b image, the same shape as [scripts/cd/run-cdr-harvest-task.sh](scripts/cd/run-cdr-harvest-task.sh): register that image and run it once. The service stays on the current image. Do not call `syncClinicalMeasures` on the running service for this dry run, because that process is still the current image. The one-off process calls `runClinicalMeasuresBackfill` with `dryRun: true`.

A prod writing run is refused when the commit SHA, the operator, or the environment is missing, or when `markGoUrl` is missing. Releasing the commit-1b image onto the service and running the writing pass are one Mark-gated step, only after commit 1a is serving. The implementation PR does not fire either job.

Re-run safety test. With the vendor payload held fixed, a second writing backfill reports `audg_projection_changed = 0` and leaves `cdr_patient_measure.data` byte-identical to the bytes from the first run.

**Mark, 2026-10-14 15:42 CT.** No rollback. The same decision covers option (i). This backfill only adds parsed fields and changes no scoring. That is Ford's reading, flagged to Mark. Recovery is fix the code and re-run the corrected backfill through this same writer. Do not add `cdr_audg_projection_prior`, a migration, a restore mode, or a purge mode.

**(ii) New harvests only.** Commit 1b writes `weber` and `additionalMasking` when a harvest projects the action. Stored rows stay as they are. This slice does not run `runClinicalMeasuresBackfill` for these keys and does not add a count, because nothing rewrites existing `data`. A row gains the keys the next time that action is harvested.

## Scoring and the measure ear

[extractBullseyeMeasurements](apps/api/src/services/bullseye/bullseyeMeasureExtract.ts) and [extractAsiMeasurements](apps/api/src/services/arrowSpeechIndex/asiMeasureExtract.ts) keep reading `ears` through `isAcScoringEar`. They do not read `weber` or `additionalMasking`. `isAcScoringEar` stays the literal-`AC` predicate from QVR-69 commit 2b. A masker with no stimulus value is unset on `additionalMasking`, and it is not promoted to `AC` by being copied onto an ear.

`deriveMeasureEarSideFromAudg` does not read the new keys. A Weber lateralization of `left`, and an AdditionalMasking row whose masker ear is `left`, leave the measure ear on the same AC / known-ear result as the same document without those sections. A document whose `ears` are empty and whose only content is Weber returns `unknown`.

## Fixture and snapshots

Extend the shared test QVR-69 adds under [apps/api/src/cdr/adapters/suno/__tests__/himsa13/](apps/api/src/cdr/adapters/suno/__tests__/himsa13/). Import `HIMSA_13_RECORD_IDS` from `@quiver/types`. The test manifest imports that same list and holds the paths. Find these record names on the id list and assert by that id:

| Record name | What the assertion locks |
| --- | --- |
| `Format502AudSample` | Parsed `weber` and `additionalMasking` from that file |
| `GSI 2.11` | Parsed `weber` and `additionalMasking` from that file |
| `OtoAccess 2.2` | Parsed `weber` and `additionalMasking` from that file |

The assertion is the parsed value, not the spelling of a child tag. Each of the three ids has at least one retained value: a Weber point, an AdditionalMasking point, or both, matching what that file contains. If one of the three names is missing from the manifest, or a named record has neither element, stop and say so on the card. Do not invent a point, and do not skip the record.

The snapshot QVR-69 writes gains `weber` and `additionalMasking` on those three ids only, as parsed fields (BH-66-4). The other 28 records' snapshots stay byte-for-byte. On all 31 records, the Bullseye frequency map and the ASI frequency map stay equal to the parent snapshot. QVR-70's status column and QVR-71's level-unit column, if they are already on the snapshot, stay as those slices wrote them.

Inline synthetic XML, in the commit-1b mapper test, proves the rules. The three-record assertions are still required CI. They are not replaced by the inline cases, and they are not skipped with `it.skip`, `describe.skipIf`, `existsSync`, or an env flag. Mark approved the fixtures on 2026-10-14. The pack is the one QVR-69 checks in. This slice does not check in a second copy of the XML.

Named assertions (R10.1, R10.2, R10.4, R10.5). A regenerated snapshot is not the proof.

- Each of the three ids from `HIMSA_13_RECORD_IDS` retains the Weber and AdditionalMasking values in that record, and the Weber collection's `earSide` is `binaural`.
- `a masker with no stimulus value stays unset`. Null conditions, a missing `StimulusSignalOutput`, `''`, and whitespace leave `stimulusOutput`, `earSide`, and `transducer` off that AdditionalMasking point. The frequency and the masking level remain.
- A tone point's `masked` and `maskingLevelDb` are unchanged by an `AdditionalMasking` sibling with a different level.
- `BoneConductorLeft` on Weber's conditions still stores Weber `earSide` `binaural`. The lateralization stays whatever the Weber value says.
- `Acoustic` as a Weber lateralization is `unknown`. A token that merely contains `left` is `unknown`.
- A document that differs only by `weber` and `additionalMasking` produces the same Bullseye map and the same ASI map.
- `deriveMeasureEarSideFromAudg` returns the same ear for that pair of documents. Weber-only returns `unknown`.
- A private projection that outscores HIMSA still carries the HIMSA `weber` and `additionalMasking`.
- `SupplementaryData` text is absent from the parsed object.
- A record with neither element omits both keys.
- `parseAudgData` retains both keys, rewrites a bad Weber ear to `binaural` and a bad lateralization to `unknown`, and `toChartSeries` returns the same series as the ears alone.
- An AUDG document written before this slice, with neither key, still parses.

Inline XML uses fake frequencies and the token `SYNTHETIC-SUPPLEMENTARY` inside `SupplementaryData`. That token is how the absence assertion is checked. It is not a clinical note.

## Docs and coverage

Update [docs/noah-clinical-measures.md](docs/noah-clinical-measures.md), then `pnpm updocs`. The page is in the operator-docs manifest (`noah-clinical-measures`).

- §3.1 — `Weber` and `AdditionalMasking` are public elements of `HIMSAAudiometricStandard`. `SupplementaryData` is left on the raw capture.
- §6.1 — the projection keeps optional `weber` (ear `binaural`, lateralization separate) and `additionalMasking`. Neither is scored. Neither is drawn. Tone-point masking is unchanged. The web-then-API sentence names commit 1a before commit 1b. The stored-row choice stays out of this page until Mark and LeBron rule. New harvests writing the keys is true under both options, and that is the sentence the page carries.

Operators read that page in `/admin/docs`. Describe the behavior in complete sentences. Do not link a Linear card, `AGENTS.md`, or this plan.

Bullseye and ASI formulas do not change, so [docs/bullseye-engineering.md](docs/bullseye-engineering.md) and [docs/arrow-speech-index-engineering.md](docs/arrow-speech-index-engineering.md) stay as QVR-69 left them.

No new route, no new feature key, no `packages/api-client` method. The AUDG payload already travels on the patient-detail response. The chart in `@quiver/core-ui` does not grow a call site for these fields. That UI note is explicit: display is QVR-68.

Coverage (R9.3, R10.3). The floor is 90% statements, branches, functions, and lines, `perFile: true`, on every new or changed module. Do not turn the floor on for a whole package, and do not lower a threshold that already exists.

- Add [audgWeberMasking.ts](apps/api/src/cdr/adapters/suno/audgWeberMasking.ts) to `coverage.include` in [apps/api/vitest.config.ts](apps/api/vitest.config.ts), beside the files QVR-69 added, and extend that package's coverage invocation so this module's tests run. Leave the existing entries on the list.
- The schema file is already on [packages/types/vitest.config.ts](packages/types/vitest.config.ts) once QVR-69's tests clear 90%. Extend those tests for the two optional objects so the file still clears 90%.
- [audg-data.ts](packages/core-ui/src/components/audiogram/audg-data.ts) is already on [packages/core-ui/vitest.config.ts](packages/core-ui/vitest.config.ts) from QVR-69. The preprocess and the "series unchanged" test live there.

`sunoNoahHimsaProjections.ts`, `sunoNoahPrivateAudiogramProjections.ts`, and `sunoNoahXmlDecode.ts` stay off the per-file floor if untouched branches would miss 90%. The new behavior is in `audgWeberMasking.ts`. The call sites are covered by the named assertions. Do not add assertion-free tests to push a number up (R10.4).

## Security notes

BH-72-1 is the constraint on this slice's fixtures and snapshots. BH-66-1 and BH-66-4 are restated in [Review notes folded in](#review-notes-folded-in). They are in force for the inline XML, the three-record expected values, and the snapshot extension.

`SupplementaryData` can carry vendor free text. Leaving it unparsed keeps that text on the raw capture, which is already stored, and out of the projection, the snapshot, logs, and audit `details`. The mapper does not log the element.

Unrecognized lateralization is not logged. AdditionalMasking's `StimulusSignalOutput` still goes through QVR-69's classifier, including that slice's sanitized `onUnrecognized` hook, when the token is unknown. This slice does not log a second copy.

## Commit order

1a. Web only. Optional `weber` and `additionalMasking` on the shared schema, the tolerant `parseAudgData` preprocess, and a test that `toChartSeries` still iterates `ears` only. The API does not write the keys in this commit. Lands after QVR-69 commit 2a, which is what taught the web `binaural`.
1b. API. `audgWeberMasking.ts`, the call from `projectAudgFromHimsa`, `retainHimsaWeberAndMasking`, the `isArray` names, and the inline synthetic tests, including `a masker with no stimulus value stays unset`. Deploys only after commit 1a is serving. Same order as QVR-69 commit 2b after commit 2a.
2a. Expected `weber` and `additionalMasking` for the three ids imported from `@quiver/types` (`HIMSA_13_RECORD_IDS`). Parsed-field snapshot extension. Bullseye and ASI maps stay equal to the parent snapshot. Mark approved the fixtures on 2026-10-14. The three-record test is required CI.
2b. [docs/noah-clinical-measures.md](docs/noah-clinical-measures.md), `pnpm updocs`, and the coverage include.

The implementation PR states the deploy order (QVR-69 commit 2a, then commit 1a, then commit 1b) and that the stored-row choice is pending a Mark/LeBron ruling. If they pick option (i), it states the inherited backfill: the prod dry run is a one-off ECS `RunTask` on the commit-1b image while the service stays on the current image, gated on the commit SHA, the operator, and the environment, and the service release plus the writing run are one Mark-gated step. It states Ford's reading that Mark's no-rollback decision covers option (i), flagged to Mark. It does not run a backfill.

## Out of scope

Display and key entries (QVR-68). Parsing `SupplementaryData`. Point status (QVR-70). SPL→HL (QVR-71). New measures (QVR-67). QA seeding (QVR-61). Changes to Bullseye or ASI formulas. New symbol kinds, including any reuse of `bc_*_masked` for AdditionalMasking. A second `AudgDataV1`, a second classifier, a second id list, or a second copy of the HIMSA pack. A new backfill writer. Option (i) uses the writer QVR-69 names. Any Python.

## Done when

The card's done-when list, plus the notes above. In particular: `weber` and `additionalMasking` are optional on the shared `AudgDataV1`; commit 1a ships before commit 1b; the three records are asserted by ids imported from `@quiver/types`; `a masker with no stimulus value stays unset`; Bullseye and ASI snapshots are unchanged; both stored-row options are written and the choice is pending a Mark/LeBron ruling; option (i) inherits QVR-69's single `dryRun` flag, re-fetches live and reproduces exactly only while the vendor's data is unchanged, runs the prod dry run as a one-off ECS `RunTask` on the commit-1b image while the service stays on the current image, refuses that dry run without the commit SHA, the operator, or the environment, and records Ford's reading that Mark's no-rollback decision covers it, flagged to Mark; BH-66-1 and BH-66-4 hold for this slice's fixture and snapshot extensions; the 90% per-file floor covers every new or changed module.
