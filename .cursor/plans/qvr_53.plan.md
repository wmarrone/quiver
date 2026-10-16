---
name: QVR-53 item-type registry
overview: "S0 moves the seven questionnaire item types onto one registry and one core-ui control map. No new types, no schema change, no prefill API. Plan only."
todos:
  - id: characterize
    content: Land golden parse, validate, and score assertions that already pass on master, before moving code
    status: pending
  - id: registry
    content: Add seven type modules, a shared default formatter, and optionCodes dispatch
    status: pending
  - id: controls
    content: Replace the QuestionField switch and the scale default with a type-to-component map
    status: pending
  - id: gate
    content: Add the file-scoped no-restricted-syntax rule with bracket-escaped paths, then link the failing CI lint run
    status: pending
  - id: phi-golden
    content: Add the getResponse 403 and non-PHI 200 cases to the questionnaire integration suite and make that suite run in the integration job
    status: pending
isProject: false
---

# QVR-53 Questionnaire S0: item-type registry (plan only)

No application code in this change. S0 is a refactor of the seven existing item types. It does not add a type, a column, or a prefill API.

Rulings, not copied here:

- [LeBron](qvr_53_lebron_rulings.md) — items 1, 3, and 4 final. Item 8 is settled by Blackhat, including the round-1 test-location edits.
- [Bob](qvr_53_bob_rulings.md) — item 2 is overturned. `addressablePaths` is not built. Round 1 (Linear `d9a42587`) corrects item 5: `formatAnswer` keeps today's output. Items 6 and 7 stand, with the lint done-when below.

Checked against master `32d54ea4`. `git diff 8fc48def..32d54ea4` is empty for the questionnaire files the card names.

## Open items

**The lint done-when has no run URL yet.** Bob's round 1 replaces the uncited "CI lint coverage is real" sentence with a cite of [`.github/workflows/ci-pr.yml`](../../.github/workflows/ci-pr.yml) line 26 (`pnpm lint` in the `validate` job) and a link to a CI run where that step fails. This commit is plan-only, so it does not plant the violation and there is no run to link. The implementation done-when is: push one deliberate `question.type` comparison into each of the three files (`questionnaires.ts`, `QuestionField.tsx`, and `[responseId].tsx` via the escaped glob), link the `validate` job whose lint step fails, then revert the three lines in the next commit. A green lint job does not meet the done-when.

**The 403 suite does not run in either CI job today.** Blackhat says row 8.2 is proven only when `questionnaireCore.api.integration.test.ts` runs under `QUIVER_INTEGRATION_DB=1` (`.github/workflows/ci-pr.yml:51`). That flag is set on the `integration` job. The job's test step is `pnpm test:integration` (`.github/workflows/ci-pr.yml:79`), which uses `apps/api/vitest.integration.config.ts`. That config's `include` is `tests/integration/**/*.test.ts` plus the Noah and assistant files (`vitest.integration.config.ts:49-51`). It does not include `apps/api/src/__tests__/guest/questionnaireCore.api.integration.test.ts`. The unit config does include it (`apps/api/vitest.config.ts:29`), and the `validate` job's `pnpm test` (`.github/workflows/ci-pr.yml:29`) does not set the flag, so `describeOrSkip` at line 34 of the questionnaire file skips the suite. `assertIntegrationEnabledInCi` runs from `tests/integration/setup.ts`, not from the unit setup, so the skip is green.

The implementation adds the repo-root path `apps/api/src/__tests__/guest/questionnaireCore.api.integration.test.ts` to both `include` arrays in `apps/api/vitest.integration.config.ts:49-51`. `root` is `repoRoot` (`:37` and `:45`), so that path is repo-relative. One array is the `ASSISTANT_COVERAGE === '1'` branch (`:50`). The other is the branch used when that variable is unset (`:51`). CI sets `ASSISTANT_COVERAGE=1` (`.github/workflows/ci-pr.yml:73`), so a path present only on the unset branch never runs there. It still removes this file's `afterAll` call to `AppDataSource.destroy()` (`questionnaireCore.api.integration.test.ts:157-160`). `tests/integration/setup.ts` already closes that shared data source.

The guard is a unit test, `questionnaireIntegrationFileIsOnBothIncludeLists`, not a CI reporter step. A reporter step after `pnpm test:integration` would only see the `ASSISTANT_COVERAGE=1` run. `apps/api/vitest.config.ts` has no `exclude` and no `root` override. Its `include` is `src/**/__tests__/**/*.test.ts` (`:29`). Set `exclude` to Vitest's default excludes plus `src/__tests__/guest/questionnaireCore.api.integration.test.ts`. The repo-root path does not match this config. The unit test loads `vitest.integration.config.ts` twice, with `ASSISTANT_COVERAGE` unset and with it set to `1`, after clearing the module cache, because `assistantCoverage` is fixed at import (`vitest.integration.config.ts:11`). Both `test.include` arrays must contain `apps/api/src/__tests__/guest/questionnaireCore.api.integration.test.ts`. Removing the path from either branch fails that test.

## Checked, and closed by this review

**Line cites.** Bob's round 1 says the `nl -ba` cites on `32d54ea4` are the ones to keep. No renumbering. Scoring `if` is `questionnaires.ts:325-344`. `selectOptionCodes` is `:366-371`. `evaluateShowIf` is `:403-416`, and `switch (rule.operator)` is `:405`. `isAnswerEmpty` is `:429-434`. The show-if option checks are `:266-288`.

**`formatAnswer` output.** Bob withdraws the `String(value)` wording. Lines 38–40 of `[responseId].tsx` stay the output for the types named in row 5. The earlier open item that accepted a display change for arrays and objects is closed.

**Licensed prompts.** THI, DHI, and Mini-Cog goldens are structural plus synthetic answers. No parsed-schema text snapshot and no new sentence from those instruments. Fixtures already in the repo stay byte-for-byte. The licence question stays with Mark.

**ESLint brackets.** A `files` pattern written as `questionnaires/[slug]/…` does not match that route. The implementation uses `questionnaires/[[]slug]/responses/[[]responseId].tsx`. Local check, not committed: with Bob's selectors loaded, `eslint` from `packages/types`, `packages/core-ui`, and `apps/web` reported the current violations, and did not report `switch (rule.operator)` at `questionnaires.ts:405`. The CI proof is the done-when in Open items, not that local run.

## What S0 builds

Seven modules under `packages/types/src/schemas/questionnaires/itemTypes/`, one per `QUESTION_TYPES` entry (`questionnaires.ts:5-13`). Each exports:

- `definitionSchema` — the current Zod object, including `type` and the shared question fields, so `questionSchema` (`:118-126`) stays a `z.discriminatedUnion('type', …)` built from those seven schemas.
- `answerSchema(def)` — today's `buildAnswerFieldSchema` arm (`:436-489`).
- `isEmpty(def, answer)` — today's `isAnswerEmpty` (`:429-434`) for that type's values.
- `prune(def, answer)` — returns `answer` (same reference).
- `formatAnswer(def, answer): string` — pure. `def` is required. No React, no DOM.

One shared `formatDefaultAnswer(value)` in `@quiver/types` holds today's `[responseId].tsx:38-40`: an array is `value.map((v) => String(v)).join(', ')`, a non-array object is `JSON.stringify(value)`, and every other value is `String(value)`. `free_text`, `numeric`, `scale`, and `date` call it for every value. `boolean` calls it when `typeof value !== 'boolean'`; a real boolean still uses `trueLabel` / `falseLabel`. Select types do not call it. They keep the label lookup and the array branch (`:25-31`), including the dash for `[]`.

`single_select` and `multi_select` also export `optionCodes(def): ReadonlySet<string>`. The other five do not.

No `addressablePaths`. Card requirement 1 names it. The QVR-53 done-when lines do not. Bob overturns it. The fallback he allows (`readonly string[]` of `[def.id]`, no brand) is not built, because the done-when does not name it.

`packages/core-ui/src/components/questionnaire/questionControls.tsx` exports a `Record<QuestionType, ComponentType<…>>`. `QuestionField` looks up `question.type` and renders that component. The scale default effect (`QuestionField.tsx:20-25`) moves into the scale component, which is mounted only for `scale`. The boolean component keeps both branches (`:162-193`): required uses two radios; optional uses one checkbox.

Slug renderers stay (`renderers.tsx:7-15`). New item types do not use them. S0 does not edit `MiniCogRenderer` or `ClinicPersonaRenderer`.

## Touched code

Callers were found with `rg` over `*.{ts,tsx}`. Private helpers have no callers outside the file.

| Function | File | Existing callers |
| --- | --- | --- |
| `singleSelectQuestionSchema`, `multiSelectQuestionSchema`, `freeTextQuestionSchema`, `numericQuestionSchema`, `scaleQuestionSchema`, `dateQuestionSchema`, `booleanQuestionSchema` | `packages/types/src/schemas/questionnaires.ts:71-116` | Only the union at `:118-126` in the same file. Not re-exported from `packages/types/src/index.ts`. Move them into the type modules and re-export the same names from `questionnaires.ts` so a deep import does not break. |
| `questionSchema` | `questionnaires.ts:118-126` | `packages/types/src/index.ts:1556` (public export). No other production caller constructs it directly. `questionnaireSchema` (`:220-348`) uses it at `:224`. |
| `selectOptionCodes` | `questionnaires.ts:366-371` | Same file: show-if at `:264`, scoring term at `:333`. Deleted. Both sites call `optionCodes` on the registry entry. |
| `isAnswerEmpty` | `questionnaires.ts:429-434` | Same file: `validateQuestionnaireAnswers` at `:509` and `:513`. Deleted. Those two lines call `isEmpty`. |
| `buildAnswerFieldSchema` | `questionnaires.ts:436-489` | Same file: `:515`. Deleted. That line calls `answerSchema`. |
| `validateQuestionnaireAnswers` | `questionnaires.ts:500-525` | `apps/api/src/services/questionnaires/scoring.ts:47` (`validateResponseForSubmit`). `packages/core-ui/src/components/questionnaire/QuestionnaireRunner.tsx:56` and `:78`. `custom/miniCog/MiniCogRenderer.tsx:138`. `custom/clinicPersona/ClinicPersonaRenderer.tsx:124` and `:137`. `packages/types/src/__tests__/questionnaires.schema.test.ts`. Public export `index.ts:1563`. |
| `QuestionField` and `renderControl` | `packages/core-ui/src/components/questionnaire/QuestionField.tsx:17` and `:44` | `QuestionnaireRunner.tsx:140`. Re-exported from `packages/core-ui/src/components/questionnaire/index.ts:2`. |
| `formatAnswer` (local) | `apps/web/src/routes/admin/questionnaires/[slug]/responses/[responseId].tsx:22-41` | Same file: `:110` (question from the schema) and `:116` (`byId.get(qid)`, which is undefined when the answer key is not in the schema). The local function stays. The dash for `undefined`, `null`, and `''` stays here (`:23`). A missing question calls `formatDefaultAnswer`. A present question calls the registry. |
| `questionnaireSchema` superRefine show-if and scoring arms | `questionnaires.ts:249-288` and `:315-346` | Every `questionnaireSchema.parse` / `safeParse` / `parseQuestionnaireSchema`. Production callers of `parseQuestionnaireSchema`: `scoring.ts:40` and `:158`, `questionnaireCatalogService.ts:345`, `normalizeQuestionnaireSchemaForRender` at `questionnaires.ts:547`. |

Not edited, and their callers stay as they are:

- `evaluateShowIf` (`:403-416`), including the `answered` line at `:414`. Caller: `visibleQuestions` (`:425`) and `questionnaires.schema.test.ts`.
- `pruneToVisibleAnswers` (`:388-400`). Callers: `validateQuestionnaireAnswers` (`:524`), the schema test, `index.ts:1565`. Per-type `prune` is not called from here.
- `resolveTermValue` (`apps/api/src/services/questionnaires/scoring.ts:56-82`). Caller: `computeDeclarativeScore` at `:106` and `:115`. The `_questionsById` argument stays unused.
- `getCustomRenderer` (`renderers.tsx:13`). Callers: `apps/web/src/routes/admin/questionnaires/[slug]/[version].tsx:53`, `apps/care/src/App.tsx:300`, `apps/apex/src/App.tsx:301`.
- `postTestResponse` (`apps/api/src/routes/questionnaires.ts:267-318`) and `submitTestResponse` (`questionnaireCatalogService.ts:218`). Neither reads `canAccessPhi`. They are not S0 coverage. A test may call the test-response route to arrange a row. It must not assert that the POST enforces PHI access.

`validateResponseForSubmit` (`scoring.ts:21`) and `computeScores` (`scoring.ts:151`) are not edited. They keep calling `validateQuestionnaireAnswers` and `parseQuestionnaireSchema`. Their callers are `questionnaireCatalogService.ts` (`submitTestResponse` at `:229` and `:234`), `guestPacketService.ts:165` and `:177`, and the scoring tests.

## Rulings table

| Ruling | Where it lives now | Named test | Change that makes that test fail |
| --- | --- | --- | --- |
| 1. S0 is not blocked by QVR-50. Do not import, stub, or specify a prefill API. | No questionnaire prefill symbol exists. Show-if is `questionId` only (`questionnaires.ts:36-57`). Score terms are `questionId` only (`:140-146`). `resolveTermValue` reads `answers[term.questionId]` (`scoring.ts:61`). | `s0DoesNotReferencePrefillBindings` | Adding `prefill` to a new item-type module, to `questionnaires.ts`, or to `questionControls.tsx` fails the source scan. |
| 2. Overturned. Do not export `addressablePaths`. | The identifier does not exist. `evaluateShowIf` (`:403-416`) and `resolveTermValue` (`scoring.ts:56-82`) stay on `questionId`. | `itemTypeModulesDoNotExportAddressablePaths` | Adding `addressablePaths` to a type module fails the source scan. The fallback table test (`toEqual([def.id])`) is not written, because the method is not built. |
| 3. `prune` is the identity for all seven types. Do not call it from `validateQuestionnaireAnswers` or `pruneToVisibleAnswers`. | The only prune is `pruneToVisibleAnswers` (`:388-400`), used at `:524`. | `pruneReturnsTheSameAnswer` (one `it` per type) | `expect(prune(def, answer)).toBe(answer)` fails if the module returns a copy or drops a key. A source scan fails if `prune(` appears inside `validateQuestionnaireAnswers` or `pruneToVisibleAnswers`. |
| 4. `isEmpty` matches `isAnswerEmpty`. The registry replaces it on the required checks. `answered` stays. Do not merge them. | `isAnswerEmpty` (`:429-434`) is used at `:509` and `:513`. `answered` is `:414`: `!== undefined && !== null && !== ''`. Whitespace and `[]` are empty for required and answered for show-if. `false` and `0` are not empty. | `requiredBooleanFalseIsPresent`, `requiredNumericZeroIsPresent`, `whitespaceAndEmptyArrayCountAsAnswered` | Treating `false` or `0` as empty fails the required tests. Pointing `answered` at `isEmpty` fails the whitespace / `[]` test. The follow-up is recorded below and is not fixed here. |
| 5. `formatAnswer(def, answer): string` keeps today's output. `formatDefaultAnswer` is `[responseId].tsx:38-40`. Select keeps the label lookup and array branch (`:25-31`). Boolean labels apply only when the value is a boolean (`:34-36`). The dash for `undefined` / `null` / `''` stays in the route (`:23`). | Local `formatAnswer` at `[responseId].tsx:22-41`. Missing question is the `:116` call, which uses the same default formatter. | One golden per type, each with a scalar, an array, and an object: `formatAnswerSingleSelect`, `formatAnswerMultiSelect`, `formatAnswerFreeText`, `formatAnswerNumeric`, `formatAnswerScale`, `formatAnswerDate`, `formatAnswerBoolean`. Plus `formatAnswerMissingQuestionKeepsFallback`. | Swapping `formatDefaultAnswer` for `String(value)` fails the array case (`'a, b'` becomes `'a,b'`) and the object case (`JSON.stringify` becomes `[object Object]`) on `free_text`, `numeric`, `scale`, `date`, and on `boolean` when the value is not a boolean. Select fails if a known code is shown instead of its label, if `[]` stops returning `—`, or if an array of codes is joined without labels. Boolean fails if `trueLabel` and `falseLabel` are swapped. The route test fails if the missing-question path stops using `formatDefaultAnswer`. |
| 6. Optional `optionCodes?(def): ReadonlySet<string>` on select types only. It replaces `selectOptionCodes` for show-if and for the scoring-term check. Types without the hook skip the check. `resolveTermValue` is not modified. | `selectOptionCodes` (`:366-371`) feeds `:264` and `:333`. The select `if` is `:325-344`. Boolean `optionWeights` on the all-types fixture are legal (`testAllTypesQuestionnaire.ts` `newsletter` term, `optionWeights` `{ true: 5, false: 0 }`). Runtime precedence is `scoring.ts:69-79`. | `selectTermWithoutOptionWeightsFailsParse`, `selectTermRejectsUnknownWeightKey`, `showIfEqualsRejectsUnknownOptionCode`, `allTypesFixtureParsesAndNewsletterScoreIsUnchanged` | (1) fails if `multi_select` drops the hook, because a select term with no `optionWeights` would then parse. (2) fails if unknown keys are no longer checked against the set. (3) fails if the show-if site stops calling the hook. (4) fails if `boolean` gains the hook or a new rule, because the all-types fixture would fail to parse or the newsletter score would change. |
| 7. ESLint `no-restricted-syntax`, scoped to the three files, bans a `switch` on `.type` and any `===` / `!==` against `.type`. The `rule.operator` switch stays. The staff path uses the escaped glob. | The violations are `questionnaires.ts:325`, `:367`, `:437`; `QuestionField.tsx:22`, `:51`; `[responseId].tsx:25`, `:34`. The operator switch is `:405`. `eslint.config.mjs` has no `no-restricted-syntax` block today. CI lint is `.github/workflows/ci-pr.yml:26`. | The lint rule. Messages: `question type switch is banned` / `question type comparison is banned`. | Restoring `if (question.type === 'scale' …)` in any of the three files fails `pnpm lint` on the `validate` job. A comparison on `rule.operator` does not fail it. The done-when link is the open item above. |
| 8. Golden covers all five fixture files for parse, validate, and score. "Published" means the files in `packages/types/src/fixtures/`, not seed status. Render proof is the type-coverage test plus one generic `QuestionField` render per type from the all-types fixture. Slug renderers are not snapshotted. | Files: `testAllTypesQuestionnaire.ts`, `clinicPersonaQuestionnaire.ts`, `thiQuestionnaire.ts`, `dhiQuestionnaire.ts`, `miniCogQuestionnaire.ts`. Seeds: `1745645100033` (`published`, `is_phi` 0), `1745645100034` (`published`, `is_phi` 0), `1745645100035` (`draft`, `is_phi` 1). | `goldenFixtureParsesValidatesAndScores` (one `it` per fixture file) plus `questionControlMapMatchesRegisteredTypes`. For THI, DHI, and Mini-Cog the `it` asserts parse success, question count, scoring kind, and each question's `type`. Answers in that `it` are synthetic and written in the test. | Deleting a fixture from the table, dropping a question's `type` assertion, or changing a score for the inline answers fails that fixture's `it`. Removing a control from the map, or adding a map key that is not a registered type, fails the coverage test. A test that snapshots prompt text is out of scope. |
| 8.1 Blackhat. Answer sets are made up in the test. Never copy them from a response, an export, or Noah. | `scoring.test.ts:10-16` already builds THI and DHI answers in the test (`thiAnswers` / `dhiAnswers`). Mini-Cog cases at `:146-176` are inline. | `goldenAnswerTestsDoNotLoadExternalAnswers` | The scan reads these files, and any new golden file added beside them: `packages/types/src/__tests__/questionnaires.schema.test.ts`, `apps/api/src/services/questionnaires/__tests__/scoring.test.ts`. It fails on `fs`, `node:fs`, `readFile`, `require(`, `import … from '*.json'`, `fetch(`, `_sandbox`, `_localdata`, `.captures`, or `noah`, case-insensitive. Adding `import x from './answers.json'` to either file fails the scan. |
| 8.2 Blackhat. `is_phi` stays 1. The denial is the real `getResponse` gate, not a mock, and not `postTestResponse`. | Staff read gate: `getResponse` in `apps/api/src/routes/questionnaires.ts:234-237`. `def.isPhi && !p.canAccessPhi` calls `sendProblem` with `PROBLEM_TYPES.phiRestrictedContext`, which is the URI `/problems/phi-restricted-context` (`problemJson.ts:7`). The handler returns before `req.audit.log` (`:238-250`) and before the JSON that contains `answers` and `scores` (`:251-264`). The router is `requireOperator()` only (`:417`). `postTestResponse` (`:267`) does not read `canAccessPhi`. | `phiFlaggedDrillDownResponseIsDeniedWithoutPhiAccess` in `apps/api/src/__tests__/guest/questionnaireCore.api.integration.test.ts`, using `makeTestApp` (`:114-139`). `GET /api/questionnaires/responses/:id?orgSlug=` through supertest. Only `canAccessPhi` changes. No mocks of `requireOperator`, `getResponse`, `getQuestionnaireResponseById`, or `def.isPhi`. | Setup loads a seeded `is_phi=1` row (THI, migration `1745645100035`) or creates one through `POST /api/questionnaires` with `isPhi: true`. It does not update an existing row's flag. The response row is created with synthetic inline answers through the existing test-response API, as arrangement only. On the 403, `body.type` is `PROBLEM_TYPES.phiRestrictedContext`, and `body.answers` and `body.scores` are absent. No `AuditLog` row with action `WORKFLOW_AUDIT_ACTIONS.RESPONSE_READ` (`QUESTIONNAIRE_RESPONSE_READ`) exists for that response id. Control: `test-all-types` (`is_phi` 0) with `canAccessPhi: false` returns 200. Deleting `:234-237`, or rewriting the condition as `!def.isPhi`, fails the 403 or the 200. The suite is proof only when both `include` branches in `vitest.integration.config.ts` contain `apps/api/src/__tests__/guest/questionnaireCore.api.integration.test.ts` and the unit config excludes `src/__tests__/guest/questionnaireCore.api.integration.test.ts`. `questionnaireIntegrationFileIsOnBothIncludeLists` fails if either integration branch drops the path. |
| 8.3 Blackhat. Scored outputs use only synthetic answers and ids. Inline `toEqual`. No snapshot file. | Score rows are `StoredScore` (`questionnaires.ts:353-358`): `name`, `value`, `band`, optional `subscales`. Existing drill-down expects in `scoring.test.ts:121-176` use inline answers. | `drillDownScoreSnapshotHasNoPatientIdentifiers` in `apps/api/src/services/questionnaires/__tests__/scoring.test.ts` | `expect(result).toEqual({ answers, scores })` with those two keys only. Answer keys are the fixture's question ids. Each score's keys are only `name`, `value`, `band`, and `subscales`. Adding `patientId` or `userId` fails. There is no `__snapshots__` file and no `toMatchFileSnapshot`. The value is not a copy of the schema document. |

## Proof that behavior does not change

Commit 1 adds tests only. They call the public functions that exist today: `questionnaireSchema.safeParse`, `validateQuestionnaireAnswers`, `computeScores`, `evaluateShowIf`, `pruneToVisibleAnswers`. They pass on master, before any registry code. Commit 2 moves the implementation. The same tests stay green.

- `questionnaires.schema.test.ts` already parses all five fixtures, rejects a select term without `optionWeights`, rejects an unknown show-if code, and prunes a hidden answer. The THI, DHI, and Mini-Cog `it`s gain an assertion of each question's `type` and the scoring kind. They do not snapshot prompts.
- `allTypesFixtureParsesAndNewsletterScoreIsUnchanged` uses the answers already in `scoring.test.ts` (`years_experience: 10`, `satisfaction: 5`, `newsletter: true`). The fixture weights give `5 × 2` plus `10 × 0.5` plus `optionWeights.true = 5`, total 20, band `High` (cutoff `min: 20`). Giving `boolean` the `optionCodes` hook makes the fixture fail to parse. Stopping `resolveTermValue` from honoring `optionWeights` makes the total 16.
- `scoring.test.ts:121-176` already scores the three drill-down fixtures from inline answers. Those expects stay. `drillDownScoreSnapshotHasNoPatientIdentifiers` is an inline `toEqual` in that file, not a snapshot file.
- `whitespaceAndEmptyArrayCountAsAnswered` and `requiredBooleanFalseIsPresent` / `requiredNumericZeroIsPresent` pass on today's `evaluateShowIf` and `validateQuestionnaireAnswers`. They still pass after the move.
- `pruneToVisibleAnswers` at `questionnaires.schema.test.ts:289` still drops hidden answers. That does not prove per-type `prune`. `pruneReturnsTheSameAnswer` arrives with the helper and fails if the helper is not the identity.

`formatAnswer` is not exported today, so its goldens cannot pass before the function exists. Commit 2 adds them against `formatDefaultAnswer` and the select and boolean branches, using the outputs of `[responseId].tsx:22-41`. Each type has a scalar, an array, and an object. They fail for the changes named in row 5, including putting `String(value)` back in place of lines 38–40.

Slug renderer trees are not mounted. `QuestionField` render tests use one question of each type taken from the all-types fixture and assert the control that branch renders today: radio for single select, checkbox group for multi select, textarea when `multiline` is set, number input, slider, date input, two radios when boolean is required, one checkbox when it is not. Removing the scale effect fails a test that a scale question with `value === undefined` calls `onChange` with `question.min` when not read-only.

## Craft

1. **R1.2.** The item type is domain vocabulary. The module, the Zod schema, `isEmpty`, `answerSchema`, `optionCodes`, `formatAnswer`, and `formatDefaultAnswer` live in `@quiver/types`. core-ui holds only the control map.
2. **R1.1.** A type module imports Zod and `isoDateField`. It does not import `apps/` or `packages/core-ui`. `formatAnswer` and `formatDefaultAnswer` do not import React or a DOM library.
3. **R1.3.** core-ui already imports `@quiver/types` from this folder (`renderers.tsx:2`, `types.ts:1-7`). R1.3 forbids that import and is aspirational (CRAFT-020). The card puts the control map here. S0 does not open a new package to satisfy R1.3, and it does not add a second copy of the schemas in core-ui.
4. **R3.5.** Each variant's rules live in its module. `questionnaires.ts` indexes the registry by `question.type`. It does not switch on it. The control map is the same pattern for render. Slug renderers are a different discriminant (the questionnaire slug) and stay a separate map.
5. **R3.6.** `questionSchema` is built from a tuple of the seven `definitionSchema`s in `QUESTION_TYPES` order, so a missing schema is a type error. The ESLint rule is the syntactic check on the three files that used to switch. `switch (rule.operator)` at `:405` stays; it is exhaustive on `ShowIfRule` and it never reads `q.type`.
6. **R3.4 and R10.6.** `isEmpty`, `answerSchema`, `prune`, `optionCodes`, `formatAnswer`, and `formatDefaultAnswer` are pure. Their tests do not mount Express, the router, or jsdom, except the `QuestionField` render tests and the `getResponse` integration test, which are the UI and the PHI gate.
7. **R5.3 and R5.6.** `questionSchema`, `validateQuestionnaireAnswers`, `QUESTION_TYPES`, and the other names already exported from `index.ts:1553-1588` stay. `formatAnswer` and `formatDefaultAnswer` are added there by name, not with `export *` (R5.2). There is one registry. Type modules are not a second public union.
8. **R10.1 and R10.2.** Every row in the rulings table names the edit that turns that test red. The tests assert parse failure, score value, label text, the problem URI, the absent audit row, and the same answer reference. They do not assert that a private helper was called. They do not mock the gate.
9. **R10.4 and R10.5.** No assertion-free test and no snapshot file whose job is to match current output. Negative cases are in the table: missing `optionWeights`, unknown weight key, unknown show-if code, `canAccessPhi: false` on an `is_phi` 1 definition, and `canAccessPhi: false` on an `is_phi` 0 definition (the 200 control). Drill-down scores use inline `toEqual`.
10. **R10.7.** Golden answers are written in the test. The scan in row 8.1 rejects `fs`, `readFile`, `require(`, JSON imports, `fetch(`, `_sandbox`, `_localdata`, `.captures`, and `noah`. Drill-down scores use the inline builders already in `scoring.test.ts`.

## Data and lifecycle edge cases

- `schemaVersion` stays `z.literal(1)` (`questionnaires.ts:222`). Stored definitions are not rewritten.
- `normalizeQuestionnaireSchemaForRender` (`:542-551`) still turns a legacy `{ version, fields }` stub or an invalid blob into the empty shell. The registry is not consulted for that path.
- Hidden questions are still dropped only by `pruneToVisibleAnswers`. A hidden required question is still skipped (`validateQuestionnaireAnswers` validates `visibleQuestions` only). Per-type `prune` does not run on submit, so a stored answer object is unchanged except for that visibility prune.
- `numeric` `answerSchema` keeps today's limits: `min`, `max`, and `integerOnly`. It does not start enforcing `step`. `scale` keeps the step alignment refine (`:469-474`).
- Scale with `value === undefined` and `readOnly` false still calls `onChange(question.min)` once. Read-only still does not.
- Boolean `optionWeights` stay legal. The all-types `newsletter` term keeps scoring through `resolveTermValue`'s `optionWeights` branch before the boolean branch (`scoring.ts:69-79`).
- Show-if still checks option codes only when the referenced question has `optionCodes`, and only for string values (`:266` and `:277`). A non-string `equals` value still skips the code check.
- `answered` still treats `'   '` and `[]` as answered. Required checks still treat them as empty. That split is a follow-up card. S0 does not file a behavior change for it. Text for the card: required-empty and show-if `answered` disagree on trim-empty strings and empty arrays; do not merge them inside the item-type registry.
- Draft drill-down rows stay draft. Published rows stay published. S0 does not publish THI, DHI, or Mini-Cog.
- Responses stay pinned to `definition_version`. S0 does not re-score stored responses.
- Custom whole-form renderers still call `validateQuestionnaireAnswers`. They do not go through `QuestionField`.
- `getResponse` still requires `orgSlug` and passes `ownerOrgId` (`questionnaires.ts:210-232`). S0 does not change that. Existing coverage for a missing slug and an unknown slug is `questionnaireCore.api.integration.test.ts:486-497`.

## Security

Definitions are not PHI. Responses may be. S0 does not add a read or a write of answers, and it does not change `req.audit.log` on the paths it leaves in place.

`is_phi` on the seeded definitions:

| Fixture file | Slug | Seed | `is_phi` |
| --- | --- | --- | --- |
| `testAllTypesQuestionnaire.ts` | `test-all-types` | `1745645100033` | 0, status `published` |
| `clinicPersonaQuestionnaire.ts` | `clinic-persona-assess` | `1745645100034` | 0, status `published` |
| `thiQuestionnaire.ts` | `thi` | `1745645100035` | 1, status `draft` |
| `dhiQuestionnaire.ts` | `dhi` | `1745645100035` | 1, status `draft` |
| `miniCogQuestionnaire.ts` | `mini-cog` | `1745645100035` | 1, status `draft` |

The three `is_phi` 1 fixtures may be parse, validate, and score goldens. Answer objects are written in the test. Structural checks are parse success, question count, scoring kind, and each question's `type`. No new prompt, attribution sentence, or word list is added. The licence question stays with Mark. Existing fixture files are not edited.

The PHI read gate under test is `getResponse` (`questionnaires.ts:234-237`). A denied response has problem type `/problems/phi-restricted-context`, no `answers`, no `scores`, and no `QUESTIONNAIRE_RESPONSE_READ` audit row. The non-PHI control is `test-all-types` with `canAccessPhi: false`, which returns 200. `postTestResponse` is operator-only and has no `canAccessPhi` check. It is arrangement for the row, not coverage of the gate.

`formatAnswer` returns a display string for a value the staff route already renders. It does not log. Audit `details` on an allowed read stay slug, version, `isPhi`, `isTest`, and org (`questionnaires.ts:242-248`), not answer text.

## Coverage

`@quiver/types` already runs `vitest run --coverage` (`packages/types/package.json` `test` script). `packages/types/vitest.config.ts` sets `perFile: true` and 90 for statements, branches, functions, and lines. The include list is only `src/marketingListName.ts`.

Add the new item-type modules, `formatDefaultAnswer`, and the registry file that composes them, to that include list. Do not remove `marketingListName.ts`. Do not lower a threshold. Do not put `questionnaires.ts` on the include list: the 90% bar is the registry modules. `packages/core-ui` coverage stays on `bullseye-chart.tsx`. The control-map test is a normal vitest, not a new coverage include.

## Out of scope

QVR-54 and later slices. Prefill bindings (QVR-50). New item types. Editing slug renderers. Changing `resolveTermValue`. Merging `isEmpty` with `answered`. Publishing the draft instruments. Any new text from THI, DHI, or Mini-Cog. Treating `postTestResponse` as a PHI gate.
