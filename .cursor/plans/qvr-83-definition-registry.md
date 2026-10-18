# QVR-83 definition registry

Plan only. No application code in this change.

Checked against master `68d37a9b` (merge of PR #36, which added `docs/research/QVR-83.md`). The brief's line cites were checked at `52f024fb`. The API, web, types, and CODEOWNERS paths this plan names did not change between those two commits. QVR-84's approved plan is [qvr-84-audit-before-write.md at `37a7bb85`](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md). Links below use that blob. This plan does not copy those sections, and it does not add a second lock or a second audit.

Linear MCP is not signed in on this cloud agent. The store copy of the card (`/cursor/stores/bot/reviews/qvr83-card.md`) still shows the earlier AC23 writer list ("nightly precompute including `--org`"). This fold uses Blackhat's OK of R33–R36 and the updated writer list named with that OK. The brief is evidence. It is not a work order. Where the brief still says a version bump waits for a per-change go, R31 and AC23 replace that sentence.

## Open questions

None. R33 is D7. R34 is D6. R35 is D10. R36 is D19.

## Slices, and which QVR-84 pieces each one waits on

QVR-84 is one plan. If it merges as one pull request, slices 6b, 7, and the recompute half of slice 8 wait for that merge. Slices 0 through 6a, and the allowed-key half of slice 8, do not. "None" means the slice can merge while QVR-84 is still open.

Slice 7 is where the column takes over [`startCohortRecompute`](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#units). See Version takeover.

| Slice | Ships | Merges after | QVR-84 pieces that must already be on master |
| --- | --- | --- | --- |
| 0 | M5. Doc only: `docs/financial-month-to-date-operations.md` names the bucket date and the completion clock, in place of "finished months in UTC". Then `pnpm updocs`. | Nothing on this card. | None. |
| 1 | AC1–AC5. Tests only. | Nothing on this card. | None. |
| 2 | AC14. Own pull request. | Slice 1. | None. |
| 3 | AC27. Own pull request. | Slice 1. Independent of slice 2. | None. |
| 4 | AC6. Own labeled commit, first commit of the dedupe pull request. Blackhat reviews this pull request before Mark merges (R19, M2). | Slice 1. The search runs in that pull request before the delete. | None. |
| 5 | AC9–AC13, AC15, AC16. The rest of the dedupe pull request. Blackhat reviews this pull request before Mark merges (R15, R16, R18). | Slices 1, 2, and 3, so the behavior changes are not inside the parity diff. Slice 4 is the first commit of this same pull request. | None. Does not touch routes, the lock, or the audit. |
| 6a | AC12's literal check, AC17–AC21, AC28. The registry, including `resolveNonclinicalScope.ts` importing `scope.nonclinical-unit-grants`. Blackhat reviews this pull request before Mark merges (R19, M2). | Slice 5, so the computations already share one helper before they import entries. | None. |
| 6b | AC8. The route-guard table. | Slice 6a can be earlier. This slice waits on the guards. | [Callers](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#callers) and [Non-session allow-list](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#non-session-allow-list). The table is the merged result of those sections. |
| 7 | AC22–AC25, including AC23a–d. Column, stamp, and the version takeover. Blackhat reviews this pull request before Mark merges (R19, M2). | Slices 1–6a. 6b can merge beside it once QVR-84 has. | [Units](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#units) (`cohortRecomputeLock`, `cohortRecomputeAudit`, `requireAuditLog`, `startCohortRecompute`, `runGuardedCohortRecompute`), [Version check at claim](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#version-check-at-claim), [Fence inside the month write](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#fence-inside-the-month-write), [Nightly writers](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#nightly-writers), and [Work-queue kind](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#work-queue-kind). |
| 8 | AC7. Allowed keys for planner actuals, Archimedes hydrate and breakout, and both month-to-date routes. | Nothing on QVR-84. Can merge beside slice 1. | None. |
| 8 | AC7, recompute half. The reply is 202 with a body of exactly `{ slug }` (D8). | The allowed-key half can merge first. This half waits on QVR-84. | [Answered questions](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#answered-questions) (Question 1) and [Callers](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#callers). |

Slices 2 and 3 are the deliberate behavior changes. They are not part of the parity rule in AC9. Slice 5 does not contain them. Slices 4 and 5 are one pull request, and Blackhat reviews that pull request once, covering both commits.

## Decision ledger

| Id | Decision | Where it is locked |
| --- | --- | --- |
| D1 | The registry package is `packages/definitions` (`@quiver/definitions`). It depends on `@quiver/types` and on nothing in `apps/`. Types do not depend on it (R1.1, R1.3). Public response types stay in `@quiver/types` (R1.2). | AC22. R1. |
| D2 | An entry has exactly the R22 fields: `id`, `version`, `owner`, `effectiveDate`, `dependents`, `bucketDate`, `completionClock`, `grain`, `plainLanguage`, `reviewStatus`. The computation is a separate export in the same module. The flagged set is a separate id list, not an eleventh field. | AC19. |
| D3 | One integer, `DEFINITION_VERSION`, is the deployed definition version. It is the constant QVR-84 calls `PATIENT_COHORT_COMPUTATION_VERSION`. Slice 7 moves it to `packages/definitions/src/version.ts` and re-exports it from the path QVR-84 chose, so the worker check still imports one symbol. Per-entry `version` moves with it when that entry's computation changes. | AC22. [Decision ledger](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#decision-ledger) A2. |
| D4 | `oldVersion` is read from `definition_version` on the cohort rows the run will rewrite. `newVersion` stays the deployed constant. `startCohortRecompute` is the only place that pair is set. | Slice 7. [Decision ledger](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#decision-ledger) A2. [Invariants](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#invariants). |
| D5 | The column is nullable. The migration adds it and drops it. It does not `UPDATE` existing rows and does not rewrite `patient_id`. Null means "not stamped". A run whose rows share one non-null version uses that as `oldVersion`. No rows, or all null, records `oldVersion` equal to `newVersion`. Mixed versions record the minimum and stamp every rewritten row with `newVersion`. The audit keeps two numbers. | AC22. [Decision ledger](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#decision-ledger) A8. [Answered questions](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#answered-questions) Question 6. |
| D6 | The same nightly run and the same screen recompute also recompute that org's planner snapshots for the rewritten months. `writeOrgPlannerMetricSnapshot` runs inside `runGuardedCohortRecompute`, after the version check, inside the fence, while that run holds `rpt_org_cohort_recompute_lock`. It re-stamps `computation_version` with `DEFINITION_VERSION`. The completion entry counts those rows. A version mismatch writes no snapshots. AC23d covers both writers. | R34. BH-83-11. |
| D7 | The stored version stays in the database and the audit, not in JSON. A read returns the stored figure, and the row keeps its stored version. Slice 8's allowed-key lists do not add a version field. | R33. AC25. |
| D8 | Recompute's HTTP shape after QVR-84 is 202 with a body of exactly `{ slug }`. The store copy of AC7 still says 204 with no body, which is the pre-QVR-84 handler at `rptController.ts:692`. The recompute half of slice 8 asserts the 202 body. Slice 6b and slice 7 do not put 204 back. | AC7. [Answered questions](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#answered-questions) Question 1. |
| D9 | Screen recomputes and the no-argument nightly job do not require a dry run. A manual operator run and a manual CLI run do, whatever the version. A manual CLI run is any argument, including `--org`. The receipt is a `vcp.precompute` work row with `dryRun: true`, not a new lock and not a recompute intent, completion, or skip. The dry-run path takes no lock, writes no cohort audit, and writes no cohort rows. | AC23a. R35. [Answered questions](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#answered-questions) Questions 5 and 9. |
| D10 | A run with no arguments is the nightly writer. It does not require a dry-run receipt. It ignores an env override, a flag file, and a config override for orgs, months, or version, including `VCP_PLANNER_PRECOMPUTE_TRAILING_MONTHS`. An unknown or extra argument fails closed, writes no rows, and does not take the nightly path. Any known argument, including `--org`, is a manual run that needs the dry run. The audit records `start` as `scheduled` or `manual`, plus the ECS starter and task id. Those AWS ids are stored on the audit row and nowhere else: not in a response, a log line, or a doc. The scheduled command stays `node dist/jobs/precompute/run.js` with no flags (`infra/envs/prod/vcp_precompute.tf:15` and the test env twin). This card does not edit Terraform. | R35. Blackhat OK. |
| D11 | The read path never applies a new version. With the flag off it writes nothing. With the flag on, a missing month goes through `runGuardedCohortRecompute`, which writes and audits ([Answered questions](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#answered-questions), Question 9). A month whose stored version differs from the deployed constant is returned as stored. | AC23a for the read-time fill, AC25. |
| D12 | Coverage config is not edited. New files need 90% lines and 90% branches in the implementation pull request's coverage report. QVR-80 owns the vitest include list. | AC26. |
| D13 | `VCP_FACT_DEFINITIONS` and its barrel re-exports go away in slice 6a. `VcpPlannerFacts` stays in `@quiver/types`. It is a response shape. | AC17. |
| D14 | Helpers return a predicate or a SQL fragment. They do not append `org_id` or `location_id`. Callers keep today's scoped queries. `scopedQuery` is not in this tree (brief BH-83-7). This card does not invent it. | BH-83-7. R18 is not a move of the scope resolver. |
| D15 | DuckDB stays out. No application import exists. R0.3. | R14. |
| D16 | M5, LeBron. Slice 0 rewrites the first sentence of "Why this page does not match the VCP Planner" in `docs/financial-month-to-date-operations.md`. The page names both clocks: the bucket date is the civil day of `issued_at`, stored at UTC midnight, and the completion clock is America/Chicago, so a month is finished only after that clock has completed it. Those finished months still come from a nightly snapshot. The phrase "finished months in UTC" does not remain. The rest of that section stays. No route, client, or screen changes. The page is on the operator-docs manifest, so the slice runs `pnpm updocs`. The manifest list is not edited. | LeBron, on the card. |
| D17 | M8 is QVR-84 M2. Only an org admin with full location access can edit the org-wide appointment-type mapping. Membership `none` and `units` are 403 (QVR-84-AC4). This card does not change `PATCH /api/cdr/appointment-types/:slug`. AC8 pins the guards QVR-84 merged, and that PATCH row is the QVR-84-AC4 check. | QVR-84-AC4. Mark, via QVR-84 M2. |
| D18 | M2, Mark, 12:06 AM CT Oct 18. Only Mark approves a change in meaning, for now. Every entry's `owner` is `@mark-arrowaud`. CODEOWNERS for `packages/definitions/` stays `@mark-arrowaud`. No finance, clinical, or other domain owner is added. Entries that control access or filtering still get Blackhat review before Mark merges. That review is required on slices 4, 5, 6a, and 7. | Mark, 18 Oct. R15, R16, R18, R19. AC22. |
| D19 | Every enqueue of `vcp.precompute` goes through `enqueueVcpPrecompute`. That function sets `origin`. The argument type has no `origin` field, so the caller cannot set it. `origin` is `nightly` only on the branch the no-argument nightly job reaches. `enqueueSnapshot`, the visit-date follow-on in `runVisitDateRecompute`, and `interruptRows` call this function and cannot pass `origin`. The worker refuses a row with no requesting user unless `origin` is `nightly`. A refused run writes no cohort or snapshot rows and records a failed completion. | R36. Blackhat OK. |

## Registry

### Package

`packages/definitions`. Scripts match `@quiver/types`: `build`, `typecheck`, `lint`, `test`. Turbo already runs those tasks for workspace packages. `apps/api` depends on `@quiver/definitions`. The web app depends on it only for the tested-not-sold window label the calculator renders.

The module imports no `DataSource`, no repository, no `process.env`, and no settings service (AC18). No route writes an entry. No entry reads `quiverAppointmentTypeKey` or `payerChannel` from `cdr_appointment_type`. Those two columns stay org input (`cdrAppointmentTypeController.ts` updates them). The registry owns the rule those values are compared to.

### Entries

Stable ids, never reused, never a bare number. A retired id stays on a `RETIRED_DEFINITION_IDS` list so a later entry cannot take it.

| Id | Computation the dependent imports | Flagged | Review status |
| --- | --- | --- | --- |
| `vcp.excluded-invoice-statuses` | `['draft', 'canceled']` | Yes | accepted |
| `vcp.hearing-aid-line` | code from `PRODUCT_TYPE_BY_KEY.get('hearing_aid')` | Yes | accepted |
| `vcp.new-patient-sale-window` | `NEW_PATIENT_TIME_ON_DAYS` (90) and the `DATE_ADD` day fragment | Yes | accepted |
| `vcp.tested-not-sold` | the same window and the same comparison as close rate | Yes | provisional, pending SME review |
| `vcp.new-patient-count` | cohort membership and the close-rate denominator | Yes | provisional, pending SME review |
| `vcp.channel-tie-break` | `ORDER BY test_at, visit_id` | Yes | provisional, pending SME review |
| `vcp.repurchase-opportunity-count` | the repurchase cohort rule that `facts.ts` only described | No | accepted |
| `financial.forecast-opportunity` | dead-visit statuses and the opportunity predicate | Yes | accepted |
| `financial.billing-queue-statuses` | the billing-queue status list | Yes | accepted |
| `financial.stuck-visit-statuses` | the stuck-appointment status list | Yes | accepted |
| `vcp.cohort-entry-statuses` | hearing-test keys and the visit statuses, including the active-database alias | Yes | accepted |
| `financial.device-type-codes` | keys `hearing_aid`, `accessory`, `supply`, `cochlear_implant` | Yes | accepted |
| `financial.serial-type-codes` | keys `hearing_aid`, `cochlear_implant` | Yes | accepted |
| `scope.location-0` | describes `UNATTRIBUTED_LOCATION_ID`. The constant stays in `vcpAttributedLocation.ts`. | Yes | accepted |
| `scope.nonclinical-unit-grants` | describes the rule. `resolveNonclinicalScope.ts` imports the entry and keeps the resolver. | Yes | accepted |

`owner` is `@mark-arrowaud` on every entry (D18). No domain owner is added. `effectiveDate` for the three provisional entries is `2026-10-17`, the date of Mark's rulings, not a patient date. Bucket date and completion clock are set on every entry. Cohort and close-rate entries use the civil test date as the bucket and `America/Chicago` completed months as the clock (`planMonths.ts:81–88`). Financial invoiced uses the civil `issued_at` as the bucket and the location zone through as-of as the clock.

Plain language is descriptive. A schema test fails an entry whose `plainLanguage` starts with an imperative "do", "must", or "shall". The three provisional statements are:

- Tested-not-sold. A patient with a qualifying first hearing test and no hearing-aid sale in the same 90-day window as close rate is tested-not-sold. A sale on the test day through day 89 is a close and is not tested-not-sold. A sale on day 90 is not a close, and the patient stays tested-not-sold. No patient is both.
- New-patient count. For one window, the monthly cohort's new-patient count and the close-rate new-patient count are the same count.
- Channel tie-break. When two qualifying tests for one new patient share a timestamp, the visit with the lower visit id wins. A null appointment type does not win on that tie. The channel split, the cohort, and close rate use that same visit.

Each of those three has `reviewStatus` exactly `provisional, pending SME review`.

### Helpers

- `hearingAidTypeCode()` reads `PRODUCT_TYPE_BY_KEY`. `haidLinePredicate(alias)` returns `alias.type_code = ?` and that code as the bind. No window.
- `saleWithinWindowSql(invoiceAlias, testDateExpr)` returns `invoice.issued_at >= testDate` and `invoice.issued_at < DATE_ADD(testDate, INTERVAL ? DAY)`, and the bind `NEW_PATIENT_TIME_ON_DAYS`. It is the only `DATE_ADD` sale-window fragment.
- `excludedInvoiceStatusSql(alias)` returns the `NOT IN` fragment and binds `draft` and `canceled`.
- Device and serial code lists are mapped from the key lists through `PRODUCT_TYPE_BY_KEY`. They are not typed out as code literals.

Call sites after slice 5, importing the entry in slice 6a:

| Helper | Files |
| --- | --- |
| Window helper, nine joins | `vcpPlannerCloseRateActuals.ts` (1), `vcpPlannerNewPatientChannelActuals.ts` (3), `vcpPlannerOpportunisticTestingActuals.ts` (1), `vcpPlannerRepurchaseRateActuals.ts` (1), `vcpPlannerTnsActuals.ts` (1), `vcpPlannerVisitTimeActuals.ts` (2) |
| HAID-line check, no window | `vcpHearingTestEvents.ts` (the last-purchase lookup around `:367`), `evaluateMatch.ts` (`liveHaidDevices`) |
| Excluded statuses | The QueryBuilder constant in `vcpPlannerInvoiceWindow.ts` and the ten raw-SQL sites the brief lists in section 1 |

`evaluateMatch.ts` stays out of the window helper (R16). Slice 2 changes tested-not-sold onto `NEW_PATIENT_TIME_ON_DAYS` and `INTERVAL ? DAY` before the helper exists, using the constant in `vcpVisitDuration.ts`. Slice 5 then folds that call into the helper. `TNS_SALE_FOLLOW_UP_MONTHS` is deleted in slice 2 once nothing reads it.

The literal check (AC12, AC19) is a unit test in the definitions package. It scans `apps/` and `packages/` and fails on `'HAID'`, on `('draft','canceled')` and the same pair in either order, on a sale-window `DATE_ADD` … `INTERVAL ? DAY` or `MONTH`, and on a hand-typed device or serial code array. Allowed sources for `'HAID'` are `packages/types/src/productTypes.ts` and `packages/definitions/`. Paths under `tests/`, `__tests__/`, and `*.test.ts` are exempt. The financial code-list check fails a literal array outside the registry even if the letters match.

The live checks for AC20 and AC22 run under `pnpm test`. They compare the working tree to a committed snapshot, `packages/definitions/baselines/definition-hashes.json`. The snapshot stores each computation export's hash, `DEFINITION_VERSION`, and, for each flagged entry, the hash of its named scope-test file. The test recomputes those hashes from the files on disk.

- AC22 fails when a computation hash differs from the snapshot and the committed `DEFINITION_VERSION` was not bumped in that same tree. The same change with the bump, and an updated snapshot, passes. A prose-only change does not bump.
- AC20 fails when a flagged computation hash differs and the named scope-test file's hash does not. The same change with that file's hash changed, and an updated snapshot, passes.

Synthetic diffs still exercise the checker function. `.github/workflows/ci-pr.yml` checks out with `actions/checkout@v5` and no `fetch-depth`, so the clone is depth 1. These checks do not read git history and do not need a workflow edit. A check that read the pull-request body, which is the "names" half of AC20 when the test file itself does not change, would need a workflow change. That belongs on QVR-80 or an INFRA card. This card does not add it. The names argument stays a fixture of the checker function.

CODEOWNERS gains `/packages/definitions/ @mark-arrowaud` after the `/packages/` line. Last matching pattern wins. The test resolves `packages/definitions/src/version.ts` to exactly `@mark-arrowaud`, and a synthetic file with a later line for a different owner fails.

### Docs generation

A generator writes the marked blocks between `<!-- definition: <id> -->` and `<!-- /definition: <id> -->` in:

- `docs/vcp-planner-data-and-attribution.md`
- `docs/financial-month-to-date-architecture.md`

The block text is the entry's `plainLanguage` plus the bucket date, completion clock, and grain. Hand-edited prose outside the markers stays. The drift test regenerates and diffs. Both pages are on the operator-docs manifest (`apps/api/src/operatorDocs/manifest.ts`). The implementation runs `pnpm updocs`. The manifest list is not edited, and the manifest test stays as it is (AC21). `docs/research/QVR-83.md` is not edited.

`docs/financial-month-to-date-operations.md` is slice 0, not a generated marker block (D16). A doc test fails if "finished months in UTC" is still in that file, or if the bucket date or the completion clock is unnamed. Slice 0's `pnpm updocs` refreshes the in-product copy. Slice 6a runs `pnpm updocs` again for the two generated pages.

Slice 2 updates the calculator sentence that still says "no sale in 30 days" (`ArchimedesActualsPanel.tsx` around the tested-not-sold card) to 90 days, and updates the type comment at `vcpPlanner.ts:215–216`. Slice 6a points that card at the registry label so the screen and the entry cannot drift again.

## Version takeover

Slice 7 changes one assignment inside `startCohortRecompute` ([Units](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#units)):

- `newVersion` remains the deployed constant, now defined in `packages/definitions/src/version.ts`.
- `oldVersion` is the stored `definition_version` for that org and those months, by the rule in D5.

[Version check at claim](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#version-check-at-claim) and [Invariants](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#invariants) stay as QVR-84 wrote them. Slice 7 asserts the stamped column equals the deployed constant, and that a body version of `999` or `'from-the-client'` does not appear on the row or in the audit ([Tests in](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#tests-in), AC8).

`materializeOrgMonth` stamps `definition_version` on the member insert and the watermark upsert, inside the transaction that already runs the fence when `options.fence` is present ([Fence inside the month write](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#fence-inside-the-month-write)). The stamp is the worker's constant. Callers that omit `fence` still write, which is how QVR-84 left the lazy signature. Production fills go through the guarded runner, which passes the fence. This card does not add a holder argument of its own.

Migration `1745645100117-CohortDefinitionVersion.ts` (next index after `1745645100116`):

- `up` adds `definition_version INT NULL` to `rpt_org_monthly_cohort_member` and `rpt_org_monthly_cohort_materialized`. Nullable, so migration-lint's `NOT NULL` without `DEFAULT` rule does not trip, and existing `patient_id` rows are not rewritten.
- `down` drops the column.
- Registered in `apps/api/src/db/data-source.ts`.
- The integration test runs up, down, up on CI MySQL and asserts a seeded `patient_id` is unchanged and still present.

### Writers

AC23's writer list is the recompute route, including org-admin use from `/appointment-types` and `/reporting-hours`; the nightly precompute with no arguments; manual operator runs; manual CLI runs, including any argument and `--org`; the `vcp.precompute` worker; and the read-time fill. An unknown or extra argument is not a writer. Slice 7 does not add a writer outside this list.

| Writer | Entry | Dry run | Actor |
| --- | --- | --- | --- |
| Org-admin screens | `POST /api/rpt/patient-cohorts/recompute`, then the QVR-84 worker. Screens: `/appointment-types` and `/reporting-hours`, and their admin twins through the same mutation. | Not required (AC23b) | The session user, via `req.audit.log` ([Decision ledger](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#decision-ledger) A5). `start` is `manual`. |
| Nightly | `jobs/precompute/run.ts` with no arguments, then `precomputeAllOrgs` (D10, R35) | Not required | `systemActor` `vcp-nightly:` plus `getEnvName()` ([Audit identity](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#audit-identity)). `start` is `scheduled`. |
| `vcp.precompute` worker | `enqueueVcpPrecompute`, then the worker (D19, R36) | Not required only when `origin` is `nightly`. No requesting user and any other origin is refused. A requesting user is a manual run and needs the receipt. | The session user when one is set. The nightly origin uses the nightly system actor. `start` follows `origin`. |
| Manual operator | `/admin/background-work` enqueue with `requestedByUserId` set, through `enqueueVcpPrecompute` | Required | That operator as `actorUserId` ([Decision ledger](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#decision-ledger) A5). `start` is `manual`. |
| Manual CLI | `jobs/precompute/run.ts` with any known argument, including `--org` (D10, R35) | Required | Fixed system actor for the CLI, job name plus environment, never a borrowed user id. `start` is `manual`. |
| Read-time fill | `ensureOrgCohortMonthsImpl` (D11) | Does not apply a new version (AC25). Flag off: no write. Flag on and the month is missing: the guarded runner writes. Flag on and the stored version differs: no write. | When it writes, the guarded runner's actor, and that write is audited. When it does not write, no audit. |

AC23a runs once per writer in that list. The screen recompute and the no-argument nightly job succeed under the lock, the intent-before-write, and the stamp, with no recorded go from Mark. The no-argument job still does so when an env var, a flag file, and a config value would change the orgs, the months, or the version (R35). A known argument, including `--org`, writes nothing when the receipt is missing, including when the deployed version is newer than the stored rows. An unknown or extra argument writes nothing and does not enter `precomputeAllOrgs`. The read-time fill does not rewrite version-1 rows when version 2 is deployed. A read returns the stored figure, and the row keeps its stored version (R33, AC25). With the flag on, a missing month goes through the guarded runner, which writes and audits. The flag is on by default outside prod ([Answered questions](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#answered-questions), Question 9). The same nightly run and the same screen recompute also recompute that org's planner snapshots under the same lock, fence, and version check (D6, R34).

The receipt (D9): `POST` enqueue or CLI `--dry-run` calls `enqueueVcpPrecompute`. The row's payload is `{ dryRun: true, org, from, to, definitionVersion }` and `requestedByUserId` is the operator, or null for the CLI. The function sets `origin`; the caller does not. The handler returns before `runGuardedCohortRecompute`. No lock, no intent, no cohort write. Apply requires a succeeded row for the same org, window, and `DEFINITION_VERSION`. A newer `DEFINITION_VERSION` invalidates it. The screens in [QVR-84 Callers → Screens](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#screens) do not gain a dry-run step.

A second recompute for an org that holds `rpt_org_cohort_recompute_lock` is refused and changes no rows, including across two API processes on one database. The test uses QVR-84's lock repository. A thrown run releases in `finally`. An expired row can be taken. A different org is not blocked. There is no month cap. Two orgs in one nightly invocation are two runs, two locks, and two audit pairs.

The audit pair is QVR-84's intent and completion (`cohortRecomputeAudit.ts`, [Audit identity](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#audit-identity)). This card adds the column-backed versions to the `toMatchObject` fields that plan already lists: who, months, org, `oldVersion`, `newVersion`, environment, commit SHA, `start` (`scheduled` or `manual`), the ECS starter, the ECS task id, then `outcome`, the three counts, and the snapshot count from D6. The ECS starter and task id are on the audit row only. The response body, the log line, and the docs do not carry them. Neither entry holds patient data, `lockHolder`, or a copy of the stored figure (R33). A forced intent failure changes no rows. An interrupted run leaves the intent and no completion. A failed run leaves a completion with `outcome: 'failed'`. A refused `vcp.precompute` row with no requesting user and an origin other than `nightly` does the same: no cohort or snapshot rows, and a failed completion (R36).

## Callers

Guards are not moved (AC8). Feature keys, `requirePhiAccess`, `assertNonclinicalAccess`, and `requireOperator` stay as they are after QVR-84. Membership `none` stays 403 through `assertNonclinicalAccess` (`financialDashboardController.ts:59`, `resolveNonclinicalScope.ts:228–237`). The forecast routes do not gain a PHI guard.

### Endpoints whose behavior or whose pinned contract changes

| Endpoint | What changes | Screens that call it |
| --- | --- | --- |
| `GET /api/financial/practice/forecast` and `GET /api/financial/portfolio/forecast` | Slice 1 pins counts and keys. Slice 4 deletes the unused TypeScript copy of the predicate. The SQL helper stays the definition. | `/financial/practice`, `/financial/portfolio`. Both render `MonthToDateDashboard`, which calls `useFinancialForecast`. |
| `GET /api/financial/practice/opportunity-visits` and `GET /api/financial/portfolio/opportunity-visits` | Slice 1 pins the PHI gate, the audit action `financial_dashboard.opportunity_visits.read`, and the rows. No guard change. | `/financial/practice/opportunity-visits`, `/financial/portfolio/opportunity-visits` (`OpportunityVisitsPage`). |
| `GET /api/financial/{practice,portfolio}/month-to-date` | Allowed keys (AC7). Excluded-status and deactivated-line behavior stays, now from the shared constant (AC15). | `/financial/practice`, `/financial/portfolio`. |
| `GET /api/financial/{practice,portfolio}/ledger` and `GET /api/financial/{practice,portfolio}/worklist` | Same status and code-list constants. Guards stay. These are PHI routes. | `/financial/practice/:metric`, `/financial/portfolio/:metric` (`InvoiceLedgerPage`). `/operational/triage-worklists` (`TriageWorklistsPage`). |
| `GET /api/vcp/planner/actuals` | Tested-not-sold window (slice 2), channel tie-break (slice 3), shared HAID and status fragments (slice 5), allowed keys (AC7). | `/vcp` and `/vcp/plans/:slug/units/:unitSlug` (`ArchimedesCalculatorView`). `/vcp/plans/:slug` (`VcpPlanDetailView`). Admin twins: `/admin/orgs/:slug/vcp/plans/:planSlug` and `/admin/orgs/:slug/vcp/plans/:planSlug/units/:unitSlug`. The tested-not-sold sentence is on `ArchimedesActualsPanel`, inside the calculator. |
| `GET /api/archimedes/planner/hydrate` | Allowed keys (AC7). The hook `useArchimedesPlannerHydrate` has no screen caller. The route stays. | None. The client method is `plannerHydrate`. |
| `GET /api/archimedes/planner/breakout` | Allowed keys (AC7). No screen calls `plannerBreakout`. The server uses it from plan create and refresh. | `/vcp/plans` and `/admin/orgs/:slug/vcp/plans` call `POST /api/vcp/plans/from-breakout` (`VcpPlansListView`). `/vcp/plans/:slug` and the admin plan detail call `POST /api/vcp/plans/:slug/refresh-from-actuals` (`VcpPlanDetailView`). |
| `POST /api/rpt/patient-cohorts/recompute` and `GET /api/rpt/patient-cohorts/recomputes/:slug` | QVR-84 owns the 202, the status read, the lock, and the audit. Slice 7 changes the version fields inside `startCohortRecompute` and recomputes that org's planner snapshots (R34). Slice 8's recompute half asserts 202 with a body of exactly `{ slug }`. | [QVR-84 Callers → Screens](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#screens). This card does not change the toasts, the poll, or `onRefreshSucceeded`. |
| `POST /api/marketing/support-lists/:slug/run` and the preview routes on that router | `liveHaidDevices` reads the catalog code. Output for a HAID device stays. An `ACC` device still does not match. | `/marketing/lists`, `/marketing/lists/:slug`. |
| Operator enqueue of `vcp.precompute` | Slice 7 routes the enqueue through `enqueueVcpPrecompute`, which sets `origin`. A write still requires a dry-run receipt when `requestedByUserId` is set. | `/admin/background-work` (`AdminBackgroundWorkRoute`, the planner-snapshot action). |

`/vcp/planner` and `/admin/orgs/:slug/vcp/planner` redirect to the plans list and do not call these APIs.

`PATCH /api/cdr/appointment-types/:slug` is unchanged on this card (D17). QVR-84-AC4 is the rule: only an org admin with full location access can edit the org-wide mapping, and membership `none` and `units` are 403. AC8 pins that merged guard. The screens stay `/appointment-types` and `/admin/orgs/:slug/appointment-types`.

### Allowed keys

The shape test walks every object in the JSON. A key that is not on that object's list fails. R25's banned keys are on no list: `patientId`, `patient_id`, `guid`, a patient-name key, a date-of-birth key, an EHR id, a visit id. `locationName` is allowed. The lists are the keys of the published types on master `68d37a9b`:

- Forecast response: `view`, `asOf`, `opportunityVisits`, `billingQueue`, `upcomingInvoiced`. Visit bucket: `locationSlug`, `locationName`, `unattributed`, `visitCount`, `invoicedCents`. Billing-queue and upcoming-invoiced rows: `locationSlug`, `locationName`, `unattributed`, `invoiceCount`, `invoicedCents`.
- Month-to-date, planner actuals, hydrate, and breakout: the keys of `FinancialMonthToDateResponse`, `VcpPlannerActualsResponse`, `ArchimedesPlannerHydrateResponse`, and `ArchimedesPlannerBreakoutResponse`, including each nested row type. The test writes those lists out. Adding a key fails.
- Recompute, after QVR-84: status 202 and a body of exactly `{ slug }` (AC7, D8). That assertion is the recompute half of slice 8. No other response gains a stored-version key (R33, D7).

### Route-guard table (slice 6b)

One unit test lists method, path, and the guard set for every route under `/api/vcp`, `/api/archimedes`, `/api/financial`, `/api/rpt`, `/api/marketing`, and `/api/cdr/appointment-types`. The expected set is taken after QVR-84 merges. On master today, before that merge, the financial and marketing rows are the routers cited above, and `POST /api/rpt/patient-cohorts/recompute` is `org-admin.locations.manage` plus the unrestricted check inside `rptController.ts:626`. QVR-84 adds the session allow-list and moves that POST and the new GET into `rptCohortRecomputeController`, and it adds `assertUnrestrictedNonclinical` on the appointment-type PATCH. Slice 6b pins that merged table. `financialDashboard.denial.test.ts` and `financialDashboard.guards.test.ts` are not edited.

A QVR-83 pull request that adds, drops, or swaps one of those guards fails this test. The PATCH row in that table is QVR-84-AC4 (D17). This card does not add its own PATCH cases.

## Units

| Unit | File | Owns |
| --- | --- | --- |
| Version constant | `packages/definitions/src/version.ts` | `DEFINITION_VERSION`, re-exported as `PATIENT_COHORT_COMPUTATION_VERSION` from QVR-84's module. |
| Entries and helpers | `packages/definitions/src/entries/` and `packages/definitions/src/sql.ts` | R22 objects, flagged ids, retired ids, SQL fragments. No I/O. |
| Checks | `packages/definitions/src/checks.ts` | Literal scan, version-bump diff, flagged-entry diff, CODEOWNERS resolution, secret grep. Pure functions. Live AC20 and AC22 compare against `packages/definitions/baselines/definition-hashes.json` under `pnpm test`. Synthetic diffs cover the function. |
| Doc generator | `packages/definitions/src/docs.ts` | Marker blocks for the two pages. |
| Column | migration `1745645100117` and the two cohort entities | Nullable `definition_version`. |
| Stamp and read gate | `vcpPlannerPatientCohortFacts.ts` | Stamp inside `materializeOrgMonth`. `ensureOrgCohortMonthsImpl` refuses a version mismatch. Flag off: no write. Flag on and the month is missing: the guarded runner, which writes and audits (D11). A read returns the stored figure, and the row keeps its stored version (R33). |
| Snapshot stamp | `vcpPlannerMetricSnapshot.ts` `writeOrgPlannerMetricSnapshot` | Called from the guarded runner, after the version check, inside the fence, under the same lock. Re-stamps `computation_version` with `DEFINITION_VERSION`. The completion entry includes the count (R34, D6). |
| Version function | `startCohortRecompute.ts` | `oldVersion` from the column, `newVersion` from the constant. |
| Nightly arguments | `jobs/precompute/run.ts` | No arguments ignore env, flag-file, and config overrides for orgs, months, and version. A known argument, including `--org`, is manual and needs a receipt. An unknown or extra argument exits without calling `precomputeAllOrgs` (R35, D10). |
| Precompute enqueue | `enqueueVcpPrecompute` | The only insert of `vcp.precompute`. Sets `origin`. Callers cannot pass it (R36, D19). |
| Dry-run branch | `scheduledWorkHandlers.ts` and `jobs/precompute/run.ts` | `dryRun: true` returns before the runner. No arguments do not require a receipt. Any known argument, including `--org`, refuses without one (R35). |
| Operator screen | `apps/web/src/routes/admin/background-work/index.tsx` | A dry-run action and a refusal message that is not the already-running toast. Loading, empty, and error stay on the existing page. |

`rptController.ts` does not gain a handler. QVR-84 already moved the recompute HTTP methods. Controllers stay free of TypeORM (R3.2).

## Invariants

1. A named dependent imports its registry module. A local copy of a ruled literal fails the scan.
2. A helper fragment contains no `org_id` and no `location_id`. The caller's existing org predicate stays.
3. Location 0 is counted in portfolio totals only for an unrestricted read of an org in the resolved rollup. A unit-scoped caller never receives it, and `locationId=0` stays 404 (R32, BH-83-8).
4. Membership `none` is 403 on both forecast routes, both opportunity-visit routes, and the recompute route, including when the feature key is granted. The fixture is a non-admin in an org that uses nonclinical grants, and the test asserts that setup first (AC2).
5. A non-PHI principal is 403 on the opportunity-visit routes. The forecast response has no banned key.
6. No patient is both a close and tested-not-sold. Offsets 0 and 89 are a close. Offset 90 is tested-not-sold.
7. Cohort `newPatientCount` equals close-rate `newPatientCount` for the same window on the golden fixture.
8. On a same-timestamp tie the lower `visit_id` wins for the channel split, the cohort, and close rate.
9. `materializeOrgMonth` stamps `DEFINITION_VERSION` on every member row and every watermark row it writes.
10. `startCohortRecompute` is the only writer of the audit versions. `oldVersion` comes from the column. `newVersion` comes from the deployed constant. The request body cannot set either.
11. The worker still refuses the run when its constant differs from the payload `newVersion` ([Version check at claim](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#version-check-at-claim)).
12. A cohort write happens only after that run's intent has committed, only while QVR-84's fence sees the same holder, and only under `rpt_org_cohort_recompute_lock`.
13. The read path does not write when the lazy flag is off, and it does not rewrite a month stored under a different definition version when the flag is on. With the flag on, a missing month goes through the guarded runner, which writes and audits (D11).
14. The no-argument nightly job rewrites trailing months after the new version is deployed. The snapshot refresh in that run uses the same lock, fence, and version check (R34). The job ignores env, flag-file, and config overrides for orgs, months, and version (R35). It does not rewrite at merge. Screen and nightly writers do not wait on a per-change go. Any known argument, including `--org`, is a manual run. An unknown or extra argument writes nothing.
15. A manual operator or CLI write without a matching dry-run receipt changes no rows.
16. One HTTP run and one nightly iteration each cover one org.
17. Audit details and the registry contain no patient data, no `lockHolder`, and no secret. A bot or non-session principal is 403 before the lock ([Non-session allow-list](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#non-session-allow-list)).
18. The migration's `down` drops the column and does not delete `patient_id` rows.
19. `VCP_FACT_DEFINITIONS` has no remaining exporter. `facts.test.ts` is not the importer proof.

## Attack surface

| Surface | What this card does |
| --- | --- |
| A second lock or a second audit | Not added. Slice 7 calls `cohortRecomputeLock`, `cohortRecomputeAudit`, and `runGuardedCohortRecompute`. |
| Version taken from the client | Body `version` stays ignored. The stamp and `newVersion` are the build constant. |
| Both audit versions copied from the constant after the column exists | `startCohortRecompute` reads `oldVersion` from the column. A test with stored version 1 and deployed version 2 fails if the intent says 2 and 2. |
| Read path rewrites history | Version mismatch returns the stored row. Flag off writes nothing. Flag on and the month is missing: the guarded runner writes and audits (D11). |
| Lazy fill grabs an in-process map | A missing month, flag on, calls the guarded runner, which takes the database lock. |
| Dry run writes an intent or takes the lock | The `dryRun` branch returns first ([Answered questions](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#answered-questions), Question 5). |
| Manual CLI or operator write skips the receipt | A manual operator run, and any known CLI argument including `--org`, refuse without a receipt. The no-argument job does not. An unknown or extra argument writes no rows and does not call `precomputeAllOrgs` (R35). |
| Nightly honors an override | A no-argument run with `VCP_PLANNER_PRECOMPUTE_TRAILING_MONTHS`, a flag file, and a config value set to conflicting orgs, months, or a version still uses the deployed version, the full org set, and the in-code month window (R35). |
| Caller sets `origin` | `enqueueVcpPrecompute` has no `origin` argument. The call-site test fails a new caller or a raw insert of `vcp.precompute` (R36). |
| Null user skips the dry run | The worker refuses unless `origin` is `nightly`. The refusal writes no rows and records a failed completion (R36). |
| ECS task id leaves the audit row | The starter and task id are absent from the response, the log, and the docs (R35). |
| Nightly actor blank or a user id | Unchanged from [Audit identity](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#audit-identity). AC23c asserts the string. |
| Guard drift | Slice 6b's table. Denial files stay. |
| Rule literal typed back in | The scan fails CI under `pnpm test`. |
| Flagged predicate edited with no scope test | The checker fails. |
| Computation change with no bump | The checker fails. CODEOWNERS still requires `@mark-arrowaud` on the path. |
| Registry reads the database or the environment | The import-boundary test fails. |
| Entry carries a patient, a practice, or a secret | The schema test and the grep fail. |
| Generated prose edited by hand | The drift test fails. |
| `definition_version` added to a JSON response | Refused. The version stays on the row and in the audit (R33, D7). AC7's key list fails if a response grows that key. |
| Snapshot left on the old computation version | The same nightly run and the same screen recompute re-stamp `computation_version` with `DEFINITION_VERSION` under the same lock, fence, and version check, and the completion entry counts those rows (R34, D6). A version mismatch writes no snapshots. |
| PHI in fixtures | Synthetic ids and amounts only (R20, R10.7). No `_sandbox`, no `_localdata`. |

## Tests in

CI MySQL is the `integration` job in `.github/workflows/ci-pr.yml` (`pnpm test:integration`, MySQL 8.4). Fixtures are synthetic. Each row names the entry point. Each one fails if its guard or its rule is removed (R10.1, R10.2). "Writer missing" for the recompute cases is QVR-84's pair: delete `req.audit`, and separately make `log` throw. This card does not replace those tests. It adds the version fields once the column exists.

The membership-`none` user in AC2, AC5, and AC24 is a non-admin in an org that uses nonclinical grants and has an active operating unit. The test asserts that setup before the HTTP call.

| Id | Entry point | Proves | Fails when |
| --- | --- | --- | --- |
| AC1 | Supertest `GET` both forecast routes, CI MySQL | Per-location `visitCount` and `invoicedCents` from the ported cases, plus a visit before as-of, location 0, and an out-of-scope location. Unrestricted portfolio totals include location 0 for an org in the rollup. A location-limited user does not see location 0. | The opportunity predicate, the as-of filter, or the scope prune changes. |
| AC2 | Same file | Membership `none` is 403 on both forecast routes. Setup is asserted first. | `assertNonclinicalAccess` in `withScope` is removed. |
| AC3 | Same file | Org B's rows are absent from org A's portfolio forecast, including when the query names B. | The org predicate comes from the query string. |
| AC4 | Same file | A financial user without PHI access gets 200 and only the allowed keys. No banned key. | A patient or visit id is added. |
| AC5 | Supertest both opportunity-visit routes | A PHI user sees the allowed rows. The audit action is `financial_dashboard.opportunity_visits.read`. No PHI, and membership `none`, are 403. | `requirePhiAccess` or the audit action is removed. |
| AC6 | The dedupe pull request's search note, plus AC1–AC5 | `isFinancialForecastOpportunity` and the `{@link}` are deleted only if the search shows no production caller. Tests and barrels do not count. The grep test and the fold test are removed. | The function is deleted while a production caller remains, or the forecast tests are weakened. Fallback: an executed MySQL parity test of both copies, and the TypeScript function stays. |
| AC7 | Supertest the aggregate routes. Slice 8. | Key lists above, in the half that does not wait on QVR-84. The recompute half asserts status 202 and a body of exactly `{ slug }`, and it waits on QVR-84. | An aggregate gains a key, or the recompute body is anything other than `{ slug }`. |
| AC8 | Route-table unit test | The post-QVR-84 guard set. The two financial denial files are untouched. | A QVR-83 pull request changes a guard. |
| AC9 | `planner-civil-date.test.ts` | Excluded rows stay excluded: visit not completed, arrived, or ready; draft invoice; canceled invoice; non-HAID line; deactivated invoice; deactivated line. The status list is still `draft` and `canceled`. Same rows count after the dedupe. | A status is added or dropped, or a raw site stops applying it. |
| AC10 | VCP and financial scope tests, same fixture family | Non-PHI is 403 on PHI routes. Unit scope sees only granted locations, never location 0, and `locationId=0` is 404. Membership `none` is 403 with the feature key. Cohort entry fails if a hearing-test key or visit status is added or dropped. Runs in every pull request that dedupes or moves a flagged rule. | Location 0 leaks, unit grants are skipped, or the cohort-entry list changes. |
| AC11 | `productTypes` unit test and `evaluateMatch.test.ts` | `get('hearing_aid').code` is `HAID`. An `ACC` device does not match. A HAID device still matches. | The catalog code changes, or `liveHaidDevices` stops filtering. |
| AC12 | Literal scan, plus the MySQL behavior tests | The five SQL-text tests named in the criterion are deleted, not rewritten against the new SQL. The scan covers the four literal classes. | A service file grows its own `DATE_ADD` sale join or its own status pair. |
| AC13 | Definitions unit test | Device codes are `HAID`, `ACC`, `SUP`, `COIM`. Serial codes are `HAID`, `COIM`. Built from the named keys, not from the whole catalog. | Either list is built from every product type. |
| AC14 | New cases in `planner-civil-date.test.ts`. Own pull request. | Offsets 0 and 89 are a close and not tested-not-sold. Offset 90 is tested-not-sold and not a close. A sale after the as-of date leaves the patient tested-not-sold. Nobody is both. Close rate's existing pins at line 81 stay green. The mock SQL-text test in `vcpPlannerTnsActuals.test.ts` is removed. | The month interval returns, the comparison changes, or the constant diverges from close rate. |
| AC15 | Same golden file, financial assertions on those rows | Invoiced drops a deactivated line. Month-to-date drops draft and canceled. Scope stays AC1–AC5, not a third fixture. | An excluded line starts counting. |
| AC16 | Same golden file | Cohort `newPatientCount` equals close-rate `newPatientCount`, with a prior test, a same-timestamp pair, and excluded rows. | Either membership filter or window drifts. |
| AC17 | Importer test | Each dependent imports its entry module. Fails if the only importers are the test and the barrels. `facts.test.ts` does not satisfy it. | A service redefines the rule locally. |
| AC18 | Import-boundary test, plus AC8 | The registry graph has no database, env, or settings import. No route writes a definition. | A definition becomes config. |
| AC19 | Schema test and grep | Exactly the R22 keys. The grep rejects digit-like ids, real-looking identifiers, and secret patterns in the registry, generated docs, fixtures, and seeds. | An extra field, or a secret, lands in the tree. |
| AC20 | `pnpm test` against `packages/definitions/baselines/definition-hashes.json` | A flagged computation whose hash differs from the snapshot fails unless that entry's named scope-test file hash also differs and the snapshot is updated. | A flagged id is dropped from the list, or a bare change passes. |
| AC21 | Docs drift test | Regenerated marker blocks match the committed pages. The manifest test is unchanged. | The prose is hand-edited or an entry changes without a regenerate. |
| AC22 | Migration up/down/up, migration lint, CODEOWNERS test, and `pnpm test` against `packages/definitions/baselines/definition-hashes.json` | The column exists, `patient_id` is untouched, the owner is `@mark-arrowaud`. A computation hash that differs from the snapshot fails unless `DEFINITION_VERSION` is bumped and the snapshot is updated. `materializeOrgMonth` stamps the constant. | The `down` disappears, the migration rewrites patients, the stamp stops, the owner line moves, or a computation changes with no bump. |
| AC23a | Recompute integration, once per AC23 writer, CI MySQL | Stored version 1, deployed version 2. The screen recompute and the no-argument nightly job succeed with lock, intent, and stamp, and with no per-change go. A manual operator write, and a CLI run with `--org`, write nothing without a receipt. The read returns the stored figure and does not rewrite the row. Flag on and the month missing: the guarded runner writes and audits. Body version is ignored. Depends on [Tests in](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#tests-in) AC8 for "versions come from the server". | A new-version write skips the lock, the intent, or the stamp, or a manual write proceeds with no receipt, or the nightly job starts requiring a go, or a missing month with the flag on writes with no audit. |
| AC23b | Route integration | Same-version org admin with full nonclinical access gets 202, the lock, and the intent first. No dry run. | The screen path demands a dry run, or it writes with no lock or no intent. |
| AC23c | `precomputeAllOrgs` | Intent and completion `systemActor` is the job name plus environment. Not blank. Not a user id. The lock is taken per org. `start` is `scheduled` for the no-argument job and `manual` for a known argument. The ECS starter and task id are on the audit row and absent from the response and the log. | The actor is blank or a user id, the lock or the pair is skipped, `start` is wrong, or an AWS id appears off the audit row. |
| AC23d | Job integration, synthetic rows, and the same assertion on a screen recompute | First nightly run after version 2 is deployed rewrites the trailing months. Cohort rows read version 2. That same run calls `writeOrgPlannerMetricSnapshot` only after the version check, inside the fence, while the lock is held, re-stamps `computation_version` with `DEFINITION_VERSION`, and the completion entry counts those rows. A screen recompute of those months does the same (R34, D6). A version mismatch writes no snapshots. Each org has an intent and a completion with old 1, new 2, months, cohort counts, snapshot count, and outcome. | It rewrites at merge, skips old rows, stamps a version that is not the build constant, writes snapshots outside the lock, fence, or version check, writes with no audit pair, leaves a snapshot on the old `computation_version`, or omits the snapshot count. |
| AC23 R35 | `jobs/precompute/run.ts` with a stubbed runner | No arguments, with `VCP_PLANNER_PRECOMPUTE_TRAILING_MONTHS` set to another count, a flag file naming one org, and a config value naming another version, still calls the runner with the in-code month window, the full org set, and `DEFINITION_VERSION`. `--org` without a receipt does not call the runner. `--not-a-flag` and an extra positional do not call the runner and write no rows. | The no-argument path reads an override, a known argument runs with no receipt, or an unknown argument reaches `precomputeAllOrgs`. |
| AC23 R36 | Source scan, plus a worker integration on CI MySQL | The scan's allow-list is every call of `enqueueVcpPrecompute` and every raw insert of `vcp.precompute`. The raw insert is only inside that function. The calls are `enqueueSnapshot`, `runVisitDateRecompute`, and `interruptRows`. A fixture that adds a call fails. The worker, given no requesting user and `origin` other than `nightly`, writes no cohort or snapshot rows and records a failed completion. A caller-passed `origin` is not in the function's arguments. | A new call site passes, a raw insert moves outside the function, a null user with a non-nightly origin writes rows, or the refusal stays silent. |
| AC23 lock | Two apps, one MySQL | Second recompute for that org is refused and changes nothing. The other org proceeds. A throw releases the lock while it is still unexpired. An expired lock can be taken. | The lock is in memory, not released, or not expiring. This drives QVR-84's repository. |
| AC23 audit | The QVR-84 AC5 harness, plus versions | Intent `toMatchObject` includes old and new definition versions, environment, commit SHA, `start`, the ECS starter, and the task id. Completion adds cohort counts, the snapshot count, and outcome. Intent failure writes nothing. Interrupted run has no completion. No patient keys. The response and the log do not contain the task id. | The intent moves after the write, drops a field, a failed run stays silent, or the task id is copied into the response or the log. |
| AC24 | Route integration | Location-limited org admin is 403. Membership `none` is 403. Setup is asserted first. Full nonclinical access succeeds and is audited. An injected non-session principal is 403 with no lock and no audit (QVR-84 allow-list). | The unrestricted check or the feature guard changes, a bot is accepted, or a success is not audited. |
| AC25 | Config unit test and read-path integration | A read returns the stored figure, and the row keeps its stored version (R33). The response JSON has no version field. Unset flag in prod is off, and a missing month writes nothing. Outside prod the flag defaults on, and a missing month goes through the guarded runner, which writes and audits. A read of a version-1 month while version 2 is deployed writes nothing and leaves version 1 on the row. | The response grows a version field, the prod default flips on, the missing-month path writes with no audit, or the read rewrites a stored month under the new version. |
| AC26 | The implementation pull request's coverage report. No vitest config edit (D12). | Each new file is at 90% lines and 90% branches in that report. | A new file is under 90% lines or under 90% branches, or this card edits a vitest config. |
| AC27 | New cases in `planner-civil-date.test.ts`. Own pull request. | Null appointment type with the higher `visit_id` loses to the TPA row with the lower `visit_id`. The mirrored pair counts as private. Cohort, close rate, and channel agree on the winning visit. | The order puts `appointment_type_id` before `visit_id`. |
| AC28 | Schema test, and AC21 if the text is in the doc block | The three provisional entries have non-empty plain language and the provisional marker. | The marker or the statement is cleared before SME sign-off. |
| Web | `ArchimedesActualsPanel` | The tested-not-sold caption says 90 days after slice 2, and it reads the registry label after slice 6a. | The caption still says 30 days. |
| Web | Admin background work | A dry-run enqueue does not show the already-running toast. A write without a receipt shows the dry-run refusal and does not show success. | The write button ignores the 422. |
| M5 | Doc test on `docs/financial-month-to-date-operations.md`. Slice 0. | The VCP paragraph names the bucket date (civil `issued_at` at UTC midnight) and the completion clock (America/Chicago). "finished months in UTC" is absent. | That phrase returns, or either clock is unnamed. |

## Tests out

- A test that a long range returns 400. There is no month cap (R29).
- A test that org admins lose recompute. R30 keeps it.
- A new PATCH denial test. QVR-84-AC4 already covers full location access. AC8 only pins the merged guard (D17).
- A domain-owner line in CODEOWNERS. Only Mark approves a change in meaning for now, and the owner label stays `@mark-arrowaud` (D18, AC22).
- A second lock implementation, a `GET_LOCK` call, or an in-memory mutex.
- A per-change "Mark's go" flag, table, or header.
- A TypeScript-versus-SQL parity test kept after the search finds no production caller (R14, AC6).
- Rewriting the five SQL-text asserts against the new SQL string (AC12).
- A test that `user_location` grants or denies recompute. Full access is `nonclinicalScope.kind === 'unrestricted'` ([Decision ledger](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#decision-ledger) M2b).
- A test that puts the stored definition version on a JSON response (R33, D7).
- A test that leaves planner snapshots on the old `computation_version` after a nightly or screen rewrite (R34, D6). That failure is AC23d.
- An end-to-end bearer call as the only proof of the bot refusal. The route test injects the principal, as QVR-84 does.
- Editing `vitest.config.ts`, `vitest.integration.config.ts`, package-script coverage commands, or the CI workflow's coverage steps (D12, QVR-80).
- Terraform apply, an IAM change, or assuming an AWS role. The plan cites `vcp_precompute.tf` and does not edit it.
- PHI fixtures, screenshots, log excerpts, account ids, ARNs, or hostnames in the pull request.
- DuckDB, or a new datastore (R14, R0.3).

## Coverage at review

AC26: new files need 90% lines and 90% branches in the implementation pull request's coverage report. This card does not edit `apps/api/vitest.config.ts`, `apps/api/vitest.integration.config.ts`, `apps/web/vitest.config.ts`, a package-script coverage command, or `.github/workflows/ci-pr.yml` (D12). QVR-80 owns the vitest include list.

The implementation pull request measures the new files below with command-line flags only. The builder pastes the per-file lines and branches into that pull request. A new file under 90% lines or under 90% branches blocks the merge. This plan pull request does not run that measurement and does not add a threshold.

The command is vitest's own flags, run from the package that owns the file, for example:

```
pnpm exec vitest run --coverage \
  --coverage.provider=v8 \
  --coverage.reporter=text \
  --coverage.include='<file>' \
  --coverage.thresholds.perFile=true \
  --coverage.thresholds.lines=90 \
  --coverage.thresholds.branches=90
```

Repeat `--coverage.include` for each file in that package. Do not write those includes into a config file.

New files:

- `packages/definitions/src/version.ts`
- `packages/definitions/src/sql.ts`
- `packages/definitions/src/checks.ts`
- `packages/definitions/src/docs.ts`
- each entry module under `packages/definitions/src/entries/`

These changed files are not the AC26 gate. They stay on their existing tests:

- `apps/api/src/services/vcp/vcpPlannerMetricSnapshot.ts` (`writeOrgPlannerMetricSnapshot`, R34)
- `apps/api/src/services/vcp/vcpPlannerPatientCohortFacts.ts`
- `apps/api/src/services/rpt/startCohortRecompute.ts` (QVR-84's version function, after that file exists)
- `apps/api/src/jobs/precompute/run.ts`
- `apps/api/src/services/marketing/evaluateMatch.ts`
- `apps/web/src/components/vcp/ArchimedesActualsPanel.tsx`
- `apps/web/src/routes/admin/background-work/index.tsx`

The six window call sites and the raw-SQL status sites are behavior-tested on CI MySQL (AC9, AC12, AC14, AC16, AC27). They are not new files, so AC26 does not put them on this list. The HAID-line and window helpers live in the new file `packages/definitions/src/sql.ts`, which is on the list.

## Docs

- Slice 0: `docs/financial-month-to-date-operations.md` names the bucket date and the completion clock, replacing "finished months in UTC" (D16). Then `pnpm updocs`. Manifest entries stay.
- The two generated pages and `pnpm updocs`, in slice 6a. Manifest entries stay.
- `docs/vcp-planner-performance.md` gains one sentence in slice 7: a read returns the stored figure and the row keeps its stored version; with the lazy flag on, a missing month goes through the guarded runner; the same nightly run and the same screen recompute re-stamp that org's planner snapshots under the same lock; a no-argument precompute is the nightly job; any argument, including `--org`, needs a dry run. The sentence does not include an ECS task id. That page is not in the operator-docs manifest. QVR-84 already owns the queue-wait sentences in [Docs](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#docs). This card does not restate them.
- No new ADR. The version constant and the column are the mechanism [Decision ledger](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#decision-ledger) A2 left for this card. R0.3 is unchanged. DuckDB stays out.

## Build notes

These land in the implementation pull requests. This plan pull request does not edit them.

- Slice 2's commit message says it is the tested-not-sold window change (R23). Slice 3's says it is the channel tie-break (R27). The dedupe pull request does not contain either diff.
- The AC6 commit records the repo-wide search and the result. Tests and barrel exports are listed as ignored. If the search finds a production caller, that commit stops and the fallback parity test replaces the delete.
- Slice 7's pull request names the QVR-84 head it was built against, and it says `startCohortRecompute` is the version function the column took over.
- Slices 4 and 5 share one pull request. Blackhat reviews that pull request, and the pull requests for slices 6a and 7, before Mark merges (R15, R16, R18, R19, D18).
- AC20 and AC22 do not edit `.github/workflows/ci-pr.yml`. A pull-request-body check for the "names" half of AC20 is a note for QVR-80 or an INFRA card.

## Done bar for the implementation pull requests

Not this pull request.

1. Public handles stay opaque slugs. The recompute handle stays the work-item slug QVR-84 returns. No numeric id is added to a response.
2. No route gains, loses, or swaps a guard. AC8 is the table. Forecast stays a financial aggregate without `requirePhiAccess`. Opportunity visits keep `requirePhiAccess`.
3. `packages/api-client` methods the screens already import stay the callers. The new dry-run action on `/admin/background-work` is a client method that screen imports. No other screen grows a client call.
4. The screens in the callers table keep loading, empty, and error. The calculator caption matches the 90-day rule. The operator dry-run refusal is not the already-running toast. Org switch and logout are untouched, so the React Query reset stays as it is.
5. Slice 0 updates `docs/financial-month-to-date-operations.md` so it names the bucket date and the completion clock and no longer says "finished months in UTC", then `pnpm updocs`. Slice 6a does the same for the two generated pages. The manifest list stays.
6. Cohort writes stamp the version and emit the QVR-84 audit pair with column-backed versions, `start`, and the snapshot count. The ECS starter and task id are on that audit row only. No PHI in `details`. A read returns the stored figure, and the row keeps its stored version. The response JSON has no version field (R33). With the lazy flag on, a missing month writes through the guarded runner, and that write is audited. The same nightly run and the same screen recompute re-stamp that org's planner snapshots under the same lock, fence, and version check (R34).
7. The test table above, on CI MySQL where the row says so, plus the coverage report in the implementation pull request. A new file under 90% lines or under 90% branches blocks that merge (AC26). A helper unit test alone is not done. The implementation does not edit coverage config (D12).
