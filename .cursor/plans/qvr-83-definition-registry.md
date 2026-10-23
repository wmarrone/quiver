# QVR-83 definition registry

Plan only. No application code in this change.

Checked against master `68d37a9b` (merge of PR #36, which added `docs/research/QVR-83.md`). The brief's line cites were checked at `52f024fb`. The API, web, types, and CODEOWNERS paths this plan names did not change between those two commits. QVR-84's approved plan is [qvr-84-audit-before-write.md at `37a7bb85`](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md). Links below use that blob. This plan does not copy those sections, and it does not add a second lock or a second audit. QVR-80's plan is [qvr-80-measured-rule-enforcement.md at `d39a7bd`](https://github.com/arrow-audiology/quiver/blob/d39a7bd11db531355555958e991de7bf8f1f02a6/.cursor/plans/qvr-80-measured-rule-enforcement.md) ([PR 40](https://github.com/arrow-audiology/quiver/pull/40)). R21 on that card is the base-branch read. This plan links it and does not copy it.

Linear MCP is not signed in on this cloud agent. The store copy of the card (`/cursor/stores/bot/reviews/qvr83-card.md`) still shows the earlier AC23 writer list and the earlier AC26 include-list sentence. This fold uses the round-1 send-backs (Bob `ff46e08c`, Blackhat on PR 41 comment 6246133024) and the card changes named with them. R36's allowed queue origins are exactly `timezone-save`, `operator`, and `operator-follow-on`. AC26 does not mention an include list. BH-83P-1's base-branch read is QVR-80 R21. The brief is evidence. It is not a work order. Where the brief still says a version bump waits for a per-change go, R31 and AC23 replace that sentence.

## Open questions

None. R33 is D7. R34 is D6. R35 is D10. R36 is D19.

## Round 2 folds

| Item | Where it lands |
| --- | --- |
| Bob 1 | D6. `computation_version` stays 2. Definition version is its own column. |
| Bob 2 | D9. Receipts are their own record. `vcp.precompute` is terminal on interrupt. |
| Bob 3 | D19, origin `timezone-save`. |
| Bob 4 | D4. One function supplies the version pair for every writer, including nightly. |
| Bob 5 | D11 and the read-time fill row. Lock held: no block, no 409. |
| Bob 6 | Helpers. The same-PR check is bypassable. Mark's review until QVR-80's (implementation) PR has merged to master, putting the R21 base-branch read of `definition-hashes.json` and its fail-closed test on master. Slice 7 waits for that. AC20 and AC22 stay in slice 7. |
| Bob 7 | Coverage at review. |
| Bob, 30-minute drain | D9 and Docs. A CLI dry run does not wait on the work-queue drain. |
| Bob, slice 2 snapshots | D6. A snapshot with a different definition version falls back to live. |
| BH-83P-1 | QVR-80 R21: the base-branch read of `definition-hashes.json` and a fail-closed test. Linked from [QVR-80's plan](https://github.com/arrow-audiology/quiver/blob/d39a7bd11db531355555958e991de7bf8f1f02a6/.cursor/plans/qvr-80-measured-rule-enforcement.md) ([PR 40](https://github.com/arrow-audiology/quiver/pull/40)), not copied. AC20 and AC22 stay in slice 7. Slice 7 waits for QVR-80's (implementation) PR to merge to master, which puts the R21 base-branch read of `definition-hashes.json` and its fail-closed test on master. |
| BH-83P-2 | Same as Bob 1. `runGuardedCohortRecompute` is the only snapshot writer. A lock-held skip writes no snapshot. |
| F1 | D10. The in-code nightly window is 13 months. |
| F2 | D10 and AC23 R35. Production does not load `.env`. Version env vars do not win. |
| F3 | D10 and AC23 R35. Unknown arguments exit non-zero. |
| F4 | D10, AC23c, and Docs. Task id only. No account id. No new IAM. |
| F5 | Replaced by F9. No separate section. |
| F6 | D9. Receipt bound to channel, org, window, and version. 24 hours or one use. |
| F7 | AC24. An assistant bearer is 403 on operator dry-run and apply. |
| F8 | AC1. Location 0 in two orgs, and no cross-org rows. |
| F9 (a) | D19, origin `operator`. |
| F9 (b) | D9. Interrupt does not re-queue `vcp.precompute`. |
| F9 (c) | D9. Receipts leave the work queue. |
| F9 (d) | D19, origin `operator-follow-on`. |
| `timezone-save` origin | D19. Allowed queue origins are exactly `timezone-save`, `operator`, and `operator-follow-on`. No nightly origin on the queue. |
| AC26 | D12 and Coverage at review. The report does not mention an include list. |

## Slices, and which QVR-84 pieces each one waits on

QVR-84 is one plan. Slices 6b and 7, and the recompute half of slice 8, wait for its (implementation) PR to merge to master, which puts the audit-before-write code on master. Slice 7 also waits for QVR-80's (implementation) PR to merge to master, which puts the R21 base-branch read of `definition-hashes.json` and its fail-closed test on master. QVR-80 R21 covers only the base-branch read of `definition-hashes.json` and a fail-closed test. The AC20 and AC22 checks stay in slice 7. Slices 0 through 6a, slice 6b, and the allowed-key half of slice 8 do not wait on QVR-80. "None" means the slice can merge before QVR-84's audit-before-write code and QVR-80's R21 read are on master.

Slice 7 is where the column takes over [`startCohortRecompute`](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#units). See Version takeover.

| Slice | Ships | Merges after | QVR-84 pieces that must already be on master |
| --- | --- | --- | --- |
| 0 | M5. Doc only: `docs/financial-month-to-date-operations.md` names the bucket date and the completion clock, in place of "finished months in UTC". Then `pnpm updocs`. | Nothing on this card. | None. |
| 1 | AC1–AC5. Tests only. | Nothing on this card. | None. |
| 2 | AC14. Own pull request. | Slice 1. | None. |
| 3 | AC27. Own pull request. | Slice 1. Independent of slice 2. | None. |
| 4 | AC6. Own labeled commit, first commit of the dedupe pull request. Blackhat reviews this pull request before Mark merges (R19, M2). | Slice 1. The search runs in that pull request before the delete. | None. |
| 5 | AC9–AC13, AC15, AC16. The rest of the dedupe pull request. Blackhat reviews this pull request before Mark merges (R15, R16, R18). | Slices 1, 2, and 3, so the behavior changes are not inside the parity diff. Slice 4 is the first commit of this same pull request. | None. Does not touch routes, the lock, or the audit. |
| 6a | AC12's literal check, AC17–AC19, AC21, AC28. The registry, including `resolveNonclinicalScope.ts` importing `scope.nonclinical-unit-grants`. The hash file is written here. The AC20 check is slice 7. Blackhat reviews this pull request before Mark merges (R19, M2). | Slice 5, so the computations already share one helper before they import entries. | None. |
| 6b | AC8. The route-guard table. | Slice 6a can be earlier. This slice waits for QVR-84's (implementation) PR to merge to master, which puts the Callers and Non-session allow-list code on master. It does not wait for QVR-80's R21 read. | [Callers](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#callers) and [Non-session allow-list](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#non-session-allow-list). The table is the merged result of those sections. |
| 7 | AC20 and AC22–AC25, including AC23a–d. The AC20 and AC22 checks, the column, the stamp, and the version takeover. Blackhat reviews this pull request before Mark merges (R19, M2). | Slices 1–6a, and QVR-84's (implementation) PR and QVR-80's (implementation) PR both merged to master. QVR-84's is the audit-before-write code (`cohortRecomputeLock`, `cohortRecomputeAudit`, `requireAuditLog`, `startCohortRecompute`, `runGuardedCohortRecompute`, the version check at claim, the fence inside the month write, the nightly writers, and the work-queue kind). QVR-80's is the R21 base-branch read of `definition-hashes.json` and its fail-closed test. Slice 6b can merge beside it once that QVR-84 audit-before-write code is on master, without waiting for QVR-80's R21 read. | [Units](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#units) (`cohortRecomputeLock`, `cohortRecomputeAudit`, `requireAuditLog`, `startCohortRecompute`, `runGuardedCohortRecompute`), [Version check at claim](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#version-check-at-claim), [Fence inside the month write](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#fence-inside-the-month-write), [Nightly writers](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#nightly-writers), and [Work-queue kind](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#work-queue-kind). |
| 8 | AC7. Allowed keys for planner actuals, Archimedes hydrate and breakout, and both month-to-date routes. | Nothing on QVR-84. Can merge beside slice 1. | None. |
| 8 | AC7, recompute half. The reply is 202 with a body of exactly `{ slug }` (D8). | The allowed-key half can merge first. This half waits for QVR-84's (implementation) PR to merge to master, which puts the 202 reply with a body of exactly `{ slug }` on master. | [Answered questions](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#answered-questions) (Question 1) and [Callers](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#callers). |

Slices 2 and 3 are the deliberate behavior changes. They are not part of the parity rule in AC9. Slice 5 does not contain them. Slices 4 and 5 are one pull request, and Blackhat reviews that pull request once, covering both commits.

## Decision ledger

| Id | Decision | Where it is locked |
| --- | --- | --- |
| D1 | The registry package is `packages/definitions` (`@quiver/definitions`). It depends on `@quiver/types` and on nothing in `apps/`. Types do not depend on it (R1.1, R1.3). Public response types stay in `@quiver/types` (R1.2). | AC22. R1. |
| D2 | An entry has exactly the R22 fields: `id`, `version`, `owner`, `effectiveDate`, `dependents`, `bucketDate`, `completionClock`, `grain`, `plainLanguage`, `reviewStatus`. The computation is a separate export in the same module. The flagged set is a separate id list, not an eleventh field. | AC19. |
| D3 | One integer, `DEFINITION_VERSION`, is the deployed definition version. It is the constant QVR-84 calls `PATIENT_COHORT_COMPUTATION_VERSION`. Slice 7 moves it to `packages/definitions/src/version.ts` and re-exports it from the path QVR-84 chose, so the worker check still imports one symbol. Per-entry `version` moves with it when that entry's computation changes. | AC22. [Decision ledger](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#decision-ledger) A2. |
| D4 | `resolveCohortDefinitionVersions` is the only function that builds the audit pair. `oldVersion` is read from `definition_version` on the cohort rows the run will rewrite. `newVersion` is the deployed constant. The screen path, the no-argument nightly job, the read-time fill, and every `vcp.precompute` origin call it. AC23d fails if nightly sets the pair itself. | Slice 7. Bob 4. [Decision ledger](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#decision-ledger) A2. [Invariants](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#invariants). |
| D5 | The column is nullable. The migration adds it and drops it. It does not `UPDATE` existing rows and does not rewrite `patient_id`. Null means "not stamped". A run whose rows share one non-null version uses that as `oldVersion`. No rows, or all null, records `oldVersion` equal to `newVersion`. Mixed versions record the minimum and stamp every rewritten row with `newVersion`. The audit keeps two numbers. | AC22. [Decision ledger](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#decision-ledger) A8. [Answered questions](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#answered-questions) Question 6. |
| D6 | `computation_version` stays `PLANNER_SNAPSHOT_COMPUTATION_VERSION` (2). The comparisons at `vcpPlannerMetricSnapshot.ts:189`, `:262`, `:312`, and `:408` stay. Definition version is a separate nullable column, `definition_version`, on `rpt_org_planner_metric_snapshot`. `writeOrgPlannerMetricSnapshot` has one caller, `runGuardedCohortRecompute`, after the version check and inside the fence. The direct call at `precomputeVcpPlanner.ts:237` goes away. A call-site test fails a second caller. The snapshot write repeats the fence check (`SELECT … FOR UPDATE` on holder and expiry) in the same transaction as the write. A nightly org whose cohort lock is already held writes no snapshot. Hours for that org may still run, and the skip audit still records the skip ([QVR-84 Question 2](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md) and [Nightly writers](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#nightly-writers)). The nightly cohort window is 13 months. Snapshot rows stay horizon-grained (`T3` and `T12`). A row whose `definition_version` is not the deployed constant is a miss, and the read falls back to live, so slice 2's 90-day tested-not-sold window shows up from the deployed code before the next guarded rewrite stores the new definition version. `computation_version` is not bumped for that change. The completion entry counts the snapshot rows. A version mismatch writes none. | R34. Bob 1. BH-83P-2. |
| D7 | The stored version stays in the database and the audit, not in JSON. A read returns the stored figure, and the row keeps its stored version. Slice 8's allowed-key lists do not add a version field. | R33. AC25. |
| D8 | Recompute's HTTP shape after QVR-84 is 202 with a body of exactly `{ slug }`. The store copy of AC7 still says 204 with no body, which is the pre-QVR-84 handler at `rptController.ts:692`. The recompute half of slice 8 asserts the 202 body. Slice 6b and slice 7 do not put 204 back. | AC7. [Answered questions](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#answered-questions) Question 1. |
| D9 | Screen recomputes, the no-argument nightly job, origin `timezone-save`, and origin `operator-follow-on` do not require a dry run. Origin `operator` and a manual CLI run do, whatever the version. A manual CLI run is any known argument, including `--org`. The receipt is its own row in `cohort_recompute_receipt`, not a `vcp.precompute` work row. It is bound to channel `cli`, org, window, and `DEFINITION_VERSION`. It expires after 24 hours or one use, whichever comes first. The intent records the receipt slug. The dry run writes that row in the command and returns. It does not insert a work-queue row, so it does not wait on the work-queue drain at `rate(30 minutes)`. It takes no lock, writes no cohort audit, and writes no cohort rows. `vcp.precompute` is terminal on interrupt: a failed completion, and `interruptRows` does not re-queue it. | AC23a. R35. Bob 2. F6. F9 (b) and (c). |
| D10 | A run with no arguments is the nightly writer. It does not enqueue `vcp.precompute`. It does not require a dry-run receipt. The in-code window is 13 months. It ignores `VCP_PLANNER_PRECOMPUTE_TRAILING_MONTHS`, a flag file, a config override, and a `.env` file for orgs, months, or version. The production entry does not load `dotenv` when `NODE_ENV` is `production` (`run.ts` currently imports it at line 12). `DEFINITION_VERSION` and `PATIENT_COHORT_COMPUTATION_VERSION` in the environment do not win. An unknown or extra argument, including a repeated `--org`, an empty `--org=`, and a bare `--`, exits non-zero, writes no rows, and does not call `precomputeAllOrgs`. Any known argument, including `--org`, is a manual run that needs the receipt. The audit records `start` as `scheduled` or `manual`. The task id is the last segment of the task ARN from `ECS_CONTAINER_METADATA_URI_V4/task`, which needs no IAM change. No account id is stored. `startedBy` is stored only when that same metadata response already carries it. Otherwise it is null. Outside ECS the audit stores null and `reason: 'no_task_metadata'`. A person who starts the no-argument task is still `scheduled`. The task id is what matches the CloudTrail event, and the docs say that without printing an id. The scheduled command stays `node dist/jobs/precompute/run.js` with no flags. Removing the now-unused Terraform env var is an INFRA card, not this one. | R35. F1–F4. |
| D11 | The read path never applies a new version. With the flag off it writes nothing. With the flag on, missing months for one org go through one `runGuardedCohortRecompute`, not the bare `Promise.all` at `vcpPlannerPatientCohortFacts.ts:136`. That run takes the per-org lock and writes the audit pair. The actor is the session user on that read. If the lock is held, the read does not block and does not return 409. Months already stored are returned. The missing month stays missing. No snapshot is written. A month whose stored version differs from the deployed constant is returned as stored. | AC23a. AC25. Bob 5. |
| D12 | Coverage config is not edited. AC26 does not mention an include list. New files, and the files Bob named, need 90% lines and 90% branches in the implementation pull request's coverage report. | AC26. Bob 7. |
| D13 | `VCP_FACT_DEFINITIONS` and its barrel re-exports go away in slice 6a. `VcpPlannerFacts` stays in `@quiver/types`. It is a response shape. | AC17. |
| D14 | Helpers return a predicate or a SQL fragment. They do not append `org_id` or `location_id`. Callers keep today's scoped queries. `scopedQuery` is not in this tree (brief BH-83-7). This card does not invent it. | BH-83-7. R18 is not a move of the scope resolver. |
| D15 | DuckDB stays out. No application import exists. R0.3. | R14. |
| D16 | M5, LeBron. Slice 0 rewrites the first sentence of "Why this page does not match the VCP Planner" in `docs/financial-month-to-date-operations.md`. The page names both clocks: the bucket date is the calendar date of `issued_at`, stored at UTC midnight, and the completion clock is America/Chicago, so a month is finished only after that clock has completed it. Those finished months still come from a nightly snapshot. The phrase "finished months in UTC" does not remain. The rest of that section stays. No route, client, or screen changes. The page is on the operator-docs manifest, so the slice runs `pnpm updocs`. The manifest list is not edited. | LeBron, on the card. |
| D17 | M8 is QVR-84 M2. Only an org admin with full location access can edit the org-wide appointment-type mapping. Membership `none` and `units` are 403 (QVR-84-AC4). This card does not change `PATCH /api/cdr/appointment-types/:slug`. AC8 pins the guards QVR-84 merged, and that PATCH row is the QVR-84-AC4 check. | QVR-84-AC4. Mark, via QVR-84 M2. |
| D18 | M2, Mark, 12:06 AM CT Oct 18. Only Mark approves a change in meaning, for now. Every entry's `owner` is `@mark-arrowaud`. CODEOWNERS for `packages/definitions/` stays `@mark-arrowaud`. No finance, clinical, or other domain owner is added. Entries that control access or filtering still get Blackhat review before Mark merges. That review is required on slices 4, 5, 6a, and 7. | Mark, 18 Oct. R15, R16, R18, R19. AC22. |
| D19 | `enqueueVcpPrecompute` is the only insert of `vcp.precompute`. It writes `origin`. The worker does not trust an `origin` key in the payload. There is no `nightly` origin on the queue. A run with no requesting user writes no rows and records a failed completion. The allowed origins are exactly `timezone-save`, `operator`, and `operator-follow-on`. Any other origin is refused. `enqueueScheduledWork` throws if the kind is `vcp.precompute`, including a dynamic kind. The call-site scan lists every call of `enqueueScheduledWork` and `enqueueVcpPrecompute`, and every `INSERT INTO scheduled_work_item`, of any kind. | R36. F9. |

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

`owner` is `@mark-arrowaud` on every entry (D18). No domain owner is added. `effectiveDate` for the three provisional entries is `2026-10-17`, the date of Mark's rulings, not a patient date. Bucket date and completion clock are set on every entry. Cohort and close-rate entries use the test visit date as the bucket and `America/Chicago` completed months as the clock (`planMonths.ts:81–88`). Financial invoiced uses the `issued_at` calendar date as the bucket and the location zone through as-of as the clock.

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

The same-PR check compares the working tree to `packages/definitions/baselines/definition-hashes.json` in that same tree. A pull request can change a computation, regenerate the file, and leave `DEFINITION_VERSION` alone. That check does not catch it. The same hole lets a flagged predicate change pass with a refreshed scope-test hash. Until QVR-80's (implementation) PR has merged to master, putting the R21 base-branch read of `definition-hashes.json` and its fail-closed test on master, Mark's code-owner review of `/packages/definitions/` is the safeguard.

The base-branch read of that file, and a fail-closed test when it cannot be read, are QVR-80 R21. This plan links [QVR-80's plan at `d39a7bd`](https://github.com/arrow-audiology/quiver/blob/d39a7bd11db531355555958e991de7bf8f1f02a6/.cursor/plans/qvr-80-measured-rule-enforcement.md) ([PR 40](https://github.com/arrow-audiology/quiver/pull/40)) and does not copy that read. The AC20 and AC22 checks stay in slice 7. Slice 7 does not merge until QVR-80's (implementation) PR has merged to master and the R21 base-branch read of `definition-hashes.json`, with its fail-closed test, is on master. This card does not edit `.github/workflows/ci-pr.yml`.

The same-PR check stays. It catches a forgotten regeneration. It is not the gate. A prose-only change does not bump the version. Synthetic diffs still exercise the checker function. The "names" half of AC20, a pull-request body that names a test without changing the file, is not QVR-80 R21.

CODEOWNERS gains `/packages/definitions/ @mark-arrowaud` after the `/packages/` line. Last matching pattern wins. The test resolves `packages/definitions/src/version.ts` to exactly `@mark-arrowaud`, and a synthetic file with a later line for a different owner fails.

### Docs generation

A generator writes the marked blocks between `<!-- definition: <id> -->` and `<!-- /definition: <id> -->` in:

- `docs/vcp-planner-data-and-attribution.md`
- `docs/financial-month-to-date-architecture.md`

The block text is the entry's `plainLanguage` plus the bucket date, completion clock, and grain. Hand-edited prose outside the markers stays. The drift test regenerates and diffs. Both pages are on the operator-docs manifest (`apps/api/src/operatorDocs/manifest.ts`). The implementation runs `pnpm updocs`. The manifest list is not edited, and the manifest test stays as it is (AC21). `docs/research/QVR-83.md` is not edited.

`docs/financial-month-to-date-operations.md` is slice 0, not a generated marker block (D16). A doc test fails if "finished months in UTC" is still in that file, or if the bucket date or the completion clock is unnamed. Slice 0's `pnpm updocs` refreshes the in-product copy. Slice 6a runs `pnpm updocs` again for the two generated pages.

Slice 2 updates the calculator sentence that still says "no sale in 30 days" (`ArchimedesActualsPanel.tsx` around the tested-not-sold card) to 90 days, and updates the type comment at `vcpPlanner.ts:215–216`. Slice 6a points that card at the registry label so the screen and the entry cannot drift again.

## Version takeover

Slice 7 puts the pair in `resolveCohortDefinitionVersions` (D4). `startCohortRecompute` and the no-argument nightly job both call it ([Units](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#units)):

- `newVersion` remains the deployed constant, now defined in `packages/definitions/src/version.ts`.
- `oldVersion` is the stored `definition_version` on the cohort rows for that org and those months, by the rule in D5.

[Version check at claim](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#version-check-at-claim) and [Invariants](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#invariants) stay as QVR-84 wrote them. Slice 7 asserts the stamped column equals the deployed constant, and that a body version of `999` or `'from-the-client'` does not appear on the row or in the audit ([Tests in](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#tests-in), AC8).

`materializeOrgMonth` stamps `definition_version` on the member insert and the watermark upsert, inside the transaction that already runs the fence when `options.fence` is present ([Fence inside the month write](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#fence-inside-the-month-write)). The stamp is the worker's constant. Callers that omit `fence` still write, which is how QVR-84 left the lazy signature. Production fills go through the guarded runner, which passes the fence. This card does not add a holder argument of its own.

Migration `1745645100117-CohortDefinitionVersion.ts` (next index after `1745645100116`):

- `up` adds `definition_version INT NULL` to `rpt_org_monthly_cohort_member`, `rpt_org_monthly_cohort_materialized`, and `rpt_org_planner_metric_snapshot`. Nullable, so migration-lint's `NOT NULL` without `DEFAULT` rule does not trip, and existing `patient_id` rows are not rewritten. It does not change `computation_version`.
- `down` drops the column.
- Registered in `apps/api/src/db/data-source.ts`.
- The integration test runs up, down, up on CI MySQL and asserts a seeded `patient_id` is unchanged and still present.

### Writers

AC23's writer list is the recompute route, including org-admin use from `/appointment-types` and `/reporting-hours`; the nightly precompute with no arguments; manual CLI runs, including any argument and `--org`; origin `operator`; origin `operator-follow-on`; origin `timezone-save`; and the read-time fill. The nightly job is not a queue origin. The allowed queue origins are exactly those three. An unknown or extra argument is not a writer. A queue run with no user is refused. Slice 7 does not add a writer outside this list.

| Writer | Entry | Dry run | Actor |
| --- | --- | --- | --- |
| Org-admin screens | `POST /api/rpt/patient-cohorts/recompute`, then the QVR-84 worker. Screens: `/appointment-types` and `/reporting-hours`. | Not required (AC23b) | The session user. `start` is `manual`. Both audit entries record acting-as when the session is impersonating. |
| Nightly | `jobs/precompute/run.ts` with no arguments, then `precomputeAllOrgs`. It does not enqueue `vcp.precompute` (D10). | Not required | `systemActor` `vcp-nightly:` plus `getEnvName()`. `start` is `scheduled`. |
| Origin `operator` | `enqueueVcpPrecompute` from the operator snapshot action (`operatorBackgroundWorkController.ts` enqueue). | Required. The worker re-checks a non-impersonating operator at run time. | That operator. `start` is `manual`. |
| Origin `operator-follow-on` | The visit-date follow-on after the operator visit-date enqueue (`operatorBackgroundWorkController.ts` around the visit-date calls). The operator id comes from the session. | Not required. The worker re-checks an active non-impersonating operator. | That operator, named on both audit entries. `start` is `manual`. |
| Origin `timezone-save` | The follow-on after an org admin saves a location time zone. User id and org come from the session in the save handler. Nothing from the body or the query is written onto the payload. The run's org equals the saved org. | Not required. The worker re-checks membership and full nonclinical access, takes the lock, writes the intent first, and uses the build constant. | That org admin. A missing user, or a user who fails either check, writes no rows and records a failed completion. Both audit entries record acting-as when the save was impersonated. |
| Manual CLI | `jobs/precompute/run.ts` with any known argument, including `--org` (D10). | Required. The receipt is `cohort_recompute_receipt` (D9). | Fixed system actor, job name plus environment, never a borrowed user id. `start` is `manual`. |
| Read-time fill | `ensureOrgCohortMonthsImpl` (D11). One guarded run per org. | Does not apply a new version. Flag off: no write. Flag on and a month is missing: the guarded runner. Lock held: no block, no 409, no snapshot. A stored version that differs is returned as stored. | The session user, on the audit pair, when the run writes. No audit when it does not write. |

AC23a runs once per writer in that list. The screen recompute and the no-argument nightly job succeed under the lock, the intent-before-write, and the stamp, with no recorded go from Mark. The no-argument job still does so when an env var, a flag file, and a config value would change the orgs, the months, or the version (R35). A known argument, including `--org`, writes nothing when the receipt is missing, including when the deployed version is newer than the stored rows. An unknown or extra argument writes nothing and does not enter `precomputeAllOrgs`. The read-time fill does not rewrite version-1 rows when version 2 is deployed. A read returns the stored figure, and the row keeps its stored version (R33, AC25). With the flag on, a missing month goes through the guarded runner, which writes and audits. The flag is on by default outside prod ([Answered questions](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#answered-questions), Question 9). The same nightly run and the same screen recompute also write that org's planner snapshots through `runGuardedCohortRecompute` (D6). `computation_version` stays 2. The definition version is the separate column. An org whose lock is already held gets no snapshot.

The receipt (D9) is a `cohort_recompute_receipt` row: opaque slug, channel `cli`, org, window, `DEFINITION_VERSION`, the user id, an optional acting-as user id, `created_at`, `used_at`, and `expires_at`. CLI `--dry-run` inserts it and returns. It does not call `enqueueVcpPrecompute` and does not wait for the 30-minute drain. Apply requires an unused, unexpired row for the same channel, org, window, and `DEFINITION_VERSION`, then marks it used. The intent records the slug. The screens in [QVR-84 Callers → Screens](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#screens) do not gain a dry-run step. Origin `operator` uses the same receipt record with channel `operator`.

A second recompute for an org that holds `rpt_org_cohort_recompute_lock` is refused and changes no rows, including across two API processes on one database. The test uses QVR-84's lock repository. A thrown run releases in `finally`. An expired row can be taken. A different org is not blocked. There is no month cap. Two orgs in one nightly invocation are two runs, two locks, and two audit pairs.

The audit pair is QVR-84's intent and completion (`cohortRecomputeAudit.ts`, [Audit identity](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#audit-identity)). This card adds the column-backed versions to the `toMatchObject` fields that plan already lists: who, months, org, `oldVersion`, `newVersion`, environment, commit SHA, `start` (`scheduled` or `manual`), the ECS starter, the ECS task id, then `outcome`, the three counts, and the snapshot count from D6. The ECS starter and task id are on the audit row only. The response body, the log line, and the docs do not carry them. Neither entry holds patient data, `lockHolder`, or a copy of the stored figure (R33). A forced intent failure changes no rows. An interrupted run leaves the intent and no completion. A failed run leaves a completion with `outcome: 'failed'`. A `vcp.precompute` row with no requesting user does the same: no cohort or snapshot rows, and a failed completion (R36). An interrupted `vcp.precompute` row is a failed completion and is not re-queued. The version numbers on every pair come from `resolveCohortDefinitionVersions` (D4).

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
| Operator enqueue of `vcp.precompute` | Origin `operator` (D19). Dry-run receipt required. The worker re-checks a non-impersonating operator. An assistant bearer is 403 on the dry run and on apply (F7). | `/admin/background-work` (`AdminBackgroundWorkRoute`, the planner-snapshot action). |
| Location time-zone save | Origin `timezone-save` on the visit-date follow-on (D19). User and org come from the session. No dry run. | The location screen that already saves the time zone. This card does not add a control. |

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
| Checks | `packages/definitions/src/checks.ts` | Literal scan, version-bump diff, flagged-entry diff, CODEOWNERS resolution, secret grep. The same-PR hash check is not the gate (Bob 6). The base-branch read is QVR-80 R21 (BH-83P-1). AC20 and AC22 stay in slice 7. |
| Doc generator | `packages/definitions/src/docs.ts` | Marker blocks for the two pages. |
| Column | migration `1745645100117`, the two cohort entities, and `RptOrgPlannerMetricSnapshot` | Nullable `definition_version` on the cohort tables and on the snapshot table. `computation_version` is not altered. |
| Stamp and read gate | `vcpPlannerPatientCohortFacts.ts` | Stamp inside `materializeOrgMonth`. The fan-out at line 136 becomes one guarded run per org (D11). Lock held: the read returns, no 409. |
| Snapshot stamp | `vcpPlannerMetricSnapshot.ts` `writeOrgPlannerMetricSnapshot` | Only caller is `runGuardedCohortRecompute`. Writes `definition_version`. Leaves `computation_version` at 2. Own fence check in the write transaction (D6). |
| Version function | `resolveCohortDefinitionVersions` | The pair for every writer, including nightly (D4). `startCohortRecompute` calls it. |
| Nightly arguments | `jobs/precompute/run.ts` | No arguments use the 13-month window and the build constant. No `.env` load in production. Unknown arguments exit non-zero (D10). |
| Precompute enqueue | `enqueueVcpPrecompute` | The only insert of `vcp.precompute`. Allowed origins are exactly `timezone-save`, `operator`, and `operator-follow-on` (D19). |
| Interrupt | `scheduledWorkQueue.ts` `interruptRows` | `vcp.precompute` is terminal. Failed completion. No re-queue (D9). |
| Dry-run branch | `cohort_recompute_receipt` and `jobs/precompute/run.ts` | The receipt row, not a work-queue row. Known arguments refuse without one (D9). |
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
10. `resolveCohortDefinitionVersions` is the only writer of the audit versions. `oldVersion` comes from the column. `newVersion` comes from the deployed constant. The request body cannot set either. Nightly calls the same function.
11. The worker still refuses the run when its constant differs from the payload `newVersion` ([Version check at claim](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#version-check-at-claim)).
12. A cohort write happens only after that run's intent has committed, only while QVR-84's fence sees the same holder, and only under `rpt_org_cohort_recompute_lock`.
13. The read path does not write when the lazy flag is off, and it does not rewrite a month stored under a different definition version when the flag is on. With the flag on, missing months for one org go through one guarded run. If the lock is held, the read does not block, does not return 409, and writes no snapshot (D11).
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
| Caller sets `origin` | `enqueueVcpPrecompute` writes the column. The payload schema rejects an `origin` key. The allowed origins are exactly `timezone-save`, `operator`, and `operator-follow-on`. The scan fails a new call or a raw insert of any kind that is not on the list (R36). |
| Null user runs the queue | Every `vcp.precompute` run with no requesting user writes no rows and records a failed completion (R36). |
| Lock-held nightly still snapshots | Org 1's lock is held, so no snapshot row is written for org 1. Org 2 is written. `precomputeVcpPlanner.ts` no longer calls the snapshot writer (BH-83P-2). |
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
| Snapshot `computation_version` overwritten | The column stays 2. Definition version is the separate column. A read at the four comparison sites still expects 2 (D6). |
| PHI in fixtures | Synthetic ids and amounts only (R20, R10.7). No `_sandbox`, no `_localdata`. |

## Tests in

CI MySQL is the `integration` job in `.github/workflows/ci-pr.yml` (`pnpm test:integration`, MySQL 8.4). Fixtures are synthetic. Each row names the entry point. Each one fails if its guard or its rule is removed (R10.1, R10.2). "Writer missing" for the recompute cases is QVR-84's pair: delete `req.audit`, and separately make `log` throw. This card does not replace those tests. It adds the version fields once the column exists.

The membership-`none` user in AC2, AC5, and AC24 is a non-admin in an org that uses nonclinical grants and has an active operating unit. The test asserts that setup before the HTTP call.

| Id | Entry point | Proves | Fails when |
| --- | --- | --- | --- |
| AC1 | Supertest `GET` both forecast routes, CI MySQL | Per-location `visitCount` and `invoicedCents` from the ported cases, plus a visit before as-of, location 0 in two orgs, and an out-of-scope location. Unrestricted portfolio totals include location 0 for an org in the rollup. Org B's location-0 rows never appear in org A's totals. A location-limited user does not see location 0. | The opportunity predicate, the as-of filter, or the scope prune changes, or a location-0 row crosses orgs. |
| AC2 | Same file | Membership `none` is 403 on both forecast routes. Setup is asserted first. | `assertNonclinicalAccess` in `withScope` is removed. |
| AC3 | Same file | Org B's rows are absent from org A's portfolio forecast, including when the query names B. | The org predicate comes from the query string. |
| AC4 | Same file | A financial user without PHI access gets 200 and only the allowed keys. No banned key. | A patient or visit id is added. |
| AC5 | Supertest both opportunity-visit routes | A PHI user sees the allowed rows. The audit action is `financial_dashboard.opportunity_visits.read`. No PHI, and membership `none`, are 403. | `requirePhiAccess` or the audit action is removed. |
| AC6 | The dedupe pull request's search note, plus AC1–AC5 | `isFinancialForecastOpportunity` and the `{@link}` are deleted only if the search shows no production caller. Tests and barrels do not count. The grep test and the fold test are removed. | The function is deleted while a production caller remains, or the forecast tests are weakened. Fallback: an executed MySQL parity test of both copies, and the TypeScript function stays. |
| AC7 | Supertest the aggregate routes. Slice 8. | Key lists above, in the half that does not wait on QVR-84. The recompute half asserts status 202 and a body of exactly `{ slug }`, and it waits for QVR-84's (implementation) PR to merge to master so that reply is on master. | An aggregate gains a key, or the recompute body is anything other than `{ slug }`. |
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
| AC20 | Slice 7. Same-PR check, and the comparison against the file QVR-80 R21 reads | The same-PR check fails a flagged change that forgets to regenerate the hash file. It does not fail a change that regenerates the file and skips the real scope test. The slice 7 check fails unless the scope-test file differs from that base file. The read and its fail-closed test are QVR-80 R21, linked and not copied. | A flagged id is dropped, or the check passes a regenerated file with no scope-test change. |
| AC21 | Docs drift test | Regenerated marker blocks match the committed pages. The manifest test is unchanged. | The prose is hand-edited or an entry changes without a regenerate. |
| AC22 | Slice 7. Migration up/down/up, migration lint, CODEOWNERS test, the same-PR check, and the comparison against the file QVR-80 R21 reads | The cohort and snapshot `definition_version` columns exist. `computation_version` is unchanged. `patient_id` is untouched. The owner is `@mark-arrowaud`. The slice 7 check fails when a computation hash differs from that base file and `DEFINITION_VERSION` is not greater than base. The same-PR check is not that gate. The read and its fail-closed test are QVR-80 R21, linked and not copied. `materializeOrgMonth` stamps the constant. | The `down` disappears, the migration rewrites patients, the stamp stops, the owner line moves, or a regenerated hash file passes with no bump. |
| AC23a | Recompute integration, once per AC23 writer, CI MySQL | Stored version 1, deployed version 2. The screen recompute and the no-argument nightly job succeed with lock, intent, and stamp, and with no per-change go. A manual operator write, and a CLI run with `--org`, write nothing without a receipt. The read returns the stored figure and does not rewrite the row. Flag on and the month missing: the guarded runner writes and audits. Body version is ignored. Depends on [Tests in](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#tests-in) AC8 for "versions come from the server". | A new-version write skips the lock, the intent, or the stamp, or a manual write proceeds with no receipt, or the nightly job starts requiring a go, or a missing month with the flag on writes with no audit. |
| AC23b | Route integration | Same-version org admin with full nonclinical access gets 202, the lock, and the intent first. No dry run. | The screen path demands a dry run, or it writes with no lock or no intent. |
| AC23c | `precomputeAllOrgs` | Intent and completion `systemActor` is the job name plus environment. Not blank. Not a user id. The lock is taken per org. `start` is `scheduled` for the no-argument job, including one a person starts, and `manual` for a known argument. The task id is the last ARN segment. No account id is stored. `startedBy` is null unless the task-metadata response already has it. Outside ECS the fields are null and `reason` is `no_task_metadata`. Those fields are absent from the response and the log. | The actor is blank or a user id, the lock or the pair is skipped, `start` is wrong, an account id is stored, or the task id appears off the audit row. |
| AC23d | Job integration, synthetic rows, and the same assertion on a screen recompute | First nightly run after the new definition version is deployed rewrites the trailing 13 months. Cohort rows read that version. Nightly and the screen both call `resolveCohortDefinitionVersions`. `writeOrgPlannerMetricSnapshot` runs only from the guarded runner, after the version check, inside the fence. `computation_version` stays 2. `definition_version` becomes the deployed constant. The completion entry counts the snapshot rows. While org 1's lock is held, org 1 gets no snapshot and org 2 does. A version mismatch writes no snapshots. | It rewrites at merge, writes a snapshot from `precomputeVcpPlanner.ts`, changes `computation_version`, skips the shared version function, writes a snapshot for a locked org, or omits the snapshot count. |
| AC23 R35 | `jobs/precompute/run.ts` with a stubbed runner | No arguments, with `VCP_PLANNER_PRECOMPUTE_TRAILING_MONTHS` set to another count, a `.env` in the working directory, `DEFINITION_VERSION=999`, and `PATIENT_COHORT_COMPUTATION_VERSION=999`, still calls the runner with 13 months, the full org set, and the build constant. The production path does not load dotenv. `--org` without a receipt does not call the runner. A repeated `--org`, an empty `--org=`, a bare `--`, and an unknown flag exit non-zero and do not call the runner. | An override wins, a known argument runs with no receipt, or an unknown argument exits zero or reaches `precomputeAllOrgs`. |
| AC23 R36 | Source scan, plus a worker integration on CI MySQL | The scan lists every call of `enqueueVcpPrecompute` and `enqueueScheduledWork`, and every insert into `scheduled_work_item`. The `vcp.precompute` insert is only inside `enqueueVcpPrecompute`. The allowed origins are exactly `timezone-save`, `operator`, and `operator-follow-on`: the location time-zone follow-on, the operator snapshot action, and the operator visit-date follow-on. `enqueueScheduledWork` throws on that kind. A payload `origin` key is rejected. No requesting user writes no rows and records a failed completion. Interrupt of this kind is a failed completion and does not re-queue. The `timezone-save` worker re-checks membership and full nonclinical access, and the run org equals the saved org. Acting-as is on both audit entries when the save was impersonated. | A fourth call site or a fourth origin passes, a dynamic kind inserts `vcp.precompute`, a null user writes rows, interrupt re-queues, or a body field reaches the payload. |
| AC23 lock | Two apps, one MySQL | Second recompute for that org is refused and changes nothing. The other org proceeds. A throw releases the lock while it is still unexpired. An expired lock can be taken. | The lock is in memory, not released, or not expiring. This drives QVR-84's repository. |
| AC23 audit | The QVR-84 AC5 harness, plus versions | Intent `toMatchObject` includes old and new definition versions, environment, commit SHA, `start`, the ECS starter, and the task id. Completion adds cohort counts, the snapshot count, and outcome. Intent failure writes nothing. Interrupted run has no completion. No patient keys. The response and the log do not contain the task id. | The intent moves after the write, drops a field, a failed run stays silent, or the task id is copied into the response or the log. |
| AC24 | Route integration | Location-limited org admin is 403. Membership `none` is 403. Setup is asserted first. Full nonclinical access succeeds and is audited. An injected non-session principal is 403 with no lock and no audit (QVR-84 allow-list). An injected assistant bearer is 403 on the operator dry-run and on apply. | The unrestricted check or the feature guard changes, a bot is accepted, or a success is not audited. |
| AC25 | Config unit test and read-path integration | A read returns the stored figure, and the row keeps its stored version (R33). The response JSON has no version field. Unset flag in prod is off, and a missing month writes nothing. Outside prod the flag defaults on, and missing months for one org go through one guarded run whose actor is the session user. If the lock is held, the response is not 409, the read does not block, and no snapshot is written. A read of a version-1 month while version 2 is deployed writes nothing and leaves version 1 on the row. A snapshot whose `definition_version` differs falls back to live, and `computation_version` 2 still reads. | The response grows a version field, the prod default flips on, a held lock returns 409, or the read rewrites a stored month under the new version. |
| AC26 | The implementation pull request's coverage report. No vitest config edit, and the criterion does not mention an include list (D12). | Each new file, and each file in the coverage table, is at 90% lines and 90% branches in that report. | A listed file is under 90% lines or under 90% branches, or this card edits a vitest config. |
| AC27 | New cases in `planner-civil-date.test.ts`. Own pull request. | Null appointment type with the higher `visit_id` loses to the TPA row with the lower `visit_id`. The mirrored pair counts as private. Cohort, close rate, and channel agree on the winning visit. | The order puts `appointment_type_id` before `visit_id`. |
| AC28 | Schema test, and AC21 if the text is in the doc block | The three provisional entries have non-empty plain language and the provisional marker. | The marker or the statement is cleared before SME sign-off. |
| Web | `ArchimedesActualsPanel` | The tested-not-sold caption says 90 days after slice 2, and it reads the registry label after slice 6a. | The caption still says 30 days. |
| Web | Admin background work | A dry-run enqueue does not show the already-running toast. A write without a receipt shows the dry-run refusal and does not show success. | The write button ignores the 422. |
| M5 | Doc test on `docs/financial-month-to-date-operations.md`. Slice 0. | The VCP paragraph names the bucket date (the `issued_at` calendar date at UTC midnight) and the completion clock (America/Chicago). "finished months in UTC" is absent. | That phrase returns, or either clock is unnamed. |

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
- A test that bumps `computation_version` off 2 to publish a definition change (D6). The definition version is the other column. AC23d is the snapshot test.
- An end-to-end bearer call as the only proof of the bot refusal. The route test injects the principal, as QVR-84 does.
- Editing `vitest.config.ts`, `vitest.integration.config.ts`, package-script coverage commands, or the CI workflow's coverage steps (D12, QVR-80).
- Terraform apply, an IAM change, or assuming an AWS role. The plan cites `vcp_precompute.tf` and does not edit it.
- PHI fixtures, screenshots, log excerpts, account ids, ARNs, or hostnames in the pull request.
- DuckDB, or a new datastore (R14, R0.3).

## Coverage at review

AC26: new files need 90% lines and 90% branches in the implementation pull request's coverage report. AC26 does not mention an include list. This card does not edit `apps/api/vitest.config.ts`, `apps/api/vitest.integration.config.ts`, `apps/web/vitest.config.ts`, a package-script coverage command, or `.github/workflows/ci-pr.yml` (D12). The base-branch read of `definition-hashes.json` is QVR-80 R21 ([plan at `d39a7bd`](https://github.com/arrow-audiology/quiver/blob/d39a7bd11db531355555958e991de7bf8f1f02a6/.cursor/plans/qvr-80-measured-rule-enforcement.md), [PR 40](https://github.com/arrow-audiology/quiver/pull/40)). This plan does not copy it. The AC20 and AC22 checks stay in slice 7.

The implementation pull request measures the files below with command-line flags only. The builder pastes the per-file lines and branches into that pull request. A listed file under 90% lines or under 90% branches blocks the merge. This plan pull request does not run that measurement and does not add a threshold.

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

Also in that report, at the same 90% lines and 90% branches (Bob 7):

- `apps/api/src/jobs/precompute/run.ts`
- `apps/api/src/services/workQueue/scheduledWorkHandlers.ts`
- `apps/api/src/services/workQueue/scheduledWorkQueue.ts`
- `apps/api/src/services/vcp/vcpPlannerMetricSnapshot.ts`
- `apps/api/src/services/vcp/vcpPlannerPatientCohortFacts.ts`
- the file that defines `enqueueVcpPrecompute`

These changed files stay on their behavior tests and are not added to the 90% list:

- `apps/api/src/services/rpt/startCohortRecompute.ts` (it calls `resolveCohortDefinitionVersions`)
- `apps/api/src/services/marketing/evaluateMatch.ts`
- `apps/web/src/components/vcp/ArchimedesActualsPanel.tsx`
- `apps/web/src/routes/admin/background-work/index.tsx`

The six window call sites and the raw-SQL status sites are behavior-tested on CI MySQL (AC9, AC12, AC14, AC16, AC27). They are not new files, so AC26 does not put them on this list. The HAID-line and window helpers live in the new file `packages/definitions/src/sql.ts`, which is on the list.

## Docs

- Slice 0: `docs/financial-month-to-date-operations.md` names the bucket date and the completion clock, replacing "finished months in UTC" (D16). Then `pnpm updocs`. Manifest entries stay.
- The two generated pages and `pnpm updocs`, in slice 6a. Manifest entries stay.
- `docs/vcp-planner-performance.md` gains these sentences in slice 7. A read returns the stored figure and the row keeps its stored version. With the lazy flag on, a missing month goes through the guarded runner, and a held lock does not block the read or return 409. Snapshot `computation_version` stays 2, and a different definition version falls back to live, which is how the 90-day tested-not-sold window shows up after slice 2 deploys. A no-argument precompute is the nightly job, its window is 13 months, and a person who starts that task is still recorded as scheduled. The task id on the audit row is what matches CloudTrail. The page does not print a task id. A CLI dry run writes a receipt and returns. It does not wait for the 30-minute work-queue drain. Any known argument, including `--org`, needs that receipt. That page is not in the operator-docs manifest. QVR-84 already owns the queue-wait sentences in [Docs](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#docs). This card does not restate them.
- No new ADR. The version constant and the column are the mechanism [Decision ledger](https://github.com/arrow-audiology/quiver/blob/37a7bb855a8d47a46c52516cd70b9690341cd87d/.cursor/plans/qvr-84-audit-before-write.md#decision-ledger) A2 left for this card. R0.3 is unchanged. DuckDB stays out.

## Build notes

These land in the implementation pull requests. This plan pull request does not edit them.

- Slice 2's commit message says it is the tested-not-sold window change (R23). Slice 3's says it is the channel tie-break (R27). The dedupe pull request does not contain either diff.
- The AC6 commit records the repo-wide search and the result. Tests and barrel exports are listed as ignored. If the search finds a production caller, that commit stops and the fallback parity test replaces the delete.
- Slice 7's pull request names the QVR-84 head it was built against. It says `resolveCohortDefinitionVersions` is the version function every writer uses. It does not merge until QVR-84's (implementation) PR has merged to master, putting the audit-before-write code (`cohortRecomputeLock`, `cohortRecomputeAudit`, `requireAuditLog`, `startCohortRecompute`, `runGuardedCohortRecompute`) on master, and QVR-80's (implementation) PR has merged to master, putting the R21 base-branch read of `definition-hashes.json` and its fail-closed test on master.
- Slices 4 and 5 share one pull request. Blackhat reviews that pull request, and the pull requests for slices 6a and 7, before Mark merges (R15, R16, R18, R19, D18). Slice 7's review includes the single snapshot caller, the lock-held skip, the three origins (`timezone-save`, `operator`, `operator-follow-on`), and the receipt record.
- This card does not edit `.github/workflows/ci-pr.yml`. The base-branch read is QVR-80 R21, linked above and not copied. The AC20 and AC22 checks stay in slice 7. The "names" half of AC20 is not that read.

## Done bar for the implementation pull requests

Not this pull request.

1. Public handles stay opaque slugs. The recompute handle stays the work-item slug QVR-84 returns. No numeric id is added to a response.
2. No route gains, loses, or swaps a guard. AC8 is the table. Forecast stays a financial aggregate without `requirePhiAccess`. Opportunity visits keep `requirePhiAccess`.
3. `packages/api-client` methods the screens already import stay the callers. The new dry-run action on `/admin/background-work` is a client method that screen imports. No other screen grows a client call.
4. The screens in the callers table keep loading, empty, and error. The calculator caption matches the 90-day rule. The operator dry-run refusal is not the already-running toast. Org switch and logout are untouched, so the React Query reset stays as it is.
5. Slice 0 updates `docs/financial-month-to-date-operations.md` so it names the bucket date and the completion clock and no longer says "finished months in UTC", then `pnpm updocs`. Slice 6a does the same for the two generated pages. The manifest list stays.
6. Cohort writes stamp the version from `resolveCohortDefinitionVersions` and emit the QVR-84 audit pair with those versions, `start`, and the snapshot count. The task id on that row is the last ARN segment only. No PHI in `details`. A read returns the stored figure, and the row keeps its stored version. The response JSON has no version field (R33). With the lazy flag on, a missing month writes through the guarded runner unless the lock is held, in which case the read does not block and does not return 409. Snapshot `computation_version` stays 2, and `definition_version` is the separate column (R34).
7. The test table above, on CI MySQL where the row says so, plus the coverage report in the implementation pull request. A file in that table under 90% lines or under 90% branches blocks that merge (AC26). A helper unit test alone is not done. The implementation does not edit coverage config (D12).
