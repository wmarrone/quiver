# Quiver Codebase — Replacement Cost Valuation

> **As of:** 2026-10-16 · **Git SHA:** `32d54ea4` · **Scope:** functional parity at shipped state
>
> Methodology and refresh instructions: [CODEBASE_VALUATION_MAINTENANCE.md](./CODEBASE_VALUATION_MAINTENANCE.md)
>
> Counts include uncommitted files in the worktree. The measurement tooling under `scripts/measure/` is part of the total and is not a product subsystem.

## Summary

| Metric                         | Value                                                            |
| ------------------------------ | ---------------------------------------------------------------- |
| **Mid-range rebuild estimate** | **$3.3M–$4.6M**                                                  |
| **Hardening adjustment**       | **0%** (raw band +5% at H 66.7, capped)                          |
| **Rebuild effort**             | **82–118 person-months** (~6.8–9.8 person-years)                 |
| **Total TypeScript SLOC**      | ~362,000                                                         |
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

Counts exclude `node_modules/`, `dist/`, `.turbo/`, `.next/`, `_sandbox/`, `_localdata/`, `coverage/`, `.git/`, and `.terraform/`. Produced by `pnpm measure --coverage --integration --audit` on 2026-10-16.

| Metric                        | Value                                                                                                                                           |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Total SLOC (TypeScript / TSX) | 362,364                                                                                                                                         |
| Production SLOC               | 243,678                                                                                                                                         |
| Test SLOC                     | 118,686                                                                                                                                         |
| Test-to-code ratio            | 32.8%                                                                                                                                           |
| Source files (TS / TSX)       | 2,343                                                                                                                                           |
| Test files                    | 636                                                                                                                                             |
| DB entities                   | 96                                                                                                                                              |
| DB migrations                 | 130                                                                                                                                             |
| API route files               | 43                                                                                                                                              |
| API route modules             | 39                                                                                                                                              |
| API service files             | 320                                                                                                                                             |
| React component files         | 208                                                                                                                                             |
| React components              | 196                                                                                                                                             |
| Terraform LOC                 | 9,791                                                                                                                                           |
| External integrations         | Suno HTTP harvest, Suno nightly CSV (SFTP), Sage/Wipfli SFTP, NOAH KB import, NOAH ES webhook, Cognito + OTP Lambda, KMS (central + app-fields) |

The area rows below do not sum to the total. The remainder is TypeScript outside those trees (`scripts/`, root `tests/integration/`, and smaller packages).

Route files and component files are the `find` counts, and they include tests. Route modules and React components are those same trees with test files removed.

### Breakdown by area

| Area                                   | Files | Lines   |
| -------------------------------------- | ----- | ------- |
| API (`apps/api`)                       | 1,181 | 201,999 |
| Web (`apps/web/src`)                   | 606   | 93,270  |
| Shared types (`packages/types/src`)    | 236   | 24,831  |
| Shared UI (`packages/core-ui/src`)     | 149   | 16,613  |
| API client (`packages/api-client/src`) | 57    | 6,255   |
| Care guest app (`apps/care`)           | 6     | 594     |
| Apex kiosk app (`apps/apex`)           | 10    | 923     |
| Cognito OTP Lambda + email branding    | 4     | 210     |

### Domain-specific (excl. tests)

| Area                                       | Lines  |
| ------------------------------------------ | ------ |
| CDR adapters (`apps/api/src/cdr`)          | 8,557  |
| CDR services (`apps/api/src/services/cdr`) | 16,582 |
| — Suno file feed importers                 | 3,914  |
| — inbound CSV splitter                     | 1,880  |
| — Sage republish                           | 801    |
| VCP analytics engine                       | 9,773  |
| Bullseye REM scorer                        | 1,021  |
| Arrow Speech Index engine                  | 2,136  |
| IWMS operational services                  | 3,232  |
| IWMS locations services                    | 718    |

---

## Reliability and hardening

Method: [CODEBASE_VALUATION_MAINTENANCE.md](./CODEBASE_VALUATION_MAINTENANCE.md). Six of the eight dimensions are scored by `scripts/measure/score.ts`. Dimensions 6 and 7 are judgment, each with the evidence under the scorecard.

### Validation inventory

Coverage is v8, measured 2026-10-16, with thresholds off. API totals merge the unit suite and the MySQL integration suite. `n/m` means the package had no measured source files.

| Package    | Files measured | Line % | Branch % |
| ---------- | -------------- | ------ | -------- |
| API        | 642            | 66.7%  | 76.4%    |
| Web        | 466            | 61.5%  | 71.8%    |
| Apex       | 5              | 20.2%  | 76.7%    |
| Care       | 0              | n/m    | n/m      |
| Types      | 186            | 90.3%  | 84.4%    |
| Core UI    | 135            | 22.9%  | 74.3%    |
| API client | 43             | 39.9%  | 77.7%    |

Weighted branch coverage, 70% on `apps/api/src/services/` and `apps/api/src/cdr/` and 30% on the rest, is **76.8%**.

| Signal                          | Value                                                                                                |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Test files                      | 636 (118,686 lines, 32.8% of TypeScript)                                                             |
| MySQL integration files         | 14                                                                                                   |
| Browser end-to-end              | none                                                                                                 |
| Post-deploy smoke               | `scripts/smoke.ts`, run from the deploy workflow                                                     |
| Test files that assert HTTP 403 | 56                                                                                                   |
| Guarded route modules           | 29, of which 6 have no 403 denial test                                                               |
| Coverage gate                   | file-scoped, 45 files named in a 90% gate                                                            |
| PR CI                           | lint, typecheck, unit tests, `pnpm test:scripts`, integration, migration lint, terraform validate    |
| Deploy CI                       | lint, typecheck, unit tests, migration lint, smoke. Integration and the coverage gate are not re-run |
| Charter tiers                   | 6 Automated, 42 Reviewable, 30 Aspirational (`docs/dev/engineering-standards.md`)                    |
| TypeScript `strict`             | on in `packages/tsconfig/base.json`                                                                  |
| Zod schema files                | 34 under `packages/types/src/schemas/`                                                               |

### Discipline over time

Non-merge commits. A production-src commit changes a non-test `.ts` or `.tsx` file under `src/`.

| Window           | Production-src commits | Also changing a test | Ratio     | Test-only commits | Net production lines | Net test lines |
| ---------------- | ---------------------- | -------------------- | --------- | ----------------- | -------------------- | -------------- |
| Trailing 90 days | 205                    | 179                  | **87.3%** | 21                | +134,441             | +87,623        |
| All history      | 374                    | 300                  | 80.2%     | 30                | +239,401             | +117,972       |

The trailing-90-day ratio is the one the score uses (the window has more than 10 production-src commits). Most code-changing commits in that window also change a test, and test lines grew alongside production lines. That is the record of effort going into verification, separate from the coverage percentage.

### Hardening scorecard

H = 16 / 24 × 100 = **66.7**.

| #   | Dimension                               | Mode     | Score | Evidence                                                                                                                                                                                                                                                                                                    |
| --- | --------------------------------------- | -------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Test depth and coverage                 | auto     | 3     | Weighted branch 76.8%. Trailing-90-day test-accompanied commits 87.3%, which clears the 70% bar for a 3.                                                                                                                                                                                                    |
| 2   | Negative-path and authorization testing | auto     | 2     | 6 of 29 guarded route modules have no test that both names the module and asserts 403. Gap ratio 20.7%, inside the band for a 2.                                                                                                                                                                            |
| 3   | Integration realism                     | auto     | 2     | 14 MySQL suites and a post-deploy smoke script. No Playwright or Cypress config, so the score stops at 2.                                                                                                                                                                                                   |
| 4   | CI enforcement                          | auto     | 2     | PR workflow runs integration, migration lint, and terraform validate. The deploy workflow does not re-run integration. CI has no dependency scan. The coverage gate is file-scoped (45 files), not `src/**`.                                                                                                |
| 5   | Static and contract guarantees          | auto     | 2     | `strict` is on, 34 Zod schema files, migration lint in CI. Automated charter rules are 6 of 78 (7.7%), under the 50% bar for a 3.                                                                                                                                                                           |
| 6   | Data integrity and ingest resilience    | judgment | 2     | Leases: `orgIngestLease.ts`, `sunoSplitLease.ts`, `sagePublishLease.ts`. The splitter records `parked`, `kind_disagreement`, and `byte_mismatch` (`sunoSplitJob.ts`, `sunoStreamSplit.ts`). NOAH event drain caps retries (`noahEsEventDrain.ts`). A 3 would need a retention test on every ingest channel. |
| 7   | Security and PHI controls               | judgment | 1     | 130 `audit.log(` call sites and 6 rate-limit modules. Helmet runs with `contentSecurityPolicy: false` in `apps/api/src/app.ts`. Seven High findings are open in `docs/dev/craftsmanship-audit.md`, which the rubric scores as 1. `docs/dev/audit.md` has no open Critical or High.                          |
| 8   | Operational resilience                  | auto     | 2     | 19 CloudWatch alarms, prod Aurora backup retention 35 days, prod deletion protection, 5 versioned buckets. No WAF resource and no GuardDuty reference under `infra/envs/`.                                                                                                                                  |

### Per-subsystem hardening

Branch coverage below 40% is low. Unmeasured coverage is not treated as low. A `phi`, `ingest`, `authz`, or `financial` row with a low-coverage or denial-test gap is residual risk High. The same gap on `commodity` is Med. Infra production lines are Terraform. Alarm counts are name matches. The infra row's 7 alarms are the platform alarms (ALB, ECS, Aurora, work queue), not a subset of the others.

A row's production lines are the prefixes in `scripts/measure/subsystems.ts`, including that feature's controllers and service trees. About 36,000 production lines still match no prefix. The largest leftovers are migrations, entities, the ztheme showcase, and cross-cutting services (assistant, audit, field encryption, work queue, database). Those lines do not move a row's residual risk.

| Subsystem                         | Criticality | Prod lines | Test files | Line % | Branch % | Denial tests | Routes lacking 403 | MySQL suites | Gated | Alarms | Residual |
| --------------------------------- | ----------- | ---------- | ---------- | ------ | -------- | ------------ | ------------------ | ------------ | ----- | ------ | -------- |
| HIPAA AWS infra                   | phi         | 9,791      | 4          | n/m    | n/m      | 0            | 0                  | 0            | no    | 7      | Low      |
| Multi-tenant auth + org graph     | authz       | 16,504     | 55         | 60.2%  | 68.0%    | 15           | 2                  | 9            | yes   | 1      | **High** |
| Suno file feed + SFTP + Sage      | ingest      | 6,784      | 32         | 79.7%  | 78.3%    | 2            | 0                  | 0            | no    | 5      | Low      |
| Suno HTTP + NOAH decode           | ingest      | 17,030     | 61         | 81.9%  | 73.6%    | 4            | 0                  | 3            | yes   | 6      | Low      |
| CDR core                          | phi         | 14,931     | 39         | 76.3%  | 77.9%    | 1            | 0                  | 0            | yes   | 0      | Low      |
| VCP analytics + planner           | financial   | 11,780     | 49         | 82.3%  | 82.6%    | 2            | 0                  | 1            | no    | 0      | Low      |
| Bullseye REM + Arrow Speech Index | phi         | 3,611      | 14         | 88.7%  | 81.3%    | 3            | 0                  | 1            | no    | 0      | Low      |
| IWMS / facilities ops             | commodity   | 13,036     | 24         | 36.5%  | 67.8%    | 3            | 3                  | 0            | no    | 0      | Med      |
| Guest plane + questionnaires      | phi         | 4,060      | 12         | 30.6%  | 75.8%    | 1            | 1                  | 0            | no    | 0      | **High** |
| Web app                           | phi         | 79,372     | 169        | 60.5%  | 71.7%    | 6            | 0                  | 0            | no    | 0      | Low      |
| Shared packages                   | commodity   | 40,778     | 77         | 53.7%  | 80.6%    | 0            | 0                  | 0            | yes   | 0      | Low      |

Routes the heuristic flags, by subsystem:

- Auth: `externalCredentials.ts`, `operatorDocs.ts`
- Guest: `apps/api/src/routes/questionnaires.ts` (`questionnaireCore.api.integration.test.ts` imports the router and does not assert 403)
- IWMS: `documents.ts`, `operationalImport.ts`, `opsLicenses.ts`

Arrow Speech Index is not on that list. `arrowSpeechIndexController.test.ts` expects 403 when `canAccessPhi` is false, so the row is residual Low. That test does not mount the route's `requirePhiAccess()` middleware.

A denial test counts when it names the route file or the controller the route calls, and asserts 403. A directory that only shares the basename (`src/cdr/`, `services/rpt/`) does not count. `rptSetupSuggestions.denial.test.ts` still counts for `routes/rpt.ts` because it imports `rptController` and asserts 403. That test mounts `requireFeature` on copied paths rather than importing the route file. CDR stays covered because other tests import `routes/cdr`.

### Dependency advisories

`pnpm audit` on 2026-10-16. CI does not run this scan.

| Severity | Count |
| -------- | ----- |
| Critical | 5     |
| High     | 46    |
| Moderate | 57    |
| Low      | 10    |
| Info     | 0     |

### Known gaps and accepted risk

Open findings follow the delete-on-fix logs. Counts are the current severity lines, not the historical "was High" wording.

| Log                               | Critical | High | Medium | Low | Informational |
| --------------------------------- | -------- | ---- | ------ | --- | ------------- |
| `docs/dev/audit.md`               | 0        | 0    | 1      | 5   | 2             |
| `docs/dev/craftsmanship-audit.md` | 0        | 7    | 17     | 7   | 1             |
| `docs/dev/audit-ui.md`            | 0        | 0    | 4      | 5   | 2             |

The accepted-tradeoff register in `docs/dev/engineering-standards.md` has 25 rows. The R8 exception register has 5. This section points at those registers. It does not restate them.

The findings cap is the seven High lines in `docs/dev/craftsmanship-audit.md`. The `phi` residual cap is the questionnaire route. Arrow Speech Index is residual Low. Auth is residual High on `externalCredentials.ts` and `operatorDocs.ts`; authz High does not cap the mid-range dollars.

---

## Subsystem rebuild estimate (WBS)

Experienced team, greenfield, same scope and HIPAA bar. Person-months (PM) are engineering effort. Hardening is applied once, as the adjustment on the mid-range dollars, rather than as a percent on every row.

Do not scale PM linearly with LOC. Domain integration and compliance dominate. Since the 2026-09-12 refresh, production TypeScript grew about 26% (193,932 to 243,678) without a new EHR adapter. VCP, CDR core, the web app, and shared packages moved one person-month. The ingest rows were already priced at the extreme end and did not move.

| Subsystem                                                                 | Difficulty  | Est. PM       | Notes                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------- | ----------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| HIPAA AWS infra (Aurora, ECS, Cognito, CloudFront, KMS, SFTP, docs, jobs) | High        | 6–9           | SFTPGo relay, app-fields CMK, documents bucket, Sage/split, precompute. Terraform 9,791 lines.                                                                                                                                 |
| Multi-tenant auth + org graph + feature catalog                           | High        | 7–10          | ADR-0004 grants; OU / BA-CE; encrypted IdP and EHR secrets. Branch coverage 68.0% with org, user, and auth-domain services included. Residual High on external credentials and operator docs; that does not cap the mid range. |
| CDR core (entities, provenance, ingest graph, billing / visits / devices) | Very high   | 11–15         | Was 10–14. Schema and service growth since September, branch coverage 77.9%.                                                                                                                                                   |
| Suno HTTP adapter + NOAH clinical decode / KB import                      | **Extreme** | 14–20         | Vendor APIs, HIMSA/NOAH XML, NOAH ES webhook. Branch coverage 73.6%. Still the largest moat.                                                                                                                                   |
| Suno file feed + SFTP + Sage republish                                    | **Extreme** | 8–12          | ADR-0007. Splitter parks bad files. Branch coverage 78.3%.                                                                                                                                                                     |
| VCP analytics + planner                                                   | High        | 7–9           | Was 6–8. Includes Archimedes. Branch coverage 82.6%.                                                                                                                                                                           |
| Bullseye REM + Arrow Speech Index                                         | High        | 5–7           | ASI shipped. Residual Low. The controller test expects 403 when `canAccessPhi` is false. The route middleware `requirePhiAccess()` is not what that test mounts.                                                               |
| IWMS / facilities ops                                                     | High        | 6–9           | Locations, equipment, vendors, contracts, documents, and RPT. Commodity residual Med on three routes. Branch coverage 67.8%.                                                                                                   |
| Guest plane + questionnaires (Care / Apex)                                | High        | 4–6           | ADR-0003 isolation is the cost. Residual risk High: `questionnaires.ts` has no 403 denial test.                                                                                                                                |
| Web app (persona shells, clinical review, admin)                          | Medium–high | 10–15         | Was 10–14. Includes marketing services. Branch coverage 71.7%.                                                                                                                                                                 |
| Shared packages (types, api-client, core-ui)                              | Medium      | 4–6           | Was 4–5. Types source grew from 19,673 to 24,831 lines.                                                                                                                                                                        |
| **Total**                                                                 |             | **82–118 PM** |                                                                                                                                                                                                                                |

---

## Cost ranges

Applied to 82–118 person-months. Rate assumptions are defined in [CODEBASE_VALUATION_MAINTENANCE.md](./CODEBASE_VALUATION_MAINTENANCE.md).

| Scenario                                      | $ / person-month | Low (82 PM) | High (118 PM) |
| --------------------------------------------- | ---------------- | ----------- | ------------- |
| In-house senior eng (~$180K/yr loaded)        | ~$15K            | $1.2M       | $1.8M         |
| Blended product team (eng + PM + QA + DevOps) | ~$22K            | $1.8M       | $2.6M         |
| US consultancy / dev shop                     | ~$30–40K         | $2.5M       | $4.7M         |
| Healthcare-specialist firm (+30–50%)          | ~$35–50K         | $2.9M       | $5.9M         |

**Per-LOC sanity checks** (362,364 total SLOC):

| Rate                                   | Result  |
| -------------------------------------- | ------- |
| $15/LOC (generic enterprise)           | ~$5.4M  |
| $25/LOC (regulated vertical)           | ~$9.1M  |
| $40/LOC (integration-heavy healthcare) | ~$14.5M |

LOC formulas still **overstate** versus WBS for a monorepo that reuses frameworks and shared packages. The headline range stays WBS-anchored, above the blended row, in the consultancy band.

### Credible range for current shipped scope

| Tier                                                               | Range           |
| ------------------------------------------------------------------ | --------------- |
| Low (optimistic in-house, reuse frameworks)                        | $1.8M–$2.6M     |
| Unadjusted mid (upper half of the consultancy band)                | $3.3M–$4.6M     |
| Hardening adjustment (H 66.7 is +5%, capped at 0%)                 | $0              |
| **Adjusted mid**                                                   | **$3.3M–$4.6M** |
| High (healthcare specialist, full test parity, knowledge transfer) | $5.2M–$6.7M     |

The raw band at H 66.7 is +5%, which would put the mid range at about $3.5M–$4.8M. The high tier starts at $5.2M, so that floor would not have changed $4.8M. The adjustment is $0 because seven High findings are open in `docs/dev/craftsmanship-audit.md`. That findings cap is enough on its own. The questionnaire route is also residual High on a `phi` row, which would cap the uplift the same way. Arrow Speech Index is not a cap reason.

A reader who wants the unadjusted figure already has it. The adjusted mid is the same number, with the cap written down.

---

## Complexity factors

| Factor                      | Effect             | Quiver                                                                                                                                                     |
| --------------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Regulatory compliance       | 1.5–2.5×           | HIPAA, HITRUST scope, central + app-fields KMS, audit logging, SFTP and documents buckets                                                                  |
| Domain expertise            | 1.5–3×             | Audiology KPIs, REM fitting, ASI, NOAH/HIMSA formats                                                                                                       |
| Vendor integration          | 2–4× on subsystem  | Suno HTTP harvest + nightly CSV feed + Sage republish + NOAH KB decode + NOAH ES webhook                                                                   |
| Multi-tenancy + org graph   | 1.3–1.5×           | Feature-catalog authz, operating-unit grants, BA/CE, portfolio / investor / practice                                                                       |
| Hardening (scored)          | 0% on the mid tier | H 66.7 would be +5%. Seven open High findings cap the uplift at 0%. The questionnaire route is residual High on a `phi` row and would cap it the same way. |
| Documentation               | −5–10%             | Architecture pages, ADRs, in-product operator docs — offsets some knowledge-transfer risk                                                                  |
| Incomplete features (stubs) | −5–15%             | Portfolio / practice financial dashboards; Bullseye fleet aggregation                                                                                      |
| Single-author bus factor    | +10–20% risk       | Still one primary committer in git history; docs do not remove the key-person premium                                                                      |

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

The moat ranking did not change. The two ingest rows are residual risk Low (branch coverage 73.6% and 78.3%, leases and park paths on the file feed). The guest questionnaire route is the `phi` gap. Arrow Speech Index's 403 behavior is tested on the controller. Auth is residual High on external credentials and operator docs, which does not move the dollars.

---

## Quality / maturity signals

The scorecard above is the detail. This table is the short form.

| Signal                         | Status                                                                                   | Impact                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------- | ----------------------------------------- |
| Migration discipline           | 130 sequential migrations; migration lint on the PR path                                 | Positive                                  |
| Type safety / shared contracts | `strict` on; `packages/types`; 34 Zod schema files                                       | Positive                                  |
| Test discipline                | 87.3% of production-src commits in 90 days also change a test; API branch coverage 76.4% | Positive                                  |
| Infra-as-code                  | Prod + test Terraform; 19 alarms; 35-day prod backup retention                           | Positive                                  |
| Production deployment          | ECS / Aurora / CloudFront live; smoke on deploy                                          | Positive                                  |
| Open High findings             | 7 in the craftsmanship log; security audit log has none at High                          | Caps the hardening uplift                 |
| Dependency scan                | Not in CI. Point-in-time audit: 5 critical, 46 high                                      | Open risk, not in the dollar cap          |
| Feature completeness           | VCP / CDR / IWMS / guest shipped; financial dashboards stubbed                           | Neutral (rebuild-to-current, not roadmap) |

---

## Changelog

| Date       | SHA        | Summary                                                        | Est. range        | H    | API branch | Test-accompanied |
| ---------- | ---------- | -------------------------------------------------------------- | ----------------- | ---- | ---------- | ---------------- |
| 2026-06-23 | `be92146`  | Initial valuation                                              | $1.5M–$2.0M (mid) | n/m  | n/m        | n/m              |
| 2026-09-12 | `33a5639`  | Dual-channel Suno, IWMS, guest/Q, ASI; retire acquisitions     | $3.2M–$4.5M (mid) | n/m  | n/m        | n/m              |
| 2026-10-16 | `32d54ea4` | Size refresh; hardening scorecard. H 66.7, uplift capped at 0% | $3.3M–$4.6M (mid) | 66.7 | 76.4%      | 87.3%            |
