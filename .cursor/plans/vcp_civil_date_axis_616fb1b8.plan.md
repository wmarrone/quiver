---
name: VCP civil date axis
overview: Give the VCP planner a single civil-date time axis by persisting each visit's civil appointment date on `cdr_visit` (channel-aware), which fixes both the same-day-sale exclusion in every close-rate metric and the UTC-vs-clinic-day month misattribution for HTTP-harvested visits.
todos:
  - id: civil-date-primitives
    content: Extract wallPartsInZone / calendarDateInZone / utcCalendarDate / US-zone fallback from the landed locationMonthWindow.ts into apps/api/src/services/time/civilDate.ts; re-export from the financial module so CDR ingest never imports from services/financial. Leave civilDateThroughAsOf / civilDateUpcoming in financial.
    status: pending
  - id: schema-migration
    content: "Migration 1745645100098: add cdr_visit.visit_anchor_date DATE + the two org/date indexes with a coarse DATE(COALESCE(scheduled_at, started_at)) fill; replace rpt_org_monthly_cohort_member.test_at with test_date DATE; add computation_version to rpt_org_planner_metric_snapshot. Update the three entities."
    status: pending
  - id: ingest-derive
    content: Add the post-merge derive hook to applyDualWrittenFact and thread it through applyFeedRow and upsertFact. CSV derive uses utcCalendarDate; HTTP derive uses calendarDateInZone. Extend the metadata cache location select (now in cdr/adapters/suno/sunoMetadataReferenceResolve.ts) with timeZone. Classify visitAnchorDate in VISIT_OWNERSHIP and VISIT_LIVE_COLUMNS. Seed sets the date from the location it already has.
    status: pending
  - id: backfill
    content: Add backfillVisitAnchorDates(dataSource, { orgIds?, force? }). Default fill is UTC DATE of the stamp (matches file-feed majority and the in-migration fill). Call it for IS NULL rows at the top of precomputeAllOrgs. --recompute-visit-dates on the precompute CLI for later HTTP re-derives after a TZ change. Hash-skip on applyFeedRow will not fill existing rows — backfill is the only path for history.
    status: pending
  - id: window-helpers
    content: Add startDateInclusive / endDateExclusive to TrailingMonthWindow; switch activeDatabaseLookbackRange to civil dates; resolve lastCompletedMonthEnd AND trailingPrecomputeRange in America/Chicago (same function — they must not drift). Leave applyVcpPlannerInvoiceRange on its UTC-midnight instant bounds.
    status: pending
  - id: query-rewrite
    content: Move every visit bucket and every issued_at-vs-test comparison onto visit_anchor_date / test_date across vcpHearingTestEvents, close rate, new-patient channel, TNS, repurchase, opportunistic testing, visit time, used provider hours, test appointment outcomes, active database, decline, and the two cohort month-bound builders. Keep visit_anchor_at for ORDER BY only.
    status: pending
  - id: snapshot-version
    content: Add versionMismatch to SnapshotMissReason, check computation_version on snapshot read, and bump the constant so no pre-fix slice is served inside the 36h freshness window.
    status: pending
  - id: integration-tests
    content: Add tests/integration/vcp/planner-civil-date.test.ts covering same-day close inclusion, TNS exclusion, day 89/90, CSV vs HTTP derivation (including a CSV early-morning stamp that must stay on the UTC civil day), HTTP 7pm Chicago in August, two-zone HTTP straddle, repurchase prior-purchase gate, null-location fallback, and snapshot version miss.
    status: pending
  - id: docs
    content: Write ADR-0010. Update docs/vcp-planner-data-and-attribution.md and rewrite the existing VCP paragraph in docs/financial-month-to-date-architecture.md (both in the operator-docs manifest — pnpm updocs). Update repo-only docs/vcp-planner-performance.md (no updocs). Do not apply clinic zone to CSV compose (file-feed successor, out of scope).
    status: pending
  - id: index-cleanup
    content: Keep IX_cdr_visit_org_anchor_active / IX_cdr_visit_org_anchor_loc — visit_anchor_at remains the ORDER BY key. EXPLAIN the rewritten queries against the new date indexes; do not drop the instant indexes in this change.
    status: pending
isProject: false
---

# VCP planner: one civil-date time axis

Reviewed against master on 2026-09-21. The financial civil-date MTD work has landed (`civilThroughAsOf` / `civilUpcoming` / `utcCalendarDate`). The same-day-sale and UTC-month defects in VCP are unchanged. File-feed architecture now forbids applying clinic zone to CSV appointment stamps — derivation is channel-aware, not “always location TZ.”

## What is wrong

VCP mixes two incompatible time semantics and never reconciles them.

- `cdr_invoice.issued_at` is a **civil date** pinned to UTC midnight by [`parseSunoCsvDateToUtcDate`](apps/api/src/cdr/adapters/suno/sunoCsvValueParsers.ts) from Suno `service_date`.
- `cdr_visit.visit_anchor_at` (`COALESCE(scheduled_at, started_at)`) is a timestamp whose **shape depends on the ingest channel** ([file-feed architecture §10](docs/suno-file-feed-architecture.md)):
  - **CSV** — `composeUtcAppointmentInstant` stores `appointment_date` + 12-hour clock as UTC parts. Do **not** apply the clinic zone. The Suno civil day **is** `DATE(scheduled_at)` in UTC.
  - **HTTP** — `start_moment` / status-timeline `started_at` are real instants. A 7 pm Chicago visit is `2026-09-01T00:00:00Z` and a UTC `DATE()` / `YEAR()`/`MONTH()` buckets it into September.

**Defect 1 — same-day sales are invisible.** Seven follow-up-window predicates still compare the two directly (line numbers unchanged):

```89:96:apps/api/src/services/vcp/vcpPlannerCloseRateActuals.ts
      INNER JOIN cdr_invoice invoice ON invoice.org_id = wnp.org_id
        AND invoice.patient_id = wnp.patient_id
        AND invoice.deactivated_at IS NULL
        AND invoice.issued_at IS NOT NULL
        AND invoice.issued_at >= wnp.first_test_at
        AND invoice.issued_at < DATE_ADD(wnp.first_test_at, INTERVAL ? DAY)
```

A 9:30 am Chicago **HTTP** test is `2026-09-01T14:30:00Z`; a same-day invoice is `2026-09-01T00:00:00Z` and fails `>= first_test_at`. A CSV 2:30 pm test is `2026-09-01T14:30:00Z` and fails the same way. The 90-day window silently becomes days 1–90 instead of 0–89. Close rate, channel/TPA close rate, repurchase rate, and opportunistic closed are understated; **TNS is overstated** (worst hit — its window is one month); visit-time helped/TPA-helped buckets are misclassified. [`patientIdsInRepurchaseCohortForEvents`](apps/api/src/services/vcp/vcpHearingTestEvents.ts) (line 343) has the inverse error: `issued_at < event.testAt` treats a same-day purchase as a *prior* purchase.

**Defect 2 — HTTP visit months are UTC.** [`trailingMonthWindow`](apps/api/src/services/vcp/vcpTrailingWindow.ts) still produces UTC instant bounds. The MTD dashboard now buckets `scheduled_at` by location-TZ wall date, so an HTTP 7 pm Chicago Aug 31 visit is August on MTD and September in VCP. CSV evening visits already land on the Suno civil day (UTC `DATE` of the composed stamp) and do **not** have this hole.

No existing test can catch either. The VCP suites mock `DataSource` and assert on SQL substrings and bind order. The MTD suite that landed (`financialCivilDateWindows.test.ts`) is the pattern to copy for wiring asserts; the requirement tests for this change still need a real MySQL.

## Decision: persist the visit's civil appointment date (channel-aware)

Add `cdr_visit.visit_anchor_date` (DATE). Then **every VCP time comparison is civil-to-civil**.

**Derivation rule (locked):**

| Channel | Stamp shape | `visit_anchor_date` |
| --- | --- | --- |
| CSV | UTC-composed civil clock | `utcCalendarDate(scheduledAt ?? startedAt)` — the Suno `appointment_date` |
| HTTP | real instant | `calendarDateInZone(scheduledAt ?? startedAt, locationTz)` |
| Seed | real instant at a known location | same as HTTP |
| Null location / invalid TZ | either | HTTP path falls back to `America/Chicago`; CSV path does not need a zone |
| Backfill of existing rows | unknown (feed is the bulk path) | UTC `DATE(COALESCE(scheduled_at, started_at))` — same as the in-migration fill. HTTP evening rows correct themselves on the next harvest write or on `--recompute-visit-dates` |

Do **not** apply clinic zone to CSV compose. That is a named file-feed successor decision, not this change.

```mermaid
flowchart LR
  subgraph before [Today]
    inv1["invoice.issued_at\ncivil date at UTC midnight"] -->|"mismatched compare"| cmp1["issued_at >= test_at"]
    vis1["visit_anchor_at\nCSV UTC-compose or HTTP instant"] --> cmp1
    vis1 --> utc1["UTC month bucket"]
  end
  subgraph after [After]
    inv2["invoice.issued_at\ncivil date"] --> cmp2["issued_at >= visit_anchor_date"]
    csv2["CSV stamp"] --> utcDay["utcCalendarDate"]
    http2["HTTP instant"] --> locDay["calendarDateInZone"]
    utcDay --> vis2["visit_anchor_date"]
    locDay --> vis2
    vis2 --> cmp2
    vis2 --> month["civil month bucket"]
  end
```

This is cheaper than per-location instant windows in ~10 visit queries, keeps every predicate sargable, and matches persisted `visit_anchor_at` + nightly precompute. Record it as **ADR-0010** (next free number; 0009 is the billing-purge ADR).

`visit_anchor_at` stays — it is still the right key for `ORDER BY` (earliest test of a day, last-seen location). Only bucketing and cross-entity comparison move to the date. **Do not drop** `IX_cdr_visit_org_anchor_active` / `IX_cdr_visit_org_anchor_loc` in this change.

## 1. Schema and ingest

Migration `1745645100098` (0097 is the latest on disk):

- `cdr_visit.visit_anchor_date DATE NULL` — writable. It cannot be MySQL-generated: HTTP rows need a join to `Location.time_zone`.
- Indexes `IX_cdr_visit_org_anchor_date_active (org_id, visit_anchor_date, deactivated_at)` and `IX_cdr_visit_org_anchor_date_loc (org_id, visit_anchor_date, deactivated_at, location_id)`.
- **In-migration fill** `SET visit_anchor_date = DATE(COALESCE(scheduled_at, started_at))`. This is the correct CSV/backfill default, not a temporary stand-in. HTTP evening rows stay on the UTC day until the next harvest write or `--recompute-visit-dates`. Queries are non-empty the moment the migration finishes.

Shared primitives: MTD has already landed in [`locationMonthWindow.ts`](apps/api/src/services/financial/locationMonthWindow.ts) (`wallPartsInZone`, `calendarDateInZone`, `utcCalendarDate`, `resolveFinancialTimeZone`, plus MTD-only `civilDateThroughAsOf` / `civilDateUpcoming`). Promote the **generic** four into `apps/api/src/services/time/civilDate.ts` and re-export them from the financial module (**R4.8** — delete the local copies). Leave the MTD-only windows in financial. CDR ingest must not import from `services/financial`.

Writers (all three resolve `location_id`; none load `timeZone` today; harvest-created locations still omit `timeZone` at [`CdrHarvestService.ts`](apps/api/src/services/cdr/CdrHarvestService.ts) 2397–2412):

- Add `derive?: (row, ctx) => Partial<T>` to [`applyDualWrittenFact`](apps/api/src/services/cdr/ingestGraph/applyDualWrittenFact.ts), applied **after** `mergeEqualTrust` and **before** `repo.save`, on both the update and insert branches. Skip-merge (`outcome === 'skipped'`) does not derive — that is correct. Thread the hook through [`applyFeedRow`](apps/api/src/services/cdr/sunoFeed/applyFeedRow.ts) and [`CdrHarvestService.upsertFact`](apps/api/src/services/cdr/CdrHarvestService.ts) (2266); those wrappers do not expose it today.
- **CSV** (`channel: 'csv'`): `visit_anchor_date = utcCalendarDate(scheduledAt ?? startedAt)`. No zone lookup required.
- **HTTP** (`channel: 'api'`): `visit_anchor_date = calendarDateInZone(scheduledAt ?? startedAt, resolveFinancialTimeZone(location.timeZone))`. Memoize `Map<locationId, timeZone>` per harvest run.
- Extend the location select in [`apps/api/src/cdr/adapters/suno/sunoMetadataReferenceResolve.ts`](apps/api/src/cdr/adapters/suno/sunoMetadataReferenceResolve.ts) (moved; currently `select: ['id', 'name']` at line 92) to include `timeZone` so the HTTP path and any future CSV-adjacent lookup do not N+1. The old `services/cdr/sunoFeed/sunoMetadataReferenceResolve.ts` path in the prior draft is stale.
- **Hash-skip:** `applyFeedRow` returns without calling `applyDualWrittenFact` when the capture hash is unchanged. Re-import will **not** fill `visit_anchor_date` on existing visits. Backfill is the only historical path.
- Sample seed [`seed.ts`](apps/api/src/db/sampleData/seed.ts) visit `create({...})` (859–882) sets the date from the location it already has (`timeZone: locMetro.timeZone` at 387).
- Classify `visitAnchorDate` as `exclude` in `VISIT_OWNERSHIP` and add it to `VISIT_LIVE_COLUMNS` in [`ownershipMap.test.ts`](apps/api/src/services/cdr/ingestGraph/__tests__/ownershipMap.test.ts).

Backfill / self-heal: `backfillVisitAnchorDates(dataSource, { orgIds?, force? })`. Default (no `force`): UTC `DATE` of the stamp, same as the migration, only for `visit_anchor_date IS NULL`. `precomputeAllOrgs` calls that before the cohort recompute. `--recompute-visit-dates` on [`jobs/precompute/run.ts`](apps/api/src/jobs/precompute/run.ts) (today: `--org`, `--trailing-months`, `--dry-run`) re-derives HTTP-shaped rows with location TZ when a zone or location changes. Also switch [`trailingPrecomputeRange`](apps/api/src/services/vcp/precomputeVcpPlanner.ts) (45–60) to the same Chicago reference zone as `lastCompletedMonthEnd` — today it uses `asOf.getUTCMonth()` and would disagree with the planner window on the last evening of the month.

## 2. Query rewrite

`TrailingMonthWindow` gains `startDateInclusive` / `endDateExclusive` (`YYYY-MM-DD`). Invoice windowing via [`applyVcpPlannerInvoiceRange`](apps/api/src/services/vcp/vcpPlannerInvoiceWindow.ts) keeps its UTC-midnight `Date` bounds — that is already correct for civil dates and must not change.

Switch to `visit_anchor_date` (call sites still match the prior draft):

- [`vcpHearingTestEvents.ts`](apps/api/src/services/vcp/vcpHearingTestEvents.ts) — `VISIT_ANCHOR_SQL` stays for ordering; add `VISIT_ANCHOR_DATE_SQL` and alias it as `test_date` in both UNION branches. Month filters (150–151), `patientIdsWithPriorHearingTest` (303), the two `scheduled_at` windows (206–208, 265–267), and the repurchase prior-purchase gate (343) all move to dates. `subtractUtcYears` already yields UTC midnight, so the 4-year cutoff stays civil.
- [`vcpPlannerCloseRateActuals.ts`](apps/api/src/services/vcp/vcpPlannerCloseRateActuals.ts) 83–84, 94–95 · [`vcpPlannerNewPatientChannelActuals.ts`](apps/api/src/services/vcp/vcpPlannerNewPatientChannelActuals.ts) 142–143, 195–196, 229–230, 320–321, 357–358 · [`vcpPlannerTnsActuals.ts`](apps/api/src/services/vcp/vcpPlannerTnsActuals.ts) 57–58 · [`vcpPlannerRepurchaseRateActuals.ts`](apps/api/src/services/vcp/vcpPlannerRepurchaseRateActuals.ts) 74–75 · [`vcpPlannerOpportunisticTestingActuals.ts`](apps/api/src/services/vcp/vcpPlannerOpportunisticTestingActuals.ts) 69–77, 125–126 · [`vcpPlannerVisitTimeActuals.ts`](apps/api/src/services/vcp/vcpPlannerVisitTimeActuals.ts) 117–119, 144–146, 162–163, 177–178 · [`vcpPlannerUsedProviderHoursActuals.ts`](apps/api/src/services/vcp/vcpPlannerUsedProviderHoursActuals.ts) 124–125, 136–142 · [`vcpPlannerTestAppointmentOutcomeActuals.ts`](apps/api/src/services/vcp/vcpPlannerTestAppointmentOutcomeActuals.ts) 94–96 · [`vcpPlannerActiveDatabaseActuals.ts`](apps/api/src/services/vcp/vcpPlannerActiveDatabaseActuals.ts) 96–98 and [`vcpPlannerActiveDatabaseDeclineActuals.ts`](apps/api/src/services/vcp/vcpPlannerActiveDatabaseDeclineActuals.ts) 144–146, 166–168 (via `activeDatabaseLookbackRange`, which returns civil dates).
- Cohort month bounds in [`vcpPatientCohortQueries.ts`](apps/api/src/services/vcp/vcpPatientCohortQueries.ts) 37–38 and [`vcpPatientOpportunityQueries.ts`](apps/api/src/services/vcp/vcpPatientOpportunityQueries.ts) 31–32, 80–81.

Once both sides are civil, `issued_at >= first_test_date` includes the test day and `< DATE_ADD(first_test_date, INTERVAL 90 DAY)` covers days 0–89 — the documented "within 90 days," with no function wrapping the indexed `issued_at`.

`rpt_org_monthly_cohort_member`: replace `test_at` (datetime) with `test_date` (DATE) in the same migration. No data migration — `recomputeOrgMonths` rebuilds every row. Update the entity (comment today says “Calendar month 1–12 (UTC)”), `CohortMember.testAt: Date` → `testDate: string`, the materialize path in [`vcpPlannerPatientCohortFacts.ts`](apps/api/src/services/vcp/vcpPlannerPatientCohortFacts.ts), and the `ro.test_at = wro.test_at` joins in the TNS and repurchase SQL.

## 3. Month selection reference zone

`lastCompletedMonthEnd(asOf)` uses `asOf`'s **UTC** month, so at 7:01 pm Chicago on Aug 31 the planner already calls August complete while Aug 31 evening HTTP visits are still happening. Resolve `asOf`'s month in a single platform reference zone (`America/Chicago`) instead of UTC. Use that same helper from `trailingPrecomputeRange` so snapshot write and live read cannot disagree.

Deliberately **not** per-location: `trailingMonthWindow` is still called at [`vcpPlannerActualsService.ts`](apps/api/src/services/vcp/vcpPlannerActualsService.ts) 197, [`vcpPlannerMetricSnapshot.ts`](apps/api/src/services/vcp/vcpPlannerMetricSnapshot.ts) 85/205/357, [`vcpPlannerBreakoutService.ts`](apps/api/src/services/vcp/vcpPlannerBreakoutService.ts) 143. A Pacific location still closes its month about two hours early; record that in ADR-0010 as an accepted tradeoff (R0).

## 4. Snapshot invalidation

Values change but `PlannerPrimitives` shape does not (`REQUIRED_PRIMITIVE_COUNTER_KEYS` and `usedMinutesSeries` length are the only schema checks). Today's `schemaMismatch` would serve pre-fix numbers for up to 36h. Add `computation_version` (int) to `rpt_org_planner_metric_snapshot`, bump the constant with this change, and add `versionMismatch` to `SnapshotMissReason` in [`vcpPlannerMetricSnapshot.ts`](apps/api/src/services/vcp/vcpPlannerMetricSnapshot.ts).

## 5. Docs

- **ADR-0010** — civil-date axis, channel-aware derivation, why a persisted column beats per-location instant windows, Pacific-month close, derived-column staleness, and “do not reopen CSV compose.”
- [`docs/vcp-planner-data-and-attribution.md`](docs/vcp-planner-data-and-attribution.md) — in the operator-docs manifest; run `pnpm updocs`. A sale on the day of the test counts. A visit belongs to the Suno appointment day (CSV) or the clinic-local day of the instant (HTTP).
- [`docs/vcp-planner-performance.md`](docs/vcp-planner-performance.md) — **not** in the operator-docs manifest; no `updocs`. New column/indexes, civil-date window fields, `computation_version`, backfill step.
- [`docs/financial-month-to-date-architecture.md`](docs/financial-month-to-date-architecture.md) — **rewrite the existing paragraph** at line 137 (it still says the planner aggregates by UTC calendar month). Do not add a second paragraph. This page is in the manifest; `pnpm updocs` covers it with the attribution page.
- [`docs/suno-file-feed-architecture.md`](docs/suno-file-feed-architecture.md) — do not change the “do not apply clinic zone” lock.

## 6. Tests (R10)

**A mock `DataSource` cannot catch this class of bug.** Requirement tests belong in `tests/integration/vcp/planner-civil-date.test.ts` (`describeDb`, `QUIVER_INTEGRATION_DB=1`, already gated in [`ci-pr.yml`](.github/workflows/ci-pr.yml)). There is still no `tests/integration/vcp/` tree.

Each of these fails before the change:

- Chicago HTTP test at `2026-09-01T14:30:00Z`, HAID invoice `issued_at = 2026-09-01T00:00:00Z` → counted in close rate, channel close rate, repurchase rate, opportunistic closed, and visit-time *helped*; **not** counted in TNS.
- CSV compose `09/01/2026` + `02:30 PM` → `visit_anchor_date = 2026-09-01` even at a Chicago location (do not flip to Aug 31).
- CSV compose `09/01/2026` + `01:00 AM` at a Chicago location → still `2026-09-01` (the case that would fail if we always applied location TZ).
- Boundary: invoice on test day + 89 is in; test day + 90 is out.
- HTTP Chicago visit at `2026-08-31T23:30:00Z` (6:30 pm local Aug 31) buckets into **August**.
- Two HTTP locations (Chicago and Los Angeles) with visits straddling UTC midnight each bucket to their own local month.
- Repurchase cohort: a same-day HAID invoice is **not** a prior purchase.
- Null `location_id` on an HTTP write falls back to Central.
- Snapshot: a row at the previous `computation_version` is a miss.

Keep the mock-based unit tests for bind order and SQL shape (the MTD `financialCivilDateWindows.test.ts` style is fine for “this caller passes the civil window”). Extend [`vcpPlannerSnapshotReconciliation.test.ts`](apps/api/src/services/vcp/__tests__/vcpPlannerSnapshotReconciliation.test.ts) for the `test_date` rename.

## Done bar notes

- **API-only.** Response shapes unchanged. No `@quiver/types` change, no new route, no guard, no `packages/api-client`, no UI.
- No new PHI surface.
- After deploy, run `scripts/cd/run-precompute-task.sh` (or `pnpm --filter @quiver/api precompute:run`) before expecting snapshot hits — the version bump makes every existing slice a miss.
- MTD civil-date work has **already landed**. The remaining coordination is the `locationMonthWindow.ts` extraction, not a sequencing wait.

## Out of scope

- Invoice ingest, column maps, and `issued_at` semantics — already correct.
- Applying clinic zone to CSV `composeUtcAppointmentInstant` (file-feed successor).
- Per-location month-close zones (accepted tradeoff, ADR-0010).
- Dropping the `visit_anchor_at` indexes.
- Re-deriving every historical HTTP evening visit in the migration (they correct on next harvest or `--recompute-visit-dates`).
