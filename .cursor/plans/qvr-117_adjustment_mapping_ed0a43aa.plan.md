---
name: QVR-117 adjustment mapping
overview: "Replace the empty global price-concession list with a per-org adjustment-type mapping. Net revenue, ATP and TPA-fee KPIs become net of every live sale-attached adjustment, with a four-bucket breakdown (price concession, write-off, negotiated rate, Other). Every mapping edit triggers an audited, revision-stamped rebuild of every stored month from current source data. Built on PR 70 (`feature/qvr-111-kpi-history-table`), which already contains PR #69."
todos:
  - id: types-defs
    content: "@quiver/types roles/buckets/otherTypeCount/schemas; definitions: shared netting/role SQL fragments with org binding, new netted-adjustment datapoint as the net KPIs' input (not datapoint.adjustment), catalog rewrites, drop pendingLanguage, DEFINITION_VERSION 3 + hashes, catalog/deliverySql tests at current lines"
    status: pending
  - id: metrics-sql
    content: Revenue/ATP/fee queries use nettedAdjustmentSql + bucket split; delete priceConcessionTypes.ts and its mocks; primitives (revenue bucket series aligned to monthKeys, ATP/fee bucket scalars) through emptyPrimitives/mergePrimitives/REQUIRED_PRIMITIVE_COUNTER_KEYS/SCALAR_KEYS; bump snapshot (4) and history (2) computation versions; adjustment_type grep test
    status: pending
  - id: mapping-api
    content: Migration (mapping, revision, snapshot revision columns), entities, service on nettedAdjustmentSql, hardened controller (tx audit, revision bump, enqueue with homeUserId/actingAsUserId, PHI examples gated on canAccessPhi + not bearer + operationalWriteAllowed, requireAuditLog access row, no-store), routes, audit actions, api-client
    status: pending
  - id: queue-merge
    content: Take-incoming merge rule on pre-update values (locked read, pure decision, one three-column update); merge-matrix unit + integration tests; AC-5 (xi)
    status: pending
  - id: recompute
    content: Shared cohort lock lifecycle extracted once; concessionMappingRevision + concessionMappingRebuild (every stored month, mandatory fence on both writers, own runSlug, paired audits with systemActor guard, GREATEST marker); two origins, concession-mapping recheck branch, reconcile refusals, nightly reconciler; writer revision stamping; call-site pins; read-side pending for buckets only
    status: pending
  - id: web
    content: AdjustmentTypeMappingAdmin (<=300 lines) + hook (invalidates mapping list, KPI history and planner actuals)/routes/nav/guard rows; KPI history Adjustments breakdown section; planner help pane + per-month revenue trend tooltip
    status: pending
  - id: sanitize-seed-docs
    content: classification-map entries + map_version bump; synthetic seed adjustments/mappings; operator doc (C1 wording) + manifest + doc rewrites + access-control/persona rows; R0 register entry; pnpm updocs
    status: pending
  - id: tests-ac
    content: "AC-1..AC-10 per the Tests section: AC-3 netting cases incl. F18 cents identity; AC-2 investor portfolio/holding GET; AC-5 (i)-(xii) incl. a stored month older than 84 months rewritten at r+1, merge matrix, fence loss; AC-8 PHI cases; AC-9 mid-run edit"
    status: pending
isProject: false
---

# QVR-117: per-org adjustment-type mapping, net-of-all-adjustments, four-bucket breakdown

## Where the card stands

- **Status:** Reviewing Build Plan. Labels are `human:plan` and `human:dev`, and the card is assigned to Mark. It is related to QVR-111 and does not block it.
- **Plan R1 was CHANGES** from LeBron, Bob and Blackhat. This revision (plan R2) addresses:
  - P117-B1 through B4;
  - BH117P-1 through P-8;
  - C1 through C4;
  - F18;
  - the plan-R1 nits.
- **Source of truth:** the card description as updated at 10:01 PM ET on 2026-11-09, after Mark's C1 ruling. Where the card already has the wording, this plan copies it.
- **Branch:** PR 70, `feature/qvr-111-kpi-history-table`, reviewed at `fc8cc31c`. PR #69 (the sanitize coverage gate, `map_version: 7`) is already merged into it. Line citations below are at `fc8cc31c`.
- **Artifacts:** there is no research brief. The card description is the normative spec.
- **Agent limits:** no card moves. No implementation happens on this pass.

## Review response index

- **P117-B1 / BH117P-1 (queue merge):** section 4.
- **P117-B2 / BH117P-7 (every stored month):** section 5, Rebuild, step 5 and Completion.
- **P117-B3 / BH117P-2 (lock, renew, fence, audit):** section 5, Shared lock lifecycle, and Rebuild.
- **P117-B4 (netted-adjustment datapoint):** section 1, Definitions.
- **BH117P-3 (investor-origin GET examples):** section 3, GET.
- **BH117P-4 (access audit):** section 3, GET; AC-8 in Tests.
- **BH117P-5 (enqueue tuple and pins):** sections 3 and 5.
- **BH117P-6 (reconcile refusals, `systemActor` on paired rows):** section 5.
- **BH117P-8 (`org_id` binding in fragments):** section 1.
- **C1:** section 5, Scope; section 7, Docs.
- **C2:** section 6, Agent surface.
- **C3 / decision 3:** section 5, Read side; decision 3.
- **C4:** section 1, Types.
- **F18:** AC-3 in Tests.
- **R0 trigger:** decision 2.
- **Merge-time note:** section 7.

## Gaps on this branch that the spec assumes away

- **Deactivated adjustments still net today.** None of the three concession queries filters `adj.deactivated_at`:
  - `queryAtpSharesByLocation` in `deliveredEvents.ts`, around lines 177–191;
  - `queryPostedFeeConcessions` in `priceConcessions.ts`, lines 145–185;
  - `queryPriceConcessionsByLocationMonth` in `priceConcessions.ts`, lines 312–393.

  The shared predicate fixes all three.
- **The snapshot writers are pinned to the guarded runner.** `snapshotWriterCallSite.test.ts` (lines 18–40) allows `writeOrgPlannerMetricSnapshot(` and `writeMonthlyKpiHistory(` only from `runGuardedCohortRecompute`. F7 forbids the rebuild from calling that runner, so the pin must also allow the rebuild module.
- **No audit insert takes an `EntityManager`.** `insertAppendOnlyAuditLogRow` (`AuditLogWriter.ts:143`) and `appendAuditEvent` (`:172`) both take a `DataSource`.
- **The merge rule keeps the first writer.** `scheduledWorkQueue.ts:238-241` keeps origin, requester and acting-as from the first writer. It does that by assigning `requested_by_user_id` last, because MySQL evaluates `ON DUPLICATE KEY UPDATE` assignments left to right. A rule that reads both origin and requester cannot be ordered safely inside that one statement. Section 4 replaces it.
- **The QVR-111 notice seam goes inert.** `kpiAlignmentNotice` (`packages/definitions/src/kpiAlignmentNotice.ts`, used at `KpiHistoryViews.tsx:101`) turns itself off once `NOT_YET_REFLECTED` is gone.
- **There is no `hasData` helper at this head.** The primitives helpers are `emptyPrimitives` and `mergePrimitives` (`vcpPlannerPrimitiveTypes.ts:91`, `:221`) and `REQUIRED_PRIMITIVE_COUNTER_KEYS` (`vcpPlannerMetricSnapshot.ts:49`). The web trend gate is `hasSeries` (`archimedesTrends.ts:211`).

## Data flow

```mermaid
flowchart LR
  editor[MappingEditorPUT] --> tx["Tx: mapping row + audit row + revision bump + enqueue"]
  tx --> merge[TakeIncomingMerge]
  nightly[NightlyReconciler] -->|"dirty orgs, reconcile origin, no requester"| merge
  merge --> queue[VcpPrecomputeJob]
  queue --> handler[runVcpPrecompute]
  handler -->|"precompute origin"| normal[precomputeAllOrgs]
  handler -->|"marker dirty"| rebuild[ConcessionRebuild]
  rebuild -->|"shared lock lifecycle, fence, own runSlug, paired audit"| writers[SnapshotAndHistoryWriters]
  writers --> planner[RptOrgPlannerMetricSnapshot]
  writers --> history[RptOrgLocationMonthlyKpiSnapshot]
  sql[SharedNettingAndRoleSql] --> writers
  history --> readSvc[KpiHistoryRead]
  readSvc -->|"revision mismatch: buckets pending, nets served"| web[KpiHistoryAdjustmentsSection]
```

## 1. Types and definitions (`@quiver/types`, `@quiver/definitions`)

**Types.** In `packages/types`:
- A new `adjustmentTypeRoles.ts` sits next to [packages/types/src/tpaFeeRoles.ts](packages/types/src/tpaFeeRoles.ts). It holds:
  - `ADJUSTMENT_TYPE_ROLES`, the three stored roles;
  - `ADJUSTMENT_BUCKET_KEYS`, derived as those roles plus `other`, so stored role keys and reported bucket keys come from one source (F10);
  - `AdjustmentBuckets`, the four amount fields in cents.
- **`otherTypeCount` (C4).** "`otherTypeCount` is an org-level current count, returned with the mapping list and the breakdown legend, and is not stored in primitives." Typeless rows count as one type.
- Zod schemas and API types mirror `schemas/cdrFeeMappings.ts` and `api/cdrFeeMappings.ts`.
  - **List row:** `adjustmentType`, `role | null`, `slug | null`, `rowCount`, `totalAmountCents`, `lastSeenMonth`, `example: string | null`.
  - **List response:** `mappedCount`, `totalCount`, `unmappedCount`, `unmappedAmountCents`, `noTypeCount`, `noTypeAmountCents`, `otherTypeCount`, `currentRevision` and `recomputedRevision`.
  - **PUT body:** `{ adjustmentType, role }`. `adjustmentType` is trimmed and must not be empty, so a typeless value is a 400.
- Add `concession_mapping_recompute_pending` to `kpiNullReason` in `api/kpiHistory.ts` (lines 28–32).
- Add `breakdowns` to the KPI-history response and to `VcpPlannerActualsResponse` (`api/vcpPlanner.ts:92`).
- Add per-month revenue buckets to `VcpRevenueMonthlySnapshot` (`:53`).

**Definitions.** In `packages/definitions`:
- [packages/definitions/src/priceConcession.ts](packages/definitions/src/priceConcession.ts) drops `PRICE_CONCESSION_ADJUSTMENT_TYPES` and `priceConcessionTypeSql`. It gains three alias-checked fragments, exported from `index.ts` and hashed in `definitionFingerprint.ts` (replacing `:96` and dropping `:109`):
  - **`nettedAdjustmentSql(adj, invoice)`** combines `adj.deactivated_at IS NULL`, `countableInvoiceSql(invoice)`, `invoice.org_id = adj.org_id`, and an `EXISTS` active-line subquery. Per BH117P-8, "the `EXISTS` active-line subquery binds `line.invoice_id = invoice.id` and `line.org_id = invoice.org_id`." That subquery uses `activeLineSql`. Draft and canceled invoices are excluded through `countableInvoiceSql` (BH117R4-1).
  - **`adjustmentRoleJoinSql(adj, map)`** is a `LEFT JOIN cdr_adjustment_type_mapping`. Per BH117P-8, "the role join binds `map.org_id = adj.org_id`." It also matches `map.adjustment_type = adj.adjustment_type`.
  - **`adjustmentBucketSql(adj, map)`** is a `CASE` that returns the role, or `other` for an unmapped, null or blank type.
- **Catalog text (R6).**
  - Rewrite:
    - the six net KPIs (`vcp.revenue-cents`, `vcp.revenue-per-hour`, `vcp.atp`, `vcp.private-atp`, `vcp.tpa-fit-fee`, `vcp.tpa-add-on`);
    - `datapoint.price-concession` and `rule.price-concession-types`;
    - `datapoint.adjustment` and `financial.adjustments` (F8 text only).
  - Drop `pendingLanguage` from all nine pinned entries. QVR-160 already rewrote `financial.net-delivered`.
- **Netted-adjustment datapoint (P117-B4).** Add a new datapoint, for example `datapoint.netted-adjustment`, for the R5 population: "live sale-attached adjustments on a countable invoice with an active line, invoice location."
  - The six net KPIs take it as an input, together with `datapoint.price-concession`.
  - "They must not list `datapoint.adjustment` as an input; that entry stays the Financial ledger only (invoice-less rows, adjustment location, `LOCATION_AS_OF`)."
  - This corrects Bob's R3 F8.
- Versions are already at the QVR-160 target (`DEFINITION_VERSION` 3). Regenerate the hash baseline only.
- Add `rule.price-concession-types` to `FLAGGED_SCOPE_TESTS`, with `priceConcessions.test.ts` as its scope test.
- **Tests at `fc8cc31c`** (AC-3, AC-6):
  - In `catalog.test.ts`:
    - the pin at 171–189 expects an empty list;
    - the check at 297–305 is inverted, so no entry carries `NOT_YET_REFLECTED`;
    - the graph test at 328–343 requires the net KPIs to reach the netted-adjustment datapoint and `datapoint.price-concession`, and not to reach `datapoint.adjustment`; `financial.invoiced` and `financial.delivered` reach neither;
    - the import carriers at 442–443 name the new fragments.
  - In `deliverySql.test.ts`, lines 9, 37 and 62–64 change.
  - `kpiHistoryGroups.test.ts` is updated.
- **`kpiAlignmentNotice` stays.** It now returns `null` everywhere. Its web test keeps exercising the marker with an injected fixture definition so the test is not vacuous.

## 2. Netting SQL, breakdown and primitives (R3, R5, AC-3, AC-4, AC-10)

**Revenue.** `queryPriceConcessionsByLocationMonth` becomes `queryNettedAdjustmentsByLocationMonth` in [apps/api/src/services/metrics/priceConcessions.ts](apps/api/src/services/metrics/priceConcessions.ts).
- It uses `nettedAdjustmentSql` with no type or role filter on the net.
- It returns the existing cents, plus `SUM(CASE bucket)` for each bucket, by year, month and invoice location.

**ATP.** In [apps/api/src/services/metrics/deliveredEvents.ts](apps/api/src/services/metrics/deliveredEvents.ts) `queryAtpSharesByLocation`:
- Replace the correlated adjustment subquery with one `LEFT JOIN` to a derived table aggregated per invoice. It applies the shared predicate and the posting-time rule (posted before as-of), and returns `netAdjCents` plus the four bucket sums in one pass. Do not add four more correlated subqueries per invoice. `IX_cdr_adjustment_invoice (org_id, invoice_id)` already exists.
- The fold at line 260 sums bucket cents only for invoices still in the pool after AC-10. The result is raw cents and is not share-weighted (F17).

**TPA fees.**
- `queryPostedFeeConcessions` applies the predicate and returns a `bucket` on each row.
- `feeAllocations` carries the bucket onto each allocation, including the no-line allocated share.
- `foldPassingFeeTotals` adds in-window bucket cents only for passing lines.
- An adjustment on a deactivated line drops off the fee path (F15), because `queryFeeLinesById` filters `activeLineSql`. It still nets revenue and ATP when the invoice has another active line.

**Cleanup.**
- Delete `apps/api/src/services/metrics/priceConcessionTypes.ts`.
- Replace its mocks and the `'courtesy'` fixture code with seeded `cdr_adjustment_type_mapping` rows (F2, F9):
  - `vcpPlannerSnapshotReconciliation.test.ts`: lines 3–4, and the SQL-text asserts at 518 and 534. The net SQL now has no type or role predicate, and the breakdown SQL uses the role helper.
  - `tests/integration/vcp/delivery-concessions.test.ts`: lines 3–4 and the fixtures at 58, 69, 98, 105, 122 and 159.
  - `tests/integration/vcp/delivery-rule.test.ts:103`: that row now nets because every adjustment nets.
  - `apps/api/src/services/metrics/__tests__/priceConcessions.test.ts`.
- Add a grep test that fails if `adjustment_type` appears in metrics or VCP SQL outside the helper.

**Planner primitives.** In `vcpPlannerPrimitiveTypes.ts`:
- **`revenueAdjustmentBucketSeries`** holds four arrays aligned to `monthKeys`, so the revenue trend tooltip can show buckets per month. Revenue per hour and revenue in dollars reuse these.
- **ATP, private ATP, fit fee and add-on buckets** are four window-total scalars each (F17 cents).
- **Private and TPA revenue buckets are not stored.** No card requirement needs them.
- Update every helper for each new field:
  - `emptyPrimitives` (`:91`);
  - `mergePrimitives` (`:221`), using `addSeries` for the series and sums for the scalars;
  - the additive-key list at `:194`;
  - `REQUIRED_PRIMITIVE_COUNTER_KEYS` (`vcpPlannerMetricSnapshot.ts:49`) for the scalars, and a length check against `monthKeys` for the series, like the existing `usedMinutesSeries` check at `:85`.

**History primitives.**
- `MonthlyKpiPrimitives` gains the same buckets as per-month scalars (five breakdowns times four buckets).
- They also go through `SCALAR_KEYS` and `emptyMonthlyKpiPrimitives`, both in `poolMonthlyKpiPrimitives.ts`.
- They also go through `monthlyPrimitivesFromPlanner` and `plannerPrimitivesFromMonthly`.

**Versions.** `PLANNER_SNAPSHOT_COMPUTATION_VERSION` is already 4 and `KPI_HISTORY_COMPUTATION_VERSION` is already 2 from QVR-160. Regenerate the baseline only. The text change does not need another `DEFINITION_VERSION` bump (F10). Bump `PLAN_HYDRATION_VERSION` from 1 to 2, because this card changes the net ATP and fee actuals that hydration reads. That second one-time re-hydrate is already allowed by `ONE_TIME_REHYDRATE_VERSIONS`.

## 3. Mapping storage and API (R1, R2, R4, AC-1, AC-2, AC-8)

**Migration.** Number this card's migrations after QVR-160's `1745645100125-VcpPlanFrozenMonthActiveAddr`. It creates two tables, both in `utf8mb4_unicode_ci`, with the `org` foreign key `ON DELETE RESTRICT`:
- `cdr_adjustment_type_mapping`, with `UNIQUE (org_id, adjustment_type)` and a unique `slug`;
- `cdr_concession_mapping_revision`, with `org_id` as the primary key, `current_revision`, `recomputed_revision`, `recomputing_revision` and `updated_at`.

It also adds a nullable `concession_mapping_revision int` to `rpt_org_planner_metric_snapshot` (`RptOrgPlannerMetricSnapshot`) and to `rpt_org_location_monthly_kpi_snapshot` (`RptOrgLocationMonthlyKpiSnapshot`). A `NULL` value reads as 0.

**Entities:** `CdrAdjustmentTypeMapping` and `CdrConcessionMappingRevision`.

**Service** `apps/api/src/services/cdr/cdrAdjustmentTypeMappingService.ts`.
- The list counts, the PUT/F16 population check and the example row all use `nettedAdjustmentSql` as their one source, so the list and the validator cannot drift.
- **`listForOrg(orgId, { includeExamples })`** is one grouped query with the role join.
- **The example SQL runs only when `includeExamples` is true.** It picks one example per type:
  - from active rows only;
  - the most recent `adjusted_at`, with ties broken by highest `adj.id`;
  - bounded in SQL with `LEFT(description, 480)`, well above 120;
  - then truncated in the service with `truncateForDisplay(text, 120)` (`packages/types/src/marketingListName.ts:48`).
- **PUT type matching and collation.**
  - Under `utf8mb4_unicode_ci`, values that differ only by case or trailing spaces are one type.
  - The PUT matches the body's `adjustmentType` against the population under that collation.
  - It stores the population's grouped spelling, so one mapping row covers the group.
  - A type outside the population returns 400 (F16).
- `upsert` and `remove` take an `EntityManager`.

**Controller** `cdrAdjustmentTypeMappingController.ts` copies the hardening of `cdrAppointmentTypeController.ts`, not the fee-mapping controller.
- Every handler calls `assertUnrestrictedNonclinical`.
- A slug from another org returns 404 through `findForOrg(p.effectiveOrgId, slug)`, with the same body as a missing slug.

**GET (R2, BH117P-3, BH117P-4).**
- Set `Cache-Control: private, no-store`.
- **When examples are allowed (BH117P-3).** "Returned only when `p.canAccessPhi === true`, the principal is not assistant-bearer, and the principal passes the same investor-origin and stakeholder-subtree predicate as the write guard, with the same operator and acting-as exemptions; otherwise `null`."
  - Extract `operationalWriteAllowed(principal): boolean` from [apps/api/src/services/authz/investorOriginWrite.ts](apps/api/src/services/authz/investorOriginWrite.ts) (lines 20–55). `assertInvestorOriginReadOnly`, `assertStakeholderSubtreeReadOnly` and `assertOperationalWriteAllowed` then call it, so the read rule and the write rule cannot drift.
  - "This only removes access, so it is not ORing with `canAccessPhi`."
  - When the gate fails, `includeExamples` is false and the description SQL is not run.
- **Access audit (BH117P-4).**
  - "When the response would carry at least one non-null example, write one PHI access audit row with `requireAuditLog(req, event, p)`, so `acting_as_user_id` comes from the principal." The action is `CDR_AUDIT_ACTIONS.adjustmentTypeMapping.sampleRead`, and the resource is the org.
  - "Details are a typed allowlist of `{ typeCount, examplesReturned }` only."
  - "No row is written when zero examples are returned."
  - "On `AuditUnavailableError`, null every example rather than return unaudited PHI." That error comes from `requireAuditLog.ts:5`.
- **Error and catch paths** log only an error code. They never log the row, the SQL params, or zod issue text that could echo a value.

**PUT and DELETE.**
- Both run inside `dataSource.transaction(em)`, in this order:
  1. the mapping write;
  2. the audit row, through a new transaction-aware `insertAuditLogRowTx(em, row)`. It reuses `buildAuditLogRowFromHttpRequest` (`AuditLogWriter.ts:91`) and the append-only guards. Details are a fixed allowlist of `adjustmentType`, `oldRole` and `newRole`;
  3. the atomic revision bump;
  4. `enqueueVcpPrecompute(em, { origin: 'concession-mapping', requestedByUserId: p.homeUserId, actingAsUserId: p.actingAsUserId, recordJobAudit: false })`. Per BH117P-5 this is "never `p.userId`, which is the impersonated target," following `locationController.ts:855-856`.
- After commit, the controller does two more things:
  - writes the request-audit `scheduled_work.enqueue` row with `{ kind, slug, attempt }`;
  - runs `reconcileOrg(orgId, { origin: 'concession-mapping', requestedByUserId: p.homeUserId, actingAsUserId: p.actingAsUserId })`.
- DELETE hard-deletes the config row, following fee mapping and R1. The audit row keeps `oldRole`.
- Investor-origin and subtree writes already get 403 from `createInvestorOriginWriteMiddleware` (`app.ts:365`). Do not add these paths to `NON_PERSISTING`.

**Wiring.**
- In [apps/api/src/routes/cdr.ts](apps/api/src/routes/cdr.ts), add GET, PUT and DELETE `/adjustment-type-mappings` next to `/fee-mappings` (lines 74–75), behind `orgAdmin` (35–38).
- In `cdrAuditActions.ts`, add `CDR_AUDIT_ACTIONS.adjustmentTypeMapping.{create,update,delete,sampleRead}`.
- Add a pin test that keeps the route off `ASSISTANT_BEARER_READ_ROUTES` (`assistantBearerRoutes.ts:4-10`) and out of every MCP tool. Today the tools are `get_practice`, `list_practices`, `list_definitions` and `get_definition`, defined at `tools.ts:22-46`.

**api-client.** Add `listAdjustmentTypeMappings`, `putAdjustmentTypeMapping` and `deleteAdjustmentTypeMapping`, each taking `xOrgContext`, to [packages/api-client/src/cdr.ts](packages/api-client/src/cdr.ts).

## 4. Queue merge: take-incoming rule on pre-update values (P117-B1, BH117P-1, AC-5 (xi))

**Rule (copied from R8, Reconciler).** "The merge makes one take-incoming decision on the pre-update row: take the incoming origin, requester and acting-as together when the row has no requester, or when the row's origin is `concession-mapping` or `concession-mapping-reconcile` and the incoming origin is `operator`, `timezone-save` or `operator-follow-on`. Otherwise keep all three columns."

That rule also means:
- "An incoming `concession-mapping` never displaces a precompute origin."
- "A system reconcile enqueue (no requester) never displaces a user."
- "The requester is never taken from the mapping audit row."
- No new enqueue kind is added.

**How the decision stays on pre-update values.** Today's statement (`scheduledWorkQueue.ts:221-242`) cannot carry this rule. MySQL evaluates `ON DUPLICATE KEY UPDATE` left to right, so whichever of `origin` or `requested_by_user_id` is assigned first changes the other's input. A naive edit could leave a mixed tuple, such as an operator origin with the editor's acting-as.

For `vcp.precompute` only, `insertScheduledWork` instead runs these steps on one connection, in one transaction:
1. **Insert or touch.** `INSERT … ON DUPLICATE KEY UPDATE` assigns only `payload_json`, `attempt` and `available_at`. The three tuple columns are not in the update list, so an existing row keeps its pre-update tuple. On InnoDB this statement also takes the row's exclusive lock until commit, which keeps today's "two API tasks cannot both insert" property.
2. **Locked read.** `SELECT id, slug, origin, requested_by_user_id, acting_as_user_id … WHERE org_id = ? AND kind = 'vcp.precompute' AND status = 'pending' FOR UPDATE` reads the pre-update tuple.
3. **Decide.** If the row was just inserted (its slug is the generated slug), the tuple is already the incoming one. Otherwise a pure function, `takeIncomingPrecomputeTuple(pending, incoming): boolean`, decides from the pre-update values only.
4. **Write the tuple.** When the function returns true, one `UPDATE … SET origin = ?, requested_by_user_id = ?, acting_as_user_id = ? WHERE id = ?` writes all three columns together.

**Transaction handling.**
- When the caller passes an `EntityManager` (the mapping transaction, or `locationController.ts:847`), the steps run on that manager.
- When the caller passes a `DataSource`, `enqueueVcpPrecompute` opens its own transaction.
- `WorkDb` gains a narrow `transaction` capability for that case.
- Other kinds and the `attempt_limit` branch keep today's statement unchanged.

**Tests.**
- **Unit merge matrix** over `takeIncomingPrecomputeTuple`. Every (pending origin, incoming origin) pair across the five origins, plus a pending row with no requester. Each case asserts all three columns. It includes a `concession-mapping` row with acting-as set, followed by an `operator` merge: the result is the operator tuple, and acting-as is `null`.
- **Integration merge matrix** against MySQL. The same pairs go through `enqueueVcpPrecompute`, and each case asserts the stored row. The operator-after-mapping case then runs `recheckVcpPrecomputeRequester` and expects `ok`.
- **AC-5 (xi).** A `timezone-save` or `operator` precompute merged into a pending `concession-mapping` row (editor as requester) still rebuilds cohorts and hours, and the concession rebuild still runs. A pending `concession-mapping-reconcile` row, which has no requester, takes the incoming tuple.

## 5. Revision, reconciler and rebuild (R8, AC-5, AC-9)

**`apps/api/src/services/vcp/concessionMappingRevision.ts`** provides:
- `readRevision`;
- `bumpRevision(em)`;
- `isDirty`;
- `markRecomputing`;
- `markRecomputed(revision)`, which sets `recomputed_revision = GREATEST(recomputed_revision, ?)` so it never moves backwards;
- `listDirtyOrgs`;
- `reconcileOrg(orgId, { origin, requestedByUserId, actingAsUserId })`, which takes an explicit origin and requester;
- `reconcileAll()`, which only the nightly job entrypoint calls, with origin `concession-mapping-reconcile` and no requester.

**Origins and recheck (BH117P-5, BH117P-6).**
- Add `concession-mapping` and `concession-mapping-reconcile` to `VCP_PRECOMPUTE_ORIGINS` (`scheduledWorkQueue.ts:102`).
- **`concession-mapping` recheck** is its own branch in `recheckVcpPrecomputeRequester`, ahead of the generic fall-through at `vcpPrecomputeAccess.ts:69-73`, which checks only membership and scope.
  - It builds the principal for the target org, as `practiceAccess` does at `:20-29`.
  - It requires `resolveEffectiveFeatures` plus `isGrantedInAccess` to grant `org-admin.users.manage` or `org-admin.locations.manage`. These are the same checks behind `requireAnyFeature` in `featureGuards.ts:57`. An operator passes only through their own grant, per ADR-0004.
  - It requires unrestricted non-clinical scope.
  - Acting-as follows the existing branch at `:59-67`.
  - "A cross-org editor who is not an operator and not a member is refused as `requester_not_member` and recovered by the nightly reconciler."
- **`concession-mapping-reconcile`** is the only origin allowed with `requested_by_user_id IS NULL`.
  - It is refused if the row carries a requester or acting-as.
  - It is refused if the payload has any key.
  - It does nothing for an inactive or clean org.
  - It never calls `precomputeAllOrgs`.
- **`concession-mapping` with no requester** is still refused `no_requester` (`scheduledWorkHandlers.ts:138-141`), as is every other origin.
- **Pins in `vcpPrecomputeCallSites.test.ts`:**
  - the origin list (`:27`);
  - `enqueueVcpPrecompute(` callers (`:30-42`), which now allow the mapping controller and `concessionMappingRevision.ts`;
  - the `'concession-mapping-reconcile'` literal, allowed only in `scheduledWorkQueue.ts`, `concessionMappingRevision.ts`, `scheduledWorkHandlers.ts` and the job entrypoint;
  - the `reconcileAll` import, allowed only in the job entrypoint.

**`runVcpPrecompute` dispatch.**
- **`concession-mapping` and `concession-mapping-reconcile`:** skip `precomputeAllOrgs`, then run `rebuildConcessionHistory` if the org is dirty. Thanks to the section 4 rule, a precompute request never stays behind a mapping origin, so no cohort or hours work is dropped.
- **`operator`, `timezone-save` and `operator-follow-on`:** do today's work, then run `rebuildConcessionHistory` if the marker is dirty. The marker decides this, not the origin (N-R2-4, AC-5 (x)).

**Shared lock lifecycle (P117-B3, BH117P-2).** Extract the lease logic at `runGuardedCohortRecompute.ts:189-254` and `:330-335` once, into `apps/api/src/services/rpt/cohortRecomputeLease.ts` as `withCohortRecomputeLease(...)`.
- It acquires with `COHORT_RECOMPUTE_RUNNING_TTL_MS` (5 minutes, `cohortRecomputeClock.ts:7`), as the guarded path does at `:192-197`. It does not use the default acquire, which is the 45-minute pending TTL at `:4`.
- It renews immediately and keeps a 60-second renew timer (`COHORT_RECOMPUTE_LOCK_RENEW_MS`). The timer sets a lost flag when a renew returns false, or when renews keep throwing for longer than `COHORT_RECOMPUTE_RENEW_LOST_AFTER_MS`.
- It exposes one `throwIfStopped` that combines the queue lease and the lost flag, plus the fence `{ holder }`.
- It releases only this holder's row, in `finally`.

`runGuardedCohortRecompute` is refactored to use the helper, with no behavior change; its existing tests are the regression check. The rebuild uses the same helper. It never calls `runGuardedCohortRecompute` or `precomputeAllOrgs`, and no mode flag is added (F7).

**`apps/api/src/services/vcp/concessionMappingRebuild.ts`**, `rebuildConcessionHistory(...)`:
1. **Lease.** Take the lease through `withCohortRecomputeLease`. If the lock is held, write a skip row through `writeCohortSkip` and return `{ rewrote: false, reason: 'lock_held' }`. The marker stays dirty (B2-117a, AC-5 (viii)).
2. **Own run slug.** Mint the rebuild's own `runSlug` and record the queue item's slug as `receiptSlug`. The completion audit is deduplicated by `runSlug` (`cohortRecomputeAudit.ts:181-190`), and the guarded path uses the queue slug as its `runSlug`. In a merged job, sharing that slug would make the rebuild's completion row look "already present".
3. **Intent audit.** Write the intent row through `writeCohortIntentJob`, with `revision` added to `PAIRED_KEYS`.
   - For the reconcile origin, the identity is `systemAuditIdentity(orgId, 'concession-mapping-reconciler:<env>', null, null)`.
   - For other origins, it is the requester, plus acting-as.
   - Add the unattended-actor guard from `writeCohortSkip` (`:157-160`) to `writeCohortIntentJob` and `writeCohortCompletion`, so a paired row with a null actor and no `systemActor` throws (BH117P-6).
4. **Read the revision once.** Read `current_revision` once, before the first breakdown or role query, then set `recomputing_revision`.
5. **Every stored month (P117-B2, BH117P-7).** Run from the org's oldest stored KPI-history month through the last closed month. "The 84-month cap limits only how far back a backfill creates new months; it never blocks a refresh of an existing row."
   - Take `from` from the stored-rows minimum that `earliestStoredByLocation` uses (`kpiHistoryWindow.ts:59-78`); extract that query rather than copying it.
   - Call `writeMonthlyKpiHistory(dataSource, orgId, from, to, holder, throwIfStopped, versions, { mappingRevision })`. The writer already applies the cap floor only to creating new location rows (`writeMonthlyKpiHistory.ts:146-147`). Stored rows below the floor are rewritten.
   - Count every month rewritten.
6. **Planner snapshot.** Call `writeOrgPlannerMetricSnapshot(dataSource, orgId, now, throwIfStopped, { holder }, { mappingRevision })`. The fence is optional in existing code (`vcpPlannerMetricSnapshot.ts:113-131`) and **mandatory on this path**, so a stale run cannot overwrite a newer holder's rows after the marker is clean. The rebuild passes it every time, and a unit test fails if it is omitted.
7. **Completion.** Write the completion row through `writeCohortCompletionIfAbsent` with the rebuild's `runSlug` and `{ revision, snapshotRows }`. The result is `rewrote: true` only when:
   - the completion write returns true; and
   - the months rewritten equal every stored month from the org's oldest stored month through the last closed month.

   Then call `markRecomputed(revision)`.
   - A `CohortFenceLostError`, a lost queue lease, or a failed or deduplicated completion write returns `rewrote: false` and writes a failed completion row where possible.
   - If `current_revision` moved during the run, the marker stays dirty and the reconciler queues again (AC-5 (ii), AC-9).

**Revision stamping.**
- Both writers take an explicit `mappingRevision` and stamp it on every row they write, including the `-1` practice slice.
- `runGuardedCohortRecompute` reads the revision once, before its snapshot and history gather, and passes it down.
- The guarded path never calls `markRecomputed`, because it covers only the trailing or stale window.
- Update `snapshotWriterCallSite.test.ts` (`:18-40`) to allow `concessionMappingRebuild.ts`.

**Nightly reconciler.** The precompute job entrypoint (`apps/api/src/jobs/precompute/run.ts`, or a sibling entry) calls `reconcileAll()`.
- It enqueues the `-reconcile` origin for each dirty org.
- It logs a count of orgs still dirty more than 24 hours after their last edit (org ids only, no PHI). That log line is the failure signal in decision 2.

**Scope (C1, copied from R8).** "The run rewrites whole stored rows at the new revision. Only mapping-dependent history cells are pending-gated: the four buckets and `datapoint.price-concession`. Net revenue, ATP, fees and other KPIs are not pending-gated and stay served during the run. A mapping edit never moves a net by itself, but the refresh recalculates every field from current source data, so an older stored month can also pick up later source-data corrections (late invoices, deactivations, remaps). That is intended: one consistent meaning for every stored number across reporting surfaces. Forward-only meaning changes are out of scope for this effort." Patient-cohort months and hours are not rebuilt.

**Read side.**
- **KPI history.** `kpiHistoryReadService.ts` compares each row's revision with the org's current revision.
  - On a mismatch, only the bucket fields and `datapoint.price-concession` get `concession_mapping_recompute_pending`.
  - A group or org cell is pending if any included practice is stale. It is never pooled over the fresh subset.
  - Stored nets at revision r stay served.
  - Mapping-dependent cells are never a mix of r and r+1 within one response.
- **Planner snapshot (C3, decision 3).** A revision mismatch is a whole-snapshot miss, with a new miss reason `mappingRevisionMismatch`, served from the live path under the new mapping. Tests must not assert that live nets equal the stored nets at r, because live also picks up source corrections.

## 6. Web (R4, R7)

**Mapping screen.** `apps/web/src/components/adjustment-type-mappings/AdjustmentTypeMappingAdmin.tsx` stays at or under 300 lines, with the table and summary split out.
- It covers loading, empty and error states.
- It shows a prominent Other / unmapped summary with `otherTypeCount`.
- It renders the example as plain text.
- It shows "Recalculating history…" while `currentRevision !== recomputedRevision`.

**Hook** `useCdrAdjustmentTypeMappings`:
- the query key includes the org;
- there is no persister;
- `refetchInterval` is set only while the two revisions differ;
- a mutation invalidates the mapping list, the org's KPI-history queries and the planner-actuals query.

**Routing and nav.**
- Routes `/adjustment-type-mappings` and `/admin/orgs/:slug/adjustment-type-mappings` go in `App.tsx`, inside the same `RequireAnyFeatureLayout`.
- Nav entries go after "TPA fee mappings" in `navRegistry.tsx`, `buildFeatureNavGroups.ts` and `buildOrgDetailNav.tsx`.
- Add rows to `featureRouteGuards.test.ts`.
- Add a smoke test.

**KPI history.** Add an "Adjustments breakdown" section beneath the Revenue group in `apps/web/src/routes/kpi-history/`.
- It has five sub-headed blocks: Revenue (also used by revenue per hour), ATP, Private ATP, TPA fitting fee and TPA add-on.
- Each block has four rows, one cell per month.
- Pending cells use `KPI_BLANK_COPY`.
- The legend shows `otherTypeCount` and explains each bucket.

**VCP planner.**
- `ArchimedesHelpPane.tsx` shows the window breakdowns from `VcpPlannerActualsResponse.breakdowns`.
- The revenue trend tooltip in `archimedesTrends.ts` (`:207-217`) shows **per-month** buckets from the new fields on each `revenueMonthlySeries` point.
- Both the snapshot path and the live path fill these fields.

**Agent surface (C2).** "AC-4's agent-payload clause applies once a KPI-value MCP tool exists (QVR-115 follow-up), and that tool must carry the breakdown; for v1, published definitions describe the four buckets." The history and planner UI still show Other. No mapping, breakdown or example route goes to MCP or to `ASSISTANT_BEARER_READ_ROUTES`.

## 7. Sanitize, seed and docs (R9, AC-7)

**Sanitize.** In `infra/ops/sanitize/classification-map.yaml`:
- add v5-shape entries for every column of both new tables and the two new snapshot columns;
- bump `map_version`.

**Seed.** In `apps/api/src/db/sampleData/seed.ts`:
- add synthetic `cdr_adjustment` rows with types `SAMPLE_ADJ_TYPE_A`, `SAMPLE_ADJ_TYPE_B` and `SAMPLE_ADJ_TYPE_C`, and obviously synthetic descriptions;
- add one deactivated row and one typeless row;
- map two types, and leave one unmapped with a nonzero amount.

**Docs.**
- **Operator doc** `docs/adjustment-type-mapping-operations.md`, registered in `apps/api/src/operatorDocs/manifest.ts`. Per R9 it covers:
  - who maps;
  - that mapping is optional, only a person maps, and nothing is pre-filled;
  - what each role does;
  - "that saving changes the breakdown, that only the breakdown goes pending, and that the history refresh rewrites every stored month from current source data, so older months can also pick up later source-data corrections; net figures are not pending-gated";
  - that the screen may show a sample description under the R2 rules.
- **Concession text** to update:
  - `docs/vcp-planner-data-and-attribution.md` (lines 103 and 483–487);
  - `docs/financial-month-to-date-architecture.md` (227–231);
  - `docs/metric-definitions.md` (233–245);
  - the kpi-history docs.
- **Route rows:** add to `docs/dev/access-control-audit.md` (`:810`) and to `docs/persona-capabilities.md`.
- **R0 entry:** add decision 2 to the accepted tradeoff register in `docs/dev/engineering-standards.md` (R0.5, `:63`).
- Run `pnpm updocs`.

**Merge-time note.** Draft PR 87 already uses migrations `…123` to `…125` and `map_version: 7`. Whichever PR lands second renumbers its migrations and bumps `map_version` again.

## Tests (the `tests-ac` todo)

**AC-1 (CRUD and audit).**
- PUT creates, then PUT changes the role, then DELETE removes. Each writes one audit row with the right action, `resourceType`, mapping id, and old and new role. Detail keys are exactly `adjustmentType`, `oldRole` and `newRole`.
- PUT of a type outside the R2 netting population returns 400, and so does a typeless or whitespace type.
- A failing audit insert leaves no mapping change and no revision bump.
- After commit, a `scheduled_work.enqueue` request-audit row names the queued work.
- The list shows the counts and amounts, `otherTypeCount` and both revisions.

**AC-2 (org isolation).**
- Two orgs share a type. Org A's mapping never affects org B's list or buckets.
- A slug from org B used in org A's context returns 404, with the same body as a missing slug.
- An ungranted `x-org-context` returns 403.
- A caller without the feature returns 403.
- A caller limited to operating units gets 403 on GET, PUT and DELETE.
- Investor-origin or subtree PUT and DELETE return 403 with no mapping, audit or revision change.
- **BH117P-3:** an investor-home admin reached through a portfolio or holding edge (`canAccessPhi` may be true, no `stakeholderEntry`) gets GET 200 with the type list and totals and every example `null`. The description SQL is not run, which the test asserts by spying on the query.

**AC-3 (netting cases).** These all reduce `vcp.revenue-*`, `vcp.atp`, `vcp.private-atp`, `vcp.tpa-fit-fee`, `vcp.tpa-add-on` and `vcp.revenue-per-hour`, and each lands in its own bucket:
- a mapped `price_concession`, a mapped `write_off` and a mapped `negotiated_rate`;
- an unmapped type and a typeless row, both in Other.

The remaining cases:
- **Revenue identity.** The four revenue buckets sum to gross minus net for `vcp.revenue-cents`. The identity is **checked in cents** (F18). Revenue per hour reuses the revenue-cents buckets.
- **F17.** Average and fee buckets equal the adjustment cents that figure's numerator nets on the remaining pool. They are not asserted equal to gross minus net. One case posts an adjustment outside the fee window, and one uses a no-line fee adjustment with its allocated share.
- **AC-10 drop.** An adjustment on an invoice or fee line dropped by AC-10 is absent from that figure's breakdown, and still present in the revenue breakdown.
- **F15.** A line-linked adjustment on a deactivated line still reduces revenue and ATP when the invoice has another active line, and does not reduce TPA fees.
- **Excluded rows.** A deactivated adjustment, an invoice-less one, one on a draft invoice, one on a canceled invoice, and one on an invoice with no active line are in no bucket and reduce no net.
- **Location** follows the invoice.
- **`financial.invoiced` and `financial.delivered`** are unchanged.
- **Buckets** are not asserted equal to `financial.adjustments`.
- **Catalog graph:** the net KPIs reach the netted-adjustment datapoint and `datapoint.price-concession`, and do not reach `datapoint.adjustment`.

**AC-4 (unmapped is Other).**
- An unmapped nonzero type is netted as Other, with no notice, in the history and planner UI.
- A typeless row is in Other and in `noTypeCount`.
- Mapping the unmapped type moves its amount into the named bucket after recompute.
- An all-zero unmapped type adds $0.

**AC-5 (recompute).** Seed history at revision r, including **a stored month older than 84 months**, then change a mapping. Assert:
- revision r+1;
- that the older-than-84-month row is rewritten at r+1;
- one queued run takes the shared lease, fence and paired audit;
- buckets and `datapoint.price-concession` are pending until done, then at r+1;
- stored history nets at r stay served;
- no read mid-run mixes r and r+1;
- a planner snapshot mismatch is a whole-snapshot miss served live.

Also:
- **(i)** With the lock held at edit time, PUT returns 200, the marker stays dirty, and the reconciler queues later.
- **(ii)** Two edits during one run produce another run, and the marker ends at the final revision.
- **(iii-a)** A failed enqueue inside the transaction rolls back the edit and the bump.
- **(iii-b)** A failed, refused or merged job is recovered by the reconciler.
- **(iv)** A failed run leaves the marker unchanged.
- **(v)** A group cell with one stale practice is stale.
- **(vi)** The live planner path is not asserted equal to the stored nets.
- **(vii)** The rebuild writes only `RptOrgPlannerMetricSnapshot` and `RptOrgLocationMonthlyKpiSnapshot`. It makes no cohort-month or hours writes and no call to `runGuardedCohortRecompute` or `precomputeAllOrgs`.
- **(viii)** The lock is held at pickup: the job may report `completed`, the marker does not advance, and a later pass completes it.
- **(ix)** The reconcile origin:
  - a reconcile job with no requester runs, audited as system (null actor, system audit org, target org as effective org, `systemActor` present);
  - `concession-mapping` with no requester is refused `no_requester`, as is every other origin;
  - a reconcile job with any payload key is refused;
  - a reconcile job for an inactive or clean org does nothing;
  - a reconcile job that carries a requester or acting-as is refused;
  - a reconcile job never calls `precomputeAllOrgs`;
  - a call-site test fails if a controller or route enqueues `-reconcile` or imports `reconcileAll`;
  - a paired row with a null actor and no `systemActor` throws.
- **(x)** An edit merged into a pending `operator` job still rebuilds.
- **(xi)** Section 4's merge matrix and the cohort and hours case.
- **(xii)** After the run, rewritten rows reflect current source data: a corrected source row changes a stored net at r+1.
- **Fence loss.** Drop the lock mid-run. `recomputed_revision` does not advance, no row written by a newer holder is overwritten, and a later pass converges.
- **Snapshot fence.** A unit test fails if the rebuild calls the snapshot writer without a fence.

**AC-6 (catalog).** Covered by section 1's test list: the hash baseline at `DEFINITION_VERSION = 3`, and the carriers name the new fragments.

**AC-7 (sanitize).** The `sanitize-integration` job passes. Removing any new entry fails it with `unmapped table` or `unmapped column`.

**AC-8 (PHI examples).**
- A single-patient example is returned to a `canAccessPhi` caller.
- At most one example is returned per type, chosen by the most recent `adjusted_at`, then highest id.
- Truncation boundary tests at 120 and 121 graphemes include a multi-code-point grapheme, and the SQL bound is 480.
- A real stakeholder-path editor through `x-org-context` gets every example `null`, and the description SQL is not run.
- Exactly one `requireAuditLog` access row holds counts only.
- No access row is written when zero examples are returned.
- An impersonated read sets `acting_as_user_id`.
- A non-PHI caller gets no access row.
- `AuditUnavailableError` nulls every example.
- Example text never appears in:
  - server logs, including catch paths, which must not log the row or SQL params;
  - error bodies and zod messages;
  - mapping or request audit;
  - snapshots, KPI history and breakdowns;
  - agent and MCP payloads, exports, docs and persisted browser storage.
- The route is pinned off the bearer allowlist and MCP, and bearer principals get no examples.
- The response carries `Cache-Control: private, no-store`.
- The query key includes the org.

**AC-9 (mid-run edit).**
- Every row a run writes is stamped with the revision it read at start.
- Its buckets read as stale against r+1, and its nets stay served.
- The reconciler ends the org at r+1.

**AC-10.**
- A full write-off drops the invoice from ATP and drops the fee line from the fee counts.
- A positive adjustment raises net.
- Invoiced and Delivered still count the invoice.

## Rollout impact

- **Every org's numbers change on deploy.** Planner revenue, ATP and fees move from gross to net of every live sale-attached adjustment, even with nothing mapped. Stored history also picks up any source corrections when it is rewritten (C1). The operator doc and the release note say so.
- **The first nightly run after deploy is heavy.** The `DEFINITION_VERSION` bump also moves `PATIENT_COHORT_COMPUTATION_VERSION`, which is defined as equal to it. Together with the two computation-version bumps, that means:
  - cohorts are recomputed;
  - every stored KPI-history month is rebuilt, with no cap on a version bump (`kpiHistoryWindow.ts:6`);
  - every planner snapshot misses and is served live until it is rewritten.

## Build order and verification

1. Types and definitions; run `pnpm --filter @quiver/definitions test`.
2. Metrics SQL and primitives; run the API unit tests and `tests/integration/vcp`.
3. Queue merge (section 4); run the merge-matrix unit and integration tests.
4. Lease extraction; the `runGuardedCohortRecompute` tests must still pass unchanged.
5. Migration, entities and mapping API; run the route tests.
6. Revision, rebuild and reconciler; run the AC-5 and AC-9 integration tests and the call-site pins.
7. Web; run the `apps/web` tests.
8. Sanitize, seed and docs; run the `sanitize-integration` job and `pnpm updocs`.

Run `pnpm typecheck` and `pnpm lint` after each step.

## Plan decisions for Bob and Blackhat to check

1. **`otherTypeCount` (C4, accepted on the card).** It is an org-level current count, returned with the mapping list and legend, and not stored in primitives.
2. **The rebuild rewrites whole rows through the existing writers.** This is an R0 tradeoff, recorded in the register.
   - **Cost:** one full gather of every stored month per mapping edit, coalesced per org by the queue.
   - **Revisit trigger:** a single org's rebuild runs longer than 30 minutes, an org is edited more than a few times a day, or nightly capacity is exceeded.
   - **How a failure shows up:** an org stays dirty (`current_revision ≠ recomputed_revision`) after a nightly pass, in the reconciler's dirty-org log line. Its history buckets also stay pending on screen.
3. **Planner mismatch (C3, accepted on the card).** A planner snapshot revision mismatch is a whole-snapshot miss, served live. Stored KPI-history nets at r stay served. Live may differ from stored values because it picks up source corrections.
4. **Every stored month (Mark, 2026-11-09 4:51 PM CT, folded into R8 and AC-5).** The 84-month cap limits only the creation of new months. It never limits a refresh.
5. **Merge mechanism (for Blackhat).** The take-incoming decision is a locked read followed by one three-column update in the same transaction, rather than a single `ON DUPLICATE KEY UPDATE`. The left-to-right evaluation of that clause cannot carry a decision that reads both origin and requester.

## Done-bar mapping

1. **Slugs:** the mapping slug.
2. **Guards:** `orgAdmin`, non-clinical scope, and example gating on `canAccessPhi`, not-bearer and `operationalWriteAllowed`.
3. **api-client:** three mapping methods, plus planner-actuals breakdown fields.
4. **UI:** the mapping screen, the history section, the planner help and the tooltip. The agent surface is definitions-only per C2.
5. **Docs:** the operator doc and concession text, with `updocs` run.
6. **Audit:** the PHI access audit through `requireAuditLog`, and mapping audits in the transaction.
7. **Tests:** the Tests section above, including the denial cases in AC-2 and AC-8.
