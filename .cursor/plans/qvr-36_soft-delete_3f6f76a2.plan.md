---
name: QVR-36 soft-delete
overview: Soft-delete every org relationship, stop every reader at a deactivated org, cascade edges on org deactivation, leave those edges off on reactivation, and backfill stale edges with an audit count row. QVR-116 PR 70 has not landed, so the live VCP walk is the one this change patches.
todos:
  - id: save-plan
    content: Keep this plan at quiver/.cursor/plans/qvr-36_org_relationship_soft_delete.plan.md and point it at the QVR-36 card.
    status: completed
  - id: phase1-r1-r3
    content: Soft-delete every relationship context and cascade incident edges on org deactivation. The last-BA 400 stays on relationship DELETE.
    status: completed
  - id: phase1-readers
    content: Stop every org_relationship reader, including OrgNetworkService and the live VCP walk, from walking a deactivated org. Leave the scenario holding-cycle copy as-is.
    status: completed
  - id: phase1-tests-docs
    content: T1 through T8, including the reactivation access checks and the assistant deactivate-then-reactivate 404. Update the identity docs and todo lines 85 and 88, then pnpm updocs.
    status: completed
  - id: phase2-hold
    content: Backfill with migration 1745645100126 and one ORG_RELATIONSHIP_EDGE_BACKFILL audit row. T6 reactivates a backfilled org and checks its edges stay off.
    status: completed
isProject: false
---

# QVR-36 org relationship soft-delete

This file is the build plan for the QVR-36 card. The same text is at [qvr-36_org_relationship_soft_delete.plan.md](qvr-36_org_relationship_soft_delete.plan.md).

Card: QVR-36. Parent QVR-34. The card's requirements are the source for this change. Rechecked on `feat/agent-operable-quiver` at `a006d3ded1b7`. Bob reviewed master `a4a968d7`; line numbers below are that branch tip unless a later note says the code has moved.

Invariant: no active `org_relationship` may have a deactivated source or target, and no reader may grant access by walking through a deactivated org. Active-edge BA and stakeholder PHI rules stay as they are. `ORG_DEACTIVATED` and the backfill audit record edge counts only.

## Review fold-ins

- **Last-BA gap.** Relationship `DELETE` still returns 400 when it would leave a clinical support service with no BA edge. Org deactivation commits and soft-deletes the edges, including that last BA edge. The cascade does not turn clinical feature grants off.
- **Backfill counts.** One `audit_log` row, action `ORG_RELATIONSHIP_EDGE_BACKFILL`. A run that updates no edges writes no row. A second run that finds nothing left writes no second row.
- **In scope from the card.** Create returns 400 when either end is deactivated. `OrgNetworkService` does not walk a deactivated org. Only the scenario `holdingCycle` consolidation stays beyond the card.
- **Backfill coverage.** The update is context-free, then `up()` fails if any active edge on a deactivated org remains.
- **QVR-116.** PR 70 (`feature/qvr-111-kpi-history-table`) is open and has not landed on this branch. Its rewrite of `vcpOrgRollupService` walks `collectDownwardPractices`, which already skips a deactivated target. The traversal that ships now is the BFS in `vcpOrgRollupService.ts`. The deactivated-hub fix is on that BFS. Do not port the PR 70 rewrite into this change.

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

**R5 vehicle. Ship a TypeORM migration, not a one-off script.** This change includes it.

- Next file: `apps/api/src/migrations/1745645100126-SoftDeleteEdgesOfDeactivatedOrgs.ts`, registered after `AssistantDeactivateToken1745645100125` in [data-source.ts](apps/api/src/db/data-source.ts).
- `up()` is raw SQL with the same predicate as the R3 helper: an active edge (`deactivated_at IS NULL`) whose source or target org is deactivated. No context filter. Sequence:
  1. `SELECT context, COUNT(*)` and `COUNT(DISTINCT org id)` for rows that match, so unknown and retired codes are in the count.
  2. One `UPDATE` for every matching row.
  3. `SELECT COUNT(*)` of rows that still match. If that count is not 0, throw and roll the migration back.
- A second run changes no edge timestamps. When the pre-update count is 0, `up()` inserts no audit row.
- `down()` is a no-op. A revert cannot tell an operator soft-delete from a cascade soft-delete. Same stance as [1745645100068-RetireFranchiseAndBuyingGroup.ts](apps/api/src/migrations/1745645100068-RetireFranchiseAndBuyingGroup.ts) lines 36–38.
- A `scripts/` command is the wrong tool. Existing one-offs (`scripts/cdr/cleanup-kb-measure-duplicates.ts`) are manual `--apply` repairs. A missed run would leave stale active edges in every environment. [scripts/migration-lint.ts](scripts/migration-lint.ts) allows this `UPDATE` (it rejects `DROP`, `RENAME`, and `TRUNCATE`, not data updates).

**R5 counts. The audit row.** The card allows an audit row or a migration record. This change uses the audit row.

`actor_org_id` is required. `ORG_DEACTIVATED` and `RELATIONSHIP_DELETED` mean an operator principal, so the migration uses a new action. One `audit_log` insert, action `ORG_RELATIONSHIP_EDGE_BACKFILL`, `actor_user_id` null, `actor_org_id` the platform org (`type` 0, lowest id), `ip_address` `0.0.0.0`. `details` is `{ edgesByContext, orgsTouched }`. Keys in `edgesByContext` are the context codes that moved, including any code outside `0`, `2`, `6`, and `7`. No edge id, slug, metadata, or `isHipaaBa`. If the platform org is missing and there are edges to update, `up()` throws. If nothing matches, `up()` writes no audit row.

## Conflicts to leave visible

- **Bob's line numbers moved.** Incident edge load is [CrossOrgAccessResolver.ts](apps/api/src/services/authz/CrossOrgAccessResolver.ts) lines 92–97 (Bob ~87–95). The hop is enqueued at lines 153–158 (Bob ~154–159) with no org lookup. The final target is already rejected at lines 64–68. Platform admins never walk edges (`platformGrant`, lines 180–184).
- **`remove` is split today.** [orgRelationshipController.ts](apps/api/src/controllers/orgRelationshipController.ts) lines 546–550 soft-delete portfolio and `repo.remove` every other context. `RELATIONSHIP_DELETED` (lines 558–566) already stores `relToResponse` plus prune counts. R1 says that event stays. Leave that snapshot in place. The live cascade adds counts on `ORG_DEACTIVATED`. The backfill's count record is the open ruling above.
- **Deactivate does not touch edges.** [orgController.ts](apps/api/src/controllers/orgController.ts) lines 590–594 set `org.deactivated_at` and prune memberships. Audit details today are `{ slug, removedUnits, removedLocations }` (lines 599–607).
- **Reactivate already leaves edges alone.** `PATCH` with `deactivatedAt: null` is lines 386–388, saved at lines 497–519, audited as `ORG_UPDATED`. Do not add a restore. Reactivating an org does not restore relationship edges. That is the product rule.
- **Prune walks the edges R3 will soft-delete.** [groupMembershipCascade.ts](apps/api/src/services/operational/groupMembershipCascade.ts) `upstreamPracticeGroupOrgIds` (lines 34–50) needs incoming portfolio and holding edges still active. `resolveOpsScope` then drops the org because `deactivated_at` is set. Soft-delete edges only after that prune, inside the same transaction. Soft-deleting first skips the upstream groups and the membership prune regresses.
- **There is no auto-restore path.** An edge has no reason column. This change does not clear `deactivated_at` on reactivation.
- **Docs the draft does not name are wrong once R1 lands.** Update them in Phase 1 and run `pnpm updocs`. Do not hand-edit `apps/api/content/operator-docs/`. Manifest entries: `org-multi-capacity-and-lifecycle`, `identity-and-auth-architecture`, `identity-and-auth-operations`.
- **§2.4 says the triple is unique.** [identity-and-auth-architecture.md](docs/identity-and-auth-architecture.md) line 148. The old unique key was dropped in migration 0002. Say one active row per triple.

## Last BA edge on cascade

Relationship `DELETE` still calls `checkSupportServiceClinicalBa` and returns 400 ([orgRelationshipController.ts](apps/api/src/controllers/orgRelationshipController.ts) lines 512–535). Org deactivation does not. Deactivating a client practice can leave an active clinical support service with zero BA edges. That is the behavior this change ships. Do not turn clinical feature grants off from the cascade. The type-change comment at [orgController.ts](apps/api/src/controllers/orgController.ts) lines 482–484 still lets that org stay patchable so the grant can be cleared.

## In scope with the card

- **Create 400 when an endpoint org is deactivated.** `create` treats a deactivated source or target like a missing org and returns 400 with "sourceOrgId and targetOrgId must refer to existing organizations." Recreate between two active orgs stays 201. Scenario create already rejects a deactivated parent or related org.
- **`OrgNetworkService` stops at a deactivated org.** Unless `includeDeactivated` is true, a deactivated org is not a hop and a relationship is kept only when both ends are in the returned org set.

## Beyond the card

- **Scenario create calls `holdingCycleWouldExist`.** Scenario create still has its own holding query ([createOrgFromScenario.ts](apps/api/src/services/orgs/createOrgFromScenario.ts) lines 241–245). `holdingCycleWouldExist` already drops a deactivated org. Do not switch the scenario writer onto that helper in this change.

## Readers

R6 names six. These also read `org_relationship` on this branch. Seeds, tests, the web client, and the API client only insert or call the list API. MCP does not read the table (`/api/org-relationships` is on the assistant write deny list). No GraphQL and no job reads it.

**Change in Phase 1**

- `CrossOrgAccessResolver.resolveAccess`. Before `queue.push` (lines 153–158), `findOne` the next org with `deactivatedAt: IsNull()`. If it is missing, do not enqueue. Leave the direct-target branch (lines 120–131) on the existing target check. Do not load the principal at the start of the walk: the unit mock treats a missing org as deactivated, and principal id `1` is often absent from the fixture. A deactivated home org is already rejected in [principal.ts](apps/api/src/middleware/principal.ts) lines 65–76. [orgContext.ts](apps/api/src/middleware/orgContext.ts) line 40 only checks the header target.
- `resolveMasterDataScopeOrgIds`. Edges and parent orgs are filtered ([resolveMasterDataScope.ts](apps/api/src/services/masterData/resolveMasterDataScope.ts) lines 22–37). The effective org is not. If that org is deactivated, return `[effectiveOrgId]` and do not add parents. Match `resolveOpsScopeOrgIds`, which still returns the id when the org is inactive.
- `loadActiveOutgoingSupportServiceEdges` ([supportServiceClinicalBa.ts](apps/api/src/services/featureAccess/supportServiceClinicalBa.ts) lines 55–68). Drop edges whose target org is deactivated. Do not change `supportServiceClinicalRequiresAllOutgoingBa`. An edge to an active org still counts, including `isHipaaBa`.
- `holdingCycleWouldExist` ([holdingCycle.ts](apps/api/src/services/orgRelationships/holdingCycle.ts) lines 17–21). Drop active holding edges whose source or target org is deactivated before calling `holdingCycleWouldExistWithEdges`. The scenario copy of this query is a beyond-draft item, above.
- `VcpOrgRollupService.resolvePracticeOrgs` ([vcpOrgRollupService.ts](apps/api/src/services/vcp/vcpOrgRollupService.ts)). PR 70 has not landed. Patch the BFS on this branch so a deactivated neighbor is not added to the frontier. Callers inherit that fix. When QVR-116 merges, the hub behavior moves to `collectDownwardPractices`, which already requires an active target, and the VCP unit test follows the new API.
- `OrgNetworkService.getSubgraph` and `getWholeNetwork`, as specified in "In scope with the card."

**Beyond the card**

- Scenario create keeps its own holding query.

**No code change**

- `resolveOpsScope`, `collectSupportServiceCoverage`, `collectDownwardPractices`, `walkSupportServiceContainment`, `walkContainmentDown`. Each hop already requires an active edge and an active target org (lines 160–175, 214–232, 324–336, 422–436). `resolveOpsScope` returns null when self is deactivated (lines 90–94). Add the missing test.
- `upstreamPracticeGroupOrgIds` already skips a deactivated parent (lines 46–50). It does not grant access. The R3 ordering note above is the only change in its neighborhood.
- Relationship `list`, `listByOrgSlug`, `getBySlug`, `patchBySlug` hide deactivated edges (controller lines 89–104, 347–354, 399–402, 508–510). They do not walk into another org. Leave `includeDeactivated` as the explicit bypass.

## Build in this change

R1 through R6, T1 through T8, the create 400, and the org-network walk. The scenario holding-cycle copy stays.

### R1. Soft-delete every context

In `remove`, always set `deactivatedAt` and save. Delete the `txRepo.remove` branch (lines 546–550). Keep the pre-check that an already inactive row is 404, the support-service BA reject, the prune with `includeSelf: true`, and `RELATIONSHIP_DELETED` with the existing snapshot plus prune counts.

### R2. Recreate

No schema change. `create` already inserts a new row and treats a duplicate active row as `problems.relationshipExists` (lines 245–256 and 303–315). After R1, that path works for every context. A deactivated endpoint returns the missing-org 400.

### R3. Cascade

Add `runOrgDeactivation(manager, org)` in `apps/api/src/services/orgRelationships/deactivateIncidentEdges.ts`:

1. Set `org.deactivatedAt` and save on the transaction manager.
2. `pruneGroupMembershipsReachedThrough(manager, org.id, { includeSelf: false })`.
3. Soft-delete active edges with `source_org_id = org.id OR target_org_id = org.id`, every context code. Count by context first, then update. Same predicate as the backfill migration. There is no BA refuse step.

`deactivate` calls it inside the existing `dataSource.transaction` and does not catch errors inside the callback. Audit stays after commit, as it does today. `details` become `{ slug, removedUnits, removedLocations, edgesDeactivated }`. `edgesDeactivated` has `portfolio`, `holding`, `support_service`, and `stakeholder` as numbers, zeros included, plus any other context code whose count is non-zero. No edge id, slug, metadata, or `isHipaaBa`.

### R6 and the extra readers

Apply the readers above, including org network and the live VCP BFS. Leave `accessAlongEdge`, stakeholder PHI, and the BA predicate as they are. Leave the scenario holding query.

### Tests

- **T1.** [orgRelationships.api.integration.test.ts](apps/api/src/__tests__/orgRelationships/orgRelationships.api.integration.test.ts). Portfolio delete is lines 240–293. Add holding, support_service, and stakeholder: row remains, `deactivatedAt` set, `RELATIONSHIP_DELETED` present. The last-BA 400 at lines 672–691 stays: that row remains active.
- **T2.** Same file: after each soft-delete, `POST` the same pair returns 201 and a second active row. Extend [entity.integration.test.ts](apps/api/src/__tests__/entities/entity.integration.test.ts) past context `0`. Add the deactivated-endpoint 400 here.
- **T3.** Org delete deactivates incoming and outgoing edges, including a context code outside `0`, `2`, `6`, and `7`. Audit `details.edgesDeactivated` matches the counts, includes that extra code, and has no edge payload. Membership prune still runs.
- **T4.** Integration test: `AppDataSource.transaction` runs `runOrgDeactivation`, then throws. Org `deactivated_at` is null and edges are still active. Controller callback has no inner try/catch.
- **T7.** One deactivated-edge case and one active-edge-through-a-deactivated-org case for each reader:
  - [CrossOrgAccessResolver.test.ts](apps/api/src/__tests__/authz/CrossOrgAccessResolver.test.ts). Grandchild hop at lines 198–214 stays. New case: org 2 deactivated, grants `[]`. Deactivated edge grants `[]`.
  - [resolveOpsScope.test.ts](apps/api/src/services/operational/__tests__/resolveOpsScope.test.ts). Deactivated edges are already ignored near lines 148 and 229. Add a deactivated intermediate org with active edges on both sides; the practice beyond it is out of scope.
  - [resolveMasterDataScope.test.ts](apps/api/src/services/masterData/__tests__/resolveMasterDataScope.test.ts). Lines 106–128 stay. Add: effective org deactivated, result is only that id. Also add a deactivated parent between an active effective org and an active practice-group ancestor; the ancestor is not in scope.
  - [supportServiceClinicalBa.test.ts](apps/api/src/__tests__/services/featureAccess/supportServiceClinicalBa.test.ts). Loader test: edge to a deactivated target is omitted. Pure predicate tests stay.
  - New holding-cycle test beside the service: an active holding edge into a deactivated org does not close a cycle. [holdingCycle.test.ts](packages/types/src/__tests__/holdingCycle.test.ts) stays pure.
  - [vcpOrgRollupService.test.ts](apps/api/src/services/vcp/__tests__/vcpOrgRollupService.test.ts). Deactivated hub between focus and a practice is excluded. A direct active edge to a practice still includes it. This locks the BFS that ships until PR 70 lands.
  - [orgNetwork.api.integration.test.ts](apps/api/src/__tests__/orgNetwork/orgNetwork.api.integration.test.ts). Default subgraph does not include the org past a deactivated hub. `includeDeactivated: true` still returns it.
  - [assistantSupportServiceWrite.test.ts](tests/integration/assistant/assistantSupportServiceWrite.test.ts). Keep the hard `delete` case. Add a sibling that sets `deactivated_at` and expects the assistant write 404. Add the deactivate-then-reactivate case: the write stays 404.
- **T8.** Existing resolver cases stay green with the same expectations: stakeholder read and `canAccessPhi: false` (lines 139–150 and 216–230), BA cap `restricted` (lines 163–174), OR-of-paths PHI (lines 233–271). Clinical BA 400s in the relationship integration file stay. Do not edit those expectations.

### Docs

- Check off [todo.md](todo.md) lines 85 and 88 only. Leave 87, 89, 90, and 91.
- [org-multi-capacity-and-lifecycle.md](docs/org-multi-capacity-and-lifecycle.md) §11.3 (lines 389–394) and §13 phase 4 (line 514): every context uses `deactivated_at`.
- [identity-and-auth-architecture.md](docs/identity-and-auth-architecture.md) §2.4, §2.8, route table, known limitation. State the invariant. Reactivating an org does not restore its relationship edges. That is the product rule.
- [identity-and-auth-operations.md](docs/identity-and-auth-operations.md) §9.1 (lines 527–529) and §9.4 (line 563). Same facts, plus the cascade counts on `ORG_DEACTIVATED`.
- `pnpm updocs`.

## R4 and R5, in this change

### R4. Edges stay off

Reactivating an org does not restore relationship edges. That is the product rule. Do not add an auto-restore branch.

- T5 in the org integration test: `PATCH { deactivatedAt: null }` returns 200, cascade-deactivated edges stay deactivated, `resolveOpsScope` does not include the practice, and `CrossOrgAccessResolver` returns no grant. A new `POST` (R2) restores scope and access.
- Assistant test: deactivate the practice, reactivate it, location-tag write stays 404.
- Docs: one sentence in §2.8 and §9.1 that this is the product rule.

### R5. Backfill

Migration `1745645100126` as decided above. T6 in [softDeleteEdgesOfDeactivatedOrgs.integration.test.ts](apps/api/src/__tests__/migrations/softDeleteEdgesOfDeactivatedOrgs.integration.test.ts):

- Active edge to a deactivated org, and an active edge from a deactivated org, both gain `deactivated_at`.
- One of those edges uses a context outside `0`, `2`, `6`, and `7` (retired code `1` is enough). It is deactivated too.
- An edge between two active orgs is unchanged. An edge that was already inactive keeps its original timestamp.
- After `up()`, the post-check query returns 0. A second `up()` does not change edge timestamps and does not insert another audit row.
- The `ORG_RELATIONSHIP_EDGE_BACKFILL` details match the pre-update counts, including the extra context code, and contain no edge payload.
- Reactivate the backfilled org. Its edges stay off, and `resolveOpsScope` plus `CrossOrgAccessResolver` still grant nothing.

## Out of scope

Collections, support-service subtype, per-practice exclusion, lossy group-unit restore on reactivate, stale applies-to-practice rows, the single-parent race (todo line 89), a bulk restore command, and any change to BA or stakeholder grants on active edges between active orgs.
