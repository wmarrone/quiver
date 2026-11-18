---
name: QVR-196 CI draft gate
overview: Plan only. Draft pull requests skip the heavy ci-pr jobs. An always-on ci-pr gate fails while the pull request is a draft and fails when a needed job fails or is cancelled. Gitleaks and ingest-guard stay ungated.
todos:
  - id: questions
    content: LeBron, Bob, and Blackhat answer Q1–Q6 before implementation
    status: pending
  - id: workflow-ifs
    content: Add ready_for_review and the draft guard on the heavy job if expressions
    status: pending
  - id: gate-job
    content: Add the ci-pr gate job and ci-pr-gate.sh
    status: pending
  - id: tests
    content: Matrix test plus the existing workflow-shape literals the new if strings replace
    status: pending
  - id: human-ruleset
    content: Mark updates the master-baseline required checks after merge
    status: pending
isProject: false
---

# QVR-196: Skip ci-pr on draft pull requests

Plan only. Implementation is a later run, after Bob, Blackhat, and LeBron clear this file. This launch names no rollup branch. The implementation pull request builds this file and does not edit it.

Base: master `a00a852f9fdda76278394741f0d32e871e3bb564`. Card `updatedAt`: `2026-11-18T15:12:01.767Z`. There is no `docs/research/QVR-196.md` and no earlier plan for this card on this SHA. Nothing in the card conflicts with a brief or a merged plan. One wording difference inside the card is Q4 below.

Bob has not posted a requirements verdict. Blackhat's requirements verdict `b7bd015b` (OK WITH FOLD-INS, BH196R-1 through BH196R-6) is the security work. LeBron's call that gitleaks and ingest-guard stay ungated and required on drafts is decided.

No PHI, hostnames, account ids, or credential values in this file.

## Open questions

These are open. The build below is what implementation does if review accepts the defaults. A different answer changes only the row named in the question.

1. **Q1, Bob.** The `changes` job has no `if` today (`.github/workflows/ci-pr.yml:15-30`). This plan gives it `if: "${{ github.event.pull_request.draft != true }}"` so a draft push does not spend a runner on classification. Gitleaks, ingest-guard, and `ci-pr gate` still run. Send this back if `changes` should keep running on drafts.
2. **Q2, Blackhat.** The gate reads `DRAFT: ${{ github.event.pull_request.draft }}` from the environment. This plan treats `false` and an empty value as not a draft, and every other value as a draft. Empty is how this plan represents an event with no `pull_request`, which BH196R-5 says is not a draft. Confirm that encoding, and whether a pull request event can arrive with a draft value this rule would miss. This plan does not decide that the gate cannot be bypassed.
3. **Q3, Blackhat.** `classify-merge-diff.sh:5-13` exits 1 unless `GITHUB_EVENT_NAME` is `pull_request` and `GITHUB_REF` matches `refs/pull/*/merge`. This plan does not change that script and does not add a `merge_group` trigger. Confirm BH196R-5 leaves the classifier as it is.
4. **Q4, LeBron.** The card's scope bullet 2 says `github.event.pull_request.draft == false`. AC8 and BH196R-5 say `github.event.pull_request.draft != true`. This plan uses `!= true`, because the launch says R-5 is a requirement. Say if the plan should use `== false` instead.
5. **Q5, Bob.** BH196R-4 limits the workflow diff to triggers, job `if:` expressions, and the gate job. The launch also asks for a test that runs the gate over a matrix. This plan puts the decision in `.github/scripts/ci-pr-gate.sh`, calls it from the gate job, and updates the existing self-test literals that hard-code today's `if` strings. Send this back if the decision should be inlined in the workflow `run:` block.
6. **Q6, LeBron.** No kit file in this repo describes opening a pull request as a draft. This plan edits no doc. The kit sentence is in "Left to a human" for LeBron. Name a repo path if the same sentence belongs in the tree.

## Decisions from the verdicts

Adopted here. They are not open, except where a question above asks for a correction.

- **BH196R-1.** Job-level skips are not the merge control. The new job `ci-pr gate` has `if: always()`, needs every other job, fails while the pull request is a draft, fails on any `failure` or `cancelled` result, and allows `skipped` only for the four jobs named below and only when `changes` succeeded with `plan_only` equal to `true`. `terraform-check` and `terraform-check-security-audit` have to be `success`. Required checks become `ci-pr gate`, `gitleaks`, and `ingest-guard`. No `paths` filters. The draft guard is added inside each existing `always() && (...)` and into the two Terraform `if: always()` expressions.
- **BH196R-2.** No `converted_to_draft` trigger. Concurrency stays one group per pull request with cancel-in-progress. The kit says "mark ready or push", not "re-run".
- **BH196R-3 / LeBron.** `gitleaks` and `ingest-guard` keep no `if`, no `needs`, and no `continue-on-error`. They stay required. They run on drafts.
- **BH196R-4.** No `pull_request_target`. No `workflow_run`. Workflow `permissions` stays `contents: read`. No new secrets. `persist-credentials: false` stays where it is set, and the new checkout sets it too. The gate's script reads only `NEEDS` and `DRAFT`.
- **BH196R-5.** The guard text is `github.event.pull_request.draft != true`. The gate treats a missing pull request as not a draft (Q2 is the encoding). This plan adds no `merge_group` trigger.
- **BH196R-6.** Out of scope. No CODEOWNERS edit, no re-pin of existing actions, no change to the plan-only classifier's trust boundary.

## What already exists

Citations are master `a00a852f9fdda76278394741f0d32e871e3bb564`.

| Fact | Where |
| --- | --- |
| Workflow name `ci-pr`, `permissions: contents: read` | `.github/workflows/ci-pr.yml:1-4` |
| `pull_request` on `master`, no `types`, no path filters | `ci-pr.yml:6-8` |
| Concurrency `ci-pr-${{ github.ref }}`, `cancel-in-progress: true` | `ci-pr.yml:10-12` |
| `changes` has no `if`. Output `plan_only`. Checkout `persist-credentials: false` | `ci-pr.yml:15-30` |
| `gitleaks` and `ingest-guard` have no `if` and no `needs`. Each sets `permissions: contents: read` and `persist-credentials: false` | `ci-pr.yml:32-83` |
| Four jobs skip when `changes` succeeded and `plan_only` is `true`: `validate`, `integration`, `migration-lint`, `sanitize-integration`. The `if` is `always() && (cancelled() \|\| !(... plan_only == 'true'))` | `ci-pr.yml:88`, `:116`, `:181`, `:250` |
| `terraform-check` and `terraform-check-security-audit` use `if: always()` and skip Terraform steps when `plan_only` is `true`. The job still succeeds | `ci-pr.yml:198-201`, `:369-372` |
| Checkout pin already used by the two security jobs | `actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09` at `ci-pr.yml:39` and `:70` |
| Classifier rejects any event other than `pull_request` on `refs/pull/*/merge` | `.github/scripts/classify-merge-diff.sh:5-13` |
| Self-test forbids a `types` key (W07), hard-codes the four-job `if` (W29) and the Terraform `if` (W43, W140), and passes those strings into W98 | `.github/scripts/classify-pr-paths.test.sh:107`, `:138-149`, `:160-162`, `:195`, `:228`, `:312` |
| W98 treats any other job `if` on those six jobs as a failure | `.github/scripts/classify-pr-paths-checks.sh:31-47` |
| M14 finds the old `if` strings 4 times and 2 times | `.github/scripts/classify-pr-paths-mutations.sh:238-245`. Killers at `:462` |
| Gitleaks and ingest-guard shape: no `if`, no `needs`, no `continue-on-error` | `.github/scripts/ingest-guard.test.sh:218-229` |
| `changes` runs that self-test on every run of the job | `ci-pr.yml:26-27` |
| The mutation script is not a workflow step. It exits when the tree is dirty | `classify-pr-paths-mutations.sh:1-18` |
| `master-baseline` requires the `ci-pr.yml` checks and has no bypass. The repo does not list the strings | `infra/envs/prod/README.md:193-196` |
| An older brief recorded required names equal to the job `name:` values, and said the ruleset is not in the repo | `docs/research/QVR-80.md:130-135`. That list is not today's ruleset |
| `.github/` has no code owner | `.github/CODEOWNERS:22-23` |

`ci-pr.yml` is 400 lines. `classify-pr-paths-mutations.sh` is 500 lines. `classify-pr-paths.test.sh` is 854. New matrix code goes in a new file. The 500-line mutation script changes only the two M14 strings, in place.

## Workflow change

### Trigger

```yaml
on:
  pull_request:
    branches: [master]
    types: [opened, synchronize, reopened, ready_for_review]
```

That array is exact, in that order. `opened`, `synchronize`, and `reopened` are the three events a `pull_request` trigger runs when `types` is omitted. `ready_for_review` is the fourth. Concurrency at `ci-pr.yml:10-12` stays byte-identical. `permissions` at `ci-pr.yml:3-4` stays byte-identical. No `paths`, `paths-ignore`, `pull_request_target`, `workflow_run`, or `merge_group`.

`ready_for_review` runs the workflow on the current head with `draft` already false, so the heavy jobs run. A later push is `synchronize` on a new head. The same concurrency group cancels the older run.

### Draft guard

The four jobs whose `if` is the fast path today (`validate`, `integration`, `migration-lint`, `sanitize-integration`) become:

```yaml
if: "${{ always() && (github.event.pull_request.draft != true && (cancelled() || !(needs.changes.result == 'success' && needs.changes.outputs.plan_only == 'true'))) }}"
```

`terraform-check` and `terraform-check-security-audit` become:

```yaml
if: "${{ always() && github.event.pull_request.draft != true }}"
```

Their step `if` expressions stay as they are, including the plan-only echo and the `plan_only != 'true'` steps. On a ready plan-only pull request the Terraform jobs still run and still succeed. On a draft the job `if` is false, so the job is skipped and those steps do not start.

Q1 default: `changes` becomes:

```yaml
if: "${{ github.event.pull_request.draft != true }}"
```

`gitleaks` and `ingest-guard` gain no `if`. The gate job's `if` is `always()` with no draft clause. A draft clause on the gate would skip it, and a skipped required check is the hole BH196R-1 closes.

### Gate job

Append this after `terraform-check-security-audit` so the first job key stays `changes` (W15 at `classify-pr-paths.test.sh:123`).

```yaml
  ci-pr-gate:
    name: ci-pr gate
    needs:
      - changes
      - gitleaks
      - ingest-guard
      - validate
      - integration
      - migration-lint
      - terraform-check
      - sanitize-integration
      - terraform-check-security-audit
    if: "${{ always() }}"
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09 # v5.1.0
        with:
          persist-credentials: false
      - name: Gate self-test
        run: bash .github/scripts/ci-pr-gate.test.sh
      - name: Evaluate gate
        env:
          NEEDS: ${{ toJSON(needs) }}
          DRAFT: ${{ github.event.pull_request.draft }}
        run: bash .github/scripts/ci-pr-gate.sh
```

Job id `ci-pr-gate`. Check name `ci-pr gate` (the `name:` value). No job-level `permissions` key. No `continue-on-error`. No `secrets` context. The environment block is on the evaluate step, so the self-test does not inherit `DRAFT` or `NEEDS`. The checkout SHA is the one already used at `ci-pr.yml:39`. Fetch depth stays the action default.

`needs.terraform-check` is one key. The matrix legs (`test`, `prod`, `sanitize`) are that job's result: `failure` when any leg failed, `success` when all succeeded, `skipped` when the job `if` skipped it. The script does not look at leg names.

## Gate script

New file `.github/scripts/ci-pr-gate.sh`. Bash and `jq`. No `git`, no `curl`, no network, no read of the event payload file. Functions stay at or under 60 lines. The file stays under 200 lines.

Inputs, from the environment only:

- `DRAFT`. `false` or empty: not a draft. Any other value, including `true`: draft.
- `NEEDS`. JSON object. Each value has `result` and may have `outputs`.

Stdout is empty. Stderr is empty on success. On failure stderr is one line and nothing else:

| Condition | Stderr |
| --- | --- |
| Draft | `draft` |
| Missing, empty, or unparseable `NEEDS`, or the key set differs from the nine ids | `needs` |
| `changes.result` is not `success`, or `changes.outputs.plan_only` is not the string `true` or the string `false` | `result changes` |
| A job `result` is `failure` | `failure <id>` |
| A job `result` is `cancelled` | `cancelled <id>` |
| A job `result` is `skipped` and the skip is not allowed | `skipped <id>` |
| Any other `result` | `result <id>` |

Exit 0 when every check passes. Exit 1 otherwise. The first failing check is the line that prints. Draft is checked before `NEEDS`.

Skip is allowed only when all of these hold:

- The id is `validate`, `integration`, `migration-lint`, or `sanitize-integration`.
- `changes.result` is `success`.
- `changes.outputs.plan_only` is the string `true`.

`success` is allowed for every id, including those four. A plan-only pull request whose heavy jobs ran and passed still passes the gate. The job `if` is what skips them. `terraform-check`, `terraform-check-security-audit`, `changes`, `gitleaks`, and `ingest-guard` fail the gate when `skipped`.

The nine ids are a set. Order does not matter. An extra key fails with `needs`. A missing key fails with `needs`.

## Tests

### New test

`.github/scripts/ci-pr-gate.test.sh` runs in the gate job. It calls the real `ci-pr-gate.sh` in a subshell that sets `DRAFT` and `NEEDS` itself. It uses `yq` and `jq` the same way `classify-pr-paths.test.sh:24-37` does, and it does not install them. It does not source that file.

The pass fixture is this object. Every other row is this object with the one change the row names. `DRAFT` is `false` unless the row says otherwise.

```json
{
  "changes": {"result": "success", "outputs": {"plan_only": "true"}},
  "gitleaks": {"result": "success", "outputs": {}},
  "ingest-guard": {"result": "success", "outputs": {}},
  "validate": {"result": "skipped", "outputs": {}},
  "integration": {"result": "skipped", "outputs": {}},
  "migration-lint": {"result": "skipped", "outputs": {}},
  "sanitize-integration": {"result": "skipped", "outputs": {}},
  "terraform-check": {"result": "success", "outputs": {}},
  "terraform-check-security-audit": {"result": "success", "outputs": {}}
}
```

| Id | What changes | Exit | Stderr | The edit that turns it red |
| --- | --- | --- | --- | --- |
| QVR-196-AC6-plan-only | none | 0 | empty | script rejects a plan-only skip |
| QVR-196-AC6-code | `plan_only` `false`, four heavy jobs `success` | 0 | empty | script rejects a green code run |
| QVR-196-AC4-draft-green | `DRAFT=true`, and the code row's results | 1 | `draft` | script accepts a draft |
| QVR-196-AC4-draft-skipped | `DRAFT=true` on the pass fixture | 1 | `draft` | draft is checked only after skips |
| QVR-196-AC4-draft-other | `DRAFT=TRUE` on the code row | 1 | `draft` | only the lowercase word `true` fails |
| QVR-196-AC8-empty-draft | `DRAFT` empty on the code row | 0 | empty | empty is treated as a draft |
| QVR-196-AC8-empty-failure | `DRAFT` empty, `validate` `failure` | 1 | `failure validate` | empty skips the needs checks |
| QVR-196-AC4-skip-not-plan | `plan_only` `false`, four heavy jobs stay `skipped` | 1 | `skipped validate` | skip allowed without `plan_only` `true` |
| QVR-196-AC4-plan-only-bad-word | `plan_only` `True`, four heavy jobs `skipped` | 1 | `result changes` | any word other than `true` counts as plan-only |
| QVR-196-AC4-changes-failed | `changes` `failure` | 1 | `result changes` | a failed classifier still allows skips |
| QVR-196-AC4-failure | code row, `validate` `failure` | 1 | `failure validate` | `failure` is ignored |
| QVR-196-AC4-cancelled | code row, `integration` `cancelled` | 1 | `cancelled integration` | `cancelled` is ignored |
| QVR-196-AC4-tf-skipped | pass fixture, `terraform-check` `skipped` | 1 | `skipped terraform-check` | a Terraform skip is allowed |
| QVR-196-AC4-tf-audit-skipped | pass fixture, `terraform-check-security-audit` `skipped` | 1 | `skipped terraform-check-security-audit` | the security-audit skip is allowed |
| QVR-196-AC4-tf-failure | code row, `terraform-check` `failure` | 1 | `failure terraform-check` | a Terraform failure is ignored |
| QVR-196-AC4-gitleaks-skipped | code row, `gitleaks` `skipped` | 1 | `skipped gitleaks` | a skipped gitleaks is allowed |
| QVR-196-AC4-gitleaks-failure | code row, `gitleaks` `failure` | 1 | `failure gitleaks` | a gitleaks failure is ignored |
| QVR-196-AC4-ingest-skipped | code row, `ingest-guard` `skipped` | 1 | `skipped ingest-guard` | a skipped ingest-guard is allowed |
| QVR-196-AC4-ingest-failure | code row, `ingest-guard` `failure` | 1 | `failure ingest-guard` | an ingest-guard failure is ignored |
| QVR-196-AC4-changes-skipped | `changes` `skipped`, four heavy jobs `skipped`, no `plan_only` | 1 | `result changes` | a skipped classifier is allowed |
| QVR-196-AC4-missing-job | delete the `validate` key | 1 | `needs` | a missing job is ignored |
| QVR-196-AC4-extra-job | add `"other": {"result": "failure", "outputs": {}}` | 1 | `needs` | an extra job is ignored |
| QVR-196-AC4-bad-json | `NEEDS` is `{` | 1 | `needs` | bad JSON passes |
| QVR-196-AC4-needs-unset | `NEEDS` unset | 1 | `needs` | an unset value passes |

The same file reads `ci-pr.yml` and compares these literals. A copy of the parsed workflow with that one field edited is fed back to the same comparison, and that copy must fail it. The comparison does not import a constant from the script.

| Id | Literal | The edit that turns it red |
| --- | --- | --- |
| QVR-196-AC1-if | The four-job `if` and the two Terraform `if` strings in the workflow section | delete `github.event.pull_request.draft != true` from a heavy job |
| QVR-196-AC1-changes | `changes` `if` is `github.event.pull_request.draft != true`, and only that (drops out if Q1 is reversed) | delete the `changes` `if`, or add `always()` |
| QVR-196-AC2-types | `.on.pull_request.types` is `["opened","synchronize","reopened","ready_for_review"]` | drop `ready_for_review` |
| QVR-196-AC5-types | that same array | add `converted_to_draft` |
| QVR-196-AC4-gate-if | `ci-pr-gate` `if` is `${{ always() }}` | change it to `success()`, or add a draft clause |
| QVR-196-AC4-gate-needs | the nine ids above, no others | drop a needed id |
| QVR-196-AC8-permissions | workflow `permissions` is `{"contents":"read"}`; `ci-pr-gate` has no `permissions` key; the job text has no `secrets.`; checkout `uses` is the SHA above; `persist-credentials` is false | add `id-token`, a job permissions block, a secret, or drop `persist-credentials` |
| QVR-196-AC8-triggers | `.on` keys are `["pull_request"]`; no `pull_request_target`; no `workflow_run`; no `paths` | add either trigger or a path filter |
| QVR-196-AC8-script | `ci-pr-gate.sh` contains no `curl`, no `git `, and no `github.event` | the script shells out or reads the event |
| QVR-196-AC7-ungated | cited, not reimplemented: `ingest-guard.test.sh` `shape-gitleaks-no-skip` and `shape-ingest-guard-no-skip` | add `if` or `needs` to either job |

`QVR-196-AC3` is the existing W13 and W14 (`classify-pr-paths.test.sh:121-122`): group `ci-pr-${{ github.ref }}`, `cancel-in-progress` true. This plan does not edit those two assertions. Changing the group or turning cancel off turns them red.

`QVR-196-AC6` also keeps the `plan_only == 'true'` clause inside the four-job `if`. Deleting that clause turns QVR-196-AC1-if red because the literal no longer matches, and it turns the existing W29 red for the same reason.

### Existing self-test literals

These updates keep the suite that `ci-pr.yml:27` already runs aligned with the new expressions. The expected strings are the literals in the workflow section, written out again in the test. They are not read from a shared variable in the workflow.

- W07 (`classify-pr-paths.test.sh:107`) today expects no `types` key. It becomes an equality check of `.on.pull_request.types` against `["opened","synchronize","reopened","ready_for_review"]`. Label `pr-types`. No killer in the mutation script names W07.
- `fast_if` (`:138-143`) becomes the four-job expression. W29 (`:160-162`) then locks those four jobs.
- `always_if` (`:149`) becomes the Terraform expression. W43 (`:195`) and W140 (`:228`) then lock the two Terraform jobs.
- W98 (`classify-pr-paths-checks.sh:31-47`) keeps its logic. It receives the new strings from `classify-pr-paths.test.sh:312`. A job `if` that matches neither string fails W98.
- M14 (`classify-pr-paths-mutations.sh:238-245`) updates both search strings in place. The four-job replace removes the prefix `always() && ` and expects 4 matches. The Terraform replace changes `if: "${{ always() && github.event.pull_request.draft != true }}"` into `if: "${{ success() }}"` and expects 2 matches. That second string does not occur on the gate job. The killer list at `:462` stays `W29-validate`, `W29-integration`, `W29-migration-lint`, `W29-sanitize-integration`, `W98`, `W43`, `W140`.

Step `if` literals (W33, W40, W54, W55, W56, W143) stay as they are. The implementation does not edit those steps.

## How each acceptance criterion is proved

The shell tests do not evaluate GitHub's expression engine and do not merge a pull request. A live run is a pull request that uses this workflow file. The implementation pull request is that run for every row that does not need the ruleset. The ruleset rows wait for Mark.

| Criterion | Proved in CI, without changing GitHub settings | Live pull request, before the ruleset edit | Only after Mark's ruleset edit |
| --- | --- | --- | --- |
| AC1. A draft starts no heavy jobs | QVR-196-AC1-if and QVR-196-AC1-changes lock the `if` text. The shell does not skip a runner | Open the implementation pull request as a draft. `changes` (unless Q1 is reversed), the four heavy jobs, and both Terraform jobs are skipped. `gitleaks`, `ingest-guard`, and `ci-pr gate` start. The gate step prints `draft` | |
| AC2. Marking ready runs the full set on the current head | QVR-196-AC2-types locks `ready_for_review` | Mark the implementation pull request ready. The new run's head is that pull request's head, and the heavy jobs run | |
| AC3. A push to a ready pull request runs CI and cancels the older run | W13 and W14, plus `synchronize` inside QVR-196-AC2-types | Two pushes to a ready pull request. The older run is cancelled | |
| AC4. A draft cannot merge on skipped required checks | The AC4 rows, plus QVR-196-AC4-gate-if so the gate itself is not skipped when the heavy jobs are | The draft run's `ci-pr gate` check is red. A ready run with a failing job stays red. Mergeability is not claimed from this | Blackhat's case: a draft whose unit tests fail, marked ready, stays unmergeable from the ready click through the failed run. That is true once `ci-pr gate` is required |
| AC5. A later head does not keep a stale green from a ready run | QVR-196-AC5-types. The script keeps no previous conclusion | Push to a draft after a green ready run. The new head's gate is red. Returning the same head to draft adds no trigger; BH196R-2 is the ruling on that head | A draft head is unmergeable under the updated ruleset |
| AC6. Plan-only behavior is unchanged once ready | QVR-196-AC6-plan-only and QVR-196-AC6-code. Classifier scripts are not edited | A ready pull request that only touches `.cursor/plans/*.md` skips the four heavy jobs, both Terraform jobs succeed, and the gate succeeds | |
| AC7. Gitleaks and ingest-guard run on drafts and stay required | `shape-gitleaks-no-skip` and `shape-ingest-guard-no-skip`. AC4 rows for those two jobs | A draft run shows both jobs running, not skipped. A throwaway draft, closed unmerged, carries the fake token `gitleaks-merge-commit.test.sh` already builds in a temp repo. That pull request's `gitleaks` run is red. The token is not committed on the implementation branch | Both names remain on the required list |
| AC8. No privileged trigger, no new secret, guard is `!= true` | QVR-196-AC8-permissions, QVR-196-AC8-triggers, QVR-196-AC8-script, QVR-196-AC8-empty-draft, and the `!= true` text inside QVR-196-AC1-if | The implementation run's token permissions are the workflow's `contents: read` | A future `merge_group` is not proved by a live run. Q2 is Blackhat's confirmation of the empty-`DRAFT` stand-in |

## Files

Implementation edits these, and nothing else:

- `.github/workflows/ci-pr.yml` — trigger `types`, the job `if` expressions in the workflow section, and the new job.
- `.github/scripts/ci-pr-gate.sh` — new.
- `.github/scripts/ci-pr-gate.test.sh` — new.
- `.github/scripts/classify-pr-paths.test.sh` — W07, `fast_if`, and `always_if` only.
- `.github/scripts/classify-pr-paths-mutations.sh` — the two M14 strings only.

Untouched: `classify-merge-diff.sh`, `classify-pr-paths.sh`, `ingest-guard.sh`, `ingest-guard.test.sh`, `deploy-test.yml`, `release-prod.yml`, `sanitize-image.yml`, CODEOWNERS, docs, and this plan file. No `pnpm updocs`. The operator-docs copy is produced by that command, and this change has no operator-doc page.

R9.1 stays in force on a ready pull request that is not plan-only: `validate` still runs lint, typecheck, build, and unit tests, and a failure fails the gate. This change does not take on the aspirational R9 items. R9.9 does not apply: the new test uses inline JSON, not `_sandbox/` or `_localdata/`. No clinical reference data.

## Left to a human

1. **Mark, repository ruleset `master-baseline`.** After the implementation is on master, set the required status checks to these job `name:` values and remove the others if they are on the list. The check context in the ruleset has historically been the job `name:` (`docs/research/QVR-80.md:130`). The repo does not store the ruleset (`infra/envs/prod/README.md:195`, and that brief at `:135`). Mark matches the strings the ruleset shows. Where a context carries a workflow prefix, he keeps the prefix and uses the job name as the job half.

   Required:

   - `ci-pr gate`
   - `gitleaks`
   - `ingest-guard`

   Remove if present:

   - `classify changed paths`
   - `lint, typecheck, build, unit tests`
   - `API integration tests`
   - `migration contract lint`
   - `terraform fmt & validate (test)`
   - `terraform fmt & validate (prod)`
   - `terraform fmt & validate (sanitize)`
   - `sanitize integration tests`
   - `terraform fmt & validate (security-audit)`

   Order: merge the implementation first. Requiring `ci-pr gate` while the workflow that pull requests run does not define that job leaves the check pending and blocks merges. Adding the name before the workflow is on master has that effect. The implementation does not read or edit the ruleset, branch protection, Actions secrets, or Actions variables.

2. **LeBron, kit.** The kit is not in this repo (Q6). Sentence to paste: "Open the pull request as a draft. Mark it ready, or push a new commit, when you want CI and review. A re-run while the pull request is still a draft keeps the gate red."

## Deploy order and rollback

No migration, no feature flag, and no API deploy. `pull_request` runs the workflow file from the pull request head, so the implementation pull request itself exercises the new file before merge.

After merge, drafts skip the heavy jobs on the next pull request. They can still merge until Mark updates the ruleset, because a check name that is not required does not block (`docs/research/QVR-80.md:130`) and a skipped required job is the hole this gate exists to close. Halfway means the spend cut is live and the merge protection is not, until the human step lands.

Rollback is a revert of the workflow commit. Before that revert, Mark restores the previous required names, or removes `ci-pr gate` from the required list, in the same change. Otherwise the required gate never reports. Builders do not edit the ruleset.

## Done bar for the implementation

This is a CI workflow. It adds no slug, no route, no API client, no UI, and no PHI read or write, so it emits no `req.audit.log`. No operator doc changes, so `pnpm updocs` does not run. The test that fails without the change is the matrix and the `if` literals above: drop the draft conjunct and QVR-196-AC1-if plus W29 go red; make the script accept `DRAFT=true` and QVR-196-AC4-draft-green goes red.
