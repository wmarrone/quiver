---
name: QVR-48 rating grids
overview: "S3 adds scale_grid and row_grid on the one questionnaire format. Scale rows share named point-label sets. Condition rows reuse the composite field engine at qid.row.col. Plan and implementation share one pull request. No flag and no migration."
todos:
  - id: scale-labels
    content: Named scale definitions, per-point labels on plain scale, and scale_grid rows addressed as qid.row
    status: pending
  - id: row-grid
    content: row_grid columns on the composite engine, with same-row showIf and server-side required checks
    status: pending
  - id: render
    content: One row at a time, every point label visible, fieldset and radiogroup names that include row and column
    status: pending
  - id: skip
    content: Optional skip control, default off, that drops the grid's row keys
    status: pending
isProject: false
---

# QVR-48 Questionnaire S3: rating grids

This file and the implementation share one pull request. There is no plan-only pull request.

The card text still names `questionnaire.schema-v2`. That flag is gone. Mark's one-format ruling stands: `schemaVersion` stays literal `1`. S1 (QVR-54) put answers on dot paths. S2 (QVR-47, pull request 97) added `composite`, `validateCompositeFields`, and `rebaseShowIfPath`. This slice does not add a second parser, a feature key, a migration, or an api-client method.

Implementation does not start until pull request 97 is on this branch's base. `validateCompositeFields` is the row engine, and it is not on master yet. Re-cite every S2 line against that merge before writing code. The decisions below do not depend on those line numbers.

Bob's spec note that score terms are still `questionId` is already obsolete. S1 terms use `path`. S3 does not invent a term format. The roll-up of several rows (max versus mean) stays on S8. Red-flag evaluation stays deferred.

## What this slice adds

Two arms join the one question union: `scale_grid` and `row_grid`. Existing documents that do not use them parse as they do today.

### Scale definitions

`scaleDefinitions` is an optional array on the questionnaire document, at most 20 entries. Each entry has an id (one path segment, the same grammar as a question id), integer `min` and `max`, a positive integer `step` (default 1), and a `pointLabels` record. `max` is greater than `min`. Definition ids are unique. Labels are at most 200 characters. A plain `scale` already requires a positive `step` and gains the same `max` greater than `min` check.

The point count is `floor((max - min) / step) + 1`. It is computed only after `step` is a positive integer and `max` is greater than `min`, and it is checked before any walk of the range. The count must be a safe integer from 2 to 11. Step 0, a negative step, and `max` below `min` fail on those bounds. They never reach a division, so they cannot produce `NaN` or a negative count and then walk forever. A range of more than 11 points fails the same way. A plain `scale` that sets `pointLabels` uses this same 2-to-11 count.

`pointLabels` keys are the decimal strings of those in-range integers (`"1"`, not `1`). Before `z.record` parses the object, the raw value's own keys are read with `Object.hasOwn` and `Object.keys`. Zod 4.4.3 drops an own `__proto__` key from `JSON.parse` during `z.record`, even with a key regex, so a refine on the parsed record never sees it. The raw-key check is what rejects that key. The test input is built with `JSON.parse`, not an object literal, because a literal `__proto__` sets the prototype instead of adding an own key. After parse, coverage still reads each required key with `Object.hasOwn`. A missing point fails. Any other own key fails, including a key outside the range. A value that exists only on the prototype is not a label. The record is not walked with `labels[key]` or `for...in`.

A plain `scale` may set `pointLabels` with that same coverage rule. `minLabel` and `maxLabel` stay. When `pointLabels` is absent, the control stays the current slider. When `pointLabels` is present, the control is a radiogroup with one option per point, so every label is on screen. Existing scales that do not set `pointLabels` do not change.

### Scale grid

A `scale_grid` has the usual question fields plus `rows` (1 to 40). Each row has an id (one segment), a prompt, `required`, an optional `showIf`, and `scaleDefinitionId`. The id must name a `scaleDefinitions` entry. Rows in one grid may name different definitions. There is no separate group type.

The stored value of a row is the selected integer at `qid.row`. There is no answer at `qid`. A value at `qid` is an unknown key. `addressablePaths` is one path per row, in array order. `priorPaths` is the question id first (the attachment point, not a stored key), then those row paths. A question-level rule attaches at the question id and cannot target the grid's own rows. A row rule may target an earlier row in the grid or a path on an earlier question. A later row, the same path, or a later question fails parse.

Scoring uses the existing numeric term on `qid.row`. A cutoff band is the ">5" check. The test answer is 6 on one row, the term weight is 1, and the band label is the cutoff that contains 6. No roll-up across rows.

### Row grid

A `row_grid` has fixed `rows` (1 to 40) and shared `columns` (1 to 8). A column is one of the seven scalar item types. It is not a `composite`, and it cannot set `allowOther`. A column has an id (one segment), a prompt, `required`, the type's own constraints, and an optional `showIf`. Array order is the order.

Authors write a sibling `showIf` path as `qid.col` (the grid id, then a column id). That string is not a stored answer key. Stored keys are `qid.row.col` only.

Column rules do not use the question-level prior-path check. On master that check (`questionnaires.ts` showIf refine, `ownerOfPath`) accepts a path only when some question's `addressablePaths` contains it. A row grid's stored paths are `qid.row.col`, so `qid.col` has no owner and every column rule would fail. Feeding a stored `qid.row.col` target through the row prefix rebase would also grow it into a fourth segment. Neither path is used.

Parse checks a column rule against the grid's own column list, in array order:

- The path is exactly two segments. The first is this grid's id. The second is a column id in this grid.
- The target column's index is lower than the column that owns the rule. An earlier column passes. The same column, a later column, and an id that is not in the column list fail.
- A three-segment path fails. That covers another row and any `qid.row.col` target. The rule is rejected before rebase, so it never becomes four segments.
- A two-segment path whose first segment is another question fails. A path that points at a `scale_grid` row fails. Column rules stay inside this grid's columns.
- When the target column is a `single_select` or `multi_select`, an `equals` or `not_equals` string value, and every `in` string value, must be one of that column's option codes. A bad code on either operator fails. A boolean or numeric target has no option list, and the value is not checked against codes.

At answer time the row walk still calls `validateCompositeFields` with a synthetic composite whose id is the grid id and whose sub-fields are the columns, and with prefix `qid.row`. Rebase runs only after parse has accepted the rule. It turns the authored `qid.col` into the stored `qid.row.col` for that row. Leaving a path that does not start with the grid id unread from the raw body, and read only from the accepted map, is defense in depth. Parse already rejects that path.

Stored keys are only `qid.row.col`. There is no value at `qid` or at `qid.row`. "Other" plus Yes requires details because the details column is `required` and its `showIf` is the yes column's selected value. A hidden column is not required and is not stored. Sending the hidden text is not a 422. A missing visible required column is a 422 with `questionId` `qid.row.col` and message `This question is required`.

A hidden row contributes no keys. A later row whose rule reads that hidden row stays hidden. The walk merges a row's accepted keys before the next row.

### Skip

Each grid may set `skip`. It defaults to off. When off, there is no skip control and `qid.skip` is not an addressable path. When on, the author supplies the prompt. The control is a boolean stored at `qid.skip`. The row id `skip` is reserved on that grid. If the accepted skip value is true, every row key is omitted and missing required rows or columns are not errors. If it is false or absent, the rows validate as usual.

## Visibility

`acceptVisibleAnswers` remains the only question walk. After the question-level rule passes:

- A `scale_grid` adds one step per row, in order, path `qid.row`, judged against the accepted map. A failed row adds no key.
- A `row_grid` runs `validateCompositeFields` once per row, prefix `qid.row`, and replaces the accepted map with that call's answers before the next row.
- Skip, when enabled, is the step before the rows. A true value stops the row steps.

`omitHiddenAnswers` stays the only visibility export. `pruneToVisibleAnswers` is not reintroduced. Scalar `prune` stays the identity. The grid modules do not decide hidden keys on their own.

Unknown keys are still one `{ questionId: '_unknown', message: 'Unknown answer key', count }`. The body does not contain the key or the value. A fourth path segment cannot parse. A wrong type or an unknown option code uses the fixed message S1 uses for that type and does not echo the token.

## Render and staff

The runner shows one grid row at a time. Every point label for the current scale row is visible. Labels stack in a column (`flex-col`, `w-full`, no `flex-row`, no horizontal scroll). jsdom does not measure a viewport. The class list is the layout guard, same as the composite column.

Each scale row is a fieldset whose radiogroup is named with the row prompt. Each option's accessible name is the row prompt, then the point label. A row-grid column uses the same association rules as a composite sub-field. The accessible name includes the row prompt and the column prompt. Required boolean and single-select columns use `aria-labelledby`. Text uses `htmlFor`. The type switch stays out of `QuestionField.tsx`, `questionnaires.ts`, and the response route. The control map gains `scale_grid` and `row_grid`.

The staff response lists the grid prompt once, then one row per stored path. A scale path's label is the row prompt and the cell is the point label. A row-grid path's label is the column prompt and the cell uses that column's `formatAnswer`. A hidden path has no stored key and no row. Text is a React child.

## Out of scope

Repeating rows. A roll-up across rows. Red flags. Consent and signature. A new flag, migration, Terraform change, or api-client method. Editing the sanitize classification map. Rewriting stored answers. Licensed fixtures. Care and Apex source files. The composite engine itself, other than calling it with a row prefix.

## Tests

Answers and prompts are written in the test. The integration file is `tests/integration/questionnaires/grids.api.integration.test.ts`. It is already covered by `tests/integration/**/*.test.ts`.

| Id | Entry | What fails the guard |
| --- | --- | --- |
| G1 | `questionnaireSchema` | A 1..7 scale definition with seven point labels parses. A missing point fails. A `scale_grid` row named to that definition parses. `schemaVersion` is 1. Exactly 11 points parses. More than 11 points fails before the coverage walk (min 0, max 11, step 1). Step 0, step -1, and `max` below `min` each fail and do not walk. More than 20 `scaleDefinitions` fails. An own key that is not an in-range point fails. A `__proto__` own key, built with `JSON.parse`, fails before `z.record`. A label that exists only on the prototype does not count. |
| G2 | plain `scale` | `pointLabels` covering every point parses. A gap fails. A scale with no `pointLabels` still parses and still renders the slider. |
| G3 | `addressablePaths` | The scale grid returns `symptoms.hearing` then `symptoms.tinnitus`, and not `symptoms`. The row grid returns `conditions.tinnitus.had` then `conditions.tinnitus.details`. |
| G4 | `computeScores` | Term `{ path: 'symptoms.hearing', weight: 1 }` and answer 6 scores 6. A cutoff whose min is 6 labels that band. Reading `symptoms` scores 0. |
| G5 | both submit routes | `had` is no, and details text is sent. Status is success. Stored answers omit the details key. |
| G6 | both submit routes | The yes column is the flagged value, the details column is required, and details is absent. Status is 422. `questionId` is `conditions.other.details`. Message is `This question is required`. |
| G7 | both submit routes | Row `a` is hidden. Row `b` is shown when `a` equals 7, and the body sends `b`. Stored answers omit `b`. Its score term is 0. |
| G8 | both submit routes | Skip is enabled and true. A required row is absent. Status is success. Stored answers are `{ qid.skip: true }` only. |
| G9 | runner | The current scale row shows all seven point labels. The root class list includes `flex-col` and `w-full` and does not include `flex-row`. |
| G10 | runner | `getByRole('radiogroup', { name })` finds the row. The option's accessible name contains the row prompt and the point label. A row-grid textbox name contains the row prompt and the column prompt. |
| G11 | `questionnaireSchema` | Columns in order `had`, `details`, `meds`. `details` shown when `qid.had` equals `yes` parses, and `yes` is an option code on `had`. These fail: `details` targeting later `meds`, `had` targeting itself, a column id that is not on the grid, a path `qid.tinnitus.had` or any other `qid.row.col`, a two-segment path whose first segment is another question, `equals` a code that is not on the target column, and `in` containing a code that is not on the target column. A question-level `showIf` whose path is one of the grid's own stored rows fails. A row id `skip` fails when skip is enabled. A column `showIf` that uses `questionId` fails. |

## Docs

Update `docs/questionnaire-platform.md`, then run `pnpm updocs`. State `scale_grid`, `row_grid`, named `scaleDefinitions`, per-point labels on plain `scale`, keys `qid.row` and `qid.row.col`, same-row column rules, and skip defaulting off. Do not link this plan.

## Completeness

1. Types live in `@quiver/types`. Paths stay opaque strings. `schemaVersion` stays `1`.
2. No new route or guard. Catalog routes stay `requireOperator()`. Guest submit stays `requireGuest`.
3. No new api-client method.
4. The runner shows a grid row, its labels, the hidden state, and skip. The response detail lists stored paths. Care and Apex have no new screen.
5. The operator doc is updated and synced.
6. No new PHI read or write. Problem bodies and success audit details do not contain answer text.
7. G5 fails if a hidden column is stored. G6 fails if a visible required column can be skipped. G7 fails if a hidden row is still visible to a later row.
