---
name: QVR-111 KPI history
overview: "Build the monthly KPI history table for QVR-111: store one row per location-month for all 57 definition KPIs, read it back through one shared pool-and-evaluate path with hierarchy pooling on the dashboard's access path, and show an X-month table (default 13) in the Financial shell. Revised for PR #70 round 1 (Bob and Blackhat), Mark's section 8 rulings, and section 9 (reuse the dashboard's access path; QVR-116 first). Round 6 folds in the QVR-116 build, Mark's same-branch decision, and section 10 (numbers must match their definitions at ship)."
todos:
  - id: prereq-qvr116
    content: "Step 0: QVR-116 is committed on this branch. Before any KPI history code, run the QVR-116 unit file and the QVR-116 MySQL file and confirm both pass, then confirm the retention audit, tree facts, and the assemble/Archimedes month divisors cited below"
    status: pending
  - id: definitions-groups
    content: Add packages/definitions kpiHistoryGroups (domain, class, YoY direction, poolingRule with a machine kind) with a 57-KPI coverage test
    status: pending
  - id: storage
    content: Migration, entity, and sanitize map for rpt_org_location_monthly_kpi_snapshot (upsert-only, sentinel location ids, flat primitives, activeDatabasePracticeDistinct on -1 rows only)
    status: pending
  - id: evaluator
    content: "One pure pool module (field-wise sum, like mergePrimitives) and one pure evaluateMonthlyKpis module that every scope uses on read, with a months argument to the Archimedes hydrator instead of a new horizon, and a residual re-solve at pooled scopes"
    status: pending
  - id: scope-service
    content: "Framework-free kpiHistoryScopeService (no Express types, typed errors) that reuses the dashboard's access path and the shared practice set, plus a scope-options read for the UI and QVR-115"
    status: pending
  - id: writer
    content: "Guarded monthly writer called once from runGuardedCohortRecompute into a dedicated module: one backfill rule (active locations only), window widened only where first resolved (precomputeOrgCohorts, resolveRecomputeMonths at enqueue; never in the queued handler) so the audited range equals the written range, a row for every month from target through to, gather set = active plus stored-row locations, org-wide cohort/hours widen, newest-first chunked first backfill, practice slice -1 recomputed from stored location rows in the same fence (plus the write-time distinct active-database count), audit of cohort/hours writers for age-based deletes, metrics-layer SQL, no deletes; window also widens to the oldest stale-version row (R10-3)"
    status: pending
  - id: reader-api
    content: GET /api/vcp/kpi-history and the scope-options read, with Zod scope (incl. unattributed and grantedLocations handles), the dashboard's access path, endMonth/includeCurrentMonth rules, pooling from stored -1 rows, per-cell nullReason, service-computed YoY, per-KPI notes, earliestMonth, includedPracticeCount, flat breakdown list, bounded live-queue overlay with a strict cents parser, and api-client methods
    status: pending
  - id: ui
    content: KPI history page, scope selector fed by the server options read, null-reason notes on blank cells, Financial and org Analytics nav, loading/empty/error, nav tests in lockstep, and the AC-H2 component test
    status: pending
  - id: alignment-notice
    content: "kpiAlignmentNotice runtime helper in @quiver/definitions (reaches moved out of the test), UI marker with the full NOT_YET_REFLECTED sentence, AC-D1 tests"
    status: pending
  - id: docs-tests
    content: Architecture and operations docs, pnpm updocs, and AC1–AC11, AC-H1–H3 and AC-D1–D3 tests (including the sibling-region and shared-support-org exclusion fixture)
    status: pending
isProject: false
---

# QVR-111 KPI history table

Card: [QVR-111](https://linear.app/arrow-audiology/issue/QVR-111/kpi-history-table-x-months-of-history-default-13-across-all-in-scope). Status **Reviewing Build Plan** (plan PR #70; this file was last revised for round 6). Spec is the Linear description (`human:dev`: no `docs/research/QVR-111.md`), including §7 (hierarchy), §8 (Mark's plan rulings), and §9 (reuse the dashboard's access path). The card is **blocked by [QVR-116](https://linear.app/arrow-audiology/issue/QVR-116)** (the shared practice-rollup helper walks org links both ways). QVR-116 is already implemented and committed on feature/qvr-111-kpi-history-table, and it merges together with this card in PR #70 (Mark, 2026-11-01). This plan builds on that fixed helper and does not carry a second walker. If KPI history needs a rollback after release, roll forward or revert only the QVR-111 commits, because reverting the combined PR would also revert the High-severity rollup fix. The card blocks [QVR-115](https://linear.app/arrow-audiology/issue/QVR-115) (MCP tools), which this plan does not implement; it only keeps QVR-115's inputs reusable (shared groups module, a framework-free scope service, and service-computed YoY).

Open questions 1–4 stay on LeBron’s defaults. Mark did not override them.

## Plan review resolutions (2026-10-28)

Mark ruled on these in §8 and §9 of the card (2026-10-28, 11:33 and 11:35 PM CT). They are rulings now, not agent defaults.

- **Ruling A (partial reach), confirmed.** For `practiceGroup` and `organization`, the caller needs `financial.dashboard.portfolio` and reach to **at least one** member practice, or the response is `404`. Practices the caller cannot reach are excluded **completely** (rows and totals). A practice is never partly counted. **How reach is decided changed in §9:** it is the existing org-context check (`createOrgContextMiddleware` through `CrossOrgAccessResolver.resolveAccess`), made once, and the practice set is the one the financial portfolio dashboard shows for the effective org. This plan has **no separate per-practice reach loop**. If the shared practice set returns a practice the caller should not see, that is fixed in the shared helper (QVR-116), not here.
- **Ruling B (`vcp.active-database`), overridden by Mark.** At the **practice total** (`location_id = -1`), the value is the count of **distinct patients across the practice's locations**, computed at write time and stored on the `-1` row. A patient seen at two locations of one practice counts once. Location rows stay per-location counts. Operating-unit totals and the unit-scoped `grantedLocations` subtotal are the **sum of locations** (this plan's pick, stated under Storage and read model). Practice group and organization totals are the **sum of each included practice's distinct count**.
- **Mixed-version months, confirmed, plus a reason.** A group or organization month pooled from rows on mixed versions reads `null`. The null is transient: a version bump recomputes every stored month for each organization in one nightly run, so a mixed month fills in once the last organization in the group finishes (section 10, R10-3). **Every blank value now carries a machine-readable `nullReason`**, and the UI explains it in plain words (see Read API).

Everything else below folds in the review punch lists. Items that changed in earlier rounds are marked **(review)**; items from PR #70 round 1 are marked **(PR #70 r1)**.

**Round 2 (2026-10-28, send back).** Mark chose these two in the planning session by answering the two multiple-choice prompts (the answers are in that chat, not on the card); they are not agent defaults:

- **Backfill rule:** zero rows **or** a front gap, with the nightly earliest-activity query accepted as a recorded cost. One rule, stated once under Write path → Backfill rule.
- **Cohort and hours rebuild:** stays org-wide, fires only when a location needs backfill, and is recorded as an accepted cost. No location filter is added to those services. (Round 6 also fires it when a version bump widens the window; see Cohort and hours rebuild.)

The reviewer’s recommendation was adopted for the rest: widen the window in the caller before the intent audit (BH111-2), recompute `-1` from stored location rows in the same fence, define `endMonth` with `includeCurrentMonth`, a flat breakdown list, `includedPracticeCount`, and a one-call-per-org overlay.

**Round 3 (2026-10-28, send back).** Folded in without a new ruling, except item 6 below, which Mark has since confirmed (card §8):

- The helper widens only where the window is first resolved (`precomputeOrgCohorts` and `resolveRecomputeMonths` at enqueue). The queued handler treats its payload as final.
- The writer’s gather set is active locations plus every location with stored rows in the window, so deactivated locations are refreshed after a version bump and never wedge a run.
- Every month from `target` through `to` gets a row, so the front-gap check is quiet on the second run.
- The live-queue overlay mapping, `view`, and reach check are pinned (see Storage and read model).
- **Item 6, confirmed by Mark (cost corrected in round 4):** a group or organization month pooled from rows on mixed versions reads `null` instead of a mixed number. This is cheaper and never shows a wrong total. **(superseded in round 6 by section 10, R10-3)** The `null` is transient. A version bump widens each organization's nightly recompute to its oldest stale stored month, so every month converges after one run per organization, and there is no runbook step. The alternatives (pool the mixed rows and label the column, or fall back to the last consistent month) stay rejected.

**Round 4 (2026-10-28, send back).** Folded in: a deactivated location’s rows are only refreshed where a stored row already exists and are never created, so its row count cannot grow nightly; the version-bump `null` and the older-month cost were replaced in round 6 (section 10, R10-3); the front-gap query cost is measured in a build step instead of assumed; and the allowed-key list now covers `scope` and `breakdown`.

**Round 5 (PR #70, review round 1, 2026-10-29, send back from Bob and Blackhat; plus Mark's §8 and §9).** Where each item landed:

- **B1-111p (Bob): one read-time evaluator.** New section **Read-time evaluator**: one pool module, one `evaluateMonthlyKpis` module, used for every scope including a single location; no new `'M1'` horizon; `vcp.existing-seen-rate` is re-solved on pooled inputs.
- **B2-111p (Bob) and BH111P-1 (Blackhat): membership, reach, rows.** Reworked by §9. **Storage and read model → Pooling and membership**: the shared practice set and tree decide membership only; each practice contributes its stored `-1` row; a unit pools rows by `location.operating_unit_id` including deactivated locations; each practice org counts once. QVR-116 is a prerequisite (Step 0).
- **Bob F1–F7:** F1 (one-call writer seam) under Write path. F2 (YoY in the service) under Read API. F3 (`poolingRule` tied to the evaluator) under Shared catalog module. F4 (AC-H2 component test) under UI and Tests. F5 (pinned rollup fixtures) under Tests. F6 (scope-options source) under Read API. F7 (citation fix) under Where the window is widened.
- **BH111P-2 (default `practice` scope must not add up orgs without the gate):** under Read API, Scope rules.
- **BH111P-3 (404 precedent and one not-found body):** under Read API, Denials.
- **BH111P-4 (reusable scope service for QVR-115) and BH111P-5 (scope options):** new **Scope service** under Read API.
- **BH111P-6 (strict cents parser):** under Storage and read model, overlay.
- **BH111P-7 (`vcp.calculator` in the gate):** Mark ruled it intended. Locked product rules.
- **BH111P-8 (units owned by a practice group):** under Pooling and membership.
- **§8 Ruling B override and `nullReason`:** Storage and read model (distinct count, units), Read API (cells), UI, Docs, Tests.
- **§9 and AC-H1 fixture addition:** Read API (access path), Tests (sibling holding region and shared support org).

**Round 6 (2026-11-01, after the QVR-116 build and Mark's same-branch decision, plus section 10).** Where each item landed:

- **Delivery.** Mark decided on the card (2026-11-01, 10:26 PM CT) that QVR-111 and QVR-116 are built on this branch and merge together in PR #70. QVR-116's code and tests are already committed here. Step 0 now runs QVR-116's tests instead of stopping on a missing helper. See Locked product rules, Step 0.
- **QVR-116 facts that change this plan.** Membership is resolved once per request. A support-service or stakeholder org now has an empty rollup. The QVR-116 test world is reused for AC-H1. See Pooling and membership and Scope service.
- **Section 10 (release gate).** A version bump now recomputes every stored month for the org in one nightly run, so months never stay mixed for more than one run. This replaces the earlier "older months need an admin recompute and a runbook step" design. See Write path, Where the window is widened. The three known-wrong KPI families show their `NOT_YET_REFLECTED` sentence in the UI. See the new section Alignment notice.
- **Rulings by Mark in the planning session (answers are in that chat, not on the card):** a practice chosen by slug from a non-practice org requires `financial.dashboard.portfolio`; the version-bump recompute reaches the oldest stored stale row, not only 84 months; the org-wide cohort and hours rebuild on every bump is an accepted cost, with a KPI-only recompute as a follow-up.

## Locked product rules

- Backfill reaches back to a location’s earliest activity month and never earlier than 84 months (`KPI_HISTORY_MAX_BACKFILL_MONTHS`). Do not pad empty months back to 84. Which locations qualify is one rule, stated once under **Write path → Backfill rule**. Once a row exists, nothing deletes it for age or for a deactivated location (AC2, AC3). A version bump is the one thing that rewrites old rows: it refreshes them in place under the new version (R10-3, Write path).
- UI default is the **13 most recently completed** Central months (`America/Chicago`), with an **Include current month (MTD)** toggle (AC6, AC10).
- Unrestricted callers see Practice total (`location_id = -1`) and Unattributed (`location_id = 0`). Unit-scoped callers see only granted locations plus a pooled subtotal of those locations. They never see `-1` or `0`, and an explicit request for those or for an ungranted location or unit is `404` (AC7, BH111-4).
- **(review) Scope handles that make the above reachable.** `scopeKind` has two more values: `unattributed` (unrestricted callers only; maps to `location_id = 0`) and `grantedLocations` (unit-scoped callers only; the pooled subtotal of their granted locations). When `scopeKind` is omitted, the default is `practice` for unrestricted callers in a practice context (see Scope service for a non-practice context) and `grantedLocations` for unit-scoped callers, so a unit-scoped caller’s default view never `404`s. For unit-scoped callers, an explicit `practice`, `practiceGroup`, `organization`, or `unattributed` request is `404`. For unrestricted callers, `grantedLocations` is `404`. The response echoes the resolved `scopeKind`, and the UI labels the unit-scoped subtotal “Your locations,” never “Practice total.”
- Nav: **KPI history** at `/kpi-history`, in the Financial group directly above Metric definitions ([apps/web/src/shells/buildFeatureNavGroups.ts](apps/web/src/shells/buildFeatureNavGroups.ts) around the `DEFINITIONS_NAV_LINK` insert, and [apps/web/src/shells/navRegistry.tsx](apps/web/src/shells/navRegistry.tsx)). Same link under Analytics in [apps/web/src/shells/buildOrgDetailNav.tsx](apps/web/src/shells/buildOrgDetailNav.tsx). Gate the route with `RequireAnyFeatureLayout` and `DEFINITIONS_FEATURE_KEYS`, matching `/definitions` in [apps/web/src/App.tsx](apps/web/src/App.tsx).
- Group KPIs by business meaning (8 domain groups, Leading 37 / Lagging 20), never by VCP vs Financial. The wireframe on the card is the layout source.
- **(PR #70 r1, BH111P-7, Mark's ruling)** `DEFINITIONS_FEATURE_KEYS` stays as is, including `vcp.calculator`. Providers and PCCs get that key by default, so they can see KPI history including historical revenue. No gate change. The operations doc states this so an operator who removes the key knows what it controls.
- **Step 0 (build, before any KPI history code):** QVR-116 is committed on `feature/qvr-111-kpi-history-table`. Run `pnpm --filter @quiver/api exec vitest run src/services/vcp/__tests__/vcpOrgRollupService.test.ts` and the QVR-116 MySQL file `tests/integration/financial/practiceRollupScope.test.ts` (the integration job sets `QUIVER_INTEGRATION_DB=1`; use the repo's `pnpm test:integration` form for that file). Both must pass before any KPI history rollup code runs. If either fails, stop and report; do not work around it inside KPI history. Then record these facts in the architecture doc, because this plan relies on them: `VcpOrgRollupService.resolvePracticeOrgs` is the forward walk of active portfolio and holding links only, built on `collectDownwardPractices` (exported from `apps/api/src/services/operational/resolveOpsScope.ts`); the depth cap is `ORG_NETWORK_MAX_DEPTH` in `apps/api/src/services/orgs/orgNetworkDepth.ts`; the result is sorted by org id; a practice focus returns only itself; a missing or deactivated focus returns an empty set; the walk continues only through network-type orgs. Also cite: the financial rollup tree (`buildFinancialRollupNodes`, `loadFinancialRollupTree`), `resolveFinancialDashboardScope`, `expandOperatingUnitsToLocationIds`, and the month divisors in `hydrateFromPlannerActuals.ts`.

## Storage and read model

`rpt_org_planner_metric_snapshot` cannot serve this. It is keyed by `(org, location, T3|T12)`, collapses most primitives into window scalars, omits `financial.*`, and deletes locations that leave the gather set ([apps/api/src/services/vcp/vcpPlannerMetricSnapshot.ts](apps/api/src/services/vcp/vcpPlannerMetricSnapshot.ts)).

New table `rpt_org_location_monthly_kpi_snapshot`, unique on `(org_id, location_id, year, month)`:

- Rows for real locations (including deactivated ones that already have rows), `location_id = 0`, and the practice slice `location_id = -1`.
- Columns: `id`, `org_id`, `location_id`, `year` (smallint), `month` (tinyint 1..12), `primitives` (json), `computation_version`, `definition_version`, `computed_at`, `created_at`, `updated_at`. Every one is registered in the sanitize map.
- `location_id` has **no** FK to `location`. `org_id` FKs to `org` `RESTRICT`.
- `primitives` is one closed object of **flat camelCase numbers** (numerators, denominators, counts, cents). No series arrays (the grain is one month). No `kpi_values` blob. Rates are not stored.
- `definition_version` from `DEFINITION_VERSION`. `computation_version` from a server constant `MONTHLY_KPI_SNAPSHOT_COMPUTATION_VERSION` (start at 1). Never from the request.
- Upsert only. No `DELETE` of old months or inactive locations.

Practice slice `-1` stores the **same additive primitives**, pooled across that org’s locations including unattributed. That satisfies AC5 and §7’s “no stored rates.” Operating unit, practice group, and organization rows are **not** stored.

**(PR #70 r1, Ruling B override) One extra primitive lives on `-1` rows only: `activeDatabasePracticeDistinct`.** It is the number of **distinct patients across all of the practice's locations** (deactivated locations and unattributed included) that meet the `vcp.active-database` definition (“distinct patients seen in the last 18 months”) as of that month. It is computed **at write time** by one query in `apps/api/src/services/metrics/` (`org_id` on every joined table, BH109-1 / F2), once per org per month the writer touches, and stored as one flat number. **Only the count is stored, never patient ids** (R25). Location rows and the `0` row do not carry the field, and the field is registered in the sanitize map like the others. Every other primitive on `-1` stays the sum of the location rows, including the per-location `activeDatabase` count, so the other KPIs that read it (the count-rate fallback of `vcp.existing-seen-rate`, and `vcp.decline-rate` if it reads it; the build step confirms which and records the answer) keep one consistent formula set and do not silently switch to the distinct count. Only the `vcp.active-database` KPI itself uses the distinct field. Test: one patient seen at two locations of one practice gives location rows of 1 and 1 and a practice total of 1.

**(review round 2, amended) How `-1` is kept equal to the sum of its locations.** For every month the writer touches in a run (including a late-added location’s backfilled months), the `-1` row is **recomputed by summing the stored location rows** (`location_id > 0` and `0`) for that `(org_id, year, month)`, in the same fence and the same upsert step. It is never patched incrementally and never derived from a second gather. **The one exception is `activeDatabasePracticeDistinct`**, which cannot be summed from location rows. For every month in which `-1` is rewritten, the writer re-runs the distinct query for that `(org_id, year, month)` in the same fence, so a later backfill of a new location corrects the old months’ distinct counts in the same run, the same way it corrects the sums. A later backfill of a new location therefore corrects the old months’ `-1` rows in the same run. Rows with different `computation_version` or `definition_version` are **never pooled into one `-1` row**: if any location row in that month is on an older version, the writer refreshes it first (the month is inside the run’s window by definition), and if it cannot, the `-1` row for that month is left as it was and the run fails closed with the existing `handler_failed` outcome rather than writing a mixed-version pool. The reader applies the same rule when it pools: it returns `null` for a month whose pooled rows carry mixed versions rather than summing them. Under R10-3 the stale-version widening makes this rare: the window already starts at the oldest stale month, so every location row in a touched month is refreshed in the same run.

**(PR #70 r1) One practice is one org.** `-1` is per `org_id`, and a `practice` scope is exactly one practice org. The earlier “multi-org practice pools `rollup.orgIds`” rule is **removed**: `resolvePracticeOrgs` returns more than one org only for a non-practice (network or group) effective org, and pooling those silently under the `practice` scope was a multi-practice total without the portfolio gate (BH111P-2). A multi-practice total is a `practiceGroup` or `organization` scope and goes through the portfolio gate (see Read API, Scope rules).

```mermaid
flowchart BT
  loc["Location rows (stored)"]
  unattr["Unattributed row 0 (stored)"]
  unit["Operating unit: pool on read"]
  practice["Practice slice -1 (stored)"]
  group["Practice group: pool -1 rows on read"]
  orgNode["Organization: pool -1 rows on read"]
  loc --> unit
  loc --> practice
  unattr --> practice
  practice --> group
  practice --> orgNode
```

### Pooling and membership (PR #70 r1, B2-111p, BH111P-1, BH111P-8, section 9)

The shared code decides **which practices**. The stored rows decide **what is pooled**. Never mix the two.

- **Membership.** Which practices sit under a practice group or organization comes from the same practice set the financial portfolio dashboard uses for the effective org: `VcpOrgRollupService.resolvePracticeOrgs(effectiveOrgId)` (fixed by QVR-116) and the tree built by [apps/api/src/services/financial/financialRollup.ts](apps/api/src/services/financial/financialRollup.ts) `loadFinancialRollupTree` / `buildFinancialRollupNodes`. Use the tree **only** to place practices under groups and read node kinds and slugs, with an empty money map. Do not add a second hierarchy, a per-practice reach loop, or any inclusion or exclusion the dashboard does not have. A practice with no active location is pruned from the tree (`pruneEmptyNodes`) and so is left out here too, exactly as on the dashboard; the docs say so. If loading the tree with an empty money map costs more than a membership read should, the build extracts a membership-only function into `financialRollup.ts` so both surfaces share it (never a copy in the KPI history module). The build step records the number of queries for one representative group (a holding, two regions, three practices) in the architecture doc, and extracts the membership-only function if that number is more than a membership read should cost. **(round 6) Resolve the practice set once per request.** Each `resolvePracticeOrgs` walk costs one link query per expanded network plus one org lookup per link target (QVR-116 replaced the one-shot bulk load). Loading the rollup tree adds more walks: `loadFinancialCatalog` walks once and `resolveOpsContainmentGraph` walks again. The scope service therefore calls `resolvePracticeOrgs` exactly once per request, keeps the returned `PracticeOrgRollup`, and passes it to the scope core, the tree load, the breakdown, and the scope-options read. No other function in KPI history calls the helper. A test counts the calls (one per request).
- **Rows to pool.** Each included practice contributes its **stored `-1` row**, exactly as the Practice scope reads it. A group or organization total is the field-wise sum of those `-1` rows, so every practice is read the same way at every level, a practice's row in a group view equals its own Practice scope, and Unattributed counts toward its practice (§7.6). The tree is never the source of rows: it lists active locations only, drops deactivated ones, and moves the unattributed node to the root when there is more than one practice.
- **Each practice counts once.** The set of practice orgs is deduplicated by org id before pooling, even if a practice appears on more than one path. A test pins it.
- **Operating unit.** Only **leaf** units owned by a practice are offered, because that is what the tree shows. A unit pools the stored location rows chosen by `location.operating_unit_id`, **deactivated locations with history included**, so a unit total never silently loses them and equals the sum of its location rows. The location set comes from the same expansion helper as unit grants, `expandOperatingUnitsToLocationIds` in [apps/api/src/services/operational/expandOperatingUnit.ts](apps/api/src/services/operational/expandOperatingUnit.ts), extended with an opt-in `includeDeactivatedLocations` flag that defaults to `false`, so every existing caller is unchanged. The unit-scope `404` check and the unit pool use that one set. **(BH111P-8)** Operating units owned by a practice group (group units, members by leaf unit or direct location) are **not** offered as a scope: the financial tree leaves them out, so this feature follows the tree, and a group unit slug is `404` like any unknown slug. **(round 6)** The shared dashboard scope core currently has a fallback that resolves a group-owned operating unit when the effective org is a practice group. KPI history must not inherit it. The extracted core takes an option (default keeps today's behavior, so the dashboard and its tests do not change) that turns the fallback off, and KPI history passes it. A test pins that a group-owned unit slug is `404` for KPI history and still resolves on the dashboard. The architecture doc records the choice. (A unit-scoped caller whose grant is a group unit still gets its member locations in the `grantedLocations` subtotal, because that uses the grant expansion, not a scope.)
- Operating-unit level, rows, and scope options appear only when the practice has at least one active unit (QVR-113). No “Unassigned” bucket. A location with no unit rolls into the practice total.
- Group and organization totals do not average rates and do not show unattributed as its own row above the practice.
- **(Ruling A, confirmed; §9)** A practice outside the dashboard's reachable practice set is excluded completely from rows and totals. The scope is `404` when the caller lacks `financial.dashboard.portfolio`, or the slug is not a node of the effective org's tree, or the effective org cannot be entered (decided once by org context).
- **(review, BH111-4)** Deactivated locations that have stored rows appear as scope options and in breakdowns for callers whose scope includes them, matching `VcpPlannerActualsService.assertLocationsInScope` (which keeps deactivated locations addressable). They are never deleted.

**(PR #70 r1, Ruling B override) `vcp.active-database` by level.** Stated once:

- **Location:** the per-location count.
- **Practice total (`-1`):** the stored `activeDatabasePracticeDistinct`, the distinct patients across the practice.
- **Practice group and organization:** the sum of each included practice's distinct count. Patient identity is not linked across practices, so a patient seen at two practices counts at each.
- **Operating unit and the unit-scoped `grantedLocations` subtotal: sum of locations. This plan picks the sum.** A distinct count at those levels would need a patient-level query at read time, and a `GET` never queries or recomputes clinical-adjacent rows (AC4); storing a distinct count per unit would add a stored unit row this design does not have. So a patient seen at two locations of a unit counts at each, and the response says so (per-KPI note `sum_of_locations`, see Read API) and the tooltip says “Sum of locations; a patient seen at two locations counts at each.”
- The tooltip, the `poolingRule` record, and the architecture doc all state these four rules. `vcp.existing-patients-seen` has the same cross-location shape but Mark's ruling names only `vcp.active-database`, so it stays a sum of locations here, and that is a question in the plan PR checklist.

Three live-queue KPIs (`financial.upcoming-opportunity-visits`, `financial.upcoming-invoiced`, `financial.billing-queue`) are `null` on completed months, with `nullReason: live_queue_closed_month`. When `includeCurrentMonth` is true, the reader **overlays** those three from the existing financial metric services as of request time. `GET` never writes or recomputes a snapshot (AC4). Other current-month KPIs come from the in-progress month’s last upsert.

**(review round 3) Overlay call and mapping.** The overlay calls the existing `FinancialMonthToDateService.getForecast(focusOrgId, view, { locationIds, asOf })`, which returns per-location rows with an `unattributed` flag. It is pooled by addition. It is **one call per practice org in scope, not one per location**: a group or organization scope costs one call per practice org in the shared practice set, run with bounded concurrency, and only when `includeCurrentMonth` is true. No new SQL outside `services/metrics/`.

The three KPIs do not map one-to-one onto the three response lists, so the mapping is pinned:

- `financial.upcoming-opportunity-visits` ← `opportunityVisits[].visitCount` (a count).
- `financial.upcoming-invoiced` ← `upcomingInvoiced[].invoicedCents` (cents; `invoiceCount` is not used).
- `financial.billing-queue` ← `billingQueue[].invoicedCents` (cents, because its catalog unit is cents; `invoiceCount` is not used).

Cents arrive as **strings** (`centsString`). **(PR #70 r1, BH111P-6)** The existing `parseCents` in [apps/api/src/services/financial/financialCents.ts](apps/api/src/services/financial/financialCents.ts) returns `0` for a missing or unparsable value and has no safe-integer check, so it cannot be used here: a bad value would be added as zero and shown as a real number. This change adds a **strict parser** beside it (for example `parseCentsStrict`) that accepts only a base-10 integer string (an optional leading minus and digits) whose value is a safe integer, and throws a typed error otherwise. The overlay uses it for every cents string, and a throw makes the overlay cell `null` with `nullReason: no_data` rather than a wrong number (the failure is logged without the value). The existing `parseCents` and its callers are unchanged. `visitCount` is already a number, but it is also checked to be a safe non-negative integer.

`view` is `'practice'` for the `practice`, `location`, `operatingUnit`, `unattributed`, and `grantedLocations` scopes, and `'portfolio'` for `practiceGroup` and `organization`. The service only echoes `view` in its response today, and the build step confirms that on the base commit, so the choice does not change which rows come back.

**The catalog must not include a practice the caller cannot reach.** The service resolves its own catalog from `focusOrgId` through `VcpOrgRollupService.resolvePracticeOrgs(focusOrgId)` (active locations only) and, when `locationIds` is passed, rejects any id outside that rollup. The overlay therefore always passes `focusOrgId` = a practice org from the **dashboard's practice set for the effective org** (section 9; no separate reach loop) **and** an explicit `locationIds` list built from the caller’s in-scope locations. It never calls with `locationIds` omitted, which would load every active location under that focus org’s rollup. Location `0` is requested only for the scopes that include it, and the build step confirms that a focus org’s unattributed bucket belongs to that org’s own rollup, so a pooled group scope does not count the same unattributed bucket twice.

`location_id = 0` has live-queue values (the catalog adds an `unattributed` location when `0` is requested), so there is no null special case for the Unattributed scope.

**Tests:** (1) a caller whose practice set for a group excludes a practice (the sibling-region and shared-support-org fixture) gets MTD live-queue totals that exclude that practice entirely; (2) a unit-scoped caller’s live-queue totals include only granted locations; (3) a pooled group scope does not double-count an unattributed bucket; (4) the mapping above, using fixtures where `visitCount`, `invoicedCents`, and `invoiceCount` all differ so a wrong field fails; (5) the strict parser rejects an empty string, a non-numeric string, a decimal, and a value above `Number.MAX_SAFE_INTEGER`, and the overlay cell for such a value is `null` with `no_data`, never `0`.

The response carries `currentMonthComputedAt` (the last upsert time of the in-progress month), and the UI shows it as “as of” on the MTD column. The docs say that non-live MTD values are only as fresh as the last nightly recompute, and that the live-queue values are as of the request.

**(round 6, section 10 R10-3) Version bump recompute.** Whenever `DEFINITION_VERSION` or `MONTHLY_KPI_SNAPSHOT_COMPUTATION_VERSION` changes, every stored month for every organization is recomputed under the new version by the nightly job, not only the trailing window. The window helper (`resolveKpiHistoryWindow`) finds the oldest stale month for the org: the earliest `(year, month)` among that org's rows whose `definition_version` or `computation_version` differs from the current constants, across every location including deactivated ones and the `-1` and `0` rows. It widens `from` to that month, with no 84-month clamp (Mark's ruling, planning session 2026-11-01), because every stored row must end up current. The 84-month bound still limits how far new history is created. The writer's per-location start stays `max(from, that location's own target)`, so a widened `from` never creates a row before a location's first activity month, and a deactivated location is only refreshed where a row already exists. The versions come from server constants passed into the helper and the writer as a parameter that defaults to those constants (so a test can bump them), never from a request. Because the staleness test is the stored version, an interrupted run resumes the next night with no extra state, and a finished run leaves zero stale rows, so the next run does not widen. Nightly stays on the existing trailing window (precompute default 13) when no row is stale and no location needs backfill.

## Write path

Inside [apps/api/src/services/rpt/runGuardedCohortRecompute.ts](apps/api/src/services/rpt/runGuardedCohortRecompute.ts), after cohorts and beside `writeOrgPlannerMetricSnapshot` (today around the `snapshotRows` block). Same per-org lock, `assertCohortFence`, `throwIfStopped`, and `{ holder }`. Intent audit still fails closed before any write.

**(PR #70 r1, Bob F1) The seam is one call.** `runGuardedCohortRecompute` already runs about 145 lines against a 60-line function budget, so this change adds **one call** to a dedicated module (for example `apps/api/src/services/rpt/writeMonthlyKpiHistory.ts`) that takes `{ orgId, from, to, holder, throwIfStopped }` and does the gather-set, chunking, row upserts, `-1` recompute, and distinct count itself. The body of `runGuardedCohortRecompute` does not grow beyond that call and the fold of its row count into `snapshotRows`. Each helper stays at or under 60 lines and each file at or under 500 lines. The earliest-activity window helper (`resolveKpiHistoryWindow`) is a separate file for the same reason.

### Backfill rule (stated once)

A location **needs backfill** when either is true:

1. It has **zero** rows in `rpt_org_location_monthly_kpi_snapshot` (the card’s rule), or
2. Its earliest stored month is later than `target = GREATEST(earliestActivityMonth, earliestAllowedMonth)`. This repairs the front of the history after an interrupted run. It never reaches past the 84-month bound, and it never rewrites or deletes existing rows.

A location with **no activity at all** has no `earliestActivityMonth`. It gets no rows and no widening, and it does not count as needing backfill. A location whose earliest activity is newer than 84 months is never padded back to the floor.

The zero-row and front-gap checks apply to **active** locations and to location `0`. A deactivated location is never a backfill candidate: its history was written while it was active, and a gap in front of it must not re-fire the org-wide rebuild every night.

**Every month from `target` through `to` gets a row, even when all primitives are zero.** Otherwise the earliest stored month can stay later than `target` (for example when `target` is an hours-only or adjustment-only month that produces zero VCP primitives), the front-gap rule fires again every night, and each night triggers the org-wide cohort and hours rebuild. The earliest-activity SQL and the writer must agree on what counts as activity: `earliestActivityMonth` is the first month with any visit, invoice, delivery/return/exchange, payment, adjustment, or hours row, so by construction `target` is a month the writer will write. A test pins both sides to one shared list of activity sources so they cannot drift.

**Test:** run a backfill, then run again with no new data, and assert the second run’s front-gap check is quiet (no widening, no org-wide rebuild). Include a location whose earliest activity month is hours-only and one whose earliest month is adjustment-only.

This is an interpretation of AC2 for resumability. Flag it in the plan-only PR description for Bob.

### Writer gather set (deactivated locations and version bumps)

Deactivated locations keep their rows forever (BH111-4), so after a `DEFINITION_VERSION` or `MONTHLY_KPI_SNAPSHOT_COMPUTATION_VERSION` bump their stored rows would otherwise stay on the old version and block pooling. The writer’s location set for a run is therefore:

- every active location and location `0`, **plus**
- every location (including deactivated ones) that has a stored row inside the run’s `[from, to]` window.

**For a deactivated location the writer only refreshes months where a stored row already exists.** It rewrites those existing rows at the current versions (a month with no activity becomes a zero-primitive row, which is still the same month’s row). It **never creates a row for a deactivated location**: not for a month that has no stored row, and never after the location’s last stored month. Without that limit, a zero row written for the latest month would give the location a stored row in the next night’s trailing window, and the same rule would write a new zero row every month forever. Refreshing existing rows is all mixed-version pooling needs.

The writer does not rely on the T3/T12 planner gather set, which drops locations that leave it, and it never deletes any row. The mixed-version rule above then cannot wedge a nightly run on a deactivated location.

The “every month from `target` through `to` gets a row” rule above applies to **active** locations and location `0` only.

**Tests:**
- Seed a deactivated location with rows at the old version inside the window, bump the version, run the recompute, and assert that location’s rows are refreshed, `-1` for those months is recomputed from rows all at the new version, the run does not fail with `handler_failed`, and a practice-group total for those months is not `null`.
- Run the nightly recompute several times across month boundaries (advance `asOf` by a month between runs) and assert a deactivated location’s row count does **not** grow, and that its last stored month does not move.

**Accepted cost (R0).** The front-gap check runs one grouped earliest-activity query per org per night, for every location in the org, not only new ones. The query is a `MIN` per location across `cdr_invoice`, `cdr_payment`, `cdr_line_item`, `cdr_adjustment`, visits, and hours, in `services/metrics/`, and runs once per org, not once per location. **That it is cheap is not assumed.** A build step (before the writer is wired in) confirms on the base commit which indexes exist on the date and `org_id`/`location_id` columns it reads, adds a migration index only if a table is missing one, and records the measured cost (rows scanned and wall time) against a production-sized dataset in the architecture doc. If the measured cost is not acceptable, the one fallback is to run the check only on the first nightly run of each month (a new location then waits at most until the next month’s first run). The plan does **not** cache `earliestActivityMonth`: that would need a new column or table, which is not in the column list, the migration, or the sanitize map. Say which was used, and the measured numbers, in the architecture doc. It is not limited to “locations with no row at the floor month,” because that would still check every young location nightly and save almost nothing. The same grouped query pattern is used for the stale-version check (see Where the window is widened).

### Where the window is widened (audit-before-write)

`runGuardedCohortRecompute` writes the intent audit from `input.from` and `input.to` before any write. Widening inside the writer would leave the audit understating the range actually written, which breaks the audit-before-write guarantee. So:

- The window is widened **only where it is first resolved**, before the intent audit exists, through one helper (for example `resolveKpiHistoryWindow`, in `apps/api/src/services/rpt/`) that applies the backfill rule above and the R10-3 stale-version rule. Two places resolve a window:
  - [precomputeVcpPlanner.ts](apps/api/src/services/vcp/precomputeVcpPlanner.ts) `precomputeOrgCohorts`, which then calls `runGuardedCohortRecompute` with `writeIntent: true` (the nightly path).
  - `RptPatientCohortsService.resolveRecomputeMonths` in [rptPatientCohortsService.ts](apps/api/src/services/rpt/rptPatientCohortsService.ts), called from [startCohortRecompute.ts](apps/api/src/services/rpt/startCohortRecompute.ts) at **enqueue**, where the intent audit is written (the admin and queued path). The helper is applied inside `resolveRecomputeMonths` after the default range is resolved, and never to an explicit caller-supplied `from`.
- **The queued handler does not widen.** `runPatientCohortRecompute` in [scheduledWorkHandlers.ts](apps/api/src/services/workQueue/scheduledWorkHandlers.ts) calls `runGuardedCohortRecompute` with `writeIntent: false` and takes `from` and `to` from the queued payload, because the intent audit was written when the work was enqueued. It treats the payload as final. Widening there would make the audited range differ from the written range, so the helper is not called from it.
- `runGuardedCohortRecompute` treats `from` and `to` as final in every path. The KPI writer takes exactly the audited window and never changes it.
- The earliest-activity check runs **before** the per-org lock is taken. That is harmless: it is a read, and every write it leads to is an idempotent upsert, so a concurrent run that resolves a slightly different window cannot corrupt rows. At worst two runs write the same months, and the lock serializes them.
- The helper widens `from` only; it does not change `resolveOrgCohortRebuildRange` for orgs that already have history. An explicit admin `from` always wins and is never widened further.
- The stale-version query is one grouped query per organization per night (the earliest year and month among rows with a version other than the current ones). It is measured in the same build step as the front-gap query (rows scanned, wall time, and whether an index on the organization and the two version columns is needed; add a migration index only if the measurement shows it is). It counts toward the accepted R0 cost.
- Test (no loop): after a recompute finishes, a second run finds zero stale rows, does not widen, and does not trigger the org-wide rebuild. If a stale row cannot be refreshed, the run fails closed with the existing `handler_failed` outcome, which is loud, rather than silently leaving it stale.
- The earliest-activity SQL covers visits, invoices, deliveries/returns/exchanges, payments, adjustments, and hours, lives in `apps/api/src/services/metrics/` with `org_id` on every joined table (BH109-1 / F2; BH111-3 is the `PAIRED_KEYS` item below, not this one), and does not expand `metricsBoundary.test.ts` `ALLOW`.
- **Test:** the audited intent range equals the range the writer upserts, for a widened run and for a run with an explicit `from`.

### Cohort and hours rebuild stays org-wide (accepted cost)

`recomputeOrgMonths(orgId, from, to)` visits every month for the **whole org** (`materializeOrgMonth(orgId, year, month)`), and the hours fill is org-wide too (`materializeRollupLocationHoursForMonths([orgId], months)`). Neither takes a location. So a widened window rebuilds cohorts and hours for **every location in the org**, not only the new one.

- It fires only on a run where at least one location needs backfill, or where the window was widened for stale versions (round 6, R10-3). Steady-state nightly runs, with no backfill and no stale row, keep today’s trailing window.
- A backfill reaches back at most to the 84-month bound unless an admin passes `from`. A version-bump widen is not clamped at 84 months: it reaches the oldest stored stale row (Mark's ruling, planning session 2026-11-01). An established org whose cohorts already reach back further than the resolved window is not rebuilt further than that window.
- Record the cost in the architecture doc and as an R0 accepted tradeoff. No change to the cohort or hours services, and no location filter is added to them.
- The build step confirms on the base commit whether the hours fill runs under the per-org lock, and cites it.

### First backfill is bounded work

At launch every existing location has zero rows, so the first nightly run widens to as much as 84 months per location under one per-org lock.

- Cohort and hours materialization for the widened window runs first, as today, under the same fence. The lock’s running TTL and its heartbeat timer (`scheduleCohortRenew`) cover that unchunked phase before the KPI loop starts.
- The KPI month loop then runs in **12-month chunks, newest first**. Each chunk upserts under the fence, then calls `throwIfStopped` before the next chunk. `throwIfStopped` is the per-chunk guard; the heartbeat timer already keeps the lock renewed, so no extra renew call is added between chunks.
- Newest-first keeps the default 13-month view and the trailing window correct as soon as the first chunk lands.
- **(round 6)** A version bump uses this same path: chunked, newest first, `throwIfStopped` between chunks, one org-wide cohort and hours rebuild covering the widened window first. The cost of a bump per organization is therefore the same as a first backfill of that organization's stored history (about 1,700 queries for 84 months), once, and it is automatic. Record it in the architecture doc as an R0 accepted cost.
- The `-1` rows for every month a chunk touches are recomputed from stored location rows in that chunk, in the same fence (see Storage and read model).
- **Query volume is recorded, not hidden.** Each one-month `gatherPlannerPrimitives(orgIds, window)` call runs the cohort watermark check and 17 query helpers (`vcpPlannerPrimitives.ts`), each issuing one or more SQL statements, which is about 19 queries per call (the reviewer’s count; the build step measures the exact number). Most primitives are window scalars, so the plan gathers **one month at a time**, which means an 84-month first backfill is about **1,600 queries per org** under the lock, **plus one distinct-patient query per month for the `-1` row (84 more, so about 1,700)**. That is accepted: it runs once per org, newest-first and chunked, with `throwIfStopped` between chunks. Record the figure and the measured wall time in the architecture doc and as an R0 accepted cost. `byLocation` is built from the rows those queries return, so a location with no activity in a month does not appear in the gather; the writer’s gather-set rule (active locations and location `0` always get a row; a deactivated location is refreshed only where a stored row exists) is what supplies the zero rows.
- A test seeds an interrupted backfill (stop after one chunk) and asserts the next run completes it without touching existing rows, and that `-1` equals the sum of its location rows for every month after the second run.

**(review) Retention covers the prerequisite tables too (AC3).** Step 0 of the build audits every writer of `rpt_org_monthly_cohort_member`, `rpt_org_monthly_cohort_materialized`, and `rpt_location_monthly_hours` for delete-and-reinsert or age-based pruning of months older than the requested window, and fixes any it finds. The cohort rebuild already deletes and reinserts rows (its counts carry `rowsDeleted`), so the audit has a real target. **Deletes are allowed only inside the requested `[from, to]` window**, as part of a rebuild of those months; nothing deletes a month outside the window or by age. The AC3 test seeds rows at 96 months in **all three tables plus the KPI table**, runs `precomputeAllOrgs` and `runGuardedCohortRecompute`, and asserts the rows are unchanged.

If the new `services/metrics/` SQL imports a rule carrier (`countableInvoiceSql`, `activeLineSql`, and similar), add it to `dependents` in [packages/definitions/src/rulesCatalog.ts](packages/definitions/src/rulesCatalog.ts) and run `hashes:write` in the same change (F2). `catalog.test.ts` `RULE_CARRIERS` must stay green.

Fold the new row count into the existing `snapshotRows` completion field so `PAIRED_KEYS` in [apps/api/src/services/rpt/cohortRecomputeAudit.ts](apps/api/src/services/rpt/cohortRecomputeAudit.ts) stays unchanged.

VCP month values come from a **one-month** `gatherPlannerPrimitives` / assemble ([apps/api/src/services/vcp/vcpPlannerPrimitives.ts](apps/api/src/services/vcp/vcpPlannerPrimitives.ts)). Financial month cents come from existing `services/metrics` queries (`invoicedByLocationDay`, delivered, collected, adjustments). Do not append this writer to `vcpPlannerMetricSnapshot.ts` or `financialMonthToDateService.ts` (F1, R3.7).

Scalar rules (F3), implemented once in the assembler:

- `vcp.new-patient-channel-series` = `privateCount + tpaCount`. The UI tooltip points at the private and TPA KPI rows. No extra response keys.
- `vcp.existing-seen-rate` uses the Archimedes residual solve (`hydrateArchimedesFromPlannerActuals`) on the month's inputs, falling back to `existingPatientsSeen / activeDatabase`. The writer stores only the additive inputs. **The solve runs at read time, in the evaluator, on the pooled inputs at every scope** (see Read-time evaluator); it is a residual, so it can never be pooled as `sum / sum`.

`snapshotWriterCallSite.test.ts` gains a sibling assertion: the new writer symbol is referenced only from `runGuardedCohortRecompute.ts`.

## Read-time evaluator (PR #70 r1, B1-111p)

The writer stores primitives, never rates (AC5, §7). So one function must turn primitives into the 57 values, and it must be the **same function for every scope**, including a single location (a pool of one). Two pure modules under `apps/api/src/services/kpiHistory/`, neither importing Express or TypeORM:

- **`poolMonthlyKpiPrimitives.ts`**: a **field-wise sum** of `MonthlyKpiPrimitives` rows, in the same style as `mergePrimitives` in [vcpPlannerPrimitiveTypes.ts](apps/api/src/services/vcp/vcpPlannerPrimitiveTypes.ts). Counts, cents, numerators, and denominators add. It is the only place rows are pooled, for unit, `grantedLocations`, group, and organization scopes alike. `activeDatabasePracticeDistinct` sums only when **every** pooled row carries it (that is, when the rows are `-1` rows); otherwise it is absent from the pool and the evaluator falls back to the summed per-location `activeDatabase`.
- **`evaluateMonthlyKpis.ts`**: `evaluateMonthlyKpis(pooled, context) → Record<KpiId, { value } | { value: null, nullReason }>` for all 57 ids. The reader calls it for **every** scope and the writer never does. It has one per-KPI table whose `kind` (`sum | ratio | residual | liveQueue | practiceDistinct`) is the same `kind` that `poolingRule` carries in the shared groups module (see Shared catalog module). A test fails when the two disagree.

How the 46 VCP KPIs reuse the existing rules **without a second formula set**: the evaluator calls the same pure assemble and hydrate functions the planner uses ([vcpPlannerAssemble.ts](apps/api/src/services/vcp/vcpPlannerAssemble.ts), [hydrateFromPlannerActuals.ts](apps/api/src/services/archimedes/hydrateFromPlannerActuals.ts)), extracting pure per-KPI functions into shared files where they are inline today (extract, never copy). **The month divisor is the blocker.** On the base commit `VCP_ACTUALS_HORIZONS` is `['T3', 'T12']` ([packages/types/src/vcp/metrics.ts](packages/types/src/vcp/metrics.ts)) and `monthsForHorizon` in `hydrateFromPlannerActuals.ts` returns `3` for `T3` and `12` for everything else. The hydrator divides per-month levers (new-patient split, hours, used hours, repurchase rate, the existing-seen count rate) by that number, so a one-month window labeled `T3` or `T12` would come out 3 or 12 times too small. **This plan's choice: pass `months` explicitly** into `hydrateArchimedesFromPlannerActuals` and the assemble functions (an optional argument that defaults to today's `monthsForHorizon(horizon)`, so every existing caller is unchanged), and call them with `months = 1` for a one-month column. It does **not** add an `'M1'` value to `VCP_ACTUALS_HORIZONS`, because that type flows into the planner routes, the Archimedes hydration types, the API schemas, and the web client (about 17 files). The `months` argument is recorded as in scope. Test: the evaluator's one-month output for a fixture equals the one-month planner output for the same fixture, field by field.

**`vcp.existing-seen-rate` is re-solved on the pooled inputs** at every scope (location, unit, practice, group, organization). It is a residual solve of used hours against modelled new, repurchase, and existing load, not a ratio, so it cannot be pooled as `sum(num) / sum(den)` and is never averaged. Test: the group value equals the residual solved over the pooled inputs, and differs from the average of the practices' values for an unequal fixture.

**Cost.** One pool and one evaluate per month per scope per request: for the default 13 months and one scope that is 13 evaluations, and for `includeBreakdown` it is 13 per child scope, with no extra database reads beyond the stored rows. The reader bounds the number of breakdown children by the scope size, which the dashboard already bounds the same way.

## Scope service (PR #70 r1, BH111P-4, BH111P-5, section 9)

Scope, unit-scope, portfolio, and reach decisions live in one **framework-free service** (`apps/api/src/services/kpiHistory/kpiHistoryScopeService.ts`) with no Express types. It returns a typed result or a typed error (`not_found`, `bad_request`), and the controller only maps those to HTTP. QVR-115's MCP tools reuse it unchanged.

**The access path is the dashboard's, in this order (§9):**

1. `createOrgContextMiddleware` (`CrossOrgAccessResolver.resolveAccess`) decides which org the caller may act in and sets `effectiveOrgId`. Cross-org reach is decided here, once.
2. `requireAnyFeature(dataSource, DEFINITIONS_FEATURE_KEYS)` on the route.
3. `assertNonclinicalAccess` (`resolveNonclinicalScope.ts`).
4. The shared scope core. [financialDashboardScope.ts](apps/api/src/services/financial/financialDashboardScope.ts) `resolveFinancialDashboardScope` takes Express `req` and `res` and writes problem responses itself, so it cannot be called from a framework-free service. **Extract its core** into a framework-free function that returns a typed result (`{ ok, locationIds, focusOrgId } | { error }`), and make `resolveFinancialDashboardScope` a thin wrapper that maps the typed errors to the same problem responses as today. The dashboard's behavior and its existing tests do not change. The `practiceGroup` and `organization` kinds are added **in the shared core** (not beside it), so the dashboard can adopt them later with no second implementation.
5. The shared practice set: `resolvePracticeOrgs(effectiveOrgId)` (QVR-116) and the rollup tree for membership.

No second access, scope, or membership model, and no per-practice reach loop.

**Scope rules (BH111P-2).**

- `practice` is **exactly one practice org**. When the effective org is a practice, it needs no slug. When the effective org is not a practice (a network or group), `practice` needs a `scopeSlug` naming a practice in the shared practice set, as the dashboard's `practiceSlug` does.
- A multi-practice total is only ever a `practiceGroup` or `organization` scope, and it always requires `financial.dashboard.portfolio`. The default scope never silently adds up more than one practice org.
- Default scope (`scopeKind` omitted): unit-scoped callers get `grantedLocations`. Unrestricted callers in a practice context get `practice`. Unrestricted callers in a non-practice context get `organization` when they hold `financial.dashboard.portfolio`, and otherwise the not-found response. The UI then picks nothing: the scope-options read is empty for them.
- **(round 6, Mark's ruling, planning session 2026-11-01) Any scope chosen from a non-practice effective org requires `financial.dashboard.portfolio`, including a single `practice` chosen by slug.** QVR-116 confirmed that a network home is refused the practice dashboard feature, so the dashboard reaches one practice from a network only through the portfolio routes. KPI history is never wider than the dashboard. The check is a service check that runs before any slug lookup and uses the same single not-found body. In a practice context the gate stays `DEFINITIONS_FEATURE_KEYS`. Test: a caller in a network org who has `vcp.planner` but not the portfolio feature gets the not-found body for a `practice` slug, and the scope-options read returns an empty list.

**Denials (BH111P-3).** The 404 precedent is the out-of-rollup `practiceSlug` case in [financialDashboard.denial.test.ts](apps/api/src/__tests__/routes/financialDashboard.denial.test.ts) (lines 621–650), not the portfolio-feature case: that file returns `403` for a missing portfolio feature on the dashboard's route-level guard. KPI history differs on purpose, because AC-H3 requires `404` for a missing portfolio feature on a `practiceGroup` or `organization` scope, and the route's gate is `DEFINITIONS_FEATURE_KEYS`, not the portfolio key. So **the portfolio check is a service check, not a route guard**, and it runs **before any slug lookup**, so a caller without the feature cannot learn from a response (or a query) whether a slug exists. One identical not-found response (status `404`, `PROBLEM_TYPES.notFound`, one fixed detail string, sent through `sendOutOfUnitScopeNotFound`) covers: a nonexistent slug, a slug outside the effective org's tree, zero reach, a missing portfolio feature, and every unit-scope denial. Test: the five bodies are byte-identical, and with the feature missing the org and tree repositories are never queried.

**Scope options (BH111P-5, Bob F6).** The same service builds the scope options, so the UI never works out access itself: `GET /api/vcp/kpi-history/scopes`, same guards, one strict schema in `@quiver/types`, a **flat** list ordered Organization, Practice Group, Practice, Operating Unit, Location (§7.8), each entry `{ kind, slug, label, inactive }`, plus `defaultScope: { kind, slug } | null`. It lists reachable groups and the organization (only with the portfolio feature), practices in the shared set, **leaf operating units only when the practice has at least one active unit** (AC-H2), locations (deactivated ones with stored history, marked `inactive`), `unattributed` for unrestricted callers only, and for unit-scoped callers only “Your locations” (`grantedLocations`) plus granted units and locations. It also yields the member practices that `includeBreakdown` uses, so both reads share one membership computation. QVR-115's `list_kpi_scopes` wraps this read. The api-client gets `getKpiHistoryScopes`.

**(round 6) Empty practice set.** After QVR-116, a support-service or stakeholder effective org has an empty practice set, because those links no longer feed a financial rollup. For KPI history that is a normal path, not an error: the scope-options read returns an empty list and `defaultScope: null`; the history read returns the single not-found response; the UI shows the empty state, not the error state. A test runs as the support-service org from the QVR-116 test world and asserts all three. Denied scope requests stay unaudited here, the same as the dashboard and planner (follow-up QVR-148); this card adds no audit call for a `404`.

## Read API

`GET /api/vcp/kpi-history` on [apps/api/src/routes/vcp.ts](apps/api/src/routes/vcp.ts), and the scope-options read above on the same router.

Guards, in order: org context (existing middleware), `requireAnyFeature(dataSource, DEFINITIONS_FEATURE_KEYS)`, then `assertNonclinicalAccess`, then the scope service. No `requirePhiAccess`. `canAccessPhi === false` still returns 200. Controller parses with Zod and calls a service (R3.1, R3.2, R3.4). Org scope comes from `principal.effectiveOrgId` and the shared practice set, never from `X-Org-Context` in the controller.

Query (Zod in `@quiver/types`):

- `months`: default 13, integer 1..240. Anything else is `400` problem+json. **`months` counts completed months only.** The MTD column is never part of the count.
- `endMonth`: optional `YYYY-MM`. Default is the last completed Central month (`lastCompletedMonthEnd`, `America/Chicago`). **An `endMonth` after the last completed month (the current month or any future month) is `400`.** A malformed value is also `400`.
- `includeCurrentMonth`: default false. When true, one MTD column is appended after the last completed month, **only when `endMonth` is omitted (the default end)**. `includeCurrentMonth=true` together with an explicit `endMonth` is `400`, because the MTD column would no longer be adjacent to the window.
- `scopeKind`: `location | operatingUnit | practice | practiceGroup | organization | unattributed | grantedLocations`. Defaults: `practice` for unrestricted callers in a practice context, `grantedLocations` for unit-scoped callers (see Locked product rules and Scope service).
- `scopeSlug`: required for `location`, `operatingUnit`, `practiceGroup`, and `organization`, and for `practice` when the effective org is not a practice. Not accepted for `unattributed` and `grantedLocations`.
- `includeBreakdown`: default false. When true, the response adds a **flat list of child scopes**, matching the card’s By KPI view, with no nesting and no parent pointers. Each entry carries its own scope kind, slug, label, and values. Locations are listed beside units, not nested under them, and a location that belongs to a unit appears once, in the locations list. The list is, for a practice: each operating unit (only when the practice has units), each location, and for unrestricted callers the Unattributed row. For a practice group or organization: each member practice in the shared practice set, once per org id. For `grantedLocations`: each granted location. The pooled scope itself is **not** in that list. It is a separate top-level `scope` object (kind, slug, label, `includedPracticeCount` for group and organization scopes, `earliestMonth`, and its values), and `breakdown` holds only the children. The “first row” the UI shows is built from `scope`.
- `kpiId`: optional. Limits the payload to one definition id. Unknown id is `400`.

`practiceGroup` and `organization` also require `financial.dashboard.portfolio` and a slug that is a node of the effective org's tree (Ruling A, §9). A non-practice effective org also requires it for `practice`, `location`, `operatingUnit`, `unattributed` and `grantedLocations` scopes. Unit-scoped callers still get their own handles by the existing rules in a practice context. The decisions, the single not-found body, and the unit-scope denials are specified under **Scope service**. Practices outside the dashboard's practice set are excluded completely. Unit-scoped callers get `404` for `practice` and above, for `unattributed`, and for any ungranted location or unit, all through `sendOutOfUnitScopeNotFound` in [resolveNonclinicalScope.ts](apps/api/src/services/authz/resolveNonclinicalScope.ts), so the status and body match the planner actuals route and do not reveal whether the slug exists. The route tests assert that exact response, not just the status.

**(review round 2, amended by §9) Group totals differ between callers, so say how many practices are in them.** Two callers in different org contexts can see different totals for the same practice group, because the shared practice set differs and practices outside it are left out completely. For `practiceGroup` and `organization` scopes the response carries `includedPracticeCount`: the number of practices **included in the total for this caller**, after deduplication by org id. It carries no count, name, or hint of practices that were excluded. The UI shows it next to the scope label (“Total of 7 practices you can access”). The allowed-key assertion (AC8) lists it.

Response is aggregate only. **The response schema is defined once, here, as a strict Zod schema in `@quiver/types`** (`z.strictObject`, so any extra key at any depth fails parsing). The `@quiver/types` task, the controller’s output check, the api-client type, and the AC8 allowed-key test all use this one schema:

```ts
const kpiHistoryScopeKind = z.enum([
  'location', 'operatingUnit', 'practice', 'practiceGroup',
  'organization', 'unattributed', 'grantedLocations',
])

// Every blank value says why. A null with no nullReason does not parse.
const kpiNullReason = z.enum([
  'mixed_versions_pending_recompute', // pooled rows on different calculation versions
  'live_queue_closed_month',          // point-in-time KPI on a completed month
  'no_data',                          // no activity, zero denominator, month before earliestMonth, or a failed overlay value
])

const kpiCell = z.union([
  z.strictObject({ value: z.number() }),
  z.strictObject({ value: z.null(), nullReason: kpiNullReason }),
])

// Year over year, computed by the service from the evaluator's values (one place, for the UI and for QVR-115).
// percent KPIs: percentagePoints = latest - prior. Every other unit: relativeChange = (latest - prior) / |prior|,
// as a fraction (0.12 = +12%). Null when either month is null or prior is 0, with the reason of the null that caused it.
const kpiYoy = z.union([
  z.strictObject({ kind: z.enum(['percentagePoints', 'relativeChange']), value: z.number() }),
  z.strictObject({ kind: z.enum(['percentagePoints', 'relativeChange']), value: z.null(), nullReason: kpiNullReason }),
])

// Present only where a KPI is pooled by a rule the reader should be told about.
const kpiNote = z.enum(['sum_of_locations', 'sum_of_practices'])

const kpiHistoryScope = z.strictObject({
  kind: kpiHistoryScopeKind,
  slug: z.string().nullable(),            // null for unattributed and grantedLocations
  label: z.string(),
  earliestMonth: z.string().nullable(),   // 'YYYY-MM', first month with stored data in this scope
  values: z.record(z.string() /* KPI definition id */, z.array(kpiCell)), // with kpiId set, exactly one key
  yoy: z.record(z.string(), kpiYoy),      // same keys as values
  notes: z.record(z.string(), kpiNote).optional(), // only vcp.active-database today
})

export const kpiHistoryResponse = z.strictObject({
  months: z.array(z.string()),            // 'YYYY-MM', oldest first
  scope: kpiHistoryScope.extend({
    includedPracticeCount: z.number().int().optional(), // practiceGroup and organization only
  }),
  breakdown: z.array(kpiHistoryScope).optional(),       // only when includeBreakdown; flat, no nesting
  currentMonthComputedAt: z.string().nullable().optional(), // only when includeCurrentMonth
})
```

How the pieces nest:

- `months` lists the requested completed months, oldest first. When `includeCurrentMonth` is true (only with the default end), the in-progress month is appended as the **last entry**, and `currentMonthComputedAt` is the last upsert time for that last column. `months.length` is the requested `months` count, plus one only when MTD is included.
- `scope.values[kpiId][i]` is the cell for `months[i]`. Every `values` array has the same length as `months`. The UI looks up a KPI’s label, unit, group, and direction from the definitions packages by id; none of that is in the response.
- **(PR #70 r1, Bob F2) `yoy`** compares the **latest completed month** in `months` with the same month 12 months earlier, even when the MTD column is present. The reader loads that earlier month's stored rows even when it is outside the requested window, so `yoy` is the same whether `months` is 6 or 84. The UI shows the YoY column only when `months >= 13` (locked UI rule) and applies the good/bad colour from the definitions direction; it never computes the change itself. The percentage-points versus relative-change choice is an **agent default, Mark to confirm** (Bob offered it as “or whatever Mark picks”).
- **`nullReason`.** `mixed_versions_pending_recompute`: the pooled rows are on different `computation_version` or `definition_version` (never a mixed sum). `live_queue_closed_month`: the three live-queue KPIs on a completed month. `no_data`: everything else that is blank. The enum can grow only with a doc and UI copy change in the same pull request. The UI renders the em dash plus a plain-language note per reason (see UI).
- **`notes`** (Ruling B). `vcp.active-database` carries `sum_of_locations` on `operatingUnit` and `grantedLocations` scopes, and `sum_of_practices` on `practiceGroup` and `organization` scopes. It carries no note on `location`, `practice`, or `unattributed`. The UI turns the code into the tooltip sentence; the response carries codes only, never prose.
- `currentMonthComputedAt` exists **only at the top level**. It is not repeated inside `scope` or `breakdown`.
- `earliestMonth` is per scope (the first month with stored data in it), so “All available” and the 84-month preset can trim empty leading columns.
- `includedPracticeCount` exists only on `scope`, only for group and organization scopes, and never carries a count or name of excluded practices.

No patient, visit, or invoice ids (AC8). This read is not a PHI audit event; planner actuals is the same. Denial audit stays inside `assertNonclinicalAccess`.

Public handles are slugs. Numeric ids stay server-side.

## Shared catalog module (QVR-115 R3)

New [packages/definitions/src/kpiHistoryGroups.ts](packages/definitions/src/kpiHistoryGroups.ts), re-exported from the package index. Do not grow [packages/definitions/src/kpisCatalog.ts](packages/definitions/src/kpisCatalog.ts).

One record per `kind === 'kpi'` id: domain group, leading/lagging class, and YoY direction. Lower-is-better: `vcp.decline-rate`, `vcp.tested-not-sold-count`, `vcp.test-appt-no-show`, `vcp.test-appt-canceled`, and the `vcp.minutes-*` levers. **(review)** Each record also carries a short plain-language `poolingRule` (for example, “Pooled ratio: sum(keptOpps) / sum(scheduledOpps)”) taken from the card’s 57-row table, so the “grouping reference” view needs no second list. This is an extra field beyond the three QVR-115 R3 asks for. It is additive and the agent tools may ignore it. **(PR #70 r1, Bob F3)** Prose alone can drift from the code that pools, so each `poolingRule` also carries a machine `kind`: `sum | ratio | residual | liveQueue | practiceDistinct` (the last is `vcp.active-database`, and the prose states the four level rules from Ruling B). A test in `apps/api` imports both this module and the evaluator's per-KPI table and fails when any KPI's `kind` differs between them, so the reference view and the agents cannot describe math the code does not run. A test fails if a KPI id is missing or mapped twice. UI and the later agent tools both import this module. Labels, units, plain language, and provisional badges still come from the existing definition entry via `useDefinitions()`.

## Alignment notice (section 10, R10-2; round 6)

Ten definitions carry the sentence `NOT_YET_REFLECTED` ("Not yet reflected in reported numbers.", `packages/definitions/src/clocks.ts`) because the price-concession adjustment type list is empty, so planner revenue, ATP, and fee KPIs report gross. QVR-117 (per-org adjustment-type mapping) is the preferred fix and is related, not a blocker. This card ships on R10-2: show the mismatch openly.

- **Runtime helper.** `NOT_YET_REFLECTED` is not exported from `@quiver/definitions` today, and `reaches()` exists only inside `packages/definitions/src/__tests__/catalog.test.ts`. Add one small file in `packages/definitions/src/` that exports `kpiAlignmentNotice(kpiId): string | null`. It returns the exact `NOT_YET_REFLECTED` sentence when the KPI's own definition or any transitive input carries it, and `null` otherwise. Move the dependency walk out of the test into that file (extract, never copy) and make `catalog.test.ts` import it. Export the function and the sentence constant from the package index. Never hard-code the list of affected KPIs: the helper derives it from the definitions, so it turns off by itself when a definition stops carrying the sentence.
- **UI.** Every KPI whose `kpiAlignmentNotice` is not `null` shows a marker styled like the Provisional badge, with the full sentence as visible or screen-reader text (not a tooltip only), beside the KPI label in the table row, the By KPI view, the grouping reference view, and the legend and help. The UI reads it through one function (for example `useKpiAlignmentNotice(kpiId)`) so QVR-117 can later change the source to a per-org server value in one place.
- **No response change.** The notice is static and comes from the definitions, so `kpiHistoryResponse` does not change and the AC8 allowed-key test is unaffected. Do not add a key for it.
- **QVR-115.** The agent payloads reuse the same helper and show the full sentence, not a trimmed one. That half of AC-D1 is tested in QVR-115. Say so under Out of scope.
- **When QVR-117 lands,** the flag becomes per organization and every mapping change triggers a full-history recompute for that org through the guarded writer (an explicit `from`, allowed to refresh existing rows older than 84 months). This card does nothing for it beyond the single UI seam and a one-line note in the operations doc.
- **Tests (AC-D1).** In the definitions package: every KPI in `kpiHistoryGroups` that reaches a definition whose `plainLanguage` contains `NOT_YET_REFLECTED` has a non-null `kpiAlignmentNotice`, and a KPI that does not reach one has `null`. In the web package (Testing Library): each KPI with a notice renders the exact sentence in the table, the By KPI view, and the grouping reference, and the test fails if the marker is removed. Keep the existing ten-definition pin in `catalog.test.ts` as it is.

## UI

`packages/api-client` methods `getKpiHistory` and `getKpiHistoryScopes`, both imported by the page. No direct `fetch`.

Split under `apps/web/src/routes/kpi-history/` so each component stays at or under 300 lines (F1):

- Toolbar: pivot (By Location default, By KPI, grouping reference), indicator class, domain group, scope, horizon presets (6, 13, 24, 36, 84, all available) plus custom X, MTD toggle, KPI search.
- Table: sticky first column, horizontal month columns, trailing YoY when `months >= 13` (green from the definitions direction). **(PR #70 r1, F2)** The YoY value comes from the response `yoy`; the UI formats it (points for `percentagePoints`, a percent for `relativeChange`) and colours it from the definitions direction, and never computes the change. It compares the latest **completed** month with the same month 12 months earlier, even when the MTD column is shown. Formats cover every catalog unit: `cents` and `dollars` as currency, `percent`, `hours`, `minutes`, `days`, `ratio` (`X.XXx`), `count`, and `none` (plain number, for example `vcp.existing-seen-rate`). Provisional badge and definition tooltip from the catalog. The MTD column header shows “as of” from `currentMonthComputedAt`.
- **(PR #70 r1, Ruling B and §8) Blank cells explain themselves.** A cell whose `value` is `null` renders an em dash with an accessible plain-language note chosen by `nullReason`, in the same lookup for the table, the breakdown, and `yoy`:
  - `mixed_versions_pending_recompute`: “Blank: practices in this total are on different calculation versions. It fills in after the next nightly update.” One message for every month. (Round 6: the two-variant note and the shared window-length constant are removed, because every month now converges in one run.)
  - `live_queue_closed_month`: “Blank: this number is a live queue and is only shown for the current month.”
  - `no_data`: “Blank: there is no activity to report for this month.”
  The reason is never inferred in the UI from other fields. A `null` with no `nullReason` cannot arrive, because the strict schema rejects it.
- The `vcp.active-database` tooltip states the level rule from the response `notes`: `sum_of_locations` shows “Sum of locations; a patient seen at two locations counts at each,” and `sum_of_practices` shows “Sum of each practice's count; patient identity is not linked across practices.” With no note (a location, a practice, or Unattributed), it shows the catalog's plain-language text.
- Grouping reference view: reads domain, class, YoY direction, and `poolingRule` from `kpiHistoryGroups`, and label, unit, and id from `useDefinitions()`.
- Group and organization scopes show `includedPracticeCount` beside the scope label (“Total of N practices you can access”), and never name or count excluded practices.
- **(PR #70 r1, BH111P-5 and F4) Scope selector is fed by the server.** The page calls `getKpiHistoryScopes` and renders its flat list as the selector, so the UI does no access, membership, or unit reasoning itself. The list carries Unattributed (unrestricted callers), deactivated locations that have history (marked inactive), the operating-unit entries only for a practice that has active units, and for unit-scoped callers only “Your locations” plus granted units and locations. The initial scope is the response's `defaultScope`. **AC-H2 component test:** a practice with no active operating units renders no operating-unit option in the Scope selector and no operating-unit row in the By KPI view; a practice with units renders them, and a location without a unit appears once, under the practice.
- Hook: `useKpiHistory` on the shared QueryClient so the existing org-switch / logout `resetAllQueries` drops it.

By Location asks for one scope and all KPIs. By KPI asks for `includeBreakdown` and one `kpiId`. Scope options are the levels that exist and that this caller can access (from the server read); the default is the response's `defaultScope`, which is the current practice total for an unrestricted caller in a practice context.

Loading skeleton, `QueryError` with retry, and an empty state. Update [apps/web/src/shells/buildFeatureNavGroups.test.ts](apps/web/src/shells/buildFeatureNavGroups.test.ts) and [apps/web/src/shells/buildShellNav.test.ts](apps/web/src/shells/buildShellNav.test.ts) in the same change (F4), plus `featureRouteGuards.test.ts`.

## Sanitize and migration

Register every column and every `primitives.*` path in [infra/ops/sanitize/classification-map.yaml](infra/ops/sanitize/classification-map.yaml). `location_id` matches the planner snapshot entry (`structural_remap`, `quiver_surrogate`, `identifies: location`). The map has no `remap_format` today; do not invent `sentinel_location` until that key exists. **(review)** Until it does, a sanitized copy may remap the `-1` and `0` sentinels. This is a checkbox item in the plan-only PR description, not a Linear post: `- [ ] QVR-19 / QVR-20: make location_id -1 and 0 fixed points (sentinel remap) when map_version 5 lands; QVR-111 registers location_id as structural_remap until then.` Nothing is posted to Linear from this plan. `org_id` is a real FK, classified like the planner snapshot’s `org_id`. Primitive paths are `keep` / `operational_metadata` / `identifies: none`, including `activeDatabasePracticeDistinct` (an aggregate count, never patient ids).

Migration must `up` → `down` → `up` on CI MySQL 8.4 (AC9).

## Docs

Add [docs/kpi-history-architecture.md](docs/kpi-history-architecture.md) and [docs/kpi-history-operations.md](docs/kpi-history-operations.md): grain, 84-month cap vs permanent retention, first-backfill behavior, guards, scope handles (including Unattributed and “Your locations”), hierarchy, how a practice group or organization total treats practices outside the reader's practice set, which is the same set the financial portfolio dashboard shows (they are left out completely, and the page shows how many practices are included; a practice with no active location is left out, as on the dashboard), that an organization total is the effective org's own downward set so a region caller's total no longer includes sibling regions, that a support-service or stakeholder org sees an empty page, that operating units owned by a practice group are not offered as a scope, that a unit total includes deactivated locations that have history, **how the active database number is counted at each level (distinct patients at a practice total, a sum of locations at an operating unit and at a unit-scoped caller's “Your locations,” and a sum of each practice's count at a practice group or organization, so a patient seen at two practices counts at each)**, that `vcp.calculator` is part of the access gate so providers and PCCs can see historical revenue, **the three reasons a cell can be blank and what each means in plain words**, the org-wide cohort and hours rebuild that a backfill can trigger and when it fires, that after a definition or computation version change a practice group or organization month can briefly show an em dash while its rows are on mixed versions, and that every stored month for every organization is recomputed by the next nightly run, so the em dash clears without any operator step; the cost of that recompute (an org-wide cohort and hours rebuild across the organization's stored history, and about 1,700 queries per organization for 84 months, recorded as measured), and that a KPI-only recompute is a follow-up. The operations doc also carries the release-readiness check from section 10 (AC-D3): after deploy and the first nightly run, a count of stored rows whose `definition_version` or `computation_version` differs from the current constants must be zero, per organization, returning counts only, and that every month from a location’s first activity month forward has a row even when it is all zeros, the nightly earliest-activity check, what the em dash means, MTD freshness, that group and organization totals are pooled from each included practice's stored practice-total row (which is itself the sum of that practice's location rows), the year-over-year definition (percentage points for percent KPIs, relative change for the rest), the front-gap and distinct-count query costs, and the measured numbers. The docs describe behavior only; they never use the plan’s “Ruling” labels, which operators cannot see. Register both in [apps/api/src/operatorDocs/manifest.ts](apps/api/src/operatorDocs/manifest.ts). Add a short pointer from [docs/financial-month-to-date-architecture.md](docs/financial-month-to-date-architecture.md) and [docs/vcp-planner-data-and-attribution.md](docs/vcp-planner-data-and-attribution.md). No links to `AGENTS.md`, `planning/`, or `.cursor/`. Run `pnpm updocs`. When adding the pointers to docs/financial-month-to-date-architecture.md and docs/vcp-planner-data-and-attribution.md, edit only the pointer line; QVR-116 already changed other lines in those two files and they must stay.

## Tests (the requirement, not the helper)

- AC1: assembler and UI mapping cover every `DEFINITIONS` entry with `kind === 'kpi'`. A new catalog KPI fails until it is mapped.
- AC2 / AC3: MySQL tests in `tests/integration/rpt/` for the 100-month vs 36-month backfill, an interrupted newest-first backfill that the next run completes without touching existing rows, and a 96-month row in the KPI table **and** `rpt_org_monthly_cohort_member`, `rpt_org_monthly_cohort_materialized`, and `rpt_location_monthly_hours` that survives `precomputeAllOrgs` and `runGuardedCohortRecompute`.
- AC4: call-site test, fail-closed intent audit, per-org lock contention, version stamps from constants, `GET` writes zero rows.
- **AC5 / AC-H1 (PR #70 r1, Bob F5, pinned so an average-of-rates implementation fails).** One MySQL reconciliation fixture, plus unit tests of the pool and evaluator modules, with all of:
  - at least one ratio KPI where the locations have unequal denominators (for example 1/2 and 30/100: pooled 31/102, which is not the average 40%);
  - two practice groups under one organization (the card's AC-H1 fixture), one practice with operating units and one without, and in the unit practice a location with no unit;
  - Unattributed present in a multi-practice group;
  - a deactivated location with history;
  - **a sibling holding region and a practice from another network that shares a support org (Mark's AC-H1 addition, §9), asserted excluded from every total and from the scope options** (this also requires QVR-116 to be merged; the test fails on the base commit without it, which is the point);
  - the same practice reachable on two paths, counted once.
  **(round 6) Reuse the QVR-116 test world.** `tests/integration/financial/practiceRollupScope.test.ts` already seeds a holding H over regions R1 and R2, a network N over practice P, a support org S serving P and Q, a network M over Q, and a stakeholder practice Y. Move that file's org-graph seeding, caller creation, grants, and login helper into one shared helper under `tests/integration/helpers/` (for example `rollupWorld.ts`) and make the QVR-116 file import it with no change in what it asserts. The AC-H1 fixture then extends the shared world with: two practice-group networks (marked as practice groups) under one organization, one practice with operating units and one without, a location with no unit, a deactivated location, Unattributed, and stored KPI rows. R1 and R2 in the QVR-116 world are plain networks, so the practice-group nodes are new. The QVR-116 cleanup does not remove `rpt_*` rows, so the KPI test's cleanup deletes `rpt_org_location_monthly_kpi_snapshot` rows before it deletes orgs (`org_id` is a RESTRICT foreign key).
  Assertions: unit total, practice total, group total, and organization total each equal `sum(num)/sum(den)` over the same stored rows (counts and dollars add); a practice's row inside a group view equals its own Practice scope; a unit total equals the sum of its location rows including the deactivated one; `vcp.existing-seen-rate` at every pooled scope equals the residual solve over the pooled inputs and differs from the average of its parts; live-queue KPIs are `null` on closed months.
- **Evaluator (B1):** the evaluator's one-month output equals the planner's one-month output for the same fixture, field by field (this fails if the month divisor is wrong by 3 or 12); one function serves a single location and a pool of many; each KPI's `kind` equals the `poolingRule.kind` in the shared groups module (F3).
- **Ruling B:** one patient seen at two locations of one practice gives location rows of 1 and 1 and a practice total of 1; two practices in a group each with a distinct count of 1 give a group total of 2; an operating unit and the `grantedLocations` subtotal over those two locations give 2 and the response `notes` carries `sum_of_locations`; a group or organization carries `sum_of_practices`; a location, a practice, and Unattributed carry no note. After a late-added location is backfilled, the old months' distinct counts are recomputed in the same run. The stored row holds only a count (the AC8 walk finds no patient-level key).
- **`nullReason`:** each reason appears for its case (a mixed-version group month, a live-queue KPI on a closed month, a no-activity month and a zero denominator and a failed overlay value), and **no `null` anywhere in a response, at any depth, including `yoy` and `breakdown`, lacks a reason** (a fixture with a bare `null` must fail the strict schema).
- **YoY (F2):** `percentagePoints` for a `percent` KPI and `relativeChange` for another; the same value for `months` of 6 and 84; null with the right reason when prior is 0 or either month is blank; computed from the latest completed month when MTD is shown.
- AC6: default 13, custom X, MTD, `400` on bad `months`, malformed `endMonth`, `endMonth` in the current or a future month, and `includeCurrentMonth=true` with an explicit `endMonth`; `months` counts completed months only (MTD is an extra column).
- Backfill rule: a location with zero rows and a location with a front gap are both backfilled; a location with no activity gets no rows and no widening; a location younger than 84 months is not padded; the audited intent range equals the written range for a widened run and for an explicit-`from` run; the org-wide cohort/hours widen fires when a location needs backfill or when a version bump widens the window, and on no other nightly run.
- `-1` consistency: after a late-added location is backfilled, `-1` equals the sum of its location rows for every touched month (AC5); a month with mixed `computation_version` or `definition_version` is never pooled into one `-1` row, on write or on read.
- AC7 / AC-H2 / AC-H3: missing feature `403`; `nonclinicalScope.kind === 'none'` `403` with `AUTHZ_FORBIDDEN`; unit-scoped default (no `scopeKind`) returns the `grantedLocations` subtotal, never `-1` or `0`, and explicit `practice`, `unattributed`, or an ungranted location or unit is `404` with the exact `sendOutOfUnitScopeNotFound` response; unrestricted callers can request `unattributed` and `404` on `grantedLocations`; deactivated locations with history stay queryable; cross-org `404`; `canAccessPhi === false` is `200`; no operating-unit level when the practice has none; portfolio scope `404` without `financial.dashboard.portfolio` or with no reach, and practices outside the dashboard's practice set are excluded from rows and totals (Ruling A, §9). **(PR #70 r1)** Also: (BH111P-2) a `practice` scope never adds up more than one practice org, a multi-practice total without `financial.dashboard.portfolio` is `404`, and the default scope in a non-practice context behaves as the Scope service section says; (BH111P-3) the not-found bodies for a nonexistent slug, a slug outside the tree, zero reach, a missing portfolio feature, and a unit-scope denial are byte-identical, and with the feature missing no org or tree lookup happens; (BH111P-5) the scope-options read returns the same set the history read accepts, lists operating units only for a practice with active units, and for a unit-scoped caller returns only “Your locations” plus granted units and locations; (BH111P-8) a practice-group-owned unit slug is `404`; a unit-scoped caller whose grant is a group unit still gets its member locations in the `grantedLocations` subtotal; the dashboard's own scope behavior and tests are unchanged after the core extraction; the scope service has no Express import (a lint or import test pins it).
- Live-queue overlay: three KPIs are `null` on closed months, live in the MTD column, and respect the scope’s location set for unit-scoped callers.
- AC8: parse every route response with the strict `kpiHistoryResponse` schema from `@quiver/types` (the same schema the controller and api-client use) and also walk the **whole response at every depth**, failing on any key the schema does not define. Assert every `values` array is the same length as `months`. A fixture that adds a stray key (for example `patientId`, a `currentMonthComputedAt` inside `scope`, or a `breakdown` entry with a nested child list) must fail, and `includedPracticeCount` must be absent for non-group scopes and must carry no count or name of excluded practices. Two callers in different org contexts with different practice sets for the same group get different totals and different `includedPracticeCount`.
- Overlay bound: a group scope with several practice orgs makes one `getForecast` call per practice org in the shared set, not one per location, and only when `includeCurrentMonth` is true. Reach, unit-scope, double-count, and field-mapping tests are listed under Storage and read model.
- **AC-D2 (version-bump recompute, section 10).** One MySQL test. Seed rows at version N for months older than the trailing window, including a deactivated location's rows and the `-1` and `0` rows, plus a practice onboarded after the bump (backfilled at N+1) in the same group. Bump the versions through the parameter (not by editing the constants). Run `precomputeAllOrgs` once. Assert: every row carries N+1; no month in the group total is `null` for mixed versions; the audited intent range equals the written range; the org-wide cohort and hours rebuild ran once. A second case stops the run after one chunk and asserts the next run finishes with every row at N+1. A third case runs a second nightly run after a finished bump and asserts it widens nothing and rebuilds nothing (no loop). A mixed month during the run (before the last organization finishes) reads `null` with `mixed_versions_pending_recompute`, never a mixed sum.
- **AC-D1 (alignment gate).** See the Alignment notice section.
- **AC-D3 (release check).** Not an automated build test. The operations doc carries the count query (rows whose `definition_version` or `computation_version` differs from the current constants, grouped by organization, counts only), and the PR checklist carries "run it after the first nightly run; it must return zero".
- Handler: a queued recompute whose payload `from`/`to` differ from what the widening helper would produce is written exactly as queued (the handler never widens).
- AC9: migration round-trip and sanitize map completeness.
- AC10 and AC-H2 (component): Testing Library coverage of default horizon, pivot, formatting for every catalog unit, provisional badge, loading / error / empty, the plain-language note on a blank cell for each `nullReason`, the `active-database` tooltip for each note code, the server-fed scope selector, a practice with no active units showing no operating-unit option or row (Bob F4), and a query-cache reset on org switch and logout.
- **Seams (Bob F1):** the call-site test asserts the `runGuardedCohortRecompute` body adds one call and no more; the writer module's functions stay at or under 60 lines (the existing size test or a new one).
- AC11: new and modified runtime files at or above 90% line and branch on the combined unit and MySQL runs (R10.1, R10.5).

## Out of scope

- QVR-115 MCP tools (`get_kpi_history`, `list_kpi_scopes`), KPI filters and pagination on the history read, and definition-endpoint metadata. This card only lands what those tools will reuse: the shared group module, the framework-free scope service and the scope-options read it backs, and service-computed YoY.
- QVR-115's agent payload for the alignment notice (this card ships the helper and the UI), and QVR-117's per-org mapping.
- Reimplementing the practice-rollup walk inside KPI history. That fix is [QVR-116](https://linear.app/arrow-audiology/issue/QVR-116). QVR-116 is committed on this branch and merges with this card. Step 0 runs its tests; KPI history never carries its own walker.
- A cross-practice distinct patient count (patient identity is not linked across practices) and a distinct count at operating-unit level.
- Changing `vcp.existing-patients-seen` pooling (see the plan PR checklist).
- Adopting `practiceGroup` and `organization` on the financial dashboard routes. The shared scope core gains the capability here; the dashboard's routes and behavior are unchanged.
- Rewriting T3/T12 planner snapshots or changing financial dashboard dollar tie-out.
- A live recompute of all 57 KPIs on `GET`.
- Deleting or aging off history.
- A KPI-only recompute that skips the org-wide cohort and hours rebuild. A version bump pays that cost automatically in this card (Mark's ruling, planning session 2026-11-01). This is a follow-up card.
- Caching `earliestActivityMonth` in a new column or table.

## Plan-only pull request description checklist

PR #70 round 1 was `Send back` from both reviewers; this revision answers it. Round 2 checks the three blockers only (B1-111p, B2-111p, BH111P-1). A review that goes past two rounds is a risk for Mark. The `(plan only)` pull request description carries:

- [x] Rulings settled by Mark in the card's §8 and §9 (nothing left to confirm): Ruling A confirmed, Ruling B overridden (distinct at the practice total), mixed-version months read `null` plus a `nullReason` on every blank, KPI history reuses the dashboard's access path, `vcp.calculator` stays in the gate, QVR-116 lands first.
- [x] Rulings from Mark's planning session (answers in that chat, not on the card): any scope from a non-practice org requires the portfolio feature; the version-bump recompute reaches the oldest stored stale row; the org-wide rebuild on every bump is accepted and a KPI-only recompute is a follow-up.
- [ ] Prerequisite: QVR-116 is committed on this branch and merges with this card (Mark, 2026-11-01). Step 0 runs its unit and MySQL tests first.
- [ ] Agent defaults for Mark to confirm or override: (1) YoY is **percentage points** for percent KPIs and **relative change** for the rest; (2) `operatingUnit` and `grantedLocations` totals for `vcp.active-database` are the **sum of locations**, with the tooltip and per-KPI note saying so (a distinct count there would need a patient-level read query); (3) the month-divisor fix is a `months` argument to the hydrator and assemble functions, not a new `'M1'` horizon; (4) practice-group-owned operating units are not a scope (the tree leaves them out).
- [ ] Question for Mark: `vcp.existing-patients-seen` is also “distinct patients” and has the same two-locations shape as the active database. Ruling B names only the active database, so it stays a sum of locations here. Say if it should follow the same rule.
- [ ] Bob: the front-gap interpretation of AC2 (zero rows **or** a front gap, active locations only) is an interpretation for resumability, not the card’s literal wording.
- [ ] QVR-19 / QVR-20: make `location_id` `-1` and `0` fixed points (sentinel remap) when `map_version: 5` lands; QVR-111 registers `location_id` as `structural_remap` until then.
- [ ] Section 10: ship on R10-2 (the sentence is shown). QVR-117 is related, not a blocker. AC-D3 release query runs after the first nightly run and returns zero.
- [ ] Build-step measurements to record in the architecture doc: front-gap query cost, first-backfill query volume (including the monthly distinct-patient query), the org-wide cohort and hours rebuild cost, and the cost of loading the rollup tree with an empty money map, the stale-version query cost, and the per-organization cost of a full-history version-bump recompute.

Nothing is posted to Linear until Mark OKs a session-end draft.

Attended session: the diff stays in the working tree until Mark asks for a branch or a `(plan only)` pull request. Do not move the Linear status.
