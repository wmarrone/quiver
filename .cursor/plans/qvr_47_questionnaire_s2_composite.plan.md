---
name: QVR-47 composite fields
overview: "S2 adds the composite item type, sibling showIf on sub-fields, and allowOther on selects. One questionnaire format. Answers stay flat qid.sub keys. One in-order walk drops hidden answers on the real submit routes. No grid and no repeating group. Plan only."
todos:
  - id: registry
    content: Add the composite type module and allowOther on select options, emitting qid.sub paths
    status: pending
  - id: server-prune
    content: One in-order walk drops hidden sub-fields and enforces X.5 limits on test-response and guest submit
    status: pending
  - id: render
    content: Render sub-fields and the specify box through the shared control map, with a label per control
    status: pending
  - id: staff-rows
    content: Show each stored sub-field on the response detail as text, using the sub-field prompt
    status: pending
isProject: false
---

# QVR-47 Questionnaire S2: composite and conditional detail fields (plan only)

No application code in this change. S2 adds one item type, `composite`, and an `allowOther` flag on select options. It does not add a column, a migration, a feature key, or a second schema.

Checked against `origin/master` `ce19c040ef8a52cefb313d810da1c3e2ac04ebc7`. Every file:line below is that SHA. S0 has landed (`078bba5d`). S1 has not. S0's plan is on master via [PR 28](https://github.com/arrow-audiology/quiver/pull/28). S1's plan is [PR 46](https://github.com/arrow-audiology/quiver/pull/46), head `a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a`. The plan file name is unchanged. This plan links to both. It does not restate them.

The build waits for PR 46 to merge. The QVR-54 links and decision numbers below are that head. If PR 46 moves past `a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a` before the build, re-check every link and every S1 decision number against the merged file before writing code.

S2 is built on these seams:

- [What S0 builds](qvr_53.plan.md#what-s0-builds) — one module per item type. `prune` on the seven types stays the identity ([rulings table](qvr_53.plan.md#rulings-table) row 3).
- [Bob (a)](qvr_53_bob_rulings.md) — `addressablePaths` is branded in the slice that has a second consumer. S1 is that slice.
- [What S1 builds](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#what-s1-builds) — one format, `schemaVersion` stays literal `1`, flat path keys, `AnswerPath`.
- [Answer paths](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#answer-paths) — grammar `qid`, `qid.sub`, `qid.row.col`, prior-only `isPriorAddressablePath`, reserved names.
- [showIf, scoring, validation](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#showif-scoring-validation) — rules read `path`, `omitHiddenAnswers` calls registry `prune`, unknown keys are one `_unknown` error.
- [Decision ledger](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger) — S1 D4 flat keys, S1 D5 the seven types return `[id]`, S1 D10 `omitHiddenAnswers`, S1 D11 reserved ids, S1 D12 duplicate codes and the 4000-character cap, S1 D13 messages do not echo answers, S1 D14 a score term path must be addressable.
- [S1 out of scope](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#out-of-scope) — new item types belong to S2.
- [S1 deploy](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#deploy) — S1 D18: S1 code and the S1 D17 migration ship together. The rolling-deploy window is accepted. No flag and no web-before-API hold. S2 ships after that release.

S1 moves showIf onto `path` and adds `omitHiddenAnswers`. S2 edits those post-S1 seams. The implementation re-cites after S1 lands. There is no `schemaVersion` union anywhere in this slice, including inside `validateCompositeFields` and the question walk.

S0 ruling 1 still holds. This plan does not import, stub, or specify a prefill API. Red-flag evaluation and the S3 row grid are later consumers of `addressablePaths`. They are not built here.

## PM rulings

LeBron confirmed the three defaults on October 19. They are closed. The one-option limit applies to every select on the one format.

1. **`allowOther` is a flag on an option.** At most one option per select. No invented option code. This replaces the card's "flag on the select" wording. The flag is not a question-level boolean. D1. C8, C9, C13, and C14.
2. **Onset stores the branch `mode` selects and drops the hidden one.** Sending both value keys is not a 422. C11 and C12 assert that `onset.event` is absent when `onset.mode` is `years`, and that the status is success. A missing `mode`, or a missing visible required value, is still a 422 (C36, C41). D2.
3. **Answers are stored and shown exactly as typed.** Formula neutralization happens only in `questionnaireCsvCell`, which has no callers in this slice. The first questionnaire CSV export is QVR-96, "Questionnaire CSV export: first export must use questionnaireCsvCell". D12. C20 and C32.

## Render audit

Care and Apex do not need a screen of their own.

- `apps/care/src/App.tsx:300-301` and `apps/apex/src/App.tsx:301-302` render `getCustomRenderer(slug) ?? QuestionnaireRunner`.
- The slug map (`packages/core-ui/src/components/questionnaire/renderers.tsx:7-15`) is `clinic-persona-assess` and `mini-cog` only. Those two stay on the S0 list of files this slice does not edit.
- There is no second question-type switch under `apps/care` or `apps/apex`.

Composite and `allowOther` land in `@quiver/core-ui` (`CompositeFields` and the select controls). Web, Care, and Apex pick them up by shipping that package. This slice does not add a file under `apps/care` or `apps/apex`.

The staff response table is a different surface. It prints `response.answers[q.id]` (`apps/web/src/routes/admin/questionnaires/[slug]/responses/[responseId].tsx:90`). A flat `qid.sub` key would miss that row. The fallback at `:93-97` lists raw keys only when the question list is empty. S2 teaches the table to walk `addressablePaths`.

## What S2 builds

`composite` joins the one question union. `QUESTION_TYPES` (`packages/types/src/schemas/questionnaires.ts:36-44`) and `questionSchema` (`:83`) gain that arm. `schemaVersion` stays `z.literal(1)` (`:179`). It does not become a union. A document whose `schemaVersion` is anything else fails parse. A document whose question `type` is `composite` parses when the rest of the document parses.

A composite definition:

- The question fields already on `questionBaseSchema` (`packages/types/src/schemas/questionnaires/itemTypes/shared.ts:64-71`): `id`, `prompt`, `helpText`, `required`, `sectionId`, `order`, and an optional question-level `showIf`.
- `subFields`: two to twenty entries. Each entry is one of the seven S0 types. It has `id`, `prompt`, `required`, the type's own constraints, and an optional `showIf`. It has no `sectionId` and no `order`. Array order is the order. A sub-field `id` is one path segment: `^[a-z][a-z0-9_]{0,63}$`, at most 64 characters, no dot. That is the same segment S1 already uses for a path. A dotted id would make `qid.sub.extra`, which is the three-segment shape S3 uses for `qid.row.col`.
- A sub-field `type` of `composite` fails parse. Repeating groups and structured address or phone types stay out (card non-goals).

The three shapes the card names are ordinary composites. There is no either/or type and no unit type.

| Shape | Sub-fields | Visibility |
| --- | --- | --- |
| Ear surgery | `had` boolean, `details` free text | `details.showIf` is `{ operator: 'equals', path: '<qid>.had', value: true }` |
| Number + unit | `value` numeric, `unit` single select | Both stay visible. Both are stored. |
| Onset | `mode` single select (`years`, `event`), `years` numeric, `event` free text | `years` shows when `mode` equals `years`. `event` shows when `mode` equals `event`. |

Bob asked for a stated onset shape so scoring does not guess. The stored shape is flat, because [S1 D4](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger) forbids a nested answer object. For question id `onset` the keys are `onset.mode`, `onset.years`, and `onset.event`. There is no answer at `onset`. A nested object submitted at `onset` is an unknown key.

### Paths

`addressablePaths` on a composite returns one stored `AnswerPath` per sub-field, in array order: `parseAnswerPath(qid + '.' + sub.id)`. It does not return the question id. The question id has no value, and a submitted value at that key is an unknown key. [S1 A29](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#tests-in-tests-out) replaces the S0 scan that banned this export. The composite module exports `addressablePaths` the same way the seven modules will.

The prior-path list is a different list. [S1](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#answer-paths) attaches a question-level `showIf` at the question id and treats that id as the first path. For a composite, `priorPaths(def)` is:

1. `parseAnswerPath(qid)`, the attachment point. Not a stored key.
2. Each sub-field path, in `subFields` array order. These are the same paths `addressablePaths` returns.

For the seven scalar types, `priorPaths` is `addressablePaths`, which is already `[id]` ([S1 D5](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger)). `isPriorAddressablePath` walks `priorPaths`. A question-level rule on a composite is attached at index 0. Every own sub-field is later in that list, so the rule cannot target `qid.had`, `qid.years`, or any other own sub-field. A sub-field rule is attached at that sub-field's index. It may target an earlier sibling or a path on an earlier question. A later sibling, the same path, or a later question fails parse. An attachment path that is missing from `priorPaths` fails closed (the rule is rejected). Omitting `qid` from the composite list, and then treating a same-question path as prior because the attachment index is missing, would let the question-level rule see its own sub-fields. C31 is that guard.

Sub-field `showIf` uses the one rule (`path`, plus `not_equals`). The stored path is absolute (`onset.mode`, not `mode`). A `questionId` rule on a sub-field fails parse.

`parseAnswerPath` rejects `constructor`, `prototype`, and `__proto__`. [S1 D11](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger) rejects those names in any path segment, including a question id and a sub-field id such as `q1.constructor`. [S1 A40](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#tests-in-tests-out) is that guard. C26 cites S1 D11 for a sub-field id. This slice does not keep a parser that accepts those names.

Duplicate sub-field ids inside one composite fail parse. Question ids stay unique (`questionnaires.ts:191-198`). A sub-field path cannot collide with a question id, because question ids contain no dot.

The shared validator is `validateCompositeFields(def, raw, prefix, accepted)` in the composite module. `accepted` is the accepted-so-far map. Show-if reads that map. `raw` is only the source of values for steps that pass. S2 calls it with `prefix = def.id`, so the paths are `qid.sub`. The same function accepts another prefix. S3 will call it once per row with `prefix = qid.row` and get `qid.row.col`. S2 does not register a grid type and does not read a `rows` property.

Sibling `showIf` paths are stored absolute, so schema parse and `isPriorAddressablePath` see `onset.mode`. That absolute path would miss the row when S3 reuses the validator under `visit.row1`. `rebaseShowIfPath(path, def, prefix)` runs inside the validator before the answer is read:

- When `prefix === def.id`, the path is unchanged.
- When `path` is `def.id`, or `path` starts with `def.id + '.'`, that leading question id is replaced with `prefix`. `onset.mode` under prefix `visit.row1` is read at `visit.row1.mode`.
- Any other path is unchanged. A rule that points at an earlier question stays on that question's key, and the value is taken from `accepted`, not from `raw`.

Stored answer keys use the same prefix: the validator looks for `prefix + '.' + sub.id` on `raw` only after the step has passed. C17 sends a decoy at the unrebased `onset.mode` so a validator that forgets the rebase keeps the hidden sub-field. C17 also puts `prior.choice` only on `raw`, not on `accepted`, so a validator that reads the raw map for an earlier question keeps a sub-field that should be hidden.

### allowOther

On a `single_select` or `multi_select`, at most one option may set `allowOther: true`. Zero is valid. Two fails parse. The one option schema (`shared.ts:15-18`) gains the optional boolean. D5 keeps the flag off a select that is itself a composite sub-field. Bob justified D5. The workaround is a free-text sibling whose `showIf` is the select sub-field equals the author's `other` code. That sibling is an ordinary sub-field (`qid.source_note`), not an `allowOther` path.

The select answer stays at `qid` (a code, or an array of codes). The specify text is `qid.other`. `addressablePaths` returns `[qid]` when no option sets the flag, and `[qid, qid.other]` when one does. `optionCodes` stays the author's set. Scoring `optionWeights` is required on the select path only. The `qid.other` path is free text: it does not require `optionWeights`, and a weight key is not checked against it.

The visible specify chrome is the English string `Please specify`. There is no i18n catalog in `apps/` (no `useTranslation` or `react-intl`). Author prompts still come from the schema. The accessible name is the question prompt, the option label, and `Please specify`, in that order (`How did you hear about us, Other, Please specify`). Two selects that both label an option `Other` stay distinct because the question prompt is in the name. Fixed chrome stays English, matching the runner's current copy.

When the flagged code is the select's accepted visible value (`===` for single select, `includes` for multi select, the same split as [S1 D3](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger)), the text is visible and required. When it is not, the text is hidden. The Other step runs in the same ordered walk, immediately after that select, before the next question. A later rule cannot see `qid.other` unless that step accepted it.

### Visibility

One function decides visibility for every form. `visibleAnswersInOrder(steps, raw, accepted)` lives in `@quiver/types` (`packages/types/src/schemas/questionnaires/visibleAnswers.ts`). It walks `steps` in the order given. Each step calls `evaluateShowIf` with the accepted map. The operator switch stays in `evaluateShowIf`. Today that function reads `answers[rule.questionId]` (`questionnaires.ts:354`). S1 changes the rule field to `path` and keeps the signature `(rule, answers)`. S2's change is which map is passed. The raw map is never passed.

`accepted` is the accepted-so-far map. Callers that have no earlier answers pass `{}`.

Return contract:

- `answers` is the merged map. Keys already in `accepted` stay. A hidden submitted key is absent. A visible key is copied from `raw` only when `raw` has that own key.
- `visiblePaths` lists every step of this call that passed, including a required path with no submitted value. It does not repeat paths that were already in `accepted`.

A step that fails is not added to either result, so a later rule cannot see it.

`acceptVisibleAnswers(schema, raw)` is the one question-order pass. It starts from `{}` and walks questions in `order`. It does not call `visibleQuestions` (`questionnaires.ts:369-378`). That function passes the raw map into `evaluateShowIf` (`:375`) and is the leak QVR-95 names. Bob reviewed the same leak at `questionnaires.ts:417-427` on `7604305b`. This slice does not leave that function on the submit path or the runner.

For each question, in order:

1. The question-level rule is one step, judged against the accepted-so-far map. If it fails, the question contributes no keys. A hidden composite copies no sub-field key, and a missing required sub-field is not an error.
2. If the question is a visible composite, its sub-field steps run immediately, before the next question. `validateCompositeFields(def, raw, def.id, accepted)` rebases each sub-field path, builds the steps in `subFields` order, calls `visibleAnswersInOrder`, and returns that contract. The pass replaces `accepted` with the returned `answers` before the next question. A sub-field rule whose path is an earlier question reads that key from `accepted`. If the earlier question was hidden, the key is absent and the sub-field stays hidden. The pass does not read that key from `raw`.
3. If the question is a visible scalar, its step copies `raw[qid]` when that own key exists. When the select's accepted value is the flagged `allowOther` code, the `qid.other` step runs next and is merged before the next question. Otherwise `qid.other` is not accepted.

`omitHiddenAnswers` ([S1 D10](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger)) is `acceptVisibleAnswers(schema, raw).answers`. `pruneToVisibleAnswers` (`questionnaires.ts:338-350`) delegates to it. `validateQuestionnaireAnswers` (`:387-412`) calls the same pass and then checks required and types on the accepted map only. Neither function contains the text `prune(`. The S0 scan (`s0Boundary.source.test.ts:69-72`) stays green. Scalar `prune` is called from `omitHiddenAnswers` for a visible scalar, after that step has passed.

Drift from S1 D10. S1 D10 says `omitHiddenAnswers` calls each visible type's `prune`. Composite visibility does not. It runs inside the in-order pass, at that question, through `validateCompositeFields`, instead of a later `prune(def, raw)`. Blackhat B1 (`3e900eff-5358-467f-b31e-0a376ad3da48`) is the reason. A later prune either lets a hidden answer through or misses a key already accepted.

`validateCompositeFields` is also the renderer entry. `CompositeFields` calls it and mounts `visiblePaths` only. It does not evaluate `showIf` on `raw`. The runner (`QuestionnaireRunner.tsx:36`) today sets `visible` from `visibleQuestions(safeSchema, answers)`. S2 sets that list from `acceptVisibleAnswers`. A hidden answer does not reveal a later question on screen.

QVR-95 is absorbed by QVR-47. The one walk closes that leak for every form, composite or not, because there is no second walk. QVR-95 stays open until QVR-47's implementation merges, and then it gets closed. C53 covers three plain questions. C60, C61, and C62 cover the composite cases the plain chain does not.

### Server rules

The seven scalar `prune` implementations stay the identity when the definition has no `allowOther`. A select with `allowOther` takes its Other step from the one walk. A hidden question still contributes no keys. Composite `prune(def, raw)` is `validateCompositeFields(def, raw, def.id, {}).answers`, and a select `prune` with `allowOther` uses that walk's Other step. Neither decides hidden keys on its own on submit. The only hidden-key rule is `visibleAnswersInOrder`.

Submit, through `validateResponseForSubmit` (`apps/api/src/services/questionnaires/scoring.ts:21-49`):

- An own key that is not in `addressablePaths` fails with one `{ questionId: '_unknown', message: 'Unknown answer key', count }` ([S1 D13](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger)). The message and the count do not include the key or the value.
- A visible required sub-field that is empty fails with `{ questionId: '<qid.sub>', message: 'This question is required' }`. Empty matches today's `isAnswerValueEmpty` (`packages/types/src/schemas/questionnaires/itemTypes/isAnswerValueEmpty.ts:2-8`): `undefined`, `null`, trim-empty string, `[]`. `false` and `0` are present.
- A hidden required sub-field that is absent is accepted. A hidden key that was submitted is absent from the stored map. A composite hidden by its own rule drops every sub-key, and a missing required sub-field is accepted (C62).
- The parent `required` flag does not look for a value at `qid`. Sub-field `required` is the rule, and only for a visible sub-field.
- Free-text sub-fields and `qid.other` use [S1 D12](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger). No `maxLength` means 4000 characters. 4001 fails with `Text is too long`. The body does not contain the text. An author `maxLength` still caps the field, and it cannot exceed 10000 (`packages/types/src/schemas/questionnaires/itemTypes/freeText.ts:8`). The overall cap is the JSON body limit. `express.json()` at `apps/api/src/app.ts:349` sets no `limit`, so body-parser's default `100kb` (102400 bytes) applies. Bob reviewed this call at `app.ts:343` on `7604305b`. On this master the same call, still with no `limit`, is line 349. A larger body is 413 before validation.
- A multi-select sub-field uses the same [S1 D12](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger) rule as every other multi-select: duplicate codes fail with `Duplicate option`, and the array length is at most `options.length`. [S1 A37](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#tests-in-tests-out) is that rule for a top-level select. QVR-94 is absorbed by S1 (LeBron Q3, [S1 A37](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#tests-in-tests-out)). This slice does not keep an accept path.
- A wrong type or an unknown option code on a sub-field fails with the same fixed message S1 uses for that type. The submitted token is not interpolated (C64).
- The schema is the pinned definition. A `schemaVersion` field on the submit body does not choose a checker. There is no second checker to choose.

`saveItemDraft` (`apps/api/src/services/guest/guestPacketService.ts:105-127`) stays lenient. Guest submit still writes the raw body before validation (`:160-162`) and, on failure, returns at `:166-171` without replacing `answers`. The in-progress row keeps that raw body. The route leaves the item unsubmitted (`apps/api/src/routes/guest.ts:410-419`). C65 is that guest case: a draft save, then a submit with no `answers` field, that fails validation and still holds the draft. The test-response route validates at `questionnaireCatalogService.ts:229` (`validateResponseForSubmit`). A failure throws `ValidationFailedError` there. The response row is created and saved only after that, at `:269-278`, with `answers: validation.answers`.

Composite `isEmpty(def, answers)` is true only when every sub-field value is empty under `isAnswerValueEmpty`. It is not the required check. The required check walks visible sub-fields. `false` and `0` keep the S0 split from [rulings table](qvr_53.plan.md#rulings-table) row 4.

A score term on `onset.years` uses that path. [S1](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#showif-scoring-validation) looks up terms by `path`. S2's job is to emit the path and to require `optionWeights` when that path's value kind is a select ([S1 D14](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger)). A term on `qid.other`, or on a free-text sub-field, is not a select term. `resolveTermValue`'s math stays (`scoring.ts:56-82`). A free-text string still contributes 0.

### Render

`QuestionnaireRunner` (`QuestionnaireRunner.tsx:66-75` and `:143`) today writes `answers[questionId]`. S2 merges a path patch: `onAnswer(path, value)` sets or deletes that own key. Scalar questions still write their question id. Composite and the specify box write `qid.sub` and `qid.other`.

`CompositeFields` calls `validateCompositeFields(def, raw, prefix, accepted)` and looks up each path in `visiblePaths` in the S0 control map (`questionControlMap.ts:14-22`). It does not switch on `sub.type` and it does not evaluate `showIf` on the raw map. The composite root is `flex w-full flex-col gap-4` inside the runner's existing `max-w-2xl` column (`QuestionnaireRunner.tsx:106` and `:117`). That one column is the phone, iPad, and desktop layout. jsdom does not measure viewports. The class list is the guard against a horizontal row. The runner and the admin questionnaire screens render answer text as React children. They do not set `dangerouslySetInnerHTML` or `innerHTML`, and they do not render markdown. They do not render `MarkdownView`.

Text, numeric, date, and the optional boolean checkbox use a label whose `htmlFor` is `q-` plus the path, and the control id matches. Required boolean and single-select render a `RadioGroup` (`questionControls.tsx:169-182` and `:27-38`). That group has no element whose id is `q-` plus the path. The option ids are `q-<path>-<code>`. The prompt element id is `q-<path>-label`, and that element contains only the prompt. A required asterisk sits outside it, so the accessible name is the prompt with no trailing star. The group sets `aria-labelledby` to that prompt id. `RadioGroup` already forwards those props (`radio-group.tsx:8-18`). The specify input's id is `q-` plus `qid.other`, and its accessible name is the question prompt, the option label, and `Please specify`. `QuestionField` (`QuestionField.tsx:12-17`) today points `htmlFor` at `q-` plus the question id, including on a radio group. S2 does not point a radio group's label `htmlFor` at an id the group does not have.

Client-side hiding removes the control. The server tests still send the hidden key, so a client-only hide does not satisfy requirement 4.

The runner's error map gains path keys. `jumpToFirstError` (`QuestionnaireRunner.tsx:46-52`) today looks up `q.id === firstErrorId` (`:49`), which misses `ear_surgery.details` and `hear.other`. The owner question id is the first path segment. `validateSection` (`:55-63`) uses that same owner id, so a path error still belongs to the question's section and Next does not skip it. C40 is that guard.

Staff response detail lists the composite prompt once, then one row per addressable path that is present in the stored answers. The row's label is the sub-field prompt. The cell uses that sub-field's `formatAnswer`. A hidden sub-field has no stored key and no row. Text is a React child. `formatAnswer` does not prefix a spreadsheet apostrophe.

`questionnaireCsvCell` lives in `packages/types/src/schemas/questionnaires/plainText.ts`. It does not import the marketing helper. It normalizes the string with NFKC first, so a fullwidth `＝` (U+FF1D) becomes `=` before the formula check. After that, a cell whose leading spaces, tabs, CR, or LF are followed by `=`, `+`, `-`, or `@` gains a leading apostrophe, including a leading bare tab or a leading bare CR. A cell that contains `"`, a comma, or a line break is quoted, and internal quotes are doubled. A formula cell that also contains a comma is prefixed and then quoted. No route, runner, or staff cell calls it. Stored answers and both displays keep the characters the person typed. QVR-96, "Questionnaire CSV export: first export must use questionnaireCsvCell", is the card that adds the first questionnaire CSV export. It must call `questionnaireCsvCell` for every answer cell. C56 fails if an export skips it.

## Touched code

Callers are from `origin/master` `ce19c040ef8a52cefb313d810da1c3e2ac04ebc7`. S1 moves showIf and validation. S2 edits the post-S1 seams.

| Symbol | File | What S2 changes |
| --- | --- | --- |
| `QUESTION_TYPES`, `questionSchema` | `packages/types/src/schemas/questionnaires.ts:36-44`, `:83` | The one union gains `composite`. |
| `selectOptionSchema` | `itemTypes/shared.ts:15-18` | The one option schema gains optional `allowOther`. |
| `showIfRuleSchema` | `itemTypes/shared.ts:39-60` | Unchanged object at this master. Sub-fields use the S1 rule (`path`, `not_equals`). |
| `evaluateShowIf` | `questionnaires.ts:353-366` | Operator switch stays. Callers pass the accepted map. The raw map is not passed. |
| `visibleQuestions` | `questionnaires.ts:369-378` | Not a submit or runner caller after this slice. The only callers on this master are the runner (`QuestionnaireRunner.tsx:36`), `pruneToVisibleAnswers` (`:342`), and `validateQuestionnaireAnswers` (`:391`). If nothing else calls it after S1, delete the function and the `index.ts:1587` export so knip stays clean. |
| `isAnswerValueEmpty` | `itemTypes/isAnswerValueEmpty.ts:2-8` | Behavior copied by sub-field `isEmpty`. The function stays. |
| `validateQuestionnaireAnswers` | `questionnaires.ts:387-412` | Calls `acceptVisibleAnswers`, then required and type checks on the accepted map. |
| `pruneToVisibleAnswers` | `questionnaires.ts:338-350` | Delegates to `omitHiddenAnswers`, which is the `answers` of that same pass. |
| `resolveTermValue` | `scoring.ts:56-82` | Math unchanged. The path's value kind decides whether `optionWeights` is required at parse. |
| `validateResponseForSubmit` | `scoring.ts:21-49` | Still the submit validator. No new branch in the route. |
| `submitTestResponse` | `questionnaireCatalogService.ts:218-280` | Unchanged control flow. Validation is `:229`. The response create and save are `:269-278`. |
| `submitItem` | `apps/api/src/services/guest/guestPacketService.ts:129-187` | Unchanged control flow. Raw save at `:160-162`, then the same validator. A 422 leaves that raw body. |
| `postTestResponse` | `apps/api/src/routes/questionnaires.ts:267-318` | Unchanged. 422 still returns `e.errors` (`:305-308`). Audit details stay `{ slug, version, isTest: true }` (`:286-290`). |
| Guest submit | `apps/api/src/routes/guest.ts:378-419` | Unchanged. 422 detail stays `One or more answers failed validation.` plus `errors` (`:413-416`). Success audit is `:428-443`. |
| `QuestionnaireRunner` | `QuestionnaireRunner.tsx:36`, `:66-75`, `:143` | Accepted walk, path patch, and path errors. |
| `QuestionField` / control map | `QuestionField.tsx:11-17`, `questionControlMap.ts:14-22` | The map gains the composite entry. Select controls render the specify box. The map lookup replaces a new `switch`. |
| Response detail | `[responseId].tsx:81-98` | One row per stored sub-field path. |
| `getCustomRenderer` | `renderers.tsx:13` | Not edited. Care `App.tsx:300-301`, Apex `App.tsx:301-302`. |
| JSON parser | `apps/api/src/app.ts:349` | No `limit` argument. C58 boots this app. |

Not edited, and their callers stay as they are:

- Slug renderers (`MiniCogRenderer`, `ClinicPersonaRenderer`).
- `saveItemDraft`, other than the C65 assertion that a failed submit leaves its raw body.
- `getResponse` PHI gate (`questionnaires.ts:234-237`). S0 owns `phiFlaggedDrillDownResponseIsDeniedWithoutPhiAccess` in `apps/api/src/__tests__/guest/questionnaireCore.api.integration.test.ts:669`. S2 does not add a response read and does not replace that test.
- Publish. There is no `questionnaire.schema-v2` setting and no new `FEATURE_KEYS` entry ([S1 D2](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger)). A composite document is `schemaVersion` 1, so it publishes through the existing route.
- Guest cookie, `/guest` mount, and `X-Org-Context`.
- `packages/api-client` `questionnaires.ts`. `submitTestResponse` and `createTestAssignment` already exist. The runner does not gain an HTTP client.
- `MarkdownView` (`packages/core-ui/src/components/markdown/markdown-view.tsx:197-206`). Operator docs render it (`apps/web/src/routes/admin/docs/[slug].tsx:101`). Questionnaire answers do not.
- Sanitize classification. Not edited. S2 adds `questions[].subFields[]`, a sub-field `showIf.path`, option `allowOther`, and answer keys `qid.sub` and `qid.other`. S2 makes no classification change, per Blackhat's answer on QVR-54 (comment `ce97418d`). `workflow_response.answers` is nulled whole as PHI, so key names never matter, and `workflow_definition` passes whole as a safe template. The safe-JSON walk only stops on unmapped id-like keys. `path`, `termPaths`, `subFields`, `allowOther`, `qid.sub`, and `qid.other` are not id-like. A later cleanup of the sanitization classification map is QVR-149, blocked by QVR-54.

## Decision ledger

| # | Decision | Why |
| --- | --- | --- |
| D1 | `allowOther` is a boolean on at most one option of a select. No invented option code. | PM ruling 1, read onto the one format. This replaces the card's "flag on the select" wording. Bob N2. It is not a new item type and not a question-level boolean. |
| D2 | Onset stores the branch `mode` selects and drops the hidden key. Sending both values is not a 422. | PM ruling 2. Requirement 4 and [S1's hidden-path rule](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#showif-scoring-validation). C11 asserts `onset.event` is dropped when `mode` is `years`. |
| D3 | Onset keys are `qid.mode`, `qid.years`, `qid.event`. No value at `qid`. | Bob's nit, flattened by S1 D4. |
| D4 | Sub-fields are the seven S0 types, at least 2 and at most 20. A sub-field cannot be `composite`. | Bob justified this (Linear da12e30b). The card does not set a count. Two is the smallest example (yes/no + text). Twenty bounds an operator-authored definition whose prompts are already max 2000 characters (`shared.ts:66`). Nested composite would add a tree the card does not ask for. |
| D5 | `allowOther` is illegal on a select that is a composite sub-field. The specify path of a top-level select is `qid.other`. | Bob justified this. A sub-field specify path would be a third segment (`qid.sub.other`), and [S1 answer paths](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#answer-paths) reserve `qid.row.col` for the S3 grid. The workaround is a free-text sibling shown when the select sub-field equals the author's `other` code. The docs state that workaround. |
| D6 | `optionCodes` does not gain a synthetic code. `qid.other` is free text for scoring. | Card requirement 3. |
| D7 | Stored `addressablePaths` are the sub-field paths only, in array order. `priorPaths` is the question id first, then those sub-paths. | Requirement 5 for the stored keys. S1's prior-path check needs the question id as the first path. A question-level rule attaches at index 0 and cannot target an own sub-field. C31. |
| D8 | `validateCompositeFields(def, raw, prefix, accepted)` rebases sibling `showIf` paths from `def.id` onto `prefix`, reads show-if from `accepted`, and leaves every other path alone. Bob justified C17. | Card requirement 6. Absolute sibling paths would read `onset.mode` when S3 passes `visit.row1`. Cross-question paths stay absolute and read `accepted`. |
| D9 | Parent `required` does not read `answers[qid]`. | There is no parent value. Sub-field `required` applies only when that sub-field is visible. |
| D10 | One question union. `composite` joins it. Unknown keys are rejected. There is no second union and no extra-key drop. | Mark's one-format ruling, S1 D1, and S1 D13. |
| D11 | Free text and specify text use the 4000 / author `maxLength` cap. Messages do not echo the text. | [S1 D12 and S1 D13](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger). Blackhat X.5 and X.1. |
| D12 | Stored answers and both displays keep the typed characters. `questionnaireCsvCell` NFKC-normalizes, then neutralizes a formula after a leading space, tab, CR, or LF, including a bare tab or CR and a fullwidth `＝`. It has no caller. | PM ruling 3 and Blackhat L1. QVR-96 is that export. C56 fails if it skips the helper. |
| D13 | One column, `flex-col`. Text inputs use `htmlFor`. Required boolean and single-select groups use `aria-labelledby`. No Care or Apex source file. | Render audit. X.11. A required boolean has no element with id `q-<path>` (`questionControls.tsx:169-182`). C21. |
| D14 | No new api-client method, flag, Terraform, or IAM. | Routes already submit the answer map. Publish stays the existing route. S1 D2 removes the schema flag. |
| D15 | Specify chrome is `Please specify`. The accessible name also includes the question prompt and the option label. | No i18n library in the apps. Two `Other` options on one page would otherwise share one name. C7. |
| D16 | Sub-field select terms require `optionWeights` on that path. The text path does not. | [S1 D14](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger), applied to the path's value kind. |
| D17 | `visibleAnswersInOrder` is the only visibility function, for every form. The question walk calls it in order and merges each visible composite's accepted keys before the next question. Prune, the required check, and `CompositeFields` use that pass. | Bob's round 2 and Blackhat B1 (`3e900eff-5358-467f-b31e-0a376ad3da48`). A later rule must not see a hidden submitted value. QVR-95 is that leak. QVR-95 is absorbed by QVR-47. It stays open until this implementation merges, and then it gets closed. |
| D18 | The JSON body cap is body-parser's default `100kb` at `app.ts:349`. C58 boots `createIntegrationApp`, which mounts that parser. A sub-field id is one segment of at most 64 characters and contains no dot. | Bob `a614f682-3335-4777-b210-9d066098c7ab` item 2 and Blackhat's C58 note. Per-field 4000 is not the overall cap. A dotted sub-field id would collide with an S3 `qid.row.col` path. |
| D19 | The runner and the admin questionnaire screens do not use `dangerouslySetInnerHTML`, `innerHTML`, a markdown renderer, or `MarkdownView`. | Blackhat L3, plus the low note on `MarkdownView`. Answer text is a React child. |

## Invariants

- S1 moves the five fixtures under `packages/types/src/fixtures/` onto path keys (`questionId` becomes `path`, `termQuestionIds` becomes `termPaths`). `schemaVersion` on those documents stays the literal `1`. [S1 A47](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#tests-in-tests-out) `fixturesParseAndScoreOnPathShape` is that guard. S1 D17 migrates `stub-patient-intake`, `stub-consulting`, and the `test-all-types` seed in place. `stub-consulting` is migrated in place ([S1 A7](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#tests-in-tests-out), S1 D8, S1 D9, and [S1 A49](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#tests-in-tests-out)). A guest consulting submit returns 200 only with no unknown keys; any unknown key gets a 422 (X.6). The `test-all-types` guard is the Zod-parsed JSON from the pre-change fixture. S2 does not edit those fixtures, that seed, or either stub, and does not put a showIf or a score term back on `questionId`. Licensed text, option codes, and weights stay as S1 leaves them. [S1 A48](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#tests-in-tests-out) `pinnedInProgressIntakeSubmitRejectsOldAnswerKeys` is S1's guard for a pinned in-progress intake submit. S2 cites S1 A48 and S1 A49 only. S2 does not own those tests.
- A composite document parses with `schemaVersion` 1. The parsed option keeps `allowOther` when the author set it (C8). A second schema is not parsed.
- No migration reads or writes `workflow_response.answers`.
- A stored composite answer has no object at the question id. Each present value sits on a `qid.sub` key. The pinned definition's `schemaVersion` is `1`.
- A hidden sub-field key is absent after a successful test-response and after a successful guest submit.
- A visible required sub-field that is empty fails both routes. A hidden required sub-field that is absent succeeds.
- Onset with `mode` `years` stores `onset.years` and does not store `onset.event`. The status is success, not 422. Onset with `mode` `event` stores the event and omits years. Onset without `mode` is a 422 on both routes.
- A composite question-level `showIf` cannot target that composite's own sub-fields. `priorPaths` starts with the question id.
- A sibling `showIf` stored as `onset.mode` is read at `prefix + '.mode'` when the validator's prefix is not `onset`. A path that does not start with the composite's question id is not rewritten, and its value comes from `accepted`.
- A rule is judged only against answers already accepted as visible. A hidden `B` of `x` does not open a later `C` whose rule is `B == x`. That holds for a composite sub-field opening a later question (C60), for a hidden earlier question opening a sub-field (C61), for a composite hidden by its own rule (C62), for a hidden sibling (C52), for three plain questions (C53), and for Other text (C54). The dropped path is not stored and its score term contributes 0.
- QVR-95 names the raw-map leak at `visibleQuestions` (`questionnaires.ts:369-378`). This walk replaces that caller. There is no second walk to leave broken. QVR-95 is absorbed by QVR-47. It stays open until QVR-47's implementation merges, and then it gets closed.
- A sub-field id is one segment of at most 64 characters and contains no dot.
- A JSON body larger than `100kb` is 413 on test-response and on guest submit, through the parser at `app.ts:349`, and it creates no submitted response.
- Selecting the `allowOther` option without text is a 422. Selecting another option does not store `qid.other`.
- `optionCodes` and a passing `optionWeights` map are the author's codes. The specify text does not change the select score.
- An unknown sub-field key is a 422 with one `_unknown` error. The body contains neither the key nor the value. An unknown dotted key is that same rejection. It is not stored by dropping it.
- 4001 characters of detail or specify text is a 422, and the body does not contain that text. 4000 succeeds.
- A duplicate code on a multi-select sub-field is a 422 with `Duplicate option`. The same duplicate on a top-level multi-select is a 422. S1 A37 is that top-level rule, for every form. This slice does not lock an accept-duplicates path. QVR-94 is absorbed by S1 (LeBron Q3, S1 A37).
- Reserved sub-field ids fail parse. Reserved question ids fail parse under S1 D11 and S1 A40. This slice does not assert that `constructor` parses.
- A sub-field `showIf` that points at a later sibling or a later question fails parse.
- Submit uses the pinned definition. The body's `schemaVersion` does not switch the rules.
- Successful test-response audit details stay `{ slug, version, isTest: true }` (`questionnaires.ts:286-290`). The scored row's details are score names only (`:292-296`). Guest success does not put the answer in `recordGuestAuditEvent` (`guest.ts:428-443`). Neither the audit row nor the problem body gains answer text. C63.
- A guest 422 leaves the raw body on the in-progress row (`guestPacketService.ts:160-162` writes it, `:166-171` does not replace it). C65.
- There is no schema-version platform setting. S2 does not add a key.
- Slug renderers do not render `composite`. A composite body on `mini-cog` or `clinic-persona-assess` is not a supported path.

## Attack surface

Definitions are not PHI. Answers may be. S2 does not add a response read. `getResponse` (`questionnaires.ts:234-237`) stays the PHI gate. The denial test is S0's `phiFlaggedDrillDownResponseIsDeniedWithoutPhiAccess` (`questionnaireCore.api.integration.test.ts:669`). New tests use synthetic sentences written in the test. They are not loaded from a file, a capture, or a patient payload (R10.7).

| Surface | What goes wrong | Guard |
| --- | --- | --- |
| Hidden details stored and scored | The client hides the box and still posts the text | C5 and C6 send the hidden key. The stored row lacks it. C52, C53, C54, C60, C61, and C62 send a hidden value that would open a later field if the raw map were read. That later field is dropped and its score is 0. |
| A hidden composite sub-field opens a later question | The walk finishes the questions, then prunes the composite, so the later rule still sees the raw sub-field | C60. The sub-field steps run at that question, and only accepted keys are merged. |
| A hidden earlier question opens a sub-field | The sub-field rule reads `raw` and treats the hidden answer as visible | C61. The rule reads `accepted`. The sub-field is dropped. A required sub-field that stays hidden does not 422. |
| A hidden composite keeps its sub-keys, or 422s for a missing required sub-field | The question rule is applied after the sub-fields are copied | C62. No sub-key is stored. The missing required sub-field is accepted. |
| Both onset values stored | A client posts years and event | C11 and C12. The unselected key is absent. C41: no `mode` is 422 and the guest item stays unsubmitted. |
| Specify text optional, or stored when another option is chosen | Scoring and later readers see a second answer | C13, C14, C45, C46 require the text when the flagged code is selected. C33 drops it otherwise. |
| Unknown `qid.secret` stored | Extra keys bypass showIf | C15 and C16. Test-response creates no row because validation at `questionnaireCatalogService.ts:229` throws before the create at `:269`. Guest stays `in_progress` (`guestPacketService.ts:160-162`, `guest.ts:410-419`). |
| Answer text in the 422 body or the audit row | PHI leaves in a problem document or a success audit | C15, C16, C18, C34, C63, C64. Messages are the fixed strings. Success audit details do not contain the sentence. |
| 4001-character free text stored | Per-field cap | C18 and C34. Cap is [S1 D12](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger). |
| A body over `100kb` is stored | Many short fields can pass the 4000 cap and still be a large document | C58. The parser is `express.json()` at `app.ts:349`, reached through `createIntegrationApp`. Status 413. No submitted row. |
| HTML or a formula executed in the runner, the staff table, or `MarkdownView` | A prompt or an answer interpolated as HTML or markdown | C19, C32, and C51 render text. C57 fails if those screens gain `dangerouslySetInnerHTML`, `innerHTML`, `MarkdownView`, or a markdown renderer. `formatAnswer` does not prefix an apostrophe. |
| Formula executed after a CSV paste, including a fullwidth `＝` or a leading tab or CR | No questionnaire CSV exists today | C20 locks NFKC plus the formula prefix and quoting. Nothing calls the helper. C56 names QVR-96 and fails if that export skips the helper. Displays keep the typed text (C32). |
| `constructor` accepted as a sub-field id or key | A prototype property read as an answer | C26 at parse. C15 rejects an unknown own key. Checks stay on `Object.hasOwn` and a `Set` ([S1 D11](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger)). |
| Body `schemaVersion` picks the rules | A client asks for a second checker that drops unknown keys | C29 on both routes. There is no second checker. |
| Grid forked beside the composite validator, or the renderer ignores the prefix | S3 reimplements showIf, or reads the absolute sibling path under a row prefix | C17 rebases `onset.mode` onto `visit.row1.mode` and drops `visit.row1.event` when that mode is `years`. C55 fails if prune or `CompositeFields` ignores the prefix or reads `raw` for show-if. A cross-question path is not rewritten. |
| A dotted sub-field id becomes an S3 path | `qid.has.dot` is three segments | C59. The id is one segment, at most 64 characters, and contains no dot. |
| Draft holds a hidden key until submit, and a 422 erases it or stores the pruned map | `saveItemDraft` is lenient, and submit writes the raw body before validation | C65. A failed guest submit leaves that raw body on the in-progress row and does not mark the item submitted. A successful submit stores `validation.answers`. |

## Deploy

S2 ships after S1. The build waits for PR 46 to merge, so this slice is not in S1's release. [S1 D18](https://github.com/arrow-audiology/quiver/blob/a6a428ccfb9391e8f7bb7b4d4364c36db1d6e04a/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#deploy) is the rule S2 follows: no flag, and no web-before-API hold. S1's own code and the S1 D17 migration ship together, and S1 accepts the rolling-deploy window. S2 does not join that release.

`composite` and `allowOther` ship in the S2 release, with the runner that contains `CompositeFields`. There is no platform setting to turn on afterwards, and no requirement that the three frontends be serving that runner before an operator can publish. Patients only receive published definitions.

If the S2 release stops halfway, a frontend that still treats a parse failure as an empty form shows that empty shell for a composite document it cannot parse. A frontend that already has S1's update-required state, and does not yet know `composite`, shows "This form needs an update — please refresh". The other direction, a new frontend against an API that does not yet know `composite`, still parses today's documents. No answer row is rewritten in either order.

There is no Terraform change, no task-role change, and no new environment variable.

## Tests in, tests out

Each row has an id, the entry point the test calls, and the file. Answers and prompts are written in the test (R10.7). Licensed fixture files are not given new sentences.

Server rules are exercised on `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit`. Helper tests do not replace those rows.

The integration file is `tests/integration/questionnaires/composite.api.integration.test.ts`. `apps/api/vitest.integration.config.ts:61` and `:68` already include `tests/integration/**/*.test.ts`. The file uses `describeDb` from `tests/integration/setup.ts:12`. Rows other than C58 mount `createQuestionnairesRouter` and `createGuestRouter`. C58 mounts `createIntegrationApp` (`tests/integration/helpers/createIntegrationApp.ts:123`), which calls `createApp` (`:181`) and therefore the parser at `app.ts:349`. It does not mount `express.json()` itself. `makeTestApp` in `questionnaireCore.api.integration.test.ts:199-228` does mount its own `express.json()` at `:205`. Copying that harness does not satisfy C58.

Slugs use `generateSlug()` because `workflow_definition.slug` is `varchar(24)`. Guest rows follow the test-assignment arrangement in `questionnaireCore.api.integration.test.ts` (the assignment post at `:128`). Definitions stay draft. Publish has no schema flag.

Card lines map to those ids:

| Card line | Ids |
| --- | --- |
| R1. Composite groups yes/no + text, number + unit, and either/or | C1, C2, C3, C39 |
| R2. A sub-field is shown and required from a sibling | C4, C17, C28, C31, C36, C37, C38, C49 |
| R3. `allowOther` on a select; option codes and scoring stay stable | C7, C8, C9, C33 |
| R4. Hidden sub-fields are dropped on the server | C5, C6, C23, C33, C52, C53, C54, C60, C61, C62 |
| R5. Each sub-field is `qid.sub` for scoring, red flags, prefill, and grids | C10, C17, C30 |
| R6. One composite engine; S3 is rows times that engine | C17, C55 |
| Runner. `qid.sub` and `qid.other` errors jump back to their question | C40 |
| R7. Free text follows X.5 | C18, C19, C20, C32, C34, C51, C56, C57, C58 |
| R8. Phone, iPad, and desktop, with a label per sub-field | C21 |
| AC. Ear surgery Yes reveals details; No hides them and the server drops them | C4, C5, C6 |
| AC. Onset accepts years or event text, not both | C3, C11, C12, C41 |
| PM. `onset.event` is dropped when `mode` is `years`, and the status is success | C11, C12 |
| AC. "How did you hear about us: Other" reveals and requires the text | C7, C13, C14 |
| AC. An unknown sub-field key is rejected | C15, C16 |
| Tests named on the card. Registry schema, isEmpty, prune, paths | C1, C10, C22, C23 |
| Tests named on the card. Server prune | C5, C6 |
| Tests named on the card. A11y component test | C21 |
| Blackhat X.6. Pinned version, types, options, hidden sub-fields dropped | C5, C6, C15, C16, C29, C36, C64 |
| Blackhat X.1. No PHI in the error body or a success audit | C15, C16, C18, C34, C63, C64 |
| One format. Reserved sub-field ids, duplicate codes, length cap, prior-only showIf | C26, C27, C28, C31, C35 |
| One visibility walk, accepted-so-far map | C52, C53, C54, C55, C60, C61, C62 |
| Blackhat L1. CSV formula, NFKC, and the export scan | C20, C56 |
| Blackhat L2. `100kb` body through the app parser, and one-segment sub-field ids | C58, C59 |
| Blackhat L3. No HTML, markdown, or `MarkdownView` for answers | C57 |
| Guest draft, then a failed submit, leaves the raw body | C65 |
| S0 PHI gate, named and not re-owned | `phiFlaggedDrillDownResponseIsDeniedWithoutPhiAccess` |

C47 and C50 are dropped. They are not rows. C24 and C25 are retired in this revision. They are not rows.

| Id | Entry | Named test | Removing the guard |
| --- | --- | --- | --- |
| C1 | `questionnaireSchema` | `compositeGroupsThreeShapes` in `packages/types/src/__tests__/composite.schema.test.ts` | The ear-surgery, number-and-unit, and onset definitions parse. Each document's `schemaVersion` is 1. One sub-field fails parse. A sub-field whose `type` is `composite` fails parse. |
| C2 | `QuestionnaireRunner` | `compositeRendersNumberAndUnit` in `packages/core-ui/src/components/questionnaire/__tests__/CompositeFields.a11y.test.tsx` | The numeric prompt and the unit prompt are both visible labels. |
| C3 | `validateQuestionnaireAnswers` | `onsetAnswerIsFlatModeYearsOrEvent` in `packages/types/src/__tests__/composite.schema.test.ts` | Answers `onset.mode`, `onset.years` validate. An object at `onset` is an unknown-key failure. A successful result has no `onset` key. |
| C4 | `QuestionnaireRunner` | `earSurgeryYesRevealsDetails` in `packages/core-ui/src/components/questionnaire/__tests__/CompositeFields.a11y.test.tsx` | `had: true` shows the details textbox. `had: false` does not. Rendering `details` whenever the sub-field exists, without reading `details.showIf` against the accepted map, leaves the textbox mounted when `had` is false and fails the test. |
| C5 | `POST /api/questionnaires/:slug/:version/test-response` | `testResponseDropsHiddenSurgeryDetails` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Body has `ear_surgery.had: false` and `ear_surgery.details` set to a sentinel sentence. Status 201. The stored answers have the boolean and no details key. The sentinel is not in the response body. Leaving `prune` as the identity keeps the key and fails the test. |
| C6 | `POST /guest/items/:itemId/submit` | `guestSubmitDropsHiddenSurgeryDetails` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Same body. Status 200. Stored answers omit the details key. The item is `submitted`. |
| C7 | `QuestionnaireRunner` | `otherRevealsSpecifyField` in `packages/core-ui/src/components/questionnaire/__tests__/CompositeFields.a11y.test.tsx` | Two selects are mounted, prompts `How did you hear about us` and `Referral source`, each with an option labeled `Other`. Choosing each `Other` shows a textbox. `getByRole('textbox', { name: 'How did you hear about us, Other, Please specify' })` and the `Referral source` twin each find one box. Choosing another option on the first select removes only that box. An accessible name that is only `Please specify` makes `getByRole` throw on the duplicate. |
| C8 | `questionnaireSchema` | `allowOtherDoesNotChangeOptionCodesOrWeights` in `packages/types/src/__tests__/composite.schema.test.ts` | The parsed option keeps `allowOther: true`. Stripping that key fails the test. `optionCodes` equals the author's codes. A score term whose `optionWeights` keys are exactly those codes parses. `qid.other` does not require `optionWeights`. Adding a synthetic code to the set fails the equality. |
| C9 | `computeScores` | `allowOtherTextIsNotScored` in `apps/api/src/services/questionnaires/__tests__/scoring.test.ts` | Option weight for `other` is 2. Answers are the code `other` and specify text `radio`. The score is 2. Folding the text into the select value scores 0. |
| C10 | `addressablePaths` | `compositePathsAreQidSub` in `packages/types/src/__tests__/composite.schema.test.ts` | Ear surgery returns `ear_surgery.had` then `ear_surgery.details`. A select with `allowOther` returns `hear.channel` then `hear.other`. A select without the flag returns only the question id. A third segment fails the expectation. |
| C11 | `POST /api/questionnaires/:slug/:version/test-response` | `testResponseOnsetStoresOnlyTheSelectedBranch` in `tests/integration/questionnaires/composite.api.integration.test.ts` | The body sends `onset.mode` `years`, `onset.years` 4, and `onset.event` `last spring`. Status 201, not 422. Stored answers include `onset.years` and omit `onset.event`. The swapped mode stores `onset.event` and omits `onset.years`. Keeping `onset.event` when mode is `years`, or returning 422 because both keys were sent, fails the test. |
| C12 | `POST /guest/items/:itemId/submit` | `guestSubmitOnsetStoresOnlyTheSelectedBranch` in `tests/integration/questionnaires/composite.api.integration.test.ts` | The same years body as C11. Status 200, not 422. Stored answers include `onset.years` and omit `onset.event`. The item is `submitted`. Keeping `onset.event` fails the test. |
| C13 | `POST /api/questionnaires/:slug/:version/test-response` | `testResponseRequiresOtherText` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Flagged code selected, text missing or whitespace. Status 422. No response row. `questionId` is `hear.other`. The message is `This question is required`. A sentinel sent on a different key is not in the body. |
| C14 | `POST /guest/items/:itemId/submit` | `guestSubmitRequiresOtherText` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Same body. Status 422. The response row stays `in_progress`, the item is not `submitted`, and `scores` is null. The body does not contain the sentinel. |
| C15 | `POST /api/questionnaires/:slug/:version/test-response` | `testResponseRejectsUnknownSubField` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Own key `ear_surgery.secret` and a sentinel sentence. Status 422. No response row. One error `{ questionId: '_unknown', message: 'Unknown answer key', count: 1 }`. The body contains neither the key nor the sentence. Pruning the key instead of rejecting it fails the test. |
| C16 | `POST /guest/items/:itemId/submit` | `guestSubmitRejectsUnknownSubField` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Same body. Status 422. The item is not `submitted`. The body contains neither the key nor the sentence. The raw in-progress row still holds the key (`guestPacketService.ts:160-162`). |
| C17 | `validateCompositeFields` | `compositeValidatorHonorsPathPrefix` in `packages/types/src/__tests__/composite.schema.test.ts` | The onset definition stores `years.showIf` as `onset.mode` equals `years`, and `event.showIf` as `onset.mode` equals `event`. The call uses prefix `visit.row1` and an accepted map that does not contain `onset.mode`. Answers on `raw` are `visit.row1.mode` `years`, `visit.row1.years` 3, `visit.row1.event` `last spring`, and a decoy `onset.mode` `event`. The result keeps `visit.row1.years` and drops `visit.row1.event`. Reading the unrebased `onset.mode` keeps the event and fails the test. A second sub-field whose `showIf` path is the earlier question `prior.choice` stays hidden when `prior.choice` is only on `raw`. It stays visible only when `accepted` has `prior.choice` `yes`. Reading `raw` for that path, or rewriting it to `visit.row1.choice`, fails the test. `QUESTION_TYPES` has no `grid` and no `matrix`. |
| C18 | `POST /api/questionnaires/:slug/:version/test-response` | `testResponseRejectsOversizeDetailAndOtherText` in `tests/integration/questionnaires/composite.api.integration.test.ts` | 4001 characters on a visible details field, and 4001 on specify text. Each returns 422 with `Text is too long` and creates no row. The body does not contain the first 20 characters of that text. 4000 succeeds. |
| C19 | `QuestionnaireRunner` | `freeTextSubFieldRendersAsText` in `packages/core-ui/src/components/questionnaire/__tests__/CompositeFields.a11y.test.tsx` | Details value `<img src=x onerror=alert(1)>` and a value `=1+1` are text content. `querySelector('img')` is null. |
| C20 | `questionnaireCsvCell` | `spreadsheetFormulaPrefixNeutralizes` in `packages/types/src/__tests__/plainTextAnswer.test.ts` | After NFKC, `=1+1`, `+1`, `-1`, and `@cmd` gain a leading apostrophe, as do the same formulas after a leading space, a bare tab, a bare CR, and a LF. A fullwidth `＝1+1` (U+FF1D) is normalized to `=1+1` and prefixed. Combined cases `\t＝1+1` and `\r＝1+1` are prefixed. A comma or a quote is wrapped in quotes with internal quotes doubled, and `=1,2` is prefixed and then quoted. `hello` is unchanged. Skipping NFKC leaves the fullwidth equals unprefixed and fails the test. `formatAnswer` on `=1+1` stays `=1+1` (C32). |
| C21 | `QuestionnaireRunner` | `subFieldLabelsAreAssociated` in `packages/core-ui/src/components/questionnaire/__tests__/CompositeFields.a11y.test.tsx` | `getByRole('radiogroup', { name: 'Ear surgery' })`, `getByRole('radiogroup', { name: 'When did it start' })`, and `getByRole('radiogroup', { name: 'Unit' })` each find the required boolean or single-select group (`had`, `mode`, `unit`). Each group's `aria-labelledby` points at `q-<path>-label`. There is no element whose id is exactly `q-<path>` for those three. The details textbox's label `htmlFor` is `q-ear_surgery.details`. The composite root's class list includes `flex-col` and `w-full` and does not include `flex-row`. The runner keeps `max-w-2xl`. That one column is the phone, iPad, and desktop layout. Pointing the prompt's `htmlFor` at `q-<path>` on a radio group fails the role query, because that id is not on the group. |
| C22 | `isEmpty` | `compositeIsEmptyOnlyWhenEverySubFieldIsEmpty` in `packages/types/src/__tests__/composite.schema.test.ts` | No sub-field values is empty. Boolean `false` is not empty. Numeric `0` is not empty. A whitespace details string is empty. Pointing the required check at this helper, so that `false` becomes a missing answer, fails C36. |
| C23 | `prune` | `compositePruneDropsHiddenSubFieldOnly` in `packages/types/src/__tests__/composite.schema.test.ts` | `had: false` plus a details key returns the boolean key only, not a copy of the details. This entry starts from an empty accepted map and walks the sub-fields. It is not the cross-question guard (C60 is). A select `prune` without `allowOther` returns the same answer reference (S0 row 3). A select `prune` with `allowOther` omits `qid.other` when that code is not selected, and that omit is the walk's Other step. Composite `prune(def, raw)` is `validateCompositeFields(def, raw, def.id, {}).answers`. On submit neither prune decides hidden keys on its own. The only hidden-key rule is `visibleAnswersInOrder`. |
| C26 | `questionnaireSchema` | `compositeRejectsReservedSubFieldIds` in `packages/types/src/__tests__/composite.schema.test.ts` | Sub-field ids `constructor`, `prototype`, and `__proto__` fail parse. S1 D11 rejects those names in any path segment, including a sub-field id. The test does not assert that a question id `constructor` parses. S1 A40 is the question-id and path guard. |
| C27 | `POST /api/questionnaires/:slug/:version/test-response` | `testResponseRejectsDuplicateMultiSelectSubFieldCode` in `tests/integration/questionnaires/composite.api.integration.test.ts` | A sub-field answer `['often', 'often']` returns 422 with `Duplicate option` and creates no row. The body does not contain `often`. The test has no form that stores the duplicate. S1 A37 is the same rejection for a top-level multi-select, on every form. QVR-94 is absorbed by S1 (LeBron Q3, S1 A37). |
| C28 | `questionnaireSchema` | `subFieldShowIfRejectsLaterSiblingAndAllowsEarlier` in `packages/types/src/__tests__/composite.schema.test.ts` | An earlier sibling path parses. A later sibling, the same path, and a later question fail. An earlier question's path parses. A sub-field rule that uses `questionId` fails. |
| C29 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `compositeSubmitUsesPinnedDefinitionNotBodyVersion` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Each request also sends `schemaVersion: 2` on the body. The pinned definition is `schemaVersion` 1 and contains a composite. An unknown sub-key returns 422 on both routes. A handler that branches on the body's `schemaVersion` and drops the key fails the test. S1 A42 is the same guard for a top-level form. |
| C30 | `computeScores` | `compositeNumericSubFieldScoresByPath` in `apps/api/src/services/questionnaires/__tests__/scoring.test.ts` | Term `{ path: 'onset.years', weight: 1 }` and answers `onset.years: 4` score 4. Reading a question id `onset` scores 0. |
| C31 | `questionnaireSchema` | `compositeQuestionShowIfCannotTargetOwnSubFields` in `packages/types/src/__tests__/composite.schema.test.ts` | `priorPaths` for onset is `onset`, then `onset.mode`, `onset.years`, `onset.event`. A question-level `showIf` whose path is `onset.years` fails parse. A question-level `showIf` whose path is an earlier question id parses. Omitting `onset` from `priorPaths`, and treating a same-question path as prior because the attachment index is missing, lets `onset.years` parse and fails the test. |
| C32 | `AdminQuestionnaireResponseDetailRoute` | `responseDetailListsSubFieldPrompts` in `apps/web/src/routes/admin/questionnaires/__tests__/responseSubFields.test.tsx` | Stored `ear_surgery.had: false` shows the boolean prompt and the false label, and does not show the details prompt. A stored details value `=1+1<script>` is text. `querySelector('script')` is null. The cell text is `=1+1<script>`, with no leading apostrophe. |
| C33 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `unselectedOtherTextIsDroppedOnBothRoutes` in `tests/integration/questionnaires/composite.api.integration.test.ts` | A non-flagged code plus `hear.other` set to a sentence. Test-response returns 201. Guest submit returns 200. Both stored maps have the code and no `hear.other`. The sentence is not in either response body. |
| C34 | `POST /guest/items/:itemId/submit` | `guestSubmitRejectsOversizeDetail` in `tests/integration/questionnaires/composite.api.integration.test.ts` | 4001 characters of visible details. Status 422. The item is not `submitted`. The body does not contain the first 20 characters. |
| C35 | `POST /guest/items/:itemId/submit` | `guestSubmitRejectsDuplicateMultiSelectSubFieldCode` in `tests/integration/questionnaires/composite.api.integration.test.ts` | `['often', 'often']` returns 422 with `Duplicate option`. The item is not `submitted`. The body does not contain `often`. |
| C36 | `POST /api/questionnaires/:slug/:version/test-response` | `testResponseRequiresDetailsWhenYes` in `tests/integration/questionnaires/composite.api.integration.test.ts` | `had: true` and no details key. Status 422. `questionId` is `ear_surgery.details`. Message is `This question is required`. No response row. |
| C37 | `POST /guest/items/:itemId/submit` | `guestSubmitRequiresDetailsWhenYes` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Same body. Status 422. The item is not `submitted`. |
| C38 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `hiddenRequiredDetailsMayBeAbsent` in `tests/integration/questionnaires/composite.api.integration.test.ts` | `had: false` and no details key. Both routes succeed. |
| C39 | `POST /api/questionnaires/:slug/:version/test-response` | `testResponseStoresNumberAndUnit` in `tests/integration/questionnaires/composite.api.integration.test.ts` | `duration.value` 3 and `duration.unit` `years` are both stored. Neither key is dropped. |
| C40 | `QuestionnaireRunner` | `jumpToFirstErrorMapsSubFieldAndOtherToQuestion` in `packages/core-ui/src/components/questionnaire/__tests__/CompositeFields.a11y.test.tsx` | Section `intro` is showing. Submit with the only error at `ear_surgery.details` switches the visible section to the composite's section. A second submit whose only error is `hear.other` switches to the select's section. On the composite's section, Next with that details error stays put. `jumpToFirstError` matching `q.id === firstErrorId` (`QuestionnaireRunner.tsx:49`) finds neither key, leaves the runner on `intro`, and fails the test. |
| C41 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `onsetWithoutModeIsRejectedOnBothRoutes` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Both value keys and no `onset.mode`. Both routes return 422. Test-response creates no row. Guest leaves the item unsubmitted. |
| C42 | `questionnaireSchema` | `subFieldsAcceptScaleAndDateAndRejectFile` in `packages/types/src/__tests__/composite.schema.test.ts` | A `scale` sub-field and a `date` sub-field parse. A sub-field `type` `file` fails parse. |
| C43 | `questionnaireSchema` | `duplicateSubFieldIdFailsParse` in `packages/types/src/__tests__/composite.schema.test.ts` | Two sub-fields with the same id fail parse. The message does not need to echo a prompt. |
| C44 | `questionnaireSchema` | `subFieldSelectTermRequiresOptionWeights` in `packages/types/src/__tests__/composite.schema.test.ts` | A term on `duration.unit` without `optionWeights` fails parse. An unknown weight key fails parse. A term on `duration.value` with `weight` 1 and no `optionWeights` parses. |
| C45 | `POST /api/questionnaires/:slug/:version/test-response` | `testResponseRequiresOtherTextOnMultiSelect` in `tests/integration/questionnaires/composite.api.integration.test.ts` | The array contains the flagged code and the text is blank. Status 422. No row. An array that does not contain the code, with text sent, stores the array and omits `qid.other`. |
| C46 | `POST /guest/items/:itemId/submit` | `guestSubmitRequiresOtherTextOnMultiSelect` in `tests/integration/questionnaires/composite.api.integration.test.ts` | The array contains the flagged code and the text is blank. Status 422. The item is not `submitted`. |
| C48 | `POST /api/questionnaires/:slug/:version/test-response` | `parentRequiredDoesNotRequireAParentKey` in `tests/integration/questionnaires/composite.api.integration.test.ts` | The composite is `required: true`. Every sub-field is optional and absent. Status 201. The stored map has no key equal to the question id. A check that requires `answers[qid]` fails the test. |
| C49 | `evaluateShowIf` | `siblingMultiSelectEqualsUsesIncludes` in `packages/types/src/__tests__/composite.schema.test.ts` | A details sub-field shows when a sibling multi-select `equals` a code and the array contains that code. An array without the code hides it. Scalar `===` would hide both. |
| C51 | `JsonCodeBlock` | `rawAnswerRendersFormulaAndMarkupAsText` in `packages/core-ui/src/components/questionnaire/__tests__/CompositeFields.a11y.test.tsx` | The raw block's code is the answer string `<img src=x>` and `=1+1`. `querySelector('img')` is null. |
| C52 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `hiddenSiblingDoesNotOpenLaterSubField` in `tests/integration/questionnaires/composite.api.integration.test.ts` | One composite. Sub-field `a` is boolean `false`. `b` is shown when `a` equals `true` and the body sends `b` = `x`. `c` is numeric, shown when `b` equals `x`, and the body sends `c` = `4` with score weight 1. Test-response returns 201. Guest submit returns 200. Stored answers have `a` and omit `b` and `c`. The score is 0. Judging `c` against the raw `b` stores `c` and scores 4, and fails the test. |
| C53 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `hiddenQuestionDoesNotOpenLaterQuestion` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Three plain questions, in order: `gate` false, `hidden_note` = `x` behind `gate` equals `true`, `follow` = `4` behind `hidden_note` equals `x`, weight 1. Test-response returns 201. Guest submit returns 200. Both store `gate` only. The score is 0. Reading the raw `hidden_note` stores `follow` and scores 4. This row is not the composite case. C60 is. |
| C54 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `hiddenOtherTextDoesNotOpenLaterQuestion` in `tests/integration/questionnaires/composite.api.integration.test.ts` | `hear` is `clinic`, not the flagged `other` code. The body also sends `hear.other` = `x`. Later question `follow` = `4` is shown when `hear.other` equals `x`, weight 1. Test-response returns 201. Guest submit returns 200. Both store `hear` and omit `hear.other` and `follow`. The score is 0. Treating the raw Other text as visible stores `follow` and scores 4. |
| C55 | `validateCompositeFields` and `CompositeFields` | `pruneAndRendererHonorPrefix` in `packages/core-ui/src/components/questionnaire/__tests__/CompositeFields.a11y.test.tsx` | Prefix `visit.row1`. The accepted map does not contain `onset.mode`. Raw answers are `visit.row1.mode` `years`, `visit.row1.event` `last spring`, and a decoy `onset.mode` `event`. `validateCompositeFields` omits `visit.row1.event`. The rendered tree does not show the event textbox. Ignoring the prefix in the prune keeps the event key. Ignoring it in the renderer, or reading the decoy off `raw`, mounts the textbox. Either failure fails the test. |
| C56 | source scan | `questionnaireCsvExportMustCallHelper` in `packages/types/src/__tests__/plainTextAnswer.test.ts` | The scan reads `apps/api/src/services/questionnaires/`, `apps/api/src/services/guest/`, `apps/api/src/routes/questionnaires.ts`, `apps/api/src/routes/guest.ts`, `apps/web/src/routes/admin/questionnaires/`, `packages/core-ui/src/components/questionnaire/`, `packages/types/src/schemas/questionnaires/`, `packages/api-client/src/questionnaires.ts`, and `apps/care/src/`. A file under those roots that contains `text/csv`, `buildCsv(`, or `toCsv(` and does not mention `questionnaireCsvCell` fails the scan. `.join(',')` is not a token: `PersonaResultsView.tsx:63` and `:68` join SVG points, and that token would fail this scan on current master. Marketing, locations, ledger, CDR, and org-import CSVs are outside the roots. Today none of the scanned files contain those three tokens, so the scan passes. QVR-96, "Questionnaire CSV export: first export must use questionnaireCsvCell", must call `questionnaireCsvCell` for every answer cell, and it must live in a scanned root or add its root to this list in the same change. Staff Workflows routes are not in this scan. QVR-96 covers them by that "add its root" clause. |
| C57 | source scan | `questionnaireScreensDoNotRenderHtmlOrMarkdown` in `packages/core-ui/src/components/questionnaire/__tests__/CompositeFields.a11y.test.tsx` | The scan reads `packages/core-ui/src/components/questionnaire/` and `apps/web/src/routes/admin/questionnaires/`, excluding tests. `dangerouslySetInnerHTML`, `innerHTML`, `react-markdown`, `ReactMarkdown`, `marked(`, and `MarkdownView` fail the scan. `packages/core-ui/src/components/markdown/markdown-view.tsx` is not in the scan. It is the operator-docs renderer (`markdown-view.tsx:200`, used at `apps/web/src/routes/admin/docs/[slug].tsx:101`) and already contains `ReactMarkdown`. Scanning that file would fail on current master and would change operator docs. A questionnaire screen that imports `MarkdownView` fails this test. |
| C58 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `bodyOver100kbIsRejected` in `tests/integration/questionnaires/composite.api.integration.test.ts` | The test boots `createIntegrationApp` (`tests/integration/helpers/createIntegrationApp.ts:123`), which calls `createApp` (`:181`). The JSON parser is `app.use(express.json())` at `apps/api/src/app.ts:349`, with no `limit`. A JSON body of 102401 bytes returns 413 on both routes and does not reach validation. Test-response creates no response row. Guest leaves the item unsubmitted. A valid body under that cap still returns 201 on test-response and 200 on guest submit. The failing change is a larger `limit` at `app.ts:349`. A harness that mounts its own `express.json()`, including `makeTestApp` at `questionnaireCore.api.integration.test.ts:205`, stays green under that edit and does not satisfy this row. |
| C59 | `questionnaireSchema` | `subFieldIdIsOneSegment` in `packages/types/src/__tests__/composite.schema.test.ts` | A sub-field id of 64 characters that matches `^[a-z][a-z0-9_]{0,63}$` parses. An id of 65 characters fails. An id `has.dot` fails. Accepting the dotted id would publish a three-segment path `qid.has.dot` and collide with an S3 grid path. |
| C60 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `hiddenCompositeSubFieldCannotRevealLaterQuestion` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Composite `src`. Sub-field `choice` is `no`. Sub-field `extra` is shown when `choice` equals `yes`, and the body sends `extra` = `x`. Later question `follow` = `4` is shown when `src.extra` equals `x`, weight 1. Test-response returns 201. Guest submit returns 200. Both store `src.choice` only. `src.extra` and `follow` are absent. The score is 0. Merging sub-field keys only after the question walk, or reading `extra` from `raw`, stores `follow` and scores 4. |
| C61 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `hiddenEarlierQuestionCannotOpenSubField` in `tests/integration/questionnaires/composite.api.integration.test.ts` | `gate` is false. `note` = `x` is shown when `gate` equals `true`. Later composite `followup` has required sub-field `detail`, shown when `note` equals `x`, and the body sends `followup.detail` to a sentinel. Test-response returns 201. Guest submit returns 200. Both store `gate` only. `note` and `followup.detail` are absent. The score is 0. The hidden required `detail` does not 422. Reading `note` from `raw` stores the sentinel and fails the test. |
| C62 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `hiddenCompositeDropsSubKeysAndAcceptsMissingRequired` in `tests/integration/questionnaires/composite.api.integration.test.ts` | `show` is false. Composite `ear_surgery` is shown when `show` equals `true`. Its `details` sub-field is required. The body omits `details` and sends `ear_surgery.had` to a sentinel. Test-response returns 201, not 422. Guest submit returns 200, not 422. Both store `show` only. The sentinel is absent. Treating the hidden composite as visible, and then requiring `details`, returns 422 and fails the test. Copying `ear_surgery.had` stores the sentinel and fails the test. |
| C63 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `successfulSubmitAuditDetailsOmitAnswerText` in `tests/integration/questionnaires/composite.api.integration.test.ts` | A successful submit stores a sentinel sentence on a visible free-text sub-field. The test-response `TEST_RESPONSE_SAVED` details are `{ slug, version, isTest: true }` (`questionnaires.ts:286-290`). The scored row's details are score names only (`:292-296`). Guest `ITEM_SUBMITTED` (`guest.ts:428-434`) and `RESPONSE_SCORED` (`:436-443`) do not contain the sentence. The test reads the `AuditLog.details` rows (`apps/api/src/entities/AuditLog.ts:52`). A details object that includes the sentence fails the test. |
| C64 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `subFieldWrongTypeAndUnknownCodeDoNotEcho` in `tests/integration/questionnaires/composite.api.integration.test.ts` | A numeric sub-field submitted as `nope`, and a select sub-field submitted as `maybe`, each return 422 on both routes. Test-response creates no row. Guest leaves the item unsubmitted. The body does not contain `nope` or `maybe`. The message is the fixed message S1 uses for that type, with the token not interpolated. S1 A18 and S1 A19 are the top-level forms of the same rule. |
| C65 | `POST /guest/items/:itemId/submit` | `guestDraftThenEmptySubmitLeavesRawBody` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Draft save stores `ear_surgery.had: true` and `ear_surgery.secret` set to a sentinel, and omits required `details`. Submit sends no `answers` field. Status 422. The item is not `submitted`. The in-progress row still has `ear_surgery.had` and the sentinel. Clearing the row on 422, or replacing it with a pruned map, fails the test. |

Retired in this revision, and not reintroduced: C24 (a composite document fails parse, and `allowOther` is stripped) and C25 (a dotted key is dropped and the submit succeeds). Retired arms, on rows that stay: C26 no longer asserts that a question id `constructor` parses; C27 no longer asserts that a duplicate returns 201; C29 no longer asserts that a dotted key is dropped when the body carries another `schemaVersion`. C1 and C8 hold the parse that replaced C24. C15 and C16 hold the unknown-key rejection that replaced C25.

S1's retired ids are not cited: S1 A2, S1 A3, S1 A10 through S1 A15, S1 A20, S1 A22, S1 A27, S1 A34, and the old halves of S1 A40 and S1 A42 that accepted a reserved question id or dropped a dotted key. S1 A37 still means duplicate codes, now for every form.

`packages/types/vitest.config.ts` coverage `include` lists `src/marketingListName.ts`, `src/audiogram/audgDataV1.ts`, and the S0 type modules at `:12-22`, with a 90 per-file bar. Add the composite module, `visibleAnswers.ts`, and `plainText.ts`. Do not remove an existing entry and do not lower a threshold. Do not add `questionnaires.ts`. If S1 already added `answerPath.ts`, leave it.

## Craft

1. **R1.2.** The composite schema, `addressablePaths`, `visibleAnswersInOrder`, `acceptVisibleAnswers`, `validateCompositeFields`, `isEmpty`, `prune`, and `questionnaireCsvCell` live in `@quiver/types`. core-ui renders them.
2. **R1.1.** The composite module and `visibleAnswers.ts` do not import `apps/` or `packages/core-ui`. They do not import the marketing CSV helper.
3. **R1.3.** The runner already imports `@quiver/types` (S0 craft item 3). S2 does not open a package and does not copy the schema into core-ui.
4. **R3.4 and R3.5.** Submit rules stay in `validateQuestionnaireAnswers` and the type modules. Visibility for every form is `visibleAnswersInOrder` only. The routes stay as they are. Sub-field dispatch is the control map, not a new `switch`.
5. **R3.6.** `composite` is one more arm of the one discriminated union. The S0 lint still bans a `switch` on `.type` in the three files it names.
6. **R3.7.** `questionnaires.ts` is 458 lines on this master. The composite module, `visibleAnswers.ts`, and `plainText.ts` are the new files. S2 does not add the walk to `questionnaires.ts`. After S1 lands, re-cite the line count and keep this file at or under 500.
7. **R4.1.** Failures stay `sendProblem` on the existing 422 paths (`questionnaires.ts:305-308`, `guest.ts:413-416`).
8. **R5.2 and R5.3.** New public names are exported by name from `packages/types/src/index.ts`.
9. **R10.1 and R10.2.** The table names the edit that turns each test red. Assertions are status codes, stored keys, problem text, labels, and score values.
10. **R10.5.** Hidden drop, a hidden sub-field opening a later question, a hidden question opening a sub-field, a composite hidden by its own rule, missing required, unknown key, oversize text, the `100kb` body through `app.ts:349`, duplicate code, reserved sub-field id, a dotted sub-field id, later sibling, unselected specify text, a wrong type that echoes, and a guest 422 that erases the draft are the negative cases.
11. **R10.6.** Schema, prune, path, and formula tests do not mount Express. The route rows are the ones that require the router and MySQL. C58 is the row that boots `createApp`. Render tests mount the runner.
12. **R10.7.** New fixtures are inline. S0 rulings row 8.1 stays in force for the scoring test file. S2 does not edit the five licensed fixtures.

## Docs

Update `docs/questionnaire-platform.md`, then run `pnpm updocs`. The page is on the operator-docs manifest. Do not link this plan, `AGENTS.md`, or `.cursor/` from it.

Section 3 gains `composite` and the option-level `allowOther` flag on the one schema, `schemaVersion` 1. That wording replaces "flag on the select". Sub-field answers are `qid.sub` keys. A sub-field id is one segment of at most 64 characters. The specify text on a top-level select is `qid.other`. Inside a composite, the workaround for D5 is a free-text sibling shown when the select sub-field equals the author's `other` code. Hidden answers are omitted on submit because the one walk judges each rule against the accepted-so-far map. D4 (two to twenty sub-fields) and D5 are the recorded limits. Section 4 gains sibling `showIf`. Those paths are stored absolute and rebased onto the row prefix when `validateCompositeFields` runs for a later grid. A question-level rule cannot target the composite's own sub-fields. The seven existing types stay, and `composite` is added. The page states that the questionnaire CSV export on QVR-96 runs each answer cell through `questionnaireCsvCell` after NFKC, and that the on-screen answer is the typed text. It also states the `100kb` JSON body cap and that a guest validation failure leaves the submitted raw body on the in-progress row.

No other operator page changes. Identity architecture does not gain an environment variable.

## Completeness bar (for the implementation PR)

1. **Types.** `composite` and `allowOther` live in `@quiver/types`. Paths are opaque strings. No numeric id becomes a client handle. `schemaVersion` stays the literal `1`.
2. **Route + guard.** Catalog routes stay `requireOperator()` (`questionnaires.ts:417`). Guest submit stays `requireGuest` on `/guest`. No new guard. PHI reads stay on `getResponse`.
3. **api-client.** No new method. `submitTestResponse` and `createTestAssignment` are the methods the admin UI already imports. Guest apps already post the answer map.
4. **UI.** The runner shows composite sub-fields and the specify box, including the hidden state. The response detail lists stored sub-fields. Loading, empty, and error on that page stay as they are. Care and Apex have no new screen.
5. **Docs.** `docs/questionnaire-platform.md`, then `pnpm updocs`.
6. **PHI audit.** No new PHI read or write. Test-response audit details stay `{ slug, version, isTest: true }`. Problem bodies and success audit details do not contain answer text. C63.
7. **Denial test.** `testResponseDropsHiddenSurgeryDetails` fails if server prune is removed. `hiddenCompositeSubFieldCannotRevealLaterQuestion` fails if a hidden sub-field is still visible to a later question. `testResponseRejectsUnknownSubField` fails if an unknown key is stored. `bodyOver100kbIsRejected` fails if `app.ts:349` raises the JSON limit.

## Out of scope

Repeating groups and structured address or phone types (card non-goals). The S3 row grid, other than calling `validateCompositeFields` with a prefix. Prefill (QVR-50) and red-flag evaluation, other than emitting `addressablePaths`. Editing slug renderers. Cleaning up the sanitization classification map is QVR-149, blocked by QVR-54. A new flag, Terraform, IAM, or a task environment value. Writeback to Suno or Noah. File upload. A questionnaire CSV route (QVR-96). The operator-docs `MarkdownView`. Marketing, locations, ledger, CDR, and org-import CSVs. Rewriting stored `workflow_response.answers`. Merging `isEmpty` with showIf `answered`. QVR-94 is absorbed by S1 (S1 A37); S2 does not keep an accept-duplicates path. QVR-95 is absorbed by QVR-47. It stays open until this implementation merges, and then it gets closed.

## Questions for LeBron

None.

QVR-94 is absorbed by S1 (LeBron Q3, S1 A37). This plan rejects duplicate codes on every form, including a composite sub-field (C27, S1 D12). QVR-95 is absorbed by QVR-47. It stays open until QVR-47's implementation merges, and then it gets closed. The first questionnaire CSV export is QVR-96. A later cleanup of the sanitization classification map is QVR-149, blocked by QVR-54.

## Left to a human

None. The card excerpt for this fold-in has no step that starts with "Human step:".
