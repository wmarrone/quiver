# QVR-98 research brief

Research only. This page recommends. It does not change application code.

QVR-98 is the cohort lazy-fill writer that sits beside the lock and audit in QVR-84 (open pull request 54). The card depends on that pull request landing on master. It has not landed. Two commits are cited below:

- **@ master `3b037b03`** (`3b037b032f5dc5681f57a310a3772f48cddf7c54`). Line cites in sections 1–3 were checked against this commit. The card’s two cites (`vcpPlannerPatientCohortFacts.ts:136` and `rptPatientCohortsService.ts:85`) still match this commit and still match `128d6ffc`.
- **@ PR 54 `deb410d2`** (`deb410d274c34ceccdb565e09ea5fd5e05cd27cb`, “QVR-84: fold in the second-round review notes”). Claims about the lock, the audit row, the prod fail-closed switch, and `ensureOrgMonths` are labeled with this SHA. Those lines will move if the branch is rebased.

This file is a research note. It is outside the operator-docs manifest (`apps/api/src/operatorDocs/manifest.ts:8` says subfolders under `docs/` are never listed; `:16` limits entries to root-level `docs/*.md`). It is a live contract for neither product.

## 1. What exists today

### The only function that inserts cohort rows

@ master `3b037b03`, every cohort-fact write ends in `materializeOrgMonth` (`apps/api/src/services/vcp/vcpPlannerPatientCohortFacts.ts:140–216`). Inside one transaction it deletes `RptOrgMonthlyCohortMember` for that org and month (`:158`), saves member rows when any exist (`:196–197`), and upserts the watermark `RptOrgMonthlyCohortMaterialized` (`:200–214`). Each member row stores `patientId` and `testDate` (`apps/api/src/entities/RptOrgMonthlyCohortMember.ts:53–57`). The watermark stores org, year, month, and `computedAt` (`apps/api/src/entities/RptOrgMonthlyCohortMaterialized.ts:14–33`). A repo search finds no other `save` of `RptOrgMonthlyCohortMember` and no `INSERT INTO rpt_org_monthly_cohort_member` outside the creating migration (`apps/api/src/migrations/1745645100029-RptOrgMonthlyPatientCohorts.ts:23`).

`materializeOrgMonth` takes an optional `throwIfLostLease` callback (`vcpPlannerPatientCohortFacts.ts:145`). It does not take a holder, and it does not write an audit row.

### Writer A — lazy fill (the card)

`ensureOrgCohortMonths` (`vcpPlannerPatientCohortFacts.ts:63–82`) dedupes with an in-process `Map` (`:22–23`, key at `:25–27`). `ensureOrgCohortMonthsImpl` (`:84–138`) loads watermark rows (`:99–106`). When any org-month is missing and `isVcpPlannerLazyMaterialize()` is true, `:135–137` calls `materializeOrgMonth(dataSource, orgId, year, month)` with four arguments. The card’s line 136 is that call. When the flag is false, `:127–133` logs and returns, and the missing months stay missing.

`isVcpPlannerLazyMaterialize` (`apps/api/src/config/env.ts:603–608`):

- A non-empty `VCP_PLANNER_LAZY_MATERIALIZE` is on unless the trimmed lower-case value is exactly `false` (`:604–606`). That includes prod.
- Unset or empty follows `getEnvName() !== 'prod'` (`:608`).
- `getEnvName` (`:122–127`) reads `QUIVER_ENV`, then `ENV_NAME`, and otherwise returns `dev`.

So the default is on for `dev`, `test`, and any name other than the exact string `prod`. The comment at `:594–601` says the flag gates the request path only and that precompute fills either way.

Who calls `ensureOrgCohortMonths` (a read that writes when the flag is on and a watermark is missing):

| Caller | Line @ master `3b037b03` |
| --- | --- |
| `queryVcpPlannerPatientCohortFacts` | `vcpPlannerPatientCohortFacts.ts:42` |
| `queryVcpPlannerPatientOpportunityActuals` | `vcpPlannerPatientOpportunityActuals.ts:51` |
| `queryRepurchaseRateCounts` | `vcpPlannerRepurchaseRateActuals.ts:109` |
| `queryRepurchaseRateCountsByLocation` | `vcpPlannerRepurchaseRateActuals.ts:141` |
| `queryVcpPlannerTnsActuals` | `vcpPlannerTnsActuals.ts:88` |
| `queryTnsCountsByLocation` | `vcpPlannerTnsActuals.ts:118` |
| `queryVcpPlannerOpportunisticTestingActuals` | `vcpPlannerOpportunisticTestingActuals.ts:169` |
| `queryOpportunisticTestingCountsByLocation` | `vcpPlannerOpportunisticTestingActuals.ts:201` |
| `gatherPlannerPrimitives` | `vcpPlannerPrimitives.ts:375` |

Those reads reach a user when the metric snapshot misses:

- `VcpPlannerActualsService.getActuals` returns the snapshot when `snapshotResult.ok` (`vcpPlannerActualsService.ts:238–239`). On a miss it logs and runs the live queries, including `queryVcpPlannerPatientCohortFacts` (`:241–281`). `GET /api/vcp/planner/actuals` (`apps/api/src/routes/vcp.ts:11`, mounted at `apps/api/src/app.ts:400`) and `GET /api/archimedes/planner/hydrate` (`archimedesController.ts:153`, route `apps/api/src/routes/archimedes.ts:12`, mounted at `app.ts:402`) call `getActuals`.
- `VcpPlannerBreakoutService.getBreakout` uses snapshot slices when they hit (`vcpPlannerBreakoutService.ts:378–380`). On a miss it calls `gatherPlannerPrimitives` (`:393`). `GET /api/archimedes/planner/breakout` (`archimedes.ts:13`, `archimedesController.ts:191`) and `POST /api/vcp/plans/:slug/refresh-from-actuals` (`vcp.ts:30`, `vcpPlanService.ts:1737–1741`) call `getBreakout`.
- Nightly snapshot writes call the same gather. `writeOrgPlannerMetricSnapshot` (`vcpPlannerMetricSnapshot.ts:90–104`) calls `gatherPlannerPrimitives` per horizon. The comment at `:85–86` calls that function read-only for hours and cohorts. The gather comment at `vcpPlannerPrimitives.ts:343–348` says the cohort ensure fills when the flag is on. `precomputeAllOrgs` writes cohorts first (`precomputeVcpPlanner.ts:224–231`) and then the snapshot (`:237–242`), so a completed precompute leaves watermarks in place and the ensure finds nothing missing.

### Writer B — admin recompute

`POST /api/rpt/patient-cohorts/recompute` (`apps/api/src/routes/rpt.ts:24`, mounted at `app.ts:403`) calls `recomputePatientCohorts` (`rptController.ts:622–693`). That handler resolves the month window (`:655–658`) and calls `recomputeOrgMonths` (`:671`). `recomputeOrgMonths` (`rptPatientCohortsService.ts:97–113`) calls `materializeOrgMonth` once per month, passing `throwIfLostLease` when the caller supplied one (`:108`) and otherwise the four-argument form (`:110`). The HTTP handler does not pass a lease callback.

The audit row is written after the recompute, and only when `req.audit` is set (`rptController.ts:673–690`). The action is `RPT_PATIENT_COHORTS_RECOMPUTED` (`:679`). `details` are `from`, `to`, and `monthCount` (`:682–686`). `auditContext` does bind `req.audit` (`apps/api/src/middleware/auditContext.ts:12`). The handler still skips the row when that property is missing.

The UI calls `client.rpt.recomputePatientCohorts` (`apps/web/src/hooks/useRptPatientCohorts.ts:37`, client method `packages/api-client/src/rpt.ts:155–156`). Screens: `/appointment-types` (`apps/web/src/App.tsx:215`, card at `AppointmentTypeMappingAdmin.tsx:390`), `/reporting-hours` (`App.tsx:204–206`, `ReportingHoursSetupWizard.tsx:157`), and `/admin/orgs/:slug/cohort-cache` (`App.tsx:369`) behind `AdminGate` (`App.tsx:354`, operator and not impersonating at `AdminGate.tsx:16`).

### Writer C — nightly, CLI, and the work queue

`precomputeOrgCohorts` (`precomputeVcpPlanner.ts:129–143`) returns the month count on a dry run (`:138–140`) and otherwise calls `recomputeOrgMonths` with the ingest-lease stop callback (`:141`). It does not read `VCP_PLANNER_LAZY_MATERIALIZE`. The hours comment at `:123–125` says the flag is off in prod because this job owns the fills. `precomputeAllOrgs` (`:149`) walks eligible practice orgs and, unless dry-run, takes `cdr_org_ingest_lease` before the writes (`:175` onward in that function; the cohort call is `:224–231`).

Callers of `precomputeAllOrgs`:

- CLI `apps/api/src/jobs/precompute/run.ts:68`. The header at `:5–7` is the local command. `--dry-run` is parsed at `:39`. `pnpm vcp:nightly` is that same script (`package.json:29`).
- Work-queue kind `vcp.precompute` (`scheduledWorkHandlers.ts:81–82` and `:105–114`).

`docs/vcp-planner-performance.md:101–106` and the env table at `:173` document the flag as on outside prod and off in prod, and they say the precompute task definitions omit it. Local steps at `:181–182` say to run `precompute:run` after sample seed, and that skipping that step falls back to live CDR.

### `ensureOrgMonths` has no callers

@ master `3b037b03`, `RptPatientCohortsService.ensureOrgMonths` (`rptPatientCohortsService.ts:85–89`) loops months and calls the four-argument `materializeOrgMonth`. A search of the repo for `ensureOrgMonths` finds that definition and no call site: no test, script, web app, or other package. `rptPatientCohortsService.test.ts:91–119` exercises `recomputeOrgMonths` with `materializeOrgMonth` mocked (`:5–6`). It never calls `ensureOrgMonths`.

### How each environment turns lazy fill on

Committed task env, not a live console:

| Place | `QUIVER_ENV` | `VCP_PLANNER_LAZY_MATERIALIZE` | Lazy cohort write |
| --- | --- | --- | --- |
| Prod API task | `prod` (`infra/envs/prod/main.tf:2`, `ecs_service.tf:84–86`) | unset in `ecs_service.tf:84–86` | off (`env.ts:608`) |
| Test API task | `test` (`infra/envs/test/main.tf:2`, `ecs_service.tf:81–83`) | unset in `ecs_service.tf:81–83` | on |
| Prod and test precompute tasks | same `local.env` | omitted on purpose (`infra/envs/prod/vcp_precompute.tf:37–39`; test block at `infra/envs/test/vcp_precompute.tf:30–36` has no such variable) | the job writes through `recomputeOrgMonths` anyway (`precomputeVcpPlanner.ts:141`) |
| Local example | `QUIVER_ENV=dev` (`apps/api/.env.example:6`) | commented at `:85–86` | on when unset |
| CI | no workflow under `.github` assigns `QUIVER_ENV` or `VCP_PLANNER_LAZY_MATERIALIZE` | unset | `getEnvName()` is `dev` (`env.ts:124–126`), so the flag is on |

Nightly precompute schedules are `enabled = true` in both test (`infra/envs/test/vcp_precompute.tf:49`) and prod (`infra/envs/prod/vcp_precompute.tf:52`), at 02:00 America/Chicago (`test` file `:47–48`, prod file `:50–51`).

Sample seed does not insert cohort rows. The words at `apps/api/src/db/sampleData/seed.ts:722` and `:745` are comments on CDR history used later as repurchase inputs. There is no `materializeOrgMonth` call in that file. No Playwright, smoke, or e2e spec calls `ensureOrgCohortMonths`, `materializeOrgMonth`, or `recomputeOrgMonths`.

### What the integration test actually needs

`tests/integration/vcp/planner-civil-date.test.ts:163–170` expects `queryRepurchaseRateCounts` to return one repurchase opportunity and `queryVcpPlannerOpportunisticTestingActuals` to return one closed opportunistic opportunity. Both functions call `ensureOrgCohortMonths` and then read `rpt_org_monthly_cohort_member` (`vcpPlannerRepurchaseRateActuals.ts:55–65` and `:109`; `vcpPlannerOpportunisticTestingActuals.ts:92–98` and `:169`). The test deletes those tables in `afterAll` (`planner-civil-date.test.ts:65–70`) and never inserts them itself, and it never calls `precomputeAllOrgs` or `materializeOrgMonth`. It also does not call `applyIntegrationAuthEnv` (that helper sets `QUIVER_ENV=dev` at `tests/integration/helpers/integrationEnv.ts:18` for other suites). With the flag at its default, lazy fill is what writes the rows those two expects read. The tested-not-sold expect of `0` at `planner-civil-date.test.ts:176–180` still passes on an empty member table. `describeDb` skips the file unless `QUIVER_INTEGRATION_DB=1` (`tests/integration/setup.ts:10–12`). `apps/api/src/db/data-source.ts:1` loads `dotenv/config`, and `apps/api/src/__tests__/support/vitestSetup.ts:6` does the same for the API unit project. A developer `.env` is gitignored; CI has no committed value for the flag.

`vcpPlannerSnapshotReconciliation.test.ts:512–516` sets the flag to `false` so both paths skip materialization. `vcpPlannerSnapshotReadPath.test.ts:15–23` does the same. Those two do not need the write.

### @ PR 54 `deb410d2` — lock, audit, fail-closed, `ensureOrgMonths`

PR 54 does not point lazy fill at the lock. `ensureOrgCohortMonthsImpl` still ends at the four-argument call (`apps/api/src/services/vcp/vcpPlannerPatientCohortFacts.ts:137`). `materializeOrgMonth` checks `assertCohortFence` only when `options.fence` is present (`:170–176`). A call with no options still deletes and inserts. The performance doc states that on purpose (`docs/vcp-planner-performance.md:108`): lazy fill stays on outside prod, bypasses the lock and the audit, and is not rewired.

The prod switch is the parser, not a removal. `isVcpPlannerLazyMaterialize` (`apps/api/src/config/env.ts:604–615`) returns false in prod when the variable is missing, blank, or neither `true` nor `false`. It returns true for the exact value `true`, including in prod. The test locks that (`apps/api/src/config/__tests__/vcpPlannerLazyMaterialize.test.ts:23–48` for prod, `:50–57` for `dev` with the variable missing). Outside prod, an unparseable value still falls through to `getEnvName() !== 'prod'` (`env.ts:615`), so it stays on.

`ensureOrgMonths` is deleted. The diff removes the method that sits at master `rptPatientCohortsService.ts:85–89`. A search of `apps/api`, `packages/api-client/src/rpt.ts`, and `docs/vcp-planner-performance.md` on `deb410d2` finds no remaining `ensureOrgMonths`.

The guarded writers:

- New table `rpt_org_cohort_recompute_lock` (`apps/api/src/migrations/1745645100117-RptOrgCohortRecomputeLock.ts:12–20`, entity `apps/api/src/entities/RptOrgCohortRecomputeLock.ts:4–16`). One row per org. A new holder updates it only after `expires_at` (`cohortRecomputeLock.ts:39–78`). Pending TTL is 45 minutes and running TTL is five minutes (`cohortRecomputeClock.ts:4–7`).
- `runGuardedCohortRecompute` (`runGuardedCohortRecompute.ts:169–172`) says it is the only caller of `recomputeOrgMonths`, acquires when no holder is passed (`:184`), and always passes `fence: { holder }` (`:253`). When `writeIntent` is true it writes the intent audit before that call (`:235–236`). Completion is written after the months (`:272` in the same function). Actions are `RPT_PATIENT_COHORTS_RECOMPUTE_INTENT`, `RPT_PATIENT_COHORTS_RECOMPUTE_COMPLETED`, and `RPT_PATIENT_COHORTS_RECOMPUTE_SKIPPED` (`cohortRecomputeRun.ts:7–11`). Allowed detail keys are an allow-list that has no patient field (`cohortRecomputeAudit.ts:21–38`).
- HTTP `POST /api/rpt/patient-cohorts/recompute` is `cohortRecompute.start` (`apps/api/src/routes/rpt.ts:24`). The handler checks the audit hook (`rptCohortRecomputeController.ts:53`), writes the intent through `requireAuditLog` (`:58`, `requireAuditLog.ts:26–39`), and returns 202 `{ slug }` (`:61`). `startCohortRecompute` acquires the lock (`startCohortRecompute.ts:114`) and writes the intent (`:123`) before inserting the work row. The worker runs with `writeIntent: false` (`scheduledWorkHandlers.ts:219`) because the request already wrote the intent, and it passes the holder into the runner (`:207`). The request itself does not call `materializeOrgMonth`.
- Nightly `precomputeOrgCohorts` calls the runner with `writeIntent: true` (`precomputeVcpPlanner.ts:168–179`). A held lock skips that org’s cohort fill and its snapshot (`cohortRunResult` in the same file, outcome `skipped_lock_held`).
- `recomputeOrgMonths` still calls the four-argument `materializeOrgMonth` when the caller omits both the lease callback and the fence (`rptPatientCohortsService.ts:143`). The unit test does that (`rptPatientCohortsService.test.ts:102`). No production caller on this SHA does. The facts test also writes with no fence: `materializeOrgMonth(updating, 4, 2026, 2)` (`vcpPlannerPatientCohortFacts.test.ts:184`).

`RPT_PATIENT_COHORTS_RECOMPUTED` does not appear under `apps/api/src` on this SHA.

## 2. Endpoints, database tables, and permissions

### Tables

| Table | Role | Where it is defined @ master `3b037b03` |
| --- | --- | --- |
| `rpt_org_monthly_cohort_member` | One row per org, location, month, cohort type, and patient. Holds `patient_id` and `test_date`. | Migration `1745645100029-RptOrgMonthlyPatientCohorts.ts:23`; location grain in `1745645100054-RptOrgMonthlyCohortMemberLocation.ts:4`; entity `RptOrgMonthlyCohortMember.ts:15–57` |
| `rpt_org_monthly_cohort_materialized` | Watermark per org and month. No patient column. | Migration `:8–18`; entity `RptOrgMonthlyCohortMaterialized.ts:14–33` |
| `rpt_org_planner_metric_snapshot` | Read path that avoids the live fill when the slice is fresh. | Written by `vcpPlannerMetricSnapshot.ts:90`; miss falls through at `vcpPlannerActualsService.ts:241` |
| `audit_log` | Master recompute writes one row after the mutation (`rptController.ts:677–689`). Lazy fill writes none. | Writer binding `auditContext.ts:12` |
| `cdr_org_ingest_lease` | Nightly precompute takes this before cohort writes (`precomputeVcpPlanner.ts` lease block before `:224`). It is not a cohort-row lock. | Used as the background lease in that function |

@ PR 54 `deb410d2`, add `rpt_org_cohort_recompute_lock` (`1745645100117-RptOrgCohortRecomputeLock.ts:12–20`). The HTTP recompute and the nightly runner take that row. Lazy fill does not.

### Routes that can cause a cohort write @ master `3b037b03`

| Route | Guard | Write |
| --- | --- | --- |
| `GET /api/vcp/planner/actuals` | `requireFeature('vcp.planner')` (`vcp.ts:9–11`) plus nonclinical access (`vcpPlannerController.ts:35`) | Live path only, and only when the flag is on and a watermark is missing (`vcpPlannerActualsService.ts:238–281`) |
| `GET /api/archimedes/planner/hydrate` | `requireFeature('vcp.planner')` (`archimedes.ts:12`) | Same `getActuals` (`archimedesController.ts:153`) |
| `GET /api/archimedes/planner/breakout` | `requireFeature('vcp.planner')` (`archimedes.ts:13`) | Live gather (`vcpPlannerBreakoutService.ts:393`) |
| `POST /api/vcp/plans/:slug/refresh-from-actuals` | `requireFeature('vcp.planner')` (`vcp.ts:30`) | Through `getBreakout` (`vcpPlanService.ts:1737–1741`) |
| `POST /api/rpt/patient-cohorts/recompute` | `requireFeature('org-admin.locations.manage')` on the whole router (`rpt.ts:8–11`) and unrestricted nonclinical scope (`rptController.ts:625–628`) | Always, for the resolved month range (`:671`) |
| `GET /api/rpt/patient-cohorts` and `GET /api/rpt/patient-cohorts/rebuild-range` | Same rpt guard (`rpt.ts:22–23`) | Status and range only (`rptPatientCohortsService.ts:115` and `:46`) |

None of these routers call `requirePhiAccess`. That helper lives at `apps/api/src/services/authz/withinOrg.ts:55` and is applied on other routers (for example `apps/api/src/routes/cdr.ts:33`). Planner responses are aggregated counts. The member table still stores `patient_id`.

Jobs with no HTTP principal: `precompute:run` (`jobs/precompute/run.ts:68`) and the `vcp.precompute` handler (`scheduledWorkHandlers.ts:110`). Both call `recomputeOrgMonths` with no cohort audit row.

@ PR 54 `deb410d2` the recompute route still uses `org-admin.locations.manage` (`routes/rpt.ts:9–11`) and unrestricted nonclinical scope (`rptCohortRecomputeController.ts:37–42`), and it also requires a session principal (`:22–28`). It returns 202 and does not write member rows in the request (`:61`, `startCohortRecompute.ts:123` writes the intent, then enqueues). A second holder gets 409 (`rptCohortRecomputeController.ts` conflict branch). The worker kind is `rpt.patient_cohorts_recompute` (`docs/vcp-planner-performance.md:110` on this SHA).

## 3. Related tests and gaps

@ master `3b037b03` there is no `vcpPlannerPatientCohortFacts.test.ts`. Nothing asserts that the four-argument call at `:136` takes a lock or writes an audit row. Nothing fails if that call writes.

Tests that touch the flag or the recompute, and what they fail on:

| Test | What it locks |
| --- | --- |
| `rptPatientCohortsService.test.ts:91–119` | `recomputeOrgMonths` calls `materializeOrgMonth` once per month, and forwards `throwIfLostLease`. `materializeOrgMonth` is mocked (`:5–6`). |
| `vcpPlannerSnapshotReconciliation.test.ts:512–516` | Both snapshot and live paths see the same mocked rows because the flag is forced off. |
| `vcpPlannerSnapshotReadPath.test.ts:23` | Same forced-off setup. |
| `planner-civil-date.test.ts:163–170` | Repurchase and opportunistic counts, which are zero unless something has written `rpt_org_monthly_cohort_member`. With the default flag, that something is lazy fill. |
| `rptSetupSuggestions.denial.test.ts:52` | Mocks `recomputeOrgMonths`. It does not hit the lazy path. |

The test the card’s acceptance criterion asks for does not exist. A test that calls `ensureOrgCohortMonths` with a missing watermark, with `VCP_PLANNER_LAZY_MATERIALIZE=true` and again with the variable unset and `QUIVER_ENV=dev`, and asserts that `queryPatientCohortMembershipForMonth` is not called (or that no member row is saved), fails if lazy fill writes. Forcing the flag off is not that test: the off path already returns at `vcpPlannerPatientCohortFacts.ts:127–133`.

@ PR 54 `deb410d2`, `vcpPlannerPatientCohortFacts.test.ts:135–146` asserts the off path skips the membership query. The same file’s mock defaults the flag to true (`:19`). `:184` expects `materializeOrgMonth` with no fence to update a watermark. `vcpPlannerLazyMaterialize.test.ts:23–57` locks the parser, including “explicit `true` is on in prod” (`:44–45`) and “missing is on when `QUIVER_ENV=dev`” (`:50–53`). Neither test fails when the lazy call writes without `rpt_org_cohort_recompute_lock`.

Removing the write without editing `planner-civil-date.test.ts:163–170` fails that integration test in the other direction: the expects want the rows lazy fill currently creates. `describeDb` skips it when `QUIVER_INTEGRATION_DB` is unset (`tests/integration/setup.ts:10–12`), so a unit run stays green.

Hours tests at `rptProviderHoursService.test.ts:138–182` lock the same env var for `rpt_location_monthly_hours`. They are not cohort tests. Turning the flag off globally would change that hours behavior (`rptProviderHoursService.ts:413` and `:462`).

## 4. Risks

**Unaudited PHI write.** Lazy fill inserts `patient_id` and `test_date` (`RptOrgMonthlyCohortMember.ts:53–57`) from a planner read, with no `req.audit.log`. Identity architecture treats a PHI write as an audit event. The master HTTP recompute does audit, after the rows are committed (`rptController.ts:671` then `:673–690`), and it drops the row when `req.audit` is absent (`:676`). Lazy fill has no such call on any path in section 1. Audit `details` on the HTTP path are the month window and a count (`:682–686`), which is the right shape to keep patient values out of the log. A lazy-fill audit would have to stay that narrow.

**The lock is process-local.** `inFlightEnsures` (`vcpPlannerPatientCohortFacts.ts:22–23`) collapses concurrent callers in one Node process that share an org set and a window. Two API tasks, or two windows for the same org in one process, both call `materializeOrgMonth`. Each transaction deletes then inserts (`:157–197`). Overlapping transactions on one org-month can duplicate-key or leave the last writer’s watermark. The admin recompute (`rptController.ts:671`) and the nightly job (`precomputeVcpPlanner.ts:141`) use that same function with no shared cohort lock. @ master `3b037b03` the table `rpt_org_cohort_recompute_lock` does not exist.

**Prod is off only by default.** `env.ts:604–608` treats any non-empty value other than `false` as on, including when `QUIVER_ENV=prod`. The committed prod task leaves the variable unset (`infra/envs/prod/ecs_service.tf:84–86`), so the default is off. A task-definition or environment override of `true` turns the unlocked write back on in prod. @ PR 54 `deb410d2` the parser is tighter (`env.ts:604–615`): only the exact word `true` turns it on, and a missing or unparseable value is off in prod. Explicit `true` in prod still writes through `:137` with no fence.

**Test and local stay on.** The test API task sets `QUIVER_ENV=test` and does not set the flag (`infra/envs/test/ecs_service.tf:81–83`), so a snapshot miss writes cohort rows with no lock and no audit. Nightly precompute is enabled there (`vcp_precompute.tf:49`), so a fresh snapshot avoids the miss. A miss (missing slice, stale past 36 hours, schema or version mismatch — the reasons in `docs/vcp-planner-performance.md:155–161`) still takes the live path. Local `QUIVER_ENV=dev` with the flag commented out (`.env.example:6` and `:85–86`) does the same when someone opens the planner without `precompute:run` (`docs/vcp-planner-performance.md:181–182`).

**Same flag, two tables.** Cohort lazy fill and hours lazy fill share `VCP_PLANNER_LAZY_MATERIALIZE` (`env.ts:594–601`, hours at `rptProviderHoursService.ts:387` and `:413`). A change that makes the function always return false also stops request-path hours fills outside prod. The cohort acceptance criterion is about cohort facts.

**@ PR 54 the hole that remains.** After that branch, HTTP and nightly cohort writes take the lock and write an intent before member rows (`startCohortRecompute.ts:114–123`, `runGuardedCohortRecompute.ts:235–253`). Lazy fill does not (`vcpPlannerPatientCohortFacts.ts:137`). `materializeOrgMonth` still commits when `fence` is omitted (`:170` is inside `if (options?.fence != null)`). `recomputeOrgMonths` still uses that form when the caller passes no options (`rptPatientCohortsService.ts:143`). The runner is the only production caller of `recomputeOrgMonths` on this SHA (`runGuardedCohortRecompute.ts:169` and `:253`). A later caller that omits the fence writes unlocked again.

**Snapshot during a recompute.** @ PR 54 `deb410d2` the doc at `docs/vcp-planner-performance.md:110` says the queued recompute does not take `cdr_org_ingest_lease`, so a nightly snapshot can read a window mid-rewrite. That is QVR-84’s accepted mix, not a lazy-fill behavior. It matters if this card routes lazy fill onto the same lock: a planner GET would then hold or block on `rpt_org_cohort_recompute_lock` for every missing month.

## 5. Recommended scope

**Recommendation: remove the cohort lazy write.** Do not route it through the QVR-84 lock.

The product lean was to remove it unless a non-prod workflow depends on it. The repo shows one automated dependency and no product workflow that has lazy fill as its only fill:

- The documented local fill is `precompute:run` (`docs/vcp-planner-performance.md:181`, `jobs/precompute/run.ts:5–7`). Seed does not write cohort tables (`seed.ts` has no `materializeOrgMonth` call).
- The test environment already runs nightly precompute (`infra/envs/test/vcp_precompute.tf:49`). Lazy fill is the snapshot-miss fallback (`vcpPlannerActualsService.ts:238–281`), which is the same fallback prod already runs with the write skipped (`env.ts:608` plus the warn at `vcpPlannerPatientCohortFacts.ts:127–133`).
- No smoke or e2e spec calls the writer.
- `planner-civil-date.test.ts:163–170` does depend on the write. That is a test fixture: the test can call the guarded recompute (after QVR-84) or insert the member rows it reads, before the expects. It is not a clinic workflow.

Routing the read through the lock would keep a writer on `GET /api/vcp/planner/actuals` and on the breakout live path. Those requests would need a holder, an intent row, and a completion row for a read, and they would contend with the admin recompute and the nightly job for `rpt_org_cohort_recompute_lock`. PR 54 already records the bypass and leaves the four-argument call (`docs/vcp-planner-performance.md:108`, `vcpPlannerPatientCohortFacts.ts:137`). The acceptance line “no code path writes cohort facts without the lock and an audit row, in any environment” is met by deleting the write. The prod fail-closed default does not meet it, because explicit `true` still writes (`env.ts:604–606` @ master, and `env.ts:611` @ PR 54).

### Must

1. After QVR-84 is on master, make `ensureOrgCohortMonthsImpl` stop calling `materializeOrgMonth`. Missing watermarks stay missing in every environment, including `VCP_PLANNER_LAZY_MATERIALIZE=true` and `QUIVER_ENV` other than `prod`. The warn at `vcpPlannerPatientCohortFacts.ts:127–133` is the behavior to keep. Callers in section 1 can keep awaiting the ensure; it becomes a watermark read.
2. Leave `isVcpPlannerLazyMaterialize` in place for hours (`rptProviderHoursService.ts:413` and `:462`). This card changes the cohort branch only.
3. Add the test in section 3: `ensureOrgCohortMonths` with a missing month does not call `queryPatientCohortMembershipForMonth` when the flag is `true`, and does not call it when the flag is unset and `QUIVER_ENV=dev`. That test fails if the four-argument call returns.
4. Update `planner-civil-date.test.ts` so the repurchase and opportunistic expects (`:163–170`) build member rows through the guarded writer, or from fixture inserts, before they read. Leave `describeDb` as it is.
5. Treat `ensureOrgMonths` as already gone. @ PR 54 `deb410d2` the method is deleted and nothing references it. Do not reintroduce it. A build that starts before that merge deletes master `rptPatientCohortsService.ts:85–89`, which has no callers (section 1). The card’s dependency says the build starts after the merge, so the implementation step is “confirm the method is still absent.”
6. Update `docs/vcp-planner-performance.md:101–106` and the env row at `:173` so cohort request-path fills are described as off. Hours stay on the flag. @ PR 54 the paragraph at `:108` currently says the bypass is intentional; this card replaces that sentence. `docs/vcp-planner-performance.md` is not in the operator-docs manifest (`manifest.ts:8` and `:16`), so this edit does not run `pnpm updocs`. The operator copy of the CDR page mentions the flag at `docs/cdr-ingest-and-clinical-review-operations.md:348` and is generated into `apps/api/content/operator-docs/`. A one-sentence clarification there (cohort request-path fill is off; the precompute job still fills) belongs in the same change, and that page does run `pnpm updocs`.

### Could

- Require `fence` inside `materializeOrgMonth` so a call without a holder throws before the delete. @ PR 54 `deb410d2` the unfenced call still commits (`vcpPlannerPatientCohortFacts.ts:170` and `rptPatientCohortsService.ts:143`), and a test expects that (`vcpPlannerPatientCohortFacts.test.ts:184`). Doing this closes the library hole section 4 names. It is extra if Must 1 is in and no production caller omits the fence.
- Keep a dev-only escape hatch that calls `runGuardedCohortRecompute` from the ensure. That is the route-through-lock option. It satisfies the acceptance line and preserves planner numbers when a developer skips `precompute:run`. It puts a lock and two audit rows on a GET. This brief does not recommend it.

### Out

- Hours request-path fills (`rptProviderHoursService.ts:387–462`).
- QVR-84’s lock TTL, 202 response, work-queue kind, or the month-cap question that QVR-83 left open.
- Adding `requirePhiAccess` to planner reads. The live responses are counts. The defect on this card is the unlocked member-row write.
- Rewriting snapshot-miss behavior for revenue, hours, or other metrics that do not go through `materializeOrgMonth`.

## 6. Open questions

1. Does anyone in the deployed test environment rely on a planner or breakout snapshot miss to fill cohort months between nightly runs? The committed task turns lazy fill on (`infra/envs/test/ecs_service.tf:81–83` plus `env.ts:608`), and nightly precompute is enabled (`infra/envs/test/vcp_precompute.tf:49`). The repo has no traffic or SME note that says the miss path is required. A console override of `VCP_PLANNER_LAZY_MATERIALIZE` would not show up in Terraform.
2. Should `materializeOrgMonth` reject a missing fence (Could), or is deleting the lazy call enough while the public function still writes with four arguments? @ PR 54 `deb410d2` the unit test at `vcpPlannerPatientCohortFacts.test.ts:184` depends on the unfenced write.
3. PR 54 is unmerged (`deb410d2` on top of master `3b037b03` at the time of this note). If that branch changes the four-argument call at `vcpPlannerPatientCohortFacts.ts:137` or puts `ensureOrgMonths` back, section 1’s “already deleted” and “still bypasses” claims have to be re-read before planning.
