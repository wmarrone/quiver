# QVR-188 Slice 0 measurement

Re-measured Nov 16, 2026 from green `ci-pr` job logs. Only file names, test counts, durations, and run IDs were kept. Every duration below is measured unless the sentence says **estimate**. This pass does not change Slice 1: option C inside 2 vitest shards, N = 2.

The default reporter is what CI runs today. `.github/workflows/ci-pr.yml` line 168 is `pnpm test:integration` with no `--reporter`. A vitest `json` or `junit` artifact is not uploaded. Adding one is a workflow edit and waits for Slice 1.

## Why the suite runs one file at a time

`apps/api/vitest.integration.config.ts` lines 111-178 set `globalSetup` (line 114), `setupFiles` (line 115), `include` (lines 116-147), `testTimeout` (line 148), `hookTimeout` (line 151), and `coverage` (lines 152-172). That block has no `pool`, `poolOptions`, `maxWorkers`, `fileParallelism`, or `sequence`. The only `fileParallelism: false` in the repo is `infra/ops/sanitize/vitest.integration.config.ts` line 6, which is a different job.

The lockfile pins `vitest@3.2.4`. This pass did not re-read the installed dist (it is not present in the measurement environment), so the plan's `Math.max(cpus - 1, 1)` citation was not re-checked here. What was checked is the logs: in every parsed run, no file's implied start (completion time minus its reported duration) falls more than one second before the previous file's completion. Zero overlaps in all eight logs. On the latest 120-file run (43936293420) the phase sum is 669 s and the vitest wall is 724 s. That is one worker.

`runs-on: ubuntu-latest` is `.github/workflows/ci-pr.yml` line 117. The job never prints `nproc`, so the 2-vCPU private-repo runner size is still inferred. Slice 1 adds that print. On a 2-vCPU runner, vitest's usual `cpus - 1` default is one worker. If the runner ever has more CPUs, the same config would run files in parallel against one schema. Slice 1 is what stops that.

All files share one database. `DB_NAME` is set once for the job (`.github/workflows/ci-pr.yml` lines 134-140). Migrations run once in the main process (`tests/integration/globalSetup.ts` lines 12-27). Each worker opens its own `AppDataSource` in `tests/integration/setup.ts` lines 14-32 and closes it in `afterAll`.

A MySQL named lock serializes most assistant files even if workers increase. `LOCK_NAME` is the fixed string `quiver_integration_assistant_settings` (`tests/integration/helpers/assistantSettings.ts` line 26). `holdAssistantSettings()` takes `GET_LOCK` for 900 seconds (lines 43-53) and releases it at line 75. Fifteen of the sixteen files in `tests/integration/assistant/` call it, plus `tests/integration/bullseye/default-chart.test.ts`. `assistantDisconnectInvestor.test.ts` does not. Named locks are server-wide, so Slice 1 still has to put the schema name in the lock name.

## Runs parsed

| Run | When (UTC) | Files | Summed file time | Vitest wall | Phase sum | Job | Test step | Overlaps |
| -- | -- | -- | -- | -- | -- | -- | -- | -- |
| 43048447880 | Nov 11 15:27 | 48 | 72 s | 180 s | 153 s | 4.1 min | 3.1 min | 0 |
| 43504610417 | Nov 13 20:47 | 111 | 241 s | 475 s | 419 s | 9.1 min | not split out | 0 |
| 43887842595 | Nov 16 14:38 | 121 | 616 s | 869 s | 807 s | 15.6 min | 14.5 min | 0 |
| 43903634351 | Nov 16 16:06 | 120 | 607 s | 822 s | 762 s | 15.3 min | 13.7 min | 0 |
| 43915503165 | Nov 16 17:10 | 120 | 530 s | 736 s | 679 s | 13.7 min | 12.3 min | 0 |
| 43930133144 | Nov 16 18:43 | 121 | 605 s | 815 s | 754 s | 15.4 min | 13.6 min | 0 |
| 43936293420 | Nov 16 19:09 | 120 | 519 s | 724 s | 669 s | 13.4 min | 12.1 min | 0 |
| 43939214724 | Nov 16 19:37 | 121 | 575 s | 787 s | 728 s | 14.5 min | 13.1 min | 0 |

The test step is `Combined unit and MySQL coverage for the assistant modules`. Every parsed run reports `Tests N passed (N)`, so skipped plus todo is 0.

The 121-file runs are branches that include `tests/integration/questionnaires/signature.api.integration.test.ts` (about 10 s). That file is not on `feat/QVR-188`. The suite on this branch is the 120-file set. The top-20 table uses the latest 120-file run, 43936293420.

`validate` (`lint, typecheck, build, unit tests`) on the six Nov 16 runs, in the table order from 43887842595, was 11.7, 17.1, 10.8, 13.2, 16.9, and 17.1 min. On three of the six (43903634351, 43936293420, 43939214724), `validate` finished after integration.

## Top 20 files (run 43936293420)

Summed file time for all 120 files is 519 s. The top 20 are 452 s of that. The other 100 files are 67 s.

| # | File | Tests | Duration |
| -- | -- | -- | -- |
| 1 | `tests/integration/assistant/assistantMcpKpiHistory.test.ts` | 8 | 299.3 s |
| 2 | `tests/integration/assistant/assistantIwmsWriteMcp.test.ts` | 6 | 19.2 s |
| 3 | `tests/integration/assistant/actingOrg.test.ts` | 20 | 15.8 s |
| 4 | `tests/integration/assistant/assistantIwmsDeactivate.test.ts` | 17 | 13.8 s |
| 5 | `tests/integration/financial/practiceRollupScope.test.ts` | 22 | 13.5 s |
| 6 | `tests/integration/assistant/assistantIwmsParityDenials.test.ts` | 8 | 9.8 s |
| 7 | `tests/integration/kpiHistory/kpiHistoryClosedPractice.integration.test.ts` | 5 | 9.1 s |
| 8 | `tests/integration/questionnaires/composite.api.integration.test.ts` | 32 | 8.8 s |
| 9 | `apps/api/src/mcp/__tests__/iwmsRedaction.test.ts` | 16 | 8.1 s |
| 10 | `tests/integration/questionnaires/consent.api.integration.test.ts` | 9 | 6.6 s |
| 11 | `tests/integration/assistant/assistantMcp.test.ts` | 31 | 6.4 s |
| 12 | `tests/integration/assistant/assistantIwmsDocuments.test.ts` | 5 | 6.1 s |
| 13 | `apps/api/src/__tests__/guest/questionnaireCore.api.integration.test.ts` | 24 | 5.9 s |
| 14 | `apps/api/src/__tests__/guest/guestWorkflow.api.integration.test.ts` | 15 | 5.6 s |
| 15 | `tests/integration/kpiHistory/kpiHistoryCost.integration.test.ts` | 1 | 4.6 s |
| 16 | `tests/integration/kpiHistory/kpiHistoryRetention.integration.test.ts` | 4 | 4.3 s |
| 17 | `tests/integration/financial/forecast.test.ts` | 5 | 3.8 s |
| 18 | `tests/integration/rpt/cohort-recompute-lock.test.ts` | 10 | 3.8 s |
| 19 | `tests/integration/rpt/cohort-recompute-nightly.test.ts` | 7 | 3.7 s |
| 20 | `tests/integration/assistant/assistantIwmsMcp.test.ts` | 7 | 3.6 s |
|  | **All 120 files** | **905** | **519 s** |

`assistantMcpKpiHistory.test.ts` is the slowest file on all six Nov 16 runs (299 to 374 s). Inside it, `pages a deep tree inside the caps and records the slowest breakdown page` (`tests/integration/assistant/assistantMcpKpiHistory.test.ts` lines 521-639, timeout `480_000` at line 639) is 279 to 351 s on those six runs. The Nov 11 run does not contain that file.

## What changed between Nov 11 and Nov 16

1. **Nov 11, job 4.1 min (run 43048447880).** 48 files, 72 s of file time, 180 s vitest wall. Heaviest file is `composite.api.integration.test.ts` at 10.8 s. No `assistantMcpKpiHistory.test.ts`. Other Nov 11 integration jobs sampled for duration only (not per-file) were 4.8 to 5.6 min. The card's ~4.3 min figure is that band, not a single run id.

2. **Nov 11, PR 70 (merge `c4aae776`, QVR-111).** Adds the KPI-history and financial integration files and `tests/integration/helpers/rollupWorld.ts`. The Nov 11 15:27 run above is still the 48-file suite, so this merge's cost shows up after that run. **Hypothesis:** the plan's "about +1 min on Nov 11" is this merge. This pass did not parse a post-merge Nov 11 log file-by-file.

3. **Nov 12, PR 87 (merge `bb7884c8`).** Adds 13 files under `tests/integration/assistant/` and the named-lock helper. **Measured on Nov 13 (run 43504610417):** 111 files, 241 s of file time, 475 s vitest wall, job 9.1 min. Assistant DB files are 15 files and 93 s. The KPI-history file is still absent. Heaviest file is `assistantIwmsWriteMcp.test.ts` at 21.1 s.

4. **Nov 15, PR 114 (merge `4a79f05f`, QVR-115).** Adds `assistantMcpKpiHistory.test.ts` and edits `rollupWorld.ts` plus several assistant files. **Measured on Nov 16:** file time jumps from 241 s to 519-616 s. The new file is 299-374 s, which is almost the whole jump. The deep-paging test is 279-351 s of that file.

**Hypothesis, not confirmed:** the same assistant files are a few seconds slower on Nov 16 than on Nov 13 (`actingOrg` 16.7 s to 15.8-21.9 s depending on the run). That can be runner variance or the `rollupWorld.ts` edit in PR 114. It is not the cause of the ~4 min to ~14 min change. Coverage mode is not a cause of the November step-up; the Nov 11 run already collects assistant coverage.

## Slice 1

No change. Keep option C inside 2 vitest shards, N = 2.

- Shards split by file. The slowest file is 52 to 58% of summed file time on the Nov 16 runs (299 s of 519 s on run 43936293420). A third shard cannot split that file. **Estimate:** N greater than 2 does not move the integration-path floor until that test is smaller, and shrinking it is not this card.
- The assistant files that hold the named lock are most of the file time (about 71 to 73% on the Nov 16 runs). Per-worker databases still need the lock name to include the schema, or those files stay serial inside a shard.
- `validate` is already slower than integration on half of these Nov 16 runs. This card still claims no run wall-clock gain until QVR-157 slice 1 lands.

## Not in the logs

- `nproc` on the runner. Confirming 2 vCPUs needs a step that prints it. Slice 1 adds that step. This pass does not.
- A `json` or `junit` report artifact. Per-file times came from the default reporter. Uploading `json` or `junit` means adding a reporter flag and an artifact upload in the workflow. That is Slice 1. This pass does not add it.
- Durations for every individual test. The default reporter prints the deep-paging test because it is slow. It does not print a duration for every other test. A `json` reporter would. This pass does not add one.
- The vitest `cpus - 1` source line. `vitest@3.2.4` is pinned in the lockfile. The dist chunk was not re-read here.
