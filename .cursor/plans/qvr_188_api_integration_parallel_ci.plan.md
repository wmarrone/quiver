---
name: QVR-188 API integration parallel CI
overview: Slice 0 measurements and the build plan for splitting the API integration CI job, aligned to the QVR-188 requirements as revised after review rounds R1 and R2 (Nov 16). One test added on Nov 15 is half the suite's runtime, and the job runs one file at a time because the runner has 2 vCPUs. Proposed default for Mark is option A with N = 2, after the slow test is shrunk.
isProject: false
---

# QVR-188: split API integration tests into parallel CI jobs

Card: QVR-188. The source of truth is the card description as folded by LeBron on 2026-11-16 after review rounds R1 and R2 (Blackhat BH188R-1..8, Bob M1-M3, N1, N2). Code was checked against `master` `a00a852f`. This document is a plan plus Slice 0 measurement only. No workflow, CI, vitest config, or test file is changed by it, and Mark has not approved workflow changes. Every time saving is an **estimate** unless it is labelled as measured. Open questions (a)-(e) stay Mark's. This plan gives a data-backed default for each, and does not decide them.

## Summary

The job grew from about 4 min to about 15 min in two steps, and most of the second step is one test. `tests/integration/assistant/assistantMcpKpiHistory.test.ts` arrived with PR 114 (QVR-115 KPI history agent tool, merged Nov 15) and takes 280 to 351 s by itself, which is 48 to 57% of the suite's test time. The suite runs one file at a time because vitest's default worker count on the 2-vCPU private-repo runner is 1. No pool setting in our config causes it.

Proposed default for open question (a): shrink that test first (a QVR-115 follow-up, not this card), then **option A, `vitest --shard`, with N = 2**. Each shard gets its own MySQL and has file parallelism explicitly off. Shards collect coverage but do not enforce it. A merge job named `API integration tests` enforces the 90% assistant floor and the Noah ES per-file thresholds on the merged result. Option B cannot balance, because one category is 71% of the time. Option C is specified below in case Mark picks it, but it needs QVR-103 first and gains little on 2 vCPUs.

## Slice 0: findings

### Why the files run one at a time

- **No pool or parallelism settings.** [`apps/api/vitest.integration.config.ts`](apps/api/vitest.integration.config.ts) sets `globalSetup` (line 114), `setupFiles`, the include list (lines 116-147), `testTimeout` (line 148), `hookTimeout` (line 151) and coverage (lines 152-172). It has no `pool`, `poolOptions`, `maxWorkers`, `fileParallelism` or `sequence` key. The only `fileParallelism: false` in the repo is `infra/ops/sanitize/vitest.integration.config.ts` line 6, which is a different job.
- **Vitest 3.2.4 defaults to `cpus - 1` workers.** The installed source uses `Math.max(numCpus - 1, 1)` in run mode (`apps/api/node_modules/vitest/dist/chunks/coverage.DL5VHqXY.js` lines 2609-2610). The default pool is `forks`, with each file in its own child process.
- **The runner has 2 vCPUs (inferred).** The job uses `runs-on: ubuntu-latest` ([`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) line 117). The repository is private, and GitHub's standard Linux runner for private repositories has 2 vCPUs, which gives **one worker**. The card's "the runner has 4 vCPUs" applies to public repositories. The job never prints `nproc`, so Slice 1 adds that step to confirm.
- **The timing evidence matches one worker.** Vitest's summary phases are summed across files. On one worker they come out close to wall time, and they do in every sampled run: about 122 s against a 141 s wall on Nov 10 (run 42898100878), and about 762 s against 822 s on Nov 16 (run 43903634351).
- **The serial behaviour is an accident of runner size, not a design decision.** All files share one schema (`DB_NAME` from [`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) lines 134-140). Migrations run once in [`tests/integration/globalSetup.ts`](tests/integration/globalSetup.ts) lines 12-27. Each worker opens its own `AppDataSource` in [`tests/integration/setup.ts`](tests/integration/setup.ts) lines 14-32. If GitHub moved private repos to 4 vCPUs, three files would run in parallel against that one schema, with no config change on our side. Slice 1 makes "one file at a time per schema" explicit.
- **A MySQL named lock serializes the assistant files regardless.** `holdAssistantSettings()` in [`tests/integration/helpers/assistantSettings.ts`](tests/integration/helpers/assistantSettings.ts) lines 36-53 takes `GET_LOCK('quiver_integration_assistant_settings', 900)` from `beforeAll` to `afterAll` (released at line 75). It is called by all 16 files in `tests/integration/assistant/` and by `tests/integration/bullseye/default-chart.test.ts`, which together make up 71% of test time today. MySQL named locks are server-wide, not per schema. That matters for option C.
- **Per-file overhead is about 2.5 min.** Under v8 coverage, setup was 88 s and collect 54 s across 120 files (run 43903634351). 48 of those files are assistant/MCP unit tests that are only there for the coverage floor.

### Timings (measured)

I pulled every `ci-pr` run since Nov 1 that included the integration job (306 runs) from the Actions jobs API. I then parsed per-file durations from the default vitest reporter in 9 job logs. Only file names, test counts, durations and run IDs were kept.

| Window | Green runs | Integration p50 / p90 | `validate` (green) p50 / p90 |
| -- | -- | -- | -- |
| Nov 1-10 | 121 | 4.0 / 5.7 min | 14.1 / 15.3 min |
| Nov 11 | 33 | 5.2 / 5.8 min | 15.0 / 15.8 min |
| Nov 12-14 | 26 | 8.0 / 9.1 min | 13.4 / 16.5 min |
| Nov 15-16, branches containing PR 114 | 9 | 15.3 min p50 | 11.0 min p50 |

Latest green runs. "Test step" is the `Combined unit and MySQL coverage` step. The job adds 1.1 to 1.6 min of setup before it.

| Run | Date (UTC) | Job | Test step | Vitest wall | `validate` |
| -- | -- | -- | -- | -- | -- |
| 43762128459 | Nov 15 21:09 | 15.3 min | 14.1 min | 844 s | 11.0 min |
| 43778030374 | Nov 16 00:02 | 15.5 min | 14.3 min | 858 s | 11.0 min |
| 43781715742 | Nov 16 00:40 | 15.8 min | 14.7 min | not parsed | 13.1 min |
| 43784196296 | Nov 16 01:05 | 15.9 min | 14.4 min | 862 s | 10.6 min |
| 43887842595 | Nov 16 14:38 | 15.6 min | 14.5 min | 869 s | 11.7 min |
| 43903634351 | Nov 16 16:05 | 15.3 min | 13.7 min | 822 s | 17.1 min |
| 43915503165 | Nov 16 17:10 | 13.7 min | 12.3 min | 736 s | 10.8 min |

Every parsed run reports `Tests N passed (N)`, so the **skipped plus todo baseline is 0** for the current include set. Slice 2 enforces that baseline.

### Per-category weights (measured, summed file time)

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

Heaviest files on Nov 16: `assistantMcpKpiHistory.test.ts` 312.5 s (8 tests), `assistantIwmsWriteMcp.test.ts` 24.1 s, `assistantIwmsDeactivate.test.ts` 22.9 s, `actingOrg.test.ts` 21.9 s, `financial/practiceRollupScope.test.ts` 19.4 s, `kpiHistoryClosedPractice.integration.test.ts` 12.1 s, `assistantIwmsParityDenials.test.ts` 12.0 s, `questionnaires/composite.api.integration.test.ts` 11.0 s. Every other file is under 10 s.

### What changed between Nov 11 and Nov 16

1. **Nov 11, about +1 min.** PR 70 (QVR-111 KPI history table, merge `c4aae776`) added 10 analytics files and the 831-line `tests/integration/helpers/rollupWorld.ts` world builder. It also raised `hookTimeout` to 120 s. PRs 98 (`a21a139c`) and 110 (`b4cc77d4`) added one file each.
2. **Nov 12, to about 8 min.** PR 87 (agent-operable Quiver rollup, merge `bb7884c8`) added 11 assistant DB files (about 8,700 lines), the named-lock helper, and `helpers/assistantConnect.ts`. It added org/ops scope `apps/api` files to the include list (1 to 9 in the sampled runs), and extended `ASSISTANT_COVERAGE_FILES`, which brought in about 25 more unit files. File count went from 49 to 111. The lock helper's commits are dated Nov 3-5, but they were on the rollup branch until Nov 12. PR 111 (`feda0900`) added `consent.api.integration.test.ts` on Nov 13.
3. **Nov 15, to about 15 min.** PR 114 (QVR-115, merge `4a79f05f`) added `assistantMcpKpiHistory.test.ts` (961 lines) and changed `rollupWorld.ts` (44 lines). Branch evidence: on Nov 15 the QVR-115 branch ran at 13.9 to 15.3 min while the QVR-167 branch ran at 8.3 to 9.0 min, and QVR-167 jumped to 13.1 to 15.9 min right after merging master post-PR 114. One test in the file, "pages a deep tree inside the caps and records the slowest breakdown page" (lines 521-639), takes 280 to 351 s in six runs. It pages `get_kpi_history` over MCP for 4 combinations of `months` and `includeCurrentMonth` (up to 200 pages each, lines 577-610), then walks a 240-month history to the end (up to 800 pages, line 616). Its own timeout is `480_000` ms (line 639), of which it uses 58 to 73%. Its worst page is 3.4 to 4.4 s against an 8 s per-page assertion (line 591).

Hypotheses, not confirmed: the same files got 10-35% slower between Nov 13 and Nov 16 (for example `actingOrg` 16.7 to 21.9 s). That could be runner variance or the PR 114 `rollupWorld.ts` change. The `ubuntu-latest` image move to 26.04 noted in PR 70 does not line up with the steps. Coverage mode is not a cause, since it has been on since PR 57 (Oct 20).

### Database-gated files that the integration config does not select

I ran the card's content rule over all 875 `*.test.ts` files in the repo, outside `node_modules` and the sanitize package's own `*.integration.test.ts` suite. A file counts as database-gated if it mentions `QUIVER_INTEGRATION_DB`, `integrationDbGuard`, `isIntegrationDbEnabled`, `describeDb` or `integrationEnabled`, or calls `AppDataSource.initialize(`. 85 files match. I compared them with `vitest list --config vitest.integration.config.ts --filesOnly --json`, which selects 120 files with `ASSISTANT_COVERAGE=1` and 72 without.

**Not selected (14), matching the card exactly:**

| File | Signals | QVR-85 item |
| -- | -- | -- |
| `apps/api/src/__tests__/users/users.api.integration.test.ts` | flag, `AppDataSource.initialize` | 3 |
| `apps/api/src/__tests__/opsScope/opsPortfolioScoping.api.integration.test.ts` | flag, initialize | 2 |
| `apps/api/src/__tests__/operatingUnits/operatingUnits.api.integration.test.ts` | flag, initialize | 7 |
| `apps/api/src/__tests__/orgProfile/orgProfile.api.integration.test.ts` | flag, initialize | 8 |
| `apps/api/src/__tests__/locationTags/locationTags.api.integration.test.ts` | flag, initialize | 9 |
| `apps/api/src/__tests__/locations/locations.api.integration.test.ts` | flag, initialize | 12 |
| `apps/api/src/__tests__/migrations/retireFranchiseAndBuyingGroup.integration.test.ts` | flag, initialize | 13 |
| `apps/api/src/__tests__/operatingUnits/groupMembershipCascade.integration.test.ts` | flag, initialize | 14 |
| `apps/api/src/__tests__/orgs/practiceGroupFlip.integration.test.ts` | flag, initialize | 15 |
| `apps/api/src/__tests__/entities/entity.integration.test.ts` | flag, initialize | 16 |
| `apps/api/src/__tests__/cdr/ehrLists.api.test.ts` | flag, initialize | 17 |
| `apps/api/src/__tests__/cdr/ehrUsers.api.test.ts` | flag, initialize | 18 |
| `apps/api/src/__tests__/auth/authRateLimit.test.ts` | flag only (stubs it) | not in QVR-85 |
| `apps/api/src/__tests__/support/integrationDbGuard.test.ts` | flag, guard (stubs it) | not in QVR-85 |

`apps/api/src/middleware/__tests__/assistantBearer.test.ts` stubs the flag with `vi.stubEnv` (line 443). It is selected only on the `ASSISTANT_COVERAGE=1` branch, because it is an assistant coverage unit file. All 12 database files gate on `QUIVER_INTEGRATION_DB === '1'` with a private `describeOrSkip`, and the unit job collects them through `apps/api/vitest.config.ts` line 29. So they skip there and **never run against MySQL anywhere in CI**.

Every one of the 12 also calls `runMigrations()` itself (for example `users.api.integration.test.ts` line 203, `retireFranchiseAndBuyingGroup.integration.test.ts` line 19). That breaks the card's rule that migrations run once per shard database in `globalSetup`, never concurrently against one schema. So including any of them unchanged would break Requirement 2. Fixing that is QVR-85 AC6.

### Option comparison

| Option | Helps | Blocks or costs |
| -- | -- | -- |
| A, `--shard`, N = 2 | Union is automatic, each shard has its own MySQL and both CPUs, per-file overhead halves, minimal maintenance | About 1.5 min more setup and a merge job. Splits by file, so the KPI file sets a floor of about 5 min plus setup until it is shrunk. |
| B, category jobs | Readable failure names | Assistant is 71% and one file is 52%, so categories cannot balance without hand-splitting assistant. Needs a catch-all shard. |
| C, a database per worker in one job | No extra jobs or billed setup, one coverage report | 2 vCPUs leave little room for a second worker next to MySQL and the app under test. Needs QVR-103 first, safe-name per-worker schemas migrated one at a time, and a per-schema lock name. The KPI test's 8 s per-page assertion could flake under CPU contention. |

The card's Slice 0 acceptance check needs the per-category weight table above (met, from real durations) and a written choice of option and N. The proposed choice is **A, N = 2**, with Mark deciding under (a). The card's other Slice 0 item, a vitest `json`/`junit` artifact on 5 or more green runs, needs a workflow edit that is not approved. The 9 log-parsed runs are a substitute, and the artifact lands with Slice 1.

## Slice 1: parallel shards, isolated databases, merged coverage

### Design (option A, N = 2)

**Shard jobs.** A `strategy.matrix.shard: [1, 2]` job named `API integration shard ${{ matrix.shard }}/2`. The name must differ from `API integration tests`, so no shard can satisfy the required check.

- Each shard keeps today's job-level plan-only `if:`, the classification step, its own `mysql:8.4` service container, and exactly today's env block ([`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) lines 134-140).
- Each shard runs `pnpm test:integration --shard=${{ matrix.shard }}/2 --reporter=blob --reporter=json --reporter=default` with `ASSISTANT_COVERAGE=1`, a shard-specific `ASSISTANT_COVERAGE_DIR`, and **`QUIVER_INTEGRATION_SHARD=1`**.
- Migrations run once per shard in that shard's `globalSetup`, against its own server. The named lock is also per shard, because each shard has its own MySQL server.
- The first step prints `nproc`.

**Explicit shard flag.** In [`apps/api/vitest.integration.config.ts`](apps/api/vitest.integration.config.ts), `QUIVER_INTEGRATION_SHARD=1` does two things:

- It **turns off coverage thresholds**: the Noah ES `noahEsCertThresholds` (lines 97-100, applied at lines 159-162) and `perFile`. Coverage collection stays on, with the `json` reporter writing `coverage-final.json`.
- It sets **`fileParallelism: false`**, so a shard never runs two files against its one schema, whatever the runner's CPU count.

Without the flag, the config behaves exactly as today. So a local `pnpm test:integration` and the merge step still enforce thresholds.

**Merge job, named `API integration tests`.** It runs `needs: [changes, integration-shard]` with `if: always()`. Its steps, in order:

1. **Require a valid path classification.** Same step as today. It is red if `changes` failed or `plan_only` is not `true`/`false`.
2. **Designed skip, explicit step.** If `needs.changes.outputs.plan_only == 'true'`, print "Plan-only or research-only PR; API integration not affected" and pass. Every later step is gated off. This follows the Terraform jobs' pattern ([`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) lines 218-221). The classifier sets `plan_only=true` for both `.cursor/plans/**.md` and `docs/research/**.md` (`.github/scripts/classify-pr-paths.sh` lines 12-13 and 120), so plan-only and research-only share this path. When QVR-157's classifier lands, its designed-skip flag is added to this same step.
3. **Every shard succeeded.** Otherwise, fail unless `needs.integration-shard.result == 'success'`. A matrix reports a single combined result, so one failed, cancelled or skipped shard makes it non-success.
4. **Exactly N artifacts.** Download the shard artifacts and fail unless exactly 2 blob reports and 2 `coverage-final.json` files arrived.
5. **Merge and enforce coverage.** Run `vitest --merge-reports --config vitest.integration.config.ts --coverage` with `ASSISTANT_COVERAGE=1` and without the shard flag. Thresholds are on, so the **Noah ES per-file thresholds are enforced on the merged coverage**. Then run `checkAssistantCoverage.ts` with **both** shard coverage files plus the output path. The script already accepts several inputs and merges them (`apps/api/scripts/checkAssistantCoverage.ts` lines 77-85), and its 90% branch floor is at line 97. Upload `assistant-coverage` as today.

The merge job needs `pnpm install` and the `turbo run build --filter=@quiver/api^...` step, because coverage remapping resolves workspace packages from `dist`. It does not need MySQL.

**Coverage path keys.** `checkAssistantCoverage.ts` merges by full file path (line 21) and then matches required modules by suffix (line 89). If two shards reported different absolute paths for one file, the merge would keep two entries and read only the first. GitHub-hosted jobs in one repo all check out to the same `$GITHUB_WORKSPACE`, so keys match today. The merge step still asserts that every key starts with `$GITHUB_WORKSPACE`, and normalises to repo-relative paths if that ever changes.

**Option C, only if Mark picks it under (a).** Each vitest worker gets a database named `quiver_integration_w<VITEST_POOL_ID>`, which passes the safe-name guard (`apps/api/src/__tests__/support/integrationDbGuard.ts` line 36). `globalSetup` creates and migrates these databases **one at a time** before the workers start. `setup.ts` points `AppDataSource` at the worker's database before `initialize()`. That is needed because `data-source.ts` reads `DB_NAME` when the module loads (lines 276-286), so it needs `setOptions`. The assistant lock name gains the schema name. No fixed listen ports are shared: today the only listener in the tests is `srv.listen(0, ...)` in `apps/api/src/__tests__/cognito/tokenVerifier.test.ts` line 136, and supertest uses ephemeral ports. **QVR-103 ships before option C.**

**Permissions and artifacts.** Shard, merge and aggregate jobs each declare `permissions: contents: read`, on top of the workflow-level block at lines 3-4. They have no `secrets.*`, no environment, and no `id-token`. DB credentials stay the throwaway service-container values. Artifacts are blob reports, the per-file JSON report and `coverage-final.json`, with `retention-days: 3`. The merge job uses `actions/download-artifact@v4`, which is not on the W91 action allowlist in `.github/scripts/classify-pr-paths.test.sh` lines 291-292. Adding it is a CI-hardening change and needs Blackhat review. Before the first merge, inspect one blob for env content (search for env variable names, without printing values).

**Required checks.** The merge job keeps the exact name `API integration tests`, so a ruleset that requires it needs no change. Whether to keep that name or report into QVR-157's `ci-gate` is open question (c). Mark alone changes rulesets and required checks, and required checks do not change as part of this card.

### Acceptance criteria

- [ ] N = 2 shard jobs run in parallel. Each has its own MySQL service and today's env block. Migrations run once per shard in `globalSetup`.
- [ ] Shard runs set `QUIVER_INTEGRATION_SHARD=1`, which turns off coverage thresholds and sets `fileParallelism: false`. Shards still collect coverage with `ASSISTANT_COVERAGE=1`.
- [ ] Only the merge job enforces coverage: the Noah ES per-file thresholds through `vitest --merge-reports --coverage`, and the assistant 90% floor through `checkAssistantCoverage.ts` called with both shard coverage files.
- [ ] Coverage keys are checked to share one root, and normalised if not.
- [ ] Shard, merge and aggregate jobs have `contents: read`, no secrets and no `id-token`. Artifacts have short retention and no env dumps.
- [ ] Per-file durations upload as an artifact on every shard (file names, test counts and durations only).
- [ ] If option C is chosen: QVR-103 is merged first, per-worker databases pass the safe-name guard, they are created and migrated one at a time, and no fixed port is shared.

**Accept when** a green PR run shows 2 shard jobs plus the merge job, and all of these hold:

- The merged coverage report has the same file set as a single-job baseline run on the same commit.
- Merged branch % equals that baseline, per assistant module and per Noah ES file.
- On a scratch branch, removing one Noah ES cert test turns the merged gate red, and separately, removing one assistant branch test does too.
- The integration path (slowest shard plus merge) is at or below the target in "Expected savings" over 5 or more green runs.

### Test plan

- Baseline: one single-job run (no shard flag) and one sharded run on the same commit. Diff `coverage-final.json` keys and per-file branch totals, and record the counts in the PR.
- Negative coverage tests: the two scratch-branch removals above. Confirm that the shards stay green, which proves thresholds are off there, and that the merge job goes red.
- Confirm `fileParallelism: false` in the shard config output, and `nproc` in the shard log.
- Run each shard once with `--sequence.shuffle` to surface order dependence.
- Inspect one downloaded blob for env variable names.

## Slice 2: no file silently skipped, permanent include check, aggregate semantics

### Union check (merge job)

Before merging, the merge job runs `vitest list --config vitest.integration.config.ts --filesOnly --json` with `ASSISTANT_COVERAGE=1` and today's env block. That gives the expected list (120 files today). A small unit-tested script in `apps/api/scripts/` compares it with the files in the two shard JSON reports. It fails, naming the file or shard, when:

- a listed file is missing;
- a file appears twice;
- a reported file is not on the list;
- a shard ran 0 tests;
- skipped plus todo tests total more than the recorded baseline, which is **0** (measured above). That also covers 0 in the QVR-85 scope and denial suites.

The merged file count must equal the listed count. Under option A, a new file in the include set lands in a shard automatically, and this check proves it.

### Include-list reconcile

Each of the 14 files above is included or excluded with a reason. The exclusion list lives next to the integration config as a typed module, for example `apps/api/integrationExclusions.ts`, with `{ file, reason }` entries.

| File | Decision | Reason |
| -- | -- | -- |
| The 12 database files (QVR-85 items 2, 3, 7, 8, 9, 12-18) | Exclude, for now | "QVR-85 item N: runs its own `runMigrations()` and private `describeOrSkip`; including it unchanged breaks the migrate-once-per-shard rule. QVR-85 moves it to `describeDb`, drops the migration, and adds it to the integration path list." For `entity.integration.test.ts`, add: "the in-memory block moves to `entity.unit.test.ts` first." |
| `authRateLimit.test.ts`, `integrationDbGuard.test.ts`, `assistantBearer.test.ts` | Exclude | "env stub, no DB" (each only sets or unsets the flag) |

If QVR-85 lands before Slice 2, those 12 entries become includes read from QVR-85's `integrationPathList.json`, and nothing is excluded except the three stubs. A file may not be both included and excluded. QVR-85 must delete each exclusion entry as it includes the file, and the check enforces that.

### Permanent content-based check

A unit test (in `validate`) or a script (in the merge job) runs the content rule above over every `*.test.ts` in the repo, outside `node_modules` and the sanitize package's `*.integration.test.ts`. A file is database-gated if it mentions `QUIVER_INTEGRATION_DB`, `integrationDbGuard`, `isIntegrationDbEnabled`, `describeDb` or `integrationEnabled`, or calls `AppDataSource.initialize(`. Each such file must be selected by the integration config on **both** `ASSISTANT_COVERAGE` branches (resolved the way `ac11IntegrationInclude.test.ts` already loads the config), or appear on the exclusion list with a reason. `assistantBearer.test.ts` shows why both branches matter: it is selected only with `ASSISTANT_COVERAGE=1`, so it needs its "env stub, no DB" entry.

The existing guards, `apps/api/src/__tests__/opsScope/ac11IntegrationInclude.test.ts` and `apps/api/src/__tests__/questionnaires/questionnaireIntegrationInclude.test.ts`, stay as they are. The new check asserts that their files are on the selected list and not on the exclusion list, so the three never disagree.

### Aggregate semantics

These are folded into the Slice 1 merge job:

- It is named `API integration tests`, runs with `if: always()`, and has `needs` on every shard.
- It passes only if every shard's result is `success`.
- A designed plan-only or research-only skip, and later a QVR-157 classifier-designed skip, is handled by the explicit step. The aggregate still reports and stays green, and no shard can satisfy the required name.
- A failed, cancelled or wrongly skipped shard makes it red.
- No `continue-on-error`, no retries, no quarantine. The sanitize unsigned-determination failure is unaffected.

### Acceptance criteria

- [ ] The union check runs in the merge job against `vitest list` (with `ASSISTANT_COVERAGE=1` and today's env block). It fails on a missing, duplicate or unexpected file, a 0-test shard, or skipped plus todo above 0.
- [ ] All 14 files are included or excluded with a reason, after checking QVR-85, with the reasons in the table above.
- [ ] The content-based check covers every `*.test.ts` outside `node_modules` and the sanitize integration suite, checks both include branches, and requires include or exclusion with a reason. The three stubs are listed as "env stub, no DB".
- [ ] `ac11IntegrationInclude.test.ts` and `questionnaireIntegrationInclude.test.ts` agree with the include and exclusion lists.
- [ ] The aggregate behaves as described above.

**Accept when:**

- On a scratch branch, a dummy `tests/integration/zz/dummy.test.ts` runs in exactly one shard without touching shard config.
- On a scratch branch, a new `apps/api/src/__tests__/zz/dummy.api.test.ts` with an env-gated `describe.skip` and no include entry turns CI red (BH188R-8, Bob N1).
- The union check is green on master.
- A shard forced to skip, and separately a shard cancelled by hand, makes the aggregate red.
- A plan-only push and a research-only push each show `API integration tests` reporting green through the explicit step, with the shards skipped.

### Test plan

- Unit tests for the union script with fixture lists: exact match, missing, duplicate, unexpected extra, 0-test shard, skipped above baseline.
- Unit tests for the content check: a fixture file for each signal is flagged. A stub on the exclusion list passes. A file both included and excluded fails.
- The scratch-branch CI runs listed under "Accept when". Delete the branches afterwards.

## Dependencies and ordering

- **Shrink the deep-paging test (QVR-115 follow-up card), first.** It is the biggest single saving and lowers the floor any file-level split hits. It must keep the QVR-115 AC10b proof intact, so it needs its owner, and Blackhat if the proof changes. Ways to do it: one `includeCurrentMonth` value instead of two, a shorter full walk that still crosses page boundaries, or a worst-page probe over fewer pages.
- **QVR-103 before Slice 1, and a hard prerequisite for option C.** With the `forks` pool and per-file isolation, `process.env` writes should not cross files, and separate shard jobs share no process. The leak is mostly order dependence within a file. Fixing it first makes the shuffle run in Slice 1 meaningful.
- **QVR-85 before or alongside Slice 2.** It turns the 12 exclusions into includes. It will make the job slower: an estimated +0.5 to 1 min single-job, based on comparable org/ops files at about 1 s each plus per-file overhead (a hypothesis until measured). Re-measure before considering N above 2.
- **QVR-157 sets the payoff.** After the split, `validate` is the slowest job. N above 2 only pays off after QVR-157 slice 1 or its question (d).

```mermaid
flowchart LR
  kpi[Shrink deep-paging test<br/>QVR-115 follow-up]
  q103[QVR-103 env leak]
  s1[Slice 1: 2 shards + merge job]
  q85[QVR-85 fixes 12 suites]
  s2[Slice 2: union, include check, aggregate]
  q157[QVR-157 faster validate]
  more[Revisit N above 2]
  kpi --> s1
  q103 --> s1
  s1 --> s2
  q85 --> s2
  q157 --> more
  s2 --> more
```

## Expected savings (estimates)

Inputs: test step 13.7 min (measured, run 43903634351). Per-job setup about 1.5 min (measured range 1.1 to 1.6). Merge job about 0.75 min. Imbalance 1.2 at N = 2 and 1.25 at N = 3. The deep-paging test is assumed to drop from about 290 s to about 30 s, which brings the test step to about 9.4 min. That is an assumption, not a measurement.

| Scenario | Integration path | Extra billed min per run |
| -- | -- | -- |
| Today (measured p50) | 15.3 min | none |
| Shrink deep-paging test only | about 10.5 to 11 min | about -4 (saves) |
| A, N = 2, test not shrunk | about 11.7 min | about +2.5 |
| A, N = 2, test shrunk | about 7.9 min | about +2.5 |
| A, N = 3, test shrunk | about 6.2 min | about +4 |

The `validate` caveat: a run finishes when its slowest job does. In the post-PR 114 runs, `validate` took 10.6 to 17.1 min, so any split saves roughly 0 to 4.5 min per run on the critical path, typically 1 to 2 min. N = 2 and N = 3 look the same until QVR-157 lands. GitHub rounds each job up to the minute, which is why the extra billed minutes exceed the raw setup time.

## Risks and rollback

- **The KPI file sets the floor.** Until it is shrunk, the shard that holds it stays at about 7 min or more. Vitest shards by file, not by duration.
- **The deep-paging test is near its timeout.** It uses up to 73% of its 480 s on an idle runner, and its 8 s per-page assertion could trip under contention. This is a flake risk with or without a split.
- **Merged coverage differs from the single run.** This is caught by the baseline comparison in the Slice 1 accept-when.
- **Hidden order dependence.** Mitigated by QVR-103 and the shuffle run.
- **Latent risk today.** A runner with more vCPUs would silently run parallel files on one schema. The Slice 1 shard flag closes that for shards. Until then it stays open.
- **Rollback.** Revert the workflow commit. The aggregate keeps the `API integration tests` name, so no ruleset change is needed to roll back. The Slice 2 checks are separate commits and work with N = 1.

## Open questions for Mark

These are the card's (a)-(e), left open. Each has a data-backed default, not a decision.

- **(a) Option A, B or C, or a combination?** Default: A with N = 2. B cannot balance (71% in one category). C only with QVR-103 merged and, realistically, a larger runner.
- **(b) Extra billed minutes per run.** Default: about +2.5 for N = 2. Shrinking the deep-paging test saves about 4 billed minutes, which offsets it.
- **(c) Keep the name `API integration tests` or wait for QVR-157's `ci-gate`?** Default: keep the name on the merge job, so required checks stay untouched.
- **(d) Sequencing with QVR-157.** Default: shrink the test and run Slice 1 now at N = 2. Hold N above 2 until QVR-157 slice 1 or (d).
- **(e) Master-push sharding.** Default: no change until Mark answers. API integration does not run on master push today.

## Measurement method

- Run and job timings: Actions REST API, `/actions/workflows/ci-pr.yml/runs` and `/actions/runs/{id}/attempts/{n}/jobs`, for every `ci-pr` run created since 2026-11-01.
- Per-file durations: default vitest reporter lines parsed from the job logs of runs 42898100878, 43048447880, 43504610417, 43762128459, 43778030374, 43784196296, 43887842595, 43903634351 and 43915503165. Only file names, test counts, durations and run IDs were kept.
- Branch attribution: run head branches on Nov 15, compared with the PR 114 merge time.
- Expected file list: `vitest list --config vitest.integration.config.ts --filesOnly --json`, run locally from `apps/api` with and without `ASSISTANT_COVERAGE=1`.
- Database-gated scan: the content rule above, run locally over all 875 `*.test.ts` files.
- Vitest defaults: read from the installed `vitest@3.2.4` dist.
- Not measured: `nproc` on the runner (inferred), and per-test durations beyond vitest's slow-test lines.
