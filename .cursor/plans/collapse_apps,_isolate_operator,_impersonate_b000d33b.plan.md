---
name: Collapse apps, isolate operator, impersonate
overview: Collapse the "App" access entity into a features-only catalog, isolate platform-admin operator authz from the customer feature resolver, and introduce user impersonation with per-org-type UX shells (operator, practice, portfolio) and audit. Test env has only a single platform admin, so migrations can drop the app tables without data preservation.
todos:
  - id: phase1-types
    content: "Phase 1: collapse types catalog — remove App* exports, drop platform-admin.* from FEATURE_KEYS, add FEATURE_SETS, simplify featureAccessDefaults"
    status: completed
  - id: phase1-entities
    content: "Phase 1: delete AppDefault + OrgAppOverride entities and all references"
    status: completed
  - id: phase1-resolver
    content: "Phase 1: refactor FeatureAccessResolver to features-only, remove platform-admin free-pass, return empty for non-impersonating operators"
    status: completed
  - id: phase1-operator-authz
    content: "Phase 1: add operatorAccess module + requireOperator guard; migrate operator routes off feature-access"
    status: completed
  - id: phase1-migration
    content: "Phase 1: write migration 1745644800007 to drop app_default + org_app_override, prune platform-admin.* feature rows, add audit_log.acting_as_user_id"
    status: completed
  - id: phase2-principal
    content: "Phase 2: extend Principal type with homeUserId / homeOrgType / actingAsUserId; rebuild from target in impersonation middleware"
    status: completed
  - id: phase2-impersonation-mw
    content: "Phase 2: add impersonation middleware (session-driven) ordered after principal, before orgContext"
    status: completed
  - id: phase2-impersonation-endpoints
    content: "Phase 2: implement GET/POST/DELETE /me/impersonate plus candidates listing"
    status: completed
  - id: phase2-audit
    content: "Phase 2: route acting_as_user_id through AuditLogWriter / recordAuditEvent"
    status: completed
  - id: phase2-me-endpoint
    content: "Phase 2: expose impersonation state on /api/me for the UI banner"
    status: completed
  - id: phase3-shell-registry
    content: "Phase 3: build shell selector and three shells (operator, practice, portfolio)"
    status: completed
  - id: phase3-router
    content: "Phase 3: replace AppLayout with ShellSelector; route guards intact"
    status: completed
  - id: phase3-act-as-ui
    content: "Phase 3: build Act-As picker modal + impersonation banner"
    status: completed
  - id: phase3-frontend-cleanup
    content: "Phase 3: drop canAccessApp / app switcher / apps from FeatureAccessResponse"
    status: completed
  - id: phase4-admin-ui
    content: "Phase 4: trim Feature Access admin screens to features-only with FEATURE_SETS grouping; drop apps endpoints/diff util"
    status: completed
  - id: phase5-tests
    content: "Phase 5: update existing access tests, add impersonation + operator gate tests"
    status: completed
  - id: phase5-docs
    content: "Phase 5: rewrite apps-features-and-roles.md; add impersonation sections to identity-and-auth docs"
    status: completed
isProject: false
---

# Collapse apps, isolate operator surface, ship impersonation and per-org-type shells

## Architecture target

```mermaid
flowchart TB
    user[Signed-in user] --> homeOrgType{Home org type}
    homeOrgType -->|Platform| operatorAuthz[Operator authz: platform_admin only]
    homeOrgType -->|Practice / Network / Buying / Support / Franchisor / Investor| customerAuthz[Customer authz: FeatureAccessResolver - features only]
    operatorAuthz --> operatorShell[Operator shell - admin tools only]
    operatorShell -->|Act as user| impersonation[Impersonation: rebuild principal from target user]
    impersonation --> customerAuthz
    customerAuthz --> shellSelector{Effective org type}
    shellSelector -->|aud_practice / ent_practice| practiceShell[Practice shell]
    shellSelector -->|network / buying_group / support_service / franchisor / investor| portfolioShell[Portfolio shell]
```

Two access systems (operator + customer), bridged only by impersonation. Customer side resolves on features alone; org type picks the **shell** (layout, nav, terminology). Apps as an access entity go away.

## Phase 1 — Collapse the App layer (types, resolver, schema)

Goal: features-only access for customers; remove the platform-admin free-pass; isolate operator authz.

- **Types** ([packages/types/src/featureCatalog.ts](packages/types/src/featureCatalog.ts)): remove `APP_KEYS`, `AppKey`, `APPS`, `AppDefinition`, `appKeyForFeature`, `FEATURES_BY_APP`. Keep `FEATURE_KEYS` minus all `platform-admin.*` entries (operator tools no longer go through this resolver). Introduce a non-persisted `FEATURE_SETS` constant: `{ key, label, description, features: FeatureKey[] }` purely for admin UI grouping. Update [packages/types/src/index.ts](packages/types/src/index.ts) re-exports.
- **Defaults builder** ([packages/types/src/featureAccessDefaults.ts](packages/types/src/featureAccessDefaults.ts)): drop `buildAppDefaultRows`, `defaultAppEnabled`. Keep `buildFeatureDefaultRows` and `defaultFeatureEnabled` but inline the gating (no parent-app check).
- **API shape** ([packages/types/src/api/featureAccess.ts](packages/types/src/api/featureAccess.ts), [packages/types/src/schemas/featureAccess.ts](packages/types/src/schemas/featureAccess.ts)): `FeatureAccessResponse` becomes `{ features: FeatureKey[] }` (drop `apps`). Update Zod schemas and the `/me/feature-access` endpoint.
- **Entities + repos**: delete [apps/api/src/entities/AppDefault.ts](apps/api/src/entities/AppDefault.ts), [apps/api/src/entities/OrgAppOverride.ts](apps/api/src/entities/OrgAppOverride.ts), and their exports in `entities/index.ts`. Remove references in controllers and tests.
- **Resolver** ([apps/api/src/services/featureAccess/FeatureAccessResolver.ts](apps/api/src/services/featureAccess/FeatureAccessResolver.ts)): delete `computeApp`, `isAppEnabled`, the platform-admin free-pass at lines 31–33, and the parent-app check in `computeFeature`. `getAccess` returns `{ features }` only. **Important**: this resolver should now refuse to run for principals whose effective role is `platform_admin` and `actingAsUserId == null` (return empty); operator surface uses its own check.
- **Operator authz** (new module [apps/api/src/services/authz/operatorAccess.ts](apps/api/src/services/authz/operatorAccess.ts)): exports `isOperator(principal)` → `principal.homeOrgType === PLATFORM_ORG_TYPE_CODE && principal.isAdmin && principal.actingAsUserId == null`. All operator endpoints/routes gate on this directly instead of feature-access. Removes the need for `platform-admin.*` feature keys.
- **Feature guards** ([apps/api/src/services/authz/featureGuards.ts](apps/api/src/services/authz/featureGuards.ts)): split into two: `requireFeature(featureKey)` for customer routes; `requireOperator()` for operator routes. Update all callers.
- **Migration** (new file `apps/api/src/migrations/1745644800007-CollapseAppLayerAndImpersonation.ts` — single migration shared with Phase 2's audit column add):
  - `DROP TABLE org_app_override`
  - `DROP TABLE app_default`
  - `DELETE FROM feature_default WHERE feature_key LIKE 'platform-admin.%'`
  - `DELETE FROM org_feature_override WHERE feature_key LIKE 'platform-admin.%'`
  - `DELETE FROM audit_log WHERE resource_type = 'feature_access'` — the only existing rows are `FEATURE_DEFAULT_UPDATED` entries from the (single) platform admin in test, whose `details.appChanges` JSON references the now-gone `app_key` shape. No legacy details, no compat code paths.
  - `ALTER TABLE audit_log ADD COLUMN acting_as_user_id INT NULL` + `CREATE INDEX IX_audit_acting_as_user_created (acting_as_user_id, created_at)`.
  - `down()` throws — irreversible.

## Phase 2 — User impersonation

Goal: platform admins can act-as a specific user; principal swaps fully; audit records both identities; reuses the `X-Org-Context` pattern for transport.

- **Principal type** ([apps/api/src/types/principal.ts](apps/api/src/types/principal.ts)): add
  - `homeUserId: number` (the signing-in user)
  - `homeOrgType: number` (the signing-in user's home org type — needed for operator gate independent of effective)
  - `actingAsUserId: number | null` (target user when impersonating)
  - Rename clarity: `userId` becomes the **effective** user id (target when impersonating, else home user).
- **Principal middleware** ([apps/api/src/middleware/principal.ts](apps/api/src/middleware/principal.ts)): unchanged for the home build. Add a new **impersonation middleware** that runs _after_ `principal` but _before_ `orgContext`, reading header `X-Acting-As-User: <userId>`:
  - 401/403 if the principal isn't a non-impersonating platform admin operator.
  - Load target user + their org; refuse if either is deactivated; refuse if target is themselves a platform admin (no operator-on-operator).
  - Rebuild `roleKeys`, `isAdmin`, `isProvider`, `orgType`, `orgId`, `orgSlug` from the target user.
  - Set `effectiveOrgId/Slug/Type` to the target user's home org; `actingAsUserId` = target.id; `homeUserId` = the platform admin's id; `homeOrgType` = `PLATFORM_ORG_TYPE_CODE`.
  - Write `IMPERSONATION_STARTED` audit on every request? No — too noisy. Instead: emit `IMPERSONATION_STARTED` once when the client calls `POST /me/impersonate` and `IMPERSONATION_STOPPED` on `DELETE`. Every subsequent audit row in the session naturally carries actor+actingAs (see below).
- **Audit log** ([apps/api/src/entities/AuditLog.ts](apps/api/src/entities/AuditLog.ts)):
  - Add `actingAsUserId: number | null` column + `IX_audit_acting_as_user_created` index (schema change is folded into the Phase 1 migration).
  - [apps/api/src/services/audit/AuditLogWriter.ts](apps/api/src/services/audit/AuditLogWriter.ts) / `recordAuditEvent`: pull `actorUserId` from `principal.homeUserId`, set `actingAsUserId` from `principal.actingAsUserId`. `effectiveOrgId` stays as today.
- **Endpoints** (new controller `apps/api/src/controllers/impersonationController.ts`, mounted under `/me/impersonate`):
  - `GET /api/me/impersonate/candidates?orgSlug=...&q=...` — operator only; lists active users in the org (paginated; reuses the org listing infrastructure platform admins already have). Returns `{ id, email, firstName, lastName, isAdmin, isProvider }`.
  - `POST /api/me/impersonate { userId }` — operator only; validates target; writes audit `IMPERSONATION_STARTED { targetUserId, targetOrgId }`; stores `actingAsUserId` on the session (Passport's `req.session.actingAsUserId`).
  - `DELETE /api/me/impersonate` — clears `req.session.actingAsUserId`; audit `IMPERSONATION_STOPPED`.
  - The impersonation middleware reads from `req.session.actingAsUserId`, **not** the header. (Header approach is racy across tabs; session is canonical. The `X-Acting-As-User` idea above is replaced.)
- **Session** ([apps/api/src/entities/ExpressSession.ts](apps/api/src/entities/ExpressSession.ts)): no schema change — `actingAsUserId` rides inside the session JSON blob.
- **Me endpoint** ([apps/api/src/controllers/userController.ts](apps/api/src/controllers/userController.ts) `meController`): `/api/me` returns the impersonation state so the UI can render the banner: `{ ..., impersonation: { actorUserId, actorEmail, actingAsUserId, actingAsEmail } | null }`.

## Phase 3 — Per-org-type shells (web)

Goal: replace the single `AppLayout` with a shell selector that picks layout + nav + terminology from `principal.effectiveOrgType` + `roleKeys`. Three initial shells.

- **Shell registry** (new [apps/web/src/shells/index.ts](apps/web/src/shells/index.ts)):
  ```ts
  type ShellKey = "operator" | "practice" | "portfolio";
  function pickShell(principal): ShellKey;
  ```

  - `operator` when `homeOrgType == PLATFORM && isAdmin && !actingAs`.
  - `practice` when `effectiveOrgType` is `aud_practice` or `ent_practice`.
  - `portfolio` for `network`, `buying_group`, `support_service`, `franchisor`, `investor`.
  - `platform_user` (no `isAdmin`) on home Platform org: **open question** — out of scope this phase; default to `portfolio` for now or 403 the app (recommend latter; flag in plan).
- **Shells** (new `apps/web/src/shells/operator/`, `apps/web/src/shells/practice/`, `apps/web/src/shells/portfolio/`):
  - Each owns its `Shell.tsx` (layout + sidebar build), `routes.tsx` (which feature routes it mounts), `terminology.ts` (e.g. "Clinicians" vs "Members" vs "Users"), and `branding.ts`.
  - **Operator shell**: hard-coded nav (Organizations, Auth Domains, Relationships, Feature Access). No app switcher. Top-right gets an "Act as user" entry that opens the picker.
  - **Practice shell**: Acquisitions group (Acquisition summary, P&L summary, P&L detail) + Practice admin group (Users, Locations) gated by `org-admin.*` features.
  - **Portfolio shell**: Acquisitions group only by default; Users gated by `org-admin.users.manage`. No Locations.
- **Router** ([apps/web/src/routes/AppLayout.tsx](apps/web/src/routes/AppLayout.tsx)): becomes a thin `<ShellSelector />` that loads session + feature access, picks shell, renders. Existing routes (`/valuation`, `/users`, `/locations`, `/admin/*`) stay; shells just choose which they expose in nav. Route-level guards from Phase 1 do the access enforcement.
- **App switcher** ([packages/core-ui/src/layouts/app-shell/app-switcher.tsx](packages/core-ui/src/layouts/app-shell/app-switcher.tsx)): keep as a generic component but no longer used for "apps." Repurpose in the operator shell only as the launcher for the **Act-As picker** modal. Delete the multi-app routing branch.
- **Impersonation UI** (new `apps/web/src/components/impersonation/`):
  - `ActAsPicker.tsx` — modal: pick org (typeahead, reusing the orgs list endpoint), then pick user; calls `POST /me/impersonate`, invalidates React Query, redirects to `/`.
  - `ImpersonationBanner.tsx` — sticky banner visible in all shells when `impersonation != null`: "You are viewing Quiver as Jane Smith (Acme Audiology) — Exit". Exit calls `DELETE /me/impersonate`.
- **Feature access hook + lib** ([apps/web/src/lib/featureAccess.ts](apps/web/src/lib/featureAccess.ts), [apps/web/src/hooks/useFeatureAccess.ts](apps/web/src/hooks/useFeatureAccess.ts)): drop `canAccessApp`; keep `canAccessFeature`. Drop `apps` from the response type.
- **RequireFeature layout** ([apps/web/src/routes/RequireFeatureLayout.tsx](apps/web/src/routes/RequireFeatureLayout.tsx)): unchanged in semantics.
- **AdminGate** ([apps/web/src/routes/admin/AdminGate.tsx](apps/web/src/routes/admin/AdminGate.tsx)): gates on `isOperator` from session, not on `platform-admin.*` features.

## Phase 4 — Admin UI cleanup (Feature Access screens)

- [apps/web/src/routes/admin/feature-access/DefaultsEditor.tsx](apps/web/src/routes/admin/feature-access/DefaultsEditor.tsx), [OverridesEditor.tsx](apps/web/src/routes/admin/feature-access/OverridesEditor.tsx), [AppFeatureAccessAccordion.tsx](apps/web/src/routes/admin/feature-access/AppFeatureAccessAccordion.tsx), [buildDefaultsState.ts](apps/web/src/routes/admin/feature-access/buildDefaultsState.ts), [buildOverridesState.ts](apps/web/src/routes/admin/feature-access/buildOverridesState.ts): drop the apps tab/grid; drop "app enabled" toggle. Group feature rows by `FEATURE_SETS` (presentation only).
- API controller [apps/api/src/controllers/featureAccessInternalController.ts](apps/api/src/controllers/featureAccessInternalController.ts) and [apps/api/src/controllers/orgFeatureAccessController.ts](apps/api/src/controllers/orgFeatureAccessController.ts): remove every app-related endpoint, payload field, and audit detail. The `FEATURE_DEFAULT_UPDATED` audit details object loses its `appChanges` key entirely.
- Audit diff util [apps/api/src/util/featureAccessAuditDiff.ts](apps/api/src/util/featureAccessAuditDiff.ts): delete `diffAppDefaults`, `diffOrgAppOverrides`, `AppDefaultAuditRow`, `OrgAppOverrideAuditRow`. Keep only the feature diff functions/types. Update [featureAccessAuditDiff.test.ts](apps/api/src/__tests__/util/featureAccessAuditDiff.test.ts) accordingly (delete app cases — not rewritten).
- "Bulk toggle a feature set" UX (nice-to-have, not required): a "select all in this set" affordance preserves the convenience the old per-app toggle gave, without persisting a per-set state.

## Phase 5 — Tests & docs

- Update [apps/api/src/**tests**/services/featureAccess/FeatureAccessResolver.test.ts](apps/api/src/__tests__/services/featureAccess/FeatureAccessResolver.test.ts), [featureAccessInternalController.test.ts](apps/api/src/__tests__/controllers/featureAccessInternalController.test.ts), [orgFeatureAccessController.test.ts](apps/api/src/__tests__/controllers/orgFeatureAccessController.test.ts), [meController.test.ts](apps/api/src/__tests__/controllers/meController.test.ts), [featureAccessAuditDiff.test.ts](apps/api/src/__tests__/util/featureAccessAuditDiff.test.ts) to drop app cases; add impersonation cases.
- New tests: principal-with-impersonation middleware; `isOperator` gate; `/me/impersonate` happy + rejection paths (operator-only, target-deactivated, target-is-operator); audit row carries both actor and acting-as.
- Update docs:
  - [docs/apps-features-and-roles.md](docs/apps-features-and-roles.md) — rename to `features-roles-and-shells.md`; remove the "Apps" sub-model; document feature sets, the three shells, and the new platform-admin behavior ("operator surface only by default; impersonation for everything else"). Replace the seed default tables with feature-only versions.
  - [docs/identity-and-auth-architecture.md](docs/identity-and-auth-architecture.md) — add an impersonation section (principal shape, session storage, audit fields).
  - [docs/identity-and-auth-operations.md](docs/identity-and-auth-operations.md) — add ops guidance for Act-As, including auditing how to query who did what on behalf of whom.

## Open items called out for the user

- **`platform_user`** has no test data and no defined product role under the new model. Proposed default this phase: route them to a "no access" landing page (`Your account is not yet provisioned`) until product decides their shell. Easy to add a shell later.
- **Migration `down()`**: throws — we do not support reverting this collapse.
- **Acquisitions / org-admin feature keys** (`acquisitions.*`, `org-admin.*`): retained as-is — they're the current customer-side catalog, not legacy.
