---
name: QVR-188 API integration parallel CI
overview: Slice 0 measurements and the build plan for splitting the API integration CI job. One test added on Nov 15 is half the suite's runtime, and the job runs one file at a time because the runner has 2 vCPUs. Recommended order is to shrink that test first, then shard into 2 jobs with merged coverage.
isProject: false
---

# QVR-188: split API integration tests into parallel CI jobs

Card: QVR-188. Checked against `master` `a00a852f` on 2026-11-16. Plan and measurement only. No workflow, CI, vitest config, or test file is changed by this plan. Mark has not approved workflow changes. Every time saving below is an **estimate** unless it is labelled as measured.

## Summary

The job grew from about 4 min to about 15 min in two steps, and nearly all of the second step is one test. `tests/integration/assistant/assistantMcpKpiHistory.test.ts` arrived with PR 114 (QVR-115 KPI history agent tool, merged Nov 15) and takes 280 to 351 s by itself, which is 48 to 57% of the suite's test time. The suite runs one file at a time because vitest's default worker count on the 2-vCPU private-repo runner is 1. It is not caused by a pool setting in our config.

Recommendation, in order:

1. **Shrink the deep-paging test first** (a test-only change, owned by whoever owns QVR-115). This is the biggest single saving (est. 4 to 5 min), and it adds no billed minutes.
2. **Then option A (`vitest --shard`) with N = 2**, one MySQL service per shard, blob reports merged before the coverage floors run. N = 3 or more pays off only once `validate` gets faster (QVR-157).
3. **Not B.** One category (assistant) is 71% of the time, so category jobs cannot balance. **Not C** on the current runner (see below).

## Slice 0 findings

### Why the files run one at a time

Nothing in our config asks for serial execution. The serial behaviour comes from vitest's defaults on a small runner, plus a named lock that would serialize the assistant files even with more workers.

- **No pool or parallelism settings.** [`apps/api/vitest.integration.config.ts`](apps/api/vitest.integration.config.ts) lines 111-178 set `globalSetup`, `setupFiles`, `include`, `testTimeout: 120_000` (line 148), `hookTimeout: 120_000` (line 151) and coverage (lines 152-172). There is no `pool`, `poolOptions`, `singleFork`, `maxWorkers`, `fileParallelism` or `sequence` key. A repo-wide search finds `fileParallelism: false` only in `infra/ops/sanitize/vitest.integration.config.ts` line 6, which is a different job. The script is `vitest run --config vitest.integration.config.ts --coverage` ([`apps/api/package.json`](apps/api/package.json) line 14).
- **Vitest 3.2.4 defaults to `cpus - 1` workers.** The installed source computes `Math.max(numCpus - 1, 1)` in run mode (`apps/api/node_modules/vitest/dist/chunks/coverage.DL5VHqXY.js` lines 2609-2610). The default pool is `forks`, with each file isolated in its own child process.
- **The runner has 2 vCPUs (inferred).** The job uses `runs-on: ubuntu-latest` ([`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) line 117). `arrow-audiology/quiver` is a private repository (`gh repo view`), and GitHub's standard Linux runner for private repositories has 2 vCPUs (public repositories get 4). Two CPUs minus one gives **one worker**. The card's note that "the runner has 4 vCPUs" applies to public repositories only. The job does not print `nproc`, so this is inferred from GitHub's runner spec and from the timing evidence below. Confirming it needs a one-line workflow step, which belongs in Slice 1.
- **The timing evidence matches one worker.** Vitest's summary phases (transform, setup, collect, tests, prepare) are summed across files. On a single worker their sum is close to wall time, and that is what every sampled run shows. Nov 10 (run 42898100878): phases sum to about 122 s against a 141 s wall time. Nov 16 (run 43903634351): phases sum to about 762 s against 822 s. With two or more busy workers, the sum would exceed wall time.
- **A MySQL named lock serializes the assistant files anyway.** `holdAssistantSettings()` in [`tests/integration/helpers/assistantSettings.ts`](tests/integration/helpers/assistantSettings.ts) lines 36-53 takes `GET_LOCK('quiver_integration_assistant_settings', 900)` in `beforeAll` and releases it in `afterAll` (line 75), because assistant settings are global `platform_setting` rows in a shared database. The 16 files that call it (all of `tests/integration/assistant/` plus `tests/integration/bullseye/default-chart.test.ts`) can therefore never overlap, even with more workers. Today they make up **71% of test time**. MySQL named locks are **server-wide, not per database**, so giving each worker its own schema on one MySQL server (option C) would still serialize these files unless the lock name includes the database name.
- **One shared database by design.** Migrations run once in the main process ([`tests/integration/globalSetup.ts`](tests/integration/globalSetup.ts) lines 12-27, with the comment that parallel `runMigrations()` collide). Each worker opens its own `AppDataSource` ([`tests/integration/setup.ts`](tests/integration/setup.ts) lines 14-32) against the single `DB_NAME` from the job env ([`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) lines 134-140, MySQL service lines 119-131). [`apps/api/src/db/data-source.ts`](apps/api/src/db/data-source.ts) lines 276-286 set no pool size. That is TypeORM's default for mysql2.
- **Per-file overhead is about 2.5 min.** Under v8 coverage, every file pays setup and collect time. In run 43903634351 that was setup 88 s plus collect 54 s across 120 files. 48 of those files are assistant/MCP unit tests pulled in only for the 90% floor (`ASSISTANT_COVERAGE=1`). They add about 15 s of test time but over 50 s of per-file overhead (estimate). Sharding divides this overhead. Raising the worker count would too.

### Timings (measured, Actions jobs API and job logs)

I pulled every `ci-pr` run since Nov 1 that included the integration job (306 runs). I then parsed the default vitest reporter in 9 job logs for per-file durations. Per-file data comes from log parsing. No JSON or JUnit artifact exists yet.

Green API integration job wall time by window:

| Window | Green runs | Integration p50 / p90 | `validate` (green) p50 / p90 |
| -- | -- | -- | -- |
| Nov 1-10 | 121 | 4.0 / 5.7 min | 14.1 / 15.3 min |
| Nov 11 (PRs 70, 98, 110 merged) | 33 | 5.2 / 5.8 min | 15.0 / 15.8 min |
| Nov 12-14 (after PR 87) | 26 | 8.0 / 9.1 min | 13.4 / 16.5 min |
| Nov 15-16, branches containing PR 114 | 9 | 15.3 min p50 | 11.0 min p50 |

Last green runs with PR 114 in their history. "Test step" is the `Combined unit and MySQL coverage` step. Setup before it (MySQL container, checkout, install, `turbo build`) adds 1.1 to 1.6 min.

| Run | Date (UTC) | Job | Test step | Vitest wall | `validate` |
| -- | -- | -- | -- | -- | -- |
| 43762128459 | Nov 15 21:09 | 15.3 min | 14.1 min | 844 s | 11.0 min |
| 43778030374 | Nov 16 00:02 | 15.5 min | 14.3 min | 858 s | 11.0 min |
| 43781715742 | Nov 16 00:40 | 15.8 min | 14.7 min | not parsed | 13.1 min |
| 43784196296 | Nov 16 01:05 | 15.9 min | 14.4 min | 862 s | 10.6 min |
| 43887842595 | Nov 16 14:38 | 15.6 min | 14.5 min | 869 s | 11.7 min |
| 43903634351 | Nov 16 16:05 | 15.3 min | 13.7 min | 822 s | 17.1 min |
| 43915503165 | Nov 16 17:10 | 13.7 min | 12.3 min | 736 s | 10.8 min |

Reference runs from before the growth: run 42898100878 (Nov 10, 3.5 min job, 49 files, 415 tests, 141 s vitest wall) and run 43048447880 (Nov 11, 4.1 min job, 48 files, 407 tests, 180 s).

Per-category weight, from parsed per-file durations (summed file time, which is roughly wall time on one worker):

| Category | Nov 10 (42898100878) | Nov 13 (43504610417) | Nov 16 (43903634351) |
| -- | -- | -- | -- |
| Assistant DB files (`tests/integration/assistant`) | 1 file, 6 s | 15 files, 93 s | 16 files, **431 s (71%)** |
| Analytics/financial DB (`financial`, `vcp`, `rpt`, `kpiHistory`, `cdr`) | 14 files, 20 s | 26 files, 73 s | 26 files, 90 s (15%) |
| Questionnaires, guest, marketing | 5 files, 23 s | 8 files, 41 s | 7 files, 39 s (6%) |
| Admin and auth DB | 9 files, 9 s | 9 files, 11 s | 9 files, 16 s (3%) |
| Assistant/MCP unit files (coverage mode only) | 14 files, 1 s | 39 files, 14 s | 48 files, 15 s (2%) |
| Org/ops scope DB files in `apps/api/src/__tests__` | 1 file, 1 s | 9 files, 7 s | 9 files, 10 s (2%) |
| Noah ES | 5 files, 2 s | 5 files, 3 s | 5 files, 7 s (1%) |
| **Total** | 49 files, 62 s | 111 files, 241 s | 120 files, 607 s |

Heaviest files on Nov 16 (run 43903634351): `assistantMcpKpiHistory.test.ts` 312.5 s (8 tests), `assistantIwmsWriteMcp.test.ts` 24.1 s, `assistantIwmsDeactivate.test.ts` 22.9 s, `actingOrg.test.ts` 21.9 s, `financial/practiceRollupScope.test.ts` 19.4 s, `kpiHistoryClosedPractice.integration.test.ts` 12.1 s, `assistantIwmsParityDenials.test.ts` 12.0 s, `questionnaires/composite.api.integration.test.ts` 11.0 s. No other file passes 10 s.

### What changed between Nov 11 and Nov 16

Two step changes, both confirmed by branch-level timings, plus a smaller one on Nov 11.

1. **Nov 11, about +1 min.** PR 70 (QVR-111 KPI history table, merge `c4aae776`) added 10 analytics files: `kpiHistory/*` (5), `cdr/adjustmentTypeMapping*` (2), `financial/practiceRollupScope`, `financial/taxedLineNet`, `vcp/adjustmentMappingNetting`, `vcp/concessionMappingRebuild`, `financial/dualPathStakeholder`, and the 831-line `helpers/rollupWorld.ts` world builder. It also raised `hookTimeout` to 120 s for slow rollup `beforeAll` hooks. PRs 98 (`questionnaires/grids`, `a21a139c`) and 110 (`marketing/qvr155-guest-runs`, `b4cc77d4`) added one file each.
2. **Nov 12, 4-5 min to about 8 min.** PR 87 (agent-operable Quiver rollup, merge `bb7884c8`) added 11 assistant DB files (about 8,700 lines), the named-lock helper `helpers/assistantSettings.ts` and `helpers/assistantConnect.ts`, and added org/ops scope `apps/api` integration files to the include list (1 file to 9 in the sampled runs). It also extended `ASSISTANT_COVERAGE_FILES`, which pulled about 25 more unit files into coverage mode. File count went from 49 to 111, and setup plus collect overhead went from about 54 s to about 162 s. The lock helper's commits are dated Nov 3-5, but they lived on the rollup branch and reached master on Nov 12. PR 111 (`consent.api.integration.test.ts`, `feda0900`) landed on Nov 13.
3. **Nov 15, about 8.5 min to about 15 min.** PR 114 (QVR-115 KPI history agent tool, merge `4a79f05f`) added `tests/integration/assistant/assistantMcpKpiHistory.test.ts` (961 lines) and changed `helpers/rollupWorld.ts` (44 lines). Branch evidence: on Nov 15 the QVR-115 branch ran at 13.9 to 15.3 min, while the QVR-167 branch ran at 8.3 to 9.0 min. QVR-167 jumped to 13.1 to 15.9 min right after it merged master following PR 114. In the logs, one test in that file, "pages a deep tree inside the caps and records the slowest breakdown page" (lines 521-639), takes **280 to 351 s** in six runs. It pages `get_kpi_history` over MCP for 4 combinations of `months` and `includeCurrentMonth` (up to 200 pages each, lines 577-610). It then walks a 240-month history to the end (up to 800 pages, line 616) and compares the result with the unpaged cookie response. It sets its own `480_000` ms timeout (line 639), so it uses 58 to 73% of its own budget today. Its worst page is 3.4 to 4.4 s against an 8 s per-page assertion (line 591).

Hypotheses, not confirmed:

- Identical files got 10-35% slower between Nov 13 and Nov 16 (for example `actingOrg` 16.7 to 21.9 s, `assistantIwmsDeactivate` 15.1 to 22.9 s). That could be runner variance, or the PR 114 change to `rollupWorld.ts` making the shared world builder heavier. A per-file artifact over more runs would settle it.
- PR 70 notes that `ubuntu-latest` now resolves to 26.04. If that image change landed around Nov 10-11 it could add a little per-job time, but the step changes above line up with merges, not with an image date.
- Coverage mode is not a cause of the growth. `ASSISTANT_COVERAGE` and `--coverage` have been in this job since PR 57 (Oct 20).

### Include list compared with the `*.api.integration.test.ts` files

`tests/integration/**/*.test.ts` is globbed. Anything under `apps/api/src` must be listed by hand ([`apps/api/vitest.integration.config.ts`](apps/api/vitest.integration.config.ts) lines 13-49 and 116-147).

There are 14 `*.api.integration.test.ts` files under `apps/api/src`, and 8 are listed: `contactsVendors`, `guestWorkflow`, `questionnaireCore`, `ouAccessSubdivision`, `documentCrossOrgWrite`, `opsXOrgContextWrite`, `orgNetwork`, `orgRelationships`. (The 5 under `tests/integration/` match the glob.)

**Missing (6):**

- `apps/api/src/__tests__/locations/locations.api.integration.test.ts`
- `apps/api/src/__tests__/locationTags/locationTags.api.integration.test.ts`
- `apps/api/src/__tests__/operatingUnits/operatingUnits.api.integration.test.ts`
- `apps/api/src/__tests__/opsScope/opsPortfolioScoping.api.integration.test.ts`
- `apps/api/src/__tests__/orgProfile/orgProfile.api.integration.test.ts`
- `apps/api/src/__tests__/users/users.api.integration.test.ts`

Four more DB-gated `*.integration.test.ts` files in `apps/api/src` are also unlisted: `entities/entity.integration.test.ts`, `migrations/retireFranchiseAndBuyingGroup.integration.test.ts`, `operatingUnits/groupMembershipCascade.integration.test.ts`, `orgs/practiceGroupFlip.integration.test.ts`. So are two `*.api.test.ts` files: `cdr/ehrLists.api.test.ts`, `cdr/ehrUsers.api.test.ts`. All of them gate on `QUIVER_INTEGRATION_DB === '1'`, and the unit job collects them with no database, so they skip and **never run against MySQL anywhere in CI**. These 12 are exactly the not-yet-included part of QVR-85's 18 files. The other 6 of QVR-85's 18 have been added to the include list since that card was written. QVR-85's "integration include doesn't" line is now partly stale.

### Option comparison

| Option | Helps | Blocks or costs |
| -- | -- | -- |
| Raise workers on the current runner | No billed minutes | 2 vCPUs leave one spare core for MySQL, the app under test and coverage. The named lock serializes 71% of the time, and waiting files hold a worker. One shared DB. The KPI test asserts 8 s per page and could flake under CPU contention. |
| C, a database per worker in the current job | No new jobs, one coverage report | Same 2 vCPUs (a bigger runner is a billing and org-settings change, which is Mark's call). The lock is server-wide, so it needs a per-database lock name. It also needs N migrated schemas instead of one. |
| B, category jobs | Readable failure names | Assistant is 71% and one file is 52%, so categories cannot balance without splitting assistant by hand. Needs a catch-all and a union check. |
| A, `vitest --shard`, N = 2 | Union is automatic, each shard gets its own MySQL and the full CPU, per-file overhead halves | One extra job's setup (about 1.5 min) plus a merge job. Shards by file, so the KPI file sets a floor of about 5 min plus setup until it is shrunk. |

**Recommendation: shrink the deep-paging test, then A with N = 2.** The measured data says the dominant cost is one test, not a parallelism setting. Sharding alone gets the integration path to an estimated 11.7 min, which is below today's `validate` p50 by only a small margin. Shrinking the test alone gets an estimated 10.5 to 11 min with zero extra billed minutes. Both together get an estimated 7.9 min.

The test change is outside this card's scope (no test edits here) and must keep the QVR-115 AC10b proof intact, so it is an open question for Mark and the QVR-115 owner. Ways to do it while keeping the proof: page with 1 and 13 months but only one `includeCurrentMonth` value, or cap the 240-month full walk at a smaller window that still crosses page boundaries, or move the worst-page timing probe into a dedicated assertion over fewer pages.

## Slice 1: parallel shards with merged coverage

Goal: the integration suite runs as 2 parallel jobs, each with its own MySQL, and a final job merges results and enforces the existing floors on the merged data.

How the pieces fit:

- **Shard jobs.** A `strategy.matrix.shard: [1, 2]` copy of today's `integration` job. Each keeps its own `mysql:8.4` service container, so no shard can see another's data. Each runs `pnpm test:integration --shard=${{ matrix.shard }}/2 --reporter=blob --reporter=default` with `ASSISTANT_COVERAGE=1`. Migrations still run once per shard, in that shard's `globalSetup` against its own server. The named lock becomes per-shard automatically because each shard has its own MySQL server. Each shard uploads its `.vitest-reports/blob-*.json`, which include coverage data. It also uploads a vitest JSON report for per-file durations, which closes the card's Slice 0 artifact criterion going forward.
- **Merge job.** It `needs` both shards, downloads the blobs and runs `vitest --merge-reports --config vitest.integration.config.ts --coverage` with `ASSISTANT_COVERAGE=1` and `ASSISTANT_COVERAGE_DIR` set as today. That produces one `coverage-final.json`, and the noahEs per-file thresholds in the config apply to the merged coverage. Then `checkAssistantCoverage.ts` runs on the merged JSON exactly as at [`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) line 170, and the `assistant-coverage` artifact uploads as today. The merge job needs `pnpm install` and the `turbo run build --filter=@quiver/api^...` step, because coverage remapping resolves workspace packages from `dist`. It does not need MySQL.
- **Floors are never checked per shard.** Shards run with coverage collection on and thresholds off (or ignored). Only the merge job enforces them. A per-shard floor would fail on partial data, and lowering a floor is out of scope.
- **Failure semantics.** The merge job is red if either shard failed, was cancelled or was skipped (`if: always()` with an explicit check of `needs.*.result`), and if the merged report's file count differs from the expected count (Slice 2). No `continue-on-error`, no retries.
- **Job names and required checks (Mark's call).** A matrix renders as `API integration tests (1)` and `API integration tests (2)`. To keep required checks unchanged, the merge job takes the exact name `API integration tests`, and the shards get a new name such as `API integration shard (1/2)`. If the ruleset requires `API integration tests` today, nothing in it has to change. If Mark would rather wait for QVR-157's single `ci-gate`, the aggregate can report there instead. Either way, Mark alone edits rulesets or required checks, and Blackhat reviews the required-check change.
- **Runner and confirmation.** Add `nproc` to the shard job's first step to confirm the 2-vCPU finding. Keep `runs-on: ubuntu-latest` (no larger runners without Mark).

Acceptance criteria:

- [ ] A green PR run shows 2 shard jobs and one merge job named `API integration tests`.
- [ ] Each shard has its own MySQL service. No shard reads another's data, and migrations run once per shard.
- [ ] The merged coverage report covers the same file set as today's single run, and `checkAssistantCoverage.ts` plus the noahEs per-file thresholds run only on merged data.
- [ ] The merge job is red when either shard is red, cancelled or skipped.
- [ ] Per-file durations upload as an artifact on every run (file names, test counts and durations only).
- [ ] The integration path (slowest shard plus merge) is at or below the target in "Expected savings", measured over at least 5 green runs.

Test plan:

- Run the branch with a deliberately failing assertion in one shard's file and confirm the aggregate is red. Then cancel one shard by hand and confirm red.
- Compare `coverage-final.json` from the merged run with a single-job run on the same commit: same file keys, same branch totals.
- Temporarily lower one assistant file's coverage on a scratch branch and confirm the merged floor fails. That shows the floor reads merged data.
- Compare total file and test counts (merged report against a single-job run on the same commit) and record them in the PR.
- Run the suite with `--sequence.shuffle` once per shard to catch order dependence before relying on the split.

## Slice 2: every integration file runs in exactly one shard

Goal: no integration file is silently dropped or doubled, and the hand-maintained include list stops hiding DB suites.

- **Union guard.** A small script (unit-tested, in `apps/api/scripts/` next to `checkAssistantCoverage.ts`) runs in the merge job. It runs `vitest list --config vitest.integration.config.ts --filesOnly --json` with `ASSISTANT_COVERAGE=1` to get the expected file set, and reads the merged report's file list. It fails, naming the file, if any expected file is missing from the merged report, appears more than once, or appears in the report but not in the expected set. With `--shard`, vitest already places each file in exactly one shard. The guard proves it on every run, and it would catch a later move to option B.
- **Include-list guard.** A unit test in the style of [`apps/api/src/__tests__/opsScope/ac11IntegrationInclude.test.ts`](apps/api/src/__tests__/opsScope/ac11IntegrationInclude.test.ts) globs every `apps/api/src/**/*.integration.test.ts` file and every file that gates on `QUIVER_INTEGRATION_DB`. It fails unless each one is either in the integration include (both `ASSISTANT_COVERAGE` branches) or on an explicit exclusion list with a reason.
- **Include-list fix.** The 12 unlisted DB suites above are QVR-85's scope (move to the integration include through `@quiver/ci-gate`'s `integrationPathList.json`, switch to `describeDb`, drop private migrations). This card does not duplicate that work. If QVR-85 lands first, the guard reads its path list. If this slice lands first, the 12 files go on the exclusion list with the reason "QVR-85", so the guard is green and the gap is visible. Which way round is an open question for Mark.

Acceptance criteria:

- [ ] On a scratch branch, adding a dummy `tests/integration/zz/dummy.test.ts` without touching shard config makes it run in exactly one shard and appear once in the merged report.
- [ ] Removing a file from the merged report (simulated in the guard's unit tests) makes the guard fail and name the file. So does duplicating one.
- [ ] Adding an `apps/api/src/**/*.integration.test.ts` file that is neither included nor excluded fails the include-list guard.
- [ ] The union guard and include-list guard are green on master.

Test plan:

- Unit tests for the union guard with fixture lists: exact match passes, missing fails, duplicate fails, unexpected extra fails.
- The include-list unit test runs under the normal `pnpm test` in `validate`, resolving the config with and without `ASSISTANT_COVERAGE=1`.
- One CI run on a scratch branch with the dummy file, then delete the branch.

## Dependencies and ordering

- **Deep-paging test fix (QVR-115 follow-up), first.** It is the biggest saving, and it lowers the floor any file-level split hits. It needs its own card and owner, because it changes a test that proves a QVR-115 criterion.
- **QVR-103 (env leak in `applyIntegrationAuthEnv`), before Slice 1, as the card requires.** My reading is that with the default `forks` pool and per-file isolation, `process.env` writes cannot cross files today, and shards in separate jobs share nothing. So the leak is order-dependence inside a file rather than across shards. That makes it a hard blocker for option C or for turning isolation off, and a hygiene prerequisite for A. Fixing it first also makes the `--sequence.shuffle` check in Slice 1 meaningful.
- **QVR-85 (12 still-skipped DB suites), before or with Slice 2.** It makes the job slower. Estimate: the comparable `apps/api` org/ops files average about 1 s of test time each, plus about 1.2 s per-file overhead under coverage, so about +0.5 to 1 min single-job. That is a hypothesis until measured. Re-measure after it lands before picking N above 2.
- **QVR-157 (Turbo cache, faster `validate`), sets the payoff.** After any split, `validate` is the slowest job (p50 11 to 14 min, p90 15 to 17 min in the windows above). Moving to N = 3 or 4 only pays off after QVR-157 slice 1 or its open question (d) lands.

```mermaid
flowchart LR
  kpi[Shrink deep-paging test<br/>QVR-115 follow-up]
  q103[QVR-103 env leak]
  s1[Slice 1: 2 shards + merge]
  q85[QVR-85 include 12 suites]
  s2[Slice 2: union + include guards]
  q157[QVR-157 faster validate]
  n3[Revisit N=3 or more]
  kpi --> s1
  q103 --> s1
  s1 --> s2
  q85 --> s2
  q157 --> n3
  s2 --> n3
```

## Expected savings (estimates)

Inputs: test step 13.7 min (measured, run 43903634351). Per-job setup about 1.5 min (measured range 1.1 to 1.6). Merge job about 0.75 min after the shards. Shard imbalance 1.2 at N = 2 and 1.25 at N = 3. The deep-paging test is assumed to drop from about 290 s to about 30 s if shrunk, which would bring the test step to about 9.4 min. That target is an assumption, not a measurement.

| Scenario | Integration path | Extra billed min per run |
| -- | -- | -- |
| Today (measured p50) | 15.3 min | none |
| Shrink deep-paging test only | about 10.5 to 11 min | about -4 (saves) |
| A, N = 2, test not shrunk (the KPI file shard carries about 5.2 min plus half the rest) | about 11.7 min | about +2.5 |
| A, N = 2, test shrunk | about 7.9 min | about +2.5 |
| A, N = 3, test shrunk | about 6.2 min | about +4 |

The `validate` caveat: a run finishes when its slowest job finishes. In the post-PR-114 runs `validate` took 10.6 to 17.1 min. The **saving per run on the critical path** is therefore roughly 0 to 4.5 min, typically 1 to 2 min, for any of the split scenarios. The gap between N = 2 and N = 3 disappears until QVR-157 cuts `validate`. Shrinking the test captures most of that saving without new jobs. GitHub bills each job rounded up to the minute, which is why extra billed minutes are higher than the raw setup time.

## Risks and rollback

- **The KPI file sets the floor.** Until it is shrunk, the shard that holds it stays at about 7 min or more. Vitest shards by file count and path, not by duration, so imbalance can be worse than 1.2 on some commits.
- **The deep-paging test is near its timeout.** It uses up to 73% of its 480 s budget on an idle runner. Any CPU contention (more workers, option C) or growth in the rollup world could push it over, or trip its 8 s per-page assertion. This is a flake risk even with no split.
- **Coverage merge correctness.** If the merged coverage differs from the single-run coverage (for example, a unit file whose coverage only counts when it runs in the same process as a DB file), the floor could move. The Slice 1 test plan compares the two on the same commit before switching.
- **Hidden order dependence.** Splitting changes which files run before which. The `--sequence.shuffle` run and QVR-103 reduce this risk.
- **More moving parts in CI.** Two shards, a merge job and artifact passing add places to fail. The aggregate keeps one stable check name, so a failure is still one red check.
- **Rollback.** Revert the workflow commit. Because the aggregate keeps the name `API integration tests`, rollback needs no ruleset change. The guards in Slice 2 are separate commits and can stay, since the union guard also works for N = 1.

## Open questions for Mark

1. **Order.** Shrink the deep-paging test first (needs a QVR-115 follow-up card and owner, and Blackhat if it touches the AC10b proof), then shard? Or shard first?
2. **N and billed minutes.** Is N = 2 at about +2.5 billed min per run acceptable? Hold N = 3 or more until QVR-157?
3. **Check name.** Should the merge job keep the exact name `API integration tests` so required checks stay as they are, or report into QVR-157's `ci-gate`? Mark alone changes rulesets and required checks.
4. **QVR-85 ordering.** Should QVR-85 land before Slice 2 (the guard reads its path list), or should Slice 2 land first with the 12 files on an exclusion list that names QVR-85?
5. **Larger runners.** Would a 4-vCPU runner be acceptable at all? That is the only way option C or a raised worker count makes sense. Default: no.
6. **Master pushes.** Should master pushes get the sharded run too? Today API integration does not run on master push (QVR-157 slice 4).

## Measurement method

- Run and job timings: Actions REST API (`/actions/workflows/ci-pr.yml/runs`, `/actions/runs/{id}/attempts/{n}/jobs`) for every `ci-pr` run created since 2026-11-01. Only file names, test counts, durations and run IDs were kept.
- Per-file durations: vitest default reporter lines (`✓ <file> (<n> tests) <ms>`) parsed from the job logs of runs 42898100878, 43048447880, 43504610417, 43762128459, 43778030374, 43784196296, 43887842595, 43903634351 and 43915503165.
- Branch attribution: run head branches on Nov 15 against the PR 114 merge time.
- Vitest defaults: read from the installed `vitest@3.2.4` dist in `apps/api/node_modules`.
- Not measured: `nproc` on the runner (inferred, see above), and per-test durations beyond the slow-test lines vitest prints.
