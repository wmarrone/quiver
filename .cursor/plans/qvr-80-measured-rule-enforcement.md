---
name: QVR-80 measured rule enforcement
overview: "Plan only. CI-gated coverage and a criteria check. No application behavior, no workflow, and no ruleset edit in this pull request."
todos:
  - id: qvr-85
    content: QVR-85 lands the skipped database blocks. The gate cannot go green while those suites still skip.
    status: pending
  - id: instrument
    content: Add @quiver/ci-gate, widen coverage with coverage.all, and upload stripped JSON from web, unit, and integration
    status: pending
  - id: baseline
    content: Commit the baseline from a CI artifact, with the enforcing job still off
    status: pending
  - id: enforce
    content: Turn on the measured rule gate, running base scripts, and add that exact job name to master-baseline at integration_id 15368
    status: pending
isProject: false
criteria:
  - id: QVR-80-AC1
    text: A criterion whose only citing test is skipped is unproven.
    test: packages/ci-gate/src/__tests__/criteriaCheck.test.ts
    breaks: The check counts skipped, todo, or pending, or scans titles statically.
    security: false
  - id: QVR-80-AC2
    text: A passed test that cites an id the titled card's base criteria list does not contain fails the check. Ids for a card the title does not name are outside this rule.
    test: packages/ci-gate/src/__tests__/criteriaCheck.test.ts
    breaks: Unmatched ids on a titled card are ignored or only warned, or a passed id whose card is absent from the title fails the check.
    security: false
  - id: QVR-80-AC3
    text: Only the full QVR-n-ACk token matches, and an ancestor title counts.
    test: packages/ci-gate/src/__tests__/criteriaCheck.test.ts
    breaks: The regex is unanchored, drops the QVR-n- prefix or the colon, or ignores ancestor titles.
    security: false
  - id: QVR-80-AC4
    text: Criteria are the base plan for the QVR id in the PR title. A head edit is ignored. No criteria key is report-only. A titled id with no plan file fails closed. A diff that adds or changes a test containing QVR-m-AC requires QVR-m in the title.
    test: packages/ci-gate/src/__tests__/criteriaCheck.test.ts
    breaks: The checker reads the head plan, the PR body, or any plan other than the titled card, fails or passes silently when the key is absent, lets a titled id with no plan file pass, or allows a changed test's QVR-m-AC token when QVR-m is absent from the title.
    security: true
  - id: QVR-80-AC5
    text: Every criterion needs a passed test, and both the unit and integration reports are read.
    test: packages/ci-gate/src/__tests__/criteriaCheck.test.ts
    breaks: Only one report is read, or a missing criterion passes.
    security: false
  - id: QVR-80-AC6
    text: A file or package 0.01 points under its baseline fails, with no tolerance. Comparison uses covered and total counts.
    test: packages/ci-gate/src/__tests__/coverageGate.test.ts
    breaks: A tolerance, a rounded percentage, or a float ratio allows a drop, or only package numbers are compared.
    security: false
  - id: QVR-80-AC7
    text: A file absent from the baseline, or a rename git detects at under 90% similarity, at 89% lines and 95% branches or at 95% lines and 89% branches, fails. At 90% lines and 90% branches it passes.
    test: packages/ci-gate/src/__tests__/coverageGate.test.ts
    breaks: New files are exempt, or only one metric is checked.
    security: false
  - id: QVR-80-AC8
    text: Changed lines meet 90% per file, and a changed file does not drop below its baseline. Eight covered lines out of ten fail even when another file is fully covered. A file at 86% branches with baseline 85% and changed lines at 90% or more passes. The same file at 84% branches fails. A rename at 90% similarity or more keeps its baseline and is a changed file. A rename at 50-89% similarity is a new file whose floor is the higher of 90% and its old baseline. Untouched files at their baseline pass.
    test: packages/ci-gate/src/__tests__/coverageGate.test.ts
    breaks: The changed-line check is removed or pooled across the PR, a changed file is allowed to drop below its baseline, a changed file is failed for being under 90% branches when it did not drop, a 90%-similar rename is treated as a new file, or a rename paired at 50-89% similarity is held only to 90% when the old baseline is higher.
    security: false
  - id: QVR-80-AC9
    text: A baseline lowered on the head is ignored. The gate uses the base file.
    test: packages/ci-gate/src/__tests__/coverageGate.test.ts
    breaks: The script reads the head baseline, or the PR job writes the baseline.
    security: true
  - id: QVR-80-AC10
    text: A line covered only in the integration JSON counts as covered, both API configs instrument the same source set, and the assistant floor receives the unit JSON and the integration JSON.
    test: packages/ci-gate/src/__tests__/coverageGate.test.ts and packages/ci-gate/src/__tests__/coverageConfig.test.ts
    breaks: The merge step is skipped, the integration include narrows back to the Noah and assistant paths, or the assistant floor is invoked with one JSON.
    security: false
  - id: QVR-80-AC11
    text: A missing unit JSON, integration JSON, or baseline fails closed. An in-scope source file missing from the coverage data fails and names the file. A file with executable source and an empty statement map fails.
    test: packages/ci-gate/src/__tests__/coverageGate.test.ts
    breaks: A missing file is treated as empty or skipped, the walk iterates only keys present in the coverage JSON, or an empty statement map counts as 100%.
    security: false
  - id: QVR-80-AC12
    text: Any Vitest file with zero passed tests and at least one skipped or todo test fails. A listed integration path missing from the report fails. The path list includes every R14 must-fix suite.
    test: packages/ci-gate/src/__tests__/skippedSuiteGuard.test.ts
    breaks: The guard is removed, a file with zero passed tests is treated as fine, or a must-fix suite is absent from the list.
    security: true
  - id: QVR-80-AC13
    text: A tagged test file cannot mock a relative internal module or assert SQL text. An untagged file can.
    test: packages/ci-gate/src/__tests__/criterionLint.test.ts
    breaks: The rule fires on untagged files, or either check is removed.
    security: false
  - id: QVR-80-AC14
    text: In a tagged test, a numeric expected value is a literal. An imported number or a numeric property read fails. A string contract value passes.
    test: packages/ci-gate/src/__tests__/criterionLint.test.ts
    breaks: The rule checks binding kind instead of value type, or it flags contract strings.
    security: false
  - id: QVR-80-AC15
    text: vitest/expect-expect, no-disabled-tests, and no-focused-tests are errors. skipIf, runIf, and a conditional describe or it fail in tagged and integration files. A test script that contains --passWithNoTests fails.
    test: packages/ci-gate/src/__tests__/lintConfig.test.ts
    breaks: Any of those rules is removed or set to warn, or --passWithNoTests remains in a test script.
    security: false
  - id: QVR-80-AC16
    text: The gate job is pull_request only, with types opened, synchronize, reopened, and edited. Permissions are contents read. New steps are SHA-pinned. run scripts contain no expression, no continue-on-error, and no true-bypass. Exactly one job is named measured rule gate.
    test: packages/ci-gate/src/__tests__/workflows.security.test.ts
    breaks: 'pull_request_target or workflow_run is added, a write permission or secret or tag pin appears on a new step, a run script contains ${{}} or || true, continue-on-error is set, an if keys on a label or text or input, the job if is not always() or a check step has an if, the trigger has paths or paths-ignore, download-artifact sets run-id or github-token, persist-credentials is left on, or a second job uses that name.'
    security: true
  - id: QVR-80-AC17
    text: coverage-final.json is retained 1 day, the summary 7 to 14 days, and neither the uploads nor the baseline carry source.
    test: packages/ci-gate/src/__tests__/workflows.security.test.ts and packages/ci-gate/src/__tests__/baselineSchema.test.ts
    breaks: Retention is dropped or raised, an html or lcov or cobertura path is uploaded, or the baseline gains a source or fixture field.
    security: true
  - id: QVR-80-AC18
    text: Gate files resolve to Mark under CODEOWNERS last-match-wins.
    test: packages/ci-gate/src/__tests__/codeowners.test.ts
    breaks: Any gate path is uncovered or reassigned.
    security: false
  - id: QVR-80-AC20
    text: The PR template has a red-proof field for security criteria.
    test: packages/ci-gate/src/__tests__/prTemplate.test.ts
    breaks: The template field is removed, or prose without a link or commit is what the template asks for.
    security: false
  - id: QVR-80-AC21
    text: R10.9 is Automated, R9.3 and R10.3 name the gate, and the inventory has a checked-today column.
    test: packages/ci-gate/src/__tests__/engineeringStandards.rules.test.ts
    breaks: R10.9 is deleted or set to Reviewable, or the inventory table is removed.
    security: false
  - id: QVR-80-AC22
    text: The job summary shows lines and branches per package, the files that failed, and the criteria table, with no source text.
    test: packages/ci-gate/src/__tests__/coverageGate.test.ts
    breaks: A metric is unlabeled, the criteria table is missing, or source lines appear.
    security: false
---

# QVR-80 Measured rule enforcement (plan only)

This pull request is the plan. It does not change application code, CI config, ESLint, CODEOWNERS, or the standards page. Checked against master `68d37a9b`. The card's coverage baseline was measured on `32d54ea4`. Since then the narrow 90% includes grew: the API unit config now lists five source files, types lists two, and core-ui lists three. Callers and line numbers below are from `68d37a9b`.

The card stands at planning. Research brief `docs/research/QVR-80.md` is on PR 35 (not merged). Bob's second spec review is OK. Blackhat's BH-80-1 through BH-80-15 are in the spec. Mark answered M1 through M8 on 2026-10-17. LeBron rewrote R8, AC7, and AC8 to M1, extended R19 to include the 50–89% rename floor, and added R20 for the master-baseline bypass. QVR-85 is the skipped-suite card. The gate cannot go green before that card is on master. Linear was not written to from this session.

Both reviewers sent this plan back at `22da5256`. This revision folds that send-back. It is still the plan only.

## Round 2 folds

| Id | What changed | Section |
| --- | --- | --- |
| Bob 1 | Gate tests live in `@quiver/ci-gate`, which Turbo runs with coverage. A meta-test fails if that package or the validate `pnpm test` step is missing. | Touched code, config, and callers |
| Bob 2 | The validate job uploads the unit coverage file. The integration job downloads it, and the assistant floor takes both JSON paths. | Job shape |
| Bob 3 | An in-scope file missing from the coverage data fails and names the file. | What the gate computes |
| Bob 4 | The workflow runs git and writes files. The TypeScript reads those files and does not shell out. | Job shape |
| Bob 5 | The config test pins the Noah list, the five unit files, types, core-ui, the assistant floor, and the include, exclude, and `coverage.all` literals. | Pinned floors |
| Bob 6 | The path list contains every R14 must-fix suite, so the gate cannot go green before QVR-85. | Sequencing |
| Bob 7 | AC16 bans `continue-on-error`, `\|\| true`, and label, text, or input conditions. | Job shape |
| Bob 8 | Coverage math is a pure module that returns counts. | Touched code, config, and callers |
| Bob 9 | AC7 and AC8 match the card text LeBron wrote for R19. | Answered |
| Bob 10 | New dependencies respect the 7-day cooldown, and `coverage.all` is pinned on. | Pinned floors |
| BH-80P-1 | `edited` is a pull_request type. An unknown titled card fails closed. A changed `QVR-m-AC` test requires `QVR-m` in the title. Unknown ids apply only to titled cards. | Job shape |
| BH-80P-2 | Gate scripts run from a checkout of the base SHA. The integrity step fails when a gate input changes. That step is also what makes a pinned-floor edit fail closed. | Job shape |
| BH-80P-3 | Baselined and new in-scope files must appear in coverage. Ignore comments and empty statement maps fail. Artifacts come from this run. | What the gate computes |
| BH-80P-4 | Any report file with zero passed tests and a skip or todo fails. Lint bans focused tests, `skipIf` / `runIf`, and `--passWithNoTests`. The trigger has no path filter, and a skipped job cannot count as a pass. | Lints |
| BH-80P-5 | Mark answered this as R20. M7 is already on. The check binds to `integration_id` 15368, and exactly one job has the frozen name. | Decision ledger |
| BH-80P-6 | A gate `run:` contains no `${{}}`. Checkouts set `persist-credentials: false` and can see the base object. `BASE_SHA` is the merge commit's first parent. Comparison uses count helpers. Mark confirms the default token is read-only. | Job shape |
| BH-80P-7 | Now part of R19. See that row. | Answered |
| R19 | A rename at 50–89% similarity is a new file whose floor is the higher of 90% and its old baseline. A rename at 90% or more keeps its baseline and is a changed file. The coverage tests lock both. | Answered |
| R20 | Mark adds himself as the only bypass actor on master-baseline, for pull requests only, and the reason goes in the PR. He makes that ruleset change. This plan does not, and it adds no other bypass path. | Decision ledger |

## Answered

R18, R19, and R20 are on the card. AC7 and AC8 above include R19's rename rule. R20 replaces the open bypass choice.

**The criteria check proves one plan.** It proves the `criteria:` list of the frozen plan for the card the pull request names. The name is the `QVR-<n>` id in the PR title. The list is read from that plan's blob on the base SHA. Coverage does not read plan lists. Coverage is the M1 rules applied to the diff. A per-file target written in a plan is informational. It is not a gate input. A titled id with no plan file on the base fails closed and the summary says `unknown card QVR-n`. No `criteria:` key, and a title with no `QVR-<n>` token, stay report-only (M4).

**Rename handling is R19.** A rename at 90% similarity or more keeps its baseline and is a changed file: no drop below that baseline, plus 90% on the changed lines of that file. A rename at 50–89% similarity is a new file, and its floor on each metric is the higher of 90% and that metric's old baseline. Below 50% git reports an unpaired add, which has no old baseline, so the floor is 90% lines and 90% branches. A deleted file that is not half of a pair drops out of the baseline.

**Changed-line 90% is per file.** Each file's own changed executable lines must be 90% covered. The job summary also shows the pull-request-wide ratio. That ratio does not pass or fail the gate.

## Decision ledger

Card rulings stay R1 through R20. Engineering-standards rules keep the dot. M1 rejected fail-on-touch. The card's AC7 and AC8 are the sentences this plan implements. R18 is the titled plan and the per-file changed-line ratio. R19 is the coverage floor, including both rename bands. R20 is the only bypass.

| Id | Decision |
| --- | --- |
| R1 | The id is the full `QVR-<n>-AC<k>:` token in the `describe` or `it` title. An ancestor title counts. The script reads Vitest JSON from the unit runs and the integration run and counts only `status: "passed"`. |
| R2 | The match is that full token. A bare `AC<n>` is not a match. `QVR-9-AC10:` is not a match for `QVR-9-AC1`. |
| R3 | A passed title whose id is not in the titled card's `criteria:` fails. A criterion with no passed test fails. A test with no id is never failed for lacking one. The unknown-id failure applies only to cards named in the title, so tagged tests already on master for other cards do not fail every pull request. |
| R4 | `criteria:` lives in plan frontmatter. CI reads the base blob of the plan for each `QVR-<n>` id in the PR title (R18). A titled id with no plan file fails closed. Until the key exists on a plan that does exist, the check reports and passes (M4). |
| R5 | The lint on a file that contains a criterion id fails a relative `vi.mock` and an expected string that is SQL. Untagged files are out of the lint. |
| R6 | In a tagged test, a numeric expected value is a literal or a literal arithmetic expression. The lint uses the value's type. Contract strings pass. |
| R7 | Unit and integration coverage are merged with the pure `merge` before any threshold. Both API configs instrument the same `apps/api/src` set with the same excludes. A missing coverage file fails closed. The assistant floor receives the validate job's unit JSON and the integration JSON. |
| R8 | Per-package and per-file baseline, committed, read from the base SHA. The PR job never writes it. No `thresholds.autoUpdate`. Any ratio below its baseline fails, with no tolerance. Comparison uses integer counts. |
| R18 | The criteria check loads only the frozen plan named by the `QVR-<n>` id in the PR title, from the base SHA. Coverage ignores plan lists and any per-file target in a plan. Changed-line 90% is per file. The pull-request-wide ratio is summary-only. |
| R19 | Changed lines need 90%, per file. New files need 90% lines and 90% branches. A changed file cannot drop below its per-file baseline and is not required to reach 90% branches. A rename at 90% similarity or more keeps its baseline and is a changed file. A rename at 50–89% similarity is a new file whose floor is the higher of 90% and its old baseline. Untouched files stay on the ratchet. No whole-repo gate. |
| R20 | Mark adds himself as the only bypass actor on the master-baseline ruleset, for pull requests only, and the reason goes in the PR. Mark makes that ruleset change himself. This plan does not change the ruleset, and it does not add any other bypass path. |
| R9 | A security criterion counts when the implementation PR links a CI run or contains a commit that shows that test failing with the guard removed. Prose does not count. |
| R10 | `pull_request` only. The gate job's permissions are `contents: read` and nothing else. New `uses:` are full SHAs. PR text is passed through `env:` and parsed as data. The job shape section records the `edited` type, the base checkout, and the bans on `run:` expressions. |
| R11 | `coverage-final.json` moves between jobs with `retention-days: 1` after source fields are stripped. The reduced summary is retained 7 days. No HTML, lcov, cobertura, `coverage/` glob, log, or dump upload. No PR comment. |
| R12 | Gate paths resolve to `@mark-arrowaud`. Lowering a floor, adding an exclusion, adding an ignore comment, or editing the merge is a declared hard-stop divergence. The mechanical check is the base integrity step. |
| R13 | `vitest/expect-expect`, `no-disabled-tests`, and `no-focused-tests` are errors. `skipIf`, `runIf`, and a conditional `describe` or `it` fail in tagged and integration files. `--passWithNoTests` fails in any test script. `toHaveBeenCalled*` alone is a review check, not a lint. |
| R14 | QVR-85 moves the skipped database blocks and fixes the scope and denial suites. The path list names every must-fix suite. While those files still skip, AC12 and `no-disabled-tests` keep the gate red. |
| R15 | New R10.9 at Automated. R9.3 and R10.3 move to Automated when the gate lands, worded as M1 and R19. R10.1, R10.2, and R10.4 stay Reviewable. The charter gains the principle and the inventory. AGENTS.md and the completeness skill cite R10.9 and add no rule. |
| R16 | CODEOWNERS has no catch-all. QVR-108 lists named paths for @mark-arrowaud. The KMS inventory row pins 3,072. The R9.6 row records the pnpm comment mismatch (`pnpm@10.33.2` in `.github/workflows/ci-pr.yml` line 18, `packageManager` `pnpm@11.1.1` in `package.json` line 8). The implementation also corrects that comment to `pnpm@11.1.1`. Mutation testing stays out. |
| R17 | SHA re-pinning of existing actions, and a top-level `permissions` block on `ci-pr.yml`, are not this card. |
| M1 | No fail-on-touch. Changed executable lines are 90% covered, per file (R18, R19). A new file needs 90% lines and 90% branches. A changed file cannot drop below its per-file baseline. Untouched files stay on the ratchet. No whole-repo 90% line gate. Raising a touched file to 90% branches is deferred. |
| M2 | Exempt until each has a harness: `@quiver/care`, `@quiver/ztheme`, `@quiver/email-branding`, `@quiver/cognito-email-otp-lambda`, `@quiver/eslint-config`, `@quiver/tsconfig`, and `infra/`. Apex is on the never-drop ratchet only. It is not on the 90% changed-line rule or the 90% new-file rule. Every other package that already has a test script takes the full M1 gate: `@quiver/api`, `@quiver/web`, `@quiver/types`, `@quiver/api-client`, `@quiver/core-ui`. `@quiver/ci-gate` is added by this card and takes the same full gate, so its own code is measured. |
| M3 | The enforcing job is a hard block. No label, phrase, `continue-on-error`, `\|\| true`, or workflow input skips it. The only bypass is R20. This card does not implement the QVR-79 bot-account split. Agents act as Mark's account until that split. |
| M5 | Untagged tests stay report-only permanently and still count toward coverage. |
| M6 | R7.4's 30-second stop grace and the 30-minute work-queue rate stay in the inventory as unchecked. No Terraform policy check. |
| M7 | `strict_required_status_checks_policy` is already true on `master-baseline`. M7 is done. This plan has no step that changes that setting. |

Measurement definitions used to implement the rulings above, so the build does not invent a second one:

- A covered line is a line that owns at least one statement whose `statementMap` start line is that line and whose count is above zero. A diff line with no statement is not in the changed-line denominator.
- `lineCounts` and `branchCounts` return `{ covered, total }`. `covered / total` is strictly under `baselineCovered / baselineTotal` when `covered * baselineTotal < total * baselineCovered`. Equal passes. There is no epsilon and no float comparison. Display rounding to two decimals is the summary only. AC6's fixture is 7999/10000 against 8000/10000, which display as 79.99% and 80.00%.
- A file with statements and no branches has branch total 0 and passes the branch ratio. A file with executable source and statement total 0 fails, naming the file. Executable source is a line that is not blank, not a comment, and not a type-only line (`import type`, `export type`, `export interface`, `interface`, or `type`). The old `linePercent` path that returns 100 when the statement total is 0 is not what the gate calls.
- The workflow writes the pull request's three-dot name-status and unified diff from `BASE_SHA` to the head, using `git diff --find-renames=50%`, plus `git ls-files` and the base tree listing. The TypeScript reads those files. A score of 90 or more is one changed file, compared with the old path's baseline. A score from 50 through 89 is a new file whose floor for each metric is the higher of 90 and the old baseline. An unpaired add is a new file at 90% lines and 90% branches. The lines that count are additions and modifications on the head side.
- The PR title arrives as `PR_TITLE` in `env:`. The script takes every `QVR-<n>` token from that string. For each token it reads the one `.cursor/plans/` file in the base plan directory whose filename contains that id as a whole token (`qvr-80` or `qvr_80`, case-insensitive, not a prefix of `qvr-801` and not `qvr-8`). Two matching files for one id fail closed. Zero matching files for a token fails closed with `unknown card QVR-n`. The head plan is not opened. A per-file percentage inside the plan is not passed to the coverage gate.
- If the unified diff adds or changes a test file whose text contains `QVR-<m>-AC<k>:`, `QVR-m` must be one of the title tokens. Otherwise the check fails and names `QVR-m`.
- Paths in the baseline and the summary are repo-relative POSIX paths. Absolute paths in Vitest JSON are normalized before compare.
- Web has no MySQL suite. "Web, unit, and integration" means the web unit JSON, every other in-scope unit JSON, and the API integration JSON. The API unit JSON and the API integration JSON are the two inputs to R7's merge for `apps/api/src`. Other packages have a single unit JSON.

## Invariants

1. The pull-request job never writes the baseline and never sets `thresholds.autoUpdate`.
2. The baseline and the `criteria:` list are files the workflow wrote from the base SHA. The head plan and the head baseline are not inputs. Coverage does not read the plan. A per-file target in the plan is not a threshold.
3. Changed-line coverage is a ratio per file. The pull-request-wide ratio is printed in the summary and is not compared to 90%.
4. Rename pairing is the `R` lines in the name-status file the workflow wrote with `--find-renames=50%` (R19). A score of 90 or more keeps the old path's baseline and is a changed file. A score from 50 through 89 is a new file whose floor on each metric is the higher of 90 and the old baseline. A score git does not emit is an unpaired add at 90% lines and 90% branches. The similarity number is git's.
5. A missing required coverage file, a missing baseline once the gate is on, or an in-scope source file absent from the coverage map fails the process and names the file. It is not an empty map.
6. Only `status: "passed"` proves a criterion. `skipped`, `todo`, `pending`, and `failed` do not.
7. Exempt packages produce no coverage file and their absence is not a failure. Apex's file is required. Apex takes the ratchet only.
8. The existing narrow floors stay scoped to the files that have them today. Widening the include does not turn on a blanket Vitest `perFile: true` at 90%. `coverage.all` is true on every widened config, so an untested in-scope file is present at 0%.
9. There is no in-repo bypass. The only bypass is R20, which Mark applies on the ruleset for a pull request, with the reason in the PR. The gate cannot go green before QVR-85, because the path list includes every R14 must-fix suite and a fully skipped file fails. After the baseline is on master, deleting it fails AC11.
10. The gate job does not print the environment, does not take a secret, and does not assume an AWS role. Its `run:` scripts contain no `${{}}`.
11. Uploaded JSON has no `sourcesContent`, no `inputSourceMap`, and no source field. The committed baseline has paths, counts, and percentages only.
12. A stored percentage that is not the two-decimal display of its counts fails closed.
13. An added line containing `v8 ignore`, `c8 ignore`, or `istanbul ignore` fails. A new exclusion glob is a hard-stop divergence and fails the integrity step.
14. `docs/dev/engineering-standards.md` is under `docs/dev/`, which `apps/api/src/operatorDocs/manifest.ts` line 8 never lists. This card does not run `pnpm updocs`.
15. Gate TypeScript has no `child_process` import and does not call `exec`, `execSync`, `spawn`, `eval`, or `Function(`.
16. Coverage artifacts are downloaded with no `run-id` and no `github-token`.

## Attack surface

No application route, session, `X-Org-Context`, or PHI row is involved. Fixtures are synthetic paths, counts, and titles.

Untrusted, and parsed only as data: the pull-request title, the pull-request body, the branch name, commit messages, the head plan, the head baseline, and criterion prose. None of those are interpolated into `run:`. The checker does not call `eval`, `Function(`, or `child_process`. The workflow validates `BASE_SHA` against `/^[0-9a-f]{40}$/`, checks it equals `git rev-parse HEAD^1`, and writes the base blobs and the diff to files. `PR_TITLE` arrives through `env:`. The script extracts `QVR-<n>` tokens from it and does not pass the title to a shell.

A title that names the wrong card is the criteria-check attack. A title `QVR-9 measured rules` on a diff that adds or changes a test containing `QVR-84-AC1:` fails, because `QVR-84` is not in the title. A title token with no plan file on the base fails closed (`unknown card QVR-n`). No token, and a real plan with no `criteria:` key, stay report-only (M4). Passed ids whose card is not in the title are not unknown-id failures. Two plan files matching one id fail closed. Every token in the title is loaded, so adding a second id adds that card's criteria. Coverage still runs M1 on the diff, so the title cannot lower a coverage floor. The summary prints each id and the plan path it loaded.

Rename threshold gaming uses git's similarity, which the pull request does not get to declare.

- Carry a low baseline. Leave enough of the old file that git scores the pair at 90 or more. The new path keeps the old floor. Only the changed lines of that file need 90%.
- A rewrite git still pairs, at 50–89%, stays a new file and takes `max(90, old baseline)` on lines and on branches. A file at 98% cannot land at 90% by that rewrite.
- A rewrite git does not pair, below 50%, is an unpaired add at 90% lines and 90% branches. That is the remaining way a high baseline drops to 90%. The summary lists each pair with the old path, the new path, and git's score, and lists unpaired adds the same way.

The coverage gate does not read a similarity number out of the plan. The find-renames literal in the workflow is `50%`. The keep-baseline literal in the script is `90`.

Trusted as CI output, still untrusted as content: coverage JSON and Vitest JSON produced by the pull request's own test run. A pull request can emit a JSON that omits a file or claims an empty `statementMap`. The in-scope set is computed from the git listings and the base include and exclude, so keys present in the JSON do not define the set. A missing in-scope file and an empty statement map on executable source fail and name the file. Ignore comments on added lines fail. The assertion lints (AC13–AC15) and the skipped-file rule (AC12) stay.

The check runs the **base** copy of the gate scripts, from the `gate-base` checkout, against the head's artifacts. A head edit to those scripts does not change the verdict. Weakening a pin by editing the test in the same pull request changes `packages/ci-gate/**` and fails the integrity step. The same step fails a change to a Vitest config, a `test*` script, `turbo.json`, `eslint.config.mjs`, `packages/eslint-config/**`, or a workflow. Those edits are a red required check. Mark merges them with the R20 bypass, and the reason goes in the PR.

Residual: the workflow file that GitHub runs is the head's. A head edit can delete the `measured rule gate` job, and then the base scripts never start. Mark's review of that diff is what catches it. A ruleset required workflow pinned to a base ref would close the residual. This plan records it and does not add that ruleset feature. New CODEOWNERS lines add no review, because `master-review` (24676760) already requires code-owner review and agents act as Mark. AC18 still resolves the gate paths to `@mark-arrowaud`.

`coverage-final.json` from `@vitest/coverage-v8` can carry `inputSourceMap.sourcesContent`. The upload step strips `inputSourceMap`, `sourcesContent`, and any `source` field before the artifact is written. The merge needs `s`, `b`, `statementMap`, and `branchMap` only.

The gate job does not post a comment, does not use `pull-requests: write`, and does not copy the `id-token: write` block from `deploy-test.yml` or `release-prod.yml`. The integration job's MySQL password stays the throwaway on the ephemeral service. The new step does not print `env`.

`validate` and `integration` have no `permissions` key. They inherit the repository default. Mark confirms Settings → Actions → Workflow permissions is "Read repository contents", so the default `GITHUB_TOKEN` is read-only. This plan does not add a top-level `permissions` block and does not re-pin existing actions (R17).

GitHub ruleset `master-baseline` (24676786) is not in the repo. AC19 stays a manual Blackhat check. After Mark's edit the record names `integration_id` 15368, Mark as the only bypass actor, pull requests only, and that strict required status checks are already on. The reason for a bypass goes in the PR. This plan does not change the ruleset, and it does not add any other bypass path (R20).

## Touched code, config, and callers

Callers were read from the tree at `68d37a9b`. The workflow is the only caller of `checkAssistantCoverage.ts`. Root `pnpm test` is `turbo run test` (`package.json` line 14). `pnpm-workspace.yaml` lists `apps/*` and `packages/*` only. There is no root Vitest config, and `scripts/**/*.test.ts` is empty, so a test under root `scripts/ci/` would not run. The gate is a workspace package so Turbo runs it.

| Symbol | Where it lives now | Callers today | What the implementation does |
| --- | --- | --- | --- |
| `merge`, `load`, `linePercent`, `branchPercent` | `apps/api/scripts/checkAssistantCoverage.ts` lines 15–71. Lines 77–83 parse `process.argv` and call `process.exit` at load, so the file cannot be imported. Line 97 fails when branches are under 90. | The script's own main (lines 85–97). Workflow step at `.github/workflows/ci-pr.yml` lines 80–81, one JSON path. | The four functions move to `packages/ci-gate/src/coverageMath.ts`, which exports `merge`, `lineCounts`, and `branchCounts` and has no `process` exit. `linePercent` and `branchPercent` stay as display helpers built from those counts. `checkAssistantCoverage.ts` keeps the CLI only and imports the module. The assistant step passes the API unit JSON and the API integration JSON. The floor stays branch-only, stays the literal 90, and stays on the assistant list. |
| `ASSISTANT_COVERAGE_FILES`, `assistantUnitCoverageInclude` | `apps/api/scripts/assistantCoverageFiles.ts` lines 2–30 | `checkAssistantCoverage.ts` line 2. `apps/api/vitest.config.ts` lines 4 and 7 (the `ASSISTANT_COVERAGE=1` include, lines 51–59). `apps/api/vitest.integration.config.ts` lines 4 and 59. | The list stays the assistant floor. It stops being the integration coverage include. |
| `noahEsCertCoverageInclude`, `noahEsCertThresholds` | `apps/api/vitest.config.ts` lines 10–24 (13 paths). Thresholds built at `apps/api/vitest.integration.config.ts` lines 32–34 and applied at lines 60–63 and 69–72. | The integration config imports `noahEsCertCoverageInclude` (line 5). | The per-file 90% branch map stays on those certification paths. It is not applied to the rest of `apps/api/src`. The pin test copies the 13 paths and `branches: 90` as literals. |
| API unit `coverage.include` | `apps/api/vitest.config.ts` lines 32–47, five files, blanket 90% `perFile`. | `apps/api/package.json` line 11 runs `vitest run` and then `vitest run --coverage` on five test files. The validate job runs `pnpm test` at `ci-pr.yml` line 29. | One shared include module, `apps/api/scripts/apiCoverageInclude.ts`, used by both API configs. The pin literals are in "Pinned floors". The five files keep a per-file 90 map for statements, branches, functions, and lines. The blanket `perFile` 90% block is removed so the widened include does not fail the repo. The unit script becomes one `vitest run --coverage` with JSON and `text-summary`. |
| Integration coverage include | `apps/api/vitest.integration.config.ts` lines 53–72. With `ASSISTANT_COVERAGE=1` the include is Noah paths plus the assistant list (lines 53–59). CI sets that variable at `ci-pr.yml` lines 72–79. | `apps/api/package.json` line 12, `test:integration`. The integration job is the caller. | Coverage include is the same shared module in both env branches. Test include still runs `tests/integration/**/*.test.ts` and the Noah certification tests. Assistant unit tests stay in the unit job. `ASSISTANT_COVERAGE` remains the switch that writes the integration JSON into the directory the workflow already uses. |
| Web, types, api-client, core-ui, apex configs | `apps/web/vitest.config.ts` has no coverage block. `packages/types/vitest.config.ts` lines 7–17 cover two files at 90%. `packages/core-ui/vitest.config.ts` lines 11–26 cover three files at 90% and set `enabled: true`. `packages/api-client/vitest.config.ts` and `apps/apex/vitest.config.ts` have no coverage block. | Each package `test` script, reached by `turbo run test`. Types already passes `--coverage`. Core-ui's `enabled: true` already measures its three files. | Each in-scope package emits JSON plus `text-summary` for its `src` tree, with `coverage.all: true`, excluding tests and `*.d.ts`. Types and core-ui keep per-file 90% maps on the files they gate today. Web, api-client, apex, and `@quiver/ci-gate` gain `@vitest/coverage-v8` at `3.2.4`, the pin already used by `@quiver/api` and `@quiver/types`. Apex emits JSON and is ratchet-only (M2). |
| `turbo.json` `test` task | Lines 20–23. No coverage `outputs`. | `turbo run test`. | Unchanged. Coverage files are CI artifacts, not Turbo outputs. Adding `outputs` would cache a coverage file across a source change. |
| Validate job and integration job | `ci-pr.yml` lines 12–86. No `permissions` key. No `types:` on `pull_request` (lines 3–5), so a title edit does not re-run. Actions are tag pins. | Required check names today, from the card: `lint, typecheck, build, unit tests`, `API integration tests`, `migration contract lint`, `terraform fmt & validate (test)`, `terraform fmt & validate (prod)`. | Those names stay. The `on.pull_request` block gains `types: [opened, synchronize, reopened, edited]`. A title edit re-runs the workflow, so the ruleset sees the new run on that SHA. A body edit re-runs it as well. New steps are SHA-pinned. Existing steps stay tag-pinned (R17). |
| ESLint | `packages/eslint-config/base.js` lines 8–16. Root `eslint.config.mjs` spreads that config. Neither `eslint-plugin-vitest` nor `@vitest/eslint-plugin` is installed. No type-aware project service. | `pnpm lint` via Turbo from each package's `eslint .`, which walks up to the root config. | `@vitest/eslint-plugin` is added. The criterion rules and the Vitest rules are added in `@quiver/eslint-config` and turned on from the root config for `*.{test,spec}.{ts,tsx}`. Typed linting is enabled for those test files only (`projectService`), because R6 is a type check. `@quiver/eslint-config` does not gain a test script, so M2's exemption for that package stays. The RuleTester tests live in `@quiver/ci-gate`. |
| CODEOWNERS | `.github/CODEOWNERS` lists named `@mark-arrowaud` paths and has no catch-all. Last match wins. | GitHub code-owner review on `master-review`. | Explicit lines at the end of the file for the gate paths below, still `@mark-arrowaud`. QVR-108 removes the catch-all and lists named paths. The new lines do not add a review the ruleset lacks. |
| Standards page | `docs/dev/engineering-standards.md` R9.3 lines 347–348 (Aspirational), R10.3 lines 398–401 (per package, Aspirational), lines 441–442 (R10.1, R10.2, R10.4 stay Reviewable). | Readers of the charter. AGENTS.md line 73 cites R10. The completeness skill does not cite a rule number. | Edited in the implementation, not in this pull request. Wording is in "Rule text" below. |
| PR template | None. `.github/` has CODEOWNERS and three workflows. | None. | `.github/PULL_REQUEST_TEMPLATE.md` gains one red-proof section. If a template already exists when the implementation starts, the section is added to that file. |
| Dependency cooldown | `pnpm-workspace.yaml` lines 27 and 32: `minimumReleaseAge: 10080`, `minimumReleaseAgeStrict: true`. | `pnpm install`. | `yaml` and `@vitest/eslint-plugin` are new. The implementation selects versions published at least 7 days earlier and does not add a `minimumReleaseAgeExclude` entry for them. `@vitest/coverage-v8` stays `3.2.4` because that version is already in the lockfile. |

New modules. Gate logic and its tests are the workspace package `@quiver/ci-gate` (`packages/ci-gate`). Its `test` script is `vitest run --coverage`. `pnpm-workspace.yaml` already includes `packages/*`, so `turbo run test` runs it. `@quiver/api` takes a devDependency on `@quiver/ci-gate` so the assistant CLI can import the pure module. The package does not import `apps/api`.

| Module | Role |
| --- | --- |
| `packages/ci-gate/src/coverageMath.ts` | Pure `merge`, `lineCounts`, `branchCounts`. No `process.argv`, no `process.exit`, no `child_process`. |
| `packages/ci-gate/src/criteriaCheck.ts` | Reads the base plan files and the Vitest JSON the workflow passed in. Returns proved, missing, and unknown ids. Unknown ids are limited to titled cards. |
| `packages/ci-gate/src/coverageGate.ts` | Merges coverage, compares the baseline under M1 and R19, renders the summary. It does not read a plan and it does not shell out. |
| `packages/ci-gate/src/skippedSuiteGuard.ts` | Fails a report file with zero passed tests and at least one skipped or todo test. Fails a listed path missing from the report. |
| `packages/ci-gate/src/integrityCheck.ts` | Fails when the diff touches a gate input, or when an added line contains an ignore comment. |
| `packages/ci-gate/src/stripCoverage.ts` | Removes source fields before upload. |
| `packages/ci-gate/integrationPathList.json` | The explicit path list R14 requires. |
| `apps/api/scripts/apiCoverageInclude.ts` | The shared API include and exclude. Both Vitest configs already import from this directory. |
| `apps/api/scripts/checkAssistantCoverage.ts` | CLI only. Imports `coverageMath`. |
| `packages/eslint-config/criterionTest.js` | The relative-mock rule, the SQL-text rule, the numeric-literal rule, and the `skipIf` / `runIf` / conditional-`describe` rule. |
| `coverage/baseline.json` | Added in the baseline commit described under Sequencing, not in this pull request. |

An untagged meta-test, `packages/ci-gate/src/__tests__/gatePackage.test.ts`, reads `pnpm-workspace.yaml`, `packages/ci-gate/package.json`, and `ci-pr.yml`. It fails when `packages/*` is gone, when this package's test script is not `vitest run --coverage`, or when the validate job has no `pnpm test` step. The package's own coverage JSON is a required artifact once the gate is on, so the new files take AC7.

The fix-not-delete files, from R14, are `ouAccessSubdivision`, `opsPortfolioScoping`, `users`, `orgRelationships`, `orgNetwork`, `guestWorkflow`, `operatingUnits`, `orgProfile`, `locationTags`, `contactsVendors`, and `questionnaireCore.api.integration.test.ts`. `ehrLists.api.test.ts` and `ehrUsers.api.test.ts` are on the explicit list when they still exist, because a `*.integration.test.ts` glob misses them. The path-list test requires each of the eleven must-fix names to resolve to a file on disk and to appear on the list. It requires the two `ehr` names while those files exist.

Gate paths the CODEOWNERS test resolves to `@mark-arrowaud`, last match wins:

- `packages/ci-gate/**`
- `coverage/baseline.json`
- `apps/api/scripts/apiCoverageInclude.ts`
- `apps/api/scripts/checkAssistantCoverage.ts`
- `apps/api/scripts/assistantCoverageFiles.ts`
- `packages/eslint-config/**`
- `eslint.config.mjs`
- `turbo.json`
- `pnpm-workspace.yaml`
- every `vitest.config.ts` and `vitest.integration.config.ts`
- `.github/workflows/**`
- `.github/CODEOWNERS`
- `.github/PULL_REQUEST_TEMPLATE.md`

### Pinned floors

`packages/ci-gate/src/__tests__/coverageConfig.test.ts` reads the head configs and compares them to literals. The test fails if a number goes down or a path is dropped. The integrity step fails if the test file is edited to accept the drop.

API unit and integration coverage, both env values of `ASSISTANT_COVERAGE`:

- `include` contains `src/**/*.ts`
- `exclude` contains `src/**/*.test.ts`, `src/**/*.spec.ts`, `src/**/__tests__/**`, `src/**/*.d.ts`, `src/migrations/**`, `src/db/sampleData/**`
- `coverage.all` is `true`
- reporter list is `json` and `text-summary`

Noah certification, branches 90, per file, these 13 paths and no fewer:

- `src/services/noahEs/noahEsLifecycleWriter.ts`
- `src/services/noahEs/noahEsDeprecationHeaders.ts`
- `src/services/noahEs/noahEsPatientDeleted.ts`
- `src/services/noahEs/noahEsPatientMerged.ts`
- `src/services/noahEs/noahEsActionDeleted.ts`
- `src/services/noahEs/noahEsFieldRequirements.ts`
- `src/services/noahEs/noahEsReferenceIds.ts`
- `src/services/cdr/activePatient.ts`
- `src/services/cdr/activeMeasure.ts`
- `src/services/cdr/noahDeletedRead.ts`
- `src/controllers/cdrNoahDeletedController.ts`
- `src/entities/NoahEsGuidTombstone.ts`
- `src/entities/NoahEsActionTombstone.ts`

API unit per-file map, statements, branches, functions, and lines at 90, these five paths:

- `src/http/contentDisposition.ts`
- `src/cdr/adapters/suno/stimulusSignalOutput.ts`
- `src/services/cdr/audgBackfillAccounting.ts`
- `src/jobs/clinical-measures-backfill/args.ts`
- `src/services/cdr/clinicalMeasuresBackfillGate.ts`

Types, the same four metrics at 90: `src/marketingListName.ts`, `src/audiogram/audgDataV1.ts`.

Core-ui, the same four metrics at 90: `src/components/bullseye/bullseye-chart.tsx`, `src/components/audiogram/audg-data.ts`, `src/components/audiogram/audiogram-symbols.tsx`.

Web, api-client, core-ui, apex, and `@quiver/ci-gate` set `coverage.all: true` and exclude tests and `*.d.ts`. The assistant floor compares branches with the literal `90` and reads `ASSISTANT_COVERAGE_FILES`. The test copies that array as literals. `@vitest/coverage-v8` is `3.2.4` on every package that depends on it.

### Job shape

The workflow `on.pull_request.types` is `[opened, synchronize, reopened, edited]`. There is no `paths` and no `paths-ignore`. The job is a new job in `.github/workflows/ci-pr.yml`. Its `name:` is exactly `measured rule gate`. AC16 asserts that `.github/workflows/*` contains that name once. The binding on the ruleset pins the app id, not the workflow file, so a second job with the same name would satisfy the check. One name is what makes that visible. The job is not folded into `API integration tests`: that job would have to `needs:` the validate job, and a lint failure would then skip integration.

The job `needs` validate and integration, with `if: always()`. A missing artifact fails closed. A job skipped by its `if:` counts as a pass on a required check, so this `if:` is exactly `always()` and the check steps have no `if:`. Permissions on this job only:

```yaml
permissions:
  contents: read
```

No top-level `permissions` key is added (R17). No `secrets.` context, no `id-token`, no AWS action. New `uses:` (checkout, setup-node, pnpm/action-setup, download-artifact, upload-artifact) are pinned to a full commit SHA with the version tag in a comment. The implementation looks up those SHAs at build time. This plan does not freeze a SHA that would go stale.

`continue-on-error` is absent on the gate job, on its steps, and on the validate and integration steps that produce its inputs. No gate `run:` script contains `|| true`. No `if:` on the gate job or those input steps reads a label, the PR body, the title, or a workflow input. The trigger is not `workflow_dispatch`.

Two checkouts, both with `persist-credentials: false` and `fetch-depth: 0`:

- The pull-request checkout, default ref.
- A second `actions/checkout` with `ref` set to the base SHA in the `with:` block and `path: gate-base`.

`fetch-depth: 0` is what makes `git show` of the base object succeed. A depth-1 merge ref has no base blob. `BASE_SHA` is `${{ github.event.pull_request.base.sha }}` assigned in `env:`, never inside `run:`. `PR_TITLE` is `${{ github.event.pull_request.title }}` assigned in `env:` the same way. AC16 fails if any gate-job `run:` contains `${{}}`.

The workflow shell then:

1. Rejects `BASE_SHA` unless it matches `/^[0-9a-f]{40}$/`.
2. Fails unless `git rev-parse HEAD^1` equals `BASE_SHA`. On `pull_request`, GitHub checks out a merge commit whose first parent is the base. Any other shape fails closed.
3. Runs `git show` for `coverage/baseline.json` and the base `.cursor/plans/` tree, `git diff --find-renames=50%` for name-status and the unified patch, `git ls-files` for the head, and `git ls-tree` for the base. It writes those to files in the run's temp directory. The TypeScript reads the files.

Node is installed from the base lockfile in `gate-base`. The gate commands run `gate-base/packages/ci-gate` and read the temp files plus the head artifacts. They do not receive a plan path from the head checkout.

Validate uploads each in-scope unit `coverage-final.json` after `stripCoverage`, `retention-days: 1`, under stable artifact names (`coverage-api-unit`, `coverage-web`, `coverage-types`, `coverage-api-client`, `coverage-core-ui`, `coverage-apex`, `coverage-ci-gate`). The integration job downloads `coverage-api-unit` and runs the assistant CLI with that path and the integration JSON path. The download step sets neither `run-id` nor `github-token`. The gate job downloads every coverage artifact the same way, plus the integration JSON and the Vitest reports. A test fails when the assistant command has fewer than two JSON paths, and a test of the floor function fails when it is called with one file. Dropping the assistant unit tests out of the integration run leaves the unit artifact as an input.

The summary is appended to `$GITHUB_STEP_SUMMARY`. The reduced summary artifact is `measured-rule-summary`, `retention-days: 7`, a JSON object of packages, files, and criteria rows. `coverage-final.json` artifacts use `retention-days: 1` and the stripped schema. Reporter lists on the widened runs are `json` and `text-summary`. They are not `text`, `html`, `lcov`, or `cobertura`. The `text` reporter prints uncovered source into the log.

Required coverage artifacts once the gate is on: API unit, API integration, web, types, api-client, core-ui, apex, ci-gate. Exempt packages are not in the set.

The integrity step runs from the base copy. It fails the pull request when a name-status line touches any of:

- `packages/ci-gate/**`
- `coverage/baseline.json`
- `apps/api/scripts/*Coverage*`
- `apps/api/scripts/apiCoverageInclude.ts`
- `apps/api/scripts/assistantCoverageFiles.ts`
- any `vitest.config.ts` or `vitest.integration.config.ts`
- `turbo.json`
- `eslint.config.mjs`
- `packages/eslint-config/**`
- `.github/workflows/**`
- `.github/CODEOWNERS`
- `.github/PULL_REQUEST_TEMPLATE.md`
- `pnpm-workspace.yaml`

For `package.json`, the step compares keys that are `test` or start with `test:` and fails when a value differs. Other keys in `package.json` do not trip it. The same step scans added diff lines for `v8 ignore`, `c8 ignore`, and `istanbul ignore`. The unit fixture builds those phrases by concatenation, so the test file itself contains no contiguous phrase. A change in this set is how a floor, an include, or the gate job is edited, and Mark merges that pull request with the R20 bypass, with the reason in the PR.

### What the gate computes

The in-scope set is the head `git ls-files` listing plus paths the diff adds, filtered by the **base** include and exclude globs of each gated package. It is not the key set of the coverage JSON. Exempt packages are out of the set.

For each in-scope package except apex, on the merged map:

- Package lines and package branches against the baseline counts, by cross-multiplication.
- Each file that is in the baseline and still in the tree, lines and branches against that file's counts. A baseline path missing from the coverage data fails and names the path. Untouched and changed files both take this check.
- Each file absent from the baseline with no paired old path, and each unpaired add: 90% lines and 90% branches (AC7). The literal in the test is `90`.
- A rename scored from 50 through 89 is a new file (R19). Its line floor is the higher of 90 and the old line baseline. Its branch floor is the higher of 90 and the old branch baseline.
- A rename scored at 90 or more is a changed file (R19). It keeps the old baseline. Changed executable lines in that file, and in every other changed file, are 90% covered (R18). A second file's covered lines do not offset the first. Apex paths are not in the changed-line check or the new-file check (M2). Exempt paths are not in them.
- An in-scope file with executable source and a statement total of 0 fails and names the file. An empty `statementMap` is that case.
- The summary prints one pull-request-wide changed-line ratio, labeled as information. That number is not a threshold.

Apex is the package ratchet and the per-file ratchet only. An apex path in the in-scope set that is missing from the coverage data still fails.

The criteria result is a hard fail when a titled card's base plan has a `criteria:` key (M4) and either a listed id has no passed test or a passed token for that card is not in that list (R3). It is a hard fail when a title token has no plan file, and when the diff adds or changes a test file containing `QVR-<m>-AC<k>:` whose `QVR-m` is not in the title. No key on a plan that exists, or no `QVR-<n>` id in the title: the summary says so and that part passes. Another plan's `criteria:` list is not loaded. Untagged passed tests are a count in the summary and never a failure (M5).

The skipped-suite guard reads every Vitest JSON report. A file with zero passed tests and at least one skipped or todo test fails, naming the file (AC12). It also reads `packages/ci-gate/integrationPathList.json`. A listed file absent from the integration report fails. The list is the missing-file check. The zero-passed rule is what covers a new file the list does not name.

### Parser and token

Add the `yaml` package as a direct devDependency of `@quiver/ci-gate`, at a version past the 7-day cooldown. The checker parses frontmatter with that parser. It does not eval the file.

A criterion id in the frontmatter is `QVR-<n>-AC<k>` with no colon. The title token is that id plus a colon. The scanner walks `testResults[].assertionResults[]` and matches `QVR-(\d+)-AC(\d+):` against the assertion `title` and each `ancestorTitles` entry. The captured digits are the whole number, so `QVR-9-AC10:` does not satisfy `QVR-9-AC1`. The id is proved only when a matching assertion has `status: "passed"`.

### Lints

Relative mock: `vi.mock` or `vi.doMock` whose first argument is a string starting with `.`. A bare package name and an `@aws-sdk/*` client pass. The rule does not invent a ban on `@quiver/*` mocks; AC13's fixture is the relative path.

SQL text: a string literal passed to `toContain`, `toContainEqual`, `toBe`, or `toEqual` that contains `SELECT`, `INSERT`, `UPDATE`, or `DELETE` as a word. Contract strings such as `practice_wide` do not match.

Numeric literal: for `toBe`, `toEqual`, `toStrictEqual`, `toMatchObject`, `toContain`, and `toContainEqual`, walk the expected argument, including object and array elements. A numeric type fails when the node is an identifier or a property access. A numeric literal, and arithmetic whose leaves are numeric literals (`6 * 60 * 60 * 1000`), pass. A string-typed value passes, including `DEFAULT_INPUTS.someLabel` when that property is a string. The rule is skipped entirely when the file source has no `QVR-<n>-AC<k>:` token.

`vitest/expect-expect`, `no-disabled-tests`, and `no-focused-tests` are `error` on test files. `assertFunctionNames` includes `expect`. If a current test asserts through another helper, that name is added so existing files stay green. The rules are not lowered to `warn`. `no-disabled-tests` flags `describe.skip` and `it.skip`. `no-focused-tests` flags `.only`. A separate rule flags `skipIf`, `runIf`, and a conditional choice of `describe` or `it` (`run ? describe : describe.skip`) in files that contain a criterion token and in files under the integration include. Any `test` or `test:*` script whose value contains `--passWithNoTests` fails the config test.

`no-disabled-tests` turns on with the gate, after QVR-85 has removed those skips (R14 says those files use `describeDb` or the CI guard instead of their own flag). Until then the lint is red, which is the mechanical switch.

AC23 (`max-lines` warn at 500) is Could. It is not in `criteria:` and it is not part of the gate. The implementation leaves it out unless Mark pulls it into Must.

### Rule text

Landed in the implementation, in `docs/dev/engineering-standards.md`.

The principle, placed at the start of R9: a rule that states a number names the measurement that checks it and the gate that enforces it. An agent's report of the number is not the measurement.

**R10.9 — Every acceptance criterion has a passing test that cites it.** The id is the full `QVR-<n>-AC<k>:` token in the test title or an ancestor title. CI reads the Vitest JSON and counts only a passed test. A criterion with no passed test fails. A passed test that cites an id the loaded list does not contain fails, for cards named in the pull-request title. A test with no id counts toward coverage and is never failed for lacking one. The list is the `criteria:` key of the frozen plan for the `QVR-<n>` id in the pull-request title, read from the base branch (R18). A titled id with no plan file fails closed. Report-only when that key is absent, and when the title names no card.
_Tier:_ Automated — job `measured rule gate`, and only after that job is on.

**R10.3** is rewritten to R19. Changed-line 90% is per file. A git rename at 90% similarity or more keeps the old baseline and is a changed file. A rename at 50–89% similarity is a new file whose floor is the higher of 90% and the old baseline. The rule names lines and branches, names the merged web, unit, and integration runs, states that a touched file does not have to reach 90% branches, and points at the job. _Tier:_ Automated when the job is on. The QVR-79 sentence "90% branch coverage per file on every file the pull request adds or changes" is the sentence M1 overrides. If that sentence has already landed, this card replaces it.

**R9.3** keeps the 90% target and the never-down floor, points at R10.3 and the job, and moves to Automated in the same commit as the enforcing job. The "no coverage configuration exists" tier line is removed in that commit.

R10.1, R10.2, and R10.4 stay Reviewable (lines 441–442). An id in a title is not proof of those three.

AGENTS.md line 73's citation becomes `R10` and `R10.9`. The completeness skill's item 7 gains `See R10.9` and no other sentence.

The inventory is the brief's numeric-rule table, copied into the charter with a `Checked today` column. After this card:

| Rule | Checked today, after the gate |
| --- | --- |
| Coverage 90% and the never-down floor | `measured rule gate`, M1 and R19. Changed lines are per file. A rename at 90% similarity keeps the old baseline and is a changed file. A 50–89% rename is a new file at the higher of 90% and the old baseline. Not a whole-repo 90% line gate. |
| File length ~500 (R3.7) | Still no failing gate. AC23 is Could and stays out. |
| `any` must not regress (R2.3) | Still `@typescript-eslint/no-explicit-any` warn. Not a count gate. |
| Prettier width 100 | Still local pre-commit. CI still does not run `format:check`. |
| Label depth 3 | Still an ESLint error on the React block's paths. |
| Complexity, bundle size | Still no rule. |
| Plaintext cap | The row pins 3,072. The doc sentence stays "below the KMS 4 KB limit" (`docs/secrets-and-encryption.md` line 84). Code rejects over 3072 (`docs/secrets-and-encryption.md` line 92). No new crypto test. |
| 256 KiB NOAH capture, list page sizes, Noah deleted-list window, 6-hour heartbeat | Unchanged. They are not retagged as criterion tests in this card. The page-size row notes that `offsetListQuery.test.ts` expects the imported constant. |
| ECS stop grace 30s, work-queue 30 minutes (R7.4) | Unchecked. Terraform validate only (M6). |
| Region lock | Review only. |
| Node 24, Terraform CLI 1.10.0, Vitest 30s and 120s, CI job timeouts | Unchanged, enforced by the existing toolchain. A timeout is raised only if a measured run exceeds it, and the inventory row is updated to that literal in the same commit. |
| R9.6 pnpm and turbo | The row records `pnpm@10.33.2` against `pnpm@11.1.1`, and that the workflow comment is corrected to `pnpm@11.1.1`. `turbo` remains `"latest"` (`package.json` line 53) and stays unchecked. |

The charter describes the named CODEOWNERS list and not a catch-all.

### Sequencing

QVR-85 merges first. The gate cannot go green before that. The path list names every R14 must-fix suite, AC12 fails a fully skipped file, and `no-disabled-tests` fails while `describe.skip` remains. M7 is already on and is not a step here.

The baseline cannot land in the same pull request as the enforcing job. AC9 reads the baseline from the base SHA, and AC11 fails when that blob is absent. A pull request that introduces both would be red on its own CI, because master would not yet have the file.

The gate scripts have to be on master before the enforcing job exists. The job runs the base copy. A job whose base has no `packages/ci-gate` fails closed on the missing script.

1. After QVR-85 is on master: an instrumentation pull request adds `@quiver/ci-gate`, the pure coverage module, the widened configs, `coverage.all`, the literal pin test, the path list, the lints, and the stripped uploads. It wires the unit artifact into the integration job. It does not add `measured rule gate`. The assistant floor starts receiving both JSON files in this pull request.
2. A follow-up commit on that pull request, or the next one, adds `coverage/baseline.json`. The counts are the CI artifact's counts. They are not estimated and not edited. The pull request body cites the run URL. Mark reviews the file.
3. After that baseline is on master: the enforcing pull request adds the job, the `gate-base` checkout, the integrity step, and `types` including `edited`. That pull request changes `.github/workflows/**`. The integrity script, already on the base from step 1, fails the diff. Mark merges it with the R20 bypass, and the reason goes in the PR. In that same ruleset edit, which Mark makes himself, he adds the check name `measured rule gate` to `master-baseline` (24676786), bound to `integration_id` 15368, and he adds himself as the only bypass actor, for pull requests only. AC19 is Blackhat's read of the ruleset after that edit. This plan does not change the ruleset, and the implementation does not call the GitHub API.

There is no report-only switch left in the workflow after step 3. A later edit to `coverage/baseline.json`, including a ratchet update, is a gate-input change. Mark merges that pull request with the R20 bypass, and the reason goes in the PR. Deleting the file also fails the next pull request on AC11.

### Security criteria and red proof

The frontmatter marks AC4, AC9, AC12, AC16, and AC17 as `security: true`. AC19 is a security criterion with a manual test, so it is not in the machine `criteria:` list (a unit test cannot cite it honestly). The implementation PR's red-proof section links a run or names a commit for each of AC4, AC9, AC12, AC16, and AC17, showing the test red when the named guard is removed, then green when it is restored.

| Criterion | Guard removed in the red run |
| --- | --- |
| AC4 | The base-plan file input, so the checker uses the head plan. |
| AC9 | The base-baseline file input, so a lowered head file is what gets compared. |
| AC12 | The zero-passed failure, so a file of skips passes. |
| AC16 | One of the listed guards (a write permission, a tag pin, an expression inside `run:`, `continue-on-error`, or a second job name). |
| AC17 | The strip, or the retention field. |

AC20's unit test only checks that the template contains the red-proof field. Blackhat still rejects a pull request whose security criteria have prose and no link or commit (R9).

## Tests in

Each row is the test the implementation writes before the behavior it locks. Fixtures are inline synthetic JSON: made-up paths, counts, and titles. No `_sandbox/`, no `_localdata/`, no coverage HTML. The literal `90` in AC7 and AC8 is written in the test. Every test file below is under `packages/ci-gate/src/__tests__/`, which `vitest run --coverage` executes through Turbo.

| AC | Test title | Entry | Fails when |
| --- | --- | --- | --- |
| AC1 | `QVR-80-AC1: skipped-only citation fails` | `criteriaCheck` main, fixture unit and integration reports, a base plan listing `QVR-9-AC1` | The only `QVR-9-AC1:` row is `skipped`, and also when that row is `todo` or `pending`. A static title scan with no status would fail this test. |
| AC2 | `QVR-80-AC2: cited id not in criteria fails` | Same main, with the title naming QVR-9 | A passed `QVR-9-AC7:` is absent from that card's `criteria:` and the result does not name `QVR-9-AC7`. A passed `QVR-84-AC1:` fails the check when the title does not name QVR-84. |
| AC3 | `QVR-80-AC3: bare AC<n> and prefix collisions never match` | Same main | Passed titles `ANSI AC1 threshold`, `AC2 masking`, and `QVR-9-AC10: x` are taken to prove `QVR-9-AC1`, or a passed child under `describe` title `QVR-9-AC1:` does not. |
| AC4 | `QVR-80-AC4: head edits to criteria are ignored; no key is report-only` | Same main, given `PR_TITLE`, the base plan directory, and a head plan file that must stay unread | Head deletion of AC2 drops AC2 from the required set. Title `QVR-9` requires an id that is only on the base QVR-80 plan. A base plan with no `criteria:` key fails, or passes with an empty report. Title `QVR-9` with no matching plan file passes. A diff that adds a test file containing `QVR-84-AC1:` passes when the title lacks `QVR-84`. The coverage function takes a plan argument and applies a per-file percentage from it. |
| AC5 | `QVR-80-AC5: missing criterion fails; both reports are read` | Same main | AC2 is missing from a report set that only has a passed AC1 in the integration file, or the check passes once a passed AC2 is added only to the unit file and the unit file is unread. |
| AC6 | `QVR-80-AC6: per-file and per-package drop fails with no tolerance` | `coverageGate` main, fixture baseline and coverage JSON, counts 8000/10000 and 7999/10000 | 7999/10000 against 8000/10000 passes at file or package level, or rounding both to 80 passes. 8000/10000 passes. The assertion compares a float percentage. |
| AC7 | `QVR-80-AC7: new file needs 90 lines and 90 branches` | Same main, including a fixture name-status add and a rename scored at 70 whose old baseline is 80% lines and 80% branches | A file absent from the baseline at 89% lines and 95% branches passes, or at 95% lines and 89% branches passes. 90/90 passes. The expected `90` is a literal. That 70 score is treated as a changed file, passes at 89% lines, or fails at 90% lines and 90% branches. An unpaired add keeps the old changed-file treatment. |
| AC8 | `QVR-80-AC8: per-file changed-line 90, no drop below baseline, rename keeps baseline` | Same main, a two-file diff and fixture rename lines at scores 90 and 70 | File A at 8 of 10 covered changed lines passes because file B is 10 of 10. The pull-request-wide ratio is what fails the gate. A changed file at 86% branches with baseline 85% and changed lines at or above 90% fails. The same file at 84% branches passes. An untouched file at its baseline fails. A rename scored 90 is treated as a new file, or it drops the old baseline. A rename scored 70 is treated as a changed file, or it passes at 90% lines when the old line baseline is 98%. The same 70 score with an old branch baseline of 98% passes at 90% branches. The name-status fixture was produced with a find-renames threshold other than `50%`, so the 70 score could not appear. |
| AC9 | `QVR-80-AC9: baseline read from base SHA` | Same main, a base baseline file and a head baseline file | Head baseline of 50% and a measurement of 60% pass when the base value is 80%. The checker reads the head path. |
| AC10 | `QVR-80-AC10: merge counts integration-only coverage`, `QVR-80-AC10: unit and integration instrument the same source set`, and `QVR-80-AC10: assistant floor receives unit and integration JSON` | Exported `merge` plus `lineCounts`. Config test imports both API configs with `ASSISTANT_COVERAGE` unset and set to `1`, and reads the workflow step. | A line present only in the integration JSON is uncovered after merge, any of the four config loads has a different coverage include or exclude, or the assistant command lists one JSON path. The floor function returns success when called with the unit file missing. |
| AC11 | `QVR-80-AC11: missing coverage file fails` | Gate main, plus a fixture in-scope listing | Unit present and integration absent passes, the reverse passes, the baseline absent passes, or the web JSON absent passes. A path present in the git listing and the base include, and absent from the coverage map, passes. A file with a function body and an empty `statementMap` passes. The error omits the path. The walk iterates only keys that exist in the JSON. |
| AC12 | `QVR-80-AC12: fully skipped listed file fails` | Guard main, fixture report and path list | A file whose tests are all `skipped` or `todo`, with zero passed, passes. A listed file missing from the report passes. One of the eleven R14 must-fix names is absent from the list or missing on disk. `ehrLists.api.test.ts` or `ehrUsers.api.test.ts` exists on disk and is off the list. |
| AC13 | `QVR-80-AC13: internal mock and SQL text banned in tagged files` | ESLint `RuleTester` | `vi.mock('./internalModule')` or `expect(sql).toContain('SELECT')` is clean in a file whose title contains `QVR-9-AC1:`, or the same source in an untagged file is reported. `vi.mock` of an external client stays clean. |
| AC14 | `QVR-80-AC14: imported numeric constants and numeric property reads fail` | `RuleTester` with type information | `toBe(MAX_PAGE_SIZE)` or `toBe(DEFAULT_INPUTS.tpaCloseRate)` is clean when both types are numeric, or `toBe(100)`, `toBe(6 * 60 * 60 * 1000)`, or an imported string is reported. |
| AC15 | `QVR-80-AC15: expect-expect and no-disabled-tests are errors` | Resolved ESLint config, plus a lint run on fixture files, plus every package `test` script | `expect-expect`, `no-disabled-tests`, or `no-focused-tests` is missing or is `warn`. A fixture with no `expect`, with `it.skip`, with `it.only`, with `describe.skipIf`, with `it.runIf`, or with `run ? describe : describe.skip` is clean in a tagged or integration file. A `test` script contains `--passWithNoTests` and the config test passes. |
| AC16 | `QVR-80-AC16: gate job is read-only, untrusted-input safe, SHA-pinned` | Workflow YAML parsed as data, plus the checker source, plus `integrityCheck` on a fixture diff | The gate job's trigger is not `pull_request` with types `opened`, `synchronize`, `reopened`, and `edited`. Permissions are not exactly `contents: read`. A secret or `id-token` or AWS role appears. A new `uses:` is not a 40-character SHA. A `run:` script contains `${{}}`. The title is interpolated into `run:`. `continue-on-error` is set on the gate job, a gate step, or an input step. A `run:` contains `\|\| true`. An `if:` reads a label, the body, the title, or an input. The job `if:` is not `always()` or a check step has an `if:`. The trigger has `paths` or `paths-ignore`. `download-artifact` sets `run-id` or `github-token`. A checkout omits `persist-credentials: false`. A second job is named `measured rule gate`. The checker source contains `eval`, `Function(`, or `child_process`. An added ignore-comment line passes the integrity step. A fixture diff that touches a Vitest config passes it. Existing tag pins outside this job stay legal. |
| AC17 | `QVR-80-AC17: retention, no html/lcov, baseline schema` in `workflows.security.test.ts`, and `QVR-80-AC17: baseline has paths, counts, percentages only` in `baselineSchema.test.ts` | Workflow YAML and `stripCoverage` for the first. The baseline JSON schema for the second. | `coverage-final.json` retention is not 1, summary retention is outside 7–14, an upload path matches html, lcov, cobertura, `coverage/**`, logs, or dumps, a step posts a PR comment, a fixture `sourcesContent` survives the strip, or the baseline schema allows a source or fixture field. |
| AC18 | `QVR-80-AC18: gate files owned` | CODEOWNERS parsed last-match-wins | Any path in the gate list above resolves to an owner other than `@mark-arrowaud`. |
| AC19 | No unit test. Blackhat reads ruleset `master-baseline` (24676786) and records on the card that `measured rule gate` is required, bound to `integration_id` 15368, that exactly one workflow job has that name, that strict required status checks are already on, and that Mark is the only bypass actor, for pull requests only (R20). The record also says agents act as Mark until the QVR-79 bot split. | The ruleset and the job `name:` | The job is renamed without the ruleset edit, the name is never added, the binding uses an integration id other than 15368, a second bypass actor is present, or the bypass is not limited to pull requests. |
| AC20 | `QVR-80-AC20: template has a red-proof link field for security criteria` | The PR template parsed as text | The red-proof heading or the link/commit prompt is absent. |
| AC21 | `QVR-80-AC21: R10.9 Automated and inventory present` | `docs/dev/engineering-standards.md` parsed by rule id | R10.9 is missing or not Automated, R9.3 or R10.3 is not Automated or does not name `measured rule gate`, the inventory or its checked-today column is missing, the R9.6 row omits `pnpm@11.1.1` or `pnpm@10.33.2`, the charter still describes a CODEOWNERS catch-all, or it does not describe the named owner list, or the KMS row omits 3,072. |
| AC22 | `QVR-80-AC22: summary renders metrics and criteria without source` | The summary renderer with fixture packages, failures, criteria rows, the loaded plan id and path, the pull-request-wide changed-line ratio, and any rename scores | A package omits the word lines or branches, a failed file is absent, the criteria table omits id, passed test, or status, the named card or a rename score is missing, the overall ratio is unlabeled as information, or a source line from the fixture appears. |

AC10's config test carries the same id in an ancestor `describe`, which R1 allows. The pin literals in "Pinned floors" live in that file and fail when a Noah path, one of the five unit files, a types path, a core-ui path, the assistant list, the include, the exclude, `coverage.all`, or the assistant `90` moves.

The new `@quiver/ci-gate` sources are new files. When the gate is on they need 90% lines and 90% branches (AC7). Untagged plumbing tests, including `gatePackage.test.ts`, may cover branches the criterion tests do not hit. They do not count toward criteria (M5).

Gate code is TypeScript in `@quiver/ci-gate` and `apps/api/scripts/`, plus the ESLint rule module in JavaScript. Git runs in workflow `run:` lines. There is no Python, no shell script file, and no hosted coverage service.

## Tests out

- Any application route, guard, table, or PHI assertion. This card has no app behavior.
- A test that fails an existing file for lacking a criterion id (M5).
- A test that fails a passed id whose card is not named in the PR title.
- A whole-repo or whole-package 90% line gate.
- A test that a changed file under 90% branches fails while it is still at its baseline (the QVR-79 wording M1 rejected).
- A test that fails the pull request because the overall changed-line ratio is under 90% while every file's own changed lines are at 90%. That ratio is summary-only (R18).
- QVR-85's suite repairs, the fixture-name grep, and moving files between Vitest includes. This card consumes the path list and fails when a listed file is fully skipped.
- Mutation testing as a required check (QVR-76). The red proof is one linked run per security criterion, not a mutation tool.
- A lint that flags tests whose only expects are `toHaveBeenCalled*`. That stays a review check (R13).
- `max-lines` (AC23), unless Mark moves it to Must.
- SHA re-pins of `actions/checkout@v5` and the other existing tags, and a top-level `permissions` block (R17).
- Terraform checks for the 30-second stop grace and the 30-minute schedule (M6).
- A workflow step that changes "require branches to be up to date". That setting is already on (M7).
- Codecov, Coveralls, or any other hosted coverage upload.
- An in-repo bypass label, phrase, or input, a second bypass actor, or a bypass that is not limited to pull requests (M3, R20). The plan does not change the ruleset.
- A ruleset required workflow pinned to a base ref. The residual is recorded under Attack surface.
- `pnpm updocs`. The standards page is not in the operator-docs manifest.

## Addendum: R21

Build fold from the card (LeBron, from Blackhat BH-83P-1). It does not reopen the plan review. This pull request still has no code.

R21 reads `packages/definitions/baselines/definition-hashes.json` at the pull request's base SHA, the same base the gate already checked. The workflow writes that blob to a file. The gate script reads the file. A read error, or a base that cannot be reached, fails closed.

A file that is in the base blob and missing from the pull request is a deletion and fails. A file that is in the pull request and not in the base blob is allowed only until QVR-83 slice 6a lands. Slice 6a is the slice that writes this hash file. After that slice is on master, the allowance is gone.

The fail-closed test is `QVR-80-R21: base definition-hashes read fails closed`, in `packages/ci-gate`. This card's measured rule gate carries that test. No QVR-83 slice does. QVR-83 slice 6a carries the hash file. QVR-83 slice 7 gates on R21 specifically. QVR-83-AC20 and QVR-83-AC22 stay in slice 7 and compare against the blob this read returned. Slice 7 does not merge until this read is on master.
