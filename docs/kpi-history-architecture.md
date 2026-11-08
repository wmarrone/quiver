# KPI history

Audience: operators and developers reading the monthly KPI table. The page is `/kpi-history`. The reads are `GET /api/vcp/kpi-history` and `GET /api/vcp/kpi-history/scopes`.

The same four feature keys that open Metric definitions open this page: `vcp.calculator`, `vcp.planner`, `financial.dashboard.practice`, and `financial.dashboard.portfolio`. The response is practice totals. It is not a patient list, and the route does not require PHI access. A caller who cannot see patient details still receives the totals.

## What is stored

One row per organization, location, and calendar month in `rpt_org_location_monthly_kpi_snapshot`. The location id `-1` is the practice total. `0` is unattributed. A positive id is a location. Rows are updated in place. Closing a location does not delete its months.

Each row stores counts and cents for that month, plus the calculation version and the definition version. It does not store patient, visit, or invoice ids. On the practice total, `activeDatabasePracticeDistinct` is that practice's distinct active-patient count. A practice group or an organization adds those practice counts. An operating unit and a granted-location scope add the location counts instead.

Cohort membership is replaced only for the organization and month being written. Hours rows are updated in place. Neither path deletes a month outside the requested window.

The nightly cohort job writes the rows after it refreshes cohorts and hours. A version change recomputes every stored month back to the oldest row that is still on the old version. That window is not capped at 84 months. New history still stops at 84 months. The rebuild includes the cohort and hours work for that whole window. A later card can recompute KPI rows without rebuilding cohorts.

## Who is in a total

Membership is one call to the financial viewer tree: the caller's home organization, narrowed to the organization they are viewing. A practice with no open location and no stored month is left out of the total, the breakdown, and the scope list. A practice that still has stored months stays in after its last location closes. Deactivating the practice organization removes it from the read. The rows stay in the table.

A practice group in the scope list is a parent from that same tree that is still inside the view. A parent that sits above the view is not offered. That practice hangs on the organization total instead. A deeper practice group stays its own scope. It is not folded into the practice group you are viewing. When that viewed organization is itself a practice group, the organization total and that group's scope differ if a deeper group is some practice's nearest parent.

Switching into an organization uses the caller's home tree, narrowed to the organization on screen. It does not adopt that organization's stakeholder targets. A support-service organization has an empty page. A stakeholder source still sees the practices that source reaches. An investor can read history. The routes do not write.

Choosing any scope while viewing an organization that is not a practice requires `financial.dashboard.portfolio`. Holding `vcp.calculator` opens the page, including historical revenue.

## How a number is read

The reader adds the stored counts, then evaluates every KPI once. Rates are recomputed from the pooled counts. Existing-patient seen rate is solved again on the pooled inputs. It is not an average of the location rates. The three queue KPIs (upcoming opportunity visits, upcoming invoiced, and billing queue) are empty on a completed month. The open month overlays them from the live forecast, and that overlay is limited to the locations in the scope. Stored months are as fresh as the last nightly recompute. The three live-queue figures are as of the request.

A blank cell says why: the practices in the total are on different versions, the queue KPI is on a completed month, or there is no stored activity. Year over year compares the latest completed month with the same month a year earlier. Percent KPIs use percentage points. Other KPIs use the relative change.

A KPI whose definition, or an input it is derived from, is still pending shows “Not yet reflected in reported numbers.” The list comes from the definition graph.

Invoiced, collected, adjustments, draft payments, refunds, unverified delivered, and delivered cents are filled from the month queries in the nightly writer.

## Cost notes

The earliest-activity read and the unverified-delivered read live in the metrics service. Each invoice join filters `org_id` on the line and on the invoice.

The activity tables already have an organization-and-date index: `IX_cdr_visit_org_anchor_date_active` on `cdr_visit` (`org_id`, `visit_anchor_date`, `deactivated_at`), `IX_cdr_invoice_org_issued` on `cdr_invoice` (`org_id`, `issued_at`), `IX_cdr_line_item_org_delivered`, `IX_cdr_line_item_org_returned`, and `IX_cdr_line_item_org_exchanged` on `cdr_line_item`, `IX_cdr_payment_org_paid_at` on `cdr_payment`, `IX_cdr_adjustment_org_adjusted_at` on `cdr_adjustment`, and `IX_rpt_location_monthly_hours_org_year_month` on `rpt_location_monthly_hours`. No migration index was added.

The stale-version read filters `org_id` first, then `computation_version` and `definition_version`. The snapshot unique key is `UQ_rpt_kpi_snapshot_org_location_month` (`org_id`, `location_id`, `year`, `month`). This change does not add a version-column index.

Measured on the local test database `quiver_test` at `127.0.0.1:3307` on 8 November 2026. That database is not production-sized: `cdr_visit`, `cdr_invoice`, `cdr_line_item`, `cdr_payment`, and `cdr_adjustment` each had 0 rows, `rpt_location_monthly_hours` had 6, and `rpt_org_location_monthly_kpi_snapshot` had 0. A production row count is not available here, so these times are not a production backfill.

`EXPLAIN` on that database estimated 1 row per branch. The earliest-activity union finished in 2.3 ms. Each branch used an organization-prefix key (`UQ_*_org_ehr`, and the hours unique key). The date indexes were possible keys and were not chosen at this size. The unverified-delivered query finished in 0.4 ms: the line used its organization unique key and the invoice was `eq_ref` on the primary key. The stale-version read finished in 0.4 ms. It used `UQ_rpt_kpi_snapshot_org_location_month` (the `org_id` prefix) and a filesort. That empty-table plan does not decide whether a version-column index belongs on a production-sized snapshot table. A production-sized row count and wall time are still required before leaving the index out or adding it. The earliest-activity query stays on every nightly run; this measurement does not show a scan that needs to move to the first night of the month. Widening for a version change still reruns cohorts and hours for every stale month.

One `financialTreeForViewer` call, when the home org is the org on screen, reads the focus org, then one relationship query for each network it visits and one org read for each network or practice that query returns, then one stakeholder-edge query. Practices are leaves, so they add no relationship query of their own. A holding company, one network hop, and two practices is 7 queries. Slicing that tree to a descendant adds no queries. An 84-month first backfill gathers one month at a time. Each month is the cohort watermark check and the planner primitive helpers, about 19 statements, plus one distinct-patient query for the practice total. That is about 1,700 queries for one organization, once, newest month first. Wall time for that volume on a production-sized table was not measured. The same figure is the cost of a version bump that rewrites an 84-month history. A production-sized measurement is still required before a version-column index is added or left off.
