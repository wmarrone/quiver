---
name: QVR-80 measured rule enforcement
overview: "Plan only. CI-gated coverage and a criteria check. No application behavior, no workflow, and no ruleset edit in this pull request."
todos:
  - id: qvr-85
    content: QVR-85 lands the 18 skipped database blocks before this gate turns on
    status: pending
  - id: instrument
    content: Widen coverage to the shared source set and upload stripped JSON from web, unit, and integration
    status: pending
  - id: baseline
    content: Commit the baseline from a CI artifact, under CODEOWNERS, with the enforcing job still off
    status: pending
  - id: enforce
    content: Turn on the measured rule gate and add that exact job name to master-baseline
    status: pending
isProject: false
criteria:
  - id: QVR-80-AC1
    text: A criterion whose only citing test is skipped is unproven.
    test: scripts/ci/criteriaCheck.test.ts
    breaks: The check counts skipped, todo, or pending, or scans titles statically.
    security: false
  - id: QVR-80-AC2
    text: A passed test that cites an id the base criteria list does not contain fails the check.
    test: scripts/ci/criteriaCheck.test.ts
    breaks: Unmatched ids are ignored or only warned.
    security: false
  - id: QVR-80-AC3
    text: Only the full QVR-n-ACk token matches, and an ancestor title counts.
    test: scripts/ci/criteriaCheck.test.ts
    breaks: The regex is unanchored, drops the QVR-n- prefix or the colon, or ignores ancestor titles.
    security: false
  - id: QVR-80-AC4
    text: Criteria are the base plan for the QVR id in the PR title. A head edit is ignored. No criteria key is report-only.
    test: scripts/ci/criteriaCheck.test.ts
    breaks: The checker reads the head plan, the PR body, or any plan other than the titled card, or fails or passes silently when the key is absent.
    security: true
  - id: QVR-80-AC5
    text: Every criterion needs a passed test, and both the unit and integration reports are read.
    test: scripts/ci/criteriaCheck.test.ts
    breaks: Only one report is read, or a missing criterion passes.
    security: false
  - id: QVR-80-AC6
    text: A file or package 0.01 points under its baseline fails, with no tolerance.
    test: scripts/ci/coverageGate.test.ts
    breaks: A tolerance or rounding allows a drop, or only package numbers are compared.
    security: false
  - id: QVR-80-AC7
    text: A new file under 90% lines or under 90% branches fails.
    test: scripts/ci/coverageGate.test.ts
    breaks: New files are exempt, only one metric is checked, or a path git scores below 90% similarity keeps the old baseline.
    security: false
  - id: QVR-80-AC8
    text: Changed executable lines are 90% covered per file. A changed file may stay under 90% branches when it does not drop below its baseline. A rename at 90% similarity or more keeps that baseline.
    test: scripts/ci/coverageGate.test.ts
    breaks: The changed-line check is removed, another file's covered lines offset a file under 90%, a changed file is required to reach 90% branches, a drop below the per-file baseline is allowed, or a rename at 90% similarity is treated as a new file.
    security: false
  - id: QVR-80-AC9
    text: A baseline lowered on the head is ignored. The gate uses the base file.
    test: scripts/ci/coverageGate.test.ts
    breaks: The script reads the head baseline, or the PR job writes the baseline.
    security: true
  - id: QVR-80-AC10
    text: A line covered only in the integration JSON counts as covered, and both API configs instrument the same source set.
    test: scripts/ci/coverageGate.test.ts and scripts/ci/coverageConfig.test.ts
    breaks: The merge step is skipped, or the integration include narrows back to the Noah and assistant paths.
    security: false
  - id: QVR-80-AC11
    text: A missing unit JSON, integration JSON, or baseline fails closed.
    test: scripts/ci/coverageGate.test.ts
    breaks: A missing file is treated as empty or skipped.
    security: false
  - id: QVR-80-AC12
    text: A fully skipped file on the integration path list fails the guard.
    test: scripts/ci/skippedSuiteGuard.test.ts
    breaks: The guard is removed, or a listed file with zero passed tests is treated as fine.
    security: true
  - id: QVR-80-AC13
    text: A tagged test file cannot mock a relative internal module or assert SQL text. An untagged file can.
    test: scripts/ci/criterionLint.test.ts
    breaks: The rule fires on untagged files, or either check is removed.
    security: false
  - id: QVR-80-AC14
    text: In a tagged test, a numeric expected value is a literal. An imported number or a numeric property read fails. A string contract value passes.
    test: scripts/ci/criterionLint.test.ts
    breaks: The rule checks binding kind instead of value type, or it flags contract strings.
    security: false
  - id: QVR-80-AC15
    text: vitest/expect-expect and no-disabled-tests are errors in the lint job.
    test: scripts/ci/lintConfig.test.ts
    breaks: Either rule is removed or set to warn.
    security: false
  - id: QVR-80-AC16
    text: The gate job is pull_request only, contents read, SHA-pinned on new steps, and does not interpolate PR text or eval the spec.
    test: scripts/ci/workflows.security.test.ts
    breaks: pull_request_target or workflow_run is added, a write permission or secret or tag pin appears on a new step, or PR text is interpolated into run.
    security: true
  - id: QVR-80-AC17
    text: coverage-final.json is retained 1 day, the summary 7 to 14 days, and neither the uploads nor the baseline carry source.
    test: scripts/ci/workflows.security.test.ts and scripts/ci/baselineSchema.test.ts
    breaks: Retention is dropped or raised, an html or lcov or cobertura path is uploaded, or the baseline gains a source or fixture field.
    security: true
  - id: QVR-80-AC18
    text: Gate files resolve to Mark under CODEOWNERS last-match-wins.
    test: scripts/ci/codeowners.test.ts
    breaks: Any gate path is uncovered or reassigned.
    security: false
  - id: QVR-80-AC20
    text: The PR template has a red-proof field for security criteria.
    test: scripts/ci/prTemplate.test.ts
    breaks: The template field is removed, or prose without a link or commit is what the template asks for.
    security: false
  - id: QVR-80-AC21
    text: R10.9 is Automated, R9.3 and R10.3 name the gate, and the inventory has a checked-today column.
    test: scripts/ci/engineeringStandards.rules.test.ts
    breaks: R10.9 is deleted or set to Reviewable, or the inventory table is removed.
    security: false
  - id: QVR-80-AC22
    text: The job summary shows lines and branches per package, the files that failed, and the criteria table, with no source text.
    test: scripts/ci/coverageGate.test.ts
    breaks: A metric is unlabeled, the criteria table is missing, or source lines appear.
    security: false
---

# QVR-80 Measured rule enforcement (plan only)

This pull request is the plan. It does not change application code, CI config, ESLint, CODEOWNERS, or the standards page. Checked against master `68d37a9b`. The card's coverage baseline was measured on `32d54ea4`. Since then the narrow 90% includes grew: the API unit config now lists five source files, types lists two, and core-ui lists three. Callers and line numbers below are from `68d37a9b`.

The card stands at planning. Research brief `docs/research/QVR-80.md` is on PR 35 (not merged). Bob's second review is OK. Blackhat's BH-80-1 through BH-80-15 are in the spec. Mark answered M1 through M8 on 2026-10-17. QVR-85 is the skipped-suite card and it blocks this gate. Linear was not written to from this session.

## Answered

R18, recorded on the card, closes the three questions from the first plan. The baseline lifecycle line is the rename rule below. M1's floors are unchanged.

**The criteria check proves one plan.** It proves the `criteria:` list of the frozen plan for the card the pull request names. The name is the `QVR-<n>` id in the PR title. The list is read from that plan's blob on the base SHA. Coverage does not read plan lists. Coverage is the M1 rules applied to the diff. A per-file target written in a plan is informational. It is not a gate input.

**A detected rename keeps its baseline.** Git rename detection at 90% similarity or more pairs the new path with the old path. That path keeps the old baseline and takes the changed-file floor: no drop below the baseline, plus 90% on the changed lines of that file. Below 90% similarity the new path is a new file: 90% lines and 90% branches. A deleted file that is not half of such a pair drops out of the baseline.

**Changed-line 90% is per file.** Each file's own changed executable lines must be 90% covered. The job summary also shows the pull-request-wide ratio. That ratio does not pass or fail the gate.

## Decision ledger

Card rulings stay R1 through R18. Engineering-standards rules keep the dot. M1 rejected fail-on-touch. The old AC8 sentence (a changed file at 89% branches with a baseline of 85% fails) does not ship. R18 is the card's ruling for the titled plan, the rename threshold, and the per-file changed-line ratio.

| Id | Decision |
| --- | --- |
| R1 | The id is the full `QVR-<n>-AC<k>:` token in the `describe` or `it` title. An ancestor title counts. The script reads Vitest JSON from the unit runs and the integration run and counts only `status: "passed"`. |
| R2 | The match is that full token. A bare `AC<n>` is not a match. `QVR-9-AC10:` is not a match for `QVR-9-AC1`. |
| R3 | A passed title whose id is not in `criteria:` fails. A criterion with no passed test fails. A test with no id is never failed for lacking one. |
| R4 | `criteria:` lives in plan frontmatter. CI reads the base blob of the plan for the `QVR-<n>` id in the PR title (R18). Until that key exists, the check reports and passes (M4). |
| R5 | The lint on a file that contains a criterion id fails a relative `vi.mock` and an expected string that is SQL. Untagged files are out of the lint. |
| R6 | In a tagged test, a numeric expected value is a literal or a literal arithmetic expression. The lint uses the value's type. Contract strings pass. |
| R7 | Unit and integration coverage are merged with the merge in `checkAssistantCoverage.ts` before any threshold. Both API configs instrument the same `apps/api/src` set with the same excludes. A missing coverage file fails closed. |
| R8 | Per-package and per-file baseline, committed, read from the base SHA. The PR job never writes it. No `thresholds.autoUpdate`. Any ratio below its baseline fails, with no tolerance. |
| R18 | The criteria check loads only the frozen plan named by the `QVR-<n>` id in the PR title, from the base SHA. Coverage ignores plan lists and any per-file target in a plan. A git rename at 90% similarity or more keeps the old baseline and the changed-file floor. Below 90% similarity the new path is a new file. Changed-line 90% is per file. The pull-request-wide ratio is summary-only. |
| R9 | A security criterion counts when the implementation PR links a CI run or contains a commit that shows that test failing with the guard removed. Prose does not count. |
| R10 | `pull_request` only. The gate job's permissions are `contents: read` and nothing else. New `uses:` are full SHAs. PR text is passed through `env:` and parsed as data. |
| R11 | `coverage-final.json` moves between jobs with `retention-days: 1` after source fields are stripped. The reduced summary is retained 7 days. No HTML, lcov, cobertura, `coverage/` glob, log, or dump upload. No PR comment. |
| R12 | Gate paths resolve to `@mark-arrowaud`. Lowering a floor, adding an exclusion, adding `/* v8 ignore */`, or editing the merge is a declared hard-stop divergence. |
| R13 | `vitest/expect-expect` and `no-disabled-tests` are errors. `toHaveBeenCalled*` alone is a review check, not a lint. |
| R14 | QVR-85 moves the 18 skipped database blocks and fixes the scope and denial suites. This gate does not turn on before that card is on master. |
| R15 | New R10.9 at Automated. R9.3 and R10.3 move to Automated when the gate lands, worded as M1 and R18. R10.1, R10.2, and R10.4 stay Reviewable. The charter gains the principle and the inventory. AGENTS.md and the completeness skill cite R10.9 and add no rule. |
| R16 | CODEOWNERS `*` is line 5. The KMS inventory row pins 3,072. The R9.6 row records the pnpm comment mismatch (`pnpm@10.33.2` in `.github/workflows/ci-pr.yml` line 18, `packageManager` `pnpm@11.1.1` in `package.json` line 8). The implementation also corrects that comment to `pnpm@11.1.1`. Mutation testing stays out. |
| R17 | SHA re-pinning of existing actions, and a top-level `permissions` block on `ci-pr.yml`, are not this card. |
| M1 | No fail-on-touch. Changed executable lines are 90% covered, per file (R18). A new file needs 90% lines and 90% branches. A changed file cannot drop below its per-file baseline. Untouched files stay on the ratchet. No whole-repo 90% line gate. Raising a touched file to 90% branches is deferred. |
| M2 | Exempt until each has a harness: `@quiver/care`, `@quiver/ztheme`, `@quiver/email-branding`, `@quiver/cognito-email-otp-lambda`, `@quiver/eslint-config`, `@quiver/tsconfig`, and `infra/`. Apex is on the never-drop ratchet only. It is not on the 90% changed-line rule or the 90% new-file rule. Every other package that already has a test script takes the full M1 gate: `@quiver/api`, `@quiver/web`, `@quiver/types`, `@quiver/api-client`, `@quiver/core-ui`. |
| M3 | The enforcing job is a hard block. No label, phrase, `continue-on-error`, or workflow input skips it. The only override is Mark's admin bypass, with the reason written in the PR. This card does not implement the QVR-79 bot-account split. |
| M5 | Untagged tests stay report-only permanently and still count toward coverage. |
| M6 | R7.4's 30-second stop grace and the 30-minute work-queue rate stay in the inventory as unchecked. No Terraform policy check. |
| M7 | Mark turns on "require branches to be up to date" on master-baseline himself. This plan has no step for that setting. |

Measurement definitions used to implement the rulings above, so the build does not invent a second one:

- A covered line is a line where `linePercent` in `apps/api/scripts/checkAssistantCoverage.ts` (lines 45–58) would count a hit: some statement whose `statementMap` start line is that line has a count above zero. A diff line with no statement is not in the changed-line denominator.
- Branch percentage is `branchPercent` in the same file (lines 60–71). A file with no branches is 100% branches. A file with no statements is 100% lines. The same two functions are what the gate calls.
- Comparison uses integer covered/total counts. The measured ratio fails when it is strictly less than the baseline ratio. Equal passes. There is no epsilon. Display rounding to two decimals is not the comparison. AC6's fixture is counts that display as 80.00% and 79.99%.
- The diff is the pull request's three-dot diff from `github.event.pull_request.base.sha`, passed in `env:`, to the head SHA, with `--find-renames=90%`. The lines that count are additions and modifications on the head side. A rename git scores at 90 or above is one file for the changed-line check, compared with the old path's baseline. A score below 90 is not a rename: the new path is a new file.
- The PR title arrives as `PR_TITLE` in `env:`. The script takes every `QVR-<n>` token from that string. For each token it reads the one `.cursor/plans/` file on the base SHA whose filename contains that id as a whole token (`qvr-80` or `qvr_80`, case-insensitive, not a prefix of `qvr-801` and not `qvr-8`). Two matching files for one id fail closed. The head plan is not opened. A per-file percentage inside the plan is not passed to the coverage gate.
- Paths in the baseline and the summary are repo-relative POSIX paths. Absolute paths in Vitest JSON are normalized before compare.
- Web has no MySQL suite. "Web, unit, and integration" means the web unit JSON, every other in-scope unit JSON, and the API integration JSON. The API unit JSON and the API integration JSON are the two inputs to R7's merge for `apps/api/src`. Other packages have a single unit JSON.

## Invariants

1. The pull-request job never writes the baseline and never sets `thresholds.autoUpdate`.
2. The baseline is read from the base SHA. The `criteria:` list is the base blob of the plan for the `QVR-<n>` id in the PR title. The head plan is not an input. Coverage does not read the plan. A per-file target in the plan is not a threshold.
3. Changed-line coverage is a ratio per file. The pull-request-wide ratio is printed in the summary and is not compared to 90%.
4. A rename is whatever `git diff --find-renames=90% --name-status` reports between the base SHA and the head SHA. A score of 90 or more keeps the old path's baseline. A score below 90, or an unpaired add, is a new file. The similarity number is git's, not a field on the plan or in the title.
5. A missing required coverage file, or a missing baseline once the gate is on, fails the process. It is not an empty map.
6. Only `status: "passed"` proves a criterion. `skipped`, `todo`, `pending`, and `failed` do not.
7. Exempt packages produce no coverage file and their absence is not a failure. Apex's file is required, and only the ratchet runs on it.
8. The existing narrow floors stay scoped to the files that have them today. Widening the include does not turn on a blanket Vitest `perFile: true` at 90%.
9. There is no in-repo bypass and no enforcement flag that can be left off. The job is either absent or failing. It is absent until QVR-85 is on master and the baseline commit is on master.
10. The gate job does not print the environment, does not take a secret, and does not assume an AWS role.
11. Uploaded JSON has no `sourcesContent`, no `inputSourceMap`, and no source field. The committed baseline has paths, counts, and percentages only.
12. A stored percentage that is not the two-decimal display of its counts fails closed.
13. `/* v8 ignore */` is not added. A new exclusion glob is a hard-stop divergence.
14. `docs/dev/engineering-standards.md` is under `docs/dev/`, which `apps/api/src/operatorDocs/manifest.ts` line 8 never lists. This card does not run `pnpm updocs`.

## Attack surface

No application route, session, `X-Org-Context`, or PHI row is involved. Fixtures are synthetic paths, counts, and titles.

Untrusted, and parsed only as data: the pull-request title, the pull-request body, the branch name, commit messages, the head plan, the head baseline, and criterion prose. None of those are interpolated into `run:`. The checker does not call `eval`, `Function(`, or `child_process` on them. The base SHA arrives through `env:` (`BASE_SHA`) and is used only as a `git show` revision. The script checks that the revision matches `/^[0-9a-f]{40}$/` before calling git. `PR_TITLE` arrives through `env:` the same way. The script extracts `QVR-<n>` tokens from it and does not pass the title to a shell.

A title that names the wrong card is the criteria-check attack. A title `QVR-9 measured rules` loads the base plan whose filename matches `qvr-9` or `qvr_9` and proves that plan's `criteria:` list. It does not prove QVR-80, including when the diff is the QVR-80 implementation. The job summary prints the id and the plan path it loaded, so the named card is visible. Coverage still runs M1 on the diff, so the title cannot lower a coverage floor. No `QVR-<n>` token means there is no plan to load: the criteria check reports and passes (M4), and the summary says the title named no card. Two plan files matching one id fail closed. Every token in the title is loaded, so adding a second id adds that card's criteria. It does not drop the first.

Rename threshold gaming uses git's similarity, which the pull request does not get to declare. Two shapes:

- Carry a low baseline. Leave enough of the old file that `git diff --find-renames=90%` scores the pair at 90 or more. The new path keeps the old floor. Only the changed lines of that file need 90%. A plan field or a number in the title does not set the threshold. The literal is 90, and the score is the one git prints on the `R` status line.
- Shed a high baseline. Change the file until the score falls below 90. Git then reports an add. The new path needs 90% lines and 90% branches, which is a lower floor than a baseline above 90.

The summary lists each detected rename with the old path, the new path, and git's score, so a carried or shed baseline is in the check output. The coverage gate does not read a similarity number out of the plan.

Trusted as CI output, still untrusted as content: coverage JSON and Vitest JSON produced by the pull request's own test run. A pull request can emit a JSON that claims hits. The controls are the shared include (AC10), fail-closed on a missing file (AC11), the assertion lints (AC13–AC15), and Mark's review of the gate files (AC18, R12). The check runs the pull request's copy of the script. That is the `pull_request` model R10 requires. It is not `pull_request_target`. Weakening the script or a denial test is a CODEOWNERS change and, for a scope, denial, redaction, or audit test, an R13 hard stop.

`coverage-final.json` from `@vitest/coverage-v8` can carry `inputSourceMap.sourcesContent` (the file text). The upload step strips `inputSourceMap`, `sourcesContent`, and any `source` field before the artifact is written. The merge needs `s`, `b`, `statementMap`, and `branchMap` only. The strip is part of AC17.

The gate job does not post a comment, does not use `pull-requests: write`, and does not copy the `id-token: write` block from `deploy-test.yml` or `release-prod.yml`. The integration job's MySQL password stays the throwaway on the ephemeral service. The new step does not print `env`.

GitHub ruleset `master-baseline` is not in the repo. A unit test cannot see it. AC19 stays a manual Blackhat check of that ruleset against the job name below. This plan does not change the ruleset, and it does not turn on M7.

## Touched code, config, and callers

Callers were read from the tree at `68d37a9b`. Private helpers in `checkAssistantCoverage.ts` have no importer outside that file. The workflow is the only caller of the script.

| Symbol | Where it lives now | Callers today | What the implementation does |
| --- | --- | --- | --- |
| `merge`, `load`, `linePercent`, `branchPercent` | `apps/api/scripts/checkAssistantCoverage.ts` lines 15–71 | The script's own main (lines 85–97). Workflow step at `.github/workflows/ci-pr.yml` lines 80–81, one JSON path. | Export the four functions. The gate calls `merge`, then `linePercent` and `branchPercent`. The assistant step passes the API unit JSON and the API integration JSON, so the 90% branch floor at line 97 sees both. The floor stays branch-only and stays on the assistant list. |
| `ASSISTANT_COVERAGE_FILES`, `assistantUnitCoverageInclude` | `apps/api/scripts/assistantCoverageFiles.ts` lines 2–30 | `checkAssistantCoverage.ts` line 2. `apps/api/vitest.config.ts` lines 4 and 7 (the `ASSISTANT_COVERAGE=1` include, lines 51–59). `apps/api/vitest.integration.config.ts` lines 4 and 59. | The list stays the assistant floor. It stops being the integration coverage include. |
| `noahEsCertCoverageInclude`, `noahEsCertThresholds` | `apps/api/vitest.config.ts` lines 10–24. Thresholds built at `apps/api/vitest.integration.config.ts` lines 32–34 and applied at lines 60–63 and 69–72. | The integration config imports `noahEsCertCoverageInclude` (line 5). | The per-file 90% branch map stays on those certification paths. It is not applied to the rest of `apps/api/src`. |
| API unit `coverage.include` | `apps/api/vitest.config.ts` lines 32–47, five files, blanket 90% `perFile`. | `apps/api/package.json` line 11 runs `vitest run` and then `vitest run --coverage` on five test files. Root `pnpm test` is `turbo run test` (`package.json` line 14). The validate job runs that at `ci-pr.yml` line 29. | One shared include module, `apps/api/scripts/apiCoverageInclude.ts`, used by both API configs. Include is `apps/api/src/**/*.ts` except tests, `src/migrations/**`, and `src/db/sampleData/**` (the excludes the brief used). The five files keep a per-file 90% map for statements, branches, functions, and lines. The blanket `perFile` 90% block is removed so the widened include does not fail the repo. The unit script becomes one `vitest run --coverage` with JSON and `text-summary`. |
| Integration coverage include | `apps/api/vitest.integration.config.ts` lines 53–72. With `ASSISTANT_COVERAGE=1` the include is Noah paths plus the assistant list (lines 53–59). CI sets that variable at `ci-pr.yml` lines 72–79. | `apps/api/package.json` line 12, `test:integration`. The integration job is the caller. | Coverage include is the same shared module in both env branches. Test include still runs `tests/integration/**/*.test.ts` and the Noah certification tests. Assistant unit tests stay in the unit job; they do not need to be re-run inside integration once the two JSON files are merged. `ASSISTANT_COVERAGE` remains the switch that writes the integration JSON into the directory the workflow already uses. |
| Web, types, api-client, core-ui, apex configs | `apps/web/vitest.config.ts` has no coverage block. `packages/types/vitest.config.ts` lines 7–17 cover two files at 90%. `packages/core-ui/vitest.config.ts` lines 11–26 cover three files at 90% and set `enabled: true`. `packages/api-client/vitest.config.ts` and `apps/apex/vitest.config.ts` have no coverage block. | Each package `test` script, reached by `turbo run test`. Types already passes `--coverage`. Core-ui's `enabled: true` already measures its three files. | Each in-scope package emits JSON plus `text-summary` for its `src` tree, excluding tests and `*.d.ts`. Types and core-ui keep per-file 90% maps on the files they gate today. Web, api-client, and core-ui gain `@vitest/coverage-v8` at `3.2.4`, the pin already used by `@quiver/api` and `@quiver/types`. Apex emits JSON and is ratchet-only (M2). |
| `turbo.json` `test` task | Lines 20–23. No coverage `outputs`. | `turbo run test`. | Unchanged. Coverage files are CI artifacts, not Turbo outputs. Adding `outputs` would cache a coverage file across a source change. |
| Validate job and integration job | `ci-pr.yml` lines 12–86. No `permissions` key. Actions are tag pins. | Required check names today, from the card: `lint, typecheck, build, unit tests`, `API integration tests`, `migration contract lint`, `terraform fmt & validate (test)`, `terraform fmt & validate (prod)`. | Those names stay. New steps are only on the new job, SHA-pinned. Existing steps stay tag-pinned (R17). The assistant upload at lines 82–86 gains `retention-days: 7`. Its `uses:` stays `actions/upload-artifact@v4`. |
| ESLint | `packages/eslint-config/base.js` lines 8–16. Root `eslint.config.mjs` spreads that config. `eslint-plugin-vitest` is not installed. No type-aware project service. | `pnpm lint` via Turbo from each package's `eslint .`, which walks up to the root config. | The two criterion rules and the two Vitest rules are added in `@quiver/eslint-config` and turned on from the root config for `*.{test,spec}.{ts,tsx}`. Typed linting is enabled for those test files only (`projectService`), because R6 is a type check. `@quiver/eslint-config` does not gain a test script, so M2's exemption for that package stays. The RuleTester tests live under `scripts/ci/` and run in the validate job. |
| CODEOWNERS | `.github/CODEOWNERS` line 5 is `* @mark-arrowaud`. Last match wins. | GitHub code-owner review. | Explicit lines at the end of the file for the gate paths below, still `@mark-arrowaud`. Line 5 stays the default. |
| Standards page | `docs/dev/engineering-standards.md` R9.3 lines 347–348 (Aspirational), R10.3 lines 398–401 (per package, Aspirational), lines 441–442 (R10.1, R10.2, R10.4 stay Reviewable). | Readers of the charter. AGENTS.md line 73 cites R10. The completeness skill does not cite a rule number. | Edited in the implementation, not in this pull request. Wording is in "Rule text" below. |
| PR template | None. `.github/` has CODEOWNERS and three workflows. | None. | `.github/PULL_REQUEST_TEMPLATE.md` gains one red-proof section. If a template already exists when the implementation starts, the section is added to that file. |

New modules, all under the gate paths AC18 owns:

| Module | Role |
| --- | --- |
| `scripts/ci/criteriaCheck.ts` | Reads the base plan for the PR title's `QVR-<n>` id and the Vitest JSON. Returns proved, missing, and unknown ids. |
| `scripts/ci/coverageGate.ts` | Merges coverage, compares the baseline under M1 and R18, renders the summary. It does not read a plan. |
| `scripts/ci/skippedSuiteGuard.ts` | Fails when a listed integration file has zero passed tests. |
| `scripts/ci/stripCoverage.ts` | Removes source fields before upload. |
| `apps/api/scripts/apiCoverageInclude.ts` | The shared API include and exclude. Both Vitest configs already import from this directory, so the include stays next to them rather than under `scripts/ci/`. |
| `packages/eslint-config/criterionTest.js` | The relative-mock rule, the SQL-text rule, and the numeric-literal rule. |
| `coverage/baseline.json` | Added in the baseline commit described under Sequencing, not in this pull request. |
| `scripts/ci/integrationPathList.json` | The explicit path list R14 requires. QVR-85 owns which of the deletable files still exist. The enforcing commit's list includes every fix-not-delete file that still exists. |

The fix-not-delete files, from R14, are `ouAccessSubdivision`, `opsPortfolioScoping`, `users`, `orgRelationships`, `orgNetwork`, `guestWorkflow`, `operatingUnits`, `orgProfile`, `locationTags`, `contactsVendors`, and `questionnaireCore.api.integration.test.ts`. `ehrLists.api.test.ts` and `ehrUsers.api.test.ts` are on the explicit list when they still exist, because a `*.integration.test.ts` glob misses them.

Gate paths the CODEOWNERS test resolves to `@mark-arrowaud`:

- `scripts/ci/**`
- `coverage/baseline.json`
- `apps/api/scripts/apiCoverageInclude.ts`
- `apps/api/scripts/checkAssistantCoverage.ts`
- `apps/api/scripts/assistantCoverageFiles.ts`
- `packages/eslint-config/criterionTest.js`
- `.github/workflows/ci-pr.yml`
- `.github/PULL_REQUEST_TEMPLATE.md`

`checkAssistantCoverage.ts` is on this list because R12 names edits to it as a hard-stop divergence.

### Job shape

A new job in `.github/workflows/ci-pr.yml`. The workflow `on:` stays `pull_request` to `master` (lines 3–4). The job's `name:` is exactly `measured rule gate`. That string is what Blackhat looks up on master-baseline for AC19. The job is not folded into `API integration tests`: that job would have to `needs:` the validate job, and a lint failure would then skip integration.

The job `needs` validate and integration, with `if: always()`, so a missing artifact fails closed instead of skipping. Permissions on this job only:

```yaml
permissions:
  contents: read
```

No top-level `permissions` key is added (R17). No `secrets.` context, no `id-token`, no AWS action. New `uses:` (checkout, setup-node, pnpm/action-setup, download-artifact, upload-artifact) are pinned to a full commit SHA with the version tag in a comment. The implementation looks up those SHAs at build time. This plan does not freeze a SHA that would go stale.

`BASE_SHA` is `${{ github.event.pull_request.base.sha }}` assigned in `env:`, never inside `run:`. `PR_TITLE` is `${{ github.event.pull_request.title }}` assigned in `env:` the same way. The script reads the baseline with `git show "$BASE_SHA:coverage/baseline.json"`. It reads one plan the same way: the `.cursor/plans/` file on that SHA whose filename contains the title's `QVR-<n>` id. The coverage gate does not open a plan.

The summary is appended to `$GITHUB_STEP_SUMMARY`. The reduced summary artifact is `measured-rule-summary`, `retention-days: 7`, a JSON object of packages, files, and criteria rows. `coverage-final.json` artifacts use `retention-days: 1` and the stripped schema. Reporter lists on the widened runs are `json` and `text-summary`. They are not `text`, `html`, `lcov`, or `cobertura`. The `text` reporter prints uncovered source into the log.

Required coverage artifacts once the gate is on: API unit, API integration, web, types, api-client, core-ui, apex. Exempt packages are not in the set.

### What the gate computes

For each in-scope package except apex, on the merged map:

- Package lines and package branches against the baseline counts.
- Each file that is in the baseline, lines and branches against that file's counts. Untouched and changed files both take this check.
- Each file absent from the baseline, and each add git did not pair at 90% similarity or more: 90% lines and 90% branches (AC7). The literal in the test is `90`, not an imported constant.
- Changed executable lines at 90% inside each file (R18). A second file's covered lines do not offset the first. Apex paths are not in that check (M2). Exempt paths are not in it. A rename scored at 90 or more uses the old path's changed lines and the old path's baseline.
- The summary prints one pull-request-wide changed-line ratio, labeled as information. That number is not a threshold.

Apex is the package ratchet and the per-file ratchet only.

The criteria result is a hard fail when the titled card's base plan has a `criteria:` key (M4) and either a listed id has no passed test or a passed token is not in that list (R3). No key, or no `QVR-<n>` id in the title: the summary says so and the check passes. Another plan's `criteria:` list is not loaded. Untagged passed tests are a count in the summary and never a failure (M5).

The skipped-suite guard reads `scripts/ci/integrationPathList.json` and the integration Vitest JSON. A listed file whose tests are all `skipped`, or a listed file absent from the report, fails (AC12).

### Parser and token

Add the `yaml` package as a direct devDependency. The checker parses frontmatter with that parser. It does not eval the file.

A criterion id in the frontmatter is `QVR-<n>-AC<k>` with no colon. The title token is that id plus a colon. The scanner walks `testResults[].assertionResults[]` and matches `QVR-(\d+)-AC(\d+):` against the assertion `title` and each `ancestorTitles` entry. The captured digits are the whole number, so `QVR-9-AC10:` does not satisfy `QVR-9-AC1`. The id is proved only when a matching assertion has `status: "passed"`.

### Lints

Relative mock: `vi.mock` or `vi.doMock` whose first argument is a string starting with `.`. A bare package name and an `@aws-sdk/*` client pass. The rule does not invent a ban on `@quiver/*` mocks; AC13's fixture is the relative path.

SQL text: a string literal passed to `toContain`, `toContainEqual`, `toBe`, or `toEqual` that contains `SELECT`, `INSERT`, `UPDATE`, or `DELETE` as a word. Contract strings such as `practice_wide` do not match.

Numeric literal: for `toBe`, `toEqual`, `toStrictEqual`, `toMatchObject`, `toContain`, and `toContainEqual`, walk the expected argument, including object and array elements. A numeric type fails when the node is an identifier or a property access. A numeric literal, and arithmetic whose leaves are numeric literals (`6 * 60 * 60 * 1000`), pass. A string-typed value passes, including `DEFAULT_INPUTS.someLabel` when that property is a string. The rule is skipped entirely when the file source has no `QVR-<n>-AC<k>:` token.

`vitest/expect-expect` and `no-disabled-tests` are `error` on test files. `assertFunctionNames` includes `expect`. If a current test asserts through another helper, that name is added so existing files stay green. The rule is not lowered to `warn`. `no-disabled-tests` flags `describe.skip` and `it.skip`, including the `run ? describe : describe.skip` pattern in the 18 files. That lint turns on with the gate, after QVR-85 has removed those skips (R14 says those files use `describeDb` or the CI guard instead of their own flag).

AC23 (`max-lines` warn at 500) is Could. It is not in `criteria:` and it is not part of the gate. The implementation leaves it out unless Mark pulls it into Must.

### Rule text

Landed in the implementation, in `docs/dev/engineering-standards.md`.

The principle, placed at the start of R9: a rule that states a number names the measurement that checks it and the gate that enforces it. An agent's report of the number is not the measurement.

**R10.9 — Every acceptance criterion has a passing test that cites it.** The id is the full `QVR-<n>-AC<k>:` token in the test title or an ancestor title. CI reads the Vitest JSON and counts only a passed test. A criterion with no passed test fails. A passed test that cites an id the loaded list does not contain fails. A test with no id counts toward coverage and is never failed for lacking one. The list is the `criteria:` key of the frozen plan for the `QVR-<n>` id in the pull-request title, read from the base branch (R18). Report-only when that key is absent, and when the title names no card.
_Tier:_ Automated — job `measured rule gate`, and only after that job is on.

**R10.3** is rewritten to M1's floors plus R18. Changed-line 90% is per file. A git rename at 90% similarity or more keeps the old baseline. Below 90% similarity the new path is a new file. The rule names lines and branches, names the merged web, unit, and integration runs, states that a touched file does not have to reach 90% branches, and points at the job. _Tier:_ Automated when the job is on. The QVR-79 sentence "90% branch coverage per file on every file the pull request adds or changes" is the sentence M1 overrides. If that sentence has already landed, this card replaces it.

**R9.3** keeps the 90% target and the never-down floor, points at R10.3 and the job, and moves to Automated in the same commit as the enforcing job. The "no coverage configuration exists" tier line is removed in that commit.

R10.1, R10.2, and R10.4 stay Reviewable (lines 441–442). An id in a title is not proof of those three.

AGENTS.md line 73's citation becomes `R10` and `R10.9`. The completeness skill's item 7 gains `See R10.9` and no other sentence.

The inventory is the brief's numeric-rule table, copied into the charter with a `Checked today` column. After this card:

| Rule | Checked today, after the gate |
| --- | --- |
| Coverage 90% and the never-down floor | `measured rule gate`, M1 and R18. Changed lines are per file. A rename at 90% similarity keeps the old baseline. Not a whole-repo 90% line gate. |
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

CODEOWNERS is cited at line 5 in the gate-files paragraph of the charter.

### Sequencing

QVR-85 merges first. This gate does not turn on before that. M7 is not a step here.

The baseline cannot land in the same pull request as the enforcing job. AC9 reads the baseline from the base SHA, and AC11 fails when that blob is absent. A pull request that introduces both would be red on its own CI, because master would not yet have the file.

1. After QVR-85 is on master: an instrumentation pull request widens the configs, adds the scripts and the AC tests, uploads stripped JSON and the reduced summary, and does not add `measured rule gate`. The assistant floor starts receiving both JSON files in this pull request.
2. A follow-up commit on that pull request, or the next one, adds `coverage/baseline.json`. The counts are the CI artifact's counts. They are not estimated and not edited. The pull request body cites the run URL. Mark reviews the file under CODEOWNERS.
3. After that baseline is on master: the enforcing pull request adds the job. Mark adds `measured rule gate` to ruleset `master-baseline` in that same change. AC19 is Blackhat's read of the ruleset after that edit. The implementation does not call the GitHub API to do it.

There is no report-only switch left in the workflow after step 3. Deleting the baseline from master is a CODEOWNERS change, and the next pull request fails AC11.

### Security criteria and red proof

The frontmatter marks AC4, AC9, AC12, AC16, and AC17 as `security: true`. AC19 is a security criterion with a manual test, so it is not in the machine `criteria:` list (a unit test cannot cite it honestly). The implementation PR's red-proof section links a run or names a commit for each of AC4, AC9, AC12, AC16, and AC17, showing the test red when the named guard is removed, then green when it is restored.

| Criterion | Guard removed in the red run |
| --- | --- |
| AC4 | The base-SHA read, so the checker uses the head plan. |
| AC9 | The base-SHA read of the baseline, so a lowered head file is what gets compared. |
| AC12 | The fully-skipped failure, so a listed file of skips passes. |
| AC16 | One of the listed guards (a write permission, a tag pin, or PR text inside `run:`). |
| AC17 | The strip, or the retention field. |

AC20's unit test only checks that the template contains the red-proof field. Blackhat still rejects a pull request whose security criteria have prose and no link or commit (R9).

## Tests in

Each row is the test the implementation writes before the behavior it locks. Fixtures are inline synthetic JSON: made-up paths, counts, and titles. No `_sandbox/`, no `_localdata/`, no coverage HTML. The literal `90` in AC7 and AC8 is written in the test.

| AC | Test title | Entry | Fails when |
| --- | --- | --- | --- |
| AC1 | `QVR-80-AC1: skipped-only citation fails` | `criteriaCheck` main, fixture unit and integration reports, a base plan listing `QVR-9-AC1` | The only `QVR-9-AC1:` row is `skipped`, and also when that row is `todo` or `pending`. A static title scan with no status would fail this test. |
| AC2 | `QVR-80-AC2: cited id not in criteria fails` | Same main | A passed `QVR-9-AC7:` is absent from `criteria:` and the result does not name `QVR-9-AC7`. |
| AC3 | `QVR-80-AC3: bare AC<n> and prefix collisions never match` | Same main | Passed titles `ANSI AC1 threshold`, `AC2 masking`, and `QVR-9-AC10: x` are taken to prove `QVR-9-AC1`, or a passed child under `describe` title `QVR-9-AC1:` does not. |
| AC4 | `QVR-80-AC4: head edits to criteria are ignored; no key is report-only` | Same main, given `PR_TITLE`, the base plan whose filename matches that id, and a head plan | Head deletion of AC2 drops AC2 from the required set. Title `QVR-9` requires an id that is only on the base QVR-80 plan. A base plan with no `criteria:` key fails, or passes with an empty report. The coverage function takes a plan argument and applies a per-file percentage from it. |
| AC5 | `QVR-80-AC5: missing criterion fails; both reports are read` | Same main | AC2 is missing from a report set that only has a passed AC1 in the integration file, or the check passes once a passed AC2 is added only to the unit file and the unit file is unread. |
| AC6 | `QVR-80-AC6: per-file and per-package drop fails with no tolerance` | `coverageGate` main, fixture baseline and coverage JSON | 79.99% branches against an 80.00% file baseline passes, the same drop at package level passes, or rounding both to 80 passes. 80.00% passes. |
| AC7 | `QVR-80-AC7: new file needs 90 lines and 90 branches` | Same main, including a fixture `git diff --name-status` line | A file absent from the baseline at 89% lines and 95% branches passes, or at 95% lines and 89% branches passes. 90/90 passes. The expected `90` is a literal. A path paired at similarity 89, or an unpaired add, keeps the old baseline instead of the new-file floor. |
| AC8 | `QVR-80-AC8: changed-line 90 and changed files stay on the baseline` | Same main, a two-file diff and a fixture `R090` rename line | File A at 8 of 10 covered changed lines passes because file B is 10 of 10. The pull-request-wide ratio is what fails the gate. A changed file at 85% branches with baseline 85% fails (fail-on-touch, which M1 rejected). A changed file below its baseline passes. An untouched file at its baseline fails. A rename scored 90 drops the old baseline or is held to the new-file floor. The git invocation uses a find-renames threshold other than the literal `90%`. |
| AC9 | `QVR-80-AC9: baseline read from base SHA` | Same main, base and head baseline files | Head baseline of 50% and a measurement of 60% pass when the base value is 80%. |
| AC10 | `QVR-80-AC10: merge counts integration-only coverage` and `QVR-80-AC10: unit and integration instrument the same source set` | Exported `merge` plus `linePercent`. Second test dynamically imports both API configs with `ASSISTANT_COVERAGE` unset and set to `1`. | A line present only in the integration JSON is uncovered after merge, or any of the four config loads has a different coverage include or exclude. |
| AC11 | `QVR-80-AC11: missing coverage file fails` | Gate main | Unit present and integration absent passes, the reverse passes, the baseline absent passes, or the web JSON absent passes. The error names a missing coverage file. |
| AC12 | `QVR-80-AC12: fully skipped listed file fails` | Guard main, fixture report and path list | A listed file whose assertions are all `skipped` passes, or a listed file missing from the report passes. |
| AC13 | `QVR-80-AC13: internal mock and SQL text banned in tagged files` | ESLint `RuleTester` | `vi.mock('./internalModule')` or `expect(sql).toContain('SELECT')` is clean in a file whose title contains `QVR-9-AC1:`, or the same source in an untagged file is reported. `vi.mock` of an external client stays clean. |
| AC14 | `QVR-80-AC14: imported numeric constants and numeric property reads fail` | `RuleTester` with type information | `toBe(MAX_PAGE_SIZE)` or `toBe(DEFAULT_INPUTS.tpaCloseRate)` is clean when both types are numeric, or `toBe(100)`, `toBe(6 * 60 * 60 * 1000)`, or an imported string is reported. |
| AC15 | `QVR-80-AC15: expect-expect and no-disabled-tests are errors` | Resolved ESLint config, plus a lint run on fixture files | Either rule is missing or is `warn`, or a fixture with no `expect` or with `it.skip` is clean. |
| AC16 | `QVR-80-AC16: gate job is read-only, untrusted-input safe, SHA-pinned` | Workflow YAML parsed as data, plus the checker source | The gate job's trigger is not `pull_request` only, permissions are not exactly `contents: read`, a secret or `id-token` or AWS role appears, a new `uses:` is not a 40-character SHA, a `run:` script contains `${{ github.event.`, the title is interpolated into `run:`, or the checker source contains `eval`, `Function(`, or a shell-out. Existing tag pins outside this job stay legal. |
| AC17 | `QVR-80-AC17: retention, no html/lcov, baseline schema` in `workflows.security.test.ts`, and `QVR-80-AC17: baseline has paths, counts, percentages only` in `baselineSchema.test.ts` | Workflow YAML and `stripCoverage` for the first. The baseline JSON schema for the second. | `coverage-final.json` retention is not 1, summary retention is outside 7–14, an upload path matches html, lcov, cobertura, `coverage/**`, logs, or dumps, a step posts a PR comment, a fixture `sourcesContent` survives the strip, or the baseline schema allows a source or fixture field. |
| AC18 | `QVR-80-AC18: gate files owned` | CODEOWNERS parsed last-match-wins | Any path in the gate list above resolves to an owner other than `@mark-arrowaud`. |
| AC19 | No unit test. Blackhat reads ruleset `master-baseline` and records on the card that `measured rule gate` is required. | The ruleset and the job `name:` | The job is renamed without the ruleset edit, or the name is never added. |
| AC20 | `QVR-80-AC20: template has a red-proof link field for security criteria` | The PR template parsed as text | The red-proof heading or the link/commit prompt is absent. |
| AC21 | `QVR-80-AC21: R10.9 Automated and inventory present` | `docs/dev/engineering-standards.md` parsed by rule id | R10.9 is missing or not Automated, R9.3 or R10.3 is not Automated or does not name `measured rule gate`, the inventory or its checked-today column is missing, the R9.6 row omits `pnpm@11.1.1` or `pnpm@10.33.2`, CODEOWNERS is not cited at line 5, or the KMS row omits 3,072. |
| AC22 | `QVR-80-AC22: summary renders metrics and criteria without source` | The summary renderer with fixture packages, failures, criteria rows, the loaded plan id and path, the pull-request-wide changed-line ratio, and any rename scores | A package omits the word lines or branches, a failed file is absent, the criteria table omits id, passed test, or status, the named card or a rename score is missing, the overall ratio is unlabeled as information, or a source line from the fixture appears. |

AC10's config test lives in `scripts/ci/coverageConfig.test.ts` and carries the same id in an ancestor `describe`, which R1 allows.

The new `scripts/ci/*.ts` modules are new files. When the gate is on they need 90% lines and 90% branches (AC7). Untagged plumbing tests may cover branches the criterion tests do not hit. They do not count toward criteria (M5).

## Tests out

- Any application route, guard, table, or PHI assertion. This card has no app behavior.
- A test that fails an existing file for lacking a criterion id (M5).
- A whole-repo or whole-package 90% line gate.
- A test that a changed file under 90% branches fails while it is still at its baseline (the QVR-79 wording M1 rejected).
- A test that fails the pull request because the overall changed-line ratio is under 90% while every file's own changed lines are at 90%. That ratio is summary-only (R18).
- QVR-85's suite repairs, the fixture-name grep, and moving files between Vitest includes. This card consumes the path list and fails when a listed file is fully skipped.
- Mutation testing as a required check (QVR-76). The red proof is one linked run per security criterion, not a mutation tool.
- A lint that flags tests whose only expects are `toHaveBeenCalled*`. That stays a review check (R13).
- `max-lines` (AC23), unless Mark moves it to Must.
- SHA re-pins of `actions/checkout@v5` and the other existing tags, and a top-level `permissions` block (R17).
- Terraform checks for the 30-second stop grace and the 30-minute schedule (M6).
- A workflow step that turns on "require branches to be up to date" (M7).
- Codecov, Coveralls, or any other hosted coverage upload.
- An in-repo bypass label, phrase, or input (M3).
- `pnpm updocs`. The standards page is not in the operator-docs manifest.
