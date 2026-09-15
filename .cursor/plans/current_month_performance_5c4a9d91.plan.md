---
name: Current month performance
overview: Replace the placeholder practice/portfolio financial dashboards with a month-to-date view of invoiced, delivered, and collected revenue per location, plus forecast and triage worklists with Suno deep links. Part A code is in; build Part B against local reprocessed data while prod re-drive finishes.
todos:
  - id: financial-types-and-service
    content: "Add packages/types/src/api/financialDashboard.ts and a month-to-date service under apps/api/src/services/financial computing invoiced, delivered (with the per-type rule), and collected per location; name the date basis per metric because they differ and a reader will assume they do not - invoiced by invoice issued_at (Suno service date / sale_service_date), collected by payment paid_at, and delivered by cdr_line_item.delivered_at for device lines (type_code in HAID, ACC, SUP, COIM) or the visit scheduled_at for SVC/FEE lines, deliberately NOT by issued_at - which means a device invoiced in August and delivered in September is September delivered revenue and August invoiced dollars, so the two KPI cards do not reconcile within a month by construction and the page must say so. Name BOTH halves of visit completion because the obvious column is the wrong one: the predicate is cdr_visit.status = 'completed' (the same spelling as in APPOINTMENT_STATUSES / ACTIVE_DATABASE_VISIT_STATUSES, but do not reuse that constant as the completion set - it also contains arrived and ready), and the date is the visit's scheduled_at calendar day and NOT ended_at or visit_anchor_at, because vcpVisitDuration.ts already documents that started_at/ended_at are Suno status-timeline stamps where Completed is often set hours or days after the patient leaves - recognizing on ended_at would move revenue between months on clerical close-out timing and make the month-to-date figure churn as staff catch up on paperwork"
    status: pending
  - id: financial-routes
    content: Add /api/financial routes. month-to-date is money only, no patient rows, so requireFeature alone. forecast is counts and dollars only, no patient rows - remaining-month visits where is_opportunity is true, grouped by location and scheduled_at, PLUS a billing-queue of invoices whose status is ready_to_bill or in_billing, grouped by location only (not by day, not by payment coverage; completed-but-unpaid is Collected vs Invoiced, not this queue) - and defining it that narrowly is what keeps it off requirePhiAccess; the moment it returns a patient list it is a worklist and moves under the PHI guard. worklist adds requirePhiAccess plus req.audit.log and is server-side capped at default 25 / max 100, since the R0 register allows client-side pagination only for small bounded admin lists and explicitly excludes PHI-bearing ones, and worklist 1 alone was 75 rows at one practice in a partial month
    status: pending
  - id: rollup-reuse
    content: Reuse resolvePracticeOrgs and UNATTRIBUTED_LOCATION_ID so location, operating unit, practice, and network rollups match the VCP Planner axis, keeping Unattributed visible as a real bucket since cdr_invoice.location_id is NULL for 1,000 of org 8's invoices; reuse EXCLUDED_INVOICE_STATUSES from vcpPlannerInvoiceWindow.ts (draft, canceled) rather than restating them; apply the EXISTING business-surface prune rather than inventing a third scoping rule - per the Scoped access section of docs/vcp-planner-data-and-attribution.md, non-clinical operating-unit grants prune location slices BEFORE primitives are folded so ancestor totals exclude locations the caller cannot see, which means a unit-scoped user's practice total is a real total of their granted locations; this is a money surface so it prunes, unlike clinical charts which stay practice-wide for a unit-scoped provider per docs/persona-capabilities.md; state plainly in the operator doc that this page will NOT dollar-tie-out against the VCP Planner, because the Planner aggregates by UTC calendar month over completed months from a precomputed snapshot while this view aggregates live rows by the location time zone over an in-progress month, and do not add a reconciliation feature to paper over a definitional difference
    status: pending
  - id: suno-deep-links
    content: Add suno.appBaseUrl to PLATFORM_SETTING_DEFINITIONS beside the existing suno.apiBaseUrl (group suno, field appBaseUrl, default https://app.suno.tech, envVar SUNO_APP_BASE_URL) with a matching getSunoAppBaseUrl fallback in env.ts, since the catalog requires the default and the env.ts fallback to agree; do not derive the app host from apiBaseUrl by string substitution (R6.4) because app.suno.tech and prod.suno.tech are different hosts; build patient and appointment deep links server-side from ehr_id, keeping slugs as the public handles
    status: pending
  - id: api-client-and-ui
    content: Add packages/api-client methods and replace the practice and portfolio dashboard placeholders with one shared layout (KPI cards, per-location table, forecast, triage worklists) including loading, empty, and error states; delete the three persona placeholders and practiceDashboardPersona split rather than filling each with a different view; hide worklists (do not error the page) when canAccessPhi is false so investor portfolio still renders money-only KPIs
    status: pending
  - id: feature-grant-and-persona-check
    content: Operating-unit grant scope is DECIDED, not open - the feature keys stay org-level grants; nonclinical operating-unit scope is a separate row filter that prunes location slices on this money surface per the business-surface rule in rollup-reuse, which also disposes of the revocation question since a unit-scoped membership now yields a unit-scoped view of money rather than a practice-wide one, so no pre-launch grant sweep is required; prove the prune by test rather than by inspection. What remains open is persona overlap - verify docs/persona-capabilities.md, which already lists both dashboards as Shipped and assigns practice to practice manager/provider/PCC and portfolio to org admin/investor/support service, still holds for a view exposing collected cash and per-location revenue, correcting the Shipped status in the same pass, and correcting the Finance row that claims reporting hours feed financial dashboards (they feed VCP capacity, not this month's dollars)
    status: pending
  - id: docs-and-tests
    content: "Write TWO pages, not one, because AGENTS.md separates them and only one is implementable-from: docs/financial-month-to-date-architecture.md carrying the metric definitions, per-metric date basis, delivered-classification rule (type_code), and guard split as the live contract, and docs/financial-month-to-date-operations.md carrying plain-language metric meanings, why this page does not tie out to the VCP Planner, and what each triage worklist asks someone to fix. Add an AGENTS.md pointer-table row for this area. Cross-link from docs/vcp-planner-data-and-attribution.md, add to apps/api/src/operatorDocs/manifest.ts, run pnpm updocs, no links to repo-only paths from manifest pages. Tests: denial per key (missing financial.dashboard.practice 403s the practice routes AND missing financial.dashboard.portfolio 403s the portfolio rollup, since two keys guard two surfaces and one proves nothing about the other); denial cross-org (a caller holding the feature in org A gets no org B dollars, because feature presence is not org scope); denial PHI (canAccessPhi false yields no worklist patient rows, redact or 403, not a hidden nav item); scoped access (a unit-scoped caller sees only granted locations and the practice total equals the sum of those, proving the prune is applied not merely intended); rollup subtotals with Unattributed present; delivered classification one case per diagram branch including COIM as device and FEE as non-device; delivered date basis (a completed visit whose ended_at falls next month still books in the month of its scheduled_at); non-UTC month boundary; and query-reset on org switch and logout"
    status: pending
isProject: false
---

# Current-month performance dashboard

Two deliverables. **Part A code has shipped** ([nightly_line_item_feed_3816b07b.plan.md](nightly_line_item_feed_3816b07b.plan.md), [ADR-0009](docs/adr/0009-prelaunch-billing-purge-and-replay-gap.md)). Local reprocess has been run. Prod purge for org 8 (`cleartonehearingaidlabs` / practice 1663) completed 2026-09-14; the CSV re-drive / harvest is still finishing. This file is Part B, the dashboard — **build against local data**; do not wait on prod dollar verification to start coding.

Both are subject to [AGENTS.md](AGENTS.md) and [docs/dev/engineering-standards.md](docs/dev/engineering-standards.md). Part B reuses the attribution rules already documented in [docs/vcp-planner-data-and-attribution.md](docs/vcp-planner-data-and-attribution.md), so the two pages share one location axis and one scoped-access rule. That is deliberately **not** a claim that their dollars reconcile — they cannot, for the reasons in the rollup section below.

---

## Part B: the dashboard

### Home

Replace the placeholders behind existing routes and feature keys — no new feature key.

- `/financial/practice` -> [`PracticeFinancialDashboard.tsx`](apps/web/src/components/financial/PracticeFinancialDashboard.tsx), guard `requireFeature('financial.dashboard.practice')`
- `/financial/portfolio` -> [`PortfolioFinancialDashboard.tsx`](apps/web/src/components/financial/PortfolioFinancialDashboard.tsx), guard `requireFeature('financial.dashboard.portfolio')`

**Collapse the persona split.** [`PracticeFinancialDashboard.tsx`](apps/web/src/components/financial/PracticeFinancialDashboard.tsx) currently switches on [`practiceDashboardPersona.ts`](apps/web/src/lib/financial/practiceDashboardPersona.ts) into three `*Placeholder.tsx` files. Replace that with **one** shared layout. Delete the placeholders and the persona helper. Worklists render only when `canAccessPhi === true`; an investor on the portfolio route still gets KPI / table / forecast (money only) and a quiet empty worklist region, not a page-level 403.

### Metric definitions

Scoped to the in-progress calendar month in the location's own time zone, excluding invoice `status` in [`EXCLUDED_INVOICE_STATUSES`](apps/api/src/services/vcp/vcpPlannerInvoiceWindow.ts) (`draft`, `canceled`) and any row with `deactivated_at`. Reporting hours do **not** define this month — they are VCP provider-capacity hours.

**Name the date basis per metric, since they differ and a reader will assume they don't.** Invoiced is by invoice `issued_at`; Collected is by payment `paid_at`; **Delivered is by `cdr_line_item.delivered_at` for device lines and by the visit's `scheduled_at` for SVC/FEE lines** — deliberately *not* by `issued_at`. That means a device invoiced in August and delivered in September is September revenue and August invoiced dollars, so Invoiced and Delivered do not reconcile within a month by construction. State that on the page; an unexplained gap between two adjacent KPI cards reads as a bug and will be reported as one.

**`issued_at` is Suno's service date.** There is no `service_date` column. CSV `Service Date` and feed `sale_service_date` both project onto `cdr_invoice.issued_at` ([`sunoInvoiceProjections.ts`](apps/api/src/cdr/adapters/suno/sunoInvoiceProjections.ts), [`columnMaps.ts`](apps/api/src/services/cdr/sunoFeed/columnMaps.ts)). The unverified branch's "service date passed?" test is therefore `issued_at` in the location TZ, already elapsed. Do not look for another column.

**"Visit completion" needs both halves named, because the obvious column is the wrong one.** Completion is the predicate `cdr_visit.status = 'completed'`; the **date** is the visit's `scheduled_at` calendar day, **not `ended_at` and not `visit_anchor_at`**. [`vcpVisitDuration.ts`](apps/api/src/services/vcp/vcpVisitDuration.ts) already establishes why and the same reasoning applies to revenue timing rather than duration: `started_at` / `ended_at` are Suno status-timeline stamps where "Completed is often set hours or days after the patient leaves." Recognizing on `ended_at` would move revenue between months on clerical close-out timing, so a Sept 30 visit closed out Oct 2 would book as October, and the month-to-date figure would churn as staff caught up on paperwork. `scheduled_at` is the day the service was actually rendered and is stable once set. `visit_anchor_at` (`COALESCE(scheduled_at, started_at)`) is the VCP lookback index — do not borrow it here, because a missing `scheduled_at` would then fall through to the clerical stamp this rule is avoiding.

Reuse the `'completed'` **spelling** from [`APPOINTMENT_STATUSES`](packages/types/src/appointmentStatuses.ts). Do **not** reuse `ACTIVE_DATABASE_VISIT_STATUSES` as the completion set — that constant is `['completed', 'arrived', 'ready']` and would count walk-ins still in clinic as delivered revenue.

- **Invoiced** — `SUM(cdr_line_item.total_amount_cents)` where the parent invoice's `issued_at` falls in the month.
- **Collected** — `cdr_payment.amount_cents` signed through the existing `billingTransactionSignedCents()` helper by `paid_at`, with `cdr_adjustment` reported as a separate line rather than folded into cash.
- **Delivered** — per line item, by [`PRODUCT_TYPES`](packages/types/src/productTypes.ts) `type_code`, not by the vendor `item_type` label:

```mermaid
flowchart TD
  Line["Line item on an active, non-draft invoice"] --> IsDevice{"type_code in HAID, ACC, SUP, COIM?"}
  IsDevice -->|Yes| Del{"delivered_at set?"}
  Del -->|Yes| DevRec["Delivered, in the month of delivered_at"]
  Del -->|No| Fit["Not delivered: triage row"]
  IsDevice -->|No| Visit{"Invoice linked to a visit?"}
  Visit -->|"Yes, status completed"| SvcRec["Delivered, in the month of the visit's scheduled_at"]
  Visit -->|"Yes, not completed"| Stuck["Not delivered: triage row"]
  Visit -->|No| Passed{"issued_at elapsed in the location TZ?"}
  Passed -->|Yes| Unverified["Delivered, unverified"]
  Passed -->|No| Pending["Not yet delivered"]
```

**Device branch is physical goods:** `HAID`, `ACC`, `SUP`, and `COIM`. **Non-device** is `SVC` and `FEE` (plus unknown `type_code`). FEE is the warranty-repair / shipping-fee unverified bucket from the September sample.

**The entry node is deliberately not "invoiced this month."** A line enters the Delivered figure on its own delivery date, so the candidate set is every active non-draft line whose *delivery* lands in the month regardless of when it was invoiced — which is the whole point of the August-invoiced / September-delivered case above. The two recognition endpoints are kept separate because they draw the month from different columns.

Worklist 1 below **does** stay framed as invoiced-this-month with `delivered_at IS NULL`, and that asymmetry is intentional: Delivered is an accounting figure keyed on delivery, while worklist 1 is a cleanup queue for work billed this month that nobody has closed out.

The unverified bucket is small and benign — September was 14 lines / $1,868 at 1663 (warranty repairs, shipping fees) and 2 lines / $500 at 4204 — so it is surfaced as its own subtotal beneath Delivered, not hidden.

### Rollup axis

Reuse the ladder in [`vcpOrgRollupService.ts`](apps/api/src/services/vcp/vcpOrgRollupService.ts) (`resolvePracticeOrgs`) and the unattributed sentinel in [`vcpAttributedLocation.ts`](apps/api/src/services/vcp/vcpAttributedLocation.ts) (`UNATTRIBUTED_LOCATION_ID = 0`): location (plus `location_id = 0` Unattributed) -> leaf operating unit -> practice -> network. Same mutually-exclusive scope params as `GET /api/vcp/planner/actuals` (`locationId`, `operatingUnitSlug`, `tagSlug`). Money is additive so rollups are plain sums; keep patient-distinct counts pooled, never averaged.

Note `cdr_invoice.location_id` is NULL for 1,000 of org 8's invoices, so Unattributed must be a real visible bucket, not dropped.

**Scoped access follows the existing business-surface prune — this is settled, not an open question.** Per § Scoped access in [`docs/vcp-planner-data-and-attribution.md`](docs/vcp-planner-data-and-attribution.md), non-clinical operating-unit grants "prune **location slices before** primitives are folded. Ancestor totals therefore exclude locations the caller cannot see." Apply exactly that here: a unit-scoped user's per-location rows and every rollup above them contain only granted locations, so their practice total is a real total of what they can see rather than a platform-wide number they are not entitled to. This is a money surface, so it prunes; contrast [`docs/persona-capabilities.md`](docs/persona-capabilities.md), where clinical charts stay practice-wide for a unit-scoped provider precisely because a chart is not a business surface. Do not invent a third scoping rule for financials.

**This dashboard will not dollar-tie-out against the VCP Planner, and that must be stated rather than discovered.** The Planner aggregates by **UTC** calendar month over **completed** months from a precomputed snapshot; this view aggregates live rows by the **location's** time zone over an **in-progress** month. Two different windows over two different sources cannot agree to the cent, and someone will eventually diff them and file a defect. Say so in the operator doc, and do not add a reconciliation feature to paper over a definitional difference.

### API

New `apps/api/src/routes/financialDashboard.ts` mounted at `/api/financial`, with a service under `apps/api/src/services/financial/`. Live CDR queries against the current partial month — do **not** extend the T3/T12 snapshot, which is defined over completed months only in [`vcpTrailingWindow.ts`](apps/api/src/services/vcp/vcpTrailingWindow.ts).

- `GET /api/financial/month-to-date` — aggregates per location plus rollups. Money only, no patient rows, so no `requirePhiAccess()`.
- `GET /api/financial/month-to-date/forecast` — **counts and dollars only, no patient rows.** Two panels, not one mixed calendar:
  1. **Remaining-month opportunity visits** — `is_opportunity === true` only (`cdr_visit.is_opportunity` is nullable; null is not an opportunity), `scheduled_at` still in this location-TZ month and not yet elapsed, grouped by location and by `scheduled_at` date.
  2. **Billing queue** — invoices with `status` in (`ready_to_bill`, `in_billing`), grouped by **location only**. Ignore payment coverage. This is "sales not finished in Suno," not "unpaid." A completed sale with outstanding insurance/patient balance shows up in Collected vs Invoiced, not here. Invoice status is the sale workflow (`draft` / `ready_to_bill` / `in_billing` / `completed` / `canceled`), populated from feed `status` via [`projectCdrInvoiceFromSunoSaleFeedRow`](apps/api/src/services/cdr/sunoFeed/projectBillingFeed.ts).
  Defining it this narrowly is what keeps it off `requirePhiAccess()`; the moment it returns a patient list it is a worklist and must move under the PHI guard.
- `GET /api/financial/month-to-date/worklist?kind=...` — patient-level triage rows. Adds `requirePhiAccess()` and `req.audit.log` (actor home user, effective org, resource, action, timestamp; no PHI in `details`). **Server-side capped** with a default of 25 and a maximum of 100, per the R0 register entry that makes client-side pagination acceptable only for small bounded admin lists and explicitly excludes PHI-bearing ones. Worklist 1 alone was 75 rows at one practice in a partial month.

Types in `packages/types/src/api/financialDashboard.ts`; client methods in `packages/api-client/src/financialDashboard.ts`, imported by the two views.

### Triage worklists

1. **Devices fit but not delivered** — device-branch line (`type_code` in HAID, ACC, SUP, COIM) invoiced this month with `delivered_at IS NULL`. September: $19,950 across 24 lines at 4204, $13,377 across 75 at 1663.
2. **Appointments that should have completed** — `cdr_visit.scheduled_at` in the past with `status` in (`confirmed`, `unconfirmed`, `arrived`, `ready`), evaluated against end-of-day in the location time zone. Rank by invoiced dollars already attached to the visit; 4204 had $3,800 on `Unconfirmed` visits. **`Rescheduled` is excluded and stays excluded** — a rescheduled visit is not stuck, it has a new appointment, so its $5,505 belongs to the new date and counting it here would double-count. Earlier drafts cited that figure as motivation while the filter dropped it; the filter is right. `no_show`, `canceled`, and `draft` stay out.
3. **Delivered without a serial number** — delivered HAID (and COIM) line item with blank `serial_number`. Runs 2.8-4% of delivered hearing-aid lines. Where the linked [`cdr_patient_device`](apps/api/src/entities/CdrPatientDevice.ts) row (`line_item_id`) does carry a serial, show it so the manager can just copy it across; device records are clean in recent months, so this is nearly always a sale-line omission.

### Suno deep links

Add `suno.appBaseUrl` to `PLATFORM_SETTING_DEFINITIONS` in [`platformSettingsCatalog.ts`](packages/types/src/platformSettingsCatalog.ts), directly alongside the existing `suno.apiBaseUrl`, with a matching `getSunoAppBaseUrl()` fallback in [`config/env.ts`](apps/api/src/config/env.ts):

```ts
{
  key: 'suno.appBaseUrl',
  group: 'suno',
  field: 'appBaseUrl',
  label: 'Suno app base URL',
  helpText: 'Web app origin with no trailing slash. Used to build patient and appointment deep links.',
  valueKind: 'string',
  defaultValue: 'https://app.suno.tech',
  envVar: 'SUNO_APP_BASE_URL',
}
```

This is not an environment variable in the sense of a value someone must set per deploy. The catalog is a **three-layer resolution** that the sibling setting already establishes: an explicitly-set env var wins, otherwise the operator-editable DB row, otherwise the catalog default — and `envVar` is part of every definition in the list, including `suno.apiBaseUrl`. Adding the entry gets the operator surface and the sane default together; the env var is just the existing override lane, not the storage.

Two details make this the right shape rather than a judgment call. The catalog's own contract is that `defaultValue` "must match the `env.ts` fallback for the same tunable," so both pieces are required, not alternatives. And the app host is genuinely distinct from the API host — `app.suno.tech` versus the existing `https://prod.suno.tech` — so it must be its own setting. Deriving one from the other by swapping a hostname segment is exactly what R6.4 prohibits: "Selecting a value by substring... is not configuration, it is inference."

Worth noting for the record that R6.3 forbids vendor endpoints as code defaults, and the existing `suno.apiBaseUrl` default already sits against it. R6.3 is marked Aspirational (CRAFT-008), and matching the established sibling pattern beats inventing a second shape for the same class of value in the same vendor namespace.

Build absolute URLs server-side from `cdr_patient.ehr_id` and `cdr_visit.ehr_id` (`/patients/{patientEhrId}/` and `/patients/{patientEhrId}/appointments/{visitEhrId}`) and return them as a display field. The public handle on every worklist row stays the opaque slug, so done-bar item 1 holds.

### Freshness

Surface last CDR ingest time per practice from `org_ehr_connection.last_sync_at` / `cdr_ingestion_run`, and prefer the latest consumed `sale` / `line_item` inbound file when that is newer — a month-to-date number read at 9am reflects last night's feed, and managers must see that. HTTP harvest `last_sync_at` alone can look fresh while billing files are still importing (the current prod re-drive).

### Docs

Two pages, not one, because AGENTS.md separates them and only one of them is implementable-from:

- `docs/financial-month-to-date-architecture.md` — the metric definitions, the per-metric date basis, the delivered-classification rule (`type_code`), and the guard split. This is the live contract.
- `docs/financial-month-to-date-operations.md` — plain-language metric meanings for operators, why this page does not tie out to the VCP Planner, and what each triage worklist is asking someone to go fix.

Add a pointer-table row in [AGENTS.md](AGENTS.md) for this area (financial dashboards / month-to-date). Cross-link from [`docs/vcp-planner-data-and-attribution.md`](docs/vcp-planner-data-and-attribution.md) so the shared attribution model is visibly shared. Add both pages to [`apps/api/src/operatorDocs/manifest.ts`](apps/api/src/operatorDocs/manifest.ts) and run `pnpm updocs`. No links to repo-only paths from manifest pages.

### Open items to settle during Part B

One review point is recorded here rather than resolved, because inventing a resolution would be worse than naming the gap:

- **Persona overlap.** [`docs/persona-capabilities.md`](docs/persona-capabilities.md) already lists both dashboards as **Shipped** and assigns the practice view to practice manager, provider, and PCC, and the portfolio view to org admin, investor, and support service. Verify those assignments still hold for a view that now exposes collected cash and per-location revenue, and correct the Shipped status while you are in the file. Also correct the Finance row that says reporting hours feed financial dashboards — they feed VCP capacity, not this page.

**Operating-unit grant scope is no longer open.** The feature keys stay org-level. Nonclinical operating-unit scope is a separate row filter (same as IWMS / planner actuals / reporting hours) and it prunes this money surface, per the business-surface rule in the rollup section above. That resolution also disposes of the revocation question: because a unit-scoped membership now yields a unit-scoped view of money rather than a practice-wide one, an existing unit-level grant does not become an over-permission the moment the page starts showing real dollars, so no pre-launch grant sweep is required. Confirm the prune is actually applied by test rather than by inspection.

### Tests

- Denial, per key: missing `financial.dashboard.practice` returns 403 on the practice routes, and missing `financial.dashboard.portfolio` returns 403 on the portfolio rollup — both, since two keys guard two surfaces and a test of one proves nothing about the other.
- Denial, cross-org: a caller holding the feature in org A requesting org B's locations gets no org B dollars. Feature presence is not org scope, and money is the payload most worth proving that on.
- Denial, PHI: `canAccessPhi = false` gets no patient rows from the worklist route (redact or 403, not just a hidden nav item).
- Scoped access: a unit-scoped caller sees only granted locations, and the practice total equals the sum of those granted locations rather than the full practice — the assertion that proves the business-surface prune is applied and not merely intended.
- Rollup: location subtotals sum to the practice total, with an Unattributed slice present.
- Delivered classification: one case per branch of the diagram, including a device with `delivered_at IS NULL` landing in triage and not in Delivered, a `COIM` line following the device branch, and a `FEE` line following the non-device branch.
- Delivered date basis: a visit with `status = 'completed'` whose `ended_at` falls in the next month still books in the month of its `scheduled_at`. This is the test that pins the close-out-timing decision.
- Forecast billing-queue: a `completed` invoice with unpaid balance is **absent**; a `ready_to_bill` invoice is **present**, grouped by location not by day.
- Month boundary in a non-UTC location time zone.
- Org switch and logout reset React Query (`resetAllQueries`) — stale financials across orgs are a PHI display bug.

---

## Sequencing

Part A **code landed in `2d97a46` on `master`** (column maps, hash v2, deliveredAt null-wipe, `cdr-billing-reprocess`, ADR-0009). The Part A plan file's todos are stale (`pending` even though the code shipped). Do not re-implement the feed fix. Local reprocess has been run, so Part B numbers are testable locally.

Prod: org 8 purge finished 2026-09-14 (`payments=49628 adjustments=24288 lineItems=469643 invoices=112986 captures=656602 inboundFiles=37`). CSV re-drive / harvest is still in flight (`already-running` skips on the harvest log). Treat prod dollar verification (non-zero May–Jul invoiced, `delivered_at` off the 57-row floor) as an **ops gate before trusting prod screens**, not as a code-start blocker. The original verification org was 72 (Waterloo / 4204); prod so far is org 8 (Cleartone / 1663) — verify whichever org has finished re-drive first, then the other.
