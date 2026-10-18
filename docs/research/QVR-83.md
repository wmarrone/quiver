# QVR-83 research brief

Research only. This page recommends. It does not change application code.

Mark split this out of QVR-79. This card is the definition registry: one source of truth for metric terms that VCP plan-tracking and the financial Practice and Portfolio dashboards (`/financial/practice`, `/financial/portfolio`) both use. The example term is "new patient." Acceptance criteria before planning, and divergence feedback, stay on QVR-79: `docs/research/QVR-79.md`.

This file is a research note. It is outside the operator-docs manifest (`apps/api/src/operatorDocs/manifest.ts` lines 5–6 require a deliberate entry). It is a live contract for neither product.

## 1. What exists today

There is no `packages/definitions`. The closest registry is two prose rows in `packages/types/src/vcp/facts.ts:11–25` (`VCP_FACT_DEFINITIONS`: new-patient count and repurchase opportunity count). Barrels re-export it (`packages/types/src/vcp/index.ts:3`, `packages/types/src/index.ts:1402`). The registry test only checks the two field names and the length (`packages/types/src/vcp/__tests__/facts.test.ts:6–7`). No service imports it.

Both products read MySQL through TypeORM. A search of application TypeScript finds no `duckdb` import. `docs/dev/engineering-standards.md:51` (R0.3) says not to add a datastore ahead of the volume that needs it. `planning/context/system-architecture.md:28` allows DuckDB only for a named case. That case is unused here. A MySQL-versus-DuckDB parity suite has nothing to compare. The replacement recommended below is a golden MySQL fixture plus TypeScript-versus-SQL parity tests.

### VCP already repeats its own rules

This is the strongest evidence for the registry, and it is inside VCP. The financial dashboards do not compute "new patient." A shared module across the two products comes after VCP stops copying these three rules.

**Excluded invoice statuses.** `EXCLUDED_INVOICE_STATUSES` is `['draft', 'canceled']` at `apps/api/src/services/vcp/vcpPlannerInvoiceWindow.ts:4`, applied on the QueryBuilder path at lines 32–33. Financial month-to-date, ledgers, opportunity visits, and worklists import that constant (for example `apps/api/src/services/financial/financialMonthToDateService.ts:29` and `:78`). Ten raw-SQL sites in seven VCP files type the same pair again:

- `vcpHearingTestEvents.ts:373`
- `vcpPlannerCloseRateActuals.ts:97`
- `vcpPlannerTnsActuals.ts:59`
- `vcpPlannerRepurchaseRateActuals.ts:76`
- `vcpPlannerNewPatientChannelActuals.ts:198`, `:323`, and `:456`
- `vcpPlannerOpportunisticTestingActuals.ts:128`
- `vcpPlannerVisitTimeActuals.ts:166` and `:181`

**Hearing-aid type code.** Seven service files hard-code `line.type_code = 'HAID'`:

- `vcpPlannerCloseRateActuals.ts:101`
- `vcpPlannerNewPatientChannelActuals.ts:202`, `:327`, and `:460`
- `vcpPlannerOpportunisticTestingActuals.ts:132`
- `vcpPlannerRepurchaseRateActuals.ts:80`
- `vcpPlannerTnsActuals.ts:63`
- `vcpPlannerVisitTimeActuals.ts:170` and `:186`
- `vcpHearingTestEvents.ts:367`

`vcpPlannerUnitActuals.ts:11` and `vcpPlannerAverageTransactionPriceActuals.ts:12` derive the same code from `PRODUCT_TYPE_BY_KEY.get('hearing_aid')`. The eighth hard-coded file is `apps/api/src/services/marketing/evaluateMatch.ts:96`, which compares `d.typeCode === 'HAID'` in TypeScript inside `liveHaidDevices` (a marketing candidate-device filter, lines 94–97). The integration fixture assigns `line.typeCode = 'HAID'` at `tests/integration/vcp/planner-civil-date.test.ts:480` as a synthetic row. That fixture is not the eighth definition. The proposed `haidSaleWithinWindow` helper covers the seven VCP SQL files and leaves `evaluateMatch.ts` out on purpose: that function does not decide a planner sale window. It should still read the code from `PRODUCT_TYPE_BY_KEY`, the same constant units and ATP already use, so the string is not a second definition.

**Sale within N of the test.** The HAID join with `DATE_ADD(..., INTERVAL ? DAY|MONTH)` is copied nine times: close rate (`vcpPlannerCloseRateActuals.ts:96`), channel (`vcpPlannerNewPatientChannelActuals.ts:197`, `:322`, `:455`), opportunistic (`vcpPlannerOpportunisticTestingActuals.ts:127`), repurchase (`vcpPlannerRepurchaseRateActuals.ts:75`), tested-not-sold (`vcpPlannerTnsActuals.ts:58`, `MONTH`), and visit time (`vcpPlannerVisitTimeActuals.ts:165` and `:180`). Eight of those joins bind `NEW_PATIENT_TIME_ON_DAYS` (90, `vcpVisitDuration.ts:3`). Tested-not-sold binds `TNS_SALE_FOLLOW_UP_MONTHS` (1, `vcpVisitDuration.ts:6`). Visit time also applies that 90-day span when it classifies a visit as inside the new-patient window (`vcpPlannerVisitTimeActuals.ts:148`), and that file binds the constant three times (`:252–254`).

What the two products do share, besides the status constant on the QueryBuilder path, is narrower:

- Unattributed location id `0` (`apps/api/src/services/vcp/vcpAttributedLocation.ts:5`), imported by the financial services.
- Hearing-test appointment keys `testing` and `test_and_fit` (`packages/types/src/quiverAppointmentTypes.ts:36–37`).
- `VcpOrgRollupService` (`financialMonthToDateService.ts:30`).

### VCP terms (MySQL)

Qualifying hearing test for cohorts and close rate is the union in `apps/api/src/services/vcp/vcpHearingTestEvents.ts:31–63`: an AUDG measure or a mapped `testing` / `test_and_fit` appointment, status in `completed`, `arrived`, or `ready` (`vcpPlannerActiveDatabaseActuals.ts:12`, aliased at `vcpHearingTestEvents.ts:7`). The filter requires `visit_anchor_at` (`:45` and `:61`). The select also projects `visit_anchor_date` (`:36` and `:52`). It does not require that date in the WHERE. Prose attribution is `docs/vcp-planner-data-and-attribution.md:64–84`.

| Term | Where the meaning is written | Where it is computed |
| --- | --- | --- |
| New patients (monthly cohort) | `packages/types/src/vcp/facts.ts:16–17`: first-ever hearing test at the practice falls in that month. Attribution: `docs/vcp-planner-data-and-attribution.md:73`. | `vcpPatientCohortQueries.ts:46–52` keeps events with no prior test (`patientIdsWithPriorHearingTest`, `vcpHearingTestEvents.ts:307–329`). Earliest event that month partitions by `patient_id` and orders `test_at`, then `visit_id` (`vcpHearingTestEvents.ts:156–159`). Stored as `cohort_type = 'new_patient'` (`RptOrgMonthlyCohortMember.ts:13–15`). |
| Available new patients (`availNew`) | `packages/types/src/archimedes/levers.ts:85–93`: "New private-pay opportunities" per month. | `hydrateFromPlannerActuals.ts:103–125` takes the cohort total and a TPA share from the channel query's lifetime-first counts, then sets `availNew` to the private share per month. |
| Close rate | `packages/types/src/api/vcpPlanner.ts:187–188`: HAID sale within 90 days of first test. Attribution: `docs/vcp-planner-data-and-attribution.md:77`. | `vcpPlannerCloseRateActuals.ts:63–101`: lifetime first test, partition `org_id, patient_id`, order `test_at`, `visit_id` (`:70–72`), window on `first_test_date` (`:76–86`), 90-day HAID join bound at `:114`. |
| New-patient channel / TPA close | `vcpPlanner.ts:189–202`: booked channel; unmapped and AUDG-only count as private. The same type counts the booked-versus-invoice crossover. | `vcpPlannerNewPatientChannelActuals.ts:109–137`: order `test_at`, `appointment_type_id`, `visit_id` (`:117–119`), then `payer_channel = 'tpa'` else private (`:134–137`). |
| ATP | `docs/vcp-planner-data-and-attribution.md:68`. Lever help: `levers.ts:118–126`. | `vcpPlannerAverageTransactionPriceActuals.ts:43–74`: HAID line and a positive total. Private ATP excludes managed care (`vcpManagedCare.ts:8–18`). Hydration prefers the private figure (`hydrateFromPlannerActuals.ts:143–148`). |
| Revenue | `docs/vcp-planner-data-and-attribution.md:66`. | `vcpPlannerRevenueActuals.ts:63–66`: `YEAR`/`MONTH` of `issued_at`, sum of invoice header `total_amount_cents`. The header sum does not read lines, so a deactivated line stays in the total. Modeled projection revenue is `simulate.ts:135–136`. |
| HA units | `docs/vcp-planner-data-and-attribution.md:67`. | `vcpPlannerUnitActuals.ts:38–57`: sum of HAID quantity, type code from `PRODUCT_TYPE_BY_KEY`. TPA units use the managed-care predicate. |
| Show rate | `docs/vcp-planner-data-and-attribution.md:92–96`. | Scheduled: mapped types, statuses include `no_show` (`vcpHearingTestEvents.ts:9–16` and `:245–293`). Kept: `completed`, `arrived`, `ready` (`:183–231`). The comments at `:183` and `:245` say "UTC month." The filters use `visit_anchor_date` (`:223–224` and `:285–286`). Rate helper: `vcpPlannerPatientOpportunityActuals.ts:26–33`. |
| Appointment outcomes | `docs/vcp-planner-data-and-attribution.md:100–105`: appointment grain. The page says these totals will not reconcile with show rate. | Same lines. That split is written down as expected. |
| Tested-not-sold | `vcpPlanner.ts:215–216`: no HAID sale within one calendar month. | `vcpPlannerTnsActuals.ts:50–63`, bound to `TNS_SALE_FOLLOW_UP_MONTHS`. |
| Repurchase | `facts.ts:22–24` and `REPURCHASE_LOOKBACK_YEARS` at `vcpHearingTestEvents.ts:346`. Rate: `vcpPlanner.ts:213`. | 90-day HAID window (`vcpPlannerRepurchaseRateActuals.ts:75` and `:93`). Hydration divides that window percent by the month count (`hydrateFromPlannerActuals.ts:162–165`). |
| Opportunistic close | `vcpPlanner.ts:175–186` and `docs/vcp-planner-data-and-attribution.md:107–111`. | 90-day constant `NEW_PATIENT_TIME_ON_DAYS` (`vcpVisitDuration.ts:3`), join at `vcpPlannerOpportunisticTestingActuals.ts:127`. |
| Active database and decline | `docs/vcp-planner-data-and-attribution.md:80–81`. | Statuses at `vcpPlannerActiveDatabaseActuals.ts:12`. |
| Planner month | `packages/types/src/timeZones.ts:35` is `America/Chicago`. `packages/types/src/vcp/planMonths.ts:81–88` says that zone is the completion boundary. | `vcpTrailingWindow.ts:44–65` closes the trailing window on the previous completed month in that zone. `docs/adr/0010-vcp-civil-date-axis.md:24–25` records the same boundary. |

`issued_at` is a civil date stored at UTC midnight (`docs/adr/0010-vcp-civil-date-axis.md:13` and `docs/financial-month-to-date-architecture.md:27`). `YEAR`/`MONTH(issued_at)` therefore buckets a sale into that civil month. Central time decides which of those months count as complete (`vcpTrailingWindow.ts:44–56`). Those are two fields on a registry entry: a bucket date and a completion clock.

Follow-up windows compare `issued_at` to the civil test date. `docs/adr/0010-vcp-civil-date-axis.md:29–30` says a sale on the civil day of the test counts, day 89 of a 90-day window counts, and day 90 does not. `docs/vcp-planner-data-and-attribution.md:57` says a same-day sale counts toward close rate, channel close, repurchase close, opportunistic close, and visit-time helped, and does not count as tested-not-sold. The next sentence calls "the 90-day window" the test day through day 89. It does not state a tested-not-sold length of its own.

### Financial Practice and Portfolio terms (MySQL)

The contract is `docs/financial-month-to-date-architecture.md`. Operations prose is `docs/financial-month-to-date-operations.md`. A search of `apps/api/src/services/financial` finds no new-patient, close-rate, ATP, show-rate, or tested-not-sold computation. `docs/financial-month-to-date-architecture.md:11` says the dashboards are money-only. `packages/types/src/featureCatalog.ts:238–248` describes the feature keys as month-to-date invoiced, delivered, and collected. UI help for the three headline cards is `apps/web/src/components/financial/FinancialKpiHelp.tsx`. Windows are per location time zone, with `America/Chicago` when the zone is null (`docs/financial-month-to-date-architecture.md:27`).

| Term | Contract | Computation cited here |
| --- | --- | --- |
| Invoiced | Architecture lines 33–35: sum of line `total_amount_cents` on the parent invoice's `issued_at`, civil through as-of. | `financialMonthToDateService.ts:386–399`: active lines only (`line.deactivatedAt IS NULL` at `:398`). |
| Delivered | Architecture lines 48–61. Device codes `HAID`, `ACC`, `SUP`, `COIM`: `packages/types/src/api/financialDashboard.ts:17–18`. | The architecture page is the contract. This brief did not re-walk every branch of the SQL. |
| Collected, draft-sale payments, refunds, adjustments | Architecture lines 36–39. | Adjustments use `adjusted_at` (`financialMonthToDateService.ts:416–418`). |
| Net delivered | Architecture lines 133–135: `deliveredCents + adjustmentCents`, derived in the UI. | Same lines. |
| Remaining opportunity visits | Architecture line 69. | `financialForecastOpportunity.ts:4–47`. |
| Upcoming invoiced | Architecture line 70. | Same line. |
| Billing queue | Architecture line 71. Status list: `financialDashboard.ts:24`. | Same lines. |
| Stuck appointments | Architecture line 86. Status list: `financialDashboard.ts:25–30`. | Same lines. |

`docs/financial-month-to-date-architecture.md:137–138` says the planner aggregates completed months in Central time and this view aggregates an in-progress month in each location's zone. `docs/financial-month-to-date-operations.md:49` says the planner looks at finished months in UTC from a nightly snapshot. "Finished months" matches the completion clock. "In UTC" matches the civil `issued_at` bucket, and it does not match the Central completion boundary in `planMonths.ts:83–88`.

### Duplicate or conflicting definitions

1. **Tested-not-sold and close rate use different sale windows on overlapping patients.** Tested-not-sold is one calendar month in code and in the type (`vcpVisitDuration.ts:6`, `vcpPlannerTnsActuals.ts:58`, `vcpPlanner.ts:215–216`). Close rate, repurchase, and opportunistic close are 90 days (`vcpVisitDuration.ts:3`, `vcpPlannerCloseRateActuals.ts:96`). A patient with a HAID sale after one calendar month and inside 90 days is a closer and tested-not-sold. `docs/vcp-planner-data-and-attribution.md:57` says a same-day sale does not count as tested-not-sold, then defines "the 90-day window" for the metrics that sentence lists. `docs/adr/0010-vcp-civil-date-axis.md:11` describes the old same-day bug, including tested-not-sold running high. Line 30 states the 90-day civil rule for the decision and does not name tested-not-sold. The docs are ambiguous. They do not give tested-not-sold its own 90-day length. The conflict to choose is the two code rules.

2. **New-patient membership is one set, with three attribution paths.** For a trailing window, the monthly cohort (`vcpPatientCohortQueries.ts:46–52` plus `patientIdsWithPriorHearingTest` at `vcpHearingTestEvents.ts:307–329`) and the close-rate denominator (`vcpPlannerCloseRateActuals.ts:76–86`) both select patients whose first test falls in the window and who have no earlier test. What differs is the tie-break and therefore the location (`ORDER BY` at `vcpHearingTestEvents.ts:156–159` versus `vcpPlannerCloseRateActuals.ts:70–72` versus `vcpPlannerNewPatientChannelActuals.ts:117–119`), the partition (`patient_id` at `vcpHearingTestEvents.ts:157` versus `org_id, patient_id` at `vcpPlannerCloseRateActuals.ts:71`), and a live read versus the materialized cohort table. MySQL sorts NULL before other values in ascending order. On a same-timestamp tie, the channel query's `appointment_type_id ASC` (`vcpPlannerNewPatientChannelActuals.ts:117–119`) lets an AUDG-only visit with a null appointment type win, and the CASE at `:134–137` counts that winner as private. The mix that changes the number people see is `hydrateFromPlannerActuals.ts:107–125`: `availNew` is the cohort total times a TPA share taken from the channel query's lifetime-first counts. A golden assertion is: cohort `newPatientCount` equals close-rate `newPatientCount` for the same window, and the test fails if either membership drifts. The financial dashboards do not compute this term.

3. **Revenue versus invoiced has a bucket date, a completion clock, and a dollar-sum gap.** VCP revenue buckets by `YEAR`/`MONTH(issued_at)` (`vcpPlannerRevenueActuals.ts:63–66`) and sums the invoice header. That civil month is the same month a financial invoice's `issued_at` falls in (`docs/financial-month-to-date-architecture.md:33–35`). Central time only decides which month is complete (`vcpTrailingWindow.ts:44–56`). Financial invoiced sums active line cents through as-of (`financialMonthToDateService.ts:396–399`). A deactivated line drops out of invoiced and stays inside the VCP header total. The operations sentence (`docs/financial-month-to-date-operations.md:49`) is half-right: finished months are the completion clock; "UTC" names the bucket of a UTC-midnight civil stamp, and it misses the Central completion boundary.

4. **"Opportunity" and show rate versus the financial visit list.** VCP show rate is distinct patients with a mapped testing appointment (`vcpHearingTestEvents.ts:245–293`), including `no_show` (`:9–16`). That query does not use the AUDG branch of the hearing-test union (`:31–47`). Kept status is `completed`, `arrived`, `ready`. Financial remaining opportunity visits are visit rows, include future appointments, and match `is_opportunity = true` or a mapped testing type, while dropping `canceled` and `rescheduled` (`financialForecastOpportunity.ts:24–34`; architecture line 69). Appointment-level VCP outcomes are a third grain (`docs/vcp-planner-data-and-attribution.md:100–105`). Stuck appointments use another status list (`financialDashboard.ts:25–30`). The TypeScript predicate and the query helper are two copies of one rule (`financialForecastOpportunity.ts:29–47`). The test that claims they stay together reads the service source (`financialForecastOpportunity.test.ts:92–99`).

5. **Booked channel versus invoice managed care is already measured. The projection mixes the two axes.** `bookedTpaSoldPrivateCountActual` and `bookedPrivateSoldTpaCountActual` (`vcpPlanner.ts:199–202`) count closers whose booked `payer_channel` and whose invoice managed-care flag disagree. Unmapped and AUDG-only tests count as private (`vcpPlannerNewPatientChannelActuals.ts:100–102` and `:134–137`). Managed care is `managed_care_plan` on the invoice or a payment (`vcpManagedCare.ts:8–18`). The open problem is hydration: `availNew` and `tpaNew` split on booked channel (`hydrateFromPlannerActuals.ts:103–125`), while ATP uses the private managed-care figure (`:143–148`). HA units are HAID quantity (`vcpPlannerUnitActuals.ts:57`). Financial delivered device dollars include `HAID`, `ACC`, `SUP`, and `COIM` (`financialDashboard.ts:17–18`).

A further split: repurchase rate in the type is a window percent (`vcpPlanner.ts:213`), and hydration stores that percent divided by the month count (`hydrateFromPlannerActuals.ts:162–165`). Show-rate comments say "UTC month" while the SQL filters `visit_anchor_date` (`vcpHearingTestEvents.ts:183` and `:245`).

## 2. Endpoints, DB tables, permissions

### VCP and Archimedes

Mounted at `apps/api/src/app.ts:395` and `:397`.

| Method and path | Guard |
| --- | --- |
| `GET /api/vcp/planner/actuals` | `vcp.planner` (`apps/api/src/routes/vcp.ts:9–11`) |
| Plan list, create, read, patch, delete, groups, units, project, revisions | `vcp.calculator` or `vcp.planner` (`vcp.ts:13–35`) |
| `POST /api/vcp/plans/from-breakout`, `POST /api/vcp/plans/:slug/refresh-from-actuals` | `vcp.planner` (`vcp.ts:17` and `:30`) |
| `GET /api/archimedes/meta`, `POST /api/archimedes/simulate` | `vcp.calculator` or `vcp.planner` (`apps/api/src/routes/archimedes.ts:10–11`) |
| `GET /api/archimedes/planner/hydrate`, `GET /api/archimedes/planner/breakout`, `POST /api/archimedes/planner/simulate` | `vcp.planner` (`archimedes.ts:12–14`) |

Feature keys: `packages/types/src/featureCatalog.ts:211–222`. Web routes `/vcp/planner` and `/vcp/plans` use the same keys (`apps/web/src/App.tsx:140–148`).

Planner actuals use the same nonclinical-scope gate as the financial controller (`assertNonclinicalAccess` at `financialDashboardController.ts:59`; architecture line 99). Membership `none` is 403 even when the feature key is granted.

Tables: `cdr_visit`, `cdr_patient_measure`, `cdr_appointment_type`, `cdr_invoice`, `cdr_line_item`, `cdr_payment`, `cdr_fee_mapping`, `rpt_org_monthly_cohort_member`, `rpt_org_monthly_cohort_materialized` (cohort enum in `apps/api/src/migrations/1745645100029-RptOrgMonthlyPatientCohorts.ts:28`). Cohort rows store `patient_id` (`RptOrgMonthlyCohortMember.ts:15–18`).

### Financial Practice and Portfolio

Mounted at `apps/api/src/app.ts:396`. Router: `apps/api/src/routes/financialDashboard.ts:22–36`.

| Surface | Web | API | Guards |
| --- | --- | --- | --- |
| Practice money and forecast | `/financial/practice` (`App.tsx:149–150`) | `GET /api/financial/practice/month-to-date`, `GET .../forecast` | `financial.dashboard.practice` |
| Portfolio money and forecast | `/financial/portfolio` (`App.tsx:162–166`) | `GET /api/financial/portfolio/month-to-date`, `GET .../forecast` | `financial.dashboard.portfolio` |
| Ledgers | `/financial/{practice\|portfolio}/:metric` behind `RequirePhiAccess` (`App.tsx:151–160` and `:167–176`) | `GET /api/financial/{view}/ledger` | feature key and `requirePhiAccess()` (`financialDashboard.ts:24`, `:29`, and `:35`) |
| Opportunity visit list | `/financial/{view}/opportunity-visits` | `GET /api/financial/{view}/opportunity-visits` | feature key and `requirePhiAccess()` (`financialDashboard.ts:30` and `:36`) |
| Triage worklists | `/operational/triage-worklists` (architecture lines 79–81) | `GET /api/financial/{view}/worklist` | feature key and `requirePhiAccess()` (`financialDashboard.ts:28` and `:34`) |

Every financial handler calls `assertNonclinicalAccess` (`financialDashboardController.ts:57–60`). Scope query params are `locationId`, `operatingUnitSlug`, `tagSlug`, and `practiceSlug` (`packages/types/src/api/financialDashboard.ts:32–38`). Architecture lines 93–99: unit grants prune location dollars before the fold; unattributed location `0` is included on an unrestricted read.

Ledger kinds: `invoiced`, `delivered`, `collected`, `draft-payments`, `refunds`, `billing-queue`, `upcoming-invoiced` (architecture lines 119–125). PHI reads audit as `financial_dashboard.ledger.read`, `financial_dashboard.opportunity_visits.read`, and `financial_dashboard.worklist.read` (architecture lines 69, 81, and 129).

Tables named by the metric contract: `cdr_invoice`, `cdr_line_item`, `cdr_payment`, `cdr_adjustment`, `cdr_visit`, and `cdr_appointment_type` (architecture lines 33–40, 48–61, and 69). Freshness reads `org_ehr_connection.last_sync_at` and the latest consumed sale / line-item inbound file (architecture lines 141–143).

The money responses are aggregates. The ledger, opportunity-visit list, and worklists return patient-linked rows and require `requirePhiAccess()`. Changing an inclusion predicate changes which of those rows a caller can open.

## 3. Related tests and gaps

The definition pin that runs on real MySQL is `tests/integration/vcp/planner-civil-date.test.ts`. CI's `integration` job runs `pnpm test:integration` (`.github/workflows/ci-pr.yml:31–79`) against MySQL 8.4 (line 37). `apps/api/vitest.integration.config.ts:49–51` includes `tests/integration/**/*.test.ts`. The case at `planner-civil-date.test.ts:81–210` calls close rate, channel, repurchase, opportunistic testing, visit time, and tested-not-sold on that database. Close rate is pinned at the 90-day boundary: same-day and day-89 sales count, and the test name at line 81 says so. Tested-not-sold is asserted only for the Chicago location, and only that a same-day sale yields 0 (`:176–180`). That assertion matches both a one-month window and a 90-day window. Neither boundary is pinned for tested-not-sold.

`apps/api/src/services/vcp/__tests__/vcpPlannerTnsActuals.test.ts:33–56` mocks `dataSource.query`, expects the returned count the mock was given, and asserts the SQL contains `INTERVAL ? MONTH` and that the last bind equals `TNS_SALE_FOLLOW_UP_MONTHS` (`:51–56`). That is an implementation lock of the kind R10.2 warns about (`engineering-standards.md:387–392`). It does not execute the window.

`apps/api/src/services/financial/__tests__/financialForecastOpportunity.test.ts:92–99` reads `financialMonthToDateService.ts` as text and expects the string `applyFinancialForecastOpportunityWhere`. It does not run the TypeScript predicate and the SQL against the same rows.

Financial denial and guard tests exist at `apps/api/src/__tests__/routes/financialDashboard.denial.test.ts` and `financialDashboard.guards.test.ts`. Service tests under `apps/api/src/services/financial/__tests__/` cover windows, rollup, forecast opportunity, and scoped access. They do not compare a total to a VCP total. Web smoke tests under `apps/web/src/__tests__/vcp/` and `apps/web/src/__tests__/financial/` render labels and routes.

Gaps:

- `planner-civil-date.test.ts` is the VCP half of a golden fixture. It has no financial leg, and it does not assert cohort `newPatientCount` equals close-rate `newPatientCount`.
- There is no TypeScript-versus-SQL parity test that executes both copies of a rule. The forecast check greps source. The tested-not-sold unit test greps SQL text from a mock.
- DuckDB is not a gap to fill. No application import exists (section 1).

## 4. Risks

**Definitions that control access or filtering (BH-79-9).** The financial opportunity predicate decides which visits appear on a PHI list (`financialForecastOpportunity.ts:29–34`, route at `financialDashboard.ts:30`). Stuck-appointment statuses decide the worklist (`financialDashboard.ts:25–30`, architecture line 86). Hearing-test keys and visit statuses decide who enters a cohort (`vcpHearingTestEvents.ts:7–16` and `:31–63`). Nonclinical scope and unit grants decide which locations' dollars are summed (`financialDashboardController.ts:59`, architecture lines 93–99). Unattributed location `0` is included on an unrestricted read (`vcpAttributedLocation.ts:5`, architecture lines 93–95). A registry may describe these predicates. If an entry also drives them at runtime, it is code: same review, same tests, and no runtime config or database path that changes them outside a pull request. Hiding a link is not the control (architecture lines 69 and 89). Any change to one of these gets security review in the same pull request and a denial or scope test that would catch the change.

Recommended controls from the security review:

1. A behavior-preserving dedupe of the status lists and the `'HAID'` literals still gets security review in the same pull request. It needs a parity test (same rows before and after) and a cohort-entry scope test that fails if a status is added or dropped. That pull request does not change the list contents. `evaluateMatch.ts:96` is the constant swap described in section 1 (`PRODUCT_TYPE_BY_KEY`), not a member of the sale-window helper.
2. The financial leg of the MySQL golden test uses only synthetic fixtures on the throwaway CI MySQL (`ci-pr.yml:36–47`, R10.7 at `engineering-standards.md:416–417`). The fixture is security-reviewed. The test asserts that PHI-gated queries still refuse callers without PHI access.
3. Moving location-`0` inclusion and nonclinical pruning into a neutral module is access-affecting. It needs a parity test, a scope test, and security review in that pull request.
4. The TypeScript-versus-SQL parity test for the forecast opportunity rule is paired with a scope test: no rows outside the caller's org and locations, and callers without PHI access are refused (`financialDashboard.ts:30` and `:36`).

**PHI in entries and fixtures.** Cohort membership stores `patient_id` (`RptOrgMonthlyCohortMember.ts:15–18`). Entries and golden fixtures carry no PHI, no example patient data, and no real practice or clinic identifiers. Fixtures use synthetic ids and amounts (R10.7, `engineering-standards.md:416–417`; QVR-69's plan states the same limit at `.cursor/plans/qvr_69_audiogram_parser_66a.plan.md:35`). They also carry no account ids, hosts, key ARNs, or secrets. This brief follows that limit.

**Recomputing history is a production write.** ADR-0010 bumps `computation_version` so a pre-change planner slice misses (`docs/adr/0010-vcp-civil-date-axis.md:26`). Financial month-to-date reads live rows (architecture lines 137–138). Recomputing `rpt_org_monthly_cohort_member` after a definition change rewrites a table that stores `patient_id`. The security review treats that write like the existing backfill pattern: dry run first, a real operator, an audited summary with no patient data, and an explicit go-ahead before the write. Choosing pin versus recompute is still open (section 6).

**Registry text is data.** Agents treat an entry as term, formula, owner, date, clock, and grain. Build orders come from the card and the plan the spec owner approved. An entry written as imperative instructions fails review. The same rule for card text, plan prose, and vendor payloads is on QVR-79.

**A wrong month boundary moves PHI rows.** Each entry names a bucket date and a completion clock (section 1, conflict 3). A wrong boundary changes which rows land on a ledger or worklist. When the entry gates a PHI list, BH-79-9 applies.

## 5. Recommended scope

Recommended. Mark still decides the metric meanings.

**Must, on this card.**

- A registry whose first implementation step de-duplicates VCP before any cross-product module. One status constant used by the raw SQL, and one `haidSaleWithinWindow` helper for the nine joins. That helper leaves `evaluateMatch.ts:96` out on purpose (section 1). That file still replaces its `'HAID'` literal with `PRODUCT_TYPE_BY_KEY`. The pull request is behavior-preserving and follows section 4 item 1 (security review, parity test, cohort-entry scope test, list contents unchanged).
- Each entry has an owner, an effective date, dependents (routes, docs, tests), a bucket date, a completion clock, and a grain. Generated prose replaces the sentences that disagree, in `docs/vcp-planner-data-and-attribution.md` and `docs/financial-month-to-date-architecture.md`. This research page stays out of operator-docs.
- Tests: extend `planner-civil-date.test.ts` with a financial leg on synthetic rows in CI MySQL (section 4 item 2), assert cohort `newPatientCount` equals close-rate `newPatientCount` for the same window, and add a TypeScript-versus-SQL parity test wherever a rule exists twice. The forecast pair is `isFinancialForecastOpportunity` and `applyFinancialForecastOpportunityWhere` (`financialForecastOpportunity.ts:29–47`), with the scope test in section 4 item 4. The current grep at `financialForecastOpportunity.test.ts:92–99` does not satisfy that.
- DuckDB adapters stay out. No application import exists, and R0.3 (`engineering-standards.md:51`) applies. The withdrawn parity idea is replaced by the MySQL golden fixture and the TypeScript-versus-SQL tests above.
- Meaning can be proposed by a domain owner. Entries that control access or filtering still get security review and a denial or scope test (BH-79-9), plus the code owner's merge. The bot-identity prerequisite that makes that approval mean a human owner is QVR-79 (`.github/CODEOWNERS:5` names the owner; `infra/envs/prod/README.md:196` is the ruleset and the bypass).

**Could, after the VCP copies are one helper and the conflicts in section 1 have an owner.**

- A module both products import, starting from the five conflicts, not from a 10–15 metric dump. The financial dashboards do not compute "new patient," close rate, ATP, show rate, tested-not-sold, or HA units, so pointing both UIs at one module is a product change.
- Moving location `0` or nonclinical pruning into that module only with the parity test, scope test, and security review in section 4 item 3.

**Out.**

- Acceptance criteria, divergence feedback, plan-versus-diff CI, and the bot-identity move. Those are QVR-79.
- Recomputing history in the same pull request as a wording change. It stays a separate, gated production write (section 4).
- A runtime config or database row that changes a filter outside a pull request.

## 6. Open questions

The code does not answer these.

1. When a definition changes, do stored planner months stay as reported until someone recomputes, or do they move? ADR-0010 versions snapshots and then expects precompute (`docs/adr/0010-vcp-civil-date-axis.md:26` and `:40`). Financial month-to-date has no snapshot to pin (architecture lines 137–138). A recompute of cohort rows is a production write over a `patient_id` table (section 4).
2. Who approves a change in meaning? The security review's recommendation is: a domain owner may approve meaning, and any entry that controls access or filtering still needs security review plus the code owner's merge. The repo names one owner for every path (`.github/CODEOWNERS:5`) and does not name a finance or clinical owner.
3. For tested-not-sold, which code rule is the intended one: one calendar month (`vcpVisitDuration.ts:6`, `vcpPlanner.ts:215–216`) or the 90 days used by close rate (`vcpVisitDuration.ts:3`)? A sale inside 90 days and outside one month is both a closer and tested-not-sold. The attribution page and ADR-0010 are ambiguous (section 1). They do not state a third length. The MySQL test pins same-day tested-not-sold at 0 and does not pin either boundary (`planner-civil-date.test.ts:176–180`).
4. New-patient membership for a window is one set (section 1, conflict 2). The open mix is `availNew`: the cohort total times a TPA share taken from the channel query (`hydrateFromPlannerActuals.ts:107–125`). Should the golden test lock cohort count equal to close-rate count, and should the channel tie-break (NULL appointment type wins and counts private) stay? The financial screens do not show the phrase. The registry can still start from terms both screens already display (invoiced versus revenue, opportunity, device dollars versus HA units) after VCP's own copies are gone.
5. Operators currently read one sentence that says planner months are finished and in UTC (`docs/financial-month-to-date-operations.md:49`). Bucket date and completion clock are different (`vcpPlannerRevenueActuals.ts:63–64`, `vcpTrailingWindow.ts:44–56`). Should both be named on the operations page?
6. On a same-timestamp tie, close rate orders by `visit_id` (`vcpPlannerCloseRateActuals.ts:70–72`) and the channel split orders by `appointment_type_id`, then `visit_id` (`vcpPlannerNewPatientChannelActuals.ts:117–119`). The brief cannot tell whether that difference was deliberate. It does change which visit wins, and therefore private versus TPA, when the appointment type is null.
