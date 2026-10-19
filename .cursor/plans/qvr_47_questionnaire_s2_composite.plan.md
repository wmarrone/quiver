---
name: QVR-47 composite fields
overview: "S2 adds the composite item type, sibling showIf on sub-fields, and allowOther on v2 selects. Answers stay flat qid.sub keys. Hidden sub-fields are dropped on the real submit routes. No grid, no repeating group, no v1 change. Plan only."
todos:
  - id: registry
    content: Add the composite type module and v2-only allowOther on select options, emitting qid.sub paths
    status: pending
  - id: server-prune
    content: Drop hidden sub-fields and enforce X.5 limits on test-response and guest submit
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

No application code in this change. S2 adds one item type, `composite`, and an `allowOther` flag on v2 select options. It does not add a column, a migration, a feature key, or a second flag.

Checked against master `7604305b`. S0's plan is on master via [PR 28](https://github.com/arrow-audiology/quiver/pull/28). S1's plan is [PR 46](https://github.com/arrow-audiology/quiver/pull/46), head `1f2e230f`. This plan links to both. It does not restate them.

S2 is built on these seams:

- [What S0 builds](qvr_53.plan.md#what-s0-builds) — one module per item type. `prune` on the seven types stays the identity ([rulings table](qvr_53.plan.md#rulings-table) row 3).
- [Bob (a)](qvr_53_bob_rulings.md) — `addressablePaths` is branded in the slice that has a second consumer. S1 is that slice.
- [What S1 builds](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#what-s1-builds) — `schemaVersion` 2, flat path keys, `AnswerPath`.
- [Answer paths](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#answer-paths) — grammar `qid`, `qid.sub`, `qid.row.col`, prior-only `isPriorAddressablePath`, reserved names.
- [showIf, scoring, validation](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#showif-scoring-validation) — v2 reads `path`, `pruneV2Answers` calls registry `prune`, unknown keys are one `_unknown` error.
- [Decision ledger](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger) — D4 flat keys, D5 no type emits a subpath yet, D16 4000-character free text, D17 duplicate option codes, D19 reserved ids on v2 only, D20 messages do not echo answers.
- [S1 out of scope](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#out-of-scope) — new item types belong to S2.

Implementation starts after the S0 registry and the S1 seam have landed. Line numbers below are master `7604305b`, before those moves. The implementation re-cites after they land.

S0 ruling 1 still holds. This plan does not import, stub, or specify a prefill API. Red-flag evaluation and the S3 row grid are later consumers of `addressablePaths`. They are not built here.

## Open questions

No product question blocks this slice. The brief says it is fully specced. Blackhat and Bob both returned OK. The build does not wait on a ruling.

Three wording gaps can be read two ways. This plan implements a default for each. Overturning a default changes the rows named on it.

1. **`allowOther` site.** The card says a flag on select definitions. Bob's OK calls it an option flag (N2). **This plan implements:** `allowOther: true` on at most one option of a v2 `single_select` or `multi_select`. It does not add a question-level boolean and it does not invent an option code. Overturning it changes C8, C9, C13, and C14.
2. **Onset "not both".** Requirement 4 says a hidden sub-field is dropped. The onset acceptance line says the server enforces not both. **This plan implements:** onset is sibling `showIf` on flat keys, and submit drops the hidden value. A body with `onset.mode = years` plus both value keys stores years and omits the event key. That body is not a 422 just because the hidden key was present. A missing `mode`, or a missing visible required value, is still a 422. Overturning this to "reject whenever both value keys are present" changes C11 and C12.
3. **CSV formula neutralization without a CSV export.** No questionnaire route writes a CSV (`apps/web/src/routes/admin/questionnaires/` has no export). **This plan implements:** `questionnaireCsvCell` in `@quiver/types`, tested, and not called by a route. Staff and respondent displays keep the characters the person typed and render them as text. Overturning this to "prefix the visible answer" changes C20 and C32.

## Render audit

Care and Apex do not need a screen of their own.

- `apps/care/src/App.tsx:300-301` and `apps/apex/src/App.tsx:301-302` render `getCustomRenderer(slug) ?? QuestionnaireRunner`.
- The slug map (`packages/core-ui/src/components/questionnaire/renderers.tsx:7-15`) is `clinic-persona-assess` and `mini-cog` only. Those two stay on the S0 list of files this slice does not edit.
- There is no second question-type switch under `apps/care` or `apps/apex`.

Composite and `allowOther` land in `@quiver/core-ui` (`CompositeFields` and the select controls). Web, Care, and Apex pick them up by shipping that package. This slice does not add a file under `apps/care` or `apps/apex`.

The staff response table is a different surface. It prints `response.answers[q.id]` (`apps/web/src/routes/admin/questionnaires/[slug]/responses/[responseId].tsx:110`). A flat `qid.sub` key would miss that row. S2 teaches that table to walk `addressablePaths`.

## What S2 builds

`composite` joins the v2 question union only. A v1 document keeps the seven types in `QUESTION_TYPES` (`questionnaires.ts:5-13`) and `questionSchema` (`:118-126`). A v1 document whose question `type` is `composite` fails parse. v1 select schemas do not grow `allowOther`. Zod's default strip drops that key on a v1 option, so a v1 definition cannot store the flag.

A composite definition:

- The question fields already on `questionBaseSchema` (`questionnaires.ts:61-69`): `id`, `prompt`, `helpText`, `required`, `sectionId`, `order`, and an optional question-level `showIf`.
- `subFields`: two to twenty entries. Each entry is one of the seven S0 types. It has `id`, `prompt`, `required`, the type's own constraints, and an optional v2 `showIf`. It has no `sectionId` and no `order`. Array order is the order.
- A sub-field `type` of `composite` fails parse. Repeating groups and structured address or phone types stay out (card non-goals).

The three shapes the card names are ordinary composites. There is no either/or type and no unit type.

| Shape | Sub-fields | Visibility |
| --- | --- | --- |
| Ear surgery | `had` boolean, `details` free text | `details.showIf` is `{ operator: 'equals', path: '<qid>.had', value: true }` |
| Number + unit | `value` numeric, `unit` single select | Both stay visible. Both are stored. |
| Onset | `mode` single select (`years`, `event`), `years` numeric, `event` free text | `years` shows when `mode` equals `years`. `event` shows when `mode` equals `event`. |

Bob asked for a stated onset shape so scoring does not guess. The stored shape is flat, because [S1 D4](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger) forbids a nested answer object. For question id `onset` the keys are `onset.mode`, `onset.years`, and `onset.event`. There is no answer at `onset`. A nested object submitted at `onset` is an unknown key.

### Paths

`addressablePaths` on a composite returns one `AnswerPath` per sub-field, in array order: `parseAnswerPath(qid + '.' + sub.id)`. It does not return the question id. The question id has no value.

Question-level `showIf` stays attached at the question id, as [S1 answer paths](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#answer-paths) describe. That attachment is not a stored key. A question-level rule still cannot see the composite's own sub-fields, because those paths are not earlier than the question id.

A sub-field rule is attached at that sub-field's path. `isPriorAddressablePath` allows an earlier sibling in the same list, or a path on an earlier question. A later sibling, the same path, or a later question fails parse. Sub-field `showIf` uses the v2 rule (`path`, plus `not_equals`). A `questionId` rule on a sub-field fails parse.

`parseAnswerPath` still rejects `constructor`, `prototype`, and `__proto__`. A v2 sub-field id in that set fails parse. v1 question-id parsing stays as it is ([S1 D19](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger)).

Duplicate sub-field ids inside one composite fail parse. Question ids stay unique (`questionnaires.ts:234-241`). A sub-field path cannot collide with a question id, because question ids contain no dot.

The shared validator is `validateCompositeFields(def, answers, prefix)` in the composite module. S2 calls it with `prefix = def.id`, so the paths are `qid.sub`. The same function accepts another prefix. S3 will call it once per row with `prefix = qid.row` and get `qid.row.col`. S2 does not register a grid type and does not read a `rows` property. A call with prefix `visit.row1` is how the test proves the engine is not hard-coded to `def.id`.

### allowOther

On a v2 `single_select` or `multi_select`, at most one option may set `allowOther: true`. Zero is valid. Two fails parse. The flag is not legal on a select that is itself a composite sub-field, because the specify path would be a third segment and that shape belongs to S3.

The select answer stays at `qid` (a code, or an array of codes). The specify text is `qid.other`. `addressablePaths` returns `[qid]` when no option sets the flag, and `[qid, qid.other]` when one does. `optionCodes` stays the author's set. Scoring `optionWeights` is required on the select path only. The `qid.other` path is free text: it does not require `optionWeights`, and a weight key is not checked against it.

The specify control's accessible name is `Please specify`. There is no i18n catalog in `apps/` (no `useTranslation` or `react-intl`). Author prompts still come from the schema. Fixed chrome stays English, matching the runner's current copy.

When the flagged code is selected (`===` for single select, `includes` for multi select, the same split as [S1 D3](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger)), the text is visible and required. When it is not selected, the text is hidden and the server drops `qid.other`.

### Server rules

`pruneV2Answers` remains the only submit caller of registry `prune` ([S1 D10](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger)). The seven scalar `prune` implementations stay the identity when the definition has no `allowOther`. A v2 select whose option sets `allowOther` returns the select value and omits `qid.other` when that option is not selected. Composite `prune` returns only the visible sub-field keys. A hidden question still contributes no keys, because `pruneV2Answers` only calls `prune` for visible questions.

v2 submit, through `validateResponseForSubmit` (`scoring.ts:21-49`):

- An own key that is not in `addressablePaths` fails with one `{ questionId: '_unknown', message: 'Unknown answer key', count }` ([S1 D20](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger)). The message and the count do not include the key or the value.
- A visible required sub-field that is empty fails with `{ questionId: '<qid.sub>', message: 'This question is required' }`. Empty matches today's `isAnswerEmpty` (`questionnaires.ts:429-434`): `undefined`, `null`, trim-empty string, `[]`. `false` and `0` are present.
- A hidden required sub-field that is absent is accepted. A hidden key that was submitted is absent from the stored map.
- The parent `required` flag does not look for a value at `qid`. Sub-field `required` is the rule.
- Free-text sub-fields and `qid.other` use [S1 D16](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger). No `maxLength` means 4000 characters. 4001 fails with `Text is too long`. The body does not contain the text. An author `maxLength` still caps the field, and it cannot exceed 10000 (`freeTextQuestionSchema`, `questionnaires.ts:83-87`).
- A multi-select sub-field uses [S1 D17](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger): duplicate codes fail with `Duplicate option`, and the array length is at most `options.length`. v1 still accepts a duplicate. That bug stays QVR-94.
- Wrong types and unknown option codes fail with a fixed message. The submitted token is not interpolated.
- The schema version is the pinned definition's `schemaVersion`. A `schemaVersion` field on the submit body does not choose it.

`saveItemDraft` (`guestPacketService.ts:105-127`) stays lenient. Guest submit still writes the raw body before validation (`guestPacketService.ts:160-162`) and, on failure, leaves the item unsubmitted (`guest.ts:431-438`). The test-response route still validates before the insert at `questionnaireCatalogService.ts:269-278`.

Composite `isEmpty(def, answers)` is true only when every sub-field value is empty under `isAnswerEmpty`. It is not the required check. The required check walks visible sub-fields. `false` and `0` keep the S0 split from [rulings table](qvr_53.plan.md#rulings-table) row 4.

A score term on `onset.years` uses that path. [S1](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#showif-scoring-validation) already looks up v2 terms by `path`. S2's job is to emit the path and to require `optionWeights` when that path's value kind is a select. A term on `qid.other`, or on a free-text sub-field, is not a select term. `resolveTermValue`'s math stays. A free-text string still contributes 0.

### Render

`QuestionnaireRunner` (`QuestionnaireRunner.tsx:66-75` and `:139-147`) today writes `answers[questionId]`. S2 merges a path patch: `onAnswer(path, value)` sets or deletes that own key. Scalar questions still write their question id. Composite and the specify box write `qid.sub` and `qid.other`.

`CompositeFields` looks up each visible sub-field in the S0 control map. It does not switch on `sub.type`. The composite root is `flex w-full flex-col gap-4` inside the runner's existing `max-w-2xl` column (`QuestionnaireRunner.tsx:117`). That one column is the phone, iPad, and desktop layout. jsdom does not measure viewports. The class list is the guard against a horizontal row.

Each sub-field label's `htmlFor` is `q-` plus the path. The control id matches. The specify input's accessible name is `Please specify`, and its id is `q-` plus `qid.other`.

Client-side hiding removes the control. The server tests still send the hidden key, so a client-only hide does not satisfy requirement 4.

The runner's error map gains path keys. `jumpToFirstError` (`QuestionnaireRunner.tsx:46-52`) resolves `qid.sub` to the owner question by the first path segment, then jumps to that question's section.

Staff response detail lists the composite prompt once, then one row per addressable path that is present in the stored answers. The row's label is the sub-field prompt. The cell uses that sub-field's `formatAnswer`. A hidden sub-field has no stored key and no row. Text is a React child. `formatAnswer` does not prefix a spreadsheet apostrophe.

`questionnaireCsvCell` lives in `packages/types/src/schemas/questionnaires/plainText.ts`. It copies the marketing rule (`apps/api/src/services/marketing/columnValues.ts:82-89`): a cell whose leading spaces, tabs, or line breaks are followed by `=`, `+`, `-`, or `@` gains a leading apostrophe, and `"`, comma, and line breaks are quoted. Questionnaire code does not import the marketing module. No route calls `questionnaireCsvCell` in S2.

## Touched code

Callers are from `rg` on master `7604305b`. S0 and S1 move several of these. S2 edits the post-S1 seams.

| Symbol | File | What S2 changes |
| --- | --- | --- |
| `QUESTION_TYPES`, `questionSchema` | `packages/types/src/schemas/questionnaires.ts:5-13`, `:118-126` | v2 union gains `composite`. v1 union stays the seven. |
| `selectOptionSchema` | `questionnaires.ts:28-31` | v2 option schema gains optional `allowOther`. v1 schema stays this object. |
| `showIfRuleSchema` | `questionnaires.ts:36-57` | Unchanged object. Sub-fields use the S1 v2 sibling (`path`, `not_equals`). |
| `evaluateShowIf` | `questionnaires.ts:403-416` | Not rewritten. Sub-field visibility calls it. |
| `isAnswerEmpty` | `questionnaires.ts:429-434` | Behavior copied by sub-field `isEmpty`. The v1 function stays. |
| `validateQuestionnaireAnswers` | `questionnaires.ts:500-525` | v1 body stays. v2 branch asks composite and allowOther `prune` via `pruneV2Answers`. |
| `pruneToVisibleAnswers` | `questionnaires.ts:388-400` | v1 only. Still not a caller of registry `prune`. |
| `resolveTermValue` | `scoring.ts:56-82` | Math unchanged. The path's value kind decides whether `optionWeights` is required at parse. |
| `validateResponseForSubmit` | `scoring.ts:21-49` | Still the submit validator. No new branch in the route. |
| `submitTestResponse` | `questionnaireCatalogService.ts:218-280` | Unchanged control flow. Validation before the save at `:269-278`. |
| `submitItem` | `guestPacketService.ts:129-187` | Unchanged control flow. Raw save at `:160-162`, then the same validator. |
| `postTestResponse` | `apps/api/src/routes/questionnaires.ts:267-318` | Unchanged. 422 still returns `e.errors` (`:305-308`). Audit details stay `{ slug, version, isTest: true }` (`:291`). |
| Guest submit | `apps/api/src/routes/guest.ts:399-438` | Unchanged. 422 detail stays `One or more answers failed validation.` plus `errors`. |
| `QuestionnaireRunner` | `QuestionnaireRunner.tsx:66-75`, `:139-147` | Path patch and path errors. |
| `QuestionField` / control map | `QuestionField.tsx:44-66` | S0 map gains the composite entry. Select controls render the specify box. The map lookup replaces a new `switch`. |
| Response detail | `[responseId].tsx:22-41`, `:101-118` | One row per stored sub-field path. |
| `getCustomRenderer` | `renderers.tsx:13` | Not edited. Care `App.tsx:300-301`, Apex `App.tsx:301-302`, admin `[version].tsx`. |

Not edited, and their callers stay as they are:

- Slug renderers (`MiniCogRenderer`, `ClinicPersonaRenderer`).
- `saveItemDraft`.
- `getResponse` PHI gate (`questionnaires.ts:234-237`). S0 owns that test.
- `publishQuestionnaire` and `questionnaire.schema-v2`. A composite definition is `schemaVersion: 2`, so S1's publish gate already covers it. S2 adds no setting and no `FEATURE_KEYS` entry.
- Guest cookie, `/guest` mount, and `X-Org-Context`.
- `packages/api-client` `questionnaires.ts`. `submitTestResponse` and `createTestAssignment` already exist. The runner does not gain an HTTP client.

## Decision ledger

| # | Decision | Why |
| --- | --- | --- |
| D1 | `allowOther` is a boolean on at most one v2 option. | Open question 1. Bob N2. The card's "on select definitions" means it is not a new item type. |
| D2 | Onset exclusivity is drop of the hidden key, not a 422 for sending it. | Open question 2. Requirement 4 and [S1's hidden-path rule](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#showif-scoring-validation). |
| D3 | Onset keys are `qid.mode`, `qid.years`, `qid.event`. No value at `qid`. | Bob's nit, flattened by S1 D4. |
| D4 | Sub-fields are the seven S0 types. Two to twenty. No nested composite. | Card examples. The cap bounds an operator-authored definition. |
| D5 | `allowOther` is illegal on a select sub-field. The specify path is `qid.other`. | A third segment is S3's `qid.row.col` ([S1 answer paths](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#answer-paths)). |
| D6 | `optionCodes` does not gain a synthetic code. `qid.other` is free text for scoring. | Card requirement 3. |
| D7 | Composite `addressablePaths` returns sub-paths only, in array order. | Requirement 5. The parent id is the showIf attachment, not a stored answer. |
| D8 | `validateCompositeFields(def, answers, prefix)` is the shared engine. | Card requirement 6. S3 passes `qid.row`. S2 does not build the grid. |
| D9 | Parent `required` does not read `answers[qid]`. | There is no parent value. Sub-field `required` is the rule. |
| D10 | v1 unions, v1 prune, and v1 extra-key dropping stay as they are. | Card flag and the S1 v1-unchanged rows. |
| D11 | Free text and specify text use the 4000 / author `maxLength` cap. Messages do not echo the text. | [S1 D16 and D20](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger). Blackhat X.5 and X.1. |
| D12 | Display escapes by React text. `questionnaireCsvCell` is the CSV encoder and has no route caller. | Open question 3. Prefixing the staff cell would change the words the operator reads. |
| D13 | One column, `flex-col`, label `htmlFor` per path. No Care or Apex source file. | Render audit. X.11. |
| D14 | No new api-client method, flag, Terraform, or IAM. | Routes already submit the answer map. Publish stays S1's setting. |
| D15 | Specify label is the English string `Please specify`. | No i18n library in the apps. Author prompts stay in the schema. |
| D16 | Sub-field select terms require `optionWeights` on that path. The text path does not. | [S1 D21](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger), applied to the path's value kind. |

## Invariants

- The five fixtures under `packages/types/src/fixtures/` stay `schemaVersion: 1` and are not edited. Their parse, validate, and score results stay the results S0 and S1 lock.
- A v1 document with `type: 'composite'` fails parse. A v1 option does not retain `allowOther`.
- A v1 submit that includes a dotted key still drops that key and succeeds. It does not 422.
- No migration reads or writes `workflow_response.answers`.
- A stored v2 composite answer has no object at the question id. Each present value sits on a `qid.sub` key.
- A hidden sub-field key is absent after a successful test-response and after a successful guest submit.
- A visible required sub-field that is empty fails both routes. A hidden required sub-field that is absent succeeds.
- Onset with `mode` `years` does not store `onset.event`. Onset with `mode` `event` does not store `onset.years`. Onset without `mode` is a 422 on both routes.
- Selecting the `allowOther` option without text is a 422. Selecting another option does not store `qid.other`.
- `optionCodes` and a passing `optionWeights` map are the author's codes. The specify text does not change the select score.
- An unknown sub-field key is a 422 with one `_unknown` error. The body contains neither the key nor the value.
- 4001 characters of detail or specify text is a 422, and the body does not contain that text. 4000 succeeds.
- A duplicate code on a v2 multi-select sub-field is a 422 with `Duplicate option`. A v1 duplicate still succeeds.
- Reserved sub-field ids fail v2 parse. A v1 question id `constructor` still parses.
- A sub-field `showIf` that points at a later sibling or a later question fails parse.
- Submit uses the pinned definition. The body's `schemaVersion` does not switch the rules.
- Successful test-response audit details stay `{ slug, version, isTest: true }`. Guest problem detail stays the fixed sentence. Neither gains answer text.
- `questionnaire.schema-v2` stays the only publish switch. S2 does not add a key.
- Slug renderers do not render `composite`. A v2 composite body on `mini-cog` or `clinic-persona-assess` is not a supported path.

## Attack surface

Definitions are not PHI. Answers may be. S2 does not add a response read. `getResponse` (`questionnaires.ts:234-237`) stays the PHI gate S0 tests. New tests use synthetic sentences written in the test. They are not loaded from a file, a capture, or a patient payload (R10.7).

| Surface | What goes wrong | Guard |
| --- | --- | --- |
| Hidden details stored and scored | The client hides the box and still posts the text | C5 and C6 send the hidden key. The stored row lacks it. `pruneV2Answers` is the drop. |
| Both onset values stored | A client posts years and event | C11 and C12. The unselected key is absent. C41: no `mode` is 422 and the guest item stays unsubmitted. |
| Specify text optional, or stored when another option is chosen | Scoring and later readers see a second answer | C13, C14, C45, C46 require the text when the flagged code is selected. C33 drops it otherwise. |
| Unknown `qid.secret` stored | Extra keys bypass showIf | C15 and C16. Test-response creates no row (`questionnaireCatalogService.ts:269-278`). Guest stays `in_progress` (`guestPacketService.ts:160-162`, `guest.ts:431-438`). |
| Answer text in the 422 body or the audit row | PHI leaves in a problem document | C15, C16, C18, C34. Messages are the fixed strings. Audit details stay slug, version, and `isTest`. |
| 4001-character free text stored | The body limit is the only cap on v1 | C18 and C34. Cap is [S1 D16](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger). |
| HTML or a formula executed in the runner or the staff table | A prompt or an answer interpolated as HTML | C19, C32, and C51. React text nodes. `formatAnswer` does not prefix an apostrophe. |
| Formula executed after a CSV paste | No questionnaire CSV exists today | C20 locks `questionnaireCsvCell`. No route calls it (open question 3). |
| `constructor` accepted as a sub-field id or key | A prototype property read as an answer | C26 at parse. C15 rejects an unknown own key. v2 checks stay on `Object.hasOwn` and a `Set` ([S1 D19](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#decision-ledger)). |
| Body `schemaVersion` picks the rules | A v2 form validated as v1 would drop unknown keys instead of rejecting them | C29 on both routes. |
| v1 forms start 422-ing dotted keys or rejecting `constructor` | Published v1 behavior moves | C24 and C25. |
| Grid forked beside the composite validator | S3 reimplements showIf and prune | C17 calls `validateCompositeFields` with prefix `visit.row1`. |
| Draft holds a hidden key until submit | `saveItemDraft` is lenient | Same as S1. Successful submit stores `validation.answers`. The guest failure tests assert the item is not `submitted`. |

## Deploy order

Web, Care, and Apex bundles that contain `CompositeFields` and the specify control ship before an operator publishes a definition that uses `composite` or `allowOther`.

The code can ship in one release. Publish stays behind `questionnaire.schema-v2`, default off, from [S1 deploy order](https://github.com/arrow-audiology/quiver/blob/1f2e230fbeb8030f528d28079dd5f922b3a2e426/.cursor/plans/qvr_54_questionnaire_s1_schema_v2.plan.md#deploy-order). A runner that already has S1's update-required state and does not yet know `composite` shows "This form needs an update — please refresh" for a composite schema, once that frontend is serving the S1 runner. Patients only receive published definitions. Draft create and the admin test runner stay available while the flag is off.

There is no Terraform change, no task-role change, and no new environment variable.

## Tests in, tests out

Each row has an id, the entry point the test calls, and the file. Answers and prompts are written in the test (R10.7). Licensed fixture files are not given new sentences.

Server rules are exercised on `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit`. Helper tests do not replace those rows.

The integration file is `tests/integration/questionnaires/composite.api.integration.test.ts`. `apps/api/vitest.integration.config.ts:49-51` already includes `tests/integration/**/*.test.ts` on both branches. The file uses `describeDb` from `tests/integration/setup.ts` and mounts `createQuestionnairesRouter` and `createGuestRouter`. Slugs use `generateSlug()` because `workflow_definition.slug` is `varchar(24)`. Guest rows follow the test-assignment arrangement in `questionnaireCore.api.integration.test.ts:202-223`: operator `POST /api/questionnaires/test-assignment`, then the guest agent. Definitions stay draft. The publish flag is not required for the test runner or a test assignment.

Card lines map to those ids:

| Card line | Ids |
| --- | --- |
| R1. Composite groups yes/no + text, number + unit, and either/or | C1, C2, C3, C39 |
| R2. A sub-field is shown and required from a sibling | C4, C28, C36, C37, C38, C49 |
| R3. `allowOther` on a select; option codes and scoring stay stable | C7, C8, C9, C33 |
| R4. Hidden sub-fields are dropped on the server | C5, C6, C23, C33 |
| R5. Each sub-field is `qid.sub` for scoring, red flags, prefill, and grids | C10, C17, C30 |
| R6. One composite engine; S3 is rows times that engine | C17 |
| R7. Free text follows X.5 | C18, C19, C20, C32, C34, C51 |
| R8. Phone, iPad, and desktop, with a label per sub-field | C21 |
| AC. Ear surgery Yes reveals details; No hides them and the server drops them | C4, C5, C6 |
| AC. Onset accepts years or event text, not both | C3, C11, C12, C41 |
| AC. "How did you hear about us: Other" reveals and requires the text | C7, C13, C14 |
| AC. An unknown sub-field key is rejected | C15, C16 |
| Tests named on the card. Registry schema, isEmpty, prune, paths | C1, C10, C22, C23 |
| Tests named on the card. Server prune | C5, C6 |
| Tests named on the card. A11y component test | C21 |
| Blackhat X.6. Pinned version, types, options, hidden sub-fields dropped | C5, C6, C15, C16, C29, C36 |
| Blackhat X.1. No PHI in the error body | C15, C16, C18, C34 |
| v1 unchanged. Reserved ids, duplicate cap, length cap, prior-only showIf | C24, C25, C26, C27, C28, C35 |

| Id | Entry | Named test | Removing the guard |
| --- | --- | --- | --- |
| C1 | `questionnaireSchema` | `compositeGroupsThreeShapes` in `packages/types/src/__tests__/composite.schema.test.ts` | The ear-surgery, number-and-unit, and onset definitions parse as `schemaVersion` 2. One sub-field fails parse. A sub-field whose `type` is `composite` fails parse. |
| C2 | `QuestionnaireRunner` | `compositeRendersNumberAndUnit` in `packages/core-ui/src/components/questionnaire/__tests__/CompositeFields.a11y.test.tsx` | The numeric prompt and the unit prompt are both visible labels. |
| C3 | `validateQuestionnaireAnswers` | `onsetAnswerIsFlatModeYearsOrEvent` in `packages/types/src/__tests__/composite.schema.test.ts` | Answers `onset.mode`, `onset.years` validate. An object at `onset` is an unknown-key failure. A successful result has no `onset` key. |
| C4 | `QuestionnaireRunner` | `earSurgeryYesRevealsDetails` in `packages/core-ui/src/components/questionnaire/__tests__/CompositeFields.a11y.test.tsx` | `had: true` shows the details textbox. `had: false` does not. The details prompt is a label either way only while the control is mounted. |
| C5 | `POST /api/questionnaires/:slug/:version/test-response` | `testResponseDropsHiddenSurgeryDetails` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Body has `ear_surgery.had: false` and `ear_surgery.details` set to a sentinel sentence. Status 201. The stored answers have the boolean and no details key. The sentinel is not in the response body. Leaving `prune` as the identity keeps the key and fails the test. |
| C6 | `POST /guest/items/:itemId/submit` | `guestSubmitDropsHiddenSurgeryDetails` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Same body. Status 200. Stored answers omit the details key. The item is `submitted`. |
| C7 | `QuestionnaireRunner` | `otherRevealsSpecifyField` in `packages/core-ui/src/components/questionnaire/__tests__/CompositeFields.a11y.test.tsx` | Choosing the option with `allowOther` shows a textbox whose accessible name is `Please specify`. Choosing another option removes it. |
| C8 | `questionnaireSchema` | `allowOtherDoesNotChangeOptionCodesOrWeights` in `packages/types/src/__tests__/composite.schema.test.ts` | `optionCodes` equals the author's codes. A score term whose `optionWeights` keys are exactly those codes parses. `qid.other` does not require `optionWeights`. Adding a synthetic code to the set fails the equality. |
| C9 | `computeScores` | `allowOtherTextIsNotScored` in `apps/api/src/services/questionnaires/__tests__/scoring.test.ts` | Option weight for `other` is 2. Answers are the code `other` and specify text `radio`. The score is 2. Folding the text into the select value scores 0. |
| C10 | `addressablePaths` | `compositePathsAreQidSub` in `packages/types/src/__tests__/composite.schema.test.ts` | Ear surgery returns `ear_surgery.had` then `ear_surgery.details`. A select with `allowOther` returns `hear.channel` then `hear.other`. A select without the flag returns only the question id. A third segment fails the expectation. |
| C11 | `POST /api/questionnaires/:slug/:version/test-response` | `testResponseOnsetStoresOnlyTheSelectedBranch` in `tests/integration/questionnaires/composite.api.integration.test.ts` | `mode` `years`, both value keys sent. Status 201. Stored answers have `onset.years` and no `onset.event`. The swapped `mode` stores event and omits years. A 422 on this body fails the test (D2). |
| C12 | `POST /guest/items/:itemId/submit` | `guestSubmitOnsetStoresOnlyTheSelectedBranch` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Same body. Status 200. The unselected key is absent. The item is `submitted`. |
| C13 | `POST /api/questionnaires/:slug/:version/test-response` | `testResponseRequiresOtherText` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Flagged code selected, text missing or whitespace. Status 422. No response row. `questionId` is `hear.other`. The message is `This question is required`. A sentinel sent on a different key is not in the body. |
| C14 | `POST /guest/items/:itemId/submit` | `guestSubmitRequiresOtherText` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Same body. Status 422. The response row stays `in_progress`, the item is not `submitted`, and `scores` is null. The body does not contain the sentinel. |
| C15 | `POST /api/questionnaires/:slug/:version/test-response` | `testResponseRejectsUnknownSubField` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Own key `ear_surgery.secret` and a sentinel sentence. Status 422. No response row. One error `{ questionId: '_unknown', message: 'Unknown answer key', count: 1 }`. The body contains neither the key nor the sentence. Pruning the key instead of rejecting it fails the test. |
| C16 | `POST /guest/items/:itemId/submit` | `guestSubmitRejectsUnknownSubField` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Same body. Status 422. The item is not `submitted`. The body contains neither the key nor the sentence. The raw draft may still hold the key (`guestPacketService.ts:160-162`). |
| C17 | `validateCompositeFields` | `compositeValidatorHonorsPathPrefix` in `packages/types/src/__tests__/composite.schema.test.ts` | Prefix `visit.row1`. A hidden sub-field key `visit.row1.event` is dropped. A later-sibling `showIf` is not involved; the visible key `visit.row1.years` remains. Hard-coding `def.id` as the prefix keeps `visit.row1.event` and fails the test. `QUESTION_TYPES` has no `grid` and no `matrix`. |
| C18 | `POST /api/questionnaires/:slug/:version/test-response` | `testResponseRejectsOversizeDetailAndOtherText` in `tests/integration/questionnaires/composite.api.integration.test.ts` | 4001 characters on a visible details field, and 4001 on specify text. Each returns 422 with `Text is too long` and creates no row. The body does not contain the first 20 characters of that text. 4000 succeeds. |
| C19 | `QuestionnaireRunner` | `freeTextSubFieldRendersAsText` in `packages/core-ui/src/components/questionnaire/__tests__/CompositeFields.a11y.test.tsx` | Details value `<img src=x onerror=alert(1)>` and a value `=1+1` are text content. `querySelector('img')` is null. |
| C20 | `questionnaireCsvCell` | `spreadsheetFormulaPrefixNeutralizes` in `packages/types/src/__tests__/plainTextAnswer.test.ts` | `=1+1`, `+1`, `-1`, `@cmd`, and the same after a leading space or tab, gain a leading apostrophe. `hello` does not. `formatAnswer` on that free-text value stays `=1+1` (C32). |
| C21 | `QuestionnaireRunner` | `subFieldLabelsAreAssociated` in `packages/core-ui/src/components/questionnaire/__tests__/CompositeFields.a11y.test.tsx` | Each sub-field prompt is a `label` whose `htmlFor` equals the control id `q-` plus the path. The composite root's class list includes `flex-col` and `w-full` and does not include `flex-row`. The runner keeps `max-w-2xl`. That one column is the phone, iPad, and desktop layout. |
| C22 | `isEmpty` | `compositeIsEmptyOnlyWhenEverySubFieldIsEmpty` in `packages/types/src/__tests__/composite.schema.test.ts` | No sub-field values is empty. Boolean `false` is not empty. Numeric `0` is not empty. A whitespace details string is empty. Pointing the required check at this helper, so that `false` becomes a missing answer, fails C36. |
| C23 | `prune` | `compositePruneDropsHiddenSubFieldOnly` in `packages/types/src/__tests__/composite.schema.test.ts` | `had: false` plus a details key returns the boolean key only, not a copy of the details. A select `prune` without `allowOther` returns the same answer reference (S0 row 3). A select `prune` with `allowOther` omits `qid.other` when that code is not selected. |
| C24 | `questionnaireSchema` | `v1RejectsCompositeAndStripsAllowOther` in `packages/types/src/__tests__/composite.schema.test.ts` | A v1 question `type` `composite` fails parse. A v1 option written with `allowOther: true` parses, and the parsed option has no `allowOther` key. |
| C25 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `v1FormDropsDottedKeysOnBothRoutes` in `tests/integration/questionnaires/composite.api.integration.test.ts` | A v1 definition and a body that includes `preferred_contact.other`. Both routes succeed. The stored map has no dotted key. A 422 fails the test. |
| C26 | `questionnaireSchema` | `compositeRejectsReservedSubFieldIds` in `packages/types/src/__tests__/composite.schema.test.ts` | Sub-field ids `constructor`, `prototype`, and `__proto__` fail v2 parse. A v1 question id `constructor` still parses. |
| C27 | `POST /api/questionnaires/:slug/:version/test-response` | `testResponseRejectsDuplicateMultiSelectSubFieldCode` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Sub-field answer `['often', 'often']` returns 422 with `Duplicate option` and creates no row. The body does not contain `often`. |
| C28 | `questionnaireSchema` | `subFieldShowIfRejectsLaterSiblingAndAllowsEarlier` in `packages/types/src/__tests__/composite.schema.test.ts` | An earlier sibling path parses. A later sibling, the same path, and a later question fail. An earlier question's path parses. A sub-field rule that uses `questionId` fails. |
| C29 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `compositeSubmitUsesPinnedDefinitionNotBodyVersion` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Each request also sends `schemaVersion`. A pinned v2 composite rejects an unknown sub-key (422) even when the body says `1`. A pinned v1 definition drops a dotted key even when the body says `2`. |
| C30 | `computeScores` | `compositeNumericSubFieldScoresByPath` in `apps/api/src/services/questionnaires/__tests__/scoring.test.ts` | Term `{ path: 'onset.years', weight: 1 }` and answers `onset.years: 4` score 4. Reading a question id `onset` scores 0. |
| C32 | `AdminQuestionnaireResponseDetailRoute` | `responseDetailListsSubFieldPrompts` in `apps/web/src/routes/admin/questionnaires/__tests__/responseSubFields.test.tsx` | Stored `ear_surgery.had: false` shows the boolean prompt and the false label, and does not show the details prompt. A stored details value `=1+1<script>` is text. `querySelector('script')` is null. The cell text is `=1+1<script>`, with no leading apostrophe. |
| C33 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `unselectedOtherTextIsDroppedOnBothRoutes` in `tests/integration/questionnaires/composite.api.integration.test.ts` | A non-flagged code plus `hear.other` set to a sentence. Test-response returns 201. Guest submit returns 200. Both stored maps have the code and no `hear.other`. The sentence is not in either response body. |
| C34 | `POST /guest/items/:itemId/submit` | `guestSubmitRejectsOversizeDetail` in `tests/integration/questionnaires/composite.api.integration.test.ts` | 4001 characters of visible details. Status 422. The item is not `submitted`. The body does not contain the first 20 characters. |
| C35 | `POST /guest/items/:itemId/submit` | `guestSubmitRejectsDuplicateMultiSelectSubFieldCode` in `tests/integration/questionnaires/composite.api.integration.test.ts` | `['often', 'often']` returns 422 with `Duplicate option`. The item is not `submitted`. The body does not contain `often`. |
| C36 | `POST /api/questionnaires/:slug/:version/test-response` | `testResponseRequiresDetailsWhenYes` in `tests/integration/questionnaires/composite.api.integration.test.ts` | `had: true` and no details key. Status 422. `questionId` is `ear_surgery.details`. Message is `This question is required`. No response row. |
| C37 | `POST /guest/items/:itemId/submit` | `guestSubmitRequiresDetailsWhenYes` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Same body. Status 422. The item is not `submitted`. |
| C38 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `hiddenRequiredDetailsMayBeAbsent` in `tests/integration/questionnaires/composite.api.integration.test.ts` | `had: false` and no details key. Both routes succeed. |
| C39 | `POST /api/questionnaires/:slug/:version/test-response` | `testResponseStoresNumberAndUnit` in `tests/integration/questionnaires/composite.api.integration.test.ts` | `duration.value` 3 and `duration.unit` `years` are both stored. Neither key is dropped. |
| C41 | `POST /api/questionnaires/:slug/:version/test-response` and `POST /guest/items/:itemId/submit` | `onsetWithoutModeIsRejectedOnBothRoutes` in `tests/integration/questionnaires/composite.api.integration.test.ts` | Both value keys and no `onset.mode`. Both routes return 422. Test-response creates no row. Guest leaves the item unsubmitted. |
| C42 | `questionnaireSchema` | `subFieldsAcceptScaleAndDateAndRejectFile` in `packages/types/src/__tests__/composite.schema.test.ts` | A `scale` sub-field and a `date` sub-field parse. A sub-field `type` `file` fails parse. |
| C43 | `questionnaireSchema` | `duplicateSubFieldIdFailsParse` in `packages/types/src/__tests__/composite.schema.test.ts` | Two sub-fields with the same id fail parse. The message does not need to echo a prompt. |
| C44 | `questionnaireSchema` | `subFieldSelectTermRequiresOptionWeights` in `packages/types/src/__tests__/composite.schema.test.ts` | A v2 term on `duration.unit` without `optionWeights` fails parse. An unknown weight key fails parse. A term on `duration.value` with `weight` 1 and no `optionWeights` parses. |
| C45 | `POST /api/questionnaires/:slug/:version/test-response` | `testResponseRequiresOtherTextOnMultiSelect` in `tests/integration/questionnaires/composite.api.integration.test.ts` | The array contains the flagged code and the text is blank. Status 422. No row. An array that does not contain the code, with text sent, stores the array and omits `qid.other`. |
| C46 | `POST /guest/items/:itemId/submit` | `guestSubmitRequiresOtherTextOnMultiSelect` in `tests/integration/questionnaires/composite.api.integration.test.ts` | The array contains the flagged code and the text is blank. Status 422. The item is not `submitted`. |
| C48 | `POST /api/questionnaires/:slug/:version/test-response` | `parentRequiredDoesNotRequireAParentKey` in `tests/integration/questionnaires/composite.api.integration.test.ts` | The composite is `required: true`. Every sub-field is optional and absent. Status 201. The stored map has no key equal to the question id. A check that requires `answers[qid]` fails the test. |
| C49 | `evaluateShowIf` | `siblingMultiSelectEqualsUsesIncludes` in `packages/types/src/__tests__/composite.schema.test.ts` | A details sub-field shows when a sibling multi-select `equals` a code and the array contains that code. An array without the code hides it. Scalar `===` would hide both. |
| C51 | `JsonCodeBlock` | `rawAnswerRendersFormulaAndMarkupAsText` in `packages/core-ui/src/components/questionnaire/__tests__/CompositeFields.a11y.test.tsx` | The raw block's code is the answer string `<img src=x>` and `=1+1`. `querySelector('img')` is null. |

`packages/types/vitest.config.ts` coverage `include` is `src/marketingListName.ts` and `src/audiogram/audgDataV1.ts`, with a 90 per-file bar. Add the composite module and `plainText.ts`. Do not remove either existing entry and do not lower a threshold. Do not add `questionnaires.ts`. If S0 or S1 already added files to that list, leave them.

## Craft

1. **R1.2.** The composite schema, `addressablePaths`, `validateCompositeFields`, `isEmpty`, `prune`, and `questionnaireCsvCell` live in `@quiver/types`. core-ui renders them.
2. **R1.1.** The composite module does not import `apps/` or `packages/core-ui`. It does not import the marketing CSV helper.
3. **R1.3.** The runner already imports `@quiver/types` (S0 craft item 3). S2 does not open a package and does not copy the schema into core-ui.
4. **R3.4 and R3.5.** Submit rules stay in `validateQuestionnaireAnswers` and the type modules. The routes stay as they are. Sub-field dispatch is the control map, not a new `switch`.
5. **R3.6.** `composite` is one more arm of the v2 discriminated union. The S0 lint still bans a `switch` on `.type` in the three files it names.
6. **R3.7.** `questionnaires.ts` is 567 lines. The composite module and `plainText.ts` are the new files. S2 does not add the engine to `questionnaires.ts`.
7. **R4.1.** Failures stay `sendProblem` on the existing 422 paths (`questionnaires.ts:305-308`, `guest.ts:431-438`).
8. **R5.2 and R5.3.** New public names are exported by name from `packages/types/src/index.ts`.
9. **R10.1 and R10.2.** The table names the edit that turns each test red. Assertions are status codes, stored keys, problem text, labels, and score values.
10. **R10.5.** Hidden drop, missing required, unknown key, oversize text, duplicate code, v1 dotted key, reserved id, later sibling, and unselected specify text are the negative cases.
11. **R10.6.** Schema, prune, path, and formula tests do not mount Express. The route rows are the ones that require the router and MySQL. Render tests mount the runner.
12. **R10.7.** New fixtures are inline. The S0 golden scan stays in force for the scoring test file.

## Docs

Update `docs/questionnaire-platform.md`, then run `pnpm updocs`. The page is on the operator-docs manifest. Do not link this plan, `AGENTS.md`, or `.cursor/` from it.

Section 3 gains `composite` and the `allowOther` flag: sub-field answers are `qid.sub` keys, the specify text is `qid.other`, hidden sub-fields are omitted on submit, and v1 documents do not gain the type or the flag. Section 4 gains sibling `showIf` on sub-fields and the prior-only rule. The seven v1 types stay the launch table.

No other operator page changes. Identity architecture does not gain an environment variable.

## Completeness bar (for the implementation PR)

1. **Types.** `composite` and `allowOther` live in `@quiver/types`. Paths are opaque strings. No numeric id becomes a client handle.
2. **Route + guard.** Catalog routes stay `requireOperator()` (`questionnaires.ts:417`). Guest submit stays `requireGuest` on `/guest`. No new guard. PHI reads stay on `getResponse`.
3. **api-client.** No new method. `submitTestResponse` and `createTestAssignment` are the methods the admin UI already imports. Guest apps already post the answer map.
4. **UI.** The runner shows composite sub-fields and the specify box, including the hidden state. The response detail lists stored sub-fields. Loading, empty, and error on that page stay as they are. Care and Apex have no new screen.
5. **Docs.** `docs/questionnaire-platform.md`, then `pnpm updocs`.
6. **PHI audit.** No new PHI read or write. Test-response audit details stay `{ slug, version, isTest: true }`. Problem bodies do not contain answer text.
7. **Denial test.** `testResponseDropsHiddenSurgeryDetails` fails if server prune is removed. `testResponseRejectsUnknownSubField` fails if an unknown key is stored. `v1FormDropsDottedKeysOnBothRoutes` fails if v1 starts rejecting those keys.

## Out of scope

Repeating groups and structured address or phone types (card non-goals). The S3 row grid, other than calling the shared validator with a prefix. Prefill (QVR-50) and red-flag evaluation, other than emitting `addressablePaths`. Editing slug renderers. A new flag, Terraform, IAM, or a task environment value. Writeback to Suno or Noah. File upload. A questionnaire CSV route. Rewriting stored v1 answers. The v1 multi-select duplicate-code bug (QVR-94). Merging `isEmpty` with showIf `answered`.
