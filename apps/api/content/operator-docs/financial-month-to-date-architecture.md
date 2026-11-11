# Financial month-to-date — architecture

Audience: operators and developers implementing the practice and portfolio financial dashboards. This page is the live contract for metric definitions, date bases, delivered classification, and guards.

Related: [Financial month-to-date — operations](./financial-month-to-date-operations.md) (plain-language meanings and worklists). Location rollup and scoped access are the same axis as [VCP Planner — data sources and attribution](./vcp-planner-data-and-attribution.md); the two pages do not dollar-tie-out. Monthly history of the same KPIs is [KPI history](./kpi-history-architecture.md).

---

## Surfaces

Two feature keys, two API prefixes. The financial dashboards are money-only (KPIs, location rollup, forecast). Patient worklists live on a separate Operational page and must not be fetched from the dashboard.

| Shell route                                                                                                                                                 | Feature key                                                                                                                 | API prefix                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `/financial/practice`                                                                                                                                       | `financial.dashboard.practice`                                                                                              | `/api/financial/practice`                  |
| `/financial/portfolio`                                                                                                                                      | `financial.dashboard.portfolio`                                                                                             | `/api/financial/portfolio`                 |
| `/operational/triage-worklists`                                                                                                                             | same key as the shell dashboard (`practice` or `portfolio`)                                                                 | `/api/financial/{view}/worklist`           |
| `/financial/practice/invoiced` (and `delivered` / `collected` / `draft-payments` / `refunds` / `billing-queue` / `upcoming-invoiced`; same under portfolio) | same key as the shell dashboard. Practice ledger also mounts `requirePhiAccess`. Portfolio ledger uses the controller gate. | `/api/financial/{view}/ledger`             |
| `/financial/practice/opportunity-visits` (same under portfolio)                                                                                             | same key as the shell dashboard. Practice mounts `requirePhiAccess`. Portfolio uses the controller gate.                    | `/api/financial/{view}/opportunity-visits` |

Public handles are opaque slugs. Numeric location ids appear only as the existing mutually exclusive scope query (`locationId`, `operatingUnitSlug`, `tagSlug`, `practiceSlug`) used by VCP planner actuals and the portfolio dashboard. `practiceSlug` is a member practice in the hat rollup. A Network user stays on `/financial/portfolio?practiceSlug=…` and does **not** acquire `/financial/practice`. Out-of-hat slugs are 404. Unrestricted membership loads that practice’s catalog (including its unattributed bucket). Unit-scoped membership intersects granted locations with that practice only.

---

Invoiced, collected, refunds, draft payments, and adjustments are read through `apps/api/src/services/metrics`. Countable-invoice and active-line SQL come from the definitions package. Draft payments match a draft status in `services/metrics/invoiceScope.ts`. Delivered is read through `services/metrics` (the day card, the ledger, and planner events) from the shared delivery fragments in the definitions package. Upcoming opportunity visits use the same testing-appointment rule as the planner, from `services/metrics/upcomingOpportunityVisits.ts`. The first qualifying test rank lives in `services/metrics/firstQualifyingTest.ts`.

## Metric date bases

The location IANA time zone chooses **which calendar month** and **what “today” is**. Unattributed rows and locations with a null time zone use `America/Chicago`. Suno date stamps (`issued_at`, `paid_at`, `adjusted_at`, `delivered_at`) are stored as UTC midnight of that calendar day. Month-to-date for those columns is the UTC calendar date from local month-day-1 through the local as-of day, not the Chicago wall-clock of midnight UTC. Visit `scheduled_at` stays a real timestamp and uses the location-TZ instant month.

Draft and canceled invoices (`EXCLUDED_INVOICE_STATUSES`) and any `deactivated_at` row are omitted from the **three headline cards** (Invoiced, Delivered, Collected) and from Adjustments. **Draft-sale payments** is the named exception: inbound cash on invoices whose **current** status is `draft` is a Collected-card subtotal, not folded into `collectedCents`. Canceled-sale cash is not a subtotal. Reporting hours do not define this month. KPI cards are **through as-of**; later-this-month invoices sit on Forecast. Later-this-month deliveries, payments, and adjustments leave the cards and are not forecasted.

HTTP harvest may write `delivered_at` as an offset datetime (`parseIsoDateTime`). The date fold still uses that instant’s **UTC** calendar date. File-feed dates stay UTC midnight.

| Metric                  | What is summed                                                                                                                                                                                                                                                                                                                                                                                                            | Date column                                                                                                                                  | Window                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| **Invoiced**            | `cdr_line_item.total_amount_cents`                                                                                                                                                                                                                                                                                                                                                                                        | Parent invoice `issued_at` (Suno service date / `sale_service_date` / CSV Service Date). There is no separate `service_date` column.         | UTC date through as-of                            |
| **Collected**           | `cdr_payment.amount_cents` signed by `billingTransactionSignedCents` (`payment` and `credit_payment` positive, `refund` negative) on live invoices (null invoice, or not draft/canceled). The live `SUM` uses `billingTransactionSignedCentsSql` so the helper and the query cannot drift; unknown types are 0 in the aggregate. Draft-sale inbound cash is not in this total.                                            | Payment `paid_at`. Location is `COALESCE(payment.location_id, invoice.location_id)`.                                                         | UTC date through as-of                            |
| **Draft-sale payments** | Inbound `payment` / `credit_payment` only, on invoices whose **current** `status = 'draft'` (not deactivated). Not refunds. Not canceled. Not the undelivered-devices worklist. Lives on `totals.draftPaymentsCents` only — no location column, no `daily` series. Same payment scan as Collected (CASE SUM), same date window. When the sale leaves draft, those `paid_at` dollars leave this total and enter Collected. | Payment `paid_at`                                                                                                                            | UTC date through as-of                            |
| **Refunds**             | Positive outflow (`ABS` of `transaction_type = 'refund'`) in the **same invoice filter as Collected**. These dollars are already subtracted from the Collected headline. Lives on `totals.refundsCents` only.                                                                                                                                                                                                             | Payment `paid_at`                                                                                                                            | UTC date through as-of                            |
| **Adjustments**         | `cdr_adjustment.amount_cents` as stored                                                                                                                                                                                                                                                                                                                                                                                   | `adjusted_at`. Reported as its own total, not folded into collected cash.                                                                    | UTC date through as-of                            |
| **Delivered**           | Line total less line tax, on the day the line was delivered. A return dated in the window is included once the export check records how Suno stores return dollars; until then return dollars are zero. The card does not subtract price concessions.                                                                                                                                                                     | Device `delivered_at`. Completed visit: `visit_anchor_date`, or `DATE(scheduled_at)` when the anchor is null. No visit: invoice `issued_at`. | UTC calendar date through as-of for every branch. |

Invoiced and delivered therefore do not reconcile within a month: a device invoiced in August and delivered in September is August invoiced dollars and September delivered revenue.

Closest Suno Payments-report comparison (gross Payment rows): `collectedCents + refundsCents + draftPaymentsCents`. Remaining difference is billing-file lag (payments are CSV-only) and, rarely, canceled-sale cash. The Collected / Draft-sale split is live invoice status, not status-when-paid.

---

## Delivered classification

Classification is by `cdr_line_item.type_code`, not the vendor `item_type` label. The amount is the line total less line tax.

**Device branch** (`HAID`, `ACC`, `SUP`, `COIM`): if `delivered_at` is set, the line is delivered on that UTC calendar date through as-of; otherwise it is not delivered (worklist 1 when also invoiced this month).

**Non-device** (`SVC`, `FEE`, and unknown `type_code`):

- Invoice linked to a visit with `cdr_visit.status = 'completed'` — delivered on `visit_anchor_date`. When that date is null, the day is `DATE(scheduled_at)`. Do not use `ended_at`. Do not treat `arrived` or `ready` as complete.
- Invoice linked to a visit that is not completed — not delivered.
- No visit, and `issued_at` is a UTC calendar date through as-of — delivered, unverified (own subtotal under Delivered, including reversals of that same branch). The window is the calendar date through as-of.
- No visit, and `issued_at` is after as-of — pending, not delivered.

A return reduces the Delivered unit count once, on the return date, when the original line passes this classification. Return dollars stay zero until a real export confirms whether Suno stamps `returned_at` on the original line or posts a separate negative line. The card does not subtract price concessions.

A hearing-aid line with a null quantity is not a unit and does not enter the average-transaction-price pool. A line on a deactivated visit matches neither the completed-visit branch nor the no-visit branch, so it is not delivered. Both exclusions are an accepted tradeoff until a counter is stored.

Every Delivered day folds on the UTC calendar date. There is no parallel in-process classifier on the request path.

---

## Forecast

Money and counts only; no patient rows; no `requirePhiAccess`.

1. **Upcoming opportunity visits** — include when Suno `cdr_visit.is_opportunity === true` **or** the visit is a testing appointment: its appointment type is VCP-mapped `testing` / `test_and_fit` (`testingAppointmentTypeSql` in `@quiver/definitions`, the same rule VCP show rate and appointment outcomes use). A `false` or null flag is not authoritative and does not exclude a mapped testing type. Omit `canceled` and `rescheduled`; keep `draft` and the other live statuses. `scheduled_at` still in this location-TZ month and not yet elapsed (`scheduled_at >= asOf`). The forecast card groups **by location only** (visit count and attached invoiced cents) — not by day. This is not the VCP patient-opportunity cohort (no earliest-test, AUDG, or new-vs-repurchase filter). When `canAccessPhi` is true, **View appointments** opens `GET /api/financial/{view}/opportunity-visits` (same inclusion rule, server-side paging, visit slug as the public handle; the UI shows Suno `ehrId`). Each read emits `req.audit.log` with action `financial_dashboard.opportunity_visits.read`. No names or amounts in `details`. Hiding the link is not the authorization control.
2. **Upcoming invoiced** — invoices whose `issued_at` UTC calendar date is after as-of and still in this location wall month. Same line-sum as Invoiced, different window. When `canAccessPhi` is true, **View invoices** opens `kind=upcoming-invoiced` (list and children both use the upcoming date window). Hiding the link is not the authorization control.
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

Reuse `resolvePracticeOrgs` and `UNATTRIBUTED_LOCATION_ID = 0`. The helper is the authorized financial tree for every eligible role: an investor, a portfolio parent, a holding parent, and a network. It walks forward portfolio and holding edges with no numeric hop cap, adds stakeholder targets that caller sources, then walks those targets' portfolio and holding descendants, and stops at a support-service organization. A deactivated org bridges nothing. Financial org-entry uses this tree. IWMS `resolveAccess` keeps its five-edge cap and is not a financial grant. Every aggregate category in the tree stays available. Patient demographic and clinical details stay out of stakeholder-reached practices. An investor home stays read-only. Group placement uses the practice group on the authorized path and has no numeric cap. Unattributed is a visible bucket on an unrestricted practice read because `cdr_invoice.location_id` is often null.

Non-clinical operating-unit grants prune location slices **before** money is folded, same as VCP planner actuals. A unit-scoped caller’s practice total is the sum of granted locations only. Unattributed is omitted unless location `0` is in the requested set. This is a money surface, so it prunes; clinical charts stay practice-wide for a unit-scoped provider.

`assertNonclinicalAccess` is the same gate as VCP planner actuals: membership `nonclinicalScope = none` is 403 even when `financial.dashboard.practice` is granted. Default-on provider feature keys are not a substitute for a practice-wide or unit grant.

The month-to-date response includes a flat adjacency list `nodes` using the same `id` / `parentId` / `kind` pattern as the VCP planner breakout (Total, network, practice, operating unit, location, unattributed). Public handles stay slugs inside those ids (`practice:<slug>`, `ou:<slug>`, `loc:<slug>`). Parent cents are the **sum** of descendant location leaves — not a second KPI query and not an Archimedes simulation. A rollup with a single top-level child promotes that child to the root, so a practice dashboard typically starts at the practice. Unattributed hangs under the sole practice when the rollup is one practice; otherwise it sits next to practices under Total, because the KPI queries still key unattributed dollars on `location_id` 0 across the rollup rather than per practice. The UI renders `nodes` as a nested table with practices and operating units expanded by default. On the portfolio page, an icon on the right of each practice name sets `practiceSlug` on the same route so KPIs, the rollup, forecast, and ledger links narrow to that practice. All practices clears the param. Triage worklists stay the full hat.

The page heading year/month uses the attributed locations’ wall month when they all agree; mixed time zones (a Chicago clinic already in September while a Pacific clinic is still August) fall back to America/Chicago.

---

## Daily series

Each KPI card’s day-by-day cents **sum to that card’s total**. There is no second query per metric. The existing location aggregates `GROUP BY` location and the metric instant; the service then folds that result into both `locations` / `nodes` totals and `daily`. The collected payment scan also SELECTs `draftPaymentsCents` and `refundsCents` in the same pass; those two sums fold to `totals` only and must **not** enter `daily` (they are not cards, and `daily` sums to the matching headline total). The calendar day is **that location’s** wall date for visit instants, and the **UTC calendar date** for Suno date stamps (`issued_at`, `paid_at`, `adjusted_at`, `delivered_at`). Do not UTC-fold `scheduled_at`.

`daily` is filled from day 1 of the heading year/month through as-of (zeros for empty heading days). Extra map dates outside that fill are **kept** so the series still sums to the card: earlier mixed-TZ dates (Pacific still August 31 while the heading is September) and later dates when another location’s today is ahead of the heading zone (Eastern already September 16 at 11:30pm Chicago). Later-this-month invoices never enter the maps — each location query already stops at that location’s as-of day. `runningCents` is derived in the UI from the sorted series and is not stored on the API.

Delivered day uses the classification date (device delivery, visit date, or unverified service date), not always `issued_at`. Every Delivered day folds on the UTC calendar date, so the card equals the sparkline.

---

## Invoice ledger

Do not reuse `/api/cdr/invoices`. `GET /api/financial/{practice|portfolio}/ledger?kind=invoiced|delivered|collected|draft-payments|refunds|billing-queue|upcoming-invoiced` uses the same catalog prune as month-to-date. Practice ledger mounts `requireFeature` and `requirePhiAccess()`. Portfolio ledger mounts `requireFeature` only. After the financial set is resolved, a stakeholder-reached practice is 403 and does not call `logDenial`. A portfolio or holding path still runs the PHI check. Default page size 25, max 100. `limit=all` is allowed on this ledger only and returns the full matching set in one page with no silent cap. SQL `COUNT(DISTINCT invoice)` (or distinct unattributed payment group) plus `LIMIT`/`OFFSET` — omit `LIMIT`/`OFFSET` when `all`. Do not load matching PHI rows and slice in process. The kind switch is exhaustive; `upcoming-invoiced` is not Collected and not Delivered. `draft-payments` and `refunds` are Collected-card subtotals, not KPI cards.

Each row is one invoice, or an unattributed payment with a null invoice. For `invoiced`, `delivered`, `collected`, `draft-payments`, and `refunds`, `amountCents` is **only** the dollars that fed that card or subtotal this month. Extra columns are related **this-month** payments and adjustments on that invoice (not lifetime invoice history). `issuedAt` is the invoice service date (`issued_at`); it is null on unattributed payments and is not the delivered or collected classification instant. Child lines or payments are included so the UI can expand in place; this is not a second VCP-style tree. Each child carries `description` (line-item or payment text). The UI shows that text with the amount — never the kind label `line:` / `payment:`.

`kind=draft-payments` is inbound payments on invoices whose current status is `draft`. `kind=refunds` is this-month refunds on the same live-invoice set as Collected. Both lists follow payment day; the Service date column is still invoice `issued_at`. On `refunds`, `amountCents` and child amounts are the same **positive outflow** (do not mix signed-negative children with a positive parent). On `draft-payments` and `refunds`, the extra **Payments (this month)** column is inbound cash on that invoice this month (`billingInboundCentsSql`), not the signed net used on the Collected list.

`kind=billing-queue` is a live status snapshot, not a month-to-date card. The candidate set is invoices whose `status` is `ready_to_bill` or `in_billing` (same filter as forecast Billing queue). There is no `issued_at` month window. `amountCents` is the sum of active line `total_amount_cents` on that invoice — the same dollars as the forecast Amount column. Child lines are every active line on those invoices.

`kind=upcoming-invoiced` is the later-this-month invoiced set (service date after as-of, still this wall month). List and children use that upcoming window. CSV headers reuse the invoiced set. The Service date cell treats `issued_at` as a UTC calendar date (slice to `YYYY-MM-DD` before `formatDate`); do not change global `formatDate` for every UTC-midnight timestamp.

Each read emits `req.audit.log` with action `financial_dashboard.ledger.read`. Details may include view, kind, page, and page size. No names or amounts in `details`. Public handle is the invoice slug (or payment slug) for routing only. The ledger Invoice column displays Suno `ehrId` (invoice number, or payment number when the invoice is null) — never the slug. The UI **Download CSV** control writes that same matching set (the `limit=all` page) as a client file: invoice number, patient display name, service date, location, this-month amounts, and line descriptions. It is not a second route. Slugs are omitted. A paged screen fetches `limit=all` before writing the file so the download is never a silent page slice. The money cards and the forecast Billing queue table themselves stay off `requirePhiAccess`; hiding the “View invoices” link is not the authorization control.

---

## Net delivered

**Same-month formula, not net-of-those-sales.** Delivered and adjustments are independent month buckets: a September write-off can sit on an August delivery. Net delivered = `deliveredCents + adjustmentCents` (signed as stored; write-offs typically negative). Do not take `abs`. Parent net equals the sum of child nets because both fields already fold. The column is derived in the UI from the existing month-to-date payload; there is no extra KPI query.

One location and one closed month, with no price concessions, ties this Delivered card to planner delivered revenue. An in-progress month, more than one time zone, or a concession posted after the sale can still differ. Return dollars on both sides stay zero until the export check records how a return is stored.

---

## Freshness

`lastSyncAt` is the latest `org_ehr_connection.last_sync_at` in the practice rollup. `lastBillingImportAt` is the latest consumed `sale` / `line_item` inbound file `imported_at` for those orgs’ `ehr_practice_id` values. The response `source` is `billing_file` when the file stamp is present and at least as new as harvest; otherwise `harvest` when harvest is present; otherwise `unknown`.

<!-- definition-registry:start -->

## Registry entries

Every bucket date is a calendar date, not a time of day. The service, delivery, payment, adjustment, and return dates are the dates Suno records, read as UTC calendar dates. The visit date is the Suno appointment day when the nightly file set the appointment time, otherwise the clinic-local day of the appointment time from the live connection. A location with no time zone uses Central.

### Countable invoice (`rule.countable-invoice`)

<!-- definition: rule.countable-invoice -->

An invoice counts when it is not deactivated and its status is null or neither draft nor canceled. Draft and canceled invoices are omitted. A null status stays in.

Bucket date: service date (issued_at). Completion clock: America/Chicago completed month. Grain: invoice.

<!-- /definition: rule.countable-invoice -->

### Active invoice line (`rule.active-line`)

<!-- definition: rule.active-line -->

A line counts when it is not deactivated.

Bucket date: service date (issued_at). Completion clock: America/Chicago completed month. Grain: line.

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

### Price concession types (`rule.price-concession-types`)

<!-- definition: rule.price-concession-types -->

An adjustment is a price concession when its type is one the practice has mapped as a price concession. A write-off or a negotiated rate is not a price concession. Unmapped and typeless adjustments are Other, not concessions.

Bucket date: none. Completion clock: none. Grain: adjustment.

<!-- /definition: rule.price-concession-types -->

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

### Invoiced revenue (`datapoint.revenue`)

<!-- definition: datapoint.revenue -->

Invoiced revenue is the sum of active line amounts on countable invoices, on the invoice service date. The amount is the billed line total before tax. Deactivated lines are omitted. Planner revenue uses delivered revenue instead.

Bucket date: service date (issued_at). Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: datapoint.revenue -->

### Delivered revenue (`datapoint.delivered-revenue`)

<!-- definition: datapoint.delivered-revenue -->

Delivered revenue is the sum of active line amounts on countable invoices, on the day the patient received what was sold, before tax. A device line counts on its delivery date. A device with no delivery date does not count. A service or fee line on a completed visit counts on the visit date. A service or fee line on a visit that is not completed does not count. A service or fee line with no visit counts on the service date once that day has passed. Each line counts on its own day, so a delivery split across months is split across those months. Return dollars are not in this amount until an export check decides whether a return is stamped on the original line or posted as its own negative line. An exchange is a return of the original item plus a new delivery of the replacement. The amount is the line total less line tax.

Bucket date: delivery date (delivered_at) for a device, the visit date (visit_anchor_date) for a service on a completed visit, or the service date (issued_at) for a line with no visit. Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: datapoint.delivered-revenue -->

### Delivered hearing aid (`datapoint.haid-delivered`)

<!-- definition: datapoint.haid-delivered -->

A delivered hearing aid is an active hearing-aid line on a countable invoice. Its quantity counts on its delivery date. An undelivered aid is not a unit yet. A returned aid subtracts its quantity on the return date. An exchange counts as a return plus a new delivery.

Bucket date: delivery date (delivered_at) of the hearing-aid line. Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: datapoint.haid-delivered -->

### Payment (`datapoint.payment`)

<!-- definition: datapoint.payment -->

Collected sums payments and credit payments as positive and refunds as negative, on the payment date, read as a UTC calendar date, through today.

Bucket date: payment date (paid_at). Completion clock: location time zone through as-of. Grain: payment.

<!-- /definition: datapoint.payment -->

### Adjustment (`datapoint.adjustment`)

<!-- definition: datapoint.adjustment -->

Adjustments are amounts posted in the month for a price concession, a write-off, a negotiated rate, or Other. The financial adjustments figure is the month’s full ledger, including adjustments with no invoice, and it is not the same total as the four buckets on the net figures. They are not folded into collected.

Bucket date: adjustment date (adjusted_at). Completion clock: location time zone through as-of. Grain: adjustment.

<!-- /definition: datapoint.adjustment -->

### Price concession (`datapoint.price-concession`)

<!-- definition: datapoint.price-concession -->

Price concessions are the adjustment types each practice has mapped as a price concession. A write-off or a negotiated rate is not a price concession. Unmapped and typeless adjustments are Other, not concessions. In revenue a price concession counts in the month it posts. Average transaction price ties it to its sale. The concession belongs to the line named on the adjustment. When the adjustment names no line, it is split across the invoice's active lines in proportion to their pre-tax amounts.

Bucket date: adjustment date (adjusted_at). Completion clock: America/Chicago completed month. Grain: adjustment.

<!-- /definition: datapoint.price-concession -->

### Billed channel (`datapoint.billed-channel`)

<!-- definition: datapoint.billed-channel -->

Billed channel is managed care on the sale. A sale is TPA when the invoice or one of its payments carries a managed-care plan. A payment that posts later with a managed-care plan moves the sale to TPA, so a closed month’s channel split can change.

Bucket date: service date (issued_at). Completion clock: America/Chicago completed month. Grain: invoice.

<!-- /definition: datapoint.billed-channel -->

### Invoiced (`financial.invoiced`)

<!-- definition: financial.invoiced -->

Dollars billed this month, before tax, using the invoice service date. Collected includes tax, so the gap between Invoiced and Collected is not the unpaid balance.

Bucket date: service date (issued_at). Completion clock: location time zone through as-of. Grain: line.

<!-- /definition: financial.invoiced -->

### Delivered (`financial.delivered`)

<!-- definition: financial.delivered -->

What was actually given to the patient this month, before tax — not the invoice date.

Bucket date: delivery date (delivered_at) for a device, the visit date (visit_anchor_date) for a service on a completed visit, or the service date (issued_at) for a line with no visit. Completion clock: location time zone through as-of. Grain: line.

<!-- /definition: financial.delivered -->

### Delivered, unverified (`financial.delivered-unverified`)

<!-- definition: financial.delivered-unverified -->

Non-device lines with no visit whose service date has already passed, before tax. Included in Delivered and shown as its own subtotal. The service date is the right day for a line with no visit.

Bucket date: service date (issued_at). Completion clock: location time zone through as-of. Grain: line.

<!-- /definition: financial.delivered-unverified -->

### Collected (`financial.collected`)

<!-- definition: financial.collected -->

Cash in this month: payments minus refunds, on live sales, on the day the payment posted.

Bucket date: payment date (paid_at). Completion clock: location time zone through as-of. Grain: payment.

<!-- /definition: financial.collected -->

### Adjustments (`financial.adjustments`)

<!-- definition: financial.adjustments -->

Adjustments posted this month, for a price concession, a write-off, a negotiated rate, or Other. The financial adjustments figure is the month’s full ledger, including adjustments with no invoice, and it is not the same total as the four buckets on the net figures. They are not folded into collected.

Bucket date: adjustment date (adjusted_at). Completion clock: location time zone through as-of. Grain: adjustment.

<!-- /definition: financial.adjustments -->

### Draft-sale payments (`financial.draft-payments`)

<!-- definition: financial.draft-payments -->

Cash already taken on sales that are still draft. Those dollars are not inside Collected.

Bucket date: payment date (paid_at). Completion clock: location time zone through as-of. Grain: payment.

<!-- /definition: financial.draft-payments -->

### Refunds (`financial.refunds`)

<!-- definition: financial.refunds -->

Cash returned this month on live sales. Adding it back does not increase Collected; it is already netted out.

Bucket date: payment date (paid_at). Completion clock: location time zone through as-of. Grain: payment.

<!-- /definition: financial.refunds -->

### Delivered after this month's adjustments (`financial.net-delivered`)

<!-- definition: financial.net-delivered -->

This month's deliveries after every adjustment posted this month, including write-offs on older sales. The sum is the full ledger, so it is not matched to planner net revenue.

Bucket date: the Delivered date for delivered lines, and the adjustment date (adjusted_at) for adjustments. Completion clock: location time zone through as-of. Grain: line.

<!-- /definition: financial.net-delivered -->

### Upcoming opportunity visits (`financial.upcoming-opportunity-visits`)

<!-- definition: financial.upcoming-opportunity-visits -->

Upcoming Testing and Test-and-Fit visits this month, plus any visit Suno marked as an opportunity. This is a count of visits, not patients, and it is not the VCP show rate.

Bucket date: scheduled_at in the location month. Completion clock: location time zone through as-of. Grain: visit.

<!-- /definition: financial.upcoming-opportunity-visits -->

### Upcoming invoiced (`financial.upcoming-invoiced`)

<!-- definition: financial.upcoming-invoiced -->

Billed sales whose service date is still this month, after today, before tax. The same line sum as Invoiced, on a later window.

Bucket date: service date (issued_at). Completion clock: location time zone through as-of. Grain: line.

<!-- /definition: financial.upcoming-invoiced -->

### Billing queue (`financial.billing-queue`)

<!-- definition: financial.billing-queue -->

Invoices whose status is ready to bill or in billing. A completed sale with an unpaid balance is not in this queue. That sale still counts in Invoiced, before tax, and stays unpaid in Collected, which includes tax, so the gap between Invoiced and Collected is not the unpaid balance.

Bucket date: none. Completion clock: location time zone through as-of. Grain: invoice.

<!-- /definition: financial.billing-queue -->
<!-- definition-registry:end -->
