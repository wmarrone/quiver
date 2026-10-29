# VCP Planner performance

Audience: engineers working on planner actuals and breakout latency (`GET /archimedes/planner/*`, `POST /api/vcp/plans/from-breakout`, refresh-from-actuals).

Plan Details loads projections from saved plan units; **from-breakout** and **refresh-from-actuals** call the breakout service server-side. Nearly all perceived slowness for large scopes is still server-side query work for the trailing T3/T12 window across practice rollups.

**Base unit of measurement:** **location + month**. Practice and holding totals are rollups over locations (additive metrics sum; patient-distinct metrics use one attributed location per patient so `COUNT(DISTINCT patient)` is unchanged). Plain-language attribution rules for business readers: [VCP Planner — data sources and location attribution](./vcp-planner-data-and-attribution.md).

**Completed-month reconstruction on a plan** uses those same additive location-month queries over the plan start → last completed month window. It does **not** read `rpt_org_planner_metric_snapshot`. The queries run once per `project()` while the plan is pre-activate; an activated plan reads completed months from freeze rows.

---

## Request flow

```text
Plans list (From clinic actuals) / Plan Details (Refresh)
  → POST /api/vcp/plans/from-breakout | refresh-from-actuals
  → vcpPlannerBreakoutService.getBreakout (same read as GET /archimedes/planner/breakout)
  → prefer rpt_org_planner_metric_snapshot per-location slices (location_id >= 0)
         folded with mergePrimitives (source=snapshot)
       → on miss/stale: gatherPlannerPrimitives per org (source=live, logged)
```

**Breakout read:** those two POSTs call `getBreakout` in-process. The web app does not call `GET /api/archimedes/planner/breakout`, and `/vcp/planner` redirects to the Plans list. The GET remains, with the same `vcp.planner` guard and nonclinical check as hydrate.

```text
VcpPlannerBreakoutService.getBreakout(focusOrgId, horizon, grantedLocationIds?)
  → resolvePracticeOrgs (membership) + resolveOpsContainmentGraph (arrangement)
  → prune to granted location ids
  → all-or-nothing per-location snapshot read (location_id >= 0)
       miss → gatherPlannerPrimitives per org
  → mergePrimitives bottom-up; hydrateArchimedesFromPlannerActuals per node
```

From-breakout writes ops-scope location and unattributed leaves and the groups that parent them. It does not call `POST /api/archimedes/planner/simulate`. Ancestor totals on the breakout are **folded primitives**, not the sum of independently simulated children. After save, Plan Details groups **sum child unit projections**. A snapshot miss logs `[vcp-planner] breakout snapshot miss` and serves the whole tree from live CDR. Create and refresh responses do not include `source`, so those actions have no live-fallback toast.

**Scope (flat actuals API):** [`VcpPlannerActualsQuery`](../packages/types/src/api/vcpPlanner.ts) accepts at most one of `locationId`, `operatingUnitSlug`, or `tagSlug` on the flat actuals and hydrate reads. Absent → practice rollup. Present → every metric is scoped to the resolved location id set within the focus org; response shape unchanged. Rates are **pooled** from attributable numerators/denominators (never average-of-site-rates). The standalone scope picker left with the retired planner page; these query params remain on the flat reads.

`locationId` / resolved sets are validated against the practice rollup and return **404** when out of scope or when an OU/tag resolves to zero locations; `0` (unattributed) is accepted only for explicit location scope because it is a bucket rather than a `location` row. Operating-unit and tag scopes **exclude** unattributed activity; the response `scope` block discloses that (`excludesUnattributed`).

**Dual paths:** snapshot assemble is the happy path (including N-slice merge for unit/tag sets on the flat read); live `Promise.all` of metric queries is the miss fallback for that read. The breakout read is all-or-nothing across `location_id >= 0` slices and falls back with `gatherPlannerPrimitives` instead. An empty `locationIds` array short-circuits before live SQL. [`vcpPlannerSnapshotReconciliation.test.ts`](../apps/api/src/services/vcp/__tests__/vcpPlannerSnapshotReconciliation.test.ts) pins deep equality on identical data, including two-location operating-unit rollups.

---

## Location-based attribution model

Invariant: `sum(locations including unattributed) == practice total` for additive metrics; patient-distinct metrics attribute each patient to **one** location per (org, month, cohort/snapshot) so practice `COUNT(DISTINCT patient)` matches today’s numbers. The same invariant applies to **location-scoped API responses**: summing `getActuals` over each location id (including unattributed `0`) equals the practice total. Operating-unit scopes omit unattributed activity and locations outside that scope. Unit totals reconcile as unit totals, plus locations with no unit, plus Unattributed (activity with no location only). Tag scopes can overlap, so they do not sum to the practice total.

One caveat: `hoursAvailableActual` is rounded to whole hours **per month per scope**, so with fractional stored hours `sum(round(per-location))` can differ from `round(sum)` by a couple of hours. Every other additive metric is an exact integer or a cents amount and holds exactly.

| Class                      | Metrics                                                           | Attribution                                                                                                                                                                                                                |
| -------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Single-month event cohorts | New patient, repurchase, opportunity scheduled/completed, TNS     | `location_id` of the **earliest** qualifying hearing-test visit/appointment that month (`ROW_NUMBER` on `test_at`/`scheduled_at`, tie-break `visit.id`)                                                                    |
| First-test window rates    | Close rate, new-patient channel / TPA close rate, repurchase rate | Location of the **first qualifying hearing-test event** that defines the denominator (lifetime first test in window for close/channel; cohort member location for repurchase). Practice rates = pooled `sum(num)/sum(den)` |
| Window cohorts             | Active database, decline, visit-time averages                     | **Last-seen** location in the lookback / planner window (`ROW_NUMBER` on `visit_anchor_at` DESC, tie-break `visit.id`). Visit-time practice values are pooled `sum(minutes)/sum(patients)` per bucket                      |
| Additive                   | Revenue, units, ATP numerators, TPA economics, used hours         | Source row location: `invoice.location_id` or `visit.location_id`                                                                                                                                                          |
| Appointment outcomes       | Scheduled / kept / no-show / canceled test appointments           | **Visit location** on each mapped testing appointment (`visit.location_id`). **Appointment grain** — one row per appointment, not deduped to patients; totals will not tie to patient-level show-rate companions           |
| Opportunistic testing      | Opportunistic opportunity count, closed count, share              | Location of the **completed patient opportunity** whose anchoring hearing-test event was not a mapped testing / test-and-fit type (AUDG on another visit type). Same cohort attribution as completed opportunities         |
| Null location              | Any of the above                                                  | Map to **unattributed sentinel** `location_id = 0` ([`vcpAttributedLocation.ts`](../apps/api/src/services/vcp/vcpAttributedLocation.ts)) — never drop rows                                                                 |

ATP / TPA averages / visit-time averages are **pooled** at practice (sum numerators ÷ sum denominators), not averages-of-averages.

Cohort membership storage: `rpt_org_monthly_cohort_member` is unique on `(org_id, location_id, year, month, cohort_type, patient_id)` (migration `1745645100054`). After migrating, run a one-time per-org recompute via [`RptPatientCohortsService.recomputeOrgMonths`](../apps/api/src/services/rpt/rptPatientCohortsService.ts) so historical rows leave the unattributed backfill.

Reconciliation coverage: [`vcpLocationAttributionReconciliation.test.ts`](../apps/api/src/services/vcp/__tests__/vcpLocationAttributionReconciliation.test.ts).

---

## Baseline improvements (application code + indexes)

These were shipped without new infrastructure (no Redis, no job runner, no generated columns):

| Area                 | Change                                                                                                                                                                                                                                  | Key files                                                                                                                                                                                                                      |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Revenue              | Moved into `Promise.all`; single `GROUP BY YEAR/MONTH` (now also location) instead of per-month round trips                                                                                                                             | [`vcpPlannerRevenueActuals.ts`](../apps/api/src/services/vcp/vcpPlannerRevenueActuals.ts), [`vcpPlannerActualsService.ts`](../apps/api/src/services/vcp/vcpPlannerActualsService.ts)                                           |
| Hours available      | Batch-load `rpt_location_monthly_hours` for orgs × window; materialize only missing cells in parallel. Practice and location scope share one entry point (`sumRollupLocationHoursForMonths`) so fill and rounding semantics can’t drift | [`rptProviderHoursService.ts`](../apps/api/src/services/rpt/rptProviderHoursService.ts), [`vcpPlannerHoursAvailableActuals.ts`](../apps/api/src/services/vcp/vcpPlannerHoursAvailableActuals.ts)                               |
| Cohort / opportunity | Watermark check on `rpt_org_monthly_cohort_materialized`. A missing month stays empty, and each reader logs a count. Precompute and the admin recompute are the only writers                                                            | [`vcpPlannerPatientCohortFacts.ts`](../apps/api/src/services/vcp/vcpPlannerPatientCohortFacts.ts)                                                                                                                              |
| Active DB / decline  | Sargable rewrite of visit-anchor range filters; last-seen location CTE                                                                                                                                                                  | [`vcpPlannerActiveDatabaseActuals.ts`](../apps/api/src/services/vcp/vcpPlannerActiveDatabaseActuals.ts), [`vcpPlannerActiveDatabaseDeclineActuals.ts`](../apps/api/src/services/vcp/vcpPlannerActiveDatabaseDeclineActuals.ts) |
| Indexes              | `IX_cdr_invoice_org_issued` `(org_id, issued_at)`; `IX_cdr_visit_org_started_active` `(org_id, started_at, deactivated_at)`                                                                                                             | migration `1745645100053`, entities [`CdrInvoice`](../apps/api/src/entities/CdrInvoice.ts), [`CdrVisit`](../apps/api/src/entities/CdrVisit.ts)                                                                                 |

---

## Implemented performance build (phased)

Items 2–5 below are **implemented**. Server-side response cache (#1) remains optional / out of scope.

### Nightly precompute (hours + cohorts + snapshot)

| Piece            | Path                                                                                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Service          | [`precomputeVcpPlanner.ts`](../apps/api/src/services/vcp/precomputeVcpPlanner.ts)                                                                                  |
| CLI              | [`apps/api/src/jobs/precompute/run.ts`](../apps/api/src/jobs/precompute/run.ts)                                                                                    |
| Local            | `pnpm --filter @quiver/api precompute:run [-- --org <slug\|id> --trailing-months 13 --dry-run --recompute-visit-dates]`                                            |
| ECS one-off      | [`scripts/cd/run-precompute-task.sh`](../scripts/cd/run-precompute-task.sh) + [`precompute-taskdef.template.json`](../scripts/cd/precompute-taskdef.template.json) |
| Nightly schedule | EventBridge Scheduler → ECS Fargate (`infra/modules/ecs_scheduled_precompute`, wired in `infra/envs/{test,prod}/vcp_precompute.tf`)                                |

Default trailing window: **13 months** (T12 completed + current), fixed in the precompute job. A manual run can pass `--trailing-months`.

### Off-read materialization

Env `VCP_PLANNER_LAZY_MATERIALIZE` (default **true** outside prod, **false** in prod once nightly is live) gates **hours** request-path fills only:

- When **false**, hours (`sumRollupLocationHoursForMonths`) are **read-only** on the request path; missing cells contribute 0 and are logged. Precompute owns hours fills.
- When **true** (dev/test default), the request path still materializes missing hours cells.

Cohort reads never write, in any environment and for any value of the flag, including `VCP_PLANNER_LAZY_MATERIALIZE=true`. A missing cohort month stays empty. Each cohort reader on that request logs how many months are missing. Precompute and the admin recompute are the only cohort writers, and both take `rpt_org_cohort_recompute_lock` and write an audit row.

The flag gates the **hours request path only**. `precomputeAllOrgs` fills unconditionally — hours via [`materializeRollupLocationHoursForMonths`](../apps/api/src/services/rpt/rptProviderHoursService.ts) and cohorts via `runGuardedCohortRecompute` — so the job never needs the flag set, and the prod/test precompute task definitions deliberately omit it. Reading the flag inside the job would make the prod hours backfill a no-op that still exits 0.

`POST /api/rpt/patient-cohorts/recompute` returns **202** `{ slug }` and does not write cohort rows in the request. There is no month cap. The slug is the work-item slug. The lock’s pending TTL is 45 minutes, which covers the 30-minute queue cadence plus time for this kind’s own first pass. The running TTL is five minutes and the worker renews it. The kind `rpt.patient_cohorts_recompute` is light: it does not take `cdr_org_ingest_lease`, so it drops the ADR-0011 serialization that keeps nightly precompute from writing beside a queued heavy run. A nightly snapshot may read cohort months while a recompute is mid-window. Each month write commits on its own, so one month is consistent, and the snapshot may mix months from before and after the rewrite. That mix is accepted. The next nightly run rewrites the snapshot. A held cohort lock skips that org’s cohort fill and skips `writeOrgPlannerMetricSnapshot` for that org. Hours still run, and the next org still runs. After a nightly takeover, a new POST can receive **409** for up to one queue cycle. That 409 clears on its own.

### Persisted `visit_anchor_at` and `visit_anchor_date`

Migration `1745645100055`: `cdr_visit.visit_anchor_at` = `COALESCE(scheduled_at, started_at)` **VIRTUAL** generated column + indexes `IX_cdr_visit_org_anchor_active` / `IX_cdr_visit_org_anchor_loc`. Ordering (earliest test, last-seen location) still uses `visit_anchor_at`, so those indexes stay.

Migration `1745645100098`: `cdr_visit.visit_anchor_date` is a writable DATE. CSV rows store the UTC calendar day of the composed stamp. HTTP rows store the location-local day (`America/Chicago` when the zone is missing). Filters and invoice follow-up windows use this column (`issued_at >= test_date`, no function on `issued_at`). Indexes: `IX_cdr_visit_org_anchor_date_active (org_id, visit_anchor_date, deactivated_at)` and `IX_cdr_visit_org_anchor_date_loc (org_id, visit_anchor_date, deactivated_at, location_id)`.

`precomputeAllOrgs` fills null dates with the UTC day of the stamp before cohort recompute. `--recompute-visit-dates` re-derives HTTP-shaped rows (file-feed rows keep the UTC day) after a time-zone or location correction. Hash-skip on an unchanged file does not fill existing rows.

A location time-zone change does not rewrite the practice. `backfillVisitAnchorDates` accepts `locationIds`. When that list is set, both the null-fill `UPDATE` and the forced page query add `location_id IN (?)`. An empty list updates nothing. Omitting it keeps the org-wide pass used by the explicit button and by the nightly null fill. Visits with a null `location_id` are outside a location-scoped run.

### Background work queue

Long admin side effects enqueue a `scheduled_work_item` row and return. A separate EventBridge task (`rate(30 minutes)`, America/Chicago, `infra/envs/{test,prod}/work_queue.tf`) claims due rows. It does not run harvest, the nightly precompute walk, the Suno split, or Sage publish, and those tasks do not drain this table. The nightly job still walks every eligible practice. It takes the same per-org `background` lease before it writes, so the 02:00 wake cannot write `rpt_*` beside a queued run. That lease is not one of ADR-0008’s Suno cap classes. The cluster cap is `workQueue.maxConcurrentHeavy`.

`vcp.recompute_visit_dates` carries `{ scope: 'org' }` or `{ scope: 'locations', locationSlugs }`. One pending row per org and kind coalesces on insert: org scope wins, otherwise the slug lists union. The handler resolves slugs inside the org. A missing or unknown `scope` is an empty location list, not org scope, so a corrupt row finishes `skipped_no_locations` and does not rewrite the practice. If a location-scoped payload resolves nothing, the row finishes `skipped_no_locations` and does not fall through to an org-wide update or enqueue precompute. An unknown kind finishes `failed` / `unknown_kind` and does not run precompute. HTTP enqueues are audited on the request (actor home org, IP, and path). Job follow-ons and interrupt successors stay on the system audit path. A successful visit-date run enqueues `vcp.precompute` with `recomputeVisitDates: false`, so the follow-on null-fills dates and does not rewrite dates that are already set. An org that is not an active practice finishes `skipped_ineligible`.

Handlers are interrupt-unaware. On `SIGTERM` the runner records `interrupted` and upserts a successor pending row. After three interruptions the successor is `failed` / `attempt_limit`. For visit dates, that failed row keeps the union of the interrupted payload and any pending location list, so those locations stay on the record. A thrown handler is `failed` / `handler_failed` on that attempt. A busy lease leaves the row `pending`, logs `[work-queue] status=deferred`, and does not increment `attempt`. Stale reclaim keys on `heartbeat_at` (six hours) and releases that holder’s `background` lease. A wake also deletes `work-queue-%` leases older than 60 seconds that have no running row, so a crash between the lease insert and the claim does not block the org until the six-hour lease expires. Nightly precompute holders are left in place.

A lost lease stops further writes. The check runs before the next hours cell, the next cohort month, the next snapshot slice, and the next visit-date row. The statement already in flight still commits, and the successor redoes that partial work. The queue row finishes `failed` / `lost_lease`. Nightly precompute logs `status=skipped outcome=lost_lease` for that practice and continues with the next org. Renew failures log that code. They do not log the driver error.

The operator log returns every open `pending` and `running` row, plus the newest 100 terminal rows. A finished row stores numeric handler counts, including `visitRowsUpdated` for visit dates. The failure alarm matches a failed job. An interruption that wrote a successor stays in the log. A location time-zone change and its visit-date enqueue commit in one transaction.

The completed-month boundary is the America/Chicago wall month, shared by `lastCompletedMonthEnd` and `trailingPrecomputeRange`. `TrailingMonthWindow` carries `startDateInclusive` / `endDateExclusive` (`YYYY-MM-DD`) for visit predicates. Invoice range filters stay on UTC-midnight instants.

EXPLAIN on a one-row test table lists `IX_cdr_visit_org_anchor_date_active` in `possible_keys` for a `visit_anchor_date` range and picks the unique org key at that cardinality. `ORDER BY visit_anchor_at DESC` uses `IX_cdr_visit_org_anchor_active` (backward index scan). The instant indexes stay.

### Set-based active-DB / decline

[`queryActiveDatabaseLocationMonthSeries`](../apps/api/src/services/vcp/vcpPlannerActiveDatabaseActuals.ts) / [`queryDeclineLocationMonthSeries`](../apps/api/src/services/vcp/vcpPlannerActiveDatabaseDeclineActuals.ts) compute all snapshot months in one (or few) queries with calendar CTE + `visit_anchor_date`, emitting per `(location_id, month)` rows. Optional `locationId` filter on the live path. `ORDER BY` stays on `visit_anchor_at`.

### Metric snapshot

Table `rpt_org_planner_metric_snapshot` (migration `1745645100056`) stores an additive [`PlannerPrimitives`](../apps/api/src/services/vcp/vcpPlannerPrimitives.ts) slice as JSON per `(org_id, location_id, horizon)`:

- `location_id = -1` → the full **practice** slice for the org (merge of all location slices).
- `location_id >= 0` → a single-location slice (`0` = unattributed sentinel).

The grain is **horizon** (T3/T12), not month, because window-scoped metrics (visit-time, active-DB window classification, close/repurchase rates over a follow-up window) are **not** month-additive — a patient is classified once over the whole window and attributed to a single location, so summing per-month cells would double-count. Opportunity and channel month series remain additive _inside_ a horizon slice. Per-location rollups still hold because each patient attributes to exactly one location.

Paths (intentionally dual):

- **Live:** `Promise.all` of location-filterable metric queries in [`VcpPlannerActualsService`](../apps/api/src/services/vcp/vcpPlannerActualsService.ts).
- **Snapshot write:** [`writeOrgPlannerMetricSnapshot`](../apps/api/src/services/vcp/vcpPlannerMetricSnapshot.ts) → [`gatherPlannerPrimitives`](../apps/api/src/services/vcp/vcpPlannerPrimitives.ts) per horizon. Gather is read-only for **hours** (missing cells contribute 0), so it must run after the hours fill. For **cohorts** it only checks watermarks and does not fill missing months, which is why `precomputeAllOrgs` recomputes cohorts first. After upserts it **deletes** location rows not in the current gather keep-set so orphans cannot be served within the 36h freshness window.
- **Snapshot read (always on):** [`getActualsFromSnapshot`](../apps/api/src/services/vcp/vcpPlannerMetricSnapshot.ts) → [`assemblePlannerActuals`](../apps/api/src/services/vcp/vcpPlannerAssemble.ts). Practice = merge every rollup org's `-1` slice; location scope = that location's slice. On a miss (missing / stale &gt; 36h / month-key mismatch / **schema mismatch** / **computation version mismatch**) the service falls back to live CDR, sets `source: 'live'`, logs a structured warning, and the web app shows a one-shot Sonner toast. Hits return `source: 'snapshot'`.

**Snapshot miss reasons** ([`SnapshotMissReason`](../apps/api/src/services/vcp/vcpPlannerMetricSnapshot.ts)):

| Reason              | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `missing`           | No row for `(org, location slice, horizon)`                                                                                                                                                                                                                                                                                                                                                                                                            |
| `stale`             | Row older than 36h relative to read time                                                                                                                                                                                                                                                                                                                                                                                                               |
| `monthKeysMismatch` | Stored month keys no longer match the trailing window                                                                                                                                                                                                                                                                                                                                                                                                  |
| `schemaMismatch`    | Row exists but lacks required additive counters added after the first snapshot schema (test-appointment outcomes and opportunistic-testing counts). Coalescing to zero would silently under-report for up to 36h — treat as a miss and re-run precompute instead                                                                                                                                                                                       |
| `versionMismatch`   | `computation_version` is not 2, or `definition_version` is not the deployed definition version (a null column counts as a miss). The read falls back to live. Re-run precompute. Cohort member rows and the cohort watermark carry the same nullable `definition_version`. The nightly job and the admin recompute stamp it from the build constant. A request body cannot set it. The audit pair records the stored version and the deployed version. |

The required counter keys are listed in [`REQUIRED_PRIMITIVE_COUNTER_KEYS`](../apps/api/src/services/vcp/vcpPlannerMetricSnapshot.ts).

Equality is guarded by [`vcpPlannerSnapshotReconciliation.test.ts`](../apps/api/src/services/vcp/__tests__/vcpPlannerSnapshotReconciliation.test.ts): for T3/T12, snapshot output deep-equals live output at practice scope and at each of **two real locations plus the unattributed bucket**, two-location operating-unit rollups equal the sum of members, and operating-unit plus unattributed equals the practice total. The mock DataSource honours the `location_id IN (?)` predicate that scoped queries add — with a single-location fixture or a filter-blind mock, a metric that forgets to filter still reconciles because "all locations" and "the only location" are the same set.

**Location scope:** every planner actuals metric is location-filterable. Rates (close, channel/TPA close, repurchase, opp completed) are recomputed from scoped primitives / pooled counts — never average-of-averages.

### Env flags

| Flag                           | Purpose                     | Default                                                               | Applies to                              |
| ------------------------------ | --------------------------- | --------------------------------------------------------------------- | --------------------------------------- |
| `VCP_PLANNER_LAZY_MATERIALIZE` | Request-path write of hours | true outside prod when unset; false in prod when unset or unparseable | API task only (precompute always fills) |

Planner actuals **always** prefer the metric snapshot (no env toggle). Live CDR is only the miss fallback.

### Local DX

1. Seed sample data as usual.
2. Run `pnpm --filter @quiver/api precompute:run` so hours, cohorts, and snapshot slices exist.
3. Create a plan from clinic actuals, or call `GET /api/archimedes/planner/breakout`. A snapshot hit does not log `[vcp-planner] breakout snapshot miss`. Skipping step 2 falls back to live CDR and logs that warning. Create and refresh do not toast `source`.
4. After changing planner metric queries, snapshot schema, or attribution logic, **re-run** step 2 (optionally scoped: `pnpm --filter @quiver/api precompute:run -- --org <slug>`) before expecting snapshot hits.

### Calculator and planner reads

The Calculator ([`ArchimedesCalculatorView`](../apps/web/src/components/vcp/ArchimedesCalculatorView.tsx)) projects posted inputs only. Clinic actuals enter a plan through from-breakout and refresh-from-actuals, which hydrate each node inside `getBreakout`.

```text
ArchimedesCalculatorView
  → POST /api/archimedes/simulate                      (useArchimedesSimulate)
       → simulate only — must stay free of getActuals / CDR reads
```

| Request                      | Purpose                                                                                                         | Who calls it                                                                                                                                |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **Calculator simulate POST** | Archimedes projection for `base` + scenario lever deltas. Payload omits scenario `name` / `color`.              | Calculator. React Query `staleTime: Infinity`, debounced 300ms ([`useArchimedesSimulate`](../apps/web/src/hooks/useArchimedesSimulate.ts)). |
| **Hydrate GET**              | Build Archimedes inputs from planner actuals (including residual `existingSeenRate`).                           | Not called by current screens. The route remains.                                                                                           |
| **Planner simulate POST**    | Planner-only multi-entry simulate (`entries`, optional max utilization). Does not widen the calculator request. | Not called by current screens. The route remains.                                                                                           |
| **Actuals GET**              | Informational planning metrics (show rate, appointment outcomes, opportunistic testing).                        | Not called by current screens. The route remains.                                                                                           |
| **Breakout GET**             | The same tree from-breakout and refresh build in-process.                                                       | Not called by current screens. The route remains.                                                                                           |

Simulate must remain a pure function of the posted inputs. Renaming or recoloring a scenario must not refetch simulate.

**Future server-side response cache:** if from-breakout latency is still a hotspot after snapshot-read is live everywhere, the breakout read is the natural home — it already returns a stable, horizon-scoped tree and is independent of simulate. No separate cache layer is planned for simulate.

### Staged rollout

1. Deploy code + migrations (`visit_anchor_at`, snapshot table) if not already.
2. One-off backfill: `scripts/cd/run-precompute-task.sh` (or local CLI) for test, then prod. Fills hours and cohorts regardless of any flag.
3. Confirm nightly EventBridge schedule enabled ([`vcp_precompute.tf`](../infra/envs/prod/vcp_precompute.tf)).
4. Verify: From clinic actuals and refresh are fast; CloudWatch `[vcp-planner] snapshot miss` and `[vcp-planner] breakout snapshot miss` warnings ≈ 0 after backfill.
5. Watch the fallback log rate for a few nights; then schedule Phase 2.

### Phase 2 (follow-up — not implemented yet)

After fallback logs stay quiet:

- Change miss path to `503` / problem+json instead of live CDR.
- Gate the live `Promise.all` behind an explicit `VCP_PLANNER_LIVE_FALLBACK=true` escape hatch for support (default off).
- Operator fix for a miss becomes “re-run precompute,” not waiting on a slow live page load.

### Optional (still deferred)

**Server-side response cache** — only if profiling after snapshot-read still shows a hotspot. Prefer durable precompute over a cache layer.

---

## Measuring

When investigating remaining latency:

1. Time each branch inside `getActuals` (or enable temporary structured logs around the `Promise.all` entries).
2. `EXPLAIN` revenue and active-database queries on `visit_anchor_at` indexes.
3. After the delivery-date indexes deploy, `EXPLAIN` the delivered, returned, and exchanged line scans on the test database. The migration adds `IX_cdr_line_item_org_delivered`, `IX_cdr_line_item_org_returned`, and `IX_cdr_line_item_org_exchanged`. Those scans filter on the bare timestamp columns. A representative `EXPLAIN` is a human check after deploy; it is not run from this repository.
4. Compare snapshot-served vs live for the same org/horizon/locationId.

No production timings are recorded in-repo yet; capture p50/p95 for a representative multi-practice rollup when profiling.
