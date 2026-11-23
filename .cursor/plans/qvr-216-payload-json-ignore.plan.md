---
name: QVR-216 payload_json ignore
overview: Plan only. Ignore scheduled_work_item.payload_json as a whole column with a named json_walk ignore setting, bump the classification map to version 14, and record the first unclassified JSON path on run.final.reason. No code in this pull request.
todos:
  - id: map-setting
    content: Add json_walk ignore for scheduled_work_item.payload_json, remove its path children, and bump map_version to 14 with a draft determination row
    status: pending
  - id: loader
    content: Accept the setting only on that named column, and reject it on any other column or when path children or unmapped are present
    status: pending
  - id: unit-test
    content: Add the unit-rest test for pass-through, the AC2(a) walk-reenable mutation, and the AC2(b) unnamed-column rejection
    status: pending
  - id: audit-reason
    content: Set run.final.reason from the first unmapped json path, through operationalDetail, with the 200-character bare-code rule
    status: pending
  - id: pipeline-test
    content: Prove AC3 through runPipeline, including the filter miss and the absent sentinel
    status: pending
  - id: docs
    content: Document the column exception and the run.final reason, then run pnpm updocs
    status: pending
  - id: human-sign
    content: Mark signs map_version 14 at the master merge and flips the unsigned-map expectations
    status: pending
isProject: false
---

# QVR-216: Ignore `scheduled_work_item.payload_json` and record unmapped JSON paths

Plan only. The implementation pull request builds this file and does not edit it. This launch names no rollup branch. Bob, Blackhat, and LeBron review this plan in one pass before any code.

Base: master `0083715a67c8e98ca452c39c8b302b373e3b980a`. Card `updatedAt`: `2026-11-22T14:19:04.502Z`. There is no `docs/research/QVR-216.md` and no merged QVR-216 plan on that commit. The launch names the attached card copy as the brief. Nothing in the repo conflicts with it.

No PHI, hostnames, account ids, or credential values in this file. Clinical reference data (standards tables, norms, calibration values) is not in this change.

## Questions for LeBron

None. Mark's decisions in a8aed770 and 8f21c48d stand: the whole `scheduled_work_item.payload_json` column is copied as stored, and Mark signs the bumped map. This plan does not reopen that choice. Blackhat R2 (1eb24a15) already accepted the same column's visit-date, precompute, and NOAH-drain payloads being ignored with it. The cohort-recompute keys are in that same column, so they are ignored with it.

The consequence for the current map is recorded under "Decisions" so review can see it: `payload_json.locationSlugs[]` is a `structural_remap` today, and removing that path entry means the remap no longer rewrites those slugs. That is what "copy as is" and "the old per-key entries go away" require.

## Left to a human

The card has no step whose text starts with `Human step:`. These items are still a person's, and this plan does not fake them.

1. **Mark signs `map_version` 14** at the master merge of the implementation pull request. The sanitizer refuses an unsigned map version for a prod pack (`loadMap.ts:167-169` at `0083715a`), so the merge is not complete until the map is signed. The implementation leaves `determiner: draft`. Mark sets `determiner` to `Mark` and `role` to `privacy officer` on the version 14 row. He then updates the two unsigned-file expectations so they match the signed row:
   - `infra/ops/sanitize/src/determination.test.ts` (today lines 36–40 and 65–67, which lock the live file's version as draft and expect `prod-clone` to throw `/not signed/`).
   - `infra/ops/sanitize/src/isolate/preflight.test.ts` (today lines 48–57, same refusal on the real determination file).
   The hash of `classification-map.yaml` does not change when only `expert-determination.yaml` changes. Versions 5 through 12 stay signed. The version 13 row stays the historical draft it is today.
2. **AC4**, after the next normal `v*` tag that contains the implementation: a person runs a full production sanitize on the released sanitizer image and confirms a pack is produced. This plan does not run that, and it does not edit `.github/workflows` release paths or tags.
3. **AC5** is the signature in item 1, done before the production run in AC4. The unsigned-map check stays.

QVR-217 is a different card. This plan does not schedule it, and this fix does not wait for it.

## Verdicts this plan folds in

Blackhat R2 (1eb24a15) is YES. Its notes are already in the card text this plan implements: one column, copy as stored, `unmapped: drop` is not the setting, other walked JSON columns still fail closed, the loader can reject the new setting on an unnamed column, the map bump is the next version after draft 13, visit-date / precompute / NOAH-drain payloads are ignored with the column, and the path is checked with the `operationalDetail` schema-path rule before the colon form is written. AC5 is Mark signing the bumped determination. The unsigned-map check stays.

Bob R3 (b6400f93) fold-in 1 is the AC2(a) mutation under "AC2(a) mutation". Deleting the named setting alone leaves the column unwalked, because `keepParents` only walks a `keep` column that has a path child. The mutation restores a path child and removes the setting, so `jsonPathWalk` throws the production `unmapped json path` error. The walker is not retargeted at every `keep` column.

Radar (e7a684fa) approved the spec. LeBron (1986a6a6) recorded that the spec was cleared and that a human moves the card to Ready to Plan. The full verdict text is under "Reviewer verdicts (verbatim)".

## Decisions

- **Setting.** `json_walk: ignore` on the column entry. It is a new optional field on a column, legal value `ignore` only. There is no `ignore` or `skip` action today (`mapSchema.ts:3-10`). `unmapped` stays `'drop' | 'fail'`, and omit still means fail (`mapSchema.ts:61-62`).
- **This column.** `scheduled_work_item.payload_json` stays `action: keep`. It gains `json_walk: ignore`. The path entries `payload_json.locationSlugs[]` (`classification-map.yaml:7623-7630`) and `payload_json.scope` (`classification-map.yaml:7631-7636`) are deleted. The column notes say the whole value is copied as stored and not walked, including visit-date, empty precompute, cohort-recompute, and NOAH-drain payloads.
- **Who may carry it.** A closed allowlist of one, `scheduled_work_item.payload_json`, owned by a new module `infra/ops/sanitize/src/map/jsonWalkIgnore.ts`. `loadMap` rejects `json_walk: ignore` on any other column. That is "naming it": the column is listed in that allowlist. Putting the key on `scheduled_work_item.result_counts` without adding that column to the allowlist is the AC2(b) rejection.
- **Copy as stored.** `jsonPathWalk` keeps today's rule: it walks a `keep` column only when a path child names that column (`jsonPathWalk.ts:222-234` and the loop at `266-271`). With the path children gone, the production walk does not read `payload_json`. `dropUnmappedColumns` only selects `unmapped: drop` (`dropUnmapped.ts:123-128`). `jsonPathRemap` only rewrites `structural_remap` paths (`jsonPathRemap.ts:179-181`), so deleting `payload_json.locationSlugs[]` stops that rewrite. `applyJsonWrites` writes a path only for scrub, secrets-null, generalize, or guard (`applyJsonWrites.ts:37-40`). `applyColumnWrites` scrubs `scrub_fake` columns (`applyColumnWrites.ts:463-468`). None of those writers touch this column after the path entries are gone. `assertSafeJsonIds` walks safe tables only (`safeJsonIds.ts:86-93`); `scheduled_work_item` is class `phi` (`classification-map.yaml:7532-7537`).
- **Path children and `unmapped`.** On a column with `json_walk: ignore`, the loader rejects path children and rejects `unmapped`. A path child would put the column back into `keepParents`. `unmapped: drop` deletes unknown keys (`jsonPathWalk.ts:237-239`, `dropUnmapped.ts:97-99`) and is already illegal on a column with no path children (`expandSafe.ts:51-52`). The stored document stays intact either way.
- **Map version.** `classification-map.yaml` line 1 changes from `map_version: 13` to `map_version: 14`. `expert-determination.yaml` gains a version 14 row: `determiner: draft`, `role: unsigned`, `date` the UTC date of the implementation commit, `map_sha256` the sha256 of the edited map file bytes (`loadMap.ts:117-133`), `bad_value_addendum_sha256` the same addendum pin the version 13 row already carries, and a rationale of at least 20 characters that says the column is copied as stored and that the row does not authorize a prod-clone pack until Mark signs it. The version 13 row stays, including hash `fae56ff20cde880079c89183fcea51133a034032fe56814cb02a667c0efcb6bc` (`expert-determination.yaml:57-63`). That hash will no longer equal the live file hash.
- **Audit reason.** On the first `unmapped json path <table>.<path>` throw, `run.final.reason` becomes `unmapped_json_path:<table>.<path>` or the bare code `unmapped_json_path`. The value is never written. The code is not added to `PIN_REASONS`. `buildRunFinal` stores `reason` as given (`auditRecord.ts:263`). `formatWord` would turn a colon form that is not an exact pin code into `malformed` (`reasons.ts:41-43`). AC3 requires the colon form, so the pin list stays the pin list.
- **Ship path.** Master, then the next normal `v*` tag. No hotfix path, no sanitize-only pin, no workflow edit.

## What already exists

Citations are master `0083715a67c8e98ca452c39c8b302b373e3b980a`.

| Fact | Where |
| --- | --- |
| Map version 13, determiner `draft` | `classification-map.yaml:1`, `expert-determination.yaml:57-63`, `determination.test.ts:36-40` and `65-67` |
| `payload_json` is `keep` with two path children | `classification-map.yaml:7616-7636` |
| `result_counts` is `keep` with path children | `classification-map.yaml:7646-7652` and the path entries that follow |
| Table class `phi` | `classification-map.yaml:7532-7537` |
| Walk only `keep` columns that have path children | `jsonPathWalk.ts:222-234`, `266-271` |
| Unmapped path throw, value not included | `jsonPathWalk.ts:77-79`; same message from `safeJsonIds.ts:60` |
| `unmapped: drop` deletes keys and needs path children | `jsonPathWalk.ts:237-239`, `dropUnmapped.ts:97-99` and `123-128`, `expandSafe.ts:39-54` |
| Draft signer allowed only for `source === 'local'` | `loadMap.ts:165-169` |
| `run.final.reason` comes from `state.reason`, default null | `runPipeline.ts:171`, `301`, `auditRecord.ts:263` |
| An unmapped-path `Error` does not set `state.reason` | `runPipeline.ts:239-242` and the catch at `448-464` |
| Allowed pin sets `reason` null | `pinCheck.ts:143-144`, assigned at `runPipeline.ts:404` |
| Schema-path filter | `log.ts:36` (`SCHEMA_PATH`), `log.ts:51-81` and `124-128` (`anchoredPath`), `log.ts:155-171` (`operationalDetail`) |
| `operationalDetail` keeps `unmapped json path <table>.<path>` and drops `…data.Jordan` | `log.test.ts:107-111` and `138` |
| Cohort payload keys | `apps/api/src/services/workQueue/scheduledWorkPayload.ts:56-71` |
| Twelve `structural_remap` paths, including `payload_json.locationSlugs[]` | `jsonPathRemap.integration.test.ts:131-133` and `171-173`; `slugRemap.integration.test.ts:72-76` |
| Pipeline fixture `streamQuery` yields nothing; file is 499 lines | `pipelineFixture.ts:465`, `pipelineFixture.ts` line count |
| Fixture map append | `pipelineFixture.ts:183-186` and `341` |
| Required unit job | `.github/workflows/ci-pr.yml:190-214` (`unit-rest` runs `turbo run test` excluding `@quiver/api` and `@quiver/web`). Sanitize `test` is `vitest run --coverage` (`package.json` script `test`; `vitest.config.ts:5-7` includes `src/**/*.test.ts` and excludes `*.integration.test.ts`) |
| Operator doc copied by `pnpm updocs` | `docs/sanitized-data-operations.md`, manifest `apps/api/src/operatorDocs/manifest.ts:173-175` |

`noteFailure` logs through `logSafeError` and leaves `state.reason` null. A failed production walk therefore ends `outcome: failed` with `reason: null`. Requirement 4 closes that gap for this one error shape.

## Loader

New module `infra/ops/sanitize/src/map/jsonWalkIgnore.ts`. It owns the allowlist and the cross-entry checks. `assertTableClasses` calls it (`expandSafe.ts:126-131`). `refineEntry` (`loadMap.ts:63-98`) rejects the field on a table entry, on a path entry, and on a column whose action is not `keep`.

Loader messages, used as literals by the tests:

- `json_walk ignore is not named for <table>.<column>`
- `<table>.<column>: json_walk ignore cannot have path children`
- `<table>.<column>: json_walk ignore cannot set unmapped`

`mapSchema.ts` adds `json_walk: z.enum(['ignore']).optional()` on the column entry object. The field is strict-schema, so an unknown token still fails parse. `tableEntryRules` treats `json_walk` as a column rule so a bare table entry cannot carry it (`loadMap.ts:51-59`).

`jsonPathWalk`, `dropUnmapped`, and `jsonPathRemap` do not grow a second walk mode. A column with the setting and no path children is already outside `keepParents`.

File size: `mapSchema.ts` is 252 lines and `expandSafe.ts` is 193. The new checks live in the new module. `assertTableClasses` gains one call.

## Map and determination edits

In `classification-map.yaml`:

- `map_version: 14`.
- On `scheduled_work_item.payload_json`, add `json_walk: ignore` and replace the notes with the whole-column wording above.
- Delete the two path entries at lines 7623–7636.

In `expert-determination.yaml`, append the version 14 draft row. Leave the version 13 row byte-for-byte, including its hash.

`determination.test.ts` then expects live `map_version` 14, a version 14 row whose hash equals `loadMap(...).mapSha256`, `determiner` `draft`, `assertDetermined(..., 'local')` resolving, and `assertDetermined(..., 'prod-clone')` throwing `/not signed/`. It expects the version 13 hash to stay the literal `fae56ff20cde880079c89183fcea51133a034032fe56814cb02a667c0efcb6bc`, and it expects that historical hash to still be unsigned for `prod-clone`. `preflight.test.ts:48` comment changes from "version 13" to the live map version; the refusal assertion stays until Mark signs.

## AC2(a) mutation

The test reads `classification-map.yaml`, applies both edits, then calls `loadMapBytes` and `jsonPathWalk`.

1. Remove the `json_walk: ignore` line from the `scheduled_work_item` / `payload_json` column entry.
2. Insert, after that column entry, the path child that master has at `classification-map.yaml:7631-7636`:

```yaml
  - table: scheduled_work_item
    path: payload_json.scope
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: "Visit-date recompute scope. packages/types scheduledWork.ts. D17."
```

3. Stream one `doc` for `scheduled_work_item.payload_json`: `{"scope":"org","to":"2026-01","sentinel":"QV216SENTINEL"}`.

`loadMapBytes` accepts the mutated file because the setting is gone, so the path child is legal. `keepParents` includes the column. `notePath` throws `unmapped json path scheduled_work_item.payload_json.to` (`jsonPathWalk.ts:77-79`). `QV216SENTINEL` is not in the message.

Deleting only `json_walk: ignore` is not this mutation. `keepParents` would still skip the column, the fixture would not throw, and the test would stay green. Restoring the path child while the setting remains is the loader error `json_walk ignore cannot have path children`, and the walk never runs. The production failure mode is the walk's `unmapped json path` throw, so the mutation has to reach `jsonPathWalk`.

`keepParents` stays as it is. Walking every `keep` column would parse non-JSON `keep` columns and throw `unparseable json` (`jsonPathWalk.ts:209-216`). Bob R3 names that risk. This plan does not take it.

## Audit reason

New module `infra/ops/sanitize/src/audit/unmappedJsonPathReason.ts`. `noteFailure` (`runPipeline.ts:239-242`) calls it when `state.reason === null`. A pin reason, `addendum_refused`, or a `SchemaStop` message already stored on `state.reason` stays. The allowed pin stores null (`runPipeline.ts:404`), which is the state the walk runs in. The `SchemaStop` branch in the catch (`runPipeline.ts:451-463`) still runs when the reason is null and the error is not this shape.

The function accepts an `Error` whose message starts with `unmapped json path `. That is the string `jsonPathWalk.ts:79` and `safeJsonIds.ts:60` throw. The remainder is `<table>.<path>`, the same path the walk already formats (`[]` for arrays, dot-separated). Any other error returns undefined, and `state.reason` stays null.

It then calls `operationalDetail` on that full message (`log.ts:159`). Blackhat's note is the rule: a bare path, or the colon form, is not what `operationalDetail` keeps. The check uses the space-form message the walk already throws.

- When `operationalDetail` returns that same message, and `unmapped_json_path:<table>.<path>` is at most 200 characters, `state.reason` is that colon string.
- When `operationalDetail` does not return that message, `state.reason` is `unmapped_json_path`.
- When the colon string is longer than 200 characters, `state.reason` is `unmapped_json_path`. The path is not cut mid-segment.

`unmapped json path ` and `unmapped_json_path:` are both 19 characters, so a colon form of length 200 is a message `operationalDetail` still considers (its own cap is 240 at `log.ts:161`). The 200-character rule is the one the card names. Length 200 is kept. Length 201 is the bare code.

`logSafeError` still runs. For a path `operationalDetail` keeps, the task log can contain the path. It cannot contain the stored value, because the thrown message has no value. For a path `operationalDetail` drops (`log.test.ts:138`, key `Jordan`), the task log gets the error name and not the path. The audit reason in that case is the bare code.

`docs/sanitized-data-operations.md` gains the code. The refusal paragraph (line 142) stays the pin-code list. A new sentence in "When a run fails" (line 200) says `run.final.reason` can be `unmapped_json_path:<table>.<path>` or `unmapped_json_path`, that the path is the first failing schema path only, and that the stored value is never on the line. The maintenance sentence that Quiver-written JSON stays fail-closed (line 219) gains the one exception: `scheduled_work_item.payload_json` is `json_walk: ignore` and is copied as stored, including visit-date, precompute, cohort-recompute, and NOAH-drain payloads, and location slugs inside it are not remapped. Then `pnpm updocs`. The implementation does not hand-edit `apps/api/content/operator-docs/sanitized-data-operations.md`.

## Tests

All four automated rows run in `unit-rest` (`.github/workflows/ci-pr.yml:190-214`) because they are `src/**/*.test.ts` files. No workflow file changes. The implementation runs `pnpm --filter @quiver/sanitize test` and keeps the package's per-file 90% line and branch thresholds (`vitest.config.ts:19-22`). New modules `jsonWalkIgnore.ts` and `unmappedJsonPathReason.ts` are covered by these tests. Reverting the map setting, the loader rejection, or the `state.reason` assignment turns the named row red (R10.1, R10.5). Expected strings are literals from this plan, not imported constants.

`pipelineFixture.ts` is 499 lines. Before adding the JSON yield, move `column`, `columns`, `tableNames`, and `rowsFor` (`pipelineFixture.ts:31-181`) into `infra/ops/sanitize/src/pipelineFixtureRows.ts`. The fixture file stays at or under 500 lines. `rowsFor` gains an optional extra-column list. `runWritableFixture` gains `extraColumns` and `jsonDocs`. `streamQuery` yields `{ doc }` when the SQL selects one of those columns, and yields nothing otherwise. Existing callers pass neither option.

| Id | Entry point | Proves | Turns red when |
| --- | --- | --- | --- |
| QVR-216-AC1 | `loadMap` on `classification-map.yaml` | `map_version` is 14. `scheduled_work_item.payload_json` is `keep` with `json_walk: ignore`. No entry has path `payload_json` or `payload_json.*`. The version 14 determination hash equals the file hash and `determiner` is `draft`. `prod-clone` throws `/not signed/`. | The setting is missing, a path child remains, the version is not 14, or the draft row does not match the file |
| QVR-216-AC2a | `loadMapBytes` then `jsonPathWalk` on the AC2(a) mutation | The fixture throws `/unmapped json path scheduled_work_item\.payload_json\.to/`. `QV216SENTINEL` is absent from the message | The mutation is "delete the setting only", or the walker no longer walks a `keep` column that has a path child |
| QVR-216-AC2b | `loadMapBytes` on the real map plus `json_walk: ignore` added to `scheduled_work_item.result_counts` (`classification-map.yaml:7646-7650`), allowlist unchanged | Throws `json_walk ignore is not named for scheduled_work_item.result_counts` | The loader accepts the setting on a column the allowlist does not name |
| QVR-216-AC2-children | `loadMapBytes` with a path child added under `payload_json` while `json_walk: ignore` stays | Throws `scheduled_work_item.payload_json: json_walk ignore cannot have path children` | The loader accepts path children on an ignored column |
| QVR-216-AC3 | `runPipeline` via `runWritableFixture` (`pipelineFixture.ts:358`, called at line 497) | Fixture map suffix adds `patient.payload` (`keep`) and path `payload.known`. Schema gains that JSON column. One row is `{ "known": 1, "extra": "QV216SENTINEL" }`. The run fails. `run.final.reason` is exactly `unmapped_json_path:patient.payload.extra`. `QV216SENTINEL` is absent from every audit line and from stdout | `state.reason` stays null, the reason omits the path, or the sentinel is logged |
| QVR-216-AC3-filter | same `runPipeline` entry | The unknown key is `Jordan` and the value is `QV216SENTINEL`. `run.final.reason` is exactly `unmapped_json_path`. The sentinel is absent from audit and stdout | The reason contains `Jordan` or the sentinel |
| QVR-216-AC3-overflow | same `runPipeline` entry | The unknown key is 166 `a` characters (schema-legal). `unmapped_json_path:patient.payload.` is 35 characters, so the colon form is 201 characters and `run.final.reason` is exactly `unmapped_json_path`. A key of 165 `a` characters yields a 200-character colon form and that full string is the reason | The reason is truncated mid-segment, or a 200-character reason is replaced with the bare code |

AC3 uses `patient.payload` on the fixture map (`pipelineFixtureMap.ts`) rather than production `result_counts`. `runWritableFixture` loads that small map and a small schema. `coverageGate` refuses a map column the schema does not have, and refuses a live column the map does not have (`coverageGate.ts:57-60` and `76-84`). The production map cannot load against the fixture schema. The function that walks, throws, and lands on `run.final` is still `runPipeline` → `sanitizeConnection` (`sanitizeConnection.ts:260`) → `jsonPathWalk` → `noteFailure` → `buildRunFinal`. The column is not `scheduled_work_item.payload_json`.

The pass-through half of requirement 3 is QVR-216-AC1 plus a `jsonPathWalk` call on the real map with a `scheduled_work_item.payload_json` document that contains the cohort keys from the card (`lockHolder`, `from`, `to`, `actorUserId`, `actorOrgId`, `effectiveOrgId`, `actingAsUserId`, `oldVersion`, `newVersion`, `environment`, `commitSha`, `runSlug`) and `QV216SENTINEL`. Those keys are literals in the test. The test does not import `SCHEDULED_WORK_KINDS` or `scheduledWorkPayload.ts`. The walk returns, and the fake `streamQuery` throws if it is asked to read `payload_json`. The document object is unchanged. That row is in `infra/ops/sanitize/src/schema-coverage/payloadJsonIgnore.test.ts` with AC1, AC2a, AC2b, and AC2-children. The `SCHEDULED_WORK_KINDS` registry idea is not a test in this change.

AC3, AC3-filter, and AC3-overflow live in `infra/ops/sanitize/src/runPipeline.unmappedPath.test.ts`. Stdout is captured the way `runPipeline.test.ts` already captures it. The sentinel is the literal `QV216SENTINEL`.

Integration updates, so the existing sanitize integration job stays green on the implementation pull request:

- `jsonPathRemap.integration.test.ts`: the `structural_remap` path count goes from 12 to 11. The `scheduled_work_item.payload_json` row is still inserted as `{ locationSlugs: [oldSlug] }`. After `jsonPathRemap`, `locationSlugs[0]` is still `oldSlug`.
- `slugRemap.integration.test.ts:76`: the same path count goes from 12 to 11. The slug-column count stays 56.

AC4 and AC5 are not CI tests. They are the human steps above. A green unit run does not prove them.

## Done bar for the implementation

This change is the sanitize tool. It adds no `@quiver/types` slug, no API route, no `packages/api-client` method, and no UI. The public handle stays the map file, not a numeric id.

The PHI record is the CloudWatch `run.final` line. `reason` carries a schema path or the bare code. It does not carry the stored value, and `details` is not a field on that line. `req.audit.log` is the API audit path and is not this tool.

Operator doc: `docs/sanitized-data-operations.md`, then `pnpm updocs`.

No migration. No column drop, rename, or narrowing. No feature flag: the sanitizer image either contains the map or it does not. No backfill.

Deploy order:

1. Implementation merges to master only with Mark's signature on version 14. A merge that leaves `determiner: draft` produces an image that refuses a prod-clone pack (`loadMap.ts:167-169`). That refusal writes no pack.
2. The next normal `v*` tag builds and pins the sanitizer image. This plan does not cut the tag and does not edit the release workflow.
3. A person runs the production sanitize on that released image (AC4).

If the work stops after the map edit and before the signature, prod-clone still refuses and no pack is written. If it stops after the signature and before the tag, production keeps the previous image, which still fail-closes on the unmapped key and writes no pack. Neither stop rewrites `payload_json` or leaves a clone behind beyond today's teardown.

## Out of scope

- QVR-217.
- `.github/workflows` release paths and `v*` tags.
- Per-key classification of `payload_json`.
- A `SCHEDULED_WORK_KINDS` registry test.
- Changing `keepParents` to walk every `keep` column.
- Adding `unmapped_json_path` to `PIN_REASONS`.
- API, web, and `@quiver/types` public surface.
- Signing the determination, and the production re-run.

## Reviewer verdicts (verbatim)

#### Blackhat requirements R2 (latest) (comment 1eb24a15, Blackhat (Security Guru), 2026-11-20T18:23:00.426Z)

**QVR-216 requirements R2 (final), Blackhat security: YES.**

Delta only, against Mark's decision to ignore the whole `scheduled_work_item.payload_json` column (a8aed770, 8f21c48d). I am not re-arguing that. I did not edit the map, the determination, or the hash, and I did not start a sanitize.

Requirements 1 and 3 and AC1 and AC2 express the ignore safely: it is this one column only, the value is copied as is and not walked, `unmapped: drop` is forbidden, other walked JSON columns still fail closed on unknown keys, and the CI test fails if the ignore is removed or applied to another column that is not named (allowlist of one). There is no existing `ignore` or `skip` map action. Today's walker only walks a kept JSON column that has path children, so a keep column with those path entries removed is already not walked and is kept as is — that is the right meaning, not dropped or nulled. The plan still needs an explicit setting so the allowlist test has something to reject elsewhere. If that setting is new, the bumped map plus Mark's signed determination (req 2, AC5) is the hash coverage. This column also holds visit-date and empty precompute and NOAH-drain payloads; they are ignored with it.

Requirement 4 and AC3 match the real filter: path only, never the value, at most 200 characters, bare `unmapped_json_path` on overflow or a filter miss. Dev note: `operationalDetail` keeps a schema path only when the message is an anchored prefix plus a path (the walk's `unmapped json path table.column.key` form). A bare path, or the colon-form reason string, returns no text. Test the path with the same schema-path rule that function uses, then write `unmapped_json_path:<table>.<path>`.

AC5 is now Mark signing the bumped map's determination; the unsigned-map check stays. The card bumps `map_version`. This lands on master, so the bump is the next version after master's draft 13.

Reviewed card: QVR-216
Reviewed head: 3dc7c22e

#### Bob requirements R3 (latest) (comment b6400f93, Crazy Uncle Bob (Software Craftsmanship), 2026-11-20T18:27:06.321Z)

# QVR-216 requirements R3, craftsmanship review (Bob)

**Verdict: OK WITH FOLD-INS**

Requirements delta check R3 started in `a19d51bb`. This is not a reopened two-round review. QVR-216 requirements, craft only, after Mark's answers in `8f21c48d`. Owning PO is Radar (`_platform`). Card state is Specifying Requirements. I reviewed the description as it stood at `updatedAt` 12:23:36 PM CT on 20 Nov 2026 (America/Chicago), which is the text after Mark's answers and after Radar folded Blackhat `1eb24a15`. Checked against master `0083715a67c8e98ca452c39c8b302b373e3b980a`. Bob, craft. I am only flagging what this change itself introduces or breaks. Copying a PHI-capable payload as is is a data-handling decision; it stays in Blackhat's lane, and I am not judging it.

**Method.** rx is marked stale: `indexedSha` equals `remoteSha` at `0083715a`, `stale` is false, `headVerified` is true, and `lastError` is null, but `symbolsStale` is true (symbols still from `3dc7c22e`). File content I opened is from the current indexed tree `0083715a`. Master moved from `3dc7c22e` during this check by the QVR-157 merge; no files under `infra/ops/sanitize` changed between those SHAs. I re-read the live card after the 12:23:36 CT description edit. There is no implementation PR.

## What the card now says (verified)

Mark's A and B, as relayed in `8f21c48d`, are in the live text: ignore the whole `scheduled_work_item.payload_json` column (copy as is, do not walk keys, scoped to that column, must not use `unmapped: drop`), and AC5 is back as Mark signing the bumped map's determination before the AC4 prod run. Requirement 3 and AC2 replace the `SCHEDULED_WORK_KINDS` registry test with a fixture that unknown payload keys pass through unchanged, plus the two named mutations. Requirement 4 has the overflow fold-in from R2. AC3 fixtures a walked JSON column other than `payload_json`. The 12:23 CT edit also says the plan must name an explicit map setting, because a `keep` column with no path children is already left unwalked, and AC2 needs a setting the loader can reject on other columns; requirement 2 bumps to the next version after master's draft 13; and the same column's visit-date, precompute, and NOAH-drain payloads are ignored with it.

## What checks out

- The current map format has no `ignore` or `skip` action (`mapSchema.ts:3-10@0083715a`). `unmapped` is only `'drop'` or `'fail'`, and omit means fail (`mapSchema.ts:61-62@0083715a`). `unmapped: drop` deletes unknown keys rather than keeping them (`jsonPathWalk.ts:237-239@0083715a`; `dropUnmapped.ts:123-128@0083715a`) and is rejected on a column with no path children (`expandSafe.ts:51-52@0083715a`). The card is right to forbid it.
- Copy-as-is for one JSON column already exists, and it is distinct from `unmapped: drop`. `jsonPathWalk` only walks `action: keep` columns that have path children (`jsonPathWalk.ts:222-234` and `:266-271@0083715a`). Today's `payload_json` is `keep` with `payload_json.scope` and `payload_json.locationSlugs[]` (`classification-map.yaml:7617-7632@0083715a`). Removing those path entries and leaving the column as `keep` with no `unmapped` is already unwalked and copied as is. `dropUnmappedColumns` only touches `unmapped: drop` columns. `assertSafeJsonIds` only walks safe tables (`safeJsonIds.ts:86-93@0083715a`); `scheduled_work_item` is class `phi`, so that walker does not touch this column. No new construct is required for requirement 1's copy-as-is behavior.
- The card now states that fact and still asks the plan to name an explicit setting so AC2 has something to reject on an unnamed column. That setting is not in the loader today. Leaving the token name to the plan is clear enough for a requirements card: not `unmapped: drop`, distinct from bare keep-without-paths, allowed on this column, rejected on any other unless the map names it. AC2(b) is testable once that setting exists.
- AC3 still has a real walked JSON column. `scheduled_work_item.result_counts` is `keep` with path children (`classification-map.yaml:7646-7652@0083715a` and the path entries that follow). Existing walk tests already fixture `cdr_patient_measure.data`.
- The R2 fold-in about runtime registry completeness falls away. Requirement 3 supersedes the `SCHEDULED_WORK_KINDS` registry test, so AC2 is no longer a compile-versus-Vitest question about that registry. The overflow fold-in is already in requirement 4.
- AC5 is verifiable. Mark signs the expert determination for the bumped map version before the AC4 production run, and the unsigned-map check stays. `loadMap` allows a `draft` determiner only for `source === 'local'` and otherwise throws (`loadMap.ts:167-169@0083715a`). Master is `map_version: 13` (`classification-map.yaml:1@0083715a`) with determiner `draft` (`determination.test.ts:65-66@0083715a`). Requirement 2's "next version after master's draft 13" matches that. LeBron `253fd0f2` already places the signature at the master merge of this card's PR and asks Ford to put the same reminder in the PR description. I am not adding a process rule.

## Fold-ins (during the plan, not blocking start)

1. **AC2(a) is not testable by only removing a new named ignore setting.** After requirement 1 removes the `payload_json` path children, `keepParents` still will not walk a `keep` column with no path children (`jsonPathWalk.ts:222-234` and `:266-271@0083715a`). If the named setting is added on top of that, deleting the setting leaves the unknown-key fixture unwalked, and mutation (a) stays green. Expected outcome: the plan states a mutation that actually re-enables the production walk — for example, restore a path child, or walk a keep JSON column unless it carries the named ignore — so the fixture fails closed for a reason the sanitizer would also see. Do not retarget the walk at every `keep` column: that would attempt to parse non-JSON keep columns and throw `unparseable json`.

## Ready for Ford

Yes. Ford can start the plan and can build requirement 4, the version bump, and the path-entry removal now. Fold the AC2(a) walk-reenable mutation into the plan when naming the new setting and writing the CI test. A and B are decided. I am not judging the choice to copy this column as is; that stays with Blackhat.

For Radar: the 12:23 CT text already records the keep-without-paths fact and the need for a named setting. The remaining craft item is AC2(a)'s mutation.

For Mark: no product question from this delta check.

#### Radar PO sign-off (comment e7a684fa, Radar (Platform PO), 2026-11-20T18:27:47.013Z)

**QVR-216 requirements, Radar (Platform PO) sign-off: APPROVED.**

Spec review is clear: Blackhat R2 YES (1eb24a15), Bob R3 OK WITH FOLD-INS (b6400f93). Bob's last fold-in (AC2 mutation (a) must actually re-enable the production walk on the column) and Blackhat's notes (named setting, map version after draft 13, visit-date/precompute/NOAH-drain payloads ignored along with the column, operationalDetail path rule) are in the description. No open questions. Mark's decisions a8aed770 and 8f21c48d are folded.

Ready for a human to move to Ready to Plan.

#### LeBron status (comment 1986a6a6, LeBron (Product Mgr), 2026-11-20T19:35:21.193Z)

**Status (LeBron, Build Master):** Spec is cleared: [Blackhat](https://linear.app/issue/QVR-216#comment-1eb24a15), [Bob](https://linear.app/issue/QVR-216#comment-b6400f93), [Radar sign-off](https://linear.app/issue/QVR-216#comment-e7a684fa). Needed: a human developer (Thomas or Galen) moves the card to Ready to Plan; I don't move factory cards.
