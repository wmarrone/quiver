# QVR-53 S0 (quiver PR 28): Crazy Uncle Bob craft rulings

Read in full at master 32d54ea4: packages/types/src/schemas/questionnaires.ts, apps/api/src/services/questionnaires/scoring.ts, apps/web/src/routes/admin/questionnaires/[slug]/responses/[responseId].tsx, eslint.config.mjs; plan .cursor/plans/qvr_53_open_questions.md (PR 28). Nit: on master the plan's questionnaires.ts citations are off by ~2 lines (scoring if = 327-346, selectOptionCodes = 368-373, evaluateShowIf = 405-418, isAnswerEmpty = 431-436). The builder should re-cite these.

## (a) addressablePaths: don't build it in S0 (overturns LeBron #2)
No callers. evaluateShowIf (questionnaires.ts:405-418) and resolveTermValue (scoring.ts:56-82) key on questionId, and the plan already forbids changing them. A method that returns [def.id] for all seven types and is tested only against itself is speculative API, so leave it off the interface. If the card owner insists that requirement 1 is literal, the fallback is `readonly string[]` with no brand. Brand it in the slice that adds the first non-id path (S7 prefill) or a second consumer.
Failing test (fallback only): one table test per type, `expect(addressablePaths(def)).toEqual([def.id])`. It fails if an implementation returns [] or a path that isn't the id.

## (b) formatAnswer(def, answer): string in @quiver/types: OK (confirms #5)
Conditions: pure, no React or DOM imports, def required (not optional). The route keeps the pre-dispatch dash and the fallback for a question missing from the schema ([responseId].tsx:22-41 and the byId.get(qid) call in the answers-only branch). Select labels (:25-31) and boolean labels (:34-36) move into the type modules.
Failing tests: a per-type golden. select fails if the code is shown instead of the label. multi_select fails if [] stops returning the dash. boolean fails if trueLabel and falseLabel are swapped. free_text, numeric, scale and date fail if they stop returning String(v). A route test for the missing-question path fails if the array join or JSON fallback is removed.

## (c) Scoring select check: an `optionCodes?(def): ReadonlySet<string>` hook (partly overturns my "validateScoringSelect" leaning)
Evidence: selectOptionCodes (questionnaires.ts:368-373) feeds two callers, the showIf option check (:266-288) and the scoring term check (:327-346). A scoring-only validate hook would still leave a type comparison in selectOptionCodes for the showIf caller. One data hook, implemented only by single_select and multi_select, replaces both. The superRefine keeps the generic rule: when `registry[q.type].optionCodes` exists, optionWeights is required and its keys must be in the set. Types without the hook skip the check, so boolean optionWeights stay legal (fixture newsletter term). resolveTermValue is not modified.
Failing tests: (1) a select term without optionWeights must fail to parse. It passes if multi_select's hook is dropped. (2) A select term with an unknown weight key must fail to parse. (3) A showIf `equals` with an unknown option code must fail to parse. (4) The all-types fixture must parse, and the newsletter score snapshot must be unchanged. This fails if boolean gains the hook or a rule.

## (d) Gate: an ESLint no-restricted-syntax rule, file-scoped (confirms #7 scope)
eslint.config.mjs is flat config with no existing no-restricted-syntax rule (repo search returns 0 hits), so add one block scoped to the three files:
- `SwitchStatement[discriminant.property.name='type']`
- `BinaryExpression[operator=/^[!=]==$/][left.property.name='type']` and the mirror `[right.property.name='type']`

These don't match `s.kind`, `provenance.kind`, `rule.operator` or `typeof x === ...`. Condition: the PR must show that CI lint actually covers packages/types, packages/core-ui and apps/web (prove it with a planted violation in the PR description). If CI doesn't lint one of those paths, use a vitest source-scan in packages/types with the same patterns instead.
Show-if: leaving the switch on rule.operator (questionnaires.ts:407) out of scope is correct. Operators are a separate axis, and it never reads q.type.
Failing test: re-adding `if (question.type === 'scale' ...)` in QuestionField.tsx, or any of the removed ifs, fails lint.

Security: none raised. Fixture PHI (#8) remains Blackhat's call.
