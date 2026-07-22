# VCP Planner performance

Audience: engineers working on `GET /planner/actuals` latency.

The planner UI ([`VcpPlannerView`](../apps/web/src/components/vcp/VcpPlannerView.tsx)) loads a single response from [`VcpPlannerActualsService.getActuals()`](../apps/api/src/services/vcp/vcpPlannerActualsService.ts). Nearly all perceived slowness is server-side query work for the trailing T3/T12 window across practice rollups.

---

## Request flow

```text
VcpPlannerView
  → useVcpPlannerActualsQuery(horizon)
  → GET /vcp/planner/actuals?horizon=T3|T12
  → VcpPlannerActualsService.getActuals()
       → resolve practice org rollup
       → Promise.all of metric actuals queries (revenue, units, ATP, active DB, …)
```

Client cache: React Query `staleTime` 60s, `placeholderData` keeps prior horizon visible while toggling, and the alternate horizon is prefetched on mount ([`useVcpPlannerActuals.ts`](../apps/web/src/hooks/useVcpPlannerActuals.ts)).

---

## Baseline improvements (application code + indexes)

These were shipped without new infrastructure (no Redis, no job runner, no generated columns):

| Area                 | Change                                                                                                                                      | Key files                                                                                                                                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Revenue              | Moved into `Promise.all`; single `GROUP BY YEAR/MONTH` instead of per-month round trips                                                     | [`vcpPlannerRevenueActuals.ts`](../apps/api/src/services/vcp/vcpPlannerRevenueActuals.ts), [`vcpPlannerActualsService.ts`](../apps/api/src/services/vcp/vcpPlannerActualsService.ts)                                           |
| Hours available      | Batch-load `rpt_location_monthly_hours` for orgs × window; materialize only missing cells in parallel                                       | [`rptProviderHoursService.ts`](../apps/api/src/services/rpt/rptProviderHoursService.ts), [`vcpPlannerHoursAvailableActuals.ts`](../apps/api/src/services/vcp/vcpPlannerHoursAvailableActuals.ts)                               |
| Cohort / opportunity | Batch existence check on `rpt_org_monthly_cohort_materialized`; parallel materialize; in-flight dedupe so parallel actuals share one ensure | [`vcpPlannerPatientCohortFacts.ts`](../apps/api/src/services/vcp/vcpPlannerPatientCohortFacts.ts)                                                                                                                              |
| Active DB / decline  | Sargable rewrite of `COALESCE(scheduled_at, started_at)` range filters                                                                      | [`vcpPlannerActiveDatabaseActuals.ts`](../apps/api/src/services/vcp/vcpPlannerActiveDatabaseActuals.ts), [`vcpPlannerActiveDatabaseDeclineActuals.ts`](../apps/api/src/services/vcp/vcpPlannerActiveDatabaseDeclineActuals.ts) |
| Indexes              | `IX_cdr_invoice_org_issued` `(org_id, issued_at)`; `IX_cdr_visit_org_started_active` `(org_id, started_at, deactivated_at)`                 | migration `1745645100053`, entities [`CdrInvoice`](../apps/api/src/entities/CdrInvoice.ts), [`CdrVisit`](../apps/api/src/entities/CdrVisit.ts)                                                                                 |

**Sargability baseline after indexes:** invoice window filters can use `IX_cdr_invoice_org_issued`. Visit-anchor OR predicates can use `IX_cdr_visit_org_scheduled_active` and `IX_cdr_visit_org_started_active`. Confirm with `EXPLAIN` on revenue and active-database queries after migrating.

---

## Deferred optimizations (require infrastructure or larger schema work)

These were intentionally deferred under a “no infrastructure changes” constraint. Capture them here so they are not rediscovered from scratch.

### 1. Server-side response cache

**Idea:** Cache the full `VcpPlannerActualsResponse` keyed by `(sorted rollup orgIds, horizon, current UTC month)`. The response is deterministic for that key until the calendar month rolls or underlying CDR/rpt data changes.

**Expected payoff:** Repeat loads and T3↔T12 toggles become near-instant after the first compute. Highest UX win for multi-practice rollups.

**Requires:** In-process LRU (multi-instance inconsistency) or Redis / shared cache; optional invalidation hooks on CDR ingest and hours/cohort materialization.

### 2. Move materialization off the read path

**Idea:** Hours (`rpt_location_monthly_hours`) and cohort membership (`rpt_org_monthly_cohort_*`) still materialize missing months during `GET /planner/actuals`. Precompute via a scheduled job and/or on-ingest hooks so the endpoint is read-only.

**Expected payoff:** Removes write transactions and cold-cache spikes from the request path; latency becomes predictable.

**Requires:** Job scheduler (or event-driven workers) and an ownership story for “who fills current/prior months.”

### 3. Persisted / generated `visit_anchor_at`

**Idea:** Add `visit_anchor_at = COALESCE(scheduled_at, started_at)` as a generated or maintained column with an index `(org_id, visit_anchor_at, deactivated_at)`.

**Expected payoff:** Simplifies active-database / decline / hearing-test predicates; enables a single grouped active-DB series query instead of N month snapshots with OR predicates.

**Requires:** Schema migration (generated column or backfill + write-path maintenance).

### 4. Set-based active-database and decline rewrite

**Idea:** Today each month issues `COUNT(DISTINCT patient_id)` (and decline uses a correlated `EXISTS`). Overlapping 18-month lookbacks make this expensive at scale. Rewrite with windowed / set-based SQL (or pre-aggregated monthly active-patient snapshots).

**Expected payoff:** Large reduction in DB CPU for T12 rollups; fewer concurrent heavy scans.

**Requires:** Careful SQL redesign and golden-test coverage against current series semantics; pairs well with (3).

### 5. Nightly precomputed rollup snapshot

**Idea:** Persist the entire actuals response (or a denormalized metric table) per focus org / rollup / horizon / month. Serve the planner from the snapshot; recompute asynchronously.

**Expected payoff:** Sub-100ms planner loads regardless of CDR size.

**Requires:** Snapshot storage, compute job, freshness SLA, and invalidation or “as of” labeling in the UI.

---

## Measuring

When investigating remaining latency:

1. Time each branch inside `getActuals` (or enable temporary structured logs around the `Promise.all` entries).
2. `EXPLAIN` revenue (`cdr_invoice` issued window) and active-database visit-anchor queries after indexes are applied.
3. Compare cold vs warm for hours/cohort materialization (first hit after month rollover still writes).

No production timings are recorded in-repo yet; capture p50/p95 for a representative multi-practice rollup when profiling the next pass.
