---
name: identity-multitenancy-evolution
overview: "Phased loosening of the rigid 1:1 invariants in the identity model: allow Network-to-Network hierarchy (with a flag so a Network can present as a single practice business), decouple auth-domain DNS routing from org tenancy, and make user-to-org membership many-to-many with an active-org concept on the session — all while preserving the existing Principal, cross-org-access, and audit model."
todos:
  - id: p1-holding-context
    content: "Phase 1: add holding relationship context + Network->Network pairing rule"
    status: completed
  - id: p1-cycle-check
    content: "Phase 1: add holding-subgraph cycle check in orgRelationshipController.create/update"
    status: completed
  - id: p1-hop-depth
    content: "Phase 1: bump CrossOrgAccessResolver.MAX_HIERARCHICAL_DEPTH from 3 to 5"
    status: completed
  - id: p1-practice-flag
    content: "Phase 1: add org.represents_practice_business column + SPA rendering for flagged Networks"
    status: completed
  - id: p1-ui-content
    content: "Phase 1: holding action labels, RelationshipTypesHelp copy, removal-warning copy, cycle conflict inline error, lineage breadcrumb in OrgOverviewPanel"
    status: completed
  - id: p1-docs
    content: "Phase 1: update architecture + operations docs for Network-of-networks, cycle rule, and new depth limit"
    status: completed
  - id: p2-membership-table
    content: "Phase 2: create auth_domain_org_membership table + seed from existing auth_domain rows"
    status: completed
  - id: p2-validator-jit
    content: "Phase 2: rewrite DomainMatchValidator and onAuthSuccess JIT path to use memberships"
    status: completed
  - id: p2-admin-endpoints
    content: "Phase 2: add /api/auth-domains/:slug/memberships endpoints + admin UI for managing them"
    status: completed
  - id: p2-docs
    content: "Phase 2: update docs for owner vs co-tenant auth-domain model + new audit actions"
    status: completed
  - id: p3-user-membership
    content: "Phase 3: create user_org_membership; keep user.org_id as default_org_id with sync hook"
    status: completed
  - id: p3-principal-session
    content: "Phase 3: add session.activeOrgId; update principal + impersonation middleware to source home from active membership"
    status: completed
  - id: p3-login-picker
    content: "Phase 3: add /auth/select-org SPA route + POST /api/me/active-org wiring after callback"
    status: completed
  - id: p3-membership-endpoints
    content: "Phase 3: add GET /api/me/orgs and /api/users/:slug/memberships CRUD endpoints"
    status: completed
  - id: p3-spa-switcher
    content: "Phase 3: build in-app active-org switcher in the global header"
    status: completed
  - id: p3-audit
    content: "Phase 3: add ACTIVE_ORG_CHANGED + MEMBERSHIP_* audit actions to canonical list and writer"
    status: completed
  - id: p3-docs
    content: "Phase 3: update architecture + operations docs for multi-org users and active-org session"
    status: completed
  - id: cross-tests
    content: Add integration coverage in tests/integration/ for each phase's flows
    status: pending
isProject: false
---

# Identity & Auth Evolution: Network-of-Networks + Multi-Org Tenancy

## Overview

Three coupled changes, each independently shippable, that loosen invariants documented in [docs/identity-and-auth-architecture.md](docs/identity-and-auth-architecture.md) and [docs/identity-and-auth-operations.md](docs/identity-and-auth-operations.md):

- **Phase 1 (Issue 1, A + C):** allow Network -> Network via a new `holding` relationship context; add an `org.represents_practice_business` flag so the SPA can render the wrapper Network as a single practice tile.
- **Phase 2 (Issue 2, Level 2 substrate):** join table `auth_domain_org_membership` so one DNS domain can serve users across multiple orgs while keeping a single Cognito IdP per domain.
- **Phase 3 (Issue 2, Level 3):** `user_org_membership` table, session-stored `activeOrgId`, login-time org picker and in-app switcher. Users become many-to-many with orgs.

```mermaid
flowchart TB
  subgraph p1 [Phase 1: Network of networks]
    holdingCtx[New holding context: Network to Network]
    practiceFlag[org.represents_practice_business]
  end
  subgraph p2 [Phase 2: Auth domain to many orgs]
    authJoin[auth_domain_org_membership]
    jitPrimary[is_primary_for_jit]
    validatorRewrite[Rewrite DomainMatchValidator + JIT path]
  end
  subgraph p3 [Phase 3: User to many orgs]
    userOrgMembership[user_org_membership]
    activeOrg[session.activeOrgId]
    picker[Login org picker + in-app switcher]
    principalUpdate[Principal sources home from active membership]
  end
  p1 --> p3
  p2 --> p3
```

---

## Phase 1 — Network-of-networks (Issue 1)

### Schema

- New relationship context entry in [packages/types/src/relationshipContexts.ts](packages/types/src/relationshipContexts.ts): `holding` (next free code; mark hierarchical; HIPAA BA permitted). Pick a code that does not collide with reserved `4` (`vendor`) or `5` (`partner`).
- New pairing rule in [packages/types/src/relationshipTypeRules.ts](packages/types/src/relationshipTypeRules.ts):

```ts
{
  contextKey: 'holding',
  sourceOrgTypeKey: 'network',
  targetOrgTypeKeys: ['network'],
}
```

- TypeORM migration to add `org.represents_practice_business BOOLEAN NOT NULL DEFAULT false`. Flag is set on a wrapper Network that represents a single multi-EHR legal practice; the SPA renders such a Network as a practice-style tile.

### Code

- `accessAlongEdge` is rule-driven and works unchanged.
- Bump `CrossOrgAccessResolver.MAX_HIERARCHICAL_DEPTH` from `3` to `5` in [apps/api/src/services/authz/CrossOrgAccessResolver.ts](apps/api/src/services/authz/CrossOrgAccessResolver.ts) so regional layering has headroom out of the gate. Existing BFS pruning (Pareto over `(rank, pathContainsStakeholder)`) and the per-request `pairCache` already bound cost; the extra two hops cost at most a constant factor in BFS expansion per request and are still safe for the resolver's per-request cache.
- `orgRelationshipController` validates via `validatePairing`, so the new pairing rule flows through automatically. Add a **`holding`-subgraph cycle check** to `create` (and `update` if `context`, source, or target can change): before persisting an edge whose context is `holding`, do a BFS over existing `holding` edges from the proposed `targetOrgId`; if it can reach the proposed `sourceOrgId`, reject with `409 /problems/conflict` (new preset, e.g. `problems.holdingCycle`). Edge case: a self-edge `A -> A` is already rejected by the existing source/target distinctness check, but assert it explicitly in the cycle guard for clarity.
- SPA — content / affordance updates on the existing org-detail surfaces (no new routes, no graph library):
  - `RelationshipsPanel` / `AddRelationshipDialog` pick up the new context through `allowedContextCodesForOrgTypes`; rule-driven creation buttons appear automatically once `relationshipActionLabels.ts` has copy for `holding` (incoming and outgoing).
  - Add `holding` entry to [apps/web/src/components/admin/orgs/RelationshipTypesHelp.tsx](apps/web/src/components/admin/orgs/RelationshipTypesHelp.tsx) so the help drawer explains the new context.
  - `RelationshipsPanel` removal warning: mirror the `PORTFOLIO_CONTEXT_CODE` special case for `holding` ("this detaches the network from its parent network — descendants remain, but the parent loses cross-org access along this path").
  - `AddRelationshipDialog` renders the cycle-guard response (`409 /problems/conflict` or new `/problems/holding-cycle`) as a clear inline error with copy that explains the offending chain.
  - `OrgForm` gains the `represents_practice_business` toggle (only rendered for Network-typed orgs, with helper text explaining how it changes presentation).
  - `OrgOverviewPanel` ([apps/web/src/components/admin/orgs/OrgOverviewPanel.tsx](apps/web/src/components/admin/orgs/OrgOverviewPanel.tsx)) gains a small lineage breadcrumb when the org has incoming `holding` (or `portfolio`) edges — for example "Big Co Holdings > Northeast Region > Acme Hearing" — rendered from the existing relationships hook by walking ancestors up to the depth ceiling.
  - `OrgList` ([apps/web/src/components/admin/orgs/OrgList.tsx](apps/web/src/components/admin/orgs/OrgList.tsx)) and `OrgOverviewPanel` render flagged Networks with a distinct icon/label so an operator can tell at a glance that a Network represents a single-practice business.

### Docs

- [docs/identity-and-auth-architecture.md](docs/identity-and-auth-architecture.md) §3.2: add `holding` to the `RELATIONSHIP_CONTEXTS` table.
- Architecture §6.4: update `MAX_HIERARCHICAL_DEPTH` to `5` and note the per-context cycle guard for `holding`.
- Architecture §11 (error model): add `holding_cycle` (or reuse `/problems/conflict`) to the table if a new type URI is introduced.
- [docs/identity-and-auth-operations.md](docs/identity-and-auth-operations.md) §2.2-2.3, §4, §13: describe Network -> Network, the flag, the regional-management hook (regional structure can be modeled as nested Networks via `holding`), the new 5-hop ceiling, and an FAQ entry for the cycle rejection.

### Hop budget after the bump

`MAX_HIERARCHICAL_DEPTH = 5` accommodates: Mega Holding -> National -> Regional -> Wrapper -> Practice (= 4 hops) plus one extra context edge (e.g. Stakeholder -> Mega Holding -> ... -> Practice = 5 hops). The depth is still bounded, so worst-case BFS remains O(E) within the local subgraph, and the per-request `pairCache` short-circuits repeats. Revisit only if real customers need deeper chains.

---

## Phase 2 — Auth domain decoupled from tenancy (Issue 2 substrate)

### Schema

```sql
CREATE TABLE auth_domain_org_membership (
  auth_domain_id INT NOT NULL,
  org_id INT NOT NULL,
  is_owner BOOLEAN NOT NULL DEFAULT false,
  jit_enabled BOOLEAN NOT NULL DEFAULT false,
  is_primary_for_jit BOOLEAN NOT NULL DEFAULT false,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (auth_domain_id, org_id)
);
-- App-level (or partial-index) enforcement: at most one is_primary_for_jit = true per auth_domain.
```

`auth_domain.org_id` is retained and reinterpreted as the **owning org** (manages Cognito + DNS lifecycle, shows up at the top of admin UI). A data migration seeds one membership row per existing `auth_domain` with `is_owner = true` and `is_primary_for_jit = auth_domain.allow_jit_provisioning`.

### Code

- Rewrite [apps/api/src/services/users/DomainMatchValidator.ts](apps/api/src/services/users/DomainMatchValidator.ts) `assertEmailMatchesOrgAuthDomain` so the lookup joins through `auth_domain_org_membership` and asserts membership for the target org, not equality with `auth_domain.org_id`.
- Rewrite the JIT path in [apps/api/src/services/auth/onAuthSuccess.ts](apps/api/src/services/auth/onAuthSuccess.ts):
  - Find `auth_domain` by email's domain (unchanged).
  - Find the `is_primary_for_jit` membership.
  - If exactly one primary exists, create the user in that org.
  - If no primary exists and multiple memberships do, audit `LOGIN_FAILURE` with reason `jit_ambiguous` and fail closed.
- New admin endpoints under `/api/auth-domains/:slug/memberships` (list / add / patch / remove); enforce `requireOperator`.
- SPA:
  - Auth-domain detail page gains a "Eligible organizations" section to manage memberships.
  - User-invite picker shows the eligible org list when the email's domain matches a multi-membership row.

### Audit

New actions added to canonical list in architecture §8.4:

- `AUTH_DOMAIN_MEMBERSHIP_ADDED`
- `AUTH_DOMAIN_MEMBERSHIP_REMOVED`
- `AUTH_DOMAIN_MEMBERSHIP_UPDATED` (e.g. flipping `is_primary_for_jit`)

The existing JIT `USER_CREATED` audit gains an explicit `targetOrgSlug` in `details` so cross-org JIT is traceable.

### Docs

- Architecture §2.5 (auth_domain entity), §6.6 (domain enforcement): explain owner vs co-tenant model and the membership join.
- Operations §3 (roles per org), §6 (JIT semantics under multi-membership), §8 Step 3 (onboarding multi-org auth domain).

---

## Phase 3 — Multi-org users with active-org session (Issue 2 Level 3)

### Schema

```sql
CREATE TABLE user_org_membership (
  user_id INT NOT NULL,
  org_id INT NOT NULL,
  is_admin BOOLEAN NOT NULL DEFAULT false,
  is_provider BOOLEAN NOT NULL DEFAULT false,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  deactivated_at DATETIME NULL,
  PRIMARY KEY (user_id, org_id)
);
```

- `user.org_id` is retained and reinterpreted as **`default_org_id`** — the membership the user lands on when no `activeOrgId` is in session. Soft migration: every existing user gets one membership row mirroring their current `org_id` / `is_admin` / `is_provider`.
- Keep `user.is_admin` / `user.is_provider` as **denormalized values for the default membership** to avoid churning every controller that reads them; enforce via a save hook that the default-org membership row stays in sync.

### Session and Principal

- New session field next to `actingAsUserId`: `session.activeOrgId: number | null`.
- [apps/api/src/middleware/principal.ts](apps/api/src/middleware/principal.ts):
  - After loading `User`, fetch active memberships.
  - If `session.activeOrgId` is set and the user has an active membership in it, use that org and the membership's `is_admin` / `is_provider` for `home*` fields.
  - Else, fall back to `user.default_org_id` and the user-row flags.
- Impersonation middleware ([apps/api/src/middleware/impersonation.ts](apps/api/src/middleware/impersonation.ts)) follows the same pattern when reloading the target: pick the target's session `activeOrgId` if known, else `default_org_id`. (To-design: persist a target user's last active org so operators land where the user normally does — track as a Phase 3 follow-up if not obvious in design.)

### Login flow

In [apps/api/src/routes/auth.ts](apps/api/src/routes/auth.ts) `/auth/callback`, after `onAuthSuccess` returns:

- Load the user's active memberships.
- If exactly one: set `session.activeOrgId` to it, redirect to `next`.
- If multiple: omit `activeOrgId`; redirect SPA to a new `/auth/select-org` route. The SPA calls `POST /api/me/active-org { orgSlug }` which writes the session field, then resumes the saved `next` URL.

JIT in Phase 3 creates the user row plus exactly one `user_org_membership` row (in the primary-for-jit org); admin grants additional memberships later.

### New endpoints

| Method         | Path                                    | Purpose                                                                                      |
| -------------- | --------------------------------------- | -------------------------------------------------------------------------------------------- |
| GET            | `/api/me/orgs`                          | List the caller's active memberships for the SPA switcher                                    |
| POST           | `/api/me/active-org`                    | Body `{ orgSlug }`; writes `session.activeOrgId`. Audited `ACTIVE_ORG_CHANGED`               |
| GET / POST     | `/api/users/:slug/memberships`          | Operator + org-admin: list / add memberships (membership scoped to the active effective org) |
| PATCH / DELETE | `/api/users/:slug/memberships/:orgSlug` | Update flags / deactivate a membership                                                       |

### Controllers

Most controllers already use `principal.effectiveOrgId` and require no change. Sweep the few that read `principal.homeOrgId` / `principal.homeIsAdmin` (audit context, operator-access checks) and confirm they tolerate "whichever active org the user is in this session." `isOperator` in [apps/api/src/services/authz/operatorAccess.ts](apps/api/src/services/authz/operatorAccess.ts) stays correct because platform admins always have a single membership in the platform org.

### Audit

New actions (added to architecture §8.4):

- `ACTIVE_ORG_CHANGED`
- `MEMBERSHIP_ADDED`
- `MEMBERSHIP_REMOVED`
- `MEMBERSHIP_UPDATED`

`actor_org_id` keeps tracking the home org for the session — which is now the actively selected org — so the existing index on `(actor_org_id, created_at)` keeps working without schema changes. No new audit columns required.

### SPA

- Org switcher in the global header, visible when the user has more than one active membership. Mirrors the impersonation banner pattern.
- Post-login `/auth/select-org` picker for users without an `activeOrgId` and more than one membership.

### Docs

- Architecture §2.2 (User entity), §4 (Principal model + session), §5 (login flow with picker), §8 (new audit actions), §9 (new `/api/me/orgs`, `/api/me/active-org`, membership endpoints).
- Operations §3 (roles per membership), §5 (login picker UX), §13 (FAQ entries for switching orgs, why JIT picks one org).

---

## Cross-cutting impact

- **Tests.** Each phase adds integration coverage under `tests/integration/`:
  - Phase 1: new pairing rule, BFS traversal through `holding` edges, 5-hop ceiling (chain of length 5 succeeds, length 6 denies), cycle-rejection cases (direct A->B + B->A, transitive A->B->C + C->A, self-edge).
  - Phase 2: membership CRUD, JIT primary selection, `jit_ambiguous` failure, invite flow with multi-membership domain.
  - Phase 3: login picker, active-org switching, cross-org from a chosen home org, audit fields per choice, impersonation of multi-org user.
- **Feature access.** Resolver evaluates against the effective org type and role keys already (architecture §6.5); confirm `FeatureAccessResolver` returns the right set immediately after an `ACTIVE_ORG_CHANGED` write.
- **HIPAA / infra.** No region, KMS, CloudTrail, or retention change. Identity DB + Cognito stay in `us-east-2` / `us-west-2` per workspace rule.
- **Migration story.** Issue 1 has no live data per your note. Phase 2 and Phase 3 migrations are additive, with seed steps that mirror today's behavior so no existing customer changes flow until an admin opts in by adding a second membership.
- **Regional management hook.** Phase 1 lets regional structure live as nested Networks under `holding`. Revisit a dedicated `region` org type or `tier` column on `org` only when regional features need to differentiate pairing rules or feature defaults.

## Deferred follow-up

- **Interactive Org Network graph (post-Phase 1).** Full ReactFlow-based visualization of the org relationship graph, rendered from a new component in `@quiver/core-ui` and mounted in the admin SPA. Out of scope for this plan; requirements live at [docs/org-network-graph-requirements.md](docs/org-network-graph-requirements.md) so a separate plan + implementation can pick it up later. Without this, Phase 1 ships with the content updates above (action labels, help copy, removal warnings, cycle errors, lineage breadcrumb) and operators rely on the existing flat relationships table per org.

## Open design notes (resolve during implementation, not blocking the plan)

- Name: `holding` vs `parent_network` — recommending `holding` for symmetry with how product talks about "the holding company."
- Whether to track a per-user `last_active_org_id` so impersonation lands an operator in the user's normal home org. Probably worth it; add to Phase 3 if cheap.
- App-level vs partial-index enforcement of "at most one `is_primary_for_jit` per auth_domain." MySQL lacks partial unique indexes; either use a generated column + unique key or check in a save hook.
