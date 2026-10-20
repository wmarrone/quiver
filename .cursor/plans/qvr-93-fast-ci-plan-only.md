# QVR-93 Fast required CI on plan-only PRs (plan only)

Plan only. This pull request adds this file and nothing else. The workflow, the classifier, and the fixture script land later, on a separate `(implementation)` pull request, after this plan is merged.

Checked against `master` `7604305bf7189f48affc6006575c8b78466c0906`. Blackhat's brief on the card is the locked design. The supporting spec's measured usage and AC1–AC14 stay in force where they do not conflict with that brief or with the rulings below. Line cites were re-read on this master.

Card: https://linear.app/arrow-audiology/issue/QVR-93/fast-required-ci-on-plan-only-prs

## Open questions

None. Mark's rulings on 2026-10-19 close the spec's Q1–Q6. The rows in the decision ledger that are not those rulings are implementation choices inside the locked brief. A reviewer can send one back. None of them blocks this plan.

## Decision ledger

| Lock | What the plan does |
| --- | --- |
| Ruling 1 | Two pull requests. This one is `(plan only)`. Merging it is the Build Plan Approved signal. Code is a later `(implementation)` pull request. The house rule is unchanged. |
| Ruling 2 | `plan_only` is computed from the merge diff only: `git diff --raw --no-renames -z HEAD^1 HEAD`. A diff is plan-only when it is non-empty and every path is markdown under `.cursor/plans/` or `docs/research/`. Title, branch, labels, body, and commit messages are not inputs. |
| Ruling 3 | The five required check names stay byte-identical. Rulesets stay untouched. `ci-pr.yml` gains no workflow-level `paths` or `paths-ignore`. `terraform-check` is gated on steps, because a job-level `if` would publish one unexpanded check name and leave `(test)` and `(prod)` at Expected. If `changes` fails, is cancelled, is skipped, times out, or emits a missing or odd `plan_only`, the guard fails and the required checks go red. |
| Ruling 4 | `deploy-test.yml`, `release-prod.yml`, OIDC, environments, and rulesets are out of scope. A merged plan-only pull request still runs a full test deploy. |
| Ruling 5 | Live proof is one throwaway draft pull request that changes only a scratch file under `.cursor/plans/`, then is closed unmerged. That pull request is opened during implementation, after the workflow is on `master`, not in this pull request. |
| Ruling 6 | Secret scanning, when it is added, runs on plan-only pull requests. It does not consult `plan_only`. Timeout tightening and folding the short jobs are a follow-up card. |
| Brief §4.1 | New job id `changes`, name `classify changed paths`. It is not added to a ruleset. Checkout is the existing `actions/checkout@v5` pin, with `fetch-depth: 2` and `persist-credentials: false`. No new action. Existing action pins stay on their major tags. |
| Brief §4.2 | Workflow-level `permissions: contents: read`, and no other scope. The implementation pull request's full run is the proof that checkout, the pnpm cache, and `actions/upload-artifact@v4` still succeed under that token. |
| Brief §4.3 | Non-matrix jobs (`validate`, `integration`, `migration-lint`) use the job `if` and the guard step from the brief. `terraform-check` uses `if: always()` plus step `if`s. |
| D1 | `changes` is the first job in the file. `timeout-minutes: 5`. `runs-on: ubuntu-latest`. Output `plan_only` is declared on the job and set only by the classify step, only after a verdict of exactly `true` or `false`. |
| D2 | The parent check and the diff invocation live in the classify step of `ci-pr.yml`. The pure classifier is `.github/scripts/classify-pr-paths.sh`. The fixture runner is `.github/scripts/classify-pr-paths.test.sh`. No fourth file. |
| D3 | The classifier reads NUL-delimited `git diff --raw -z` records on stdin. Stdout is one word, `true` or `false`. Exit 0 means a parsed diff. Exit 1 means a malformed record or a rename/copy record, and the step writes no `plan_only`. Stderr is one verdict line per path, for the log and the step summary. Paths are never written to `GITHUB_OUTPUT`. |
| D4 | A well-formed empty diff is `false`, not a crash. A missing second parent, a failed `git diff`, a self-test failure, or a malformed record fails the `changes` job before any output is written. |
| D5 | Allowlist regexes, under `LC_ALL=C`: `^\.cursor/plans/.+\.md$` and `^docs/research/.+\.md$`. Nested markdown matches. `.cursor/plans.md` and `docs/research.md` do not. The match is case-sensitive, so `x.MD` is `false`. |
| D6 | Path components are split on `/`. An empty component, `.`, or `..` makes that path not allowlisted (`plan_only=false` for a well-formed record). A leading `/` does the same. The substring `..` inside a single file name stays allowlisted. `.cursor/plans/qvr..93.md` is `true`. `.cursor/plans/../docs/research/x.md` is `false` even though the regex matches it. This follows the brief's `/../` check. The spec's broader "contains `..`" wording is not used, because it would reject an ordinary name. |
| D7 | Modes `120000` and `160000` on either side of a record make that path not allowlisted. `100755` on an allowlisted markdown path stays allowlisted. Git does not execute that file, and nothing in the repo reads the tree. |
| D8 | Status letters `A`, `M`, `D`, and `T` are one path. `R` or `C` (rename or copy, with or without a score) exits 1. The workflow passes `--no-renames`, so an `R` record means the invocation drifted. Object ids are `[0-9a-f]{4,64}` because `git diff --raw` prints abbreviated ids (`0000000`, not 40 zeros). Any other shape exits 1. |
| D9 | A newline inside a path is a well-formed git record and is `false`. The fixture uses a real newline, not an escaped one. |
| D10 | Both terraform gate `run` steps set `working-directory: .`. `defaults.run.working-directory` is `infra/envs/${{ matrix.env }}`, and that directory is absent before checkout. A `run` step inherits it; a `uses` step does not. Leaving the echo step on the default would turn a plan-only success into a red terraform check. |
| D11 | The same `::error::` line from the brief is the body of every guard, including both terraform legs. `continue-on-error` is not set on the guard, the self-test, or the classify step. |
| D12 | The self-test runs in `changes` before classify, on every pull request. It feeds bytes. It also builds a temporary git repository and classifies real `git diff --raw --no-renames -z` output. It greps the workflow for the frozen check names, the absence of `paths` / `paths-ignore`, and `permissions: contents: read`. |
| D13 | Broken-classifier proof for AC5 / spec AC10 is a temporary commit on the implementation branch that makes the classify step `exit 1` before it writes `GITHUB_OUTPUT`. The self-test still passes in that commit, so the red checks are the wiring, not a fixture typo. Record the run, then revert that commit on the same branch before review. The tip of the implementation branch is the real change. One forced failure covers cancelled, skipped, and timed-out as well: the guard predicate is `result != 'success'`. |
| D14 | Spec AC9 (push a plan file, then push an `apps/` file on the same pull request) is proven by the fixture that a mixed diff is `false`. The throwaway draft stays a single scratch plan file, as ruling 5 describes. Title and branch independence is proven by the classifier's stdin contract and by a fixture that sets `GITHUB_HEAD_REF` and a fake title variable around both a plan diff and a code diff. `pull_request` on this workflow uses the default types (`opened`, `synchronize`, `reopened`), so an edit of the title starts no new run. |
| D15 | The allowlist comment in the script says the list shrinks in the same change that starts reading either tree, and that secret scanning does not consult `plan_only`. A later job that reads `.cursor/plans/` or `docs/research/` (the QVR-80 criteria checker, once it exists) is in that set: it runs on plan-only pull requests, or the allowlist shrinks in that same change. |
| D16 | The throwaway draft targets `master` and is opened only after the implementation commit is on `master`. Until then, a master-targeted pull request that contains only a plan file runs today's workflow, and a pull request that also contains the workflow change is not plan-only. `ci-pr.yml` triggers on `pull_request` to `master` only, so a draft aimed at the implementation branch would not run this workflow. Scratch path: `.cursor/plans/qvr-93-scratch-proof.md`, one sentence, no patient data and no secrets. Close it unmerged and delete the branch. |
| D17 | AC14 records two clocks on that draft. Job time is the sum of the five required jobs' `completed_at - started_at`. Queue time is reported beside it. The pass bar is job time at or under 2 minutes. A slow runner queue is reported and is not by itself a failed criterion. The brief treats queue as outside the classifier. The implementation pull request description cites today's baseline next to those numbers: about 11 minutes of wall time and about 14 billed minutes. |
| D18 | Product done-bar items for types, routes, the API client, UI, operator docs, and PHI audit do not apply. This change has no application surface and no PHI. The test that fails without the change is the fixture script inside `changes`, plus the denial cases in that script (code path, symlink, malformed record). `pnpm updocs` is not run. |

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
- A second test already read `docs/sftp-relay-operations.md` at the brief's base, and the brief did not name it: `apps/api/src/__tests__/iam/fileRelayTaskPolicies.test.ts` line 171. The conclusion is unchanged. All of `docs/` stays off the allowlist.
- No file matching `*.ts`, `*.tsx`, `*.js`, `*.mjs`, `*.sh`, `*.yml`, `*.yaml`, `*.py`, or `*.json` contains `.cursor/plans` or `docs/research`. `packages/ci-gate` is not in the tree. Markdown under `todo.md`, `infra/**/README.md`, `docs/research/`, and `.cursor/plans/` cites those paths. Citations are not readers.
- The QVR-80 plan is now on master. It describes a future checker that would read a plan from the base ref. That checker is not implemented. D15 says how it has to meet this allowlist when it is.

A local sample of `git diff --raw -z` (not a repo change) showed abbreviated object ids, symlink mode `120000` on add, type-change status `T` from `100644` to `120000`, and `--no-renames` splitting a rename into an add plus a delete. D3 and D8 follow that output.

## Invariants

1. **Fail closed.** `plan_only=true` is written only after the self-test passed, `HEAD` has exactly two parents, `git diff` succeeded, and the classifier exited 0 with the word `true`. Every other outcome leaves the output unset or rejects it, and at least one required check goes red. In this wiring all five go red, because each one carries the guard. A skipped required check is a success on GitHub, which is why a failed `changes` job must not be allowed to skip its dependents.
2. **Title independence.** The classifier's only input is the raw diff on stdin. It does not read `GITHUB_EVENT_PATH`, `GITHUB_REF`, `GITHUB_HEAD_REF`, the pull request title, labels, or the commit message. The workflow does not pass those into the script. Renaming the branch or the title does not change the verdict.
3. **Check names.** These five strings stay byte-identical, including commas, ampersands, and the matrix expression: `lint, typecheck, build, unit tests`; `API integration tests`; `migration contract lint`; `terraform fmt & validate (${{ matrix.env }})`. The expanded checks `terraform fmt & validate (test)` and `terraform fmt & validate (prod)` are what the ruleset requires. `classify changed paths` is not a required check.
4. **Allowlist shrinks if something reads the trees.** The comment directly above the two regexes in `classify-pr-paths.sh` states that `.cursor/plans/` and `docs/research/` are allowlisted only while nothing in apps, packages, scripts, tests, or workflows reads them, and that a change which starts reading either tree shrinks this allowlist in that same change. Secret scanning is named in that comment as a check that runs on these pull requests and does not read `plan_only`.
5. **Rulesets and deploy workflows stay as they are.** No edit under rulesets, `deploy-test.yml`, or `release-prod.yml`. Docs-only merges still deploy to test.
6. **The pull request runs its own workflow.** Hardening the classifier is review of `.github/`, which `CODEOWNERS` assigns to Mark. That is the same review a pull request needs today to delete a test.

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
          # true and false. Append path verdicts to the log and
          # $GITHUB_STEP_SUMMARY. Do not write paths to GITHUB_OUTPUT.
```

`git rev-list --parents -n 1 HEAD` must yield three fields (the commit and two parents). Otherwise the step exits 1 and does not write `plan_only`. The diff base is `HEAD^1`, the first parent, which on GitHub's pull request merge commit is the base branch tip.

The classify step prints every path and its verdict (`allow` or the deny reason) to the job log and to `$GITHUB_STEP_SUMMARY`. File contents are not printed. Paths are shell-quoted in the summary so a path cannot close a markdown fence.

### `validate`, `integration`, `migration-lint`

Job `if`, unchanged names, `needs: changes`. The guard is the first step. Existing steps stay in their current order with their current bodies.

```yaml
    needs: changes
    if: ${{ always() && !(needs.changes.result == 'success' && needs.changes.outputs.plan_only == 'true') }}
    steps:
      - name: Require a valid path classification
        if: ${{ needs.changes.result != 'success' || (needs.changes.outputs.plan_only != 'true' && needs.changes.outputs.plan_only != 'false') }}
        run: |
          echo "::error::changes job result '${{ needs.changes.result }}', plan_only '${{ needs.changes.outputs.plan_only }}'"
          exit 1
```

Outcomes:

- `changes` succeeded with `plan_only=true`. The job is skipped and the required check is green. The MySQL service on `integration` does not start.
- `changes` succeeded with `plan_only=false`. The job runs. The guard's `if` is false, so the guard is skipped. Every existing step runs.
- `changes` failed, was cancelled, was skipped, timed out, or succeeded with a missing or odd output. The job runs, the guard exits 1, and the check is red. On `integration` the service container starts before steps, then the guard fails the job. That cost is accepted. Skipping the job instead would report success.

### `terraform-check`

The job `if` is `always()`, so the matrix still expands to `(test)` and `(prod)`. Strategy, name, timeout, and `defaults` stay as they are.

```yaml
    needs: changes
    if: ${{ always() }}
    steps:
      - name: Require a valid path classification
        working-directory: .
        if: ${{ needs.changes.result != 'success' || (needs.changes.outputs.plan_only != 'true' && needs.changes.outputs.plan_only != 'false') }}
        run: |
          echo "::error::changes job result '${{ needs.changes.result }}', plan_only '${{ needs.changes.outputs.plan_only }}'"
          exit 1
      - name: Plan-only PR, Terraform not affected
        working-directory: .
        if: ${{ needs.changes.outputs.plan_only == 'true' }}
        run: echo "Plan-only PR; skipping terraform fmt/validate."
      - uses: actions/checkout@v5
        if: ${{ needs.changes.outputs.plan_only != 'true' }}
      - uses: hashicorp/setup-terraform@v4
        if: ${{ needs.changes.outputs.plan_only != 'true' }}
        with:
          terraform_version: '1.10.0'
      - run: terraform fmt -check -recursive
        if: ${{ needs.changes.outputs.plan_only != 'true' }}
      - run: terraform init -backend=false
        if: ${{ needs.changes.outputs.plan_only != 'true' }}
      - run: terraform validate
        if: ${{ needs.changes.outputs.plan_only != 'true' }}
```

The three existing `run` steps keep the job default working directory. The two gate steps override it (D10). When the guard exits 1, later steps do not run, so an odd output cannot fall through into `terraform validate`.

Concurrency, triggers, and the timeouts on the four existing jobs stay as they are.

## Classifier contract

`bash .github/scripts/classify-pr-paths.sh` with `LC_ALL=C` and `set -euo pipefail`.

Stdin is the raw diff, including the empty diff. Each record is:

```text
:<old-mode> <new-mode> <old-id> <new-id> <status>\0<path>\0
```

Modes are six octal digits. Ids are 4 to 64 hex digits. Status is `A`, `M`, `D`, or `T`. The script then applies D5–D9. Stdout is `true` only when every record is allowlisted and there is at least one record. Otherwise stdout is `false` and the exit code is 0. A record that is not that shape, or a status of `R` or `C`, exits 1 with no stdout word.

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
| path `.cursor/plans/has<newline>newline.md` | false |
| `/docs/research/x.md` | false |
| `.cursor/plans.md` and `docs/research/x.MD` | false |
| truncated record, and a record whose status is `R100` | exit 1 |
| `GITHUB_HEAD_REF=plans/shortcut` and a fake title variable around a code diff | false |
| the same variables around a plan-only diff | true |

Three temporary git repositories, created with `mktemp` and deleted in the test, round-trip real `git diff --raw --no-renames -z` output: a plans-only commit is `true`; a commit that adds `README.md` is `false`; a symlink under `.cursor/plans/` is `false`; `git mv` of `apps/x.ts` into `.cursor/plans/x.md`, classified with `--no-renames`, is `false`. The temp repository uses a synthetic git identity. It is not `_sandbox` or `_localdata`, and it is not committed.

The same script fails if, in `ci-pr.yml`:

- any of the five check `name:` strings is missing
- `paths-ignore` or a workflow `paths:` key is present
- `github.event.pull_request.title`, `github.head_ref`, or `github.event.pull_request.labels` is present
- the permissions block is not `contents: read`
- `classify-pr-paths.test.sh` is missing, or it appears after `id: classify`

It also fails if `classify-pr-paths.sh` mentions `GITHUB_EVENT_PATH`, `GITHUB_REF`, `GITHUB_HEAD_REF`, or `pull_request.title`.

## How each acceptance criterion is proven

Spec numbering. The brief's AC numbers are in the last column where they differ.

| Spec | Proof |
| --- | --- |
| AC1 | Throwaway draft after the implementation is on `master` (D16, D17). `classify changed paths` logs `plan_only=true` and lists the scratch path. All five required checks are green. Job time is recorded against the 2 minute bar. |
| AC2 | On that same run, `validate`, `integration`, and `migration-lint` are Skipped, and the integration job has no MySQL service start. Each terraform leg is Success and its log shows the guard skipped and the echo step run, with checkout and `terraform validate` skipped. |
| AC3 | The implementation pull request itself changes `.github/**`, so it is the non-allowlisted case. Its log shows `plan_only=false` and all five checks executing their existing steps. A fixture covers `README.md` and `docs/sftp-relay-operations.md` so those two paths do not wait on a second live pull request. |
| AC4 | Fixture: plan file plus `apps/api/src/x.ts` is `false`. The implementation pull request is the live mixed case (workflow files plus, on this history, no plan file in that diff). |
| AC5 | Fixtures: delete of `apps/api/src/x.ts` is `false`. The `--no-renames` rename pair into `.cursor/plans/x.md` is `false`. The temp-repo `git mv` round-trip repeats the rename with real git output. |
| AC6 | Fixtures: `docs/research/x.json` is `false`. Mode `120000` is `false`. Mode `160000` and the type-change to a symlink are `false`. |
| AC7 | The implementation pull request changes `.github/**`. Its classify log shows `plan_only=false` and the five checks run in full. The fixture covers `ci-pr.yml` directly. |
| AC8 | Fixture with `GITHUB_HEAD_REF` and a fake title, both verdicts unchanged. The script and the workflow are grepped for title, label, and ref inputs. A title edit does not retrigger this workflow. |
| AC9 | Fixture: adding `apps/api/src/x.ts` beside a plan file flips the verdict to `false`. No second push is added to the throwaway draft. |
| AC10 | D13. Temporary `exit 1` in the classify step, pushed, required checks red, then reverted on the same branch. The pull request description links that run and says the proof was the temporary commit, not only the fixture. The fixture's truncated-record case still exits 1, so a parser regression fails `changes` on ordinary pull requests too. |
| AC11 | The self-test greps the five `name:` strings. The implementation diff does not touch ruleset files. The throwaway run shows `(test)` and `(prod)` Success, and the three non-matrix checks Skipped, with none stuck at Expected. |
| AC12 | `git diff --stat` on the implementation pull request lists only the three files in the touched-files section. `deploy-test.yml` and `release-prod.yml` have an empty diff. That is also the brief's AC10. |
| AC13 | The fixture table above is `classify-pr-paths.test.sh`, and the `changes` job runs it before classify. The order grep fails if that order is reversed. |
| AC14 | The implementation pull request description records the throwaway's job time, queue time, and the billed-minute estimate (each job rounded up to the next minute, Linux 1×) next to the baseline of about 11 minutes wall and about 14 billed. |

Brief AC1 is spec AC1 plus AC2. Brief AC2 is spec AC3. Brief AC3 is spec AC4. Brief AC4 is spec AC5. Brief AC5 is spec AC10. Brief AC6 is spec AC6. Brief AC7 is spec AC7. Brief AC8 is spec AC8. Brief AC9 is spec AC11. Brief AC10 is spec AC12.

## Attack surface

The merge commit's copy of `ci-pr.yml` and of the script is what `pull_request` runs. A pull request can weaken the classifier the same way it can delete a test today. The weakening edits `.github/**`, which is not plan-only, so the five checks run, and `CODEOWNERS` assigns that path to Mark. Keeping the script under `.github/scripts/` makes the review boundary the directory boundary.

What the classifier refuses, and why:

- **Symlink (`120000`) and submodule (`160000`), either side.** A path that matches the regex is still `false` when the mode is a link or a gitlink. Deleting a symlink under `.cursor/plans/` is `false` because the old mode is `120000`. Replacing a regular file with a symlink is status `T` and is `false`.
- **Rename and copy.** `--no-renames` turns a rename into a delete of the old path and an add of the new path, so `apps/x.ts` renamed into `.cursor/plans/x.md` cannot hide behind the new path. If an `R` or `C` record appears anyway, the script exits 1 and the required checks go red rather than classifying one of the two paths.
- **`..` and absolute paths.** Git does not store `..` components. The script still rejects a component that is `..` or `.`, an empty component, and a leading `/`. The fixture `.cursor/plans/../docs/research/x.md` is the case the regex alone would allow.
- **Spaces and newlines.** Records are split on NUL, so `.cursor/plans/my plan.md` is one path and is `true`. A newline inside a path cannot start a second record. That path is `false`.
- **Abbreviated ids and odd records.** A parser that expected 40-character ids would exit 1 on every real diff and turn every pull request red. The id field is 4 to 64 hex digits. Anything else, including a truncated record, exits 1.
- **Odd output.** The classify step accepts stdout of `true` or `false` only. `TRUE`, `1`, an empty string, or a second line is a failed step and an unset or rejected output. The guard treats anything other than those two words as a failure even if the job result is success.
- **Expression injection.** Path text is not interpolated into a `run:` script through `${{ }}`. The guard interpolates `needs.changes.result` and `needs.changes.outputs.plan_only`, which are the job result enum and the two-word output.
- **Credential persistence.** Checkout sets `persist-credentials: false`. The token's workflow scope is `contents: read`.
- **Title, label, and branch shortcuts.** Those values are not read. The QVR-81 title/branch skip for `QVR-86` is a different mechanism and is not reused here.

Secret scanning is an invariant for whoever adds it (ruling 6, invariant 4). This classifier does not read file contents, so a secret pasted into a plan file is not something this card detects. The follow-up scanner has to run on the plan-only path.

## Risks

- **The skipped pull request is never built, linted, or typechecked.** That is safe on this master because nothing in apps, packages, scripts, tests, or workflows reads the two trees. The script comment is the tripwire for the next reader. QVR-80's future criteria checker is the known candidate.
- **`fetch-depth: 2` might not materialize `HEAD^1` on GitHub's merge ref.** If it does not, the classify step exits 1 and the pull request goes red. The prescribed fix, inside the implementation pull request, is to raise `fetch-depth` on that same `actions/checkout@v5` step until `git diff HEAD^1` works. No new action, and no switch to the pulls API. The implementation pull request is the first real merge commit that has to pass the parent check.
- **`permissions: contents: read` might reject a cache save or an artifact upload.** `actions/setup-node` documents `contents: read` as the recommended permission, and current `@actions/cache` treats a denied save as non-fatal. The implementation pull request's `integration` job still uploads `assistant-coverage`. If that run fails on permissions, stop. The smallest added scope is whatever the failure names, called out for Blackhat in that pull request. This plan does not add it in advance.
- **A cancelled `changes` job can turn the in-flight required checks red** because their `if` uses `always()` and the guard rejects a non-success result. That matches ruling 3. Concurrency stays `cancel-in-progress`, so the replacement run is the one that counts for the new head.
- **Fail-closed on `integration` starts MySQL** before the guard fails. A broken classifier costs a service boot and then a red check. Skipping the job would be a green check.
- **Runner queue can dominate a one-minute job.** AC14 reports queue and job time separately. The 2 minute bar is job time.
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

The later pull request, after this plan is merged:

1. Add the two scripts and the workflow wiring in one change, on a branch whose diff is only the three files.
2. The self-test passes locally before push.
3. That pull request's Actions run shows `plan_only=false` and five full checks.
4. Push the temporary classify `exit 1`, record the red required checks, and revert it on the same branch.
5. After Mark merges the implementation, open the scratch draft against `master`, record AC1, AC2, AC11, and AC14, and close it unmerged.
