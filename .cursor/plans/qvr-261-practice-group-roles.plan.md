---
name: QVR-261 practice-group roles
overview: Give practice-group (Network with is_practice_group) memberships the practice roles Manager, Provider, and PCC across @quiver/types, apps/api (role derivation, grant materialization, rollout migration 1745645100139, org flag/type flip re-key, Provider flag, list_my_orgs), apps/web (user forms/dialogs/list, org switcher, Feature Access defaults & overrides editors), and operator docs (pnpm updocs). Plan commit on single-PR branch qvr-261; implementation follows on this same branch after review clearance.
todos:
  - id: open-questions
    content: Resolve open questions Q-1 through Q-5 with LeBron (and Blackhat where flagged) before writing implementation code
    status: pending
  - id: types-role-derivation
    content: "Slice 1 (@quiver/types): orgUsesPracticeRoles, roleKeysForUser(orgType, isPracticeGroup, isAdmin, isProvider), roleKeysForOrg, IWMS_FEATURE_KEYS, FEATURE_DEFAULT_ORG_GROUPS, defaultFeatureEnabled practice-group branch, MyOrgMembershipResponse.isPracticeGroup, shared role label formatter"
    status: pending
  - id: api-grants-and-rekey
    content: "Slice 2 (apps/api): principal/impersonation/membership plumbing, grant materialization callers, shared rekeyPracticeGroupGrants service, orgController R4 on/off/type-change re-key + audit, R5 Provider flag + 422 copy, R8 list_my_orgs labels"
    status: pending
  - id: rollout-migration
    content: "Slice 3 (migration 1745645100139): single-transaction stored feature_default copy, org_feature_grant re-key, active+deactivated membership & user-mirror is_provider backfill, per-active-membership difference check, per-org FEATURE_OVERRIDE_UPDATED + summary audit row"
    status: pending
  - id: web-ui
    content: "Slice 4 (apps/web): ShellSelector & SelectOrgPage labels, split role-UI vs non-clinical props in UserList/AddUserForm/EditUserDialog/AddUserMembershipDialog/UserMembershipsPanel, Practice group column group in DefaultsEditor & buildDefaultsState, OverridesEditor"
    status: pending
  - id: tests-and-docs
    content: "Slice 5 (tests & docs): QVR-261-AC1..AC11 tests, update affected existing fixtures/tests, update R9 docs and run pnpm updocs, run full lint/typecheck/migration:lint/unit+integration suite"
    status: pending
isProject: false
---

# QVR-261: Practice-group roles (Manager, Provider, and PCC)

This file is the build plan for **QVR-261** under the single-branch, single-draft-PR flow (Mark, 2026-11-26, relayed by LeBron in `bbaaf84f`). This first commit changes only `.cursor/plans/`. Code, migration, test, and doc edits follow on this same branch (`qvr-261`) only after Bob, Blackhat, and Radar clear the plan (or a human approves it) and Ford starts the build run. The implementation commits will not edit or delete this plan file.

- **Base commit (master):** `0814cb5bc2c6529ece4a0cdfa970e046ebe2d51f` (all `file:line` citations below are verified against this SHA).
- **Card copy `updatedAt`:** `2026-11-27T03:59:02.404Z` (`human:spec`, authored by Mark Gidman; agents plan from it and do not rewrite it).
- **Research brief:** None in `docs/research/`; the attached card copy and requirements verdicts are the brief.
- **PHI / compliance boundary:** No patient data, real IDs, credentials, hostnames, ARNs, env values, or log output appear in this plan, in tests, or in PR text. All test fixtures use invented data.

---

## Open questions

Open questions are listed first so LeBron (and Blackhat where flagged for security, authz, or audit evidence) can rule before implementation starts. The builder does not silently decide any of these.

### Q-1 [Flagged for Blackhat — authz]: AC3 test entry point vs `GET /api/locations` (`vcp.planner` gate)

- **Conflict found on master `0814cb5b`:** Card AC3 says: *"After the migration, the Manager gets 200 on `GET /api/locations` and the Provider gets 403. An authorized user clears the Provider flag on one member, making them a PCC, and turns facilities on for Provider only. The Provider now gets 200, and the PCC still gets 403."*
- On master `0814cb5b`, `apps/api/src/routes/locations.ts:14-18` gates `GET /api/locations` with `requireAnyFeature(dataSource, ['org-admin.locations.manage', 'operational.facilities.manage', 'vcp.planner'])` so VCP Planner users can read locations for scope pickers.
- Under R2's default table, `vcp.planner` is **on** for `practice_manager`, `practice_provider`, and `practice_pcc` on practice groups. Therefore, after R3's migration on a default-template practice group, a Provider receives **200** (not **403**) on `GET /api/locations` because `vcp.planner` satisfies `requireAnyFeature`.
- By contrast, routes gated **solely** on IWMS keys — `GET /api/vendor-contracts` (`apps/api/src/routes/vendorContracts.ts:9`, `operational.facilities.manage`), `GET /api/ops-licenses` (`apps/api/src/routes/opsLicenses.ts:9`, `operational.facilities.manage`), `POST /api/locations` (`apps/api/src/routes/locations.ts:19-24`, `org-admin.locations.manage` or `operational.facilities.manage`, **not** `vcp.planner`), and `GET /api/equipment` (`apps/api/src/routes/equipment.ts:9`, `operational.equipment.manage`) — return **200** for Manager and **403** for Provider right after R3, and flip Provider to **200** while PCC stays **403** when `operational.facilities.manage` is enabled for Provider only.
- **Question:** Should AC3 test against pure IWMS routes (`GET /api/vendor-contracts` and `POST /api/locations` for `operational.facilities.manage`, plus `GET /api/equipment` for `operational.equipment.manage`), leaving `GET /api/locations`'s `vcp.planner` read allowance intact (recommended)? Or should AC3 test `GET /api/locations` with `vcp.planner` explicitly disabled in the test fixture (or alter the `GET /api/locations` guard — requires Blackhat authz ruling)?

### Q-2 [Flagged for Blackhat — authz / deploy safety]: Rolling-deploy window when R3 deletes `org_admin`/`org_user` grant rows in one deploy

- **Conflict / trade-off found on master `0814cb5b`:** Both deploy workflows (`.github/workflows/deploy-test.yml:250-288` and `.github/workflows/release-prod.yml:369-446`) run the one-off Fargate migration task to completion **before** `terraform apply` triggers the ECS rolling deploy (~3–5 minutes in prod with 3 tasks across 2 AZs, `release-prod.yml:439-440`).
- During that rolling window (and indefinitely if `terraform apply` or ECS convergence stops halfway after the migration succeeds), existing ECS API tasks running `0814cb5b` still derive `org_admin` and `org_user` for practice-group members (`packages/types/src/userRoles.ts:57-78`).
- R3 specifies one migration in one deploy that writes `practice_manager`, `practice_provider`, and `practice_pcc` rows *"then remove[s] that org's `org_admin` and `org_user` rows."* If `org_admin`/`org_user` rows are deleted in the same deploy's migration, practice-group requests routed to draining old API tasks see zero matching grant rows and fail closed with **403** until the new ECS tasks replace the old ones (or until a halted deploy rolls forward).
- **Options:**
  - **Option A (as specced in R3 — single deploy):** Delete `org_admin`/`org_user` inside `1745645100139-PracticeGroupRoles.ts`. Matches R3 and AC2/AC6 literally (no stale `org_admin`/`org_user` rows exist after the migration); accepts a brief ~3–5 minute fail-closed window for practice-group members hitting old tasks during ECS rollout, and requires rolling forward (finishing Terraform apply) if deploy halts after the migration step. (`pnpm migration:lint` passes because it inspects DDL, not DML `DELETE`.)
  - **Option B (two-deploy expand-then-contract):** Deploy 1 (expand) writes `practice_*` rows alongside the existing `org_admin`/`org_user` rows (zero lockout on draining old tasks or mid-deploy halt; per-org overrides UI/API filters to `roleKeysForOrg(org.type, org.isPracticeGroup)`), and a follow-up Deploy 2 (contract) deletes the retired `org_admin`/`org_user` rows on practice groups after ECS has converged. Note Option B diverges from R3's single-migration delete and AC6's immediate absence of `org_admin`/`org_user` rows until Deploy 2.
- **Question:** Confirm **Option A** (single deploy per R3, documenting the brief fail-closed window during ECS rollover) or **Option B** (two-deploy expand-then-contract).

### Q-3 [Flagged for Blackhat — authz]: R4 implicit practice-group exit when an org's type changes from Network (`isPracticeGroup = true`) to a practice type (`aud_practice = 2` or `ent_practice = 3`) or `platform = 0`

- **Edge case found on master `0814cb5b`:** `PATCH /api/orgs/:slug` (`apps/api/src/controllers/orgController.ts:385-419`; `packages/types/src/schemas/orgs.ts:122`) permits changing `type` from `network (1)` to any valid type code, implicitly clearing `isPracticeGroup` whenever `effectiveType !== network`.
- R4 says: *"Off (flag turned off, which is still blocked while group units exist, or the org's type changes away from Network, which clears the flag implicitly): `org_admin` ← Manager cells. `org_user` ← only the cells enabled for both Provider and PCC... Clear `is_provider` on every membership of that org and on the user-row mirror."*
- When `effectiveType` becomes `support_service (5)` or `investor (7)` (or stays `network (1)` with `isPracticeGroup = false`), the target org's role family is `org_admin`/`org_user` and `is_provider` is disallowed — R4's "off" re-key is exact.
- However, if a practice group's `type` is changed directly to `aud_practice (2)` or `ent_practice (3)`, the target org **still uses** `practice_manager`/`practice_provider`/`practice_pcc` and **allows** `is_provider`. Running the `org_admin`/`org_user` off-re-key on a `type = 2` or `3` org would leave `org_admin`/`org_user` rows on a practice (locking out every member) and strip `is_provider`. Similarly, changing an org's `type` to `platform (0)` would move it to `platform_admin`/`platform_user`.
- **Question:** Confirm that R4's "off" re-key (`org_admin`/`org_user` + clear `is_provider`) runs when the org leaves the practice-role family (`orgUsesPracticeRoles(prevType, prevPg) && !orgUsesPracticeRoles(nextType, nextPg)` — covering Network `isPracticeGroup: false`, `support_service`, and `investor`), while changing a practice group (`1, true`) to `aud_practice (2)` or `ent_practice (3)` preserves its `practice_*` grants and `is_provider` flags (recommended). Also confirm whether `PATCH /api/orgs/:slug` changing to `platform (0)` remains out of scope (or should be rejected).

### Q-4 [Flagged for Blackhat — authz]: AC2 "Reactivating the deactivated non-admin makes them a Provider" — exact reactivation path

- **Code reality on master `0814cb5b`:**
  - `PATCH /api/users/:slug` does not accept `deactivatedAt` (`packages/types/src/schemas/users.ts:53-74`), and `userController.ts:538` returns 404 for deactivated users.
  - `POST /api/users/:slug/memberships` (`apps/api/src/controllers/userOrgMembershipController.ts:181-182,202-205`) reactivates a deactivated `user_org_membership`, setting `row.isAdmin = parsed.value.isAdmin ?? false` and `row.isProvider = parsed.value.isProvider ?? false` — so omitting `isProvider` overwrites a migrated `row.isProvider = true` back to `false` (PCC).
  - `PUT /api/users/:slug/home-org` (`apps/api/src/controllers/userController.ts:969-982`) reactivates a deactivated membership in the target org carrying `user.isProvider` (which R3 sets when the practice group is the user's default org).
  - Direct reactivation of a deactivated user/membership (`deactivated_at = NULL` without overwriting `is_provider`) preserves the migrated `is_provider = 1` and immediately yields `practice_provider`.
- **Question:** Confirm whether AC2 should verify reactivation by clearing `deactivated_at` (and/or `PUT /api/users/:slug/home-org` carrying `user.is_provider = 1`) while keeping `POST /api/users/:slug/memberships` explicit (`isProvider` omitted → `false`, matching Mark's Q2 ruling `1c7e93ac`) — OR whether `POST /api/users/:slug/memberships` on reactivation should preserve `existing.isProvider` when `isProvider` is omitted in the request body (requires Blackhat authz sign-off if changing re-add semantics).

### Q-5 [Flagged for Blackhat — audit evidence]: R3 deactivated practice-group orgs & summary audit action name

- **(a) Deactivated orgs with `is_practice_group = 1`:** R3 says *"for every org with `is_practice_group = 1`"* (unlike `1745645100070-OrgFeatureGrantFreeze.ts:145` which filtered `deactivated_at IS NULL`). Processing all `is_practice_group = 1` orgs (active and deactivated, handling 0-grant deactivated orgs cleanly without error) ensures a later `PATCH /api/orgs/:slug { deactivatedAt: null }` never wakes up with stale `org_admin`/`org_user` rows, while running the before/after difference check on active memberships as R3 states. Confirm this is intended.
- **(b) Summary audit row action name and zero-org behavior:** Following `1745645100133-SoftDeleteEdgesOfDeactivatedOrgs.ts:71-100` and `docs/identity-and-auth-architecture.md:786` (`ORG_RELATIONSHIP_EDGE_BACKFILL`), we plan to write the R3 rollout summary audit row as:
  - `action`: `'PRACTICE_GROUP_ROLES_BACKFILL'` (added to `docs/identity-and-auth-architecture.md` §8.4)
  - `actor_user_id`: `NULL`, `actor_org_id`: platform org `id`, `effective_org_id`: `NULL`, `resource_type`: `'organization'`, `resource_id`: `NULL`, `ip_address`: `'0.0.0.0'`
  - `details`: `{ orgsRekeyed, membershipsSetToProvider, membershipsLostIwms, systemActor: '1745645100139-PracticeGroupRoles' }` (no per-person payload, no per-membership `MEMBERSHIP_UPDATED` rows, per Mark's Q3 ruling `740872cc`).
  - Confirm the action name `'PRACTICE_GROUP_ROLES_BACKFILL'` and whether an environment with `orgsRekeyed === 0` (such as a fresh test DB) should omit the summary row (matching `1745645100133:71-73`) or still emit a zero-count summary row.

---

## Settled before this plan

All requirements review R1 fold-ins and Mark's four rulings were folded into Mark's `human:spec` card description (`updatedAt: 2026-11-27T03:59:02.404Z`) and are locked inputs to this plan:

- **Mark Q1 (in card Summary, R2, R3, AC3):** IWMS keys (`operational.facilities.manage`, `operational.equipment.manage`, plus `operational.staff.manage` when QVR-152 lands) are **Manager-only** on practice groups (off for Provider and PCC on rollout and in templates). All other grants carry over cell for cell.
- **Mark Q2 (`1c7e93ac`):** New non-admin practice-group members added after ship do not auto-default to Provider; whoever adds them sets Provider or not (unchecked = PCC; JIT sign-in = `isProvider = false` → PCC; home-org move into a practice group carries `user.isProvider`).
- **Mark Q3 (`740872cc`):** Rollout audit is one `FEATURE_OVERRIDE_UPDATED` row per re-keyed org (system actor, before/after cells) plus one summary row with counts. No per-membership `MEMBERSHIP_UPDATED` rows on rollout.
- **Mark Q4 (`2bc9469e`):** `list_my_orgs` returns web-consistent role labels derived from `roleKeysForUser` and `roleKeyDisplayLabel` — `Manager`, `Provider`, and `PCC` (joined with `' · '`) for both practices and practice groups, and `Admin` / `User` for regular Networks and other customer types.
- **Mark Delivery (`bbaaf84f`):** Single branch `qvr-261`, single draft PR `QVR-261 Practice-group roles: Manager, Provider and PCC (implementation)`; plan as first commit, implementation after review clearance; only Mark merges to `master`.
- **LeBron R1 roll-up (`500b8659`) items 1–11, Bob R1 (`2542b0ee`) fold-ins 1–4, Blackhat R1 (`53bd23ef`) `BH261R-1..5`, Radar R1 (`e3f723d4`) `RD261R-1..6`:** All folded into card R1–R9 / AC1–AC11 and addressed item-by-item in this plan (see PR body for the verbatim traceability table). `RD261R-6` (QVR-176 AC7 wording note) needs no change in QVR-261.

---

## What exists today (master `0814cb5b`)

1. **Role derivation (`packages/types/src/userRoles.ts`):**
   - `ROLE_KEYS` (`:4-12`) and `ROLE_KEY_DISPLAY_LABELS` (`:20-28`: `practice_manager: 'Manager'`, `practice_provider: 'Provider'`, `practice_pcc: 'PCC'`, `org_admin: 'Admin'`, `org_user: 'User'`, `platform_admin: 'Admin'`, `platform_user: 'User'`).
   - `isPracticeOrgTypeCode(orgType)` (`:39-41`) and `orgUsesNonclinicalGrants(orgType, isPracticeGroup)` (`:44-46`).
   - `roleKeysForUser(homeOrgType, isAdmin, isProvider)` (`:57-78`) takes no `isPracticeGroup` flag; practices (`2`, `3`) get `practice_*`, all other non-platform types including practice groups (`type = 1, isPracticeGroup = true`) get `org_admin` / `org_user`.
   - Production callers: `apps/api/src/services/auth/buildPrincipalForUser.ts:30`, `apps/api/src/middleware/impersonation.ts:117`, `apps/web/src/shells/ShellSelector.tsx:42,168`.
2. **Feature Access defaults & columns (`packages/types/src/featureAccessDefaults.ts`, `featureAccessGrants.ts`):**
   - `roleKeysForOrgType(orgType)` (`featureAccessDefaults.ts:15-23`) sees only `orgType`; Network (`1`) always gets `['org_admin', 'org_user']`.
   - `defaultFeatureEnabled(role, feature, orgType)` (`:34-106`) gives `org_user` facilities and equipment (`:103-105`), and gives `practice_manager` `org-admin.locations.manage` and `financial.dashboard.practice` (while withholding `financial.dashboard.portfolio`).
   - `buildFeatureDefaultRows()` (`:116-128`) iterates `ORG_TYPES` × `roleKeysForOrgType(ot.code)` × `FEATURE_KEYS`.
   - `buildOrgGrantRows(orgType, families)` (`featureAccessGrants.ts:42-57`) iterates `roleKeysForOrgType(orgType)`.
   - `feature_default` (`apps/api/src/entities/FeatureDefault.ts:11-13`) has unique key `(org_type, role_key, feature_key)`, so `org_type = 1` can hold both `org_admin`/`org_user` and `practice_manager`/`practice_provider`/`practice_pcc` with zero schema changes.
   - `featureDefaultRowSchema` (`packages/types/src/schemas/featureAccess.ts`) already accepts any `roleKeySchema` for `orgType = 1`.
3. **Home org & `/api/me/orgs` (`apps/api/src/services/users/UserOrgMembershipService.ts`, `packages/types/src/api/userOrgMemberships.ts`):**
   - `ResolvedHomeOrg` (`:7-13`), `UserOrgMembershipSummary` (`:23-32`), `listActiveMembershipsForUser` (`:49-91`), `homeFromRow` (`:104-118`), `resolveChosenMembership` (`:125-158`), and `resolveHomeOrgForUser` (`:169-230`) do not return `isPracticeGroup`.
   - `MyOrgMembershipResponse` (`packages/types/src/api/userOrgMemberships.ts:22-33`) omits `isPracticeGroup` (`UserOrgMembershipResponse` at `:8` already has it).
4. **Grant materialization & defaults/overrides API:**
   - `grantsFromStoredTemplate`, `replaceOrgFeatureGrants`, `completeGrantChecklist` (`apps/api/src/services/featureAccess/materializeOrgFeatureGrants.ts:32-127`) all iterate `roleKeysForOrgType(orgType)`.
   - Callers: `orgController.ts:291` (`create`), `createOrgFromScenario.ts:469,530,590`, `orgFeatureAccessController.ts:76,153` (`putOverrides`, `deleteOverrides`), `featureAccessInternalController.ts:174,208` (`applyTemplate`, `buildTemplateDiffs`), plus test helpers (`tests/integration/seed/seedOrg.ts:16`, `apps/api/src/__tests__/helpers/seedFeatureGrant.ts:14,34`, `apps/api/src/__tests__/contacts/contactsVendors.api.integration.test.ts:78`).
   - `PUT /api/internal/feature-access/defaults` (`featureAccessInternalController.ts:84-94`) deletes every `feature_default` row and inserts the request payload in one transaction.
5. **Practice-group flag flip & type change (`apps/api/src/controllers/orgController.ts:385-565`):**
   - `PATCH /api/orgs/:slug` blocks clearing `isPracticeGroup` while active group `OperatingUnit` rows exist (`:398-413`), upgrades active memberships at `nonclinical_scope = 0` to `1` when enabling (`:507-518`), and writes `ORG_UPDATED` (`:551-564`). It does not re-key `org_feature_grant` or touch `is_provider`, and clearing `isPracticeGroup` (explicitly or via type change away from Network) does not re-key grants.
6. **Provider flag (`userController.ts`, `userOrgMembershipController.ts`, `problemFactories.ts`):**
   - `isProvider = true` is rejected with 422 `invalidRole` (`apps/api/src/middleware/problemFactories.ts:38-45`) whenever `!isPracticeOrgTypeCode(org.type)` in `userController.ts:414,443` (`create`), `:567,569` (`update`), `userOrgMembershipController.ts:183,185` (`create`), `:300,302` (`patch`).
   - `setHomeOrg` (`userController.ts:969`) carries `user.isProvider` only when `isPracticeOrgTypeCode(target.type)`.
   - JIT sign-in (`apps/api/src/services/auth/onAuthSuccess.ts:185-195`) creates users with `isAdmin: false, isProvider: false`.
   - `syncMembershipFlagsForOrg` (`UserOrgMembershipService.ts:281-299`) keeps `user.is_admin`/`user.is_provider` mirrored to the default-org membership.
7. **Agent `list_my_orgs` (`apps/api/src/mcp/listMyOrgsTool.ts:19-27,54-69`):**
   - Hardcodes `roleLabel(isAdmin, isProvider)` returning `'Admin' | 'Provider' | 'Member'` regardless of org type.
8. **Web UI (`apps/web/src`):**
   - `ShellSelector.tsx:41-46,168` calls `roleKeysForUser(orgType, isAdmin, isProvider)` and joins `roleKeyDisplayLabel(r)` with `' · '`. `SelectOrgPage.tsx:100-102` shows hardcoded `Admin` when `o.isAdmin`.
   - `UserList.tsx:87,242,255,538-540,586,680,694`, `AddUserForm.tsx:75,215,419-454,470-472`, `EditUserDialog.tsx:46,97,171-193,236-238` couple Manager label + Provider checkbox AND non-clinical label/unit-kind onto `showPracticeProvider`.
   - `AddUserMembershipDialog.tsx:41-43,102,128,142,212-230` and `UserMembershipsPanel.tsx:68-69,93,120-137` gate Manager/Provider strictly on `isPracticeOrgTypeCode`.
   - `DefaultsEditor.tsx:28-35,83,100` and `buildDefaultsState.ts:44-55` walk `ORG_TYPES` × `roleKeysForOrgType(ot.code)` only.
   - `OverridesEditor.tsx:70` and `buildOverridesState.ts:21-23` call `overrideRoleColumnsForOrgType(selectedOrg.type)`.
9. **Migrations & deploy:**
   - Newest migration on master `0814cb5b`: `1745645100138-CarePresenterActingAsUser.ts` (`apps/api/src/db/data-source.ts`). Next migration number is `1745645100139`.
   - Deploy sequence (`.github/workflows/deploy-test.yml:236-293`, `.github/workflows/release-prod.yml:343-451`): sync SPA to S3 + CloudFront invalidation → run one-off Fargate migration task → `terraform apply` (API digest pin + ECS rolling update) → sync Care/Apex → `ecs wait services-stable` → `pnpm test:smoke`.

---

## Architecture & Design

### Module ownership & craft boundaries

Keep every file ≤ 500 lines, every function ≤ 60 lines, every React component ≤ 300 lines, and cyclomatic complexity ≤ 15. One owner per business rule; no duplicated role/IWMS lists across packages.

| Module | New / Edit | Owns |
| --- | --- | --- |
| `packages/types/src/userRoles.ts` | Edit | `orgUsesPracticeRoles(orgType, isPracticeGroup)`, `roleKeysForUser(homeOrgType, isPracticeGroup, isAdmin, isProvider)`, `formatMembershipRoleLabel(orgType, isPracticeGroup, isAdmin, isProvider)` |
| `packages/types/src/featureAccessDefaults.ts` | Edit | `IWMS_FEATURE_KEYS`, `roleKeysForOrg(orgType, isPracticeGroup)` (replaces `roleKeysForOrgType`), `FEATURE_DEFAULT_ORG_GROUPS`, `defaultFeatureEnabled` Network practice-group branch, `buildFeatureDefaultRows` |
| `packages/types/src/featureAccessGrants.ts` | Edit | `buildOrgGrantRows(orgType, isPracticeGroup, families)` |
| `packages/types/src/api/userOrgMemberships.ts` | Edit | Add `isPracticeGroup: boolean` to `MyOrgMembershipResponse` |
| `apps/api/src/services/featureAccess/rekeyPracticeGroupGrants.ts` | **New** | Pure grant cell transforms (`computePracticeGroupOnGrants`, `computePracticeGroupOffGrants`), pure rollout difference check (`checkRolloutGrantDifference`), and transactional DB helpers (`rekeyOrgOnPracticeGroupEnable`, `rekeyOrgOnPracticeGroupDisable`) shared by R4 `orgController` and R3 migration `1745645100139` |
| `apps/api/src/migrations/1745645100139-PracticeGroupRoles.ts` | **New** | Single-transaction R2 stored template copy + R3 per-org grant re-key, membership & user-mirror `is_provider` backfill, active-membership zero-difference check, per-org `FEATURE_OVERRIDE_UPDATED` and summary audit rows; forward-only `down()` |
| `apps/api/src/services/featureAccess/materializeOrgFeatureGrants.ts` | Edit | Pass `isPracticeGroup` through `grantsFromStoredTemplate`, `replaceOrgFeatureGrants`, `completeGrantChecklist` |
| `apps/api/src/services/users/UserOrgMembershipService.ts` | Edit | Carry `isPracticeGroup` in `ResolvedHomeOrg`, `UserOrgMembershipSummary`, `listActiveMembershipsForUser`, `resolveChosenMembership`, `resolveHomeOrgForUser` |
| `apps/api/src/services/auth/buildPrincipalForUser.ts` & `apps/api/src/middleware/impersonation.ts` | Edit | Pass `home.isPracticeGroup` into `roleKeysForUser` |
| `apps/api/src/controllers/orgController.ts` | Edit | Call `rekeyOrgOnPracticeGroupEnable` / `rekeyOrgOnPracticeGroupDisable` inside `update` transaction; emit `FEATURE_OVERRIDE_UPDATED` + counts on `ORG_UPDATED`; pass `o.isPracticeGroup` in `create` |
| `apps/api/src/controllers/userController.ts`, `userOrgMembershipController.ts`, `middleware/problemFactories.ts` | Edit | Gate `isProvider` and `setHomeOrg` carry with `orgUsesPracticeRoles`; keep 422 `invalidRole` and update detail copy |
| `apps/api/src/mcp/listMyOrgsTool.ts` | Edit | Format `roleLabel` via `formatMembershipRoleLabel` from `@quiver/types`; keep response keys `{ slug, name, roleLabel, isDefault }` strictly without internal flags |
| `apps/web/src/routes/admin/feature-access/*` | Edit | Render Practice group column group in `DefaultsEditor` via `FEATURE_DEFAULT_ORG_GROUPS`; preserve both Network role sets in `buildDefaultsState`; pass `selectedOrg.isPracticeGroup` in `OverridesEditor` & `buildOverridesState` |
| `apps/web/src/components/users/*`, `shells/ShellSelector.tsx`, `routes/auth/SelectOrgPage.tsx` | Edit | Split role-UI flag (`showPracticeRoles`) from practice-only / non-clinical unit-kind flags; use `formatMembershipRoleLabel` in switchers; keep EHR-user columns practice-only |
| `docs/*` + `apps/api/content/operator-docs/*` | Edit + `pnpm updocs` | Update the 5 named operator docs and sync via `pnpm updocs` |

---

### Slice 1: `@quiver/types` (R1, R2)

1. **`packages/types/src/userRoles.ts`:**
   - Add `orgUsesPracticeRoles(orgType: number, isPracticeGroup: boolean): boolean`:
     - Returns `false` if `orgType === PLATFORM_ORG_TYPE_CODE`.
     - Returns `isPracticeOrgTypeCode(orgType) || (orgType === NETWORK_ORG_TYPE_CODE && isPracticeGroup)`.
     - Separate from `orgUsesNonclinicalGrants` (even though their sets coincide today) so role vocabulary and non-clinical scoping stay distinct rules (SRP).
   - Change `roleKeysForUser(homeOrgType: number, isPracticeGroup: boolean, isAdmin: boolean, isProvider: boolean): readonly RoleKey[]` (`isPracticeGroup` required so TypeScript flags every caller):
     - `homeOrgType === PLATFORM_ORG_TYPE_CODE` → `isAdmin ? ['platform_admin'] : ['platform_user']`
     - `orgUsesPracticeRoles(homeOrgType, isPracticeGroup)`:
       - `isAdmin && isProvider` → `['practice_manager', 'practice_provider']`
       - `isAdmin` → `['practice_manager']`
       - `isProvider` → `['practice_provider']`
       - else → `['practice_pcc']`
     - else → `isAdmin ? ['org_admin'] : ['org_user']`
   - Add `formatMembershipRoleLabel(orgType: number, isPracticeGroup: boolean, isAdmin: boolean, isProvider: boolean): string`:
     - Returns `roleKeysForUser(orgType, isPracticeGroup, isAdmin, isProvider).map((r) => roleKeyDisplayLabel(r)).join(' · ')`.
     - Single source of truth consumed by `ShellSelector.tsx`, `SelectOrgPage.tsx`, and `listMyOrgsTool.ts`.
2. **`packages/types/src/featureAccessDefaults.ts`:**
   - Export `IWMS_FEATURE_KEYS = ['operational.facilities.manage', 'operational.equipment.manage'] as const satisfies readonly FeatureKey[]` (and `isIwmsFeatureKey(key: string): boolean`). Note in a concise comment that QVR-152 adds `'operational.staff.manage'` to this array.
   - Replace `roleKeysForOrgType(orgType)` with `roleKeysForOrg(orgType: number, isPracticeGroup: boolean): readonly RoleKey[]` (delete `roleKeysForOrgType` and its re-export from `packages/types/src/index.ts` so `knip` has no unused exports and TypeScript enforces migration of every caller):
     - `orgType === PLATFORM_ORG_TYPE_CODE` → `['platform_admin', 'platform_user']`
     - `orgUsesPracticeRoles(orgType, isPracticeGroup)` → `['practice_manager', 'practice_provider', 'practice_pcc']`
     - else → `['org_admin', 'org_user']`
   - Export `FEATURE_DEFAULT_ORG_GROUPS: readonly { id: string; orgType: number; isPracticeGroup: boolean; label: string }[]`:
     - Walks `ORG_TYPES` in order; immediately after the `network` entry (`{ id: '1', orgType: 1, isPracticeGroup: false, label: 'Network' }`), inserts `{ id: '1:practice_group', orgType: 1, isPracticeGroup: true, label: 'Practice group' }`.
     - Export `templateRoleKeysForOrgType(orgType: number): readonly RoleKey[]` returning `[...roleKeysForOrg(orgType, false), ...(orgType === NETWORK_ORG_TYPE_CODE ? roleKeysForOrg(orgType, true) : [])]` so `buildFeatureDefaultRows`, `DefaultsEditor`, and `buildDefaultsState` all walk the exact same full set.
   - Update `defaultFeatureEnabled(role: RoleKey, feature: FeatureKey, orgType: number): boolean`:
     - Add an explicit Network practice-group branch **at the top of the customer-org logic** (right after the platform-only / always-off checks, and **before** any generic `practice_manager` / `practice_provider` / `org_user` branch):
       ```ts
       if (
         orgType === NETWORK_ORG_TYPE_CODE &&
         (role === 'practice_manager' || role === 'practice_provider' || role === 'practice_pcc')
       ) {
         if (role === 'practice_manager') {
           return defaultFeatureEnabled('org_admin', feature, NETWORK_ORG_TYPE_CODE)
         }
         if (isIwmsFeatureKey(feature)) {
           return false
         }
         return defaultFeatureEnabled('org_user', feature, NETWORK_ORG_TYPE_CODE)
       }
       ```
     - Guarantees Manager matches Network Admin, Provider and PCC match Network User minus `IWMS_FEATURE_KEYS`, and never falls through to the practice branch (which turns on `org-admin.locations.manage` and `financial.dashboard.practice` and turns off `financial.dashboard.portfolio`).
     - Resulting code defaults at master `0814cb5b` (stored `feature_default` rows govern at runtime if edited by an operator):

| Feature | Manager (`practice_manager`) | Provider (`practice_provider`) & PCC (`practice_pcc`) |
| --- | --- | --- |
| `vcp.calculator`, `vcp.planner` | on | on |
| `org-admin.users.manage` | on | off |
| `org-admin.locations.manage` | off | off |
| `cdr.clinical-review.read`, `bullseye.viewer` | on | on |
| `financial.dashboard.practice` | off | off |
| `financial.dashboard.portfolio` | on | on |
| `operational.facilities.manage`, `operational.equipment.manage` (IWMS) | on | off |
| `cdr.noah-deleted.read`, `bullseye.simulator`, `guest-workflow-access`, `consent.templates.manage`, `consent.documents.manage`, `marketing.support_lists` | off | off |

   - Update `buildFeatureDefaultRows()` to iterate `FEATURE_DEFAULT_ORG_GROUPS` (emitting both regular Network `org_admin`/`org_user` rows and practice-group `practice_manager`/`practice_provider`/`practice_pcc` rows under `orgType = 1`).
3. **`packages/types/src/featureAccessGrants.ts`:**
   - Update `buildOrgGrantRows(orgType: number, isPracticeGroup: boolean, families: AccessFamilies | null)` to iterate `roleKeysForOrg(orgType, isPracticeGroup)`.
4. **`packages/types/src/api/userOrgMemberships.ts`:**
   - Add `isPracticeGroup: boolean` to `MyOrgMembershipResponse`.
5. **`packages/types/src/index.ts`:**
   - Export `orgUsesPracticeRoles`, `formatMembershipRoleLabel`, `IWMS_FEATURE_KEYS`, `isIwmsFeatureKey`, `roleKeysForOrg`, `FEATURE_DEFAULT_ORG_GROUPS`, `templateRoleKeysForOrgType`; remove `roleKeysForOrgType`.

---

### Slice 2: `apps/api` — Principal, Materialization, Re-key Service, Org Flip, Provider Flag, MCP (R1, R4, R5, R8)

1. **Home org & my-orgs (`apps/api/src/services/users/UserOrgMembershipService.ts`):**
   - Add `isPracticeGroup: boolean` to `ResolvedHomeOrg` (`:7-13`) and `UserOrgMembershipSummary` (`:23-32`).
   - Select `o.isPracticeGroup AS isPracticeGroup` in `listActiveMembershipsForUser` (`:49-91`) and map `isPracticeGroup: Boolean(r.isPracticeGroup)`.
   - Select `o.isPracticeGroup` in `resolveChosenMembership` (`:125-158`) and `resolveHomeOrgForUser` (`:169-230`, both `activeOrgId` and default-org branches) and return `isPracticeGroup: Boolean(...)` from `homeFromRow` (`:104-118`).
   - `GET /api/me/orgs` (`meController.ts:151-160`) returns `listActiveMembershipsForUser`, so `MyOrgsResponse` now carries `isPracticeGroup` automatically.
2. **Principal & impersonation:**
   - `apps/api/src/services/auth/buildPrincipalForUser.ts:30`: `roleKeysForUser(home.orgType, home.isPracticeGroup, home.isAdmin, home.isProvider)`.
   - `apps/api/src/middleware/impersonation.ts:117`: `roleKeysForUser(home.orgType, home.isPracticeGroup, home.isAdmin, home.isProvider)`.
   - `FeatureAccessResolver` (`apps/api/src/services/featureAccess/FeatureAccessResolver.ts`) requires **no change** — it already fails closed on `org_feature_grant` keyed by `(homeOrgId, principal.roleKeys)`.
   - `resolveNonclinicalScope.ts`, `CrossOrgAccessResolver`, and `orgContext.ts` require **no change** (R7).
3. **Grant materialization (`apps/api/src/services/featureAccess/materializeOrgFeatureGrants.ts`):**
   - Add required `isPracticeGroup: boolean` parameter to `grantsFromStoredTemplate`, `replaceOrgFeatureGrants`, and `completeGrantChecklist`, switching both loops (`:38`, `:117`) from `roleKeysForOrgType(orgType)` to `roleKeysForOrg(orgType, isPracticeGroup)`.
   - Update every API caller:
     - `apps/api/src/controllers/orgController.ts:291` (`create`: pass `o.isPracticeGroup`)
     - `apps/api/src/services/orgs/createOrgFromScenario.ts:469,530,590` (`applyFamilies`: pass `primary.isPracticeGroup` / `other.isPracticeGroup`)
     - `apps/api/src/controllers/orgFeatureAccessController.ts:76` (`putOverrides` → `completeGrantChecklist(org.type, org.isPracticeGroup, ...)`) and `:153` (`deleteOverrides` → `replaceOrgFeatureGrants(em, org.id, org.type, org.isPracticeGroup, null)`)
     - `apps/api/src/controllers/featureAccessInternalController.ts:174` (`applyTemplate` → `replaceOrgFeatureGrants(em, org.id, org.type, org.isPracticeGroup, null)`) and `:208` (`buildTemplateDiffs` → `grantsFromStoredTemplate(org.type, org.isPracticeGroup, enabledSet, null)`). Note `buildTemplateDiffs` compares `currentMap` against `next`; on a practice group, both `current` and `next` are keyed on `practice_manager`/`practice_provider`/`practice_pcc`, so preview and apply produce only practice-group cells.
4. **New module `apps/api/src/services/featureAccess/rekeyPracticeGroupGrants.ts` (R3 & R4 single owner):**
   - Pure cell-map functions (unit-testable in isolation and reused by both migration `1745645100139` and `orgController.ts`):
     - `computePracticeGroupOnGrants(beforeCells: readonly OrgGrantCell[]): OrgGrantCell[]`:
       - Indexes `beforeCells` by `(roleKey, featureKey)`.
       - For every `featureKey` in `FEATURE_KEYS` (preserving any extra stored keys present in `beforeCells` for `org_admin`/`org_user` too so future catalog additions cannot be silently dropped):
         - `practice_manager` ← `before('org_admin', featureKey) ?? false`
         - `practice_provider` ← `isIwmsFeatureKey(featureKey) ? false : (before('org_user', featureKey) ?? false)`
         - `practice_pcc` ← `isIwmsFeatureKey(featureKey) ? false : (before('org_user', featureKey) ?? false)`
       - Emits ONLY `practice_manager`, `practice_provider`, and `practice_pcc` cells.
     - `computePracticeGroupOffGrants(beforeCells: readonly OrgGrantCell[]): OrgGrantCell[]`:
       - For every `featureKey` in `FEATURE_KEYS` (plus any extra stored keys present in `beforeCells`):
         - `org_admin` ← `before('practice_manager', featureKey) ?? false`
         - `org_user` ← `(before('practice_provider', featureKey) === true) && (before('practice_pcc', featureKey) === true)` (strict fail-closed intersection).
       - Emits ONLY `org_admin` and `org_user` cells.
     - `checkRolloutGrantDifference(beforeCells, afterCells, activeMemberships)`:
       - For each active membership `(userId, isAdmin, isProvider)`:
         - `beforeRoles = roleKeysForUser(NETWORK_ORG_TYPE_CODE, false, isAdmin, isProvider)`
         - `afterRoles = roleKeysForUser(NETWORK_ORG_TYPE_CODE, true, isAdmin, isAdmin ? isProvider : true)`
         - `beforeEnabled = enabledFeatureSet(beforeCells, beforeRoles)`
         - `afterEnabled = enabledFeatureSet(afterCells, afterRoles)`
         - `gained = afterEnabled \ beforeEnabled` → MUST be empty for every active membership.
         - `lost = beforeEnabled \ afterEnabled` → MUST be empty for admins, and for non-admins MUST be a subset of `IWMS_FEATURE_KEYS`.
         - Counts `membershipsLostIwms` (active non-admin memberships where `lost.size > 0`).
       - Returns `{ ok: violations.length === 0, violations, membershipsLostIwms }`.
   - Transactional DB helpers (using passed `EntityManager`, never starting a nested connection):
     - `rekeyOrgOnPracticeGroupEnable(em, org)`:
       1. Load `beforeRows` from `org_feature_grant` for `org.id`.
       2. Compute `afterCells = computePracticeGroupOnGrants(beforeRows)`.
       3. Call `replaceOrgFeatureGrantsFromCells(em, org.id, afterCells)`.
       4. Set `is_provider = 1` on `user_org_membership` where `org_id = org.id AND is_admin = 0 AND is_provider = 0` (**active AND deactivated**, matching R3/R4).
       5. Mirror onto `user`: set `user.is_provider = 1` where `user.org_id = org.id AND user.is_admin = 0 AND user.is_provider = 0` (covering every user whose default org is `org.id`, active or deactivated).
       6. Return `{ featureChanges: diffOrgFeatureOverrides(beforeRows, afterCells), grantCellsRekeyed: afterCells.length, providerFlagsSet }`.
     - `rekeyOrgOnPracticeGroupDisable(em, org)`:
       1. Load `beforeRows` from `org_feature_grant` for `org.id`.
       2. Compute `afterCells = computePracticeGroupOffGrants(beforeRows)`.
       3. Call `replaceOrgFeatureGrantsFromCells(em, org.id, afterCells)`.
       4. Clear `is_provider = 0` on `user_org_membership` where `org_id = org.id AND is_provider = 1` (**active AND deactivated**).
       5. Mirror onto `user`: clear `user.is_provider = 0` where `user.org_id = org.id AND user.is_provider = 1`.
       6. Return `{ featureChanges: diffOrgFeatureOverrides(beforeRows, afterCells), grantCellsRekeyed: afterCells.length, providerFlagsCleared }`.
5. **Practice-group flip & type change (`apps/api/src/controllers/orgController.ts:385-565` — R4):**
   - Capture `previousIsPracticeGroup = o.isPracticeGroup` and `previousType = o.type` before mutating `o`.
   - Keep the existing group-unit block (`:398-413`) whenever `previousIsPracticeGroup && !nextIsPracticeGroup`.
   - Compute:
     - `enablingPracticeGroup = !previousIsPracticeGroup && nextIsPracticeGroup` (only possible when `effectiveType === networkTypeCode`; note: if `previousType` was `aud_practice`/`ent_practice` changing into `network` with `isPracticeGroup = true`, `orgUsesPracticeRoles` was already true so grants are already `practice_*` — only run `rekeyOrgOnPracticeGroupEnable` when `!orgUsesPracticeRoles(previousType, previousIsPracticeGroup) && orgUsesPracticeRoles(effectiveType, nextIsPracticeGroup)`!).
     - `leavingPracticeGroup = previousIsPracticeGroup && !nextIsPracticeGroup && !orgUsesPracticeRoles(effectiveType, nextIsPracticeGroup)` (subject to Q-3 ruling; covers both explicit `isPracticeGroup: false` on Network AND type change to `support_service` / `investor`).
   - Inside the existing `dataSource.transaction` (`:497-519`):
     - Save `Org`, reset `OrgEhrConnection` if binding changed, upgrade non-clinical scope `0 → 1` on `enablingPracticeGroup` (`:507-518`).
     - If `enablingPracticeGroup && !orgUsesPracticeRoles(previousType, previousIsPracticeGroup)`, call `rekeyOrgOnPracticeGroupEnable(manager, o)`.
     - If `leavingPracticeGroup`, call `rekeyOrgOnPracticeGroupDisable(manager, o)`.
   - After commit, emit audit rows:
     - `ORG_UPDATED` adds `{ practiceGroupEnabled: true, membershipsUpgraded, grantCellsRekeyed, providerFlagsSet }` on enable, or `{ practiceGroupDisabled: true, grantCellsRekeyed, providerFlagsCleared }` on disable (including type-change disable).
     - Whenever grants were re-keyed, emit `FEATURE_OVERRIDE_UPDATED` (`resourceType: 'organization'`, `resourceId: o.id`, `details: { mode: enablingPracticeGroup ? 'practice-group-enable' : 'practice-group-disable', orgSlug: o.slug, featureChanges }`) using the same `diffOrgFeatureOverrides` shape as `orgFeatureAccessController.ts:122-128`.
6. **Provider flag & 422 copy (R5):**
   - Replace `!isPracticeOrgTypeCode(org.type)` with `!orgUsesPracticeRoles(org.type, org.isPracticeGroup)` at all 5 sites:
     - `apps/api/src/controllers/userController.ts:414,443` (`create`)
     - `apps/api/src/controllers/userController.ts:567,569` (`update`)
     - `apps/api/src/controllers/userController.ts:969` (`setHomeOrg` carry: `user.isProvider && orgUsesPracticeRoles(target.type, target.isPracticeGroup)`)
     - `apps/api/src/controllers/userOrgMembershipController.ts:183,185` (`create`)
     - `apps/api/src/controllers/userOrgMembershipController.ts:300,302` (`patch`)
   - `apps/api/src/middleware/problemFactories.ts:38-45`: keep HTTP **422** `PROBLEM_TYPES.invalidRole` (`'Invalid role'`), update detail to `'The provider flag is only valid for practice and practice-group organizations.'`.
   - New-member behavior (Mark Q2 `1c7e93ac`): `createUserRequestSchema` and `createUserOrgMembershipRequestSchema` continue defaulting omitted `isProvider` to `false` (PCC), `onAuthSuccess.ts:191` keeps `isProvider: false` (PCC), and `setHomeOrg` carries `user.isProvider` into both practices and practice groups.
7. **Agent `list_my_orgs` (`apps/api/src/mcp/listMyOrgsTool.ts` — R8, Mark Q4 `2bc9469e`):**
   - Replace local `roleLabel(isAdmin, isProvider)` (`:19-27`) with `formatMembershipRoleLabel(orgType, isPracticeGroup, isAdmin, isProvider)` imported from `@quiver/types`.
   - Parse `orgType` (numeric) and `isPracticeGroup` (`row.isPracticeGroup === true || row.isPracticeGroup === 1`) from the `GET /api/me/orgs` response row.
   - Output shape stays strictly `{ slug, name, roleLabel, isDefault }` — never return `orgType`, `isPracticeGroup`, `isAdmin`, `isProvider`, or internal IDs.

---

### Slice 3: Rollout Migration `1745645100139-PracticeGroupRoles.ts` (R2, R3)

Registered in `apps/api/src/db/data-source.ts` immediately after `CarePresenterActingAsUser1745645100138`. Contains **zero DDL** (passes `pnpm migration:lint` as expand-safe with no `@migration-phase: contract` annotation; TypeORM executes `up()` inside a single database transaction with no MySQL implicit DDL commits).

1. **Step 1 — Copy stored Network `feature_default` rows (R2):**
   - Query `SELECT feature_key, role_key, enabled FROM feature_default WHERE org_type = 1 AND role_key IN ('org_admin', 'org_user')`.
   - Compute practice-group template rows from those stored rows (carrying any operator edits and Network clinical rows):
     - For each stored `org_admin` row → `(org_type = 1, role_key = 'practice_manager', feature_key, enabled)`.
     - For each stored `org_user` row → `(org_type = 1, role_key = 'practice_provider', feature_key, isIwmsFeatureKey(feature_key) ? 0 : enabled)` and `(org_type = 1, role_key = 'practice_pcc', feature_key, isIwmsFeatureKey(feature_key) ? 0 : enabled)`.
   - Delete any pre-existing `feature_default` rows with `org_type = 1 AND role_key IN ('practice_manager', 'practice_provider', 'practice_pcc')` and bulk-insert the computed rows.
2. **Step 2 — Re-key every practice-group org (`is_practice_group = 1`), backfill `is_provider` + user mirror, verify zero-difference invariant, write audit rows (R3):**
   - Query `SELECT id, slug FROM org WHERE is_practice_group = 1 ORDER BY id ASC` (subject to Q-5a confirmation on deactivated orgs).
   - Resolve platform org (`SELECT id FROM org WHERE type = 0 ORDER BY id ASC LIMIT 1`) when `orgs.length > 0` (matching `1745645100133:75-80`) so `audit_log.actor_org_id` satisfies `FK_audit_actor_org`.
   - Maintain rollout totals: `orgsRekeyed`, `membershipsSetToProvider`, `membershipsLostIwms`.
   - For each practice-group org:
     1. Load all `org_feature_grant` rows for `org.id` (`beforeCells`).
     2. Load active memberships (`SELECT user_id, is_admin, is_provider FROM user_org_membership WHERE org_id = ? AND deactivated_at IS NULL`).
     3. Compute `afterCells = computePracticeGroupOnGrants(beforeCells)` (if `beforeCells.length === 0` on a pre-freeze deactivated org, `afterCells` is empty and skipped safely).
     4. **Zero-difference grant check (before committing):** call `checkRolloutGrantDifference(beforeCells, afterCells, activeMemberships)`.
        - For every active membership, compare enabled `org_feature_grant` cells before (`org_admin`/`org_user`) vs after (`practice_manager` for admins, `practice_provider` for non-admins).
        - If ANY active membership gained any feature OR lost any non-IWMS feature, **throw an Error** describing the violation count and org slug (no PII) — TypeORM rolls back the entire migration transaction so zero rows change!
        - Accumulate `membershipsLostIwms += check.membershipsLostIwms`.
     5. Replace `org_feature_grant` rows for `org.id`: insert `afterCells` (`practice_manager`, `practice_provider`, `practice_pcc`) and delete `org_admin`/`org_user` rows for `org.id` (subject to Q-2 confirmation on single-deploy vs two-deploy).
     6. Update `user_org_membership SET is_provider = 1, updated_at = CURRENT_TIMESTAMP(3) WHERE org_id = ? AND is_admin = 0 AND is_provider = 0` (active AND deactivated memberships), accumulating `membershipsSetToProvider += affectedRows`.
     7. Update `user` mirror: `UPDATE user SET is_provider = 1, updated_at = CURRENT_TIMESTAMP(3) WHERE org_id = ? AND is_admin = 0 AND is_provider = 0` (and also sync from membership for any row where `user.org_id = org.id` and the default-org membership is non-admin).
     8. Insert one `FEATURE_OVERRIDE_UPDATED` row into `audit_log`:
        - `actor_user_id = NULL`, `actor_org_id = platformOrgId`, `effective_org_id = org.id`, `resource_type = 'organization'`, `resource_id = org.id`, `ip_address = '0.0.0.0'`
        - `details = { mode: 'practice-group-roles-rollout', orgSlug: org.slug, systemActor: '1745645100139-PracticeGroupRoles', featureChanges: diffOrgFeatureOverrides(beforeCells, afterCells) }`.
     9. Increment `orgsRekeyed += 1`.
   - Write one summary row into `audit_log` (when `orgsRekeyed > 0`, subject to Q-5b):
     - `action = 'PRACTICE_GROUP_ROLES_BACKFILL'`, `actor_user_id = NULL`, `actor_org_id = platformOrgId`, `effective_org_id = NULL`, `resource_type = 'organization'`, `resource_id = NULL`, `ip_address = '0.0.0.0'`
     - `details = { orgsRekeyed, membershipsSetToProvider, membershipsLostIwms, systemActor: '1745645100139-PracticeGroupRoles' }`.
   - No per-membership `MEMBERSHIP_UPDATED` rows and no per-person payload (Mark Q3 `740872cc`).
3. **`down()`:**
   - Forward-only no-op with an explicit JSDoc comment (same convention as `1745645100133-SoftDeleteEdgesOfDeactivatedOrgs.ts:103-105` and `1745645100070-OrgFeatureGrantFreeze.ts`). Reversing `is_provider` cannot distinguish rolled-out Providers from members intentionally edited afterward; the per-org rollback lever is turning `isPracticeGroup` off via `PATCH /api/orgs/:slug` (R4 fail-closed re-key).

---

### Slice 4: `packages/api-client` & `apps/web` (R6, R7, R8)

1. **`packages/api-client`:**
   - No new routes. `client.me.myOrgs()` (`packages/api-client/src/me.ts:44`) returns `MyOrgsResponse` from `@quiver/types`, so `isPracticeGroup` is typed automatically.
   - `client.users.*`, `client.orgs.*`, and `client.internalFeatureAccess.*` require no signature changes.
2. **Web org switcher & org selection (`apps/web/src/shells/ShellSelector.tsx`, `apps/web/src/routes/auth/SelectOrgPage.tsx`):**
   - `ShellSelector.tsx:41-46,168`: call `formatMembershipRoleLabel(o.orgType, Boolean(o.isPracticeGroup), o.isAdmin, o.isProvider)` (defensive `Boolean(...)` ensures newly deployed web tolerates the old API response during deploy before ECS rolls over).
   - `SelectOrgPage.tsx:100-102`: show `formatMembershipRoleLabel(o.orgType, Boolean(o.isPracticeGroup), o.isAdmin, o.isProvider)` instead of hardcoded `Admin` so role labels match everywhere a person sees them.
3. **Users list & add/edit user dialogs (`UserList.tsx`, `AddUserForm.tsx`, `EditUserDialog.tsx` — Bob Fold-in 3):**
   - **`UserList.tsx`:**
     - Keep `practiceOrg = isPracticeOrgTypeCode(effectiveOrgType)` (`:242`) strictly for practice types — EHR-user columns (`:538,540,578,592`) and `ehrListQuery` (`:265`) remain practice-only (R6, Out of scope).
     - Compute `isPracticeGroupEffective = onAdminOrgUsers ? isPracticeGroupForUsers : (isPracticeGroupForUsers || session?.principal.isPracticeGroup === true)` (avoids leaking an operator's or session's `isPracticeGroup` onto a different org viewed under `/admin/orgs/:slug/users`).
     - Compute `showPracticeRoles = practiceOrg || isPracticeGroupEffective`.
     - Update `roleLabel(u, showPracticeRoles)` (`:87,586`) so practice-group users render `Manager`, `Provider`, `Manager · Provider`, or `PCC` (matching practices; regular Networks stay `Admin` / `User`). Update role filter label (`:438-439`) to use `showPracticeRoles` too.
     - Pass `showPracticeRoles={showPracticeRoles}` AND `isPracticeGroup={isPracticeGroupEffective}` (replacing overloaded `showPracticeProvider` prop) to `AddUserForm` (`:680`) and `EditUserDialog` (`:694`), while keeping `showNonclinicalGrants={showNonclinicalGrants}`.
   - **`AddUserForm.tsx` & `EditUserDialog.tsx`:**
     - Split props cleanly:
       - `showPracticeRoles: boolean` — controls `'Practice manager'` (or `'Manager'`) vs `'Organization admin'` label, showing the Provider checkbox, and sending `isProvider` in create/patch mutations.
       - `isPracticeGroup?: boolean` — controls non-clinical label (`isPracticeGroup ? 'Entire practice group' : 'Entire practice'`) and unit picker kind (`onlyKind={isPracticeGroup ? 'group' : undefined}`).
     - Practice groups now get Manager + Provider checkbox **while keeping** `'Entire practice group'` and `onlyKind="group"` (R6, R7, Bob Fold-in 3).
4. **Memberships dialogs (`AddUserMembershipDialog.tsx`, `UserMembershipsPanel.tsx`):**
   - **`AddUserMembershipDialog.tsx`:**
     - Compute `practiceRoles = selected != null && orgUsesPracticeRoles(selected.type, selected.isPracticeGroup)` alongside `isGroup = selected?.isPracticeGroup === true`.
     - Use `practiceRoles` for Manager label (`:213` — `'Manager'` vs `'Admin for this organization'`), showing the Provider checkbox (`:221`), and sending `isProvider` (`:142`).
     - Keep `isGroup` for `'Entire practice group'` vs `'Entire practice'` and `onlyKind={isGroup ? 'group' : undefined}`.
     - Update 422 `invalidRole` toast copy (`:42`) to `'Provider is only allowed on practice and practice-group organizations.'`.
   - **`UserMembershipsPanel.tsx`:**
     - Compute `practiceRoles = orgUsesPracticeRoles(membership.orgType, membership.isPracticeGroup)` per row/edit dialog: show `formatMembershipRoleLabel(...)` in the role column, `'Manager'` label and Provider checkbox in the edit dialog, and send `isProvider` when `practiceRoles` is true.
     - Keep `membership.isPracticeGroup` for `'Entire practice group'` and `onlyKind="group"`.
     - Update 422 toast copy (`:93`) to `'Provider is only allowed on practice and practice-group organizations.'`.
5. **Feature Access editors (`DefaultsEditor.tsx`, `buildDefaultsState.ts`, `OverridesEditor.tsx`, `buildOverridesState.ts` — Bob Fold-in 1):**
   - **`DefaultsEditor.tsx` & `buildDefaultsState.ts`:**
     - Build `DEFAULTS_COLUMN_GROUPS` directly from `FEATURE_DEFAULT_ORG_GROUPS` (`@quiver/types`):
       ```ts
       const DEFAULTS_COLUMN_GROUPS: readonly FeatureAccessColumnGroup[] = FEATURE_DEFAULT_ORG_GROUPS.map(
         (group) => ({
           id: group.id,
           label: group.label,
           columns: roleKeysForOrg(group.orgType, group.isPracticeGroup).map((role) => ({
             id: `${group.orgType}:${role}`,
             label: roleKeyDisplayLabel(role),
           })),
         }),
       )
       ```
     - Because `org_admin`/`org_user` and `practice_manager`/`practice_provider`/`practice_pcc` are disjoint under `orgType = 1`, `parseDefaultsColumnId('1:practice_manager')` and `DefaultsMatrix.features[1][featureKey][role]` work without changing the matrix shape!
     - Update `matrixToDefaultsPayload` (`buildDefaultsState.ts:43-57`) and `clearNavSectionInDefaultsMatrix` / `enableNavSectionInDefaultsMatrix` (`DefaultsEditor.tsx:82-108`) to iterate `FEATURE_DEFAULT_ORG_GROUPS` (or `templateRoleKeysForOrgType(ot.code)`), guaranteeing every `PUT /api/internal/feature-access/defaults` writes BOTH regular Network (`org_admin`, `org_user`) AND practice-group (`practice_manager`, `practice_provider`, `practice_pcc`) rows.
   - **`OverridesEditor.tsx` & `buildOverridesState.ts`:**
     - Rename `overrideRoleColumnsForOrgType(orgType)` → `overrideRoleColumnsForOrg(orgType: number, isPracticeGroup: boolean)` calling `roleKeysForOrg(orgType, isPracticeGroup)`.
     - Update `OverridesEditor.tsx:70` to call `overrideRoleColumnsForOrg(selectedOrg.type, selectedOrg.isPracticeGroup)`.

---

### Slice 5: Existing caller & test-fixture updates

Making `isPracticeGroup` required on `roleKeysForUser` and replacing `roleKeysForOrgType` with `roleKeysForOrg` gives compiler-verified exhaustiveness across the monorepo. Known existing callers and test fixtures to update:

- **Shared test helpers:**
  - `tests/integration/seed/seedOrg.ts:16`: accept optional `isPracticeGroup?: boolean` (default `false`), set `o.isPracticeGroup`, and pass `saved.isPracticeGroup` to `replaceOrgFeatureGrants`.
  - `apps/api/src/__tests__/testPrincipal.ts:14`: pass `partial.isPracticeGroup ?? false` to `roleKeysForUser`.
  - `apps/api/src/__tests__/helpers/seedFeatureGrant.ts:14,34`: pass `org?.isPracticeGroup ?? false` / `isPracticeGroup = false` to `roleKeysForOrg`.
- **Integration tests that currently mutate `isPracticeGroup = true` AFTER `seedOrg` or hardcode `org_admin` for practice-group grants:**
  - `tests/integration/helpers/rollupWorld.ts:207,226,430,495,581-597`: pass `isPracticeGroup: true` into `seedOrg` (so grants materialize as `practice_*`), and update `grant(orgId, featureKey)` to resolve the admin role key from the org (`practice_manager` for practice groups, `org_admin` for regular networks).
  - `tests/integration/assistant/assistantIwmsParityDenials.test.ts:349-350,830-831,991-992`: pass `isPracticeGroup: true` directly to `seedOrg` (removing post-seed direct `Org.update` that bypassed grant re-keying).
  - `tests/integration/financial/dualPathStakeholder.test.ts:90`: pass `isPracticeGroup: true` directly to `seedOrg`.
  - `apps/api/src/__tests__/contacts/contactsVendors.api.integration.test.ts:78`: pass `saved.isPracticeGroup` to `replaceOrgFeatureGrants`.
- **Existing `list_my_orgs` tests expecting `'Admin'` for a practice (`orgType: 2`) — updated per Mark Q4 (`2bc9469e`):**
  - `apps/api/src/mcp/__tests__/listMyOrgsTool.test.ts:72` (update `'Admin'` → `'Manager'` for `orgType: 2`, add practice-group & regular-Network assertions).
  - `tests/integration/assistant/actingOrg.test.ts:408` (update `'Admin'` → `'Manager'` for practice `home`, plus assert `isPracticeGroup` does not appear in `Object.keys(org)`).
- **Existing unit/integration callers of `roleKeysForUser` / `roleKeysForOrgType` / `showPracticeProvider`:**
  - `packages/types/src/__tests__/{userRoles,marketingSupportLists,noahDeletedFeature}.test.ts`
  - `apps/api/src/__tests__/**` (~17 test files calling `roleKeysForUser` in principal builders)
  - `tests/integration/questionnaires/{consent,grids,schemaShape,composite}.api.integration.test.ts`, `tests/integration/rpt/vcp-precompute-recheck.test.ts`
  - `apps/web/src/__tests__/users/{AddUserForm,EditUserDialog}.test.tsx` (update `showPracticeProvider` prop to `showPracticeRoles` + add practice-group cases).

---

### Slice 6: Docs & `pnpm updocs` (R9)

All 5 files are in `apps/api/src/operatorDocs/manifest.ts` (keep links strictly within operator-docs allowlisted paths — no links to `AGENTS.md`, `docs/architecture/*`, or `.cursor/*`). After editing, run `pnpm updocs` and verify `apps/api/content/operator-docs/` matches cleanly.

1. `docs/features-roles-and-shells.md`: document roles by org type (practices AND practice groups get Manager / Provider / PCC; regular Networks keep Admin / User) and add the R2 default table (noting QVR-152 `operational.staff.manage`).
2. `docs/org-multi-capacity-and-lifecycle.md`: update the `"capacity = membership"` caveat (`:120`) to note practice orgs and practice-group Networks use `practice_manager` / `practice_provider` / `practice_pcc`, and update the **Practice group** glossary row (`:546`) to describe role derivation and flag-flip grant re-keying.
3. `docs/identity-and-auth-architecture.md`: update `roleKeysForUser` / `roleKeysForOrg` documentation, `MyOrgMembershipResponse.isPracticeGroup`, R4 flip re-key, and §8.4 canonical audit action list (adding `PRACTICE_GROUP_ROLES_BACKFILL` once confirmed in Q-5b).
4. `docs/identity-and-auth-operations.md`: update user management and practice-group operations (`:533`, `:541-555`, `:872`): Provider flag allowed on practice groups, what new members get (user/agent chooses; unchecked = PCC; JIT = PCC; home-org move carries `isProvider`), and what turning `is_practice_group` on/off or changing org type does to grants, `is_provider`, and audit.
5. `docs/assistant-mcp-operations.md`: update `list_my_orgs` (`:34`) to state that `roleLabel` matches the web org switcher (`Manager`, `Provider`, `PCC`, joined with `' · '`, for practices and practice groups; `Admin` / `User` for regular Networks and other customer types).

---

## Deploy safety, migration strategy, and halfway-failure analysis

### Expand-then-contract & migration discipline

- **Schema:** No DDL changes (zero `ADD/DROP/RENAME/TRUNCATE` statements). `feature_default` (`(org_type, role_key, feature_key)`) and `org_feature_grant` (`(org_id, role_key, feature_key)`) already accommodate `practice_manager`, `practice_provider`, and `practice_pcc` alongside `org_admin` and `org_user`. `pnpm migration:lint` passes cleanly.
- **Zero-difference grant check:** Inside migration `1745645100139`, before committing, every active practice-group membership's enabled `org_feature_grant` set is compared before vs after. Only `IWMS_FEATURE_KEYS` removed from non-admins is permitted; any other gain or loss throws and rolls the entire transaction back with zero rows changed.
- **Data expand-vs-contract choice (see Q-2):** Under Option A (R3 as specced), `1745645100139` writes `practice_*` rows and deletes `org_admin`/`org_user` rows in the same deploy. Under Option B (two-deploy expand-then-contract), Deploy 1 only inserts `practice_*` rows (leaving `org_admin`/`org_user` intact for draining old ECS tasks) and Deploy 2 deletes stale `org_admin`/`org_user` rows after ECS converges.

### Deploy order (verified against `.github/workflows/deploy-test.yml` & `.github/workflows/release-prod.yml`)

1. **Step 1 — CI gates & image/bundle build** (`deploy-test.yml:109-234`, `release-prod.yml:279-341`): lint, typecheck, test, `migration:lint`, build API image (or promote test digest to prod), build SPA + Care/Apex.
2. **Step 2 — Deploy web SPA to S3 + CloudFront invalidation** (`deploy-test.yml:237-246`, `release-prod.yml:344-352`): new SPA lands first while old API tasks are still serving.
   - **Web-before-API tolerance:** `ShellSelector.tsx` and `SelectOrgPage.tsx` read `Boolean(o.isPracticeGroup)`, gracefully treating the missing field on old `/api/me/orgs` as `false` until new API tasks serve. `DefaultsEditor` renders the Practice group group from `FEATURE_DEFAULT_ORG_GROUPS`, and old `PUT /api/internal/feature-access/defaults` already accepts `orgType: 1, roleKey: practice_*`. `UserList`/forms tolerate existing user payloads (all fields already exist).
3. **Step 3 — Run one-off Fargate migration task (`1745645100139-PracticeGroupRoles`)** (`deploy-test.yml:250-255`, `release-prod.yml:369-374`): executes in one DB transaction and must exit 0 before Terraform touches the ECS API service.
4. **Step 4 — `terraform apply` (API image digest pin) + ECS rolling deploy** (`deploy-test.yml:266-288`, `release-prod.yml:408-446`): replaces old API tasks with new tasks running the new `roleKeysForUser` derivation; `aws ecs wait services-stable` confirms convergence.
5. **Step 5 — Smoke test (`pnpm test:smoke`)** (`deploy-test.yml:291-294`, `release-prod.yml:448-451`).

### What happens if the deploy stops halfway

| Halts after | DB state | Running API / Web state | Customer impact & recovery |
| --- | --- | --- | --- |
| **Step 2 (Web synced, before Migration)** | Unchanged (`org_admin`/`org_user` grants, `is_provider = 0`) | New SPA + Old API (`0814cb5b`) | Regular usage unaffected; practice-group switchers still show Admin/User until new API lands. Provider checkbox on practice groups would return 422 from old API if clicked during this brief window. Recovery: re-run workflow. |
| **Inside Step 3 (Migration throws — e.g. zero-difference check fails)** | **Rolled back cleanly** (single transaction, zero DDL; zero rows changed) | New SPA + Old API | Zero data corruption; old API continues serving practice groups on `org_admin`/`org_user`. Workflow halts before Step 4 (`terraform apply` never runs). Recovery: inspect migration logs, fix data/bug, re-run. |
| **After Step 3 commits, before Step 4 finishes (Terraform apply fails or ECS does not stabilize)** | Migrated (`practice_*` grants, `is_provider = 1` on non-admins, `feature_default` seeded) | New SPA + **Old API tasks still running** | **Under Option A (R3 single deploy):** Old API tasks derive `org_admin`/`org_user`, find zero rows in `org_feature_grant`, and **fail closed (403)** for practice-group members on every feature-gated route (no privilege escalation, no PHI leak, but practice-group members are locked out until Step 4 completes). Recovery: **roll forward** (fix Terraform/ECS cause and finish Step 4). **Under Option B (two-deploy expand-then-contract):** Old API tasks still read intact `org_admin`/`org_user` rows — zero lockout; recovery is safe either forward or hold. |
| **During Step 4 (Mixed old + new ECS tasks during ~3–5 min rolling deploy)** | Migrated | Mix of old and new API tasks | **Option A:** Requests hitting new tasks succeed; practice-group requests hitting draining old tasks fail closed (403) until draining finishes. **Option B:** Both old and new tasks succeed with zero errors. |
| **After Step 4, Step 5 smoke fails** | Migrated | New SPA + New API | Practice groups are live on `practice_manager`/`practice_provider`/`practice_pcc`. Per-org rollback lever if one practice group needs to leave practice-group status is `PATCH /api/orgs/:slug { isPracticeGroup: false }` (R4 fail-closed re-key). |

---

## Acceptance criteria → Test matrix

Every test enters through the real module boundary (real Express router, real TypeORM migration on integration DB, real MCP tool handler, or real React component with `@testing-library/react`). Assertions use literal expected strings/booleans from the spec rather than imported policy constants. Coverage target: ≥ 90% lines and branches on every new file and changed lines.

| ID | Requirement / AC | Test file (new/extended) | Real entry point | Key assertions (incl. negative / denial cases) | Change that turns this test red |
| --- | --- | --- | --- | --- | --- |
| `QVR-261-AC1` | AC1: Role derivation (unit) | `packages/types/src/__tests__/userRoles.test.ts` | `roleKeysForUser`, `roleKeysForOrg`, `orgUsesPracticeRoles` | Practice group (`type=1, pg=true`): admin→`['practice_manager']`, non-admin provider→`['practice_provider']`, non-admin non-provider→`['practice_pcc']`, admin+provider→`['practice_manager', 'practice_provider']`. Regular Network (`type=1, pg=false`): admin→`['org_admin']`, non-admin→`['org_user']`. Practice (`type=2,3`) & Platform (`type=0`, even if `pg=true` passed) unchanged. | Remove `isPracticeGroup` branch in `orgUsesPracticeRoles` / `roleKeysForUser` |
| `QVR-261-AC2` | AC2: Rollout migration roles, user mirror, reactivation, feature parity, rollback on unexpected diff | `apps/api/src/__tests__/migrations/practiceGroupRoles.integration.test.ts` (**new**) | Direct `PracticeGroupRoles1745645100139.up(qr)` + `GET /api/me/feature-access` + `GET /api/orgs/:slug/feature-access/overrides` | Seed practice group with Admin, active non-admin (default org = group), deactivated non-admin, and per-org override disabling `vcp.planner` for `org_user`. After `up()`: (1) Admin derives `['practice_manager']`, active non-admin derives `['practice_provider']` and `user.is_provider === true`; (2) reactivating deactivated non-admin (per Q-4 ruling) yields `['practice_provider']`; (3) Admin's `/api/me/feature-access` equals pre-migration set, non-admin's equals pre-migration minus `operational.facilities.manage` and `operational.equipment.manage`; (4) overrides grid shows `vcp.planner` off for both `practice_provider` and `practice_pcc`; (5) audit has per-org `FEATURE_OVERRIDE_UPDATED` (before/after cells, system actor) + 1 summary row with counts and zero `MEMBERSHIP_UPDATED` rows; (6) **negative/rollback case:** inject a non-IWMS mismatch in `checkRolloutGrantDifference` (or test bad state) → `up()` rejects and leaves DB untouched. | Remove `user.is_provider` mirror update, remove IWMS strip, remove deactivated-membership update, or disable `checkRolloutGrantDifference` throw |
| `QVR-261-AC3` | AC3: IWMS Manager-only & Provider vs PCC divergence | `apps/api/src/__tests__/orgs/practiceGroupRoles.api.integration.test.ts` (**new**) | Real Express routers: `GET /api/vendor-contracts`, `POST /api/locations`, `GET /api/equipment` (or `GET /api/locations` per Q-1 ruling), `PATCH /api/users/:slug/memberships/:orgSlug`, `PUT /api/orgs/:slug/feature-access/overrides` | After R3 migration on a practice group: Manager gets **200**, Provider gets **403** on facilities and equipment routes. Authorized user clears `isProvider` on one member (→ PCC) and turns `operational.facilities.manage` on for `practice_provider` only. Provider now gets **200**; PCC still gets **403** (denial case). | Collapse Provider and PCC back to `org_user`, or leave IWMS enabled for `practice_provider` on rollout |
| `QVR-261-AC4` | AC4: Provider flag allowed on practice groups, rejected on regular Networks (422) | `apps/api/src/__tests__/orgs/practiceGroupRoles.api.integration.test.ts` + `userOrgMembershipController.test.ts` | `POST /api/users`, `PATCH /api/users/:slug`, `POST /api/users/:slug/memberships`, `PATCH /api/users/:slug/memberships/:orgSlug`, `PUT /api/users/:slug/home-org` | Setting `isProvider: true` on a practice-group membership returns **200/201** and principal's `roleKeys` includes `'practice_provider'`. **Denial case:** setting `isProvider: true` on a regular Network (and Support Service / Investor) returns **422** `PROBLEM_TYPES.invalidRole` with message naming practices and practice groups. | Revert `orgUsesPracticeRoles` back to `isPracticeOrgTypeCode` in either controller or change 422 status |
| `QVR-261-AC5` | AC5: Entering & leaving practice-group status (flag on, flag off, type change away from Network) | `apps/api/src/__tests__/orgs/practiceGroupFlip.integration.test.ts` (extended) | `PATCH /api/orgs/:slug` + `GET /api/me/feature-access` + `audit_log` query | (1) Flip regular Network (with override) → `isPracticeGroup: true`: grants re-keyed to `practice_*` (override preserved, IWMS off for Provider/PCC), active + deactivated non-admins and `user.is_provider` mirror set to `1`, effective features unchanged except IWMS removed from non-admins, `ORG_UPDATED` has counts + `FEATURE_OVERRIDE_UPDATED` written. (2) Flip back (`isPracticeGroup: false`): `org_admin` ← Manager, `org_user` ← `Provider && PCC` (fail-closed — feature enabled on Provider only stays OFF for `org_user`!), `is_provider` cleared on active + deactivated memberships and `user` mirror, audit rows written. (3) Change practice group's `type` to `support_service` (or `investor`): same off re-key runs, members retain fail-closed features instead of 403 lockout. (4) **Denial case:** flip off still returns 400 while active group unit exists. | Remove `rekeyOrgOnPracticeGroupEnable` or `rekeyOrgOnPracticeGroupDisable`, or omit the type-change trigger in `orgController.ts` |
| `QVR-261-AC6` | AC6: Every grant writer uses practice-group columns & template parity | `apps/api/src/__tests__/orgs/practiceGroupGrantWriters.integration.test.ts` (**new**) | `POST /api/orgs`, `POST /api/orgs/from-scenario`, `GET /api/internal/feature-access/apply-template/preview`, `POST /api/internal/feature-access/apply-template`, `PUT /api/orgs/:slug/feature-access/overrides`, `DELETE /api/orgs/:slug/feature-access/overrides` | On a practice group, every writer stores ONLY `practice_manager`, `practice_provider`, and `practice_pcc` rows and **zero** `org_admin`/`org_user` rows (even if a PUT payload includes `org_admin`). Compare a newly created practice group vs a newly created regular Network cell-for-cell: `practice_manager` === `org_admin`, `practice_provider` & `practice_pcc` === `org_user` minus `operational.facilities.manage` and `operational.equipment.manage` (also verifies edited stored `feature_default` rows are respected). | Revert `isPracticeGroup` argument in any one of the 6 grant-writer call sites or remove the `defaultFeatureEnabled` Network practice-group branch |
| `QVR-261-AC7` | AC7: Defaults editor & `PUT /defaults` preserve both Network role sets | `apps/web/src/routes/admin/feature-access/buildDefaultsState.test.ts` + `DefaultsEditor.test.tsx` (**new**) + `featureAccessInternalController.test.ts` | `DefaultsEditor` UI / `matrixToDefaultsPayload` + `PUT /api/internal/feature-access/defaults` | Editing only a Practice group cell and saving emits unchanged regular Network `org_admin`/`org_user` rows in the full-replace payload (and vice versa). Reloading `GET /api/internal/feature-access/defaults` preserves both sets. | Drop `isPracticeGroup: true` from `FEATURE_DEFAULT_ORG_GROUPS` or `matrixToDefaultsPayload` |
| `QVR-261-AC8` | AC8: New members after ship (add user/membership unchecked vs checked, JIT sign-in, home-org move) | `apps/api/src/__tests__/orgs/practiceGroupRoles.api.integration.test.ts` + `onAuthSuccess.test.ts` | `POST /api/users`, `POST /api/users/:slug/memberships`, `onAuthSuccess`, `PUT /api/users/:slug/home-org` | On a practice group: (1) adding user/membership with `isProvider: false` (or omitted) yields `['practice_pcc']`; (2) adding with `isProvider: true` yields `['practice_provider']`; (3) JIT sign-in into a practice group creates `isProvider: false` → `['practice_pcc']`; (4) `PUT /api/users/:slug/home-org` moving a practice Provider into a practice group carries `isProvider: true` → `['practice_provider']`, while moving a non-provider yields `['practice_pcc']`. | Auto-default new practice-group joins to `isProvider = true`, or revert `setHomeOrg` carry check |
| `QVR-261-AC9` | AC9: `list_my_orgs` & web org switcher labels match | `apps/api/src/mcp/__tests__/listMyOrgsTool.test.ts` + `tests/integration/assistant/actingOrg.test.ts` + `apps/web/src/shells/ShellSelector.test.tsx` (**new**) | Real `list_my_orgs` MCP tool + `GET /api/me/orgs` + `ShellSelector` component | Practice-group hats and practice hats return `'Manager'`, `'Provider'`, `'Manager · Provider'`, `'PCC'`; regular Network hats return `'Admin'`, `'User'`. Both `list_my_orgs` and `ShellSelector` return identical strings for every combination, and `list_my_orgs` response objects contain only `{ slug, name, roleLabel, isDefault }` (never `isPracticeGroup` or `orgType`). | Revert `listMyOrgsTool.ts` to old `roleLabel(isAdmin, isProvider)` or omit `isPracticeGroup` from `GET /api/me/orgs` / `ShellSelector.tsx` |
| `QVR-261-AC10` | AC10: Impersonation & unit-scoped drill-down | `apps/api/src/__tests__/middleware/impersonation.test.ts` + `apps/api/src/__tests__/orgs/practiceGroupRoles.api.integration.test.ts` | Impersonation middleware + `GET /api/me/feature-access` + unit-scoped `X-Org-Context` drill-down into member practice | (1) Operator impersonating a practice-group PCC derives `['practice_pcc']` and gets PCC features (denied IWMS facilities/equipment with **403**). (2) Unit-scoped practice-group Manager drilling into a member practice via `X-Org-Context` still gets only locations in the intersected group operating unit (out-of-unit location returns **404** / omitted). | Omit `home.isPracticeGroup` in `impersonation.ts:117` or alter `resolveNonclinicalScope.ts` |
| `QVR-261-AC11` | AC11: Web user-form split & completeness | `apps/web/src/__tests__/users/{AddUserForm,EditUserDialog}.test.tsx` + `UserMembershipsPanel.test.tsx` (**new**) + CI checks | Real React forms + `pnpm updocs` + `pnpm lint` + `pnpm typecheck` + `pnpm migration:lint` + `pnpm test` | Practice-group add/edit user & membership forms show Manager label + Provider checkbox **AND** preserve `'Entire practice group'` label + `onlyKind="group"` unit picker (Bob Fold-in 3), while `UserList` keeps EHR-user columns hidden on practice groups. `pnpm updocs` produces zero unstaged drift. | Reuse `showPracticeProvider` for practice groups (flips `'Entire practice group'` to `'Entire practice'`) or skip `pnpm updocs` |

---

## Left to a human

There are **no `"Human step:"` items** in the QVR-261 card copy. The following standard delivery gates remain with a human:

- **LeBron / Blackhat / Bob / Radar:** Plan review rulings on open questions Q-1 through Q-5 and plan approval on this draft PR.
- **Mark:** Final review and merge to `master` (bots and agents never merge to `master`), and creating the `v*` production release tag after SME validation in test.
- **SME:** SME Validation in the test environment after `deploy-test.yml` ships the merged PR.

---

## Implementation done bar (verified before build completion)

1. **`@quiver/types`:** Public handles stay opaque slugs; `roleKeysForUser`, `roleKeysForOrg`, `orgUsesPracticeRoles`, `IWMS_FEATURE_KEYS`, `FEATURE_DEFAULT_ORG_GROUPS`, `formatMembershipRoleLabel`, and `MyOrgMembershipResponse.isPracticeGroup` exported; unused `roleKeysForOrgType` removed.
2. **API routes & guards:** No new routes; existing `requireFeature` / `requireAnyFeature` / `requireOperator` / `requirePhiAccess` guards unchanged (unless Q-1 rules otherwise); `FeatureAccessResolver` remains fail-closed.
3. **`packages/api-client`:** `MyOrgsResponse` carries `isPracticeGroup` and is consumed by `ShellSelector` and `SelectOrgPage`; all existing user/org/feature-access methods remain wired.
4. **UI wired:** User list/forms/dialogs, memberships panel, org switcher, select-org page, and Feature Access defaults/overrides editors wired with existing loading/empty/error states preserved.
5. **Docs & `pnpm updocs`:** All 5 R9 docs updated and synced into `apps/api/content/operator-docs/` via `pnpm updocs`.
6. **Audit & PHI:** Per-org `FEATURE_OVERRIDE_UPDATED` (before/after cells, no PHI), `ORG_UPDATED` counts on flip/type change, and rollout summary audit row (counts only, no per-person payload, no per-membership `MEMBERSHIP_UPDATED` rows per Mark Q3 `740872cc`).
7. **Tests & checks:** `QVR-261-AC1` through `QVR-261-AC11` passing with negative/denial cases and ≥ 90% coverage on new/changed files; `pnpm lint`, `pnpm typecheck`, `pnpm migration:lint`, unit tests, and integration tests green (Archimedes calculator flake tracked as QVR-99 untouched).
