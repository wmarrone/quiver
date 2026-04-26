---
name: User and Location APIs
overview: Org-admin (and platform-admin) CRUD endpoints for users and locations. Pre-provisions users without creating a Cognito record (created on first SSO login), validates email against org's verified auth_domains, and audits everything.
todos:
  - id: user-controller
    content: Implement /api/users CRUD with org-admin guard, soft-delete, and audit hooks
    status: in_progress
  - id: location-controller
    content: Implement /api/locations CRUD with org-admin guard and audit hooks
    status: pending
  - id: domain-match-validation
    content: On user create or email update, reject emails whose domain is not in the org's active auth_domains
    status: pending
  - id: org-admin-scoping
    content: Enforce that org admins only see their own org while platform admins can act on any org via X-Org-Context
    status: pending
  - id: crud-tests
    content: Integration tests covering domain validation, scoping, soft-delete, and platform-admin override
    status: pending
isProject: false
---

# User and Location APIs

## Source of truth

This plan implements the following sections of [01_principals_and_auth_plan_c6d09f92.plan.md](.cursor/plans/01_principals_and_auth_plan_c6d09f92.plan.md):

- Section 4.5 — `/api/users` endpoint surface
- Section 4.6 — `/api/locations` endpoint surface
- Section 7.2 — Audit hooks on every mutation

## Scope

- `/api/users` endpoints scoped to `principal.effectiveOrgId`:
  - `POST /api/users { email, role_flags, location_ids[] }` → pre-provisions a user row. Cognito user is **not** created here — that happens on first federated/native login when `cognito_sub` is linked (Plan 04).
  - `GET /api/users` → list (filterable by `is_admin`, `deactivated`, `location_id`).
  - `GET /api/users/:id` → read.
  - `PATCH /api/users/:id` → update; cannot change `cognito_sub` via API.
  - `DELETE /api/users/:id` → soft-delete (sets `deactivated_at`).
- `/api/locations` endpoints scoped to `principal.effectiveOrgId`:
  - `POST`, `GET`, `GET /:id`, `PATCH`, `DELETE` (soft-delete).
  - `type` is `physical` or `virtual` (from `LocationType` in Plan 02).
- Authorization:
  - `requireAdmin` (within-org admin OR platform admin via `X-Org-Context`).
  - All operations are scoped to `principal.effectiveOrgId` — controllers must add a `WHERE org_id = ?` to every query and reject inserts that try to set a different `org_id`.
- Domain-match validation on user create/update:
  - Extract domain from `email`.
  - Query `auth_domain` rows for the user's `org_id` where `sync_status = 'active'`.
  - If domain is not in the active set, reject with 422 `domain_not_allowed`.
  - Exception: platform admins (org type SOFTWARE) can be created with any domain (Plan 01 §3.1 allows this).
- Audit on every mutation (`USER_CREATED`, `USER_UPDATED`, `USER_DEACTIVATED`, `LOCATION_*`).

## Out of scope

- Cognito user creation — that happens implicitly on first login (Plan 04).
- Email-based invitation flow with one-time link — deferred per Plan 01 §10 item 10. This plan creates the user row only.
- The auth-domain CRUD itself — Plan 07.

## Implementation steps

1. **Schemas** in `apps/api/src/schemas/users.ts` and `schemas/locations.ts`. Include `email` (lowercased, trimmed, RFC 5322 validated), `is_admin` boolean, `location_ids` array.
2. **`UserController`** with all five operations.
3. **`LocationController`** with all five operations.
4. **Domain-match service** `apps/api/src/services/users/DomainMatchValidator.ts`:
   - `assertEmailMatchesOrgAuthDomain(orgId, email)` throws `DomainNotAllowedError` if no active auth domain matches.
   - Skips check when target org type is SOFTWARE (platform org) — special-cased in the validator.
5. **Org-scoping middleware/helper**:
   - All controllers consume `principal.effectiveOrgId` for both read-side filters and write-side `org_id` assignment.
   - Any payload field attempting to set `org_id` to anything other than `effectiveOrgId` is rejected (400).
6. **Soft-delete behavior**:
   - User: `deactivated_at = now()`. Active sessions are not auto-revoked here (the principal middleware in Plan 05 already 401s deactivated users on next request).
   - Location: `deactivated_at = now()`. Existing user-to-location FK rows are not cascaded; the `users_locations` join table is filtered on read by `location.deactivated_at IS NULL` (or the join is left-joined and nulls are filtered application-side).
7. **Audit** — emit on each mutation; `details` includes the changed field names but never the email's local part if redaction is required for PHI compliance (Plan 01 §7.2 says "limited PHI" — emails are PII but not PHI; we keep them in audit details).
8. **Tests** — see Tests section.

## Files touched

Created:

- `apps/api/src/controllers/userController.ts`
- `apps/api/src/controllers/locationController.ts`
- `apps/api/src/routes/users.ts`
- `apps/api/src/routes/locations.ts`
- `apps/api/src/schemas/users.ts`
- `apps/api/src/schemas/locations.ts`
- `apps/api/src/services/users/DomainMatchValidator.ts`
- `apps/api/src/__tests__/users/*.test.ts`
- `apps/api/src/__tests__/locations/*.test.ts`

Modified:

- `apps/api/src/app.ts` (mount routers)
- `packages/types/src/index.ts` (request/response shapes)

## Tests

- **Org-admin scoping:**
  - Org admin in org A creates user → 201, `org_id` = A.
  - Org admin in org A tries to create user with `org_id` = B → 400 (or silently coerced — match Plan 01's controller stance, which is reject).
  - Platform admin with `X-Org-Context: B` creates user → 201, `org_id` = B.
- **Domain match:**
  - Email `alice@acme.com` in org with `acme.com` active auth domain → 201.
  - Email `alice@evil.com` in org with only `acme.com` → 422.
  - Platform user (SOFTWARE org) with arbitrary email → 201.
- **Soft delete:** deactivated user invisible from default list; visible with `?includeDeactivated=true`.
- **Locations:** create with `type=physical|virtual` only; other values rejected.
- **Audit:** every mutation writes one audit row with right `entity_type` and `entity_id`.
