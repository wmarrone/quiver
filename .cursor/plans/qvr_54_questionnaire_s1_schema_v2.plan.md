---
name: QVR-54 schema v2 seam
overview: "S1 lets schema version 2 exist beside version 1. Dot-path addressing, draft pinning, an update-required render state, and a global publish flag. No new item types and no answer migration. Plan only."
todos:
  - id: paths
    content: Add the branded answer-path grammar and addressablePaths on the seven S0 type modules
    status: pending
  - id: schema-union
    content: Widen schemaVersion to 1 | 2, extend showIf with path and not_equals, keep v1 documents valid
    status: pending
  - id: render-state
    content: Keep the legacy-stub branch; parse failure becomes the update-required render state
    status: pending
  - id: flag
    content: Add the global questionnaire.schema-v2 platform setting, default off, and reject v2 publish while it is off
    status: pending
  - id: pin-and-validate
    content: Prove publish does not rewrite an open draft pin, and that v2 submit rejects unknown paths and omits hidden ones
    status: pending
isProject: false
---

# QVR-54 Questionnaire S1: schema v2 seam and answer shape (plan only)

No application code in this change. S1 adds the schema version seam, the answer-path seam, the render state, and the publish flag. It does not add an item type, a column, or a migration of `workflow_response.answers`.

Checked against master `7604305b`. The S0 plan is already on master via [PR 28](https://github.com/arrow-audiology/quiver/pull/28) (`39399a07`). This plan links to it. It does not restate it.

S0 registry, rulings, and the decision to leave `addressablePaths` unbuilt:

- [What S0 builds](qvr_53.plan.md#what-s0-builds) — seven type modules, `prune` as the identity, no `addressablePaths`.
- [Rulings table](qvr_53.plan.md#rulings-table) row 2 — the source scan that fails if a type module exports `addressablePaths`.
- [Bob (a)](qvr_53_bob_rulings.md) — brand the path in the slice that has a second consumer.

S1 is that slice. showIf and scoring become the consumers. Prefill and Care Report mapping stay later slices. S0 ruling 1 still holds: this plan does not import, stub, or specify a prefill API. See [rulings row 1](qvr_53.plan.md#rulings-table).

Implementation of this plan starts from the S0 registry modules once that code has landed. This plan does not rebuild those modules. `addressablePaths` is the method S0 left off the interface.

## Product rulings

LeBron (PM), folded here. They close the flag width and the multi-select comparison. The global-flag question stays open and does not block the build.

1. **Global flag.** Keep the planned catalog boolean. Still open for Mark. See the open question below.
2. **Publish is the whole gate.** Saving a v2 draft and the admin test runner stay available while the setting is off. Recorded as D2.
3. **Multi-select `equals` / `not_equals`.** On a v2 multi-select answer, `equals` means the option is selected (`answer.includes(value)`), and `not_equals` means it is not (`!answer.includes(value)`). On a single-select, both keep `===` / `!==`. v1 `equals` stays `answer === value`, including when the answer is an array (D3, Blackhat L4).

## Open questions

1. **Global or per org.** Still open for Mark, and it does not block. LeBron's ruling is to keep the planned global switch: definitions are platform-authored (`WorkflowDefinition.owner_org_id` is nullable, `WorkflowDefinition.ts:41-42`) and `isFeatureEnabledForOrg` only counts `OrgFeatureGrant` rows for one org (`isFeatureEnabledForOrg.ts:10-24`). **This plan implements:** a boolean catalog entry `questionnaire.schema-v2`, read by `PlatformSettingsService`, catalog default `false`. A per-org grant is not added.

## What S1 builds

`schemaVersion` becomes the union `1 | 2`. A version 1 document keeps today's shape: showIf uses `questionId`, operators stay `equals` | `in` | `answered`, score terms use `questionId`. The five fixtures under `packages/types/src/fixtures/` stay `schemaVersion: 1` and are not edited. Stored `workflow_response.answers` rows are not read or written by a migration.

A version 2 document uses the same seven item types. showIf carries `path` (an `AnswerPath`) and adds `not_equals`. Score terms and subscale membership carry `path` instead of `questionId`. Answers stay a flat `Record<string, unknown>` (`questionnaires.ts:364`). Keys are canonical paths. The seven types still store a single key, the question id, so a v2 form made of today's types has the same key shape as v1.

### Answer paths

New module `packages/types/src/schemas/questionnaires/answerPath.ts` (R3.7: `questionnaires.ts` is already past the review signal at 567 lines; S0's extraction shrinks it, and the grammar still lives in its own file).

`AnswerPath` is a branded string. `parseAnswerPath` is the only constructor. The grammar is one, two, or three segments, each `^[a-z][a-z0-9_]{0,63}$` with the first character a letter, joined by `.`. That is `qid`, `qid.sub`, and `qid.row.col`. A fourth segment, an empty segment, a leading or trailing dot, an uppercase letter, or a leading digit is rejected.

Each of the seven S0 type modules exports `addressablePaths(def): readonly AnswerPath[]`. Each returns a one-element list of `parseAnswerPath(def.id)`. No current type returns a subpath. Bob's brand lands here because showIf and scoring both consume the list.

`isPriorAddressablePath` is pure. A referenced path is prior when:

- its owner question has a strictly lower `order` than the question that carries the rule, or
- the owner is the same question and the referenced path occurs strictly earlier in that question's `addressablePaths` than the path the rule is attached to.

Question-level showIf is attached at the question id, which is the first path. With a one-element list, a same-question reference is rejected. That matches today's `ref.order >= q.order` rejection (`questionnaires.ts:257-261`). The sibling clause is tested with a path list passed into the pure function. S1 does not add a compound item to produce those paths. At schema parse, a v2 showIf whose path is the same question or a later question fails. `v2ShowIfRejectsSameQuestionAndLaterQuestion` is that guard.

### showIf, scoring, validation

`questionnaireSchema` becomes a `z.discriminatedUnion('schemaVersion', …)`. Shared structural checks (duplicate ids, unknown section, cutoff overlap) stay one helper. Version-specific reference checks call that helper with an accessor: v1 reads `questionId`, v2 reads `path` and `isPriorAddressablePath`. Option-code checks keep using the S0 `optionCodes` hook when the referenced owner has one. `not_equals` uses the same option-code check as `equals`.

`evaluateShowIf` (`questionnaires.ts:403-416`) takes the schema version. v1 reads `answers[rule.questionId]` with `===`. v2 reads `Object.hasOwn(answers, rule.path)` and then the value. The `rule.operator` switch stays exhaustive (R3.6) and stays outside the S0 type-switch lint. `in` keeps today's array overlap (`:409-412`) on both versions.

`equals` and `not_equals` follow D3:

- v2, and the answer is an array: `equals` is `answer.includes(value)`, `not_equals` is `!answer.includes(value)`.
- v1, and every non-array answer: `equals` is `answer === value`. v2 non-array `not_equals` is `answer !== value`.
- v1 has no `not_equals` arm. A v1 `equals` against an array stays `===`, so an array is not equal to a scalar.

`parseAnswerPath` rejects the reserved names `constructor`, `prototype`, and `__proto__`. v2 question-id parsing rejects that same set (D19). v1 question-id parsing stays the current regex (`questionnaires.ts:16-20`), so a v1 document with id `constructor` or `prototype` still parses. v2 key checks use `new Set(paths).has(key)` over the own keys from `Object.keys`. v2 reads use `Object.hasOwn`. `pruneV2Answers` copies own keys only.

`resolveTermValue` (`scoring.ts:56-82`) keeps its math. The lookup key is the term's `questionId` on v1 and the term's `path` on v2, read with `Object.hasOwn`. A v2 term has `path` and no `questionId`, so `answers[term.questionId]` does not see the stored value even when that path string equals the question id. The all-types v1 score does not move. See [Proof that behavior does not change](qvr_53.plan.md#proof-that-behavior-does-not-change). `v2ScoreTermIsLookedUpByPath` is the guard.

v2 score terms get the same parse check v1 has at `questionnaires.ts:316-338`. A term `path` that is not in any question's `addressablePaths` fails parse. A select term's `optionWeights` keys are checked against that path's owner. A typo cannot wait until scoring and contribute 0. `v2ScoreTermRejectsUnknownPath` is the guard.

v2 subscales use `termPaths` instead of `termQuestionIds` (`questionnaires.ts:169`). `computeDeclarativeScore` matches `term.path` (`scoring.ts:114` is the v1 match on `term.questionId`). A v2 subscale that still read `termQuestionIds` would total 0. `v2SubscaleTotalsByPath` is the guard. v1 subscales stay `termQuestionIds`.

`validateQuestionnaireAnswers` (`questionnaires.ts:500-525`) branches on `schemaVersion`.

- Version 1 keeps the current body, including `pruneToVisibleAnswers` (`:388-400`). An extra key is still dropped, not rejected. The S0 source scan that forbids a direct `prune(` call inside `validateQuestionnaireAnswers` and `pruneToVisibleAnswers` stays true: the v2 function has a different name.
- Version 2 rejects any own answer key that is not in the union of `addressablePaths`. The failure is one entry, `{ questionId: '_unknown', message: 'Unknown answer key', count }`. The message does not include the key or the value. It rejects a value of the wrong type and a select code that is not in `optionCodes`, and those messages do not interpolate the submitted answer. A multi-select with a repeated code fails with `Duplicate option`. The array length is at most `options.length`. A `free_text` value with no `maxLength` is capped at 4000 characters. Hidden paths are omitted by `pruneV2Answers`. That function calls each visible type's `prune` and copies only visible own keys. The seven `prune` implementations stay the identity from [S0 rulings row 3](qvr_53.plan.md#rulings-table). `saveItemDraft` (`guestPacketService.ts:105-127`) stays lenient. The admin test-response route runs `validateResponseForSubmit` (`scoring.ts:21-49`, `questionnaireCatalogService.ts:229`) before the response save at `:278`. Guest submit runs the same validator after it has stored the raw draft (`guestPacketService.ts:160-162`) and returns 422 without marking the item submitted (`guest.ts:431-438`). The schema version is the pinned definition's `schemaVersion`. A field on the submit body cannot choose it.

Server parse failure stays a failed validation. `validateResponseForSubmit` on `{ not: 'a schema' }` stays `{ ok: false }` (`scoring.test.ts:33-36`). `isLegacyStubSchema` on the server stays a successful empty schema (`scoring.ts:27-36`, `scoring.test.ts:38-41`). The update-required sentence is a render state, not a submit result.

### Render state

`isLegacyStubSchema` (`questionnaires.ts:554-563`) is unchanged. It still matches INFRA-40 stubs (`{ version, fields }`, no `schemaVersion`, no `questions`), including `stub-patient-intake` (`workflows.ts:52-55`, seed in `1745645100031-GuestWorkflowPlatform.ts:4` and `:163-168`).

`normalizeQuestionnaireSchemaForRender` (`questionnaires.ts:542-551`) stops returning one empty shell for both cases. It returns a discriminated result:

- `legacy-stub` when `isLegacyStubSchema` is true. Checked first, so a stub is never a parse failure.
- `schema` when `parseQuestionnaireSchema` succeeds.
- `update-required` when parse throws. That covers an unknown `schemaVersion`, an unknown item type, and any other blob that fails the schema.

`QuestionnaireRunner` (`QuestionnaireRunner.tsx:29`, `:104-114`) is the only production caller. On `legacy-stub` it keeps the current sentence: "This questionnaire has no questions yet (placeholder or empty definition)." On `update-required` it renders only "This form needs an update — please refresh", with `role="status"`. It does not render the empty-shell sentence, a question list, or the parser message. Care and Apex already fall through to this runner when `getCustomRenderer` misses (`apps/care/src/App.tsx:301`, `apps/apex/src/App.tsx:302`). Slug renderers are not wrapped. They stay on the S0 list of files this seam does not edit.

The public return type changes. Both in-repo callers (the runner and `questionnaires.schema.test.ts:303-314`) move in the same change. There is no compatibility wrapper that still returns the empty shell for a parse failure (R5.6, in-repo).

### Publish flag

Catalog entry in `packages/types/src/platformSettingsCatalog.ts`, beside the existing boolean kind at `:33`:

| Field | Value |
| --- | --- |
| key | `questionnaire.schema-v2` |
| group | `questionnaire` |
| field | `schemaV2` |
| valueKind | `boolean` |
| defaultValue | `false` |
| envVar | `QUESTIONNAIRE_SCHEMA_V2` |

`readQuestionnaireSchemaV2Override` in `apps/api/src/config/env.ts` is force-off only (D18). Exact `false` returns `false`. Exact `true`, empty, `1`, and `yes` return `undefined`. They do not enable publish. `apps/api/.env.example` documents that and leaves the variable unset (R6.1, R6.5).

`PlatformSettingsService.getQuestionnaireSchemaV2()` follows `getAssistantMcp` (`PlatformSettingsService.ts:248-256`) for the uncached read: an exact `false` env wins, then the `platform_setting` row, then the catalog default. Exact `true` is a rejected env value. `readEnvRejection` reports `env`, `warnOnce` runs, and the effective value stays the row or the default. Exact `false` also calls `warnOnce` while that override is active. The 60-second `getEffective` cache is not used, so a saved flip applies on the next publish on every task. The exhaustive `readEnvOverride` switch (`:99-147`), `payloadToFlat` (`:159-184`), and `flatToPayload` (`:186-222`) each gain the key. The strict payload schemas gain a `questionnaire` group (`platformSettings.ts:77-92`, `api/platformSettings.ts:33-35`).

The settings checkbox binds to that effective value. With `QUESTIONNAIRE_SCHEMA_V2=true`, the effective boolean is not `true`, `rejectedSources` lists `env`, and the page shows "Environment value invalid. Using stored value/default" (`platform-settings/index.tsx:337-340`). Saving the form writes that effective boolean, so the invalid env cannot persist `true`. Exact `false` shows "Overridden by environment" and publish stays off even when the row is `true`.

The operator form already renders `valueKind === 'boolean'` as a checkbox (`platform-settings/index.tsx:358-368`). S1 adds the group to `SETTING_GROUP_CARDS`, `toFormValues`, and `defaultValues`. Every full-payload fixture gains `questionnaire: { schemaV2: false }`:

- `packages/types/src/__tests__/platformSettings.schema.test.ts`
- `apps/api/src/services/platformSettings/__tests__/PlatformSettingsService.test.ts`
- `apps/api/src/__tests__/routes/platformSettings.internal.test.ts`
- `apps/api/src/__tests__/controllers/platformSettingsInternalController.test.ts`
- `apps/web/src/__tests__/admin/platform-settings/PlatformSettingsRoute.test.tsx`
- `apps/web/src/routes/admin/platform-settings/index.tsx`
- `tests/integration/bullseye/default-chart.test.ts`

`publishQuestionnaire` (`questionnaireCatalogService.ts:108-123`) is the only flag check (D2, R3.4). When the stored schema's `schemaVersion` is `2` and the setting is off, it throws an error whose message is exactly `Questionnaire schema v2 is disabled.` The controller already maps that message to a 409 problem (`questionnaires.ts:94-114`). The problem body carries that sentence and no schema. Audit `DEFINITION_PUBLISHED` stays on the success path only, with `details` `{ slug, version }` (`questionnaires.ts:100-106`). No schema and no answers.

`createQuestionnaireDraft` (`questionnaireCatalogService.ts:85-106`) and `submitTestResponse` (`:218-234`) do not read the setting. A v2 draft saves, and the admin test runner scores it, while publish still returns 409. Real packet assignment already requires `status: 'published'` (`workflowAssignmentService.ts:140-145`).

The admin Publish button toasts `Publish failed` for every error (`[version].tsx:78`). S1 changes that `onError` so an `ApiError` with a problem `detail` (`api-client` `client.ts:328-333`) toasts that detail, and an error without a detail still toasts `Publish failed`. `publishFailureToastShowsProblemDetail` fails if the handler stays `toast.error('Publish failed')` and ignores the detail. No new api-client method. `packages/api-client` `questionnaires.publish` and the platform-settings client already exist and are what the UI imports.

`createQuestionnaireDraft` sets `ownerOrgId` to null (`questionnaireCatalogService.ts:102`). The org-owned flag cases do not use that function. Each inserts its own `WorkflowDefinition` row through the repository, with its own `generateSlug()` slug and `ownerOrgId` set to a real org id.

`isFeatureEnabledForOrg` is not called. No `FEATURE_KEYS` entry. No Terraform, no task-role change, no new IAM.

### Draft pin

The pin is `WorkflowAssignmentItem.workflow_definition_id` (`WorkflowAssignmentItem.ts:24-25`) plus `definition_version` (`:27-28`). `publishQuestionnaire` updates the definition's `status` and saves that row. It has no assignment-item caller (repo search for `workflowDefinitionId` assignment is empty). Guest load uses the item's definition relation (`guestPacketService.ts:51-56`).

S1 adds no new pin column. The MySQL test is the guard that a later edit inside publish does not start rewriting the item. A patient's open draft is an assignment in `claimed` (set at guest claim, `guest.ts:129-130`) or `in_progress` (set when a draft save moves an issued packet, `guestPacketService.ts:122-123`). Assignment status `draft` is the unissued staff packet (`workflowAssignmentService.ts:130`). The pin test uses `claimed` and `in_progress`.

## Touched code

Callers below are from `rg` on master `7604305b`. S0 moves several of these into type modules. S1 edits the post-S0 seams. Line numbers are the pre-S0 file, so the implementation re-cites after S0 lands.

| Symbol | File | Callers S1 cares about |
| --- | --- | --- |
| `questionnaireSchema` | `packages/types/src/schemas/questionnaires.ts:220` | `createQuestionnaireDraft` (`questionnaireCatalogService.ts:89`), route `createDraft` (`questionnaires.ts:63`), `parseQuestionnaireSchema` (`:528`). Becomes the version union. |
| `showIfRuleSchema` | `questionnaires.ts:36-57` | Question base (`:68`). v1 schema keeps this object. v2 uses a sibling schema with `path` and `not_equals`. |
| `evaluateShowIf` | `questionnaires.ts:403-416`, public export `packages/types/src/index.ts:1566` | `visibleQuestions` (`questionnaires.ts:425`) and `questionnaires.schema.test.ts` (`:179-208`). Touched. The body gains the v2 path read, `not_equals`, and the v2 array comparison. The signature stays `(rule, answers)`. The v1 and v2 rule shapes carry the version, so the existing v1 call sites keep compiling. |
| `validateQuestionnaireAnswers` | `questionnaires.ts:500-525` | `scoring.ts:47`, `QuestionnaireRunner.tsx:56` and `:78`, Mini-Cog and clinic-persona renderers. v1 body stays. v2 branch is new. |
| `normalizeQuestionnaireSchemaForRender` | `questionnaires.ts:542-551` | `QuestionnaireRunner.tsx:29`, schema test `:303`. Return type becomes the three-way result. |
| `isLegacyStubSchema` | `questionnaires.ts:554-563` | `scoring.ts:27` and `:155`, the render function. Unchanged. |
| `resolveTermValue` | `scoring.ts:56-82` | `computeDeclarativeScore` `:106` and `:115`. Lookup key follows the term. Math stays. |
| `publishQuestionnaire` | `questionnaireCatalogService.ts:108-123` | Route `publish` (`questionnaires.ts:99`). Gains the flag check. |
| `getAssistantMcp` | `PlatformSettingsService.ts:248-256` | Pattern for the uncached read in `getQuestionnaireSchemaV2`. The schema-v2 reader does not copy its "any exact boolean wins" rule (D18). The shared switch and payload maps gain the new key so they stay exhaustive. |
| `QuestionnaireRunner` | `QuestionnaireRunner.tsx:13` | Admin detail (`[version].tsx:54`), Care `App.tsx:301`, Apex `App.tsx:302`. |
| Platform settings form | `platform-settings/index.tsx:117-143` and `:282` | Renders the new checkbox from the catalog. |

Not edited, and their callers stay as they are:

- Slug renderer map (`renderers.tsx`). S0 already lists its callers.
- `saveItemDraft` (`guestPacketService.ts:105-127`). Draft saves stay lenient.
- `getResponse` PHI gate (`questionnaires.ts:234-237`). S0 owns that test.
- `postTestResponse` as a PHI gate. It remains arrangement-or-validation only. S1 uses it to prove v2 answer rejection, not PHI access.
- Guest cookie, `/guest` mount, and `X-Org-Context`.

## Decision ledger

| # | Decision | Why |
| --- | --- | --- |
| D1 | Global platform setting, default off. Still open for Mark. Does not block. | LeBron ruling 1. Brief 5a and Bob's second OK. Per-org grants have no org on a platform definition. |
| D2 | The flag gates publish only. Draft create and the admin test runner do not read it. | LeBron ruling 2. Patient assignment already requires `published` (`workflowAssignmentService.ts:140-145`). |
| D3 | On v2, multi-select `equals` is `answer.includes(value)` and `not_equals` is `!answer.includes(value)`. Single-select keeps `===` / `!==`. v1 `equals` stays `===`, including for an array. | LeBron ruling 3 is the comparison. Blackhat L4, Ford's call: apply it to v2 only, so published v1 visibility stays as it is. No production scan of published forms. |
| D4 | Flat path keys. No nested answer objects. | Unknown-key rejection is a key check. Existing v1 rows stay valid without a rewrite. |
| D5 | Seven types return `[id]`. Grammar still accepts two- and three-segment paths. | No new item types (S2+). A render fixture cannot legally contain `qid.sub` until a type emits it. |
| D6 | Brand `AnswerPath` now. | [Bob (a)](qvr_53_bob_rulings.md): brand it in the slice with a second consumer. |
| D7 | v1 showIf and score terms stay `questionId`. v2 uses `path`. | A shared rename would reject the five fixtures. |
| D8 | Legacy stub stays an empty shell. Parse failure becomes update-required. | Bob's first send-back, closed in the brief as requirement 5. |
| D9 | Server stub handling and server parse failure stay as they are. | `scoring.test.ts` already separates them. Update-required is the renderer. |
| D10 | `pruneV2Answers` is the v2 caller of registry `prune`. v1 validate does not call it. | Keeps the S0 "do not call `prune`" scan true, and gives hidden-path omission a function the test can name. |
| D11 | Publish reads the setting inside the service. | A controller boolean would be a bypass (R3.1, R3.4). |
| D12 | Reader skips the 60s cache, same as `getAssistantMcp`. | The publish switch should apply on the next request. |
| D13 | No new api-client method, no feature key, no Terraform. | The routes and the settings client already exist. The flag is a non-secret tunable (`docs/secrets-and-encryption.md` storage boundary). |
| D14 | Care and Apex ship in the same frontend wave as web. | They render through `QuestionnaireRunner`. |
| D15 | v2 subscales use `termPaths`. Scoring matches `term.path`. v1 keeps `termQuestionIds`. | `scoring.ts:114` matches `term.questionId`. A v2 term has no `questionId`, so a subscale would total 0. |
| D16 | v2 `free_text` with no `maxLength` is capped at 4000 characters. v1 is unchanged. | Blackhat M2. The body limit is the only cap today. |
| D17 | v2 multi-select rejects duplicate codes with `Duplicate option` and caps length at `options.length`. v1 is unchanged. | Blackhat M2. `z.array(z.enum)` accepts repeats, and `scoring.ts:64-66` sums each element. The v1 bug is QVR-94, not this slice. |
| D18 | `QUESTIONNAIRE_SCHEMA_V2` can only force publish off. Exact `false` forces off and logs a warning. Exact `true` is an invalid env value and does not enable. | Blackhat L1. An enabling env override is a second, unaudited on-switch and can be saved back into the row. |
| D19 | v2 key checks use a `Set` and `Object.hasOwn`. v2 parsing rejects question ids and paths named `constructor`, `prototype`, or `__proto__`. v1 question-id parsing is unchanged. | Blackhat L2, plus the non-blocking nit. `constructor` and `prototype` pass today's id regex (`questionnaires.ts:16-20`). Reserving them on the shared field would reject a v1 document that parses today. |
| D20 | An unknown v2 key produces one error, `{ questionId: '_unknown', message: 'Unknown answer key', count }`. No v2 message interpolates an answer. | Blackhat L5. |
| D21 | A v2 score-term path that is not addressable fails parse. | Bob 2. v1 already rejects an unknown `questionId` (`questionnaires.ts:316-338`). A bad path must not score 0. |

## Invariants

- A version 1 fixture parses, validates, and scores to the same values the current tests expect. `schemaVersion` on those fixtures stays `1`.
- No migration, publish, or submit rewrites an existing `workflow_response.answers` document in order to change its shape.
- `stub-patient-intake` and `stub-consulting` still take the legacy-stub branch.
- An unknown `schemaVersion`, an unknown item type, or any other parse failure renders the update-required sentence and does not render the empty-shell sentence.
- The renderer does not display the Zod message.
- While the setting is off, `POST /api/questionnaires/:slug/publish` on a v2 definition returns 409 with detail `Questionnaire schema v2 is disabled.` and leaves `status` as `draft`. A v1 definition still publishes.
- The 409 body has no question prompts and no answers.
- Publishing a newer definition version does not change `workflow_assignment_item.workflow_definition_id` or `definition_version` on an assignment whose `status` is `claimed` or `in_progress`.
- A v2 submitted answer map contains only addressable paths, and omits paths hidden by showIf. An unknown key fails validation.
- A v1 extra key is still dropped, not rejected.
- On v2, a multi-select `equals` is true when the option code is in the array, and `not_equals` is true when it is absent. A single-select comparison stays scalar. A v1 `equals` against an array stays `===`.
- Successful publish audit `details` stay `{ slug, version }`.
- `QUESTIONNAIRE_SCHEMA_V2` unset leaves the catalog default in force. Exact `false` forces publish off. Exact `true` does not turn it on. Deployed tasks leave it unset.
- Turning the setting off does not unpublish a v2 definition that is already published. Deprecate is how an operator stops new assignments. Pins already issued stay on the version they opened.

## Attack surface

Definitions are not PHI. Responses may be. S1 does not add a response read. The publish rejection and the update-required view must not echo a schema or an answer.

| Surface | What goes wrong | Guard |
| --- | --- | --- |
| Old web, Care, or Apex receives a v2 schema | Today's runner turns a parse failure into an empty form (`QuestionnaireRunner.tsx:104-114`) | Flag default `false` blocks publish. Frontends that contain the new runner ship before an operator turns the setting on. |
| Parser error shown to the respondent | Zod messages can quote prompts | Update-required renders one fixed sentence. |
| Platform vs org-owned bypass | `owner_org_id` null has no org flag to check | One global check. The API test publishes both owners. |
| Env `true`, `1`, or `yes` turns the flag on | A loose boolean parse would enable v2 publish from the task environment, before the renderer is deployed, and a later settings save could persist that `true` | D18. Only exact `false` is an override, and it forces publish off. Exact `true` is a rejected env value: `warnOnce`, `rejectedSources` includes `env`, the effective value stays the row or the default, and saving the form cannot persist `true` because of that env value. |
| Publish "helpfully" retargets open drafts | A new version would move answers onto a schema they were not written for | MySQL test on `workflow_definition_id` for assignments in `claimed` and `in_progress`. |
| Unknown answer keys stored on submit | Extra keys would bypass showIf and scoring | On the test-response route, `validateResponseForSubmit` (`questionnaireCatalogService.ts:229`) runs before the response save at `:278`. On guest submit, the raw draft can remain `in_progress` (`guestPacketService.ts:160-162`) and the item is not marked submitted. |
| Hidden keys survive submit | A hidden answer would be stored and scored | `pruneV2Answers` omits them. v1 already omits via `pruneToVisibleAnswers`. |
| Stub classified as update-required | `stub-patient-intake` would show a false "refresh" state | `isLegacyStubSchema` is checked first. Component test uses the seed shape. |
| Slug renderer skips the seam | Mini-Cog and clinic persona do not call `normalizeQuestionnaireSchemaForRender` | Out of scope. Those slugs stay version 1. A v2 body on those slugs is not a supported render path in S1. |
| Audit or problem JSON carries the schema | Prompt text would leave the PHI boundary in a log | 409 detail is the fixed sentence. Success audit details stay slug and version. The unknown-key 422 entry is `Unknown answer key` plus a count (D20). |
| `constructor` or another prototype name is an answer key | The id grammar allows `constructor` and `prototype`. A prototype property could be read as an answer | D19. v2 parsing rejects those question ids and `__proto__`. v1 parsing does not gain that rejection. v2 checks own keys with a `Set` and `Object.hasOwn`. |
| Submit body picks `schemaVersion` | A client could ask to be validated as the other version | Validation uses the pinned definition. `v2FormRejectsV1OnlyKeyAndV1FormDropsV2Key` sends `schemaVersion` on the body. |

Guest save of an in-progress draft can still hold an unknown key until submit, because `saveItemDraft` is lenient today. Guest submit stores that raw body before validation (`guestPacketService.ts:160-162`) and, on failure, leaves the response `in_progress` and the item unsubmitted. A successful submit stores `validation.answers`. The test-response route validates before the save at `questionnaireCatalogService.ts:278`, so a rejection there creates no response row.

## Deploy order

Web, Care, and Apex bundles that contain the new `QuestionnaireRunner` ship before the API is allowed to publish v2 definitions.

The code can ship in one release. The setting's catalog default is `false`, and `QUESTIONNAIRE_SCHEMA_V2` stays unset, so publish keeps rejecting v2 after the API deploy. An operator turns `questionnaire.schema-v2` on in Platform settings only after those three frontends are serving the new runner. The field help text says that. There is no Terraform change and no task-env change in this work.

`getQuestionnaireSchemaV2` does not use the 60-second cache. Other platform settings still do. The page-level "about 60 seconds" sentence stays true for those other keys.

## Tests in, tests out

Each row has an id and the entry point the test calls. Answers and prompts in new tests are written in the test. They are not loaded from a file, a capture, or a patient payload (R10.7). Licensed fixture files are not given new sentences.

Card lines map to those ids:

| Card line | Ids |
| --- | --- |
| AC. A v2 definition with a dot-path showIf validates and renders | A1 |
| AC. A v1 fixture renders and scores identically | A2, A3 |
| AC. An unknown schemaVersion or item type shows update required, not an empty form | A5, A6 |
| AC. Publishing a new version while a draft is open leaves the draft on its original version | A9 |
| AC. With the flag off, the API rejects publishing a v2 definition | A10 |
| Done-when. A legacy stub such as `stub-patient-intake` still renders through the stub branch | A7 |
| Done-when. A schema that fails to parse renders update required, not an empty shell | A8 |
| Done-when. Flag off rejects platform and org-owned v2 publish; flag on succeeds | A10 |
| Done-when. Publishing a new version does not rewrite `WorkflowAssignmentItem.workflow_definition_id` on an open draft | A9 |

| Id | Entry | Named test | Removing the guard |
| --- | --- | --- | --- |
| A1 | `QuestionnaireRunner` | `v2PathShowIfValidatesAndRenders` in `packages/core-ui/src/components/questionnaire/__tests__/QuestionnaireRunner.schema.test.tsx` | A v2 schema with `showIf: { operator: 'not_equals', path: '<earlier question id>', value: 'no' }` parses, renders the second prompt when the first answer is `yes`, and hides it when the answer is `no`. Deleting the `not_equals` arm, or reading `questionId` on a v2 rule, fails the test. The path is one segment (D5). |
| A2 | `QuestionnaireRunner` | `v1AllTypesFixtureRendersUnchanged` in `packages/core-ui/src/components/questionnaire/__tests__/QuestionnaireRunner.schema.test.tsx` | Mounts the runner on `TEST_ALL_TYPES_QUESTIONNAIRE` with `preferred_contact: 'email'`. `htmlFor` `q-preferred_contact` is a radio group. `q-phone_number` is absent. S0 row 8 stays the per-type control golden ([Rulings table](qvr_53.plan.md#rulings-table), [Proof that behavior does not change](qvr_53.plan.md#proof-that-behavior-does-not-change)). |
| A3 | `computeScores` | `v1FixturesStillParseAndScore` in `apps/api/src/services/questionnaires/__tests__/scoring.test.ts` | Parses the five fixtures, asserts `schemaVersion === 1`, and expects the existing `engagement_score`, THI, DHI, and Mini-Cog values. A union that rejects version 1 fails it. |
| A4 | `resolveTermValue` | `v2ScoreTermIsLookedUpByPath` in `apps/api/src/services/questionnaires/__tests__/scoring.test.ts` | v2 term `{ path: 'q1', weight: 1 }` and no `questionId`. Answers `{ q1: 4 }` score 4. Reading `term.questionId` (`scoring.ts:61`) scores 0 and fails it. |
| A5 | `QuestionnaireRunner` | `unknownSchemaVersionRendersUpdateRequired` in `packages/core-ui/src/components/questionnaire/__tests__/QuestionnaireRunner.schema.test.tsx` | `{ schemaVersion: 99 }` shows `This form needs an update — please refresh` and does not show the empty-shell sentence. |
| A6 | `QuestionnaireRunner` | `unknownItemTypeRendersUpdateRequired` in `packages/core-ui/src/components/questionnaire/__tests__/QuestionnaireRunner.schema.test.tsx` | A question whose `type` is `matrix` shows the update-required sentence and not the empty shell. |
| A7 | `QuestionnaireRunner` | `legacyStubStillRendersEmptyShell` in `packages/core-ui/src/components/questionnaire/__tests__/QuestionnaireRunner.schema.test.tsx` | `{ version: 1, fields: [] }`, the `stub-patient-intake` seed shape, shows the empty-shell sentence and not the update-required sentence. |
| A8 | `QuestionnaireRunner` | `parseFailureRendersUpdateRequired` in `packages/core-ui/src/components/questionnaire/__tests__/QuestionnaireRunner.schema.test.tsx` | `{ not: 'a schema' }` shows the update-required sentence and not the empty shell. |
| A9 | `POST /api/questionnaires/:slug/publish` | `publishDoesNotRewriteOpenDraftDefinitionId` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | Assignments in `claimed` (`guest.ts:129-130`) and `in_progress` (`guestPacketService.ts:122-123`). Each item stays on its definition id and version, and each `in_progress` answers object stays. Assignment status `draft` does not meet this row. |
| A10 | `POST /api/questionnaires/:slug/publish` | `schemaV2PublishRejectedWhenFlagOff` and `schemaV2PublishSucceedsWhenFlagOn` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | Env unset and no row: both owners get 409 `Questionnaire schema v2 is disabled.` and the definition stays `draft`. After the setting row is `true`, both publish. The org-owned row is a repository insert with its own `generateSlug()` slug and `ownerOrgId` set. `createQuestionnaireDraft` is not used for it, because that function sets `ownerOrgId` null (`questionnaireCatalogService.ts:102`). |
| A11 | `POST /api/questionnaires/:slug/publish` | `schemaV1PublishSucceedsWhenFlagOff` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | A v1 definition publishes while the flag is off. Rejecting every publish fails it. |
| A12 | `PLATFORM_SETTING_BY_KEY` | `questionnaireSchemaV2CatalogDefaultIsFalse` in `packages/types/src/__tests__/platformSettings.schema.test.ts` | The catalog default is `false`. `defaultValue: true` fails it. |
| A13 | `readQuestionnaireSchemaV2Override` | `schemaV2EnvOverrideIsForceOffOnly` in `apps/api/src/config/__tests__/questionnaireSchemaV2Env.test.ts` | Exact `false` returns `false`. Exact `true`, `''`, `1`, and `yes` return `undefined`. |
| A14 | `POST /api/questionnaires/:slug/publish` and `PUT /api/internal/platform-settings` | `schemaV2EnvTrueDoesNotEnablePublish` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | Env `true`: v2 publish stays 409, GET effective `schemaV2` is not `true`, `rejectedSources` includes `env`, and a PUT of that GET payload does not store `true`. |
| A15 | `getQuestionnaireSchemaV2` | `schemaV2EnvFalseBeatsRowTrue` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | The row is `true` and the env is `false`. Publish stays 409. `warnOnce` runs while the force-off is active. |
| A16 | `POST /api/questionnaires/:slug/:version/test-response` | `v2SubmitRejectsUnknownPath` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | An extra key returns 422. Validation runs before the save at `questionnaireCatalogService.ts:278`, so no response row is created. Pruning the key instead of rejecting it fails the test. |
| A17 | `POST /api/questionnaires/:slug/:version/test-response` | `v2SubmitDropsHiddenPath` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | A hidden path is absent from the stored answers. A visible path remains. |
| A18 | `POST /api/questionnaires/:slug/:version/test-response` | `v2SubmitRejectsWrongAnswerType` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | A numeric question submitted as `'nope'` returns 422 and creates no response row. The body does not contain `nope`. |
| A19 | `POST /api/questionnaires/:slug/:version/test-response` | `v2SubmitRejectsUnknownOptionCode` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | A `single_select` of `yes` / `no` submitted as `maybe` returns 422 and creates no response row. The body does not contain `maybe`. |
| A20 | `validateQuestionnaireAnswers` | `v1ExtraKeyIsPrunedNotRejected` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | A v1 extra key is dropped. Rejecting it fails the test. |
| A21 | `questionnaireSchema` | `v2ShowIfRejectsSameQuestionAndLaterQuestion` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | Orders 0 and 1. Parse fails for a same-question path and for a later path. Parse succeeds for an earlier path. |
| A22 | `POST /api/questionnaires` and `POST /api/questionnaires/:slug/:version/test-response` | `schemaV2DraftAndTestRunnerStayOpenWhenFlagOff` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | A v2 draft returns 201. A valid test-response on it succeeds. Neither is 409 `Questionnaire schema v2 is disabled.` Publish of that draft still 409s. |
| A23 | `evaluateShowIf` | `equalsSingleSelectKeepsScalarComparison` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | v2 single-select: `'phone'` equals `'phone'` is visible; `'email'` is hidden; `'phone'` equals `'phon'` is hidden. |
| A24 | `evaluateShowIf` | `equalsMultiSelectMeansOptionIsSelected` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | v2 rule. `['hearing', 'balance']` equals `'hearing'` is visible. `['balance']` is hidden. v1 `===` would hide both. |
| A25 | `evaluateShowIf` | `notEqualsSingleSelectKeepsScalarComparison` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | v2 single-select: `'email'` not-equal `'phone'` is visible; `'phone'` not-equal `'phone'` is hidden; `'phone'` not-equal `'phon'` is visible. |
| A26 | `evaluateShowIf` | `notEqualsMultiSelectMeansOptionIsNotSelected` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | v2 rule. `['balance']` not-equal `'hearing'` is visible. `['hearing', 'balance']` is hidden. A bare `!==` shows both. |
| A27 | `evaluateShowIf` | `v1EqualsOnMultiSelectStaysStrictEquality` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | v1 rule. `['hearing']` equals `'hearing'` is hidden, because `===` is false. Applying `includes` to v1 fails it. |
| A28 | `parseAnswerPath` | `answerPathAcceptsThreeShapes` in `packages/types/src/__tests__/answerPath.test.ts` | `qid`, `qid.sub`, and `qid.row.col` parse. A fourth segment, `qid.`, `.qid`, and `Qid` do not. |
| A29 | `addressablePaths` | `addressablePathsIsTheQuestionId` in `packages/types/src/__tests__/answerPath.test.ts` | One case per type. The only path is the question id. `[]` or a subpath fails it. This replaces the S0 scan in [Rulings table](qvr_53.plan.md#rulings-table) row 2. |
| A30 | `isPriorAddressablePath` | `priorPathAllowsEarlierItemAndEarlierSibling` in `packages/types/src/__tests__/answerPath.test.ts` | A lower `order` is prior. The same order on another question is not. In one path list, an earlier index is prior and a later index is not. |
| A31 | `validateResponseForSubmit` | `accepts legacy stub schema without validation` and `rejects invalid schema blob` in `apps/api/src/services/questionnaires/__tests__/scoring.test.ts` | The stub still validates. `{ not: 'a schema' }` still fails. |
| A32 | `questionnaireSchema` | `v2ScoreTermRejectsUnknownPath` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | A v2 term whose `path` is not addressable fails parse, the same way v1 rejects an unknown `questionId` (`questionnaires.ts:316-338`). A term that scores 0 for that typo fails the test. |
| A33 | `computeDeclarativeScore` | `v2SubscaleTotalsByPath` in `apps/api/src/services/questionnaires/__tests__/scoring.test.ts` | v2 subscale `termPaths: ['q1']`, answers `q1: 2` and `q2: 3`, weights 1. The subscale is 2 and the total is 5. Matching `termQuestionIds` (`scoring.ts:114`) makes the subscale 0. |
| A34 | `AdminQuestionnaireDetailRoute` | `publishFailureToastShowsProblemDetail` in `apps/web/src/routes/admin/questionnaires/__tests__/publishToast.test.tsx` | Publish `onError` toasts `Questionnaire schema v2 is disabled.` when that is the problem detail. An error with no detail still toasts `Publish failed`. Leaving `[version].tsx:78` as `toast.error('Publish failed')` for every error fails the detail case. |
| A35 | `POST /guest/items/:itemId/submit` | `v2GuestSubmitRejectsUnknownPathAndBadValue` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | A claimed grant on a v2-pinned item. The body has an extra key, numeric `'nope'`, and option `maybe`. The response is 422. The response row stays `in_progress`, the item is not `submitted`, and `scores` is null. The body does not contain the extra key, `nope`, or `maybe`. The raw draft may still hold those answers (`guestPacketService.ts:160-162`). |
| A36 | `POST /guest/items/:itemId/submit` | `v2GuestSubmitValidatesPinnedVersion` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | After the claim, a newer v2 definition adds a required question. Submit without that question still succeeds with the route's existing 200 (`guest.ts:497`), because validation uses the pinned item definition (`guestPacketService.ts:56`). A 422 means the newest version was validated instead. |
| A37 | `POST /api/questionnaires/:slug/:version/test-response` | `v2SubmitRejectsDuplicateMultiSelectCode` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | `['often', 'often', 'often']` returns 422 with message `Duplicate option` and creates no response row. The body does not contain `often`. v1 still accepts the duplicate. That bug is QVR-94 (D17). |
| A38 | `POST /api/questionnaires/:slug/:version/test-response` | `v2SubmitRejectsOversizeFreeTextWithoutMaxLength` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | A v2 `free_text` question with no `maxLength` rejects 4001 characters and accepts 4000. The 422 body does not contain the submitted text. |
| A39 | `POST /api/questionnaires/:slug/:version/test-response` | `v2SubmitRejectsPrototypeKeys` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | The body sends own keys `constructor`, `__proto__`, and `toString`. Each returns 422, and the body echoes none of them. A prototype property is not read as an answer. `Object.keys` without `Object.hasOwn`, or a check that only rejects `constructor`, fails it. |
| A40 | `parseAnswerPath` and `questionnaireSchema` | `answerPathRejectsReservedNames` in `packages/types/src/__tests__/answerPath.test.ts` | `constructor`, `prototype`, and `__proto__` do not parse as paths. A v2 question id with one of those names fails parse. A v1 question id `constructor` still parses. Rejecting that v1 id fails the test. |
| A41 | `POST /api/questionnaires/:slug/:version/test-response` | `v2SubmitRejectsMissingRequired` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | A visible required path that is absent returns 422. A hidden required path that is absent is accepted. |
| A42 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `v2FormRejectsV1OnlyKeyAndV1FormDropsV2Key` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | Both routes, not `validateResponseForSubmit` directly. On each route, a v2 definition rejects an unknown extra key (422, one `_unknown` entry), and a v1 definition drops a dotted key and still succeeds. Each request also sends `schemaVersion` on the body: `2` against a pinned v1 definition, and `1` against a pinned v2 definition. The result matches the pinned definition. A handler that reads the body's `schemaVersion` fails the test. |
| A43 | `POST /api/questionnaires/:slug/:version/test-response` | `v2UnknownKeyErrorDoesNotEcho` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | Two unknown keys produce one error `{ questionId: '_unknown', message: 'Unknown answer key', count: 2 }`. The 422 body contains neither key and neither value. |

The integration file lives under `tests/integration/questionnaires/` so `apps/api/vitest.integration.config.ts:49-51` runs it (`tests/integration/**/*.test.ts` on both include branches). It uses `describeDb` from `tests/integration/setup.ts` and mounts `createQuestionnairesRouter` and `createGuestRouter`. It does not depend on the S0 change that adds `questionnaireCore.api.integration.test.ts` to that config. Slugs use `generateSlug()` because `workflow_definition.slug` is `varchar(24)` (`WorkflowDefinition.ts:23-24`). Org-owned definitions in A10 are repository inserts, not `createQuestionnaireDraft`.

`packages/types/vitest.config.ts` coverage `include` is currently `src/marketingListName.ts` and `src/audiogram/audgDataV1.ts`, with a 90 per-file bar. Add `src/schemas/questionnaires/answerPath.ts`. Do not remove either existing entry and do not lower a threshold. Do not add `questionnaires.ts`. If S0 has already added the type-module files, leave them on the list.

## Craft

1. **R1.2.** `AnswerPath`, both schema versions, `addressablePaths`, and the render result live in `@quiver/types`. The runner only displays the result.
2. **R1.1.** `answerPath.ts` imports Zod only if a schema needs it. It does not import `apps/` or `packages/core-ui`.
3. **R1.3.** The runner already imports `@quiver/types` (S0 craft item 3). S1 does not open a new package and does not copy the schema into core-ui.
4. **R3.4 and R3.5.** The publish rule is in `publishQuestionnaire`. Path rules sit in `answerPath.ts`. Version-specific showIf sits on each version's schema. The runner does not reimplement visibility.
5. **R3.6.** `not_equals` is a switch arm. `readEnvOverride` gains a case so the `never` default still typechecks.
6. **R5.2 and R5.3.** New public names are exported by name from `packages/types/src/index.ts`. `parseAnswerPath` is the only way to build an `AnswerPath`.
7. **R5.6.** The render helper's new return type replaces the old one in the same change. Callers are the runner and one test.
8. **R6.1 and R6.5.** The env read is in `config/env.ts`. `.env.example` says exact `false` forces publish off, exact `true` does not enable it, and leaves the variable unset.
9. **R10.1 and R10.2.** The table names the edit that turns each test red. Assertions are status codes, problem detail, visible text, score values, and column values.
10. **R10.5.** Flag off and flag on, env `true` does not enable, env `false` beats a true row, v1 publish while off, draft and test-runner still open while off, guest 422 leaves the draft unsubmitted, unknown key rejected without echoing it, wrong type, unknown option, duplicate code, oversize text, missing required, prototype key, pinned-version submit, same-question and later-question showIf, stub versus parse failure, and v2 versus v1 `equals` / `not_equals`.
11. **R10.6.** Grammar, showIf, and prune tests do not mount Express. The publish and submit tests are the ones that require the route and MySQL.
12. **R10.7.** New fixtures are inline. The golden scan from S0 rulings row 8.1 stays in force for the scoring test file.

## Docs

Update these, then run `pnpm updocs` so `apps/api/content/operator-docs/` matches. All three are on the operator-docs manifest. Do not link this plan, `AGENTS.md`, or `.cursor/` from them.

- `docs/questionnaire-platform.md`. Version union. v2 paths and `not_equals`. v2 multi-select `equals` / `not_equals` is option membership; v1 `equals` stays scalar. v2 subscales use `termPaths`. Legacy stubs stay on the empty shell. Parse failure renders the update-required sentence. The setting gates publish. Draft save and the admin test runner stay available while it is off. Assignment items stay pinned when a newer version is published. Unknown v2 keys return one fixed error and a count. Replace the sentence that says the questionnaire core is not feature-flagged: v1 stays core infrastructure; v2 publish is the platform setting.
- `docs/identity-and-auth-architecture.md` §10.1 and §10.5. Add `QUESTIONNAIRE_SCHEMA_V2`. Exact `false` forces the catalog key off and logs a warning. Exact `true` is an invalid environment value, is not an on-switch, and is listed in `rejectedSources`. Unset leaves the default `false`. The reader does not use the 60-second cache.
- `docs/identity-and-auth-operations.md` platform-settings section. The control exists, it ships off, and it stays off until web, Care, and Apex are serving the schema v2 renderer. Turning it off does not unpublish a v2 definition already published; deprecate stops new assignments. `QUESTIONNAIRE_SCHEMA_V2=true` does not turn the control on.

## Completeness bar (for the implementation PR)

1. **Types.** `AnswerPath` and `schemaVersion: 1 | 2` live in `@quiver/types`. No numeric id becomes a client handle. The flag is not a feature key.
2. **Route + guard.** Catalog routes stay `requireOperator()` (`questionnaires.ts:417`). Platform-settings routes stay `requireOperator()`. The flag is a setting read inside the service, not a new guard.
3. **api-client.** No new method. `questionnaires.publish` and the platform-settings client are the methods the UI already imports.
4. **UI.** The settings checkbox is the existing boolean field. The publish error toast shows the problem detail. The runner has the stub state and the update-required state. Loading and empty on the settings page stay as they are.
5. **Docs.** The three pages above, then `pnpm updocs`.
6. **PHI audit.** No new PHI read or write. Publish success audit details stay `{ slug, version }`. The 409 detail is the fixed sentence.
7. **Denial test.** `schemaV2PublishRejectedWhenFlagOff` fails if the publish check is removed. `unknownSchemaVersionRendersUpdateRequired` fails if parse failure falls through to the empty shell.

## Out of scope

New item types (S2+). Prefill (QVR-50) and Care Report mapping, beyond calling `addressablePaths` later. Editing slug renderers. Merging `isEmpty` with `answered` (S0 follow-up). Publishing THI, DHI, or Mini-Cog. Rewriting stored answers. A per-org flag. Terraform, IAM, and task environment values. The v1 multi-select duplicate-code bug is QVR-94 (D17). This slice does not change v1 answer schemas.
