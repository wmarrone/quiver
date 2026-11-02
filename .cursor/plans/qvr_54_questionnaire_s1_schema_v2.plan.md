---
name: QVR-54 questionnaire dot-path format
overview: "S1 changes the one questionnaire format in place. Dot-path addressing, show-if and scoring on paths, the prior-only rule, an update-required render state, draft pinning, and X.6 validation. Fixtures and stub-patient-intake move to that shape. Plan only."
todos:
  - id: paths
    content: Add the branded answer-path grammar and addressablePaths on the seven S0 type modules
    status: pending
  - id: one-format
    content: Change the questionnaire schema in place to paths, not_equals, and path-based scoring, with schemaVersion staying literal 1
    status: pending
  - id: fixtures-and-stub
    content: Move the five fixtures, stub-patient-intake, and the test-all-types seed onto the path shape by migration
    status: pending
  - id: render-state
    content: Parse failure, including the consulting placeholder blob, renders update-required; a valid empty document shows the empty shell
    status: pending
  - id: pin-and-validate
    content: Prove publish does not rewrite an open draft pin, and that submit rejects unknown paths and omits hidden ones
    status: pending
isProject: false
---

# QVR-54: questionnaire dot-path format (in place) (plan only)

No application code in this change. S1 changes the questionnaire format that already exists. It adds the answer-path seam and the update-required render state. It does not add an item type, a second schema version, a feature flag, or a migration of `workflow_response.answers`.

Checked against `origin/master` `ce19c040ef8a52cefb313d810da1c3e2ac04ebc7`. Every file:line below is that SHA. The S0 plan is already on master via [PR 28](https://github.com/arrow-audiology/quiver/pull/28) (`39399a07`). S0's registry code landed in `078bba5d`. This plan links to the S0 plan. It does not restate it.

S0 registry, rulings, and the decision to leave `addressablePaths` unbuilt:

- [What S0 builds](qvr_53.plan.md#what-s0-builds) — seven type modules, `prune` as the identity, no `addressablePaths`.
- [Rulings table](qvr_53.plan.md#rulings-table) row 2 — the source scan that fails if a type module exports `addressablePaths` (`packages/types/src/schemas/questionnaires/__tests__/s0Boundary.source.test.ts:53-64`).
- [Bob (a)](qvr_53_bob_rulings.md) — brand the path in the slice that has a second consumer.

S1 is that slice. showIf and scoring become the consumers. Prefill and Care Report mapping stay later slices. S0 ruling 1 still holds: this plan does not import, stub, or specify a prefill API. See [rulings row 1](qvr_53.plan.md#rulings-table).

S0's registry is on this master. This plan does not rebuild those modules. `addressablePaths` is the method S0 left off the interface. The scan that fails if a type module exports it is `s0Boundary.source.test.ts:53-64`.

S2 (QVR-47, plan PR 48) consumes this format. It should call `addressablePaths` on the one schema. It should not grow a `schemaVersion` union.

## Mark's ruling

One questionnaire format, changed in place.

Removed from this plan:

- The `schemaVersion` `1 | 2` split.
- The `questionnaire.schema-v2` platform setting, its env var, and the publish gate that setting was going to be.
- The web-before-API deploy order.
- The v1 golden tests (a fixture must keep rendering and scoring the way it does today, and v1 `equals` must stay `===`).

Kept:

- Dot paths, produced by `addressablePaths`.
- showIf and scoring on those paths, including `not_equals`.
- The prior-only rule.
- The update-required render state.
- Draft pinning.
- Server validation per X.6: unknown paths rejected, types and options enforced, hidden paths omitted.

The five fixtures under `packages/types/src/fixtures/` move to the new shape. `stub-patient-intake` moves to that shape. Stored `workflow_response.answers` rows are not rewritten. For the seven current types the only addressable path is the question id, so an answer map already stored under that id still matches a definition that has moved to paths. Mark's ruling allows existing questionnaire rows on test to be reset or reseeded. LeBron Q4 (a) chooses a guarded migration instead of a test-only reseed, including on prod, and only through the release migration task. D17 is that choice.

## What this revision closes

LeBron's flag rulings are superseded by the ruling above. There is no global switch and no per-org switch. Saving a draft, the admin test runner, and publish all use the one format. The open question "global or per org" is closed.

The multi-select comparison LeBron already ruled stays, and it is the comparison for this format. On a multi-select answer, `equals` means the option is selected (`answer.includes(value)`), and `not_equals` means it is not (`!answer.includes(value)`). On a single-select, both stay `===` / `!==`.

LeBron, 2026-11-01 10:49 PM CT, under the one-format ruling:

1. The pull request title and this heading are "QVR-54: questionnaire dot-path format (in place) (plan only)". The plan file name stays `qvr_54_questionnaire_s1_schema_v2.plan.md` because QVR-47 links to it.
2. `stub-consulting` renders and submits like a questionnaire. LeBron R1 migrates it in place in D17. There is still no legacy code path (D8, D9).
3. QVR-94 is absorbed (A37).
4. D17 is a prod migration through `release-prod.yml`'s migration step, with the same treatment for the `test-all-types` seed. The rolling-deploy window is accepted (BH54D-3).

Bob and Blackhat's OK on `b45389f5`, and the nits folded at `1f2e230f`, reviewed the two-format plan. This file is the later ruling. Implementation follows this file.

## Questions for LeBron

None. Q1 (title), Q2 (`stub-consulting`), Q3 (QVR-94), and Q4 (prod migration) are decided below.

## Blackhat's classification answer

No sanitize classification change. `workflow_response.answers` is nulled whole as PHI, and `workflow_definition` passes whole (`classification-map.yaml:7932-7951`). This build does not edit `classification-map.yaml`. An edit would change the map's hash and force Mark to re-sign the expert determination. The stale `questionId` and `termQuestionIds` entries at `:1045-1068` are cleaned up on QVR-149 (blocked by QVR-54) after D17 runs on prod, and that card is signed by Mark.

## Left to a human

1. **Mark's go for the data write.** Builder standards say a migration that writes data needs Mark's go. His merge of this plan is that go for D17 (both stubs and the `test-all-types` schema update). The builder does not run those statements by hand.
2. **Count-only prod check before release (BH54D-5).** Before the prod tag, a person counts rows in `workflow_definition`, `workflow_response`, and `workflow_assignment` and confirms there is no questionnaire response data. The check records counts only. It does not print schemas, answers, or patient fields. If a response row exists, stop and tell Mark.
3. **Zero-count check for `test-all-types` (Bob, same release step).** Next to that count, record the migration's updated-row count for slug `test-all-types`. A count of 0 is possible when the environment was seeded after `28395518` and before `5228fb36`: `1745645100033:77` left the pre-attribution document in place, and the frozen literal is the Zod-parsed current fixture, so the guard matches nothing. Report a 0 to Mark. Do not treat it as a silent success, and do not print the schema.

## What S1 builds

`schemaVersion` stays `z.literal(1)` (`packages/types/src/schemas/questionnaires.ts:179`). It does not become a union. A document whose `schemaVersion` is anything else fails parse and renders update-required. The document shape around that literal changes in place.

showIf carries `path` (an `AnswerPath`) and adds `not_equals`. Score terms carry `path`. Subscales carry `termPaths`. Answers stay a flat `Record<string, unknown>` (`questionnaires.ts:321`). Keys are canonical paths. The seven types still store a single key, the question id, so a form made of today's types has the same answer keys it has today.

`questions` changes from `min(1)` (`questionnaires.ts:181`) to `min(0)`. A placeholder with a section and no questions is a valid document. That is how `stub-patient-intake` moves without authoring intake items. `sections` stays `min(1)` (`:180`).

### Answer paths

New module `packages/types/src/schemas/questionnaires/answerPath.ts` (R3.7: `questionnaires.ts` is 458 lines on this master, under the 500-line review signal, after S0 extracted the type modules. The path grammar still lives in its own file so this slice does not grow `questionnaires.ts` back over that line).

`AnswerPath` is a branded string. `parseAnswerPath` is the only constructor. The grammar is one, two, or three segments, each `^[a-z][a-z0-9_]{0,63}$` with the first character a letter, joined by `.`. That is `qid`, `qid.sub`, and `qid.row.col`. A fourth segment, an empty segment, a leading or trailing dot, an uppercase letter, or a leading digit is rejected.

Each of the seven S0 type modules exports `addressablePaths(def): readonly AnswerPath[]`. Each returns a one-element list of `parseAnswerPath(def.id)`. No current type returns a subpath. Bob's brand lands here because showIf and scoring both consume the list.

`isPriorAddressablePath` is pure. A referenced path is prior when:

- its owner question has a strictly lower `order` than the question that carries the rule, or
- the owner is the same question and the referenced path occurs strictly earlier in that question's `addressablePaths` than the path the rule is attached to.

Question-level showIf is attached at the question id, which is the first path. With a one-element list, a same-question reference is rejected. That matches today's `ref.order >= q.order` rejection (`questionnaires.ts:214-218`). The sibling clause is tested with a path list passed into the pure function. S1 does not add a compound item to produce those paths. At schema parse, a showIf whose path is the same question or a later question fails. `showIfRejectsSameQuestionAndLaterQuestion` is that guard.

### showIf, scoring, validation

`showIfRuleSchema` (`packages/types/src/schemas/questionnaires/itemTypes/shared.ts:39-60`) replaces `questionId` with `path` and adds `not_equals`. `scoreTermSchema` (`questionnaires.ts:97-103`) replaces `questionId` with `path`. Subscale membership replaces `termQuestionIds` (`questionnaires.ts:126`) with `termPaths`. Shared structural checks (duplicate ids, unknown section, cutoff overlap) stay one helper. Reference checks call that helper and then `isPriorAddressablePath`. Option-code checks keep using `optionCodesFor` (`packages/types/src/schemas/questionnaires/itemTypes/registry.ts:68`) when the referenced owner has one. `not_equals` uses the same option-code check as `equals`.

`evaluateShowIf` (`questionnaires.ts:353-366`, public export `packages/types/src/index.ts:1589`) reads `Object.hasOwn(answers, rule.path)` and then the value. The signature stays `(rule, answers)`. Bob `b1c26ac4`: the line-76 `evaluateShowIf` nit is resolved by that signature. The `rule.operator` switch stays exhaustive (R3.6) and stays outside the S0 type-switch lint. `in` keeps today's array overlap (`questionnaires.ts:358-362`).

`equals` and `not_equals`:

- The answer is an array: `equals` is `answer.includes(value)`, `not_equals` is `!answer.includes(value)`.
- Otherwise: `equals` is `answer === value`, and `not_equals` is `answer !== value`.

`parseAnswerPath` rejects the reserved names `constructor`, `prototype`, and `__proto__` in any segment. Question-id parsing rejects that same set (D11). Key checks use `new Set(paths).has(key)` over the own keys from `Object.keys`. Reads use `Object.hasOwn`. `omitHiddenAnswers` copies own keys only.

`resolveTermValue` (`scoring.ts:56-82`) keeps its math. The lookup key is the term's `path`, read with `Object.hasOwn`. `scoreTermIsLookedUpByPath` is the guard: a term `{ path: 'q1', weight: 1 }` with answers `{ q1: 4 }` scores 4.

Score terms get the parse check that today uses `questionId` (`questionnaires.ts:272-301`), pointed at `path`. A term `path` that is not in any question's `addressablePaths` fails parse. A select term's `optionWeights` keys are checked against that path's owner. A typo cannot wait until scoring and contribute 0. `scoreTermRejectsUnknownPath` is the guard.

`computeDeclarativeScore` matches `term.path` (`scoring.ts:114` is today's match on `term.questionId`). A subscale that still read `termQuestionIds` would total 0. `subscaleTotalsByPath` is the guard.

`validateQuestionnaireAnswers` (`questionnaires.ts:387-412`) is the X.6 check for this format.

- It rejects any own answer key that is not in the union of `addressablePaths`. The failure is one entry, `{ questionId: '_unknown', message: 'Unknown answer key', count }`. The message does not include the key or the value.
- It rejects a value of the wrong type and a select code that is not in `optionCodes`. Those messages do not interpolate the submitted answer.
- A multi-select with a repeated code fails with `Duplicate option`. The array length is at most `options.length`.
- A `free_text` value with no `maxLength` is capped at 4000 characters.
- Hidden paths are omitted by `omitHiddenAnswers`. That function calls each visible type's `prune` and copies only visible own keys. The seven `prune` implementations stay the identity from [S0 rulings row 3](qvr_53.plan.md#rulings-table). The S0 source scan still fails if the text `prune(` appears inside `validateQuestionnaireAnswers` or `pruneToVisibleAnswers` (`s0Boundary.source.test.ts:69-72`). Both call `omitHiddenAnswers`. `pruneToVisibleAnswers` (`questionnaires.ts:338-350`) stays the public omit function and delegates to that helper.
- `saveItemDraft` (`guestPacketService.ts:105-127`) stays lenient. The admin test-response route runs `validateResponseForSubmit` (`scoring.ts:21-49`, `questionnaireCatalogService.ts:229`) before the response save at `:278`. Guest submit runs the same validator after it has stored the raw draft (`guestPacketService.ts:160-162`) and returns 422 without marking the item submitted (`guest.ts:410-419`). The schema is the pinned definition. A `schemaVersion` field on the submit body cannot choose a different check.

Server parse failure stays a failed validation. `validateResponseForSubmit` on `{ not: 'a schema' }` stays `{ ok: false }` (`scoring.test.ts:37-38`). The same failure applies to `{ version: 1, fields: [] }`. The short-circuit at `scoring.ts:27-36` and `:155` that treats `isLegacyStubSchema` as a successful empty schema is removed (`questionnaires.ts:446-455` is that predicate today). The update-required sentence is a render state, not a submit result.

### Render state

`stub-consulting` renders and submits like a questionnaire today, because `isLegacyStubSchema` (`questionnaires.ts:446-455`) accepts `{ version: 1, fields: [] }` (`1745645100031-GuestWorkflowPlatform.ts:4`, inserted at `:157-162`, slug `packages/types/src/workflows.ts:53`). The staff Workflows screen defaults the definition to that slug (`apps/web/src/routes/workflows/index.tsx:32-33`). LeBron R1: migrate `stub-consulting` in place in D17. There is still no runtime legacy branch. A raw `{ version: 1, fields: [] }` that the migration did not rewrite fails parse and shows update-required. After D17, the consulting row is the empty questionnaire document and the runner shows the empty-shell sentence. After D17, a guest consulting submit returns 200 only when it has no unknown keys. Any unknown key gets a 422 under X.6. The draft at guestWorkflow.api.integration.test.ts:242 changes from { q1: 'answer' } to {}. The routes are `guest.ts:476` for the 200 and `guestPacketService.ts:165-172` with `guest.ts:410-419` for the 422. The staff default stays `STUB_WORKFLOW_DEFINITION_SLUGS.consulting`.

`normalizeQuestionnaireSchemaForRender` (`questionnaires.ts:434-443`) stops returning one empty shell for a parse failure. It returns a discriminated result:

- `schema` when `parseQuestionnaireSchema` succeeds. A valid document with `questions: []` is this arm. The runner already prints the empty-shell sentence when `questions.length === 0` (`QuestionnaireRunner.tsx:104-114`).
- `update-required` when parse throws. That covers an unknown `schemaVersion`, an unknown item type, the consulting placeholder `{ version: 1, fields: [] }`, and any other blob that fails the schema.

`QuestionnaireRunner` (`QuestionnaireRunner.tsx:29`, `:104-114`) is the only production caller. On a schema with no questions it keeps the current sentence: "This questionnaire has no questions yet (placeholder or empty definition)." On `update-required` it renders only "This form needs an update — please refresh", with `role="status"`. It does not render the empty-shell sentence, a question list, or the parser message. Care and Apex fall through to this runner at the `QuestionnaireRunner` fallback (`apps/care/src/App.tsx:301`, `apps/apex/src/App.tsx:302`). Slug renderers are not wrapped. They stay on the S0 list of files this seam does not edit. Delete the `isLegacyStubSchema` export (`packages/types/src/index.ts:1594`) when nothing calls it.

The public return type changes. Both in-repo callers (the runner and `questionnaires.schema.test.ts:406-417`) move in the same change. There is no compatibility wrapper that still returns the empty shell for a parse failure (R5.6, in-repo).

### Fixtures and stub-patient-intake

These five modules move onto the path shape. Licensed instrument text, option codes, and weights stay as they are. Only addressing keys change (`questionId` on a showIf or a score term becomes `path`; `termQuestionIds` becomes `termPaths`). Clinical reference data is not invented or rewritten (clinical-reference rule, 2026-10-20).

| Fixture | Addressing keys to rename |
| --- | --- |
| `packages/types/src/fixtures/testAllTypesQuestionnaire.ts` | showIf at `:135` and `:146`; score terms at `:155-158` |
| `packages/types/src/fixtures/thiQuestionnaire.ts` | score terms at `:92-93` |
| `packages/types/src/fixtures/dhiQuestionnaire.ts` | score terms at `:204-205`; subscales at `:209-211` |
| `packages/types/src/fixtures/miniCogQuestionnaire.ts` | score terms at `:128-140` |
| `packages/types/src/fixtures/clinicPersonaQuestionnaire.ts` | none. Module scoring and question ids stay. `schemaVersion` stays `1`. |

In-repo literals that build a showIf or a score term move in the same change: `packages/types/src/__tests__/questionnaires.schema.test.ts` (`evaluateShowIf` at `:179-208`) and `apps/api/src/services/questionnaires/__tests__/scoring.test.ts` (engagement at `:58`, THI at `:126` and `:133`, DHI at `:139`, Mini-Cog at `:149`, `:162`, and `:174`). Those existing assertions stay on the renamed fixtures. They are part of A47. They are not a second suite whose job is to prove the old `questionId` shape still parses. `apps/api/src/__tests__/guest/questionnaireCore.api.integration.test.ts:48-61` and `:429-441` are already `schemaVersion: 1` documents with no showIf and no score terms, so those literals stay.

`fixturesParseAndScoreOnPathShape` is the plan id A47. It is not one `it` with that name. The red conditions are the existing `it`s named in the A47 row, plus two new `it`s in `scoring.test.ts`: `thiAllSometimesScores50` and `dhiAllSometimesScores50WithSubscales`.

The current THI and DHI tests (`scoring.test.ts:126-147`) score every item `yes` or, for THI, every item `no`. They never submit `sometimes`. The licensed weights are already in the fixtures: `THI_OPTION_WEIGHTS` and `DHI_OPTION_WEIGHTS` are `{ yes: 4, sometimes: 2, no: 0 }` (`thiQuestionnaire.ts:13`, `dhiQuestionnaire.ts:13`). The fixture text says 25 items (`thiQuestionnaire.ts:91`, `dhiQuestionnaire.ts:202-203`). All-`yes` DHI subscales are 28, 36, and 36 (`scoring.test.ts:144-146`), which is 7, 9, and 9 items at weight 4. The new `it`s use those same weights and the same item lists:

- THI, every item `sometimes`: total 50 (25 times 2) and band `Moderate` (`thiQuestionnaire.ts:99`, range 38–57).
- DHI, every item `sometimes`: total 50, physical 14, emotional 18, functional 18.

Do not invent a weight, a prompt, or a cutoff. A change to the `sometimes` weight fails these two `it`s. A fixture left on `questionId` fails the schema parse `it`s.

`stub-patient-intake` is a published row inserted by `1745645100031-GuestWorkflowPlatform.ts` (`seedStubDefinition` at `:214-229`, called at `:163-168`) with schema `{ version: 1, fields: [] }` and `is_phi` true. Do not edit that migration. It has already run, and its `up` returns when the slug exists (`:220-224`), so editing the constant would not move an existing row.

`test-all-types` is seeded by `1745645100033-QuestionnaireCoreAndTestQuestionnaire.ts`. `seedTestAllTypesQuestionnaire` returns when the slug already exists (`:77`), so an existing database keeps the old `questionId` document. Do not edit `1745645100033`.

Add one migration numbered after the newest on this master, `1745645100121-CdrLineItemDeliveryDates.ts`. Take the next free number on master at implementation time. It updates version 1 in place. It does not insert a second version beside version 1. There is no test-only reseed.

The stub statements update `workflow_definition.schema` where `version` is 1, `slug` is `stub-patient-intake` or `stub-consulting`, and `schema` equals the exact JSON object `{ "version": 1, "fields": [] }` (`schema = CAST('{"version":1,"fields":[]}' AS JSON)`). Both slugs receive the same new document:

```json
{
  "schemaVersion": 1,
  "sections": [{ "id": "main", "title": "Main", "order": 0 }],
  "questions": []
}
```

The `test-all-types` statement updates `workflow_definition.schema` only where `slug` is `test-all-types`, `version` is 1, and `schema` equals the Zod-parsed document `1745645100033` stored. That migration skips an existing row (`:77`), then stores `JSON.stringify(questionnaireSchema.parse(TEST_ALL_TYPES_QUESTIONNAIRE))` (`:78-79`). The frozen literal is that parsed JSON from the pre-change fixture, including every default Zod wrote. A hand copy of the TypeScript object that drops those defaults matches nothing. It is not `JSON.stringify` of the post-change export. The replacement is that parsed document with addressing keys renamed to `path` and `termPaths`, parsed and stringified the same way. Licensed text and weights stay as they are. An environment seeded after `28395518` and before `5228fb36` can hold an older `test-all-types` document, so this guard can update 0 rows. That 0 is reported in the release check. It is not a silent success.

`down()` restores a row only when `version` is 1 and `schema` equals the exact new-shape literal this migration wrote for that slug. The three literals are the empty questionnaire document for `stub-patient-intake`, the same empty document for `stub-consulting`, and the Zod-parsed path-shaped `test-all-types` document. A later edit that no longer equals that literal is not restored. The restored values are `{ "version": 1, "fields": [] }` for both stubs and the frozen pre-change Zod JSON for `test-all-types`. `down()` does not delete the rows. `1745645100033`'s own `down` (`:48-52`) is a different migration and is not this rollback.

Each statement logs only the count of rows it updated. The log line has no schema, no answers, and no patient fields. Running `up` twice updates zero rows the second time, because the guard no longer matches.

It does not change `is_phi`, title, status, or `owner_org_id`. It does not read or write `workflow_response`. Consulting stays `is_phi` false, which is how `1745645100031:157-162` inserted it.

Prod runs this migration only when `release-prod.yml` runs its one-off migration task (`:292-297`, `scripts/cd/run-migration-task.sh prod`). That step is the release-prod migration step. If it fails, the workflow stops and the live service is untouched (`:289-291`). Do not run it by hand against prod. Test runs the same migration file when `deploy-test.yml:248-253` runs `scripts/cd/run-migration-task.sh test`. LeBron Q4 (a) and BH54D-1. Mark's merge of this plan is the go for the data write. See Left to a human.

The release note for this slice includes "old intake stub answer keys are rejected" and "consulting submits carrying stray answer keys are now rejected". A pinned `in_progress` intake item whose stored answers have keys returns 422 on submit after the intake row has moved (A48). A consulting submit that carries an unknown key returns 422 (A49). Both are intended. The migration does not rewrite those answer rows.

### Draft pin

The pin is `WorkflowAssignmentItem.workflow_definition_id` (`WorkflowAssignmentItem.ts:24-25`) plus `definition_version` (`:27-28`). `publishQuestionnaire` updates the definition's `status` and saves that row. It has no assignment-item caller (repo search for `workflowDefinitionId` assignment is empty). Guest load uses the item's definition relation (`guestPacketService.ts:51-56`).

S1 adds no new pin column. The MySQL test is the guard that a later edit inside publish does not start rewriting the item. A patient's open draft is an assignment in `claimed` (set at guest claim, `guest.ts:109`) or `in_progress` (set when a draft save moves an issued packet, `guestPacketService.ts:122-123`). Assignment status `draft` is the unissued staff packet (`workflowAssignmentService.ts:130`). The pin test uses `claimed` and `in_progress`.

## Touched code

Callers below are from `origin/master` `ce19c040ef8a52cefb313d810da1c3e2ac04ebc7`. S0's type modules are already on that SHA. S1 edits those seams.

| Symbol | File | Callers S1 cares about |
| --- | --- | --- |
| `questionnaireSchema` | `packages/types/src/schemas/questionnaires.ts:177` | `createQuestionnaireDraft` (`questionnaireCatalogService.ts:89`), route `createDraft` (`apps/api/src/routes/questionnaires.ts:52`, schema parse at `:63`), `parseQuestionnaireSchema` (`questionnaires.ts:420`). Stays one object schema. `schemaVersion` stays literal `1` (`:179`). `questions` allows an empty list. |
| `showIfRuleSchema` | `itemTypes/shared.ts:39-60` | Question base (`shared.ts:64-71`). `questionId` becomes `path`. `not_equals` is added. |
| `evaluateShowIf` | `questionnaires.ts:353-366`, public export `packages/types/src/index.ts:1589` | `visibleQuestions` (`questionnaires.ts:369`) and `questionnaires.schema.test.ts` (`:179-208`). The body reads `path`, adds `not_equals`, and uses the array comparison. The signature stays `(rule, answers)`. |
| `validateQuestionnaireAnswers` | `questionnaires.ts:387-412` | `scoring.ts:47`, `QuestionnaireRunner.tsx:56` and `:78`, Mini-Cog and clinic-persona renderers. Becomes the X.6 check. |
| `normalizeQuestionnaireSchemaForRender` | `questionnaires.ts:434-443` | `QuestionnaireRunner.tsx:29`, schema test `:406`. Return type becomes `schema` or `update-required`. |
| `isLegacyStubSchema` | `questionnaires.ts:446-455` | `scoring.ts:27` and `:155`, the render function (`:435`), export `index.ts:1594`. The runtime calls are removed. Both stub rows are migrated, so guest submit no longer depends on this predicate. |
| `resolveTermValue` | `scoring.ts:56-82` | `computeDeclarativeScore` `:106` and `:114`. Lookup key is `path` (`scoring.ts:61` today). Math stays. |
| `publishQuestionnaire` | `questionnaireCatalogService.ts:108-123` | Route `publish` (`questionnaires.ts:94`). No new gate. Audit details stay `{ slug, version }` (`:100-105`). |
| `QuestionnaireRunner` | `QuestionnaireRunner.tsx:13` | Admin detail (`apps/web/src/routes/admin/questionnaires/[slug]/[version].tsx:54`), Care fallback `App.tsx:301`, Apex fallback `App.tsx:302`. |
| Five fixtures | `packages/types/src/fixtures/` | Schema tests and `scoring.test.ts`. Addressing keys move as in the table above. |
| New migration | `apps/api/src/migrations/` | Updates `stub-patient-intake`, `stub-consulting`, and `test-all-types` in place. `down()` matches each new-shape literal. |
| Guest operator doc | `docs/guest-workflow-platform.md:56` | Still says both stub slugs use a placeholder schema. The build updates that sentence. |
| Guest workflow test | `apps/api/src/__tests__/guest/guestWorkflow.api.integration.test.ts` | After D17, a guest consulting submit returns 200 only when it has no unknown keys. Any unknown key gets a 422 under X.6. The draft at guestWorkflow.api.integration.test.ts:242 changes from { q1: 'answer' } to {}. The build adds this file to the `vitest.integration.config.ts` include list (A50). This plan PR does not edit that config. |

Not edited, and their callers stay as they are:

- Slug renderer map (`renderers.tsx`) and `clinicPersonaScorer.ts`. That scorer reads answer keys from its own id lists. It does not read `scoreTermSchema.questionId`. S0 already lists the renderer callers.
- `saveItemDraft` (`guestPacketService.ts:105-127`). Draft saves stay lenient.
- `getResponse` PHI gate (`questionnaires.ts:234-237`). S0 owns that test.
- `postTestResponse` as a PHI gate. It remains arrangement-or-validation only. S1 uses it to prove answer rejection, not PHI access.
- Guest cookie, `/guest` mount, and `X-Org-Context`.
- Platform settings, `packages/types/src/platformSettingsCatalog.ts`, `PlatformSettingsService`, and `apps/api/src/config/env.ts`. No new catalog key and no new env var.
- `packages/api-client`. No new method.

## Decision ledger

| # | Decision | Why |
| --- | --- | --- |
| D1 | One schema. `schemaVersion` stays `z.literal(1)`. | Mark's ruling: one format, changed in place. The `1 \| 2` split is removed. |
| D2 | No `questionnaire.schema-v2` setting, env var, or publish gate. | The same ruling. LeBron's flag rulings are superseded. Publish, draft create, and the admin test runner all accept this format. |
| D3 | On a multi-select, `equals` is `answer.includes(value)` and `not_equals` is `!answer.includes(value)`. A single-select stays `===` / `!==`. | LeBron's comparison ruling, applied to the one format. |
| D4 | Flat path keys. No nested answer objects. | Unknown-key rejection is a key check. Current types still key answers by question id, so stored answer maps stay readable. |
| D5 | Seven types return `[id]`. Grammar still accepts two- and three-segment paths. | No new item types (S2+). A render fixture cannot legally contain `qid.sub` until a type emits it. |
| D6 | Brand `AnswerPath` now. | [Bob (a)](qvr_53_bob_rulings.md): brand it in the slice with a second consumer. |
| D7 | showIf, score terms, and subscales use `path` / `termPaths`. | That is the format. Fixtures move. There is no `questionId` arm left on those objects. |
| D8 | No runtime legacy-stub branch. A raw `{ version: 1, fields: [] }` is update-required. A valid document with no questions shows the empty-shell sentence through the `schema` arm. | Both stub rows are migrated onto that empty document (LeBron R1). The staff default stays `stub-consulting` (`workflows/index.tsx:32-33`). After D17, a guest consulting submit returns 200 only when it has no unknown keys. Any unknown key gets a 422 under X.6. The draft at guestWorkflow.api.integration.test.ts:242 changes from { q1: 'answer' } to {}. |
| D9 | `validateResponseForSubmit` and `computeScores` drop the `isLegacyStubSchema` short-circuit (`scoring.ts:27-36`, `:155`). A raw `{ version: 1, fields: [] }` fails validation (A31). | One format, no legacy code path. After D17, a guest consulting submit returns 200 only when it has no unknown keys. Any unknown key gets a 422 under X.6. The draft at guestWorkflow.api.integration.test.ts:242 changes from { q1: 'answer' } to {}. Leaving consulting unmigrated would 422 every submit and break Apex consulting intake. |
| D10 | `omitHiddenAnswers` is the caller of registry `prune`. `validateQuestionnaireAnswers` and `pruneToVisibleAnswers` call that helper and do not contain `prune(`. | Keeps the S0 scan true ([rulings row 3](qvr_53.plan.md#rulings-table)), and gives hidden-path omission a function the test can name. |
| D11 | Key checks use a `Set` and `Object.hasOwn`. Parsing rejects `constructor`, `prototype`, and `__proto__` in any path segment, including a question id. | Blackhat L2 and BH54D-4. Those names pass today's id regex (`shared.ts:7`). Blackhat `2761b567`: the v1 `constructor` Low is resolved here, because the one parser rejects reserved ids. A40 adds `q1.constructor`, `q1.prototype.x`, and `constructor.q1`. |
| D12 | Multi-select rejects duplicate codes with `Duplicate option` and caps length at `options.length`. `free_text` with no `maxLength` is capped at 4000 characters. | Blackhat M2, applied to the one format. `z.array(z.enum)` accepts repeats, and `scoring.ts:64-66` sums each element. LeBron Q3: QVR-94 is absorbed. A37 is that test. |
| D13 | An unknown key produces one error, `{ questionId: '_unknown', message: 'Unknown answer key', count }`. No validation message interpolates an answer. | Blackhat L5. X.6 rejects the key. Today's `pruneToVisibleAnswers` drops it (`questionnaires.ts:338-350`). |
| D14 | A score-term path that is not addressable fails parse. | Bob 2. Today an unknown `questionId` fails parse (`questionnaires.ts:272-301`). A bad path must not score 0. |
| D15 | Subscales use `termPaths`. Each entry is parsed with `parseAnswerPath` and must be in some question's `addressablePaths`. Scoring matches `term.path`. | `scoring.ts:114` matches `term.questionId`. After the rename a subscale would total 0 if it still read `termQuestionIds`. BH54D-4: a `termPaths` entry is checked the same way as a score-term path. |
| D16 | `questions` may be empty. `stub-patient-intake` is stored as `schemaVersion: 1` with one section and `questions: []`. | The ruling moves that stub onto the format. `min(1)` (`questionnaires.ts:181`) would reject the placeholder. Intake items are a later slice. |
| D17 | One new migration updates `stub-patient-intake`, `stub-consulting`, and `test-all-types` version 1 in place, with an exact old-shape SQL guard, a `down()` that matches each new-shape literal, and count-only logs. Answer rows are not rewritten. `1745645100031` and `1745645100033` are not edited. Prod runs it only through the release-prod migration task. | LeBron Q4 (a) and R1, BH54D-1, Bob F1, F4, and N1. `1745645100031:220-224` and `1745645100033:77` skip when the slug exists. The `test-all-types` literal is the Zod-parsed JSON from `:78-79`. There is no test-only reseed and no second version. Mark's merge is the go for the write. |
| D18 | One release. Code and D17 ship together. The rolling-deploy window is accepted. | LeBron BH54D-3. The ruling removes the web-before-API hold. Nobody uses questionnaires today. |

## Invariants

- `schemaVersion` on a valid document is `1`. A document with another version fails parse.
- The five fixtures parse after the key rename. THI, DHI, Mini-Cog, and the all-types engagement score still produce the numbers the current scoring tests expect. Instrument text and weights are unchanged.
- No migration, publish, or submit rewrites an existing `workflow_response.answers` document.
- After the stub migration, `stub-patient-intake` and `stub-consulting` parse as schemas with no questions and render the empty-shell sentence. After D17, a guest consulting submit returns 200 only when it has no unknown keys. Any unknown key gets a 422 under X.6. The draft at guestWorkflow.api.integration.test.ts:242 changes from { q1: 'answer' } to {}. `test-all-types` version 1 stores the path-shaped document when the guard matches. `down()` restores a row only when its schema still equals the new-shape literal for that slug.
- An unknown `schemaVersion`, an unknown item type, or any other parse failure renders the update-required sentence and does not render the empty-shell sentence.
- The renderer does not display the Zod message.
- Publishing a newer definition version does not change `workflow_assignment_item.workflow_definition_id` or `definition_version` on an assignment whose `status` is `claimed` or `in_progress`.
- A submitted answer map contains only addressable paths, and omits paths hidden by showIf. An unknown key fails validation.
- A multi-select `equals` is true when the option code is in the array, and `not_equals` is true when it is absent. A single-select comparison stays scalar.
- Successful publish audit `details` stay `{ slug, version }`.
- There is no `questionnaire.schema-v2` catalog key and no `QUESTIONNAIRE_SCHEMA_V2` env var.

## Attack surface

Definitions are not PHI. Responses may be. S1 does not add a response read. The update-required view must not echo a schema or an answer. The stub migration writes a schema with no questions and does not read answers. The intake row stays `is_phi`; the JSON written there has no patient fields.

| Surface | What goes wrong | Guard |
| --- | --- | --- |
| A stored definition still uses `questionId` on showIf or score terms | It fails the new schema and would have rendered as an empty form | Update-required renders one fixed sentence. D17 moves both stubs and `test-all-types` when the stored JSON is still the exact old document. A `test-all-types` row seeded between `28395518` and `5228fb36` can match nothing. Other catalog rows are operator-edited when someone publishes a replacement. |
| Old API tasks are still serving while D17 has written the new intake document | Those tasks reject the new document | Accepted (BH54D-3, D18). Nobody uses questionnaires today, so a few minutes of old tasks rejecting the new intake doc affects no one. Code and D17 ship in the same release. |
| Old web, Care, or Apex receives a document the old parser rejects | Today's runner turns a parse failure into an empty form (`QuestionnaireRunner.tsx:104-114`) | Same release, same accepted window. There is no flag to hold publish. Answer rows are not rewritten. |
| Parser error shown to the respondent | Zod messages can quote prompts | Update-required renders one fixed sentence. |
| Publish retargets open drafts | A new version would move answers onto a schema they were not written for | MySQL test on `workflow_definition_id` for assignments in `claimed` and `in_progress`. |
| Unknown answer keys stored on submit | Extra keys would bypass showIf and scoring | On the test-response route, `validateResponseForSubmit` (`questionnaireCatalogService.ts:229`) runs before the response save at `:278`. On guest submit, the raw draft can remain `in_progress` (`guestPacketService.ts:160-162`) and the item is not marked submitted. |
| Hidden keys survive submit | A hidden answer would be stored and scored | `omitHiddenAnswers` omits them. |
| Intake stub classified as update-required | `stub-patient-intake` would show a false "refresh" state | The migration writes a document that parses. `questions: []` renders the empty-shell sentence through the `schema` arm. |
| Guest consulting submit 422s after the short-circuit is removed | Apex consulting intake and the staff default break | D17 migrates `stub-consulting` to the empty questionnaire. After D17, a guest consulting submit returns 200 only when it has no unknown keys. Any unknown key gets a 422 under X.6. The draft at guestWorkflow.api.integration.test.ts:242 changes from { q1: 'answer' } to {}. The staff default stays `workflows/index.tsx:32-33`. |
| Slug renderer skips the seam | Mini-Cog and clinic persona do not call `normalizeQuestionnaireSchemaForRender` | Out of scope. Those renderers read answers by question id, which is still the only path the seven types emit (D5). |
| Audit or problem JSON carries the schema or an answer | Prompt text would leave the PHI boundary in a log | The unknown-key 422 entry is `Unknown answer key` plus a count (D13). Success audit details stay slug and version. |
| `constructor` or another prototype name is an answer key | The id grammar allows `constructor` and `prototype`. A prototype property could be read as an answer | D11. Parsing rejects those question ids and `__proto__`. Checks use a `Set` and `Object.hasOwn`. |
| Submit body picks `schemaVersion` | A client could ask to be validated as some other shape | Validation uses the pinned definition. `pinnedDefinitionIgnoresBodySchemaVersion` sends `schemaVersion` on the body. |

Guest save of an in-progress draft can still hold an unknown key until submit, because `saveItemDraft` is lenient today. Guest submit stores that raw body before validation (`guestPacketService.ts:160-162`) and, on failure, leaves the response `in_progress` and the item unsubmitted. A successful submit stores `validation.answers`. The test-response route validates before the save at `questionnaireCatalogService.ts:278`, so a rejection there creates no response row.

## Deploy

One release. Web, Care, Apex, the API, and D17 ship together. There is no platform setting to turn on afterwards, and no requirement that the three frontends be serving a new runner before the API will publish.

The rolling-deploy window is accepted (BH54D-3). `release-prod.yml` runs the migration task (`:292-297`) before it rolls the API service. For a few minutes, old API tasks can be serving a database where `stub-patient-intake` is already the new document. Those tasks reject that document. Nobody uses questionnaires today, so that window affects no one. The same acceptance covers a frontend that still turns a parse failure into the empty shell (`QuestionnaireRunner.tsx:104-114`) until its bundle is live. Answer rows are not rewritten in either order.

If the migration task fails, the workflow stops and the live service is untouched (`release-prod.yml:289-291`). `down()` restores a row only when its schema still equals the new-shape literal for that slug: the empty document for each stub, and the Zod-parsed path-shaped document for `test-all-types`. It does not delete those rows.

Before the prod tag, the count-only check in Left to a human also records the `test-all-types` updated-row count. A 0 is reported to Mark. It is expected when that database was seeded after `28395518` and before `5228fb36`.

Release note text for this slice includes "old intake stub answer keys are rejected" and "consulting submits carrying stray answer keys are now rejected".

`publishQuestionnaire` is unchanged as a gate. Other platform settings keep the 60-second cache. This slice does not add a key to that cache.

## Tests in, tests out

Each row has an id and the entry point the test calls. Answers and prompts in new tests are written in the test. They are not loaded from a file, a capture, or a patient payload (R10.7). Licensed fixture files are not given new sentences. THI, DHI, and Mini-Cog assertions keep the numbers already in `scoring.test.ts`.

Ids kept from the two-format plan still mean the same guard, with the v1 arm removed. Retired ids are listed after the table so a review note that cites `A35` still finds that row.

Card lines map to those ids:

| Card line, after this ruling | Ids |
| --- | --- |
| A definition with a dot-path showIf validates and renders | A1 |
| An unknown schemaVersion or item type shows update required, not an empty form | A5, A6 |
| After D17, a guest consulting submit returns 200 only when it has no unknown keys | A7, A49, A50 |
| QVR-94 duplicate multi-select codes are rejected | A37 |
| A pinned in_progress intake item with answer keys returns 422 | A48 |
| A schema that fails to parse renders update required | A8 |
| `stub-patient-intake` renders from the new document | A44 |
| Publishing a new version while a draft is open leaves the draft on its original version | A9 |
| X.6: unknown paths rejected, hidden paths omitted, types and options enforced | A16, A17, A18, A19, A35, A37, A38, A41, A43 |
| Fixtures parse and score on the path shape | A47 |

| Id | Entry | Named test | Removing the guard |
| --- | --- | --- | --- |
| A1 | `QuestionnaireRunner` | `pathShowIfValidatesAndRenders` in `packages/core-ui/src/components/questionnaire/__tests__/QuestionnaireRunner.schema.test.tsx` | A schema with `showIf: { operator: 'not_equals', path: '<earlier question id>', value: 'no' }` parses, renders the second prompt when the first answer is `yes`, and hides it when the answer is `no`. Deleting the `not_equals` arm, or reading `questionId` on the rule, fails the test. The path is one segment (D5). |
| A4 | `resolveTermValue` | `scoreTermIsLookedUpByPath` in `apps/api/src/services/questionnaires/__tests__/scoring.test.ts` | Term `{ path: 'q1', weight: 1 }`. Answers `{ q1: 4 }` score 4. Reading a missing `questionId` scores 0 and fails it. |
| A5 | `QuestionnaireRunner` | `unknownSchemaVersionRendersUpdateRequired` in `packages/core-ui/src/components/questionnaire/__tests__/QuestionnaireRunner.schema.test.tsx` | `{ schemaVersion: 99 }` and `{ schemaVersion: 2 }` each show `This form needs an update — please refresh` and do not show the empty-shell sentence. |
| A6 | `QuestionnaireRunner` | `unknownItemTypeRendersUpdateRequired` in `packages/core-ui/src/components/questionnaire/__tests__/QuestionnaireRunner.schema.test.tsx` | A question whose `type` is `matrix` shows the update-required sentence and not the empty shell. |
| A7 | `QuestionnaireRunner` | `migratedConsultingRendersEmptyShell` in `packages/core-ui/src/components/questionnaire/__tests__/QuestionnaireRunner.schema.test.tsx` | The consulting document D17 writes parses. The render result is `schema`. The runner shows the empty-shell sentence and does not show the update-required sentence. A raw `{ version: 1, fields: [] }` is A8, not this row. |
| A8 | `QuestionnaireRunner` | `parseFailureRendersUpdateRequired` in `packages/core-ui/src/components/questionnaire/__tests__/QuestionnaireRunner.schema.test.tsx` | `{ not: 'a schema' }` shows the update-required sentence and not the empty shell. |
| A9 | `POST /api/questionnaires/:slug/publish` | `publishDoesNotRewriteOpenDraftDefinitionId` in `tests/integration/questionnaires/schemaShape.api.integration.test.ts` | Assignments in `claimed` (`guest.ts:109`) and `in_progress` (`guestPacketService.ts:122-123`). Each item stays on its definition id and version, and each `in_progress` answers object stays. Assignment status `draft` does not meet this row. |
| A16 | `POST /api/questionnaires/:slug/:version/test-response` | `submitRejectsUnknownPath` in `tests/integration/questionnaires/schemaShape.api.integration.test.ts` | An extra key returns 422. Validation runs before the save at `questionnaireCatalogService.ts:278`, so no response row is created. Pruning the key instead of rejecting it fails the test. |
| A17 | `POST /api/questionnaires/:slug/:version/test-response` | `submitDropsHiddenPath` in `tests/integration/questionnaires/schemaShape.api.integration.test.ts` | A hidden path is absent from the stored answers. A visible path remains. |
| A18 | `POST /api/questionnaires/:slug/:version/test-response` | `submitRejectsWrongAnswerType` in `tests/integration/questionnaires/schemaShape.api.integration.test.ts` | A numeric question submitted as `'nope'` returns 422 and creates no response row. The body does not contain `nope`. |
| A19 | `POST /api/questionnaires/:slug/:version/test-response` | `submitRejectsUnknownOptionCode` in `tests/integration/questionnaires/schemaShape.api.integration.test.ts` | A `single_select` of `yes` / `no` submitted as `maybe` returns 422 and creates no response row. The body does not contain `maybe`. |
| A21 | `questionnaireSchema` | `showIfRejectsSameQuestionAndLaterQuestion` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | Orders 0 and 1. Parse fails for a same-question path and for a later path. Parse succeeds for an earlier path. |
| A23 | `evaluateShowIf` | `equalsSingleSelectKeepsScalarComparison` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | `'phone'` equals `'phone'` is visible; `'email'` is hidden; `'phone'` equals `'phon'` is hidden. |
| A24 | `evaluateShowIf` | `equalsMultiSelectMeansOptionIsSelected` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | `['hearing', 'balance']` equals `'hearing'` is visible. `['balance']` is hidden. A scalar `===` would hide both. |
| A25 | `evaluateShowIf` | `notEqualsSingleSelectKeepsScalarComparison` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | `'email'` not-equal `'phone'` is visible; `'phone'` not-equal `'phone'` is hidden; `'phone'` not-equal `'phon'` is visible. |
| A26 | `evaluateShowIf` | `notEqualsMultiSelectMeansOptionIsNotSelected` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | `['balance']` not-equal `'hearing'` is visible. `['hearing', 'balance']` is hidden. A bare `!==` shows both. |
| A28 | `parseAnswerPath` | `answerPathAcceptsThreeShapes` in `packages/types/src/__tests__/answerPath.test.ts` | `qid`, `qid.sub`, and `qid.row.col` parse. A fourth segment, `qid.`, `.qid`, and `Qid` do not. |
| A29 | `addressablePaths` | `addressablePathsIsTheQuestionId` in `packages/types/src/__tests__/answerPath.test.ts` | One case per type. The only path is the question id. `[]` or a subpath fails it. This replaces the S0 scan in [Rulings table](qvr_53.plan.md#rulings-table) row 2. |
| A30 | `isPriorAddressablePath` | `priorPathAllowsEarlierItemAndEarlierSibling` in `packages/types/src/__tests__/answerPath.test.ts` | A lower `order` is prior. The same order on another question is not. In one path list, an earlier index is prior and a later index is not. |
| A31 | `validateResponseForSubmit` | `rejects invalid schema blob` in `apps/api/src/services/questionnaires/__tests__/scoring.test.ts` | `{ not: 'a schema' }` and `{ version: 1, fields: [] }` both fail. The current `it` at `:42-43` that accepts the legacy blob is rewritten to that rejection. Leaving `scoring.ts:27` in place fails it. |
| A32 | `questionnaireSchema` | `scoreTermRejectsUnknownPath` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | A term whose `path` is not addressable fails parse. A term that scores 0 for that typo fails the test. |
| A33 | `computeDeclarativeScore` | `subscaleTotalsByPath` in `apps/api/src/services/questionnaires/__tests__/scoring.test.ts` | Subscale `termPaths: ['q1']`, answers `q1: 2` and `q2: 3`, weights 1. The subscale is 2 and the total is 5. Matching `termQuestionIds` makes the subscale 0. A `termPaths` entry that is not addressable, and `q1.constructor`, fail parse. |
| A35 | `POST /guest/items/:itemId/submit` | `guestSubmitRejectsUnknownPathAndBadValue` in `tests/integration/questionnaires/schemaShape.api.integration.test.ts` | A claimed grant on a pinned item. The body has an extra key, numeric `'nope'`, and option `maybe`. The response is 422. The response row stays `in_progress`, the item is not `submitted`, and `scores` is null. The body does not contain the extra key, `nope`, or `maybe`. The raw draft may still hold those answers (`guestPacketService.ts:160-162`). |
| A36 | `POST /guest/items/:itemId/submit` | `guestSubmitValidatesPinnedVersion` in `tests/integration/questionnaires/schemaShape.api.integration.test.ts` | After the claim, a newer definition adds a required question. Submit without that question still succeeds with the route's existing 200 (`guest.ts:476`), because validation uses the pinned item definition (`guestPacketService.ts:56`). A 422 means the newest version was validated instead. |
| A37 | `POST /api/questionnaires/:slug/:version/test-response` | `submitRejectsDuplicateMultiSelectCode` in `tests/integration/questionnaires/schemaShape.api.integration.test.ts` | QVR-94 is absorbed (LeBron Q3). `['often', 'often', 'often']` returns 422 with message `Duplicate option` and creates no response row. The body does not contain `often`. Accepting the duplicate, which is what `z.array(z.enum)` does today (`scoring.ts:64-66`), fails the test. |
| A38 | `POST /api/questionnaires/:slug/:version/test-response` | `submitRejectsOversizeFreeTextWithoutMaxLength` in `tests/integration/questionnaires/schemaShape.api.integration.test.ts` | A `free_text` question with no `maxLength` rejects 4001 characters and accepts 4000. The 422 body does not contain the submitted text. |
| A39 | `POST /api/questionnaires/:slug/:version/test-response` | `submitRejectsPrototypeKeys` in `tests/integration/questionnaires/schemaShape.api.integration.test.ts` | The body sends own keys `constructor`, `__proto__`, and `toString`. Each returns 422, and the body echoes none of them. A prototype property is not read as an answer. `Object.keys` without `Object.hasOwn`, or a check that only rejects `constructor`, fails it. |
| A40 | `parseAnswerPath` and `questionnaireSchema` | `answerPathRejectsReservedNames` in `packages/types/src/__tests__/answerPath.test.ts` | `constructor`, `prototype`, and `__proto__` do not parse as a whole path or as any segment. The cases include `q1.constructor`, `q1.prototype.x`, and `constructor.q1` (BH54D-4). A question id with one of those names fails parse. A subscale `termPaths` entry is parsed and must be addressable (D15). |
| A41 | `POST /api/questionnaires/:slug/:version/test-response` | `submitRejectsMissingRequired` in `tests/integration/questionnaires/schemaShape.api.integration.test.ts` | A visible required path that is absent returns 422. A hidden required path that is absent is accepted. |
| A42 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `pinnedDefinitionIgnoresBodySchemaVersion` in `tests/integration/questionnaires/schemaShape.api.integration.test.ts` | Both routes, not `validateResponseForSubmit` directly. On each route an unknown extra key returns 422 with one `_unknown` entry. Each request also sends `schemaVersion: 2` on the body. The result matches the pinned definition. A handler that branches on the body's `schemaVersion` fails the test. |
| A43 | `POST /api/questionnaires/:slug/:version/test-response` | `unknownKeyErrorDoesNotEcho` in `tests/integration/questionnaires/schemaShape.api.integration.test.ts` | Two unknown keys produce one error `{ questionId: '_unknown', message: 'Unknown answer key', count: 2 }`. The 422 body contains neither key and neither value. |
| A44 | `normalizeQuestionnaireSchemaForRender` and `QuestionnaireRunner` | `stubPatientIntakeRendersEmptyShellFromSchema` in `packages/core-ui/src/components/questionnaire/__tests__/QuestionnaireRunner.schema.test.tsx` | The intake document in the migration section parses. The render result is `schema`. The runner shows the empty-shell sentence and does not show the update-required sentence. Classifying that document as `update-required` fails the test. |
| A45 | migration `up` and `down` | `definitionMigrationUpdatesGuardedRowsOnly` in `tests/integration/questionnaires/schemaShape.api.integration.test.ts` | Intake and consulting rows whose schema equals `{ "version": 1, "fields": [] }` become the empty questionnaire document. A `test-all-types` row whose schema equals the Zod-parsed pre-change JSON (`1745645100033:78-79`) becomes the path-shaped document. A row that is already the new shape is not updated. A `test-all-types` row that is neither literal is not updated. A `workflow_response.answers` object stays byte for byte. `down()` restores a row only when `schema` equals that slug's new-shape literal, and it writes the old literal back. The test does not assert a log line that contains a schema or an answer. |
| A46 | `questionnaireSchema` | `emptyQuestionListParses` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | `schemaVersion: 1`, one section, and `questions: []` parses. Omitting `sections` still fails. |
| A47 | `computeScores` and `questionnaireSchema` | Plan id `fixturesParseAndScoreOnPathShape`. Not one `it` of that name. Existing `it`s: `scoring.test.ts` engagement `:58`, THI `:126` and `:133`, DHI `:139`, Mini-Cog `:149`, `:162`, and `:174`; schema accepts at `questionnaires.schema.test.ts:27`, `:42`, `:51`, and `:64`. New `it`s in `scoring.test.ts`: `thiAllSometimesScores50` (total 50, band `Moderate`) and `dhiAllSometimesScores50WithSubscales` (total 50, physical 14, emotional 18, functional 18) | A fixture left on `questionId` fails the schema `it`s. Changing the licensed `sometimes` weight from 2 (`thiQuestionnaire.ts:13`, `dhiQuestionnaire.ts:13`) fails the two new `it`s. The yes/no `it`s at `scoring.test.ts:126-147` do not exercise `sometimes`. Licensed text, option codes, and weights stay exactly as they are. |
| A48 | `POST /guest/items/:itemId/submit` | `pinnedInProgressIntakeSubmitRejectsOldAnswerKeys` in `tests/integration/questionnaires/schemaShape.api.integration.test.ts` | An assignment in `in_progress` whose item is pinned to `stub-patient-intake` after D17. Stored answers hold a key. Submit returns 422. The response stays `in_progress`, the item is not `submitted`, and the answers column is not rewritten by the migration. This 422 is intended (BH54D-2). The release note says "old intake stub answer keys are rejected" and "consulting submits carrying stray answer keys are now rejected". |
| A49 | `POST /guest/items/:itemId/submit` | The existing `it`s in `apps/api/src/__tests__/guest/guestWorkflow.api.integration.test.ts` | After D17, a guest consulting submit returns 200 only when it has no unknown keys. Any unknown key gets a 422 under X.6. The draft at guestWorkflow.api.integration.test.ts:242 changes from { q1: 'answer' } to {}. `:245` is that submit. Leaving `{ q1: 'answer' }` fails it with 422. `:550-551` and `:576` send no extra keys, so they return 200. `packetComplete` is `true` at `:246` and `false` at `:577`. |
| A50 | `pnpm test:integration` in the ci-pr integration job | `guestWorkflowConsultingSubmitRunsInCi` is the include-list edit, proved by the `it`s in `guestWorkflow.api.integration.test.ts` | The file is `describe.skip` unless `QUIVER_INTEGRATION_DB === '1'` (`:29-30`). The integration job (`ci-pr.yml:60`) sets that env at `:82` and runs `pnpm test:integration` at `:115`, which is `vitest.integration.config.ts` (`apps/api/package.json:12`, called out at `ci-pr.yml:111`). The include list (`:59-72`) is `tests/integration/**/*.test.ts` plus named files. This guest file is under `apps/api/src/__tests__/guest/` and is not named, so CI never loads it. The build adds it to both include branches. This plan PR does not edit the config. Dropping it from the include list leaves a broken consulting submit green in CI. |

Retired from the two-format plan, and not reintroduced: A2 and A3 (v1 golden render and score), A10 through A15 and A22 (the flag, both owners, env force-off, and draft-while-off; A11 is v1 publish while the flag is off), A20 (a v1 extra key is pruned), A27 (v1 `equals` stays `===`), A34 (the flag's publish toast). The v1 half of the old A40 (a v1 id `constructor` still parses) and the v1 half of the old A42 (a v1 form drops a dotted key) are retired with them. The score assertions that stay are A47. A test whose only job is to lock the old `questionId` shape is deleted.

The integration file lives under `tests/integration/questionnaires/` so `apps/api/vitest.integration.config.ts:61` and `:68` run it (`tests/integration/**/*.test.ts` on both include branches). It uses `describeDb` from `tests/integration/setup.ts:12` (wired at `vitest.integration.config.ts:58`) and mounts `createQuestionnairesRouter` and `createGuestRouter`. S0 has landed. `questionnaireCore.api.integration.test.ts` is already on that include list (`vitest.integration.config.ts:19`). This new file does not need a second explicit entry. Slugs use `generateSlug()` because `workflow_definition.slug` is `varchar(24)` (`WorkflowDefinition.ts:23-24`), except A45, which uses the real stub slugs.

`packages/types/vitest.config.ts` coverage `include` lists `src/marketingListName.ts`, `src/audiogram/audgDataV1.ts`, and the S0 type modules at `:12-22`, with a 90 per-file bar. Add `src/schemas/questionnaires/answerPath.ts`. Do not remove an existing entry and do not lower a threshold. Do not add `questionnaires.ts`.

## Craft

1. **R1.2.** `AnswerPath`, the one schema, `addressablePaths`, and the render result live in `@quiver/types`. The runner only displays the result.
2. **R1.1.** `answerPath.ts` imports Zod only if a schema needs it. It does not import `apps/` or `packages/core-ui`.
3. **R1.3.** The runner already imports `@quiver/types` (S0 craft item 3). S1 does not open a new package and does not copy the schema into core-ui.
4. **R3.4 and R3.5.** Path rules sit in `answerPath.ts`. showIf sits on the one schema. The runner does not reimplement visibility. Publish gains no second gate.
5. **R3.6.** `not_equals` is a switch arm.
6. **R5.2 and R5.3.** New public names are exported by name from `packages/types/src/index.ts`. `parseAnswerPath` is the only way to build an `AnswerPath`.
7. **R5.6.** The render helper's new return type replaces the old one in the same change. Callers are the runner and one test. Fixture key renames land in the same change as the schema.
8. **R10.1 and R10.2.** The table names the edit that turns each test red. Assertions are status codes, problem detail, visible text, score values, and column values.
9. **R10.5.** Unknown key rejected without echoing it, wrong type, unknown option, duplicate code, oversize text, missing required, prototype key, pinned-version submit, body `schemaVersion` ignored, same-question and later-question showIf, stub blob versus parse failure versus the empty intake document, and multi-select versus single-select `equals` / `not_equals`.
10. **R10.6.** Grammar, showIf, and prune tests do not mount Express. The publish, submit, and stub-migration tests are the ones that require the route and MySQL.
11. **R10.7.** New fixtures are inline. Licensed fixture files change addressing keys only. The golden scan from S0 rulings row 8.1 stays in force for the scoring test file.

## Docs

Update `docs/questionnaire-platform.md`, then run `pnpm updocs` so `apps/api/content/operator-docs/` matches. That page is on the operator-docs manifest. Do not link this plan, `AGENTS.md`, or `.cursor/` from it.

Say that there is one schema, `schemaVersion` 1, addressed by dot paths. showIf uses `path` and adds `not_equals`. Multi-select `equals` / `not_equals` is option membership. A single-select comparison stays scalar. Subscales use `termPaths`. A valid document with no questions shows the empty-shell sentence. A raw `{ version, fields }` blob and any other parse failure render the update-required sentence. Assignment items stay pinned when a newer version is published. Unknown keys return one fixed error and a count. Both `stub-patient-intake` and `stub-consulting` are stored as an empty question list on that schema. After D17, a guest consulting submit returns 200 only when it has no unknown keys. Any unknown key gets a 422 under X.6. The draft at guestWorkflow.api.integration.test.ts:242 changes from { q1: 'answer' } to {}. The staff Workflows default remains `stub-consulting`. The release note includes "old intake stub answer keys are rejected" and "consulting submits carrying stray answer keys are now rejected". The sentence that the questionnaire core is not feature-flagged stays true.

Also update `docs/guest-workflow-platform.md:56`, which still says both stub slugs use a placeholder schema. That page is on the operator-docs manifest. Run `pnpm updocs` after both doc edits. Do not link this plan, `AGENTS.md`, or `.cursor/` from either page.

Do not edit `infra/ops/sanitize/classification-map.yaml`. `workflow_response.answers` is nulled whole as PHI, and `workflow_definition` passes whole (`:7932-7951`). The stale `questionId` and `termQuestionIds` paths at `:1045-1068` are QVR-149 (blocked by QVR-54), after D17 runs on prod, signed by Mark.

Do not edit `docs/identity-and-auth-architecture.md` or `docs/identity-and-auth-operations.md` for this slice. There is no new env var and no new platform setting.

## Completeness bar (for the implementation PR)

1. **Types.** `AnswerPath` and `schemaVersion: 1` live in `@quiver/types`. No numeric id becomes a client handle. No feature key is added.
2. **Route + guard.** Catalog routes stay `requireOperator()` (`questionnaires.ts:417`). No new guard. The stub change is a migration, not a route.
3. **api-client.** No new method. The UI keeps importing the questionnaire and guest clients it already has.
4. **UI.** The runner has the empty-schema state and the update-required state. No settings checkbox is added.
5. **Docs.** `docs/questionnaire-platform.md` and `docs/guest-workflow-platform.md`, then `pnpm updocs`. `classification-map.yaml` is not edited.
6. **PHI audit.** No new PHI read or write. Publish success audit details stay `{ slug, version }`. The migration writes definition JSON and does not read answers. Its log is a row count. Validation errors do not include answer values.
7. **Denial test.** `unknownSchemaVersionRendersUpdateRequired` fails if parse failure falls through to the empty shell. `submitRejectsUnknownPath` fails if an extra key is stored. `definitionMigrationUpdatesGuardedRowsOnly` fails if either stub stays on `{ version: 1, fields: [] }` or if an answers column changes. `pinnedInProgressIntakeSubmitRejectsOldAnswerKeys` fails if that submit returns success. A49 fails if `{ q1: 'answer' }` is still the draft at `:242`, because that key is a 422 under X.6. A50 fails if `guestWorkflow.api.integration.test.ts` is left off the `vitest.integration.config.ts` include list. `submitRejectsDuplicateMultiSelectCode` fails if a repeated code is stored (QVR-94).

## Out of scope

New item types (S2+). Prefill (QVR-50) and Care Report mapping, beyond calling `addressablePaths` later. Editing slug renderers. Merging `isEmpty` with `answered` (S0 follow-up). Publishing THI, DHI, or Mini-Cog. Rewriting stored answers. A second schema version. A platform setting or env flag for this format. Terraform, IAM, and task environment values. Editing `classification-map.yaml` in this slice. That cleanup is QVR-149 (blocked by QVR-54) after D17 runs on prod, signed by Mark.
