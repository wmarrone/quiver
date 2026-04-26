---
name: Authorization Middleware
overview: Build the per-request principal extractor, within-org permission checks, cross-org graph resolver with X-Org-Context switching, and the application-level audit_log writer service consumed by every resource API.
todos:
  - id: principal-middleware
    content: req.principal middleware that hydrates user, org, role, and effective context from the session
    status: completed
  - id: within-org-checks
    content: Helpers for is_admin and org.type checks usable as route guards
    status: completed
  - id: cross-org-resolver
    content: CrossOrgAccessResolver service that walks org_relationship and applies the policy table from Plan 01 §3
    status: completed
  - id: org-context-switching
    content: X-Org-Context header parsing with allowlist validation against the resolver
    status: completed
  - id: audit-log-writer
    content: AuditLogWriter service used by all resource controllers - structured, append-only, request-bound
    status: completed
  - id: authz-tests
    content: Unit tests for each relationship context (parent/child, partner, vendor, ba, custodian) and audit hook coverage
    status: completed
isProject: false
---

# Authorization Middleware

## Source of truth

This plan implements the following sections of [01_principals_and_auth_plan_c6d09f92.plan.md](.cursor/plans/01_principals_and_auth_plan_c6d09f92.plan.md):

- Section 3 — Authorization model (within-org, cross-org graph, context switching, policy table)
- Section 7.2 — Application-level audit log
- Section 7.4 — Application audit log vs CloudTrail boundary

## Scope

- `apps/api/src/middleware/principal.ts`:
  - Reads session, fetches `User` + `Org` rows fresh on every request (Plan 01 §3 explicitly says no caching of role bits across requests for v1).
  - Builds a `Principal` object: `{ userId, orgId, isAdmin, orgType, effectiveOrgId, effectiveOrgType, isCrossOrg }`.
  - Attaches as `req.principal`.
  - 401 if no session or deactivated.
- `apps/api/src/services/authz/withinOrg.ts`:
  - `requireAdmin`, `requirePlatformAdmin`, `requireOrgType(...types)` route guards as Express middleware factories.
  - `requireOrgType(SOFTWARE)` is the platform-admin gate (Plan 01 §3.1).
- `apps/api/src/services/authz/CrossOrgAccessResolver.ts`:
  - `resolveAccess(principalOrgId, targetOrgId): CrossOrgAccess[]` walks `org_relationship` rows in both directions.
  - Implements the policy table from Plan 01 §3.2: hierarchical (parent of, division of, location of) → full read/write; partnership → read-only on agreed surfaces; HIPAA BA → restricted; etc.
  - Returns the most permissive grant when multiple relationships exist.
- `apps/api/src/middleware/orgContext.ts`:
  - Reads `X-Org-Context` header; if present, validates that the principal has access to that org via `CrossOrgAccessResolver`.
  - Sets `principal.effectiveOrgId` accordingly. Default = principal's own org.
  - 403 with audit entry if requested context is not reachable.
- `apps/api/src/services/audit/AuditLogWriter.ts`:
  - Synchronous (in-request) or async (queued) write modes; v1 ships sync.
  - Each write captures: `actor_user_id`, `actor_org_id`, `effective_org_id`, `action`, `entity_type`, `entity_id`, `details`, `ip`, `user_agent`, `request_id`.
  - Append-only — never updates or deletes.
  - Used by every later plan's controllers.

## Out of scope

- Specific resource endpoints — Plans 06, 07, 08 consume this middleware/service.
- The `audit_log` table itself — Plan 02.
- Authentication / session establishment — Plan 04.
- AWS-level audit (CloudTrail) — handled by org-trail (Plan 00 / infra).

## Implementation steps

1. **Define `Principal` type** in `apps/api/src/types/principal.ts` and re-export from `packages/types` if useful for the API client.
2. **Implement `principal` middleware** that runs after `express-session` parsing.
3. **Implement within-org guards** as middleware factories returning `(req, res, next) => …`.
4. **Implement `CrossOrgAccessResolver`** — pure function over `org_relationship` rows. Cache per-request (memoize on `principalOrgId` for the duration of one request) but not across requests.
5. **Implement `orgContext` middleware** that runs after `principal`. If `X-Org-Context` is present, swap `principal.effectiveOrgId` to that org after authorization check.
6. **Implement `AuditLogWriter`** with a typed `log(event)` method. Wire it into Plan 04's auth router for `LOGIN_SUCCESS`/`LOGOUT` etc., and expose via `req.audit` so controllers can call `req.audit.log(...)`.
7. **Standard error envelope** — emit RFC 7807 problem JSON for 401/403 with stable `type` URIs (`/problems/auth-required`, `/problems/forbidden`, `/problems/cross-org-denied`).
8. **Audit redaction** — `details` JSON must never include passwords, tokens, or full PHI. Only IDs + the field names that changed (Plan 01 §7.2).
9. **Tests** — see Tests section.

## Files touched

Created:

- `apps/api/src/middleware/principal.ts`
- `apps/api/src/middleware/orgContext.ts`
- `apps/api/src/services/authz/withinOrg.ts`
- `apps/api/src/services/authz/CrossOrgAccessResolver.ts`
- `apps/api/src/services/audit/AuditLogWriter.ts`
- `apps/api/src/types/principal.ts`
- `apps/api/src/__tests__/authz/CrossOrgAccessResolver.test.ts`
- `apps/api/src/__tests__/middleware/principal.test.ts`
- `apps/api/src/__tests__/middleware/orgContext.test.ts`
- `apps/api/src/__tests__/audit/AuditLogWriter.test.ts`

Modified:

- `apps/api/src/app.ts` (mount middleware in correct order)

## Tests

- **`principal` middleware:** 401 without session, 401 with deactivated user, populates `req.principal` correctly otherwise.
- **`requireAdmin` / `requireOrgType`:** 403 with audit entry on denial; passes through on hit.
- **`CrossOrgAccessResolver`:**
  - Parent → child hierarchical → full grant.
  - Partner ↔ partner → read-only grant on agreed surfaces.
  - HIPAA BA → restricted scope only.
  - No relationship → empty array.
  - Multiple relationships → most permissive grant returned.
- **`orgContext`:**
  - Missing header → effective = principal's own org.
  - Allowed target → swap.
  - Disallowed target → 403 + audit `CROSS_ORG_DENIED`.
- **`AuditLogWriter`:**
  - All required fields populated.
  - `details` redaction strips known sensitive keys (`password`, `token`, `secret`, `*_secret`).
  - Append-only — repository update/delete throw.
