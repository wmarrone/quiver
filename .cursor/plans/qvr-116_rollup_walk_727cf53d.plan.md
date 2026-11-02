---
name: QVR-116 rollup walk
overview: Fix QVR-116 on its own branch from master by making the shared practice rollup follow the existing forward portfolio/holding walker. Merge that before rebasing QVR-111. QVR-111 KPI work stays untouched.
todos:
  - id: share-walker
    content: Export collectDownwardPractices, share ORG_NETWORK_MAX_DEPTH with the ops walkers, and point resolvePracticeOrgs at that walker (practice focus and deactivated focus unchanged).
    status: pending
  - id: unit-red-then-green
    content: Replace the canned rollup mock with a fake whose Org findOne matches the walker (by id, active only). Before the walker change, AC1, AC1b, AC2, AC2b, and AC7 fail; AC1c, AC1d, and AC3 pass and must still pass after.
    status: pending
  - id: mysql-callers
    content: Add tests/integration/financial/practiceRollupScope.test.ts. Cover the helper, all ten financial routes, planner location/unit/tag 404s, R1 and N worklists, N's month-to-date total, the allowed worklist audit, and the AC7 empty 200 as S. The API integration tests job must run the file.
    status: pending
  - id: docs
    content: Update the planner membership doc, ADR 0006, and the month-to-date architecture sentence; rename the undirected-rollup test; run pnpm updocs.
    status: pending
isProject: false
---

# QVR-116: forward-only practice rollup

Card: [QVR-116](https://linear.app/arrow-audiology/issue/QVR-116). Status **Planning the Build**. Priority High. Mark’s rulings stand: only **portfolio** and **holding** edges feed a financial rollup (R2); fix forward, no prod exposure check (R5). Bob’s plan review (send back, delivery only) and the requirements reviews are folded in here. Blackhat’s plan review was applied from the session paste; it is not a card comment yet. No research brief.

## Branch

QVR-116 gets its own branch and PR from master and merges first, then QVR-111 is rebased onto it.

Do not implement this on `feature/qvr-111-kpi-history-table`. The branch from current `master` uses Linear’s name `mark/qvr-116-security-high-practice-rollup-walks-org-links-both-ways-so`. One implementation pull request, this card only, when Mark asks for it. There is no `(plan only)` pull request: the card is `human:plan` / `human:dev`, and this plan stays in the workspace. The change on `master` is attributable to QVR-116. QVR-111’s build does not start until that merge is the base commit. Do not add a second membership path inside QVR-111, and do not start KPI history here. The same delivery sentence is in the QVR-111 plan.

## What is wrong

[`apps/api/src/services/vcp/vcpOrgRollupService.ts`](apps/api/src/services/vcp/vcpOrgRollupService.ts) loads every active relationship, keeps every hierarchical context (`portfolio`, `holding`, `support_service`, `stakeholder`), and walks each edge **up and down**. Deactivated orgs are filtered only on the final set, so a deactivated network still bridges. Every caller uses this helper:

- [`financialCatalog.ts`](apps/api/src/services/financial/financialCatalog.ts) `loadFinancialCatalog` (month-to-date, and the PHI worklist / ledger / opportunity-visits routes)
- [`financialDashboardScope.ts`](apps/api/src/services/financial/financialDashboardScope.ts) (`practiceSlug`, `operatingUnitSlug`, `tagSlug`; `locationId` is checked later against `rollup.orgIds`)
- [`vcpPlannerController.ts`](apps/api/src/controllers/vcpPlannerController.ts), [`vcpPlannerActualsService.ts`](apps/api/src/services/vcp/vcpPlannerActualsService.ts), [`vcpPlannerBreakoutService.ts`](apps/api/src/services/vcp/vcpPlannerBreakoutService.ts)
- All ten financial routes in [`financialDashboard.ts`](apps/api/src/routes/financialDashboard.ts), including `forecast`. Practice and portfolio each have month-to-date, forecast, worklist, ledger, and opportunity-visits. Forecast is not its own `resolvePracticeOrgs` call; it uses the same scope and catalog path, and the route test still hits it.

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

Query cost, per walk: one link query for each expanded network, plus one Org lookup for each link target (`findOne` by id, active only). A dashboard request runs the helper more than once (scope, then catalog). Do not bring back “load every active relationship,” and do not add a bulk-load rewrite in this card. The build PR records the query count for one representative network (a holding hop and two practices). An empty rollup still returns before any CDR query.

Do **not** call `resolveOpsScope`. That function adds forward `support_service` coverage when the focus is a support-service org, which would put client practices back into the financial rollup and fail R6. A support-service or stakeholder org acting as itself gets an empty rollup and the existing empty dashboard and planner responses. IWMS ops scope is unchanged.

Share one exported depth constant, value 5, from a leaf module (for example `apps/api/src/services/orgs/orgNetworkDepth.ts`). Its comment says it is the five-link cap and is intentionally no wider than `CrossOrgAccessResolver`. It does not say the cap matches the resolver. Today’s comments do (`orgNetworkService.ts` “Matches CrossOrgAccessResolver bounded BFS depth”, `resolveOpsScope.ts` “Max hops matching CrossOrgAccessResolver”); replace those when the constant moves. [`orgNetworkService.ts`](apps/api/src/services/orgNetwork/orgNetworkService.ts) re-exports `ORG_NETWORK_MAX_DEPTH` so the operator graph viewer keeps the same cap. [`resolveOpsScope.ts`](apps/api/src/services/operational/resolveOpsScope.ts) replaces its private `MAX_DEPTH` with that constant, in both `collectDownwardPractices` and `walkContainmentDown`. Export `collectDownwardPractices` for the rollup. Pull the duplicated portfolio/holding edge query into one helper in that file so membership and the containment graph cannot drift. Leave the two BFS bodies separate: containment records parent networks, membership does not. The extract is behavior-preserving for IWMS: existing ops portfolio tests stay green, and the support-service branch in `resolveOpsScope` stays. Do not change `createFromBreakout` to put support-service clients back into planner membership; the mocked “binds a Support Service client practice” test stays as it is.

Leave these walkers alone: `orgNetworkService.getSubgraph`, `CrossOrgAccessResolver`, `upstreamPracticeGroupOrgIds`, `resolveMasterDataScopeOrgIds`, and the private depth constant in `groupMembershipCascade.ts`.

Planner actuals has no `practiceSlug` query (`vcpPlannerController.ts` accepts only `locationId`, `operatingUnitSlug`, and `tagSlug`). Do not add one. The build PR body says so, as a correction to AC4’s card wording. AC4’s planner denials are the existing 404s for those three, plus the service-level rollup set in AC5.

## Tests (R10.1)

The current unit test in [`vcpOrgRollupService.test.ts`](apps/api/src/services/vcp/__tests__/vcpOrgRollupService.test.ts) returns one canned relationship list and cannot tell a forward walk from a backward one. Replace it with a small in-memory repository that honors both query shapes: today’s single `find({ deactivatedAt })` plus `id: In(...)`, and the walker’s array-`where` (`sourceOrgId`, `context`, `IsNull()`, `In()`). `findOne` looks up an org by id and returns it only when `deactivatedAt` is null, the same check as `collectDownwardPractices`. If that check is removed, AC1b and the deactivated-practice pin fail. A fake that returns a deactivated org anyway does not count. No MySQL in this file. `it` titles state the rule, not the fixture.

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

MySQL file: [`tests/integration/financial/practiceRollupScope.test.ts`](tests/integration/financial/practiceRollupScope.test.ts), using `describeDb` from [`tests/integration/setup.ts`](tests/integration/setup.ts). That directory is what [`vitest.integration.config.ts`](apps/api/vitest.integration.config.ts) includes. A file under `apps/api/src/__tests__/` is skipped in the unit job and omitted from the integration job, so it does not count. Follow [`tests/integration/financial/forecast.test.ts`](tests/integration/financial/forecast.test.ts) for the app harness. Seed **once**: H holding R1 and R2; R1 portfolio to practice R1P; R2 portfolio to practice R2P; N portfolio to P; S `support_service` to P and to Q; M portfolio to Q; N `stakeholder` to practice Y. A location, operating unit, tag, and undelivered device line on R1P, R2P, P, and Q. Real `VcpOrgRollupService`, not a mock. Callers are non-operator users of R1, N, and S. Grant `financial.dashboard.practice`, `financial.dashboard.portfolio`, and `vcp.planner` on each of those orgs, and set `canAccessPhi`. S without a grant is a 403 and does not prove the empty rollup. A 403 means the grant or PHI flag is wrong and does not count. Out-of-set responses stay 404, with today’s generic detail and no other org’s name in the body.

Each MySQL case names its effective org.

- **AC2.** Effective org N. `resolvePracticeOrgs` is P only. Y is absent, so the stakeholder edge in this seed is not a silent pass.
- **AC4, all ten routes.** Effective org R1: the sibling `practiceSlug` is 404. Effective org N: Q’s `practiceSlug` is 404. Both cover all five practice routes and all five portfolio routes (`Practice not found` / `practiceSlug is not part of this practice rollup`). The ten are month-to-date, forecast, worklist, ledger, and opportunity-visits, under both `/practice` and `/portfolio`. A `practiceSlug` 404 is sent from scope before the handler, so those ten calls need no `kind`. Effective org R1, own practice slug, is 200 on month-to-date. `/practice/*` needs the practice feature even though the caller is a network.
- **AC4, location, operating unit, and tag.** Effective org R1: the sibling’s `locationId`, `operatingUnitSlug`, and `tagSlug` are 404 on the dashboard and on planner actuals. Effective org N: Q’s `locationId` is 404 on those same two. Titles and details stay today’s: location `Location not found` / `locationId is not part of this practice rollup`; operating unit `Operating unit not found` / `operatingUnitSlug is not part of this practice rollup`; tag `Location tag not found` / `tagSlug is not part of this practice rollup`. Effective org R1: its own location, unit, and tag are not those 404s. The same sibling `locationId` is also 404 on portfolio worklist, ledger, and opportunity-visits. Worklist uses `kind=undelivered-devices` and ledger uses `kind=invoiced`. Opportunity-visits has no `kind`; its default paging is already valid. Without a valid `kind`, worklist and ledger return 400 before the location check, and that 400 does not count. Month-to-date does not cover this: its location 404 never passes the PHI handlers’ `kind` check. Patient slugs are asserted only on the worklist because that is the route with a seeded patient line. A location 404 is thrown before the list query, so ledger and opportunity-visits return no rows to inspect, and this card does not seed invoices or visits for them.
- **AC4, rows and totals.** Effective org R1: the portfolio worklist includes R1P’s patient slug and excludes R2P’s. Effective org N: the portfolio worklist includes P’s patient slug and excludes Q’s. Assert slugs, not display names. Device lines use made-up names, location time zone `America/Chicago`, `issuedAt` inside the current local month, a device `typeCode`, and `deliveredAt` null. If the in-scope slug is missing, the seed missed the window; an empty list is not a pass. Effective org N: portfolio month-to-date `totals.invoicedCents` equals P’s seeded amount and does not include Q’s different amount. If P’s amount is missing, the seed is wrong.
- **AC5.** Effective org R1: catalog, dashboard scope, `getActuals` `practiceOrgSlugs`, and `getBreakout` practice nodes exclude the sibling. Effective org N: those four include P and exclude Q. Membership only, except N’s month-to-date total above. Mocked caller tests stay for their other cases and do not count.
- **Allowed PHI audit.** Effective org R1: an allowed portfolio worklist read still writes `financial_dashboard.worklist.read` for R1. `details` has no patient name. A denied scope request stays unaudited in this card. A `practiceSlug` 404 returns before the handler. A `locationId` 404 is thrown from the catalog and caught in `withScope` before the audit log. R4 keeps those responses. Logging either would be a new audit call on every scope 404, dashboard and planner. `ACCESS_DENIED` already exists; this card does not add that call. The follow-up is [QVR-148](https://linear.app/arrow-audiology/issue/QVR-148/audit-denied-scope-requests-on-phi-routes-access-denied-with-a-reason). Do not do that work here.
- **AC7 route.** Effective org S, the support-service org. Unscoped month-to-date is **200** with empty `locations` and no client practice slug (not P, not Q). That is the empty path. A `practiceSlug` on an empty rollup is the existing 404 and does not prove this case.

## Test evidence

The pull request shows AC1, AC1b, and AC2b failing in [`vcpOrgRollupService.test.ts`](apps/api/src/services/vcp/__tests__/vcpOrgRollupService.test.ts) before the walker change, then passing after. The MySQL file is [`tests/integration/financial/practiceRollupScope.test.ts`](tests/integration/financial/practiceRollupScope.test.ts). CI job **API integration tests** (`.github/workflows/ci-pr.yml`) sets `QUIVER_INTEGRATION_DB=1` and runs `pnpm test:integration`. The PR links a green run of that job that executed this file, not a skip. The same PR body records the representative-network query count and the AC4 card correction: planner actuals has no `practiceSlug`.

## Rollout

No feature flag and no migration. Saved plans are not rewritten. Support-service and stakeholder orgs now see empty financial dashboards and empty planner membership; IWMS ops scope is unchanged. Say that in the pull request. Rollback is a revert. This card adds no rollup caching. Any future cache must be keyed by the focus org and cleared when orgs or links change. A revert is the next request.

## Docs (R7)

Rewrite the membership paragraph in [`docs/vcp-planner-data-and-attribution.md`](docs/vcp-planner-data-and-attribution.md) (lines 290–292). It currently says membership is the undirected rollup, that sibling-network and support-service practices hang under Total on purpose, and that those support-service clients are written on save. After this fix, membership is the forward portfolio/holding set, fail closed on a deactivated org. Support-service clients stay in IWMS ops scope and drop out of the financial rollup and planner membership (R6), so they are no longer breakout leaves to save. Sibling and stakeholder practices are in neither.

Update the matching row in [`docs/adr/0006-vcp-planner-is-create-from-actuals.md`](docs/adr/0006-vcp-planner-is-create-from-actuals.md) (line 33), which still calls `resolvePracticeOrgs` undirected. Add one sentence to [`docs/financial-month-to-date-architecture.md`](docs/financial-month-to-date-architecture.md) (line 101) that the reused helper is forward portfolio and holding only. Rename the test at [`vcpPlanService.fromBreakout.test.ts`](apps/api/src/services/vcp/__tests__/vcpPlanService.fromBreakout.test.ts) line 467; that test mocks breakout and should keep its assertion. Run `pnpm updocs` so the operator-docs copy of the planner page matches. Do not hand-edit `apps/api/content/operator-docs/`.

## Done bar for this change

No new public slug, route, api-client method, or UI. Guards stay as they are; the fix is the practice set behind them. PHI routes get the 404 matrix above. The allowed worklist audit stays. A denial audit call is [QVR-148](https://linear.app/arrow-audiology/issue/QVR-148/audit-denied-scope-requests-on-phi-routes-access-denied-with-a-reason), not this change. Out of scope: `CrossOrgAccessResolver` policy, the walkers listed above, and any new screen.
