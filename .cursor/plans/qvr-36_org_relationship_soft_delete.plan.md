---
name: QVR-36 soft-delete
overview: Soft-delete every org relationship, stop every reader at a deactivated org, cascade edges on org deactivation, leave those edges off on reactivation, and backfill stale edges with one audit count shape. QVR-116 PR 70 has not landed. Whichever of PR 70 and this change merges second keeps PR 70's VCP walk unchanged.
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

This file is the build plan for the QVR-36 card. It is the only copy.

Card: QVR-36. Parent QVR-34. The card's requirements are the source for this change. Every line reference below was rechecked on `feat/agent-operable-quiver` at `f2b47672f8e58aebb396460d37a1a22f0725c5a7`. The T1 last-BA start at line 868 and the holding-cycle follow-up at `todo.md` line 92 hold at that commit.

Invariant: no active `org_relationship` may have a deactivated source or target, and no reader may grant access by walking through a deactivated org. Active-edge BA and stakeholder PHI rules stay as they are. `ORG_DEACTIVATED` and the backfill audit record edge counts only.

## Review fold-ins

- **Last-BA gap.** Relationship `DELETE` still returns 400 when it would leave a clinical support service with no BA edge. Org deactivation commits and soft-deletes the edges, including that last BA edge. The cascade does not turn clinical feature grants off.
- **Backfill counts.** One `audit_log` row, action `ORG_RELATIONSHIP_EDGE_BACKFILL`. A run that updates no edges writes no row. A second run that finds nothing left writes no second row.
- **In scope from the card.** Create returns 400 when either end is deactivated. `OrgNetworkService` does not walk a deactivated org. Only the scenario `holdingCycle` consolidation stays beyond the card.
- **Backfill coverage.** The update is context-free, then `up()` fails if any active edge on a deactivated org remains.
- **QVR-116.** PR 70 (`feature/qvr-111-kpi-history-table`) is open and has not landed on this branch. Its rewrite of `vcpOrgRollupService` walks `collectDownwardPractices`, which already requires an active target (`resolveOpsScope.ts` `findOne` with `deactivatedAt: IsNull()`). The traversal that ships now is the BFS in `vcpOrgRollupService.ts`. Do not port the PR 70 rewrite into this change.
- **PR 70 merge rule.** Whichever of PR 70 and this change (PR 87) merges second takes PR 70's `vcpOrgRollupService.ts` and its callers unchanged and drops the QVR-36 BFS. No hybrid. That merge keeps one deactivated-hub test on the new API, plus a case where the stakeholder target is deactivated, and confirms `collectDownwardPractices` still requires an active target.
- **Create versus deactivate.** `create` and scenario create lock both org rows, lowest id first, inside the transaction before insert, then re-check `deactivated_at`. The cascade soft-deletes with one predicate `UPDATE` (`deactivated_at IS NULL` and source or target is the org), not an id list read earlier.
- **One audit vocabulary.** The field is `edgesDeactivated` on both `ORG_DEACTIVATED` and `ORG_RELATIONSHIP_EDGE_BACKFILL`. Keys are context codes as decimal strings. Codes `0`, `2`, `6`, and `7` are always present. Any other code is present only when its count is greater than zero.
- **Stranded clinical support service.** Org deactivation still returns 204 and soft-deletes the last BA edge. `clinicalSupportServicesWithoutBa` counts still-active clinical support services left with no BA edge. Relationship DELETE still returns 400.
- **Backfill actor.** The audit row adds `systemActor` `1745645100126-SoftDeleteEdgesOfDeactivatedOrgs`. `orgsTouched` counts only deactivated orgs.
- **Org-network overlay.** `buildAccessOverlay` constructs a new `CrossOrgAccessResolver` on every call.
- **Operator copy.** `apps/web` deactivate and non-portfolio remove dialogs say reactivation does not restore the relationship and that a removed relationship can be added again.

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

MySQL has no partial `WHERE deactivated_at IS NULL` index. [1745644800002-PracticeOwnershipAndHipaa.ts](apps/api/src/migrations/1745644800002-PracticeOwnershipAndHipaa.ts) lines 22–49 use generated columns:

- `active_flag` is `1` when `deactivated_at` is null, else null. `UQ_org_rel_source_target_context_active` is unique on `(source_org_id, target_org_id, context, active_flag)`. The key has no context filter, so portfolio, holding, support_service, and stakeholder all share it. Many deactivated copies are allowed because MySQL unique keys allow multiple nulls.
- `UQ_org_rel_owner_active_target` is the extra portfolio-only rule: one active portfolio parent per target.

[OrgRelationship.ts](apps/api/src/entities/OrgRelationship.ts) lines 16–19 declare only non-unique indexes. The entity comment at line 16 matches the generated column. [entity.integration.test.ts](apps/api/src/__tests__/entities/entity.integration.test.ts) lines 67–100 already prove a second active row is rejected and a soft-deleted row allows a new active row, for context `0` only. T2 extends that to one non-portfolio context.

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

`actor_org_id` is required. `ORG_DEACTIVATED` and `RELATIONSHIP_DELETED` mean an operator principal, so the migration uses a new action. One `audit_log` insert, action `ORG_RELATIONSHIP_EDGE_BACKFILL`, `actor_user_id` null, `actor_org_id` the platform org (`type` 0, lowest id), `ip_address` `0.0.0.0`. `details` is `{ edgesDeactivated, orgsTouched, systemActor }`. `edgesDeactivated` uses the same context-code keys as `ORG_DEACTIVATED`. `orgsTouched` is the count of deactivated orgs that had an active edge, not active orgs. `systemActor` is `1745645100126-SoftDeleteEdgesOfDeactivatedOrgs`. No edge id, slug, metadata, or `isHipaaBa`. If the platform org is missing and there are edges to update, `up()` throws. If nothing matches, `up()` writes no audit row.

## Conflicts to leave visible

- **Reader lines, this tree.** Incident edge load is [CrossOrgAccessResolver.ts](apps/api/src/services/authz/CrossOrgAccessResolver.ts) lines 94–95. The next org is loaded at line 138 before `queue.push` at line 158. The direct target is rejected at line 64. Platform admins never walk edges (`platformGrant`, line 185).
- **`remove` soft-deletes every context.** [orgRelationshipController.ts](apps/api/src/controllers/orgRelationshipController.ts) sets `deactivatedAt` at line 580. `RELATIONSHIP_DELETED` still stores the response snapshot plus prune counts. The cascade and the backfill both record `edgesDeactivated`.
- **Deactivate cascades.** [orgController.ts](apps/api/src/controllers/orgController.ts) line 590 calls `runOrgDeactivation`. Audit details are `{ slug, removedUnits, removedLocations, edgesDeactivated, clinicalSupportServicesWithoutBa }`.
- **Reactivate leaves edges alone.** `PATCH` with `deactivatedAt: null` starts at line 386 and is audited as `ORG_UPDATED`. Do not add a restore. Reactivating an org does not restore relationship edges. That is the product rule.
- **Prune walks the edges R3 will soft-delete.** [groupMembershipCascade.ts](apps/api/src/services/operational/groupMembershipCascade.ts) `upstreamPracticeGroupOrgIds` (lines 34–50) needs incoming portfolio and holding edges still active. `resolveOpsScope` then drops the org because `deactivated_at` is set. Soft-delete edges only after that prune, inside the same transaction. Soft-deleting first skips the upstream groups and the membership prune regresses.
- **There is no auto-restore path.** An edge has no reason column. This change does not clear `deactivated_at` on reactivation.
- **Docs the draft does not name are wrong once R1 lands.** Update them in Phase 1 and run `pnpm updocs`. Do not hand-edit `apps/api/content/operator-docs/`. Manifest entries: `org-multi-capacity-and-lifecycle`, `identity-and-auth-architecture`, `identity-and-auth-operations`.
- **§2.4 states one active row per triple.** [identity-and-auth-architecture.md](docs/identity-and-auth-architecture.md) line 148. The old unique key was dropped in migration 0002.

## Last BA edge on cascade

Relationship `DELETE` still calls `checkSupportServiceClinicalBa` and returns 400 ([orgRelationshipController.ts](apps/api/src/controllers/orgRelationshipController.ts) line 549). Org deactivation does not. Deactivating a client practice can leave an active clinical support service with zero BA edges. That is the behavior this change ships. `ORG_DEACTIVATED.clinicalSupportServicesWithoutBa` counts those still-active services. Do not turn clinical feature grants off from the cascade. The type-change comment at [orgController.ts](apps/api/src/controllers/orgController.ts) lines 482–484 still lets that org stay patchable so the grant can be cleared. Relationship DELETE refuses so the operator cannot drop the last BA edge by hand. Deactivation goes ahead so a deactivated client does not keep an access path.

## In scope with the card

- **Create 400 when an endpoint org is deactivated.** `create` treats a deactivated source or target like a missing org and returns 400 with "sourceOrgId and targetOrgId must refer to existing organizations." The insert locks both org rows inside its transaction and checks again. Recreate between two active orgs stays 201. Scenario create locks both ends the same way before it inserts.
- **Operator dialogs in `apps/web`.** [OrgOverviewPanel.tsx](apps/web/src/components/admin/orgs/OrgOverviewPanel.tsx) deactivate copy: "Members lose access and all of this organization's relationships end. Reactivating it won't bring them back; an operator re-adds each one." [RelationshipsPanel.tsx](apps/web/src/components/admin/orgs/RelationshipsPanel.tsx) non-portfolio, non-holding remove copy: "This ends the relationship and its access path. The record is kept for history, and you can add the relationship again later." One test assertion each.
- **`OrgNetworkService` stops at a deactivated org.** Unless `includeDeactivated` is true, a deactivated org is not a hop and a relationship is kept only when both ends are in the returned org set.

## Beyond the card

- **Scenario create calls `holdingCycleWouldExist`.** Scenario create still has its own holding query ([createOrgFromScenario.ts](apps/api/src/services/orgs/createOrgFromScenario.ts) line 261). `holdingCycleWouldExist` already drops a deactivated org. Do not switch the scenario writer onto that helper in this change. Follow-up on [todo.md](todo.md): accept an `EntityManager`-style source, then move scenario create onto it.

## Readers

R6 names six. These also read `org_relationship` on this branch. Seeds, tests, the web client, and the API client only insert or call the list API. MCP does not read the table (`/api/org-relationships` is on the assistant write deny list). No GraphQL and no job reads it.

**Change in Phase 1**

- `CrossOrgAccessResolver.resolveAccess`. Before `queue.push` (line 158), `findOne` the next org with `deactivatedAt: IsNull()` (line 138). If it is missing, do not enqueue. Leave the direct-target branch on the existing target check (line 64). Do not load the principal at the start of the walk: the unit mock treats a missing org as deactivated, and principal id `1` is often absent from the fixture. A deactivated home org is already rejected in [principal.ts](apps/api/src/middleware/principal.ts) lines 68–76. [orgContext.ts](apps/api/src/middleware/orgContext.ts) line 40 only checks the header target.
- `resolveMasterDataScopeOrgIds`. Edges and parent orgs are filtered ([resolveMasterDataScope.ts](apps/api/src/services/masterData/resolveMasterDataScope.ts) lines 23–41). If the effective org is deactivated, return `[effectiveOrgId]` and do not add parents. Match `resolveOpsScopeOrgIds`, which still returns the id when the org is inactive.
- `loadActiveOutgoingSupportServiceEdges` ([supportServiceClinicalBa.ts](apps/api/src/services/featureAccess/supportServiceClinicalBa.ts) lines 56–79). Drop edges whose target org is deactivated. Do not change `supportServiceClinicalRequiresAllOutgoingBa`. An edge to an active org still counts, including `isHipaaBa`.
- `holdingCycleWouldExist` ([holdingCycle.ts](apps/api/src/services/orgRelationships/holdingCycle.ts) lines 13–33). Drop active holding edges whose source or target org is deactivated before calling `holdingCycleWouldExistWithEdges`. The scenario copy of this query is a beyond-draft item, above.
- `VcpOrgRollupService.resolvePracticeOrgs` ([vcpOrgRollupService.ts](apps/api/src/services/vcp/vcpOrgRollupService.ts)). PR 70 has not landed. Patch the BFS on this branch so a deactivated neighbor is not added to the frontier. Callers inherit that fix. When QVR-116 merges, the hub behavior moves to `collectDownwardPractices`, which already requires an active target, and the VCP unit test follows the new API.
- `OrgNetworkService.getSubgraph` and `getWholeNetwork`, as specified in "In scope with the card."

**Beyond the card**

- Scenario create keeps its own holding query.

**No code change**

- `resolveOpsScope`, `collectSupportServiceCoverage`, `collectDownwardPractices`, `walkSupportServiceContainment`, `walkContainmentDown`. Each hop already requires an active edge and an active target org ([resolveOpsScope.ts](apps/api/src/services/operational/resolveOpsScope.ts) lines 164–172, 216–229, 328–334, and 424–435). `resolveOpsScope` returns null when self is deactivated (lines 91–94). `collectDownwardPractices` requires an active target at line 229.
- `upstreamPracticeGroupOrgIds` already skips a deactivated parent (lines 46–49). It does not grant access. The R3 ordering note above is the only change in its neighborhood.
- Relationship `list`, `listByOrgSlug`, `getBySlug`, `patchBySlug` hide deactivated edges (controller lines 110–111, 386–387, 406, 433, and 542). They do not walk into another org. Leave `includeDeactivated` as the explicit bypass.

## Build in this change

R1 through R6, T1 through T8, the create 400, and the org-network walk. The scenario holding-cycle copy stays.

### R1. Soft-delete every context

In `remove`, always set `deactivatedAt` and save (line 580). There is no `txRepo.remove` branch. Keep the pre-check that an already inactive row is 404, the support-service BA reject, the prune with `includeSelf: true`, and `RELATIONSHIP_DELETED` with the existing snapshot plus prune counts.

### R2. Recreate

No schema change. `create` inserts a new row and treats a duplicate active row as `problems.relationshipExists` (lines 262 and 345). The insert locks both org rows at line 313. After R1, that path works for every context. A deactivated endpoint returns the missing-org 400.

### R3. Cascade

Add `runOrgDeactivation(manager, org)` in `apps/api/src/services/orgRelationships/deactivateIncidentEdges.ts`:

1. Set `org.deactivatedAt` and save on the transaction manager.
2. `pruneGroupMembershipsReachedThrough(manager, org.id, { includeSelf: false })`.
3. Soft-delete active edges with `source_org_id = org.id OR target_org_id = org.id`, every context code. Update, then count. Same predicate as the backfill migration. There is no BA refuse step.

`deactivate` calls it inside the existing `dataSource.transaction` and does not catch errors inside the callback. Audit stays after commit, as it does today. `details` become `{ slug, removedUnits, removedLocations, edgesDeactivated, clinicalSupportServicesWithoutBa }`. `edgesDeactivated` keys are context codes as decimal strings. Codes `0`, `2`, `6`, and `7` are always present, zeros included. Any other code is present only when its count is greater than zero. The edge update is one predicate `UPDATE`, not an id list. No edge id, slug, metadata, or `isHipaaBa`.

### R6 and the extra readers

Apply the readers above, including org network and the live VCP BFS. Leave `accessAlongEdge`, stakeholder PHI, and the BA predicate as they are. Leave the scenario holding query.

### Tests

- **T1.** [orgRelationships.api.integration.test.ts](apps/api/src/__tests__/orgRelationships/orgRelationships.api.integration.test.ts). Portfolio delete starts at line 243. Holding, support_service, and stakeholder stay as rows with `deactivatedAt` set and `RELATIONSHIP_DELETED` present. The last-BA 400 starts at line 868: that row remains active.
- **T2.** Same file: after each soft-delete, `POST` the same pair returns 201 and a second active row. Extend [entity.integration.test.ts](apps/api/src/__tests__/entities/entity.integration.test.ts) past context `0`. Add the deactivated-endpoint 400 here.
- **T3.** Org delete deactivates incoming and outgoing edges, including a context code outside `0`, `2`, `6`, and `7`, and an edge whose source is the deactivated org. Audit `details.edgesDeactivated` uses context-code keys, matches the counts, includes that extra code, and has no edge payload. `clinicalSupportServicesWithoutBa` is 0 in that fixture. Membership prune still runs. A separate test deactivates the only client of a clinical support service: 204, the BA edge stays with `isHipaaBa` true and `deactivated_at` set, the support service has no grant or ops path to that practice, keeping clinical on returns 400, turning it off returns 204, a new non-BA edge returns 400, and a new BA edge returns 201.
- **T4.** Integration test: `AppDataSource.transaction` runs `runOrgDeactivation`, then throws. Org `deactivated_at` is null and edges are still active. Controller callback has no inner try/catch.
- **T7.** One deactivated-edge case and one active-edge-through-a-deactivated-org case for each reader:
  - [CrossOrgAccessResolver.test.ts](apps/api/src/__tests__/authz/CrossOrgAccessResolver.test.ts). Grandchild hop starts at line 205. Deactivated edge starts at line 305. Path through a deactivated org starts at line 316. Both grant `[]`.
  - [resolveOpsScope.test.ts](apps/api/src/services/operational/__tests__/resolveOpsScope.test.ts). Deactivated intermediate org starts at line 148. Deactivated portfolio edges start at line 165. Deactivated support-service edges start at line 246. The practice beyond a deactivated intermediate org is out of scope.
  - [resolveMasterDataScope.test.ts](apps/api/src/services/masterData/__tests__/resolveMasterDataScope.test.ts). Deactivated edges and parents start at line 115. Effective org deactivated starts at line 139. Deactivated parent in front of an active practice-group ancestor starts at line 157. The ancestor is not in scope.
  - [supportServiceClinicalBa.test.ts](apps/api/src/__tests__/services/featureAccess/supportServiceClinicalBa.test.ts). Loader tests start at lines 129 and 137: a deactivated edge, and an active edge whose target org is deactivated, are omitted. Pure predicate tests stay.
  - New holding-cycle test beside the service: an active holding edge into a deactivated org does not close a cycle. [holdingCycle.test.ts](packages/types/src/__tests__/holdingCycle.test.ts) stays pure.
  - [vcpOrgRollupService.test.ts](apps/api/src/services/vcp/__tests__/vcpOrgRollupService.test.ts) line 63. Deactivated hub between focus and a practice is excluded. A direct active edge to a practice still includes it. This locks the BFS that ships until PR 70 lands. The second merge replaces it with one deactivated-hub test on PR 70's API, plus a deactivated stakeholder target.
  - [orgNetwork.api.integration.test.ts](apps/api/src/__tests__/orgNetwork/orgNetwork.api.integration.test.ts). Default subgraph does not include the org past a deactivated hub. `includeDeactivated: true` still returns it. The same `OrgNetworkService` instance, after an edge is soft-deleted, omits that edge and does not keep the access overlay from the previous read.
  - [assistantSupportServiceWrite.test.ts](tests/integration/assistant/assistantSupportServiceWrite.test.ts). Keep the hard `delete` case. Add a sibling that sets `deactivated_at` and expects the assistant write 404. Add the deactivate-then-reactivate case: the write stays 404.
- **T8.** Existing resolver cases stay green with the same expectations: stakeholder read and `canAccessPhi: false` (lines 139 and 223), BA cap `restricted` (line 163), OR-of-paths PHI (lines 240 and 258). Clinical BA 400s in the relationship integration file stay. Do not edit those expectations.

### Docs

- Check off [todo.md](todo.md) lines 85 and 88 only. Leave 87, 89, 90, and 91. Line 92 is the holding-cycle follow-up.
- [org-multi-capacity-and-lifecycle.md](docs/org-multi-capacity-and-lifecycle.md) §11.3 (lines 389–394) and §13 phase 4 (line 514): every context uses `deactivated_at`.
- [identity-and-auth-architecture.md](docs/identity-and-auth-architecture.md) §2.4, §2.8, route table, known limitation. State the invariant. Reactivating an org does not restore its relationship edges. That is the product rule.
- [identity-and-auth-operations.md](docs/identity-and-auth-operations.md) §9.1 (lines 527–531) and §9.4 (line 565). Same facts, plus the cascade counts on `ORG_DEACTIVATED` and the operator line for `clinicalSupportServicesWithoutBa`.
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
- The `ORG_RELATIONSHIP_EDGE_BACKFILL` `edgesDeactivated` map matches the pre-update counts, including the extra context code and zeros for live codes that did not move, and contains no edge payload. `systemActor` names the migration. `orgsTouched` equals the deactivated orgs that had an active edge and does not include the active endpoints.
- Reactivate the backfilled org. Its edges stay off, and `resolveOpsScope` plus `CrossOrgAccessResolver` still grant nothing.

## Out of scope

Collections, support-service subtype, per-practice exclusion, lossy group-unit restore on reactivate, stale applies-to-practice rows, the single-parent race (todo line 89), a bulk restore command, and any change to BA or stakeholder grants on active edges between active orgs.
