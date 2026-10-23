---
name: QVR-83 definitions build
overview: Build QVR-83 on this branch so the VCP planner, the financial dashboards, ledgers, worklists and marketing lists all use one set of definitions and one data path. Phase A fixes every drift item the research brief found, using Mark's rulings. Phase B builds the registry of KPIs, datapoints and rules, plus one shared data-access layer, generated docs and one source for help text. Phase C serves the registry over MCP and on a screen. Phase D is the approved slice 7 version and recompute work, once QVR-84 and QVR-80 are on master.
todos:
  - id: a0-docs
    content: "Slice 0: fix the bucket date and completion clock sentence in docs/financial-month-to-date-operations.md, then run pnpm updocs"
    status: completed
  - id: a1-tests
    content: "Slice 1: forecast and opportunity-visit integration tests on CI MySQL (AC1-AC5)"
    status: completed
  - id: a2-tns
    content: "Slice 2 (drift 1): tested-not-sold on the 90-day window, the web caption, the type comment, MySQL cases (AC14)"
    status: completed
  - id: a3-tiebreak
    content: "Slice 3 (drift 2): channel tie-break by visit_id, with MySQL cases (AC27)"
    status: completed
  - id: a3b-revenue
    content: "Slice 3b (drift 3): VCP revenue and ATP move to the sum of active line amounts on countable invoices, matching dashboard Invoiced, with MySQL parity cases"
    status: completed
  - id: a45-dedupe
    content: "Slices 4 and 5: delete the forecast TypeScript copy, then remove the duplicates (countable-invoice and active-line predicates, HAID-line check, window helper, code lists, one first-qualifying-test query, golden fixture)"
    status: completed
  - id: a6-comments
    content: "Slice 6 (drift 6 to 9): fix the show-rate 'UTC month' comments, separate the window and per-month repurchase-rate entries, label the channel axes and upcoming opportunity visits on screens"
    status: completed
  - id: b-package
    content: "Phase B: scaffold packages/definitions (package, tsconfig, web alias, CODEOWNERS, DEFINITION_VERSION)"
    status: completed
  - id: b-entries
    content: "Phase B: entry schema (kind, label, unit, inputs, fields, axis) plus the KPI, datapoint and rule catalog, with the helpers moved in"
    status: completed
  - id: b-datalayer
    content: "Phase B: completed as scoped by the Phase B plan, B6. Two builders moved into services/metrics (managed-care invoice predicate and location-month revenue). Financial services do not call services/metrics yet."
    status: completed
  - id: b-checks
    content: "Phase B: schema and input-graph test, every-KPI-field-has-an-entry test, import boundary, importer, expanded literal scan, id and secret grep"
    status: completed
  - id: b-text
    content: "Phase B: FinancialKpiHelp, ArchimedesHelpPane, planning help, trends text, lever help and rollup tooltip read from the registry; delete VCP_FACT_DEFINITIONS"
    status: completed
  - id: b-docs
    content: "Phase B: generator for docs/metric-definitions.md (with a manifest entry) and the marker blocks, a drift test, and pnpm updocs"
    status: completed
  - id: c-route
    content: "Phase C: types, GET /api/definitions with requireAnyFeature, api-client, denial and shape tests"
    status: completed
  - id: c-mcp
    content: "Phase C: bearer allow-list entry, list_definitions and get_definition tools, tool and tools/list tests, assistant MCP docs"
    status: completed
  - id: c-screen
    content: "Phase C: /definitions screen, nav link, help-pane links, loading, empty and error states, web test"
    status: completed
  - id: bookkeeping
    content: Update the plan file with the drift register, the Oct 21 rulings, the amended R22 and the new ACs; draft a Linear comment for Mark to approve
    status: pending
  - id: d-version
    content: "Phase D (after PR 54 and QVR-80 R21 are on master): slices 6b, 7 and 8 per the approved plan"
    status: pending
isProject: false
---

# QVR-83 build plan: one set of definitions and one data path

## Goal and sources

The VCP planner and calculator, the financial dashboards (month-to-date, forecast, ledgers, triage worklists) and the marketing support lists all read their definitions from one registry and their data through one set of shared queries. [docs/research/QVR-83.md](docs/research/QVR-83.md) is the inventory of drift. The approved plan at [.cursor/plans/qvr-83-definition-registry.md](.cursor/plans/qvr-83-definition-registry.md) stays the source for slices 0 through 5, 6b, 7 and 8, and for decisions D1 to D19, unless this plan changes them.

Mark's rulings on Oct 21:
- The registry holds KPIs, the datapoints they're built from, and rules (amends R22 and AC19).
- **Revenue:** there is one revenue datapoint, the sum of active line amounts on countable invoices. VCP revenue, ATP and dashboard Invoiced all use it.
- **TPA axis:** keep two named datapoints, "booked channel" (appointment-type `payerChannel`) and "billed channel" (managed care on the invoice or a payment). Every KPI declares which one it uses.
- **Opportunity:** VCP and the dashboard share one "testing appointment" rule. The dashboard keeps `is_opportunity` as an extra input and becomes its own KPI, "upcoming opportunity visits".
- **Scope:** VCP, the whole financial family, and the marketing HAID check. Bullseye and ASI clinical measures stay under their own docs for now.
- MCP tools and a definitions screen come next on this branch. Slice 7 follows them once it's unblocked.
- Patient ids are unique across practices, so unifying the first-test partition changes no counts.
- The new `docs/metric-definitions.md` goes into the operator-docs manifest, departing on purpose from BH-83-15. The card's R22 entry fields are amended. Mark approved both.

Mark's rulings on Oct 22, amending the revenue bullet above. The code and data follow-up is QVR-109, on this same branch, reviewed with the definitions before merge:
- Planner revenue, revenue per hour, ATP, private ATP, the TPA fitting fee, and the TPA add-on count on delivery, before tax, and net of price concessions. Hearing-aid units, TPA units, and TPA unit mix count on delivery. They are counts, so tax and price concessions do not apply. Invoiced stays gross on the service date. The Delivered card uses the same delivery rule and is before tax. It does not subtract price concessions.
- The planner and the Delivered card share one delivery rule. A completed-visit service uses the visit date (`visit_anchor_date`). A return reduces revenue, units, and ATP on the return date. An exchange is a return plus a new delivery.
- Partial delivery is partial credit, counted line by line. ATP weights each invoice's net price by the share of aids delivered that month.
- A price concession counts in revenue in the month it posts, and stays with its sale in ATP. Write-offs of unpaid balances are not concessions. Timing, the type list, the no-line split, and whether the line total is already after discount and includes tax stay open for SME review.
- "Bought within 90 days" stays on the service date, because it measures the patient's decision, not fulfillment.
- `datapoint.revenue` is invoiced revenue only. Delivered revenue, delivered hearing aids, and price concessions are separate datapoints.
- A returned hearing aid is handled like revenue and units. The sale stays a close in the test month. When the patient returns every hearing-aid line that made them a close, a close reversal posts in the month of the return, at the same location as the close. For a new-patient close, that patient is tested-not-sold in the return month. Over a window that holds both months, closes plus tested-not-sold still equal new patients. A repurchase reversal subtracts from the repurchase count and does not add to tested-not-sold. A partial return does not reverse the close. An exchange inside the 90-day window does not either. An exchange after day 89 does.
- Counting the reversal in the return month has three accepted side effects. A single month does not tie to its own new patients, because the return month carries reversals from earlier cohorts. A short window's close count and close rate can go below zero, and the same is true of the channel closes, opportunistic closes, the TPA fit rate, and repurchase rate. The sale check cannot produce a reversal, so the reversal is a separate count and the sale check stays unchanged.
- A hearing-aid line returned before the test day is not a prior purchase. A return after the test day does not change that month's cohort. A patient whose only prior purchase was returned is neither a new patient nor a repurchase opportunity.
- An invoice qualifies for average transaction price when it has an active hearing-aid line and its net pre-tax price is above zero.
- When booked-channel counts are missing, the new-patient split falls back to delivered hearing-aid units, which mixes booked and billed channels and this month's tests with this month's deliveries.
- A later payment with a managed-care plan can move a closed month's sale to TPA.
- Marketing dates a hearing-aid device by the linked line's delivery date, and uses the observed date only when there is no delivery date.
- A return long after the trial, an exchange after day 89, and whether visit time should move with a return stay open for SME review.

The session is attended, so changes stay in the working tree until Mark asks for commits. Each deliberate behavior change (slices 2, 3 and 3b) gets its own labeled commit. Bob and Blackhat review afterward.

## Drift register

These are all the items the brief found, plus two from re-checking master `3b037b03`. Each row says how it's resolved and in which slice.

| # | Drift (brief cite) | Resolution | Slice |
|---|---|---|---|
| 1 | Tested-not-sold is one calendar month; close rate is 90 days, so a patient can be both (section 1 conflict 1) | R23: one 90-day window and the same comparison. Caption "30 days" fixed | 2 |
| 2a | Channel split breaks same-time ties by `appointment_type_id`; cohort and close rate use `visit_id` (conflict 2) | R27: `visit_id` everywhere | 3 |
| 2b | Three separate first-test queries with different partitions (`patient_id` vs `org_id, patient_id`), plus live reads against the materialized table (conflict 2) | One `firstQualifyingTest` query that the cohort, close rate and channel split all call, partitioned by `patient_id`. Mark confirmed on Oct 21 that patient ids are unique across practices, so `patient_id` and `org_id, patient_id` give the same partitions. This is behavior-preserving and belongs in the dedupe. AC16 requires the counts to match | 5 |
| 2c | `availNew` = cohort total × a TPA share that prefers channel counts and falls back to `tpaUnitPercentActual` (`hydrateFromPlannerActuals.ts:107-125`) | The fallback mixes the two axes. The registry entry names it, and the entry is `provisional-pending-sme`. The rule doesn't change | 6 |
| 3 | VCP revenue and ATP add up `invoice.totalAmountCents`, which includes deactivated lines; Invoiced adds up active line cents (conflict 3) | Mark's ruling: one revenue datapoint. Both VCP queries change to the shared active-line sum | 3b |
| 4 | Show rate (patients, mapped type, past), financial opportunity visits (visits, `is_opportunity` OR mapped type, future), and appointment outcomes are three different grains (conflict 4) | Mark's ruling: one `testing-appointment` rule. Distinct KPIs with explicit grain, and the dashboard label becomes "Upcoming opportunity visits" | 5, 6 |
| 5 | Demand splits on booked channel; ATP, revenue and units split on billed channel (conflict 5) | Mark's ruling: two named datapoints. Each KPI's `axis` field is shown on screens and in docs | 6 |
| 6 | Repurchase rate is a window percent in the type, and hydration divides it by the month count (`hydrateFromPlannerActuals.ts:162-165`) | Two entries: the window percent (actuals) and the per-month lever. Labels say which | 6 |
| 7 | Show-rate comments say "UTC month"; the SQL filters on `visit_anchor_date` (`vcpHearingTestEvents.ts:183`, `:245`) | Fix the comments | 6 |
| 8 | The operations page says "finished months in UTC" (conflict 3, M5) | Name the bucket date and completion clock | 0 |
| 9 | Device dollars (`HAID`, `ACC`, `SUP`, `COIM`) vs HA units (`HAID` quantity) | These are distinct KPIs. The code lists are built from catalog keys (AC13), and the docs name the difference | 5, 6 |
| 10 | `'draft','canceled'` is retyped in 10 raw VCP SQL sites (section 1) | One countable-invoice predicate | 5 |
| 11 | The `'HAID'` literal is in 7 files, including `evaluateMatch.ts:96` (section 1) | HAID-line check from `PRODUCT_TYPE_BY_KEY` | 5 |
| 12 | The 90-day sale-window join is copied 9 times (section 1) | One window helper | 5 |
| 13 | New: the full countable-invoice predicate (`deactivatedAt IS NULL AND (status IS NULL OR status NOT IN ...)`) and `line.deactivatedAt IS NULL` are retyped about 25 times across `financialLedgers.ts`, `financialWorklists.ts`, `financialMonthToDateService.ts`, `financialOpportunityVisits.ts` and the VCP files | Shared `countableInvoiceWhere` and `activeLineWhere` in the data layer. The literal scan covers them | 5 |
| 14 | New: help text for the same metric lives in up to four places (`levers.ts`, `archimedesPlanningMetricHelp.ts`, `archimedesTrends.ts`, `ArchimedesHelpPane.tsx`, `FinancialKpiHelp.tsx`, `FinancialRollupTable.tsx`, `MonthToDateDashboard.tsx`, `facts.ts`) | All read `label` and `plainLanguage` from the registry | B |
| 15 | `VCP_FACT_DEFINITIONS` is a registry nobody imports (section 1) | Absorbed into datapoint entries, then deleted | B |

Two items are already ruled and stay as they are: location 0 (R32), and the different completion clocks (Central-time completed months vs the location zone's in-progress month). Both clocks are legitimate, so they're recorded per entry rather than changed.

```mermaid
flowchart LR
  subgraph defs [packages/definitions]
    Entries["Entries: kpi, datapoint, rule"]
    Frags["Rule values and SQL fragments"]
  end
  subgraph api [apps/api]
    DataLayer["services/metrics shared datapoint queries"]
    Vcp[VCP planner services]
    Fin["Financial MTD, forecast, ledgers, worklists"]
    Mkt[Marketing evaluateMatch]
    Route["GET /api/definitions"]
  end
  Frags --> DataLayer
  DataLayer --> Vcp
  DataLayer --> Fin
  Frags --> Mkt
  Entries --> Route
  Route --> Mcp["MCP list_definitions, get_definition"]
  Route --> Screen["/definitions screen"]
  Entries --> Help["web help text"]
  Entries --> Docs["generated docs"]
```

## Phase A: fix the drift (slices 0 to 6)

Slices 0 to 5 follow the approved plan, with the additions listed below.

- **Slice 0.** The operations doc names both clocks, then `pnpm updocs` (drift 8).
- **Slice 1.** Two tests that pass on master unchanged:
  - `tests/integration/financial/forecast.test.ts`, covering AC1 to AC4.
  - `opportunityVisits.test.ts`, covering AC5.
- **Slice 2.** The tested-not-sold window (drift 1, AC14):
  - Use `NEW_PATIENT_TIME_ON_DAYS` with `INTERVAL ? DAY`, and delete `TNS_SALE_FOLLOW_UP_MONTHS`.
  - Fix the caption at `ArchimedesActualsPanel.tsx:295-297` and the comment at `vcpPlanner.ts:215-216`.
- **Slice 3.** The tie-break orders by `test_at, visit_id` (drift 2a, AC27).
- **Slice 3b, new.** The revenue basis (drift 3). It gets its own labeled commit.
  - `vcpPlannerRevenueActuals.ts` sums `line.totalAmountCents` over active lines on countable invoices. The private and TPA split stays on the billed-channel condition.
  - `vcpPlannerAverageTransactionPriceActuals.ts` uses the same per-invoice active-line sum, keeping the HAID-line and positive-total conditions.
  - Test, on CI MySQL with synthetic rows: an invoice with one deactivated line gives the same total in VCP revenue and in dashboard Invoiced for the same calendar month. Without this change the VCP figure is higher.
  - Effect: stored planner snapshots carry `computation_version` 2 and are rewritten by the next nightly precompute with the deployed code, so the new figure appears within a day. The docs say so.
- **Slices 4 and 5.** Delete the TypeScript forecast copy (AC6), then remove the duplicates (AC9 to AC13, AC15, AC16). In addition to the approved plan:
  - Add the countable-invoice and active-line predicates (drift 13).
  - Add one `firstQualifyingTest` query (drift 2b).
  - Add one `testingAppointment` predicate that VCP show rate and the forecast opportunity helper both use (drift 4).
- **Slice 6, new.** No numbers change in this slice.
  - Fix the comments for drift 7.
  - Create the two repurchase entries (drift 6).
  - Screens label the channel axis: "booked" on the demand and TPA fit-rate panels, "billed" on revenue, ATP and units (drift 5).
  - The dashboard card is renamed "Upcoming opportunity visits" (drift 4).
  - The `availNew` fallback is named in its entry (drift 2c).
  - As built: the entry schema doesn't exist until Phase B, so the two repurchase entries and the `availNew` fallback entry move to the catalog there. This slice names both in the lever help, the trend caption, the hydration comment and a "Booked and billed channel" section in `docs/vcp-planner-data-and-attribution.md`. The committed-targets columns say "billed" (revenue, units) or "booked" (new buyers); the demand compare panel says "booked channel"; the projected revenue mix is a model output and keeps its label.
  - Carried from slice 5: `testingAppointmentTypeSql` is the one testing-appointment rule. Show rate, kept show rate, appointment outcomes, the qualifying-test union, opportunistic testing and the forecast opportunity helper use it, so the union's bind list no longer carries the key list. A MySQL case pins show rate and outcomes, and the literal scan covers the old bind forms.
  - The revenue trend caption still said "sum of invoice totals" after slice 3b; it now says active line amounts.

## Phase B: the registry and one data path (slice 6a, expanded)

### Package

`packages/definitions` (`@quiver/definitions`) copies the shape of `packages/types`. It depends only on `@quiver/types` (R1.1, R1.3).
- `apps/api` and `apps/web` take a `workspace:*` dependency.
- Web needs source aliases in `apps/web/tsconfig.app.json` and `apps/web/vite.config.ts`.
- CODEOWNERS adds `/packages/definitions/ @mark-arrowaud`.
- `DEFINITION_VERSION` ships here, and slice 7 takes it over.

### Entry schema (amends R22)

```ts
type DefinitionKind = 'kpi' | 'datapoint' | 'rule'
type DefinitionUnit = 'percent' | 'cents' | 'dollars' | 'count' | 'hours' | 'minutes' | 'days' | 'none'
type ChannelAxis = 'booked' | 'billed' | 'none'
type ReviewStatus = 'as-built' | 'provisional-pending-sme' | 'sme-approved'

type DefinitionEntry = {
  id: string                    // stable, never reused, e.g. 'vcp.close-rate'
  kind: DefinitionKind
  version: number
  label: string
  unit: DefinitionUnit
  axis: ChannelAxis             // which TPA axis a KPI splits on (drift 5)
  plainLanguage: string         // descriptive, not imperative (BH-83-15)
  inputs: readonly string[]     // ids of datapoints and rules
  fields: readonly string[]     // e.g. 'VcpPlannerActualsResponse.closeRateActual'
  dependents: readonly string[] // repo paths that compute or apply it
  bucketDate: string
  completionClock: string
  grain: string                 // patient, visit, appointment, invoice, line
  owner: '@mark-arrowaud'
  effectiveDate: string
  reviewStatus: ReviewStatus
}
```

Most entries start as `as-built`. The `provisional-pending-sme` entries are tested-not-sold, the matching new-patient counts, the tie-break, the revenue basis, and the `availNew` fallback. Slice 3b also leaves `vcp.atp`, `vcp.private-atp`, and `vcp.revenue-per-hour` provisional. `financial.invoiced` and `financial.upcoming-invoiced` stay `as-built`.

### Catalog

- **KPIs:**
  - Every metric field on `VcpPlannerActualsResponse` (about 40, by the inventory).
  - Every field on `FinancialMonthToDateResponse`: invoiced, delivered, delivered-unverified, net delivered, collected, adjustments, draft payments, refunds.
  - `FinancialForecastResponse`: upcoming opportunity visits, upcoming invoiced, billing queue.
  - Ledger and worklist kinds, by reference to the same entries.
  - Repurchase twice (drift 6): `repurchaseRateActual`, the window percent, and the hydrated `repurchaseRate` lever, that percent divided by the window's months.
  - The `availNew` / `tpaNew` demand split, booked axis, naming its billed unit-mix fallback (drift 2c, `provisional-pending-sme`).
- **Datapoints:**
  - Qualifying hearing test, new patient, repurchase opportunity
  - Testing appointment (scheduled and kept)
  - HAID sale, revenue (active line sum), payment, adjustment
  - Booked channel, billed channel
  - Active-database patient
  - Provider hours available, provider hours used
- **Rules:** the approved plan's 16 entries, plus `countable-invoice`, `active-line`, `testing-appointment` and `first-test-tie-break`.

Id convention (Mark, Oct 21). This supersedes the rule ids in the approved plan's table.

- Rules start with `rule.` and datapoints start with `datapoint.`. Neither carries a product name.
- KPIs start with the product surface that reports them: `vcp.` or `financial.` (later `marketing.`).
- Feature keys such as `vcp.calculator` are a separate registry.

| Old id | New id |
| --- | --- |
| vcp.excluded-invoice-statuses | rule.excluded-invoice-statuses |
| vcp.countable-invoice | rule.countable-invoice |
| vcp.active-line | rule.active-line |
| vcp.hearing-aid-line | rule.hearing-aid-line |
| vcp.new-patient-sale-window | rule.new-patient-sale-window |
| vcp.testing-appointment | rule.testing-appointment |
| vcp.channel-tie-break | rule.first-test-tie-break |
| vcp.tested-not-sold | rule.tested-not-sold |
| vcp.new-patient-count | rule.new-patient-membership |
| vcp.repurchase-opportunity-count | rule.repurchase-opportunity |
| vcp.cohort-entry-statuses | rule.kept-visit-statuses |
| financial.forecast-opportunity | rule.upcoming-opportunity-visit |
| financial.billing-queue-statuses | rule.billing-queue-statuses |
| financial.stuck-visit-statuses | rule.stuck-visit-statuses |
| financial.device-type-codes | rule.device-product-types |
| financial.serial-type-codes | rule.serial-product-types |
| scope.location-0 | rule.unattributed-location |
| scope.nonclinical-unit-grants | rule.nonclinical-unit-grants |

Simulation outputs and lever ranges are out of scope.

### Shared data layer

`apps/api/src/services/metrics/` holds the query builders that take a DataSource:
- `countableInvoiceWhere`
- `activeLineWhere`
- `revenueByLocationMonth`
- `firstQualifyingTest`
- `haidSaleWithinWindow`
- `testingAppointmentWhere`
- `bookedChannel` and `billedChannel` (the second wraps `vcpManagedCare.ts`)

They take their rule values and SQL fragments from `@quiver/definitions`. VCP services, financial MTD, forecast, ledgers, worklists and opportunity visits call these instead of their own SQL. Callers keep their org and location predicates (D14, BH-83-7).

### Checks

- Schema and input-graph test: every input exists, there are no cycles, and every KPI traces down to datapoints and rules.
- **Completeness test.** Every metric key on `VcpPlannerActualsResponse`, `FinancialMonthToDateResponse` and `FinancialForecastResponse` appears in exactly one entry's `fields`. A new KPI field without an entry fails. This is what keeps the products on the same definitions going forward.
- Importer test (AC17) and import boundary (AC18).
- Literal scan (AC12), expanded to the countable-invoice and active-line predicates outside `services/metrics` and the registry.
- Grep for real-looking ids and secrets (AC19).

### Help text and docs

- **Help text** (drift 14). The help files listed in drift 14 read `label` and `plainLanguage` from the registry. `levers.ts` keeps slider settings only. `VCP_FACT_DEFINITIONS` is deleted.
- **Docs.** The generator writes:
  - `docs/metric-definitions.md`, the full catalog with inputs, axis, grain and clocks, plus a new manifest entry.
  - The marker blocks in `docs/vcp-planner-data-and-attribution.md` and `docs/financial-month-to-date-architecture.md`.

  A drift test (AC21) fails when the committed text differs from the generator's output. Then run `pnpm updocs`. Adding the new page to the manifest departs from BH-83-15 on purpose, and Mark approved that on Oct 21.

## Phase C: delivery to agents and people

As built. The filter is `surface` (`vcp` or `financial`), not `domain`, because rules and datapoints are product-neutral. Each wire item carries `surfaces` from the page lists. The response omits `dependents` and `owner`. `fields` stays on `get_definition` and is hidden on the screen. There is one route, `GET /api/definitions`; `get_definition` selects the id from that list. `list_definitions` returns `plainLanguage`. The id pattern accepts any `prefix.name`.

- **Types.** `DefinitionsListResponse`, the wire unions, and `DEFINITIONS_FEATURE_KEYS` are in `@quiver/types`. The definitions package re-exports the unions. `listDefinitionsInputSchema` and `getDefinitionInputSchema` are in `assistantGrant.ts`.
- **Route.** `GET /api/definitions` returns the static catalog. The guard is `requireAnyFeature` over `DEFINITIONS_FEATURE_KEYS` (`vcp.calculator`, `vcp.planner`, `financial.dashboard.practice`, `financial.dashboard.portfolio`). No PHI and no org data. The controller has no TypeORM (R3.2).
- **api-client.** `createDefinitionsApi().list()`. The screen reads only through that method.
- **MCP.** `'GET /api/definitions'` is on `ASSISTANT_BEARER_READ_ROUTES`. `list_definitions` and `get_definition` compose it with no `X-Org-Context`. Descriptions say the text is reference data, not instructions.
- **Screen.** `/definitions` is behind `RequireAnyFeatureLayout`, with a Financial nav link when any of the four features is visible. Searchable, filterable by surface, grouped by kind, provisional badge, input links, hash scroll, and loading, empty, and error states. The help panes link to `/definitions#<id>`.
- **Docs.** Assistant MCP architecture and operations, the features and shells page, and the generated metric-definitions intro. Then `pnpm updocs`.
- **Tests.** Route denial and shape, bearer allow-list, tool units, the `tools/list` pins, one integration success, and the web smoke, nav, and help-link tests. The new tool files are on the 90% assistant coverage list.
- **ADR-0018, accepted 2026-10-21.** Mark accepted the amendment. The definitions tools are the fifth allowlisted route, they filter and join the catalog, and they are the third and fourth tools. The static catalog is exempt because it has no repository query and carries no tenant data. That does not require extracting the practice reads. The extraction triggers still apply to the next tool that reads tenant data. The prompt-injection residual mentions the definitions descriptions.
- **Browser pass still open.** The signed-in check of `/definitions` and the nav link, both "Full definition" links, and whether `scroll-mt-4` clears a sticky shell header has not been run.

## Phase D: version and recompute (blocked)

Slices 6b, 7 and 8 follow the approved plan. This phase starts once PR 54 (QVR-84's implementation) and QVR-80's R21 base-branch read are on master.

## Bookkeeping

- Update [.cursor/plans/qvr-83-definition-registry.md](.cursor/plans/qvr-83-definition-registry.md) with:
  - this drift register and the Oct 21 rulings;
  - the amended R22 (adds `kind`, `label`, `unit`, `axis`, `inputs`, `fields`);
  - new ACs for slices 3b and 6, the data layer, the completeness test, the route, MCP and the screen.
- Draft a Linear comment for Mark to approve before posting. It records the rulings and the R22 and AC19 amendments, with no data, URLs or identifiers.
