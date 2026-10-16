---
name: QVR-53 item-type registry
overview: "S0 moves the seven questionnaire item types onto one registry and one core-ui control map. No new types, no schema change, no prefill API. Plan only."
todos:
  - id: characterize
    content: Land golden parse, validate, and score assertions that already pass on master, before moving code
    status: pending
  - id: registry
    content: Add seven type modules and dispatch validation, emptiness, option codes, and formatAnswer through them
    status: pending
  - id: controls
    content: Replace the QuestionField switch and the scale default with a type-to-component map
    status: pending
  - id: gate
    content: Add the file-scoped no-restricted-syntax rule with bracket-escaped paths
    status: pending
  - id: phi-golden
    content: Prove the is_phi=1 read gate with synthetic answers and no new instrument text
    status: pending
isProject: false
---

# QVR-53 Questionnaire S0: item-type registry (plan only)

No application code in this change. S0 is a refactor of the seven existing item types. It does not add a type, a column, or a prefill API.

Rulings, not copied here:

- [LeBron](qvr_53_lebron_rulings.md) — items 1, 3, and 4 final; 2, 5, 6, and 7 were provisional and are settled by Bob; 8 is settled by Blackhat.
- [Bob](qvr_53_bob_rulings.md) — item 2 is overturned. `addressablePaths` is not built. Items 5, 6, and 7 are final, including the hook name `optionCodes` and the ESLint gate.

Checked against master `32d54ea4`. `git diff 8fc48def..32d54ea4` is empty for the questionnaire files the card names.

## Open items

These are conflicts between a ruling and the code at `32d54ea4`. The plan does not treat them as already solved.

**Line numbers.** Bob's note says this plan's `questionnaires.ts` citations are about two lines low, and gives scoring `if` = 327–346, `selectOptionCodes` = 368–373, `evaluateShowIf` = 405–418, `isAnswerEmpty` = 431–436, and the operator `switch` at 407. `git show 32d54ea4:packages/types/src/schemas/questionnaires.ts | nl -ba` puts those on the lines in the table below. Bob's ranges are the ones that sit two lines high. The show-if option block he cites as 266–288 does match: the `equals` check starts at 266 and the `showIf` branch ends at 288. This plan cites the `nl -ba` lines.

| Symbol | `nl -ba` on `32d54ea4` | Bob's note |
| --- | --- | --- |
| `if (q.type === 'single_select' \|\| q.type === 'multi_select')` | 325–344 | 327–346 |
| `selectOptionCodes` | 366–371 | 368–373 |
| `evaluateShowIf` | 403–416 | 405–418 |
| `switch (rule.operator)` | 405 | 407 |
| `answered` return | 414 | (inside 405–418) |
| `isAnswerEmpty` | 429–434 | 431–436 |
| `selectOptionCodes(ref)` call | 264 | (block 266–288 matches the checks) |

`QuestionField.tsx` and `[responseId].tsx` match both notes: scale default 20–25, control switch 51–193 (`case 'boolean'` is 162–193), `formatAnswer` 22–41.

**`formatAnswer` on array and object values.** Bob rules that `free_text`, `numeric`, `scale`, and `date` return `String(value)`. Today's route does that only for scalars. When the question is present and is not select or boolean, `[responseId].tsx:38-40` still runs: an array is `join(', ')` (comma-space), and a non-array object is `JSON.stringify`. `String(['a','b'])` is `a,b`. `String({})` is `[object Object]`. The card's "display identically" claim does not hold for those two shapes if the type modules follow Bob.

This plan follows Bob for the four types: `formatAnswer` returns `String(value)`. The per-type goldens use the scalar each type stores, which match today. They do not claim the array or object shapes match. Select types keep today's label lookup, and `multi_select` of `[]` still returns the dash. `single_select` keeps the same array branch it shares today (dash when empty, labels otherwise), so that shared path does not move only onto `multi_select`.

**Parsed-schema snapshots vs licence.** The card asks for a snapshot of the parsed schema. A new snapshot of `thi`, `dhi`, or `mini-cog` would write their prompts into a second file. Mark has not closed the licence question. This plan does not add that snapshot and does not add any new sentence from those instruments. Parse proof for them stays the checks already in `questionnaires.schema.test.ts` (parse succeeds, question count, scoring kind). Fixtures already in the repo stay byte-for-byte.

**ESLint path brackets.** Bob's three file paths are right. A `files` entry written as `questionnaires/[slug]/responses/[responseId].tsx` does not match that file: in this ESLint (flat config, minimatch) `[slug]` is a character class. Verified on this branch and not committed: with Bob's selectors loaded, `eslint` from the repo root and from `packages/types` and `packages/core-ui` reported the current `questionnaires.ts` and `QuestionField.tsx` violations. The same run did not report `[responseId].tsx` until the pattern was `questionnaires/[[]slug]/responses/[[]responseId].tsx`. With that escape, `eslint` from the repo root and from `apps/web` reported the three comparisons at lines 25 and 34. The operator `switch` at `questionnaires.ts:405` was not reported. The implementation uses the escaped pattern. CI lint coverage itself is real; see the craft section.

## What S0 builds

Seven modules under `packages/types/src/schemas/questionnaires/itemTypes/`, one per `QUESTION_TYPES` entry (`questionnaires.ts:5-13`). Each exports:

- `definitionSchema` — the current Zod object, including `type` and the shared question fields, so `questionSchema` (`:118-126`) stays a `z.discriminatedUnion('type', …)` built from those seven schemas.
- `answerSchema(def)` — today's `buildAnswerFieldSchema` arm (`:436-489`).
- `isEmpty(def, answer)` — today's `isAnswerEmpty` (`:429-434`) for that type's values.
- `prune(def, answer)` — returns `answer` (same reference).
- `formatAnswer(def, answer): string` — pure. `def` is required. No React, no DOM.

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
| `formatAnswer` (local) | `apps/web/src/routes/admin/questionnaires/[slug]/responses/[responseId].tsx:22-41` | Same file: `:110` (question from the schema) and `:116` (`byId.get(qid)`, which is undefined when the answer key is not in the schema). The local function stays. When `question` is defined and the value is not `undefined`, `null`, or `''`, it calls the registry. The dash and the missing-question fallback stay in this function. |
| `questionnaireSchema` superRefine show-if and scoring arms | `questionnaires.ts:249-288` and `:315-346` | Every `questionnaireSchema.parse` / `safeParse` / `parseQuestionnaireSchema`. Production callers of `parseQuestionnaireSchema`: `scoring.ts:40` and `:158`, `questionnaireCatalogService.ts:345`, `normalizeQuestionnaireSchemaForRender` at `questionnaires.ts:547`. |

Not edited, and their callers stay as they are:

- `evaluateShowIf` (`:403-416`), including the `answered` line at `:414`. Caller: `visibleQuestions` (`:425`) and `questionnaires.schema.test.ts`.
- `pruneToVisibleAnswers` (`:388-400`). Callers: `validateQuestionnaireAnswers` (`:524`), the schema test, `index.ts:1565`. Per-type `prune` is not called from here.
- `resolveTermValue` (`apps/api/src/services/questionnaires/scoring.ts:56-82`). Caller: `computeDeclarativeScore` at `:106` and `:115`. The `_questionsById` argument stays unused.
- `getCustomRenderer` (`renderers.tsx:13`). Callers: `apps/web/src/routes/admin/questionnaires/[slug]/[version].tsx:53`, `apps/care/src/App.tsx:300`, `apps/apex/src/App.tsx:301`.

`validateResponseForSubmit` (`scoring.ts:21`) and `computeScores` (`scoring.ts:151`) are not edited. They keep calling `validateQuestionnaireAnswers` and `parseQuestionnaireSchema`. Their callers are `questionnaireCatalogService.ts` (`submitTestResponse` at `:229` and `:234`), `guestPacketService.ts:165` and `:177`, and the scoring tests.

## Rulings table

| Ruling | Where it lives now | Named test | Change that makes that test fail |
| --- | --- | --- | --- |
| 1. S0 is not blocked by QVR-50. Do not import, stub, or specify a prefill API. | No questionnaire prefill symbol exists. Show-if is `questionId` only (`questionnaires.ts:36-57`). Score terms are `questionId` only (`:140-146`). `resolveTermValue` reads `answers[term.questionId]` (`scoring.ts:61`). | `s0DoesNotReferencePrefillBindings` | Adding `prefill` to a new item-type module, to `questionnaires.ts`, or to `questionControls.tsx` fails the source scan. |
| 2. Overturned. Do not export `addressablePaths`. | The identifier does not exist. `evaluateShowIf` (`:403-416`) and `resolveTermValue` (`scoring.ts:56-82`) stay on `questionId`. | `itemTypeModulesDoNotExportAddressablePaths` | Adding `addressablePaths` to a type module fails the source scan. The fallback table test (`toEqual([def.id])`) is not written, because the method is not built. |
| 3. `prune` is the identity for all seven types. Do not call it from `validateQuestionnaireAnswers` or `pruneToVisibleAnswers`. | The only prune is `pruneToVisibleAnswers` (`:388-400`), used at `:524`. | `pruneReturnsTheSameAnswer` (one `it` per type) | `expect(prune(def, answer)).toBe(answer)` fails if the module returns a copy or drops a key. A source scan fails if `prune(` appears inside `validateQuestionnaireAnswers` or `pruneToVisibleAnswers`. |
| 4. `isEmpty` matches `isAnswerEmpty`. The registry replaces it on the required checks. `answered` stays. Do not merge them. | `isAnswerEmpty` (`:429-434`) is used at `:509` and `:513`. `answered` is `:414`: `!== undefined && !== null && !== ''`. Whitespace and `[]` are empty for required and answered for show-if. `false` and `0` are not empty. | `requiredBooleanFalseIsPresent`, `requiredNumericZeroIsPresent`, `whitespaceAndEmptyArrayCountAsAnswered` | Treating `false` or `0` as empty fails the required tests. Pointing `answered` at `isEmpty` fails the whitespace / `[]` test. The follow-up is recorded below and is not fixed here. |
| 5. `formatAnswer(def, answer): string` on the types registry. Pure. `def` required. Labels move into the select and boolean modules. The dash and the missing-question fallback stay in the route. | Local `formatAnswer` at `[responseId].tsx:22-41`. Select labels `:25-31`. Boolean labels `:34-36`. Missing question is the `:116` call. | `formatAnswerSingleSelectUsesLabel`, `formatAnswerMultiSelectEmptyArrayIsDash`, `formatAnswerBooleanUsesDeclaredLabels`, `formatAnswerFreeTextReturnsString`, `formatAnswerNumericReturnsString`, `formatAnswerScaleReturnsString`, `formatAnswerDateReturnsString`, `formatAnswerMissingQuestionKeepsFallback` | Select fails if the code is shown instead of the label. `multi_select` of `[]` fails if it stops returning `—`. Boolean fails if `trueLabel` and `falseLabel` are swapped. Each of the four scalars fails if the result is not `String(value)` for that type's scalar. The route test fails if the array `join(', ')` or the `JSON.stringify` branch is removed from the missing-question path. |
| 6. Optional `optionCodes?(def): ReadonlySet<string>` on select types only. It replaces `selectOptionCodes` for show-if and for the scoring-term check. Types without the hook skip the check. `resolveTermValue` is not modified. | `selectOptionCodes` (`:366-371`) feeds `:264` and `:333`. The select `if` is `:325-344`. Boolean `optionWeights` on the all-types fixture are legal (`testAllTypesQuestionnaire.ts` `newsletter` term, `optionWeights` `{ true: 5, false: 0 }`). Runtime precedence is `scoring.ts:69-79`. | `selectTermWithoutOptionWeightsFailsParse`, `selectTermRejectsUnknownWeightKey`, `showIfEqualsRejectsUnknownOptionCode`, `allTypesFixtureParsesAndNewsletterScoreIsUnchanged` | (1) fails if `multi_select` drops the hook, because a select term with no `optionWeights` would then parse. (2) fails if unknown keys are no longer checked against the set. (3) fails if the show-if site stops calling the hook. (4) fails if `boolean` gains the hook or a new rule, because the all-types fixture would fail to parse or the newsletter score would change. |
| 7. ESLint `no-restricted-syntax`, scoped to the three files, bans a `switch` on `.type` and any `===` / `!==` against `.type`. The `rule.operator` switch stays. | The violations are `questionnaires.ts:325`, `:367`, `:437`; `QuestionField.tsx:22`, `:51`; `[responseId].tsx:25`, `:34`. The operator switch is `:405`. `eslint.config.mjs` has no `no-restricted-syntax` block today. | The lint rule itself. Implementation name in the message: `question type switch is banned` / `question type comparison is banned`. | Restoring `if (question.type === 'scale' …)` in `QuestionField.tsx`, or any removed comparison in the three files, fails `pnpm lint`. A comparison on `rule.operator` does not fail it. |
| 8. Golden covers all five fixture files for parse, validate, and score. "Published" means the files in `packages/types/src/fixtures/`, not seed status. Render proof is the type-coverage test plus one generic `QuestionField` render per type from the all-types fixture. Slug renderers are not snapshotted. | Files: `testAllTypesQuestionnaire.ts`, `clinicPersonaQuestionnaire.ts`, `thiQuestionnaire.ts`, `dhiQuestionnaire.ts`, `miniCogQuestionnaire.ts`. Seeds: `1745645100033` (`published`, `is_phi` 0), `1745645100034` (`published`, `is_phi` 0), `1745645100035` (`draft`, `is_phi` 1). | `goldenFixtureParsesValidatesAndScores` (one `it` per fixture file, answers written in the test) plus `questionControlMapMatchesRegisteredTypes` | Deleting a fixture from the table, or changing a score for the inline answers, fails that fixture's `it`. Removing a control from the map, or adding a map key that is not a registered type, fails the coverage test. |
| 8.1 Blackhat. Answer sets are made up in the test. Never copy them from a response, an export, or Noah. | `scoring.test.ts:10-16` already builds THI and DHI answers in the test (`thiAnswers` / `dhiAnswers`). Mini-Cog cases at `:146-176` are inline. | `goldenAnswerTestsDoNotLoadExternalAnswers` | `readFileSync`, `_sandbox`, `_localdata`, or `noah` in the golden test file fails the scan. |
| 8.2 Blackhat. `is_phi` stays 1. The test does not change it or bypass the gate. The golden proves the gated path with the flag on. | The flag is the `workflow_definition.is_phi` column, not a field on the fixture object. Staff read gate: `getResponse` in `apps/api/src/routes/questionnaires.ts:234-237` (`def.isPhi && !p.canAccessPhi` → 403 `phiRestrictedContext`). The router is `requireOperator()` only (`:417`). `postTestResponse` (`:267`) and definition `get` (`:37`) do not check `canAccessPhi`. A types-package parse does not see the flag. | `phiFlaggedDrillDownResponseIsDeniedWithoutPhiAccess` | The test asserts the loaded definition's `isPhi === true` before the request, expects 403 for `canAccessPhi: false`, expects 200 for `canAccessPhi: true`, and asserts `isPhi` is still true after. Flipping the row to `is_phi` 0, or deleting the check at `:234`, makes the 403 assertion fail. |
| 8.3 Blackhat. Scored outputs and snapshots use only synthetic answers and ids. | Score rows are `StoredScore` (`questionnaires.ts:353-358`): `name`, `value`, `band`, optional `subscales`. Existing drill-down expects in `scoring.test.ts:121-176` use the inline answers above. | `drillDownScoreSnapshotHasNoPatientIdentifiers` | The snapshot object is `{ answers, scores }` for the inline answers. A patient id, Noah id, date of birth, or MRN key fails the allowlist. The snapshot does not include the schema document, so it does not reprint prompts. |

## Proof that behavior does not change

Commit 1 adds tests only. They call the public functions that exist today: `questionnaireSchema.safeParse`, `validateQuestionnaireAnswers`, `computeScores`, `evaluateShowIf`, `pruneToVisibleAnswers`. They pass on master, before any registry code. Commit 2 moves the implementation. The same tests stay green.

Tests in commit 1, all of which exist in spirit already and get the gaps filled:

- `questionnaires.schema.test.ts` already parses all five fixtures, rejects a select term without `optionWeights`, rejects an unknown show-if code, and prunes a hidden answer.
- `allTypesFixtureParsesAndNewsletterScoreIsUnchanged` uses the answers already in `scoring.test.ts` (`years_experience: 10`, `satisfaction: 5`, `newsletter: true`). The fixture weights give `5 × 2` plus `10 × 0.5` plus `optionWeights.true = 5`, total 20, band `High` (cutoff `min: 20`). That number is the assertion. Giving `boolean` the `optionCodes` hook makes the fixture fail to parse. Stopping `resolveTermValue` from honoring `optionWeights` makes the total 16.
- `scoring.test.ts` already scores the all-types fixture and the three drill-down fixtures from inline answers (`:121-176`). Those expects are the before-and-after score proof. Do not replace them with a snapshot file.
- `whitespaceAndEmptyArrayCountAsAnswered` and `requiredBooleanFalseIsPresent` / `requiredNumericZeroIsPresent` pass on today's `evaluateShowIf` and `validateQuestionnaireAnswers`. They still pass after the move.
- `pruneToVisibleAnswers` test at `questionnaires.schema.test.ts:289` still drops hidden answers and keeps visible ones. Per-type `prune` is not on this path, so this test passing does not prove the identity helper. That proof is `pruneReturnsTheSameAnswer`, which arrives with the helper in commit 2 and fails if the helper is not the identity.

`formatAnswer` is not exported today, so its goldens cannot pass before the function exists. Commit 2 adds them against the moved function and the route fallback. The scalar cases are taken from the current branches (`String(value)`, label lookup, boolean labels, dash for `[]`). They fail for the changes named in row 5. They are not a regenerated snapshot of a behavior Bob changed (the array/object delta in Open items).

Slug renderer trees are not mounted. `QuestionField` render tests use one question of each type taken from the all-types fixture (platform test copy, not a licensed instrument) and assert the control role that branch renders today: radio for single select, checkbox group for multi select, textarea when `multiline` is set, number input, slider, date input, two radios when boolean is required, one checkbox when it is not. Those assertions pass once the map renders the same elements. Removing the scale effect fails a test that a scale question with `value === undefined` calls `onChange` with `question.min` when not read-only.

## Craft

1. **R1.2.** The item type is domain vocabulary. The module, the Zod schema, `isEmpty`, `answerSchema`, `optionCodes`, and `formatAnswer` live in `@quiver/types`. core-ui holds only the control map.
2. **R1.1.** A type module imports Zod and `isoDateField`. It does not import `apps/` or `packages/core-ui`. `formatAnswer` does not import React or a DOM library.
3. **R1.3.** core-ui already imports `@quiver/types` from this folder (`renderers.tsx:2`, `types.ts:1-7`). R1.3 forbids that import and is aspirational (CRAFT-020). The card puts the control map here. S0 does not open a new package to satisfy R1.3, and it does not add a second copy of the schemas in core-ui.
4. **R3.5.** Each variant's rules live in its module. `questionnaires.ts` indexes the registry by `question.type`. It does not switch on it. The control map is the same pattern for render. Slug renderers are a different discriminant (the questionnaire slug) and stay a separate map.
5. **R3.6.** `questionSchema` is built from a tuple of the seven `definitionSchema`s in `QUESTION_TYPES` order, so a missing schema is a type error. The ESLint rule is the syntactic check on the three files that used to switch. `switch (rule.operator)` at `:405` stays; it is exhaustive on `ShowIfRule` and it never reads `q.type`.
6. **R3.4 and R10.6.** `isEmpty`, `answerSchema`, `prune`, `optionCodes`, and `formatAnswer` are pure. Their tests do not mount Express, the router, or jsdom, except the `QuestionField` render tests, which are the UI requirement.
7. **R5.3 and R5.6.** `questionSchema`, `validateQuestionnaireAnswers`, `QUESTION_TYPES`, and the other names already exported from `index.ts:1553-1588` stay. `formatAnswer` is added there by name, not with `export *` (R5.2). There is one registry. Type modules are not a second public union.
8. **R10.1 and R10.2.** Every row in the rulings table names the edit that turns that test red. The tests assert parse failure, score value, label text, the 403, and the same answer reference. They do not assert that a private helper was called.
9. **R10.4 and R10.5.** No assertion-free test and no snapshot that was pasted from a failing run. Negative cases are in the table: missing `optionWeights`, unknown weight key, unknown show-if code, `canAccessPhi: false` on an `is_phi` 1 definition. A full-schema snapshot of a licensed instrument is refused (open item above); R10.4 would also reject a snapshot whose only job is to match whatever the parser emits.
10. **R10.7.** Golden answers are written in the test. They do not read `_sandbox/`, `_localdata/`, the clock, or the network. Drill-down scores use the inline builders already in `scoring.test.ts`.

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

## Security

Definitions are not PHI. Responses may be. S0 does not add a read or a write of answers, and it does not change `req.audit.log`.

`is_phi` on the seeded definitions:

| Fixture file | Slug | Seed | `is_phi` |
| --- | --- | --- | --- |
| `testAllTypesQuestionnaire.ts` | `test-all-types` | `1745645100033` | 0, status `published` |
| `clinicPersonaQuestionnaire.ts` | `clinic-persona-assess` | `1745645100034` | 0, status `published` |
| `thiQuestionnaire.ts` | `thi` | `1745645100035` | 1, status `draft` |
| `dhiQuestionnaire.ts` | `dhi` | `1745645100035` | 1, status `draft` |
| `miniCogQuestionnaire.ts` | `mini-cog` | `1745645100035` | 1, status `draft` |

The three `is_phi` 1 fixtures may be parse, validate, and score goldens. Answer objects are written in the test. The tests do not set `is_phi` to 0 and do not skip `getResponse`'s check at `questionnaires.ts:234`. Score snapshots carry synthetic answer codes and score numbers only. No new prompt, attribution sentence, or word list is added. The licence question stays with Mark. Existing fixture files are not edited.

`formatAnswer` returns a display string for a value the staff route already renders. It does not log. Audit `details` on that read stay slug, version, `isPhi`, `isTest`, and org (`questionnaires.ts:242-248`), not answer text.

## Coverage

`@quiver/types` already runs `vitest run --coverage` (`packages/types/package.json` `test` script). `packages/types/vitest.config.ts` sets `perFile: true` and 90 for statements, branches, functions, and lines. The include list is only `src/marketingListName.ts`.

Add the new item-type modules, and the registry file that composes them, to that include list. Do not remove `marketingListName.ts`. Do not lower a threshold. Do not put `questionnaires.ts` on the include list: the ruling's 90% bar is the registry modules, and turning the gate on for the whole existing file would fail on branches S0 does not claim to cover. `packages/core-ui` coverage stays on `bullseye-chart.tsx`. The control-map test is a normal vitest, not a new coverage include.

## Out of scope

QVR-54 and later slices. Prefill bindings (QVR-50). New item types. Editing slug renderers. Changing `resolveTermValue`. Merging `isEmpty` with `answered`. Publishing the draft instruments. Any new text from THI, DHI, or Mini-Cog.
