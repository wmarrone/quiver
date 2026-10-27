---
name: QVR-98 remove cohort lazy fill
overview: Remove the cohort request-path write so planner reads only check watermarks and warn, make materializeOrgMonth fail closed without a fence, keep the lazy flag for hours only, and update tests and docs to match QVR-98's requirements and acceptance criteria.
todos:
  - id: commit-plan
    content: Plan lives in the repo at .cursor/plans/qvr-98_remove_cohort_lazy_fill_a9e27620.plan.md
    status: completed
  - id: read-path
    content: Rename ensureOrgCohortMonths to checkOrgCohortWatermarks (orgIds narrowed to readonly number[]), drop dedupe map and lazy write, reword warning, update 6 call sites + primitives JSDoc + opportunity test mock
    status: completed
  - id: fence
    content: Make fence required on materializeOrgMonth and recomputeOrgMonths; runtime throw before membership query; remove unfenced branch
    status: completed
  - id: flag-scope
    content: Reword env.ts flag comment and .env.example to hours-only (no Terraform edits)
    status: completed
  - id: unit-tests
    content: "Cohort facts tests: AC1 three-env case, no-fence rejection, fenced update; rptPatientCohortsService fence expectations; hours flag-on read-path test"
    status: completed
  - id: integration
    content: "planner-civil-date: fillCohortMonths via runGuardedCohortRecompute before cohort reads; lock cleanup; run on CI MySQL"
    status: completed
  - id: docs
    content: Update vcp-planner-performance.md (lines 101-108, 154, 177) and CDR operator page line 348; run pnpm updocs
    status: completed
  - id: verify
    content: Typecheck, lint, full unit + integration suites, AC3 rg checks; draft Linear session comment for approval
    status: completed
isProject: false
---

# QVR-98: remove cohort lazy fill and require the fence

Branch: `feature/definition-registry-kpi-cleanup-2026-10` (already contains the QVR-84 lock, fence, and audit via the `cursor/qvr-84-audit-before-write-c207` merge; `ensureOrgMonths` already gone, so R3 is met). QVR-83, QVR-84, and QVR-98 merge together from this branch; QVR-98 cannot land on master ahead of QVR-84. Open question 2 uses the spec default: nobody relies on snapshot-miss cohort fills in test.

## 0. Plan in the repo

Done. This file is `.cursor/plans/qvr-98_remove_cohort_lazy_fill_a9e27620.plan.md` and travels with the branch, next to the QVR-83 and QVR-84 plans.

```mermaid
flowchart LR
  plannerReads["Planner reads (9 callers)"] --> watermarkCheck["checkOrgCohortWatermarks: read + warn only"]
  adminPost["POST recompute (202)"] --> guarded["runGuardedCohortRecompute (lock + audit)"]
  nightly["Nightly / vcp.precompute"] --> guarded
  guarded --> recompute["recomputeOrgMonths (fence required)"]
  recompute --> materialize["materializeOrgMonth (throws without fence)"]
```

## 1. Cohort read path becomes a watermark check (R1, R6)

[apps/api/src/services/vcp/vcpPlannerPatientCohortFacts.ts](apps/api/src/services/vcp/vcpPlannerPatientCohortFacts.ts)
- Rename `ensureOrgCohortMonths` to `checkOrgCohortWatermarks` (Bob N5). Signature becomes `(dataSource, orgIds: readonly number[], window): Promise<void>`; the `| number` overload only served a test. Callers keep awaiting it.
- Delete `inFlightEnsures`, `ensureKey`, and the `Impl` split; the function body is the existing watermark query plus the missing-cell computation.
- Delete the `isVcpPlannerLazyMaterialize` import and the `Promise.all(... materializeOrgMonth(dataSource, orgId, year, month))` branch.
- Reword the warning without the flag, counts only, for example: `[vcp-cohorts] ${missing.length} missing cohort month(s) left empty; precompute or admin recompute fills them`.
- Accepted tradeoff: with the dedupe map gone, a live-path snapshot miss logs this warning once per cohort reader (up to nine lines per request) instead of once. Recorded in the docs (section 5); not worth a second mechanism.
- Update the call sites (import + call rename only):
  - [vcpPlannerPatientCohortFacts.ts](apps/api/src/services/vcp/vcpPlannerPatientCohortFacts.ts) line 43
  - [vcpPlannerTnsActuals.ts](apps/api/src/services/vcp/vcpPlannerTnsActuals.ts) lines 90, 120
  - [vcpPlannerRepurchaseRateActuals.ts](apps/api/src/services/vcp/vcpPlannerRepurchaseRateActuals.ts) lines 112, 144
  - [vcpPlannerOpportunisticTestingActuals.ts](apps/api/src/services/vcp/vcpPlannerOpportunisticTestingActuals.ts) lines 173, 205
  - [vcpPlannerPatientOpportunityActuals.ts](apps/api/src/services/vcp/vcpPlannerPatientOpportunityActuals.ts) line 51
  - [vcpPlannerPrimitives.ts](apps/api/src/services/vcp/vcpPlannerPrimitives.ts) line 376, and rewrite the JSDoc at 343-349 (gather never fills cohorts; precompute writes them first)
  - mock key in [vcpPlannerPatientOpportunityActuals.test.ts](apps/api/src/services/vcp/__tests__/vcpPlannerPatientOpportunityActuals.test.ts) line 14

## 2. Fence required on the only writer (R4, R7)

`materializeOrgMonth` in the same file:
- `MaterializeOrgMonthOptions = { throwIfLostLease?: () => void; fence: { holder: string } }`; the `options` parameter becomes required.
- First statement: if `options?.fence?.holder` is missing or empty, throw `new Error('materializeOrgMonth requires a cohort fence')`, before `queryPatientCohortMembershipForMonth` and before `dataSource.transaction`.
- Inside the transaction, call `assertCohortFence` unconditionally (drop the `if (options?.fence != null)`).

[apps/api/src/services/rpt/rptPatientCohortsService.ts](apps/api/src/services/rpt/rptPatientCohortsService.ts)
- `CohortMonthWriteOptions.fence` becomes required; `recomputeOrgMonths(orgId, from, to, opts: CohortMonthWriteOptions)`.
- Replace the `writeOptions` / unfenced branch at lines 132-144 with one call: `materializeOrgMonth(this.dataSource, orgId, year, month, { fence: opts.fence, ...(opts.throwIfLostLease != null ? { throwIfLostLease: opts.throwIfLostLease } : {}) })`.
- [runGuardedCohortRecompute.ts](apps/api/src/services/rpt/runGuardedCohortRecompute.ts) already passes `fence: { holder }`; no change.

## 3. Flag scope stays hours-only (R2)

- [apps/api/src/config/env.ts](apps/api/src/config/env.ts) lines 594-603: reword the doc comment to say the flag gates request-path **hours** fills only; cohort reads never write in any environment. Parser and `vcpPlannerLazyMaterialize.test.ts` unchanged.
- [apps/api/.env.example](apps/api/.env.example) line 85: "Request-path hours fills".
- No Terraform edits. The "hours + cohorts" comment in `infra/envs/prod/vcp_precompute.tf` describes the precompute job, which still fills both, so it stays accurate.

## 4. Tests (acceptance criteria)

[vcpPlannerPatientCohortFacts.test.ts](apps/api/src/services/vcp/__tests__/vcpPlannerPatientCohortFacts.test.ts)
- Drop the `vi.mock('../../../config/env')` so the real parser runs, and save/restore `VCP_PLANNER_LAZY_MATERIALIZE`, `QUIVER_ENV`, and `ENV_NAME`.
- AC1: one `it.each` over three cases: flag `true`; flag unset with `QUIVER_ENV=dev`; flag `true` with `QUIVER_ENV=prod`. Each case runs with a missing watermark and asserts:
  - `checkOrgCohortWatermarks` resolves;
  - the mocked `queryPatientCohortMembershipForMonth` is never called;
  - a `transaction` spy on the data source is never called;
  - the warning is logged.
  If anyone reintroduces the write, the first case fails.
- New fence test (BH98-1): call `materializeOrgMonth(ds, 4, 2026, 1, {} as never)` and `undefined as never`; assert it rejects, and that neither the membership query nor `transaction` was called.
- Rework the "shares one in-flight ensure" test into "skips the warning when every month has a watermark" (no dedupe left). Keep the empty-window test.
- Update the second `materializeOrgMonth` call at line 185 to pass `{ fence: { holder: 'holder' } }`, with a manager `query` mock that returns the holder row.

[rptPatientCohortsService.test.ts](apps/api/src/services/rpt/__tests__/rptPatientCohortsService.test.ts)
- Every `recomputeOrgMonths` call passes a fence, and the `toHaveBeenCalledWith` expectations become the five-argument form, including `{ throwIfLostLease: stop, fence }`.

[rptProviderHoursService.test.ts](apps/api/src/services/rpt/__tests__/rptProviderHoursService.test.ts) (Bob N1)
- Add a test: with `VCP_PLANNER_LAZY_MATERIALIZE='true'`, `sumRollupLocationHoursForMonths` saves the missing `LOC_B` cell (`savedRows` has one row).

[tests/integration/vcp/planner-civil-date.test.ts](tests/integration/vcp/planner-civil-date.test.ts) (Bob N4)
- Use the guarded run, not fixture inserts. The golden test proves close rate and cohort apply one rule to the same visits. Hand-inserted member rows would compare the fixture to itself and pass whether or not the cohort rule matches.
- Add a `fillCohortMonths(fx)` helper that calls `runGuardedCohortRecompute` with:
  - `systemAuditIdentity(fx.org.id, 'planner-civil-date-test', null, null)`;
  - `from` / `to` from `WINDOW.periodStart` / `WINDOW.periodEnd` sliced to `YYYY-MM`;
  - `oldVersion` and `newVersion` set to `patientCohortComputationVersion()`;
  - `writeIntent: true`.
  It temporarily sets `AUTH_SYSTEM_AUDIT_ORG_ID` to the fixture org, the way `cohortRecomputeFixture.ts` does, so the existing `audit_log` cleanup by `actor_org_id` removes the rows. It asserts `outcome === 'completed'`.
- Call it after seeding and before the cohort-backed reads in three tests: "counts a same-day HAID sale", `expectCloseOrTestedNotSold`, and the golden "applies one sale and new-patient rule" test.
- Add `DELETE FROM rpt_org_cohort_recompute_lock WHERE org_id IN (?)` to `afterAll`.
- Must pass on CI MySQL with `QUIVER_INTEGRATION_DB=1`; a skipped run doesn't count.

## 5. Docs (R5)

[docs/vcp-planner-performance.md](docs/vcp-planner-performance.md)
- Lines 101-108: the flag gates hours only. Cohort reads never write; a missing cohort month stays empty and logs a warning from each cohort reader on that request. Precompute and the admin recompute are the only cohort writers, both under the lock and audit. Replace the line 108 "bypass" paragraph.
- Line 154: the snapshot gather only checks cohort watermarks.
- Line 177 env table row: "Request-path write of hours".

[docs/cdr-ingest-and-clinical-review-operations.md](docs/cdr-ingest-and-clinical-review-operations.md) line 348
- Add one sentence: planner reads never fill cohort months in any environment, so run precompute (or the admin recompute) after a fresh seed or deploy. Then run `pnpm updocs`.

## 6. Verify

- `pnpm --filter @quiver/api typecheck` and lint. The required `fence` makes any unfenced caller a compile error.
- The full unit suite, plus integration with `QUIVER_INTEGRATION_DB=1`: `planner-civil-date`, `cohort-recompute-*`.
- AC3 check: `rg "materializeOrgMonth\(" apps/api/src --glob '!**/__tests__/**'` shows only `rptPatientCohortsService.ts`; `rg "recomputeOrgMonths\(" ...` shows only `runGuardedCohortRecompute.ts`; `rg ensureOrgMonths` returns nothing.
- Done bar: API-only change with no new route, guard, client, or UI. The PHI write path is narrowed, not added; audit details stay as QVR-84 shaped them.
- Leave the change in the working tree. At session end, draft the Linear comment (decisions, what changed, next steps), show it to you, and post only after your OK.
