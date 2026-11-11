---
name: QVR-160 metric collapse
overview: Fix the five wrong definitions (F1–F5), collapse the duplicate catalog entries (D1–D7), and land the distinction changes (A1–A6) on PR 70 ahead of QVR-117's code, sharing 117's single version bumps. It also adds three new rates and performs a one-time re-hydration of every planner plan under an ADR-0012 amendment.
todos:
  - id: catalog
    content: "Catalog: remove 4 ids (D1, D2, D5, D6) with REMOVED_DEFINITION_IDS + docsText render; re-own fields; F1/F2/F3/D3/A1/A2/A3/A6 text and inputs; 3 new rate KPIs; D7 shared sentences; versions to 117 targets; pins and baseline"
    status: completed
  - id: hydration
    content: "Hydration: adjusted repurchasedCountActual + repurchaseRateMonthlyPercent (F1), pooled decline + annualize (F2), residualRequiredKeys + 'unavailable' (F3), drop unit-mix fallback (D3), private-only ATP (A1); same fields on the live actuals path via shared vcpPlannerDerivedRates; unrounded decline m for the lever; ARCHIMEDES_PULLED_KEYS runtime list; server-owned pulledKeys stripped in unitModelSchema for every client writer and restored on update"
    status: completed
  - id: history
    content: "KPI history: drop DEFAULT_INPUTS hydration and map the four lever ids to real data, no_data when the scope has no patient source (F4); compute unverified cents inside queryEventMonths on the delivery and return passes and delete deliveredUnverifiedByLocation.ts (F5); existing-seen-rate kind 'ratio'; three new rate rows"
    status: completed
  - id: financial-sql
    content: "A2: netLineCentsSql at every Invoiced/Upcoming/Billing queue/ledger/CSV/worklist/opportunity-visit site plus grep test; reword the three Collected-vs-Invoiced unpaid-balance copies; D6: close rate is the channel statement (org filter in the union, location filter after the first-test pick). The dated repurchase count stays on the rate query; the distinct monthly count stays on the cohort scan."
    status: completed
  - id: web
    content: "Web: catalog ATP labels and 'Unavailable from actuals' on the plan dashboard, A3 short label, A2 copy, trend description and help maps"
    status: completed
  - id: rehydrate
    content: "Re-hydrate: hydration_version migration + entity + sanitize image-schema regen, PLAN_HYDRATION_VERSION rule, one-line ONE_TIME_REHYDRATE_VERSIONS [1, 2] guard, vcpPlanRehydrate (T12 + org scope, per-org breakout + rollup cache, skip orgs whose precompute did not complete, five-class unit rule (only out_of_rollup fails the plan; unbound/target_deactivated/no_actuals skipped and counted), base, pulledKeys, drop old-unit overrides, draft snapshot, re-freeze keeping publishedAt, audit after commit), per-plan failure isolation, nightly precompute hook, ADR-0012 amendment"
    status: completed
  - id: tests
    content: "Tests: F1 (incl. reversal, both paths), F2, F3 per required-key branch, F4 (absent data, not a measured 0), F5 (incl. returned lines), A1 (incl. pulledKeys preserve and clear on rebind), A2 (incl. Billing queue copy pin), A4/A5, D6 identity (incl. location-scoped), D7 shared-sentence, removed-ids walk + agent fail-closed, re-hydrate (draft + active, publishedAt, idempotent, version bump to 2, skipped org, audit after commit, failure isolation, refresh still refused)"
    status: completed
  - id: docs-refold
    content: Docs + pnpm updocs (syncs the operator-docs copies); re-fold the QVR-117 plan file per the QVR-117 delta note (six net KPIs, no own version bumps, PLAN_HYDRATION_VERSION 1->2, migrations after 160's, A3 text owned here); draft the QVR-117 delta comment and the QVR-111/115 count update for Mark; regenerate baseline last
    status: completed
isProject: false
---

# QVR-160: collapse redundant metric definitions and fix the wrong ones

## Where the card stands

- **Status:** Planning the Build. Labels are `human:plan` and `human:dev`, assigned to Mark. Related to QVR-111, QVR-115 and QVR-117.
- **Source of truth:** the card description as of 2026-11-10 12:06 PM CT ("Final requirements"). No research brief exists; the card is the spec.
- **Branch:** PR 70, `feature/qvr-111-kpi-history-table`. This revision answers the combined plan review R1 (Linear comment b1db6757) at head `7caf0e61`. The application code is unchanged since `43770fae`, the requirements R1 head. QVR-117 is still plan-only (Reviewing Build Plan), so none of its code is on the branch.
- **Mark's rulings, recorded on the card (2026-11-10):**
  - **(a) Re-hydrate horizon and scope:** T12 and the plan org's full scope, for the one-time re-hydrate only (comment 4309f9ab, ruled 1:55 PM CT). This is recorded in the ADR-0012 amendment and on the audit row, and accepted because no plan holds real data. The version guard in section 6 keeps it from applying to any later bump.
  - **(b) Existing seen rate in history:** the lever's unit, annualized (×12 for one month), with no clamp in history. The Planner keeps its 0–24 clamp (comment 4309f9ab, ruled 2:37 PM CT). The catalog text says it is annualized.
  - **(c) A4/A5:** add all three rates (opportunistic close rate, testing no-show rate, testing cancel rate) and keep every existing count (comment b792ce4e, ruled 3:28 PM CT).
  - **(d) Existing plans:** full re-hydrate, one-time re-hydrate only. That covers the unit model and any open draft. It rewrites the published revision's frozen months from the new model and drops scenario overrides of `repurchaseRate`, `declineRate`/`declineIsAnnual` and `existingSeenRate` on that one-time re-hydrate only (comment b792ce4e, ruled again 9:36 PM CT). A refresh drops those overrides only when the stored hydration version is still behind, then stamps the current version. A refresh of a plan already at the current version keeps them.
  - **(e) A2 reach:** pre-tax everywhere except Collected and the source-record views (comment b792ce4e).
  - **B1 / BH160P-1:** "Keep the one-line version 1–2 guard, drop the test" (comment ed1dc1a2, ruled 3:55 PM CT). There are no real plans being tracked.
- **Standing rule (Mark):** KPI history never shows a Planner demo default. A value is measured, or it is `no_data`.
- **Agent limits:** no card moves. Nothing in this plan was run against live data.

## Combined review R1 response index (comment b1db6757)

- **B1 / BH160P-1 (one-time exception):** section 6, "One-time guard". It is one constant and one check, with no version-3 test (comment ed1dc1a2).
- **BH160P-2 (F5 returns):** section 3, F5, plus returned-line tests.
- **B2 / BH160P-3 (rulings):** closed on the card. The rulings above cite their comments.
- **BH160P-4 / Bob F1 (`'residual'` kind):** section 3, "Existing seen rate pools as a ratio".
- **BH160P-5 / F4 test (a):** section 3, F4 "No source data", plus the F4 tests.
- **BH160P-6 (Collected vs Invoiced copy):** section 4, "Unpaid-balance copy", plus a `catalog.test.ts` pin.
- **BH160P-7 (D6 location filter):** section 4, D6, plus the location-scoped identity test.
- **BH160P-8 / Bob F3 (sanitize image schema):** section 6, "Migration". The migration number is unchanged.
- **BH160P-9 / Bob F6 (removed-id sites):** section 1, "Every site that names a removed id".
- **BH160P-10 (audit and skipped orgs):** section 6, "Audit after the commit" and "Skip orgs whose precompute did not complete".
- **BH160P-11 (rebind):** section 2, "Clear on rebind".
- **Bob F7 (QVR-117 delta):** "QVR-117 delta note" under Sequencing.
- **Bob F8 (precondition owner):** Sequencing, "Precondition".

## Plan R2: review response index (Bob, Send back)

The R2–R4 indexes answer Bob's in-session reviews from before the plan was posted. Those reviews are not card comments.

- **B1 (F1 numerator):** section 2, F1, uses `adjusted.repurchasedCount`.
- **B2 (live actuals path):** section 2, "Live actuals path".
- **B3 (re-hydrate):** section 6. Horizon and scope are ruled above (ruling a). It also covers the `publishedAt` preservation, the `PLAN_HYDRATION_VERSION` rule, per-plan failure isolation, and the org types reached.
- **S4 (`pulledKeys` and the strict schema):** section 2, "Plan units carry provenance", and section 5, A1.
- **S5 (F3 input list):** section 2, F3.
- **S6 (existing seen rate unit and clamp):** ruled above (ruling b); section 3, F4.
- **S7 (agent surfaces fail closed):** the Tests section, under Removed ids.
- **Nits:** the migration entity and timestamp are in section 6. The QVR-111 cut line is under Sequencing.

## Plan R3: review response index (Bob, round 2)

- **B1 (F3 `availNew`/`tpaNew`):** section 2, F3 required keys, plus two new F3 test cases.
- **B2a (missing nodes still stamped):** section 6, "Missing nodes fail the plan", plan decision 9, and the empty and partial breakout tests.
- **B2b (forged provenance):** section 2, "Strip at the boundary" (every `unitModelSchema` writer), the runtime `ARCHIMEDES_PULLED_KEYS` list, and the forged-key tests.
- **G3 (F2 rounding):** section 2, F2, hydrates from the unrounded Σ/Σ. The test asserts about 18.26, which fails on the rounded path (about 18.60).
- **G4 (repeated breakouts):** section 6, the per-org cache, plus a one-call test.

## Plan R4: review response index (Bob, round 3)

- **Missing-node rule fails some plans permanently:** section 6, "Classify every active unit before writing". There are five unit classes, and only `out_of_rollup` blocks the stamp.
  - This also covers a case the review didn't name: a bound unit whose node `pruneEmptyNodes` dropped for having no slices is skipped as `no_actuals`, not failed.
  - A deactivated-target unit is skipped.
  - See plan decision 9, plus the unbound, deactivated and pruned tests. The empty-breakout and one-missing-node tests are kept, the latter now explicitly out of rollup.

## Sequencing with QVR-117

```mermaid
flowchart LR
  s1["160 step 1: catalog + versions to 117 targets"] --> s2["160 steps 2-7: hydration, history, SQL, web, re-hydrate"]
  s2 --> refold["Re-fold 117 plan: six net KPIs, no own bumps"]
  refold --> q117["117 implementation"]
  q117 --> final["Final commit: regenerate hash baseline at v3"]
```

- QVR-160 lands first on PR 70. Its first computation commit moves the versions to QVR-117's targets:
  - `DEFINITION_VERSION` 2→3 ([packages/definitions/src/version.ts](packages/definitions/src/version.ts));
  - `PLANNER_SNAPSHOT_COMPUTATION_VERSION` 3→4 (`vcpPlannerMetricSnapshot.ts:32`);
  - `KPI_HISTORY_COMPUTATION_VERSION` 1→2 ([apps/api/src/services/kpiHistory/kpiHistoryVersions.ts](apps/api/src/services/kpiHistory/kpiHistoryVersions.ts)).
- Every later commit, from 160 or 117, regenerates `baselines/definition-hashes.json` at version 3 instead of bumping. This is safe because the hash check compares only against the in-tree baseline (`definitionHashCheck.ts:1-7`).
- **Precondition: no shared environment deploys PR 70 between commits.**
  - **Owner:** Mark, who controls deploys.
  - **Check:** the test deploy accepts only `master` (its OIDC trust is pinned to `refs/heads/master`, `deploy-test.yml:11`), and production deploys only from release tags. So the branch can't reach a shared environment by the normal paths. At Review & Merge, Mark confirms that PR 70 was never deployed by hand from the branch, and that the branch's last computation commit is the baseline regeneration.
  - If either is false, the builder bumps `DEFINITION_VERSION` and both computation versions once more before merge.
- **Re-fold the 117 plan file** ([.cursor/plans/qvr-117_adjustment_mapping_ed0a43aa.plan.md](.cursor/plans/qvr-117_adjustment_mapping_ed0a43aa.plan.md)) once:
  - line 123: six net KPIs (`vcp.revenue-dollars` is gone), with the identity still checked in cents at line 445;
  - line 124: drop the `financial.net-delivered` rewrite, because 160 owns it under A3;
  - lines 131 and 183: "versions already at target from QVR-160; regenerate the baseline only";
  - line 126: the pin holds nine entries after D1, and 117 still empties it;
  - add a step that bumps `PLAN_HYDRATION_VERSION` 1→2. 117 changes the net ATP and fee actuals that hydration reads (section 6 rule);
  - number 117's migrations after 160's `hydration_version` migration.
- **QVR-117 delta note.** QVR-117's plan already cleared its R2 review, so these changes go back to its reviewers as a check of the delta only. The builder drafts this as a QVR-117 comment for Mark's OK and does not post it:
  - **Removed from 117:** its own version bumps (160 makes them); the `financial.net-delivered` rewrite (160 owns A3); `vcp.revenue-dollars` as a net KPI (D1 deletes it), so 117 has six net KPIs, not seven.
  - **Changed in 117:** the `pendingLanguage` pin starts at nine entries, not ten. The Delivered net path is `queryEventMonths`, which now also returns the unverified subtotal (F5). Invoiced and the other A2 surfaces already read through `netLineCentsSql`.
  - **Added to 117:** one `PLAN_HYDRATION_VERSION` bump 1→2, because 117 changes the net ATP and fee actuals that hydration reads. That causes a second one-time re-hydrate and re-freeze, which the ADR-0012 amendment and the version guard (versions 1 and 2) already cover. 117's migrations are numbered after 160's.
  - **Unchanged in 117:** the adjustment mapping, its rules, and the cents identity check (117 plan line 445).
- **If QVR-111 has to merge before the rest:** the cut is F4 and F5 only. That includes what they read: the F1 field `repurchasedCountActual` on both actuals paths, `repurchaseRateMonthlyPercent`, the unclamped count-path helper, the `KPI_HISTORY_COMPUTATION_VERSION` move, and the `DEFINITION_VERSION` move, because the F1 field changes `vcp.repurchase-rate-monthly`'s fields and inputs. Everything else (F1–F3 hydration, D, A, the re-hydrate) follows on PR 70 under the same shared versions.

## 1. Catalog and definitions (`packages/definitions`)

**Removals.** Add [packages/definitions/src/removedDefinitionIds.ts](packages/definitions/src/removedDefinitionIds.ts) exporting `REMOVED_DEFINITION_IDS: { id, oldLabel, removedInVersion: 3, replacement: string | null }[]`. `renderMetricDefinitionsMarkdown` (`docsText.ts:36-70`) renders it as a "Removed ids" section.
- **D1 `vcp.revenue-dollars`:**
  - Delete the entry. `vcp.revenue-cents` adds `revenueActual` to its `fields`. Revenue per hour keeps its math (`vcpPlannerAssemble.ts:99,155`).
  - Remove it from `KPI_HISTORY_OMITTED` (`kpiHistoryGroups.ts:50-53`; the list becomes empty and the mechanism stays).
  - Update the pins: the provisional pin, the not-yet-reflected pin at `catalog.test.ts:171-189` (nine entries), and the `PLANNER_MONEY_AND_UNITS` graph test.
- **D2 `vcp.new-patient-channel-series`:**
  - Delete the entry. `newPatientChannelMonthlySeries` moves to `vcp.new-patients`, whose text says the series is the monthly booked TPA/private split.
  - Remove the id from `EVALUATOR_KPI_KIND` (`evaluateMonthlyKpiKinds.ts:37`), `KPI_HISTORY_GROUPS` (`kpiHistoryGroups.ts:89`), `evaluateMonthlyKpis.ts:80-82` and `surfaces.ts:66`.
  - The trend description at `apps/web/src/lib/vcp/archimedesTrends.ts:124` reads `vcp.new-patients`. The screen-reader note at `KpiHistoryViews.tsx:110-112` is deleted.
- **D5 `rule.excluded-invoice-statuses`:**
  - Fold its status list into `rule.countable-invoice` (`rulesCatalog.ts:55-82`).
  - Move the flagged anchor at `definitionFingerprint.ts:120` and the `FLAGGED_SCOPE_TESTS` row at `definitionHashCheck.ts:12` to `rule.countable-invoice`, keeping the same scope test.
  - Update both page lists in `surfaces.ts` and the Financial-page pin at `catalog.test.ts:201-207`.
- **D6 `rule.new-patient-membership`** (`rulesCatalog.ts:195-210`):
  - Delete the entry and drop it from the inputs of `datapoint.new-patient` (`datapointsCatalog.ts:41`) and `vcp.new-patients` (`kpisCatalog.ts:496-497`; rewrite its "same count" sentence).
  - Also update `surfaces.ts:14`, the provisional pin at `catalog.test.ts:139`, and `RULE_CARRIERS` at `catalog.test.ts:421`.

**Every site that names a removed id.** This list comes from a grep of the branch for the four ids, outside the generated docs. The builder handles each site in step 1, so the walk test confirms the list instead of finding it.
- **Catalog source:** delete the D1 entry at `kpisCatalog.ts:86` and the D2 entry at `:532`. Remove the D6 input at `kpisCatalog.ts:497` and at `datapointsCatalog.ts:41`. In `rulesCatalog.ts`, delete the D5 entry at `:55` and the D6 entry at `:196`, and drop D5 from `rule.countable-invoice`'s inputs at `:77`.
- **Surfaces:** `surfaces.ts:6,89` (D5), `:14` (D6), `:37` (D1) and `:66` (D2).
- **Hash check:** move the D5 anchor at `definitionFingerprint.ts:120` and the `FLAGGED_SCOPE_TESTS` row at `definitionHashCheck.ts:12` to `rule.countable-invoice`. `definitionHashCheck.test.ts:76,93` uses the D5 id as its flagged fixture, so it switches to `rule.countable-invoice`. `baselines/definition-hashes.json` drops the four ids when it is regenerated last.
- **History groups and evaluator:** `kpiHistoryGroups.ts:51` (D1 in `KPI_HISTORY_OMITTED`) and `:89` (D2); `evaluateMonthlyKpiKinds.ts:37`; `evaluateMonthlyKpis.ts:80`.
- **Tests:** `kpiHistoryGroups.test.ts:22-24` (it keeps the empty `KPI_HISTORY_OMITTED` assertion); `kpiHistory.test.ts:90`; `catalog.test.ts:139,158,181,204,245,331,399,421`.
- **Web:** `archimedesTrends.ts:124` and `KpiHistoryViews.tsx:110`, per D2.
- **Re-owned fields:** the completeness field-ownership check (every response field has exactly one owning entry) must pass after `revenueActual` moves to `vcp.revenue-cents` and `newPatientChannelMonthlySeries` moves to `vcp.new-patients`. `definitionHelp.test.tsx` must pass with the re-owned help text.
- **Docs:** `docs/metric-definitions.md` is generated. `docs/vcp-planner-data-and-attribution.md` and `docs/financial-month-to-date-architecture.md` are edited by hand (section 7). `pnpm updocs` then syncs their copies under `apps/api/content/operator-docs/`, so those copies are never edited by hand.

**Kept entries, changed:**
- **F1 `vcp.repurchase-rate-monthly`:**
  - Inputs become `vcp.repurchase-rate`'s numerator datapoint plus `vcp.active-database`, and it owns the new `repurchasedCountActual`.
  - The text states one meaning: repurchases ÷ Σ monthly active database. The lever is that value.
- **D3 `vcp.avail-new` / `vcp.tpa-new`:** inputs become `vcp.new-patient-private` / `vcp.new-patient-tpa`. The text says "KPI = the month's booked count; lever = that count ÷ months". `LEVER_ENTRY_IDS` (`kpisCatalog.ts:41-57`) is unchanged.
- **F2 `vcp.decline-rate`:** the text names the monthly KPI field and the annualized lever field (D3 rule).
- **F3 `vcp.existing-seen-rate`:** the text names the count path: existing patients seen, annualized (× 12 ÷ months), ÷ active database. It says the residual is Planner-only, and that the Planner clamps the lever to 0–24 while history does not.
- **A1:**
  - Labels become "Average transaction price (all payers)" (`kpisCatalog.ts:145`) and "Average transaction price (private pay)" (`:164`). Drop "when available" from `:168`.
  - Lever label at `packages/types/src/archimedes/levers.ts:114-115`.
- **A3 `financial.net-delivered`:** label "Delivered after this month's adjustments". Description per BH117R4-3: this month's deliveries after every adjustment posted this month, including write-offs on older sales, on the full ledger, and not matched to planner net revenue.
- **A2 `datapoint.revenue`** (`datapointsCatalog.ts:135-149`): "billed line total before tax". Also `financial.invoiced`, `upcoming-invoiced` and `billing-queue` (`kpisCatalog.ts:758-770, 896-925`).
- **A4/A5 new KPIs:**
  - `vcp.opportunistic-close-rate`: opportunistic closed (after reversals) ÷ opportunistic opps. Conversion domain, lagging.
  - `vcp.test-appt-no-show-rate`: no-show ÷ scheduled testing appointments. Demand domain, leading, lower is better.
  - `vcp.test-appt-cancel-rate`: canceled ÷ scheduled. Demand domain, leading, lower is better.
  - Each gets a new response field, a `KPI_HISTORY_GROUPS` row (ratio), an `EVALUATOR_KPI_KIND` `'ratio'` entry, and a place in `VCP_PAGE_IDS`.
  - The opportunistic rate's text carries the `returnMonth` caveat (a reversal posts in a later month).
- **A6:** every share label names its axis: units for `vcp.tpa-unit-percent`, completed opportunities for `vcp.opportunistic-share`, and revenue for "TPA share of revenue" at `ArchimedesKpiGrid.tsx:110`.
- **D4:** text only. D4 and A6 are text-only changes and do not bump the version.

**D7 shared sentences.**
- Add [packages/definitions/src/sharedSentences.ts](packages/definitions/src/sharedSentences.ts) with one exported constant per sentence repeated across the catalog. `returnMonth` and `NOT_YET_REFLECTED` move into or register with it.
- Compose each constant into every catalog entry that repeats it. The card lists nine repeated sentences.
- Add a test that splits every entry's `plainLanguage` into sentences and fails when two entries share a sentence that isn't one of the registered constants.

**Versions.** Version moves per the card's table and the sequencing section. Run `write-definition-hashes.ts`.

## 2. Planner hydration (F1, F2, F3, D3, A1)

These changes are in [apps/api/src/services/archimedes/hydrateFromPlannerActuals.ts](apps/api/src/services/archimedes/hydrateFromPlannerActuals.ts) and the assembler. `simulate.ts` does not change (ADR-0012).

- **Shared pure helpers**, exported for KPI history to use:
  - `repurchaseRateMonthlyPercent(actuals)`: 100 × `repurchasedCountActual` ÷ Σ `activeDatabaseMonthlySeries[].count`. Null when the sum is 0.
  - `existingSeenRateCountPath(actuals, months)`: today's formula at `:21-33` (seen × 12 ÷ months ÷ active DB; null when either input is null or active DB ≤ 0), **unclamped**. Hydration's `countBasedExistingSeenRate` becomes `clamp(existingSeenRateCountPath(...), 0, 24)`.
- **F1:**
  - `VcpPlannerActualsResponse` gains `repurchasedCountActual` (in `packages/types/src/api/vcpPlanner.ts`). The assembler sets it from the **reversal-adjusted** `adjusted.repurchasedCount`, the same numerator `repurchaseRateActual` uses (`vcpPlannerAssemble.ts:176`). The lever and `vcp.repurchase-rate` therefore agree when a close reversal exists.
  - Hydration sets `repurchaseRate` from the helper, replacing `:164-168`. A month with active DB > 0 and no repurchases gives 0.
- **Live actuals path.** The live fallback builds the response separately from the assembler, so every new field is added there too ([apps/api/src/services/vcp/vcpPlannerActualsService.ts](apps/api/src/services/vcp/vcpPlannerActualsService.ts)):
  - The null-default object (`:60-89`) gains `repurchasedCountActual`, `opportunisticCloseRateActual`, `testApptNoShowRateActual` and `testApptCancelRateActual`, all null.
  - The response (`:278-377`) sets them.
  - `queryVcpPlannerRepurchaseRateActuals` (`vcpPlannerRepurchaseRateActuals.ts:176-203`) returns `{ repurchaseRateActual, repurchasedCount }`, the adjusted count, in place of the rate alone.
  - The three rates and the pooled decline go through one pure function in a new `vcpPlannerDerivedRates.ts`. Both `assemblePlannerActuals` and the live service call it, so the two paths can't drift.
  - The snapshot-versus-live reconciliation test (`vcpPlannerSnapshotReconciliation.test.ts`) asserts the four new fields.
- **F2:**
  - Replace `averageDeclineRatePercent` with `pooledDeclineRatePercent(series)` = `computeDeclineRatePercent(Σ fellOutCount, Σ priorActiveCount)`. Use it at both callers: `vcpPlannerAssemble.ts:148` and `vcpPlannerActiveDatabaseDeclineActuals.ts:287`.
  - Hydration computes m **unrounded** from `activeDatabaseDeclineMonthlySeries` (Σ `fellOutCount` ÷ Σ `priorActiveCount`), not from the 0.1-rounded `activeDatabaseDeclineRateActual`. It then sets `declineRate = 100 × (1 − (1 − m)^12)` and keeps `declineIsAnnual = true`. The displayed actual stays rounded. Only the lever uses the exact ratio, because the ^12 would multiply a rounding error of up to 0.05 points.
- **D3:**
  - Delete the unit-mix fallback (`:104-127`). `availNew = newPatientPrivateCountActual / months` and `tpaNew = newPatientTpaCountActual / months`. Both are pulled whenever they are non-null, and a zero is a value.
  - `tpaEnabled` is true when `newPatientTpaCountActual > 0` or `tpaUnitCountActual > 0`. The TPA close-rate and fee pulls follow it (`:187-208`).
- **A1:** pull `atp` only from `privateAverageTransactionPriceActual` (`:145-151`). If it is null, `atp` is not pulled and keeps the editable default.
- **F3:**
  - Residual path only when every required input below is in `pulledKeys`. `residualExistingSeenRate` (`:40-87`) takes `pulledKeys` and checks them through one named function, `residualRequiredKeys(inputs)`.
  - Always required:
    - `usedHours`, the measured hours;
    - `activeDatabase`;
    - `timeOnExisting`, which is in the denominator at `:75`.
  - Required when `availNew > 0`: `availNew` itself (it multiplies `blendPriv` at `:64`; under D3 an unpulled `availNew` is the demo default), plus `closeRate`, `timeNewHelped`, `timeNewNotHelped`.
  - Required when `tpaEnabled` and `tpaNew > 0`:
    - `tpaNew` itself (`:60,64`; `tpaEnabled` can be true from `tpaUnitCountActual` while `tpaNew` is still the demo default);
    - `tpaCloseRate`;
    - `tpaTimeHelped`. `ArchimedesInputs.tpaTimeHelped` is always a number; the demo default is 120 and is never null. `simulate.ts` uses `tpaTimeHelped != null ? tpaTimeHelped : timeNewHelped`, so an unpulled value is the demo 120, not a fallback to `timeNewHelped`. The residual uses that same expression and requires `tpaTimeHelped` itself. Solving with `timeNewHelped` would not reproduce month-1 hours.
    - `timeNewNotHelped`.
  - Required when `repurchaseRate > 0`: `repurchaseRate`, plus `timeNewHelped`, and `tpaTimeHelped` when TPA is enabled (`:65-66`).
  - Required when `availableHours > 0`: `availableHours`, because of the capacity bail-out at `:68-72`.
  - Otherwise use the count path.
  - Otherwise: calibration `{ method: 'unavailable', existingSeenRate: null }`, and `existingSeenRate` is not pulled.
  - Add `'unavailable'` to `ArchimedesHydrationCalibrationMethod` (`packages/types/src/archimedes/types.ts:64`) and update the fixture at `routes.smoke.test.tsx:185`.
- **Plan units carry provenance.** `VcpPlanUnitModel` (`packages/types/src/api/vcpPlan.ts:12-20`) gains optional `pulledKeys`. It is written by create-from-breakout (`vcpPlanService.ts:1713`), `refreshUnitModelBase` (`:2132-2151`), and the re-hydrate (section 6).
  - **The server owns this field.**
  - **Runtime list.** Add `ARCHIMEDES_PULLED_KEYS` in `packages/types/src/archimedes/levers.ts`, built from the lever definition keys plus `'usedHours'`. Derive `ArchimedesPulledKey` from it (`types.ts:62`), so the type and the schema enum come from one list.
  - **Strip at the boundary.** `unitModelSchema` is `.strict()` (`vcpPlanController.ts:107-116`). It accepts `pulledKeys: z.array(z.enum(ARCHIMEDES_PULLED_KEYS)).optional()` so the web can echo a model back, then a `.transform` drops it.
    - `unitModelSchema` is the only parser for client models, so one rule covers every writer:
      - plan create `defaultModel` and `initialUnit.model` (`:125-139`; service `vcpPlanService.ts:654,682`);
      - plan patch `defaultModel` (`:141-149`);
      - unit create (`vcpPlanService.ts:919`);
      - `patchUnit`;
      - draft-revision model writes.
    - No client value reaches the database.
  - **Restore on update.** `patchUnit` (`vcpPlanService.ts:970-982`) and the draft-revision unit writes copy the stored `unit.model.pulledKeys` onto the incoming model.
    - New units and plan default models get none, so they read as unknown.
    - Only create-from-breakout, refresh and the re-hydrate set it.
  - **Clear on rebind.** When `patchUnit` changes a unit's binding (`targetOrgId`, `locationId`, `operatingUnitId` or `unattributed`, `vcpPlanService.ts:995-1000`) to a value that differs from the stored one, it drops `pulledKeys` instead of restoring it. The old keys describe the old binding, so the unit reads as unknown until the next refresh or re-hydrate. The same rule applies to draft-revision unit writes that change the binding.
  - A missing `pulledKeys` (older plans, calculator plans, hand-created units) means **unknown**, not "not pulled".

## 3. KPI history (F4, F5, A2, A4/A5)

- **F4** ([apps/api/src/services/kpiHistory/evaluateMonthlyKpis.ts](apps/api/src/services/kpiHistory/evaluateMonthlyKpis.ts)):
  - `fromActuals` drops the `hydrateArchimedesFromPlannerActuals(..., DEFAULT_INPUTS, 1)` call (`:49`) and the `DEFAULT_INPUTS` import.
  - The four ids map to:
    - `vcp.avail-new` → `newPatientPrivateCountActual`;
    - `vcp.tpa-new` → `newPatientTpaCountActual`;
    - `vcp.repurchase-rate-monthly` → `repurchaseRateMonthlyPercent(actuals)`;
    - `vcp.existing-seen-rate` → `existingSeenRateCountPath(actuals, 1)`, annualized and unclamped (ruling b), so a stored value is never capped.
  - A null becomes `no_data` through the existing `blank` path. None of the four goes into `KPI_HISTORY_OMITTED`.
  - **No source data means `no_data`, not 0.** The writer skips a location that has no earliest activity, so an absent location has no row to read as 0. A practice slice still evaluates, and the four ids can't read a stored 0 as a measurement on their own:
    - `vcp.repurchase-rate-monthly` and `vcp.existing-seen-rate` are already null when the pooled active database is 0.
    - `vcp.avail-new` and `vcp.tpa-new` are null when the pooled scope has no patient source: the active database is 0 **and** the booked private and TPA counts are both 0. One named function, `hasPatientSource(actuals)`, decides this for both ids.
    - A month with active patients and no new patients is a measured 0.
  - No path in `fromActuals` reads `DEFAULT_INPUTS` or any Planner default, so KPI history never shows a demo value.
- **Existing seen rate pools as a ratio.** After F4 it is the count path, so `kpiHistoryGroups.ts:101` becomes `'ratio'` with the `RATIO` note, and `evaluateMonthlyKpiKinds.ts:49` becomes `'ratio'`. Nothing else uses the residual kind, so remove `'residual'` from `KpiPoolingKind` (`kpiHistoryGroups.ts:18`) and `EvaluatorKpiKind` (`evaluateMonthlyKpiKinds.ts:1`), and remove the `RESIDUAL` constant (`kpiHistoryGroups.ts:31`). Hydration's calibration method `'residual'` (`hydrateFromPlannerActuals.ts:223`) is a different type and stays.
- **F5: one query for Delivered and its unverified part.** The live unverified subtotal sums delivery rows and return rows (`deliveredCard.ts:38-44`, combined at `:71-79`). History's Delivered already includes returns (`deliveredEvents.ts:124-134`), and the definition says unverified is included in Delivered (`kpisCatalog.ts:794`). History matches by computing both in the same query:
  - `queryEventMonths` (`deliveredEvents.ts:73-104`) adds `COALESCE(SUM(CASE WHEN ${deliveredUnverifiedBranchSql()} THEN ${cents} ELSE 0 END), 0) AS unverifiedCents`, as `deliveredCard.ts:44` does. `cents` is `netCentsExpr()` on the delivery pass and `returnDollarExpr()` on the return pass, so the delivery-date, return-date, location and gate rules are the ones Delivered uses.
  - `DeliveredMonthRow` (`deliveredEvents.ts:26-34`) gains `unverifiedCents`, and `addRows` sums it.
  - The history writer adds `row.unverifiedCents` to `deliveredUnverifiedCents` in the `for (const row of delivered)` loop that already adds `row.netCents` to `deliveredCents` (`writeMonthlyKpiHistory.ts`).
  - Delete `apps/api/src/services/metrics/deliveredUnverifiedByLocation.ts`. `kpiHistoryFinancial.ts` drops its import (`:5`), its call (`:90-95`), its loop (`:109-111`), and the `deliveredUnverifiedCents` field from `KpiMonthMoney`.
  - The planner callers of `queryDeliveredByLocationMonth` ignore the new field, so their output doesn't change.
- **A2:** `invoicedCents` in history follows the shared helper (section 4). The `KPI_HISTORY_COMPUTATION_VERSION` bump covers it, F4 and F5.
- **A4/A5:**
  - The assembler adds `opportunisticCloseRateActual = percent2(adjusted.opportunisticOppClosedCount, p.opportunisticOppCount)` next to `vcpPlannerAssemble.ts:168`.
  - It also adds `testApptNoShowRateActual` and `testApptCancelRateActual`, each `percent2(..., testApptScheduledCount)`.
  - Map all three in `fromActuals`. They use only stored scalars (`poolMonthlyKpiPrimitives.ts:47-54`), so there is no new query and no new primitive.
- **Row count after this card:** 58 history rows (38 leading, 20 lagging), 58 KPIs, 20 datapoints after 117, 18 rules.

## 4. Financial SQL (A2) and the D6 consolidation

- **A2 one helper:** every site below uses `netLineCentsSql({ line: alias })` ([packages/definitions/src/deliverySql.ts](packages/definitions/src/deliverySql.ts) `:135-139`). Query-builder sites switch from `line.totalAmountCents` to the raw column through the helper.
  - Sites: `invoicedByLocationDay.ts:40`; `financialMonthToDateService.ts:433,486,526`; `financialLedgers.ts:225/236,296/305,631,676`; `financialWorklists.ts:144/153,247/257,340/351`; `financialOpportunityVisits.ts:159`.
  - `deliveredEvents.ts:178` switches from its inlined copy to the helper.
  - Collected is unchanged. The clinical-review invoice views and the fee-mapping admin (`cdrFeeMappingService.ts:52-53,118-119`) stay gross, because they display source records.
  - Add a grep test that fails if `total_amount_cents` appears as a money sum under `services/financial` or `services/metrics` outside the helper. Allowlist the invoice-header writer and the `>= 0` eligibility filter.
- **Unpaid-balance copy.** After A2, Invoiced is before tax and Collected includes tax, so a fully paid taxed sale shows Collected above Invoiced. Three places tell users that an outstanding balance shows up as "collected versus invoiced": the Billing queue definition (`kpisCatalog.ts:917`), `FinancialKpiHelp.tsx:114` and the comment at `financialBillingQueue.ts:24`. Each says instead that a completed sale with an unpaid balance is not in the billing queue. It still counts in Invoiced (before tax) and is unpaid in Collected (which includes tax), so the gap between Invoiced and Collected is not the unpaid balance. `catalog.test.ts` pins the new Billing queue `plainLanguage`.
- **D6** (no number changes when a fixture has no close reversal):
  - Close rate uses the channel statement. `queryVcpPlannerNewPatientChannelActuals` is the practice total, and `queryChannelPrimitivesByLocation` is the location total. `closeRateFromChannel` (`vcpPlannerDerivedRates.ts`) is closed new patients ÷ (TPA + private). The live path and the snapshot both read those counts. `queryCloseRateCounts`, `queryCloseRateCountsByLocation` and `queryVcpPlannerCloseRateActuals` are gone.
  - `vcpPlannerCloseRateActuals.ts` keeps `newPatientSaleJoin` only. The channel statement imports it, and `rule.new-patient-sale-window` still names that file.
  - **Where each filter runs.** The union of hearing-test events keeps only the org filter, `visit.org_id IN (?)` (`vcpHearingTestEvents.ts:39`). The optional location filter runs after each patient's first test is picked, on the attributed location, inside the channel statement. It never moves into the union. Otherwise a patient whose first test was at a location the user wasn't granted would count as new at a later, granted location.
  - Repurchase stays two scans. The rate query counts dated rows (`SUM(CASE WHEN test_date IS NOT NULL)`) and the repurchased count. The distinct monthly count, with no `test_date` filter, stays on the cohort scan in `vcpPlannerPrimitives.ts`. That scan is the monthly series the rate divides by. A second distinct count on the rate scan had no reader, so it is not added.
  - `vcpLocationAttributionReconciliation.test.ts` sums the location channel rows and compares them to the practice channel query. `planner-civil-date.test.ts` and `close-population.test.ts` call the channel query too.
  - The cohort new-patient count stays its own materialized source (plan decision 3).

## 5. Web

- **A1:**
  - The scenario grid column stays `Private $` and the compare-table column stays `Private` under the `ATP` group. Both cells are too narrow for the catalog sentence. The grid tooltip and the compare-table `title` are `vcp.private-atp`'s label. The plan dashboard stat uses that label and wraps.
  - `planDriverMetrics.ts` reports `atpProvenance` as `'pulled' | 'unavailable' | 'mixed' | 'unknown'`:
    - `pulled` when every unit's `pulledKeys` has `atp`;
    - `unavailable` when every unit has `pulledKeys` and none has `atp`;
    - `mixed` when some units pulled `atp` and some did not. The stat shows the blended number with the hint "Some units have no measured price";
    - `unknown` when any unit lacks `pulledKeys`.
  - Only `unavailable` makes the ATP `StatPair` show "Unavailable from actuals", with a hint naming the entered value. The same rule applies to the existing-patient seen rate: `unavailable` when every unit has `pulledKeys` and no solved rate, and the dashboard says "Existing-patient seen rate: Unavailable from actuals". An omitted rate is the simulator's default of 1, not a measured value.
- **A3:** short label "Delivered, after adjustments" at `FinancialRollupTable.tsx:23,217` and `FinancialKpiHelp.tsx:74`.
- **A2:** the `MonthToDateDashboard.tsx:165-169` copy says Invoiced and Delivered are before tax and Collected includes tax.
- **D2/D3:**
  - `archimedesTrends.ts:124` and `KpiHistoryViews.tsx:110-112` per section 1.
  - The compare-table titles at `ArchimedesScenarioCompareTable.tsx:91,97` stay on `vcp.avail-new`/`vcp.tpa-new`. The `'Database repurchase rate'` literal at `:108` comes from `vcp.repurchase-rate-monthly`.
  - `archimedesPlanningMetricHelp.ts` maps the new ids.
- **History** renders the new rows from `KPI_HISTORY_GROUPS`, with no view change. The new response fields are API-only, apart from history and definitions.

## 6. One-time re-hydrate of every planner plan (ADR-0012 amendment)

- **Migration:** `apps/api/src/migrations/1745645100124-VcpPlanHydrationVersion.ts` adds `vcp_plan.hydration_version smallint unsigned NOT NULL DEFAULT 0`. `1745645100125-VcpPlanFrozenMonthActiveAddr.ts` replaces the frozen-month unique key with a stored `active_addr` that is null once `deactivated_at` is set, so a re-freeze can keep the old rows. 117's re-fold numbers its migrations after `0125`.
  - The `VcpPlan` entity (`apps/api/src/entities/VcpPlan.ts`) gains `hydrationVersion`.
  - The column is internal, so the plan response types don't change.
  - **Sanitize image schema.** `vcp_plan` is a safe table, so the new column breaks the image-schema check until it is regenerated. Run `pnpm --filter @quiver/sanitize generate:image-schema` and commit the two files it writes, `infra/ops/sanitize/image-safe-columns.json` and `image-migrations.json` (`generateImageSchema.ts:76-77`, `docs/dev/sanitized-data.md:5`). The column is not an id, slug or foreign key, so `classification-map.yaml`, its version, and the signed `expert-determination.yaml` do not change.
  - Code constant `PLAN_HYDRATION_VERSION = 1`. Plain create, create-from-breakout, and refresh stamp it. Refresh also drops the four scenario overrides before it stamps.
- **Version rule.** Any change to hydration's output bumps `PLAN_HYDRATION_VERSION`, and the job selects `hydration_version < PLAN_HYDRATION_VERSION`. A test environment that re-hydrates at an intermediate commit is therefore re-hydrated again when 117 bumps it to 2 (see Sequencing). Plans are never stranded at 1.
- **One-time guard (ruling B1, comment ed1dc1a2).** The ADR-0012 exception covers versions 1 and 2 only, and the code says so in one line: `const ONE_TIME_REHYDRATE_VERSIONS = [1, 2]`. The job's entry point returns early, with one log line `[precompute] rehydrate skipped version=<n> reason=outside_one_time_exception`, when `PLAN_HYDRATION_VERSION` is not in that list.
  - So the re-freeze of active and closed plans runs only at versions 1 and 2.
  - T12 and full-org scope (ruling a) run only at versions 1 and 2. Plans store no creator grant, so a later bump can't re-hydrate even drafts safely without its own scope decision.
  - A later version that needs plans re-hydrated adds its own ADR amendment and its own ruling. Until then, users refresh drafts through the HTTP refresh, which uses their own grant.
  - No version-3 test (comment ed1dc1a2).
- **Service:** new [apps/api/src/services/vcp/vcpPlanRehydrate.ts](apps/api/src/services/vcp/vcpPlanRehydrate.ts), outside the 2,100-line `vcpPlanService.ts`. It reuses `refreshUnitModelBase` and `breakoutNodeIdForUnit` (exported).
  - **Scope:** every planner-kind plan that is not deactivated and has `hydration_version < PLAN_HYDRATION_VERSION`, in any status and on any org type. `getBreakout` resolves the plan org's rollup. Calculator plans are skipped.
  - **Horizon and scope (ruling a, comment 4309f9ab):** `getBreakout(plan.orgId, 'T12', null, ...)`, which is T12 with the plan org's full, unrestricted scope. It applies under the one-time guard only.
    - Plans don't store the creator's horizon or granted locations (`vcpPlanService.ts:1585-1590`, `:1738-1741`). A T3 plan gets T12 inputs, and a `practice:` or `ou:` unit can pool locations its creator wasn't granted.
    - This is accepted because no plan holds real data, and it is stated in the ADR amendment.
    - The audit row records `horizon: 'T12'` and `scope: 'org'`.
  - **One breakout per org per run.** Results are cached in a `Map<orgId, breakout>` for the run, so several plans on one org share a single read.
  - **Skip orgs whose precompute did not complete.** Precompute can skip an org because its lock is held or its lease was lost (`precomputeVcpPlanner.ts:269,332`). Reading that org's breakout would fall back to live CDR outside the heavy-work lease.
    - `PrecomputeOrgResult` (`precomputeVcpPlanner.ts:66-73`) gains `completed: boolean`. It is false on both skip paths and on a dry run.
    - The job receives the set of completed org ids. A plan is skipped when its org, or any practice org in its cached rollup, did not complete. A skipped plan writes nothing, is not stamped, is counted in `skipped`, and is retried the next night. This is not a failure.
  - **Classify every active unit before writing.** `getBreakout(focus, 'T12', null)` uses the plan org as home with no operator grant (`vcpPlannerBreakoutService.ts:122-134`). A rollup smaller than at creation returns `nodes: []` or leaves out nodes. Examples are a revoked relationship, or a plan built under operator access.
    - The job also resolves `rollupService.resolvePracticeOrgs(plan.orgId, plan.orgId)` once per org (cached with the breakout). It uses that to tell a shrunken rollup apart from units that legitimately have no node.
    - Each unit falls into exactly one class:

    | Class | Test | Action |
    | --- | --- | --- |
    | `matched` | `breakoutNodeIdForUnit(u)` (`vcpPlanService.ts:2153`) returns a node id that is in the breakout | Re-hydrate |
    | `unbound` | The node id is null. Initial and hand-made units are created or cleared with `scopeKey: null` (`:690`, `:793`, `:886`) | Skip. Base and `pulledKeys` are unchanged (unknown). Does not block the stamp |
    | `target_deactivated` | The node id is set and missing, and the bound location, operating unit or target org has `deactivated_at` set | Skip. Does not block the stamp |
    | `no_actuals` | The node id is set and missing, the target is active, and its org is in the current rollup. `pruneEmptyNodes` (`vcpPlannerBreakoutService.ts:95-114`) dropped it for having no slices | Skip, as the HTTP refresh does today (`:1750-1752`). Does not block the stamp |
    | `out_of_rollup` | The node id is set and missing, the target is active, and its org is **not** in the current rollup. This includes the empty-rollup `nodes: []` case | **Fail the plan**: write nothing, leave it unstamped |

  - **What a failure looks like.** An `out_of_rollup` plan:
    - logs one line per plan per nightly run: `[precompute] rehydrate failed plan=<slug> reason=out_of_rollup units=<n>`;
    - is counted in `failed`, and retried the next night.

    It stays failed until an operator restores the relationship or removes or rebinds the unit. The log is bounded to one line per plan per run, and the line names the action to take. Nothing about the plan changes while it waits.
  - The audit row on a stamped plan carries `unitsUpdated` plus `unitsSkipped: { unbound, targetDeactivated, noActuals }`.
  - It takes the plan-row lock.
  - Per unit:
    - set the new `base` and `pulledKeys`;
    - delete scenario `vals` and `monthly` overrides for `repurchaseRate`, `declineRate`, `declineIsAnnual` and `existingSeenRate`.
  - It applies the same edit to an open draft revision's `working_snapshot`.
  - For `active` and `closed` plans, it projects and rewrites the published revision's frozen months through `writeFrozenSeries` (`vcpPlanService.ts:1765`) with no `fromMonth`, after deactivating that revision's existing rows.
    - `writeFrozenSeries` gains `opts.preservePublishedAt`. The re-freeze passes it so `rev.publishedAt` (`:1798`) keeps the original publication date. The re-freeze time goes on the audit row.
  - It stamps `hydration_version` in the same transaction as the unit, draft and frozen writes.
  - **Audit after the commit.** `appendAuditEvent` takes the DataSource, not the transaction (`AuditLogWriter.ts:172-188`), and the VCP controllers already write audit rows after the service returns (`vcpPlanController.ts:360,612`). The job does the same:
    - after the plan's transaction commits, it writes one `VCP_PLAN_REHYDRATED` row (new action in `apps/api/src/audit/vcpAuditActions.ts`) with `actorUserId: null` and `actorOrgId` = the plan org;
    - `details` is `{ planSlug, fromStatus, unitsUpdated, unitsSkipped, frozenMonthsRewritten, hydrationVersion, horizon, scope, refrozenAt }`;
    - a rolled-back plan writes no audit row;
    - a failed audit write can't undo the committed plan. It logs one line `[precompute] rehydrate audit-failed plan=<slug> error=<class>` and is counted in `auditFailed`, so it isn't lost quietly.
  - It never passes through `assertWorkingWritable`. The HTTP refusal at `vcpPlanService.ts:1305-1308` stays.
- **Failure isolation.** Each plan runs in its own try/catch and transaction. A failure:
  - rolls back that plan only and leaves it unstamped, so the next night retries it;
  - logs one line `[precompute] rehydrate failed plan=<slug> error=<class>`, with no message body or data.

  The job returns counts (`rehydrated`, `failed`, `skipped`, `auditFailed`) that `printResult` prints. It never throws to `main()`, so it can't trip the `process.exit(1)` paths in `run.ts:169-171`.
- **Hook:** the scheduled run in `apps/api/src/jobs/precompute/run.ts`, after `precomputeAllOrgs` (`:62`), so snapshots are fresh and there's no live CDR fallback. It is not in the manual run or the work-queue handler. It is idempotent through `hydration_version`.
- **ADR:** add `## Amendment (QVR-160, 2026-11-10)` to [docs/adr/0012-vcp-monthly-drivers-and-freeze.md](docs/adr/0012-vcp-monthly-drivers-and-freeze.md). It records:
  - a system-actor re-hydrate and re-freeze at `PLAN_HYDRATION_VERSION` 1 (160) and 2 (117), both shipping in this release, and only those, enforced in code by `ONE_TIME_REHYDRATE_VERSIONS`;
  - T12 and the org's full scope, with the original `publishedAt` kept;
  - the justification: no activated plan holds real data.

  The freeze rule and the refresh refusal stand afterward. A later bump needs its own amendment and a change to the guard.

## 7. Docs and cards

- Generated: the `pnpm --filter @quiver/definitions` doc render.
- Prose:
  - `docs/vcp-planner-data-and-attribution.md` (`:35`, `:453-461`, `:973-981`);
  - `docs/financial-month-to-date-architecture.md` (`:37,76,131,139-157,271,407,427,437`);
  - `docs/financial-month-to-date-operations.md` (`:9,21,25`);
  - `docs/kpi-history-architecture.md:35` and `docs/kpi-history-operations.md:15` (counts, new rows, F4 sourcing).
- After the prose edits and the generated render, run `pnpm updocs`. It syncs the operator-docs copies under `apps/api/content/operator-docs/`, which are never edited by hand.
- Linear (drafts for Mark's OK, not posted by the builder): the QVR-111 and QVR-115 counts (58 rows, 38/20), and the QVR-117 delta note from Sequencing.

## Tests

- **F1:**
  - A worked example with active DB 1,000 × 3 months and 12 repurchases gives `repurchaseRate` 0.4.
  - A reversal case: 12 closes with 2 reversed gives 10 ÷ 3,000. `repurchasedCountActual` is 10 on both the snapshot and live paths.
  - Replace `hydrateFromPlannerActuals.test.ts:121-123`, `:152-153`, `:209` and `:258-269`.
- **F2:** with months (10 of 1,000) and (40 of 2,000):
  - the pooled displayed actual is 1.7, not today's average of 1.5;
  - the lever comes from the unrounded m = 50/3,000. `declineRate = 100 × (1 − (1 − 1/60)^12) ≈ 18.265`, asserted with `toBeCloseTo(18.26, 1)`. Rounding m to 1.7 first would give about 18.60, so the test fails if hydration reads the rounded actual;
  - `vcpPlannerSnapshotReconciliation.test.ts` stays green.
- **F3:** one case per branch of `residualRequiredKeys`:
  - `timeOnExisting` unpulled falls to the count path;
  - `availNew > 0` unpulled (channel counts null, demo `availNew`) doesn't run the residual;
  - TPA enabled from `tpaUnitCountActual` with `tpaNew > 0` unpulled doesn't;
  - `availNew = 0` with `closeRate` unpulled still runs the residual;
  - `availNew > 0` with `closeRate` unpulled doesn't;
  - TPA enabled with `tpaCloseRate` unpulled doesn't;
  - TPA enabled with `tpaNew > 0` requires `tpaTimeHelped` itself. An unpulled value is the demo 120, which the simulator would use, so the residual is refused rather than solved with `timeNewHelped`;
  - `repurchaseRate > 0` unpulled doesn't;
  - `availableHours` unpulled doesn't.
  - A missing count path gives `'unavailable'`, and never `'count'` with value 1.
  - `existingSeenRateCountPath` returns 30 for seen = 250 and active DB = 100 at months = 1, while hydration clamps the same input to 24.
- **F4:** unit tests on `evaluateMonthlyKpis`, plus an extension of `kpiHistory.test.ts`:
  - (a) **Absent data.** Seed an org with locations but no source data: no patients, appointments, visits or invoices. Run the writer. A location with no earliest activity is skipped, and the practice slice for that month reads each of the four ids as `no_data`. None is 0, 1, or any `DEFAULT_INPUTS` value.
  - (b) A seeded month: each of the four ids matches a written-down expected value.
  - (c) A measured 0: active patients and no new patients that month. `vcp.avail-new` and `vcp.tpa-new` are 0, not `no_data`.
- **Existing seen rate kind:** the lockstep test in `kpiHistory.test.ts:60-67` already keeps the two maps equal. `vcp.existing-seen-rate` is `'ratio'` in `KPI_HISTORY_GROUPS`, with the `RATIO` note.
- **F5:** an integration test with rows placed mid-month. Each is excluded: a draft invoice, a canceled invoice, a deactivated invoice, a deactivated line, and tax. The month total equals `deliveredCard`'s unverified subtotal. Two return cases are added. `RETURN_DOLLAR_MODE` is `pending-export`, so return dollars are 0 and a return does not subtract unverified cents. History still equals the live card in the delivery month and the return month:
  - an unverified line delivered and returned in the same month keeps its delivery amount in both history and the live card;
  - an unverified line delivered in one month and returned in a later month stays in the delivery month, and the return month does not gain a negative unverified amount. History equals the live card in both months.
- **A2:**
  - A taxed line (11,000 total, 1,000 tax) shows Invoiced, Upcoming, Billing queue and the ledger and CSV at 10,000. Collected still includes tax.
  - `revenueParity.test.ts:178` uses the helper.
  - The `catalog.test.ts:328` title is reworded.
  - `catalog.test.ts` pins the reworded Billing queue `plainLanguage`, so the "collected versus invoiced" wording can't come back.
- **D6:** `planner-civil-date.test.ts` and `close-population.test.ts` call `queryVcpPlannerNewPatientChannelActuals` and `queryChannelPrimitivesByLocation`. Per location, the channel denominator is TPA + private, and it matches the cohort new-patient count on the fixtures those files already seed. `vcpLocationAttributionReconciliation.test.ts` checks that the location rows sum to the practice channel query.
  - **Location-scoped case.** A patient's first test is at location A and a later test is at location B. `planner-civil-date.test.ts` scopes the channel query to B and expects the patient not to be new there, then scopes it to A and expects the patient to be new there. The same-instant tie stays too: the winning location counts the patient and the losing location does not. Either case fails if the location filter moves into the hearing-test union.
  - **Close follows the first test.** The same file seeds a patient whose first test is at location A and whose HAID sale is an invoice at location B. `queryChannelPrimitivesByLocation` and `queryClosersByLocationMonthly` count that close at A and not at B. Scoping the channel query to B returns no new patient and no close; scoping it to A returns both. Grouping by `invoice.location_id` would put the close on B.
- **D7:** the shared-sentence test.
- **Removed ids:**
  - A walk of `apps/`, `packages/` and `docs/` finds each removed id and old label only in `removedDefinitionIds.ts` and the generated docs.
  - Each removed id fails closed on the agent surfaces. Both cases are driven from `REMOVED_DEFINITION_IDS`, so a later removal is covered too:
    - `get_definition` returns "No definition has that id." (`getDefinitionTool.ts:21`; extend its test);
    - `GET` KPI history with that `kpiId` returns 400 "Unknown kpiId" (`kpiHistoryController.ts:108-111`; extend the controller test).
- **A1:**
  - Hydrate with private ATP null and all-payer present: `atp` is not pulled.
  - A web test shows "Unavailable from actuals" when every unit has `pulledKeys` without `atp`, and today's rendering when any unit lacks `pulledKeys`.
  - API tests for provenance:
    - `patchUnit` with a model that omits `pulledKeys` keeps the stored value, and a client-sent value is ignored;
    - a strict-schema request carrying `pulledKeys` returns 200, not 400;
    - plan create (`defaultModel` and `initialUnit.model`), plan patch `defaultModel`, and unit create, each sent with a forged `pulledKeys: ['atp']`, store no `pulledKeys`;
    - an unknown key in `pulledKeys` returns 400;
    - `patchUnit` that changes `locationId` (and, separately, `targetOrgId`) clears the stored `pulledKeys`, while a patch with the same binding keeps them.
  - The label pins in `definitions.smoke.test.tsx` and `calculator.smoke.test.tsx:481` are updated.
- **A4/A5:** assembler and evaluator cases for the three rates, including a zero denominator giving `no_data`. Update the completeness probe (`completeness.test.ts:85`).
- **Re-hydrate:** use the `vcpPlanService` fixtures with a mocked `getBreakout`, one draft plan, and one active plan with a draft open. After the job:
  - both plans carry the new `base` and `pulledKeys`;
  - the draft `working_snapshot` is updated;
  - the old-unit overrides are gone;
  - the frozen months are rewritten;
  - `hydration_version` is 1, and the audit row exists with `actorUserId: null` and `actorOrgId` = the plan org;
  - the published revision's `publishedAt` is unchanged;
  - a second run is a no-op;
  - raising `PLAN_HYDRATION_VERSION` to 2 in the test re-hydrates both again;
  - a plan whose `getBreakout` throws is logged, left unstamped and counted as failed, while the other plan still completes and the job returns normally;
  - a mocked empty breakout (`nodes: []`, empty rollup), and one missing a single unit's node whose org is outside the mocked rollup (`out_of_rollup`), each leave the plan's units, draft, frozen months and `hydration_version` unchanged, and count it as failed;
  - a plan with one unbound unit (`scopeKey: null`) and the other units matched is stamped. The unbound unit's base and `pulledKeys` are unchanged, and the audit row shows `unitsSkipped.unbound: 1`;
  - a unit bound to a deactivated location is skipped (`targetDeactivated: 1`), and the plan is stamped;
  - a unit bound to an active, in-rollup location whose node was pruned is skipped (`noActuals: 1`), and the plan is stamped;
  - two plans on one org call `getBreakout` once.
  - a plan whose org is missing from the completed-org set is skipped, unchanged and unstamped, and `getBreakout` is not called for it;
  - a plan whose transaction rolls back writes no audit row;
  - an audit write that throws after the commit leaves the plan stamped, logs the `audit-failed` line, and counts `auditFailed: 1`;
  - HTTP refresh on the active plan is still refused.

## Build order

1. Catalog, removed ids, shared sentences, version moves, and baseline. Run `pnpm --filter @quiver/definitions test`.
2. Types, the assembler and the live actuals service (through `vcpPlannerDerivedRates`), hydration (F1–F3, D3, A1, A4/A5 fields), and the `pulledKeys` schema. Run the API unit tests and `vcpPlannerSnapshotReconciliation.test.ts`.
3. KPI history (F4, F5, new rows). Run the kpiHistory unit tests and `tests/integration/kpiHistory`.
4. A2 helper sites and the D6 consolidation. Run `tests/integration/financial` and `tests/integration/vcp`.
5. Web. Run the `apps/web` tests.
6. Re-hydrate migration, sanitize image-schema regeneration, service, hook, and ADR amendment.
7. Docs, `pnpm updocs`, the 117 plan re-fold, and the baseline regenerated last.

Run `pnpm typecheck` and `pnpm lint` after each step.

## Plan decisions for Bob and Blackhat

1. **`newPatientChannelMonthlySeries` owner** is `vcp.new-patients` (the all-channel KPI), not one of the channel counts.
2. **A2 reach:** the ledgers and CSV, worklists and opportunity visits follow the three cards, so every financial money surface except Collected is pre-tax. The source-record views stay gross.
3. **D6:** the cohort count is not merged with close rate. Merging would change numbers in three edge cases: stale cohort rows on the live path, a cross-time-zone first test, and a null `visit_anchor_date`. The rule is still retired per the card, and the identity test covers the four required fixture types.
4. **KPI history null state:** the four lever ids and the new rates use the existing `no_data` reason. No new `kpiNullReason` is added.
5. **Re-hydrate trigger:** the nightly scheduled precompute, gated by `hydration_version < PLAN_HYDRATION_VERSION`, with per-plan failure isolation and no new Terraform or manual task (R0).
6. **Existing seen rate in history** (ruling b, comment 4309f9ab): annualized visits per active patient (the count path with months = 1), unclamped in history, and pooled as a ratio. The Planner lever keeps its 0–24 clamp.
7. **Re-hydrate horizon and scope** (ruling a, comment 4309f9ab): T12 and the org's full scope, at versions 1 and 2 only. Accepted because no plan holds real data, and recorded in the ADR amendment and on each audit row.
8. **`pulledKeys` is server-owned.** `unitModelSchema` accepts the field, validates it against `ARCHIMEDES_PULLED_KEYS`, and strips it for every client writer. Updates restore the stored value. A missing value means unknown.
9. **Re-hydrate completeness.** Only `out_of_rollup` units block the stamp. That is the case where the rollup has shrunk since the plan was built, and stamping would hide stale bases.
   - Unbound, deactivated-target and no-actuals units are skipped and counted on the audit row, matching what the HTTP refresh does.
   - A blocked plan retries nightly, with one log line per plan per run, until an operator acts.
10. **"No source data" in history** (LeBron's pick in comment b1db6757): `vcp.avail-new` and `vcp.tpa-new` are `no_data` when the pooled scope has no active database and no booked new patients. A month with active patients and no new patients is a measured 0. The two rate ids are already null on a zero active database. None of the four ever shows a Planner default.
11. **One-time exception in code** (ruling B1, comment ed1dc1a2): `ONE_TIME_REHYDRATE_VERSIONS = [1, 2]` gates the whole job, including the re-freeze of active and closed plans and the full-org scope. There is no version-3 test.

## Done-bar mapping

1. **Slugs:** no new handles. Plans keep their slugs.
2. **Guards:** no new routes. The re-hydrate is a system job, and the HTTP refresh refusal is unchanged.
3. **api-client:** the new `VcpPlannerActualsResponse` fields and `VcpPlanUnitModel.pulledKeys` flow through `@quiver/types`. They are API-only apart from history and definitions.
4. **UI:** the ATP labels and "Unavailable from actuals", the A3 short label, the A2 copy, the trend description, and the new history rows.
5. **Docs:** the generated docs with removed ids, the prose docs listed above, the ADR-0012 amendment, and `pnpm updocs`.
6. **Audit:** `VCP_PLAN_REHYDRATED`, written after each plan's commit with `actorUserId: null` and the plan org. `details` holds the slug and counts only. No PHI is read or written by any change here.
7. **Tests:** the Tests section, including the denial-style negative cases: no default in history on absent data, an unpulled ATP, cleared provenance on rebind, `'unavailable'` calibration, a location-scoped first test outside the grant, a skipped org, and refresh still refused.
