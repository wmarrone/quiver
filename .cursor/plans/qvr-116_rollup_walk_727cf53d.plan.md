---
name: QVR-116 rollup walk
overview: Fix QVR-116 on this branch by making the shared practice rollup follow the existing forward portfolio/holding walker, so financial and planner callers cannot see sibling or other-tenant practices. QVR-111 KPI work stays untouched.
todos:
  - id: share-walker
    content: Export collectDownwardPractices, share ORG_NETWORK_MAX_DEPTH with the ops walkers, and point resolvePracticeOrgs at that walker (practice focus and deactivated focus unchanged).
    status: pending
  - id: unit-red-then-green
    content: Replace the canned rollup mock with a where-aware fake. Before the walker change, AC1, AC1b, AC2, AC2b, and AC7 fail; AC1c, AC1d, and AC3 pass and must still pass after.
    status: pending
  - id: mysql-callers
    content: Add a MySQL integration test over one seeded graph for AC2, AC4 (dashboard, worklist, planner location 404), AC5 (catalog, scope, actuals, breakout), and the AC7 empty route.
    status: pending
  - id: docs
    content: Update the planner membership doc, ADR 0006, and the month-to-date architecture sentence; rename the undirected-rollup test; run pnpm updocs.
    status: pending
isProject: false
---

# QVR-116: forward-only practice rollup

Card: [QVR-116](https://linear.app/arrow-audiology/issue/QVR-116). Status **Planning the Build**. Priority High. Mark’s rulings stand: only **portfolio** and **holding** edges feed a financial rollup (R2); fix forward, no prod exposure check (R5). Bob’s Round 2 and Blackhat’s fold-ins are already on the card. No research brief and no existing build plan.

This work lands in the working tree on `feature/qvr-111-kpi-history-table`, because QVR-111 is blocked on this helper ([`.cursor/plans/qvr-111_kpi_history_56eb0da3.plan.md`](.cursor/plans/qvr-111_kpi_history_56eb0da3.plan.md) Step 0). It does not implement KPI history, and it does not add a second membership path inside QVR-111.

## What is wrong

[`apps/api/src/services/vcp/vcpOrgRollupService.ts`](apps/api/src/services/vcp/vcpOrgRollupService.ts) loads every active relationship, keeps every hierarchical context (`portfolio`, `holding`, `support_service`, `stakeholder`), and walks each edge **up and down**. Deactivated orgs are filtered only on the final set, so a deactivated network still bridges. Every caller uses this helper:

- [`financialCatalog.ts`](apps/api/src/services/financial/financialCatalog.ts) `loadFinancialCatalog` (month-to-date, and the PHI worklist / ledger / opportunity-visits routes)
- [`financialDashboardScope.ts`](apps/api/src/services/financial/financialDashboardScope.ts) (`practiceSlug`, `operatingUnitSlug`, `tagSlug`; `locationId` is checked later against `rollup.orgIds`)
- [`vcpPlannerController.ts`](apps/api/src/controllers/vcpPlannerController.ts), [`vcpPlannerActualsService.ts`](apps/api/src/services/vcp/vcpPlannerActualsService.ts), [`vcpPlannerBreakoutService.ts`](apps/api/src/services/vcp/vcpPlannerBreakoutService.ts)

```mermaid
flowchart LR
  focus[Focus org]
  walker[Forward portfolio and holding only]
  practices[Practice leaves]
  focus --> walker --> practices
  deactivated[Deactivated org] -.->|bridges nothing| walker
  sideways[Support or stakeholder edge] -.->|ignored| walker
  upward[Parent holding] -.->|not walked| walker
```

## Walk rule

Reuse the walker that already does this, instead of writing a third one. [`collectDownwardPractices`](apps/api/src/services/operational/resolveOpsScope.ts) (lines 194–249) walks **forward** active portfolio and holding edges, drops a deactivated target, treats a practice as a leaf, skips a revisited org, and expands only while `depth < 5` (a practice 5 links down is in; one 6 links down is out). It also only continues through **network-type** orgs. That is narrower than today’s helper and is the fail-closed rule Bob recorded. Do not widen it to other org types. Every chain in the new fixtures uses network-type intermediates (holding, region, deactivated middle network, cycle pair, the five- and six-link chains). AC1’s H→region edges are **holding**; region→practice edges are **portfolio**.

`resolvePracticeOrgs` keeps two checks the walker does not do, then calls it with start depth 0:

- Missing or deactivated focus returns `{ orgIds: [], orgSlugs: [] }`.
- A practice focus returns only itself and does not walk. The walker would follow outgoing edges from the start org; the current practice short-circuit must stay.

Sort the result by org id ascending, slugs in that same order. That is the return contract. Map down to `{ orgIds, orgSlugs }` inside `resolvePracticeOrgs`; do not return `OpsScopeOrg` (name, type, EHR fields) from the financial helper.

Keep the walker’s existing per-source queries. Do not bring back “load every active relationship,” and do not add a new bulk query in this card. The full-table load is both the leak and an unbounded read. Depth 5 with one edge query per network is the ops walker’s cost, and an empty rollup already returns before any CDR query.

Do **not** call `resolveOpsScope`. That function adds forward `support_service` coverage when the focus is a support-service org, which would put client practices back into the financial rollup and fail R6. A support-service or stakeholder org acting as itself gets an empty rollup and the existing empty dashboard and planner responses. IWMS ops scope is unchanged.

Share one exported depth constant, value 5, from a leaf module (for example `apps/api/src/services/orgs/orgNetworkDepth.ts`). [`orgNetworkService.ts`](apps/api/src/services/orgNetwork/orgNetworkService.ts) re-exports `ORG_NETWORK_MAX_DEPTH` so the operator graph viewer keeps the same cap. [`resolveOpsScope.ts`](apps/api/src/services/operational/resolveOpsScope.ts) replaces its private `MAX_DEPTH` with that constant, in both `collectDownwardPractices` and `walkContainmentDown`. Export `collectDownwardPractices` for the rollup. Pull the duplicated portfolio/holding edge query into one helper in that file so membership and the containment graph cannot drift. Leave the two BFS bodies separate: containment records parent networks, membership does not. The extract is behavior-preserving for IWMS: existing ops portfolio tests stay green, and the support-service branch in `resolveOpsScope` stays. Do not change `createFromBreakout` to put support-service clients back into planner membership; the mocked “binds a Support Service client practice” test stays as it is.

Leave these walkers alone: `orgNetworkService.getSubgraph`, `CrossOrgAccessResolver`, `upstreamPracticeGroupOrgIds`, `resolveMasterDataScopeOrgIds`, and the private depth constant in `groupMembershipCascade.ts`.

Planner actuals has no `practiceSlug` query (only `locationId`, `operatingUnitSlug`, and `tagSlug`). Do not add one. AC4’s planner denial is the existing location 404 (`VcpPlannerLocationNotInScopeError` → the same problem+json 404 as today) plus the service-level rollup set in AC5.

## Tests (R10.1)

The current unit test in [`vcpOrgRollupService.test.ts`](apps/api/src/services/vcp/__tests__/vcpOrgRollupService.test.ts) returns one canned relationship list and cannot tell a forward walk from a backward one. Replace it with a small in-memory repository that honors both query shapes: today’s single `find({ deactivatedAt })` plus `id: In(...)`, and the walker’s array-`where` (`sourceOrgId`, `context`, `IsNull()`, `In()`). No MySQL in this file. `it` titles state the rule, not the fixture.

Run that file **before** editing the service. Today’s walker already has a visited set and a depth of 5, so some cases are pins, not the proof:

- **Red before the edit:** AC1, AC1b, AC2, AC2b, AC7. The card’s required red set is AC1, AC1b, and AC2b; record those three.
- **Green before and after:** AC1c, AC1d, AC3, plus a deactivated practice target and a deactivated portfolio link. An empty AC3 after the change means the fake dropped the edges, not that the walker is wrong.

Unit cases, network-type intermediates, `orgIds` ascending and unique, slugs in that order:

- **AC1, red.** Goal: no upward hop. H **holding** R1 and R2; R1 **portfolio** to its practices. From R1, those practices only. An R2 practice fails the test.
- **AC1b, red.** Goal: a deactivated org bridges nothing. N holding deactivated D; D portfolio to P. P is absent. N’s own practice, if seeded, is present.
- **AC1c, pin.** Goal: the walk ends and a practice appears once. A holding B and B holding A, each with a practice. Both practices, each id once. Also one practice reached by two forward paths: that id once. This must not loop.
- **AC1d, pin.** Goal: the shared constant is the limit. Build the chain from `ORG_NETWORK_MAX_DEPTH`, not from a copied `5`. A practice that many links down is in; one link further is out.
- **AC2, red.** Goal: a support org does not join tenants. N portfolio to P; S `support_service` to P and to Q; M portfolio to Q. From N, P only.
- **AC2b, red.** Goal: forward is not enough. N is the **source** of `support_service` to X and `stakeholder` to Y, and portfolio to its own practice. Own practice only. X and Y fail the test.
- **AC3, pin.** Goal: the happy path survives. A network still gets its portfolio practices, ids ascending. A practice focus returns only itself and does not walk an outgoing edge. A missing or deactivated focus is empty. A deactivated practice target is absent. A deactivated portfolio link does not include its target.
- **AC7, red.** Goal: R6. A support-service org whose only edges are `support_service`, and a stakeholder org whose only edge is `stakeholder`, each get `{ orgIds: [], orgSlugs: [] }`.

MySQL integration (the `QUIVER_INTEGRATION_DB=1` / `describe.skip` pattern in [`opsPortfolioScoping.api.integration.test.ts`](apps/api/src/__tests__/opsScope/opsPortfolioScoping.api.integration.test.ts)). Seed **once** in `beforeAll`: H holding R1 and R2; N portfolio to P; S `support_service` to P and to Q; M portfolio to Q; one stakeholder link; a location on P and on the sibling. Real `VcpOrgRollupService`, not a mock. The caller is a non-operator user of R1. Grant `financial.dashboard.practice`, `financial.dashboard.portfolio`, and `vcp.planner` on that effective org, and set `canAccessPhi`. A 403 means the grant or PHI flag is wrong and does not count. Out-of-set responses stay 404, with today’s generic detail and no sibling name in the body.

- **AC2.** From N, `resolvePracticeOrgs` is P only.
- **AC4 denial.** Sibling `practiceSlug` on the dashboard and on `/practice/worklist` is 404 (`Practice not found` / `practiceSlug is not part of this practice rollup`). R1’s own practice slug is 200. Sibling `locationId` on the dashboard and on planner actuals is 404 (`Location not found` / `locationId is not part of this practice rollup`). R1’s own location is 200. `/practice/worklist` needs the practice feature even though R1 is a network.
- **AC4 worklist rows.** Portfolio worklist for R1 includes the in-scope patient **slug** and excludes the sibling patient slug. Assert slugs, not display names. Seed one undelivered device line under each (made-up names, location time zone `America/Chicago`, `issuedAt` inside the current local month, a device `typeCode`, `deliveredAt` null), following the line-item shape in [`entity.integration.test.ts`](apps/api/src/__tests__/entities/entity.integration.test.ts). If the in-scope slug is missing, the seed missed the window; do not treat an empty list as a pass. Ledger and opportunity-visits share `withScope`, so they need no separate seed.
- **AC5.** Same graph, membership only, no dollar totals. `loadFinancialCatalog` org ids, dashboard scope, `getActuals` `practiceOrgSlugs`, and `getBreakout` practice nodes match the corrected set (P in, sibling and Q out). Mocked caller tests stay for their other cases and do not count.
- **AC7 route.** Unscoped month-to-date for the support-service org is **200** with empty `locations` and no client practice slug. That is the empty path. A `practiceSlug` on an empty rollup is the existing 404 and does not prove this case.

## Docs (R7)

Rewrite the membership paragraph in [`docs/vcp-planner-data-and-attribution.md`](docs/vcp-planner-data-and-attribution.md) (lines 290–292). It currently says membership is the undirected rollup, that sibling-network and support-service practices hang under Total on purpose, and that those support-service clients are written on save. After this fix, membership is the forward portfolio/holding set, fail closed on a deactivated org. Support-service clients stay in IWMS ops scope and drop out of the financial rollup and planner membership (R6), so they are no longer breakout leaves to save. Sibling and stakeholder practices are in neither.

Update the matching row in [`docs/adr/0006-vcp-planner-is-create-from-actuals.md`](docs/adr/0006-vcp-planner-is-create-from-actuals.md) (line 33), which still calls `resolvePracticeOrgs` undirected. Add one sentence to [`docs/financial-month-to-date-architecture.md`](docs/financial-month-to-date-architecture.md) (line 101) that the reused helper is forward portfolio and holding only. Rename the test at [`vcpPlanService.fromBreakout.test.ts`](apps/api/src/services/vcp/__tests__/vcpPlanService.fromBreakout.test.ts) line 467; that test mocks breakout and should keep its assertion. Run `pnpm updocs` so the operator-docs copy of the planner page matches. Do not hand-edit `apps/api/content/operator-docs/`.

## Done bar for this change

No new public slug, route, api-client method, or UI. Guards stay as they are; the fix is the practice set behind them. PHI routes get the denial cases above. No new audit action. Out of scope: `CrossOrgAccessResolver` policy, the walkers listed above, and any new screen.
