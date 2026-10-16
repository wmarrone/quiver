# QVR-53 open questions

Plan only. No application code in this change.

Rulings are in [qvr_53_lebron_rulings.md](qvr_53_lebron_rulings.md) and [qvr_53_bob_rulings.md](qvr_53_bob_rulings.md). The build contract is [qvr_53.plan.md](qvr_53.plan.md). This file is the question list those rulings answer.

Checked against master `32d54ea4` (merge of PR #24). The card's basis commit is `8fc48def`. `git diff 8fc48def..32d54ea4` is empty for `packages/types/src/schemas/questionnaires.ts`, `packages/core-ui/src/components/questionnaire/QuestionField.tsx`, `packages/core-ui/src/components/questionnaire/renderers.tsx`, `apps/web/src/routes/admin/questionnaires/`, and `apps/api/src/services/questionnaires/scoring.ts`. The line numbers below are the current file.

Step 2 (`.cursor/plans/qvr_53.plan.md`) waits on answers to the questions below.

## QVR-50 does not block the work inside S0

Linear shows QVR-53 blocked by QVR-50 (questionnaire prefill bindings, not planned yet). The direction of that relation is unconfirmed.

Nothing in S0 depends on prefill bindings.

- The card says **Dependencies. None.** Slice order is S0 QVR-53, then S1 QVR-54, and QVR-50 is S7, after S0.
- There is no questionnaire prefill module, column, or binding type. A repo search for prefill hits operational forms and an OIDC login hint, not questionnaires.
- `showIf` addresses `questionId` only (`packages/types/src/schemas/questionnaires.ts:36-57`). Scoring terms address `questionId` only (`:140-146`). `resolveTermValue` reads `answers[term.questionId]` and never a path (`apps/api/src/services/questionnaires/scoring.ts:56-61`).
- The only S0 mention of prefill is the parenthetical on `addressablePaths(def)`: "for showIf, scoring, prefill" (card requirement 1). That names a later consumer. The function, if S0 exports it, is a pure function of the question definition. It does not need QVR-50 to exist.

This plan will not import, stub, wait on, or specify a prefill-binding API. Question 2 asks what `addressablePaths` returns. Whatever the answer, the implementation stays inside the item-type module and does not call prefill code.

**Question 1.** Is Linear's arrow reversed or stale, so that QVR-50 depends on QVR-53 (or neither blocks the other), matching the card? S0 will not be planned as blocked on prefill bindings either way.

## Questions the card leaves open

**Question 2. What does `addressablePaths(def)` return, and who calls it in S0?**

No path type, caller, or test exists. Show-if option checks use `selectOptionCodes` (`questionnaires.ts:264-286`, helper `:366-371`). Scoring term checks use the same helper (`:325-344`). Both key off `questionId`.

Changing `evaluateShowIf` (`:403-416`) or `resolveTermValue` (`scoring.ts:56-82`) to walk paths would change behavior. The card forbids a behavior change.

For these seven types, is the result a single path equal to the question id (or one empty relative path)? Does S0 only export the function, and leave show-if and score evaluation on `questionId`?

**Question 3. What does `prune(def, answer)` do, and who calls it?**

`pruneToVisibleAnswers` (`questionnaires.ts:388-400`) drops answers whose question is hidden. `validateQuestionnaireAnswers` returns that object (`:524`). There is no per-answer prune.

Calling a new per-type prune from validation would change stored answers. For these seven types, is `prune` the identity function, and does it stay unwired from `validateQuestionnaireAnswers` and `pruneToVisibleAnswers`?

**Question 4. Must `isEmpty(def, answer)` copy `isAnswerEmpty`, and stay off the `answered` operator?**

`isAnswerEmpty` (`questionnaires.ts:429-434`) is type-blind. It treats `undefined`, `null`, a trim-empty string, and `[]` as empty. `false` and `0` are not empty. Required checks use it (`:509-513`).

The `answered` operator (`:414`) is a different predicate: `answer !== undefined && answer !== null && answer !== ''`. A whitespace-only string and an empty array count as answered, and they count as empty for `isAnswerEmpty`.

Requirement 1 asks for `isEmpty(def, answer)`. Merging the two predicates, or treating `false` or `0` as empty, changes submit and show-if.

Must each of the seven `isEmpty` implementations match `isAnswerEmpty` for that type's values, and must `answered` stay on line 414?

**Question 5. Where does `formatAnswer` live, and what serves a missing question?**

Requirement 1 lists `definitionSchema`, `answerSchema(def)`, `isEmpty(def, answer)`, `addressablePaths(def)`, and `prune(def, answer)`. It does not list `formatAnswer`. Requirement 3 says the staff view uses a registry `formatAnswer(def, answer)`.

Today `formatAnswer` is local to `apps/web/src/routes/admin/questionnaires/[slug]/responses/[responseId].tsx:22-41`. Select labels are `:25-31`. Boolean labels are `:34-36`. `free_text`, `numeric`, `scale`, and `date` fall through to `String(value)` (`:40`). When the answer's question is not in the loaded schema, the route calls `formatAnswer(byId.get(qid), value)` (`:116`) and the `question` argument is undefined. Lines 38-40 then format an array, an object, or any other value. A registry method that requires `def` cannot take that call.

Is `formatAnswer` an additional method on the `@quiver/types` registry (a string, no React), with the undefined-question fallback staying in the route?

**Question 6. Which scoring code starts using the registry?**

The scope line says API validation and scoring consume the registry. The citation `questionnaires.ts:315-345` is schema `superRefine`. The type branch is an `if` at `:325-344`, not a switch. It requires `optionWeights` only for `single_select` and `multi_select`.

`resolveTermValue` (`scoring.ts:56-82`) never reads `question.type`. Its question map is `_questionsById` and is unused. If `optionWeights` is present it returns before the number and boolean branches (`:69-79`). The published all-types fixture relies on that: the `newsletter` boolean term sets `optionWeights: { true: 5, false: 0 }` (`packages/types/src/fixtures/testAllTypesQuestionnaire.ts:157-160`). Schema validation does not require `optionWeights` on a boolean.

Does S0 move only the select check (`questionnaires.ts:325-344`) behind the type module, and leave `resolveTermValue` behavior unchanged? A per-type rule that rejected boolean `optionWeights`, or that required them for `scale` or `numeric`, would change which schemas parse and which scores come out.

**Question 7. Does the "no switch" gate also fail on `if (question.type === …)`?**

The done-when line asks for a test or lint that no `switch` on question type remains in `questionnaires.ts`, `QuestionField.tsx`, or `[responseId].tsx`.

Type branches that exist today:

| Site | Form | Lines |
| --- | --- | --- |
| `buildAnswerFieldSchema` | `switch (question.type)` | `questionnaires.ts:437-489` |
| `renderControl` | `switch (question.type)` | `QuestionField.tsx:51-193` |
| Scoring term check | `if (q.type === 'single_select' \|\| q.type === 'multi_select')` | `questionnaires.ts:325-344` |
| `selectOptionCodes` | same `if` | `questionnaires.ts:366-371` |
| Staff `formatAnswer` | two `if`s on `question.type` | `[responseId].tsx:25-36` |
| Scale default | `if (question.type === 'scale' && value === undefined)` then `onChange(question.min)` | `QuestionField.tsx:20-25` |

The card's `QuestionField.tsx:51-162` stops where `case 'boolean'` begins (`:162`). The boolean branch runs through `:193`: required questions render two radios; optional questions render one checkbox. That split is part of switch #2.

`evaluateShowIf` switches on `rule.operator` (`questionnaires.ts:405`), not on question type.

Does the gate also fail on `q.type` / `question.type` comparisons in those three files, so `selectOptionCodes`, the scoring `if`, both staff `if`s, and the scale default move with the switches? A switch-only gate leaves those `if`s, and later item types would still edit them.

**Question 8. Which fixtures are in the golden, and what does "renders" mean?**

Acceptance says every published fixture in `packages/types/src/fixtures/*` parses, validates, renders, and scores identically. The parenthetical snapshots are parsed schema, answer validation, and score output. It does not name a render snapshot. A separate done-when line asks a staff display golden for the seven types.

Seed status, from the migrations:

| Fixture | Seed status | `is_phi` | Renderer |
| --- | --- | --- | --- |
| `testAllTypesQuestionnaire.ts` | `published` | `0` | Generic `QuestionnaireRunner` / `QuestionField` |
| `clinicPersonaQuestionnaire.ts` | `published` | `0` | Slug renderer `ClinicPersonaRenderer` |
| `thiQuestionnaire.ts`, `dhiQuestionnaire.ts`, `miniCogQuestionnaire.ts` | `draft` | `1` | THI and DHI use the generic runner. Mini-Cog uses `MiniCogRenderer` |

Citations: `apps/api/src/migrations/1745645100033-QuestionnaireCoreAndTestQuestionnaire.ts:81-82`, `1745645100034-ClinicPersonaAssessment.ts:35-36`, `1745645100035-LaunchDrillDownQuestionnaires.ts:69-70`. Neither custom renderer imports `QuestionField`. The card's non-goal keeps slug renderers (`packages/core-ui/src/components/questionnaire/renderers.tsx:7-15`) as whole-form overrides.

Is the golden the two catalog-published fixtures, or all five files under that directory? Does "renders" mean a DOM snapshot? A render golden of clinic persona or Mini-Cog would snapshot components this slice does not change.

## Checked, and not a question

- The seven types are `QUESTION_TYPES` (`questionnaires.ts:5-13`). The definition union is `questionSchema` (`:118-126`). `schemaVersion` is `z.literal(1)` (`:222`).
- `buildAnswerFieldSchema` is the switch at `:436-489`. `isAnswerEmpty` is `:429`. Those citations match the card.
- `renderers.tsx:7-15` is the slug map (`clinic-persona-assess`, `mini-cog`). S0 does not add item types to it.
- Guest, Care, and Apex render through `QuestionnaireRunner` and `getCustomRenderer` (`apps/care/src/App.tsx`, `apps/apex/src/App.tsx`, `apps/web/src/routes/admin/questionnaires/[slug]/[version].tsx`). They do not have a second question-type switch.
- `packages/core-ui` already imports `@quiver/types` from the questionnaire folder (`renderers.tsx:2`, `types.ts:1-7`). Engineering standard R1.3 says core-ui must not import types; that rule is aspirational (CRAFT-020) and this folder already violates it. The card puts the `type → component` map in core-ui. S0 follows the card and the existing folder. It does not add a new package to satisfy R1.3.
- `@quiver/types` coverage is per-file 90% and the include list is only `src/marketingListName.ts` (`packages/types/vitest.config.ts:8-16`). The card's 90% bar on registry modules means adding those files to that include list, not lowering the threshold.
