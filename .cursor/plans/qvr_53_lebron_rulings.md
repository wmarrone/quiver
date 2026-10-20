# QVR-53 S0 rulings: open questions 1-8 (PR 28)

Checked against master 32d54ea4 and the QVR-53 card (brief rev 2). I spot-checked these citations and they match: questionnaires.ts 325-344, 366-371, 388-400, 403-416, 429-434, and [responseId].tsx 24-44 and 116. Items marked PROVISIONAL wait on Bob (craft) or Blackhat (PHI).

1. **QVR-50 relation. Ruling: S0 is not blocked by QVR-50.** The card says "Dependencies. None", and QVR-50 is S7. Linear now shows QVR-50 as *related* to QVR-53, not blocking it, so it looks like the arrow was already changed. Mark has been asked to confirm, and LeBron will not edit it. Plan S0 now. Do not import, stub or specify any prefill API.

2. **addressablePaths(def). Ruling: export it only, for all seven types. Each returns one path equal to the question id, `[def.id]`.** There are no callers in S0. evaluateShowIf, selectOptionCodes and resolveTermValue stay keyed on questionId. Unit-test the return value only. Bob can rule on the exact path type, a string array or a branded type. *PROVISIONAL on shape (Bob).*

3. **prune(def, answer). Ruling: identity for all seven types (returns `answer` unchanged).** Do not wire it into validateQuestionnaireAnswers or pruneToVisibleAnswers. Stored answers must not change. Add one unit test per type.

4. **isEmpty vs 'answered'. Ruling: each type's isEmpty matches isAnswerEmpty exactly for that type's values.** That means undefined, null, a trim-empty string and [] are empty, and false and 0 are not. The registry dispatch replaces isAnswerEmpty for the required checks. The 'answered' operator in evaluateShowIf (line 414) is unchanged, so whitespace-only strings and [] still count as answered for show-if. Do not merge the two predicates; that would change behavior. The inconsistency is real, so log it as a follow-up card and do not fix it in S0.

5. **formatAnswer. Ruling: an extra registry method `formatAnswer(def, answer): string` in @quiver/types.** It is pure, with no React. It is required by card requirement 3, even though requirement 1's list leaves it out. The route keeps the generic pre-dispatch logic: the empty dash for undefined/null/'', and the fallback when the question is missing from the schema (array join, JSON for objects, String). The select labels and boolean labels move into those types' modules. For free_text, numeric, scale and date, it returns String(value). The golden must show identical output for all seven types, including empty arrays on select. *PROVISIONAL on placement (Bob).*

6. **Scoring. Ruling: only the schema-level select check (questionnaires.ts 325-344, plus selectOptionCodes) moves behind the type module.** For example, an optional per-type `validateScoringTerm` or `optionCodes` hook that only select types implement. resolveTermValue stays byte-for-byte in behavior: optionWeights take precedence, and boolean optionWeights stay allowed (the all-types fixture relies on them). Do not add new rules for boolean, scale or numeric. *PROVISIONAL on hook shape (Bob).*

7. **No-switch gate. Ruling: yes, the gate also fails on `q.type ===` / `question.type ===` comparisons in questionnaires.ts, QuestionField.tsx and [responseId].tsx.** So selectOptionCodes, the scoring `if`, both staff `if`s and the scale default (QuestionField 20-25) all move to the registry or map. The boolean renderer branch moves in full (through line 193, including the required-radio vs optional-checkbox split). The switch on rule.operator in evaluateShowIf is out of scope. The test can be a source-scan or a lint rule; Bob picks the mechanism. *PROVISIONAL on gate scope and mechanism (Bob).*

8. **Fixtures. Ruling: the golden covers all five fixture files for parse, validate and score snapshots.** "Published" here means files in the fixtures directory, not seed status. They hold structure and definitions only, with no answer data. Any golden answer sets are synthetic and written in the test. "Renders" does not mean a DOM snapshot of slug renderers (ClinicPersona, Mini-Cog), because S0 doesn't touch them. Render coverage is the type-coverage test plus a generic QuestionField render snapshot per type, using the all-types fixture. If Blackhat rules THI, DHI or Mini-Cog out, the golden falls back to the two is_phi=0 fixtures plus a synthetic schema. *PROVISIONAL (Blackhat).*

Also: when 90% coverage is required on registry modules, add those modules to the @quiver/types vitest include list. Do not lower the threshold. That matches the builder's note.

## Provisional items
- 2, 5, 6, 7: pending Crazy Uncle Bob (craft).
- 8: pending Blackhat (PHI fixtures).
- 1, 3, 4: final.

## Questions for the agents (not sent, because this executor can't message agents; the parent should send them)

**To Crazy Uncle Bob:**
"QVR-53 S0 (PR 28) craft rulings, please. (a) Return type of addressablePaths(def): `string[]` of `[def.id]`, or a branded path type? There are no S0 callers. (b) formatAnswer(def, answer): string as a registry method in @quiver/types, with the missing-question fallback left in the [responseId] route. OK? (c) The scoring select check becomes an optional per-type hook (e.g. optionCodes/validateScoringTerm) that only select types implement, and resolveTermValue is untouched. Your preferred shape? (d) The no-switch gate also fails on `q.type ===` comparisons in questionnaires.ts, QuestionField.tsx and [responseId].tsx, using a source-scan test or a lint rule. Which one? Is excluding the switch on rule.operator right?"

**To Blackhat:**
"QVR-53 S0 golden tests. The thi, dhi and miniCog questionnaire fixture files are seeded as draft with is_phi=1. They contain questionnaire definitions only, no patient answers. Can they be used as parse, validate and score golden fixtures? Answer sets would be synthetic, written in the test. Or must the golden use only the two is_phi=0 fixtures plus synthetic schemas?"
