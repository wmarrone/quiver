---
name: Valuation Calculator app
overview: Add a new "Valuation Calculator" route bundle to apps/web that reimplements the legacy Acquisitions-dev three-page workflow using Quiver's existing UI/architecture conventions. Phase 1 keeps the legacy's localStorage persistence model with a debug button that opens stored state as JSON in a new window. Phase 2 (server-side named "Valuation" entity) is deliberately deferred.
todos:
  - id: deps-and-types
    content: Add @tanstack/react-table to apps/web; create packages/types/src/valuation/{index.ts,types.ts,parameterCatalog.ts}. Vendor the 56-row catalog from Acquisitions-dev/data/GetParametersWithSchema.json into parameterCatalog.ts as a TS literal (sorted by sequence, value field dropped); add Parameter / ParameterType (Amount|Percentage|Calculated) / LocationSize / ParameterOverrides / PnlSummaryDeltas types; re-export from packages/types/src/index.ts.
    status: completed
  - id: engine
    content: Implement apps/web/src/lib/valuation/engine.ts as a pure module mirroring legacy useParameterCalculation (getValue, getMonthlyValue, calculateMonthlyValue switch, all total fns, computeAcquisitionSummary, computeValuationTable). No React, no localStorage.
    status: completed
  - id: engine-tests
    content: "Add apps/web/src/__tests__/valuation/engine.test.ts: golden tests against the vendored catalog. Concrete assertions include (small, no overrides, locationCount=1) HASales monthly = 8 * 2700 * 0.9 * 2 = 38880; serviceCost = 3 * 425 * 1.0 * 2 = 2550; totalRevenue ≈ 43,490.64; HARevnue = 700 * 8 * 0.9 * 2 = 10080. Cover every per-id calculateMonthlyValue case, all 6 total functions, multi-mode scaling (verify ids 42/43/48 are NOT scaled, others are), salary monthly=annual/12 for 51/53/55, valuation table math for default [5..10] multiples, and the 49/50 default-driven P&L Summary back-propagation."
    status: completed
  - id: storage
    content: Build apps/web/src/lib/valuation/storage.ts (typed get/set per slice + event bus) and apps/web/src/hooks/useValuationStorage.ts (useSyncExternalStore subscriptions). Add storage round-trip and event-propagation tests.
    status: completed
  - id: calc-hook
    content: Add apps/web/src/hooks/useValuationCalc.ts to memoize engine outputs from the current store snapshot.
    status: completed
  - id: layout
    content: Build apps/web/src/routes/valuation/ValuationLayout.tsx with sub-nav, LocationSizeSelector (small/large/multi + conditional count, default 10), and StorageInspectorButton that opens window.open with JSON snapshot.
    status: completed
  - id: params-page
    content: Build apps/web/src/routes/valuation/parameters.tsx + components/valuation/PnlDetailTable.tsx using TanStack Table (grouping, synthetic subtotal rows, type-specific editable cells, reset button, and the cross-page write to pnlsummary_${size} when a Revenue/COGS/49/50 param changes).
    status: completed
  - id: pnl-summary-page
    content: Build apps/web/src/routes/valuation/pnl-summary.tsx + components/valuation/PnlSummaryTable.tsx with the fixed 12-row table, editable coordinates (improve cols 1/4/5/6/7, proforma cols 2/10/12), and exact back-propagation rules.
    status: completed
  - id: acq-summary-page
    content: Build apps/web/src/routes/valuation/index.tsx + components/valuation/AcquisitionSummaryTables.tsx (summary + editable-multipliers valuation table). Subscribe to valuation:storage events; no polling.
    status: completed
  - id: wire-routes-and-nav
    content: Register /valuation/* in apps/web/src/App.tsx inside ProtectedRoute (no admin gate), and add a 'Valuation Calculator' entry to the global app shell sidebar.
    status: completed
  - id: smoke-tests
    content: Add apps/web/src/__tests__/valuation/routes.smoke.test.tsx that renders each route under a MemoryRouter and asserts headings + table render without throwing.
    status: completed
  - id: manual-verification
    content: Run pnpm --filter @quiver/web test, pnpm --filter @quiver/web typecheck, pnpm --filter @quiver/web lint, and exercise the three pages in pnpm dev (small/large/multi, edit a percentage on Parameters, edit row 10 on P&L Summary, change EBITDA multiples, click 'View storage').
    status: completed
isProject: false
---

## Scope (Phase 1)

- Three pages, all under one new top-level route bundle, available to any authenticated user (no `requireAdmin` / `requirePlatformAdmin` / `X-Org-Context`).
- Calculation engine rewritten from scratch (no legacy code copied), preserving the legacy formulas exactly.
- Persistence: browser `localStorage`, keyed by `locationSize`, identical key shapes to the legacy.
- "View storage" button on each page that opens a new window with the current localStorage state pretty-printed as JSON.
- Parameter catalog seeded from the extracted legacy snapshot at `Acquisitions-dev/data/GetParametersWithSchema.json` (56 rows). Vendored into `@quiver/types` as a typed TypeScript constant — no runtime dependency on the legacy Postgres DB or HTTP endpoint.

## Out of scope (defer to Phase 2 plan)

- Server-side `Valuation` entity, list/save/load/share/duplicate, org pinning, parameter editor admin UI, permission tiers, audit events, exporting to PDF/Excel.

## Decisions baked in (override before I implement if any are wrong)

- Route prefix is `/valuation` (top-level, sibling of `/admin` and `/users`).
- The `multi` location-size profile keeps the legacy's quirks: `multi` defaults derive from the `large` row, not a separate `multi` column; `locationCount` defaults to 10.
- Parameter ids and special-case rules from `useParameterCalculation` are reproduced verbatim (ids 42/43/48 not multiplied by `locationCount`; ids 51/53/55 are annual salaries). Concrete defaults for the improvement-percent driver rows now come straight from the extracted catalog: id 49 (Revenue Improvement) = 10% small / 9% large; id 50 (Cost of Goods Sold improvement) = 18.20% small / 25.20% large. The legacy 10/5 hardcoded fallback is no longer needed (the rows always exist).
- The catalog has **three** `type` values, not two: `Amount`, `Percentage`, `Calculated`. `Calculated` heads (ids 1, 6, 7, 13, 15, 44, 45) are derived from other parameters and are **never** editable on the Parameters page.
- We add `@tanstack/react-table` to `apps/web` for the dense P&L grid (already a workspace dep via `@quiver/ztheme`); shadcn's `Table` primitive in `@quiver/core-ui` is used for simple tables.
- "View storage" opens a new `window.open()` with a small inline HTML page containing `<pre>${JSON.stringify(...)}</pre>` (no extra route, no copy-to-clipboard wiring).
- The legacy's 500 ms polling is replaced with a same-tab event bus (`window.dispatchEvent(new CustomEvent('valuation:storage'))` after every write, plus the standard `storage` event for cross-tab sync). No polling.
- Bugs in the legacy that we silently fix in the rewrite: `HARevnue` / `Commision` typos in the **engine** (variable names), numeric-vs-string keys for `parameterValues`, and the misleading "multi default = small/large only" inside `getSalaryAnnualValue`. Typos in the **catalog data** itself (head text "Earbolds", "Repairs & Maintance", "Commision", trailing space on "Accounting ") are preserved verbatim so cell values match legacy snapshots; a separate Phase 2 cleanup pass corrects them once the catalog moves server-side. Behavior with no overrides should match the legacy outputs exactly (verified by golden tests).

## Parameter catalog (extracted from legacy)

Source of truth: `Acquisitions-dev/data/GetParametersWithSchema.json` (56 rows from the legacy `GET /Parameter/GetParametersWithSchema` snapshot). We vendor these into `packages/types/src/valuation/parameterCatalog.ts` as a TypeScript array literal with a strict `Parameter` row type. Notes from the data that affect implementation:

- Sort the catalog by `sequence` (not `parameter_id`) — the JSON has id 56 immediately before id 55, and the rendered category/sub_category ordering depends on `sequence`.
- The JSON's `value` field is always 0 (the legacy SQL never selected it). We drop it from the TS type.
- There is no `multi` column in the data; `multi` is purely derived (`large × locationCount`, with the 42/43/48 unit-price exception).
- Categories (5): `Revenue`, `Cost Of Goods`, `Operating Expenses`, `Assumptions`, `Compensation`.
- The `Assumptions` category uses sub_category `"Assumptions"` (same string), which triggers the legacy's "skip the sub_category header row when `category === sub_category`" rendering rule on the Parameters page. Our `PnlDetailTable` keeps that rule.
- Compensation has 3 sub_categories: `Provider`, `Tech`, `Office Manager`. Each has a `Salary` row (`Amount`) and a commission row (`Percentage`). Note: legacy default for `Tech.Salary` (id 53) is **0** for both small and large — meaning a default-state P&L has no tech-line payroll until the user enters one.
- Confirmed special-id semantics from the data:
  - `40` Patients (Amount, small=8 / large=12) — counts, render without currency.
  - `41` Binaural rate (Percentage, 90/90).
  - `42` HA ASP (Amount, small=2700 / large=2175). Larger clinics carry a lower ASP.
  - `43` HA COGS (Amount, small=700 / large=670). Per-unit price; not multiplied by `locationCount`.
  - `46` Patients (TPA) (Amount, small=3 / large=0). Larger clinics do no TPA in the default model.
  - `47` Binaural rate (TPA) (Percentage, 100/100).
  - `48` Dispense fee per unit (Amount, 425/425). Per-unit price; not multiplied by `locationCount`.
  - `49` Revenue Improvement (Percentage, **10/9**) — default driver for the P&L Summary "Revenue improvement %" cell.
  - `50` Cost of Goods Sold (Percentage, **18.20/25.20**) — default driver for the P&L Summary "COGS %" cell.
  - `51,53,55` Salaries (Amount, annual): Provider 55000/70000, Tech 0/0, Office 37000/37000. Engine divides by 12 for monthly.
  - `52,54,56` Commissions (Percentage): Provider 6/6, Tech 0/2, Office 1/1.
- "Implementation quirks to preserve" (now visible in the data, worth a code comment):
  - Param **44** (HA gross margin, Calculated) returns `(asp - haCogs) / asp * 100`.
  - Param **45** (Gross margin, Calculated) returns `grossProfit / totalRevenue * 100`.
  - Param **7** (HA COGS, Calculated) returns `HARevnue` in dollars but the legacy Parameters page displays `100 - getMonthlyValue(44)` in the Current Value cell, i.e. the implied "HA COGS as % of ASP". `PnlDetailTable` reproduces this.

## Architecture

```mermaid
flowchart LR
  User((Authenticated user))
  Shell[AppShell + Sidebar]
  Layout[ValuationLayout]
  AcqSummary[/valuation/]
  PnlSummary[/valuation/pnl-summary]
  Parameters[/valuation/parameters]
  Engine[valuation/engine.ts<br/>pure calculation module]
  Catalog[types/valuation/parameterCatalog.ts<br/>seed parameter list]
  Storage[useValuationStorage<br/>useSyncExternalStore over localStorage]
  Bus[valuationStorageBus<br/>CustomEvent + storage event]
  LS[(browser localStorage)]

  User --> Shell --> Layout
  Layout --> AcqSummary
  Layout --> PnlSummary
  Layout --> Parameters
  AcqSummary --> Engine
  PnlSummary --> Engine
  Parameters --> Engine
  Engine --> Catalog
  AcqSummary --> Storage
  PnlSummary --> Storage
  Parameters --> Storage
  Storage <--> Bus
  Storage <--> LS
```

## File layout (new)

- `packages/types/src/valuation/index.ts` — barrel
- `packages/types/src/valuation/parameterCatalog.ts` — vendored from `Acquisitions-dev/data/GetParametersWithSchema.json`; exports a `readonly Parameter[]` literal sorted by `sequence`. Drops the always-zero `value` field from the source. Header comment cites the source file and snapshot date.
- `packages/types/src/valuation/types.ts` — `LocationSize` (`'small' | 'large' | 'multi'`), `ParameterType` (`'Amount' | 'Percentage' | 'Calculated'`), `Parameter` (`{ parameter_id, sequence, category, sub_category, head, type, small, large }`), `ParameterOverrides` (`Record<number, number>`), `PnlSummaryDeltas` (`{ 1, 2, 4, 5, 6, 7, 10, 12: number }`), `ValuationStorageSnapshot`
- `apps/web/src/lib/valuation/engine.ts` — pure functions: `computeMonthly`, `computeAnnual`, `computeAcquisitionSummary`, `computeValuationTable` (preserves all legacy formulas; no React)
- `apps/web/src/lib/valuation/storage.ts` — typed get/set per slice + event bus
- `apps/web/src/hooks/useValuationStorage.ts` — `useSyncExternalStore` wrappers per slice
- `apps/web/src/hooks/useValuationCalc.ts` — memoized engine results given the current store
- `apps/web/src/routes/valuation/ValuationLayout.tsx` — sub-nav, location-size selector, "View storage" button
- `apps/web/src/routes/valuation/index.tsx` — `AcquisitionSummaryRoute`
- `apps/web/src/routes/valuation/pnl-summary.tsx` — `PnlSummaryRoute`
- `apps/web/src/routes/valuation/parameters.tsx` — `ParametersRoute`
- `apps/web/src/components/valuation/LocationSizeSelector.tsx` — Select (small/large/multi) + conditional `locationCount` input (default 10)
- `apps/web/src/components/valuation/StorageInspectorButton.tsx` — opens a new window containing `<pre>` of the current snapshot
- `apps/web/src/components/valuation/PnlDetailTable.tsx` — TanStack-Table grid; injects synthetic subtotal rows
- `apps/web/src/components/valuation/PnlSummaryTable.tsx` — fixed-row pre-acq / improvement / pro forma table with editable cell coordinates
- `apps/web/src/components/valuation/AcquisitionSummaryTables.tsx` — summary table + editable EBITDA-multiple valuation table
- `apps/web/src/__tests__/valuation/engine.test.ts` — golden tests
- `apps/web/src/__tests__/valuation/storage.test.ts` — round-trip + cross-page sync via the event bus
- `apps/web/src/__tests__/valuation/routes.smoke.test.tsx` — render each page in isolation

## File changes (existing)

- `apps/web/src/App.tsx` — register `/valuation/*` routes inside `<ProtectedRoute>` (no `AdminGate`):

```tsx
<Route element={<ProtectedRoute />}>
  <Route path="/valuation" element={<ValuationLayout />}>
    <Route index element={<AcquisitionSummaryRoute />} />
    <Route path="pnl-summary" element={<PnlSummaryRoute />} />
    <Route path="parameters" element={<ParametersRoute />} />
  </Route>
</Route>
```

- Global app shell sidebar (`AdminLayout.tsx` / `OrgAdminLayout.tsx` / shared shell config — confirm during implementation) — add a "Valuation Calculator" entry visible to all authenticated users.
- `apps/web/package.json` — add `@tanstack/react-table` (matching the version already in `apps/ztheme/package.json`).
- `packages/types/src/index.ts` — re-export the `valuation/*` barrel.

## Calculation engine (pure module, mirrors legacy `useParameterCalculation`)

Public surface; all pure, taking `(catalog, overrides, locSize, locCount)`:

- `getValue(parameterId, isPercent?)` — resolves override vs default; multi-scaling rules: skip multiply when `isPercent`, when id ∈ `[42, 43, 48]`, or when value is user-edited.
- `getSalaryAnnual(id)` / `getSalaryMonthly(id)` for ids `51, 53, 55` (annual / 12).
- `calculateMonthlyValue(parameterId)` — exact switch from legacy (cases 1–16, 41, 44, 45, 47, 51–56).
- `getMonthlyValue(param)` — branches on `type`: `Amount` reads `getValue` with multi-scaling; `Percentage` and `Calculated` both delegate to `calculateMonthlyValue` (they are never read from override storage).
- `getTotalRevenue` / `getTotalCogs` / `getTotalPayroll` / `getTotalMarketing` / `getTotalRent` / `getOtherExpenses`.
- `computeAcquisitionSummary(...)` — pre-acq / cogs-savings / revenue-marketing-enhancement / pro-forma columns.
- `computeValuationTable(epaMultipliers, EBITDA, pfEBITDA, annualRevenue, improveRevenue)` — `purchase`, `epa`, `rpa`, `epf`, `rpf` rows.

Implementation note: the engine does not read the DOM, React, or `localStorage`. All inputs are arguments, all outputs are plain values.

## Storage layer

Three localStorage slices (legacy-compatible keys), each wrapped behind a typed accessor and a `useSyncExternalStore` subscription:

- `parameter_${locationSize}` → `Record<number, number>` (override map; numeric keys, not string-coerced — fix from legacy).
- `pnlsummary_${locationSize}` → `{ 1, 2, 4, 5, 6, 7, 10, 12 }` numeric deltas.
- `epaMultipliers` → `number[]`, default `[5, 6, 7, 8, 9, 10]`.

Mutations broadcast `window.dispatchEvent(new CustomEvent('valuation:storage', { detail: { key } }))`. Hooks subscribe to both that event and the native `storage` event so all three open pages see writes immediately. No `setInterval`.

## UI behavior per page

- **Parameters / P&L Detail** (`parameters.tsx`)
  - TanStack Table grid grouped `category → sub_category → head`; rows for ids 49 and 50 hidden (used only as P&L Summary improvement-percent drivers).
  - Skip the sub_category header row when `category === sub_category` (matches the data: applies to all `Assumptions` rows).
  - Columns: Current Value, Monthly, Annual, Small, Large, Multi. Patient counts (ids 40, 46) render without currency; all other Amount values render as USD.
  - Synthetic subtotal rows: provider/tech/office totals, marketing/rent/payroll/other totals, revenue total, COGS total, gross profit, opex total, EBITDA, margin.
  - Editability: Current Value editable for `Percentage` heads; Monthly editable for `Amount` heads except `[51, 53, 55]`; Annual editable only for `[51, 53, 55]`. `Calculated` heads are never editable.
  - Param 7 quirk: Current Value cell displays `100 - calculateMonthlyValue(44)` (the implied HA COGS rate as a percentage), even though `getMonthlyValue(7)` returns dollars elsewhere.
  - "Reset" button clears `parameter_${size}` for the current size only.
  - On save of any param classified as Revenue/COGS contributor or id 49/50, recompute and write `pnlsummary_${size}` (same trigger as legacy).
- **P&L Summary** (`pnl-summary.tsx`)
  - Fixed 12-row table; editable coordinates: Improvement column for rows 1, 4, 5, 6, 7; Pro forma column for rows 2, 10, 12.
  - Back-propagation rules (transcribed exactly):
    - Edit row 2 → set 12 = `round(value / (annualRevenue + improve[1]) * 100, 2)`
    - Edit row 1 → set 10 = `round(value / annualRevenue * 100, 2)`
    - Edit row 10 → set 1 = `round(value * annualRevenue / 100, 2)` and 2 = `round(improve[12] * (annualRevenue + new1) / 100, 2)`
    - Edit row 12 → set 2 = `round(value * (annualRevenue + improve[1]) / 100, 2)`
- **Acquisition Summary** (`/valuation` index)
  - Summary table: Revenue / EBITDA / Margin × Pre-Acquisition / COGS Savings / Revenue Marketing Enhancement / Pro Forma.
  - Valuation table: editable EBITDA multipliers (default `[5, 6, 7, 8, 9, 10]`); columns purchase / epa / rpa / epf / rpf.
  - Subscribes to `valuation:storage` events instead of polling.

## "View storage" button

Header of `ValuationLayout`, opens a new window with:

```ts
const w = window.open('', '_blank', 'width=720,height=640')
w?.document.write(`<title>Valuation storage</title>
  <pre style="font:12px ui-monospace; padding:16px;">${escapeHtml(
    JSON.stringify(loadFullSnapshot(), null, 2)
  )}</pre>`)
w?.document.close()
```

`loadFullSnapshot()` returns `{ parameter_small, parameter_large, parameter_multi, pnlsummary_small, pnlsummary_large, pnlsummary_multi, epaMultipliers }`.

## Tests (Vitest)

- `engine.test.ts` — golden tests: default small / large / multi outputs with no overrides, each special-id case (42/43/48/49/50/51/53/55), every total function, the valuation table math.
- `storage.test.ts` — write → read round-trip per slice, custom-event broadcast, cross-tab `storage` event handling, snapshot inspector output shape.
- `routes.smoke.test.tsx` — render each route inside a memory router, assert headings + that the table renders.

## Phase 2 (separate plan, not implemented now)

- `Valuation` TypeORM entity (org-scoped, named, soft-deletable), migration, REST router (`/api/valuations`), API client methods, "My valuations" list page.
- Optional org pinning (target practice = a Quiver `org` of type `aud_practice` / `ent_practice`), with `effectiveOrgId` ownership scoping.
- Parameter catalog editor for platform admins.
- Export to PDF / spreadsheet, snapshot/duplicate, sharing.
