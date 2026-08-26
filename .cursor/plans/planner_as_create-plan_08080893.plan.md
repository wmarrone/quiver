---
name: Planner as create-plan
overview: "Retire the standalone VCP Planner page. Creating a plan from clinic actuals is the planner workflow: one server command materializes the breakout hierarchy into a real plan and lands on Plan Details, which already has the Projection dashboard and mutable breakout tree."
todos:
  - id: types-from-breakout
    content: Add slug-native from-breakout/refresh types plus unattributed bind (flag + scopeKey org:id:unattributed; never locationId 0 as a client handle)
    status: completed
  - id: from-breakout-api
    content: "POST /api/vcp/plans/from-breakout: location units + unattributed units under the practice group; extend resolveBinding; 422 only if zero units of either kind"
    status: completed
  - id: refresh-api
    content: POST refresh-from-actuals matches loc/ou/practice/unattributed; hydrate in place (no add/remove units); overwrite model.base; retarget max-utilization usedHours only
    status: completed
  - id: plans-ui
    content: New plan card with explicit From clinic actuals vs Empty plan choice; Plan Details refresh + parent-math note + Unattributed subtitle; redirect planner routes; drop Planner nav and dead views
    status: completed
  - id: docs-tests
    content: ADR-0006 (no unattributed drop) + docs/updocs; bind uniqueness, locationId 0 still 422, refresh keeps unattributed dollars, Projection-card smoke
    status: completed
isProject: false
---

# Unify VCP Planner into Plan Details

## Product thesis

The tree-only planner page is incomplete because it is a second product. Plan Details already has the Projection card, Card chrome, and mutable breakout. The live actuals tree we just shipped is a **preview of a plan that has not been saved**.

**Retire `/vcp/planner` as a destination** (practice shell and operator org-detail). `vcp.planner` still means “this org can read clinic actuals and start a plan from them.” The working UI is always [VcpPlanDetailView.tsx](apps/web/src/components/vcp/VcpPlanDetailView.tsx). The original visual gap (no Projection card on the planner) is closed by **landing there**, not by porting the dashboard onto `ArchimedesPlannerView`.

Dashboard comparison is Plan Details’ **Plan vs Baseline**. At create, every unit’s `model.base` is the hydrated actuals, `activeScenarioId` is unset, so lift is zero until the user picks a scenario (including a seeded Max utilization) or models levers in the Calculator. That is the old Current vs Max idea, expressed as scenario selection instead of a second page.

```mermaid
flowchart LR
  plansList["Plans list New plan"] -->|"From clinic actuals"| fromBreakout["POST /api/vcp/plans/from-breakout"]
  plansList -->|"Empty plan"| createEmpty["POST /api/vcp/plans"]
  fromBreakout --> breakoutSvc["vcpPlannerBreakoutService"]
  breakoutSvc --> persist["plan + groups + location and unattributed units"]
  persist --> details["Plan Details"]
  createEmpty --> details
  details --> calc["Calculator per unit"]
  details --> refresh["POST refresh-from-actuals"]
```

**Out of scope (R0):** porting `VcpPlanProjectionDashboard` onto the planner view; org-wide lever edits on a Total row; bulk “apply this scenario to every unit”.

## Unattributed is a unit, not an omission

Practice total = locations **plus** Unattributed. Dropping that bucket is a silent money loss (**R0.4**) and a fail. The old 422 is only because `resolveBinding` looks up a `Location` row, and `location_id = 0` is a metrics sentinel, not a site.

**Do not bind it as `locationId: 0`.** That would leak the sentinel as a client numeric handle. Treat it as its own bind kind:

- Request/response flag `unattributed: true` on the unit, with `targetOrgId` = the practice, `locationId` and `operatingUnitId` null.
- Mutually exclusive with location and OU binds.
- `scopeKey` = `org:{id}:unattributed` — **not** `org:{id}` (that key is a whole-practice rollup and would collide / double-count).
- Extend `vcpPlanUnitScopeKey` and `resolveBinding`. `locationId: 0` on create/patch still 422 (“not a location row”).
- from-breakout creates one such unit per breakout `kind: 'unattributed'` node (id `unattributed:<practiceSlug>`, `slug: null`), nested under that practice’s group, `label` from the node name (today “Unattributed”).
- Refresh matches `unattributed:<practiceSlug>` → that unit and overwrites `model.base` like any other bound leaf.
- Plan Details subtitle: `unitScopeLabel` shows `{practice} · Unattributed` when the flag is set.
- Add-site / patch: extend `BindKind` with `'unattributed'` (practice org picker, same as practice bind; no location). `createUnit` / `patchUnit` already take numeric `targetOrgId` — this slice does **not** slug-ify those existing binds. from-breakout is the slug-native path.
- **Persist without a new column.** Store `locationId` / `operatingUnitId` null, `scopeKey = org:{id}:unattributed`. Expose `unattributed: true` on the DTO by deriving from that key. `locationId: 0` never written. `patchUnit` must treat `unattributed` as a rebind field (today it only rebinds when org/location/OU change).

A plan that is **only** Unattributed (no location nodes) is valid. **422** only when the breakout has **zero** location and **zero** unattributed leaves.

## What from-breakout writes

Server-only, slug-native. Do **not** N-POST `createUnit` from the client.

In one transaction, call the existing breakout service (prune-before-fold, same membership as today’s planner):

- **Plan** — `kind: 'planner'`, name, `projectionMonths`. Do **not** stash `actualsHorizon` in `notes`. Refresh always asks for T3/T12 at call time.
- **Groups** — `network` / `practice` / leaf `operating_unit` nodes become named folders (`parentGroupSlug` mirrors breakout edges). Root/`Total` is the plan itself, not a group. Omit the wrapper group when there is exactly one top-level child (same rule as the live tree).
- **Units (leaves)** — `location` nodes → location-bound units (`label = node.name`, resolve slug → numeric ids internally). `unattributed` nodes → unattributed-bound units as above. `model.base = node.hydratedBase`, `model.throughputSource = 'demand'`. Do **not** also create practice- or OU-bound units (that double-counts under group sums).
- **Max utilization scenario** — seed on each unit:

```ts
{
  id: 'max-utilization', // never 'max' — normalizeVcpPlanActiveScenarioId strips that
  name: 'Max utilization',
  color: 'var(--forest)', // first palette swatch; do not import apps/web from the API (R3)
  throughputSource: 'hours',
  vals: { usedHours: Math.max(0, node.hydratedBase.availableHours) },
}
```

  Leave `activeScenarioId` null so the dashboard starts at Baseline.

- **Parent math** — after save, Plan Details groups **sum child unit sims**. That will not match breakout parent rows (each parent was its own Archimedes run). One line on Plan Details for `kind === 'planner'`, plus the docs note.

## API

Mount on [apps/api/src/routes/vcp.ts](apps/api/src/routes/vcp.ts) with **`requireFeature('vcp.planner')`**, not the plans `requireAnyFeature`. Controller still `assertUnrestrictedNonclinical`. No `requirePhiAccess`. Types in [packages/types/src/api/vcpPlan.ts](packages/types/src/api/vcpPlan.ts). Client methods in [packages/api-client/src/vcp.ts](packages/api-client/src/vcp.ts) that the UI actually imports.

**`POST /api/vcp/plans/from-breakout`**

- Body: `{ name, actualsHorizon: 'T3' | 'T12', projectionMonths?: 12 | 24 | 36 | 60 }` (default months **36**, same as `create`). `.strict()` Zod.
- Response: plan detail (units include `unattributed: true` where applicable).

**`POST /api/vcp/plans/:slug/refresh-from-actuals`**

- Body: `{ actualsHorizon: 'T3' | 'T12' }` only, `.strict()`. The human prompt is the UI dialog.
- 404 if `kind !== 'planner'`.
- **Hydrate in place, do not re-sync structure.** Match bound units to breakout nodes: `loc:<slug>`, `unattributed:<practiceSlug>`, and `ou:<slug>` / `practice:<slug>` for units someone added later. Overwrite **`model.base` only**. Skip unbound units. New or gone sites are add/delete in Breakout — refresh does not insert or remove units.
- Keep author scenarios and `activeScenarioId`. Exception: if a scenario id `max-utilization` exists, update `vals.usedHours` to `Math.max(0, newBase.availableHours)` — that row is derived from actuals, not author intent.
- Do not widen `GET /archimedes/planner/hydrate`. Refresh calls the breakout service internally.

Keep planner GET endpoints this slice (`/archimedes/planner/breakout`, hydrate, actuals). Delete unused **web** views/hooks only. Calculator “Save plan” (`POST /plans` with `initialUnit`) stays as it is.

## UI

- [VcpPlansListView.tsx](apps/web/src/components/vcp/VcpPlansListView.tsx): one **New plan** card with an explicit create-mode choice, not a buried primary/secondary.
  - **From clinic actuals** — visible only when `canAccessFeature(useFeatureAccessQuery(), 'vcp.planner')`. Name, T3/T12, projection months → `POST /plans/from-breakout` → Plan Details. Wire loading / error.
  - **Empty plan** — always available to anyone who can open Plans (`vcp.calculator` or `vcp.planner`). Name (and projection months if we already collect them) → existing `POST /plans` with `kind: 'calculator'` and **no** `initialUnit`. Plan Details already has the zero-sites empty state (“Add sites in Breakout”). Drop the required “Initial site label” field; that was a calculator-draft leftover.
  - Calculator-only users see only Empty plan (no from-actuals control).
- [VcpPlanDetailView.tsx](apps/web/src/components/vcp/VcpPlanDetailView.tsx): **Refresh from actuals** for `kind === 'planner'` only (confirm dialog, then POST). Short note that group totals sum sites. Tree mutations stay; unattributed units show in the breakout like any site. Empty calculator plans do not show Refresh.
- Redirect **`/vcp/planner`** and **`/admin/orgs/:slug/vcp/planner`** to the corresponding plans list ([App.tsx](apps/web/src/App.tsx)). Delete unused working surface: `ArchimedesPlannerView`, `ArchimedesPlannerBreakoutPanel`, `useArchimedesPlannerBreakout`, and the planner-tree smoke that asserted that page. Shared [VcpBreakoutTable.tsx](apps/web/src/components/vcp/VcpBreakoutTable.tsx) stays for Plan Details.
- Nav: drop the extra **VCP Planner** item in [navRegistry.tsx](apps/web/src/shells/navRegistry.tsx) and [buildOrgDetailNav.tsx](apps/web/src/shells/buildOrgDetailNav.tsx). Update nav tests that expect `/vcp/planner`.
- Feature catalog copy for `vcp.planner`: create a plan from hydrated clinic actuals.

## Capability changes (ADR-0006)

Record as [docs/adr/0006-vcp-planner-is-create-from-actuals.md](docs/adr/0006-vcp-planner-is-create-from-actuals.md) plus the R0.5 register. Two accepted losses — **not** Unattributed:

1. **No rollup lever modeling.** The old flat planner workspace edited levers on the org total. A plan is site-level models; the Projection card sums units. Calculator remains `/vcp?planSlug&unitSlug`. Bulk apply is a later slice.
2. **Unit-scoped nonclinical users** already cannot call plan CRUD. Retiring the live tree removes the only actuals UI they had. Plans stay practice-wide artifacts. Revisit with a read-only actuals dashboard if needed.

## Docs and tests

Update [docs/vcp-planner-data-and-attribution.md](docs/vcp-planner-data-and-attribution.md), [docs/vcp-planner-performance.md](docs/vcp-planner-performance.md) (operator-docs — `pnpm updocs`), [docs/persona-capabilities.md](docs/persona-capabilities.md), and the feature catalog. Operator-docs pages must not link `AGENTS.md`. State: new plans are **From clinic actuals** (`kind: 'planner'`) or **Empty** (`kind: 'calculator'`, no units); breakout levels become groups + location **and unattributed** units; unattributed bind is `unattributed: true` / `org:{id}:unattributed`, never `locationId: 0`; parent math change on save; refresh overwrites `base` in place (does not add/remove sites) and exists on planner-kind plans only. Add ADR-0006 and a row in the R0.5 register.

Done bar: types (opaque slugs) → route + guard → api-client import → UI loading/empty/error → docs/updocs → no PHI in audit `details` → a test that would have failed without the change.

Tests:

- from-breakout: location units bound by slug; unattributed unit present with `unattributed: true` and `scopeKey` `org:{id}:unattributed`; groups nest; `kind === 'planner'`; max scenario id is `max-utilization` not `max` and includes `color`; **422 only when both location and unattributed leaves are absent**.
- Binding: `locationId: 0` still 422; `unattributed: true` plus a location or OU is 422; second unattributed on the same practice is 422 (unique scopeKey).
- Denial: missing `vcp.planner` → 403; `nonclinicalScope.kind === 'none'` → 403; unit-scoped unrestricted check still 403. Calculator-only cannot hit from-breakout.
- Refresh: `kind: 'calculator'` → 404; `model.base` changes on location **and** unattributed units; other scenarios remain; `max-utilization.vals.usedHours` follows new `availableHours`; new breakout locations are **not** inserted.
- Web: New plan offers From clinic actuals vs Empty plan; from-actuals lands on Plan Details with the Projection card + Breakout including Unattributed when the bucket had activity; empty plan lands on Plan Details with zero sites; calculator-only does not see from-actuals; `/vcp/planner` redirects; Planner nav item gone.
