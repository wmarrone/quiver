---
name: QVR-36 soft-delete
overview: Phase 1 soft-deletes every org-relationship context and stops readers from walking a deactivated org. The org-deactivation cascade waits on a Blackhat/LeBron ruling about clinical BA edges. Reactivation, the backfill, and where backfill counts are stored stay held.
todos:
  - id: save-plan
    content: Save this plan to quiver/.cursor/plans/qvr-36_org_relationship_soft_delete.plan.md and stop before product code.
    status: pending
  - id: phase1-r1-r3
    content: "Phase 1: soft-delete every relationship context. Hold the org cascade until Blackhat and LeBron rule on the last-BA gap. Beyond-draft create 400 stays strikable."
    status: pending
  - id: phase1-readers
    content: "Phase 1: stop CrossOrgAccessResolver, master-data scope, clinical BA loader, holding cycle, and VCP rollup from walking a deactivated org. Org-network and the shared scenario cycle query are beyond the draft and strikable."
    status: pending
  - id: phase1-tests-docs
    content: "Phase 1: T1, T2, T7, T8, and T3/T4 only after the BA ruling. Update the identity docs and todo lines 85 and 88, then pnpm updocs."
    status: pending
  - id: phase2-hold
    content: "Phase 2: T5 after Mark. Migration 1745645100126 uses a context-free update plus a failing post-check. Backfill count storage waits on Blackhat and LeBron."
    status: pending
isProject: false
---

# QVR-36 org relationship soft-delete

This file is the plan. On accept, save it to [quiver/.cursor/plans/qvr-36_org_relationship_soft_delete.plan.md](quiver/.cursor/plans/qvr-36_org_relationship_soft_delete.plan.md) and stop. Do not change product code until a later build request.

Card: QVR-36. Parent QVR-34. Requirements are a draft LeBron has not reviewed. R4 (edges stay off on reactivation) is still pending Mark. Rechecked on `feat/agent-operable-quiver` at `a006d3ded1b7`. Bob reviewed master `a4a968d7`; line numbers below are the branch tip.

Invariant: no active `org_relationship` may have a deactivated source or target, and no reader may grant access by walking through a deactivated org. Active-edge BA and stakeholder PHI rules stay as they are. The live `ORG_DEACTIVATED` audit records edge counts only.

## Review fold-ins

Four items from plan review. The first two are open rulings. The last two are plan changes.

- **Last-BA gap, pending Blackhat and LeBron.** Org cascade can leave an active clinical support service with zero BA edges. The relationship `DELETE` path already returns 400 for that. This plan does not pick a fix. R3 does not merge until they do. See "Pending: last BA edge on cascade" below.
- **Backfill counts, pending Blackhat and LeBron.** They asked for counts in the audit details. A migration has no operator principal, and a console log is not a record. Confirm one of the two durable options below. R5's migration vehicle is already decided; only the count record is open.
- **Beyond the draft.** Three additions are in this plan and were not in the requirements. Each can be struck without moving R4 or R5. See "Beyond the draft" below.
- **Backfill coverage.** The update is context-free, then `up()` fails if any active edge on a deactivated org remains.

```mermaid
flowchart TD
  saveOrg[Set org.deactivated_at]
  prune[Prune group memberships]
  edges[Soft-delete incident edges]
  audit[ORG_DEACTIVATED counts]
  saveOrg --> prune --> edges --> audit
```

## Resolved open items

**R2. The active-row uniqueness already covers every context. No migration.**

MySQL has no partial `WHERE deactivated_at IS NULL` index. [1745644800002-PracticeOwnershipAndHipaa.ts](apps/api/src/migrations/1745644800002-PracticeOwnershipAndHipaa.ts) lines 22–48 use generated columns:

- `active_flag` is `1` when `deactivated_at` is null, else null. `UQ_org_rel_source_target_context_active` is unique on `(source_org_id, target_org_id, context, active_flag)`. The key has no context filter, so portfolio, holding, support_service, and stakeholder all share it. Many deactivated copies are allowed because MySQL unique keys allow multiple nulls.
- `UQ_org_rel_owner_active_target` is the extra portfolio-only rule: one active portfolio parent per target.

[OrgRelationship.ts](apps/api/src/entities/OrgRelationship.ts) lines 15–19 declare only non-unique indexes. The entity comment at line 16 matches the generated column. [entity.integration.test.ts](apps/api/src/__tests__/entities/entity.integration.test.ts) lines 67–99 already prove a second active row is rejected and a soft-deleted row allows a new active row, for context `0` only. T2 extends that to one non-portfolio context.

This does not close the read-then-write race on [todo.md](todo.md) line 89. The owner unique key already turns a concurrent second parent into a duplicate-key 409. The draft leaves that race out of scope. Leave line 89 unchecked.

**R5 vehicle. Ship a TypeORM migration, not a one-off script.** Held for Phase 2. The count record is a separate ruling, below.

- Next file: `apps/api/src/migrations/1745645100126-SoftDeleteEdgesOfDeactivatedOrgs.ts`, registered after `AssistantDeactivateToken1745645100125` in [data-source.ts](apps/api/src/db/data-source.ts).
- `up()` is raw SQL with the same predicate as the R3 helper: an active edge (`deactivated_at IS NULL`) whose source or target org is deactivated. No context filter. Sequence:
  1. `SELECT context, COUNT(*)` and `COUNT(DISTINCT org id)` for rows that match, so unknown and retired codes are in the count.
  2. One `UPDATE` for every matching row.
  3. `SELECT COUNT(*)` of rows that still match. If that count is not 0, throw and roll the migration back.
- A second run changes nothing, and the post-check still returns 0.
- `down()` is a no-op. A revert cannot tell an operator soft-delete from a cascade soft-delete. Same stance as [1745645100068-RetireFranchiseAndBuyingGroup.ts](apps/api/src/migrations/1745645100068-RetireFranchiseAndBuyingGroup.ts) lines 36–38.
- A `scripts/` command is the wrong tool. Existing one-offs (`scripts/cdr/cleanup-kb-measure-duplicates.ts`) are manual `--apply` repairs. A missed run would leave stale active edges in every environment. [scripts/migration-lint.ts](scripts/migration-lint.ts) allows this `UPDATE` (it rejects `DROP`, `RENAME`, and `TRUNCATE`, not data updates).

**R5 counts. Pending Blackhat and LeBron.** They asked for counts in the audit details. The draft allows an audit row or a migration record. `console.info` is neither: the deploy log rotates, and T6's assertion is not a production record. This plan does not treat a console log as acceptable.

The constraint from migration 0068 lines 13–16 still holds. `actor_org_id` is required. `ORG_DEACTIVATED` and `RELATIONSHIP_DELETED` mean an operator principal. A migration has no operator, so those two action names stay unused here. The live cascade is different: an operator calls `DELETE /api/orgs/:slug`, and that request already writes `ORG_DEACTIVATED` with counts.

Confirm one:

- **Audit row (meets the ask).** One `audit_log` insert, action `ORG_RELATIONSHIP_EDGE_BACKFILL`, `actor_user_id` null, `actor_org_id` the platform org looked up by type. `details` is `{ edgesByContext, orgsTouched }`. Keys in `edgesByContext` are the context codes that moved, including any code outside `0`, `2`, `6`, and `7`. No edge id, slug, metadata, or `isHipaaBa`. This is a new action, so the row does not claim an operator deactivated an org.
- **Migration record only.** The `typeorm_migrations` row is the record. Counts are not queryable after the migration process exits. Choose this only when an audit row is ruled out.

The audit-row option is the one that matches the review. Do not build the insert until they confirm. If they reject it, the migration still runs and stores no `audit_log` row.

## Conflicts to leave visible

- **Bob's line numbers moved.** Incident edge load is [CrossOrgAccessResolver.ts](apps/api/src/services/authz/CrossOrgAccessResolver.ts) lines 92–97 (Bob ~87–95). The hop is enqueued at lines 153–158 (Bob ~154–159) with no org lookup. The final target is already rejected at lines 64–68. Platform admins never walk edges (`platformGrant`, lines 180–184).
- **`remove` is split today.** [orgRelationshipController.ts](apps/api/src/controllers/orgRelationshipController.ts) lines 546–550 soft-delete portfolio and `repo.remove` every other context. `RELATIONSHIP_DELETED` (lines 558–566) already stores `relToResponse` plus prune counts. R1 says that event stays. Leave that snapshot in place. The live cascade adds counts on `ORG_DEACTIVATED`. The backfill's count record is the open ruling above.
- **Deactivate does not touch edges.** [orgController.ts](apps/api/src/controllers/orgController.ts) lines 590–594 set `org.deactivated_at` and prune memberships. Audit details today are `{ slug, removedUnits, removedLocations }` (lines 599–607).
- **Reactivate already leaves edges alone.** `PATCH` with `deactivatedAt: null` is lines 386–388, saved at lines 497–519, audited as `ORG_UPDATED`. Phase 1 must not edit that branch.
- **Prune walks the edges R3 will soft-delete.** [groupMembershipCascade.ts](apps/api/src/services/operational/groupMembershipCascade.ts) `upstreamPracticeGroupOrgIds` (lines 34–50) needs incoming portfolio and holding edges still active. `resolveOpsScope` then drops the org because `deactivated_at` is set. Soft-delete edges only after that prune, inside the same transaction. Soft-deleting first skips the upstream groups and the membership prune regresses.
- **Auto-restore is not a one-line swap.** There is no column for why an edge was deactivated. Clearing every `deactivated_at` on reactivate would also restore edges an operator removed while the org was active. That warning lives only in the Phase 2 R4 section.
- **Docs the draft does not name are wrong once R1 lands.** Update them in Phase 1 and run `pnpm updocs`. Do not hand-edit `apps/api/content/operator-docs/`. Manifest entries: `org-multi-capacity-and-lifecycle`, `identity-and-auth-architecture`, `identity-and-auth-operations`.
- **§2.4 says the triple is unique.** [identity-and-auth-architecture.md](docs/identity-and-auth-architecture.md) line 148. The old unique key was dropped in migration 0002. Say one active row per triple.

## Pending: last BA edge on cascade

Blackhat and LeBron rule on this before R3 merges. R1, R2, and R6 do not wait on it.

Today `remove` calls `checkSupportServiceClinicalBa` and returns 400 when the delete would leave a clinical support service with no BA edge ([orgRelationshipController.ts](apps/api/src/controllers/orgRelationshipController.ts) lines 512–535). The row stays active. Org deactivate does not call that check. Once the cascade soft-deletes every incident edge, two cases appear:

- Deactivating a client practice soft-deletes the support-service edge and leaves the support service active. If that was its last BA edge, the clinical support service now has zero BA edges. Relationship `DELETE` would have returned 400 for the same edge.
- Deactivating the support-service org itself soft-deletes its outgoing edges and deactivates that org. The clinical-BA rule applies to an active support service, so this case does not leave a different active org in violation. Include it in the ruling anyway so the two cases stay explicit.

The type-change comment at [orgController.ts](apps/api/src/controllers/orgController.ts) lines 482–484 already lets a violating org stay patchable so the clinical grant can be cleared. That is context, not a decision.

Pick one. The choice is a single step at the start of `runOrgDeactivation`. Nothing else in the plan changes with it.

- **Allow.** The cascade soft-deletes the edges. An active clinical support service may be left with zero BA edges. Relationship `DELETE` still returns 400. T8 stays on that delete path and on feature grant. Add a cascade test that records the stranded support service and asserts the deactivation still commits.
- **Refuse.** Before any write, if the cascade would leave any still-active clinical support service with zero BA edges, return 400 with the existing BA message and commit nothing (org, edges, memberships). Deactivating the support-service org itself is allowed under this option, because that org does not stay active. Add a test that the client-practice deactivation returns 400 and the BA edge stays active.

Do not turn clinical feature grants off from this cascade. That is a third behavior and it is not proposed.

## Beyond the draft

These three are included because they hold the invariant. None of them is in R1–R6. LeBron can strike any one of them. Striking one does not change R4, R5, or the BA ruling.

- **Create 400 when an endpoint org is deactivated.** `create` loads both orgs with no `deactivatedAt` filter ([orgRelationshipController.ts](apps/api/src/controllers/orgRelationshipController.ts) lines 130–132) and inserts an active edge (lines 295–304). After R3, a later `POST` can put an active edge back on a deactivated org. Scenario create already rejects a deactivated parent or related org ([createOrgFromScenario.ts](apps/api/src/services/orgs/createOrgFromScenario.ts) lines 290–296 and 549–554). The addition is the same 400 text as a missing org: "sourceOrgId and targetOrgId must refer to existing organizations." R2's recreate path is unchanged for two active orgs.
- **`OrgNetworkService` stops at a deactivated org.** The draft's R6 list does not name it. Bob added VCP for the same bridge, and this walk has that bridge: [orgNetworkService.ts](apps/api/src/services/orgNetwork/orgNetworkService.ts) lines 132–148 visit the neighbor before the org filter, and lines 73–75 return an active edge when the endpoint org was dropped. The plan changes `getSubgraph` and `getWholeNetwork` so that, unless `includeDeactivated` is true, a deactivated org is not a hop and a relationship is kept only when both ends are in the returned org set. The access overlay already follows the resolver. Listing the reader was required. Changing it is the extra.
- **Scenario create calls `holdingCycleWouldExist`.** R6 already changes that function so a deactivated org cannot close a cycle. Scenario create has a second copy of the holding query ([createOrgFromScenario.ts](apps/api/src/services/orgs/createOrgFromScenario.ts) lines 241–245). The extra is to widen the helper to `DataSource | EntityManager` and delete the copy, so the two writes cannot drift. The cycle rule itself is R6.

## Readers

R6 names six. These also read `org_relationship` on this branch. Seeds, tests, the web client, and the API client only insert or call the list API. MCP does not read the table (`/api/org-relationships` is on the assistant write deny list). No GraphQL and no job reads it.

**Change in Phase 1**

- `CrossOrgAccessResolver.resolveAccess`. Before `queue.push` (lines 153–158), `findOne` the next org with `deactivatedAt: IsNull()`. If it is missing, do not enqueue. Leave the direct-target branch (lines 120–131) on the existing target check. Do not load the principal at the start of the walk: the unit mock treats a missing org as deactivated, and principal id `1` is often absent from the fixture. A deactivated home org is already rejected in [principal.ts](apps/api/src/middleware/principal.ts) lines 65–76. [orgContext.ts](apps/api/src/middleware/orgContext.ts) line 40 only checks the header target.
- `resolveMasterDataScopeOrgIds`. Edges and parent orgs are filtered ([resolveMasterDataScope.ts](apps/api/src/services/masterData/resolveMasterDataScope.ts) lines 22–37). The effective org is not. If that org is deactivated, return `[effectiveOrgId]` and do not add parents. Match `resolveOpsScopeOrgIds`, which still returns the id when the org is inactive.
- `loadActiveOutgoingSupportServiceEdges` ([supportServiceClinicalBa.ts](apps/api/src/services/featureAccess/supportServiceClinicalBa.ts) lines 55–68). Drop edges whose target org is deactivated. Do not change `supportServiceClinicalRequiresAllOutgoingBa`. An edge to an active org still counts, including `isHipaaBa`.
- `holdingCycleWouldExist` ([holdingCycle.ts](apps/api/src/services/orgRelationships/holdingCycle.ts) lines 17–21). Drop active holding edges whose source or target org is deactivated before calling `holdingCycleWouldExistWithEdges`. The scenario copy of this query is a beyond-draft item, above.
- `VcpOrgRollupService.resolvePracticeOrgs` ([vcpOrgRollupService.ts](apps/api/src/services/vcp/vcpOrgRollupService.ts) lines 28–50). The walk adds a neighbor before the active-org filter at lines 55–58, so a deactivated hub still bridges. Do not put a deactivated org on the frontier. Callers (`vcpPlannerActualsService`, `vcpPlannerBreakoutService`, `financialCatalog`, `financialDashboardScope`, `vcpPlannerController`) inherit the fix.

**Beyond the draft, build only if LeBron leaves them in**

- `OrgNetworkService.getSubgraph` and `getWholeNetwork`, as specified in "Beyond the draft."
- Scenario create calls the shared `holdingCycleWouldExist` instead of its own query.

**No code change**

- `resolveOpsScope`, `collectSupportServiceCoverage`, `collectDownwardPractices`, `walkSupportServiceContainment`, `walkContainmentDown`. Each hop already requires an active edge and an active target org (lines 160–175, 214–232, 324–336, 422–436). `resolveOpsScope` returns null when self is deactivated (lines 90–94). Add the missing test.
- `upstreamPracticeGroupOrgIds` already skips a deactivated parent (lines 46–50). It does not grant access. The R3 ordering note above is the only change in its neighborhood.
- Relationship `list`, `listByOrgSlug`, `getBySlug`, `patchBySlug` hide deactivated edges (controller lines 89–104, 347–354, 399–402, 508–510). They do not walk into another org. Leave `includeDeactivated` as the explicit bypass.

## Phase 1, build now

R3 waits on the last-BA ruling. The three beyond-draft items wait on LeBron leaving them in. R1, R2's recreate path, and the R6 readers in the "Change in Phase 1" list do not.

### R1. Soft-delete every context

In `remove`, always set `deactivatedAt` and save. Delete the `txRepo.remove` branch (lines 546–550). Keep the pre-check that an already inactive row is 404, the support-service BA reject, the prune with `includeSelf: true`, and `RELATIONSHIP_DELETED` with the existing snapshot plus prune counts.

### R2. Recreate

No schema change. `create` already inserts a new row and treats a duplicate active row as `problems.relationshipExists` (lines 245–256 and 303–315). After R1, that path works for every context. The deactivated-endpoint 400 is the beyond-draft item, not part of R2.

### R3. Cascade

Hold the merge until Blackhat and LeBron pick Allow or Refuse. The transaction shape is ready either way.

Add `runOrgDeactivation(manager, org)` in `apps/api/src/services/orgRelationships/deactivateIncidentEdges.ts` (name the file for the edge helper; the org transaction function can live beside it):

0. The BA step from the pending ruling. Allow skips it. Refuse returns 400 before any write.
1. Set `org.deactivatedAt` and save on the transaction manager.
2. `pruneGroupMembershipsReachedThrough(manager, org.id, { includeSelf: false })`.
3. Soft-delete active edges with `source_org_id = org.id OR target_org_id = org.id`, every context code. Count by context first, then update. Same predicate as the Phase 2 migration.

`deactivate` calls it inside the existing `dataSource.transaction` and does not catch errors inside the callback. Audit stays after commit, as it does today. `details` become `{ slug, removedUnits, removedLocations, edgesDeactivated }`. `edgesDeactivated` has `portfolio`, `holding`, `support_service`, and `stakeholder` as numbers, zeros included, plus any other context code whose count is non-zero. No edge id, slug, metadata, or `isHipaaBa`.

### R6 and the extra readers

Apply the "Change in Phase 1" readers. Apply the beyond-draft readers only if LeBron leaves them in. Leave `accessAlongEdge`, stakeholder PHI, and the BA predicate as they are.

### Tests

- **T1.** [orgRelationships.api.integration.test.ts](apps/api/src/__tests__/orgRelationships/orgRelationships.api.integration.test.ts). Portfolio delete is lines 240–293. Add holding, support_service, and stakeholder: row remains, `deactivatedAt` set, `RELATIONSHIP_DELETED` present. The last-BA 400 at lines 672–691 stays: that row remains active.
- **T2.** Same file: after each soft-delete, `POST` the same pair returns 201 and a second active row. Extend [entity.integration.test.ts](apps/api/src/__tests__/entities/entity.integration.test.ts) past context `0`. If the beyond-draft create guard stays, add the deactivated-endpoint 400 here.
- **T3.** After the BA ruling, extend the org delete case at lines 218–238. Incoming and outgoing edges get `deactivatedAt`, including a context code outside `0`, `2`, `6`, and `7`. An edge between two other active orgs stays active. Audit `details.edgesDeactivated` matches the counts, includes that extra code, and has no edge payload. Membership prune still runs (existing coverage in [groupMembershipCascade.integration.test.ts](apps/api/src/__tests__/operatingUnits/groupMembershipCascade.integration.test.ts)). Add the Allow or Refuse test from the BA ruling.
- **T4.** After the BA ruling. Integration test: `AppDataSource.transaction` runs `runOrgDeactivation`, then throws. Org `deactivated_at` is null, edges are still active, membership rows remain. Under Refuse, the 400 path also commits nothing. Controller callback has no inner try/catch.
- **T7.** One deactivated-edge case and one active-edge-through-a-deactivated-org case for each reader:
  - [CrossOrgAccessResolver.test.ts](apps/api/src/__tests__/authz/CrossOrgAccessResolver.test.ts). Grandchild hop at lines 198–214 stays. New case: org 2 deactivated, grants `[]`. Deactivated edge grants `[]`.
  - [resolveOpsScope.test.ts](apps/api/src/services/operational/__tests__/resolveOpsScope.test.ts). Deactivated edges are already ignored near lines 148 and 229. Add a deactivated intermediate org with active edges on both sides; the practice beyond it is out of scope.
  - [resolveMasterDataScope.test.ts](apps/api/src/services/masterData/__tests__/resolveMasterDataScope.test.ts). Lines 106–128 stay. Add: effective org deactivated, active portfolio edge to an active practice group, result is only the effective org id.
  - [supportServiceClinicalBa.test.ts](apps/api/src/__tests__/services/featureAccess/supportServiceClinicalBa.test.ts). Loader test: edge to a deactivated target is omitted. Pure predicate tests stay.
  - New holding-cycle test beside the service: an active holding edge into a deactivated org does not close a cycle. [holdingCycle.test.ts](packages/types/src/__tests__/holdingCycle.test.ts) stays pure.
  - [vcpOrgRollupService.test.ts](apps/api/src/services/vcp/__tests__/vcpOrgRollupService.test.ts). Deactivated hub between focus and a practice yields an empty practice set. A direct active edge to a practice still includes it.
  - If the org-network change stays: [orgNetwork.api.integration.test.ts](apps/api/src/__tests__/orgNetwork/orgNetwork.api.integration.test.ts). Default subgraph does not include the practice past a deactivated hub. `includeDeactivated: true` still returns it.
  - [assistantSupportServiceWrite.test.ts](tests/integration/assistant/assistantSupportServiceWrite.test.ts) line 100. Keep the hard `delete` case. Add a sibling that sets `deactivated_at` and expects the assistant write 404. Do not add the deactivated-then-reactivated case here; that is T5.
- **T8.** Existing resolver cases stay green with the same expectations: stakeholder read and `canAccessPhi: false` (lines 139–150 and 216–230), BA cap `restricted` (lines 163–174), OR-of-paths PHI (lines 233–271). Clinical BA 400s in the relationship integration file stay. Do not edit those expectations.

### Docs

- Check off [todo.md](todo.md) lines 85 and 88 only. Leave 87, 89, 90, and 91.
- [org-multi-capacity-and-lifecycle.md](docs/org-multi-capacity-and-lifecycle.md) §11.3 (lines 389–394) and §13 phase 4 (line 514): every context uses `deactivated_at`.
- [identity-and-auth-architecture.md](docs/identity-and-auth-architecture.md) §2.4 (line 158), §2.8 (line 232), route table (line 870), known limitation (line 1010). State the invariant. For reactivation, write only the Phase 1 behavior: `PATCH { deactivatedAt: null }` clears the org and does not change edges. Do not call that Mark's ruling.
- [identity-and-auth-operations.md](docs/identity-and-auth-operations.md) §9.1 (lines 527–529) and §9.4 (line 563). Same facts, plus the cascade counts on `ORG_DEACTIVATED`.
- `pnpm updocs`.

## Phase 2, hold

Do not implement this section in the Phase 1 change. Mark's ruling replaces the R4 section only. The backfill count record is the separate confirmation under R5 counts. The reactivate assertion inside T6 waits with R4.

### R4. Edges stay off

Pending Mark. Current `update` behavior matches the draft, so Phase 1 ships that behavior without a test that locks it.

When the ruling is confirmed as edges-stay-off:

- Add T5 to the org integration test: `PATCH { deactivatedAt: null }` returns 200, the org is active, and every edge deactivated by the cascade or by `remove` stays deactivated. Restore is a new `POST` (R2).
- Then add the assistant case the AC13 title already names: deactivate the practice org, reactivate it, assistant write stays 404.
- Docs: one sentence in §2.8 and §9.1 that this is the product rule, not only the current code.
- If Mark chooses auto-restore, stop. An edge has no reason column. Restoring every inactive edge would undo operator deletes from before the org was deactivated. That needs a new design (reason, or a separate audited command). It is a different section, and it is out of scope for this draft. Do not timestamp-compare `deactivated_at` values; an operator delete and a cascade in the same second are ambiguous.

### R5. Backfill

Migration `1745645100126` as decided above. T6 in a new integration test next to [retireFranchiseAndBuyingGroup.integration.test.ts](apps/api/src/__tests__/migrations/retireFranchiseAndBuyingGroup.integration.test.ts):

- Active edge to a deactivated org, and an active edge from a deactivated org, both gain `deactivated_at`.
- One of those edges uses a context outside `0`, `2`, `6`, and `7` (retired code `1` is enough). It is deactivated too.
- An edge between two active orgs is unchanged. An edge that was already inactive keeps its original timestamp.
- After `up()`, the post-check query returns 0. A second `up()` changes nothing, and the post-check still returns 0.
- The recorded counts match the fixture, including the extra context code, and contain no edge payload. Which store holds them follows the count ruling.
- The "reactivate the backfilled org and assert edges stay off" step is T5. Add it in the same change as T5, after Mark's ruling.

## Out of scope

Collections, support-service subtype, per-practice exclusion, lossy group-unit restore on reactivate, stale applies-to-practice rows, the single-parent race (todo line 89), a bulk restore command, and any change to BA or stakeholder grants on active edges between active orgs.
