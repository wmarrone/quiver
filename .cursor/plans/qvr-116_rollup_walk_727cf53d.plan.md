---
name: QVR-116 rollup walk
overview: The forward portfolio and holding walk is in the tree on the shared rollup branch. Portfolio membership follows the full authorized descendant tree and stops at a support-service organization, with no numeric hop cap. An investor's aggregate-only rule covers every practice in that tree. QVR-111 consumes the helper and does not implement the walk.
todos:
  - id: share-walker
    content: Export collectDownwardPractices, share ORG_NETWORK_MAX_DEPTH with the ops walkers, and point resolvePracticeOrgs at that walker (practice focus and deactivated focus unchanged).
    status: completed
  - id: unit-red-then-green
    content: Replace the canned rollup mock with a fake whose Org findOne matches the walker (by id, active only). Before the walker change, AC1, AC1b, AC2, AC2b, and AC7 fail; AC1c and AC3 pass and must still pass after. AC1d's ops half stays green. Its portfolio half is the uncapped walk.
    status: completed
  - id: mysql-callers
    content: Add tests/integration/financial/practiceRollupScope.test.ts. Cover the helper, portfolio sibling 404s, planner location/unit/tag 404s, R1 and N worklists, N's month-to-date total, the allowed worklist audit, and the AC7 empty 200 as S. The API integration tests job must run the file.
    status: completed
  - id: docs
    content: Update the planner membership doc, ADR 0006, and the month-to-date architecture sentence; rename the undirected-rollup test; run pnpm updocs.
    status: completed
  - id: investor-hop
    content: From each investor authorization root, walk the full portfolio and holding descendant tree with no numeric hop cap, and stop at a support-service organization. Do not add a stakeholder branch to collectDownwardPractices, resolveOpsScope, or resolveOpsContainmentGraph. IWMS keeps ORG_NETWORK_MAX_DEPTH.
    status: pending
  - id: ac7-split
    content: Split AC7. Support-service stays empty. An investor gets the full descendant tree under each authorization root, including past ORG_NETWORK_MAX_DEPTH, and stops at a support-service organization. A network's own stakeholder targets stay out (AC2b).
    status: pending
  - id: integration-repairs
    content: Make forecast.test.ts and opportunityVisits.test.ts pass because the investor caller receives practice A inside the authorized tree. API integration job green on the branch head. Patient-detail routes stay 403 for every practice in that tree, including after a switch.
    status: pending
  - id: investor-docs
    content: Docs say portfolio access follows the full authorized descendant tree, stops at a support-service organization, and shows aggregates only. Patient demographic and clinical details stay excluded throughout that tree. Run pnpm updocs.
    status: pending
isProject: false
---

# QVR-116: forward-only practice rollup, plus the authorized descendant tree

Card: [QVR-116](https://linear.app/arrow-audiology/issue/QVR-116). Status **Reviewing Build Plan**. Priority High. Mark’s rulings stand: only **portfolio** and **holding** edges feed the shared walker (R2); fix forward, no prod exposure check (R5). An investor effective org is authorized by its own stakeholder links, then follows the same descendant walk (Mark, 2026-11-02, comment `da9575b8`, refined 2026-11-06 and 2026-11-07). A fixed hop count is not the product boundary. The card description’s R6 sentence that every stakeholder org is empty is superseded for investor orgs by those comments. Bob’s plan review (send back, delivery only) and the requirements reviews are folded in here. Blackhat’s plan review was applied from the session paste; it is not a card comment yet. No research brief. The forward walk is in the tree. The uncapped descendant walk is not.

## Branch

QVR-116 and QVR-111 are built together on one rollup branch. The branch already carrying the forward walk is `feature/qvr-111-kpi-history-table` (PR #70). Do not split the helper onto its own branch and do not open a second pull request. When Mark says to build, the portfolio-tree change and the KPI history table land on that same branch unless he names a different rollup branch at that moment. A later rollback of the KPI history commits must not revert the rollup fix.

Do not create `mark/qvr-116-security-high-practice-rollup-walks-org-links-both-ways-so`. There is no `(plan only)` pull request. Do not open an implementation pull request unless Mark asks. The helper change, including the authorized descendant tree, is attributable to QVR-116 even though it shares this branch. Do not add a second membership path inside KPI history. The same delivery sentence is in the QVR-111 plan.

## What is wrong

The both-ways walk is already replaced. Before that change, [`apps/api/src/services/vcp/vcpOrgRollupService.ts`](apps/api/src/services/vcp/vcpOrgRollupService.ts) loaded every active relationship, kept every hierarchical context (`portfolio`, `holding`, `support_service`, `stakeholder`), and walked each edge **up and down**. Deactivated orgs were filtered only on the final set, so a deactivated network still bridged. Do not redo that walk. The remaining defect is the portfolio boundary, specified under Walk rule: the full authorized descendant tree, stopping at a support-service organization, with no numeric hop cap. Every caller still uses this helper:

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
  sideways[Support edge, or stakeholder from a non-investor] -.->|ignored| walker
  investorRoot[Investor stakeholder authorization] -.->|then the full descendant tree| practices
  supportStop[Support-service organization] -.->|stop, do not walk through| walker
  upward[Parent holding] -.->|not walked| walker
```

## Walk rule

Reuse the edge rules that already exist, instead of writing a third definition of a portfolio link. [`collectDownwardPractices`](apps/api/src/services/operational/resolveOpsScope.ts) walks **forward** active portfolio and holding edges, drops a deactivated target, treats a practice as a leaf, skips a revisited org, and expands only while `depth < ORG_NETWORK_MAX_DEPTH`. It also only continues through **network-type** orgs. That depth cap stays for IWMS and the operator graph. **It is not the portfolio product boundary** (Mark, 2026-11-07). Portfolio membership uses the same edge rules, the same visited set, and the same network-type continuation, and it does not stop at a number of levels. It stops when the next org is a support-service organization: that org is not included and is not walked through. A cycle cannot loop, because a revisited org is dropped. Do not change `collectDownwardPractices` so that IWMS loses its cap. Share the edge query; let the portfolio caller pass an uncapped walk. Do not widen the walk to other org types. Every chain in the fixtures uses network-type intermediates except where a support-service org is the stop. AC1’s H→region edges are **holding**; region→practice edges are **portfolio**.

`resolvePracticeOrgs` keeps two checks the walker does not do, then calls it with start depth 0:

- Missing or deactivated focus returns `{ orgIds: [], orgSlugs: [] }`.
- A practice focus returns only itself and does not walk. The walker would follow outgoing edges from the start org; the current practice short-circuit must stay.

Sort the result by org id ascending, slugs in that same order. That is the return contract. Map down to `{ orgIds, orgSlugs }` inside `resolvePracticeOrgs`; do not return `OpsScopeOrg` (name, type, EHR fields) from the financial helper.

Query cost, per walk: one link query for each expanded network, plus one Org lookup for each link target (`findOne` by id, active only). A dashboard request runs the helper more than once (scope, then catalog). Do not bring back “load every active relationship,” and do not add a bulk-load rewrite in this card. The build PR records the query count for one representative network (a holding hop and two practices). An empty rollup still returns before any CDR query.

Do **not** call `resolveOpsScope`. That function adds forward `support_service` coverage when the focus is a support-service org, which would put client practices back into the financial rollup and fail R6. A support-service org, and any stakeholder source that is not an investor org, acting as itself gets an empty rollup and the existing empty dashboard and planner responses. IWMS ops scope is unchanged.

### Investor authorization, then the full descendant tree

**Mark, 2026-11-07.** A fixed hop limit is not the product boundary. This replaces “exactly one hop” and “a network target adds nothing.” Portfolio access follows the full authorized descendant tree and stops at a support-service organization.

The investor’s own active forward stakeholder links are the authorization roots. The check is the effective org’s type when they are acting in the investor org. No reverse links, no BA-flagged links, and no stakeholder chaining: investor → A → A’s other stakeholder target stays out. A deactivated link, a deactivated practice, and a deactivated investor add nothing. A platform operator acting in an investor org gets that investor’s tree.

From each authorized root, walk every forward portfolio and holding descendant, at any depth:

- A practice root is that practice. Do not walk up to its parent network.
- A network root includes that network’s practices, including a practice deeper than `ORG_NETWORK_MAX_DEPTH`.
- A support-service organization stops the walk. It is not a member, and practices reached only through it are out.
- The result is still sorted by org id, and a practice reached by two paths is included once.
- Cost is the portfolio walk’s cost: one link query per expanded network and one org lookup per target, over the authorized tree. The visited set is what keeps that from repeating. There is no cache (P-6, R-INV-14).
- The stakeholder read lives only in `vcpOrgRollupService`. `collectDownwardPractices`, `resolveOpsScope`, and `resolveOpsContainmentGraph` do not gain a stakeholder branch. A test fails if they do (R-INV-7).

**Aggregates throughout that tree (Mark, 2026-11-06, extended 2026-11-07).** Every practice in the authorized tree is aggregate-only. Month-to-date, forecast, and KPI history stay available. Specific-patient demographic and clinical details stay excluded for the whole tree, not only the directly linked practice. Worklist, ledger, and opportunity-visits return 403 and write no PHI audit row for every practice in the tree. Do not turn those routes into a redacted patient list. The exclusion follows the investor’s access, including after they switch into a descendant network. A non-investor user acting in that same network keeps today’s patient-detail routes.

**Switch.** An investor who switches into an authorized descendant network sees that network’s full portfolio and holding descendant tree, with no hop cap, still stopping at a support-service organization. A sibling region they were not authorized to reach stays out. Patient demographic and clinical details stay excluded in that session. QVR-111 does not add its own check. It calls `resolvePracticeOrgs` for membership. The patient-detail 403 is this card’s.

`ORG_NETWORK_MAX_DEPTH` stays the IWMS and operator-graph cap. It is exported from [`apps/api/src/services/orgs/orgNetworkDepth.ts`](apps/api/src/services/orgs/orgNetworkDepth.ts). Its comment says it is the ops five-link cap and is not the financial portfolio boundary. [`orgNetworkService.ts`](apps/api/src/services/orgNetwork/orgNetworkService.ts) re-exports it so the operator graph viewer keeps the same cap. [`resolveOpsScope.ts`](apps/api/src/services/operational/resolveOpsScope.ts) uses it in `collectDownwardPractices` and `walkContainmentDown`. Portfolio membership is not limited by that cap. Existing ops portfolio tests stay green, and the support-service branch in `resolveOpsScope` stays. Do not change `createFromBreakout` to put support-service clients back into planner membership; the mocked “binds a Support Service client practice” test stays as it is.

Leave these walkers alone: `orgNetworkService.getSubgraph`, `CrossOrgAccessResolver`, `upstreamPracticeGroupOrgIds`, `resolveMasterDataScopeOrgIds`, and the private depth constant in `groupMembershipCascade.ts`.

Planner actuals has no `practiceSlug` query (`vcpPlannerController.ts` accepts only `locationId`, `operatingUnitSlug`, and `tagSlug`). Do not add one. The build PR body says so, as a correction to AC4’s card wording. AC4’s planner denials are the existing 404s for those three, plus the service-level rollup set in AC5.

## Tests (R10.1)

The current unit test in [`vcpOrgRollupService.test.ts`](apps/api/src/services/vcp/__tests__/vcpOrgRollupService.test.ts) returns one canned relationship list and cannot tell a forward walk from a backward one. Replace it with a small in-memory repository that honors both query shapes: today’s single `find({ deactivatedAt })` plus `id: In(...)`, and the walker’s array-`where` (`sourceOrgId`, `context`, `IsNull()`, `In()`). `findOne` looks up an org by id and returns it only when `deactivatedAt` is null, the same check as `collectDownwardPractices`. If that check is removed, AC1b and the deactivated-practice pin fail. A fake that returns a deactivated org anyway does not count. No MySQL in this file. `it` titles state the rule, not the fixture.

Run that file **before** editing the service. Today’s walker already has a visited set and a depth of 5, so some cases are pins, not the proof:

- **Red before the edit:** AC1, AC1b, AC2, AC2b, AC7. The card’s required red set is AC1, AC1b, and AC2b; record those three.
- **Green before and after:** AC1c, AC3, plus a deactivated practice target and a deactivated portfolio link. An empty AC3 after the change means the fake dropped the edges, not that the walker is wrong. AC1d’s ops half stays green: the ops walker still excludes a practice one link past `ORG_NETWORK_MAX_DEPTH`. AC1d’s portfolio half is red before the uncapped walk: that same practice is in, and a practice behind a support-service organization is out.

Unit cases, network-type intermediates, `orgIds` ascending and unique, slugs in that order:

- **AC1, red.** Goal: no upward hop. H **holding** R1 and R2; R1 **portfolio** to its practices. From R1, those practices only. An R2 practice fails the test.
- **AC1b, red.** Goal: a deactivated org bridges nothing. N holding deactivated D; D portfolio to P. P is absent. N’s own practice, if seeded, is present.
- **AC1c, pin.** Goal: the walk ends and a practice appears once. A holding B and B holding A, each with a practice. Both practices, each id once. Also one practice reached by two forward paths: that id once. This must not loop.
- **AC1d, split.** Goal: the numeric cap is an ops limit, not a portfolio limit. The ops walker still excludes a practice one link past `ORG_NETWORK_MAX_DEPTH`. Portfolio membership includes that practice. A support-service organization in an otherwise deeper portfolio chain stops the walk: the support-service org is absent, and a practice reached only through it is absent.
- **AC2, red.** Goal: a support org does not join tenants. N portfolio to P; S `support_service` to P and to Q; M portfolio to Q. From N, P only.
- **AC2b, red.** Goal: forward is not enough, and a network’s own stakeholder link is not authorization. N is the **source** of `support_service` to X and `stakeholder` to Y, and portfolio to its own practice. Own practice only. X and Y fail the test. The investor seed must not make this pass for the wrong reason.
- **AC3, pin.** Goal: the happy path survives. A network still gets its portfolio practices, ids ascending. A practice focus returns only itself and does not walk an outgoing edge. A missing or deactivated focus is empty. A deactivated practice target is absent. A deactivated portfolio link does not include its target.
- **AC7, split.** Goal: R6 plus the authorized tree. A support-service org whose only edges are `support_service` gets `{ orgIds: [], orgSlugs: [] }`. A non-investor stakeholder source stays empty. An investor with a stakeholder link to a practice gets that practice and does not walk up to its parent network. An investor with a stakeholder link to a network gets that network’s portfolio and holding descendants, including a practice deeper than `ORG_NETWORK_MAX_DEPTH`, and does not get a practice behind a support-service organization. A further stakeholder hop (investor → practice → another practice) is absent. A deactivated link, a deactivated practice, and a deactivated investor are empty. Ids stay ascending and unique. A test fails if `collectDownwardPractices`, `resolveOpsScope`, or `resolveOpsContainmentGraph` starts following stakeholder links.

MySQL file: [`tests/integration/financial/practiceRollupScope.test.ts`](tests/integration/financial/practiceRollupScope.test.ts), using `describeDb` from [`tests/integration/setup.ts`](tests/integration/setup.ts). That directory is what [`vitest.integration.config.ts`](apps/api/vitest.integration.config.ts) includes. A file under `apps/api/src/__tests__/` is skipped in the unit job and omitted from the integration job, so it does not count. Follow [`tests/integration/financial/forecast.test.ts`](tests/integration/financial/forecast.test.ts) for the app harness. Seed **once**: H holding R1 and R2; R1 portfolio to practice R1P; R2 portfolio to practice R2P; N portfolio to P; S `support_service` to P and to Q; M portfolio to Q; N `stakeholder` to practice Y; an investor org I with one active stakeholder link to a practice it holds, and one stakeholder link to a network whose portfolio tree includes a practice deeper than `ORG_NETWORK_MAX_DEPTH` and a support-service organization with a practice beyond it. A location, operating unit, tag, and undelivered device line on R1P, R2P, P, and Q. Real `VcpOrgRollupService`, not a mock. Callers are non-operator users of R1, N, S, and I. Grant `financial.dashboard.practice`, `financial.dashboard.portfolio`, and `vcp.planner` on each of those orgs, and set `canAccessPhi` on the network callers. S without a grant is a 403 and does not prove the empty rollup. A 403 on S’s month-to-date means the grant is wrong and does not count. I’s 403 on worklist, ledger, and opportunity-visits is the PHI rule and does count. Out-of-set responses stay 404, with today’s generic detail and no other org’s name in the body.

Each MySQL case names its effective org.

- **AC2.** Effective org N. `resolvePracticeOrgs` is P only. Y is absent, so the stakeholder edge in this seed is not a silent pass.
- **AC4, routes that prove the set.** Do not treat all ten routes as the proof. A network home is refused the practice feature before scope (`resolveEffectiveFeatures`), so `/practice/*` does not prove the sibling 404. Effective org R1: the sibling `practiceSlug` is 404 on the five portfolio routes. Effective org N: Q’s `practiceSlug` is 404 on those same portfolio routes (`Practice not found` / `practiceSlug is not part of this practice rollup`). A `practiceSlug` 404 is sent from scope before the handler, so those calls need no `kind`. Effective org R1, own practice slug, is 200 on portfolio month-to-date. Effective org I: `/practice/*` is 403; portfolio worklist, ledger, and opportunity-visits are 403 and write no PHI audit row for every practice in the authorized tree, including one deeper than the old cap; portfolio month-to-date and forecast return aggregates for that whole tree and 404 a practice outside it, including one behind a support-service organization, with today’s not-found body and no other org’s name. The same 403 holds after I switches into an authorized descendant network. A non-investor user in that network still gets the patient-detail routes. Planner actuals has no `practiceSlug`. Do not add one. The PR body records that as a correction to the card’s AC4 wording. AC4’s planner denials stay the existing 404s for `locationId`, `operatingUnitSlug`, and `tagSlug`.
- **AC4, location, operating unit, and tag.** Effective org R1: the sibling’s `locationId`, `operatingUnitSlug`, and `tagSlug` are 404 on the dashboard and on planner actuals. Effective org N: Q’s `locationId` is 404 on those same two. Titles and details stay today’s: location `Location not found` / `locationId is not part of this practice rollup`; operating unit `Operating unit not found` / `operatingUnitSlug is not part of this practice rollup`; tag `Location tag not found` / `tagSlug is not part of this practice rollup`. Effective org R1: its own location, unit, and tag are not those 404s. The same sibling `locationId` is also 404 on portfolio worklist, ledger, and opportunity-visits. Worklist uses `kind=undelivered-devices` and ledger uses `kind=invoiced`. Opportunity-visits has no `kind`; its default paging is already valid. Without a valid `kind`, worklist and ledger return 400 before the location check, and that 400 does not count. Month-to-date does not cover this: its location 404 never passes the PHI handlers’ `kind` check. Patient slugs are asserted only on the worklist because that is the route with a seeded patient line. A location 404 is thrown before the list query, so ledger and opportunity-visits return no rows to inspect, and this card does not seed invoices or visits for them.
- **AC4, rows and totals.** Effective org R1: the portfolio worklist includes R1P’s patient slug and excludes R2P’s. Effective org N: the portfolio worklist includes P’s patient slug and excludes Q’s. Assert slugs, not display names. Device lines use made-up names, location time zone `America/Chicago`, `issuedAt` inside the current local month, a device `typeCode`, and `deliveredAt` null. If the in-scope slug is missing, the seed missed the window; an empty list is not a pass. Effective org N: portfolio month-to-date `totals.invoicedCents` equals P’s seeded amount and does not include Q’s different amount. If P’s amount is missing, the seed is wrong.
- **AC5.** Effective org R1: catalog, dashboard scope, `getActuals` `practiceOrgSlugs`, and `getBreakout` practice nodes exclude the sibling. Effective org N: those four include P and exclude Q. Membership only, except N’s month-to-date total above. Mocked caller tests stay for their other cases and do not count.
- **Allowed PHI audit.** Effective org R1: an allowed portfolio worklist read still writes `financial_dashboard.worklist.read` for R1. `details` has no patient name. A denied scope request stays unaudited in this card. A `practiceSlug` 404 returns before the handler. A `locationId` 404 is thrown from the catalog and caught in `withScope` before the audit log. R4 keeps those responses. Logging either would be a new audit call on every scope 404, dashboard and planner. `ACCESS_DENIED` already exists; this card does not add that call. The follow-up is [QVR-148](https://linear.app/arrow-audiology/issue/QVR-148/audit-denied-scope-requests-on-phi-routes-access-denied-with-a-reason). Do not do that work here.
- **AC7 route.** Effective org S, the support-service org. Unscoped month-to-date is **200** with empty `locations` and no client practice slug (not P, not Q). That is the empty path. A `practiceSlug` on an empty rollup is the existing 404 and does not prove this case. Effective org I: month-to-date and forecast include the directly held practice and the authorized network’s descendants, and exclude the held practice’s parent network, a sibling region, and a practice behind a support-service organization.
- **Switch.** The same investor user, now acting in an authorized descendant network, gets that network’s full portfolio and holding descendant tree from `resolvePracticeOrgs`, with no hop cap, still stopping at a support-service organization. Patient demographic and clinical details stay excluded. A sibling region stays out.

## Test evidence

The pull request shows AC1, AC1b, and AC2b failing in [`vcpOrgRollupService.test.ts`](apps/api/src/services/vcp/__tests__/vcpOrgRollupService.test.ts) before the walker change, then passing after. The MySQL file is [`tests/integration/financial/practiceRollupScope.test.ts`](tests/integration/financial/practiceRollupScope.test.ts). CI job **API integration tests** (`.github/workflows/ci-pr.yml`) sets `QUIVER_INTEGRATION_DB=1` and runs `pnpm test:integration`. The PR links a green run of that job on the branch head, not a skip. On head `2e61cddb` that job is red: [`forecast.test.ts`](tests/integration/financial/forecast.test.ts) and [`opportunityVisits.test.ts`](tests/integration/financial/opportunityVisits.test.ts) lose practice A because the investor caller’s only path is a stakeholder edge (`forecastWorld.ts`). They go green because practice A is inside the investor’s authorized tree. Do not weaken the assertions and do not switch those fixtures to portfolio edges. The same PR body records the representative-network query count, the AC4 card correction (planner actuals has no `practiceSlug`; a network home does not prove `/practice/*`), the empty support-org note, and the investor cases. This plan-text pass does not write the PR.

## Rollout

No feature flag and no migration. Portfolio access follows the full authorized descendant tree and stops at a support-service organization. Support-service orgs, and stakeholder sources that are not investor orgs, see an empty financial rollup. An investor sees aggregate metrics for every practice in that tree. Specific-patient demographic and clinical details stay excluded throughout it, including after a switch into a descendant network. IWMS keeps its hop cap. Say that in the pull request. Rollback is a revert. This card adds no rollup caching. Any future cache must be keyed by the focus org and cleared when orgs or links change. A revert is the next request.

## Docs (R7)

Rewrite the membership paragraph in [`docs/vcp-planner-data-and-attribution.md`](docs/vcp-planner-data-and-attribution.md) (lines 290–292). It currently says membership is the undirected rollup, that sibling-network and support-service practices hang under Total on purpose, and that those support-service clients are written on save. After this fix, membership is the full forward portfolio and holding descendant tree, fail closed on a deactivated org, with no numeric hop cap, stopping at a support-service organization. Support-service clients stay in IWMS ops scope and drop out of the financial rollup and planner membership (R6), so they are no longer breakout leaves to save. A network’s own stakeholder targets stay out. An investor’s stakeholder link authorizes that target’s descendant tree. The investor sees aggregate metrics for every practice in the tree, and no patient demographic or clinical details, including after switching into a descendant network. A practice behind a support-service organization is not in the tree.

Update the matching row in [`docs/adr/0006-vcp-planner-is-create-from-actuals.md`](docs/adr/0006-vcp-planner-is-create-from-actuals.md) (line 33), which still calls `resolvePracticeOrgs` undirected. Add one sentence to [`docs/financial-month-to-date-architecture.md`](docs/financial-month-to-date-architecture.md) (line 101) that the reused helper walks the full forward portfolio and holding descendant tree, does not stop at a hop count, and stops at a support-service organization. State the investor authorization and the aggregate-only rule in that same paragraph. Delete the operations sentence that says investors and support service see the portfolio view (Bob F3-116i), in [`docs/financial-month-to-date-operations.md`](docs/financial-month-to-date-operations.md) and its operator copy. Also update [`docs/identity-and-auth-architecture.md`](docs/identity-and-auth-architecture.md) and [`docs/persona-capabilities.md`](docs/persona-capabilities.md) with the same investor and support-org sentences. QVR-111’s doc edits use these sentences and must not restore “stakeholder orgs see nothing.” Rename the test at [`vcpPlanService.fromBreakout.test.ts`](apps/api/src/services/vcp/__tests__/vcpPlanService.fromBreakout.test.ts) line 467; that test mocks breakout and should keep its assertion. Run `pnpm updocs` so the operator-docs copies match. Do not hand-edit `apps/api/content/operator-docs/`.

## Done bar for this change

No new public slug, route, api-client method, or UI. Guards stay as they are, except the investor 403 on the three patient-detail routes. The fix is the practice set behind them. Network callers still get the 404 matrix above. The allowed worklist audit stays for those callers. An investor’s 403 on worklist, ledger, and opportunity-visits writes no PHI audit row. A denial audit call for ordinary scope 404s is [QVR-148](https://linear.app/arrow-audiology/issue/QVR-148/audit-denied-scope-requests-on-phi-routes-access-denied-with-a-reason), not this change. P-3 from the session paste is not on the card and is not invented here. Out of scope: `CrossOrgAccessResolver` policy, the walkers listed above, and any new screen. QVR-111 does not implement this walk.
