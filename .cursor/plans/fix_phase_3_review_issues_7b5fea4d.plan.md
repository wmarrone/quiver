---
name: Fix Phase 3 review issues
overview: Address all issues found across Phase 1, 2, and 3 of the identity implementation review. Phase 1 is clean; Phase 2 has 3 minor issues; Phase 3 has the 12 issues identified earlier.
todos:
  - id: fix1-membership-guard
    content: "resolveHomeOrgForUser: return null when default membership is deactivated/missing (remove user.isAdmin fallback)"
    status: completed
  - id: fix2-toctou-remove
    content: "userOrgMembershipController.remove: wrap count-check + deactivation in a transaction"
    status: completed
  - id: fix3-stale-session
    content: "principal middleware: clear session.activeOrgId when resolveHomeOrgForUser falls back to default org"
    status: completed
  - id: fix4-zero-memberships
    content: "resolvePostLoginNextUrl: throw NoActiveMembershipsError when memberships.length === 0; catch in auth routes"
    status: completed
  - id: fix5-reactivation-audit
    content: "userOrgMembershipController.create: emit MEMBERSHIP_UPDATED for re-activations, MEMBERSHIP_ADDED for new rows"
    status: completed
  - id: fix6-impersonation-reason
    content: "impersonation middleware: restore target_org_missing reason; use home.isAdmin for operator-on-operator check"
    status: completed
  - id: fix7-spa-race
    content: "useMyOrgs.useSetActiveOrgMutation: change session invalidateQueries to refetchQueries"
    status: completed
  - id: fix8-status-code
    content: "userController.update: change 409 to 422 for isAdmin/isProvider-in-non-default-context rejection"
    status: completed
  - id: fix9-slug-maxlen
    content: "setActiveOrgRequestSchema: change max(64) to max(24) for orgSlug"
    status: completed
  - id: fix10-audit-details
    content: "meController.setActiveOrg: make ACTIVE_ORG_CHANGED details symmetric (fromOrgId/fromOrgSlug + toOrgId/toOrgSlug)"
    status: completed
  - id: fix11-dead-code
    content: "UserOrgMembershipService: remove unused syncDefaultMembershipFromUser export"
    status: completed
  - id: fix12-index
    content: "Migration 1745644800011: add IX_user_org_membership_user_active (user_id, deactivated_at) index"
    status: completed
  - id: p2-fix1-org-deactivated-check
    content: "authDomainMembershipController.patch: add deactivatedAt: IsNull() when loading org"
    status: completed
  - id: p2-fix2-owner-status-code
    content: "authDomainMembershipController.patch: change 409 to 422 for OwnerMembershipImmutableError"
    status: completed
  - id: p2-fix3-jit-toggle
    content: "syncOwnerMembershipJitFlags: when re-enabling JIT, only set owner as primary if no co-tenant primary already exists"
    status: completed
isProject: false
---

# Fix Identity Implementation Review Issues (All Phases)

## Overview

Address all issues found across the Phase 1, 2, and 3 review. Phase 1 is clean. Phase 2 has 3 minor issues. Phase 3 has 12 issues spanning security, behavioral, and design concerns. All changes are in already-modified files on the branch.

---

## Critical / Security

### Fix 1 — `resolveHomeOrgForUser`: require active default membership

**File:** [`apps/api/src/services/users/UserOrgMembershipService.ts`](apps/api/src/services/users/UserOrgMembershipService.ts)

The fallback `defaultMembership?.isAdmin ?? user.isAdmin` allows a user through even if their default-org membership is deactivated. Post-migration every user has a seeded membership, so the fallback is no longer a safety net — it is a bypass.

Change the bottom of `resolveHomeOrgForUser`:

```typescript
// current (unsafe):
const defaultMembership = await membershipRepo.findOne({
  where: { userId: user.id, orgId: user.orgId, deactivatedAt: IsNull() },
})
return {
  orgId: defaultOrg.id,
  ...
  isAdmin: defaultMembership?.isAdmin ?? user.isAdmin,  // bypass if no active row
  isProvider: defaultMembership?.isProvider ?? user.isProvider,
}

// fixed:
const defaultMembership = await membershipRepo.findOne({
  where: { userId: user.id, orgId: user.orgId, deactivatedAt: IsNull() },
})
if (defaultMembership == null) {
  return null   // no active default membership → 401 in principal middleware
}
return {
  orgId: defaultOrg.id,
  ...
  isAdmin: defaultMembership.isAdmin,
  isProvider: defaultMembership.isProvider,
}
```

---

### Fix 2 — TOCTOU race in `userOrgMembershipController.remove`

**File:** [`apps/api/src/controllers/userOrgMembershipController.ts`](apps/api/src/controllers/userOrgMembershipController.ts)

Wrap the count-check and deactivation in a single transaction:

```typescript
// current (two separate DB ops, no transaction):
const activeCount = await dataSource.getRepository(UserOrgMembership).count(...)
if (activeCount <= 1) { sendProblem(...409...); return }
row.deactivatedAt = new Date()
await dataSource.getRepository(UserOrgMembership).save(row)

// fixed:
await dataSource.transaction(async (em) => {
  const activeCount = await em.getRepository(UserOrgMembership).count(...)
  if (activeCount <= 1) {
    sendProblem(...409...)
    return   // throw instead, then catch outside
  }
  row.deactivatedAt = new Date()
  await em.getRepository(UserOrgMembership).save(row)
})
```

Since `sendProblem` + `return` inside a transaction callback can't break out of the outer function, introduce a small sentinel class (`class LastMembershipError extends Error {}`) thrown inside the transaction and caught outside to send the 409 response.

---

## Significant / Behavioral

### Fix 3 — Clear stale `session.activeOrgId` on fallback in principal middleware

**File:** [`apps/api/src/middleware/principal.ts`](apps/api/src/middleware/principal.ts)

After `resolveHomeOrgForUser` returns, if `session.activeOrgId` was set but the resolved `home.orgId` doesn't match it (because the active-org membership was invalid and fell back), clear the session field. Import `setSessionActiveOrgId` from the service:

```typescript
import {
  resolveHomeOrgForUser,
  sessionActiveOrgId,
  setSessionActiveOrgId, // add
} from "../services/users/UserOrgMembershipService";

// after the home != null check:
const requestedActiveOrgId = sessionActiveOrgId(req);
if (requestedActiveOrgId != null && requestedActiveOrgId !== home.orgId) {
  setSessionActiveOrgId(req, null);
  // best-effort save; don't await in the hot path
  void req.session.save?.();
}
```

---

### Fix 4 — `resolvePostLoginNextUrl` must reject zero-membership users

**File:** [`apps/api/src/services/users/UserOrgMembershipService.ts`](apps/api/src/services/users/UserOrgMembershipService.ts)

Export a typed error and throw it instead of silently returning `nextUrl`:

```typescript
export class NoActiveMembershipsError extends Error {
  constructor() {
    super("User has no active org memberships");
  }
}

// in resolvePostLoginNextUrl:
if (memberships.length === 0) {
  throw new NoActiveMembershipsError();
}
```

Catch it in both call sites in [`apps/api/src/routes/auth.ts`](apps/api/src/routes/auth.ts) (the OTP path and the OAuth callback path) the same way `UserNotProvisionedError` is caught, redirecting with `auth_error=not_provisioned`.

---

### Fix 5 — `MEMBERSHIP_ADDED` vs `MEMBERSHIP_UPDATED` for re-activations

**File:** [`apps/api/src/controllers/userOrgMembershipController.ts`](apps/api/src/controllers/userOrgMembershipController.ts)

Track whether a new row was created vs. an existing one re-activated, then emit the correct action:

```typescript
const isReactivation = existing != null
// ... save row ...
await auditW(req).log({
  action: isReactivation ? 'MEMBERSHIP_UPDATED' : 'MEMBERSHIP_ADDED',
  ...
  details: { ..., reactivated: isReactivation || undefined },
})
```

---

### Fix 6 — Impersonation: preserve distinct `target_org_missing` reason

**File:** [`apps/api/src/middleware/impersonation.ts`](apps/api/src/middleware/impersonation.ts)

`resolveHomeOrgForUser` returns `null` for both a null org and a deactivated org. Before calling it, check the case that was previously distinct:

```typescript
// target.org is loaded via relations: ['org']
if (target.org == null) {
  await terminateImpersonation(dataSource, req, p, aid, 'target_org_missing')
  clearActingAs(req, () => next()); return
}
const home = await resolveHomeOrgForUser(dataSource, target, undefined)
if (home == null) {
  await terminateImpersonation(dataSource, req, p, aid, 'target_org_deactivated')
  ...
}
```

Also change the operator-on-operator check to use `home.isAdmin` (the membership-resolved flag) for consistency with the rest of the function:

```typescript
// current:  if (home.orgType === PLATFORM_ORG_TYPE_CODE && target.isAdmin)
// fixed:    if (home.orgType === PLATFORM_ORG_TYPE_CODE && home.isAdmin)
```

---

### Fix 7 — SPA: await session refetch before navigating in `SelectOrgPage`

**File:** [`apps/web/src/hooks/useMyOrgs.ts`](apps/web/src/hooks/useMyOrgs.ts)

`invalidateQueries` schedules a background refetch but does not await its completion. Change to `refetchQueries` so the caller knows the new `needsOrgSelection` value is in the cache before navigation:

```typescript
onSuccess: async () => {
  await qc.refetchQueries({ queryKey: ['session'] })
  await qc.invalidateQueries({ queryKey: ['featureAccess'] })
  await qc.invalidateQueries({ queryKey: ['myOrgs'] })
},
```

`featureAccess` and `myOrgs` can remain invalidations (stale-while-revalidate is fine for those; only the session gate is critical for the redirect guard).

---

## Minor / Design

### Fix 8 — Wrong HTTP status for role-change-in-non-default-context

**File:** [`apps/api/src/controllers/userController.ts`](apps/api/src/controllers/userController.ts)

Change `409` to `422`:

```typescript
sendProblem(
  res,
  422,
  PROBLEM_TYPES.badRequest,
  "Unprocessable",
  "isAdmin/isProvider edits in a non-default org context must use PATCH /api/users/:slug/memberships/:orgSlug",
);
```

---

### Fix 9 — Slug max-length inconsistency in `setActiveOrgRequestSchema`

**File:** [`packages/types/src/schemas/userOrgMemberships.ts`](packages/types/src/schemas/userOrgMemberships.ts)

```typescript
// current: z.string().min(1).max(64)
// fixed:   z.string().min(1).max(24)
```

---

### Fix 10 — Asymmetric audit details in `ACTIVE_ORG_CHANGED`

**File:** [`apps/api/src/controllers/meController.ts`](apps/api/src/controllers/meController.ts)

Capture both old and new org as slugs (already have `org.slug` for the new one; look up the previous slug from `p.orgSlug` which is set by principal middleware):

```typescript
details: {
  fromOrgId: previousOrgId,
  fromOrgSlug: p.orgSlug,      // already on principal
  toOrgId: org.id,
  toOrgSlug: org.slug,
},
```

---

### Fix 11 — Remove dead `syncDefaultMembershipFromUser` export

**File:** [`apps/api/src/services/users/UserOrgMembershipService.ts`](apps/api/src/services/users/UserOrgMembershipService.ts)

Delete the `syncDefaultMembershipFromUser` function entirely. `syncMembershipFlagsForOrg` covers the same cases and is the one actually called.

---

### Fix 12 — Add `(user_id, deactivated_at)` index to migration

**File:** [`apps/api/src/migrations/1745644800011-UserOrgMembership.ts`](apps/api/src/migrations/1745644800011-UserOrgMembership.ts)

Add a second key to the `CREATE TABLE` statement (and a corresponding `DROP INDEX` in `down`):

```sql
KEY `IX_user_org_membership_user_active` (`user_id`, `deactivated_at`),
```

This covers `listActiveMembershipsForUser` which runs on every authenticated request via `computeNeedsOrgSelection`. The current PK `(user_id, org_id)` does not filter on `deactivated_at`.

---

## Phase 1 — No issues

The Phase 1 (holding context + `represents_practice_business`) implementation is clean:

- Cycle guard is correctly `create`-only — `patchBySlug` only allows `isHipaaBa` and `metadata` changes; `context`/`sourceOrgId`/`targetOrgId` are not patchable, so a cycle cannot be introduced via PATCH.
- `MAX_HIERARCHICAL_DEPTH = 5` is correct per plan.
- `holding` context code `7` correctly skips reserved codes `4` and `5`.
- Lineage breadcrumb and `OrgOverviewPanel` are operator-only admin surfaces that correctly use the `requireOperator`-gated `/api/org-relationships` endpoint.

---

## Phase 2 — Three minor issues

### P2-Fix 1 — `authDomainMembershipController.patch` loads org without deactivation check

**File:** [`apps/api/src/controllers/authDomainMembershipController.ts`](apps/api/src/controllers/authDomainMembershipController.ts)

```typescript
// current:
const org = await dataSource.getRepository(Org).findOne({ where: { slug: orgSlugParsed } })

// fixed:
const org = await dataSource.getRepository(Org).findOne({
  where: { slug: orgSlugParsed, deactivatedAt: IsNull() },
})
```

Without the guard, JIT flag patches can be applied to a membership whose org has been deactivated, silently leaving stale active-looking membership state.

---

### P2-Fix 2 — `authDomainMembershipController.patch` uses 409 for `OwnerMembershipImmutableError`

**File:** [`apps/api/src/controllers/authDomainMembershipController.ts`](apps/api/src/controllers/authDomainMembershipController.ts)

Same category as Phase 3 Fix 8. Change `409` to `422`:

```typescript
// current:  sendProblem(res, 409, PROBLEM_TYPES.conflict, ...)
// fixed:    sendProblem(res, 422, PROBLEM_TYPES.badRequest, ...)
```

The owner's JIT flags are immutable via this endpoint by design; the rejection is a semantic business rule, not a state conflict.

---

### P2-Fix 3 — `syncOwnerMembershipJitFlags` clobbers co-tenant primary on JIT re-enable

**File:** [`apps/api/src/services/authDomains/AuthDomainMembershipService.ts`](apps/api/src/services/authDomains/AuthDomainMembershipService.ts)

When `auth_domain.allowJitProvisioning` is toggled off and then back on, `syncOwnerMembershipJitFlags` unconditionally calls `clearPrimaryForJit` (clearing any co-tenant primary) and sets the owner as primary. If an admin had designated a co-tenant as `isPrimaryForJit = true` before the toggle, their designation is silently erased.

Fix: only make the owner primary if no co-tenant currently holds `isPrimaryForJit = true`:

```typescript
if (allowJitProvisioning) {
  // check if any co-tenant is already primary before overwriting
  const existingPrimary = await em.getRepository(AuthDomainOrgMembership).findOne({
    where: { authDomainId, isPrimaryForJit: true },
  })
  if (existingPrimary == null) {
    // no primary set — make owner the default primary
    owner.isPrimaryForJit = true
  }
  // always restore owner's jitEnabled regardless
}
```

---

## Files changed summary

| File | Fixes |
|---|---|
| `apps/api/src/services/users/UserOrgMembershipService.ts` | 1, 4, 11 |
| `apps/api/src/controllers/userOrgMembershipController.ts` | 2, 5 |
| `apps/api/src/middleware/principal.ts` | 3 |
| `apps/api/src/routes/auth.ts` | 4 (catch site) |
| `apps/api/src/middleware/impersonation.ts` | 6 |
| `apps/web/src/hooks/useMyOrgs.ts` | 7 |
| `apps/api/src/controllers/userController.ts` | 8 |
| `packages/types/src/schemas/userOrgMemberships.ts` | 9 |
| `apps/api/src/controllers/meController.ts` | 10 |
| `apps/api/src/migrations/1745644800011-UserOrgMembership.ts` | 12 |
| `apps/api/src/controllers/authDomainMembershipController.ts` | P2-1, P2-2 |
| `apps/api/src/services/authDomains/AuthDomainMembershipService.ts` | P2-3 |
