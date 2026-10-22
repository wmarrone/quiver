# Financial month-to-date — architecture

Audience: operators and developers implementing the practice and portfolio financial dashboards. This page is the live contract for metric definitions, date bases, delivered classification, and guards.

Related: [Financial month-to-date — operations](./financial-month-to-date-operations.md) (plain-language meanings and worklists). Location rollup and scoped access are the same axis as [VCP Planner — data sources and attribution](./vcp-planner-data-and-attribution.md); the two pages do not dollar-tie-out.

---

## Surfaces

Two feature keys, two API prefixes. The financial dashboards are money-only (KPIs, location rollup, forecast). Patient worklists live on a separate Operational page and must not be fetched from the dashboard.

| Shell route                                                                                                                                                 | Feature key                                                 | API prefix                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------ |
| `/financial/practice`                                                                                                                                       | `financial.dashboard.practice`                              | `/api/financial/practice`                  |
| `/financial/portfolio`                                                                                                                                      | `financial.dashboard.portfolio`                             | `/api/financial/portfolio`                 |
| `/operational/triage-worklists`                                                                                                                             | same key as the shell dashboard (`practice` or `portfolio`) | `/api/financial/{view}/worklist`           |
| `/financial/practice/invoiced` (and `delivered` / `collected` / `draft-payments` / `refunds` / `billing-queue` / `upcoming-invoiced`; same under portfolio) | same key as the shell dashboard **and** `requirePhiAccess`  | `/api/financial/{view}/ledger`             |
| `/financial/practice/opportunity-visits` (same under portfolio)                                                                                             | same key as the shell dashboard **and** `requirePhiAccess`  | `/api/financial/{view}/opportunity-visits` |

Public handles are opaque slugs. Numeric location ids appear only as the existing mutually exclusive scope query (`locationId`, `operatingUnitSlug`, `tagSlug`, `practiceSlug`) used by VCP planner actuals and the portfolio dashboard. `practiceSlug` is a member practice in the hat rollup. A Network user stays on `/financial/portfolio?practiceSlug=…` and does **not** acquire `/financial/practice`. Out-of-hat slugs are 404. Unrestricted membership loads that practice’s catalog (including its unattributed bucket). Unit-scoped membership intersects granted locations with that practice only.

---

## Metric date bases

The location IANA time zone chooses **which calendar month** and **what “today” is**. Unattributed rows and locations with a null time zone use `America/Chicago`. Suno civil stamps (`issued_at`, `paid_at`, `adjusted_at`, `delivered_at`) are stored as UTC midnight of that calendar day. Month-to-date for those columns is the UTC calendar date from local month-day-1 through the local as-of day, not the Chicago wall-clock of midnight UTC. Visit `scheduled_at` stays a real timestamp and uses the location-TZ instant month.

Draft and canceled invoices (`EXCLUDED_INVOICE_STATUSES`) and any `deactivated_at` row are omitted from the **three headline cards** (Invoiced, Delivered, Collected) and from Adjustments. **Draft-sale payments** is the named exception: inbound cash on invoices whose **current** status is `draft` is a Collected-card subtotal, not folded into `collectedCents`. Canceled-sale cash is not a subtotal. Reporting hours do not define this month. KPI cards are **through as-of**; later-this-month invoices sit on Forecast. Later-this-month deliveries, payments, and adjustments leave the cards and are not forecasted.

HTTP harvest may write `delivered_at` as an offset datetime (`parseIsoDateTime`). The civil fold still uses that instant’s **UTC** calendar date. File-feed civil dates stay UTC midnight.

| Metric                  | What is summed                                                                                                                                                                                                                                                                                                                                                                                                             | Date column                                                                                                                          | Window                                                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| **Invoiced**            | `cdr_line_item.total_amount_cents`                                                                                                                                                                                                                                                                                                                                                                                         | Parent invoice `issued_at` (Suno service date / `sale_service_date` / CSV Service Date). There is no separate `service_date` column. | UTC civil through as-of                                                                                                             |
| **Collected**           | `cdr_payment.amount_cents` signed by `billingTransactionSignedCents` (`payment` and `credit_payment` positive, `refund` negative) on live invoices (null invoice, or not draft/canceled). The live `SUM` uses `billingTransactionSignedCentsSql` so the helper and the query cannot drift; unknown types are 0 in the aggregate. Draft-sale inbound cash is not in this total.                                             | Payment `paid_at`. Location is `COALESCE(payment.location_id, invoice.location_id)`.                                                 | UTC civil through as-of                                                                                                             |
| **Draft-sale payments** | Inbound `payment` / `credit_payment` only, on invoices whose **current** `status = 'draft'` (not deactivated). Not refunds. Not canceled. Not the undelivered-devices worklist. Lives on `totals.draftPaymentsCents` only — no location column, no `daily` series. Same payment scan as Collected (CASE SUM), same civil window. When the sale leaves draft, those `paid_at` dollars leave this total and enter Collected. | Payment `paid_at`                                                                                                                    | UTC civil through as-of                                                                                                             |
| **Refunds**             | Positive outflow (`ABS` of `transaction_type = 'refund'`) in the **same invoice filter as Collected**. These dollars are already subtracted from the Collected headline. Lives on `totals.refundsCents` only.                                                                                                                                                                                                              | Payment `paid_at`                                                                                                                    | UTC civil through as-of                                                                                                             |
| **Adjustments**         | `cdr_adjustment.amount_cents` as stored                                                                                                                                                                                                                                                                                                                                                                                    | `adjusted_at`. Reported as its own total, not folded into collected cash.                                                            | UTC civil through as-of                                                                                                             |
| **Delivered**           | Line `total_amount_cents` whose _delivery_ lands in the month                                                                                                                                                                                                                                                                                                                                                              | Per the classification below — **not** always `issued_at`.                                                                           | Devices and unverified: UTC civil through as-of. Completed-visit services: location-TZ month and before local end of the as-of day. |

Invoiced and delivered therefore do not reconcile within a month: a device invoiced in August and delivered in September is August invoiced dollars and September delivered revenue.

Closest Suno Payments-report comparison (gross Payment rows): `collectedCents + refundsCents + draftPaymentsCents`. Remaining difference is billing-file lag (payments are CSV-only) and, rarely, canceled-sale cash. The Collected / Draft-sale split is live invoice status, not status-when-paid.

---

## Delivered classification

Classification is by `cdr_line_item.type_code`, not the vendor `item_type` label.

**Device branch** (`HAID`, `ACC`, `SUP`, `COIM`): if `delivered_at` is set, the line is delivered on that UTC civil day through as-of; otherwise it is not delivered (worklist 1 when also invoiced this month).

**Non-device** (`SVC`, `FEE`, and unknown `type_code`):

- Invoice linked to a visit with `cdr_visit.status = 'completed'` — delivered on the visit’s `scheduled_at` when that instant is in the location-TZ month and before local end of the as-of day. Do not use `ended_at` or `visit_anchor_at`. Do not treat `arrived` or `ready` as complete (`ACTIVE_DATABASE_VISIT_STATUSES` is the wrong set).
- Invoice linked to a visit that is not completed — not delivered.
- No visit, and `issued_at` is a UTC civil day through as-of — delivered, unverified (own subtotal under Delivered). The unverified WHERE and SELECT CASE stay in lockstep on that civil window; do not cap unverified with `issued_at <= :asOf` (an as-of instant can still be the previous local day).
- No visit, and `issued_at` is after as-of — pending, not delivered.

The candidate set for Delivered is every active non-draft line whose _delivery_ lands in the through-as-of window, regardless of invoice month. The dashboard sums that set in SQL per location: device `delivered_at`, completed-visit `scheduled_at`, unverified `issued_at`. Device and unverified days fold on the UTC civil date; service days fold on the location wall date. There is no parallel in-process classifier on the request path. The query does not select `ended_at` or `visit_anchor_at`.

---

## Forecast

Money and counts only; no patient rows; no `requirePhiAccess`.

1. **Upcoming opportunity visits** — include when Suno `cdr_visit.is_opportunity === true` **or** the visit is a testing appointment: its appointment type is VCP-mapped `testing` / `test_and_fit` (`testingAppointmentTypeSql` in `@quiver/definitions`, the same rule VCP show rate and appointment outcomes use). A `false` or null flag is not authoritative and does not exclude a mapped testing type. Omit `canceled` and `rescheduled`; keep `draft` and the other live statuses. `scheduled_at` still in this location-TZ month and not yet elapsed (`scheduled_at >= asOf`). The forecast card groups **by location only** (visit count and attached invoiced cents) — not by day. This is not the VCP patient-opportunity cohort (no earliest-test, AUDG, or new-vs-repurchase filter). When `canAccessPhi` is true, **View appointments** opens `GET /api/financial/{view}/opportunity-visits` (same inclusion rule, server-side paging, visit slug as the public handle; the UI shows Suno `ehrId`). Each read emits `req.audit.log` with action `financial_dashboard.opportunity_visits.read`. No names or amounts in `details`. Hiding the link is not the authorization control.
2. **Upcoming invoiced** — invoices whose `issued_at` UTC civil day is after as-of and still in this location wall month. Same line-sum as Invoiced, different window. When `canAccessPhi` is true, **View invoices** opens `kind=upcoming-invoiced` (list and children both use the upcoming civil window). Hiding the link is not the authorization control.
3. **Billing queue** — invoices whose `status` is `ready_to_bill` or `in_billing`, grouped by location only. Ignore payment coverage. A completed sale with outstanding balance is Collected vs Invoiced, not this queue. The forecast response stays money-only (counts and cents). When `canAccessPhi` is true, the dashboard “View invoices” link opens the ledger (`kind=billing-queue`) of those same invoices — not a month-to-date set. Hiding the link is not the authorization control; the ledger still requires `requirePhiAccess()`.

These three panels **do not partition**. Upcoming invoiced can overlap billing queue (future service date and `ready_to_bill`) and upcoming opportunity visits’ invoiced cents. Later-this-month deliveries, payments, and adjustments are not forecasted.

---

## Worklists

UI: `/operational/triage-worklists` (Operational nav). Practice vs portfolio follows the shell (home org type), the same split as the two dashboards. Tab and page persist on the query string (`kind`, `page`). The money dashboards do not render or request these rows.

Patient rows. Guard is `requireFeature` for the view **and** `requirePhiAccess()`. Each read emits `req.audit.log` with action `financial_dashboard.worklist.read`. Details may include view, kind, page, and page size. No names, ehr ids, or amounts in `details`.

Server-side paging: default 25, max 100. Each worklist query applies per-location time-zone predicates in SQL, then `COUNT(*)` (or `COUNT(DISTINCT visit.id)` for stuck appointments) plus `LIMIT`/`OFFSET` on the same filter. Do not load matching PHI rows and slice in process. Public handle on each row is the line or visit slug. Sort is `amountCents` (SQL `ORDER BY` that column). Suno deep links are built server-side from `suno.appBaseUrl` (catalog default `https://app.suno.tech`, env `SUNO_APP_BASE_URL`) plus patient and visit `ehr_id`. Do not derive the app host from `suno.apiBaseUrl`. Audit `resourceId` is the effective org id.

1. **Undelivered devices** — device-branch line invoiced this month with `delivered_at` null.
2. **Stuck appointments** — `scheduled_at` before end-of-day in the location time zone, status in `confirmed`, `unconfirmed`, `arrived`, `ready`. `rescheduled`, `no_show`, `canceled`, and `draft` stay out. Rank by invoiced dollars already attached to the visit. The UI shows the scheduled day (`scheduledAt`) and appointment type (`appointmentTypeName`, catalog name or EHR type id) and uses the shared DataTable for sort/filter of the loaded page.
3. **Missing serial** — delivered `HAID` or `COIM` this month with a blank line `serial_number`. When the linked `cdr_patient_device` (`line_item_id`) has a serial, return it as `deviceSerialNumber`.

The sidebar omits Triage worklists when `canAccessPhi === false` (investors keep the money cards). The route is wrapped in `RequirePhiAccess`. That is not the authorization control; the API still 403s.

---

## Rollup and scoped access

Reuse `resolvePracticeOrgs` and `UNATTRIBUTED_LOCATION_ID = 0`. Unattributed is a visible bucket on an unrestricted practice read because `cdr_invoice.location_id` is often null.

Non-clinical operating-unit grants prune location slices **before** money is folded, same as VCP planner actuals. A unit-scoped caller’s practice total is the sum of granted locations only. Unattributed is omitted unless location `0` is in the requested set. This is a money surface, so it prunes; clinical charts stay practice-wide for a unit-scoped provider.

`assertNonclinicalAccess` is the same gate as VCP planner actuals: membership `nonclinicalScope = none` is 403 even when `financial.dashboard.practice` is granted. Default-on provider feature keys are not a substitute for a practice-wide or unit grant.

The month-to-date response includes a flat adjacency list `nodes` using the same `id` / `parentId` / `kind` pattern as the VCP planner breakout (Total, network, practice, operating unit, location, unattributed). Public handles stay slugs inside those ids (`practice:<slug>`, `ou:<slug>`, `loc:<slug>`). Parent cents are the **sum** of descendant location leaves — not a second KPI query and not an Archimedes simulation. A rollup with a single top-level child promotes that child to the root, so a practice dashboard typically starts at the practice. Unattributed hangs under the sole practice when the rollup is one practice; otherwise it sits next to practices under Total, because the KPI queries still key unattributed dollars on `location_id` 0 across the rollup rather than per practice. The UI renders `nodes` as a nested table with practices and operating units expanded by default. On the portfolio page, an icon on the right of each practice name sets `practiceSlug` on the same route so KPIs, the rollup, forecast, and ledger links narrow to that practice. All practices clears the param. Triage worklists stay the full hat.

The page heading year/month uses the attributed locations’ wall month when they all agree; mixed time zones (a Chicago clinic already in September while a Pacific clinic is still August) fall back to America/Chicago.

---

## Daily series

Each KPI card’s day-by-day cents **sum to that card’s total**. There is no second query per metric. The existing location aggregates `GROUP BY` location and the metric instant; the service then folds that result into both `locations` / `nodes` totals and `daily`. The collected payment scan also SELECTs `draftPaymentsCents` and `refundsCents` in the same pass; those two sums fold to `totals` only and must **not** enter `daily` (they are not cards, and `daily` sums to the matching headline total). The calendar day is **that location’s** wall date for visit instants, and the **UTC civil date** for Suno civil stamps (`issued_at`, `paid_at`, `adjusted_at`, `delivered_at`). Do not UTC-fold `scheduled_at`.

`daily` is filled from day 1 of the heading year/month through as-of (zeros for empty heading days). Extra map dates outside that fill are **kept** so the series still sums to the card: earlier mixed-TZ dates (Pacific still August 31 while the heading is September) and later dates when another location’s today is ahead of the heading zone (Eastern already September 16 at 11:30pm Chicago). Later-this-month invoices never enter the maps — each location query already stops at that location’s as-of day. `runningCents` is derived in the UI from the sorted series and is not stored on the API.

Delivered day uses the classification instant (`delivered_at` / completed `scheduled_at` / unverified `issued_at`), not always `issued_at`. Device and unverified rows fold on UTC civil date; completed-visit services fold on the location wall date. The two folds merge so the card still equals the sparkline.

---

## Invoice ledger

Do not reuse `/api/cdr/invoices`. `GET /api/financial/{practice|portfolio}/ledger?kind=invoiced|delivered|collected|draft-payments|refunds|billing-queue|upcoming-invoiced` uses the same catalog prune as month-to-date, then `requireFeature` **and** `requirePhiAccess()`. Default page size 25, max 100. `limit=all` is allowed on this ledger only and returns the full matching set in one page with no silent cap. SQL `COUNT(DISTINCT invoice)` (or distinct unattributed payment group) plus `LIMIT`/`OFFSET` — omit `LIMIT`/`OFFSET` when `all`. Do not load matching PHI rows and slice in process. The kind switch is exhaustive; `upcoming-invoiced` is not Collected and not Delivered. `draft-payments` and `refunds` are Collected-card subtotals, not KPI cards.

Each row is one invoice, or an unattributed payment with a null invoice. For `invoiced`, `delivered`, `collected`, `draft-payments`, and `refunds`, `amountCents` is **only** the dollars that fed that card or subtotal this month. Extra columns are related **this-month** payments and adjustments on that invoice (not lifetime invoice history). `issuedAt` is the invoice service date (`issued_at`); it is null on unattributed payments and is not the delivered or collected classification instant. Child lines or payments are included so the UI can expand in place; this is not a second VCP-style tree. Each child carries `description` (line-item or payment text). The UI shows that text with the amount — never the kind label `line:` / `payment:`.

`kind=draft-payments` is inbound payments on invoices whose current status is `draft`. `kind=refunds` is this-month refunds on the same live-invoice set as Collected. Both lists follow payment day; the Service date column is still invoice `issued_at`. On `refunds`, `amountCents` and child amounts are the same **positive outflow** (do not mix signed-negative children with a positive parent). On `draft-payments` and `refunds`, the extra **Payments (this month)** column is inbound cash on that invoice this month (`billingInboundCentsSql`), not the signed net used on the Collected list.

`kind=billing-queue` is a live status snapshot, not a month-to-date card. The candidate set is invoices whose `status` is `ready_to_bill` or `in_billing` (same filter as forecast Billing queue). There is no `issued_at` month window. `amountCents` is the sum of active line `total_amount_cents` on that invoice — the same dollars as the forecast Amount column. Child lines are every active line on those invoices.

`kind=upcoming-invoiced` is the later-this-month invoiced set (civil after as-of, still this wall month). List and children use that upcoming window. CSV headers reuse the invoiced set. The Service date cell treats `issued_at` as a UTC civil day (slice to `YYYY-MM-DD` before `formatDate`); do not change global `formatDate` for every UTC-midnight timestamp.

Each read emits `req.audit.log` with action `financial_dashboard.ledger.read`. Details may include view, kind, page, and page size. No names or amounts in `details`. Public handle is the invoice slug (or payment slug) for routing only. The ledger Invoice column displays Suno `ehrId` (invoice number, or payment number when the invoice is null) — never the slug. The UI **Download CSV** control writes that same matching set (the `limit=all` page) as a client file: invoice number, patient display name, service date, location, this-month amounts, and line descriptions. It is not a second route. Slugs are omitted. A paged screen fetches `limit=all` before writing the file so the download is never a silent page slice. The money cards and the forecast Billing queue table themselves stay off `requirePhiAccess`; hiding the “View invoices” link is not the authorization control.

---

## Net delivered

**Same-month formula, not net-of-those-sales.** Delivered and adjustments are independent month buckets: a September write-off can sit on an August delivery. Net delivered = `deliveredCents + adjustmentCents` (signed as stored; write-offs typically negative). Do not take `abs`. Parent net equals the sum of child nets because both fields already fold. The column is derived in the UI from the existing month-to-date payload; there is no extra KPI query.

This dashboard will not dollar-tie-out against the VCP Planner. The Planner aggregates completed months in Central time from a precomputed snapshot, and each visit belongs to its civil appointment day (the Suno appointment day on the nightly file, or the clinic-local day of an HTTP instant). This view aggregates live rows by the location time zone over an in-progress month, including days after the as-of instant. A Pacific site can still close its planner month about two hours before local midnight.

---

## Freshness

`lastSyncAt` is the latest `org_ehr_connection.last_sync_at` in the practice rollup. `lastBillingImportAt` is the latest consumed `sale` / `line_item` inbound file `imported_at` for those orgs’ `ehr_practice_id` values. The response `source` is `billing_file` when the file stamp is present and at least as new as harvest; otherwise `harvest` when harvest is present; otherwise `unknown`.

<!-- definition-registry:start -->

## Registry entries

### Excluded invoice statuses (`rule.excluded-invoice-statuses`)

<!-- definition: rule.excluded-invoice-statuses -->

Draft and canceled invoices are omitted. A null status stays in.

Bucket date: civil day of issued_at. Completion clock: America/Chicago completed month. Grain: invoice.

<!-- /definition: rule.excluded-invoice-statuses -->

### Countable invoice (`rule.countable-invoice`)

<!-- definition: rule.countable-invoice -->

An invoice counts when it is not deactivated and its status is null or neither draft nor canceled.

Bucket date: civil day of issued_at. Completion clock: America/Chicago completed month. Grain: invoice.

<!-- /definition: rule.countable-invoice -->

### Active invoice line (`rule.active-line`)

<!-- definition: rule.active-line -->

A line counts when it is not deactivated.

Bucket date: civil day of issued_at. Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: rule.active-line -->

### Upcoming opportunity visit (`rule.upcoming-opportunity-visit`)

<!-- definition: rule.upcoming-opportunity-visit -->

An upcoming opportunity visit is a visit Suno marked as an opportunity, or a testing appointment. Canceled and rescheduled visits are out. Draft stays in.

Bucket date: scheduled_at in the location month. Completion clock: location time zone through as-of. Grain: visit.

<!-- /definition: rule.upcoming-opportunity-visit -->

### Billing-queue statuses (`rule.billing-queue-statuses`)

<!-- definition: rule.billing-queue-statuses -->

The billing queue is invoices whose status is ready to bill or in billing.

Bucket date: none. Completion clock: none. Grain: invoice.

<!-- /definition: rule.billing-queue-statuses -->

### Stuck-visit statuses (`rule.stuck-visit-statuses`)

<!-- definition: rule.stuck-visit-statuses -->

A stuck appointment is a visit whose status is confirmed, unconfirmed, arrived, or ready.

Bucket date: none. Completion clock: none. Grain: visit.

<!-- /definition: rule.stuck-visit-statuses -->

### Device product types (`rule.device-product-types`)

<!-- definition: rule.device-product-types -->

Device dollars include hearing aids, accessories, supplies, and cochlear implants.

Bucket date: none. Completion clock: none. Grain: line.

<!-- /definition: rule.device-product-types -->

### Serial product types (`rule.serial-product-types`)

<!-- definition: rule.serial-product-types -->

Serial-numbered products are hearing aids and cochlear implants.

Bucket date: none. Completion clock: none. Grain: line.

<!-- /definition: rule.serial-product-types -->

### Unattributed location (`rule.unattributed-location`)

<!-- definition: rule.unattributed-location -->

A visit or invoice with no location is counted in the unattributed bucket, location 0.

Bucket date: none. Completion clock: none. Grain: none.

<!-- /definition: rule.unattributed-location -->

### Nonclinical unit grants (`rule.nonclinical-unit-grants`)

<!-- definition: rule.nonclinical-unit-grants -->

A membership with unit grants sees only the locations of those operating units. Unrestricted scope does not add a location predicate. Scope none sees no rows.

Bucket date: none. Completion clock: none. Grain: none.

<!-- /definition: rule.nonclinical-unit-grants -->

### Revenue (`datapoint.revenue`)

<!-- definition: datapoint.revenue -->

Revenue is the sum of active line amounts on countable invoices. Deactivated lines are omitted.

Bucket date: civil day of issued_at. Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: datapoint.revenue -->

### Payment (`datapoint.payment`)

<!-- definition: datapoint.payment -->

Collected sums payments and credit payments as positive and refunds as negative, using the UTC civil payment day through today.

Bucket date: civil day of paid_at. Completion clock: location time zone through as-of. Grain: payment.

<!-- /definition: datapoint.payment -->

### Adjustment (`datapoint.adjustment`)

<!-- definition: datapoint.adjustment -->

Adjustments are write-offs and similar amounts posted in the month. They are not folded into collected.

Bucket date: civil day of issued_at. Completion clock: location time zone through as-of. Grain: line.

<!-- /definition: datapoint.adjustment -->

### Billed channel (`datapoint.billed-channel`)

<!-- definition: datapoint.billed-channel -->

Billed channel is managed care on the sale. A sale is TPA when the invoice or one of its payments carries a managed-care plan.

Bucket date: civil day of issued_at. Completion clock: America/Chicago completed month. Grain: invoice.

<!-- /definition: datapoint.billed-channel -->

### Invoiced (`financial.invoiced`)

<!-- definition: financial.invoiced -->

Dollars billed this month, using the invoice service date.

Bucket date: civil day of issued_at. Completion clock: location time zone through as-of. Grain: line.

<!-- /definition: financial.invoiced -->

### Delivered (`financial.delivered`)

<!-- definition: financial.delivered -->

What was actually given to the patient this month — not the invoice date.

Bucket date: delivered_at civil day, or the completed visit day. Completion clock: location time zone through as-of. Grain: line.

<!-- /definition: financial.delivered -->

### Delivered, unverified (`financial.delivered-unverified`)

<!-- definition: financial.delivered-unverified -->

Non-device lines with no visit whose service date has already passed. Included in Delivered and shown as its own subtotal.

Bucket date: civil day of issued_at. Completion clock: location time zone through as-of. Grain: line.

<!-- /definition: financial.delivered-unverified -->

### Collected (`financial.collected`)

<!-- definition: financial.collected -->

Cash in this month: payments minus refunds, on live sales, on the day the payment posted.

Bucket date: civil day of paid_at. Completion clock: location time zone through as-of. Grain: payment.

<!-- /definition: financial.collected -->

### Adjustments (`financial.adjustments`)

<!-- definition: financial.adjustments -->

Adjustments (write-offs and similar) posted this month. They are not folded into collected.

Bucket date: civil day of issued_at. Completion clock: location time zone through as-of. Grain: line.

<!-- /definition: financial.adjustments -->

### Draft-sale payments (`financial.draft-payments`)

<!-- definition: financial.draft-payments -->

Cash already taken on sales that are still draft. Those dollars are not inside Collected.

Bucket date: civil day of paid_at. Completion clock: location time zone through as-of. Grain: payment.

<!-- /definition: financial.draft-payments -->

### Refunds (`financial.refunds`)

<!-- definition: financial.refunds -->

Cash returned this month on live sales. Adding it back does not increase Collected; it is already netted out.

Bucket date: civil day of paid_at. Completion clock: location time zone through as-of. Grain: payment.

<!-- /definition: financial.refunds -->

### Net delivered (`financial.net-delivered`)

<!-- definition: financial.net-delivered -->

This month's delivered plus this month's adjustments — not write-offs on these deliveries.

Bucket date: civil day of issued_at. Completion clock: location time zone through as-of. Grain: line.

<!-- /definition: financial.net-delivered -->

### Upcoming opportunity visits (`financial.upcoming-opportunity-visits`)

<!-- definition: financial.upcoming-opportunity-visits -->

Upcoming Testing and Test-and-Fit visits this month, plus any visit Suno marked as an opportunity. This is a count of visits, not patients, and it is not the VCP show rate.

Bucket date: scheduled_at in the location month. Completion clock: location time zone through as-of. Grain: visit.

<!-- /definition: financial.upcoming-opportunity-visits -->

### Upcoming invoiced (`financial.upcoming-invoiced`)

<!-- definition: financial.upcoming-invoiced -->

Billed sales whose service date is still this month, after today. The same line sum as Invoiced, on a later window.

Bucket date: civil day of issued_at. Completion clock: location time zone through as-of. Grain: line.

<!-- /definition: financial.upcoming-invoiced -->

### Billing queue (`financial.billing-queue`)

<!-- definition: financial.billing-queue -->

Invoices whose status is ready to bill or in billing. A completed sale with an outstanding balance is collected versus invoiced, not this queue.

Bucket date: none. Completion clock: location time zone through as-of. Grain: invoice.

<!-- /definition: financial.billing-queue -->
<!-- definition-registry:end -->
