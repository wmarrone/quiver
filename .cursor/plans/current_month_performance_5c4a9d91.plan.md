---
name: Current month performance
overview: Fix the nightly line-item feed so invoiced and delivered dollars exist at all, then replace the placeholder practice/portfolio financial dashboards with a month-to-date view of invoited, delivered, and collected revenue per location, plus forecast and triage worklists with Suno deep links.
todos:
  - id: feed-projection-fix
    content: Fix projectCdrLineItemFromSunoFeedRow to read item_amount, item_price, item_quantity, item_cpt_code, item_taxable, item_tax_amount, item_delivered_at, item_returned_at, item_exchanged_at, and both patient_product_*_date warranty columns; keep amount_adjusted and the API-only payer-split fields excluded
    status: pending
  - id: feed-hash-keys
    content: Add money and delivery columns to LINE_ITEM_FEED_HASH_KEYS and bump SUNO_LINE_ITEM_FEED_HASH_VERSION to 2, so a delivered-only edit produces a new capture and actually applies
    status: pending
  - id: hearing-aid-projection
    content: Project hearing_aid feed Status and Delivered At onto cdr_patient_device, extend HEARING_AID_FEED_HASH_KEYS, bump its hash version
    status: pending
  - id: feed-tests
    content: Add projection, hash, and invoice-total tests using inline synthetic fixtures (nothing from _localdata); assert a delivered-only row change yields a different hash hex
    status: pending
  - id: replay-and-precompute
    content: Add operator-triggered replay of the newest full-snapshot line_item inbound file per practice, then rebuild rpt_org_planner_metric_snapshot; verify org 72 invoiced dollars are non-zero
    status: pending
  - id: financial-types-and-service
    content: Add packages/types/src/api/financialDashboard.ts and a month-to-date service under apps/api/src/services/financial computing invoiced, delivered (with the per-type rule), and collected per location
    status: pending
  - id: financial-routes
    content: "Add /api/financial routes: month-to-date and forecast behind requireFeature; worklist behind requireFeature plus requirePhiAccess with req.audit.log"
    status: pending
  - id: rollup-reuse
    content: Reuse resolvePracticeOrgs and the unattributed sentinel so location, operating unit, practice, and network rollups match the VCP Planner axis, keeping Unattributed visible
    status: pending
  - id: suno-deep-links
    content: Add the non-secret suno.appBaseUrl platform setting and build patient and appointment deep links server-side from ehr_id, keeping slugs as the public handles
    status: pending
  - id: api-client-and-ui
    content: Add packages/api-client methods and replace the practice and portfolio dashboard placeholders with KPI cards, per-location table, forecast, and the three triage worklists, including loading, empty, and error states
    status: pending
  - id: docs-and-tests
    content: Write docs/financial-month-to-date-operations.md, add it to the operator-docs manifest, run pnpm updocs, and add denial, rollup, delivered-classification, time-zone, and query-reset tests
    status: pending
isProject: false
---

# Current-month performance dashboard

Two deliverables. **Part A is a standalone prerequisite PR** — none of the headline numbers exist without it. Part B is the dashboard.

Both are subject to [AGENTS.md](AGENTS.md) and [docs/dev/engineering-standards.md](docs/dev/engineering-standards.md). Part B follows the attribution rules already documented in [docs/vcp-planner-data-and-attribution.md](docs/vcp-planner-data-and-attribution.md) so the two pages reconcile.

---

## Part A (prerequisite PR): nightly line-item feed drops money and delivery fields

### The defect

[`projectCdrLineItemFromSunoFeedRow`](apps/api/src/services/cdr/sunoFeed/projectBillingFeed.ts) reads cells by header name and [`csvRow.ts`](apps/api/src/services/cdr/sunoFeed/csvRow.ts) has no aliasing, so these vendor columns are silently discarded:

- `item_amount` (asked for `total`) -> `totalAmountCents`
- `item_price` (asked for `unit_price`) -> `unitAmountCents`
- `item_quantity` (asked for `quantity`) -> `quantity`
- `item_cpt_code` (asked for `cpt_code`) -> `cptCode`
- `item_taxable`, `item_tax_amount` -> `taxable`, `lineTaxCents`
- `item_delivered_at`, `item_returned_at`, `item_exchanged_at` -> never read
- `patient_product_manufacturer_warranty_expiration_date`, `patient_product_loss_damage_warranty_expiration_date` (asked for short names)

Evidence: org 72 (Suno practice 4204) has 32,999 CSV-sourced line items, all with `total_amount_cents IS NULL`; [`recomputeInvoiceTotals.ts`](apps/api/src/services/cdr/sunoFeed/recomputeInvoiceTotals.ts) therefore stamps $0, and May/Jun/Jul 2026 each report $0.00 across ~500 invoices. Database-wide only 57 line items have `delivered_at`.

Reconciliation check: `SUM(item_amount)` per sale equals the vendor's own `sale.total` for 106,694/106,769 sales (1663) and 15,883/16,043 (4204). That same `sale.total` is what the Sage relay republishes, so this fix makes the dashboard agree with accounting.

### Stay excluded (deliberate, do not "fix")

- `amount_adjusted` -> adjustment detail lives in `cdr_adjustment`; a test asserts `lineAmountAdjustedCents` stays undefined.
- `patient_responsibility`, `insurer_responsibility`, `billable` -> API-only fields.
- `sale.total` / `payments` / `adjustments` / `refunds` / `balance` -> prohibited as fact columns; invoice total stays a derived active-child sum.

### Hash keys are the other half

`cdr_source_capture` is unique on `(orgId, ehrSystem, ehrRecordKind, ehrRecordId, hashVersion, payloadHash)` and [`applyCsvOnlyFeedRow.ts`](apps/api/src/services/cdr/sunoFeed/applyCsvOnlyFeedRow.ts) writes only when the capture is new. `LINE_ITEM_FEED_HASH_KEYS` in [`feedHash.ts`](apps/api/src/services/cdr/sunoFeed/feedHash.ts) has no money or delivery columns, so a row whose only change is "staff marked it delivered" hashes identically and is **never applied**. That is the root cause of the 57-row delivery count.

- Add to `LINE_ITEM_FEED_HASH_KEYS`: `item_amount`, `item_price`, `item_quantity`, `item_cpt_code`, `item_taxable`, `item_tax_amount`, `item_delivered_at`, `item_returned_at`, `item_exchanged_at`, and both `patient_product_*_date` columns.
- Bump `SUNO_LINE_ITEM_FEED_HASH_VERSION` 1 -> 2.

### Replay and downstream rebuild

Nightly files are deltas (35-181 rows) with periodic full snapshots (Sep 4 and Sep 12 were each ~469k rows for 1663). Rather than wait on the vendor:

1. Operator-triggered replay that resets `import_status` / `import_cursor_row` on the newest full-snapshot `cdr_inbound_file` per practice for kind `line_item`. Reuse the existing walker rather than a new import path.
2. `recomputeInvoiceTotals` runs automatically per flushed chunk during that import.
3. Rebuild `rpt_org_planner_metric_snapshot` via [`precomputeVcpPlanner.ts`](apps/api/src/services/vcp/precomputeVcpPlanner.ts) — VCP revenue actuals move from $0 to real dollars for feed-fed orgs, so stale snapshots must not survive.

### Hearing-aid feed (same PR, small)

[`projectHearingAidFeed.ts`](apps/api/src/services/cdr/sunoFeed/projectHearingAidFeed.ts) reads only `has_sale` / `is_in_use` / `is_active` / `discarded_at`. The feed also carries `Status` (`Delivered`, `Exchanged`, `Canceled`, `Returned`, `Checked In`, `Repair Requested`, `On Loan`) and `Delivered At`. Project both so the device record can cross-check line-item delivery. Add to `HEARING_AID_FEED_HASH_KEYS` and bump `SUNO_HEARING_AID_FEED_HASH_VERSION`.

### Tests (must fail without the change)

- Projection: a header row using the real vendor names asserts `totalAmountCents`, `unitAmountCents`, `quantity`, `cptCode`, and `deliveredAt` are populated. Extend the existing `line_item projects type/warranty/tags` case in [`billingFeedImporters.test.ts`](apps/api/src/services/cdr/sunoFeed/__tests__/billingFeedImporters.test.ts), keeping its `amount_adjusted` exclusion assertions.
- Hash: two rows differing **only** in `item_delivered_at` must produce different hex. This is the regression that caused the 57-row count.
- Invoice total: an invoice with two feed line items sums to the expected cents.

Inline synthetic fixtures only. Nothing from `_localdata` or `_sandbox` per [`no-sandbox-in-tests.mdc`](.cursor/rules/no-sandbox-in-tests.mdc).

---

## Part B: the dashboard

### Home

Replace the placeholders behind existing routes and feature keys — no new feature key.

- `/financial/practice` -> [`PracticeFinancialDashboard.tsx`](apps/web/src/components/financial/PracticeFinancialDashboard.tsx), guard `requireFeature('financial.dashboard.practice')`
- `/financial/portfolio` -> [`PortfolioFinancialDashboard.tsx`](apps/web/src/components/financial/PortfolioFinancialDashboard.tsx), guard `requireFeature('financial.dashboard.portfolio')`

The three `*Placeholder.tsx` files under `components/financial/practice/` are replaced.

### Metric definitions

Scoped to the in-progress calendar month in the location's own time zone, excluding invoice `status` in (`draft`, `canceled`) and any row with `deactivated_at`.

- **Invoiced** — `SUM(cdr_line_item.total_amount_cents)` where the parent invoice's `issued_at` falls in the month.
- **Collected** — `cdr_payment.amount_cents` signed through the existing `billingTransactionSignedCents()` helper by `paid_at`, with `cdr_adjustment` reported as a separate line rather than folded into cash.
- **Delivered** — per line item, by type:

```mermaid
flowchart TD
  Line[Line item in month] --> IsDevice{"Hearing Aid, Accessory, or Supply?"}
  IsDevice -->|Yes| Del{"delivered_at set?"}
  Del -->|Yes| Recognize[Delivered]
  Del -->|No| Fit["Not delivered: triage row"]
  IsDevice -->|No| Visit{"Invoice linked to a visit?"}
  Visit -->|"Yes, completed"| Recognize
  Visit -->|"Yes, not completed"| Stuck["Not delivered: triage row"]
  Visit -->|No| Passed{"Service date passed?"}
  Passed -->|Yes| Unverified["Delivered, unverified"]
  Passed -->|No| Pending[Not yet delivered]
```

The unverified bucket is small and benign — September was 14 lines / $1,868 at 1663 (warranty repairs, shipping fees) and 2 lines / $500 at 4204 — so it is surfaced as its own subtotal beneath Delivered, not hidden.

### Rollup axis

Reuse the ladder in [`vcpOrgRollupService.ts`](apps/api/src/services/vcp/vcpOrgRollupService.ts) and the unattributed sentinel in [`vcpAttributedLocation.ts`](apps/api/src/services/vcp/vcpAttributedLocation.ts): location (plus `location_id = 0` Unattributed) -> leaf operating unit -> practice -> network. Same mutually-exclusive scope params as `GET /api/vcp/planner/actuals` (`locationId`, `operatingUnitSlug`, `tagSlug`). Money is additive so rollups are plain sums; keep patient-distinct counts pooled, never averaged.

Note `cdr_invoice.location_id` is NULL for 1,000 of org 8's invoices, so Unattributed must be a real visible bucket, not dropped.

### API

New `apps/api/src/routes/financialDashboard.ts` mounted at `/api/financial`, with a service under `apps/api/src/services/financial/`. Live CDR queries against the current partial month — do **not** extend the T3/T12 snapshot, which is defined over completed months only in [`vcpTrailingWindow.ts`](apps/api/src/services/vcp/vcpTrailingWindow.ts).

- `GET /api/financial/month-to-date` — aggregates per location plus rollups. Money only, no patient rows, so no `requirePhiAccess()`.
- `GET /api/financial/month-to-date/forecast` — scheduled remaining-month opportunities and open invoices that could still convert before month end.
- `GET /api/financial/month-to-date/worklist?kind=...` — patient-level triage rows. Adds `requirePhiAccess()` and `req.audit.log` (actor home user, effective org, resource, action, timestamp; no PHI in `details`).

Types in `packages/types/src/api/financialDashboard.ts`; client methods in `packages/api-client/src/financialDashboard.ts`, imported by the two views.

### Triage worklists

1. **Devices fit but not delivered** — device or accessory line item invoiced this month with `delivered_at IS NULL`. September: $19,950 across 24 lines at 4204, $13,377 across 75 at 1663.
2. **Appointments that should have completed** — `cdr_visit.scheduled_at` in the past with `status` in (`confirmed`, `unconfirmed`, `arrived`, `ready`), evaluated against end-of-day in the location time zone. Rank by invoiced dollars already attached to the visit: 4204 had $5,505 on `Rescheduled` and $3,800 on `Unconfirmed` visits.
3. **Delivered without a serial number** — delivered hearing-aid line item with blank `serial_number`. Runs 2.8-4% of delivered hearing-aid lines. Where the linked `cdr_patient_device` row does carry a serial, show it so the manager can just copy it across; device records are clean in recent months, so this is nearly always a sale-line omission.

### Suno deep links

Add a non-secret `suno.appBaseUrl` tunable (default `https://app.suno.tech`) to [`platformSettingsCatalog.ts`](packages/types/src/platformSettingsCatalog.ts) next to `suno.apiBaseUrl`, matching the `env.ts` fallback as the catalog requires. Per [`aws-hipaa-cloud.mdc`](.cursor/rules/aws-hipaa-cloud.mdc) a non-secret global tunable belongs in `platform_setting`, not Secrets Manager.

Build absolute URLs server-side from `cdr_patient.ehr_id` and `cdr_visit.ehr_id` (`/patients/{patientEhrId}/` and `/patients/{patientEhrId}/appointments/{visitEhrId}`) and return them as a display field. The public handle on every worklist row stays the opaque slug, so done-bar item 1 holds.

### Freshness

Surface last CDR ingest time per practice from `cdr_ingestion_run` / `org_ehr_connection`. A month-to-date number read at 9am reflects last night's feed, and managers must see that.

### Docs

New `docs/financial-month-to-date-operations.md` defining each metric in plain language for operators, cross-linked from [`docs/vcp-planner-data-and-attribution.md`](docs/vcp-planner-data-and-attribution.md) so the two attribution models are visibly the same one. Add to the operator-docs manifest and run `pnpm updocs`. No links to repo-only paths from manifest pages.

### Tests

- Denial: missing `financial.dashboard.practice` returns 403; `canAccessPhi = false` gets no patient rows from the worklist route (redact or 403, not just a hidden nav item).
- Rollup: location subtotals sum to the practice total, with an Unattributed slice present.
- Delivered classification: one case per branch of the diagram, including a device with `delivered_at IS NULL` landing in triage and not in Delivered.
- Month boundary in a non-UTC location time zone.
- Org switch and logout reset React Query (`resetAllQueries`) — stale financials across orgs are a PHI display bug.

---

## Sequencing

Part A ships and deploys first, then the replay runs and the VCP precompute is rebuilt. Verify org 72's May-Jul 2026 invoiced dollars are non-zero and `delivered_at` coverage jumps from 57 rows to roughly 80-90% of recent device lines before starting Part B. Building Part B against $0 invoices would make every number untestable.