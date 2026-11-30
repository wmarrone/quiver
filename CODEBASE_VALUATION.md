# Quiver Codebase — Replacement Cost Valuation

> **As of:** 2026-11-21 · **Git SHA:** `3f4d4d9f` · **Scope:** functional parity at shipped state
>
> Methodology and refresh instructions: [CODEBASE_VALUATION_MAINTENANCE.md](./CODEBASE_VALUATION_MAINTENANCE.md)
>
> Counts are from a clean worktree at that SHA. The measurement tooling under `scripts/measure/` is part of the total and is not a product subsystem.

A weekly job on the `chore/valuation-history` branch appends `valuation-trend.csv` and `reports/<sha>.md`. The schedule is `0 9 * * 1`, which is 3 AM CT in winter and 4 AM CT during daylight time. Query the CSV with [docs/valuation-trend-queries.md](docs/valuation-trend-queries.md). The rebuild estimate does not trend by design.

## Summary

| Metric                         | Value                                                            |
| ------------------------------ | ---------------------------------------------------------------- |
| **Mid-range rebuild estimate** | **$3.7M–$5.1M**                                                  |
| **Hardening adjustment**       | **0%** (raw band +5% at H 66.7, capped)                          |
| **Rebuild effort**             | **93–130 person-months** (~7.8–10.8 person-years)                |
| **Total TypeScript SLOC**      | ~531,000                                                         |
| **Hardening score**            | **66.7 / 100** (band +5%, capped at 0%)                          |
| **Highest-cost asset**         | Suno dual-channel ingest + NOAH clinical decode                  |
| **Biggest cost premium**       | HIPAA compliance + audiology domain + vendor reverse engineering |

## What this measures (and what it does not)

This document estimates **replacement cost** — what a competent team would spend to rebuild this codebase from scratch to the same functional and compliance bar.

It is an **asset floor** for build-vs-buy and tech diligence. It is **not**:

- Company enterprise value (EV)
- ARR / revenue multiples
- Sale price or fundraising valuation

---

## Measured size

Counts exclude `node_modules/`, `dist/`, `.turbo/`, `.next/`, `_sandbox/`, `_localdata/`, `coverage/`, `.git/`, and `.terraform/`. Produced by `pnpm measure --coverage --integration --audit` on 2026-11-21. The run used `TZ=UTC` and a missing dotenv path, so the local `apps/api/.env` did not load and the environment matched CI.

| Metric                        | Value                                                                                                                                           |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Total SLOC (TypeScript / TSX) | 531,118                                                                                                                                         |
| Production SLOC               | 305,932                                                                                                                                         |
| Test SLOC                     | 225,186                                                                                                                                         |
| Test-to-code ratio            | 42.4%                                                                                                                                           |
| Source files (TS / TSX)       | 3,284                                                                                                                                           |
| Test files                    | 1,096                                                                                                                                           |
| DB entities                   | 111                                                                                                                                             |
| DB migrations                 | 150                                                                                                                                             |
| API route files               | 53                                                                                                                                              |
| API route modules             | 44                                                                                                                                              |
| API service files             | 428                                                                                                                                             |
| React component files         | 216                                                                                                                                             |
| React components              | 199                                                                                                                                             |
| Terraform LOC                 | 13,280                                                                                                                                          |
| External integrations         | Suno HTTP harvest, Suno nightly CSV (SFTP), Sage/Wipfli SFTP, NOAH KB import, NOAH ES webhook, Cognito + OTP Lambda, KMS (central + app-fields) |

The area rows below do not sum to the total. The remainder is TypeScript outside those trees (`scripts/`, root `tests/integration/`, `infra/ops/sanitize`, `packages/definitions`, `apps/sidecar`, `apps/ztheme`, and smaller packages).

Route files and component files are the `find` counts, and they include tests. Route modules and React components are those same trees with test files removed.

### Breakdown by area

| Area                                   | Files | Lines   |
| -------------------------------------- | ----- | ------- |
| API (`apps/api`)                       | 1,569 | 274,778 |
| Web (`apps/web/src`)                   | 658   | 100,909 |
| Shared types (`packages/types/src`)    | 287   | 31,570  |
| Shared UI (`packages/core-ui/src`)     | 181   | 22,779  |
| API client (`packages/api-client/src`) | 61    | 6,753   |
| Care guest app (`apps/care`)           | 6     | 649     |
| Apex kiosk app (`apps/apex`)           | 12    | 1,618   |
| Cognito OTP Lambda + email branding    | 4     | 210     |

### Domain-specific (excl. tests)

| Area                                       | Lines  |
| ------------------------------------------ | ------ |
| CDR adapters (`apps/api/src/cdr`)          | 9,821  |
| CDR services (`apps/api/src/services/cdr`) | 17,664 |
| — Suno file feed importers                 | 3,914  |
| — inbound CSV splitter                     | 1,880  |
| — Sage republish                           | 801    |
| VCP analytics engine                       | 11,211 |
| Bullseye REM scorer                        | 1,057  |
| Arrow Speech Index engine                  | 2,422  |
| IWMS operational services                  | 3,543  |
| IWMS locations services                    | 718    |

Four trees that are new or newly large sit outside the script's domain table. These counts are production TypeScript only (no tests, no `__tests__`, no `dist`), counted with `rg` and the same exclusions. They are not script output.

| Tree                                                    | Lines  |
| ------------------------------------------------------- | ------ |
| Sanitize pipeline package (`infra/ops/sanitize`)        | 16,613 |
| Assistant MCP server (`apps/api/src/mcp`)               | 3,891  |
| Metric definitions package (`packages/definitions/src`) | 3,072  |
| Suno sidecar Chrome extension (`apps/sidecar/src`)      | 1,609  |

---

## Reliability and hardening

Method: [CODEBASE_VALUATION_MAINTENANCE.md](./CODEBASE_VALUATION_MAINTENANCE.md). Six of the eight dimensions, including CI enforcement, are scored by `scripts/measure/score.ts` as printed. The detector reads the sharded unit jobs and the integration shard. Dimensions 6 and 7 are judgment, each with the evidence under the scorecard.

### Validation inventory

Coverage is v8, measured 2026-11-21, with thresholds off. API totals merge the unit suite and the MySQL integration suite. `n/m` means the package had no measured source files.

| Package    | Files measured | Line % | Branch % |
| ---------- | -------------- | ------ | -------- |
| API        | 825            | 80.8%  | 83.9%    |
| Web        | 492            | 63.7%  | 73.6%    |
| Apex       | 7              | 43.7%  | 82.8%    |
| Care       | 0              | n/m    | n/m      |
| Types      | 222            | 91.1%  | 89.1%    |
| Core UI    | 148            | 46.5%  | 85.8%    |
| API client | 45             | 41.2%  | 79.7%    |

Weighted branch coverage, 70% on `apps/api/src/services/` and `apps/api/src/cdr/` and 30% on the rest, is **83.3%**.

| Signal                          | Value                                                                                                                                                                                                                      |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Test files                      | 1,096 (225,186 lines, 42.4% of TypeScript)                                                                                                                                                                                 |
| MySQL integration files         | 65                                                                                                                                                                                                                         |
| Browser end-to-end              | none                                                                                                                                                                                                                       |
| Post-deploy smoke               | `scripts/smoke.ts`, run from the deploy workflow                                                                                                                                                                           |
| Test files that assert HTTP 403 | 114                                                                                                                                                                                                                        |
| Guarded route modules           | 31, of which 3 have no 403 denial test                                                                                                                                                                                     |
| Coverage gate                   | file-scoped, 139 files named in a 90% gate                                                                                                                                                                                 |
| PR CI                           | lint, typecheck, `pnpm test:scripts`, unit tests in sharded jobs (`api-unit`, `web-unit`, `unit-rest`), integration shards, migration lint, terraform validate, gitleaks, ingest guard, sanitize integration               |
| Deploy CI                       | lint, typecheck, unit tests (`pnpm test`, and `turbo.json` makes `test` depend on `test:coverage`, so the file-scoped coverage gate runs on deploy), migration lint, smoke. Deploy does not re-run `pnpm test:integration` |
| Charter tiers                   | 6 Automated, 42 Reviewable, 30 Aspirational (`docs/dev/engineering-standards.md`)                                                                                                                                          |
| TypeScript `strict`             | on in `packages/tsconfig/base.json`                                                                                                                                                                                        |
| Zod schema files                | 65 under `packages/types/src/schemas/`                                                                                                                                                                                     |

### Discipline over time

Non-merge commits. A production-src commit changes a non-test `.ts` or `.tsx` file under `src/`.

| Window           | Production-src commits | Also changing a test | Ratio     | Test-only commits | Net production lines | Net test lines |
| ---------------- | ---------------------- | -------------------- | --------- | ----------------- | -------------------- | -------------- |
| Trailing 90 days | 347                    | 323                  | **93.1%** | 148               | +377,278             | +744,432       |
| All history      | 607                    | 515                  | 84.8%     | 167               | +545,056             | +799,526       |

The trailing-90-day ratio is the one the score uses (the window has more than 10 production-src commits). Most code-changing commits in that window also change a test. That is the record of effort going into verification, separate from the coverage percentage.

Read the two net-line columns as churn, not growth. Both exceed what is in the tree today. One commit, `22c57f327` (2026-10-27, titled "Merge pull request #66"), has no parent and adds 2,517 files, which is +249,951 production lines and +142,019 test lines on its own. Without it the all-history production figure is about 295,000, which is close to the 305,932 lines present. The net test column is also larger than the 225,186 TypeScript test lines because the script counts any file under `__tests__/`, including JSON fixtures. The ratio columns are not affected.

### Hardening scorecard

H = 16 / 24 × 100 = **66.7**.

| #   | Dimension                               | Mode     | Score | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --- | --------------------------------------- | -------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Test depth and coverage                 | auto     | 3     | Weighted branch 83.3%. Trailing-90-day test-accompanied commits 93.1%, which clears the 70% bar for a 3.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2   | Negative-path and authorization testing | auto     | 2     | 3 of 31 guarded route modules have no test that both names the module and asserts 403. Gap ratio 9.7%, inside the band for a 2.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 3   | Integration realism                     | auto     | 2     | 65 MySQL suites and a post-deploy smoke script. No Playwright or Cypress config, so the score stops at 2.                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 4   | CI enforcement                          | auto     | 2     | `.github/workflows/ci-pr.yml` runs lint, typecheck, and unit tests (jobs `api-unit`, `web-unit`, `unit-rest`), plus integration shards, migration lint, and terraform validate. The detector matches `pnpm --filter … test`, `turbo run test`, and `pnpm exec vitest run --config vitest.integration.config.ts`. The deploy workflow does not re-run integration. CI has no dependency scan (gitleaks is a secrets scan). The coverage gate is file-scoped (139 files), not `src/**`. Those three misses keep the score at 2.                              |
| 5   | Static and contract guarantees          | auto     | 2     | `strict` is on, 65 Zod schema files, migration lint in CI. Automated charter rules are 6 of 78 (7.7%), under the 50% bar for a 3.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 6   | Data integrity and ingest resilience    | judgment | 2     | Leases: `orgIngestLease.ts`, `sunoSplitLease.ts`, `sagePublishLease.ts`, and `cohortRecomputeLease.ts` for the KPI job. The splitter records `parked`, `kind_disagreement`, and `byte_mismatch` (`sunoSplitJob.ts`, `sunoStreamSplit.ts`). NOAH event drain caps retries (`NOAH_ES_EVENT_ATTEMPT_CAP` in `noahEsEventDrain.ts`). NOAH parse rejections are now stored (migration `NoahEsParseRejections`, `tests/integration/noah-es/capture-rejections.test.ts`). A 3 needs a retention test on every ingest channel, and that was not verified for each. |
| 7   | Security and PHI controls               | judgment | 1     | 128 `audit.log(` call sites and 6 rate-limit modules. Helmet still runs with `contentSecurityPolicy: false` in `apps/api/src/app.ts`. Seven High findings are open in `docs/dev/craftsmanship-audit.md`, which the rubric scores as 1. `docs/dev/audit.md` has no open Critical or High.                                                                                                                                                                                                                                                                   |
| 8   | Operational resilience                  | auto     | 2     | 28 CloudWatch alarms, prod Aurora backup retention 35 days, prod deletion protection, 5 versioned buckets. No WAF resource and no GuardDuty reference under `infra/envs/`.                                                                                                                                                                                                                                                                                                                                                                                 |

### Per-subsystem hardening

Branch coverage below 40% is low. Unmeasured coverage is not treated as low. A `phi`, `ingest`, `authz`, or `financial` row with a low-coverage or denial-test gap is residual risk High. The same gap on `commodity` is Med. Infra production lines are Terraform. Alarm counts are name matches. The infra row's 7 alarms are the platform alarms (ALB, ECS, Aurora, work queue), not a subset of the others.

A row's production lines are the prefixes in `scripts/measure/subsystems.ts`, including that feature's controllers and service trees. About 62,975 production lines still match no prefix, up from about 36,000. The largest leftovers are cross-cutting `apps/api/src/services` (assistant, audit, field encryption, work queue, consent) at 14,348, migrations at 8,473, entities at 5,298, the ztheme showcase, the assistant MCP server at 3,891, and `apps/api/src/db`. `packages/definitions` and `apps/sidecar` have no prefix either. Those lines do not move a row's residual risk.

The infra row's 157 test files include 149 from the sanitize package under `infra/ops/sanitize`, because the `infra/` prefix matches TypeScript too. The row's production lines count Terraform only, so the package's 16,613 production lines are not in that figure. Sanitize is not a coverage target, so the row shows `n/m`.

| Subsystem                         | Criticality | Prod lines | Test files | Line % | Branch % | Denial tests | Routes lacking 403 | MySQL suites | Gated | Alarms | Residual |
| --------------------------------- | ----------- | ---------- | ---------- | ------ | -------- | ------------ | ------------------ | ------------ | ----- | ------ | -------- |
| HIPAA AWS infra                   | phi         | 13,280     | 157        | n/m    | n/m      | 0            | 0                  | 0            | no    | 7      | Low      |
| Multi-tenant auth + org graph     | authz       | 17,627     | 78         | 73.6%  | 75.2%    | 25           | 2                  | 24           | yes   | 1      | **High** |
| Suno file feed + SFTP + Sage      | ingest      | 6,784      | 32         | 79.7%  | 78.2%    | 2            | 0                  | 0            | no    | 5      | Low      |
| Suno HTTP + NOAH decode           | ingest      | 18,799     | 84         | 86.7%  | 84.1%    | 4            | 0                  | 8            | yes   | 9      | Low      |
| CDR core                          | phi         | 16,368     | 46         | 87.3%  | 85.1%    | 1            | 0                  | 0            | yes   | 0      | Low      |
| VCP analytics + planner           | financial   | 13,317     | 55         | 88.6%  | 86.5%    | 2            | 0                  | 7            | no    | 0      | Low      |
| Bullseye REM + Arrow Speech Index | phi         | 3,933      | 15         | 91.3%  | 89.0%    | 3            | 0                  | 1            | yes   | 0      | Low      |
| IWMS / facilities ops             | commodity   | 14,433     | 53         | 66.7%  | 78.7%    | 13           | 1                  | 0            | yes   | 0      | Med      |
| Guest plane + questionnaires      | phi         | 4,697      | 17         | 74.2%  | 80.5%    | 3            | 0                  | 0            | no    | 0      | Low      |
| Web app                           | phi         | 83,456     | 205        | 64.9%  | 74.0%    | 11           | 0                  | 0            | no    | 0      | Low      |
| Shared packages                   | commodity   | 46,514     | 113        | 65.8%  | 86.9%    | 0            | 0                  | 0            | yes   | 0      | Low      |

Routes the heuristic flags, by subsystem:

- Auth: `externalCredentials.ts`, `operatorDocs.ts`
- IWMS: `operationalImport.ts`

Last refresh the list also held `documents.ts`, `opsLicenses.ts`, and the guest `questionnaires.ts`. All three now have a denial test that names them and asserts 403, so the guest row dropped from residual High to Low.

Arrow Speech Index is not on that list. `arrowSpeechIndexController.test.ts` expects 403 when `canAccessPhi` is false, so the row is residual Low. That test does not mount the route's `requirePhiAccess()` middleware.

A denial test counts when it names the route file or the controller the route calls, and asserts 403. A directory that only shares the basename (`src/cdr/`, `services/rpt/`) does not count. `rptSetupSuggestions.denial.test.ts` still counts for `routes/rpt.ts` because it imports `rptController` and asserts 403. That test mounts `requireFeature` on copied paths rather than importing the route file. CDR stays covered because other tests import `routes/cdr`.

### Dependency advisories

`pnpm audit` on 2026-11-21. CI does not run this scan.

| Severity | Count |
| -------- | ----- |
| Critical | 5     |
| High     | 50    |
| Moderate | 80    |
| Low      | 19    |
| Info     | 0     |

### Known gaps and accepted risk

Open findings follow the delete-on-fix logs. Counts are the current severity lines, not the historical "was High" wording.

| Log                               | Critical | High | Medium | Low | Informational |
| --------------------------------- | -------- | ---- | ------ | --- | ------------- |
| `docs/dev/audit.md`               | 0        | 0    | 1      | 5   | 2             |
| `docs/dev/craftsmanship-audit.md` | 0        | 7    | 17     | 7   | 1             |
| `docs/dev/audit-ui.md`            | 0        | 0    | 4      | 5   | 2             |

The accepted-tradeoff register in `docs/dev/engineering-standards.md` has 28 rows, up from 25. The R8 exception register has 17 rows, up from 5. Twelve of the 17 are `Resource: "*"` or cluster-wide exceptions for the sanitize pipeline's roles. This section points at those registers. It does not restate them.

The findings cap is the seven High lines in `docs/dev/craftsmanship-audit.md`. No `phi` or `ingest` row is residual High this refresh, so the residual-risk cap is not in play. Auth is residual High on `externalCredentials.ts` and `operatorDocs.ts`; authz High does not cap the mid-range dollars.

---

## Subsystem rebuild estimate (WBS)

Experienced team, greenfield, same scope and HIPAA bar. Person-months (PM) are engineering effort. Hardening is applied once, as the adjustment on the mid-range dollars, rather than as a percent on every row.

Do not scale PM linearly with LOC. Domain integration and compliance dominate. Since the 2026-10-16 refresh, production TypeScript grew about 26% (243,678 to 305,932) and test lines nearly doubled (118,686 to 225,186), without a new EHR adapter. What is new is the sanitize pipeline, KPI history with the shared metric-definitions package, consent documents, assistant MCP write tools, and NOAH ES parse-rejection capture. Infra and VCP moved the most. Six other rows moved one person-month (auth, CDR core, Suno HTTP and NOAH, guest, web, shared packages). The file-feed row, Bullseye and ASI, and IWMS did not move.

| Subsystem                                                                 | Difficulty  | Est. PM       | Notes                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------- | ----------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HIPAA AWS infra (Aurora, ECS, Cognito, CloudFront, KMS, SFTP, docs, jobs) | High        | 9–12          | Was 6–9. Adds the sanitize pipeline (ADR-0019): a 2,548-line Terraform environment, five scoped roles, a clone-only mode with a provenance gate, a reaper, and a 16,613-line package. Taken at the top of the new-infra-module rule (+3). Terraform 13,280 lines (was 9,791). SFTPGo relay, app-fields CMK, documents bucket, precompute. |
| Multi-tenant auth + org graph + feature catalog                           | High        | 8–11          | Was 7–10. Assistant write tools over MCP with write idempotency and scope-level grants. ADR-0004 grants; OU / BA-CE; encrypted IdP and EHR secrets. Branch coverage 75.2%. Residual High on external credentials and operator docs; that does not cap the mid range.                                                                      |
| CDR core (entities, provenance, ingest graph, billing / visits / devices) | Very high   | 12–16         | Was 11–15. Adjustment-type mapping, concession-mapping revisions, and line-item delivery dates. Branch coverage 85.1%.                                                                                                                                                                                                                    |
| Suno HTTP adapter + NOAH clinical decode / KB import                      | **Extreme** | 15–21         | Was 14–20. NOAH ES parse rejections are now stored and shown to reviewers, parse caps were raised, and format 502 Weber masking was added. Vendor APIs, HIMSA/NOAH XML, NOAH ES webhook. Branch coverage 84.1%. Still the largest moat.                                                                                                   |
| Suno file feed + SFTP + Sage republish                                    | **Extreme** | 8–12          | ADR-0007. Splitter parks bad files. Branch coverage 78.2%. Unchanged.                                                                                                                                                                                                                                                                     |
| VCP analytics + planner                                                   | High        | 9–12          | Was 7–9. KPI history (monthly snapshot table, cohort recompute lock and receipts) and the shared metric-definitions package, which is a new KPI module (+2 to +3 of the +2–4 rule). Includes Archimedes. Branch coverage 86.5%.                                                                                                           |
| Bullseye REM + Arrow Speech Index                                         | High        | 5–7           | Unchanged. The ASI hearing-level fix removed RETSPL from the score and overlay. Residual Low. The controller test expects 403 when `canAccessPhi` is false. The route middleware `requirePhiAccess()` is not what that test mounts.                                                                                                       |
| IWMS / facilities ops                                                     | High        | 6–9           | Unchanged. Locations, equipment, vendors, contracts, documents, and RPT. Document upload pinning and fetch-evidence work fit inside the range. Commodity residual Med on `operationalImport.ts`. Branch coverage 78.7%.                                                                                                                   |
| Guest plane + questionnaires (Care / Apex)                                | High        | 5–7           | Was 4–6. Consent documents: authoring, approval, publish, served copies, decisions, and withdrawals behind the `consent.*` and `intake.consent` keys. ADR-0003 isolation is the cost. Residual Low: `questionnaires.ts` now has a 403 denial test.                                                                                        |
| Web app (persona shells, clinical review, admin)                          | Medium–high | 11–16         | Was 10–15. KPI history and metric-definitions pages, marketing guest-download history. Includes marketing services. Branch coverage 74.0%.                                                                                                                                                                                                |
| Shared packages (types, api-client, core-ui)                              | Medium      | 5–7           | Was 4–6. Types source grew from 24,831 to 31,570 lines and core-ui from 16,613 to 22,779.                                                                                                                                                                                                                                                 |
| **Total**                                                                 |             | **93–130 PM** | Was 82–118.                                                                                                                                                                                                                                                                                                                               |

---

## Cost ranges

Applied to 93–130 person-months. Rate assumptions are defined in [CODEBASE_VALUATION_MAINTENANCE.md](./CODEBASE_VALUATION_MAINTENANCE.md).

| Scenario                                      | $ / person-month | Low (93 PM) | High (130 PM) |
| --------------------------------------------- | ---------------- | ----------- | ------------- |
| In-house senior eng (~$180K/yr loaded)        | ~$15K            | $1.4M       | $2.0M         |
| Blended product team (eng + PM + QA + DevOps) | ~$22K            | $2.0M       | $2.9M         |
| US consultancy / dev shop                     | ~$30–40K         | $2.8M       | $5.2M         |
| Healthcare-specialist firm (+30–50%)          | ~$35–50K         | $3.3M       | $6.5M         |

**Per-LOC sanity checks** (531,118 total SLOC):

| Rate                                   | Result  |
| -------------------------------------- | ------- |
| $15/LOC (generic enterprise)           | ~$8.0M  |
| $25/LOC (regulated vertical)           | ~$13.3M |
| $40/LOC (integration-heavy healthcare) | ~$21.2M |

LOC formulas still **overstate** versus WBS for a monorepo that reuses frameworks and shared packages. They overstate more this refresh, because test lines nearly doubled. The headline range stays WBS-anchored, above the blended row, in the consultancy band.

### Credible range for current shipped scope

The maintenance doc gives no formula for the mid and high tiers. This refresh carries forward the per-person-month rates implied by the 2026-10-16 tiers and applies them to the new total, so the movement comes only from the WBS. The mid tier implied about $40K per PM at the low end and $39K at the high end. The high tier implied about $63K and $57K.

| Tier                                                               | Range           |
| ------------------------------------------------------------------ | --------------- |
| Low (optimistic in-house, reuse frameworks)                        | $2.0M–$2.9M     |
| Unadjusted mid (upper half of the consultancy band)                | $3.7M–$5.1M     |
| Hardening adjustment (H 66.7 is +5%, capped at 0%)                 | $0              |
| **Adjusted mid**                                                   | **$3.7M–$5.1M** |
| High (healthcare specialist, full test parity, knowledge transfer) | $5.9M–$7.4M     |

The raw band at H 66.7 is +5%, which would put the mid range at about $3.9M–$5.3M. The high tier starts at $5.9M, so that top would not have changed. The adjustment is $0 because seven High findings are open in `docs/dev/craftsmanship-audit.md`. That findings cap is enough on its own. The second cap, a `phi` or `ingest` row at residual High, is not in play this refresh. The questionnaire route that triggered it last time now has a denial test. Arrow Speech Index is not a cap reason.

If the script's 0 for CI enforcement were used instead of the hand score of 2, H would be 58.3. That is the 0% band, so the dollars would be the same.

A reader who wants the unadjusted figure already has it. The adjusted mid is the same number, with the cap written down.

---

## Complexity factors

| Factor                      | Effect             | Quiver                                                                                                                                                                                                                                                         |
| --------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Regulatory compliance       | 1.5–2.5×           | HIPAA, HITRUST scope, central + app-fields KMS, audit logging, SFTP and documents buckets, and the sanitize pipeline that turns a production clone into a PHI-free pack                                                                                        |
| Domain expertise            | 1.5–3×             | Audiology KPIs, REM fitting, ASI, NOAH/HIMSA formats                                                                                                                                                                                                           |
| Vendor integration          | 2–4× on subsystem  | Suno HTTP harvest + nightly CSV feed + Sage republish + NOAH KB decode + NOAH ES webhook                                                                                                                                                                       |
| Multi-tenancy + org graph   | 1.3–1.5×           | Feature-catalog authz, operating-unit grants, BA/CE, portfolio / investor / practice                                                                                                                                                                           |
| Hardening (scored)          | 0% on the mid tier | H 66.7 would be +5%. Seven open High findings cap the uplift at 0%. Test-to-code ratio moved 9.6 points (32.8% to 42.4%) and API branch coverage moved from 76.4% to 83.9%, but H did not move because no dimension crossed a band.                            |
| Documentation               | −5–10%             | Architecture pages, 20 ADRs, in-product operator docs — offsets some knowledge-transfer risk                                                                                                                                                                   |
| Incomplete features (stubs) | −0–5%              | Bullseye fleet aggregation is the only candidate left, and no code or doc names it. The practice and portfolio financial dashboards are shipped (`/financial/practice`, `/financial/portfolio`, routes added 2026-09-16), so the earlier stub label was stale. |
| Single-author bus factor    | +10–20% risk       | One primary human committer (716 non-merge commits) plus Cursor Agent (344). Two more humans have committed (100 and 38 commits). Docs do not remove the key-person premium, so the range stays.                                                               |

---

## Moat decomposition

Assets with the highest **avoided rebuild cost** if acquired vs rewritten:

| Rank | Asset                                                        | Avoided cost |
| ---- | ------------------------------------------------------------ | ------------ |
| 1    | Suno dual-channel ingest + NOAH decode (HTTP + file feed)    | $800K–$1.5M+ |
| 2    | CDR core (visits, billing, devices, provenance, dual ingest) | $400K–$700K  |
| 3    | HIPAA AWS + SFTP relay + app-fields KMS                      | $250K–$500K  |
| 4    | VCP metric definitions + planner                             | $250K–$500K  |
| 5    | IWMS operational graph                                       | $200K–$400K  |

Generic CRUD (user admin, basic UI shells) is commodity — roughly $300K–$500K of the total and low standalone acquisition value.

The moat ranking and the dollar ranges did not change. The sanitize pipeline raised the infra rebuild effort, but it is internal tooling, not a differentiating asset, so rank 3 was not re-priced. The two ingest rows are residual risk Low (branch coverage 84.1% and 78.2%, leases and park paths on the file feed, and NOAH parse rejections now stored). The guest questionnaire route is no longer a gap. Arrow Speech Index's 403 behavior is tested on the controller. Auth is residual High on external credentials and operator docs, which does not move the dollars.

---

## Quality / maturity signals

The scorecard above is the detail. This table is the short form.

| Signal                         | Status                                                                                          | Impact                                    |
| ------------------------------ | ----------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Migration discipline           | 150 sequential migrations; migration lint on the PR path                                        | Positive                                  |
| Type safety / shared contracts | `strict` on; `packages/types`; 65 Zod schema files                                              | Positive                                  |
| Test discipline                | 93.1% of production-src commits in 90 days also change a test; API branch coverage 83.9%        | Positive                                  |
| Infra-as-code                  | Prod, test, and sanitize Terraform; 28 alarms; 35-day prod backup retention                     | Positive                                  |
| Production deployment          | ECS / Aurora / CloudFront live; smoke on deploy                                                 | Positive                                  |
| Open High findings             | 7 in the craftsmanship log; security audit log has none at High                                 | Caps the hardening uplift                 |
| Dependency scan                | Not in CI. Point-in-time audit: 5 critical, 50 high                                             | Open risk, not in the dollar cap          |
| Feature completeness           | VCP / CDR / IWMS / guest / financial dashboards shipped; Bullseye fleet aggregation unconfirmed | Neutral (rebuild-to-current, not roadmap) |

---

## Changelog

| Date       | SHA        | Summary                                                                                    | Est. range        | H    | API branch | Test-accompanied |
| ---------- | ---------- | ------------------------------------------------------------------------------------------ | ----------------- | ---- | ---------- | ---------------- |
| 2026-06-23 | `be92146`  | Initial valuation                                                                          | $1.5M–$2.0M (mid) | n/m  | n/m        | n/m              |
| 2026-09-12 | `33a5639`  | Dual-channel Suno, IWMS, guest/Q, ASI; retire acquisitions                                 | $3.2M–$4.5M (mid) | n/m  | n/m        | n/m              |
| 2026-10-16 | `32d54ea4` | Size refresh; hardening scorecard. H 66.7, uplift capped at 0%                             | $3.3M–$4.6M (mid) | 66.7 | 76.4%      | 87.3%            |
| 2026-11-21 | `3f4d4d9f` | Sanitize pipeline, KPI history, consent documents, MCP writes. H 66.7, uplift capped at 0% | $3.7M–$5.1M (mid) | 66.7 | 83.9%      | 93.1%            |
