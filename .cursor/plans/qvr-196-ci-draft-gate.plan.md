---
name: QVR-196 CI draft gate
overview: Plan only. Draft pull requests skip the heavy ci-pr jobs. The ci-pr gate fails on every draft with a fixed message, and it fails when a needed job is anything but success except the plan-only skips. Gitleaks, ingest-guard, changes, and the gate still run.
todos:
  - id: questions
    content: Plan R1 is folded. Mark ruled BH196B-3 on 2026-11-18; the implementation rewrites one comment
    status: pending
  - id: workflow-ifs
    content: Add ready_for_review and the brief's draft guard on the heavy job if expressions
    status: pending
  - id: gate-job
    content: Add the ci-pr gate job and ci-pr-gate.sh over NEEDS_JSON and PR_DRAFT
    status: pending
  - id: self-tests
    content: Update W07, W29, W43, W140, W98, and M14 in the same implementation PR
    status: pending
  - id: process-lines
    content: Add the process sentences to AGENTS.md and the delivery rule
    status: pending
  - id: human-rollout
    content: Mark adds ci-pr gate before the impl merge, then trims after open PRs push or are marked ready
    status: pending
isProject: false
---

# QVR-196: Skip ci-pr on draft pull requests

Plan only. Implementation is a later run, after Bob, Blackhat, and LeBron clear this file. This launch names no rollup branch. The implementation pull request builds this file and does not edit it.

Base: master `a00a852f9fdda76278394741f0d32e871e3bb564`. Card `updatedAt`: `2026-11-18T15:43:02.624Z`. That card text includes the BH196B-3 ruling. Research brief: `docs/research/QVR-196.md` on PR 152 at `f63adafb4843ec9ea5a7d6c20fdffb7662bb8420` (base `a00a852f`, unmerged). This plan cites that file. It does not edit PR 152.

Folded here: LeBron combined comment `0f1197a9` (PM calls, Mark may override), Blackhat verdict `82535aa1` (OK WITH FOLD-INS, BH196B-1 through BH196B-5), and Bob's research-brief review `059d61c8` (APPROVE, F1 through F4). `059d61c8` is the review of the research brief. It is not a requirements verdict (plan R1 item 7). Blackhat requirements verdict `b7bd015b` (BH196R-1 through BH196R-6) remains the earlier security fold-in. Plan R1 combined verdict `b2e45da1` (OK WITH FOLD-INS, reviewed PR 153 at `6a2b74d7`) is folded in "Plan R1".

No PHI, hostnames, account ids, or credential values in this file.

## Where this plan departs from the brief

The brief recommends. These are the places this plan does otherwise, and why.

- **Rollout.** The brief's Must line says Mark replaces the required checks in the same window as the skip (`docs/research/QVR-196.md` at `f63adafb`, the human-step bullet in §5). Plan R1 item 1 is the order this plan uses: Mark adds `ci-pr gate` right before he merges the implementation pull request, keeps the old names until open pull requests push or are marked ready, then trims. There is no step that waits for master to report the new name.
- **Process sentence.** The brief's sentence is that an agent opens a pull request as a draft and marks it ready when it wants `ci-pr` and review (same file, §5). The sentence in "Process lines" is the card's scope 4 kit line. The two files are the ones the brief names: `AGENTS.md` at the handoff (`AGENTS.md:23-27`) and `.cursor/rules/quiver-delivery.mdc` at the title rule (`:87`).
- **Brief Could items stay out.** No sentence in `infra/envs/prod/README.md`, no CI run of `classify-pr-paths-mutations.sh`, and no step-level `draft != true` on the Terraform steps. The job `if` is what skips the runner (brief §5 Could).
- **Draft clause is checked before job results**, once `NEEDS_JSON` parses, so a draft's stderr is the draft sentence. The brief lists unreadable JSON first and the draft clause second. Unreadable JSON still fails first.
- **`changes` stays ungated.** An earlier revision of this plan gated it. The brief's Must line leaves it with no `if`, and LeBron call 3 says it still runs. That revision's Q1 is closed.
- **Expression shape** is the brief's, not the nested form in the earlier revision. See "Draft guard".
- **Environment names** are `NEEDS_JSON` and `PR_DRAFT`, as the brief and BH196B-5 name them.

## Questions closed

Plan R1 `b2e45da1` and the card text at `updatedAt` `2026-11-18T15:43:02.624Z`, which includes the BH196B-3 ruling, close card wording, rollout timing, and the gate contract. Mark's ruling, relayed by LeBron in bfa081a1 and 113918b6, closes BH196B-3. None is still open for LeBron.

1. **Card wording.** Closed. The card's scope 3 is the red draft gate, scope 4 is the kit line, and AC1 is no heavy job. This plan matches that text.
2. **Rollout timing.** Closed by plan R1 item 1. Mark adds `ci-pr gate` right before he merges the implementation pull request. The fallback and the later trim are under "Rollout".
3. **CODEOWNERS (BH196B-3).** Decided. Mark's ruling, relayed by LeBron in bfa081a1 and 113918b6. `bfa081a1`, Nov 18, 2026 at 9:42 AM CT: accept the risk that changes to `.github/workflows` and `.github/scripts` get no code-owner review. `113918b6`, the same day at 9:43 AM CT: CI changes are reviewed by him as part of the merge process. There is no CODEOWNERS change. `.github/CODEOWNERS:23` still exempts `/.github/`. The implementation rewrites only the comment at `classify-merge-diff.sh:117`. The replacement text is under "Comment at `classify-merge-diff.sh:117`".
4. **Gate contract.** Met, including plan R1 item 3. The script accepts exactly an empty `PR_DRAFT` or the string `false`. Every other value fails, and the failure line does not contain that value. Values arrive only through `env`. No `eval`. The JSON is not printed.

## Decisions

Adopted, including Mark's ruling, relayed by LeBron in bfa081a1 and 113918b6, on Nov 18, 2026 at 9:42 AM CT.

- **LeBron 1 / Bob F1 / BH196R-1.** A red `ci-pr gate` on a draft is intended. It is what keeps a draft-time skip from satisfying merge. The failure line is `This pull request is a draft. Mark it ready to run CI.` Agents do not try to fix that red check.
- **LeBron 2.** Terraform fmt/validate skips on drafts and runs on ready. On ready, `terraform-check` and `terraform-check-security-audit` must be `success`. Blackhat confirmed that skip is safe. The brief's open question 3 is closed by this call.
- **LeBron 3 / Bob F2.** AC1 means no heavy job runs on a draft. `gitleaks`, `ingest-guard`, `changes`, and `ci-pr gate` still run.
- **LeBron 4 / Bob F3 / BH196B-1.** The in-repo lines are the sentences under "Process lines". Kit and launch-prompt changes are outside the repo. Draft share is LeBron's board sweep. See "Left to a human".
- **LeBron 5 / Bob F4 / BH196P-1.** Rollout order is the one under "Rollout". Mark adds `ci-pr gate` in the same sitting as the merge, once the implementation pull request's own run is green. GitHub already refuses to merge a draft. Open pull requests on the old workflow stay blocked until they push or are marked ready. The trim comes after that.
- **BH196B-4.** `ready_for_review` is not a default `pull_request` type, so the types list adds it. A gate with `if: always()` still starts in a cancelled run. Only the latest run counts. For the Terraform matrix, anything but `success` fails the gate.
- **BH196B-5.** The test is structural locks plus a fixture script over `NEEDS_JSON` and `PR_DRAFT`. Values arrive only through `env`. No `eval`. The JSON is not echoed.
- **BH196R-2.** No `converted_to_draft`. Concurrency stays one group per pull request with cancel-in-progress.
- **BH196R-3.** `gitleaks` and `ingest-guard` keep no `if`, no `needs`, and no `continue-on-error`.
- **BH196R-4 / AC8.** No `pull_request_target`, no `workflow_run`, workflow `permissions` stay `contents: read`, no new secrets, `persist-credentials: false` on the new checkout.
- **BH196R-5 / BH196P-3.** The guard text is `github.event.pull_request.draft != true`. This plan adds no `merge_group` trigger. A future merge queue needs a `merge_group` trigger plus self-test, classifier, and gate changes. W113 and the classifier stay as they are until that change.
- **BH196R-6.** Out of scope. No re-pin of existing actions. W91 already allows the checkout SHA this job reuses (`classify-pr-paths.test.sh:290-292`).

## What already exists

Citations of the workflow are master `a00a852f`. The brief's matching section is `docs/research/QVR-196.md` §1 at `f63adafb`.

| Fact | Where |
| --- | --- |
| Workflow name `ci-pr`, `permissions: contents: read` | `.github/workflows/ci-pr.yml:1-4` |
| `pull_request` on `master`, no `types`, no path filters | `ci-pr.yml:6-8` |
| Concurrency `ci-pr-${{ github.ref }}`, `cancel-in-progress: true` | `ci-pr.yml:10-12` |
| `changes` has no `if`. It runs the workflow self-test, then the classifier | `ci-pr.yml:15-30` |
| `gitleaks` and `ingest-guard` have no `if` and no `needs` | `ci-pr.yml:32-83` |
| Four fast-path jobs: `validate`, `integration`, `migration-lint`, `sanitize-integration` | `ci-pr.yml:88`, `:116`, `:180`, `:250` |
| Terraform jobs use `if: "${{ always() }}"` and skip steps when `plan_only` is `true` | `ci-pr.yml:201`, `:372`, `:218-222` |
| Checkout pin already on the W91 allow-list | `ci-pr.yml:39` and `classify-pr-paths.test.sh:291` |
| Classifier exits unless the event is `pull_request` on `refs/pull/*/merge` | `classify-merge-diff.sh:5-13` |
| Comment claims code-owner review of `/.github/`. The implementation replaces this sentence only | `classify-merge-diff.sh:117` |
| `/.github/` has no owner | `.github/CODEOWNERS:23` |
| W07 expects no `types` key | `classify-pr-paths.test.sh:107` |
| W29 locks the four-job `if`. W43 and W140 lock `always()`. W98 rejects any other job `if` on those six jobs | `classify-pr-paths.test.sh:138-162`, `:195`, `:228`, `:312`; `classify-pr-paths-checks.sh:31-47` |
| W113 rejects a `merge_group` trigger. The loop is unchanged by this plan | `classify-pr-paths-checks.sh:26-27` |
| M14 expects the old four-job string 4 times and `if: "${{ always() }}"` 2 times | `classify-pr-paths-mutations.sh:238-245`. Killers at `:462` |
| Gitleaks and ingest-guard shape: no `if`, no `needs`, no `continue-on-error` | `ingest-guard.test.sh:218-229` |
| `master-baseline` requires the `ci-pr.yml` checks, lists no names, and has no bypass | `infra/envs/prod/README.md:193-196` |
| Handoff rules for attended and unattended sessions | `AGENTS.md:23-27` |
| Pull-request titles end with `(plan only)` or `(implementation)` | `.cursor/rules/quiver-delivery.mdc:87` |

`ci-pr.yml` is 400 lines. `classify-pr-paths-mutations.sh` is 500 lines. New matrix code goes in a new file. M14 is an in-place string change so that file stays 500 lines.

A `.github/` diff forces `plan_only` false (`classify-merge-diff.sh:120-126`, brief §4). The implementation pull request is a full `ci-pr` run.

## Spend

AC1 is no heavy job on a draft. Heavy jobs are `validate`, `integration` (MySQL 8.4), `migration-lint`, `sanitize-integration` (MySQL 8.0 and 8.4), `terraform-check` (matrix `test`, `prod`, `sanitize`), and `terraform-check-security-audit`.

**One draft push** starts four jobs: `changes`, `gitleaks`, `ingest-guard`, and `ci-pr gate`. The six heavy jobs are skipped. Gitleaks still checks out full history and downloads its binary (brief §4). That cost stays, because those two scans are required on drafts.

**A concurrency-cancelled run.** `ci-pr gate` has `if: always()`, so it still starts (BH196B-4). Only the latest run counts. The six heavy jobs also contain `always()`, and their draft guard is false on a draft, so a cancelled draft does not start them. On a cancelled ready run their `if` is true, so they start. `changes`, `gitleaks`, and `ingest-guard` have no `always()`, and this plan does not expect a cancel to start them. The saving on a draft push is the six heavy jobs, including both MySQL services and the four Terraform legs.

## Workflow change

### Trigger

```yaml
on:
  pull_request:
    branches: [master]
    types: [opened, synchronize, reopened, ready_for_review]
```

That array is exact, in that order. `ready_for_review` is added because it is not a default type (BH196B-4). The brief's open question 2 is closed by that fold-in. Concurrency at `ci-pr.yml:10-12` stays byte-identical. `permissions` at `ci-pr.yml:3-4` stays byte-identical. No `paths`, `paths-ignore`, `pull_request_target`, `workflow_run`, `merge_group`, or `converted_to_draft`.

`ready_for_review` runs the workflow on the current head with `draft` already false, so the heavy jobs run. A later push is `synchronize` on a new head. The same concurrency group cancels the older run.

### Draft guard

The four fast-path jobs become the brief's expression (`docs/research/QVR-196.md` §5 at `f63adafb`):

```yaml
if: "${{ always() && github.event.pull_request.draft != true && (cancelled() || !(needs.changes.result == 'success' && needs.changes.outputs.plan_only == 'true')) }}"
```

`terraform-check` and `terraform-check-security-audit` become:

```yaml
if: "${{ always() && github.event.pull_request.draft != true }}"
```

Step `if` expressions stay as they are, including the plan-only echo and the `plan_only != 'true'` steps. On a ready plan-only pull request the Terraform jobs still run and still succeed by echoing the skip. On a draft the job `if` is false, so the runner does not start. On ready, both Terraform results have to be `success` (LeBron 2, BH196B-4: anything but `success` fails).

`changes`, `gitleaks`, and `ingest-guard` gain no `if`. The gate job's `if` is `always()` with no draft clause. A draft clause on the gate would skip it.

### Gate job

Append after `terraform-check-security-audit` so the first job key stays `changes` (W15, `classify-pr-paths.test.sh:123`).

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
          NEEDS_JSON: ${{ toJSON(needs) }}
          PR_DRAFT: ${{ github.event.pull_request.draft }}
        run: bash .github/scripts/ci-pr-gate.sh
```

Job id `ci-pr-gate`. Check name `ci-pr gate`. No job-level `permissions` key. No `continue-on-error`. No `secrets` context. The `run` line contains no `${{ }}`. The environment block is only on the evaluate step. The checkout SHA is the one W91 already allows. Fetch depth stays the action default.

`needs.terraform-check` is one key for the whole matrix. The script does not read leg names. Anything other than `success` on that key fails the gate (BH196B-4). This plan does not claim how GitHub labels one failed leg. The brief's open question 6 stays open on that labeling, and the script's rule does not depend on it.

## Gate script

New file `.github/scripts/ci-pr-gate.sh`. Bash and `jq`. No `git`, no `curl`, no network, no `eval`, no read of the event payload file, no `github.event` in the script. It prints neither `NEEDS_JSON` nor `PR_DRAFT`. Functions stay at or under 60 lines. The file stays under 200 lines.

Inputs, from the environment only:

- `PR_DRAFT`. Empty, or the exact string `false`, is not a draft. Every other value fails, including `true` and `plan_only` `true` together. The failure line does not contain the received value.
- `NEEDS_JSON`. A JSON object. Each value has `result` and may have `outputs`.

Stdout is empty on every exit. Stderr is empty on success. On failure stderr is one line and nothing else:

| Condition | Stderr |
| --- | --- |
| Unreadable, missing, or wrong-shaped `NEEDS_JSON` | `needs` |
| `PR_DRAFT` is empty or `false` | the job-result rows below |
| `PR_DRAFT` is any other value, including `true` | `This pull request is a draft. Mark it ready to run CI.` |
| `changes`, `gitleaks`, or `ingest-guard` is not `success` | `result <id>` when the result is not `failure`, `cancelled`, or `skipped`; otherwise `failure <id>`, `cancelled <id>`, or `skipped <id>` |
| A Terraform job is not `success` | the same three tokens, or `result <id>` |
| One of the four fast-path jobs is `skipped` and the skip is not allowed | `skipped <id>` |
| A job result is `failure` or `cancelled` | `failure <id>` or `cancelled <id>` |
| Any other result | `result <id>` |

The key set must be exactly the nine ids. A missing or extra key prints `needs`. Exit 0 only when every check passes. Exit 1 otherwise. Unreadable JSON is first. The draft sentence is next, before job results, so a draft agent sees that sentence.

A skip is allowed only for `validate`, `integration`, `migration-lint`, and `sanitize-integration`, and only when `changes` is `success` and `changes.outputs.plan_only` is the string `true`. `success` is allowed for those four as well. The job `if` is what skips them on a plan-only pull request.

## Tests

### Fixture script

`.github/scripts/ci-pr-gate.test.sh` runs in the gate job before the evaluate step. It calls the real `ci-pr-gate.sh` with `NEEDS_JSON` and `PR_DRAFT` set in the environment of a subshell. It does not `eval` the JSON. Every row's stdout is empty, and stderr never contains the fixture marker `PLAN196JSON` or a `{`. It uses `yq` and `jq` the way `classify-pr-paths.test.sh:24-37` does, and it does not install them.

The pass fixture is this object. Other rows change the one field the row names. `PR_DRAFT` is `false` unless the row says otherwise. The marker `PLAN196JSON` is not part of the object. The test appends it only in a copy used to prove the script does not print its input, and that copy is still valid for the row's expected exit or is the bad-JSON row.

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

The draft sentence in the table is `This pull request is a draft. Mark it ready to run CI.`

| Id | What changes | Exit | Stderr | The edit that turns it red |
| --- | --- | --- | --- | --- |
| QVR-196-AC6-plan-only | none | 0 | empty | script rejects a plan-only skip |
| QVR-196-AC6-code | `plan_only` `false`, four heavy jobs `success` | 0 | empty | script rejects a green code run |
| QVR-196-AC4-draft-green | `PR_DRAFT=true` on the code row | 1 | the draft sentence | script accepts a draft, or prints `draft` instead of the sentence |
| QVR-196-AC4-draft-skipped | `PR_DRAFT=true` on the pass fixture | 1 | the draft sentence | a plan-only draft is accepted |
| QVR-196-AC4-draft-first | `PR_DRAFT=true` and `validate` `failure` | 1 | the draft sentence | a draft prints `failure validate` instead of the sentence |
| QVR-196-AC8-empty-draft | `PR_DRAFT` empty on the code row | 0 | empty | empty is treated as a draft |
| QVR-196-AC8-empty-failure | `PR_DRAFT` empty, `validate` `failure` | 1 | `failure validate` | empty skips the job checks |
| QVR-196-AC8-draft-other | `PR_DRAFT=yes` on the code row | 1 | the draft sentence, which does not contain `yes` | the script accepts `yes`, or stderr contains `yes` |
| QVR-196-AC4-skip-not-plan | `plan_only` `false`, four heavy jobs stay `skipped` | 1 | `skipped validate` | skip allowed without `plan_only` `true` |
| QVR-196-AC4-failure | code row, `validate` `failure` | 1 | `failure validate` | `failure` is ignored |
| QVR-196-AC4-cancelled | code row, `integration` `cancelled` | 1 | `cancelled integration` | `cancelled` is ignored |
| QVR-196-AC4-tf-skipped | pass fixture, `terraform-check` `skipped` | 1 | `skipped terraform-check` | a Terraform skip is allowed |
| QVR-196-AC4-tf-audit-skipped | pass fixture, `terraform-check-security-audit` `skipped` | 1 | `skipped terraform-check-security-audit` | the security-audit skip is allowed |
| QVR-196-AC4-tf-other | code row, `terraform-check` result `neutral` | 1 | `result terraform-check` | anything but `success` is allowed for Terraform |
| QVR-196-AC4-gitleaks-skipped | code row, `gitleaks` `skipped` | 1 | `skipped gitleaks` | a skipped gitleaks is allowed |
| QVR-196-AC4-gitleaks-failure | code row, `gitleaks` `failure` | 1 | `failure gitleaks` | a gitleaks failure is ignored |
| QVR-196-AC4-ingest-failure | code row, `ingest-guard` `failure` | 1 | `failure ingest-guard` | an ingest-guard failure is ignored |
| QVR-196-AC4-changes-skipped | `changes` `skipped` | 1 | `skipped changes` | a skipped classifier is allowed |
| QVR-196-AC4-missing-job | delete the `validate` key | 1 | `needs` | a missing job is ignored |
| QVR-196-AC4-bad-json | `NEEDS_JSON` is `{` | 1 | `needs` | bad JSON passes |
| QVR-196-AC4-needs-unset | `NEEDS_JSON` unset | 1 | `needs` | an unset value passes |
| QVR-196-AC8-no-echo | any failing row whose JSON contains `PLAN196JSON` | 1 | the row's token, and not the marker | the script prints `NEEDS_JSON` |
| QVR-196-AC8-no-eval | the script file contains `eval` | the test fails | | `eval` is added |

The same file reads `ci-pr.yml` and compares the literals below. A copy of the parsed workflow with that one field edited is fed back to the same comparison, and that copy must fail it.

| Id | Literal | The edit that turns it red |
| --- | --- | --- |
| QVR-196-AC1-if | The four-job `if` and the two Terraform `if` strings in the workflow section | delete `github.event.pull_request.draft != true` |
| QVR-196-AC1-changes | `changes` has no `if` key | add an `if` to `changes` |
| QVR-196-AC2-types | `.on.pull_request.types` is `["opened","synchronize","reopened","ready_for_review"]` | drop `ready_for_review` |
| QVR-196-AC5-types | that same array | add `converted_to_draft` |
| QVR-196-AC4-gate-if | `ci-pr-gate` `if` is `${{ always() }}` | change it to `success()`, or add a draft clause |
| QVR-196-AC4-gate-needs | the nine ids, no others | drop a needed id |
| QVR-196-AC8-permissions | workflow `permissions` is `{"contents":"read"}`; `ci-pr-gate` has no `permissions` key; the job text has no `secrets.`; checkout `uses` is the SHA above; `persist-credentials` is false; the evaluate `run` contains no `${{` | add `id-token`, a secret, or interpolate in `run` |
| QVR-196-AC8-triggers | `.on` keys are `["pull_request"]`; no `pull_request_target`; no `workflow_run`; no `paths` | add either trigger or a path filter |
| QVR-196-AC7-ungated | cited, not reimplemented: `ingest-guard.test.sh` `shape-gitleaks-no-skip` and `shape-ingest-guard-no-skip` | add `if` or `needs` to either job |

`QVR-196-AC3` is the existing W13 and W14 (`classify-pr-paths.test.sh:121-122`). This plan does not edit those two assertions. Changing the group or turning cancel off turns them red.

### Workflow self-tests in the same implementation pull request

These are the locks the `changes` job already runs (`ci-pr.yml:27`). Leaving them on the old strings makes that job red on the implementation pull request. Each row is the check after this change.

| Check | File today | After this change | Turns red when | Turns green when |
| --- | --- | --- | --- | --- |
| W07 | `classify-pr-paths.test.sh:107` expects no `types` key | expects `.on.pull_request.types` equal to `["opened","synchronize","reopened","ready_for_review"]`. Label `pr-types` | `ready_for_review` is missing, the key is absent, or the array differs | the workflow types array equals that literal |
| W29 | `:160-162` expects the old fast-path `if` on `validate`, `integration`, `migration-lint`, `sanitize-integration` | expects the four-job expression in "Draft guard" | the draft conjunct is deleted, or a job keeps the old `if` | all four job `if`s equal that literal |
| W43 | `:195` expects `terraform-check` `if` to be `${{ always() }}` | expects `${{ always() && github.event.pull_request.draft != true }}` | the job keeps `always()` alone, or drops the draft conjunct | the job `if` equals that literal |
| W140 | `:228`, same for `terraform-check-security-audit` | the same new literal as W43 | the same edit on that job | that job `if` equals the literal |
| W98 | `classify-pr-paths-checks.sh:31-47` fails when a heavy job `if` is neither `fast_if` nor `always_if` | the comparison stays. `classify-pr-paths.test.sh:312` passes the two new literals. Any other job `if` on those six jobs is still red | one of the six jobs keeps the old string, or gains a third form | each of the six `if`s equals one of the two new literals |
| M14 | `classify-pr-paths-mutations.sh:238-245` replaces the old four-job string 4 times and `if: "${{ always() }}"` 2 times | both search strings become the new expressions, in place. Counts stay 4 and 2. The second string is the Terraform `if`, which does not occur on the gate. The replacement still strips `always()` so the mutant fails W29, W43, W140, and W98. Killers at `:462` stay those ids | the new four-job string is not present 4 times, or the Terraform string is not present 2 times (`replace_n` exits 2), or the mutant still passes W29, W43, W140, and W98 | both counts match and the stripped-`always()` mutant is RED on those killers |
| W113-merge_group | `classify-pr-paths-checks.sh:26-27` expects no `merge_group` key | unchanged | a `merge_group` trigger is added | the key stays absent |
| Classifier | `classify-merge-diff.sh:7-8` exits unless the event is `pull_request`. W118 is the existing killer (M24) | the event check stays. The only edit in this file is the comment at `:117` | the event check accepts a non-`pull_request` event, which turns W118 red | the check still exits on any other event |

A future merge queue is not this card (BH196P-3). It needs a `merge_group` trigger, and the same change updates this self-test, the classifier, and the gate. Adding only the trigger turns W113-merge_group red and the classifier still exits.

W12's loop (`classify-pr-paths.test.sh:117-118`) gains `ci-pr-gate`. A `permissions` key on that job turns `W12-ci-pr-gate` red. Step `if` literals (W33, W40, W54, W55, W56, W143) stay. The implementation does not edit those steps.

`classify-pr-paths-checks.sh` needs no logic edit for W98 or W113. The brief's Must line names that file because the locks live there. The literals those locks compare are passed in from the test file. If the implementation edits the checks file, the edit is limited to a comment. A behavior change in W98 or W113 is a drift from this plan.

## Process lines

Implementation adds these two sentences at `AGENTS.md:23-27`, after the attended and unattended handoff, and at `.cursor/rules/quiver-delivery.mdc:87`, after the title rule. The first sentence is the card's scope 4 kit line, exact:

> To get CI, mark the PR ready (a push to a ready PR also runs CI); don't re-run a run that started as a draft.

The second sentence is the card's scope 3:

> A red `ci-pr gate` on a draft is expected. Do not try to fix it.

Attended sessions still open a pull request only when asked (`AGENTS.md:24`). Neither file is in the operator-docs manifest. `pnpm updocs` does not run.

## How each acceptance criterion is proved

The shell tests do not evaluate GitHub's expression engine and do not merge a pull request. A live run is a pull request that uses this workflow file. The implementation pull request is that run for every row that does not need the ruleset.

| Criterion | Proved in CI, without changing GitHub settings | Live pull request, before Mark's ruleset edits | After the ruleset edits |
| --- | --- | --- | --- |
| AC1. No heavy job on a draft | QVR-196-AC1-if and QVR-196-AC1-changes | A draft of the implementation pull request skips the six heavy jobs. `changes`, `gitleaks`, `ingest-guard`, and `ci-pr gate` start. The gate prints the draft sentence | |
| AC2. Marking ready runs the full set on the current head | QVR-196-AC2-types. `ready_for_review` is in the array because it is not a default type | Mark that pull request ready. The new run's head is that pull request's head, and the heavy jobs run | |
| AC3. A push to a ready pull request runs CI and cancels the older run | W13 and W14, plus `synchronize` in the types array | Two pushes to a ready pull request. The older run is cancelled. The gate on a cancelled run still starts, and only the latest run counts (BH196B-4) | |
| AC4. A draft skip does not satisfy merge | The AC4 rows, the draft sentence, and QVR-196-AC4-gate-if | The draft run's `ci-pr gate` is red with that sentence. Mergeability is not claimed from this. GitHub already refuses to merge a draft (Bob F4) | Once `ci-pr gate` is required, a draft whose unit tests fail, marked ready, stays unmergeable from the ready click through the failed run |
| AC5. A later head does not keep a stale green | QVR-196-AC5-types. The script keeps no previous conclusion | Push while draft after a green ready run. The new head's gate is red. Returning the same head to draft adds no trigger (BH196R-2) | |
| AC6. Plan-only behavior is unchanged once ready | QVR-196-AC6-plan-only and QVR-196-AC6-code. The classifier's behavior is unchanged. `classify-merge-diff.sh` changes only the comment at `:117` | A ready pull request that only touches `.cursor/plans/*.md` skips the four fast-path jobs, both Terraform jobs succeed, and the gate succeeds | |
| AC7. Gitleaks and ingest-guard run on drafts and stay required | `shape-gitleaks-no-skip` and `shape-ingest-guard-no-skip`, plus the AC4 rows for those jobs. Those rows are the proof | A draft of the implementation pull request shows both jobs running. A live fake-token run is optional and is a human step for Mark or Thomas | Both names are still required after the trim |
| AC8. No privileged trigger, no new secret, guard is `!= true` | QVR-196-AC8-permissions, QVR-196-AC8-triggers, QVR-196-AC8-no-echo, QVR-196-AC8-no-eval, QVR-196-AC8-empty-draft, QVR-196-AC8-draft-other | The implementation run's token permissions are the workflow's `contents: read` | A future `merge_group` is a later change, named under the self-test table |

## Files

The implementation edits these eight files, and nothing else:

- `.github/workflows/ci-pr.yml` — trigger `types`, the six heavy-job `if` expressions, and the new job.
- `.github/scripts/ci-pr-gate.sh` — new.
- `.github/scripts/ci-pr-gate.test.sh` — new.
- `.github/scripts/classify-pr-paths.test.sh` — W07, W12's loop, `fast_if`, and `always_if`.
- `.github/scripts/classify-pr-paths-mutations.sh` — the two M14 strings, in place.
- `.github/scripts/classify-merge-diff.sh` — the comment at `:117` only (BH196P2-1). No logic change. CODEOWNERS stays untouched.
- `AGENTS.md` — the two process sentences at the handoff.
- `.cursor/rules/quiver-delivery.mdc` — the same two sentences after the title rule.

Untouched: `classify-pr-paths.sh`, `classify-pr-paths-checks.sh` except a comment if one is required, `ingest-guard.sh`, `ingest-guard.test.sh`, CODEOWNERS, `deploy-test.yml`, `release-prod.yml`, `sanitize-image.yml`, `infra/envs/prod/README.md`, and this plan file. No `pnpm updocs`.

### Comment at `classify-merge-diff.sh:117`

Blackhat plan R2 BH196P2-1 (Low). Mark's ruling, relayed by LeBron in bfa081a1 and 113918b6, is dated Nov 18, 2026 (`bfa081a1` at 9:42 AM CT, `113918b6` at 9:43 AM CT). `.github/` has no code owner (`.github/CODEOWNERS:23`). Mark accepted that risk. The repo's controls for a change under that path are the two rulesets in `infra/envs/prod/README.md:195-196`: `master-baseline` requires the `ci-pr.yml` checks and has no bypass, and `master-review` requires approval of the latest push, which `mark-arrowaud` can bypass. Only Mark merges to master (`AGENTS.md:61`, `.cursor/rules/quiver-delivery.mdc:35`), and he reviews CI changes as part of that merge.

The line today is:

```text
# Not a security boundary. Code-owner review of /.github/ stays the control.
```

The implementation replaces that line, and no other line in the file, and keeps the existing two-space indent at `classify-merge-diff.sh:117`. The replacement is:

```text
# Not a security boundary. .github/ has no code owner, and Mark accepted that risk. Changes are covered by the master-baseline required checks, which cannot be bypassed, and by the master-review approval of the latest push, which Mark can bypass. Mark is the only one who merges to master and reviews CI changes as part of merging.
```

The line above it, `Whole-.github/ base-vs-head drift detection.`, stays. No test or self-test asserts the old comment. A search of `.github/scripts` finds that sentence only at `classify-merge-diff.sh:117`. No new test is added for it. The drift checks that read this file (the `git diff` and `base-head-drift` strings) do not read this comment, so they stay green.

R9.1 stays in force on a ready pull request that is not plan-only: `validate` still runs lint, typecheck, build, and unit tests, and a failure fails the gate. This change does not take on the aspirational R9 items. R9.9 does not apply. No clinical reference data.

## Rollout

`ci-pr` runs on pull requests, so there is no step that waits for master to report the new name (plan R1 item 1).

1. The implementation pull request's own `ci-pr` run is green. That run is the evidence the job exists.
2. **Human step, Mark, same sitting, right before he merges that pull request.** Add `ci-pr gate` as a required check on `master-baseline`. Keep every required check that is already on the list. This step includes a ruleset read right after the add. The read is required (Bob R2 N1, the same requirement as BH196P2-2). Mark owns the read, and the ruleset read is the record. Fallback, if the add does not happen before the merge: add it immediately after the merge, and freeze merges until it is required. The same required read is right after that freeze ends. Mark owns it, and that read is the record. This plan does not read or edit the ruleset.
3. Open pull requests that still use the old workflow stay blocked once `ci-pr gate` is required, until they push or are marked ready (plan R1 item 4). A re-run of an old run uses the old workflow, so it does not report the new check. A new `synchronize` or `ready_for_review` uses the workflow from the pull request's merge ref.
4. **Human step, Mark, after those pull requests push or are marked ready.** Trim the required list to `ci-pr gate`, `gitleaks`, and `ingest-guard`. Remove, if still present: `classify changed paths`, `lint, typecheck, build, unit tests`, `API integration tests`, `migration contract lint`, `terraform fmt & validate (test)`, `terraform fmt & validate (prod)`, `terraform fmt & validate (sanitize)`, `sanitize integration tests`, and `terraform fmt & validate (security-audit)`. A second required ruleset read follows the trim. Mark owns that read, and it is the record of the trimmed list. He also owns the proofs that follow the ruleset edits. The repo does not store the ruleset (`infra/envs/prod/README.md:195`). Where a context carries a workflow prefix, keep the prefix and use these job `name:` values as the job half. `docs/research/QVR-80.md:130` recorded names equal to the job `name:` on an older tree. That list is not today's ruleset.

GitHub already refuses to merge a draft (Bob F4). The red gate is the extra control so a skipped heavy check cannot satisfy the ruleset once step 4 has removed those names, and so the draft is red once step 2 has added the gate and Mark's required ruleset read is the record.

Until step 2, including that required read, the spend cut can be live on the implementation pull request and `ci-pr gate` does not yet block other pull requests. From the completed step 2 until step 4, the gate blocks, old pull requests stay blocked until they push or are marked ready, and the old names still block. After step 4, the three names are the required set, and step 4's own ruleset read is the record of that trimmed list. Mark owns that read too.

Rollback is a revert of the workflow commit. Before that revert, Mark restores the previous required names, or removes `ci-pr gate`, in the same change. Otherwise a required gate never reports. Builders do not edit the ruleset.

## Left to a human

1. Mark's ruleset edits in "Rollout" step 2: add `ci-pr gate` before the merge, or add it after the merge and freeze until it is required. The ruleset read in that same step is required (Bob R2 N1, BH196P2-2). Mark owns the read, and the read is the record. It is right after the add, or right after the freeze ends. Step 4 then trims, and its own required read is the record of the trimmed list. Not this pull request, and not something the implementation pull request edits.
2. Owners of open pull requests push or mark ready. Until they do, those pull requests stay blocked once the gate is required. Re-running an old run does not pick up the new workflow.
3. **LeBron, after merge.** Update the agent kit with the card's scope 4 line: "To get CI, mark the PR ready (a push to a ready PR also runs CI); don't re-run a run that started as a draft." A red `ci-pr gate` on a draft is expected. The kit is not in this repo.
4. **Ford, after merge.** The same kit line, and the red-gate sentence, in the cloud-agent launch prompt. That prompt is not in this repo. A sentence in `AGENTS.md` does not change it (brief §6 question 4).
5. **LeBron.** Measure draft adoption as the share of new pull requests opened as drafts, from the draft state of open pull requests, in the board sweep. That measure is not a repo change (Bob F3, BH196B-1, LeBron call 4).
6. **Mark or Thomas, optional.** A live AC7 proof: a throwaway draft that uses only the dummy token `gitleaks-merge-commit.test.sh` already builds, then delete that branch. The unit rows already cover AC7. This is not required for the implementation (plan R1 item 5).

## Plan R1

Combined verdict `b2e45da1`, OK WITH FOLD-INS, reviewed PR 153 at `6a2b74d7`.

1. Rollout is "Rollout" above. The wait-for-master step is gone.
2. The draft sentence has no "or push". Process lines, the gate table, the AC4 rows, and "Left to a human" item 3 use the card's scope 4 kit line.
3. `PR_DRAFT` accepts only empty or `false`. `QVR-196-AC8-draft-other` fails on `yes` and forbids echoing that value.
4. Open pull requests stay blocked until they push or are marked ready. The trim is after that.
5. The AC7 live run is optional, for Mark or Thomas, with the built-in dummy token, and the branch is deleted afterwards.
6. Decided by Mark's ruling, relayed by LeBron in bfa081a1 and 113918b6, on Nov 18, 2026 (`bfa081a1` at 9:42 AM CT, `113918b6` at 9:43 AM CT). CODEOWNERS stays unchanged. The implementation rewrites only `classify-merge-diff.sh:117`. The comment says `.github/` has no code owner and Mark accepted that risk, that changes are covered by the `master-baseline` required checks (no bypass) and by the `master-review` approval of the latest push (Mark can bypass), and that Mark is the only one who merges to master and reviews CI changes as part of merging. No test asserts that comment. Blackhat plan R2 BH196P2-1 is this comment. BH196P2-2 and Bob R2 N1 require the ruleset read inside Rollout step 2, right after the gate is added or right after a merge freeze ends. That read is required. Mark owns it, and the read is the record.
7. `059d61c8` is named above as the research-brief review, not a requirements verdict.
8. A future merge queue needs a `merge_group` trigger plus self-test, classifier, and gate changes. That line is under the self-test table.

## Done bar for the implementation

This is a CI workflow plus two process sentences. It adds no slug, no route, no API client, no UI, and no PHI read or write, so it emits no `req.audit.log`. No operator doc changes, so `pnpm updocs` does not run. The test that fails without the change is the matrix and the self-test table: drop the draft conjunct and QVR-196-AC1-if plus W29 go red; make the script accept `PR_DRAFT=true`, or print anything other than the draft sentence, and QVR-196-AC4-draft-green goes red.
