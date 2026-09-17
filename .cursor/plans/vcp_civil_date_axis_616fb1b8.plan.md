---
name: VCP civil date axis
overview: Give the VCP planner a single civil-date time axis by persisting each visit's local calendar date on `cdr_visit`, which fixes both the same-day-sale exclusion in every close-rate metric and the UTC-vs-location-TZ month misattribution for visits.
todos:
  - id: civil-date-primitives
    content: Extract wallPartsInZone / calendarDateInZone / US-zone fallback from services/financial/locationMonthWindow.ts into a neutral apps/api/src/services/time/civilDate.ts, re-exported from the financial module so CDR ingest never imports from services/financial.
    status: pending
  - id: schema-migration
    content: "Migration 1745645100098: add cdr_visit.visit_anchor_date DATE + the two org/date indexes with a coarse DATE(COALESCE(scheduled_at, started_at)) fill; replace rpt_org_monthly_cohort_member.test_at with test_date DATE; add computation_version to rpt_org_planner_metric_snapshot. Update the three entities."
    status: pending
  - id: ingest-derive
    content: Add the post-merge derive hook to applyDualWrittenFact and wire visit_anchor_date from the CSV feed, HTTP harvest, and sample seed via one memoized location time-zone cache; extend the metadata reference cache location select with timeZone; classify visitAnchorDate in VISIT_OWNERSHIP and VISIT_LIVE_COLUMNS.
    status: pending
  - id: backfill
    content: Add backfillVisitAnchorDates(dataSource, { orgIds?, force? }), call it for IS NULL rows at the top of precomputeAllOrgs, and expose --recompute-visit-dates on the precompute CLI for time-zone or location corrections.
    status: pending
  - id: window-helpers
    content: Add startDateInclusive / endDateExclusive to TrailingMonthWindow, switch activeDatabaseLookbackRange to civil dates, and resolve lastCompletedMonthEnd's month in the America/Chicago reference zone instead of UTC. Leave applyVcpPlannerInvoiceRange on its UTC-midnight instant bounds.
    status: pending
  - id: query-rewrite
    content: Move every visit bucket and every issued_at-vs-test comparison onto visit_anchor_date / test_date across vcpHearingTestEvents, close rate, new-patient channel, TNS, repurchase, opportunistic testing, visit time, used provider hours, test appointment outcomes, active database, decline, and the two cohort month-bound builders. Keep visit_anchor_at for ORDER BY only.
    status: pending
  - id: snapshot-version
    content: Add versionMismatch to SnapshotMissReason, check computation_version on snapshot read, and bump the constant so no pre-fix slice is served inside the 36h freshness window.
    status: pending
  - id: integration-tests
    content: Add tests/integration/vcp/planner-civil-date.test.ts covering same-day close inclusion, TNS exclusion, the day 89 / day 90 boundary, local-month bucketing for a late-evening Chicago visit, a two-zone straddle, the repurchase prior-purchase gate, ingest derivation on both channels plus the null-location fallback, and the snapshot version miss.
    status: pending
  - id: docs
    content: Write ADR-0010, update docs/vcp-planner-data-and-attribution.md (then pnpm updocs) and docs/vcp-planner-performance.md, and add the VCP-vs-MTD axis paragraph to docs/financial-month-to-date-architecture.md.
    status: pending
  - id: index-cleanup
    content: EXPLAIN the rewritten queries and drop IX_cdr_visit_org_anchor_active / IX_cdr_visit_org_anchor_loc in the same change if nothing plans against them.
    status: pending
isProject: false
---

# VCP planner: one civil-date time axis

## What is wrong

VCP mixes two incompatible time semantics and never reconciles them.

- `cdr_invoice.issued_at` is a **civil date** pinned to UTC midnight by [`parseSunoCsvDateToUtcDate`](apps/api/src/cdr/adapters/suno/sunoCsvValueParsers.ts) (line 43) from Suno `service_date`.
- `cdr_visit.visit_anchor_at` (`COALESCE(scheduled_at, started_at)`) is a **real instant** with a time of day.

**Defect 1 — same-day sales are invisible.** Seven follow-up-window predicates compare the two directly:

```89:96:apps/api/src/services/vcp/vcpPlannerCloseRateActuals.ts
      INNER JOIN cdr_invoice invoice ON invoice.org_id = wnp.org_id
        AND invoice.patient_id = wnp.patient_id
        AND invoice.deactivated_at IS NULL
        AND invoice.issued_at IS NOT NULL
        AND invoice.issued_at >= wnp.first_test_at
        AND invoice.issued_at < DATE_ADD(wnp.first_test_at, INTERVAL ? DAY)
```

A 9:30 am Chicago test is `2026-09-01T14:30:00Z`; a same-day invoice is `2026-09-01T00:00:00Z` and fails `>= first_test_at`. The 90-day window silently becomes days 1–90 instead of 0–89. Close rate, channel/TPA close rate, repurchase rate, and opportunistic closed are understated; **TNS is overstated** (worst hit — its window is one month, so one lost day is ~3%); visit-time helped/TPA-helped buckets are misclassified. [`patientIdsInRepurchaseCohortForEvents`](apps/api/src/services/vcp/vcpHearingTestEvents.ts) (line 343) has the inverse error: `issued_at < event.testAt` treats a same-day purchase as a *prior* purchase, dropping the patient from the repurchase cohort.

**Defect 2 — visit months are UTC.** [`trailingMonthWindow`](apps/api/src/services/vcp/vcpTrailingWindow.ts) produces UTC instant bounds, so a 7 pm Chicago visit on Aug 31 counts as September. After the civil-date MTD fix the practice dashboard will bucket the same visit in August, and the two surfaces will not tie out.

No existing test can catch either. The VCP suites mock `DataSource` and assert on SQL substrings and bind order (see [`vcpPlannerCloseRateActuals.test.ts`](apps/api/src/services/vcp/__tests__/vcpPlannerCloseRateActuals.test.ts)); the reconciliation mock honours `location_id IN (?)` but not date predicates.

## Decision: persist the visit's local civil date

Add `cdr_visit.visit_anchor_date` (DATE) = `visit_anchor_at` rendered in the visit location's IANA zone. Then **every VCP time comparison is civil-to-civil**, and both defects close with one mechanism.

```mermaid
flowchart LR
  subgraph before [Today]
    inv1["invoice.issued_at\ncivil date at UTC midnight"] -->|"mismatched compare"| cmp1["issued_at >= test_at"]
    vis1["visit_anchor_at\nreal instant"] --> cmp1
    vis1 --> utc1["UTC month bucket"]
  end
  subgraph after [After]
    inv2["invoice.issued_at\ncivil date"] --> cmp2["issued_at >= visit_anchor_date"]
    vis2["visit_anchor_date\nlocal civil date"] --> cmp2
    vis2 --> loc2["local civil month bucket"]
  end
```

This is cheaper than the alternative (per-location instant windows joined into all ~10 visit queries), keeps every predicate sargable with no function on an indexed column, and matches the existing direction of travel (persisted `visit_anchor_at`, nightly precompute). Record it as **ADR-0010**.

`visit_anchor_at` stays — it is still the right key for `ORDER BY` (earliest test of a day, last-seen location). Only bucketing and cross-entity comparison move to the date.

## 1. Schema and ingest

Migration `1745645100098`:

- `cdr_visit.visit_anchor_date DATE NULL` — a normal writable column. It cannot be MySQL-generated, because the zone comes from a join to `Location.time_zone`.
- Indexes `IX_cdr_visit_org_anchor_date_active (org_id, visit_anchor_date, deactivated_at)` and `IX_cdr_visit_org_anchor_date_loc (org_id, visit_anchor_date, deactivated_at, location_id)`, mirroring the existing anchor indexes.
- **Coarse in-migration fill** `SET visit_anchor_date = DATE(COALESCE(scheduled_at, started_at))`. This reproduces today's UTC behavior exactly, so no query returns empty between migrate and backfill. The TS backfill then corrects it to local.
- After landing, `EXPLAIN` the rewritten queries and drop `IX_cdr_visit_org_anchor_active` / `IX_cdr_visit_org_anchor_loc` in the same change **only if** nothing still plans against them.

Shared primitives: promote `wallPartsInZone`, `calendarDateInZone`, and the US-zone fallback out of [`locationMonthWindow.ts`](apps/api/src/services/financial/locationMonthWindow.ts) into a neutral module (e.g. `apps/api/src/services/time/civilDate.ts`), re-exported from the financial module so the in-flight MTD plan does not conflict. CDR ingest must not import from `services/financial`.

Writers (all three resolve `location_id` already, none load `timeZone` today):

- Add an optional `derive?: (row) => Partial<T>` hook to [`applyDualWrittenFact`](apps/api/src/services/cdr/ingestGraph/applyDualWrittenFact.ts), applied **after** `mergeEqualTrust` so it sees post-merge `scheduled_at` / `started_at` / `location_id`. The engine stays generic; visit-specific derivation is injected by the caller.
- CSV feed ([`importAppointmentFile.ts`](apps/api/src/services/cdr/sunoFeed/importAppointmentFile.ts)) and HTTP harvest ([`CdrHarvestService.projectFactRow`](apps/api/src/services/cdr/CdrHarvestService.ts), visit case) both pass the deriver, backed by one memoized `Map<locationId, timeZone>` per ingest run. Extend the location select in [`sunoMetadataReferenceResolve.ts`](apps/api/src/services/cdr/sunoFeed/sunoMetadataReferenceResolve.ts) (currently `select: ['id', 'name']`) to include `timeZone`.
- Sample seed [`seed.ts`](apps/api/src/db/sampleData/seed.ts) visit `create({...})` block sets it from the location it already has.
- Null `location_id` or null/invalid `time_zone` falls back to `America/Chicago`, same rule the financial catalog uses.
- Classify `visitAnchorDate` as `exclude` in `VISIT_OWNERSHIP` ([`ownershipMap.ts`](apps/api/src/services/cdr/ingestGraph/ownershipMap.ts)) — it is app-derived, not channel-owned — and add it to `VISIT_LIVE_COLUMNS` in [`ownershipMap.test.ts`](apps/api/src/services/cdr/ingestGraph/__tests__/ownershipMap.test.ts) so the completeness guard passes.

Backfill / self-heal: `backfillVisitAnchorDates(dataSource, { orgIds?, force? })`. `precomputeAllOrgs` ([`precomputeVcpPlanner.ts`](apps/api/src/services/vcp/precomputeVcpPlanner.ts)) calls it for `visit_anchor_date IS NULL` rows before the cohort recompute; a `--recompute-visit-dates` flag on [`jobs/precompute/run.ts`](apps/api/src/jobs/precompute/run.ts) forces a full recompute when a location's zone or a visit's location changes.

## 2. Query rewrite

`TrailingMonthWindow` gains `startDateInclusive` / `endDateExclusive` (`YYYY-MM-DD`). Invoice windowing via [`applyVcpPlannerInvoiceRange`](apps/api/src/services/vcp/vcpPlannerInvoiceWindow.ts) keeps its UTC-midnight `Date` bounds — that is already correct for civil dates and must not change.

Switch to `visit_anchor_date`:

- [`vcpHearingTestEvents.ts`](apps/api/src/services/vcp/vcpHearingTestEvents.ts) — `VISIT_ANCHOR_SQL` stays for ordering; add `VISIT_ANCHOR_DATE_SQL` and alias it as `test_date` in both UNION branches. Month filters (150–151), `patientIdsWithPriorHearingTest` (303), the two `scheduled_at` windows (206–208, 265–267), and the repurchase prior-purchase gate (343) all move to dates. `subtractUtcYears` already yields UTC midnight, so the 4-year cutoff stays civil.
- [`vcpPlannerCloseRateActuals.ts`](apps/api/src/services/vcp/vcpPlannerCloseRateActuals.ts) 83–84, 94–95 · [`vcpPlannerNewPatientChannelActuals.ts`](apps/api/src/services/vcp/vcpPlannerNewPatientChannelActuals.ts) 142–143, 195–196, 229–230, 320–321, 357–358 · [`vcpPlannerTnsActuals.ts`](apps/api/src/services/vcp/vcpPlannerTnsActuals.ts) 57–58 · [`vcpPlannerRepurchaseRateActuals.ts`](apps/api/src/services/vcp/vcpPlannerRepurchaseRateActuals.ts) 74–75 · [`vcpPlannerOpportunisticTestingActuals.ts`](apps/api/src/services/vcp/vcpPlannerOpportunisticTestingActuals.ts) 69–77, 125–126 · [`vcpPlannerVisitTimeActuals.ts`](apps/api/src/services/vcp/vcpPlannerVisitTimeActuals.ts) 117–119, 144–146, 162–163, 177–178 · [`vcpPlannerUsedProviderHoursActuals.ts`](apps/api/src/services/vcp/vcpPlannerUsedProviderHoursActuals.ts) 124–125, 136–142 · [`vcpPlannerTestAppointmentOutcomeActuals.ts`](apps/api/src/services/vcp/vcpPlannerTestAppointmentOutcomeActuals.ts) 94–96 · [`vcpPlannerActiveDatabaseActuals.ts`](apps/api/src/services/vcp/vcpPlannerActiveDatabaseActuals.ts) 96–98 and [`vcpPlannerActiveDatabaseDeclineActuals.ts`](apps/api/src/services/vcp/vcpPlannerActiveDatabaseDeclineActuals.ts) 144–146, 166–168 (via `activeDatabaseLookbackRange`, which returns civil dates).
- Cohort month bounds in [`vcpPatientCohortQueries.ts`](apps/api/src/services/vcp/vcpPatientCohortQueries.ts) 37–38 and [`vcpPatientOpportunityQueries.ts`](apps/api/src/services/vcp/vcpPatientOpportunityQueries.ts) 31–32, 80–81.

Once both sides are civil, `issued_at >= first_test_date` includes the test day and `< DATE_ADD(first_test_date, INTERVAL 90 DAY)` covers days 0–89 — the documented "within 90 days," with no function wrapping the indexed `issued_at`.

`rpt_org_monthly_cohort_member`: replace `test_at` (datetime) with `test_date` (DATE) in the same migration. No data migration — `recomputeOrgMonths` rebuilds every row. Update the entity, `CohortMember.testAt: Date` → `testDate: string`, the materialize path in [`vcpPlannerPatientCohortFacts.ts`](apps/api/src/services/vcp/vcpPlannerPatientCohortFacts.ts), and the `ro.test_at = wro.test_at` joins in the TNS and repurchase SQL.

## 3. Month selection reference zone

`lastCompletedMonthEnd(asOf)` uses `asOf`'s **UTC** month, so at 7:01 pm Chicago on Aug 31 the planner already calls August complete while Aug 31 evening visits are still happening. Resolve `asOf`'s month in a single platform reference zone (`America/Chicago`, the same fallback the financial catalog uses) instead of UTC.

Deliberately **not** per-location: `trailingMonthWindow` is called at three scopes ([`vcpPlannerActualsService.ts`](apps/api/src/services/vcp/vcpPlannerActualsService.ts) 197, [`vcpPlannerMetricSnapshot.ts`](apps/api/src/services/vcp/vcpPlannerMetricSnapshot.ts) 85/205/357, [`vcpPlannerBreakoutService.ts`](apps/api/src/services/vcp/vcpPlannerBreakoutService.ts) 143), and a scope-dependent zone would make read and write month keys disagree, turning every location-scoped read into a `monthKeysMismatch` miss. A Pacific location still closes its month about two hours early; record that in ADR-0010 as an accepted tradeoff (R0) rather than a defect.

## 4. Snapshot invalidation

Values change but `PlannerPrimitives` shape does not, so today's `schemaMismatch` check would happily serve pre-fix numbers for up to 36h. Add `computation_version` (int) to `rpt_org_planner_metric_snapshot`, bump the constant with this change, and add `versionMismatch` to `SnapshotMissReason` in [`vcpPlannerMetricSnapshot.ts`](apps/api/src/services/vcp/vcpPlannerMetricSnapshot.ts). This is the durable mechanism for every future metric-definition change.

## 5. Docs

- **ADR-0010** — the civil-date axis, why a persisted derived column beats per-location instant windows, and the Pacific-month and derived-column-staleness tradeoffs.
- [`docs/vcp-planner-data-and-attribution.md`](docs/vcp-planner-data-and-attribution.md) — in the operator-docs manifest, so run `pnpm updocs`. State plainly that a sale on the day of the test counts, and that a visit belongs to the month it happened in *at the clinic*.
- [`docs/vcp-planner-performance.md`](docs/vcp-planner-performance.md) — the new column and indexes, the civil-date window fields, `computation_version`, and the backfill step in precompute.
- [`docs/financial-month-to-date-architecture.md`](docs/financial-month-to-date-architecture.md) — one paragraph on how the VCP axis relates to the MTD axis, so the difference is documented rather than rediscovered.

## 6. Tests (R10)

**A mock `DataSource` cannot catch this class of bug** — that is precisely why it shipped. The requirement tests belong in the real-DB harness at `tests/integration/` (`pnpm test:integration`, already gated in [`ci-pr.yml`](.github/workflows/ci-pr.yml)), in a new `tests/integration/vcp/planner-civil-date.test.ts` using the `describeDb` guard from [`setup.ts`](tests/integration/setup.ts).

Each of these fails before the change:

- Chicago location, test at `2026-09-01T14:30:00Z`, HAID invoice `issued_at = 2026-09-01T00:00:00Z` → counted in close rate, channel close rate, repurchase rate, opportunistic closed, and visit-time *helped*; **not** counted in TNS.
- Boundary: an invoice on test day + 89 is in the 90-day window; test day + 90 is out.
- A Chicago visit at `2026-08-31T23:30:00Z` (6:30 pm local Aug 31) buckets into **August**, not September, for the cohort month series and used-hours series.
- Two locations in different zones (Chicago and Los Angeles) with visits straddling UTC midnight each bucket to their own local month.
- Repurchase cohort: a same-day HAID invoice is **not** treated as a prior purchase.
- Ingest: a visit written through the CSV feed and one through the HTTP harvest both land the correct `visit_anchor_date`; a visit with a null `location_id` falls back to Central.
- Snapshot: a row at the previous `computation_version` is a miss, not a hit.

Keep the existing mock-based unit tests for bind order and SQL shape, and extend [`vcpPlannerSnapshotReconciliation.test.ts`](apps/api/src/services/vcp/__tests__/vcpPlannerSnapshotReconciliation.test.ts) for the `test_date` column rename.

## Done bar notes

- **API-only.** `VcpPlannerActualsQuery` and every planner response shape are unchanged — only values move. No `@quiver/types` change, no new route, no guard change, no `packages/api-client` method, no UI work.
- No new PHI surface: these are existing aggregate endpoints behind their existing guards and audit.
- After deploy, run `scripts/cd/run-precompute-task.sh` (or `pnpm --filter @quiver/api precompute:run`) before expecting snapshot hits — the version bump makes every existing slice a miss.
- Sequence after the MTD civil-date fix, or coordinate the `locationMonthWindow.ts` extraction with it, since both touch that file.

## Out of scope

- Invoice ingest, column maps, and `issued_at` semantics — already correct.
- Per-location month-close zones (accepted tradeoff, ADR-0010).
- The financial dashboard's own civil-date work, which has its own plan.