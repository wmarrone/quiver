# ADR-0021 — Per-person feature assignment and per-practice scope on regular Networks

**Status:** Accepted  
**Date:** 2026-11-27  
**Deciders:** mark.gidman@aa  
**Linear:** QVR-176

## Context

Under [ADR-0004](0004-feature-catalog-authorization.md), customer capabilities are feature keys in `@quiver/types`, stored as per-org × per-role checklists in `org_feature_grant`. That model works cleanly for practices and practice-group Networks (`is_practice_group = true`), which use the three practice roles (`practice_manager`, `practice_provider`, `practice_pcc`) plus operating-unit row filters.

Regular Networks (`org.type = 1, is_practice_group = false`) have only two roles (`org_admin`, `org_user`) and sit above a portfolio of multiple practices. Real network staff — facilities managers, equipment coordinators, finance analysts, user administrators — rarely share identical business responsibilities or identical practice portfolios. Granting IWMS (`operational.facilities.manage`, `operational.equipment.manage`) to an entire Network role gave every peer in that role access to every practice in the Network, including Network Admins whose only job was managing users.

Adding more coarse roles (`network_facilities_manager`, `network_equipment_manager`, ...) would multiply role × feature checklists without solving per-practice scoping and would blur the two-flag identity model (`is_admin`, `is_provider`).

## Decision

1. **Per-person feature assignment on regular Networks (`networkAssigned: true`).**
   - A feature in [`packages/types/src/featureCatalog.ts`](../../packages/types/src/featureCatalog.ts) may declare `networkAssigned: true`. Only **business-family** features may carry this flag — never clinical features and never `org-admin.*` features (enforced by a catalog unit test).
   - For a regular Network hat (`org.type = 1, is_practice_group = false`), `org_feature_grant` remains the **role eligibility ceiling**. When a feature has `networkAssigned: true`, passing the role ceiling is necessary but no longer sufficient: the user must also hold an **active row** in `user_feature_assignment` for `(user_id, org_id, feature_key)`.
   - Practices, practice-group Networks, Support Services, Investors, and Platform are completely unchanged by `networkAssigned: true`; they continue to resolve from `org_feature_grant` alone.
   - PHI enforcement (`canAccessPhi === false` → `phi-restricted`) still wins before assignment checks.

2. **Per-practice scope on each assignment.**
   - Every active `user_feature_assignment` carries `all_practices` (entire current and future portfolio) or one or more child rows in `user_feature_assignment_practice` naming specific practices in the Network's active ops scope.
   - Every network business surface filters reads and writes by the caller's active practice set for that feature (`resolveAssignedPractices`). Uncovered practices are absent from lists and return `404` on single-record get/update/delete; `networkWide` rows and Network-org-hosted documents/credentials require `all_practices = true` (`403` `practice-not-assigned` under selected-practices); downward `X-Org-Context` into any uncovered cross-org target (practice, practice group, or sub-network) returns `403` with `practice-not-assigned`.
   - **Vendor-hosted external credentials exemption (confirmed):** Vendor records are shared directory data rather than practice-owned rows. Vendor-hosted external credentials check the host feature grant (`operational.facilities.manage`) without per-practice scoping, so a Network user with a selected-practices facilities assignment may still access Network-owned vendor credentials. Location-, equipment-, and org-hosted credentials enforce per-practice scoping and Network-org `403` under selected-practices.
   - When a practice leaves the Network's ops scope (portfolio/holding edge deleted or practice deactivated) or the Network flips to a practice group / deactivates / membership is removed, a transactional pruning cascade removes affected `user_feature_assignment_practice` rows and soft-revokes any assignment left with zero practices (or all active assignments when the hat leaves regular-Network status), auditing with `actor_user_id = null`, `actor_org_id` = Platform org, `effective_org_id` = Network org, `details.systemActor = 'feature-assignment-pruner'`, and `revoked_via = 'system'`.

3. **Strict cutover for IWMS (R7) and non-IWMS location pickers.**
   - `operational.facilities.manage` and `operational.equipment.manage` flip to `networkAssigned: true` with no backfill of `user_feature_assignment` rows. Forward-only migration `1745645100141-IwmsNetworkAssignedFlip` records one `IWMS_NETWORK_ASSIGNED_FLIP` summary audit row (counts only, zero user identifiers).
   - VCP Planner bind targets move off IWMS `/api/locations`, `/api/operating-units`, and `/api/location-tags` onto dedicated `GET /api/vcp/planner/bind-targets` behind `requireFeature('vcp.planner')`, so a Network user with VCP Planner does not leak IWMS access. `VcpBindTargetLocation` and `VcpBindTargetOperatingUnit` retain numeric `id` and `orgId` fields solely to match the existing `LocationResponse` / `OperatingUnitResponse` contract consumed by `VcpPlanNode.locationId` / `operatingUnitId` binding mutations, while all routes remain slug-addressed.
   - User work-location pickers and the Users list Location filter move off `/api/locations` onto dedicated `GET /api/users/location-options` behind `requireFeature('org-admin.users.manage')`, returning only `{ id, slug, name, deactivatedAt }` for the effective org (respecting non-clinical scope). A Network Admin without a facilities assignment can still see and assign users' work locations while continuing to receive `403` on `/api/locations`.

4. **Administration, separation of duties, access visibility, and agent identity.**
   - Assignment CRUD (`GET/POST /api/users/:slug/memberships/:orgSlug/feature-assignments`, `PATCH /api/feature-assignments/:slug`, `POST /api/feature-assignments/:slug/revoke`) and access visibility (`GET /api/users/:slug/access`, `GET /api/users/:slug/access-history`, `GET /api/orgs/:slug/feature-holders`) are gated by `requireFeature('org-admin.users.manage')` and scoped to orgs the caller administers.
   - Self-assignment (`POST` / `PATCH` targeting `principal.userId` or `principal.homeUserId`) is always denied (`403` + `AUTHZ_FORBIDDEN`) across web, impersonation, and assistant paths.
   - Free-text `note` stays on `user_feature_assignment` (`scrub_fake` in sanitize map v17) and is **never** written into `audit_log.details`.
   - **The agent is its user:** Assistant calls over composed bearer tokens do not use a service account or elevated AI privilege. The assistant runs as the authenticated human user with that human's exact grants, org administration boundary, self-assignment prohibition (`userId` and `homeUserId`), and write/rate gates, tagging mutations with `granted_via = 'assistant'` / `revoked_via = 'assistant'` and `details.assistant` in `audit_log`.
   - **Accepted agent tradeoff:** All 7 assignment and visibility routes are admitted on composed assistant bearer requests via a narrow carve-out for the `/api/users/:slug/memberships/:orgSlug/feature-assignments` subpath only, leaving general `/api/users` CRUD blocked until QVR-171 ships. Operator assistant bearer connections remain blocked behind `platform.assistant_mcp_operator` until QVR-171 lands; customer Network Admins can use their assistant on these 7 routes immediately, and operators inherit the same routes once QVR-171 enables the operator switch.

## Conditions this decision must meet

1. **Single catalog and single resolver.** `networkAssigned` lives in `@quiver/types` (`featureCatalog.ts`), never in a parallel table or frontend-only list. `FeatureAccessResolver` / `resolveEffectiveFeatures` and `resolveAssignedPractices` remain the sole decision path.
2. **Ceiling is dynamic.** Lowering a role's `org_feature_grant` immediately denies access even if an active `user_feature_assignment` row still exists (without deleting the row).
3. **Zero self-assignment and zero unadministered leakage.** Both `userId` and `homeUserId` are blocked from self-grant/edit; `?orgSlug=` visibility filters check caller administration before inspecting target membership (`403`, never leaking existence).
4. **Metadata-read audits and lossless diffs.** Every R9a/R9b/R9c read emits an audit row containing slugs, filters, and counts only; `MEMBERSHIP_UPDATED` and `USER_UPDATED` record before/after values; `note` never enters `audit_log.details`.
5. **No IWMS backfill on cutover.** Migration `1745645100141` creates zero assignments; because R9 visibility and the R7 flip ship in the same release train, operators build the reassignment manifest from post-flip role-eligible `not-assigned` members cross-checked against the `IWMS_NETWORK_ASSIGNED_FLIP` summary audit row, and confirm `org-admin.locations.manage` stays off on regular Network roles.

## Consequences

- Network Admins and Network Users no longer receive IWMS access simply from their role; access is explicit per person and per practice, with an auditable reason code and channel (`web` vs `assistant`).
- Every new business feature marked `networkAssigned: true` in the future automatically inherits assignment CRUD, practice scoping, access visibility, and pruning without new tables or routes.
- VCP Planner and Users work-location pickers no longer assume a Network Admin can read `/api/locations`.
- Because there are no permission groups or per-person deny overrides, every access question resolves cleanly from `org_feature_grant` (ceiling) + `user_feature_assignment` (additive per-person grant) + `canAccessPhi` (PHI boundary).

## Alternatives considered

- **Adding specialized Network role keys** (`network_facilities`, `network_equipment`, ...): Declined. Still cannot express per-practice scope (A & B vs C) and would require combinatorial roles as more business features adopt per-person assignment.
- **Permission groups or per-person deny rules:** Declined. Named groups add a second indirection layer (user → group → feature × practice) that obscures why a user holds access and creates group-drift maintenance at small-to-medium Network headcount. Per-person denies turn a straightforward additive allowlist into precedence rules where reviewers must check both grants and exceptions; when a capability should not be granted broadly by role, mark it `networkAssigned: true` (or disable the role grant) instead of layering per-person denies.
- **Reusing `user_operating_unit_grant` on regular Networks:** Declined. Operating units belong to practices and practice groups, not regular Networks; Network scope is practice-level and varies per feature (e.g. facilities on A & B, portfolio financials on all practices).
- **Backfilling assignments during the R7 flip:** Declined. Backfilling everyone who previously had role-based access would preserve the over-broad peer access the change exists to remove.

## Revisit triggers

- A clinical feature needs per-person Network assignment (currently forbidden by R1/AC4; requires a HIPAA clinical-access review).
- A non-Network org type (e.g. Support Service) needs per-person per-client feature assignment.
- Assignment volume per org makes unpaginated `GET /api/orgs/:slug/feature-holders` slow (> ~500 active members per org).
