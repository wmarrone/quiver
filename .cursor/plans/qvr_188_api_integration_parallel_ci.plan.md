---
name: QVR-188 API integration parallel CI
overview: Slice 0 measurements and the build plan for splitting the API integration CI job, aligned to the QVR-188 requirements as revised after review rounds R1 and R2 and to Mark's answers to open questions (a)-(e) (Nov 16). The scheme is option C (per-worker databases) inside 2 vitest shards, N = 2 (Mark via LeBron, comment ee359a74, 1:31 PM CT). QVR-103 lands first, and no wall-clock gain is claimed until QVR-157 slice 1 lands. Plan R1 fold-ins BH188P-1 through P-5 are in Slices 1 and 2. Slice 3 appends the QVR-157 unit-test split (Mark, comment 10deec4b, Nov 17) and is still plan only.
isProject: false
---

# QVR-188: split API integration tests into parallel CI jobs

Card: QVR-188. The source of truth is the card description as folded by LeBron on 2026-11-16 after review rounds R1 and R2 (Blackhat BH188R-1..8, Bob M1-M3, N1, N2). Code was checked against `master` `a00a852f`. This document is a plan plus Slice 0 measurement only. No workflow, CI, vitest config, or test file is changed by it, and Mark has not approved workflow changes. Every time figure is an **estimate** unless it is labelled as measured. Open questions (a)-(e) are resolved (Mark via LeBron, comment ee359a74, Nov 16, 2026, 1:31 PM CT). See "Resolved questions" at the end.

## Summary

The job grew from about 4 min to about 15 min in two steps, and most of the second step is one test. `tests/integration/assistant/assistantMcpKpiHistory.test.ts` arrived with PR 114 (QVR-115 KPI history agent tool, merged Nov 15) and takes 280 to 351 s by itself, which is 48 to 57% of the suite's test time. The suite runs one file at a time because vitest's default worker count on the 2-vCPU private-repo runner is 1. No pool setting in our config causes it.

What we build, per Mark's answers:

- **Scheme.** Option C, per-worker databases, inside **2 shards** (`vitest --shard=i/2`), N = 2 (Mark via LeBron, comment ee359a74, Nov 16, 2026, 1:31 PM CT). Each shard has its own MySQL service. Inside a shard, each vitest worker gets its own database, which passes the safe-name guard and is created and migrated one at a time. Option B (category jobs) is not used, because it needs manual rebalancing.
- **Coverage.** Shards collect coverage but do not enforce it. A merge job named `API integration tests` enforces the 90% assistant floor and the Noah ES per-file thresholds on the merged result. Required checks do not change, and we don't wait for QVR-157's `ci-gate`.
- **Order.** QVR-103 is fixed first. QVR-157 slice 1 (Turbo cache) lands first, or this card claims no wall-clock gain until it does. N stays at 2 (about +3 billed min per run, estimated) until N is revisited after QVR-157 slice 1. Master push does not change in this card. API integration on master push is decided with QVR-157's master gate.
- **Scope.** This card does not change the gitleaks, ingest-guard or classify jobs. They stay unconditional with no `needs` or `if`. The never-skip rules, the same-run master gate and the Actions-source required check are delivered by QVR-157. (BH188P-5) Slice 3 is a later appendix. Mark assigned QVR-157 to Thomas on Nov 17, 2026 and allowed that card to be subdivided and combined with related cards (comment 10deec4b). Slice 3 is the unit-test part of that sub-scope. It does not reopen QVR-188 (a)-(e).

## Slice 0: findings

### Why the files run one at a time

- **No pool or parallelism settings.** [`apps/api/vitest.integration.config.ts`](apps/api/vitest.integration.config.ts) sets `globalSetup` (line 114), `setupFiles`, the include list (lines 116-147), `testTimeout` (line 148), `hookTimeout` (line 151) and coverage (lines 152-172). It has no `pool`, `poolOptions`, `maxWorkers`, `fileParallelism` or `sequence` key. The only `fileParallelism: false` in the repo is `infra/ops/sanitize/vitest.integration.config.ts` line 6, which is a different job.
- **Vitest 3.2.4 defaults to `cpus - 1` workers.** The installed source uses `Math.max(numCpus - 1, 1)` in run mode (`apps/api/node_modules/vitest/dist/chunks/coverage.DL5VHqXY.js` lines 2609-2610). The default pool is `forks`, with each file in its own child process.
- **The runner has 2 vCPUs (inferred).** The job uses `runs-on: ubuntu-latest` ([`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) line 117). The repository is private, and GitHub's standard Linux runner for private repositories has 2 vCPUs, which gives **one worker**. The card's "the runner has 4 vCPUs" applies to public repositories. The job never prints `nproc`, so Slice 1 adds that step to confirm.
- **The timing evidence matches one worker.** Vitest's summary phases are summed across files. On one worker they come out close to wall time, and they do in every sampled run: about 122 s against a 141 s wall on Nov 10 (run 42898100878), and about 762 s against 822 s on Nov 16 (run 43903634351).
- **The serial behaviour is an accident of runner size, not a design decision.** All files share one schema (`DB_NAME` from [`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) lines 134-140). Migrations run once in [`tests/integration/globalSetup.ts`](tests/integration/globalSetup.ts) lines 12-27. Each worker opens its own `AppDataSource` in [`tests/integration/setup.ts`](tests/integration/setup.ts) lines 14-32. If GitHub moved private repos to 4 vCPUs, three files would run in parallel against that one schema, with no config change on our side. Slice 1 gives every worker its own schema, so that can't happen.
- **A MySQL named lock serializes the assistant files regardless.** `holdAssistantSettings()` in [`tests/integration/helpers/assistantSettings.ts`](tests/integration/helpers/assistantSettings.ts) lines 36-53 takes `GET_LOCK('quiver_integration_assistant_settings', 900)` from `beforeAll` to `afterAll` (released at line 75). It is called by all 16 files in `tests/integration/assistant/` and by `tests/integration/bullseye/default-chart.test.ts`, which together make up 71% of test time today. MySQL named locks are server-wide, not per schema, so under per-worker databases the lock name must include the schema name (Slice 1).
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

I ran the card's content rule over all 875 `*.test.ts` files in the repo, outside `node_modules` and the sanitize package's own `*.integration.test.ts` suite. Detection is by content, not by file name. A file counts as database-gated if it reads `QUIVER_INTEGRATION_DB` directly or via its helpers (`integrationDbGuard`, `isIntegrationDbEnabled`, `describeDb`, `integrationEnabled`), or initialises `AppDataSource` (`AppDataSource.initialize(`). 85 files match. I compared them with `vitest list --config vitest.integration.config.ts --filesOnly --json`, which selects 120 files with `ASSISTANT_COVERAGE=1` and 72 without. The permanent check uses the CI include branch only (`ASSISTANT_COVERAGE=1`, 120 files). The 72-file list is a Slice 0 measurement and is not a second gate (LeBron plan R1 PM call, comment 54d31a02, Nov 16, 2026). This 85-file count uses the R2 signals on `*.test.ts` only. BH188P-4 widens the permanent check (Slice 2) and was not part of this count.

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

`apps/api/src/middleware/__tests__/assistantBearer.test.ts` stubs the flag with `vi.stubEnv` (line 443). The integration config already selects it on the CI include branch (`ASSISTANT_COVERAGE=1`, `vitest.integration.config.ts` line 56), because it is an assistant coverage unit file. It stays selected and off the exclusion list. The 12 database files gate on `QUIVER_INTEGRATION_DB === '1'` with a private `describeOrSkip`, and the unit job collects them through `apps/api/vitest.config.ts` line 29. So they skip there and **never run against MySQL anywhere in CI**.

Every one of the 12 also calls `runMigrations()` itself (for example `users.api.integration.test.ts` line 203, `retireFranchiseAndBuyingGroup.integration.test.ts` line 19). That breaks the card's rule that migrations run once per shard database in `globalSetup`, never concurrently against one schema. So including any of them unchanged would break Requirement 2. Fixing that is QVR-85 AC6.

### Chosen scheme and N

Mark's ruling via LeBron, Nov 16, 2026, 1:31 PM CT (comment ee359a74) is option C, per-worker databases, inside 2 vitest shards, with N = 2. Databases are safe-name guarded, created and migrated one at a time, and the QVR-103 env leak is fixed first. Option B category jobs are not used, because they need manual rebalancing. The data agrees with a small N: assistant is 71% of the time and one file is 52%. N = 2 holds until `validate` gets faster, and is revisited after QVR-157 slice 1.

The card's Slice 0 acceptance check needs the per-category weight table above (met, from real durations) and a written choice of option and N (met, above). The card's other Slice 0 item, a vitest `json`/`junit` artifact on 5 or more green runs, needs a workflow edit that is not approved. The log-parsed runs stand in for it, and the artifact lands with Slice 1.

### Re-measurement (Nov 16, 2026)

Parsed again from the default reporter in eight green integration logs: Nov 11 run 43048447880 (job 4.1 min, 48 files), Nov 13 run 43504610417 (job 9.1 min, 111 files), and six Nov 16 runs (120 or 121 files, jobs 13.4 to 15.6 min). The top 20, totals, growth commits, and the Slice 1 note are in [qvr_188_slice0_measurement.md](qvr_188_slice0_measurement.md). On the latest 120-file run (43936293420) `assistantMcpKpiHistory.test.ts` is 299 s of 519 s summed file time, and the deep-paging test inside it is 280 s. Zero file overlaps in every parsed log. This does not change Slice 1: option C inside 2 shards, N = 2. No `json` or `junit` artifact was added.

## Slice 1: parallel shards, isolated databases, merged coverage

### Design (option C inside 2 vitest shards)

**Shard jobs.** A `strategy.matrix.shard: [1, 2]` job named `API integration shard ${{ matrix.shard }}/2`. The name must differ from `API integration tests`, so no shard can satisfy the required check.

- Each shard keeps today's job-level plan-only `if:`, the classification step, its own `mysql:8.4` service container, and exactly today's env block ([`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) lines 134-140).
- Each shard runs `pnpm test:integration --shard=${{ matrix.shard }}/2 --reporter=blob --reporter=json --reporter=default` with `ASSISTANT_COVERAGE=1`, a shard-specific `ASSISTANT_COVERAGE_DIR`, and **`QUIVER_INTEGRATION_SHARD=1`**.
- Each shard's own MySQL server holds that shard's per-worker databases (below). No shard can reach another shard's server.
- The first step prints `nproc`.

**Per-worker databases inside a shard (option C).** N stays 2 shards. Inside each shard, `INTEGRATION_WORKERS` is the worker count. Slice 1 starts that count at 2, matching the vCPU count, so the per-worker databases actually run in parallel. Vitest's default would give 1 worker on a 2-vCPU runner, and then per-worker databases would add nothing.

- **Names.** Worker `k` (vitest's `VITEST_POOL_ID`, 1 to `INTEGRATION_WORKERS`) uses the database `quiver_integration_w<k>`. Every name passes the safe-name guard (`apps/api/src/__tests__/support/integrationDbGuard.ts` line 36, which requires `test` or `integration` in the name). The shard's `DB_NAME` from today's env block is the prefix. Names repeat across shards, which is safe because each shard has its own server.
- **Create and migrate one at a time.** [`tests/integration/globalSetup.ts`](tests/integration/globalSetup.ts) runs in the main process before any worker starts. For `k = 1..INTEGRATION_WORKERS` it does the following, **sequentially**: check the name with `assertIntegrationDbSafe`, `CREATE DATABASE` (fail if it already exists, never reuse one), open a data source on it, `runMigrations()`, close. No two migrations ever run at the same time, on one schema or across schemas. That keeps today's rule from lines 7-11 ("parallel runMigrations() against an empty database collide").
- **Point the worker at its database before anything loads.** A new first entry in `setupFiles`, before `tests/integration/setup.ts`, sets `process.env.DB_NAME` from `VITEST_POOL_ID`. Under `QUIVER_INTEGRATION_SHARD=1`, the DB-name setup file throws if `INTEGRATION_WORKERS` is unset, or if `VITEST_POOL_ID` is missing, non-numeric or outside 1..`INTEGRATION_WORKERS`. It never falls back to the shard's base `DB_NAME`. After `AppDataSource.initialize()`, setup asserts that `SELECT DATABASE()` equals the worker's database. The shard config pins `pool: 'forks'` and `isolate: true`, and a config test asserts both (BH188P-2). It has to run first for three reasons:
  - `data-source.ts` reads `DB_NAME` when the module loads (lines 276-286).
  - `assertIntegrationDbSafe()` reads it in `setup.ts`.
  - `tests/integration/questionnaires/consent.api.integration.test.ts` line 305 reads `process.env.DB_NAME` directly.

  With the `forks` pool, each file starts in a fresh child process, so the env is set before `AppDataSource` is imported. Queries that use `DATABASE()` (for example `revenueParity.test.ts` line 168, `definitionVersion.test.ts` line 61) follow automatically.
- **Per-schema lock.** `LOCK_NAME` in `tests/integration/helpers/assistantSettings.ts` (line 26) gains the schema name. Assistant settings are rows in each worker's own database, so files in different workers no longer share them, and files in the same worker still run one after another.
- **Server-scoped MySQL objects (BH188P-1).** Any server-scoped MySQL object a test creates (named locks, users and grants, global variables) includes the worker's schema name or is used by exactly one file. A source check flags `GET_LOCK(`, `CREATE USER`, `GRANT ` and `SET GLOBAL` in integration files that don't build the name from `DB_NAME`. The known case is `tests/integration/questionnaires/consent.api.integration.test.ts` lines 305-334, which drops and creates a fixed-name purge user. It is safe today because one file does it.
- **No shared ports.** No fixed listen ports are shared across workers. Today the only listener in the tests is `srv.listen(0, ...)` in `apps/api/src/__tests__/cognito/tokenVerifier.test.ts` line 136, and supertest uses ephemeral ports. `API_PUBLIC_BASE_URL` in `tests/integration/helpers/integrationEnv.ts` is a string the app reads; nothing binds that port. Slice 1 adds a source check that integration files never `listen()` on a non-zero port.
- **QVR-103 first.** QVR-103 is merged before this ships, as Mark requires.

**Explicit shard flag.** In [`apps/api/vitest.integration.config.ts`](apps/api/vitest.integration.config.ts), `QUIVER_INTEGRATION_SHARD=1` does two things:

- It **turns off coverage thresholds**: the Noah ES `noahEsCertThresholds` (lines 97-100, applied at lines 159-162) and `perFile`. Coverage collection stays on, with the `json` reporter writing `coverage-final.json`.
- It **turns on per-worker databases**: it sets `maxWorkers` to `INTEGRATION_WORKERS`, pins `pool: 'forks'` and `isolate: true`, and uses the `globalSetup`/`setupFiles` behaviour above.

Without the flag, the config keeps today's single schema with thresholds on, so a local `pnpm test:integration` and the merge step still enforce thresholds. The one difference from today: without the flag the config also sets `fileParallelism: false`. Otherwise a runner with more CPUs would run parallel files against that one schema, and the card forbids that.

**Merge job, named `API integration tests`.** It runs `needs: [changes, integration-shard]` with `if: always()`. Its steps, in order:

1. **Require a valid path classification.** Same step as today. It is red if `changes` failed or `plan_only` is not `true`/`false`.
2. **Designed skip, explicit step.** If `needs.changes.outputs.plan_only == 'true'`, print "Plan-only or research-only PR; API integration not affected" and pass. Every later step is gated off. This follows the Terraform jobs' pattern ([`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) lines 218-221). Today `API integration tests` is skipped at job level. This explicit step is the change this card makes (BH188P-5). The classifier sets `plan_only=true` for both `.cursor/plans/**.md` and `docs/research/**.md` (`.github/scripts/classify-pr-paths.sh` lines 12-13 and 120), so plan-only and research-only share this path. When QVR-157's classifier lands, its designed-skip flag is added to this same step.
3. **Every shard succeeded.** Otherwise, fail unless `needs.integration-shard.result == 'success'`. A matrix reports a single combined result, so one failed, cancelled or skipped shard makes it non-success.
4. **Exactly N artifacts.** Download the shard artifacts and fail unless exactly 2 blob reports and 2 `coverage-final.json` files arrived.
5. **Merge and enforce coverage.** Run `vitest --merge-reports --config vitest.integration.config.ts --coverage` with `ASSISTANT_COVERAGE=1` and without the shard flag. Thresholds are on, so the **Noah ES per-file thresholds are enforced on the merged coverage**. Then run `checkAssistantCoverage.ts` with **both** shard coverage files plus the output path. The script already accepts several inputs and merges them (`apps/api/scripts/checkAssistantCoverage.ts` lines 77-85), and its 90% branch floor is at line 97. Upload `assistant-coverage` as today.

The merge job needs `pnpm install` and the `turbo run build --filter=@quiver/api^...` step, because coverage remapping resolves workspace packages from `dist`. It does not need MySQL.

**Coverage path keys.** `checkAssistantCoverage.ts` merges by full file path and then matches required modules by suffix. If two shards reported different absolute paths for one file, the merge would keep two entries and read only the first. GitHub-hosted jobs in one repo all check out to the same `$GITHUB_WORKSPACE`, so keys match today. The merge step still asserts that every key starts with `$GITHUB_WORKSPACE`, and normalises to repo-relative paths if that ever changes.

**Coverage merge.** Each shard converts V8 coverage to Istanbul on its own, and V8 numbers branches in the order that process saw them. Adding those counts by id mixes different branches, so a merged report disagreed with a single unsharded run on branch totals even when the file list matched. The assistant floor now merges with `istanbul-lib-coverage`, which matches branches by source location. `vitest --merge-reports` already merges that way. A full local compare of one unsharded run against two shards, on the Noah certification files plus every included source file those runs report, matched per-file statement, branch, function, and line totals.

**Noah ES negative coverage: known limitation, deferred.** V8 drops uncalled functions in a file that is still loaded, so they leave the branch map instead of counting as uncovered. Removing the `parseNoahReferenceIds` test left the file loaded through `parseNoahTransmission`, and the gate stayed green. `coverage.all` does not catch that. It only adds files that no test loads. AST remapping keeps the uncalled branches (that file fell to 0 of 31 when the test was skipped, and the gate went red). On a full 905-test run it also counts implicit else and optional branches and puts five files under the 90% floor: `noahDeletedRead.ts` 82/100, `composedGet.ts` 16/20, `assistantWriteIdempotency.ts` 31/38, `kpiHistoryCursor.ts` 10/12, `typeormAssistantStore.ts` 40/47. Thomas kept AST remapping off in this card. The floors are not lowered. Enabling AST remapping and adding tests for those five files is a follow-up card. This negative proof is a known limitation, deferred, not a failed proof. A plan-only edit on this branch still runs full CI, because the pull request also contains code.

**Cancelled shards.** GitHub has no per-job cancel. A skipped or cancelled shard is caught by the "Require exactly N shard reports" check, because that shard does not upload a blob report and a coverage file.

**Permissions and artifacts.** Shard, merge and aggregate jobs each declare `permissions: contents: read`, on top of the workflow-level block at lines 3-4. They have no `secrets.*`, no environment, and no `id-token`. DB credentials stay the throwaway service-container values. Artifacts are blob reports, the per-file JSON report and `coverage-final.json`, with `retention-days: 3`. `actions/upload-artifact` and `actions/download-artifact` are pinned to a full commit SHA, as the gitleaks and ingest-guard jobs pin checkout. Download is same-run only: no `run-id` or `github-token` inputs, and explicit shard artifact names or a pattern. Upload paths are limited to the report and coverage directories, with no hidden files. The W91 self-test (`.github/scripts/classify-pr-paths.test.sh`) is updated in the same change. (BH188P-3) Before the first merge, inspect one blob for env content (search for env variable names, without printing values).

**Required checks.** The merge job keeps the exact name `API integration tests` (Mark's answer to (c)), so required checks do not change, and this card does not wait for QVR-157's `ci-gate`. Mark alone changes rulesets and required checks.

**Master push.** No change in this card (Mark's answer to (e)). API integration on master push is decided with QVR-157's master gate.

**Out of this card (BH188P-5).** This card does not change the gitleaks, ingest-guard or classify jobs. They stay unconditional with no `needs` or `if`. The never-skip rules, the same-run master gate and the Actions-source required check are delivered by QVR-157.

### Acceptance criteria

- [ ] QVR-103 is merged before this slice ships.
- [ ] N = 2 shard jobs run in parallel. Each has its own MySQL service and today's env block.
- [ ] Inside each shard, every worker uses its own database `quiver_integration_w<k>`. Each name passes the safe-name guard. The databases are created fresh (never reused) and migrated one at a time in `globalSetup` before any worker starts, and are never shared. No two files ever run in parallel against one schema.
- [ ] `process.env.DB_NAME` is the worker's database before `AppDataSource` loads. The assistant settings lock name includes the schema name. No integration file listens on a fixed port.
- [ ] Any server-scoped MySQL object a test creates (named locks, users and grants, global variables) includes the worker's schema name or is used by exactly one file. A source check flags `GET_LOCK(`, `CREATE USER`, `GRANT ` and `SET GLOBAL` in integration files that don't build the name from `DB_NAME`. (BH188P-1)
- [ ] Under `QUIVER_INTEGRATION_SHARD=1`, the DB-name setup file throws if `INTEGRATION_WORKERS` is unset, or if `VITEST_POOL_ID` is missing, non-numeric or outside 1..`INTEGRATION_WORKERS`. It never falls back to the shard's base `DB_NAME`. After `AppDataSource.initialize()`, setup asserts that `SELECT DATABASE()` equals the worker's database. The shard config pins `pool: 'forks'` and `isolate: true`, and a config test asserts both. (BH188P-2)
- [ ] Shard runs set `QUIVER_INTEGRATION_SHARD=1`, which turns off coverage thresholds and turns on per-worker databases with an explicit worker count. Shards still collect coverage with `ASSISTANT_COVERAGE=1`. Without the flag, `fileParallelism` is `false`.
- [ ] Only the merge job enforces coverage: the Noah ES per-file thresholds through `vitest --merge-reports --coverage`, and the assistant 90% floor through `checkAssistantCoverage.ts` called with both shard coverage files.
- [ ] Coverage keys are checked to share one root, and normalised if not.
- [ ] Shard, merge and aggregate jobs have `contents: read`, no secrets and no `id-token`. Artifacts have short retention and no env dumps. `actions/upload-artifact` and `actions/download-artifact` are pinned to a full commit SHA, as the gitleaks and ingest-guard jobs pin checkout. Download is same-run only: no `run-id` or `github-token` inputs, and explicit shard artifact names or a pattern. Upload paths are limited to the report and coverage directories, with no hidden files. The W91 self-test is updated in the same change. (BH188P-3)
- [ ] Per-file durations upload as an artifact on every shard (file names, test counts and durations only).
- [ ] The merge job is named `API integration tests`. Required checks are unchanged. No master-push integration run is added or removed.
- [ ] This card does not change the gitleaks, ingest-guard or classify jobs. They stay unconditional with no `needs` or `if`. The never-skip rules, the same-run master gate and the Actions-source required check are delivered by QVR-157. (BH188P-5)

**Accept when** a green PR run shows 2 shard jobs plus the merge job, and all of these hold:

- The merged coverage report has the same file set as a single-job baseline run on the same commit.
- Merged branch % equals that baseline, per assistant module and per Noah ES file.
- On a scratch branch, removing one Noah ES cert test turns the merged gate red, and separately, removing one assistant branch test does too.
- Each shard log shows `INTEGRATION_WORKERS` databases created and migrated in sequence (one "migrated" line per schema, never interleaved), and the vitest summary shows more than one worker busy (summed phase time above wall time).
- The integration path (slowest shard plus merge) is at or below the job-level estimate in "Expected time and cost" over 5 or more green runs. This is a job-level check only. No run wall-clock gain is claimed until QVR-157 slice 1 lands (Mark's answer to (d)).

### Test plan

- Baseline: one single-job run (no shard flag) and one sharded run on the same commit. Diff `coverage-final.json` keys and per-file branch totals, and record the counts in the PR.
- Negative coverage tests: the two scratch-branch removals above. Confirm that the shards stay green, which proves thresholds are off there, and that the merge job goes red.
- Confirm `nproc` and the worker count in the shard log. Confirm that a run without the shard flag resolves `fileParallelism: false`.
- Per-worker isolation: on a scratch branch, add a throwaway test that writes a marker row and checks that `DATABASE()` equals the worker's `DB_NAME`, plus a second file in the other worker that asserts the marker is absent. Remove both afterwards.
- Safe-name guard: unit-test the name builder so that a prefix without `test`/`integration` throws before any `CREATE DATABASE`.
- Server-scoped names (BH188P-1): a source-check fixture flags `GET_LOCK(`, `CREATE USER`, `GRANT ` and `SET GLOBAL` when the name is not built from `DB_NAME`, and passes when the name includes `DB_NAME`. Cover the consent purge user (`consent.api.integration.test.ts` lines 305-334) as the known fixed-name case.
- Fail-closed worker DB (BH188P-2): the setup file throws when `INTEGRATION_WORKERS` is unset, and when `VITEST_POOL_ID` is missing, non-numeric, or outside 1..`INTEGRATION_WORKERS`. Assert it does not assign the shard's base `DB_NAME`. A config test asserts `pool: 'forks'` and `isolate: true`. After `AppDataSource.initialize()`, setup asserts `SELECT DATABASE()` equals the worker's database.
- Sequential migrations: a unit test of the `globalSetup` loop with a fake data source that records start and finish order and asserts no overlap.
- W91 self-test (BH188P-3): the same change updates `.github/scripts/classify-pr-paths.test.sh` for the pinned `actions/upload-artifact` and `actions/download-artifact` SHAs, same-run download (no `run-id` or `github-token`), and upload paths limited to the report and coverage directories.
- Run each shard once with `--sequence.shuffle` to surface order dependence (meaningful once QVR-103 is in).
- Inspect one downloaded blob for env variable names.

## Slice 2: no file silently skipped, permanent include check, aggregate semantics

### Union check (merge job)

Before merging, the merge job runs `vitest list --config vitest.integration.config.ts --filesOnly --json` with `ASSISTANT_COVERAGE=1` and today's env block. That gives the expected list (120 files today). A small unit-tested script in `apps/api/scripts/` compares it with the files in the two shard JSON reports. It fails, naming the file or shard, when:

- a listed file is missing;
- a file appears twice;
- a reported file is not on the list;
- a shard ran 0 tests;
- skipped plus todo tests total more than the recorded baseline, which is **0** (measured above). That also covers 0 in the QVR-85 scope and denial suites.

The merged file count must equal the listed count. Because shards use `vitest --shard`, a new file in the include set lands in a shard automatically, and this check proves it.

### Include-list reconcile

Each of the 14 files above is included or excluded with a reason. The exclusion list lives next to the integration config as a typed module, for example `apps/api/integrationExclusions.ts`, with `{ file, reason }` entries.

| File | Decision | Reason |
| -- | -- | -- |
| The 12 database files (QVR-85 items 2, 3, 7, 8, 9, 12-18) | Exclude, for now | "QVR-85 item N: runs its own `runMigrations()` and private `describeOrSkip`; including it unchanged breaks the migrate-once-per-shard rule. QVR-85 moves it to `describeDb`, drops the migration, and adds it to the integration path list." For `entity.integration.test.ts`, add: "the in-memory block moves to `entity.unit.test.ts` first." |
| `authRateLimit.test.ts`, `integrationDbGuard.test.ts` | Exclude | "env stub, no DB" (each only sets or unsets the flag, and neither is selected on the CI include branch) |
| `assistantBearer.test.ts` | Selected | Already selected on the CI include branch (`ASSISTANT_COVERAGE=1`, `vitest.integration.config.ts` line 56). Coverage-mode stubs that CI already selects stay selected and stay off the exclusion list. |

If QVR-85 lands before Slice 2, those 12 entries become includes read from QVR-85's `integrationPathList.json`, and the exclusion list holds `authRateLimit.test.ts` and `integrationDbGuard.test.ts` only. A file is either selected on the CI include branch or named on the exclusion list. QVR-85 must delete each exclusion entry as it includes the file, and the check enforces that. `assistantBearer.test.ts` stays selected and has no exclusion entry.

### Permanent content-based check

Database-gated suites are detected by content, not by file name (LeBron's R2 PM call, which stands). A file is database-gated if it reads `QUIVER_INTEGRATION_DB` directly or via its helpers (`integrationDbGuard`, `isIntegrationDbEnabled`, `describeDb`, `integrationEnabled`), or if it initialises `AppDataSource` (`AppDataSource.initialize(`). Database-gated signals also include `runMigrations(`, `new DataSource(`, an import of `db/data-source` combined with `.getRepository(`, `.query(` or `.manager`, and an import from `tests/integration/`. (BH188P-4) A unit test (in `validate`) or a script (in the merge job) runs that rule over every file matched by the API unit and integration vitest include globs, not only `*.test.ts`, outside `node_modules` and the sanitize package's own integration suite. Each signal has a fixture unit test. False positives go on the exclusion list with a reason. The permanent check uses the CI include branch only (`ASSISTANT_COVERAGE=1`), resolved the way `ac11IntegrationInclude.test.ts` already loads the config with that variable set (LeBron plan R1 PM call, comment 54d31a02, Nov 16, 2026). Each such file must be selected on that branch or named on the exclusion list with a reason. `assistantBearer.test.ts` stays selected on that branch (`vitest.integration.config.ts` line 56) and stays off the exclusion list. `authRateLimit.test.ts` and `integrationDbGuard.test.ts` stay on the exclusion list as "env stub, no DB".

The existing guards, `apps/api/src/__tests__/opsScope/ac11IntegrationInclude.test.ts` and `apps/api/src/__tests__/questionnaires/questionnaireIntegrationInclude.test.ts`, stay as they are. The new check asserts that their files are on the selected list and not on the exclusion list, so the three never disagree.

### Aggregate semantics

These are folded into the Slice 1 merge job. They follow LeBron's R2 PM call, which stands:

- It is named `API integration tests`, runs with `if: always()`, and has `needs` on every shard.
- It passes only if every shard's result is `success`.
- A designed plan-only or research-only skip, and later a QVR-157 classifier-designed skip, is handled by the explicit step. The aggregate still reports and stays green, and no shard can satisfy the required name.
- A failed, cancelled or wrongly skipped shard makes it red.
- No `continue-on-error`, no retries, no quarantine. The sanitize unsigned-determination failure is unaffected.

### Acceptance criteria

- [ ] The union check runs in the merge job against `vitest list` (with `ASSISTANT_COVERAGE=1` and today's env block). It fails on a missing, duplicate or unexpected file, a 0-test shard, or skipped plus todo above 0.
- [ ] All 14 files are included or excluded with a reason, after checking QVR-85, with the reasons in the table above. `assistantBearer.test.ts` stays selected on the CI include branch and has no exclusion entry.
- [ ] The content-based check covers every file matched by the API unit and integration vitest include globs, not only `*.test.ts`, outside `node_modules` and the sanitize integration suite. It detects database-gated files by content, not by file name: a read of `QUIVER_INTEGRATION_DB` directly or via its helpers, an `AppDataSource` initialise, `runMigrations(`, `new DataSource(`, an import of `db/data-source` combined with `.getRepository(`, `.query(` or `.manager`, and an import from `tests/integration/`. Each signal has a fixture unit test. False positives go on the exclusion list with a reason. (BH188P-4) It uses the CI include branch only (`ASSISTANT_COVERAGE=1`). Each database-gated file is selected on that branch or named on the exclusion list with a reason. `assistantBearer.test.ts` stays selected and off the exclusion list. `authRateLimit.test.ts` and `integrationDbGuard.test.ts` are listed as "env stub, no DB".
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
- Unit tests for the content check: a fixture file for each signal is flagged, including `runMigrations(`, `new DataSource(`, an import of `db/data-source` combined with `.getRepository(`, `.query(` or `.manager`, and an import from `tests/integration/`. The fixtures include a non-`*.test.ts` file that the API unit or integration include globs match. A false positive on the exclusion list with a reason passes. `authRateLimit.test.ts` and `integrationDbGuard.test.ts` on the exclusion list pass. `assistantBearer.test.ts` passes as selected on the CI include branch and is absent from the exclusion list. A file that is selected and also excluded fails. A file that is selected only when `ASSISTANT_COVERAGE` is unset does not count as selected.
- The scratch-branch CI runs listed under "Accept when". Delete the branches afterwards.

## Slice 3: split validate unit tests (QVR-157 sub-scope, per Mark 2026-11-17)

Mark assigned QVR-157 to Thomas on Nov 17, 2026 and wrote that Thomas may subdivide its scope and work on it with other cards (comment 10deec4b). This slice is that unit-test split, written onto this plan. It is plan only. It does not edit a workflow, `package.json`, or test code. QVR-157 open question (d), cost versus wait, stays open. The (d) in QVR-188's resolved list is a different question (sequencing against the Turbo cache) and stays resolved.

### Problem

Measured after Slices 1 and 2. The without-shard sample is 10 green `ci-pr` runs. The with-shard sample is 2 green `ci-pr` runs, 44071837563 and 44111611210, both on this branch. The API integration path median (slowest shard plus the merge job) moved from 14.9 min to 7.7 min. The run wall median moved from 16.0 min to 14.7 min. On the with-shard runs, `validate` (job name `lint, typecheck, build, unit tests`, [`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) lines 85-111) finishes last. Its measured median is 12.5 to 14.4 min.

Step medians inside that job: lint 46 s, typecheck 55 s, build 75 s, `pnpm test` about 10 to 11 min. Per-package test medians, in minutes: api 10.8, web 7.7, sanitize 3.6, core-ui 2.5, types 1.8, api-client 1.1, definitions 0.6, apex 0.4. The api figure is mostly vitest collect (about 6.5 min) against about 1.8 min of test execution. Building the `@quiver/types`, `@quiver/definitions`, and `@quiver/email-branding` dists takes 15 to 30 s, so that build is not the bottleneck.

### Design

`validate` keeps lint, typecheck, and build. Its job id stays `validate`. Its `name` becomes `lint, typecheck, build`, so a green lint job cannot satisfy the required check. Unit tests move to three jobs, each with `needs: changes`, running in parallel with `validate`. A fourth job is the aggregate:

| Job id | Name | What it runs |
| -- | -- | -- |
| `api-unit` | `API unit shard ${{ matrix.shard }}/3` | matrix `shard: [1, 2, 3]`, `fail-fast: false`, `vitest run --shard=${{ matrix.shard }}/3` |
| `web-unit` | `web unit shard ${{ matrix.shard }}/2` | matrix `shard: [1, 2]`, `fail-fast: false`, `vitest run --shard=${{ matrix.shard }}/2` |
| `unit-rest` | `unit tests (other packages)` | `turbo run test --continue` for every other package that defines `test` |
| `validate-aggregate` | `lint, typecheck, build, unit tests` | fail-closed aggregate |

The rest job's filter excludes `@quiver/api` and `@quiver/web`. The packages that define `test` today, besides those two, are `@quiver/sanitize`, `@quiver/core-ui`, `@quiver/types`, `@quiver/api-client`, `@quiver/definitions`, and `@quiver/apex`. A new package that adds a `test` script joins this job without a workflow edit. `--continue` is QVR-157 slice 2 for these packages: one package failure does not stop the others, and a non-zero turbo exit still fails the job. Api and web are outside that turbo invocation. `fail-fast: false` on each matrix is what keeps a failed shard from cancelling its siblings.

**Script split, before any `--shard`.** [`apps/api/package.json`](apps/api/package.json) line 13 is one script:

`vitest run && vitest run --coverage` plus these six files: `src/http/contentDisposition.test.ts`, `src/cdr/adapters/suno/__tests__/stimulusSignalOutput.test.ts`, `src/cdr/adapters/suno/__tests__/audgWeberMasking.test.ts`, `src/services/cdr/__tests__/audgBackfillAccounting.test.ts`, `src/jobs/clinical-measures-backfill/__tests__/args.test.ts`, `src/services/cdr/__tests__/clinicalMeasuresBackfillGate.test.ts`.

Split that into `test` (`vitest run`) and `test:coverage` (the existing `vitest run --coverage` plus the same six files). `--shard` is passed only to `test`. `test:coverage` never receives it. The coverage block in [`apps/api/vitest.config.ts`](apps/api/vitest.config.ts) lines 36-52 stays as it is: v8, those six source files, `perFile: true`, 90% statements, branches, functions, and lines. `@quiver/web`'s `test` script is already `vitest run` and needs no split. Types and sanitize keep the coverage already inside their own `test` scripts. This slice does not strip that.

**The six-file floor runs in `validate-aggregate` only**, in a `ci-pr` run. It is one job, it is not a matrix cell, and it has no step-level `if`. A step `if` that turned coverage on for shard 1 only would fail the W98 self-test, which rejects a step `if` on a job that uses today's fast-path `if`. The aggregate already checks out and installs for the union check, and it runs `turbo run build --filter=@quiver/api^...` first, because those tests import workspace packages. Shards 2 and 3, the web shards, and `unit-rest` do not pass `--coverage` for this floor.

An unsharded `turbo run test` (local, and the existing `pnpm test` steps on master in `deploy-test` and `sanitize-image`) must still enforce the floor. Add `test:coverage` to the `test` task's `dependsOn` in [`turbo.json`](turbo.json). Turbo skips that task in packages that do not define the script. CI shards call `pnpm --filter @quiver/api test -- --shard=…` and do not go through that `dependsOn`, so a PR run reports the floor from the aggregate only. This slice does not add a master job and does not take on QVR-157's single master gate.

**Aggregate.** `validate-aggregate` keeps the required check name `lint, typecheck, build, unit tests`. It `needs` `changes`, `validate`, `api-unit`, `web-unit`, and `unit-rest`. It uses the same job-level `if` as today's `validate` ([`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) line 88), so a plan-only or research-only PR still skips the required check. When the aggregate runs, it fails closed:

- `needs.<leg>.result` is `success` for `validate` and for every unit leg. A matrix reports one combined result, so one failed api or web shard makes that result non-success.
- A `Require exactly 6 shard reports` step, same pattern as `Require exactly 2 shard reports` ([`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) lines 233-242). Each leg uploads one report under a fixed name (3 api, 2 web, 1 rest). The step fails unless all 6 are present. A skipped leg uploads nothing, so the count catches it even when the matrix result stays success.
- No `continue-on-error`, no retries, no quarantine.

Upload and download reuse the commit SHAs the integration jobs already pin. Same-run download only, `retention-days: 3`, upload paths limited to the report directory, no hidden files. Each new job declares `permissions: contents: read`, no secrets, and no `id-token`. `validate` keeps its current lack of a job-level permissions key.

**Shard-union check.** A unit-tested script next to [`apps/api/scripts/assertIntegrationShardUnion.ts`](apps/api/scripts/assertIntegrationShardUnion.ts), run from the aggregate. It compares `vitest list --filesOnly --json` for the api unit config with the 3 api JSON reports, and the web unit config with the 2 web JSON reports. It fails, naming the file or shard, when a listed file is missing, a file appears twice, a reported file is not on the list, or a shard ran 0 tests. Api files and web files are checked as two suites. The rest job is not a vitest shard and is not part of this union. The rest report exists so the count step can see that the leg ran.

**Plan-only and research-only skip, unchanged.** [`.github/scripts/classify-pr-paths.sh`](.github/scripts/classify-pr-paths.sh) is not edited. The allowlists stay `^\.cursor/plans/.+\.md$` and `^docs/research/.+\.md$`. The new legs use `validate`'s job-level `if`, so they skip on that path and run on any other path. W98's designed-skip step names are not extended, and this slice does not add an explicit green step for `validate`. Gitleaks, ingest-guard, and `classify changed paths` stay unconditional.

**W98 and the job-id lists**, updated in the same change:

- [`.github/scripts/classify-pr-paths-checks.sh`](.github/scripts/classify-pr-paths-checks.sh) line 44. Add `api-unit`, `web-unit`, `unit-rest`, and `validate-aggregate` to the W98 job array. `validate` stays in it.
- [`.github/scripts/classify-pr-paths.test.sh`](.github/scripts/classify-pr-paths.test.sh). W20 today pins `.jobs.validate.name` to `lint, typecheck, build, unit tests` (line 131). Move that assertion to `validate-aggregate`, and assert `validate`'s name is `lint, typecheck, build`. Add the new jobs to the fast-path `if` loop (line 162) and the no-step-`if` loop (line 175). Assert `contents: read` on the new jobs the way line 121 does for `integration-shard`. Leave `validate` in the no-job-permissions loop (line 117).
- [`.github/scripts/classify-pr-paths-mutations.sh`](.github/scripts/classify-pr-paths-mutations.sh). M14 replaces the fast-path `if` and expects 4 copies (line 243). That count becomes 8 once the three legs and the aggregate use the same `if`, and M14's killer list (line 462) gains a `W29-*` id for each new job in the fast-path loop. M21 inserts a step `if` on the single `pnpm test` line (line 333) and expects `W39-validate-8`. Retarget M21 at one unit-test step that must not carry a step `if`, and point its killer id at that step. A step `if` on any listed job still turns W98 red.

**`unit-rest` fetches master.** `packageBoundary.test.ts` throws when neither `origin/master` nor `master` exists ([`infra/ops/sanitize/src/repo/packageBoundary.test.ts`](infra/ops/sanitize/src/repo/packageBoundary.test.ts) lines 109-114). That test runs in the sanitize unit suite, which moves to `unit-rest`. The rest job copies the fetch from [`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) line 99. `validate` can keep its fetch. The sanitize checkout is the one the test reads.

**Rulesets.** Builders do not change rulesets or required checks. The check name stays `lint, typecheck, build, unit tests`, so this slice needs no ruleset edit. If a ruleset change turns out to be required, stop and ask Mark.

### Proofs

Scratch pull requests into `master`, closed afterwards, branches deleted. Same shape as the Slice 1 and Slice 2 proofs.

- Every api test file and every web test file runs in exactly one shard. The union check is green. A dummy api test file, and a dummy web test file, each land in exactly one shard report without a shard-config edit.
- A forced failing api shard turns `validate-aggregate` red. The other api shards still report (`fail-fast: false`).
- A forced skip of `unit-rest` on a code PR turns the aggregate red because the report count is 5, not 6. GitHub has no per-job cancel, so this skip is the stand-in, the same finding as Slice 2.
- The six-file thresholds are unchanged. On a green run they are printed from `validate-aggregate` only. A scratch edit that drops a covered branch in one of the six files turns the aggregate red, and the api shard `vitest run` steps stay green.
- A plan-only push and a research-only push each still skip `validate`, the unit legs, and `validate-aggregate`. Gitleaks, ingest-guard, and classify still run.

### Measurement and decision

QVR-157 open question (d) is cost versus wait. This slice does not answer it. The decision line is **pending Mark, from measured data**.

Record a median of at least 5 green `ci-pr` runs before this slice and at least 5 after. For each sample write the run wall time, the `validate` / unit-test critical path (slowest of `validate`, the unit legs, and `validate-aggregate`), and billed minutes with each job rounded up. Cite the run ids. The Actions jobs API is the same method as Slice 0.

Pre-slice estimate, labelled as an estimate, not a measurement: the slowest unit-test job is about 5 min, and the split adds about 12 to 15 billed minutes per run. The 5 min figure is the sharded `vitest run`. It does not include the aggregate's six-file coverage run, which is unmeasured until the after sample. Mark keeps the split or reverts it from the measured billed-minute delta.

### Acceptance criteria

- [ ] `validate` runs lint, typecheck, and build, and its name is `lint, typecheck, build`. It does not run `pnpm test`.
- [ ] Api unit tests run as 3 vitest shards and web unit tests as 2, both with `fail-fast: false`. `unit-rest` runs every other package's `test` script through turbo with `--continue`, and it fetches `origin/master` for the package-boundary test.
- [ ] `apps/api` `test` is `vitest run` and `test:coverage` is the current six-file coverage command. `--shard` is never added to `test:coverage`. The per-file 90% thresholds in `vitest.config.ts` are unchanged.
- [ ] In a `ci-pr` run, `test:coverage` runs only in `validate-aggregate`. An unsharded `turbo run test` still runs that floor for `@quiver/api`, so local and the existing master `pnpm test` steps keep it. No master job is added.
- [ ] `validate-aggregate` is named `lint, typecheck, build, unit tests`. On a code PR it goes red when any leg failed, was cancelled, or was skipped, and when the report count is not 6. On a plan-only or research-only PR the required check stays skipped.
- [ ] The shard-union check fails on a missing, duplicate, or unexpected api or web file, and on a 0-test shard. The W98 self-test and the job-id lists in `classify-pr-paths.test.sh` and `classify-pr-paths-mutations.sh` match the new job ids. The classifier allowlists are unchanged.
- [ ] The scratch proofs above are green where they should pass and red where they should fail. The scratch PRs are closed and their branches deleted.
- [ ] At least 5 green `ci-pr` runs before and 5 after are recorded with run ids, run wall time, the unit-test critical path, and billed minutes. QVR-157 (d) is left as pending Mark, from that measured delta.

**Out of scope.** Turbo remote cache (QVR-157 slice 1, gated on open question b). The single master gate (QVR-157 slice 3). Path-based skips (QVR-157 slices 4 and 5, gated on open question a).

### Test plan

- Unit tests for the union script with fixture lists: exact match, missing, duplicate, unexpected extra, 0-test shard, for an api pair of shards and a web pair.
- W98 and the mutation table pass on the unmutated workflow, and M14 and M21 still come out red for the reasons in the design.
- The scratch PR runs under Proofs. Delete the branches afterwards.
- The before and after medians under Measurement and decision. Estimates stay labelled as estimates.

## Dependencies and ordering

- **QVR-103 first (Mark's answer to (a)).** It is merged before Slice 1 ships. Per-worker databases put more files in flight at once, and order dependence from leaked env values would surface as flakes.
- **QVR-157 slice 1 (Turbo cache) before any wall-clock claim (Mark's answer to QVR-188 (d)).** Today `validate` (10.6 to 17.1 min in the post-PR 114 runs) is within a few minutes of the integration job. Once integration is split, `validate` is the slowest job. Slices 1 and 2 claim no run wall-clock gain until QVR-157 slice 1 lands. If Slice 1 ships earlier, it is reported as a job-level change only. Slice 3 is the separate QVR-157 unit-test split (open question (d) on that card, cost versus wait). It measures its own billed-minute delta and does not answer that question. It is not the Turbo-cache slice, and it does not withdraw the "no wall-clock claim" rule on Slices 1 and 2.
- **QVR-157 sub-scope on this plan (Mark, Nov 17, 2026, comment 10deec4b).** Thomas may subdivide QVR-157 and combine it with related cards. Slice 3 is the unit-test part. Turbo remote cache stays gated on QVR-157 (b). The single master gate stays QVR-157 slice 3. Path-based skips stay QVR-157 slices 4 and 5, gated on (a).
- **Revisit N after QVR-157 slice 1 lands (Mark's answer to (b), follow-up step).** Re-pull a week of `validate` and shard timings with the same method as Slice 0. Write the per-shard time against `validate` p50/p90 on the card, and ask Mark whether to move off N = 2. Until then N stays 2.
- **QVR-85 before or alongside Slice 2.** It turns the 12 exclusions into includes, and it will make the job slower: an estimated +0.5 to 1 min single-job, based on comparable org/ops files at about 1 s each plus per-file overhead (a hypothesis until measured). Include its timings in the N revisit.
- **QVR-157 master gate owns master-push integration (Mark's answer to (e)).** Nothing in this card adds or removes a master-push run.
- **Gitleaks, ingest-guard, and classify stay with QVR-157 (BH188P-5).** This card does not change the gitleaks, ingest-guard or classify jobs. They stay unconditional with no `needs` or `if`. The never-skip rules, the same-run master gate and the Actions-source required check are delivered by QVR-157.
- **Separate from this card: the deep-paging test.** `assistantMcpKpiHistory.test.ts` is the single largest cost and a flake risk (see Risks). Shrinking it is a QVR-115 follow-up for its owner, with Blackhat if the AC10b proof changes. It is not a prerequisite here and does not change Mark's sequencing.

```mermaid
flowchart LR
  q103[QVR-103 env leak]
  s1[Slice 1: 2 shards, per-worker DBs, merge job]
  q85[QVR-85 fixes 12 suites]
  s2[Slice 2: union, include check, aggregate]
  q157[QVR-157 slice 1 Turbo cache]
  claim[Wall-clock gain can be claimed]
  revisit[Revisit N]
  q103 --> s1
  s1 --> s2
  q85 --> s2
  q157 --> claim
  s1 --> claim
  q157 --> revisit
  s2 --> revisit
```

## Expected time and cost (estimates)

**No wall-clock gain is claimed for a `ci-pr` run until QVR-157 slice 1 lands** (Mark's answer to (d)). A run finishes when its slowest job does, and `validate` took 10.6 to 17.1 min in the post-PR 114 runs. The figures below are **job-level estimates** for the integration path (slowest shard plus merge job). They are not run wall-clock savings.

Billed cost: N = 2 adds about **+3 billed min per run** (Mark's figure, estimated). That is one more job's setup (about 1.5 min measured, 1.1 to 1.6) plus the merge job, each rounded up to the minute by GitHub. Per-worker databases inside a shard add no extra jobs.

Inputs for the job-level figure: test step 13.7 min (measured, run 43903634351), shard imbalance 1.2, merge job about 0.75 min.

- **Two shards, one worker each (job-level estimate):** about 1.5 + (13.7 / 2) × 1.2 + 0.75 ≈ 10.5 min. Because shards split by file, the shard holding `assistantMcpKpiHistory.test.ts` (about 5.2 min alone) may be slower: about 11.7 min.
- **Two workers per shard (job-level estimate):** the floor stays at that one file, about 5.2 min plus setup and merge, so roughly 7.5 to 8 min at best. This is unmeasured, because two workers compete for 2 vCPUs with MySQL and the app under test. Slice 1 measures it.

Once QVR-157 slice 1 lands, re-measure `validate` and report the run-level change with the same Actions API method as Slice 0. That measurement is also the input to the N revisit. Slice 3 has its own before-and-after sample, specified in that slice. The about-5-min and about-12-to-15-billed-minute figures there are estimates. QVR-157 (d) stays pending Mark.

## Risks and rollback

- **The KPI file sets the floor.** Shards and workers split by file, so the shard holding `assistantMcpKpiHistory.test.ts` stays at about 7 min or more.
- **CPU contention under two workers.** On 2 vCPUs, two workers share the CPU with MySQL and the app under test. The deep-paging test uses up to 73% of its 480 s timeout on an idle runner, and asserts 8 s per page. Contention could flake it. Slice 1 watches that test's duration and worst-page line. If it flakes, drop `INTEGRATION_WORKERS` to 1 for that shard (per-worker databases stay correct with one worker) and raise it with Mark. Do not loosen the assertion.
- **Per-worker setup cost.** Each extra database means one more sequential migration run in `globalSetup`. Slice 1 records the migration time per schema. If it outweighs the parallel gain, that goes into the N revisit.
- **Merged coverage differs from the single run.** Caught by the baseline comparison in the Slice 1 accept-when.
- **Hidden order dependence.** Mitigated by QVR-103 first and the shuffle run.
- **Latent risk today.** A runner with more vCPUs would silently run parallel files on one schema. Slice 1 closes this: per-worker databases with the shard flag, `fileParallelism: false` without it.
- **Rollback.** Revert the workflow commit and the config commit. The aggregate keeps the `API integration tests` name, so rollback needs no ruleset change. Setting `INTEGRATION_WORKERS=1` is a smaller rollback that keeps the shards. The Slice 2 checks are separate commits and work with any N.

## Resolved questions

All five are resolved. Source: Mark via LeBron, Nov 16, 2026, 1:31 PM CT, comment ee359a74.

- **(a) Scheme: resolved.** Comment ee359a74: option C, per-worker databases, inside 2 vitest shards (`vitest --shard`), with N = 2. They are safe-name guarded, created and migrated one at a time, and QVR-103 is fixed first. Option B category jobs are not used, because they need manual rebalancing.
- **(b) N: resolved.** Comment ee359a74: N = 2 (about +3 billed min per run, estimated) until `validate` gets faster. Follow-up step: revisit N after QVR-157 slice 1 lands (see "Dependencies and ordering").
- **(c) Check name: resolved.** The aggregate job keeps the name `API integration tests`. Required checks do not change. This card does not wait for QVR-157's `ci-gate`.
- **(d) Sequencing: resolved.** QVR-157 slice 1 (Turbo cache) lands first, or this plan claims no wall-clock gain from this card until it does. Estimates stay labelled as estimates.
- **(e) Master push: resolved.** No change in this card. API integration on master push is decided with QVR-157's master gate.

LeBron's R2 PM calls stand: database-gated suites are detected by content (reads `QUIVER_INTEGRATION_DB` directly or via its helpers, or initialises `AppDataSource`), not by file name. Designed plan-only and research-only skips (and later QVR-157 classifier skips) keep the aggregate green through an explicit step.

LeBron's plan R1 PM call (comment 54d31a02, Nov 16, 2026) stands, accepting Blackhat comment 4f2481b0. The permanent database-gated check uses the CI include branch only (`ASSISTANT_COVERAGE=1`). `assistantBearer.test.ts` stays selected by the integration config and is off the "env stub, no DB" exclusion list. `authRateLimit.test.ts` and `integrationDbGuard.test.ts` stay on that list. BH188P-1 through P-5 are folded above as Blackhat wrote them.

## Measurement method

- Run and job timings: Actions REST API, `/actions/workflows/ci-pr.yml/runs` and `/actions/runs/{id}/attempts/{n}/jobs`, for every `ci-pr` run created since 2026-11-01.
- Per-file durations: default vitest reporter lines parsed from the job logs. The Nov 16 re-measurement used runs 43048447880, 43504610417, 43887842595, 43903634351, 43915503165, 43930133144, 43936293420, and 43939214724. Only file names, test counts, durations, and run IDs were kept. Tables are in [qvr_188_slice0_measurement.md](qvr_188_slice0_measurement.md).
- Branch attribution: run head branches on Nov 15, compared with the PR 114 merge time.
- Expected file list: `vitest list --config vitest.integration.config.ts --filesOnly --json`, run locally from `apps/api`. The permanent check and the merge job use `ASSISTANT_COVERAGE=1` only (120 files). Slice 0 also listed the config with the variable unset (72 files); that list is not a gate.
- Database-gated scan: the R2 content rule (a read of `QUIVER_INTEGRATION_DB` or its helpers, or `AppDataSource.initialize(`), run locally over all 875 `*.test.ts` files. The BH188P-4 signals and the vitest include-glob scan are Slice 2 and were not part of that count.
- Vitest defaults: the lockfile pins `vitest@3.2.4`. The Nov 16 re-measurement did not re-read the dist chunk, because it was not installed in that environment. Serial behaviour is from the logs (zero file overlaps; phase sum close to vitest wall).
- Not measured: `nproc` on the runner (inferred). A `json` or `junit` artifact is not uploaded. Per-test durations other than the slow deep-paging check are not in the default reporter.
