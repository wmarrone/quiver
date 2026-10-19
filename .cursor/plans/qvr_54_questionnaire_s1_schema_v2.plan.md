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
3. **Multi-select `equals` / `not_equals`.** Today's `answer === value` (`questionnaires.ts:406-407`) is a bug when the answer is an array. On a multi-select answer, `equals` means the option is selected (`answer.includes(value)`), and `not_equals` means it is not (`!answer.includes(value)`). On a single-select, both keep the scalar comparison (`===` / `!==`). Recorded as D3.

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

`evaluateShowIf` (`questionnaires.ts:403-416`) is the comparison for both versions. v1 reads `answers[rule.questionId]`. v2 reads `answers[rule.path]`. The `rule.operator` switch stays exhaustive (R3.6) and stays outside the S0 type-switch lint. `in` keeps today's array overlap (`:409-412`).

`equals` and `not_equals` follow D3:

- The answer is an array (a `multi_select` value): `equals` is `answer.includes(value)`, `not_equals` is `!answer.includes(value)`.
- Any other answer, including a `single_select` code: `equals` is `answer === value`, `not_equals` is `answer !== value`.

`not_equals` is a v2 operator. The array fix for `equals` is in this shared function, so a v1 rule with `equals` against a multi-select answer uses membership too. The five fixtures do not depend on the old array `===`: the only fixture `equals` targets `preferred_contact`, a `single_select` (`testAllTypesQuestionnaire.ts:135`). The multi-select showIf in that fixture uses `in`. Golden scores stay put.

`resolveTermValue` (`scoring.ts:56-82`) keeps its math. The lookup key is the term's `questionId` on v1 and the term's `path` on v2. A v2 term has `path` and no `questionId`, so `answers[term.questionId]` does not see the stored value even when that path string equals the question id. The all-types v1 score does not move. See [Proof that behavior does not change](qvr_53.plan.md#proof-that-behavior-does-not-change). `v2ScoreTermIsLookedUpByPath` is the guard.

`validateQuestionnaireAnswers` (`questionnaires.ts:500-525`) branches on `schemaVersion`.

- Version 1 keeps the current body, including `pruneToVisibleAnswers` (`:388-400`). An extra key is still dropped, not rejected. The S0 source scan that forbids a direct `prune(` call inside `validateQuestionnaireAnswers` and `pruneToVisibleAnswers` stays true: the v2 function has a different name.
- Version 2 rejects any answer key that is not in the union of `addressablePaths`. It rejects a value of the wrong type and a select code that is not in `optionCodes`. Hidden paths are omitted by `pruneV2Answers`. That function calls each visible type's `prune` and copies only visible paths. The seven `prune` implementations stay the identity from [S0 rulings row 3](qvr_53.plan.md#rulings-table). `saveItemDraft` (`guestPacketService.ts:105-127`) stays lenient. Submit and the admin test-response route already run `validateResponseForSubmit` (`scoring.ts:21-49`, `questionnaireCatalogService.ts:229`).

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

`readQuestionnaireSchemaV2Override` in `apps/api/src/config/env.ts` copies `readPlatformAssistantMcpOverride` (`env.ts:58-64`): only exact `true` or `false` is an override. Empty, `1`, and `yes` are not. `apps/api/.env.example` documents the variable and leaves it unset (R6.1, R6.5).

`PlatformSettingsService.getQuestionnaireSchemaV2()` copies `getAssistantMcp` (`PlatformSettingsService.ts:244-256`). Environment wins, then the `platform_setting` row, then the catalog default. The 60-second `getEffective` cache is not used, so a saved flip applies on the next publish on every task. The exhaustive `readEnvOverride` switch (`:99-147`), `payloadToFlat` (`:159-184`), and `flatToPayload` (`:186-222`) each gain the key. The strict payload schemas gain a `questionnaire` group (`platformSettings.ts:77-92`, `api/platformSettings.ts:33-35`).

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

The admin Publish button already toasts on error (`[version].tsx:76-78`). `onError` toasts `ApiError.detail` when the client parsed a problem (`api-client` `client.ts:328-333`), and otherwise `Publish failed`. No new api-client method. `packages/api-client` `questionnaires.publish` and the platform-settings client already exist and are what the UI imports.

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
| `evaluateShowIf` | `questionnaires.ts:403-416` | `visibleQuestions` (`:425`). Gains the v2 path read and `not_equals`. |
| `validateQuestionnaireAnswers` | `questionnaires.ts:500-525` | `scoring.ts:47`, `QuestionnaireRunner.tsx:56` and `:78`, Mini-Cog and clinic-persona renderers. v1 body stays. v2 branch is new. |
| `normalizeQuestionnaireSchemaForRender` | `questionnaires.ts:542-551` | `QuestionnaireRunner.tsx:29`, schema test `:303`. Return type becomes the three-way result. |
| `isLegacyStubSchema` | `questionnaires.ts:554-563` | `scoring.ts:27` and `:155`, the render function. Unchanged. |
| `resolveTermValue` | `scoring.ts:56-82` | `computeDeclarativeScore` `:106` and `:115`. Lookup key follows the term. Math stays. |
| `publishQuestionnaire` | `questionnaireCatalogService.ts:108-123` | Route `publish` (`questionnaires.ts:99`). Gains the flag check. |
| `getAssistantMcp` | `PlatformSettingsService.ts:248-256` | Pattern for `getQuestionnaireSchemaV2`. Not edited except the shared switch and payload maps, which must mention the new key to stay exhaustive. |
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
| D3 | Multi-select `equals` is `answer.includes(value)`. Multi-select `not_equals` is the opposite. Single-select keeps `===` and `!==`. | LeBron ruling 3. `answer === value` is a bug when the answer is an array (`questionnaires.ts:406-407`). |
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
- A multi-select `equals` is true when the option code is in the array. A multi-select `not_equals` is true when it is absent. A single-select `equals` / `not_equals` stays a scalar comparison.
- Successful publish audit `details` stay `{ slug, version }`.
- `QUESTIONNAIRE_SCHEMA_V2` unset leaves the catalog default in force. Deployed tasks leave it unset.

## Attack surface

Definitions are not PHI. Responses may be. S1 does not add a response read. The publish rejection and the update-required view must not echo a schema or an answer.

| Surface | What goes wrong | Guard |
| --- | --- | --- |
| Old web, Care, or Apex receives a v2 schema | Today's runner turns a parse failure into an empty form (`QuestionnaireRunner.tsx:104-114`) | Flag default `false` blocks publish. Frontends that contain the new runner ship before an operator turns the setting on. |
| Parser error shown to the respondent | Zod messages can quote prompts | Update-required renders one fixed sentence. |
| Platform vs org-owned bypass | `owner_org_id` null has no org flag to check | One global check. The API test publishes both owners. |
| Env `1` or `yes` turns the flag on | A loose boolean parse | Exact `true` / `false` only. |
| `QUESTIONNAIRE_SCHEMA_V2=true` | A second way to turn v2 publish on, beside the Platform settings row. Catalog resolution is env, then the database row, then the default (identity §10.5), copied from `readPlatformAssistantMcpOverride` (`env.ts:58-64`). Exact `true` enables publish on every task that has the variable, including before web, Care, and Apex serve the new runner, and the settings checkbox cannot turn it off while that env is set. Exact `false` forces it off even when the row is true. | The override is there so this key matches the other catalog keys: a break-glass pin with no database write, and a local or test process can set it without a row. Unset leaves the catalog default `false`. Deployed tasks leave it unset. The settings form shows "Overridden by environment" when the source is env (`platform-settings/index.tsx:316-318`). `schemaV2EnvOverrideIsExactBoolean` pins the parser. Blackhat rules whether this key keeps that env precedence. |
| Publish "helpfully" retargets open drafts | A new version would move answers onto a schema they were not written for | MySQL test on `workflow_definition_id` for assignments in `claimed` and `in_progress`. |
| Unknown answer keys stored on submit | Extra keys would bypass showIf and scoring | v2 validate rejects them before `submitTestResponse` inserts (`questionnaireCatalogService.ts:229` runs before the insert at `:269`). |
| Hidden keys survive submit | A hidden answer would be stored and scored | `pruneV2Answers` omits them. v1 already omits via `pruneToVisibleAnswers`. |
| Stub classified as update-required | `stub-patient-intake` would show a false "refresh" state | `isLegacyStubSchema` is checked first. Component test uses the seed shape. |
| Slug renderer skips the seam | Mini-Cog and clinic persona do not call `normalizeQuestionnaireSchemaForRender` | Out of scope. Those slugs stay version 1. A v2 body on those slugs is not a supported render path in S1. |
| Audit or problem JSON carries the schema | Prompt text would leave the PHI boundary in a log | 409 detail is the fixed sentence. Success audit details stay slug and version. |

Guest save of an in-progress draft can still hold an unknown key until submit, because `saveItemDraft` is lenient today. A successful submit stores `validation.answers`, which has already dropped hidden paths and refused unknown ones. The test-response route never inserts on validation failure.

## Deploy order

Web, Care, and Apex bundles that contain the new `QuestionnaireRunner` ship before the API is allowed to publish v2 definitions.

The code can ship in one release. The setting's catalog default is `false`, and `QUESTIONNAIRE_SCHEMA_V2` stays unset, so publish keeps rejecting v2 after the API deploy. An operator turns `questionnaire.schema-v2` on in Platform settings only after those three frontends are serving the new runner. The field help text says that. There is no Terraform change and no task-env change in this work.

`getQuestionnaireSchemaV2` does not use the 60-second cache. Other platform settings still do. The page-level "about 60 seconds" sentence stays true for those other keys.

## Tests in, tests out

Each row names the test that goes red if that guard is removed. Answers and prompts in new tests are written in the test. They are not loaded from a file, a capture, or a patient payload (R10.7). Licensed fixture files are not given new sentences.

| Acceptance or done-when | Named test | Removing the guard |
| --- | --- | --- |
| v2 dot-path showIf validates and renders | `v2PathShowIfValidatesAndRenders` in `packages/core-ui/src/components/questionnaire/__tests__/QuestionnaireRunner.schema.test.tsx` | A v2 schema with `showIf: { operator: 'not_equals', path: '<earlier question id>', value: 'no' }` parses, renders the second prompt when the first answer is `yes`, and hides it when the answer is `no`. Deleting the `not_equals` arm, or reading `questionId` on a v2 rule, fails the test. The path is one segment because that is the only path the seven types emit (D5). |
| v1 fixture renders unchanged | `v1AllTypesFixtureRendersUnchanged` in `packages/core-ui/src/components/questionnaire/__tests__/QuestionnaireRunner.schema.test.tsx` | Mounts `QuestionnaireRunner` on `TEST_ALL_TYPES_QUESTIONNAIRE` with `preferred_contact: 'email'`. The label `htmlFor` `q-preferred_contact` is present and its control is a radio group. `q-phone_number` is absent. S0 rulings row 8 stays the per-type control golden: `questionControlMapMatchesRegisteredTypes` plus one `QuestionField` render per type from that fixture ([Rulings table](qvr_53.plan.md#rulings-table), [Proof that behavior does not change](qvr_53.plan.md#proof-that-behavior-does-not-change)). Showing `phone_number`, or rendering `preferred_contact` as something other than a radio group, fails this test. |
| v1 fixture scores identically | `v1FixturesStillParseAndScore` in `apps/api/src/services/questionnaires/__tests__/scoring.test.ts` | Parses the five existing fixtures, asserts `schemaVersion === 1`, and expects the score values already asserted in that file (`engagement_score`, THI, DHI, Mini-Cog). A union that rejects version 1 fails it. |
| v2 score term is looked up by path | `v2ScoreTermIsLookedUpByPath` in `apps/api/src/services/questionnaires/__tests__/scoring.test.ts` | A v2 schema with one numeric question `q1` and a declarative term `{ path: 'q1', weight: 1 }` and no `questionId`. Answers `{ q1: 4 }` score 4. `answers[term.questionId]` is 0, because the term has no `questionId`. Leaving `resolveTermValue` on `term.questionId` (`scoring.ts:61`) fails it. |
| Unknown schemaVersion shows update required | `unknownSchemaVersionRendersUpdateRequired` in `packages/core-ui/src/components/questionnaire/__tests__/QuestionnaireRunner.schema.test.tsx` | Runner with `{ schemaVersion: 99, sections, questions }` shows `This form needs an update — please refresh` and does not show `This questionnaire has no questions yet`. Returning the empty shell for a thrown parse fails it. |
| Unknown item type shows update required | `unknownItemTypeRendersUpdateRequired` in `packages/core-ui/src/components/questionnaire/__tests__/QuestionnaireRunner.schema.test.tsx` | Same assertion for a question whose `type` is `matrix`. |
| Done-when: legacy stub still renders through the stub branch | `legacyStubStillRendersEmptyShell` in `packages/core-ui/src/components/questionnaire/__tests__/QuestionnaireRunner.schema.test.tsx` | Schema `{ version: 1, fields: [] }`, the `stub-patient-intake` seed shape. Shows the empty-shell sentence and does not show the update-required sentence. Classifying the stub as `update-required` fails it. |
| Done-when: parse failure renders update required, not an empty shell | `parseFailureRendersUpdateRequired` in `packages/core-ui/src/components/questionnaire/__tests__/QuestionnaireRunner.schema.test.tsx` | Schema `{ not: 'a schema' }`. Same visible-text pair as the unknown-version test. |
| Publishing a new version leaves an open draft on its original version. Done-when: MySQL, `workflow_definition_id` | `publishDoesNotRewriteOpenDraftDefinitionId` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | Two assignments, one `claimed` (`guest.ts:129-130`) and one `in_progress` (`guestPacketService.ts:122-123`). Each item points at a published v1 definition and has an `in_progress` response with a synthetic answers object. Publishes a newer version of the same slug through `POST /api/questionnaires/:slug/publish`. Both items keep `workflow_definition_id` and `definition_version`. Both answers objects stay. An `UPDATE` of the item inside `publishQuestionnaire` fails it. An arrangement whose assignment `status` is `draft` does not meet this row. |
| Flag off rejects v2 publish, platform and org-owned. Flag on accepts both. | `schemaV2PublishRejectedWhenFlagOff` and `schemaV2PublishSucceedsWhenFlagOn` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | No `platform_setting` row and env unset: both owners get 409, detail `Questionnaire schema v2 is disabled.`, and the definition `status` stays `draft`. After a row `{ settingKey: 'questionnaire.schema-v2', valueJson: true }`, both publish. The org-owned row is the same draft with `owner_org_id` set to a real org id. Deleting the check, or skipping it when `owner_org_id` is null, fails the off test. Leaving the check in place when the row is true fails the on test. |
| v1 still publishes while the flag is off | `schemaV1PublishSucceedsWhenFlagOff` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | A blanket "reject all publishes" fails this control. |
| Catalog default stays off (deploy-order half that code can enforce) | `questionnaireSchemaV2CatalogDefaultIsFalse` in `packages/types/src/__tests__/platformSettings.schema.test.ts` | `PLATFORM_SETTING_BY_KEY.get('questionnaire.schema-v2')` is `false`. Shipping `defaultValue: true` fails it. |
| Env override is exact | `schemaV2EnvOverrideIsExactBoolean` in `apps/api/src/config/__tests__/questionnaireSchemaV2Env.test.ts` | `readQuestionnaireSchemaV2Override`: `true` and `false` override. `''`, `1`, and `yes` do not. |
| Unknown v2 answer path is rejected on the server | `v2SubmitRejectsUnknownPath` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | `POST /api/questionnaires/:slug/:version/test-response` with a v2 draft and an extra key returns the validation failure and inserts no response row. Dropping the unknown-key check, or pruning the key instead of rejecting it, fails it. |
| Hidden v2 path is omitted | `v2SubmitDropsHiddenPath` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | A hidden path in the submitted body is absent from the stored answers. A visible path remains. Returning the hidden key fails it. |
| v2 submit rejects the wrong answer type | `v2SubmitRejectsWrongAnswerType` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | A v2 numeric question submitted as `'nope'` through `POST .../test-response` returns the validation failure and inserts no response row. Accepting the string fails it. |
| v2 submit rejects an unknown option code | `v2SubmitRejectsUnknownOptionCode` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | A v2 `single_select` whose codes are `yes` and `no`, submitted as `maybe`, returns the validation failure and inserts no response row. Accepting `maybe` fails it. |
| v1 extra key is still dropped, not rejected | `v1ExtraKeyIsPrunedNotRejected` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | Existing behavior of `validateQuestionnaireAnswers` on the all-types fixture. Rejecting the extra key fails it. |
| v2 showIf cannot point at the same question or a later one | `v2ShowIfRejectsSameQuestionAndLaterQuestion` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | Two questions, orders 0 and 1. Parse fails when the order-0 question's `path` is its own id, and when that `path` is the order-1 id. Parse succeeds when the order-1 question's `path` is the order-0 id, so a schema that rejects every showIf does not pass. |
| Draft save and the admin test runner stay open while the flag is off (D2) | `schemaV2DraftAndTestRunnerStayOpenWhenFlagOff` in `tests/integration/questionnaires/schemaV2.api.integration.test.ts` | `POST /api/questionnaires` with a v2 schema returns 201 and leaves the definition `status` `draft`. `POST /api/questionnaires/:slug/:version/test-response` with a valid answer for that draft succeeds. Neither response is 409 `Questionnaire schema v2 is disabled.` Putting the flag check on `createQuestionnaireDraft` or `submitTestResponse` fails it. Publish of that same draft still 409s via `schemaV2PublishRejectedWhenFlagOff`. |
| `equals` on a single-select | `equalsSingleSelectKeepsScalarComparison` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | `evaluateShowIf` with `equals`: answer `'phone'` and value `'phone'` is visible; answer `'email'` is hidden; answer `'phone'` and value `'phon'` is hidden. Calling `includes` on the string would show the `'phon'` case. |
| `equals` on a multi-select | `equalsMultiSelectMeansOptionIsSelected` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | Answer `['hearing', 'balance']` with `equals` value `'hearing'` is visible. Answer `['balance']` is hidden. Today's `===` makes both hidden, so leaving `questionnaires.ts:407` as `answer === rule.value` fails it. |
| `not_equals` on a single-select | `notEqualsSingleSelectKeepsScalarComparison` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | Answer `'email'` with `not_equals` value `'phone'` is visible. Answer `'phone'` and value `'phone'` is hidden. Answer `'phone'` and value `'phon'` is visible. `!answer.includes(value)` on the string hides the `'phon'` case. |
| `not_equals` on a multi-select | `notEqualsMultiSelectMeansOptionIsNotSelected` in `packages/types/src/__tests__/questionnaires.schema.test.ts` | Answer `['balance']` with `not_equals` value `'hearing'` is visible. Answer `['hearing', 'balance']` is hidden. A bare `!==` makes both visible, so that implementation fails it. |
| Path grammar | `answerPathAcceptsThreeShapes` in `packages/types/src/__tests__/answerPath.test.ts` | `qid`, `qid.sub`, and `qid.row.col` parse. A fourth segment, `qid.`, `.qid`, and `Qid` do not. |
| `addressablePaths` for the seven types | `addressablePathsIsTheQuestionId` in `packages/types/src/__tests__/answerPath.test.ts` | One `it` per type. `toEqual([def.id])` after unbranding. `[]` or a subpath fails it. This replaces the S0 scan `itemTypeModulesDoNotExportAddressablePaths` ([Rulings table](qvr_53.plan.md#rulings-table) row 2). |
| Prior-only, including siblings | `priorPathAllowsEarlierItemAndEarlierSibling` in `packages/types/src/__tests__/answerPath.test.ts` | Lower `order` is prior. Same order on another question is not. In one path list, an earlier index is prior and a later index is not. |
| Server stub and server invalid blob stay distinct | `accepts legacy stub schema without validation` and `rejects invalid schema blob` in `apps/api/src/services/questionnaires/__tests__/scoring.test.ts` | Must stay green. Pointing the server stub at update-required, or accepting an invalid blob, fails them. |

The integration file lives under `tests/integration/questionnaires/` so `apps/api/vitest.integration.config.ts:49-51` runs it (`tests/integration/**/*.test.ts` on both include branches). It uses `describeDb` from `tests/integration/setup.ts`. It does not depend on the S0 change that adds `questionnaireCore.api.integration.test.ts` to that config. Slugs use `generateSlug()` because `workflow_definition.slug` is `varchar(24)` (`WorkflowDefinition.ts:23-24`).

`packages/types/vitest.config.ts` coverage `include` is currently `src/marketingListName.ts` and `src/audiogram/audgDataV1.ts`, with a 90 per-file bar. Add `src/schemas/questionnaires/answerPath.ts`. Do not remove either existing entry and do not lower a threshold. Do not add `questionnaires.ts`. If S0 has already added the type-module files, leave them on the list.

## Craft

1. **R1.2.** `AnswerPath`, both schema versions, `addressablePaths`, and the render result live in `@quiver/types`. The runner only displays the result.
2. **R1.1.** `answerPath.ts` imports Zod only if a schema needs it. It does not import `apps/` or `packages/core-ui`.
3. **R1.3.** The runner already imports `@quiver/types` (S0 craft item 3). S1 does not open a new package and does not copy the schema into core-ui.
4. **R3.4 and R3.5.** The publish rule is in `publishQuestionnaire`. Path rules sit in `answerPath.ts`. Version-specific showIf sits on each version's schema. The runner does not reimplement visibility.
5. **R3.6.** `not_equals` is a switch arm. `readEnvOverride` gains a case so the `never` default still typechecks.
6. **R5.2 and R5.3.** New public names are exported by name from `packages/types/src/index.ts`. `parseAnswerPath` is the only way to build an `AnswerPath`.
7. **R5.6.** The render helper's new return type replaces the old one in the same change. Callers are the runner and one test.
8. **R6.1 and R6.5.** The env read is in `config/env.ts`. `.env.example` mentions `QUESTIONNAIRE_SCHEMA_V2` and leaves it unset.
9. **R10.1 and R10.2.** The table names the edit that turns each test red. Assertions are status codes, problem detail, visible text, score values, and column values.
10. **R10.5.** Flag off and flag on, v1 publish while off, draft and test-runner still open while off, unknown key rejected, wrong answer type rejected, unknown option code rejected, hidden key omitted, same-question and later-question showIf rejected, stub versus parse failure, and both comparison arms for `equals` and `not_equals`.
11. **R10.6.** Grammar, showIf, and prune tests do not mount Express. The publish and submit tests are the ones that require the route and MySQL.
12. **R10.7.** New fixtures are inline. The golden scan from S0 rulings row 8.1 stays in force for the scoring test file.

## Docs

Update these, then run `pnpm updocs` so `apps/api/content/operator-docs/` matches. All three are on the operator-docs manifest. Do not link this plan, `AGENTS.md`, or `.cursor/` from them.

- `docs/questionnaire-platform.md`. Version union. v2 paths and `not_equals`. Multi-select `equals` / `not_equals` is option membership; single-select stays a scalar comparison. Legacy stubs stay on the empty shell. Parse failure renders the update-required sentence. The setting gates publish. Draft save and the admin test runner stay available while it is off. Assignment items stay pinned when a newer version is published. Replace the sentence that says the questionnaire core is not feature-flagged: v1 stays core infrastructure; v2 publish is the platform setting.
- `docs/identity-and-auth-architecture.md` §10.1 and §10.5. Add `QUESTIONNAIRE_SCHEMA_V2` and the catalog key. The reader matches `getAssistantMcp`: exact env boolean, else the row, else default `false`, no 60-second cache.
- `docs/identity-and-auth-operations.md` platform-settings section. One sentence: the control exists, it ships off, and it stays off until web, Care, and Apex are serving the schema v2 renderer.

## Completeness bar (for the implementation PR)

1. **Types.** `AnswerPath` and `schemaVersion: 1 | 2` live in `@quiver/types`. No numeric id becomes a client handle. The flag is not a feature key.
2. **Route + guard.** Catalog routes stay `requireOperator()` (`questionnaires.ts:417`). Platform-settings routes stay `requireOperator()`. The flag is a setting read inside the service, not a new guard.
3. **api-client.** No new method. `questionnaires.publish` and the platform-settings client are the methods the UI already imports.
4. **UI.** The settings checkbox is the existing boolean field. The publish error toast shows the problem detail. The runner has the stub state and the update-required state. Loading and empty on the settings page stay as they are.
5. **Docs.** The three pages above, then `pnpm updocs`.
6. **PHI audit.** No new PHI read or write. Publish success audit details stay `{ slug, version }`. The 409 detail is the fixed sentence.
7. **Denial test.** `schemaV2PublishRejectedWhenFlagOff` fails if the publish check is removed. `unknownSchemaVersionRendersUpdateRequired` fails if parse failure falls through to the empty shell.

## Out of scope

New item types (S2+). Prefill (QVR-50) and Care Report mapping, beyond calling `addressablePaths` later. Editing slug renderers. Merging `isEmpty` with `answered` (S0 follow-up). Publishing THI, DHI, or Mini-Cog. Rewriting stored answers. A per-org flag. Terraform, IAM, and task environment values.
