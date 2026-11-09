---
name: QVR-117 adjustment mapping
overview: "Replace the empty global price-concession list with a per-org adjustment-type mapping. Net revenue, ATP and TPA-fee KPIs become net of every live sale-attached adjustment, with a four-bucket breakdown (price concession, write-off, negotiated rate, Other). Every mapping edit triggers an audited, revision-stamped full-history rebuild of the breakdown. Built on PR 70 (`feature/qvr-111-kpi-history-table`), which already contains PR #69."
todos:
  - id: types-defs
    content: "@quiver/types roles/buckets/schemas; definitions: shared netting/role SQL fragments, catalog rewrites, drop pendingLanguage, DEFINITION_VERSION 3 + hashes, catalog/deliverySql tests"
    status: pending
  - id: metrics-sql
    content: Revenue/ATP/fee queries use nettedAdjustmentSql + bucket split; delete priceConcessionTypes.ts; primitives bucket fields; bump snapshot (4) and history (2) computation versions; adjustment_type grep test
    status: pending
  - id: mapping-api
    content: Migration 0124 (mapping, revision, snapshot revision columns), entities, service, hardened controller (tx audit, revision bump, enqueue, PHI examples + access audit, no-store), routes, audit actions, api-client
    status: pending
  - id: recompute
    content: concessionMappingRevision + concessionMappingRebuild modules, two queue origins and handler changes, nightly reconciler, writer revision stamping, call-site pins, read-side pending for buckets only
    status: pending
  - id: web
    content: AdjustmentTypeMappingAdmin (<=300 lines) + hook/routes/nav/guard rows; KPI history Adjustments breakdown section; planner help pane + revenue trend tooltip
    status: pending
  - id: sanitize-seed-docs
    content: classification-map entries + map_version 8; synthetic seed adjustments/mappings; operator doc + manifest + doc rewrites + access-control/persona rows; pnpm updocs
    status: pending
  - id: tests-ac
    content: Route/integration tests for AC-1..AC-10 including denial cases (cross-org 404, nonclinical 403, investor write 403, canAccessPhi=false examples null, assistant bearer, lock-held, merged job, mid-run edit)
    status: pending
isProject: false
---

# QVR-117: per-org adjustment-type mapping, net-of-all-adjustments, four-bucket breakdown

## Where the card stands

- **Status:** Ready to Plan, labels `human:plan` and `human:dev`, assigned to Mark. The card is related to QVR-111 and does not block it. Requirements review is closed: Blackhat R4 and Bob R5 both returned OK with fold-ins, and every product question is answered.
- **Artifacts:** no research brief or prior plan exists in the repo. The card description is the normative spec.
- **Branch:** building on PR 70, `feature/qvr-111-kpi-history-table`.
  - PR #69 (sanitize coverage gate, `map_version: 7`) is already merged into it.
  - The next migration number is `1745645100124`.
- **Agent limits:** no card moves. This plan is a `.cursor/plans/` file for Mark.

## Gaps on this branch that the spec assumes away

- **Deactivated adjustments still net today.** None of the three concession queries filter `adj.deactivated_at`:
  - `deliveredEvents.ts` `queryAtpSharesByLocation` (about lines 177–191);
  - `priceConcessions.ts` `queryPostedFeeConcessions` (145–185);
  - `priceConcessions.ts` `queryPriceConcessionsByLocationMonth` (312–393).

  The shared predicate fixes all three.
- **Snapshot writers are pinned to the guarded writer.** `snapshotWriterCallSite.test.ts` allows `writeOrgPlannerMetricSnapshot` and `writeMonthlyKpiHistory` to be called only from `runGuardedCohortRecompute`. R8/F7 forbids the concession branch from calling that writer, so the pin must allow the new rebuild module as well.
- **No audit insert accepts an `EntityManager`.** `AuditLogWriter.ts` and `insertAppendOnlyAuditLogRow` take a `DataSource`, so a transaction-aware variant is new code.
- **Two queue guards block the reconciler.** The `no_requester` refusal is at `scheduledWorkHandlers.ts:138-141`. The pin in `vcpPrecomputeCallSites.test.ts:26-42` covers both the origin list and the files allowed to enqueue. Both change, exactly as R8 specifies.
- **The QVR-111 notice seam goes inert.** `kpiAlignmentNotice` (`packages/definitions/src/kpiAlignmentNotice.ts`, used at `KpiHistoryViews.tsx:101`) turns itself off once the `NOT_YET_REFLECTED` sentence is gone.

## Data flow

```mermaid
flowchart LR
  editor[MappingEditorPUT] --> tx["Tx: mapping row + audit row + revision bump + enqueue"]
  tx --> queue[VcpPrecomputeJob]
  nightly[NightlyReconciler] -->|"dirty orgs, system origin"| queue
  queue --> handler[runVcpPrecompute]
  handler -->|"marker dirty"| rebuild[ConcessionRebuildBranch]
  rebuild -->|"lock, fence, audit; read revision once"| writers[SnapshotAndHistoryWriters]
  writers --> planner[rpt_org_planner_metric_snapshot]
  writers --> history[rpt_org_location_monthly_kpi_snapshot]
  sql[SharedNettingAndRoleSql] --> writers
  history --> readSvc[KpiHistoryRead]
  readSvc -->|"revision mismatch: buckets pending, net served"| web[KpiHistoryAdjustmentsSection]
```

## 1. Types and definitions (`@quiver/types`, `@quiver/definitions`)

**`packages/types`**
- A new `adjustmentTypeRoles.ts` next to [packages/types/src/tpaFeeRoles.ts](packages/types/src/tpaFeeRoles.ts) holds:
  - `ADJUSTMENT_TYPE_ROLES`, the three stored roles;
  - `ADJUSTMENT_BUCKET_KEYS`, which is the roles plus `other` and is derived from the role list, not kept by hand (F10);
  - the `AdjustmentBuckets` cents type.
- Zod schemas and API types mirror `schemas/cdrFeeMappings.ts` and `api/cdrFeeMappings.ts`:
  - a list row with `adjustmentType`, `role | null`, `slug | null`, `rowCount`, `totalAmountCents`, `lastSeenMonth` and `example: string | null`;
  - list totals;
  - the PUT body `{ adjustmentType, role }`.
- Add `concession_mapping_recompute_pending` to `kpiNullReason` in `api/kpiHistory.ts`.
- Add a `breakdowns` block to the KPI-history and planner-actuals response types.

**`packages/definitions`**
- [packages/definitions/src/priceConcession.ts](packages/definitions/src/priceConcession.ts) drops `PRICE_CONCESSION_ADJUSTMENT_TYPES` and `priceConcessionTypeSql`. It gains three alias-checked fragments:
  - `nettedAdjustmentSql(adj, invoice)`: `adj.deactivated_at IS NULL`, plus `countableInvoiceSql`, plus `EXISTS` an `activeLineSql` line on the invoice (BH117R4-1, F15);
  - `adjustmentRoleJoinSql(adj, map)`: a `LEFT JOIN cdr_adjustment_type_mapping` on `org_id` and `adjustment_type`;
  - `adjustmentBucketSql(adj, map)`: a `CASE` that returns a role or `other`, with null or blank types going to `other`.
- Wire the fragments through the exports in `index.ts` and through `definitionFingerprint.ts`.
- Catalog text, per R6:
  - rewrite the seven net KPIs (`vcp.revenue-cents`, `vcp.revenue-dollars`, `vcp.revenue-per-hour`, `vcp.atp`, `vcp.private-atp`, `vcp.tpa-fit-fee`, `vcp.tpa-add-on`), plus `datapoint.price-concession`, `rule.price-concession-types`, `financial.net-delivered` (BH117R4-3), `datapoint.adjustment` and `financial.adjustments` (F8);
  - drop `pendingLanguage` from all ten entries;
  - add `datapoint.adjustment` as an input of the net KPIs.
- Bump `DEFINITION_VERSION` from 2 to 3 and run `write-definition-hashes.ts`.
- Add `rule.price-concession-types` to `FLAGGED_SCOPE_TESTS`, with `priceConcessions.test.ts` as its scope test.
- Tests to update (AC-6):
  - `catalog.test.ts`: the pin at 170–189 becomes an empty list; the check at 309–317 is inverted; the graph check at 340–355 and the import carriers at 453–456 change;
  - `deliverySql.test.ts` lines 9, 37 and 62–64;
  - `kpiHistoryGroups.test.ts`.
- Leave `kpiAlignmentNotice` in place, since it now returns `null` everywhere. Make sure its web test still exercises the marker with an injected fixture definition, so the test is not vacuous.

## 2. Netting SQL and breakdown in metrics (R3, R5, AC-3, AC-4, AC-10)

**Revenue.** `queryPriceConcessionsByLocationMonth` becomes `queryNettedAdjustmentsByLocationMonth` in [apps/api/src/services/metrics/priceConcessions.ts](apps/api/src/services/metrics/priceConcessions.ts).
- Its SQL drops the type filter and applies the shared predicate.
- It returns cents as before, plus bucket cents (`SUM(CASE bucket)`), split into total, private and TPA.
- `revenueByLocationMonth.ts` carries the buckets through.

**ATP.** In `queryAtpSharesByLocation` ([apps/api/src/services/metrics/deliveredEvents.ts](apps/api/src/services/metrics/deliveredEvents.ts)):
- replace the correlated adjustment subquery with one `LEFT JOIN` to a derived table aggregated per invoice. It applies the shared predicate and the posting-time rule, and returns `netAdjCents` plus the four bucket sums in one pass. Do not add four more correlated subqueries per invoice. `IX_cdr_adjustment_invoice (org_id, invoice_id)` already exists;
- the fold at line 260 sums bucket cents only for invoices still in the pool (F17, AC-10).

The result is raw cents, not share-weighted.

**TPA fees.**
- `queryPostedFeeConcessions` applies the predicate and returns a `bucket` for each row.
- `feeAllocations` keeps the bucket on every allocation.
- `foldPassingFeeTotals` adds in-window bucket cents only for passing lines.
- Adjustments on a deactivated line drop out on this path (F15), because `queryFeeLinesById` filters `activeLineSql`.

**Cleanup and guards.**
- Delete `apps/api/src/services/metrics/priceConcessionTypes.ts`.
- Replace the module mock and the `'courtesy'` code with seeded `cdr_adjustment_type_mapping` rows (F2, F9) in:
  - `apps/api/src/services/vcp/__tests__/vcpPlannerSnapshotReconciliation.test.ts`: line 4, and the SQL-text asserts at 518 and 534. Net SQL now has no type or role predicate; breakdown SQL uses the role helper;
  - `tests/integration/vcp/delivery-concessions.test.ts`: line 4 and the fixture rows;
  - `tests/integration/vcp/delivery-rule.test.ts:103`: that row now nets because every adjustment nets;
  - `apps/api/src/services/metrics/__tests__/priceConcessions.test.ts`.
- Add a grep test that fails if `adjustment_type` appears in metrics or VCP SQL outside the helper.

**Primitives.** Add bucket fields to `PlannerPrimitives` (`vcpPlannerPrimitiveTypes.ts`), `MonthlyKpiPrimitives`, and `SCALAR_KEYS` in `poolMonthlyKpiPrimitives.ts`. There are four buckets for each of five breakdowns: revenue, ATP, private ATP, fit fee and add-on. Revenue-dollars and revenue-per-hour reuse the revenue breakdown (F18).
- Bump `PLANNER_SNAPSHOT_COMPUTATION_VERSION` from 3 to 4.
- Bump `KPI_HISTORY_COMPUTATION_VERSION` from 1 to 2.
- Add the new keys to `REQUIRED_PRIMITIVE_COUNTER_KEYS`.

## 3. Mapping storage and API (R1, R2, R4, AC-1, AC-2, AC-8)

**Migration `1745645100124`** creates two tables, both in `utf8mb4_unicode_ci` with an `org` foreign key `ON DELETE RESTRICT`:
- `cdr_adjustment_type_mapping`, unique on `(org_id, adjustment_type)`, with a unique `slug`;
- `cdr_concession_mapping_revision`, keyed by `org_id`, with `current_revision`, `recomputed_revision`, `recomputing_revision` and `updated_at`.

The same migration adds a nullable `concession_mapping_revision int` column to `rpt_org_planner_metric_snapshot` and to `rpt_org_location_monthly_kpi_snapshot`.

**Entities:** `CdrAdjustmentTypeMapping` and `CdrConcessionMappingRevision`.

**Service** `apps/api/src/services/cdr/cdrAdjustmentTypeMappingService.ts`:
- `listForOrg(orgId, { includeExamples })` is one grouped query over the R2 netting population, left-joined to the mapping.
  - The example-text SQL runs only when `includeExamples` is true. It picks the most recent active row, applies `LEFT()` in SQL, then `truncateForDisplay(…, 120)`.
- `upsert` and `remove` run on an `EntityManager`.
- `assertTypeInPopulation` returns 400 for a type outside that population (F16).

**Controller** `cdrAdjustmentTypeMappingController.ts` copies the hardening of `cdrAppointmentTypeController.ts`, not the fee-mapping controller.
- Every handler calls `assertUnrestrictedNonclinical`.
- A slug from another org returns 404 through `findForOrg(effectiveOrgId, slug)`.
- **GET:**
  - sets `Cache-Control: private, no-store`;
  - includes examples only when `p.canAccessPhi === true` and `authn.method !== 'assistant_bearer'`;
  - when at least one example is returned, writes a fail-closed PHI access audit row whose details hold only `{ typeCount, examplesReturned }`; if that write fails, every example becomes `null`.
- **PUT and DELETE** run inside `dataSource.transaction(em)`, in this order:
  1. the mapping write;
  2. the audit row, through a new transaction-aware `insertAuditLogRowTx(em, row)` that reuses the `AuditLogWriter` row builder and a fixed details allowlist of `adjustmentType`, `oldRole` and `newRole`;
  3. the atomic revision bump;
  4. `enqueueVcpPrecompute(em, { origin: 'concession-mapping', recordJobAudit: false })`.

  After commit, the handler writes the request-audit `scheduled_work.enqueue` row and runs a reconciler pass.
- Investor-origin and subtree callers already get 403 on writes from the global `createInvestorOriginWriteMiddleware` (`app.ts:365`). Do not add these paths to `NON_PERSISTING`.
- **Investor GET examples.** `orgContext.ts:98` copies `canAccessPhi` from the resolved entry. The code does not show that an investor-home session switched into a practice through a portfolio or holding edge always gets `false`. The AC-2 test must use a real investor-origin session and assert every example is `null`. If `canAccessPhi` can be true on that path, also null the examples whenever `homeOrgType` is investor and the session is not impersonating. Nulling more is allowed; the rule against ORing applies only to granting access.
- **DELETE hard-deletes the mapping row,** following the fee-mapping precedent and R1 (no `deactivated_at`). The audit row with `oldRole` is the history. This is config, not the org graph, grants, or audit-adjacent rows, so the soft-delete hard line does not apply.

**Wiring:**
- In [apps/api/src/routes/cdr.ts](apps/api/src/routes/cdr.ts), add GET, PUT and DELETE `/adjustment-type-mappings` next to `/fee-mappings`, behind `orgAdmin`.
- Add `CDR_AUDIT_ACTIONS.adjustmentTypeMapping.{create,update,delete,sampleRead}`.
- Add a pin test that keeps the route off `ASSISTANT_BEARER_READ_ROUTES` and out of MCP tools.

**api-client:** add `listAdjustmentTypeMappings`, `putAdjustmentTypeMapping` and `deleteAdjustmentTypeMapping` (each with `xOrgContext`) to [packages/api-client/src/cdr.ts](packages/api-client/src/cdr.ts).

## 4. Revision, reconciler and rebuild (R8, AC-5, AC-9)

**`apps/api/src/services/vcp/concessionMappingRevision.ts`** provides:
- `readRevision`;
- `bumpRevision(em)`;
- `isDirty`;
- `markRecomputing` / `markRecomputed`, which advances only on an explicit rewrite outcome (B2-117a);
- `listDirtyOrgs`;
- `reconcileOrg` / `reconcileAll`.

**Queue changes:**
- Add `concession-mapping` and `concession-mapping-reconcile` to `VCP_PRECOMPUTE_ORIGINS`.
- In `scheduledWorkHandlers.ts`, `concession-mapping-reconcile` is exempt from `no_requester`. It is refused if the payload has any key, and it rechecks that the org is active and still dirty.
- `vcpPrecomputeAccess.ts` gets a recheck rule for `concession-mapping`. It passes only when all of these hold:
  - the org is active and the requester is active;
  - the requester still passes the same gate as the edit, meaning `org-admin.users.manage` or `org-admin.locations.manage` in that org, or an operator grant through org context;
  - the requester has unrestricted non-clinical scope.

  Acting-as follows the existing rule.
- Pins in `vcpPrecomputeCallSites.test.ts`:
  - allow the new controller and the reconciler entrypoint;
  - fail if any controller or route enqueues the `-reconcile` origin.

**`runVcpPrecompute`** branches on origin first, then on the marker:
- For `concession-mapping` and `concession-mapping-reconcile`, it skips `precomputeAllOrgs` entirely and runs only `rebuildConcessionHistory`. Without that skip, an edit would rebuild cohorts and refill hours, which breaks AC-5 (vii) and F7.
- For every other origin (`operator`, `timezone-save`, `operator-follow-on`), it does its normal work. Then, if the marker is dirty, it runs `rebuildConcessionHistory`. This covers a merged job (N-R2-4, AC-5 (x)).

**`apps/api/src/services/vcp/concessionMappingRebuild.ts`** runs these steps without the cohort pipeline (F7):
1. Acquire the lock.
2. Read the revision once.
3. Set `recomputing_revision`.
4. Rewrite every stored KPI-history month through `writeMonthlyKpiHistory`, within the 84-month cap.
5. Rewrite the planner snapshot through `writeOrgPlannerMetricSnapshot`.
6. Write the system or user audit through `cohortRecomputeAudit`. Extend the audit details allowlist with the revision.
7. Release the lock.

**Outcomes.** The rebuild returns an explicit outcome: `{ rewrote: true, revision, months }`, or `{ rewrote: false, reason }`. Only `rewrote: true` calls `markRecomputed(revision)`.
- A held lock (for example, the nightly guarded run) returns `rewrote: false, reason: 'lock_held'` without throwing, and the marker stays dirty (B2-117a, AC-5 (viii)).
- If `current_revision` moved during the run, `markRecomputed` stores the revision that was read, so the org stays dirty and the reconciler queues again (AC-5 (ii)).

**Range.** Every stored month, from the org's oldest stored KPI-history month through the last closed month. The 84-month cap does not apply to a refresh; it limits only how far back a backfill creates new months (Mark ruling, decision 4). Whole rows are rewritten (decision 2), so every stored number for the org is recalculated under one rule and one revision. This matches the existing version-bump behavior in `kpiHistoryWindow.ts` ("A version bump is not clamped to this") and `oldestStaleKpiMonth.ts`. Take `from` from the same `MIN(year * 100 + month)` over stored rows that `earliestStoredByLocation` uses; extract that helper rather than copying it. The deploy-time `DEFINITION_VERSION` bump already recalculates every stored month through that path.

**Stamping.** Both writers take an explicit `mappingRevision` parameter and stamp it on every row they write, including the `-1` practice-slice row.
- `runGuardedCohortRecompute` reads the revision once, before its snapshot and history gather, and passes it down.
- That nightly or guarded path **never** calls `markRecomputed`, because it covers only the trailing or stale window.
- A pre-migration `NULL` revision reads as 0.

Update the pin in `snapshotWriterCallSite.test.ts` to allow this module.

**Nightly entrypoint:** `jobs/precompute/run.ts`, or a sibling entry, calls `reconcileAll`, which enqueues the `-reconcile` origin with the system actor `concession-mapping-reconciler:<env>`.

**Read side:**
- **KPI history.** `kpiHistoryReadService.ts` compares each row's revision with the org's current revision. On a mismatch, only the bucket fields and `datapoint.price-concession` get `concession_mapping_recompute_pending`. A group or org cell is pending if any included practice is stale. Net cells stay served.
- **Planner snapshot.** A revision mismatch is a new miss reason, `mappingRevisionMismatch`, which falls back to the live path. The live path reads the new mapping and produces the same net values (F1, AC-5 (vi)).

## 5. Web (R4, R7)

**Mapping screen.** `apps/web/src/components/adjustment-type-mappings/AdjustmentTypeMappingAdmin.tsx` stays at or under 300 lines, with the table and summary split out.
- It covers loading, empty and error states.
- It shows a prominent Other / unmapped summary.
- It shows the example text as plain text.
- After a save, it shows "Recalculating history…" until `recomputed_revision` catches up. The list response carries both revisions.

**Hook** `useCdrAdjustmentTypeMappings`:
- the query key includes the org;
- there is no persister;
- `refetchInterval` is set only while `currentRevision !== recomputedRevision`, which drives "Recalculating history…", and it stops once they match;
- a mutation invalidates both the list and the org's KPI-history queries.

**Routing and nav:**
- routes `/adjustment-type-mappings` and `/admin/orgs/:slug/adjustment-type-mappings` in `App.tsx`, inside the same `RequireAnyFeatureLayout`;
- nav entries after "TPA fee mappings" in `navRegistry.tsx`, `buildFeatureNavGroups.ts` and `buildOrgDetailNav.tsx`;
- rows in `featureRouteGuards.test.ts`;
- a smoke test.

**KPI history.** Add a new "Adjustments breakdown" section beneath the Revenue group in `apps/web/src/routes/kpi-history/`.
- It has five sub-headed blocks: Revenue (also used by revenue per hour), ATP, Private ATP, TPA fitting fee and TPA add-on.
- Each block has four rows (price concession, write-off, negotiated rate, Other), with one cell per month.
- Pending cells use `KPI_BLANK_COPY`.
- Add help and legend text.

**VCP planner.** Show the breakdown in `ArchimedesHelpPane.tsx` and in the revenue trend tooltip in `archimedesTrends.ts`.
- Both read a new `breakdowns` field on `VcpPlannerActualsResponse`, served by `GET /api/vcp/planner/actuals` through `getPlannerActuals` in `packages/api-client/src/vcp.ts`.
- Both the snapshot path (`getActualsFromSnapshot`) and the live path must fill that field.

**Agent surface (QVR-115).** This branch has no MCP tool that returns KPI values. The only tools are `list_definitions` and `get_definition`. R7's "agent definition/KPI payloads" requirement is therefore met by the R6 definition text, which describes the four buckets. No mapping, breakdown, or example route is added to MCP or `ASSISTANT_BEARER_READ_ROUTES`. Record this as an explicit API-only note for the agent surface.

## 6. Sanitize, seed and docs (R9, AC-7)

**Sanitize:**
- In `infra/ops/sanitize/classification-map.yaml`, add v5-shape entries for every column of both new tables, plus the two new snapshot columns.
- Bump `map_version` from 7 to 8.

**Seed:** in `apps/api/src/db/sampleData/seed.ts`:
- add synthetic `cdr_adjustment` rows with types `SAMPLE_ADJ_TYPE_A`, `SAMPLE_ADJ_TYPE_B` and `SAMPLE_ADJ_TYPE_C`, and obviously synthetic descriptions;
- add one deactivated row and one typeless row;
- map two of the types and leave one unmapped with a nonzero amount.

**Docs:**
- Write a new operator doc, `docs/adjustment-type-mapping-operations.md`, and register it in `apps/api/src/operatorDocs/manifest.ts`.
- Update the concession text in `docs/vcp-planner-data-and-attribution.md` (lines 103 and 483–487), `docs/financial-month-to-date-architecture.md` (227–231), `docs/metric-definitions.md` (233–245) and the kpi-history docs.
- Add the route row to `docs/dev/access-control-audit.md` (line 810) and to `docs/persona-capabilities.md`.
- Run `pnpm updocs`.

## Rollout impact

- **Every org's numbers change on deploy.** Planner revenue, ATP and fees go from gross to net of every live sale-attached adjustment, even with no mappings, because unmapped types land in Other. The operator doc and the release note should say so.
- **The first nightly run after deploy is heavy.** The `DEFINITION_VERSION` bump moves `PATIENT_COHORT_COMPUTATION_VERSION`, which is defined as equal to it. Together with the two computation-version bumps, that means:
  - cohorts are recomputed;
  - every stored KPI-history month is rebuilt (QVR-111 R10-3);
  - every planner snapshot is a miss, served from the live path until the rows are rewritten.

  Expect a slow first night and slower planner loads until it finishes. No action is needed, but Mark should know before tagging.

## Build order and verification

1. Types and definitions; run `pnpm --filter @quiver/definitions test`.
2. Metrics SQL and primitives; run the API unit tests and `tests/integration/vcp`.
3. Migration, entities and the mapping API; run the route tests.
4. Revision, rebuild and queue; run the integration tests for AC-5 and AC-9 and the call-site pins.
5. Web; run the `apps/web` tests.
6. Sanitize, seed and docs; run the CI job `sanitize-integration` and `pnpm updocs`.

Run `pnpm typecheck` and `pnpm lint` after each step.

## Plan decisions for Bob and Blackhat to check

1. **`otherTypeCount` is not stored in primitives.** A distinct count does not pool by sum across months or locations, so it is computed at read time from the org's type list and summed across practices in a rollup. The alternative is a per-row count that is documented as not poolable.
2. **The rebuild rewrites whole rows through the existing writers** rather than patching only the bucket fields. Net values come out the same, the revenue identity (buckets = gross − net) stays exact, and no new partial-update writer is needed. Each edit costs one full-history gather; that is an R0 cost item to record.
3. **A planner snapshot revision mismatch falls back to the live path** rather than serving stored net values next to live buckets. The numbers are the same and the code is simpler.
4. **Months older than the 84-month cap: decided (Mark, 2026-11-09 4:51 PM CT).** Recalculate every stored month. The goal is one consistent way to calculate the numbers and one consistent meaning for every number already stored. The 84-month cap limits only how far back a backfill creates new months; it never blocks a refresh of an existing row. This supersedes the card's phrase "within QVR-111's 84-month cap" in R8. LeBron should fold the ruling into the card so the normative text matches. AC-5's seed must include a stored month older than 84 months and assert it is rewritten at the new revision.
5. **Record decision 2 as an R0 tradeoff** in the accepted-tradeoff register named by `docs/dev/engineering-standards.md`: one full-history gather per mapping edit, coalesced per org by the queue.

## Done-bar mapping

- **Slugs:** mapping slug (item 1).
- **Guards:** `orgAdmin` plus non-clinical plus PHI gating on examples (item 2).
- **api-client:** the three methods (item 3).
- **UI:** the mapping screen, the history section and the planner help (item 4).
- **Docs:** updated, with `updocs` run (item 5).
- **Audit:** the PHI access audit on examples, and mapping audits in the transaction (item 6).
- **Tests:** AC-1 through AC-10 as integration or route tests under `apps/api/src/__tests__/routes/` and `tests/integration/vcp/`, plus the denial cases from AC-2 and AC-8 (item 7).
