---
name: QVR-176 Network Feature Assignments
overview: Implement per-person feature assignments with per-practice scope on regular Network memberships, access visibility reads and web UI, lossless membership/user audit diffs, separate VCP bind-targets, and the strict IWMS flip with combined release runbook for QVR-176.
todos:
  - id: slice-1-types
    content: "Slice 1: Add networkAssigned catalog marker, FeatureDenyReason values, assignment/visibility/VCP bind-target DTOs & Zod schemas, and catalog guard unit tests in @quiver/types"
    status: completed
  - id: slice-2-db-audit-sanitize
    content: "Slice 2: Create migration 1745645100140-UserFeatureAssignments, TypeORM entities, lossless MEMBERSHIP_UPDATED/USER_UPDATED audit diffs, shared queryAuditLogs repo method, and sanitize map v17 + draft determination + image-migrations pin"
    status: completed
  - id: slice-3-resolver-scope-prune
    content: "Slice 3: Add orgIsPracticeGroup to Principal, put the Network assignment rule in FeatureAccessResolver (so direct isFeatureEnabled callers in documents and external credentials honor it), map reasons in resolveEffectiveFeatures, add resolveAssignedPractices, decouple VCP planner bind-targets from IWMS locations, wire all network business surfaces (404 uncovered), and add transactional pruning cascade"
    status: completed
  - id: slice-4-api-visibility-parity
    content: "Slice 4: Implement R5 assignment CRUD routes, R9a/R9b/R9c access visibility routes with metadata-read audits, and R11 composed assistant bearer parity carve-outs"
    status: completed
  - id: slice-5-client-web
    content: "Slice 5: Add packages/api-client methods (parseWithSchema) and web UI (Memberships Assigned features section, User detail Access tab, Users has-feature/practice filter, Feature Access holder counts, VcpPlanStructureTree bind-targets)"
    status: completed
  - id: slice-6-r7-flip
    content: "Slice 6: Flip IWMS keys (facilities, equipment) to networkAssigned: true and add forward-only 1745645100141-IwmsNetworkAssignedFlip summary-audit migration + image-migrations pin"
    status: completed
  - id: slice-7-docs-adr
    content: "Slice 7: Write ADR-0021, update ADR-0004 and identity/features/IWMS/assistant docs, and run pnpm updocs"
    status: completed
  - id: slice-8-tests-verification
    content: "Slice 8: Write and run full unit, MySQL integration (AC1-AC15), sanitize coverage/check, and web smoke test suites + typecheck/lint"
    status: completed
isProject: false
---

# QVR-176 — Per-Person Feature Assignment, Per-Practice Scope, and Access Visibility

## Architecture & Scope

Regular Network memberships (`org_type = 1`, `is_practice_group = false`) keep their two roles (`org_admin`, `org_user`) as an **eligibility ceiling** for catalog keys marked `networkAssigned: true`. Practice memberships and practice-group Networks (already migrated to `practice_manager` / `practice_provider` / `practice_pcc` by QVR-261) stay role-based with existing `nonclinical_scope`.

```mermaid
flowchart TD
    req[Authenticated Request] --> principalMw["principal + impersonation + orgContext MW<br/>(Principal gains orgIsPracticeGroup)"]
    principalMw --> resolve["resolveEffectiveFeatures(ds, principal)"]
    resolve --> roleGrant{"org_feature_grant<br/>enabled for home role?"}
    roleGrant -->|No| denyRole["granted=false<br/>reason: not-granted"]
    roleGrant -->|Yes| isNetAssigned{"Regular Network hat AND<br/>key.networkAssigned?"}
    isNetAssigned -->|No| phiCheck["Existing PHI + org-type +<br/>advisory scope checks"]
    isNetAssigned -->|Yes| assignLookup{"Active user_feature_assignment<br/>for (user, Network, key)?"}
    assignLookup -->|No| denyAssign["granted=false<br/>reason: not-assigned"]
    assignLookup -->|Yes| ctxCheck{"all_practices OR<br/>effectiveOrg == Network OR<br/>effectiveOrg in assignment practices?"}
    ctxCheck -->|No| denyPrac["granted=false<br/>reason: practice-not-assigned"]
    ctxCheck -->|Yes| phiCheck
    phiCheck --> guard["requireFeature / requireAnyFeature<br/>(reads granted only)"]
    guard --> rowFilter["resolveAssignedPractices(ds, principal, key)<br/>intersects ops scope; uncovered -> 404"]
```

### Locked Decisions
- **R7 strict IWMS flip ships on this branch:** `operational.facilities.manage` and `operational.equipment.manage` are marked `networkAssigned: true` (QVR-152 `operational.staff.manage` has not landed yet), backed by a dedicated flip migration. Production release tagging waits until QVR-171 merges (see Combined Release Runbook).
- **VCP Planner bind picker decoupled from IWMS locations:** Remove `vcp.planner` from `GET /api/locations`, `GET /api/operating-units`, and `GET /api/location-tags` so default-on `vcp.planner` cannot widen IWMS reads past a Network member's facilities assignment. Add `GET /api/vcp/planner/bind-targets` behind `requireFeature('vcp.planner')` for `VcpPlanStructureTree`.
- **Single audit-log read method:** `apps/api/src/repositories/auditLogRepository.ts` owns the paginated `queryAuditLogs` method used by R9c (`GET /api/users/:slug/access-history`) and designed for QVR-171's security-event reads to extend.
- **Reason codes in `@quiver/types`:** `FEATURE_ASSIGNMENT_REASON_CODES = ['role_responsibility', 'project_support', 'temporary_coverage', 'onboarding', 'delegated_admin', 'other'] as const` (extensible later with `directory_sync` when Entra sync ships).

---

## Slice 1 — Shared Types, Schemas & Catalog Marker (`@quiver/types`)

- **[packages/types/src/featureCatalog.ts](packages/types/src/featureCatalog.ts)**
  - Add `readonly networkAssigned?: boolean` to `FeatureDefinition` (default off; Slice 6 flips `operational.facilities.manage` and `operational.equipment.manage`).
  - Export `NETWORK_ASSIGNED_FEATURE_KEYS`, `isNetworkAssignedFeature(key)`, and `isNetworkAssignedAllowedKey(key)` (returns `false` for `productFamilyForFeature(key) === 'clinical'` and `key.startsWith('org-admin.')`).
- **[packages/types/src/featureAccessDecisions.ts](packages/types/src/featureAccessDecisions.ts)**
  - Extend `FeatureDenyReason` with `'not-assigned' | 'practice-not-assigned'`.
  - Add both to `ENFORCING_DENY_REASONS`.
- **New DTOs & Zod schemas** in [packages/types/src/api/featureAssignments.ts](packages/types/src/api/featureAssignments.ts), [packages/types/src/schemas/featureAssignments.ts](packages/types/src/schemas/featureAssignments.ts), and re-exports in [packages/types/src/index.ts](packages/types/src/index.ts):
  - `FEATURE_ASSIGNMENT_REASON_CODES`, `FeatureAssignmentReasonCode`, `FEATURE_ASSIGNMENT_CHANNELS` (`'web' | 'assistant'`), `FEATURE_ASSIGNMENT_REVOKE_CHANNELS` (`'web' | 'assistant' | 'system'`).
  - Assignment DTOs: `FeatureAssignmentResponse` (opaque `slug`, `featureKey`, `allPractices`, `practices: { slug, name }[]`, `reasonCode`, `note`, `grantedBy: { slug, name } | null`, `grantedAt`, `grantedVia`, `revokedAt`, `revokedBy: { slug, name } | null`, `revokedVia`), `MembershipFeatureAssignmentsResponse` (includes `assignments`, `networkPractices: { slug, name }[]`, and `eligibleFeatureKeys: FeatureKey[]` so an `org-admin.users.manage`-only caller can render the Memberships panel picker without holding IWMS/VCP keys).
  - Request schemas (`.strict()`, rejecting empty PATCH per R4.7): `createFeatureAssignmentRequestSchema` (`featureKey`, `practices: 'all' | string[]` with min 1 non-empty unique slug when array, `reasonCode`, `note?: string | null` trimmed & length-capped), `patchFeatureAssignmentRequestSchema` (`practices: 'all' | string[]` with min 1 when array).
  - Visibility DTOs & response schemas (`R4.9`):
    - `UserAccessResponse` (R9a): per-hat `org` (`slug`, `name`, `type`, `isPracticeGroup`), `roleKeys`, `roleLabel`, `nonclinicalScope` (`scope`, `operatingUnits: { slug, name }[]`), and per-feature `{ featureKey, granted, reason, plainReason, assignment? }` where `plainReason` is one of `'granted by role' | 'granted by assignment' | 'not assigned' | 'role not eligible' | 'not granted to the role' | 'PHI restricted' | 'not applicable to this org type'`.
    - `OrgFeatureHoldersResponse` (R9b): single-feature holder rows (`userSlug`, `displayName`, `email`, `roleLabel`, `source: 'role' | 'assignment'`, `allPractices`, `practices: { slug, name }[]`) or member x feature summary + `countsByFeature` when `featureKey` is omitted.
    - `UserAccessHistoryResponse` (R9c): paginated `{ items, nextCursor }` with actor/channel/org/action/redacted-details fields (never exposing `note`).
    - `VcpBindTargetsResponse`: `{ locations, operatingUnits }`.
- **Tests:** Add [packages/types/src/__tests__/networkAssignedFeature.test.ts](packages/types/src/__tests__/networkAssignedFeature.test.ts) asserting no clinical or `org-admin.*` key carries `networkAssigned: true` and testing all assignment/visibility Zod schemas.

---

## Slice 2 — Database Schema, Entities, Audit Read Repo & Sanitize Map

- **Schema migration [apps/api/src/migrations/1745645100140-UserFeatureAssignments.ts](apps/api/src/migrations/1745645100140-UserFeatureAssignments.ts)** (reversible `down()` drops both tables):
  - `user_feature_assignment`: `id` (int PK AI), `slug` (`varchar(24)` unique), `user_id` (FK `user.id` RESTRICT), `org_id` (FK `org.id` RESTRICT), `feature_key` (`varchar(80)`), `all_practices` (`tinyint(1)`), `reason_code` (`varchar(40)`), `note` (`varchar(500)` NULL), `granted_by_user_id` (FK `user.id` RESTRICT NULL), `granted_at` (`datetime(3)`), `granted_via` (`varchar(16)`), `revoked_at` (`datetime(3)` NULL), `revoked_by_user_id` (FK `user.id` RESTRICT NULL), `revoked_via` (`varchar(16)` NULL). Indexes on `(user_id, org_id, feature_key, revoked_at)` and `(org_id, feature_key, revoked_at)`.
  - `user_feature_assignment_practice`: `id` (int PK AI), `assignment_id` (FK `user_feature_assignment.id` CASCADE), `practice_org_id` (FK `org.id` RESTRICT), unique `(assignment_id, practice_org_id)`, index on `practice_org_id`.
- **Entities:** [apps/api/src/entities/UserFeatureAssignment.ts](apps/api/src/entities/UserFeatureAssignment.ts) (`@BeforeInsert` `generateSlug()`) and [apps/api/src/entities/UserFeatureAssignmentPractice.ts](apps/api/src/entities/UserFeatureAssignmentPractice.ts), exported from [apps/api/src/entities/index.ts](apps/api/src/entities/index.ts) and registered in [apps/api/src/db/data-source.ts](apps/api/src/db/data-source.ts).
- **Lossless membership & user audit diffs (R8 bullet 1):**
  - Update [apps/api/src/controllers/userOrgMembershipController.ts](apps/api/src/controllers/userOrgMembershipController.ts) (`patch` and reactivation path in `create`) and [apps/api/src/controllers/userController.ts](apps/api/src/controllers/userController.ts) (`update`) to capture `before` and `after` for `isAdmin`, `isProvider`, `nonclinicalScope`, and `operatingUnitSlugs` (pushing fields into `changed` only when actually modified, and including `userSlug` / `orgSlug`).
- **Audit-log read repository (R9c shared seam for QVR-171):**
  - Extend [apps/api/src/repositories/auditLogRepository.ts](apps/api/src/repositories/auditLogRepository.ts) with `queryAuditLogs(dataSource, filter)` supporting action sets, `effectiveOrgIds`, `resourceType`/`resourceId`, optional union of org-level `FEATURE_OVERRIDE_UPDATED` rows, time window (`since`/`until`), keyset cursor `(createdAt, id)` pagination, and hard limit cap (`<= 100`). Append-only write guards remain intact.
- **Sanitize map & pins (R2):**
  - Update [infra/ops/sanitize/classification-map.yaml](infra/ops/sanitize/classification-map.yaml): classify `user_feature_assignment` and `user_feature_assignment_practice` as `class: phi` with surrogate int/slug remaps for all IDs/FKs/slugs, `keep` for operational metadata, and `scrub_fake` (`free_text`) for `note`. Bump `map_version` to `17`.
  - Append unsigned draft determination row for `map_version: 17` in [infra/ops/sanitize/expert-determination.yaml](infra/ops/sanitize/expert-determination.yaml) with updated `map_sha256`.
  - Regenerate [infra/ops/sanitize/image-migrations.json](infra/ops/sanitize/image-migrations.json) via `pnpm --filter @quiver/sanitize generate:image-schema` and update hardcoded `map_version` / `scrub_fake` count assertions in `determination.test.ts`, `loadMap.test.ts`, `payloadJsonIgnore.test.ts`, and `preflight.test.ts`.

---

## Slice 3 — Practice-Aware Resolver, Row-Filter Helper & Pruning Cascade

- **Carry `orgIsPracticeGroup` on `Principal`:**
  - Add `orgIsPracticeGroup: boolean` and `homeOrgIsPracticeGroup: boolean` to [apps/api/src/types/principal.ts](apps/api/src/types/principal.ts), populated from `ResolvedHomeOrg.isPracticeGroup` in [apps/api/src/services/auth/buildPrincipalForUser.ts](apps/api/src/services/auth/buildPrincipalForUser.ts), [apps/api/src/middleware/impersonation.ts](apps/api/src/middleware/impersonation.ts), and [apps/api/src/__tests__/testPrincipal.ts](apps/api/src/__tests__/testPrincipal.ts) (defaulting `false`).
- **One resolver (`FeatureAccessResolver`, R3) + reason mapping in `resolveEffectiveFeatures` + guard reason propagation:**
  - The Network rule lives in [apps/api/src/services/featureAccess/FeatureAccessResolver.ts](apps/api/src/services/featureAccess/FeatureAccessResolver.ts), not only in `resolveEffectiveFeatures`. Two callers check `isFeatureEnabled` directly and would otherwise bypass assignments after the R7 flip: `allowedDocumentHostTypeCodes` / `hostFeatureProblem` in [apps/api/src/services/iwmsReads/documents.ts](apps/api/src/services/iwmsReads/documents.ts), and `assertHostFeature` in [apps/api/src/controllers/externalCredentialController.ts](apps/api/src/controllers/externalCredentialController.ts).
  - Add `decide(key): Promise<{ granted: true } | { granted: false; reason: 'not-granted' | 'not-assigned' | 'practice-not-assigned' }>` (per-instance cache as today) and make `isFeatureEnabled(key)` return `(await decide(key)).granted`, so every existing caller gets the rule with no call-site change. When `principal.orgType === NETWORK_ORG_TYPE_CODE && !principal.orgIsPracticeGroup` (home hat; `orgType` is the effective user's home org, not the `X-Org-Context` target), `decide` reads active `user_feature_assignment` + `user_feature_assignment_practice` rows for `(principal.userId, principal.orgId)` on every request (no cross-request cache):
    1. Role ceiling (existing `org_feature_grant` query) → `'not-granted'` if off.
    2. If the key is network-assigned: require an active assignment → `'not-assigned'` if missing.
    3. If `principal.isCrossOrg` (i.e. `effectiveOrgId !== orgId`) and `!assignment.allPractices`: verify `effectiveOrgId` is in the assignment's `practiceOrgIds` → `'practice-not-assigned'` if not.
  - The network-assigned lookup goes through one API-side seam, [apps/api/src/services/featureAccess/networkAssignedCatalog.ts](apps/api/src/services/featureAccess/networkAssignedCatalog.ts) (`isNetworkAssignedKey(key)`, wrapping `isNetworkAssignedFeature` from `@quiver/types`). Route-level integration tests replace this module with `vi.mock` to build the AC5/AC6 test catalog. No production signature gains a test-only parameter.
  - Update [apps/api/src/services/featureAccess/resolveEffectiveFeatures.ts](apps/api/src/services/featureAccess/resolveEffectiveFeatures.ts) to call `resolver.decide(key)` and copy its deny reason, then apply, in order:
    4. Existing PHI check (`'phi-restricted'`) and home org-type dashboard check (`'org-type-not-applicable'`).
    5. Advisory `scope-none` and `no-operational-scope` (for network-assigned IWMS keys, use the intersected practice count so nav reflects zero reachable practices).
  - Update [apps/api/src/services/authz/featureGuards.ts](apps/api/src/services/authz/featureGuards.ts) (`requireFeature` / `requireAnyFeature`) to attach the resolving `decisionReason` (e.g. `'practice-not-assigned'`, `'not-assigned'`) as an RFC 7807 extension field (`reason`) on the 403 body and in `AUTHZ_FORBIDDEN` audit `details.decisionReason` (preserving existing `details.reason` format), satisfying AC6 directly on the 403 response as well as `/api/me/feature-access`.
  - Non-impersonating operators (`isOperator(principal)`) stay unrestricted at the practice layer and continue to resolve against their Platform checklist (ADR-0004).
- **Row-filter helper (`resolveAssignedPractices`):**
  - Create [apps/api/src/services/featureAccess/resolveAssignedPractices.ts](apps/api/src/services/featureAccess/resolveAssignedPractices.ts):
    - `resolveAssignedPractices(db, principal, featureKey, opts?)` returns `{ kind: 'unrestricted' } | { kind: 'practices'; practiceOrgIds: number[] }`.
    - Returns `'unrestricted'` for operators (not impersonating), non-regular-Network hats (practices, practice groups, support services, investors), non-network-assigned keys, or assignments with `allPractices = true`.
    - Returns `{ kind: 'practices', practiceOrgIds }` for regular Network hats on network-assigned keys (`[]` if no active assignment).
    - Companion `intersectOpsScopeWithAssignedPractices(scope, assigned)` narrows `scope.practices`, `scope.scopeOrgIds`, and `operationalScopeOrgCount`.
    - Companion `resolveReadableOpsScopeForFeature(db, principal, featureKey)` combines `readableOpsScope` + `resolveAssignedPractices` so every surface calls one helper.
- **Wire every network-level business surface (R3 & AC6 — uncovered practice returns 404):**
  - **Decouple VCP bind picker:**
    - Remove `'vcp.planner'` from the read `requireAnyFeature` in [apps/api/src/routes/locations.ts](apps/api/src/routes/locations.ts) (leaving `org-admin.locations.manage`, `operational.facilities.manage`). In [apps/api/src/routes/operatingUnits.ts](apps/api/src/routes/operatingUnits.ts) and [apps/api/src/routes/locationTags.ts](apps/api/src/routes/locationTags.ts), replace `'vcp.planner'` with `'org-admin.locations.manage'` in the read guard (today both are `facilities`, `equipment`, `vcp.planner`). `LocationForm` (an `org-admin.locations.manage` screen) reads operating units and location tags and reached them only through default-on `vcp.planner`. `org-admin.locations.manage` defaults to `practice_manager` only, so no Network role gains a read path and AC1 still holds. Update [apps/api/src/__tests__/operatingUnits/operatingUnits.api.integration.test.ts](apps/api/src/__tests__/operatingUnits/operatingUnits.api.integration.test.ts) where `'vcp.planner'` was used for read coverage.
    - Add `GET /api/vcp/planner/bind-targets` in [apps/api/src/routes/vcp.ts](apps/api/src/routes/vcp.ts) + [apps/api/src/controllers/vcpPlannerController.ts](apps/api/src/controllers/vcpPlannerController.ts) behind `requireFeature('vcp.planner')`, returning `{ locations, operatingUnits }` scoped by `vcp.planner` (`readableOpsScope` intersected with `resolveAssignedPractices('vcp.planner')` and `nonclinicalScope`).
  - **IWMS reads & writes:** pass the governing feature key into [apps/api/src/services/operational/opsScopeWriteTarget.ts](apps/api/src/services/operational/opsScopeWriteTarget.ts) and all read/write controllers (uncovered practice / record returns `404`):
    - `operational.facilities.manage`: `locations`, `vendorContracts`, `opsLicenses`, `orgProfile`, `locationTags`, `operatingUnits`. For `scope = 'network'` contracts/licenses owned by the Network when `assigned.kind === 'practices'`: reads include a network-owned row only when its `appliesToPracticeIds` intersects `assigned.practiceOrgIds` (and omit whole-network rows with empty `appliesToPracticeIds` or uncovered-only practice sets); writes reject `networkWide: true` without `all_practices` (`403`) and reject any uncovered `ownerPracticeSlug` / `appliesToPracticeSlugs` (`404`).
    - `operational.equipment.manage`: `equipment` (read/write/import). When `assigned.kind === 'practices'`, filter to `e.orgId IN assigned.practiceOrgIds` OR (`e.orgId = networkId` with `equipment_location` rows inside `assigned.practiceOrgIds`, rejecting uncovered locations with `404`).
    - Per-host key (`equipment` → `operational.equipment.manage`, other hosts → `operational.facilities.manage`): `documents` and `externalCredentials`. Under `assigned.kind === 'practices'`, `hostType = 'org'` on the Network itself is denied (`403`), and practice/location/contract/license/equipment hosts enforce the host's assigned-practice check (`404` when uncovered).
    - `opsScopeController` (`GET /api/ops-scope/practices`): accept optional `?featureKey=` and intersect with `resolveAssignedPractices` (when omitted, intersect with the union of granted keys among the route's keys).
  - **VCP Planner & Financial rollups (ready for network-assigned keys & AC6):**
    - Intersect `VcpOrgRollupService.resolvePracticeOrgs` / `resolveFinancialDashboardScope` ([apps/api/src/services/financial/financialDashboardScope.ts](apps/api/src/services/financial/financialDashboardScope.ts)) with `resolveAssignedPractices(principal, 'financial.dashboard.portfolio')` on portfolio dashboard routes, and intersect `vcpPlannerController` / `archimedesController` / `vcpPlanService` with `resolveAssignedPractices(principal, 'vcp.planner')` (out-of-assignment practice returns `404`).
- **Transactional ops-scope pruning cascade (R2 & AC6):**
  - Create [apps/api/src/services/featureAccess/pruneFeatureAssignments.ts](apps/api/src/services/featureAccess/pruneFeatureAssignments.ts) mirroring [apps/api/src/services/operational/groupMembershipCascade.ts](apps/api/src/services/operational/groupMembershipCascade.ts):
    - Walks active upstream regular Networks (`type = 1 AND is_practice_group = 0`) along reverse `portfolio` + `holding` edges (`includeSelf` for relationship delete, `includeSelf: false` for org deactivation).
    - Recomputes `resolveOpsScope` per Network, deletes out-of-scope `user_feature_assignment_practice` rows, and writes `FEATURE_ASSIGNMENT_UPDATED` (or revokes the assignment with `revoked_via = 'system'` and writes `FEATURE_ASSIGNMENT_REVOKED` if zero practices remain), using `actorUserId: null`, `actorOrgId: platformOrgId`, `effectiveOrgId: networkId`, `resourceType: 'user'`, `resourceId: assignment.userId`, and `details.systemActor`.
  - Call in the same transaction from:
    - [apps/api/src/controllers/orgRelationshipController.ts](apps/api/src/controllers/orgRelationshipController.ts) (`remove`)
    - [apps/api/src/services/orgRelationships/deactivateIncidentEdges.ts](apps/api/src/services/orgRelationships/deactivateIncidentEdges.ts) (`runOrgDeactivation`)
    - [apps/api/src/controllers/orgController.ts](apps/api/src/controllers/orgController.ts) (`update` when `enteringPracticeGroup` flips a regular Network into a practice group, revoking active assignments with `revoked_via = 'system'` and `FEATURE_ASSIGNMENT_REVOKED`).

---

## Slice 4 — Assignment CRUD API, Access Visibility APIs & Agent Parity

All controllers stay thin (`R3.1`/`R3.2`); business rules and TypeORM access live in services/repositories.

- **Shared visibility scope helper [apps/api/src/services/featureAccess/accessVisibilityScope.ts](apps/api/src/services/featureAccess/accessVisibilityScope.ts):**
  - `resolveAdministeredOrgIds(db, principal)`: returns `{ kind: 'all' }` for `isOperator(principal)` (the route guard has already required `org-admin.users.manage` on the Platform checklist), or `{ kind: 'set', orgIds }` containing every active membership of `principal.userId` where the caller's own role keys on that membership are granted `org-admin.users.manage`. Evaluate each hat with `FeatureAccessResolver` built for that hat's principal, not by checking whether the org's checklist enables the key for any role. A Network User must not count as an administrator of the Network just because Network Admin holds the key.
- **Assignment service & routes (R4, R5, R8):**
  - Service [apps/api/src/services/featureAccess/featureAssignmentService.ts](apps/api/src/services/featureAccess/featureAssignmentService.ts) + controller [apps/api/src/controllers/featureAssignmentController.ts](apps/api/src/controllers/featureAssignmentController.ts).
  - Routes (all behind `requireFeature(dataSource, 'org-admin.users.manage')`):
    - `GET /api/users/:slug/memberships/:orgSlug/feature-assignments` (returns active assignments by default, plus `networkPractices` and `eligibleFeatureKeys`) and `POST /api/users/:slug/memberships/:orgSlug/feature-assignments` on [apps/api/src/routes/users.ts](apps/api/src/routes/users.ts).
    - `PATCH /api/feature-assignments/:slug` and `POST /api/feature-assignments/:slug/revoke` on new [apps/api/src/routes/featureAssignments.ts](apps/api/src/routes/featureAssignments.ts), mounted at `/api/feature-assignments` in [apps/api/src/app.ts](apps/api/src/app.ts).
  - Enforced rules:
    - Caller must administer the target Network (`isOperator` with `org-admin.users.manage` on Platform checklist, or Network in `administeredOrgIds`); caller does **not** need to hold `featureKey`.
    - **No self-assignment:** reject `POST` and `PATCH` with `403` + `AUTHZ_FORBIDDEN` when `targetUser.id` equals `principal.userId` **or** `principal.homeUserId`, always. Under impersonation these differ, and neither the operator nor the impersonated user may be the target. This applies on both web and assistant.
    - Target org must be an active regular Network (`type = 1 && !isPracticeGroup`) with an active membership for `targetUser`; `featureKey` must be `networkAssigned: true`. Anything else (practice hat, practice-group hat, non-network-assigned key) is rejected with `400` (the codebase convention for request-validity problems), each with a distinct problem `detail`.
    - Target's role keys on that Network must have `org_feature_grant.enabled = true` for `featureKey` (ceiling check on `POST`; `400` when above the ceiling, AC2). Practice validation runs on `POST` and `PATCH`.
    - `practices` array must be non-empty and every slug must be in `resolveOpsScope(networkId).practices` (`400` otherwise).
    - **Concurrency & idempotency:** Inside `dataSource.transaction`, lock the target `user_org_membership` row `(user_id, org_id)` with `FOR UPDATE` before checking for an active `(user_id, org_id, feature_key)` assignment. If one exists on `POST`, return `200` with the existing active assignment (no duplicate row, no audit write); otherwise insert and return `201`. `PATCH` on a revoked assignment returns `409`; `POST /revoke` on an already-revoked assignment returns `200` idempotently without writing a second audit row.
    - Sets `granted_via` / `revoked_via` to `'assistant'` when `principal.authn?.method === 'assistant_bearer'` else `'web'`; `granted_by_user_id` / `revoked_by_user_id` = `principal.homeUserId`.
    - Writes `FEATURE_ASSIGNMENT_GRANTED`, `FEATURE_ASSIGNMENT_UPDATED`, `FEATURE_ASSIGNMENT_REVOKED` (`resourceType: 'user'`, `resourceId: targetUser.id`, `effectiveOrgId: networkOrg.id`) with `{ assignmentSlug, userSlug, networkSlug, featureKey, reasonCode, practices }` (or `beforePractices` / `afterPractices` on update, each `'all' | string[]`) and **never** `note`.
- **Access visibility service & routes (R9a, R9b, R9c):**
  - Service [apps/api/src/services/featureAccess/accessVisibilityService.ts](apps/api/src/services/featureAccess/accessVisibilityService.ts) + controller [apps/api/src/controllers/accessVisibilityController.ts](apps/api/src/controllers/accessVisibilityController.ts).
  - **R9a:** `GET /api/users/:slug/access?orgSlug=` on [apps/api/src/routes/users.ts](apps/api/src/routes/users.ts), registered after the router-level `r.use(requireFeature(dataSource, 'org-admin.users.manage'))` so it inherits the AC11 guard (R9c and the assignment routes on this router do the same).
    - Checks `assertNonclinicalAccess` (`403` if caller's `nonclinicalScope.kind === 'none'`).
    - If `?orgSlug=` is supplied, verify that org is in `administeredOrgIds` **first** (`403` if not, before checking whether `:slug` belongs to it so membership in unadministered orgs is never leaked).
    - Filters target user's active memberships to `administeredOrgIds` (plus `subjectIsVisibleToCaller` for unit-scoped practice/practice-group admins; `404` if user has zero visible hats).
    - For each visible hat, builds that hat's principal, runs `resolveEffectiveFeatures` + `resolveAssignedPractices`, loads `nonclinicalScope` display via `loadGrantDisplayMap`, and maps each feature decision to its exact R9a `plainReason`:
      - `granted === true`: `'granted by assignment'` (regular Network + `networkAssigned`, with practices by name & slug or `"entire network"`, assigner, channel, date, reason code) else `'granted by role'`.
      - `reason === 'not-assigned'`: `'not assigned'`.
      - `reason === 'not-granted'`: `'role not eligible'` when regular Network + `networkAssigned`, else `'not granted to the role'`.
      - `reason === 'phi-restricted'`: `'PHI restricted'`.
      - `reason === 'org-type-not-applicable'`: `'not applicable to this org type'`.
  - **R9b:** `GET /api/orgs/:slug/feature-holders?featureKey=&practiceSlug=` on [apps/api/src/routes/orgs.ts](apps/api/src/routes/orgs.ts) behind `requireFeature(dataSource, 'org-admin.users.manage')` (registered before `/:slug` `requireOperator`). Verifies `:slug` is in `administeredOrgIds` (`403` otherwise) and validates optional `practiceSlug` against the Network's `resolveOpsScope` practices (`404` if outside scope). Evaluates active members via `resolveEffectiveFeatures` + `resolveAssignedPractices`, returning either filtered holders (with `source: 'role' | 'assignment'` and practice set, narrowed by `practiceSlug` on Networks) or a member x feature summary + `countsByFeature` when `featureKey` is omitted.
  - **R9c:** `GET /api/users/:slug/access-history?orgSlug=&cursor=&limit=` on [apps/api/src/routes/users.ts](apps/api/src/routes/users.ts). Applies the same `?orgSlug=` pre-check (`403` if unadministered) and visible-hat check, then calls `queryAuditLogs` filtered strictly to those orgs and to `MEMBERSHIP_*`, `FEATURE_ASSIGNMENT_*`, role/scope-changing `USER_UPDATED`, and `FEATURE_OVERRIDE_UPDATED` for those orgs, returning paginated redacted rows with assigner/channel metadata and never `note`.
  - Each R9a/R9b/R9c read emits an access-metadata audit row (`USER_ACCESS_READ`, `ORG_FEATURE_HOLDERS_READ`, `USER_ACCESS_HISTORY_READ`) with zero per-person payload in `details` (only org/user slug, filter keys, and counts).
- **Assistant bearer parity (R11 & AC14):**
  - Admit the 4 new GET routes for composed bearer requests in [apps/api/src/mcp/assistantBearerRoutes.ts](apps/api/src/mcp/assistantBearerRoutes.ts).
  - Admit the 3 assignment write routes (`POST /api/users/:slug/memberships/:orgSlug/feature-assignments`, `PATCH /api/feature-assignments/:slug`, `POST /api/feature-assignments/:slug/revoke`) for composed bearer writes in [apps/api/src/mcp/assistantBearerWriteRoutes.ts](apps/api/src/mcp/assistantBearerWriteRoutes.ts) via a dedicated `FEATURE_ASSIGNMENT_BEARER_WRITE_ROUTES` list (preserving `ASSISTANT_BEARER_WRITE_ROUTES === catalogWriteRoutes()` until QVR-171 replaces the IWMS-only catalog), carving out **only** `/api/users/:slug/memberships/:orgSlug/feature-assignments` from the `/api/users` never-agent prefix so user/membership CRUD stays blocked until QVR-171 ships. The current matcher handles only `<path>`, `<path>/<slug>`, and `<path>/<slug>/<suffix>` with suffix `members` or `confirm`. Extend it for the two-slug users path and the `revoke` suffix, and update the "never-agent may not overlap the write allowlist" invariant test to name this one carve-out. Reads need no carve-out, because `isAssistantBearerReadRoute` does not consult the never-agent list. The new GET routes carry slugs, so they need pattern matches rather than exact keys in `ASSISTANT_BEARER_READ_ROUTES`.
  - Note: platform-operator bearer connection stays gated by `operator_not_allowed` until QVR-171 enables `platform.assistant_mcp_operator`; customer Network Admin assistant bearers work immediately on all 7 routes via composed requests through the existing 5 write gates and rate buckets.

---

## Slice 5 — API Client (`packages/api-client`) & Web UI (`apps/web`)

- **API client** ([packages/api-client/src/users.ts](packages/api-client/src/users.ts), [packages/api-client/src/orgs.ts](packages/api-client/src/orgs.ts), [packages/api-client/src/vcp.ts](packages/api-client/src/vcp.ts), new [packages/api-client/src/featureAssignments.ts](packages/api-client/src/featureAssignments.ts), wired in [packages/api-client/src/client.ts](packages/api-client/src/client.ts) and exported in [packages/api-client/src/index.ts](packages/api-client/src/index.ts)):
  - Methods for all 7 QVR-176 endpoints plus `vcp.getPlannerBindTargets(xOrgContext?)`, validating responses with `parseWithSchema` (`R4.9`).
- **Web hooks** ([apps/web/src/hooks/useFeatureAssignments.ts](apps/web/src/hooks/useFeatureAssignments.ts), [apps/web/src/hooks/useAccessVisibility.ts](apps/web/src/hooks/useAccessVisibility.ts)):
  - React Query hooks with `xOrgContext` isolation and mutations that invalidate `['feature-assignments', ...]`, `['user-access', userSlug]`, `['user-access-history', userSlug]`, `['org-feature-holders']`, and `['featureAccess']`.
- **Memberships panel — Assigned features (R5):**
  - Add `NetworkFeatureAssignmentsSection` under [apps/web/src/components/users/](apps/web/src/components/users/) rendered inside [apps/web/src/components/users/UserMembershipsPanel.tsx](apps/web/src/components/users/UserMembershipsPanel.tsx) for each active regular Network hat (`orgType === 1 && !isPracticeGroup`).
  - Displays feature label, practice scope ("Entire network" or practice badges), reason code, assigner + channel + date; supports **Assign feature** dialog (feature picker filtered to ceiling-eligible keys, entire-network vs practice checklist limited to `networkPractices`, reason code, optional note), **Edit practices**, and **Revoke**; includes loading, empty, and error states.
- **User detail — Access tab (R9d):**
  - Add second tab `Access` (`value="access"`) beside `Memberships` in both [apps/web/src/routes/users/[userSlug].tsx](apps/web/src/routes/users/[userSlug].tsx) and [apps/web/src/routes/admin/orgs/[slug]/users/[userSlug].tsx](apps/web/src/routes/admin/orgs/[slug]/users/[userSlug].tsx).
  - Component [apps/web/src/components/users/UserAccessTab.tsx](apps/web/src/components/users/UserAccessTab.tsx): renders per-hat effective access (R9a) with plain-language reason badges and assignment details, plus paginated access history (R9c) with loading, empty, and error states.
- **Users list — "Has feature" & Network practice filter (R9d):**
  - Update [apps/web/src/components/users/UserList.tsx](apps/web/src/components/users/UserList.tsx) to read initial `?featureKey=` / `?practiceSlug=` query params (so links from Feature Access pre-filter cleanly) and render a "Has feature" select (powered by R9b `useOrgFeatureHolders`) plus, on regular Networks, a companion Practice filter (`practiceSlug`), preserving loading, empty, and error states.
  - **Location read decoupling on Networks:** `UserList` previously called `useLocationsList` (`GET /api/locations`) for work-location names, the location filter, and Add/Edit User pickers. After the bind-picker decoupling and R7 flip, a Network Admin with `org-admin.users.manage` and no facilities assignment gets `403` on `/api/locations` (and must keep getting `403`, per AC1). Instead of widening `/api/locations` or hiding work locations from user admins, add `GET /api/users/location-options` behind `requireFeature('org-admin.users.manage')` returning only `{ id, slug, name, deactivatedAt }` for the effective org (respecting non-clinical scope), and switch `UserList` / `AddUserForm` / `EditUserDialog` to it. [apps/web/src/components/users/NonclinicalAccessFields.tsx](apps/web/src/components/users/NonclinicalAccessFields.tsx) needs no gating: it renders only for practice and practice-group hats, whose managers keep facilities by role (R6). Add tests verifying a Network Admin without facilities gets `403` on `/api/locations` while still seeing and setting work locations via `/api/users/location-options`.
- **Feature Access operator page — Holder counts & ceiling copy (R9d):**
  - Update [apps/web/src/routes/admin/feature-access/OverridesEditor.tsx](apps/web/src/routes/admin/feature-access/OverridesEditor.tsx) and [apps/web/src/routes/admin/feature-access/AppFeatureAccessAccordion.tsx](apps/web/src/routes/admin/feature-access/AppFeatureAccessAccordion.tsx) to fetch R9b summary counts for the selected org, display the holder count per key linking to `/admin/orgs/:slug/users?featureKey=<key>`, and label network-assigned rows on regular Networks as "Eligible roles (per-person assignment)".
- **VCP Planner bind picker update:**
  - Switch [apps/web/src/components/vcp/VcpPlanStructureTree.tsx](apps/web/src/components/vcp/VcpPlanStructureTree.tsx) from `useLocationsList` / `useOperatingUnitsList` to `useVcpPlannerBindTargets` (`GET /api/vcp/planner/bind-targets`), updating [apps/web/src/__tests__/vcp/structureTree.smoke.test.tsx](apps/web/src/__tests__/vcp/structureTree.smoke.test.tsx).

---

## Slice 6 — Strict IWMS Flip Migration (R7)

- Mark `operational.facilities.manage` and `operational.equipment.manage` with `networkAssigned: true` in [packages/types/src/featureCatalog.ts](packages/types/src/featureCatalog.ts).
- **Forward-only flip migration [apps/api/src/migrations/1745645100141-IwmsNetworkAssignedFlip.ts](apps/api/src/migrations/1745645100141-IwmsNetworkAssignedFlip.ts):**
  - Creates **no** assignments.
  - Queries active regular-Network memberships (`org.type = 1 AND org.is_practice_group = 0 AND org.deactivated_at IS NULL AND m.deactivated_at IS NULL AND u.deactivated_at IS NULL`) whose derived role (`org_admin` / `org_user`) has `org_feature_grant.enabled = 1` for `operational.facilities.manage` or `operational.equipment.manage` and no active `user_feature_assignment` for that key.
  - Writes one summary audit row (`IWMS_NETWORK_ASSIGNED_FLIP`, `actor_user_id = NULL`, `actor_org_id = platformOrgId`, `resource_type = 'feature_access'`, `details: { systemActor: '1745645100141-IwmsNetworkAssignedFlip', flippedKeys, membershipsLostByKey, distinctMembershipsLost }`) with counts only and zero user identifiers.
  - Forward-only `down()` no-op (documented per QVR-261 convention).
  - Register in [apps/api/src/db/data-source.ts](apps/api/src/db/data-source.ts) and regenerate [infra/ops/sanitize/image-migrations.json](infra/ops/sanitize/image-migrations.json).

---

## Slice 7 — Docs, ADR-0021 & `pnpm updocs` (R10)

- Add [docs/adr/0021-network-per-person-feature-assignment.md](docs/adr/0021-network-per-person-feature-assignment.md) and index it in [docs/adr/README.md](docs/adr/README.md); add a pointer note in [docs/adr/0004-feature-catalog-authorization.md](docs/adr/0004-feature-catalog-authorization.md); add an accepted-tradeoff row in [docs/dev/engineering-standards.md](docs/dev/engineering-standards.md) (`R0.5`).
- Update:
  - [docs/features-roles-and-shells.md](docs/features-roles-and-shells.md) (§3, §5)
  - [docs/identity-and-auth-architecture.md](docs/identity-and-auth-architecture.md) (§2.2.1, §6.3, §6.5, §8.4, §8.5, §9, §12)
  - [docs/identity-and-auth-operations.md](docs/identity-and-auth-operations.md) (§9.2.1)
  - [docs/iwms-operations-and-portfolio-scoping.md](docs/iwms-operations-and-portfolio-scoping.md) (§2a)
  - [docs/assistant-mcp-operations.md](docs/assistant-mcp-operations.md) (agent acts as its user on assignment & visibility routes)
- Run `pnpm updocs` (`pnpm --filter @quiver/api docs:sync`) and verify operator-docs link rules (no links to `AGENTS.md`, `docs/architecture/*`, or `.cursor/*`).

---

## Slice 8 — Verification Matrix (AC1–AC15)

- **Types unit tests:** `networkAssigned` catalog guard (rejects clinical and `org-admin.*`), Zod schema tests.
- **API unit tests:** `resolveEffectiveFeatures` (`not-assigned`, `practice-not-assigned`, PHI still wins), `resolveAssignedPractices`, `queryAuditLogs` cursor/action filters, `assistantBearerRoutes` / `assistantBearerWriteRoutes` carve-out tests (verifying `/api/users/*` CRUD remains blocked).
- **Test catalog for AC5 and AC6:** these suites `vi.mock` `apps/api/src/services/featureAccess/networkAssignedCatalog.ts` so the route stack sees `financial.dashboard.portfolio` (AC6) and `marketing.support_lists` (AC5: business family, in `PHI_FEATURE_KEYS`) as network-assigned. The real catalog is untouched, and the types guard test still runs against it.
- **API MySQL integration tests** (seeded Network with practices A, B, C, practice group, unrelated org Q, and operator):
  - `AC1` peer isolation on `GET /api/locations` and `/api/me/feature-access` (including Network Admin with `vcp.planner` ON verifying `GET /api/locations` still denies without facilities assignment while `GET /api/vcp/planner/bind-targets` works).
  - `AC2` role ceiling rejection + dynamic denial when ceiling is lowered.
  - `AC3` grant → 200 → revoke → 403 + `FEATURE_ASSIGNMENT_REVOKED` + soft-revoked row retained.
  - `AC4` no self-assignment (`POST` and `PATCH`, web + assistant), missing `org-admin.users.manage` 403, access admin without facilities can assign facilities, practice / practice-group / non-network-assigned key rejected.
  - `AC5` network-assigned PHI key with `canAccessPhi = false` still returns `phi-restricted`.
  - `AC6` practices per feature (facilities A & B, portfolio financials all): locations/contracts/licenses filter to A & B, location at C returns 404, `X-Org-Context: C` returns 403 with `practice-not-assigned` on facilities and 200 on financials, PATCH to A only takes effect immediately + audits before/after, removing A from ops scope prunes A with system actor, removing B revokes assignment.
  - `AC7` practices and practice groups unchanged after R7 flip.
  - `AC8` R7 flip migration revokes unassigned Network IWMS access, post-flip assignment restores access, summary audit row has counts only. "IWMS routes" includes the host gates that call `FeatureAccessResolver.isFeatureEnabled` directly: an unassigned Network member gets `403` on a location-hosted document (`hostFeatureProblem`) and on a location-hosted external credential (`assertHostFeature`), and an empty host-type list from `allowedDocumentHostTypeCodes`.
  - `AC9` `MEMBERSHIP_UPDATED` and `USER_UPDATED` before/after values; assignment audit details omit `note`; assistant grant sets `granted_via = 'assistant'` and `details.assistant`.
  - `AC10`–`AC13` R9a truthfulness (asserted directly against real route guards & row filters, including `role not eligible` vs `not granted to the role`), R9a/R9b/R9c visibility boundaries (P admin never sees Q; `?orgSlug=Q` returns 403 without leaking membership; 403 without `org-admin.users.manage`; operator sees all), R9b `practiceSlug` filter and pre-flip count matching R7 summary row, R9c history filtering & pagination, and R9 metadata-read audit rows without per-person payloads.
  - `AC14` assistant bearer parity across all 7 QVR-176 routes (customer Network Admin via composed bearer, allowed and denied cases, plus write gates).
- **Security review (spec Rollout step 2):** Blackhat reviews the practice-aware resolver (`FeatureAccessResolver.decide`) and every row-filter call site before the PR moves to merge review. This is the card's main tenancy change: a Network member with selected practices cannot switch into an unlisted practice.
- **Sanitize & Web verification:** `pnpm --filter @quiver/sanitize test`, `pnpm --filter @quiver/sanitize generate:image-schema -- --check`, web component/smoke tests for Memberships assigned features, Access tab, Users feature filter, Feature Access holder counts, and `VcpPlanStructureTree`, plus root typecheck/lint/build.

---

## Combined Release Runbook (QVR-261 + QVR-171 + QVR-176)

QVR-176 owns this combined release runbook because it carries the strict IWMS flip (R7). QVR-171 is built on top of QVR-176's branch and ships in the same production release train, so R9 visibility and the R7 IWMS flip deploy together (there is no separate pre-flip R9b window in production). QVR-171's plan points here.

1. **Merge & deploy order (single production release train):**
   - **Stage 1:** QVR-261 practice-group roles + Platform-type guard (**already merged to `master`** at `3ca832bf`).
   - **Stage 2:** QVR-176 assignment tables, resolver, row filters, R5/R9 routes & UI, and R7 strict IWMS flip (`networkAssigned: true` on `operational.facilities.manage` and `operational.equipment.manage` + migration `1745645100141-IwmsNetworkAssignedFlip.ts`), merged together with QVR-171's guards, lossless audit, platform reads, daily writes, and operator MCP tools over R5/R9. Do **not** cut a production release tag until the combined QVR-176 + QVR-171 branch is verified in test.
2. **Post-flip operator switch, location-guard check, and reassignment manifest (production, immediately after the deploy and migration `1745645100141` complete; no database snapshot, R7):**
   - `platform.assistant_mcp` and `platform.assistant_mcp_write` are already on in production (no step to turn them on). An authorized operator enables `platform.assistant_mcp_operator` in production (`/admin/platform-settings`), connects their operator assistant with write scope (tick **Let the assistant make changes** on the consent page), and verifies the grant shows **Read and make changes** in `/settings/assistant`.
   - For every active regular Network (`type = network`, `is_practice_group = false`), confirm `org-admin.locations.manage` remains **off** on regular Network roles (`org_admin`, `org_user`) so `/api/locations` cannot bypass per-person `operational.facilities.manage` assignment.
   - Because R9 deploys in the same release as the R7 flip, build the reassignment manifest from the **post-flip** active regular-Network members whose role ceiling grants `operational.facilities.manage` or `operational.equipment.manage` and whose effective status in R9a (`GET /api/users/:slug/access`) is `not-assigned` (reachable via the org's Users roster / QVR-171 access tools). Cross-check the total `not-assigned` counts per key and distinct members against the `IWMS_NETWORK_ASSIGNED_FLIP` summary audit row (`membershipsLostByKey`, `distinctMembershipsLost`) written by migration `1745645100141`.
3. **Post-flip reassignment (same deploy window):**
   - Immediately after verifying the post-flip manifest against `IWMS_NETWORK_ASSIGNED_FLIP`, the operator's agent iterates the approved subset of people from the manifest and creates assignments (`POST /api/users/:slug/memberships/:orgSlug/feature-assignments`) with each person's intended practice scope (`"all"` or selected practice slugs) and reason code `role_responsibility`.
   - Confirm each Network's post-flip R9b holder list (`GET /api/orgs/:slug/feature-holders?featureKey=operational.facilities.manage` and `?featureKey=operational.equipment.manage`) matches expectations and spot-check `/api/me/feature-access` / `/api/locations`.
4. **Fallback (human web path):**
   - If `platform.assistant_mcp_operator` is not enabled or the agent cannot finish reassignment, an authorized operator (or each Network's org admin with `org-admin.users.manage`) opens each user's detail page (`/admin/orgs/:slug/users/:userSlug` → **Memberships** → **Assigned features**) and enters the same assignments from the post-flip manifest on the web.
