---
name: QVR-111 KPI history
overview: "Build the monthly KPI history table for QVR-111: store one row per location-month for all 57 definition KPIs, read it back with hierarchy pooling, and show an X-month table (default 13) in the Financial shell."
todos:
  - id: definitions-groups
    content: Add packages/definitions kpiHistoryGroups (domain, class, YoY direction, poolingRule) with a 57-KPI coverage test
    status: pending
  - id: storage
    content: Migration, entity, and sanitize map for rpt_org_location_monthly_kpi_snapshot (upsert-only, sentinel location ids, flat primitives)
    status: pending
  - id: writer
    content: "Guarded monthly writer inside runGuardedCohortRecompute: one backfill rule (active locations only), window widened only where first resolved (precomputeOrgCohorts, resolveRecomputeMonths at enqueue; never in the queued handler) so the audited range equals the written range, a row for every month from target through to, gather set = active plus stored-row locations, org-wide cohort/hours widen, newest-first chunked first backfill, practice slice -1 recomputed from stored location rows in the same fence, audit of cohort/hours writers for age-based deletes, metrics-layer SQL, no deletes"
    status: pending
  - id: reader-api
    content: GET /api/vcp/kpi-history with Zod scope (incl. unattributed and grantedLocations handles), endMonth/includeCurrentMonth rules, hierarchy pooling on read, earliestMonth, includedPracticeCount, flat breakdown list, bounded live-queue overlay, guards, and api-client method
    status: pending
  - id: ui
    content: KPI history page, Financial and org Analytics nav, loading/empty/error, nav tests in lockstep
    status: pending
  - id: docs-tests
    content: Architecture and operations docs, pnpm updocs, and AC1–AC11 plus AC-H1–H3 tests
    status: pending
isProject: false
---

# QVR-111 KPI history table

Card: [QVR-111](https://linear.app/arrow-audiology/issue/QVR-111/kpi-history-table-x-months-of-history-default-13-across-all-in-scope). Status **Ready to Plan**. Spec is the Linear description (`human:dev`: no `docs/research/QVR-111.md`). Bob `5c9bca71` and Blackhat `44c80bfc` are `OK`. §7 (hierarchy) and the QVR-115 shared-module ask landed after those reviews; this plan includes both. Do not implement [QVR-115](https://linear.app/arrow-audiology/issue/QVR-115) (MCP tools).

Open questions 1–4 stay on LeBron’s defaults. Mark did not override them before Ready to Plan.

## Plan review resolutions (2026-10-28)

This plan was reviewed against the card (description, §7, and the five comments). Two items needed a ruling. Both were **adopted by default from the plan reviewer’s recommendation when the plan was updated; Mark has not confirmed either one.** The delivery rules treat rulings as Mark’s, so Mark confirms or overrides each before the plan-only PR merges, and LeBron folds the confirmed ruling into the card’s rulings list. Until then, build on the defaults below.

- **Ruling A (partial reach), adopted by default, Mark to confirm.** For `practiceGroup` and `organization`, the caller needs `financial.dashboard.portfolio` and reach to **at least one** practice in the scope, or the response is `404`. With partial reach, practices the caller cannot reach are excluded **completely** (rows and totals). A practice is never partly counted. This resolves the tension between §7.5 and AC-H3. LeBron should fold it into the card’s rulings list.
- **Ruling B (`vcp.active-database`), adopted by default, Mark to confirm.** The practice, group, and organization value is the **sum of per-location counts**, matching planner behavior. A patient seen at two locations counts at each. The KPI tooltip and the architecture doc say so. A cross-location distinct count stays out of scope.

Everything else below folds in the review punch list. Items that changed are marked **(review)**.

**Round 2 (2026-10-28, send back).** Mark chose these two in the planning session by answering the two multiple-choice prompts (the answers are in that chat, not on the card); they are not agent defaults:

- **Backfill rule:** zero rows **or** a front gap, with the nightly earliest-activity query accepted as a recorded cost. One rule, stated once under Write path → Backfill rule.
- **Cohort and hours rebuild:** stays org-wide, fires only when a location needs backfill, and is recorded as an accepted cost. No location filter is added to those services.

The reviewer’s recommendation was adopted for the rest: widen the window in the caller before the intent audit (BH111-2), recompute `-1` from stored location rows in the same fence, define `endMonth` with `includeCurrentMonth`, a flat breakdown list, `includedPracticeCount`, and a one-call-per-org overlay.

**Round 3 (2026-10-28, send back).** Folded in without a new ruling, except item 6 below, which is an agent default for Mark to confirm:

- The helper widens only where the window is first resolved (`precomputeOrgCohorts` and `resolveRecomputeMonths` at enqueue). The queued handler treats its payload as final.
- The writer’s gather set is active locations plus every location with stored rows in the window, so deactivated locations are refreshed after a version bump and never wedge a run.
- Every month from `target` through `to` gets a row, so the front-gap check is quiet on the second run.
- The live-queue overlay mapping, `view`, and reach check are pinned (see Storage and read model).
- **Agent default, Mark to confirm (item 6, cost corrected in round 4):** a group or organization month pooled from rows on mixed versions reads `null` instead of a mixed number. This is cheaper and never shows a wrong total. **The `null` is temporary only for months inside the 13-month trailing window**, which the nightly run refreshes, so those converge by the next morning once the last org finishes. **Months older than the window do not converge on their own.** They stay on their old version until an admin runs an explicit-`from` recompute, and a practice onboarded after a version bump is backfilled at the new version for up to 84 months, so a group containing it and an older practice is mixed, and reads `null`, for every month older than 13 until the older practice is recomputed. The cost is therefore a runbook step, not a wait: after a `DEFINITION_VERSION` or computation-version bump, run an explicit-`from` recompute for every org (the operations doc carries the step). The alternatives are unchanged: pool the mixed rows and label the column, or fall back to the last consistent month. Both need a per-month version check on read and a stale-column label.

**Round 4 (2026-10-28, send back).** Folded in: a deactivated location’s rows are only refreshed where a stored row already exists and are never created, so its row count cannot grow nightly; the version-bump `null` is temporary only inside the 13-month window and the older-month cost is a runbook step; the front-gap query cost is measured in a build step instead of assumed; the allowed-key list now covers `scope` and `breakdown`; and Rulings A and B are labeled “adopted by default, Mark to confirm.”

## Locked product rules

- Backfill reaches back to a location’s earliest activity month and never earlier than 84 months (`KPI_HISTORY_MAX_BACKFILL_MONTHS`). Do not pad empty months back to 84. Which locations qualify is one rule, stated once under **Write path → Backfill rule**. Once a row exists, nothing deletes it for age or for a deactivated location (AC2, AC3).
- UI default is the **13 most recently completed** Central months (`America/Chicago`), with an **Include current month (MTD)** toggle (AC6, AC10).
- Unrestricted callers see Practice total (`location_id = -1`) and Unattributed (`location_id = 0`). Unit-scoped callers see only granted locations plus a pooled subtotal of those locations. They never see `-1` or `0`, and an explicit request for those or for an ungranted location or unit is `404` (AC7, BH111-4).
- **(review) Scope handles that make the above reachable.** `scopeKind` has two more values: `unattributed` (unrestricted callers only; maps to `location_id = 0`) and `grantedLocations` (unit-scoped callers only; the pooled subtotal of their granted locations). When `scopeKind` is omitted, the default is `practice` for unrestricted callers and `grantedLocations` for unit-scoped callers, so a unit-scoped caller’s default view never `404`s. For unit-scoped callers, an explicit `practice`, `practiceGroup`, `organization`, or `unattributed` request is `404`. For unrestricted callers, `grantedLocations` is `404`. The response echoes the resolved `scopeKind`, and the UI labels the unit-scoped subtotal “Your locations,” never “Practice total.”
- Nav: **KPI history** at `/kpi-history`, in the Financial group directly above Metric definitions ([apps/web/src/shells/buildFeatureNavGroups.ts](apps/web/src/shells/buildFeatureNavGroups.ts) around the `DEFINITIONS_NAV_LINK` insert, and [apps/web/src/shells/navRegistry.tsx](apps/web/src/shells/navRegistry.tsx)). Same link under Analytics in [apps/web/src/shells/buildOrgDetailNav.tsx](apps/web/src/shells/buildOrgDetailNav.tsx). Gate the route with `RequireAnyFeatureLayout` and `DEFINITIONS_FEATURE_KEYS`, matching `/definitions` in [apps/web/src/App.tsx](apps/web/src/App.tsx).
- Group KPIs by business meaning (8 domain groups, Leading 37 / Lagging 20), never by VCP vs Financial. The wireframe on the card is the layout source.

## Storage and read model

`rpt_org_planner_metric_snapshot` cannot serve this. It is keyed by `(org, location, T3|T12)`, collapses most primitives into window scalars, omits `financial.*`, and deletes locations that leave the gather set ([apps/api/src/services/vcp/vcpPlannerMetricSnapshot.ts](apps/api/src/services/vcp/vcpPlannerMetricSnapshot.ts)).

New table `rpt_org_location_monthly_kpi_snapshot`, unique on `(org_id, location_id, year, month)`:

- Rows for real locations (including deactivated ones that already have rows), `location_id = 0`, and the practice slice `location_id = -1`.
- Columns: `id`, `org_id`, `location_id`, `year` (smallint), `month` (tinyint 1..12), `primitives` (json), `computation_version`, `definition_version`, `computed_at`, `created_at`, `updated_at`. Every one is registered in the sanitize map.
- `location_id` has **no** FK to `location`. `org_id` FKs to `org` `RESTRICT`.
- `primitives` is one closed object of **flat camelCase numbers** (numerators, denominators, counts, cents). No series arrays (the grain is one month). No `kpi_values` blob. Rates are not stored.
- `definition_version` from `DEFINITION_VERSION`. `computation_version` from a server constant `MONTHLY_KPI_SNAPSHOT_COMPUTATION_VERSION` (start at 1). Never from the request.
- Upsert only. No `DELETE` of old months or inactive locations.

Practice slice `-1` stores the **same additive primitives**, pooled across that org’s locations including unattributed. That satisfies AC5 and §7’s “no stored rates.” Operating unit, practice group, and organization rows are **not** stored.

**(review round 2) How `-1` is kept equal to the sum of its locations.** For every month the writer touches in a run (including a late-added location’s backfilled months), the `-1` row is **recomputed by summing the stored location rows** (`location_id > 0` and `0`) for that `(org_id, year, month)`, in the same fence and the same upsert step. It is never patched incrementally and never derived from a second gather. A later backfill of a new location therefore corrects the old months’ `-1` rows in the same run. Rows with different `computation_version` or `definition_version` are **never pooled into one `-1` row**: if any location row in that month is on an older version, the writer refreshes it first (the month is inside the run’s window by definition), and if it cannot, the `-1` row for that month is left as it was and the run fails closed with the existing `handler_failed` outcome rather than writing a mixed-version pool. The reader applies the same rule when it pools: it returns `null` for a month whose pooled rows carry mixed versions rather than summing them.

**(review) Multi-org practice.** `-1` is per `org_id`. When `VcpOrgRollupService.resolvePracticeOrgs` returns more than one org, the default practice scope pools the `-1` primitives across `rollup.orgIds` on read, with the same sum-numerators / sum-denominators rule. It never averages the orgs’ rates.

```mermaid
flowchart BT
  loc["Location and unattributed rows"]
  unit["Operating unit: pool on read"]
  practice["Practice slice -1: stored primitives"]
  group["Practice group: pool on read"]
  orgNode["Organization: pool on read"]
  loc --> unit
  loc --> practice
  loc --> group
  loc --> orgNode
```

Pooling reuses the financial tree. [apps/api/src/services/financial/financialRollup.ts](apps/api/src/services/financial/financialRollup.ts) `loadFinancialRollupTree` / `buildFinancialRollupNodes` already builds network → practice → operating unit → location from `org.is_practice_group`, `org_relationship`, and `OperatingUnit`. Do not add a second hierarchy. Confirm that tree on the base commit and cite the functions in the module comment.

- Operating-unit level, rows, and scope options appear only when the practice has at least one active unit (QVR-113). No “Unassigned” bucket. A location with no unit rolls into the practice total.
- Practice group and organization pool **location primitives** (including each practice’s unattributed into the total). They do not average rates and do not show unattributed as its own row above the practice.
- `vcp.active-database` follows today’s planner behavior: sum of per-location counts (`activeSeries` is added in [apps/api/src/services/vcp/vcpPlannerPrimitiveTypes.ts](apps/api/src/services/vcp/vcpPlannerPrimitiveTypes.ts)). Do not add a cross-location distinct-patient query. **(review, Ruling B)** The card defines the KPI as distinct patients, so a patient seen at two locations counts at each. The KPI tooltip and the architecture doc state this.
- **(review, Ruling A)** A practice the caller cannot reach is excluded completely from rows and totals. The scope is `404` only when the caller lacks `financial.dashboard.portfolio` or has reach to none of its practices.
- **(review, BH111-4)** Deactivated locations that have stored rows appear as scope options and in breakdowns for callers whose scope includes them, matching `VcpPlannerActualsService.assertLocationsInScope`. They are never deleted.

Three live-queue KPIs (`financial.upcoming-opportunity-visits`, `financial.upcoming-invoiced`, `financial.billing-queue`) are `null` on completed months. When `includeCurrentMonth` is true, the reader **overlays** those three from the existing financial metric services as of request time. `GET` never writes or recomputes a snapshot (AC4). Other current-month KPIs come from the in-progress month’s last upsert.

**(review round 3) Overlay call and mapping.** The overlay calls the existing `FinancialMonthToDateService.getForecast(focusOrgId, view, { locationIds, asOf })`, which returns per-location rows with an `unattributed` flag. It is pooled by addition. It is **one call per practice org in scope, not one per location**: a group or organization scope costs one call per reachable practice org, run with bounded concurrency, and only when `includeCurrentMonth` is true. No new SQL outside `services/metrics/`.

The three KPIs do not map one-to-one onto the three response lists, so the mapping is pinned:

- `financial.upcoming-opportunity-visits` ← `opportunityVisits[].visitCount` (a count).
- `financial.upcoming-invoiced` ← `upcomingInvoiced[].invoicedCents` (cents; `invoiceCount` is not used).
- `financial.billing-queue` ← `billingQueue[].invoicedCents` (cents, because its catalog unit is cents; `invoiceCount` is not used).

Cents arrive as **strings** (`centsString`), so the overlay parses them with the existing cents parser before adding, and rejects a value that is not a safe integer rather than silently rounding. `visitCount` is already a number.

`view` is `'practice'` for the `practice`, `location`, `operatingUnit`, `unattributed`, and `grantedLocations` scopes, and `'portfolio'` for `practiceGroup` and `organization`. The service only echoes `view` in its response today, and the build step confirms that on the base commit, so the choice does not change which rows come back.

**The catalog must not include a practice the caller cannot reach.** The service resolves its own catalog from `focusOrgId` through `VcpOrgRollupService.resolvePracticeOrgs(focusOrgId)` (active locations only) and, when `locationIds` is passed, rejects any id outside that rollup. The overlay therefore always passes `focusOrgId` = a practice org already in the caller’s reachable set **and** an explicit `locationIds` list built from the caller’s reachable, in-scope locations. It never calls with `locationIds` omitted, which would load every active location under that focus org’s rollup. Location `0` is requested only for the scopes that include it, and the build step confirms that a focus org’s unattributed bucket belongs to that org’s own rollup, so a pooled group scope does not count the same unattributed bucket twice.

`location_id = 0` has live-queue values (the catalog adds an `unattributed` location when `0` is requested), so there is no null special case for the Unattributed scope.

**Tests:** (1) a caller with partial reach to a practice group gets MTD live-queue totals that exclude the unreachable practice entirely; (2) a unit-scoped caller’s live-queue totals include only granted locations; (3) a pooled group scope does not double-count an unattributed bucket; (4) the mapping above, using fixtures where `visitCount`, `invoicedCents`, and `invoiceCount` all differ so a wrong field fails.

The response carries `currentMonthComputedAt` (the last upsert time of the in-progress month), and the UI shows it as “as of” on the MTD column. The docs say that non-live MTD values are only as fresh as the last nightly recompute, and that the live-queue values are as of the request.

A definition-version bump refreshes only months inside the requested recompute window. Older stored months stay as written until an admin recompute passes an explicit `from`. Nightly stays on the existing trailing window (precompute default 13).

## Write path

Inside [apps/api/src/services/rpt/runGuardedCohortRecompute.ts](apps/api/src/services/rpt/runGuardedCohortRecompute.ts), after cohorts and beside `writeOrgPlannerMetricSnapshot` (today around the `snapshotRows` block). Same per-org lock, `assertCohortFence`, `throwIfStopped`, and `{ holder }`. Intent audit still fails closed before any write.

### Backfill rule (stated once)

A location **needs backfill** when either is true:

1. It has **zero** rows in `rpt_org_location_monthly_kpi_snapshot` (the card’s rule), or
2. Its earliest stored month is later than `target = GREATEST(earliestActivityMonth, earliestAllowedMonth)`. This repairs the front of the history after an interrupted run. It never reaches past the 84-month bound, and it never rewrites or deletes existing rows.

A location with **no activity at all** has no `earliestActivityMonth`. It gets no rows and no widening, and it does not count as needing backfill. A location whose earliest activity is newer than 84 months is never padded back to the floor.

The zero-row and front-gap checks apply to **active** locations and to location `0`. A deactivated location is never a backfill candidate: its history was written while it was active, and a gap in front of it must not re-fire the org-wide rebuild every night.

**Every month from `target` through `to` gets a row, even when all primitives are zero.** Otherwise the earliest stored month can stay later than `target` (for example when `target` is an hours-only or adjustment-only month that produces zero VCP primitives), the front-gap rule fires again every night, and each night triggers the org-wide cohort and hours rebuild. The earliest-activity SQL and the writer must agree on what counts as activity: `earliestActivityMonth` is the first month with any visit, invoice, delivery/return/exchange, payment, adjustment, or hours row, so by construction `target` is a month the writer will write. A test pins both sides to one shared list of activity sources so they cannot drift.

**Test:** run a backfill, then run again with no new data, and assert the second run’s front-gap check is quiet (no widening, no org-wide rebuild). Include a location whose earliest activity month is hours-only and one whose earliest month is adjustment-only.

This is an interpretation of AC2 for resumability. Flag it in the plan-only PR description for Bob.

### Writer gather set (deactivated locations and version bumps)

Deactivated locations keep their rows forever (BH111-4), so after a `DEFINITION_VERSION` or `MONTHLY_KPI_SNAPSHOT_COMPUTATION_VERSION` bump their stored rows would otherwise stay on the old version and block pooling. The writer’s location set for a run is therefore:

- every active location and location `0`, **plus**
- every location (including deactivated ones) that has a stored row inside the run’s `[from, to]` window.

**For a deactivated location the writer only refreshes months where a stored row already exists.** It rewrites those existing rows at the current versions (a month with no activity becomes a zero-primitive row, which is still the same month’s row). It **never creates a row for a deactivated location**: not for a month that has no stored row, and never after the location’s last stored month. Without that limit, a zero row written for the latest month would give the location a stored row in the next night’s trailing window, and the same rule would write a new zero row every month forever. Refreshing existing rows is all mixed-version pooling needs.

The writer does not rely on the T3/T12 planner gather set, which drops locations that leave it, and it never deletes any row. The mixed-version rule above then cannot wedge a nightly run on a deactivated location.

The “every month from `target` through `to` gets a row” rule above applies to **active** locations and location `0` only.

**Tests:**
- Seed a deactivated location with rows at the old version inside the window, bump the version, run the recompute, and assert that location’s rows are refreshed, `-1` for those months is recomputed from rows all at the new version, the run does not fail with `handler_failed`, and a practice-group total for those months is not `null`.
- Run the nightly recompute several times across month boundaries (advance `asOf` by a month between runs) and assert a deactivated location’s row count does **not** grow, and that its last stored month does not move.

**Accepted cost (R0).** The front-gap check runs one grouped earliest-activity query per org per night, for every location in the org, not only new ones. The query is a `MIN` per location across `cdr_invoice`, `cdr_payment`, `cdr_line_item`, `cdr_adjustment`, visits, and hours, in `services/metrics/`, and runs once per org, not once per location. **That it is cheap is not assumed.** A build step (before the writer is wired in) confirms on the base commit which indexes exist on the date and `org_id`/`location_id` columns it reads, adds a migration index only if a table is missing one, and records the measured cost (rows scanned and wall time) against a production-sized dataset in the architecture doc. If the measured cost is not acceptable, the one fallback is to run the check only on the first nightly run of each month (a new location then waits at most until the next month’s first run). The plan does **not** cache `earliestActivityMonth`: that would need a new column or table, which is not in the column list, the migration, or the sanitize map. Say which was used, and the measured numbers, in the architecture doc. It is not limited to “locations with no row at the floor month,” because that would still check every young location nightly and save almost nothing.

### Where the window is widened (audit-before-write)

`runGuardedCohortRecompute` writes the intent audit from `input.from` and `input.to` before any write. Widening inside the writer would leave the audit understating the range actually written, which breaks the audit-before-write guarantee. So:

- The window is widened **only where it is first resolved**, before the intent audit exists, through one helper (for example `resolveKpiHistoryWindow`, in `apps/api/src/services/rpt/`) that applies the backfill rule above. Two places resolve a window:
  - [precomputeVcpPlanner.ts](apps/api/src/services/vcp/precomputeVcpPlanner.ts) `precomputeOrgCohorts`, which then calls `runGuardedCohortRecompute` with `writeIntent: true` (the nightly path).
  - `RptPatientCohortsService.resolveRecomputeMonths` in [rptPatientCohortsService.ts](apps/api/src/services/rpt/rptPatientCohortsService.ts), called from [startCohortRecompute.ts](apps/api/src/services/rpt/startCohortRecompute.ts) at **enqueue**, where the intent audit is written (the admin and queued path). The helper is applied inside `resolveRecomputeMonths` after the default range is resolved, and never to an explicit caller-supplied `from`.
- **The queued handler does not widen.** `runPatientCohortRecompute` in [scheduledWorkHandlers.ts](apps/api/src/services/workQueue/scheduledWorkHandlers.ts) calls `runGuardedCohortRecompute` with `writeIntent: false` and takes `from` and `to` from the queued payload, because the intent audit was written when the work was enqueued. It treats the payload as final. Widening there would make the audited range differ from the written range, so the helper is not called from it.
- `runGuardedCohortRecompute` treats `from` and `to` as final in every path. The KPI writer takes exactly the audited window and never changes it.
- The earliest-activity check runs **before** the per-org lock is taken. That is harmless: it is a read, and every write it leads to is an idempotent upsert, so a concurrent run that resolves a slightly different window cannot corrupt rows. At worst two runs write the same months, and the lock serializes them.
- The helper widens `from` only; it does not change `resolveOrgCohortRebuildRange` for orgs that already have history. An explicit admin `from` always wins and is never widened further.
- The earliest-activity SQL covers visits, invoices, deliveries/returns/exchanges, payments, adjustments, and hours, lives in `apps/api/src/services/metrics/` with `org_id` on every joined table (F2, BH111-3), and does not expand `metricsBoundary.test.ts` `ALLOW`.
- **Test:** the audited intent range equals the range the writer upserts, for a widened run and for a run with an explicit `from`.

### Cohort and hours rebuild stays org-wide (accepted cost)

`recomputeOrgMonths(orgId, from, to)` visits every month for the **whole org** (`materializeOrgMonth(orgId, year, month)`), and the hours fill is org-wide too (`materializeRollupLocationHoursForMonths([orgId], months)`). Neither takes a location. So a widened window rebuilds cohorts and hours for **every location in the org**, not only the new one.

- It fires only on a run where at least one location needs backfill. Steady-state nightly runs keep today’s trailing window.
- At most it reaches back to the 84-month bound unless an admin passes `from`. An established org whose cohorts already reach back further than that is not rebuilt further than the window.
- Record the cost in the architecture doc and as an R0 accepted tradeoff. No change to the cohort or hours services, and no location filter is added to them.
- The build step confirms on the base commit whether the hours fill runs under the per-org lock, and cites it.

### First backfill is bounded work

At launch every existing location has zero rows, so the first nightly run widens to as much as 84 months per location under one per-org lock.

- Cohort and hours materialization for the widened window runs first, as today, under the same fence. The lock’s running TTL and its heartbeat timer (`scheduleCohortRenew`) cover that unchunked phase before the KPI loop starts.
- The KPI month loop then runs in **12-month chunks, newest first**. Each chunk upserts under the fence, then calls `throwIfStopped` before the next chunk. `throwIfStopped` is the per-chunk guard; the heartbeat timer already keeps the lock renewed, so no extra renew call is added between chunks.
- Newest-first keeps the default 13-month view and the trailing window correct as soon as the first chunk lands.
- The `-1` rows for every month a chunk touches are recomputed from stored location rows in that chunk, in the same fence (see Storage and read model).
- **Query volume is recorded, not hidden.** Each one-month `gatherPlannerPrimitives(orgIds, window)` call runs the cohort watermark check and 17 query helpers (`vcpPlannerPrimitives.ts`), each issuing one or more SQL statements, which is about 19 queries per call (the reviewer’s count; the build step measures the exact number). Most primitives are window scalars, so the plan gathers **one month at a time**, which means an 84-month first backfill is about **1,600 queries per org** under the lock. That is accepted: it runs once per org, newest-first and chunked, with `throwIfStopped` between chunks. Record the figure and the measured wall time in the architecture doc and as an R0 accepted cost. `byLocation` is built from the rows those queries return, so a location with no activity in a month does not appear in the gather; the writer’s gather-set rule (active locations and location `0` always get a row; a deactivated location is refreshed only where a stored row exists) is what supplies the zero rows.
- A test seeds an interrupted backfill (stop after one chunk) and asserts the next run completes it without touching existing rows, and that `-1` equals the sum of its location rows for every month after the second run.

**(review) Retention covers the prerequisite tables too (AC3).** Step 0 of the build audits every writer of `rpt_org_monthly_cohort_member`, `rpt_org_monthly_cohort_materialized`, and `rpt_location_monthly_hours` for delete-and-reinsert or age-based pruning of months older than the requested window, and fixes any it finds. The cohort rebuild already deletes and reinserts rows (its counts carry `rowsDeleted`), so the audit has a real target. **Deletes are allowed only inside the requested `[from, to]` window**, as part of a rebuild of those months; nothing deletes a month outside the window or by age. The AC3 test seeds rows at 96 months in **all three tables plus the KPI table**, runs `precomputeAllOrgs` and `runGuardedCohortRecompute`, and asserts the rows are unchanged.

If the new `services/metrics/` SQL imports a rule carrier (`countableInvoiceSql`, `activeLineSql`, and similar), add it to `dependents` in [packages/definitions/src/rulesCatalog.ts](packages/definitions/src/rulesCatalog.ts) and run `hashes:write` in the same change (F2). `catalog.test.ts` `RULE_CARRIERS` must stay green.

Fold the new row count into the existing `snapshotRows` completion field so `PAIRED_KEYS` in [apps/api/src/services/rpt/cohortRecomputeAudit.ts](apps/api/src/services/rpt/cohortRecomputeAudit.ts) stays unchanged.

VCP month values come from a **one-month** `gatherPlannerPrimitives` / assemble ([apps/api/src/services/vcp/vcpPlannerPrimitives.ts](apps/api/src/services/vcp/vcpPlannerPrimitives.ts)). Financial month cents come from existing `services/metrics` queries (`invoicedByLocationDay`, delivered, collected, adjustments). Do not append this writer to `vcpPlannerMetricSnapshot.ts` or `financialMonthToDateService.ts` (F1, R3.7).

Scalar rules (F3), implemented once in the assembler:

- `vcp.new-patient-channel-series` = `privateCount + tpaCount`. The UI tooltip points at the private and TPA KPI rows. No extra response keys.
- `vcp.existing-seen-rate` uses the existing one-month Archimedes residual (`hydrateArchimedesFromPlannerActuals`), falling back to `existingPatientsSeen / activeDatabase`. Store the additive inputs so a rollup pools them.

`snapshotWriterCallSite.test.ts` gains a sibling assertion: the new writer symbol is referenced only from `runGuardedCohortRecompute.ts`.

## Read API

`GET /api/vcp/kpi-history` on [apps/api/src/routes/vcp.ts](apps/api/src/routes/vcp.ts).

Guards, in order: `requireAnyFeature(dataSource, DEFINITIONS_FEATURE_KEYS)`, then `assertNonclinicalAccess`. No `requirePhiAccess`. `canAccessPhi === false` still returns 200. Controller parses with Zod and calls a service (R3.1, R3.2, R3.4). Org scope comes from `principal.effectiveOrgId` and `VcpOrgRollupService.resolvePracticeOrgs`, never from `X-Org-Context` in the controller.

Query (Zod in `@quiver/types`):

- `months`: default 13, integer 1..240. Anything else is `400` problem+json. **`months` counts completed months only.** The MTD column is never part of the count.
- `endMonth`: optional `YYYY-MM`. Default is the last completed Central month (`lastCompletedMonthEnd`, `America/Chicago`). **An `endMonth` after the last completed month (the current month or any future month) is `400`.** A malformed value is also `400`.
- `includeCurrentMonth`: default false. When true, one MTD column is appended after the last completed month, **only when `endMonth` is omitted (the default end)**. `includeCurrentMonth=true` together with an explicit `endMonth` is `400`, because the MTD column would no longer be adjacent to the window.
- `scopeKind`: `location | operatingUnit | practice | practiceGroup | organization | unattributed | grantedLocations`. Defaults: `practice` for unrestricted callers, `grantedLocations` for unit-scoped callers (see Locked product rules).
- `scopeSlug`: required for `location`, `operatingUnit`, `practiceGroup`, and `organization`. Not accepted for the others.
- `includeBreakdown`: default false. When true, the response adds a **flat list of child scopes**, matching the card’s By KPI view, with no nesting and no parent pointers. Each entry carries its own scope kind, slug, label, and values. Locations are listed beside units, not nested under them, and a location that belongs to a unit appears once, in the locations list. The list is, for a practice: each operating unit (only when the practice has units), each location, and for unrestricted callers the Unattributed row. For a practice group or organization: each reachable member practice. For `grantedLocations`: each granted location. The pooled scope itself is **not** in that list. It is a separate top-level `scope` object (kind, slug, label, `includedPracticeCount` for group and organization scopes, `earliestMonth`, and its values), and `breakdown` holds only the children. The “first row” the UI shows is built from `scope`.
- `kpiId`: optional. Limits the payload to one definition id. Unknown id is `400`.

`practiceGroup` and `organization` also require `financial.dashboard.portfolio` and cross-org reach to at least one practice in the scope (Ruling A). Missing the feature, or reach to none, is `404`, same shape as [apps/api/src/**tests**/routes/financialDashboard.denial.test.ts](apps/api/src/__tests__/routes/financialDashboard.denial.test.ts). Practices the caller cannot reach are excluded completely. Unit-scoped callers get `404` for `practice` and above, for `unattributed`, and for any ungranted location or unit. Every one of these unit-scope denials is sent through `sendOutOfUnitScopeNotFound` in [resolveNonclinicalScope.ts](apps/api/src/services/authz/resolveNonclinicalScope.ts) (a `404` with `PROBLEM_TYPES.notFound`), so the status and body match the planner actuals route and do not reveal whether the slug exists. The route tests assert that exact response, not just the status.

**(review round 2) Group totals differ between callers, so say how many practices are in them.** Two callers can see different totals for the same practice group, because unreachable practices are left out completely. For `practiceGroup` and `organization` scopes the response carries `includedPracticeCount`: the number of practices **included in the total for this caller**. It carries no count, name, or hint of practices that were excluded. The UI shows it next to the scope label (“Total of 7 practices you can access”). The allowed-key assertion (AC8) lists it.

Response is aggregate only. **The response schema is defined once, here, as a strict Zod schema in `@quiver/types`** (`z.strictObject`, so any extra key at any depth fails parsing). The `@quiver/types` task, the controller’s output check, the api-client type, and the AC8 allowed-key test all use this one schema:

```ts
const kpiHistoryScopeKind = z.enum([
  'location', 'operatingUnit', 'practice', 'practiceGroup',
  'organization', 'unattributed', 'grantedLocations',
])

// One value per month, aligned index-for-index with `months`. null = not applicable
// (live-queue KPI on a closed month), no data, or mixed-version pool.
const kpiValues = z.record(z.string() /* KPI definition id */, z.array(z.number().nullable()))

const kpiHistoryScope = z.strictObject({
  kind: kpiHistoryScopeKind,
  slug: z.string().nullable(),            // null for unattributed and grantedLocations
  label: z.string(),
  earliestMonth: z.string().nullable(),   // 'YYYY-MM', first month with stored data in this scope
  values: kpiValues,                      // with kpiId set, exactly one key
})

export const kpiHistoryResponse = z.strictObject({
  months: z.array(z.string()),            // 'YYYY-MM', oldest first
  scope: kpiHistoryScope.extend({
    includedPracticeCount: z.number().int().optional(), // practiceGroup and organization only
  }),
  breakdown: z.array(kpiHistoryScope).optional(),       // only when includeBreakdown; flat, no nesting
  currentMonthComputedAt: z.string().nullable().optional(), // only when includeCurrentMonth
})
```

How the pieces nest:

- `months` lists the requested completed months, oldest first. When `includeCurrentMonth` is true (only with the default end), the in-progress month is appended as the **last entry**, and `currentMonthComputedAt` is the last upsert time for that last column. `months.length` is the requested `months` count, plus one only when MTD is included.
- `scope.values[kpiId][i]` is the value for `months[i]`. Every `values` array has the same length as `months`. The UI looks up a KPI’s label, unit, group, and direction from the definitions packages by id; none of that is in the response.
- `currentMonthComputedAt` exists **only at the top level**. It is not repeated inside `scope` or `breakdown`.
- `earliestMonth` is per scope (the first month with stored data in it), so “All available” and the 84-month preset can trim empty leading columns.
- `includedPracticeCount` exists only on `scope`, only for group and organization scopes, and never carries a count or name of excluded practices.

No patient, visit, or invoice ids (AC8). This read is not a PHI audit event; planner actuals is the same. Denial audit stays inside `assertNonclinicalAccess`.

Public handles are slugs. Numeric ids stay server-side.

## Shared catalog module (QVR-115 R3)

New [packages/definitions/src/kpiHistoryGroups.ts](packages/definitions/src/kpiHistoryGroups.ts), re-exported from the package index. Do not grow [packages/definitions/src/kpisCatalog.ts](packages/definitions/src/kpisCatalog.ts).

One record per `kind === 'kpi'` id: domain group, leading/lagging class, and YoY direction. Lower-is-better: `vcp.decline-rate`, `vcp.tested-not-sold-count`, `vcp.test-appt-no-show`, `vcp.test-appt-canceled`, and the `vcp.minutes-*` levers. **(review)** Each record also carries a short plain-language `poolingRule` (for example, “Pooled ratio: sum(keptOpps) / sum(scheduledOpps)”) taken from the card’s 57-row table, so the “grouping reference” view needs no second list. This is an extra field beyond the three QVR-115 R3 asks for. It is additive and the agent tools may ignore it. A test fails if a KPI id is missing or mapped twice. UI and the later agent tools both import this module. Labels, units, plain language, and provisional badges still come from the existing definition entry via `useDefinitions()`.

## UI

`packages/api-client` method `getKpiHistory`, imported by the page. No direct `fetch`.

Split under `apps/web/src/routes/kpi-history/` so each component stays at or under 300 lines (F1):

- Toolbar: pivot (By Location default, By KPI, grouping reference), indicator class, domain group, scope, horizon presets (6, 13, 24, 36, 84, all available) plus custom X, MTD toggle, KPI search.
- Table: sticky first column, horizontal month columns, trailing YoY when `months >= 13` (green from the definitions direction). **(review)** YoY compares the latest **completed** month with the same month 12 months earlier, even when the MTD column is shown. Formats cover every catalog unit: `cents` and `dollars` as currency, `percent`, `hours`, `minutes`, `days`, `ratio` (`X.XXx`), `count`, and `none` (plain number, for example `vcp.existing-seen-rate`). Null renders as an em dash. Provisional badge and definition tooltip from the catalog. The MTD column header shows “as of” from `currentMonthComputedAt`. The `vcp.active-database` tooltip states the sum-of-locations rule (Ruling B).
- Grouping reference view: reads domain, class, YoY direction, and `poolingRule` from `kpiHistoryGroups`, and label, unit, and id from `useDefinitions()`.
- Group and organization scopes show `includedPracticeCount` beside the scope label (“Total of N practices you can access”), and never name or count excluded practices.
- Scope selector: lists Unattributed (unrestricted callers), deactivated locations that have history, and for unit-scoped callers only “Your locations” plus granted units and locations.
- Hook: `useKpiHistory` on the shared QueryClient so the existing org-switch / logout `resetAllQueries` drops it.

By Location asks for one scope and all KPIs. By KPI asks for `includeBreakdown` and one `kpiId`. Scope options are the levels that exist and that this caller can access; default remains the current practice total.

Loading skeleton, `QueryError` with retry, and an empty state. Update [apps/web/src/shells/buildFeatureNavGroups.test.ts](apps/web/src/shells/buildFeatureNavGroups.test.ts) and [apps/web/src/shells/buildShellNav.test.ts](apps/web/src/shells/buildShellNav.test.ts) in the same change (F4), plus `featureRouteGuards.test.ts`.

## Sanitize and migration

Register every column and every `primitives.*` path in [infra/ops/sanitize/classification-map.yaml](infra/ops/sanitize/classification-map.yaml). `location_id` matches the planner snapshot entry (`structural_remap`, `quiver_surrogate`, `identifies: location`). The map has no `remap_format` today; do not invent `sentinel_location` until that key exists. **(review)** Until it does, a sanitized copy may remap the `-1` and `0` sentinels. This is a checkbox item in the plan-only PR description, not a Linear post: `- [ ] QVR-19 / QVR-20: make location_id -1 and 0 fixed points (sentinel remap) when map_version 5 lands; QVR-111 registers location_id as structural_remap until then.` Nothing is posted to Linear from this plan. `org_id` is a real FK, classified like the planner snapshot’s `org_id`. Primitive paths are `keep` / `operational_metadata` / `identifies: none`.

Migration must `up` → `down` → `up` on CI MySQL 8.4 (AC9).

## Docs

Add [docs/kpi-history-architecture.md](docs/kpi-history-architecture.md) and [docs/kpi-history-operations.md](docs/kpi-history-operations.md): grain, 84-month cap vs permanent retention, first-backfill behavior, guards, scope handles (including Unattributed and “Your locations”), hierarchy, how a practice group or organization total treats practices the reader cannot access (they are left out completely, and the page shows how many practices are included), that the active database number is the sum of each location’s count so a patient seen at two locations counts at each, the org-wide cohort and hours rebuild that a backfill can trigger and when it fires, that after a definition or computation version change a practice group or organization month can show an em dash while its rows are on mixed versions, that months inside the trailing 13-month window converge on their own after every organization in the group finishes its nightly recompute, that **older months do not converge on their own** (a practice onboarded after the change is backfilled at the new version for up to 84 months, so a group that includes it and an older practice stays mixed for those months), and a **runbook step in the operations doc: after a version bump, run an explicit-`from` recompute for every organization so older months converge**. The architecture doc records what that step costs: an explicit-`from` recompute goes through `runGuardedCohortRecompute`, which rebuilds cohorts and hours **org-wide** for the whole window, up to the stored history, per org, even when only the KPI version changed (cohorts carry their own version, but this card ties both writers to one fence). A KPI-only recompute that skips the cohort and hours rebuild is a possible follow-up and is out of scope here, that every month from a location’s first activity month forward has a row even when it is all zeros, the nightly earliest-activity check, what the em dash means, MTD freshness, and that group/org totals are pooled from location primitives. The docs describe behavior only; they never use the plan’s “Ruling” labels, which operators cannot see. Register both in [apps/api/src/operatorDocs/manifest.ts](apps/api/src/operatorDocs/manifest.ts). Add a short pointer from [docs/financial-month-to-date-architecture.md](docs/financial-month-to-date-architecture.md) and [docs/vcp-planner-data-and-attribution.md](docs/vcp-planner-data-and-attribution.md). No links to `AGENTS.md`, `planning/`, or `.cursor/`. Run `pnpm updocs`.

## Tests (the requirement, not the helper)

- AC1: assembler and UI mapping cover every `DEFINITIONS` entry with `kind === 'kpi'`. A new catalog KPI fails until it is mapped.
- AC2 / AC3: MySQL tests in `tests/integration/rpt/` for the 100-month vs 36-month backfill, an interrupted newest-first backfill that the next run completes without touching existing rows, and a 96-month row in the KPI table **and** `rpt_org_monthly_cohort_member`, `rpt_org_monthly_cohort_materialized`, and `rpt_location_monthly_hours` that survives `precomputeAllOrgs` and `runGuardedCohortRecompute`.
- AC4: call-site test, fail-closed intent audit, per-org lock contention, version stamps from constants, `GET` writes zero rows.
- AC5 / AC-H1: two locations plus unattributed; practice `-1` equals the pool; a ratio is `sum(num)/sum(den)`; group and org do the same; live-queue KPIs are null on closed months.
- AC6: default 13, custom X, MTD, `400` on bad `months`, malformed `endMonth`, `endMonth` in the current or a future month, and `includeCurrentMonth=true` with an explicit `endMonth`; `months` counts completed months only (MTD is an extra column).
- Backfill rule: a location with zero rows and a location with a front gap are both backfilled; a location with no activity gets no rows and no widening; a location younger than 84 months is not padded; the audited intent range equals the written range for a widened run and for an explicit-`from` run; the org-wide cohort/hours widen fires only when a location needs backfill.
- `-1` consistency: after a late-added location is backfilled, `-1` equals the sum of its location rows for every touched month (AC5); a month with mixed `computation_version` or `definition_version` is never pooled into one `-1` row, on write or on read.
- AC7 / AC-H2 / AC-H3: missing feature `403`; `nonclinicalScope.kind === 'none'` `403` with `AUTHZ_FORBIDDEN`; unit-scoped default (no `scopeKind`) returns the `grantedLocations` subtotal, never `-1` or `0`, and explicit `practice`, `unattributed`, or an ungranted location or unit is `404` with the exact `sendOutOfUnitScopeNotFound` response; unrestricted callers can request `unattributed` and `404` on `grantedLocations`; deactivated locations with history stay queryable; cross-org `404`; `canAccessPhi === false` is `200`; no operating-unit level when the practice has none; portfolio scope `404` without `financial.dashboard.portfolio` or with reach to no practice, and partial reach excludes the unreachable practices from rows and totals (Ruling A); the default practice scope pools `-1` rows across `rollup.orgIds` for a multi-org practice.
- Live-queue overlay: three KPIs are `null` on closed months, live in the MTD column, and respect the scope’s location set for unit-scoped callers.
- AC8: parse every route response with the strict `kpiHistoryResponse` schema from `@quiver/types` (the same schema the controller and api-client use) and also walk the **whole response at every depth**, failing on any key the schema does not define. Assert every `values` array is the same length as `months`. A fixture that adds a stray key (for example `patientId`, a `currentMonthComputedAt` inside `scope`, or a `breakdown` entry with a nested child list) must fail, and `includedPracticeCount` must be absent for non-group scopes and must carry no count or name of excluded practices. Two callers with different reach to the same group get different totals and different `includedPracticeCount`.
- Overlay bound: a group scope with several practice orgs makes one `getForecast` call per reachable org, not one per location, and only when `includeCurrentMonth` is true. Reach, unit-scope, double-count, and field-mapping tests are listed under Storage and read model.
- Version bump: a group total for a month pooled from mixed versions reads `null` (not a mixed sum). Inside the 13-month window it becomes the real value once the last org finishes its nightly run. **A month older than the window stays `null` after the nightly runs** (an older practice on the old version, a newer practice backfilled at the new version) **and becomes the real value only after an explicit-`from` recompute of the older org**, so the test covers both. A deactivated location’s stale rows are refreshed by the writer (see Writer gather set).
- Handler: a queued recompute whose payload `from`/`to` differ from what the widening helper would produce is written exactly as queued (the handler never widens).
- AC9: migration round-trip and sanitize map completeness.
- AC10: Testing Library coverage of default horizon, pivot, formatting for every catalog unit, provisional badge, loading / error / empty, and a query-cache reset on org switch and logout.
- AC11: new and modified runtime files at or above 90% line and branch on the combined unit and MySQL runs (R10.1, R10.5).

## Out of scope

- QVR-115 MCP tools, `list_kpi_scopes`, and definition-endpoint metadata. This card only lands the shared group module those tools will import.
- Rewriting T3/T12 planner snapshots or changing financial dashboard dollar tie-out.
- A live recompute of all 57 KPIs on `GET`.
- Deleting or aging off history.
- A KPI-only recompute that skips the org-wide cohort and hours rebuild (possible follow-up; the post-version-bump runbook pays that cost today).
- Caching `earliestActivityMonth` in a new column or table.

## Plan-only pull request description checklist

The plan review went past two rounds, which the delivery rule treats as a risk for Mark. The last review verdict was `OK`. The `(plan only)` pull request description carries:

- [ ] Mark confirms or overrides **Ruling A** (partial reach), **Ruling B** (`vcp.active-database` is a sum of locations), and the **item-6 default** (mixed-version group months read `null`; older months need an explicit-`from` recompute). LeBron then adds the confirmed rulings to the card’s rulings list.
- [ ] Bob: the front-gap interpretation of AC2 (zero rows **or** a front gap, active locations only) is an interpretation for resumability, not the card’s literal wording.
- [ ] QVR-19 / QVR-20: make `location_id` `-1` and `0` fixed points (sentinel remap) when `map_version: 5` lands; QVR-111 registers `location_id` as `structural_remap` until then.
- [ ] Build-step measurements to record in the architecture doc: front-gap query cost, first-backfill query volume, and the org-wide cohort and hours rebuild cost.

Nothing is posted to Linear until Mark OKs a session-end draft.

Attended session: the diff stays in the working tree until Mark asks for a branch or a `(plan only)` pull request. Do not move the Linear status.
