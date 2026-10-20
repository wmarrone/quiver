# QVR-93 Fast required CI on plan-only PRs (plan only)

Plan only. This pull request adds this file and nothing else. The workflow, the classifier, and the fixture script land later, on a separate `(implementation)` pull request, after this plan is merged.

Checked against `master` `7604305bf7189f48affc6006575c8b78466c0906`. Blackhat's brief on the card is the locked design. The supporting spec's measured usage and AC1–AC14 stay in force where they do not conflict with that brief or with the rulings below. Line cites were re-read on this master.

Card: https://linear.app/arrow-audiology/issue/QVR-93/fast-required-ci-on-plan-only-prs

## Open questions

None blocking; rulings 1–6 recorded on the QVR-93 Linear card.

The allowlist stays the brief's, `.cursor/plans/**.md` plus `docs/research/**.md`. The rest of `docs/` stays out. `apps/api/src/__tests__/iam/fileRelayTaskPolicies.test.ts` reads `docs/iam/api-task-role.policy.json` (line 23) and `docs/iam/harvest-task-role.policy.json` (line 49) as well as `docs/sftp-relay-operations.md` (line 171). `apps/api/src/__tests__/infra/prodImageDigestPin.test.ts` line 51 also reads `docs/sftp-relay-operations.md`. One reviewer option, not a decision, is in [Attack surface](#attack-surface).

## Decision ledger

| Lock | What the plan does |
| --- | --- |
| Ruling 1 | Two pull requests. This one is `(plan only)`. Merging it is the Build Plan Approved signal. Code is a later `(implementation)` pull request. The house rule is unchanged. |
| Ruling 2 | `plan_only` is computed from the merge diff only: `git diff --raw --no-renames -z HEAD^1 HEAD`. A diff is plan-only when it is non-empty and every path is markdown under `.cursor/plans/` or `docs/research/`. Title, branch, labels, body, and commit messages are not inputs. |
| Ruling 3 | The five required check names stay byte-identical. Rulesets stay untouched. `ci-pr.yml` gains no workflow-level `paths` or `paths-ignore`. `terraform-check` is gated on steps, because a job-level `if` would publish one unexpanded check name and leave `(test)` and `(prod)` at Expected. If `changes` fails, is skipped, times out, or emits a missing or odd `plan_only`, and the workflow run itself is not cancelled, the guard fails and the required checks go red. A cancelled or superseded run does not continue the heavy steps and does not leave those checks green. See the cancellation section under Wiring. |
| Ruling 4 | `deploy-test.yml`, `release-prod.yml`, OIDC, environments, and rulesets are out of scope. A merged plan-only pull request still runs a full test deploy. |
| Ruling 5 | Live proof is one throwaway draft pull request that changes only a scratch file under `.cursor/plans/`, then is closed unmerged. Ruling 5 already settled that draft. There is no further "Mark's OK" gate. It is opened during implementation, and its timings are in the implementation pull request description before that pull request is ready for review. It is not deferred until after merge. This plan-only pull request does not open it. |
| Ruling 6 | Secret scanning, when it is added, runs on plan-only pull requests. It does not consult `plan_only`. Timeout tightening and folding the short jobs are a follow-up card. |
| Brief §4.1 | New job id `changes`, name `classify changed paths`. It is not added to a ruleset. Checkout is the existing `actions/checkout@v5` pin, with `fetch-depth: 2` and `persist-credentials: false`. No new action. Existing action pins stay on their major tags. |
| Brief §4.2 | Workflow-level `permissions: contents: read`, and no other scope. The implementation pull request's full run is the proof that checkout, the pnpm cache, and `actions/upload-artifact@v4` still succeed under that token. |
| Brief §4.3 | Non-matrix jobs (`validate`, `integration`, `migration-lint`) use the brief's job `if`, plus `cancelled()` handling from the cancellation section. `terraform-check` stays a running matrix job so the check names expand. Heavy steps use `!cancelled()`. |
| D1 | `changes` is the first job in the file. `timeout-minutes: 5`. `runs-on: ubuntu-latest`. Output `plan_only` is declared on the job and set only by the classify step, only after a verdict of exactly `true` or `false`. |
| D2 | The parent check and the diff invocation live in the classify step of `ci-pr.yml`. The pure classifier is `.github/scripts/classify-pr-paths.sh`. The fixture runner is `.github/scripts/classify-pr-paths.test.sh`. No fourth file. |
| D3 | The classifier reads NUL-delimited `git diff --raw -z` records on stdin. Stdout is one word, `true` or `false`, and contains no path. Exit 0 means a parsed diff. Exit 1 means a malformed record or a rename/copy record, and the step writes no `plan_only`. Stderr is one encoded verdict line per path. Paths are never written to `GITHUB_OUTPUT` and are never interpolated into a `::` workflow command. |
| D4 | A well-formed empty diff is `false`, not a crash. A missing second parent, a failed `git diff`, a self-test failure, or a malformed record fails the `changes` job before any output is written. |
| D5 | Allowlist regexes, under `LC_ALL=C`: `^\.cursor/plans/.+\.md$` and `^docs/research/.+\.md$`. Nested markdown matches. `.cursor/plans.md` and `docs/research.md` do not. The match is case-sensitive, so `x.MD` is `false`. |
| D6 | Path components are split on `/`. An empty component, `.`, or `..` makes that path not allowlisted (`plan_only=false` for a well-formed record). A leading `/` does the same. The substring `..` inside a single file name stays allowlisted. `.cursor/plans/qvr..93.md` is `true`. `.cursor/plans/../docs/research/x.md` is `false` even though the regex matches it. This follows the brief's `/../` check. The spec's broader "contains `..`" wording is not used, because it would reject an ordinary name. |
| D7 | Modes `120000` and `160000` on either side of a record make that path not allowlisted. `100755` on an allowlisted markdown path stays allowlisted. Git does not execute that file, and nothing in the repo reads the tree. |
| D8 | Status letters `A`, `M`, `D`, and `T` are one path. `R` or `C` (rename or copy, with or without a score) exits 1. The workflow passes `--no-renames`, so an `R` record means the invocation drifted. Object ids are `[0-9a-f]{4,64}` because `git diff --raw` prints abbreviated ids (`0000000`, not 40 zeros). Any other shape exits 1. |
| D9 | A newline inside a path is a well-formed git record and is `false`. The fixture uses a real newline, not the two characters `\` and `n`. Before a path is written anywhere, `%` becomes `%25`, CR becomes `%0D`, LF becomes `%0A`, and a backtick becomes `%60`. The workflow brackets every echo of those lines with a `stop-commands` token. |
| D10 | The terraform cancellation step, the classification guard, and the echo step set `working-directory: .`. `defaults.run.working-directory` is `infra/envs/${{ matrix.env }}`, and that directory is absent before checkout. A `run` step inherits it; a `uses` step does not. Leaving the echo step on the default would turn a plan-only success into a red terraform check. |
| D11 | Every guard and the cancellation step use a fixed `::error::` sentence. They do not interpolate `plan_only`, the job result, or a path. The brief's interpolated error line is not used, because that string is log text. `continue-on-error` is not set on the guard, the cancellation step, the self-test, or the classify step. |
| D12 | The self-test runs in `changes` before classify, on every pull request. It feeds bytes. It also builds a temporary git repository and classifies real `git diff --raw --no-renames -z` output. It greps the workflow for the frozen check names, the absence of `paths` / `paths-ignore`, `permissions: contents: read`, the `stop-commands` bracket, the cancellation step in front of each required job, and `!cancelled()` on every step this change adds under `terraform-check`. |
| D13 | Broken-classifier proof for spec AC10 is a temporary commit on the implementation branch that makes the classify step `exit 1` before it writes `GITHUB_OUTPUT`. The self-test still passes in that commit, so the red checks are the wiring, not a fixture typo. Record the run, then revert that commit on the same branch before review. That covers a failed `changes` job and a missing output. It does not cover workflow cancellation. Cancellation is the superseded-run observation under Wiring: the heavy steps do not run, and the five checks on that run are not green. |
| D14 | Spec AC9 (push a plan file, then push an `apps/` file on the same pull request) is proven by the fixture that a mixed diff is `false`. The throwaway draft stays a single scratch plan file, as ruling 5 describes. Title and branch independence is proven by the classifier's stdin contract and by a fixture that sets `GITHUB_HEAD_REF` and a fake title variable around both a plan diff and a code diff. `pull_request` on this workflow uses the default types (`opened`, `synchronize`, `reopened`), so an edit of the title starts no new run. |
| D15 | The allowlist comment in the script says the list shrinks in the same change that starts reading either tree, and that secret scanning does not consult `plan_only`. A later job that reads `.cursor/plans/` or `docs/research/` (the QVR-80 criteria checker, once it exists) is in that set: it runs on plan-only pull requests, or the allowlist shrinks in that same change. |
| D16 | The throwaway is opened during implementation, before the implementation pull request is ready for review, and then closed unmerged. A master-targeted pull request whose branch also contains the new workflow has `.github/**` in the merge diff, so the honest classifier will not call it plan-only, and a scratch pull request against today's `master` still runs today's workflow. The proof draft's base is the implementation branch, and its only change is `.cursor/plans/qvr-93-scratch-proof.md` (one sentence, no patient data, no secrets). `ci-pr.yml` triggers on `pull_request` to `master` only, so a proof-only commit adds the implementation branch to `on.pull_request.branches` for that run. That commit is reverted before review. The reviewed diff does not change the trigger. The proof workflow and the reviewed workflow differ by that `branches:` entry. |
| D17 | The pass bar is wall time from the throwaway push until all five required checks are green, and that interval includes runner queue and the `changes` job. Measure it as the latest of those five checks' `completed_at` minus the workflow run's `created_at` (when Actions accepts the push). The bar is at or under 2 minutes. Job time is reported beside it and is not the pass bar: each required job's `completed_at - started_at`, plus the same figure for `changes`. The implementation pull request description records both clocks, and the billed-minute estimate (each of those jobs rounded up to the next minute, Linux 1×), next to today's baseline of about 11 minutes of wall time and about 14 billed minutes. It records them before that pull request is ready for review. |
| D18 | Product done-bar items for types, routes, the API client, UI, operator docs, and PHI audit do not apply. This change has no application surface and no PHI. The test that fails without the change is the fixture script inside `changes`, plus the denial cases in that script (code path, symlink, malformed record). `pnpm updocs` is not run. |
| D19 | Red first. On the implementation branch, the fixture script and the `changes` step that runs it land in a commit that does not yet contain `classify-pr-paths.sh`. That commit's Actions run is the one where the fixtures fail. The next commit adds the classifier and the same fixtures pass. The implementation pull request description links both run URLs under "Red first", before the pull request is ready for review. |
| Not adopted | A step that forces `plan_only=false` when the base copy of the classifier or `ci-pr.yml` differs from the pull request's copy. It keeps the five check names and changes no ruleset. It is an option for Blackhat and Bob. This plan does not include it. The limits are in Attack surface. |

## Re-verification against the brief

The brief was written against `00f5d0f`. This master is `7604305b` (merge of pull request #40, the QVR-80 plan). `git diff 00f5d0f..7604305b -- .github/` is empty. The commits in between are plan markdown only.

What still matches:

- `ci-pr.yml` triggers on `pull_request` to `master` only. Concurrency is `ci-pr-${{ github.ref }}` with `cancel-in-progress: true`. There is no `permissions` block and no `paths` filter.
- Job id `validate`, name `lint, typecheck, build, unit tests` (`.github/workflows/ci-pr.yml` lines 12–13). Timeout 20.
- Job id `integration`, name `API integration tests` (lines 31–32). `mysql:8.4` service. Timeout 25. Artifact upload is `actions/upload-artifact@v4`.
- Job id `migration-lint`, name `migration contract lint` (lines 88–89). Timeout 5.
- Job id `terraform-check`, name `terraform fmt & validate (${{ matrix.env }})` (lines 102–103). Matrix `env: [test, prod]`, `fail-fast: false` (lines 106–109). `defaults.run.working-directory` is `infra/envs/${{ matrix.env }}` (lines 110–112). Timeout 10.
- Action pins in that file are `actions/checkout@v5`, `pnpm/action-setup@v5`, `actions/setup-node@v5`, `actions/upload-artifact@v4`, `hashicorp/setup-terraform@v4`.
- Ruleset `master-baseline` (id 24676786) requires these contexts from integration id 15368, in this spelling: `lint, typecheck, build, unit tests`, `API integration tests`, `migration contract lint`, `terraform fmt & validate (test)`, `terraform fmt & validate (prod)`. `strict_required_status_checks_policy` is true. `do_not_enforce_on_create` is true. The payload has no `bypass_actors`.
- Ruleset `master-review` (id 24676760) requires one approval, code-owner review, stale-review dismissal, last-push approval, and resolved conversations. Merge methods are merge and squash. `updated_at` is still 2026-10-07.
- `CODEOWNERS` lines 7–15 assign `/.github/`, `/.cursor/`, and `/docs/` to `@mark-arrowaud`. The default `*` on line 4 is the same owner. A new script under `.github/scripts/` is covered by `/.github/`.

Drift and extra evidence, none of which changes the design:

- The brief says Mark can bypass `master-review` for pull requests. The ruleset payload has no `bypass_actors`, and `current_user_can_bypass` for the token used to read it is `never`. The ruleset has not been edited since it was created. This plan does not depend on bypass and does not edit the ruleset.
- The default `GITHUB_TOKEN` permission is still unreadable here (HTTP 403 on the workflow-permissions endpoint), the same gap the brief recorded.
- Readers of other docs, re-checked on this master: `apps/api/src/__tests__/infra/prodImageDigestPin.test.ts` line 51 reads `docs/sftp-relay-operations.md`. `apps/api/scripts/generateImportSchemas.ts` line 22 and `apps/api/src/__tests__/importSchemas.drift.test.ts` line 10 read `docs/skills/iwms-bulk-import`. `apps/api/scripts/syncOperatorDocs.ts` lines 26–28 reject a manifest path that contains `/` or `..`. The operator-docs manifest lists root-level `docs/*.md` only. `docs/research/` is not on that list.
- `apps/api/src/__tests__/iam/fileRelayTaskPolicies.test.ts` already read more of `docs/` at the brief's base, and the brief did not name it. Line 23 reads `docs/iam/api-task-role.policy.json`. Line 49 reads `docs/iam/harvest-task-role.policy.json`. Line 171 reads `docs/sftp-relay-operations.md`. That is why the rest of `docs/` stays out. The allowlist stays `.cursor/plans/**.md` and `docs/research/**.md`.
- No file matching `*.ts`, `*.tsx`, `*.js`, `*.mjs`, `*.sh`, `*.yml`, `*.yaml`, `*.py`, or `*.json` contains `.cursor/plans` or `docs/research`. `packages/ci-gate` is not in the tree. Markdown under `todo.md`, `infra/**/README.md`, `docs/research/`, and `.cursor/plans/` cites those paths. Citations are not readers.
- The QVR-80 plan is now on master. It describes a future checker that would read a plan from the base ref. That checker is not implemented. D15 says how it has to meet this allowlist when it is.

A local sample of `git diff --raw -z` (not a repo change) showed abbreviated object ids, symlink mode `120000` on add, type-change status `T` from `100644` to `120000`, and `--no-renames` splitting a rename into an add plus a delete. D3 and D8 follow that output.

## Invariants

1. **Fail closed.** `plan_only=true` is written only after the self-test passed, `HEAD` has exactly two parents, `git diff` succeeded, and the classifier exited 0 with the word `true`. Every other classification outcome leaves the output unset or rejects it. While the workflow run is not cancelled, the required checks go red. A skipped required check is a success on GitHub, which is why a failed `changes` job must not be allowed to skip its dependents. A cancelled run is not turned into that success either. See Wiring.
2. **Title independence.** The classifier's only input is the raw diff on stdin. It does not read `GITHUB_EVENT_PATH`, `GITHUB_REF`, `GITHUB_HEAD_REF`, the pull request title, labels, or the commit message. The workflow does not pass those into the script. Renaming the branch or the title does not change the verdict.
3. **Check names.** These five strings stay byte-identical, including commas, ampersands, and the matrix expression: `lint, typecheck, build, unit tests`; `API integration tests`; `migration contract lint`; `terraform fmt & validate (${{ matrix.env }})`. The expanded checks `terraform fmt & validate (test)` and `terraform fmt & validate (prod)` are what the ruleset requires. `classify changed paths` is not a required check.
4. **Allowlist shrinks if something reads the trees.** The comment directly above the two regexes in `classify-pr-paths.sh` states that `.cursor/plans/` and `docs/research/` are allowlisted only while nothing in apps, packages, scripts, tests, or workflows reads them, and that a change which starts reading either tree shrinks this allowlist in that same change. Secret scanning is named in that comment as a check that runs on these pull requests and does not read `plan_only`.
5. **Rulesets and deploy workflows stay as they are.** No edit under rulesets, `deploy-test.yml`, or `release-prod.yml`. Docs-only merges still deploy to test.
6. **The pull request runs its own workflow.** On `pull_request`, GitHub runs the workflow and the classifier from the merge commit, which includes the pull request's edits. A pull request that changes `.github/**` can make its own classifier return `plan_only=true` and take the fast path. The workflow cannot enforce a full run of the five checks for that edit. What holds it is Mark's code-owner review of `/.github/` in `CODEOWNERS`, plus the self-test on a classifier that still runs the fixtures. The self-test does not bind a pull request that rewrites the fixtures to match a weaker classifier. That rewrite is the same review as deleting a test today.

## Files the implementation may touch

Only these three:

- `.github/workflows/ci-pr.yml` — permissions, the `changes` job, and the `if` / guard wiring on the four existing jobs.
- `.github/scripts/classify-pr-paths.sh` — the pure classifier.
- `.github/scripts/classify-pr-paths.test.sh` — the fixture self-test.

`git diff --stat` on the implementation pull request against `master` shows those paths and no others. `deploy-test.yml` and `release-prod.yml` are absent from that diff.

## Wiring

Workflow permissions, placed at workflow scope:

```yaml
permissions:
  contents: read
```

No job overrides that block. No `id-token`, `pull-requests`, `actions`, or `contents: write`.

### `changes`

```yaml
  changes:
    name: classify changed paths
    runs-on: ubuntu-latest
    timeout-minutes: 5
    outputs:
      plan_only: ${{ steps.classify.outputs.plan_only }}
    steps:
      - uses: actions/checkout@v5
        with:
          fetch-depth: 2
          persist-credentials: false
      - name: Classifier self-test
        run: bash .github/scripts/classify-pr-paths.test.sh
      - name: Classify merge diff
        id: classify
        run: |
          set -euo pipefail
          # parent check, git diff --raw --no-renames -z HEAD^1 HEAD,
          # then the classifier. Write plan_only only for the words
          # true and false.
          # Bracket every path line with ::stop-commands::$token
          # and resume with ::$token::. Do not write paths to
          # GITHUB_OUTPUT or into a :: workflow command.
```

`git rev-list --parents -n 1 HEAD` must yield three fields (the commit and two parents). Otherwise the step exits 1 and does not write `plan_only`. The diff base is `HEAD^1`, the first parent, which on GitHub's pull request merge commit is the base branch tip.

The `changes` job's own steps do not use `always()`. A cancel stops them.

### Path logging

Every path is encoded before it is written, in the script and again at any echo. The encoder replaces `%` with `%25`, CR with `%0D`, LF with `%0A`, and a backtick with `%60`. It does not leave a raw CR or LF in the output. Colons are not encoded, so a `::` path is still visible after the verdict prefix.

The script's stderr is one physical line per record:

```text
allow<TAB><encoded-path><TAB><reason>
deny<TAB><encoded-path><TAB><reason>
```

The line starts with `allow` or `deny`, never with `::`. Stdout is only `true` or `false`. The script does not echo a path by itself.

The classify step is the other place a path is written. It generates a token of 32 hex characters from `/dev/urandom`. If that token appears in the script output, it generates another. It then writes, in order:

1. `::stop-commands::<token>`
2. The encoded stderr lines, to the job log and to `$GITHUB_STEP_SUMMARY` (four-backtick fence).
3. `::<token>::`

File contents are not printed. The guard steps do not print paths. Their `::error::` text is the fixed sentence `changes job did not succeed with plan_only true or false` or `workflow was cancelled`, with no `${{ }}` in the string. A path that contains `::error::`, `::warning::`, `::notice::`, `::debug::`, `::add-mask::`, `::set-output::`, or `::set-env::` stays inside the encoded line and inside the stopped region.

### `validate`, `integration`, `migration-lint`

Job `if`, unchanged names, `needs: changes`. Existing steps stay in their current order with their current bodies. They do not gain `always()`. The two new steps come first.

```yaml
    needs: changes
    if: ${{ always() && !(needs.changes.result == 'success' && needs.changes.outputs.plan_only == 'true') }}
    steps:
      - name: Fail the check when the workflow was cancelled
        if: ${{ cancelled() }}
        run: |
          echo "::error::workflow was cancelled"
          exit 1
      - name: Require a valid path classification
        if: ${{ !cancelled() && (needs.changes.result != 'success' || (needs.changes.outputs.plan_only != 'true' && needs.changes.outputs.plan_only != 'false')) }}
        run: |
          echo "::error::changes job did not succeed with plan_only true or false"
          exit 1
```

`integration`'s existing upload step is the only `always()` already in the file (`.github/workflows/ci-pr.yml` line 83). It becomes `if: always() && !cancelled()`. Nothing else in that step changes. A cancelled run must not continue the upload.

Outcomes, when the workflow run is not cancelled:

- `changes` succeeded with `plan_only=true`. The job `if` is false, so the job is skipped and the required check is green. The MySQL service on `integration` does not start.
- `changes` succeeded with `plan_only=false`. The job runs. Both new steps have a false `if`, so they are skipped. Every existing step runs.
- `changes` failed, was skipped, timed out, or succeeded with a missing or odd output. The job runs, the classification guard exits 1, and the check is red. On `integration` the service container starts before steps, then the guard fails the job. That cost is accepted. Skipping the job instead would report success.

### `terraform-check`

The job `if` is `always()`, so the matrix still expands to `(test)` and `(prod)` on the fast path and on a bad classification. Strategy, name, timeout, and `defaults` stay as they are. `always()` is true even when the run is cancelled, which is why the first step exists and why every later step also requires `!cancelled()`.

```yaml
    needs: changes
    if: ${{ always() }}
    steps:
      - name: Fail the check when the workflow was cancelled
        working-directory: .
        if: ${{ cancelled() }}
        run: |
          echo "::error::workflow was cancelled"
          exit 1
      - name: Require a valid path classification
        working-directory: .
        if: ${{ !cancelled() && (needs.changes.result != 'success' || (needs.changes.outputs.plan_only != 'true' && needs.changes.outputs.plan_only != 'false')) }}
        run: |
          echo "::error::changes job did not succeed with plan_only true or false"
          exit 1
      - name: Plan-only PR, Terraform not affected
        working-directory: .
        if: ${{ !cancelled() && needs.changes.outputs.plan_only == 'true' }}
        run: echo "Plan-only PR; skipping terraform fmt/validate."
      - uses: actions/checkout@v5
        if: ${{ !cancelled() && needs.changes.outputs.plan_only != 'true' }}
      - uses: hashicorp/setup-terraform@v4
        if: ${{ !cancelled() && needs.changes.outputs.plan_only != 'true' }}
        with:
          terraform_version: '1.10.0'
      - run: terraform fmt -check -recursive
        if: ${{ !cancelled() && needs.changes.outputs.plan_only != 'true' }}
      - run: terraform init -backend=false
        if: ${{ !cancelled() && needs.changes.outputs.plan_only != 'true' }}
      - run: terraform validate
        if: ${{ !cancelled() && needs.changes.outputs.plan_only != 'true' }}
```

The three existing `run` steps keep the job default working directory. The cancellation step, the guard, and the echo override it (D10). When the guard or the cancellation step exits 1, later steps do not run, so an odd output cannot fall through into `terraform validate`.

### Cancellation

`cancelled()` is true when the workflow run was cancelled. That includes a user cancel and a supersede from `cancel-in-progress`. It is not the same event as a `changes` job that failed or timed out while the run is still active. A timed-out or failed `changes` job, with the run still active, takes the classification guard and ends the required checks red.

`always()` is true even when the run is cancelled. A required job whose `if` is false is skipped, and GitHub reports a skipped required check as Success. That would be a green check on a cancelled run. Job-level `!cancelled()` is the wrong place for these five checks, because it skips them into that success. `!cancelled()` belongs on the steps that do the work.

On a cancelled run the required job is allowed to start only long enough to hit `Fail the check when the workflow was cancelled` and exit 1. The check ends failed, not skipped and not green. Checkout, install, tests, and terraform do not run. `integration` still starts its MySQL service when the job starts. That is the same accepted cost as the classifier-failure path. There is no way to fail that check without starting the job, and starting the job starts the service.

One case stays a skip. After `changes` has already succeeded with `plan_only=true`, the three non-matrix jobs are skipped by the fast-path `if`. A cancel at that moment does not start them. Their skip is the fast path's own green result, on a diff the honest classifier already accepted. A code diff, a failed `changes` job, or a cancel before that verdict does not take that skip. `terraform-check` uses `if: always()`, so a cancel still starts it, hits the cancellation step, and ends red rather than green.

The implementation records one superseded run: push a second commit while `ci-pr` is in progress, or cancel the run. The pull request description links it. On that run the five required checks are `failure` or `cancelled`, not `success` and not `skipped`. Their logs do not show `pnpm` or `terraform validate`. The replacement run, on the new head, is the one whose checks count. If a cancelled run instead leaves a required check `skipped` or `success`, that is a failed proof and the wiring is wrong.

Concurrency, the final triggers, and the timeouts on the four existing jobs stay as they are. The proof-only `branches:` entry in D16 is reverted before review.

## Classifier contract

`bash .github/scripts/classify-pr-paths.sh` with `LC_ALL=C` and `set -euo pipefail`.

Stdin is the raw diff, including the empty diff. Each record is:

```text
:<old-mode> <new-mode> <old-id> <new-id> <status>\0<path>\0
```

Modes are six octal digits. Ids are 4 to 64 hex digits. Status is `A`, `M`, `D`, or `T`. The script then applies D5–D9. Stdout is `true` only when every record is allowlisted and there is at least one record. Otherwise stdout is `false` and the exit code is 0. A record that is not that shape, or a status of `R` or `C`, exits 1 with no stdout word. Stderr uses the encoded one-line form in Path logging. The script never writes a path to stdout.

The comment above the regexes is the shrink-if-read invariant (invariant 4), in the script, not only in this plan.

The workflow calls the script with `bash` so the executable bit is irrelevant.

## Fixtures

`classify-pr-paths.test.sh` feeds `git diff --raw -z` bytes and checks the verdict and the exit code. It covers the brief's §7 list and spec AC13, plus the cases the decisions above add.

| Case | Verdict |
| --- | --- |
| `.cursor/plans/only.md` added | true |
| `docs/research/only.md` added | true |
| both of those in one diff | true |
| empty stdin | false |
| `README.md` | false |
| `docs/sftp-relay-operations.md` | false |
| `docs/research/x.json` | false |
| `.cursor/plans/only.md` plus `apps/api/src/x.ts` | false |
| deleted `apps/api/src/x.ts` | false |
| `--no-renames` pair: delete `apps/x.ts`, add `.cursor/plans/x.md` | false |
| mode `120000` under `.cursor/plans/link.md` | false |
| `.cursor/plans/my plan.md` | true |
| `.github/workflows/ci-pr.yml` | false |
| mode `160000` on any path | false |
| status `T`, modes `100644` to `120000`, allowlisted path | false |
| delete of only `.cursor/plans/old.md` (modes `100644` / `000000`) | true |
| `.cursor/plans/sub/n.md` and `docs/research/sub/n.md` | true |
| `.cursor/plans/../docs/research/x.md` | false |
| `.cursor/plans/qvr..93.md` | true |
| mode `100755` on `.cursor/plans/exec.md` | true |
| path `.cursor/plans/has<LF>newline.md` (a real line feed) | false, and the log contract below |
| path `::error::injected` | false, and the log contract below |
| `/docs/research/x.md` | false |
| `.cursor/plans.md` and `docs/research/x.MD` | false |
| truncated record, and a record whose status is `R100` | exit 1 |
| `GITHUB_HEAD_REF=plans/shortcut` and a fake title variable around a code diff | false |
| the same variables around a plan-only diff | true |

Log contract for the two injection fixtures. The test reads the script's stderr bytes.

- **Newline.** The path bytes are `.cursor/plans/has`, then one LF, then `newline.md`. Exit code 0. Stdout is `false`. Stderr is one physical line. Its path field is `.cursor/plans/has%0Anewline.md`. The LF is not present between `has` and `newline`. The line does not match `^::`. A failure to encode the LF, or a second stderr line, fails the test.
- **`::`-prefixed path.** The path bytes are `::error::injected`. Exit code 0. Stdout is `false`. Stderr is one physical line, starts with `deny`, and contains `::error::injected` after that prefix. The line does not match `^::`. No stderr line matches `^::`. The test fails if the path is echoed as its own line.

The same script fails if the workflow's classify step does not emit `::stop-commands::` before it writes path lines and does not resume with the matching token afterward.

Three temporary git repositories, created with `mktemp` and deleted in the test, round-trip real `git diff --raw --no-renames -z` output: a plans-only commit is `true`; a commit that adds `README.md` is `false`; a symlink under `.cursor/plans/` is `false`; `git mv` of `apps/x.ts` into `.cursor/plans/x.md`, classified with `--no-renames`, is `false`. The temp repository uses a synthetic git identity. It is not `_sandbox` or `_localdata`, and it is not committed.

Red first (D19). The implementation pull request's history contains a commit where `classify-pr-paths.test.sh` is on the branch and `classify-pr-paths.sh` is not. The Actions run for that commit is the run where these fixtures fail. The following commit adds the classifier and the fixtures pass. Both run URLs are linked from the implementation pull request description, under "Red first", before that pull request is ready for review.

The same script fails if, in `ci-pr.yml`:

- any of the five check `name:` strings is missing
- `paths-ignore` or a workflow `paths:` key is present
- `github.event.pull_request.title`, `github.head_ref`, or `github.event.pull_request.labels` is present
- the permissions block is not `contents: read`
- `classify-pr-paths.test.sh` is missing, or it appears after `id: classify`
- `::stop-commands::` is missing from the classify step
- the cancellation step is missing, or it is not the first step of each required job
- a step this change adds under `terraform-check` (echo, checkout, setup-terraform, fmt, init, validate) is missing `!cancelled()`
- an existing step on `validate`, `integration`, or `migration-lint` gains `always()` (those steps stay without an `if`; the cancellation step in front of them exits 1, and a step with no status function does not run once the run is cancelled)
- the upload-artifact `if` is `always()` without `!cancelled()`

It also fails if `classify-pr-paths.sh` mentions `GITHUB_EVENT_PATH`, `GITHUB_REF`, `GITHUB_HEAD_REF`, or `pull_request.title`.

## How each acceptance criterion is proven

Spec numbering. The brief's AC numbers are in the last column where they differ.

| Spec | Proof |
| --- | --- |
| AC1 | Throwaway draft during implementation, before the implementation pull request is ready for review (D16, D17). Not after merge. `classify changed paths` logs `plan_only=true` and lists the scratch path in encoded form. All five required checks are green. The pass bar is wall time from the run's `created_at` to the last of those five `completed_at` values, including queue and `changes`, at or under 2 minutes. |
| AC2 | On that same run, `validate`, `integration`, and `migration-lint` are Skipped, and the integration job has no MySQL service start. Each terraform leg is Success and its log shows the guard skipped and the echo step run, with checkout and `terraform validate` skipped. |
| AC3 | Fixtures: `README.md` and `docs/sftp-relay-operations.md` are `false`. On the implementation pull request, the honest classifier in that commit is expected to log `plan_only=false` and run the five checks, because that commit does not weaken the script. That run is not a control on a later `.github/**` edit. Attack surface says what such an edit can do. |
| AC4 | Fixture: plan file plus `apps/api/src/x.ts` is `false`. The implementation pull request is the live mixed case (workflow files plus, on this history, no plan file in that diff). |
| AC5 | Fixtures: delete of `apps/api/src/x.ts` is `false`. The `--no-renames` rename pair into `.cursor/plans/x.md` is `false`. The temp-repo `git mv` round-trip repeats the rename with real git output. |
| AC6 | Fixtures: `docs/research/x.json` is `false`. Mode `120000` is `false`. Mode `160000` and the type-change to a symlink are `false`. |
| AC7 | The fixture returns `false` for `.github/workflows/ci-pr.yml`. That is the honest classifier. A pull request that edits `.github/**` runs its own copy of this workflow, so it can force the fast path. The workflow does not enforce a full run. The review boundary is `CODEOWNERS` on `/.github/`. |
| AC8 | Fixture with `GITHUB_HEAD_REF` and a fake title, both verdicts unchanged. The script and the workflow are grepped for title, label, and ref inputs. A title edit does not retrigger this workflow. |
| AC9 | Fixture: adding `apps/api/src/x.ts` beside a plan file flips the verdict to `false`. No second push is added to the throwaway draft. |
| AC10 | D13. Temporary `exit 1` in the classify step, pushed, required checks red, then reverted on the same branch. The pull request description links that run and says the proof was the temporary commit, not only the fixture. The fixture's truncated-record case still exits 1, so a parser regression fails `changes` on ordinary pull requests too. |
| AC11 | The self-test greps the five `name:` strings. The implementation diff does not touch ruleset files. The throwaway run shows `(test)` and `(prod)` Success, and the three non-matrix checks Skipped, with none stuck at Expected. |
| AC12 | `git diff --stat` on the implementation pull request lists only the three files in the touched-files section. `deploy-test.yml` and `release-prod.yml` have an empty diff. That is also the brief's AC10. |
| AC13 | The fixture table above is `classify-pr-paths.test.sh`, and the `changes` job runs it before classify. The order grep fails if that order is reversed. Red first (D19): the implementation pull request description links the run where these fixtures fail before `classify-pr-paths.sh` exists, and the run where they pass. |
| AC14 | Before the implementation pull request is ready for review, its description records the throwaway's wall time (push through five green checks, including queue and `changes`), the separate job times, and the billed-minute estimate, next to the baseline of about 11 minutes wall and about 14 billed. The pass bar is that wall time, at or under 2 minutes. |

Brief AC1 is spec AC1 plus AC2. Brief AC2 is spec AC3. Brief AC3 is spec AC4. Brief AC4 is spec AC5. Brief AC5 is spec AC10. Brief AC6 is spec AC6. Brief AC7 is spec AC7. Brief AC8 is spec AC8. Brief AC9 is spec AC11. Brief AC10 is spec AC12.

## Attack surface

The merge commit's copy of `ci-pr.yml` and of the script is what `pull_request` runs. A pull request that edits `.github/**` can change that copy so `plan_only` is `true` for its own diff, including a diff that is not markdown under the two trees. The five checks then skip or echo, the same as a real plan-only pull request. The workflow cannot stop that. Calling the edit "not plan-only" describes the honest classifier only. It is not an enforcement.

The protection that exists is Mark's code-owner review of `/.github/` under `CODEOWNERS`, and the self-test. The self-test fails the `changes` job when the honest fixtures fail, and the guard then turns the required checks red. A pull request can change the fixtures in the same commit as the classifier. That is visible in the `.github/` diff, and it is the same review a pull request needs today to delete a test. Keeping the script under `.github/scripts/` makes that the directory Mark owns.

### Option for reviewers, not decided

A cheap guard that keeps the five check names and edits no ruleset: in the classify step, before trusting a `true` verdict, compare the blobs at `HEAD` and `HEAD^1` for `.github/workflows/ci-pr.yml`, `.github/scripts/classify-pr-paths.sh`, and `.github/scripts/classify-pr-paths.test.sh` (`git rev-parse HEAD:.github/...` and `HEAD^1:.github/...`). If any blob differs, or either side is missing, write `plan_only=false` and do not use the classifier's `true`.

While that step remains, an edit to those files cannot take the fast path, so the five checks run. Deleting the step, or making the comparison always succeed, is still possible, because the pull request's workflow is the one that runs. The deletion is a hunk under `/.github/` for code-owner review. This plan does not adopt the guard. Blackhat and Bob can add it.

What the classifier refuses, and why:

- **Symlink (`120000`) and submodule (`160000`), either side.** A path that matches the regex is still `false` when the mode is a link or a gitlink. Deleting a symlink under `.cursor/plans/` is `false` because the old mode is `120000`. Replacing a regular file with a symlink is status `T` and is `false`.
- **Rename and copy.** `--no-renames` turns a rename into a delete of the old path and an add of the new path, so `apps/x.ts` renamed into `.cursor/plans/x.md` cannot hide behind the new path. If an `R` or `C` record appears anyway, the script exits 1 and the required checks go red rather than classifying one of the two paths.
- **`..` and absolute paths.** Git does not store `..` components. The script still rejects a component that is `..` or `.`, an empty component, and a leading `/`. The fixture `.cursor/plans/../docs/research/x.md` is the case the regex alone would allow.
- **Spaces, newlines, and workflow commands.** Records are split on NUL, so `.cursor/plans/my plan.md` is one path and is `true`. A newline inside a path cannot start a second record. That path is `false`. The newline is encoded as `%0A` before any echo, and path lines are bracketed with `stop-commands`, so a path cannot inject `::error::`, `::add-mask::`, or `::set-env::`. The `::error::injected` fixture is the prefixed-path case.
- **Abbreviated ids and odd records.** A parser that expected 40-character ids would exit 1 on every real diff and turn every pull request red. The id field is 4 to 64 hex digits. Anything else, including a truncated record, exits 1.
- **Odd output.** The classify step accepts stdout of `true` or `false` only. `TRUE`, `1`, an empty string, or a second line is a failed step and an unset or rejected output. The guard treats anything other than those two words as a failure even if the job result is success.
- **Expression injection.** Path text is not interpolated into a `run:` script through `${{ }}`. The guard and the cancellation step use a fixed `::error::` sentence. They do not interpolate a path, `plan_only`, or the job result.
- **Credential persistence.** Checkout sets `persist-credentials: false`. The token's workflow scope is `contents: read`.
- **Title, label, and branch shortcuts.** Those values are not read. The QVR-81 title/branch skip for `QVR-86` is a different mechanism and is not reused here.

Secret scanning is an invariant for whoever adds it (ruling 6, invariant 4). This classifier does not read file contents, so a secret pasted into a plan file is not something this card detects. The follow-up scanner has to run on the plan-only path.

## Risks

- **The skipped pull request is never built, linted, or typechecked.** That is safe on this master because nothing in apps, packages, scripts, tests, or workflows reads the two trees. The script comment is the tripwire for the next reader. QVR-80's future criteria checker is the known candidate.
- **`fetch-depth: 2` might not materialize `HEAD^1` on GitHub's merge ref.** If it does not, the classify step exits 1 and the pull request goes red. The prescribed fix, inside the implementation pull request, is to raise `fetch-depth` on that same `actions/checkout@v5` step until `git diff HEAD^1` works. No new action, and no switch to the pulls API. The implementation pull request is the first real merge commit that has to pass the parent check.
- **`permissions: contents: read` might reject a cache save or an artifact upload.** `actions/setup-node` documents `contents: read` as the recommended permission, and current `@actions/cache` treats a denied save as non-fatal. The implementation pull request's `integration` job still uploads `assistant-coverage`. If that run fails on permissions, stop. The smallest added scope is whatever the failure names, called out for Blackhat in that pull request. This plan does not add it in advance.
- **A pull request that edits `.github/` can fast-path itself.** The honest classifier returns `false` for those paths. The pull request's own classifier does not have to. Code-owner review is the control. The optional blob comparison in Attack surface is not part of this plan.
- **A cancelled run must not go green, and must not keep working.** Job-level `!cancelled()` would skip a required job, and a skip is Success. The cancellation step exits 1 instead, and heavy steps require `!cancelled()`. A superseded run still spends a runner slot long enough to fail that step. `integration` still boots MySQL if that job starts. The linked superseded run is the proof that the five checks were not green and did not install or validate.
- **Fail-closed on `integration` starts MySQL** before the guard fails. A broken classifier, and a cancel that starts the job, each cost a service boot and then a red check. Skipping the job would be a green check.
- **The 2 minute bar includes the queue.** AC14's pass bar is wall time from the run's `created_at` through the five green checks, including queue and `changes`. A slow queue fails that bar. Job time is reported next to it and is not a substitute.
- **Merging a plan-only pull request still runs `deploy-test.yml` in full**, including the re-gate and the test deploy. Ruling 4 leaves that in place. `release-prod.yml` still refuses a tag whose commit has no test image, which is why this card does not teach `deploy-test` to ignore docs.
- **This plan-only pull request runs the full `ci-pr` suite.** The fast path does not exist yet. A green full run here proves the plan file did not break existing CI. It is not evidence for AC1.

## Out of scope

- Any edit to `deploy-test.yml`, `release-prod.yml`, OIDC subjects, GitHub environments, or rulesets.
- Renaming a required check, adding `changes` to `master-baseline`, or a workflow-level path filter.
- Logic that reads the title, the branch name, labels, the body, or commit messages.
- SHA-pinning the actions this workflow already uses.
- Timeout changes, folding `migration-lint` into the terraform legs, skipping the `deploy-test` re-gate, and dependency or SAST scanners. Those are the spec's §9 follow-ups. Secret scanning's future obligation is recorded here so that card does not skip plan-only pull requests. It is not implemented here.
- Opening the throwaway draft during this plan stage.

## Implementation order

The later pull request, after this plan is merged. All of this is done before that pull request is ready for review. None of it waits on the merge of the implementation.

1. Commit the fixture script and the `changes` step that runs it. Do not add `classify-pr-paths.sh` yet. Push. The fixtures fail. Link that Actions run in the pull request description under "Red first" (D19).
2. Add the classifier and the rest of the wiring, including cancellation, path encoding, and `stop-commands`. The same fixtures pass. Link that run next to the red one.
3. With the honest classifier, that pull request's run logs `plan_only=false` and executes the five checks, because the diff includes `.github/**` and this commit did not weaken the script. That is an observation about this commit, not a control on every `.github/**` edit.
4. Push the temporary classify `exit 1`, record the red required checks, and revert it on the same branch (D13).
5. Record one superseded or cancelled run whose five checks are not green and whose logs do not show `pnpm` or `terraform validate`.
6. Open the scratch draft as D16 describes, with the proof-only trigger commit. Record AC1, AC2, AC11, and AC14 in the implementation pull request description. Close the draft unmerged. Revert the trigger commit. The reviewed diff's trigger is still `pull_request` to `master` only.
