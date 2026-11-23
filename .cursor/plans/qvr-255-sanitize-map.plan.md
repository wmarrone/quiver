---
name: QVR-255 sanitize map
overview: Plan only. Stop path-walking JSON that does not need a per-key rule, keep the columns that scrub or remap, and fail PR CI when a code-defined path-mapped key has no map entry. No code in this pull request.
todos:
  - id: map-v15
    content: Bump the classification map to version 15, apply the column calls, and add a draft determination row
    status: pending
  - id: drop-warning
    content: Record unknown-key drops as ancestor plus other and a count, on the run record and the log, capped per column
    status: pending
  - id: key-check
    content: Add the closed path-mapped list, the vendor exception list, and the code-artifact key check
    status: pending
  - id: tests
    content: Add the AC tests at the real sanitize entry points, including the pipeline run record
    status: pending
  - id: docs
    content: Update the operator page for the drop warning and the whole-column columns, then run pnpm updocs
    status: pending
  - id: human-sign
    content: Mark signs map_version 15 before any prod-clone run
    status: pending
isProject: false
---

# QVR-255: Make sanitization and mapping less fragile

Plan only. The implementation pull request builds this file and does not edit it. This launch names no rollup branch. Bob, Blackhat, and Radar review this plan in one pass before any code.

Base: master `b9b1bdc7e00f76cf142907a9ced1886b09a971d5`. Card `updatedAt`: `2026-11-23T23:03:35.334Z`. There is no `docs/research/QVR-255.md`. The launch names the attached card copy as the brief. The code on that master is the source of truth for current behavior.

No PHI, hostnames, account ids, or credential values in this file. Clinical reference data is not in this change. The measure paths stay as they are on this master.

## Questions for LeBron

One question, for Blackhat. It does not reopen Mark's Q1, Q2, or R4b.

The questionnaire schema now has identifier-shaped keys the map does not list. `assertSafeJsonIds` fails a run when one of those keys is present and unmapped (`safeJsonIds.ts:8-10` and `50-63`). This plan's key check reads those keys from the schema sources below and, so the check can pass on current code, adds a `key_path_remap` row for each missing one: `action: keep`, `semantic_role: operational_metadata`, `identifies: none`, notes in the same words as the existing questionnaire ids ("Questionnaire item id. Not a row id.").

Keys already visible at this SHA, all local ids written with `questionIdField` or `sectionIdField`:

- `schema.scaleDefinitions[].id` (`packages/types/src/schemas/questionnaires/itemTypes/scale.ts:8-9`)
- `schema.questions[].rows[].id` (`scaleGrid.ts:9-10`, `rowGrid.ts:9-10`)
- `schema.questions[].rows[].scaleDefinitionId` (`scaleGrid.ts:14`)
- `schema.questions[].subFields[].id` (`composite.ts:10-11`)
- `schema.questions[].columns[].id` (`rowGrid.ts:18`, columns use `subFieldSchema`)

Confirm each of these stays `keep`. A key that is a Quiver row id has to be `structural_remap` instead, with a `remap_domain`. The reader may find further identifier-shaped keys in the named schema files; the same confirmation covers those, and the implementation lists every path it adds in the implementation PR body.

Three stale map paths stay so an older stored document still has a rule: `schema.questions[].showIf.questionId` (`classification-map.yaml:1198`), `schema.scoring[].terms[].questionId` (`1204`), and `schema.scoring[].subscales[].termQuestionIds` (`1216`). `schema.sections[].id` (`1210`) is still emitted and stays too. `showIf` is now `path` (`shared.ts:72-100`). Score terms are now `path` (`questionnaires.ts:135-141`). Subscales are now `termPaths` (`questionnaires.ts:160-166`).

## Left to a human

The card has one step whose text starts with `Human step:`.

1. **Human step: Mark signs the determination for the new map version.** Same gate as QVR-216. The implementation lands `map_version: 15` with `determiner: draft` and `role: unsigned`. `assertDetermined` refuses that row for `source: 'prod-clone'` (`loadMap.ts:169-173`). Mark sets `determiner` to `Mark` and `role` to `privacy officer` on the version 15 row when he merges the implementation. He then updates the unsigned-file expectations so they match the signed row: `determination.test.ts` and `preflight.test.ts`. The hash of `classification-map.yaml` does not change when only `expert-determination.yaml` changes. Versions 5 through 12 and 14 stay signed. The version 13 row stays the historical draft it is today. Version 14 keeps the hash `61002e0114da217055eac57075d360f0913919ca5403c428a3354e7b7dea0159` (`expert-determination.yaml:64-69`).

AC4 is Blackhat's confirmation, on this plan and again on the implementation diff, that no PHI scrub or id remap was weakened. This plan does not treat that confirmation as given.

No acceptance criterion in this card is proved only by a prod-clone sanitize run. The tests below use the real in-process entry points. A production pack, and the CloudWatch copy of `run.final`, appear only after Mark has signed and someone runs the released sanitizer. This plan does not run that and does not edit a workflow or a tag.

## Verdicts this plan follows

The latest verdicts are the work. Full text is under "Reviewer verdicts (verbatim)".

- **Blackhat R2 `4ea2d915` (OK WITH FOLD-INS).** BH255R-6, BH255R-7, and BH255R-8 are already in the card. This plan implements them: a closed vendor list with an `unmapped: drop` test and a key-check for every other path-mapped column (BH255R-6); the run record and the log store the nearest mapped ancestor, `<other>`, and a count, with no raw key and no value, capped per column (BH255R-7); `unmapped: drop` means unknown keys are dropped and recorded, including on the two PHI-capable columns AC3d pins (BH255R-8). His note that a top-level plain JSON value is copied as stored stays out of scope (`jsonPathWalk.ts:259`, `dropUnmapped.ts:175`).
- **Bob R2 `652169b2` (OK).** No remaining numbered findings. F1 through F4 stay as folded into R3, AC2, AC3, AC3c, R4, and R2. The goal's vendor-column exception is the closed list in this plan.
- **Radar `97b10389` (APPROVED).** The spec is the one this plan builds. The human step in R2 is item 1 under "Left to a human".

## Column calls

A column is path-mapped when the loaded map has a `path` whose parent column is that column (`parentColumn`, `jsonPathWalk.ts:220-232`). `jsonPathWalk` walks a `keep` column only when such a path exists, and it skips safe tables (`jsonPathWalk.ts:264-270`). `assertSafeJsonIds` still walks every safe JSON column and throws on an identifier-shaped key that is not covered (`safeJsonIds.ts:50-63`). `unmapped: drop` is legal only on a phi column that has path children (`expandSafe.ts:36-51`).

R1 keeps a per-path map where a column mixes PHI with other data, or where a path is the scrub, the guard, or the remap. R4b pins the two columns that already drop. R5 keeps every `structural_remap` and every scrub. R2 is the `result_counts` change.

| Column | Call | Why, on this master |
| --- | --- | --- |
| `cdr_patient_measure.data` | Stay path-mapped. Vendor exception. | Mixes clinical fields with device identity. `unmapped: drop` at `classification-map.yaml:4095-4102`. Shape is the vendor document. R4b. |
| `noah_es_event.reference_ids_json` | Stay path-mapped. Code artifact `NoahEsReferenceId`. | R4b. `unmapped: drop` at `8713-8719`. `resourceId` is `scrub_fake` / `opaque` / `identifies: patient` at `8726-8731`. Stored shape is `{ rel, resourceId }` (`noahEsReferenceIds.ts:4`). |
| `workflow_response.scores` | Stay path-mapped. Code artifact `StoredScore`. | `scores[].subscales` is `guard: subscales_number_map` (`classification-map.yaml:8401-8407`). The guard allow-list is loaded per row (`applyJsonWrites.ts:157-165`). A column-level call passes `allowedKeys: null` and the guard returns `{}` (`guardNumberMap.ts:17-21`, `applyColumnWrites.ts:317-318`). Removing the sibling keep paths would make `name`, `value`, and `band` fail the walk. |
| `scheduled_work_item.result_counts` | Whole column. Add `guard: errors_summary_counts`. Delete the 20 path entries. | R2. The only writer keeps finite numbers (`scheduledWorkQueue.ts:658-666`). The guard already nulls a string and keeps a finite number (`guardErrorsSummary.ts:8-24`) and already runs on a column (`applyColumnWrites.ts:53-60` and `492-496`). The table stays `class: phi` (`classification-map.yaml:7532-7537`). |
| `workflow_response.scoring_provenance` | Whole column keep. Delete the five path entries. | Every path is `action: keep`, `identifies: none`, no guard (`8416-8455`). The column entry stays `keep`. No scrub is removed. |
| `cdr_source_capture.omitted_paths_json` | Whole column. Delete the path entry. Leave the column guard. | The column and the path both set `guard: plain_path_segments` (`5478-5495`). The column guard already maps an array through `guardPlainPathSegments` (`guardPaths.ts:37-41`, `applyColumnWrites.ts:375-396`). The path is what puts the column in the walk. |
| `vcp_plan_revision.working_snapshot` | Stay on `key_path_remap`. | The paths remap org, location, unit, scope, and slugs (`1054-1148` and `1149-1160`). R5. |
| `vcp_plan_frozen_month.payload` | Stay on `key_path_remap`. | `groupSlug` and `parentGroupSlug` are `structural_remap` (`1133-1148`). R5. |
| `vcp_plan.default_model` and `vcp_plan_unit.model` | Stay on `key_path_remap`. | `activeScenarioId` and `scenarios[].id` are identifier-shaped (`vcpPlan.ts:16-29`, `archimedes/types.ts:31-32`). Unmapped, they fail `assertSafeJsonIds`. They are `keep` because they are local ids (`1161-1184`). |
| `workflow_definition.schema` | Stay on `key_path_remap`. Add the missing local-id paths from the question above. | Safe table (`8340-8345`). The walk that fails is the identifier-key walk, not the phi walk. |
| `marketing_support_list_download_grant.member_slugs_json` | Stay. One array path. | `structural_remap` of patient slugs (`1062-1069`). The entity type is `string[]` (`MarketingSupportListDownloadGrant.ts:47-48`). R5. |
| `rpt_org_location_monthly_kpi_snapshot.primitives` | Stay the one `numeric_object` path. | `key_path_remap` path `primitives`, `shape: numeric_object` (`1055-1061`). Children are open numeric keys. `kpiSnapshotDrift.test.ts` already fails a non-numeric field. This card does not add a path per primitive. |
| `scheduled_work_item.payload_json` | Unchanged. | `json_walk: ignore` (`7616-7624`). The allowlist stays one column (`jsonWalkIgnore.ts:8`). |

`errors_summary_counts` also keeps a boolean and a nested numeric object (`guardErrorsSummary.ts:11-15`). R2 says to use that guard. This plan does not change it. AC1 asserts a new finite number is kept and a string value is absent.

## What already exists

Citations are master `b9b1bdc7e00f76cf142907a9ced1886b09a971d5`.

| Fact | Where |
| --- | --- |
| Map version 14, signed by Mark | `classification-map.yaml:1`, `expert-determination.yaml:64-69` |
| `result_counts` keep column and the 20 paths | `classification-map.yaml:7633-7764` |
| Keys the map omits: `rowsDeleted`, `rowsInserted`, `monthsVisited` | Written at `scheduledWorkHandlers.ts:361-363` and `scheduledWorkQueue.ts:768-770`. Absent from the path list above. |
| Walk throws `unmapped json path` unless the column drops | `jsonPathWalk.ts:68-80` |
| Drop rebuilds an object from mapped keys and logs `collapsedPath` | `dropUnmapped.ts:85-120` and `132-135`. `collapsedPath` keeps an identifier-shaped key (`dropUnmapped.ts:8-18`). |
| Log filter allows that prefix and only checks path shape | `log.ts:36`, `log.ts:51-58`, `log.ts:124-128` |
| `run.final` has `reason` and no drop list | `auditRecord.ts:249-271`. `finishRun` writes it (`runPipeline.ts:279-318`). `state` is the sanitize result (`runPipeline.ts:85-138`). |
| Coverage gate fails an unmapped table or column | `coverageGate.ts:65-86`. Live test throws `unmapped column cdr_patient.given_name` (`realSchema.integration.test.ts:198-203`). |
| That gate runs in PR CI on a non-draft, non-plan-only PR | `.github/workflows/ci-pr.yml:637-644` (`SANITIZE_REAL_SCHEMA=1`). The job is skipped for this plan-only PR (`.github/scripts/classify-pr-paths.sh:12`). |
| Sanitize unit tests run in `unit-rest` | `.github/workflows/ci-pr.yml:191-215`. Package script `test` is `vitest run --coverage`. |
| Planner-primitives pin reads a type as text | `plannerPrimitivesDrift.test.ts`. KPI pin reads `MonthlyKpiPrimitives` the same way (`kpiSnapshotDrift.test.ts:78-127`). |
| Fixture `jsonDocs` feed `streamQuery` only | `pipelineFixture.ts:327-334`. `dropUnmapped` reads with `query` (`dropUnmapped.ts:151-155`). |
| Pipeline test that already reaches `run.final` | `runPipeline.unmappedPath.test.ts` |
| Operator page copied by `pnpm updocs` | `docs/sanitized-data-operations.md`. Manifest `apps/api/src/operatorDocs/manifest.ts:173-175`. The drop sentence is the maintenance paragraph (the page's "Table class" bullet). |
| `payload_json` ignore rejection | `payloadJsonIgnore.test.ts` |
| Draft signer allowed only for `source === 'local'` | `loadMap.ts:169-173` |

## Map and determination

`classification-map.yaml` line 1 becomes `map_version: 15`.

Delete these path entries and no others:

- The 20 `scheduled_work_item.result_counts.*` entries from `ambiguous` through `visitRowsUpdated` (`7639-7764`).
- The five `workflow_response.scoring_provenance[].*` entries (`8421-8455`).
- The `cdr_source_capture.omitted_paths_json[]` entry (`5487-5495`).

On `scheduled_work_item.result_counts`, add `guard: errors_summary_counts` and replace the notes with: the whole object is kept, the guard nulls a string, and keys are not listed one by one. Do not set `json_walk`, `unmapped`, or `class: safe`.

Leave the `scoring_provenance` column entry as `keep`. Leave the `omitted_paths_json` column guard in place.

Add the questionnaire `key_path_remap` rows from "Questions for LeBron" once Blackhat confirms `keep`. Do not delete the three stale questionnaire paths.

Do not edit a `cdr_patient_measure.data` path, a `reference_ids_json` path, a `key_path_remap` remap, or `payload_json`.

Append a version 15 row to `expert-determination.yaml`: `determiner: draft`, `role: unsigned`, `date` the UTC date of the implementation commit, `map_sha256` the sha256 of the edited map bytes (`loadMap.ts:121-137`), `bad_value_addendum_sha256` the same pin the version 14 row carries (`80bc7960a6fc9ee01034ceb51a2cf52ab6b3f28a3add55c9cb78a7384eecf7e7`), and a rationale of at least 20 characters that names the whole-column `result_counts` guard and says the row does not authorize a prod-clone pack until Mark signs it. Leave the version 14 row byte-for-byte, including its hash.

`determination.test.ts` then expects live `map_version` 15, a version 15 row whose hash equals `loadMap(...).mapSha256`, `determiner` `draft`, `assertDetermined(..., 'local')` resolving, and `assertDetermined(..., 'prod-clone')` throwing `/not signed/`. It expects the version 14 hash to stay the literal `61002e0114da217055eac57075d360f0913919ca5403c428a3354e7b7dea0159`. `preflight.test.ts` expects the real determination file to refuse `prod-clone` until Mark signs, and `local` to resolve. `loadMap.test.ts` and `payloadJsonIgnore.test.ts` expect version 15.

## Drop warning

New module `infra/ops/sanitize/src/schema-coverage/jsonDropWarning.ts`. It owns the recorded shape. `dropUnmapped.ts` calls it and does not grow a second formatter. `collapsedPath` is deleted in the same change; after that it has no caller (`knip`).

A dropped path that `pathIsCovered` rejects is recorded as the nearest covered ancestor, then `.<other>`, plus the count of dropped keys under that ancestor. The ancestor is the longest prefix of the dropped path for which `pathIsCovered` is true. When no prefix is covered, the ancestor is the column name. A covered path that is tallied because the value has the wrong shape (`dropUnmapped.ts:106-112`) is recorded as that mapped path. A mapped path is safe to store. A raw key is not.

The cap is 20 entries per column. The literal `20` is what the tests assert. Ancestors are sorted by path. When a column has more than 20 distinct ancestors, the first 19 are stored and every remaining count is added to one overflow entry whose path is `<column>.<other>`. The raw key is never a segment of a stored path, a log line, or `run.final.reason`.

`reportDropped` logs one line per recorded entry: `dropped json path <table>.<recorded path>` with `{ count }`. The same entries are returned from `dropUnmappedColumns` and from `applyJsonWrites`. `writePhases` (`runWrites.ts:59-75`) changes its return from the orphan array to `{ orphans, jsonKeyDrops }`. Its one caller, `transformAndCheck` (`sanitizeConnection.ts:160-169`), assigns `orphans` as it does today and assigns `jsonKeyDrops` on the result. `RunState` is that result object (`runPipeline.ts:92-138`).

`buildRunFinal` adds `json_key_drops`: an array of `{ table, column, path, count }`. Empty when there are none. `assertNoSecret` already walks the strings. The field is additive. `reason` stays the failure code it is today.

`SCHEMA_PATH` (`log.ts:36`) gains one optional suffix, `\.<other>`, so the new log line still passes `operationalDetail`. A segment that is a surname still fails that check. `log.test.ts` asserts both.

QVR-147 is unchanged. This card does not edit `src/badValues/`. An unexpected key on a column without `unmapped: drop` still throws `unmapped json path <table>.<path>` (`jsonPathWalk.ts:77-79`), including the key, as QVR-216 recorded. The `<other>` form is only the drop warning.

## Key check and closed lists

New module `infra/ops/sanitize/src/schema-coverage/pathMappedColumns.ts`.

`PATH_MAPPED_COLUMNS` is the closed list, exactly these strings:

- `cdr_patient_measure.data`
- `noah_es_event.reference_ids_json`
- `workflow_response.scores`
- `vcp_plan_revision.working_snapshot`
- `vcp_plan_frozen_month.payload`
- `vcp_plan.default_model`
- `vcp_plan_unit.model`
- `workflow_definition.schema`
- `marketing_support_list_download_grant.member_slugs_json`
- `rpt_org_location_monthly_kpi_snapshot.primitives`

`VENDOR_SHAPED_JSON_COLUMNS` is the closed exception list. One entry: `cdr_patient_measure.data`. It is not a pattern.

New module `infra/ops/sanitize/src/schema-coverage/jsonKeyArtifacts.ts` reads source as text, the way `plannerPrimitiveFields` does. It does not import `apps/api`. The identifier predicate moves from `safeJsonIds.ts:8-10` into `identifierKey.ts`. `safeJsonIds.ts` and the artifact reader both call that function. One predicate.

Artifacts:

| Column | What the reader returns | Source |
| --- | --- | --- |
| `noah_es_event.reference_ids_json` | Every field of `NoahEsReferenceId`, prefixed `reference_ids_json[].` | `apps/api/src/services/noahEs/noahEsReferenceIds.ts` |
| `workflow_response.scores` | Every field of `StoredScore`, prefixed `scores[].` | `packages/types/src/schemas/questionnaires.ts` (`export type StoredScore`) |
| `vcp_plan_revision.working_snapshot` | Identifier-shaped fields of `VcpPlanWorkingSnapshot`, following `VcpPlanUnitModel` and `ArchimedesScenarioInput` | `VcpPlanRevision.ts`, `packages/types/src/api/vcpPlan.ts`, `packages/types/src/archimedes/types.ts` |
| `vcp_plan_frozen_month.payload` | Identifier-shaped fields of `VcpPlanFrozenMonthPayload`, prefixed `payload.` | `VcpPlanFrozenMonth.ts` |
| `vcp_plan.default_model` and `vcp_plan_unit.model` | Identifier-shaped fields of `VcpPlanUnitModel`, including `scenarios[].id` | `vcpPlan.ts` and `archimedes/types.ts` |
| `workflow_definition.schema` | Identifier-shaped keys in the questionnaire schema objects, prefixed `schema.` | `questionnaires.ts` and `packages/types/src/schemas/questionnaires/itemTypes/` (`shared.ts`, `scale.ts`, `scaleGrid.ts`, `rowGrid.ts`, `composite.ts`). Test files are not read. |
| `marketing_support_list_download_grant.member_slugs_json` | The single path `member_slugs_json[]` while the entity field is `string[]` | `MarketingSupportListDownloadGrant.ts` |
| `rpt_org_location_monthly_kpi_snapshot.primitives` | No per-key paths. The column is covered because the loaded entry is `path: primitives`, `shape: numeric_object`, and `kpiSnapshotDrift.test.ts` still rejects a non-numeric field. | The entity type that test already reads |

A phi column's artifact is every field, because `jsonPathWalk` fails any unknown key. A safe column's artifact is the identifier-shaped fields, because that is the walk that fails the run. Non-identifier fields on a safe document do not fail `assertSafeJsonIds` and do not get new path rows.

The failure message names the column, the missing key, and the path to add. Example, as a literal the test asserts: `workflow_response.scores: key "band" has no map entry. Add a path entry for scores[].band.`

`member_slugs_json` fails with `marketing_support_list_download_grant.member_slugs_json: the code type is no longer string[]. Update the map path.` when the entity field changes.

The vendor column has no artifact. Its test is the `unmapped: drop` assertion.

## Tests

Each row is a new or extended test. The entry point is the production function or the CI job that runs it. "Goes red when" is a change to that function or to the named source, with the test left as written. Tests assert literals from this plan, not an imported constant. New files are at 90% line and branch coverage (`R10`).

| Id | Entry point | Proves | Goes red when |
| --- | --- | --- | --- |
| QVR-255-AC1-walk | `jsonPathWalk` on the loaded map, one `scheduled_work_item` row whose `result_counts` is `{"rowsDeleted":4}` | The new key does not throw | A `result_counts` path entry is put back, so `keepParents` walks the column |
| QVR-255-AC1-guard | `applyColumnWrites` with the loaded map and a fake connection, same object plus `"note":"QV255SENTINEL"` | `rowsDeleted` stays `4` and the sentinel string is absent from the written JSON | The column guard is removed, or `guardErrorsSummary` stops nulling strings |
| QVR-255-AC2-gate | Existing `coverageGate` in `realSchema.integration.test.ts` (sanitize-integration, `ci-pr.yml:637-644`) plus a unit call that adds a json column to a live schema and omits it from the map | An unmapped column still throws `unmapped column <table>.<column>`. A new table still throws `unclassified table` | `assertLiveColumnsMapped` or `assertLiveTablesMapped` skips that column or table |
| QVR-255-AC2-key | `jsonKeyArtifacts` + `loadMap` of `classification-map.yaml`, run from the sanitize `test` script in `unit-rest` | Each artifact key has a map path. The message tells the developer what to add | A field is added to the fixture source the reader already accepts, and the checker ignores it. The live test also goes red when `StoredScore` gains a field the map lacks |
| QVR-255-AC2-vendor | `loadMap` | `cdr_patient_measure.data` is the only vendor entry and its column entry is `unmapped: drop` | The list is built from a pattern, the column loses `unmapped: drop`, or a second column is added without that setting |
| QVR-255-AC2-partition | `loadMap` and `PATH_MAPPED_COLUMNS` | Every path-mapped column is either on the vendor list or has an artifact case, including `numeric_object` for `primitives` | A path parent is on neither list |
| QVR-255-AC3-list | `loadMap` | The set of parent columns of `path` entries equals `PATH_MAPPED_COLUMNS` | A path is added under `result_counts`, `scoring_provenance`, or `omitted_paths_json`, or a path parent is missing from the list |
| QVR-255-AC3b-record | `runPipeline` through `runWritableFixture`, same shape as `runPipeline.unmappedPath.test.ts` | An unknown key on an `unmapped: drop` column is absent from the written document. `run.final.json_key_drops` has the table, the column, the ancestor plus `<other>`, and a count. The audit JSON and stdout omit the raw key and the sentinel. The 21st distinct ancestor folds into the overflow entry | The fixture `query` handler must return `jsonDocs` rows for the drop `SELECT`, because today only `streamQuery` sees them (`pipelineFixture.ts:327-334`). The test goes red when `transformAndCheck` stops copying `jsonKeyDrops`, when the log uses `collapsedPath`, or when the cap is not applied |
| QVR-255-AC3b-pin | `loadMap` and `jsonPathWalk` / `stripUnmapped` | For the two R4b columns, unknown keys are still dropped. Their path actions, guards, and scrubs match a literal snapshot taken from this master. The new field on `run.final` is the only new behavior | A `data` or `reference_ids_json` path action, `fake_format`, or `unmapped` value changes |
| QVR-255-AC3c-unclassified | `coverageGate` and `jsonPathWalk` | A JSON column with no map entry fails the gate. A walked column with paths and no `unmapped` throws on an unknown key | The gate ignores JSON, or `notePath` copies an unknown key when `drop` is false |
| QVR-255-AC3c-omit | `jsonPathWalk` | Omitting `unmapped` on a path-mapped phi column still throws `unmapped json path` | The walk treats a missing `unmapped` as drop |
| QVR-255-AC3c-secret | `applyJsonWrites` and `buildRunFinal` | The raw key and the value are absent from the update SQL, the `json_key_drops` field, and the log line. The recorded path contains `<other>` and the count | `reportDropped` writes the raw key, or the record stores the value |
| QVR-255-AC3c-ignore | Existing `payloadJsonIgnore` loader check, plus the loaded map | `json_walk: ignore` on any column other than `scheduled_work_item.payload_json` throws `json_walk ignore is not named for` | `JSON_WALK_IGNORE_COLUMNS` gains `result_counts` |
| QVR-255-AC3c-safe | `loadMap` | `scheduled_work_item` is `class: phi`. `result_counts` has no `class: safe` | The table class line becomes `safe`, which makes `jsonPathWalk` skip it (`jsonPathWalk.ts:268`) |
| QVR-255-AC3d | `loadMap`, `stripUnmapped`, and the resourceId scrub path in `applyJsonWrites` | `reference_ids_json[].resourceId` is still `scrub_fake`, `fake_format: opaque`, `identifies: patient`. `data` still has `unmapped: drop` and the same path rows as this master. A synthetic unknown key is dropped and a mapped field is kept | Either column's scrub or path list changes |
| QVR-255-AC3d-patient | `loadMap` | Every `identifies: patient` entry's `action` is the action it has on this master. The test holds that list as literals | An entry that scrubs or remaps a patient identifier is switched to a copying `keep` |
| QVR-255-AC4 | Blackhat's review of the implementation diff, using the pins above | No PHI scrub or id remap was weakened | A pin above goes red, or Blackhat sends the diff back |

`QVR-255-AC3b-record` is the test that the warning is on the run record the pipeline writes. `buildRunFinal` alone is not that test. A unit test of `buildRunFinal` still checks the field shape, the empty default, and that a value containing `@` is rejected by the existing secret walk.

The QVR-147 blank-and-count tests stay as they are. This card does not add a case there. The fail-closed rows above are what go red if an unexpected key starts to be copied or blanked.

## Docs

Update `docs/sanitized-data-operations.md` in two places, then run `pnpm updocs`.

- The "When a run fails" paragraph keeps the `unmapped_json_path` reason for a column that still fails the run. It does not describe the drop warning as a failure.
- The "Table class" bullet currently says an unknown key on the two drop columns is removed and the run report names the path. Say instead that the report and the log store the nearest mapped ancestor, `<other>`, and a count, with no raw key and no value, at most 20 entries per column. Say that `scheduled_work_item.result_counts` is a whole column with the numeric guard, that `workflow_response.scoring_provenance` is a whole column, and that `cdr_source_capture.omitted_paths_json` stays on its column guard. `payload_json` stays the one `json_walk: ignore` column.

The operator page must not link to a repo-only path. `infra/ops/sanitize/README.md` is already behind the live map version. This card does not rewrite that history.

## Deploy

No migration. No feature flag. The sanitizer is one image: the map, the determination file, and the code ship together. An unsigned version 15 row refuses a prod-clone run and still allows `transform --local`. If a deploy stops halfway, the previous image is still the signed version 14 map and the previous code. The new `json_key_drops` field is only on `run.final` from the new image. Nothing in the API or the web reads it.

There is no backfill. Mark's signature is the human step above. The implementation does not tag and does not merge.

## Out of scope

- Editing `src/badValues/` or the QVR-147 blank-and-count rule.
- Changing `payload_json`, the two R4b path maps, or any `structural_remap`.
- Changing `guardErrorsSummary` itself.
- A prod-clone sanitize run, a workflow edit, or a `v*` tag.
- Top-level JSON that is a plain value rather than an object or array.

## Reviewer verdicts (verbatim)

### comment 97b10389, Radar (Platform PO), 2026-11-23T23:02:59.433Z

**Radar (Platform PO): spec sign-off, APPROVED**

Both reviewers are clear on the current description. Blackhat's final round is OK WITH FOLD-INS ([4ea2d915](https://linear.app/arrow-audiology/issue/QVR-255#comment-4ea2d915)), and BH255R-6 through BH255R-8 are folded in. Bob is OK ([652169b2](https://linear.app/arrow-audiology/issue/QVR-255#comment-652169b2)), with no remaining craft findings. Mark's Q1, Q2 and R4b are in the spec. Following Bob's note, the goal sentence now names the vendor-column exception.

A human can move this to Ready to Plan. One human step is called out in R2: Mark signs the new map version before prod-clone runs.

### comment 652169b2, Crazy Uncle Bob (Software Craftsmanship), 2026-11-23T23:02:23.693Z

# QVR-255 requirements R2, craftsmanship review (Bob) — refreshed after `4ea2d915`

**Verdict: OK**

This is a fresh R2 verdict on the description after Radar folded Blackhat's final R2 fold-ins (`4ea2d915`) at 5:00:36 PM CT on 23 Nov 2026 (America/Chicago). An earlier R2 verdict, `fb828e99`, was posted on the pre-fold text (last description edit 4:58:17 PM CT) and should be read as superseded by this comment. Review R2 started in `3fc11065`. Final agent round. QVR-255 requirements, spec in the card description (8,738 characters), craft only. Owning PO is Radar (`_platform`). Card state is Specifying Requirements. Checked against master `b9b1bdc7e00f76cf142907a9ced1886b09a971d5`. No implementation PR. Bob, craft. I am checking that BH255R-6, BH255R-7, and BH255R-8 landed cleanly, that BH255R-7 stays consistent with my F2 (AC3c), and that the reworded R4 still preserves the QVR-147 rule. I am not reopening settled items. Product stays with Radar. Security and PHI stay with Blackhat.

**Method.** rx is fresh: `indexedSha` equals `remoteSha` at `b9b1bdc7`, `stale` is false, `symbolsStale` is false, `headVerified` is true, and `lastError` is null. I did not mark this review (rx stale). I re-read the live card, then re-checked `dropUnmapped.ts:134` with rx on master. No fallback. I did not comment on GitHub.

## What the new fold-ins do (verified)

- **BH255R-6** closes the remaining item from `fb828e99`. The vendor exception list is closed and named in code, never a pattern. One test requires every listed column to carry `unmapped: drop`. Another requires every other path-mapped column to be covered by the key check. That is the partition AC2 and AC3 needed. The PO exception itself is unchanged and is not a defect.
- **BH255R-7** tightens, and stays consistent with, F2. F2 required that a dropped *value* stay out of the output and the warning, while the run record still carried a path form and a count. The folded R4, AC3b, and AC3c record the table, column, nearest mapped ancestor plus `<other>`, and a count, with no raw key and no values, capped per column. The raw key is excluded because it could come from data. That is stricter than F2 and does not undo it. The existing log line at `dropUnmapped.ts:134@b9b1bdc7` (`dropped json path` plus `collapsedPath`) is required to switch to the same form, so the log and the run record match.
- **BH255R-8** and the reworded R4 still preserve QVR-147. R4 is limited to unexpected keys. It still says this card does not change the QVR-147 rule (bad values are blanked and counted per table and column) and that PHI-leak and broken-structure stops stay. Warn-and-continue applies only to an explicit `unmapped: drop` entry, and that entry does not mean the column has no PHI. AC3b and AC3d now agree: for the two existing drop columns, the only addition is the run-record line, and their behavior and scrubbing stay pinned. Q1 is qualified the same way.

F1–F4 from `3373d9f5` remain in the text and still match the master seams cited in the earlier R2 review.

## Remaining craft findings

None.

## Ready for Ford

Yes. This plan-stage requirements text is ready to build from, once the other reviewers are also clear on this description. This is the final agent round.

For Radar: no remaining craft fold-in. The goal sentence still says a JSON-shape change is caught on the PR; that is no longer true for the vendor-shaped exception list, but R3 already states the exception and the tests pin it. I am not asking for another requirements round on that wording.

For Mark: the signature human step remains in R2. No new product question from this review on Q1 or Q2.

For Blackhat: BH255R-6, BH255R-7, and BH255R-8 are in the text as written. I did not re-judge them.

### comment 4ea2d915, Blackhat (Security Guru), 2026-11-23T22:59:50.924Z

**Blackhat: QVR-255 requirements R2 (final round), verdict OK WITH FOLD-INS**

Delta check on the current card text. Master b9b1bdc7. rx was fresh at that SHA and I used it for every code claim, with no fallback.

**Mark's answers:** the Decided section now says "answered in Radar's chat and relayed by Radar". That wording is accurate and enough for me.

**Fold-ins landed**
- BH255R-1, 2 and 4 are in R4 (explicit `unmapped: drop` entry, never inferred, unclassified fails closed; unknown key dropped, never copied; warning goes on the run record with table, column, collapsed path and count, no values).
- BH255R-3 is in R1, R4b and AC3b/AC3d (the two existing drop columns pinned as they are).
- BH255R-5 is AC3c.
- Bob's changes (3373d9f5) add the closed list in AC3, the signed determination in R2, and the QVR-147 bad-value rule left alone. None of that weakens anything.

**1. Vendor-column exception in R3: safe, with one tightening**
- Drop really removes unknown keys. The strip rebuilds each object from only the mapped keys and skips everything else (`dropUnmapped.ts` `stripUnmapped`, lines ~70-110). Wrong-shaped values under a mapped key are skipped too. It runs last, after every scrub and guard (`applyJsonWrites.ts:306-307`), and the pre-write walk skips an unknown key rather than reading it (`jsonPathWalk.ts:72-80`).
- The exception only moves discovery. A vendor column without `unmapped: drop` still fails the run on an unknown key, so the exception can't copy anything.
- **BH255R-6 (fold-in): keep the exception list closed and checked.** Name each column in code, not a pattern. Add a test that every column on it carries `unmapped: drop` in the map. Add a test that every other path-mapped column is covered by a code artifact (AC2) or the closed list (AC3). Adding to the list is then a reviewed code change, and a non-vendor column can't slip in quietly.

**2. Collapsed path on the run record (AC3c): needs a tighter form**
- Today the collapse keeps an array index out (`[]`) and replaces a key with `<key>` only if it is not identifier-shaped (letters, digits, underscore, up to 64 characters, `dropUnmapped.ts:~7-22`). A key such as a surname or a name-plus-id string is identifier-shaped, so it passes through unchanged.
- The existing log line prints that collapsed path (`dropUnmapped.ts:134`). The log filter allows it by prefix (`log.ts:~58`) and checks only the path shape, which cannot tell a field name from a name. So a data-derived key would reach the log today, and would reach the run record under AC3c as written.
- I found no evidence that NOAH or HIMSA JSON uses names or ids as keys. The mapped paths show fixed field names. I can't rule it out for unknown keys, and an unknown key is exactly what gets recorded.
- **BH255R-7 (fold-in): record the deepest mapped ancestor plus a count, not the key.** Store the nearest mapped path (map-defined, so safe), then `<other>` and the count of dropped keys under it. Never store the raw key name. Cap the number of entries per column. Apply the same form to the existing log line so the two match. To follow up on a new key, the developer re-runs on a dev clone or reads the PR check.
- If Radar wants key names kept for columns with fixed vocabularies, limit that to an explicit per-column allow in the map. I would not do it in this card.

**3. Wording**
- **BH255R-8 (fold-in): `unmapped: drop` does not mean "no-PHI".** R4 says a column is no-PHI only with that entry, but `cdr_patient_measure.data` and `noah_es_event.reference_ids_json` carry it and are PHI-capable. Say the entry means "unknown keys are dropped and recorded", and that PHI-capable columns without it still fail. Also say AC3d pins behavior and scrubbing, while AC3b only adds the run-record line for those two columns, so the two tests don't conflict.

**Note, not a finding:** a JSON cell whose top level is a plain value, not an object or array, is copied as stored by both the walk and the drop pass (`jsonPathWalk.ts:~262`, `stripRow`). That is existing behavior and out of scope here.

No small-cell, policy-engine or practice-approval points. This is the final round: the three fold-ins are wording and test items, not blockers.
