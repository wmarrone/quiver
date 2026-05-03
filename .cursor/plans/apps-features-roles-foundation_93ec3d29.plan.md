---
name: apps-features-roles-foundation
overview: Formalize "apps + features" as the central access-control mechanism, refine user roles per org type by adding an `is_provider` flag, and make Locations a practice-only capability via the same feature system. Includes platform-admin UI for editing defaults and per-org overrides.
todos:
  - id: 1-roles
    content: "Phase 1: add `is_provider` column + migration; thread `isProvider` and `roleKeys` through `User`, `Principal`, `SessionPrincipal`, schemas, user controller, and add/edit user UI; enforce practice-only validation on `isProvider`."
    status: completed
  - id: 2-catalog-schema
    content: "Phase 2: ship code catalog (`@quiver/types/featureCatalog.ts`, `userRoles.ts`); create `app_default` / `feature_default` / `org_app_override` / `org_feature_override` entities + migrations; seed initial defaults (Locations enabled only for practice_manager + platform_admin)."
    status: completed
  - id: 3-resolver-endpoint
    content: "Phase 2 (cont.): build `FeatureAccessResolver` with per-request cache; expose `GET /api/me/feature-access`; add typed DTOs in `@quiver/types/api/featureAccess.ts`."
    status: completed
  - id: 4-guards
    content: "Phase 3: implement `requireApp` / `requireFeature` guards; mount on `/api/orgs`, `/api/auth-domains`, `/api/org-relationships`, `/api/users`, `/api/locations`; add `FEATURE_DEFAULT_UPDATED` / `FEATURE_OVERRIDE_UPDATED` audit actions."
    status: completed
  - id: 5-spa-gating
    content: "Phase 4: add `useFeatureAccess` hook + `canAccessApp` / `canAccessFeature` / `<RequireFeature>` helpers; rewrite `AppLayout.tsx` nav to be derived from feature access; replace `OrgAdminGate` / `AdminGate` with feature gates."
    status: completed
  - id: 6-admin-ui
    content: "Phase 5: ship `/admin/feature-access` page with Defaults and Per-org Overrides editors; add management endpoints for defaults (`/api/internal/feature-access/defaults`) and per-org overrides (`/api/orgs/:slug/feature-access/overrides`)."
    status: completed
  - id: 7-docs
    content: "Phase 6: write `docs/apps-features-and-roles.md` aimed at business users and platform support — explains org types, the four practice personas + admin/user split, what apps and features are, how defaults and overrides work, and how to use the platform-admin Feature Access UI. Cross-link from `docs/identity-and-auth-operations.md`."
    status: completed
isProject: false
---

## Goals

1. Introduce a code-defined catalog of **Apps** (top-level UI groupings) and **Features** (sub-capabilities). Engineers ship the catalog; defaults and overrides live in the DB.
2. Refine the **role taxonomy** without exploding into a full RBAC system: keep `is_admin` as the universal admin/regular split and add a single `is_provider` boolean to identify clinical providers within practices. A code-side `deriveRoleKey(orgType, isAdmin, isProvider)` produces the canonical role used by the feature-access matrix and for display.
3. Make **Locations** a feature that is enabled by default only for `aud_practice` and `ent_practice` org types. No hard API block; non-practice orgs simply do not see the nav by default. Platform admins can override per-org.
4. Provide platform-admin UI to edit (a) global defaults by `(orgType, role)` and (b) per-org overrides.

## Role taxonomy (code-side, no extra tables)

Derived from `(orgType, isAdmin, isProvider)`:

- **Platform** (`platform`): `platform_admin` (`isAdmin`), `platform_user`.
- **Practice** (`aud_practice`, `ent_practice`): `practice_manager` (`isAdmin`), `practice_provider` (`isProvider && !isAdmin`), `practice_pcc` (neither). A user with **both** `isAdmin` and `isProvider` is a manager-who-also-provides — feature resolution unions over `[practice_manager, practice_provider]` so they get both rolesets.
- **All other** (`network`, `buying_group`, `support_service`, `franchisor`, `investor`): `org_admin` (`isAdmin`), `org_user`.

Validation: `isProvider = true` is only legal when the user's home org type is a practice (rejected at the API otherwise).

Existing helpers like [`isPlatformAdmin`](apps/api/src/services/authz/principalRoles.ts) stay; new helpers (`isPracticeManager`, `isPracticeProvider`, `roleKeysForPrincipal`) are added in the same file.

## Apps & Features model

```mermaid
flowchart TD
    Code["Code catalog<br/>packages/types/src/featureCatalog.ts<br/>APPS, FEATURES (immutable per release)"]
    Defaults[("app_default / feature_default<br/>(orgType, roleKey, key, enabled)")]
    Overrides[("org_app_override / org_feature_override<br/>(orgId, roleKey or NULL, key, enabled)")]
    Resolver["FeatureAccessResolver<br/>apps/api/src/services/featureAccess/"]
    Endpoint["GET /api/me/feature-access<br/>=> { apps: string[], features: string[] }"]
    Guards["requireApp(key) / requireFeature(key)<br/>mounted on /api routes"]
    SPA["useFeatureAccess() hook<br/>RequireFeature boundary<br/>dynamic AppLayout nav"]

    Code --> Resolver
    Defaults --> Resolver
    Overrides --> Resolver
    Resolver --> Endpoint
    Resolver --> Guards
    Endpoint --> SPA
```

Resolution precedence (highest wins) for a given `(orgId, orgType, roleKeys, key)`:

1. `org_*_override` row matching `(orgId, roleKey, key)` for **any** of the principal's role keys
2. `org_*_override` row matching `(orgId, NULL, key)` (org-wide override)
3. `*_default` row matching `(orgType, roleKey, key)` for any role key
4. `false`

For features, the parent app must also resolve to enabled or the feature is treated as disabled.

## Database changes

New migration files under [apps/api/src/migrations/](apps/api/src/migrations/):

1. **Add `is_provider`**: `ALTER TABLE user ADD COLUMN is_provider BOOLEAN NOT NULL DEFAULT 0` plus a backfill (`UPDATE user SET is_provider = 0`).
2. **Create access tables** (all with `created_at`, `updated_at`):
   - `app_default(id, org_type TINYINT UNSIGNED, role_key VARCHAR(40), app_key VARCHAR(64), enabled BOOL)` UNIQUE `(org_type, role_key, app_key)`
   - `feature_default(id, org_type TINYINT UNSIGNED, role_key VARCHAR(40), feature_key VARCHAR(64), enabled BOOL)` UNIQUE `(org_type, role_key, feature_key)`
   - `org_app_override(id, org_id INT, role_key VARCHAR(40) NULL, app_key VARCHAR(64), enabled BOOL)` UNIQUE on a generated column expression that treats NULL as a sentinel (mirrors the pattern used in [`PracticeOwnershipAndHipaa`](apps/api/src/migrations/1745644800002-PracticeOwnershipAndHipaa.ts))
   - `org_feature_override(id, org_id INT, role_key VARCHAR(40) NULL, feature_key VARCHAR(64), enabled BOOL)` UNIQUE on the same generated-column pattern
3. **Seed defaults** from the code catalog, e.g.:
   - `acquisitions.*` enabled for `org_admin`, `org_user`, `practice_manager`, `practice_provider`, `practice_pcc`, `platform_admin`, `platform_user` (everyone for now; platform admin can trim later).
   - `org-admin.users.manage` enabled for `org_admin`, `practice_manager`, `platform_admin`.
   - `org-admin.locations.manage` enabled **only** for `practice_manager` (and `platform_admin` for cross-org work). This is the mechanism that satisfies "only practices have locations".
   - `platform-admin.*` enabled **only** for `platform_admin`.

## New entities

- [`apps/api/src/entities/AppDefault.ts`](apps/api/src/entities/AppDefault.ts), `FeatureDefault.ts`, `OrgAppOverride.ts`, `OrgFeatureOverride.ts` — straightforward TypeORM entities mirroring the schema above. Re-export from [`apps/api/src/entities/index.ts`](apps/api/src/entities/index.ts).

## Shared types

In [packages/types/src/](packages/types/src/):

- **`userRoles.ts`** (new): `ROLE_KEYS` constant, `RoleKey` union, `deriveRoleKey(orgType, isAdmin, isProvider): RoleKey[]` (returns the union for the manager-also-provider case), human-readable role labels per org type.
- **`featureCatalog.ts`** (new): `APPS`, `FEATURES` arrays plus `AppDef`, `FeatureDef`, `AppKey`, `FeatureKey` types. Concrete initial catalog:
  - Apps: `acquisitions`, `org-admin`, `platform-admin`.
  - Features: `acquisitions.summary`, `acquisitions.pnl-summary`, `acquisitions.parameters`, `org-admin.users.manage`, `org-admin.locations.manage`, `platform-admin.orgs.manage`, `platform-admin.auth-domains.manage`, `platform-admin.relationships.manage`, `platform-admin.feature-access.manage`.
- **`api/featureAccess.ts`** (new): DTOs for `GET /api/me/feature-access` and the platform admin endpoints (defaults / overrides CRUD).
- **`schemas/users.ts`**: extend `createUserRequestSchema` and `patchUserRequestSchema` with optional `isProvider: boolean` (default `false`).
- **`api/users.ts`** + **`api/session.ts`**: add `isProvider: boolean` to `UserResponse` and `SessionPrincipal`.

## Backend changes

- **Principal**: extend [`Principal`](apps/api/src/types/principal.ts) with `isProvider: boolean` and `roleKeys: RoleKey[]`. Compute both in [`createPrincipalMiddleware`](apps/api/src/middleware/principal.ts).
- **User controller** ([`apps/api/src/controllers/userController.ts`](apps/api/src/controllers/userController.ts)): persist `isProvider` on create/update; **reject** `isProvider = true` when the org type is not a practice with a `422 /problems/invalid-role` problem (add to [`problemFactories.ts`](apps/api/src/middleware/problemFactories.ts)).
- **Feature access service** (new): `apps/api/src/services/featureAccess/FeatureAccessResolver.ts` implementing the resolution algorithm with per-request caching. Accompanying `featureAccessRepository.ts` for the four tables.
- **Endpoint**: `GET /api/me/feature-access` (new route file `apps/api/src/routes/me.ts`) returning the resolved `{ apps, features }` for the **effective** org+role.
- **Guards**: `apps/api/src/services/authz/featureGuards.ts` exporting `requireApp(appKey)` and `requireFeature(featureKey)`. Wire into existing routers:
  - [`routes/orgs.ts`](apps/api/src/routes/orgs.ts), [`routes/orgRelationships.ts`](apps/api/src/routes/orgRelationships.ts), [`routes/authDomains.ts`](apps/api/src/routes/authDomains.ts) → swap `requirePlatformAdmin()` for `requireFeature('platform-admin.<...>.manage')`. Keep `requirePlatformAdmin()` as a structural fallback for any route not yet feature-mapped.
  - [`routes/users.ts`](apps/api/src/routes/users.ts) → `requireFeature('org-admin.users.manage')`.
  - [`routes/locations.ts`](apps/api/src/routes/locations.ts) → `requireFeature('org-admin.locations.manage')`. Because the seed defaults only enable this feature for `practice_manager` (+ `platform_admin`), non-practice orgs lose access by default without any hard-coded org-type check.
- **Platform admin management endpoints** (new, all `requirePlatformAdmin()`):
  - `GET/PUT/DELETE /api/internal/feature-access/defaults` — bulk get/upsert/delete for `app_default` + `feature_default`.
  - `GET/PUT/DELETE /api/orgs/:slug/feature-access/overrides` — same shape for the per-org override tables.
- **Audit**: add `FEATURE_DEFAULT_UPDATED`, `FEATURE_OVERRIDE_UPDATED` action names. Each mutation writes an audit row with the before/after `enabled` value in `details`.

## SPA changes

- **Hook**: `apps/web/src/hooks/useFeatureAccess.ts` — TanStack Query around `GET /api/me/feature-access`. Invalidate when org context changes.
- **Helpers**: `apps/web/src/lib/featureAccess.ts` exporting `canAccessApp`, `canAccessFeature`, plus a `<RequireFeature feature="..." fallback={null}>` boundary in `apps/web/src/components/common/`.
- **Dynamic nav**: rewrite [`AppLayout.tsx`](apps/web/src/routes/AppLayout.tsx) so `apps[]` and `navMain[]` are derived from the user's enabled apps + features. The current hardcoded `isOrgAdmin` / `isPlatformAdmin` checks become feature lookups (`canAccessApp('platform-admin')`, `canAccessFeature('org-admin.users.manage')`, etc.). Keep [`isPlatformAdmin`](apps/web/src/lib/platformAdmin.ts) only for things genuinely tied to the platform org identity (not feature gating).
- **Route gates**: replace [`OrgAdminGate`](apps/web/src/routes/) and [`AdminGate`](apps/web/src/routes/) with feature-based gates.
- **Users form**: add an `isProvider` checkbox in the add/edit user form components, shown only when the home org type is a practice.
- **Platform admin Feature Access UI** (new):
  - `/admin/feature-access` — two tabs:
    - **Defaults**: grid of `(orgType x role) -> apps + features` with three-state toggle (enabled / disabled / inherit-default-of-false). Edits hit the new internal endpoint.
    - **Per-org overrides**: org picker, then a grid of `(role x apps + features)` with the same three-state toggle, plus an "all roles" column for org-wide overrides. Edits hit the per-org endpoint.
  - Add nav entry under Platform admin gated by `platform-admin.feature-access.manage`.

## Documentation

New file [`docs/apps-features-and-roles.md`](docs/apps-features-and-roles.md), written for **business users and platform support staff** (not engineers). Sits alongside [`docs/identity-and-auth-operations.md`](docs/identity-and-auth-operations.md) and [`docs/identity-and-auth-architecture.md`](docs/identity-and-auth-architecture.md), and is cross-linked from the operations doc so support personnel land on it naturally.

Outline:

1. **What this document covers** — short framing: who can do what in Quiver, and how a platform admin changes it.
2. **Organizations and org types** — plain-language summary of the eight org types and why they exist (cross-reference, don't restate, the operations doc). Call out that **practices** (`Audiology Practice`, `ENT Practice`) are the only orgs that treat physical/virtual locations as part of their workflow.
3. **People in an organization** — the personas and how they map to the two flags an admin sets on a user:
   - In a **practice**: Manager (admin), Provider, Patient Care Coordinator (PCC), and Manager-who-also-provides. Table mapping each persona to "Is admin?" / "Is provider?".
   - In **all other orgs**: Admin, Regular user.
   - In the **Platform org**: Platform admin, Platform user (and what "platform admin can see everything" really means in practice).
4. **Apps and features** — the two-level mental model:
   - An **app** is a major area of Quiver shown in the app switcher (e.g., Acquisitions, Org Admin, Platform Admin). Disabling an app removes it from a user's nav entirely.
   - A **feature** is a capability inside an app (e.g., "Manage users", "Manage locations", "Edit P&L parameters"). Disabling a feature hides that page or button without affecting the rest of the app.
   - Lists the initial catalog of apps + features in human terms.
5. **Defaults: who gets what out of the box** — a readable table of `(org type x role) -> apps + features`, generated from the seed migration (kept in sync with code on every release). Especially calls out that Locations is on by default only for practice managers, and Platform Admin is on by default only for platform admins.
6. **Overrides: changing access for one organization** — walks through the platform-admin Feature Access UI:
   - Editing **global defaults** (affects all orgs of a given type) and when to use it.
   - Adding a **per-org override** (force on / force off for one org), with examples ("turn on Locations for an MSO that needs it", "hide Acquisitions from a specific buying-group org during onboarding").
   - The precedence order in plain English: per-org per-role override beats per-org override beats default.
   - That every change is **audited** with who, what, when, and the before/after state — useful for support to investigate "why did access change?"
7. **Common scenarios** — short walkthroughs (3-5 of them):
   - "A new practice signed up and their manager can't see the Users page" — verify role flags are right; verify defaults/overrides for `org-admin.users.manage`.
   - "An investor org reports they can see PHI" — should not happen because of stakeholder-edge rules; pointer back to the architecture doc's PHI section.
   - "A buying group asked us to enable Acquisitions for them" — show how to use a per-org override.
   - "We need to deactivate access for a user temporarily" — point to user soft-deactivate (already documented in operations doc).
8. **What this is not** — short note that this is access control, not feature flags for A/B testing or staged rollout.
9. **Where to go for more** — links to the operations doc (cross-org context, auth domains) and the architecture doc (technical implementation, audit log schema).

Doc style:

- No code blocks; no SQL; no environment variables.
- Use the human-readable role names (Manager, Provider, PCC, Admin, Regular user, Platform admin) consistently. Footnote the underlying `(isAdmin, isProvider)` mapping once.
- Include screenshots placeholders (`<!-- screenshot: ... -->`) for each step in the Feature Access UI walkthrough; engineers fill these in when the UI lands in phase 5.

## Phasing

1. Roles refinement: `is_provider` migration, entity/schema/principal/session/UI updates, role-key derivation utility, `practice-only` validation on `isProvider`.
2. Apps/features schema + code catalog + resolver + `GET /api/me/feature-access` + seed defaults migration. No behavior change yet (resolver wired but guards unmounted).
3. Backend route guards + audit actions.
4. SPA hook + dynamic nav + replacement of `OrgAdminGate` / `AdminGate` with feature gates. Locations nav naturally disappears for non-practice orgs after this lands.
5. Platform admin Feature Access UI + management endpoints (defaults + per-org overrides).
6. Documentation: ship `docs/apps-features-and-roles.md` and cross-link from `docs/identity-and-auth-operations.md`. Initial draft can land in parallel with phases 1-2; the Feature Access UI walkthrough section is filled in after phase 5.

Each phase ships independently and is internally consistent (the system still works with only phase 1; etc.).

## Out of scope (explicit non-goals)

- No `user_role` join table; no separate roles entity.
- No hard API block on creating locations in non-practice orgs (per your decision). The feature gate fully drives UI visibility; existing data is left as-is.
- No feature-flag service for A/B-style rollout. The system is access control, not experimentation.
- No per-user (vs per-role) feature overrides in the first cut — leave that as a future extension by adding a nullable `user_id` column to the override tables when needed.
