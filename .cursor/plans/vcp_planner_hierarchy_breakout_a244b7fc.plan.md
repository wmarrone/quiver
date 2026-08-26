---
name: VCP Planner hierarchy breakout
overview: Replace the VCP Planner's single flat rollup row with a read-only hierarchy breakout tree (Network > Practice > Operating Unit > Location), hydrated per node by regrouping the additive planner primitives the nightly snapshot already stores per location. Save-as-plan and refresh are deferred to a second slice.
todos:
  - id: types
    content: Add the full ArchimedesPlannerBreakoutNode/Response DTO (incl. source, period, practiceOrgCount, actualsHorizon) and extend ArchimedesPlannerSimulateRequest only with `entries` and `includeMaxUtilization`
    status: completed
  - id: org-tree
    content: Add a containment sibling in resolveOpsScope.ts that returns intermediate network orgs as nodes plus parent edges (leaving OpsScopeResolution untouched), and arrange the existing resolvePracticeOrgs rollup set into it
    status: completed
  - id: snapshot-read
    content: Add an all-or-nothing per-location snapshot read for the rollup orgs (all location_id >= 0), separate from getActualsFromSnapshot
    status: completed
  - id: breakout-service
    content: "Build vcpPlannerBreakoutService: prune slices to granted scope first, fold bottom-up with mergePrimitives, hydrate each node, drop empty nodes, fall back to gatherPlannerPrimitives"
    status: completed
  - id: breakout-route
    content: Add GET /api/archimedes/planner/breakout with requireFeature('vcp.planner') plus assertNonclinicalAccess, mirroring plannerHydrate
    status: completed
  - id: multi-simulate
    content: Add a planner-only simulate entrypoint and response (optional maxUtilization, entries with pinned throughput), leaving runSimulate/ArchimedesSimulateRequest and the calculator schema untouched
    status: completed
  - id: api-client
    content: Add plannerBreakout to packages/api-client and a useArchimedesPlannerBreakout hook keyed on xOrgContext with the live-fallback toast
    status: completed
  - id: extract-tree
    content: Extract VcpBreakoutTable from VcpPlanStructureTree with a metrics adapter, so Delta% columns are hidden when there is no comparison
    status: completed
  - id: planner-tree
    content: Render the breakout tree as the planner default for multi-location scope with loading/empty/error states, a toggle and drill-in, and gate the flat hydrate/simulate queries off while the tree is showing
    status: completed
  - id: max-action
    content: Add a per-node Max Utilization row action on the tree only, leaving the always-on max row in ArchimedesScenarioGrid for the flat workspace
    status: completed
  - id: docs
    content: Update vcp-planner-data-and-attribution.md and vcp-planner-performance.md (tree levels, group units and tags excluded, parent sim != sum of children, audit posture), then run pnpm updocs
    status: completed
  - id: tests
    content: Reconciliation on folded primitives, root vs unrestricted getActuals, no operating_unit node owned by a practice-group network, denial tests asserting ancestor numbers, and web smoke for tree/toggle/drill-in/max
    status: completed
isProject: false
---

# VCP Planner hierarchy breakout

## Problem

The planner flattens scope before it computes anything. `vcpPlannerController.getActuals` resolves practice / OU / tag / location scope into a flat `locationIds[]`, and `getActualsFromSnapshot` folds every member slice with `mergePrimitives` into one result. `ArchimedesPlannerView` hydrates one `base`, and `ArchimedesScenarioGrid` renders exactly two rows — "Current Actuals" and "Max Utilization". Right for one location, useless for a network.

Plan Details already has the right shape but the wrong numbers: in [apps/api/src/services/vcp/vcpPlanService.ts](apps/api/src/services/vcp/vcpPlanService.ts) `createUnit` sets `const model = body.model ?? plan.defaultModel ?? emptyModel()`, and a unit's binding is only used to render a display label. `hydrateArchimedesFromPlannerActuals` is called from exactly one place, `archimedesController.plannerHydrate`.

## Scope of this slice

Read-only breakout tree only. **Save as plan and "Refresh from actuals" are deferred** — see [Deferred](#deferred-second-slice). They depend on API surface that does not exist yet, and the reconciling tree is useful without them (R0).

## What makes this cheap

`PlannerPrimitives` is contractually additive — "summing primitives across locations == the practice slice". `RptOrgPlannerMetricSnapshot` already writes one slice per location plus a practice slice at `-1`. This is a regrouping of rows we already have. The live fallback uses `gatherPlannerPrimitives`, which returns `{ practice, byLocation }` in one pass.

```mermaid
flowchart TD
  snap["snapshot: one slice per location"] --> prune
  live["gatherPlannerPrimitives (fallback)"] --> prune
  prune["prune to granted location ids FIRST"] --> fold["mergePrimitives bottom-up"]
  fold --> hydrate["assemblePlannerActuals + hydrateArchimedesFromPlannerActuals"]
  hydrate --> nodes["nodes, each with its own ArchimedesInputs"]
  nodes --> sim["POST planner/simulate with entries"]
  sim --> tree["breakout treegrid"]
```

## 1. Org graph: reuse the directed resolver that already exists

The first draft said to walk `HIERARCHICAL_CONTEXTS` from `VcpOrgRollupService`. That is wrong. That set is `{0 portfolio, 2 support_service, 6 stakeholder, 7 holding}`, and `resolvePracticeOrgs` walks it **undirected**. Used as tree parentage, a practice would hang under its RCM vendor or its investor.

But the fix is not a new directed walk either. [apps/api/src/services/operational/resolveOpsScope.ts](apps/api/src/services/operational/resolveOpsScope.ts) already is that resolver, and it is the same one `vcpPlanService.resolveBinding` uses for "outside portfolio scope":

- walks **forward** portfolio + holding edges, source to target, `MAX_DEPTH = 5`
- ignores stakeholder edges outright
- treats support_service as `coverageNetworks`, not as a containment parent
- continues through `NETWORK_ORG_TYPE` so holding can nest Network to Network to Practice
- keys off the real `network` org type, not `isPracticeGroup`

Reuse the walk. Adding a third org-graph rule in `VcpOrgRollupService` is the thing to avoid.

**Add a sibling function in that file; do not change `OpsScopeResolution`.** `collectDownwardPractices` only ever pushes `isPracticeOrgTypeCode` orgs into `practicesById` — it queues intermediate networks and then discards them. So a `parentOrgId` hung on a practice would point at an org that is not a node, which is not a tree. The sibling runs the same traversal but returns the **network orgs it passes through** as nodes plus the parent edges between them.

It has to be a sibling because `OpsScopeResolution` is consumed by 27 files, including `sessionPrincipal.ts` and `resolveEffectiveFeatures.ts`. Changing its shape is a session-path risk for a reporting feature.

### The reconciliation trap this creates

The flat planner rollup uses `VcpOrgRollupService.resolvePracticeOrgs` (undirected, includes support_service and stakeholder hops). `resolveOpsScope` is directed and narrower. If the tree simply switched resolvers, **the root would silently stop matching today's planner numbers** wherever such an edge exists. Do not change `resolvePracticeOrgs` in this work — that would move existing planner numbers.

Rule: the **membership set stays `resolvePracticeOrgs`**, so the root still equals today's rollup. Containment is used only to **arrange** those orgs. A practice in the rollup set that is not reachable by directed containment attaches to the synthetic root directly rather than inventing a parent.

### Orphans are expected, and must be documented

Because membership is wider than containment, some practices legitimately land at root level: from a child network you will see sibling-network practices as root-level orphans, and from a Support Service focus you will see client practices with no network parent above them. That is the rule working — it is what keeps the root reconciling — but it looks like a bug. Say so in the docs page.

## 2. Levels, and what is deliberately not a level

Ladder: root > network(s) > practice > leaf operating unit > location, plus one `unattributed` node per practice for the `location_id = 0` bucket.

Leaf operating units are practice-owned via `Location.operatingUnitId`. **Group operating units are out of scope as a tree level**, alongside tags. Per `expandOperatingUnit` / `isGroupOperatingUnit`, group units live on the practice-group network and are composed through join tables; they are a cross-cut, not a partition. Folding them in next to practices double-counts. State this in the docs page so it is a decision, not an omission.

Node ids (opaque, slug-based, stable across refresh):

- `root` — synthetic, matching Plan Details' `PLAN_TREE_ROOT_ID`
- `network:<orgSlug>`, `practice:<orgSlug>`, `ou:<unitSlug>`, `loc:<locationSlug>`
- `unattributed:<practiceOrgSlug>` — `slug: null`, since there is no row behind it

**The root must not duplicate the focus org.** For a single practice, `root` and `practice:<slug>` fold identical slices; for a simple network, `root` and `network:<slug>` usually do too — so the default expansion would open on two identical rows. Plan Details' root is the plan name, not a second copy of a group. Name the planner root `"Total"` (never the org name), and **omit the wrapper entirely when there is exactly one top-level child**, promoting that child to root.

`OperatingUnit.slug` and `Location.slug` are globally unique, so the prefixes are for readability, not disambiguation.

Filter `deactivatedAt` everywhere. Omit an empty unattributed node. After the scope prune, drop operating units with no remaining locations. "More than one location" — the condition that selects the tree over the flat workspace — counts location nodes **including** a non-empty unattributed bucket, so a one-site practice with a fat unattributed bucket still gets the tree.

## 3. Authorization: prune before fold

`plannerHydrate` denies `nonclinicalScope.kind === 'none'` via `assertNonclinicalAccess`, then passes `inScopeLocationIds` **into** `getActuals`. The breakout route must do both.

"Prune nodes before they are returned" was ambiguous and would ship a leak: folding the full practice and then stripping out-of-scope **names** still publishes ungranted dollars and hours on every ancestor. Filter location slices **first**, fold only what survives, drop nodes that end up empty, and never emit an out-of-scope name.

## 4. Breakout DTO

`GET /api/archimedes/planner/breakout?horizon=T3|T12`, guard `requireFeature(dataSource, 'vcp.planner')` plus `assertNonclinicalAccess`. No `requirePhiAccess` and no `req.audit.log`, matching `planner/hydrate` and `planner/actuals`. Per-location names with revenue is more granular than today's rollup but still aggregate — record that posture in the docs page so it is not "fixed" later by someone reading the route cold.

The response must carry everything `plannerHydrate` returns, or the client regresses:

```ts
export type ArchimedesPlannerBreakoutNode = {
  id: string
  kind: 'network' | 'practice' | 'operating_unit' | 'location' | 'unattributed' | 'root'
  name: string
  parentId: string | null
  /** Public slug of the org / unit / location; null for root and unattributed. */
  slug: string | null
  locationCount: number
  hydratedBase: ArchimedesInputs
  pulledKeys: ArchimedesPulledKey[]
  calibration: ArchimedesHydrationCalibration
}

export type ArchimedesPlannerBreakoutResponse = {
  nodes: ArchimedesPlannerBreakoutNode[]
  periodStart: string
  periodEnd: string
  practiceOrgCount: number
  actualsHorizon: VcpActualsHorizon
  /** Snapshot vs live, all-or-nothing for the whole tree. */
  source?: VcpPlannerActualsSource
}
```

`source` is required for `toastLiveFallbackIfNeeded` to stay honest.

### Snapshot read

`getActualsFromSnapshot` cannot be reused: its practice path reads only `location_id = -1`, and its location-set path merges requested ids into a single actuals blob. Add a sibling that reads **all** `location_id >= 0` rows (including `0`) for the rollup orgs and returns the raw slices for the service to fold. Freshness / month-key / schema checks are all-or-nothing for the response: a mix of snapshot and live under one parent is a silent inconsistency, so any miss drops the whole tree to live and reports `source: 'live'`.

## 5. Multi-entry simulate

`plannerSimulateBodySchema` in [archimedesController.ts](apps/api/src/controllers/archimedesController.ts) is `.strict()` and separate from the calculator's `simulateBodySchema`. Add the new fields to `plannerSimulateBodySchema` and `ArchimedesPlannerSimulateRequest`. The calculator stays on `POST /archimedes/simulate` behind `vcp.calculator`.

```ts
entries?: Array<{ id: string; inputs: ArchimedesInputs; throughputSource: ArchimedesThroughputSource }>
includeMaxUtilization?: boolean  // default true
```

### Keep the shared types genuinely untouched

Saying "don't widen `ArchimedesSimulateRequest`" and then adding these to `runSimulate` is a contradiction — `runSimulate` is typed `(req: ArchimedesSimulateRequest) => ArchimedesSimulateResponse`, so extending it *is* widening the shared type. Add a planner-only entrypoint (`runPlannerSimulate`) beside it that takes a planner params type and reuses the existing `simulateResolved` / `sensitivityFor` helpers. `runSimulate` and the calculator path are not edited at all.

`ArchimedesPlannerSimulateResponse` is currently a bare alias of `ArchimedesSimulateResponse`, where `maxUtilization` is **required**. Give the planner its own response type with `maxUtilization?: ArchimedesSimResult` and `entries?: Array<{ id, sim, sensitivity }>`. Otherwise `includeMaxUtilization: false` cannot actually skip the sim — you would still run it on the root and discard the result.

`base` stays **required**; the root node supplies it, so `base` and `sensitivity` keep their meaning and no schema refinement is needed. `entries` covers the non-root nodes.

### Pin throughput per entry — do not inherit

`runSimulate` defaults to `'hours'` (`req.throughputSource ?? 'hours'`), and scenarios inherit that default. The planner separately pins `baseThroughputSource: 'demand'` so Current Actuals project measured opportunity counts, and its request-level `throughputSource` is mutable state that flips to `'hours'` the moment someone edits `usedHours`.

So `throughputSource` on an entry is **required, not optional**: current-node entries pin `'demand'` (matching `base`), max-utilization entries pin `'hours'`. Left to inherit, every non-root current row would scale demand to hit `usedHours` and stop matching the root.

The tree overview sends `includeSensitivity: false` (it defaults **on**, and N nodes times a tornado sweep is not cheap) and `includeMaxUtilization: false`. When synthesizing a max-utilization entry, keep `Math.max(0, availableHours)` so it matches `runSimulate` exactly.

Client wiring: query key includes `xOrgContext` and horizon (as `useArchimedesPlannerHydrate` already does — do not add a second cache-reset path, org switch already resets); `useArchimedesPlannerSimulate` already debounces at 300ms and gates on `enabled: debounced != null`; `projectionMonths` (12/24/36/60) is independent of the actuals horizon (T3/T12).

Each node is simulated from its own merged primitives, not by summing child sims. That keeps parent utilization a pooled ratio consistent with `computeUtilizationActual`. Because the sim is nonlinear, parent revenue will not equal the sum of children — document it.

## 6. Web

### Extract with a metrics adapter, not as-is

[VcpPlanStructureTree.tsx](apps/web/src/components/vcp/VcpPlanStructureTree.tsx) is 1345 lines and welded to plan mutations. Pull `BREAKOUT_COLUMNS`, `MetricsCells`, `ProjectionNameLabel`, `ChangePctCell`, `GrowthCell`, and the `Table role="treegrid"` + `Tree variant="table"` scaffolding into `apps/web/src/components/vcp/VcpBreakoutTable.tsx`.

A straight extraction would be a product bug: `annualDelta` and `rphDelta` are **plan vs baseline**, and a current-actuals tree has no plan, so every row would render 0% or an em dash. The extracted component takes a metrics adapter, and the planner hides the Δ% columns until a comparison exists — adding a Max Utilization row for a node is what supplies one.

### Planner view

In [ArchimedesPlannerView.tsx](apps/web/src/components/vcp/ArchimedesPlannerView.tsx): fetch the breakout through a `packages/api-client` method and a `useArchimedesPlannerBreakout` hook. More than one location renders the tree by default, expanded down to Practice; a single location keeps today's flat `ArchimedesWorkspace` untouched. Loading, empty, and error states on the tree. A toggle returns to the flat workspace, and selecting a node drills it in.

**Gate the flat queries off while the tree is showing.** `ArchimedesPlannerView` currently runs `useArchimedesPlannerHydrate` and `useArchimedesPlannerSimulate` unconditionally, the latter with `includeSensitivity: true` and a max sim. Adding breakout without gating makes every multi-location load do a full-org hydrate, a full-org simulate with tornado and max, *and* the N-node breakout plus its simulate. When the tree is active, fetch only breakout plus the multi-entry simulate; turn the flat pair back on for toggle or drill-in. `useArchimedesPlannerSimulate` already supports this by taking a `null` request; `useArchimedesPlannerHydrate` has no gate today and needs an `enabled` argument.

### Max Utilization row action — on the tree only

`ArchimedesScenarioGrid` unconditionally inserts a `kind: 'max'` row in planner mode. **Leave that alone.** Single-location and drill-in are that same workspace, and deleting the row would strip Max from both. The change is scoped to the tree: each node row gets a "Max utilization" button in `TreeItemActions` that appends an entry `{ ...node.hydratedBase, usedHours: Math.max(0, node.hydratedBase.availableHours) }` with `throughputSource: 'hours'`.

So Max has two shapes by surface, deliberately: on the tree it is an opt-in row action that also supplies the Δ% comparison; in the flat workspace — including drill-in — it stays the existing always-on system row.

## Deferred (second slice)

Both need API surface that does not exist, and neither blocks the reconciling tree.

- **Save as plan.** `CreateVcpPlanUnitRequest` takes **numeric** `targetOrgId` / `locationId` / `operatingUnitId` and there is no bulk create, so N client-side POSTs would 400 or require id lookups from other list endpoints. Unattributed (`location_id = 0`) has no `location` row, so `resolveBinding` rejects it outright — that bucket needs a different binding or is dropped. And `VcpPlanGroup` is an unbound named folder whose subtotals **sum child sims** (`accumulateGroupBreakoutRollups`), so a saved tree's parents will not match the breakout's simulated parents. The right shape is one slug-native server command (`POST /api/vcp/plans/from-breakout`) that resolves slugs internally, plus a stated product note about the parent-math change on save.
- **Refresh from actuals.** `GET /archimedes/planner/hydrate` accepts only `horizon` and cannot rehydrate a location- or OU-bound unit. Needs scoped hydrate params or a match from unit binding to breakout node. Per your call it prompts before overwriting; binding alone never silently replaces a model.

## Docs and tests

Update [docs/vcp-planner-data-and-attribution.md](docs/vcp-planner-data-and-attribution.md) and [docs/vcp-planner-performance.md](docs/vcp-planner-performance.md) — both are in the operator-docs manifest, so run `pnpm updocs`. They must state: the tree levels; that group units and tags are **not** rungs; that parent sim does not equal the sum of child sims; that after a future save-as-plan, Plan Details groups **do** sum children; why root-level orphan practices are expected rather than a defect; and the no-PHI-guard, no-audit posture with its reasoning.

- **Reconciliation (the test that fails without this change):** compare **folded primitives**, plus root against an unrestricted `getActuals`. Do not compare summed per-child **assembled** hours — `assemblePlannerActuals` rounds hours per month (`Math.round(p.hoursSeries[i])`), so `sum(round(child))` is not `round(sum(parent))`.
- **Structure:** no `operating_unit` node whose owning org is a practice-group network, so group units cannot leak in as a rung and double-count.
- **Denial:** missing `vcp.planner` is 403; `nonclinicalScope.kind === 'none'` is 403 (mirroring the existing `vcpPlannerController.test.ts` case); and a units-granted principal's **ancestor totals exclude ungranted slices** — assert numbers, not just absent names.
- **Web smoke:** multi-location renders the tree, single-location renders the flat workspace, the toggle and drill-in work, and the Max utilization action adds exactly one row.
