# VCP Planner performance

Audience: engineers working on `GET /planner/actuals` latency.

The planner UI ([`VcpPlannerView`](../apps/web/src/components/vcp/VcpPlannerView.tsx)) loads a single response from [`VcpPlannerActualsService.getActuals()`](../apps/api/src/services/vcp/vcpPlannerActualsService.ts). Nearly all perceived slowness is server-side query work for the trailing T3/T12 window across practice rollups.

**Base unit of measurement:** **location + month**. Practice and holding totals are rollups over locations (additive metrics sum; patient-distinct metrics use one attributed location per patient so `COUNT(DISTINCT patient)` is unchanged). Plain-language attribution rules for business readers: [VCP Planner — data sources and location attribution](./vcp-planner-data-and-attribution.md).

---

## Request flow

```text
VcpPlannerView
  → useVcpPlannerActualsQuery(horizon)
  → GET /vcp/planner/actuals?horizon=T3|T12
  → VcpPlannerActualsService.getActuals()
       → resolve practice org rollup
       → Promise.all of metric actuals queries (revenue, units, ATP, active DB, …)
            (internally location-grained; response still practice-shaped)
```

Client cache: React Query `staleTime` 60s, `placeholderData` keeps prior horizon visible while toggling, and the alternate horizon is prefetched on mount ([`useVcpPlannerActuals.ts`](../apps/web/src/hooks/useVcpPlannerActuals.ts)).

---

## Location-based attribution model

Invariant: `sum(locations including unattributed) == practice total` for additive metrics; patient-distinct metrics attribute each patient to **one** location per (org, month, cohort/snapshot) so practice `COUNT(DISTINCT patient)` matches today’s numbers.

| Class                      | Metrics                                                       | Attribution                                                                                                                                                                                      |
| -------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Single-month event cohorts | New patient, repurchase, opportunity scheduled/completed, TNS | `location_id` of the **earliest** qualifying hearing-test visit/appointment that month (`ROW_NUMBER` on `test_at`/`scheduled_at`, tie-break `visit.id`)                                          |
| Window cohorts             | Active database, decline, visit-time averages                 | **Last-seen** location in the lookback / planner window (`ROW_NUMBER` on visit anchor DESC, tie-break `visit.id`). Visit-time practice values are pooled `sum(minutes)/sum(patients)` per bucket |
| Additive                   | Revenue, units, ATP numerators, TPA economics, used hours     | Source row location: `invoice.location_id` or `visit.location_id`                                                                                                                                |
| Null location              | Any of the above                                              | Map to **unattributed sentinel** `location_id = 0` ([`vcpAttributedLocation.ts`](../apps/api/src/services/vcp/vcpAttributedLocation.ts)) — never drop rows                                       |

ATP / TPA averages / visit-time averages are **pooled** at practice (sum numerators ÷ sum denominators), not averages-of-averages.

Cohort membership storage: `rpt_org_monthly_cohort_member` is unique on `(org_id, location_id, year, month, cohort_type, patient_id)` (migration `1745645100054`). After migrating, run a one-time per-org recompute via [`RptPatientCohortsService.recomputeOrgMonths`](../apps/api/src/services/rpt/rptPatientCohortsService.ts) so historical rows leave the unattributed backfill.

Reconciliation coverage: [`vcpLocationAttributionReconciliation.test.ts`](../apps/api/src/services/vcp/__tests__/vcpLocationAttributionReconciliation.test.ts).

---

## Baseline improvements (application code + indexes)

These were shipped without new infrastructure (no Redis, no job runner, no generated columns):

| Area                 | Change                                                                                                                                      | Key files                                                                                                                                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Revenue              | Moved into `Promise.all`; single `GROUP BY YEAR/MONTH` (now also location) instead of per-month round trips                                 | [`vcpPlannerRevenueActuals.ts`](../apps/api/src/services/vcp/vcpPlannerRevenueActuals.ts), [`vcpPlannerActualsService.ts`](../apps/api/src/services/vcp/vcpPlannerActualsService.ts)                                           |
| Hours available      | Batch-load `rpt_location_monthly_hours` for orgs × window; materialize only missing cells in parallel                                       | [`rptProviderHoursService.ts`](../apps/api/src/services/rpt/rptProviderHoursService.ts), [`vcpPlannerHoursAvailableActuals.ts`](../apps/api/src/services/vcp/vcpPlannerHoursAvailableActuals.ts)                               |
| Cohort / opportunity | Batch existence check on `rpt_org_monthly_cohort_materialized`; parallel materialize; in-flight dedupe so parallel actuals share one ensure | [`vcpPlannerPatientCohortFacts.ts`](../apps/api/src/services/vcp/vcpPlannerPatientCohortFacts.ts)                                                                                                                              |
| Active DB / decline  | Sargable rewrite of `COALESCE(scheduled_at, started_at)` range filters; last-seen location CTE                                              | [`vcpPlannerActiveDatabaseActuals.ts`](../apps/api/src/services/vcp/vcpPlannerActiveDatabaseActuals.ts), [`vcpPlannerActiveDatabaseDeclineActuals.ts`](../apps/api/src/services/vcp/vcpPlannerActiveDatabaseDeclineActuals.ts) |
| Indexes              | `IX_cdr_invoice_org_issued` `(org_id, issued_at)`; `IX_cdr_visit_org_started_active` `(org_id, started_at, deactivated_at)`                 | migration `1745645100053`, entities [`CdrInvoice`](../apps/api/src/entities/CdrInvoice.ts), [`CdrVisit`](../apps/api/src/entities/CdrVisit.ts)                                                                                 |

**Sargability baseline after indexes:** invoice window filters can use `IX_cdr_invoice_org_issued`. Visit-anchor OR predicates can use `IX_cdr_visit_org_scheduled_active` and `IX_cdr_visit_org_started_active`. Confirm with `EXPLAIN` on revenue and active-database queries after migrating.

---

## Deferred optimizations (require infrastructure or larger schema work)

These were intentionally deferred under a “no infrastructure changes” constraint. They should be built on the **location + month** grain settled above.

### 1. Server-side response cache (optional)

**Idea:** Cache the full `VcpPlannerActualsResponse` keyed by `(sorted rollup orgIds, horizon, current UTC month)`.

**Status:** Only pursue **if profiling after off-read materialization + snapshots still shows a hotspot**. Prefer durable precompute (#2 / #5) over a cache layer. If added, treat the **current in-progress month** as potentially stale until month close / invalidate-on-ingest.

**Requires:** In-process LRU (multi-instance inconsistency) or Redis / shared cache; optional invalidation hooks on CDR ingest and hours/cohort materialization.

### 2. Move materialization off the read path — **build on location+month**

**Idea:** Hours (`rpt_location_monthly_hours`) and cohort membership (`rpt_org_monthly_cohort_*`, now location-grained) still materialize missing months during `GET /planner/actuals`. Precompute via a scheduled job and/or on-ingest hooks so the endpoint is read-only.

**Expected payoff:** Removes write transactions and cold-cache spikes from the request path; latency becomes predictable.

**Requires:** Job scheduler (or event-driven workers) and an ownership story for “who fills current/prior months,” writing **location-attributed** cohort rows.

### 3. Persisted / generated `visit_anchor_at`

**Idea:** Add `visit_anchor_at = COALESCE(scheduled_at, started_at)` as a generated or maintained column with an index `(org_id, visit_anchor_at, deactivated_at)` (optional `location_id` in the index / `GROUP BY` for site series).

**Expected payoff:** Simplifies active-database / decline / hearing-test predicates; enables a single grouped active-DB series query instead of N month snapshots with OR predicates.

**Requires:** Schema migration (generated column or backfill + write-path maintenance).

### 4. Set-based active-database and decline rewrite

**Idea:** Today each month issues a last-seen patient set (and decline uses `NOT EXISTS`). Overlapping 18-month lookbacks make this expensive at scale. Rewrite with windowed / set-based SQL (or pre-aggregated monthly active-patient snapshots), optionally `GROUP BY location_id`.

**Expected payoff:** Large reduction in DB CPU for T12 rollups; fewer concurrent heavy scans; ready for location-series cards.

**Requires:** Careful SQL redesign and golden-test coverage against current series semantics; pairs well with (3).

### 5. Nightly precomputed rollup snapshot — **build on location+month**

**Idea:** Persist actuals (or a denormalized metric table) per **location** / practice rollup / horizon / month. Serve the planner from the snapshot; recompute asynchronously. Practice/holding responses remain rollups of location rows.

**Expected payoff:** Sub-100ms planner loads regardless of CDR size; unlocks future location-aware UI without recomputing from CDR.

**Requires:** Snapshot storage, compute job, freshness SLA, and invalidation or “as of” labeling in the UI.

---

## Measuring

When investigating remaining latency:

1. Time each branch inside `getActuals` (or enable temporary structured logs around the `Promise.all` entries).
2. `EXPLAIN` revenue (`cdr_invoice` issued window) and active-database last-seen / visit-anchor queries after indexes are applied.
3. Compare cold vs warm for hours/cohort materialization (first hit after month rollover still writes).

No production timings are recorded in-repo yet; capture p50/p95 for a representative multi-practice rollup when profiling the next pass.
