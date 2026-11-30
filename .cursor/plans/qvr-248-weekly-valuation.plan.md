---
name: QVR-248 weekly valuation
overview: Plan only. Make pnpm measure repeatable, then a weekly Actions workflow on the default branch appends one JSON snapshot, a rebuilt valuation-trend.csv, and a Markdown trend report to the existing chore/valuation-history branch. No code in this pull request.
todos:
  - id: questions
    content: Plan R1 closed Blackhat Q1 and Q2. No question is open for LeBron.
    status: pending
  - id: repeatability
    content: Anchor the 90-day window to the committer date, isolate TZ and dotenv, and stamp every method input.
    status: pending
  - id: detector
    content: Teach parseWorkflow the real ci-pr command forms so dimension ci scores 2 with no override.
    status: pending
  - id: snapshot-csv
    content: Add the weekly snapshot, the one trend-csv module, and the trend report.
    status: pending
  - id: workflow
    content: Add valuation.yml with a read-only measure job and a write job that only fast-forwards chore/valuation-history.
    status: pending
  - id: also-fix
    content: Typecheck scripts/measure, revert the five QVR-220 churn files, and add the missing measure tests.
    status: pending
  - id: docs
    content: Correct the valuation doc sentences and link the data branch. Do not add those pages to operator-docs.
    status: pending
isProject: false
---

# QVR-248: Weekly codebase valuation run and trend reports

Plan only. The implementation is a later run, after Bob, Blackhat, and LeBron clear this file. This launch names no rollup branch. The implementation pull request builds what this file says and does not edit or delete it.

Base: master `b9b1bdc7e00f76cf142907a9ced1886b09a971d5`. Card `updatedAt`: `2026-11-23T20:30:15.229Z`. No research brief is on this tree. Current behavior is the measure code at that SHA. QVR-220's merge `1d8d489f5fa6c1346d1b1e86dd726bbb9dc8b0b5` is an ancestor. Nothing in `1d8d489f..b9b1bdc7` touches the five R7 churn files.

Folded here, as work: Blackhat requirements R2 `a940e82d` (BH248R-3, BH248R-4), Bob requirements R2 `5900d091` (R3b items 1 and 2), Radar sign-off `6b555c15`, LeBron status `a98c1daa`. Plan R1 reviewed `2cbd24b051342bdedefc5473769809686d3bd065` and folded Bob F1, Bob F2, Bob F3 with Blackhat's ruling, Radar RD248P-1, and Radar RD248P-2. Mark's decisions `3c75cf7e` and `1acf6c76` are settled. This plan does not re-argue the `chore/valuation-history` branch or the R3b CSV.

No PHI, hostnames, account ids, env values, or credential values in this file. Workflow settings that already live in `ci-pr.yml` are cited by line, not copied.

## Questions for LeBron

None. Plan R1 closed the two questions that were open at `2cbd24b051342bdedefc5473769809686d3bd065`. They are not reopened.

- **Blackhat Q1.** The trend report lists the full 40-character SHA and the committer timestamp only. No subject, author, or email.
- **Blackhat Q2.** The measure job reuses the throwaway MySQL settings already written for the integration-shard job at `.github/workflows/ci-pr.yml:307-328`. No new Actions secret. The refusal at `scripts/measure/runCoverage.ts:141-143` does not include the database name.

Mark's Q1 through Q5 and R3b stay as he left them.

## Decisions

- **Store.** Dedicated branch `chore/valuation-history` (Mark, Q1). This plan does not create the branch.
- **CSV.** One long-format `valuation-trend.csv`, rebuilt from the JSON snapshots (Mark, `1acf6c76`, R3b). DuckDB is an example SQL file only.
- **Alerts.** None (Mark, Q3). The workflow does not open issues or pull requests and does not post anywhere except `chore/valuation-history` and its own job summary.
- **Clock.** Monday 03:00 America/Chicago in November is 09:00 UTC. GitHub `schedule` is UTC and does not follow daylight time. The cron is `0 9 * * 1`. From the second Sunday in March through the first Sunday in November that is 04:00 CT. The November choice matches the day Mark named the hour. A test locks the cron string.
- **Weekly command.** `pnpm measure --coverage --integration`. No `--audit` (Mark, Q5).
- **Advisory row.** The eight scored dimensions (`scripts/measure/score.ts:168-176`) do not include live npm advisories. The audit block is separate (`scripts/measure-codebase.ts:110` and `scripts/measure/render.ts:374-394`). The weekly snapshot adds one dimension id, `advisories`, with `value_source` `not_measured_weekly` and an empty value. `hardening_total_weekly` is `compositeScore` of the eight (`score.ts:197-204`) and the report labels it `weekly total, advisories not measured`. Changing a live advisory count does not change the weekly JSON.
- **Judgment scores and rebuild dollars are hand-set, not measured (Radar RD248P-1).** Dimensions 6 and 7 are judgment (`CODEBASE_VALUATION_MAINTENANCE.md:202`). The maintenance doc forbids scaling person-months with LOC (`:156`). The script does not compute a rebuild range today. The implementation adds `scripts/valuation-overrides.json`, outside `scripts/measure/` and not `scripts/measure-codebase.ts`, seeded from the curated doc: integrity `2`, security `1` (scorecard rows at `CODEBASE_VALUATION.md:157-158`), effort `93` and `130` (`CODEBASE_VALUATION.md:15`), adjusted-mid dollars `3700000` and `5100000` (`CODEBASE_VALUATION.md:13` and `:275`). The CSV `value_source` for those six rows stays `override`, the closed R3b literal. The report labels them `hand-set` and never `measured`. They show no week-over-week delta. When one of those values differs from the previous snapshot, the report contains the literal `Hand-set value changed` and still no delta. The rebuild estimate does not trend by design. The weekly job never writes this file or `CODEBASE_VALUATION.md`. Putting the file outside `scripts/measure/` means a later edit of those numbers does not, by itself, change the two commits in the method stamp.
- **Node pin.** `24.22.3`, the newest Node 24 release on 2026-11-23. `.nvmrc` and `.node-version` stay `24`. The workflow does not use a floating major. `package.json:8` stays the package-manager pin (`pnpm@11.1.1`). The comment at `ci-pr.yml:103` that says `pnpm@10.33.2` is stale and is not edited.
- **Action pins.** Full commit SHAs, the commits the current major tags pointed at on 2026-11-23. No new third-party action. `actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09`, `actions/setup-node@a0853c24544627f65ddf259abe73b1d18a591444`, `pnpm/action-setup@fc06bc1257f339d1d5d8b3a19a8cae5388b55320`, `actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02`, `actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093`. W91 allowlists actions only inside `ci-pr.yml` (`.github/scripts/classify-pr-paths.test.sh:323`). This plan does not edit `ci-pr.yml`.
- **No feature flag.** Nothing in the product UI changes. The schedule is the switch. There is no FEAT-50 flag and no migration.
- **No operator-docs copy.** `CODEBASE_VALUATION.md` and `CODEBASE_VALUATION_MAINTENANCE.md` sit at the repo root. `docs/valuation-trend-queries.sql` is not added to `apps/api/src/operatorDocs/manifest.ts`. No `pnpm updocs`.

## Where this plan departs from a literal reading

- **AC1's double run is not two full monorepo coverage-plus-integration runs inside `ci-pr`.** That job is the weekly cost, once (`R0.1`). PR CI calls the same `runMeasure` function `main` calls, twice, on a temporary git repo with one Vitest file. Between the calls the test changes the wall clock, `TZ`, and a dotenv-bearing environment. A second test locks the workflow step to the exact argv `pnpm measure --coverage --integration`. Reverting the clock anchor, the env allowlist, or that argv turns the named test red. The first scheduled run is not what proves AC1.
- **The ruleset is not created by the workflow.** AC3's ruleset sentence is Mark's repo-admin step. The workflow test proves the token's permissions, the guard, and the single push ref. It cannot prove a ruleset that is not in git.
- **Cron `0 9 * * 1` fires at 3 AM CT in winter and 4 AM CT during daylight time (Radar RD248P-2).** GitHub `schedule` is UTC and does not follow America/Chicago. 09:00 UTC is 03:00 CT while central time is UTC−6, and 04:00 CT while central time is UTC−5. The same sentence is in the `CODEBASE_VALUATION.md` paragraph below. A test locks both the cron string and that sentence.
- **The stored snapshot has no run URL (Bob F3, Blackhat).** R3 names a workflow run URL among the run fields. The weekly JSON stores the numeric Actions run id and does not store a URL or a hostname. R5 has no exception. The job summary may show the run link, built when the workflow renders the summary from its run context, and that link is not written into the snapshot, the CSV, or the committed report.
- **Hand-set rows do not trend (Radar RD248P-1).** The report label is `hand-set`. The CSV cell stays `override` because R3b closed that literal. The rebuild estimate does not trend by design.

## What already exists

Citations are master `b9b1bdc7`.

| Fact | Where |
| --- | --- |
| `pnpm measure` runs `tsx scripts/measure-codebase.ts` | `package.json:30` |
| `pnpm typecheck` is `turbo run typecheck` and does not include `scripts/measure` | `package.json:14` |
| `pnpm test:scripts` runs the measure Vitest project | `package.json:17`, `scripts/measure/vitest.config.ts:7-12` |
| Engines float Node 24. `packageManager` is `pnpm@11.1.1` | `package.json:4-8` |
| `.nvmrc` and `.node-version` are `24` | `.nvmrc:1`, `.node-version:1` |
| Wall-clock date and a short SHA | `scripts/measure-codebase.ts:89-90` |
| Committer date is `%cs` (date only) and is not passed into the history window | `scripts/measure-codebase.ts:91` and `:98` |
| `--since=90 days ago` follows the wall clock | `scripts/measure-codebase.ts:98` |
| `--audit` calls live `pnpm audit` | `scripts/measure-codebase.ts:62-70` and `:110` |
| Coverage child env copies `process.env` and deletes only `ASSISTANT_COVERAGE` | `scripts/measure/runCoverage.ts:122-123` |
| No `TZ` assignment, and the wrapper does not disable Vite's dotenv load | `scripts/measure/runCoverage.ts:122-127`, `scripts/measure/vitest.measure.config.ts:21-50` |
| `parseWorkflow` matches a bare `pnpm test` and does not match `pnpm --filter … test` or `turbo run test` | `scripts/measure/signals.ts:63-69` |
| The real unit commands are the sharded filter form and `turbo run test` | `.github/workflows/ci-pr.yml:145`, `:182`, `:215` |
| The real API integration command is `vitest run --config vitest.integration.config.ts` | `ci-pr.yml:358` |
| CI Node is floating `24` | `ci-pr.yml:108` |
| Dimension `ci` scores 0 when `pnpm test` is absent, which is why the doc records a hand score of 2 | `scripts/measure/score.ts:96-98`, `CODEBASE_VALUATION.md:155` |
| `compositeScore` is null while either judgment score is null | `scripts/measure/score.ts:197-203` |
| `isTestPath` treats every file under `__tests__/` as a test, including JSON | `scripts/measure/sloc.ts:19-24`, used at `scripts/measure/history.ts:48` |
| Service-file count uses `!file.endsWith('.test.ts')` | `scripts/measure/sloc.ts:199-201` |
| Local absolute path in a fixture | `scripts/measure/__tests__/coverage.test.ts:51` |
| Wrapper check greps the source for `mergeConfig` | `scripts/measure/__tests__/wrapper.test.ts:41-44` |
| Deploy runs `pnpm test`. `test` depends on `test:coverage` | `.github/workflows/deploy-test.yml:112`, `turbo.json:20-22` |
| The valuation doc says deploy does not re-run the coverage gate | `CODEBASE_VALUATION.md:128` |
| Hand-run command in the doc still includes `--audit` | `CODEBASE_VALUATION.md:35` |
| `coverage/` and `.env.*` are gitignored, so the measure writes do not flip `git status` | `.gitignore:22`, `.gitignore:71-72` |
| Workflow permissions today are `contents: read` on `ci-pr` | `ci-pr.yml:3-4` |
| No `schedule` workflow exists | `.github/workflows/` |
| Five R7 files differ from `7e2dab47` and do not differ from `1d8d489f` | see "Also fix" |

`renderReport` is 326 lines (`scripts/measure/render.ts:72-397`). `main` is 157 (`scripts/measure-codebase.ts:77-233`). `collectRepoFacts` is 148 (`scripts/measure/repoFacts.ts:81-228`). `collectSloc` is 134 (`scripts/measure/sloc.ts:82-215`). Each is split so the function is at most 60 lines. New behavior goes in new modules. `render.ts` does not gain the trend report.

## Repeatability (R1, AC1, AC1b)

`main` becomes a thin caller of `runMeasure(repoRoot, argv, env, clock)` in `scripts/measure-codebase.ts`. Tests call `runMeasure`. The CLI stays `pnpm measure`.

- **Window.** `gitLogSinceArgs(commitDateIso)` returns `--since=<commitDate minus 90 UTC days>` and `--until=<commitDate plus 1 second>`. `--until` on the commit's own timestamp would drop HEAD. The window is committer dates in `(head - 90 days, head]`. It does not read `Date.now`. `measuredOn` becomes the UTC calendar date of that committer timestamp, not `new Date()` (`measure-codebase.ts:89`).
- **Full SHA and full timestamp.** `git rev-parse HEAD` (40 hex characters). Committer date from `git log -1 --format=%cI`, normalized to `YYYY-MM-DDTHH:mm:ssZ`.
- **Child env (Bob F2).** `coverageChildEnv` copies only `PATH` and `HOME` from the parent, then sets `TZ=UTC`. It does not copy any parent `MEASURE_*` key. `runCoverage` then sets `MEASURE_SOURCE_CONFIG`, `MEASURE_REPORTS_DIR`, `MEASURE_PACKAGE_ROOT`, and `MEASURE_COVERAGE_INCLUDE` from its own arguments. For the integration target it sets the keys listed at `runCoverage.ts:12-19` from the parsed `.env.test` file, not from the parent environment. A parent `MEASURE_SENTINEL` is absent on the child, and QVR-248-AC6-modules stays green while that variable is set. Copying the parent's `MEASURE_*` keys onto the child turns that test red. The measure wrapper sets Vite `envFile: false` so a package `.env` is not loaded.
- **Method stamp.** `scripts/measure/methodStamp.ts` exports `methodStamp(input)`. The JSON keys are `measureDirCommit`, `driverCommit`, `scopeRules`, `node`, `packageManager`, and `lockfile`. Canonical form is recursively sorted keys, no whitespace, arrays left in order. The CSV cell is the lowercase hex SHA-256 of that JSON. `measureDirCommit` is `git log -1 --format=%H -- scripts/measure`. `driverCommit` is `git log -1 --format=%H -- scripts/measure-codebase.ts`. `scopeRules` is the SHA-256 of the bytes of `sloc.ts`, `walk.ts`, `coverage.ts`, and `score.ts`, in that order. `node` is `process.version`, patch included. `packageManager` is the version in `package.json` `packageManager` before `+`. `lockfile` is the SHA-256 of `pnpm-lock.yaml`. A known vector the test asserts literally: `measureDirCommit` 40 `a`s, `driverCommit` 40 `b`s, `scopeRules` `deadbeef`, `node` `v24.11.1`, `packageManager` `11.1.1`, `lockfile` `abc`. That canonicalizes to `{"driverCommit":"<40 b>","lockfile":"abc","measureDirCommit":"<40 a>","node":"v24.11.1","packageManager":"11.1.1","scopeRules":"deadbeef"}` and hashes to `521bcf7ed934f33e522f81527d6281699a89eba7e2bfca9d5f5979ee96d14b4f`.
- **Baseline.** If the previous snapshot's stamp differs, the report contains the literal `New baseline`. The first snapshot does not. A stamp match does not.
- **Weekly JSON drops advisory counts.** `weeklySnapshot` sets `advisories` to `not_measured_weekly` and omits count fields. Feeding it a different audit object does not change the JSON.

## CI detector (R1, AC2)

`parseWorkflow` (`signals.ts:55-79`) also recognizes these forms, and still rejects `pnpm test:scripts`, `pnpm test:coverage`, and `pnpm test:smoke` as the unit command:

- Unit: `pnpm --filter <package> test` not followed by `:`, and `pnpm exec turbo run test` not followed by `:`. The bare `pnpm test` rule stays.
- Integration: `pnpm exec vitest run --config vitest.integration.config.ts`, and `pnpm --filter <package> test:integration`. The bare `pnpm test:integration` rule stays.

Loaded against the real `ci-pr.yml`, the command list contains `pnpm test` and `pnpm test:integration`. `scoreCi` for those facts, with deploy integration false, dependency scan false, and the file-scoped gate, returns score `2` (`score.ts:113-116`). The weekly snapshot records dimension `ci` as `measured`. No hand override remains for dimension 4.

## Snapshot, CSV, and report (R3, R3b, R4, AC4)

One module, `scripts/measure/trendCsv.ts`, owns the column list, the metric list, the unit literals, and `buildTrendCsv(snapshots)`. The report writer and the tests import it. They do not keep a second copy.

Branch layout, which the publish job is allowed to change:

- `snapshots/<40-char-sha>.json` — one file per commit. A rerun overwrites that path in a new commit.
- `reports/<40-char-sha>.md` — the trend report for that commit.
- `valuation-trend.csv` — the full rebuild.

`README.md` is Mark's initial commit. The publish allowlist does not add or edit it.

The weekly JSON is the source of truth. Fields other than `run` are comparable under AC1. `run` is exactly `id`, `startedAt`, and `endedAt`, plus `runnerLabel`. `id` is the numeric Actions run id as a decimal string. There is no `url` field (Bob F3, Blackhat). `runnerLabel` is the literal `ubuntu-24.04` from `runs-on`, never `runner.name` and never a hostname. The JSON, the CSV, and the committed Markdown report contain no URL and no hostname. R5 has no exception. The job summary may append the run link, and the workflow builds that link at render time from its run context (`github.server_url`, `github.repository`, `github.run_id`). That link is not an argument to `weeklySnapshot` and is not written into the snapshot or the committed report.

`buildTrendCsv` rules, locked by literals in the test:

- UTF-8, no BOM, LF, one trailing LF, one header row. Header: `commit_sha,commit_date,run_id,method_stamp,metric,scope_kind,scope,value,unit,value_source`.
- Quote a field only when it contains a comma, a double quote, or a newline. Double the embedded quote.
- `commit_sha` is 40 lowercase hex. `commit_date` matches `YYYY-MM-DDTHH:mm:ssZ`. `method_stamp` is 64 lowercase hex. `run_id` is a decimal string.
- `scope_kind` is `total`, `package`, or `domain`. `scope` is `all` when `scope_kind` is `total`. Otherwise it is the package id from `packageIdFor` (`coverage.ts:154-162`: `api`, `web`, `apex`, `care`, `types`, `core-ui`, `api-client`) or the domain `area` string `collectSloc` already emits (`sloc.ts:118-166`).
- `value` is a plain decimal. Integers have no decimal part. Other numbers are rounded half-even to 2 places (`1.005` → `1.00`, `1.015` → `1.02`). Empty only when `value_source` is `not_measured_weekly`.
- `unit` is one of `lines`, `count`, `percent`, `points`, `person_months`, `usd`. The card's vocabulary also names `files`. No row in this map uses `files`. `file_count` uses `count` (Bob F1).
- `value_source` is `measured`, `override`, or `not_measured_weekly`.
- Unique key: `commit_sha`, `metric`, `scope_kind`, `scope`. A duplicate throws.
- Order: `commit_date`, then `commit_sha`, then `metric` byte-wise, then `scope_kind` in the order `total`, `package`, `domain`, then `scope` byte-wise.
- A package with no TypeScript files still gets `sloc_prod` `0`, `sloc_test` `0`, `file_count` `0`, `entity_count` `0`, and `test_share` `0`. Those are measured zeros, not omitted rows. Coverage rows are emitted only for a package the coverage run reports with a non-null percent (`render.ts:18-28` already lists a package at `n/m` when it has no files; the CSV omits that `n/m` package).

Metric map, the only map:

| Metric | Unit | Rows |
| --- | --- | --- |
| `sloc_prod`, `sloc_test` | `lines` | `total`, every package id, every domain name |
| `test_share` | `percent` | same scopes. `test / (prod + test) * 100` |
| `file_count`, `entity_count` | `count` | `total` and every package. Both use `count` (Bob F1). Entities stay the direct-child count at `sloc.ts:193`. Only `api` is non-zero today. Other packages are `0` |
| `coverage_lines` | `percent` | `total` is covered lines / total lines across measured files. Plus each reported package |
| `coverage_branches` | `percent` | `total` is `weightedBranchPercent` (`coverage.ts:179`), the figure dimension 1 uses. Plus each reported package's own branch percent |
| `hardening_<id>` | `points` | one `total` row. `<id>` is the dimension id (`test-depth`, `negative-path`, `integration`, `ci`, `static`, `integrity`, `security`, `operations`, `advisories`) |
| `hardening_total_weekly` | `points` | one `total` row. The eight-dimension H, half-even to 2 places. `16/24*100` is `66.67` |
| `rebuild_effort_low`, `rebuild_effort_high` | `person_months` | one `total` row each, `override` |
| `rebuild_usd_low`, `rebuild_usd_high` | `usd` | one `total` row each, `override` |

`hardening_advisories` is `total` / `all`, empty value, unit `points`, source `not_measured_weekly`. Integrity, security, and the four rebuild numbers are `override` in the CSV and `hand-set` in the report. They are not measured. Dimension `ci` is `measured`. Run metadata other than `run_id` is not a column.

`scripts/measure/trendReport.ts` builds the committed Markdown from the CSV only. Measured metrics get a week-over-week delta (`later - earlier`, `+` or `-` or `0`) and a full-history table. Hand-set metrics (integrity, security, and the four rebuild numbers) get no delta. The rebuild estimate does not trend by design (Radar RD248P-1). When a hand-set value differs from the previous snapshot, the report contains the literal `Hand-set value changed` and still no delta. The commit list is the full SHA and the committer timestamp only (Blackhat Q1). The report contains `New baseline` when the stamp changes. The publish job appends that Markdown to `GITHUB_STEP_SUMMARY` after the push succeeds. The summary keeps the run id line and the run link, then the report. The cap is 900 KiB. A longer summary is cut on a line boundary and gains one line linking to `reports/<sha>.md` on `chore/valuation-history`. The measure job still writes the run id and the run link. The committed report file does not contain that link.

`docs/valuation-trend-queries.sql` is a comment plus one `read_csv('valuation-trend.csv', header = true)` select of `commit_date`, `metric`, `scope`, `value` for `sloc_prod` totals. Nothing in `package.json` or `.github/workflows` installs or runs DuckDB.

## Workflow (R2, R5, AC3, AC5, AC7)

New file `.github/workflows/valuation.yml`. Triggers: `schedule` cron `0 9 * * 1`, and `workflow_dispatch`. No `pull_request`, no `pull_request_target`, no `workflow_run`.

```yaml
permissions:
  contents: read
concurrency:
  group: valuation-history
  cancel-in-progress: false
```

Jobs:

1. `guard` — `runs-on: ubuntu-24.04`, `contents: read`. Fails unless `github.ref` is `refs/heads/<github.event.repository.default_branch>`. Fails unless `git ls-remote` shows `refs/heads/chore/valuation-history` already exists. It does not create the branch.
2. `measure` — needs `guard`, `contents: read`, `runs-on: ubuntu-24.04`, `timeout-minutes: 180`. Checkout with `fetch-depth: 0` and `persist-credentials: false`. Node `24.22.3`. pnpm from `packageManager`, no `version:` input. MySQL service as Blackhat Q2 approved: the same throwaway settings as the integration-shard job, no new secret, and the database name stays out of the refusal error. Writes `apps/api/.env.test` without printing it. Runs exactly `pnpm measure --coverage --integration`. Uploads the snapshot, the rebuilt CSV, and the report with `if: success()`. A failed measure uploads nothing. The job-summary step appends the run link from the run context and does not pass that link into the snapshot.
3. `publish` — needs `measure`, and this is the only job with `contents: write`. No other permission key on any job. The first step repeats the default-branch guard and exits before any later step. Then checkout `chore/valuation-history` with the default `GITHUB_TOKEN` credential, download the artifact, and run `scripts/measure/publishValuationHistory.sh`. After that push succeeds, the job summary repeats the run id and the run link and appends `reports/<sha>.md`. The summary is capped at 900 KiB. Past that, it is cut on a line boundary and adds one line linking to that file on `chore/valuation-history`.

The shell refuses unless the current ref equals the default branch, then copies only `snapshots/`, `reports/`, and `valuation-trend.csv`. It exits non-zero if `git status` shows any other path. The only push is `git push origin HEAD:refs/heads/chore/valuation-history` with no `--force` and no `--force-with-lease`. A rejected fast-forward fails the job. The remote branch is unchanged if the push does not happen. A same-commit rerun is a new commit that replaces that SHA's files. It is not a history rewrite.

The measure job fetches `chore/valuation-history` read-only so the CSV rebuild sees prior snapshots. The publish job does not run `pnpm measure`.

No issues API, no `gh pr`, no Slack, no third-party action beyond the pinned list above.

## Also fix (R7, AC6)

Still open on `b9b1bdc7`. None of these dropped out.

- **Typecheck.** Add `scripts/measure/tsconfig.json` (`strict`, `noEmit`, `module` and `moduleResolution` `NodeNext`) covering `scripts/measure/**/*.ts` and `scripts/measure-codebase.ts`. Change the root `typecheck` script to `turbo run typecheck && tsc -p scripts/measure/tsconfig.json --noEmit`. Fix the two known strict errors: the `CoverageOptions` union in `wrapper.test.ts`, and Vite types for `vitest.measure.config.ts` (the project resolves `vite` from the root install). `ci-pr.yml` already runs `pnpm typecheck` (`:112`). This plan does not add a job to `ci-pr.yml`.
- **Churn, revert to `7e2dab47`.** These diffs are formatting, plus one extra statement. No later commit touched the files.
  - `apps/api/src/controllers/rptController.ts` — whitespace only.
  - `apps/api/src/services/cdr/CdrNoahKbExportImportService.ts` — import wrap only.
  - `apps/api/src/services/noahEs/__tests__/noahEsActionLocator.test.ts` — wrap only.
  - `docs/research/QVR-81.md` — table spacing only.
  - `tests/integration/bullseye/default-chart.test.ts:42-44` — the added `DELETE FROM platform_setting`. Revert the statement. The following `INSERT … ON DUPLICATE KEY UPDATE` stays, as it was at `7e2dab47`.
- **Missing tests** are the rows in the test table for `sloc`, `walk`, `repoFacts`, `render`, `runCoverage`, and `measure-codebase`. The wrapper test loads `vitest.measure.config.ts` through its default export and expects empty coverage thresholds. It stops grepping for `mergeConfig`.
- **`isTestPath`.** A path under `__tests__/` counts as a test only when it is `.ts` or `.tsx`. `apps/api/src/cdr/__tests__/patient.json` does not add `testLinesNet`.
- **`serviceFiles`.** Use `!isTestPath(file)` at `sloc.ts:200`.
- **Function length.** Split `main`, `renderReport`, `collectRepoFacts`, and `collectSloc` as named above. Behavior tests call the same public functions.
- **Doc sentence.** `CODEBASE_VALUATION.md:128` becomes: deploy runs `pnpm test`, and `turbo.json` makes `test` depend on `test:coverage`, so the file-scoped coverage gate runs on deploy. Deploy does not re-run `pnpm test:integration`. After the detector fix, `:100` and `:155` stop saying dimension 4 was scored by hand because the script printed 0. The weekly job does not edit this file.
- **Fixture path.** `coverage.test.ts:51` uses `/tmp/quiver/apps/api/src/a.ts`.

## Docs the implementation edits (R6)

`CODEBASE_VALUATION.md` gains a short paragraph that names branch `chore/valuation-history`, `valuation-trend.csv`, `reports/<sha>.md`, and `docs/valuation-trend-queries.sql`. It states that cron `0 9 * * 1` fires at 3 AM CT in winter and 4 AM CT during daylight time (Radar RD248P-2). It states that the rebuild estimate does not trend by design: the rebuild range and the integrity and security scores are hand-set, the report shows no week-over-week delta for them, and it notes when a hand-set value changes (Radar RD248P-1). The paragraph does not contain a URL. The weekly run does not rewrite the curated numbers. `CODEBASE_VALUATION_MAINTENANCE.md` gains one paragraph: the weekly job is not a refresh, those hand-set numbers move only when a person edits `scripts/valuation-overrides.json` in the same change as the doc, and dimension 4 no longer needs a hand score.

## Sensitivity (R5, AC5)

Snapshots, the CSV, the committed report, the log, and the job summary stay in this private repo. They omit secrets, env values, token values, account identifiers, hostnames, absolute developer paths, and advisory detail beyond a count. R5 has no exception for a run URL (Bob F3, Blackhat). The weekly JSON stores the numeric run id and does not store a URL or a hostname. The weekly JSON does not carry advisory counts at all. Repo-relative paths that the measure tool already emits (guarded-route paths) may stay inside the JSON evidence. They are not absolute developer paths. The publish allowlist cannot add a workflow file. `docs/valuation-trend-queries.sql` follows the same omission rules. A later change to repo visibility has to reckon with `chore/valuation-history` history first. That sentence is already the spec; this plan does not add a visibility change. The job summary's run link is built from the workflow run context at render time and is not stored in the snapshot.

## Tests

Entry points: `runMeasure` in `scripts/measure-codebase.ts` (the function `pnpm measure` calls), `parseWorkflow` on the real `ci-pr.yml`, `buildTrendCsv` and `renderTrendReport`, and `.github/workflows/valuation.yml` read by `scripts/measure/__tests__/valuationWorkflow.test.ts`. A test that only checks an exported constant is not in this list. Reverting the named change turns the named test red (`R10.1`).

| Id | Proves | Entry | The change that turns it red |
| --- | --- | --- | --- |
| QVR-248-R1-window | R1 window | `gitLogSinceArgs('2026-11-23T09:00:00Z')` | Restore `--since=90 days ago`, or read `Date.now`. The expected since/until literals no longer match, including after `Date.now` is stubbed to another month |
| QVR-248-AC1 | AC1 | `runMeasure` twice on a temp repo | Between runs, set the clock forward, `TZ=Pacific/Honolulu`, a parent `MEASURE_SENTINEL`, and a `.env` with `MEASURE_DOTENV=1`. Dropping the commit-date anchor, the env allowlist, or `envFile: false` makes a non-run field differ. Run fields are the only ones excluded |
| QVR-248-AC1-argv | R1 weekly command | workflow file via the workflow test | The measure step is not exactly `pnpm measure --coverage --integration`, or `--audit` appears |
| QVR-248-AC1b | AC1b | `methodStamp` and `renderTrendReport` | Change one input at a time (measure-dir commit, driver commit, scope-rules hash, node `v24.22.3` → `v24.22.4`, package manager, lockfile byte). The stamp hex changes and the report contains `New baseline`. The known vector above must hash to `521bcf7ed934f33e522f81527d6281699a89eba7e2bfca9d5f5979ee96d14b4f` |
| QVR-248-AC1-audit | R1 advisories | `weeklySnapshot` | Pass two different audit count objects. Any byte of the weekly JSON changes, or `hardening_advisories` is not `not_measured_weekly` with an empty value |
| QVR-248-AC2 | AC2 | `parseWorkflow` on the real `ci-pr.yml` bytes | Delete the filter / turbo / vitest-integration patterns. The real file no longer yields both `pnpm test` and `pnpm test:integration`, or `scoreCi` is not `2`. A fixture of `pnpm test:coverage` and `pnpm test:scripts` must not count as unit |
| QVR-248-AC3 | AC3 workflow shape | `valuationWorkflow.test.ts` reads `valuation.yml` | Cron is not `0 9 * * 1`; `workflow_dispatch` is missing; a `pull_request` or `pull_request_target` key appears; workflow `contents` is not `read`; more than one job has `contents: write`; the write job has any other permission key; the guard step is not before the first `git` write; the only push is not `HEAD:refs/heads/chore/valuation-history`; `--force` appears; `runs-on` is not `ubuntu-24.04`; `fetch-depth` is not `0`; `persist-credentials` is not `false` on the measure checkout; node-version is not `24.22.3`; an action `uses` is not one of the five SHAs |
| QVR-248-AC3-push | R2 write discipline | `publishValuationHistory.sh` with `git` stubbed on `PATH` | Call it off the default branch, with `--force`, or with a second path such as `.github/workflows/x.yml`. It exits non-zero and the stub records no `push`. A clean allowlisted tree records one fast-forward push |
| QVR-248-AC4 | AC4 CSV | `buildTrendCsv` on two committed fixture snapshots | The bytes differ from the committed `scripts/measure/__tests__/fixtures/valuation-trend.csv`. The fixture covers a wrong unit literal, a bad date, a short SHA, a duplicate key, an out-of-order row, a missing `sloc_prod` package row, and a non-empty `hardening_advisories` value. One literal row the fixture must contain: `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa,2026-11-23T09:00:00Z,4242,<64 hex>,sloc_prod,total,all,10,lines,measured` |
| QVR-248-AC4-unit | Bob F1 | `buildTrendCsv` | A `file_count` total row whose unit is not `count`. `entity_count` uses `count` as well. Writing `files` for `file_count` turns this red. The fixture row is `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa,2026-11-23T09:00:00Z,4242,<64 hex>,file_count,total,all,3,count,measured` |
| QVR-248-AC4-replace | R3 rerun | `buildTrendCsv` after replacing one SHA's JSON | The other SHA's rows stay byte-identical and the replaced SHA has one set of rows, not two |
| QVR-248-AC4-report | R4, AC4 baseline | `renderTrendReport` | Two stamps that differ do not produce `New baseline`. A `sloc_prod` total moving from `10` to `12` does not produce `+2`. Equal stamps produce `New baseline` |
| QVR-248-RD248P-1 | Radar RD248P-1 | `renderTrendReport` | Two snapshots whose `rebuild_usd_low` moves from `3700000` to `3800000`, and whose integrity score moves, produce a week-over-week delta, omit `hand-set`, or omit `Hand-set value changed`. A measured `sloc_prod` move in the same pair must still produce `+2`. Labeling those override rows `measured` turns this red |
| QVR-248-AC4-duck | R3b DuckDB | workflow test plus `package.json` text | The string `duckdb` appears in `package.json` or any workflow `run` step. The SQL file is not required to execute |
| QVR-248-AC5 | R5, AC5, Bob F3 | `weeklySnapshot` and `renderTrendReport` on a fixture that includes `/Users/someone/quiver`, `AWS_SECRET_ACCESS_KEY`, and an advisory count | Any of those strings appears in the JSON, the CSV, or the committed report. The JSON has a `url` field, contains `https://`, or contains a hostname. `run.id` is not the decimal string `4242`. `runner.name` appears in the workflow. The database-name interpolation at `runCoverage.ts:141-143` remains. The workflow summary step stops building the run link from the run context, or that link is passed into `weeklySnapshot` |
| QVR-248-AC6-typecheck | AC6 typecheck | read `package.json` | The `typecheck` script no longer runs `tsc -p scripts/measure/tsconfig.json --noEmit`. CI's existing `pnpm typecheck` step is what fails on a strict error |
| QVR-248-AC6-delete | R7 churn | read `tests/integration/bullseye/default-chart.test.ts` | The source contains `DELETE FROM platform_setting` |
| QVR-248-AC6-json | R7 history | `summarizeHistory` | A numstat fixture adds lines to `apps/api/src/cdr/__tests__/patient.json` and `testLinesNet` is not `0`. A sibling `.test.ts` still adds |
| QVR-248-AC6-service | R7 sloc | `collectSloc` on a temp tree | `apps/api/src/services/__tests__/a.ts` counts as a service file. Only `apps/api/src/services/real.ts` may count. `real.test.ts` must not |
| QVR-248-AC6-path | BH220-1 | `packageIdFor` | The argument is not `/tmp/quiver/apps/api/src/a.ts`, or the result is not `api` |
| QVR-248-AC6-wrapper | R7 wrapper | import `vitest.measure.config.ts` default | The test sets the four keys the wrapper reads, then imports it. Resolved coverage thresholds are not `{}`. This does not copy an arbitrary parent `MEASURE_*` key. Grepping the file for `mergeConfig` is not the assertion |
| QVR-248-AC6-modules | R7 missing tests, Bob F2 | `walkFiles`, `collectRepoFacts`, `renderReport`, `coverageChildEnv` | `walkFiles` returns a path under `node_modules` or `_sandbox`. `collectRepoFacts` on a temp repo misses a guarded route whose test does not assert `403`. `renderReport` drops the production-lines literal. The parent env has `MEASURE_SENTINEL` set and the child env still contains it, or `TZ` is unset. This row stays green while `MEASURE_SENTINEL` is set on the parent. Copying parent `MEASURE_*` keys into the allowlist turns it red |
| QVR-248-AC6-doc | R7 doc, R6, RD248P-2, RD248P-1 | read `CODEBASE_VALUATION.md` | It no longer says deploy's `pnpm test` depends on `test:coverage`, or it lacks `chore/valuation-history`, `valuation-trend.csv`, `3 AM CT in winter and 4 AM CT during daylight time`, or `does not trend by design` |
| QVR-248-AC7 | AC7 | workflow test | Any of `issues:`, `pull-requests:`, `gh issue`, `gh pr`, `slack`, or a step whose `run` posts somewhere other than the job summary |

`pnpm test:scripts` turns on v8 coverage for `scripts/measure` with a 90% line and branch threshold on the new files (`R10.3`'s package gate does not cover this tree). The new tests are the ones that satisfy that number. Coverage is not the proof; the red rows above are.

AC3's live append, AC3's cron firing, and AC5's look at a real log are not these rows. See "Proved only after a real run".

## Proved only after a real run

These are not green in the implementation pull request. Naming them here is the point of the split.

- **AC3 schedule.** Only the first Monday run shows that GitHub fired `0 9 * * 1`. A manual dispatch does not prove the cron. The workflow test proves the string.
- **AC3 append.** The first `workflow_dispatch` on the default branch, after Mark has created `chore/valuation-history` and the ruleset, shows one new snapshot, one report, that commit's CSV rows, and the job summary. This plan run does not dispatch it. The implementation pull request does not dispatch it.
- **AC3 ruleset.** Mark's ruleset is what blocks this token from pushing the default branch, creating a tag, or opening a pull request. A green publish does not prove that. The shell test proves the workflow never asks to.
- **AC5 on the live log and summary.** Blackhat's confirmation of the real job log and job summary waits until that first dispatch. The fixture test above is what the implementation PR can prove.

AC1, AC1b, AC2, AC4, AC6, and AC7 are proved in PR CI by the rows above, before any scheduled run.

## Left to a human

The card has no line that starts with `Human step:`. These are the person steps the card and the sign-off still name. The implementation does not fake them.

- Mark creates `chore/valuation-history` with a data-only README before the first run. The workflow refuses to create the branch.
- Mark adds the ruleset that blocks GitHub Actions on this repo from pushing the default branch, creating tags, and opening pull requests. Radar `6b555c15` and LeBron `a98c1daa` both leave this to him. The workflow cannot express a ruleset.
- A person makes the first `workflow_dispatch` on the default branch after those two exist, and Blackhat reads that run's log and summary for AC5.
- The cron itself is in the workflow file. There is no separate schedule to click. Once the file is on the default branch, GitHub is the clock.

## Deploy order

No migration and no API deploy. Order:

1. Mark merges the implementation pull request to master. Only Mark merges.
2. Before the next Monday 09:00 UTC, and before any manual dispatch, Mark creates the branch and the ruleset. If the workflow is on master and the branch is missing, `guard` fails red and writes nothing.
3. A person may dispatch once. Otherwise the next Monday is the first scheduled run.

If the measure job fails, the artifact step does not run, `publish` does not run, and `chore/valuation-history` is unchanged. If `publish` fails before `git push` returns success, the remote branch is unchanged. The push is one fast-forward of one commit that contains the snapshot, the report, and the rebuilt CSV together.

## Out of scope

- Creating `chore/valuation-history`, dispatching the workflow, editing release workflows, or creating a tag.
- Editing `ci-pr.yml`, `deploy-test.yml`, `release-prod.yml`, or `sanitize-image.yml`.
- Recomputing the WBS from LOC, running `pnpm audit` weekly, opening alerts, or adding DuckDB.
- A product route, an api-client method, or a UI. This change is the CLI, the workflow, and the docs named above.
- PHI audit logging. The command does not read patient data. There is no `req.audit.log` call to add.
- Clinical reference data. None of these tests encode a standard, a norm, or a calibration table.

## Cost

One GitHub-hosted `ubuntu-24.04` runner per week, plus a MySQL 8.4 service, for the existing `pnpm measure --coverage --integration` command, with `timeout-minutes: 180`. A second run that week queues (`cancel-in-progress: false`) instead of cancelling a push. PR CI pays for the fixture `runMeasure`, not for a second full coverage of the monorepo (`R0.1`). The data branch is git history in this repo. No new bucket, role, or Terraform (`R0.3`). A failed run is a red workflow and an unchanged branch (`R0.4`).
