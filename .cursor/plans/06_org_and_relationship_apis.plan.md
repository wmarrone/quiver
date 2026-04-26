---
name: Organization and Relationship APIs
overview: Platform-admin CRUD endpoints for orgs and org_relationships, with slug generation, soft-delete via deactivated_at, and audit-log entries on every mutation. Built on the middleware from Plan 05.
todos:
  - id: org-controller
    content: Implement /api/orgs CRUD with platform-admin guard, soft-delete, slug generation, and audit hooks
    status: completed
  - id: org-relationship-controller
    content: Implement /api/org-relationships CRUD with uniqueness constraint and audit hooks
    status: completed
  - id: audit-integration
    content: Wire AuditLogWriter for ORG_CREATED, ORG_UPDATED, ORG_DEACTIVATED, RELATIONSHIP_CREATED, RELATIONSHIP_DELETED
    status: completed
  - id: crud-tests
    content: Integration tests covering platform-admin gate, uniqueness, soft-delete behavior, and audit row creation
    status: completed
isProject: false
---

# Organization and Relationship APIs

## Source of truth

This plan implements the following sections of [01_principals_and_auth_plan_c6d09f92.plan.md](.cursor/plans/01_principals_and_auth_plan_c6d09f92.plan.md):

- Section 4.2 — `/api/orgs` endpoint surface
- Section 4.3 — `/api/org-relationships` endpoint surface
- Section 7.2 — Audit hooks on every mutation

## Scope

- `POST /api/orgs`, `GET /api/orgs`, `GET /api/orgs/:slug`, `PATCH /api/orgs/:slug`, `DELETE /api/orgs/:slug` (soft delete sets `deactivated_at`).
- `POST /api/org-relationships`, `GET /api/org-relationships?source=&target=&context=`, `DELETE /api/org-relationships/:id` (hard delete is allowed for relationships per Plan 01 §1.3 — no soft-delete column on this table).
- All endpoints behind `requirePlatformAdmin` from Plan 05 (which is `requireOrgType(SOFTWARE) + requireAdmin`).
- Validation:
  - `org.type` must be a known code from `ORG_TYPES` (Plan 02).
  - `org_relationship.context` must be a known code from `RELATIONSHIP_CONTEXTS` (Plan 02).
  - `(source_org_id, target_org_id, context)` triple is unique (DB constraint + 409 response).
  - Reject self-relationship (`source = target`).
- Slug auto-populated on create if not provided (Plan 02 helper).
- Every mutation emits an audit entry via `req.audit.log(...)`.

## Out of scope

- Auth domain CRUD — Plan 07.
- User and Location CRUD — Plan 08.
- The `OrgRelationship` graph traversal logic — Plan 05 (`CrossOrgAccessResolver`).

## Implementation steps

1. **Org controller** (`apps/api/src/controllers/orgController.ts`):
   - `list`, `get`, `create`, `update`, `deactivate`. List supports filters: `type`, `includeDeactivated`.
   - `deactivate` sets `deactivated_at = now()`; reactivation is a separate `PATCH` that nulls the field (platform-admin only, audited).
2. **Relationship controller** (`apps/api/src/controllers/orgRelationshipController.ts`):
   - `list`, `create`, `delete`.
   - Composite uniqueness check before insert; rely on DB constraint for race-safety.
3. **Routes** in `apps/api/src/routes/orgs.ts` and `routes/orgRelationships.ts`.
4. **Audit hooks** wired in each handler — emit before returning (sync write per Plan 05).
5. **Validation** with Zod (or your existing validator) — schemas live in `apps/api/src/schemas/orgs.ts`, exported so Plan 09 can re-use them via `packages/types`.
6. **Tests** — see Tests section.

## Files touched

Created:

- `apps/api/src/controllers/orgController.ts`
- `apps/api/src/controllers/orgRelationshipController.ts`
- `apps/api/src/routes/orgs.ts`
- `apps/api/src/routes/orgRelationships.ts`
- `apps/api/src/schemas/orgs.ts`
- `apps/api/src/schemas/orgRelationships.ts`
- `apps/api/src/__tests__/orgs/*.test.ts`
- `apps/api/src/__tests__/orgRelationships/*.test.ts`

Modified:

- `apps/api/src/app.ts` (mount routers)
- `packages/types/src/index.ts` (export request/response shapes)

## Tests

- **Platform-admin gate:** non-platform-admin → 403 with audit `ACCESS_DENIED`.
- **Org create:** valid → 201 with slug; duplicate slug → 409.
- **Org update:** PATCH with partial body → 200; unknown slug → 404.
- **Org deactivate:** sets `deactivated_at`; subsequent GET still returns when `includeDeactivated=true`, otherwise 404.
- **Relationship create:** valid context → 201; self-relationship → 400; duplicate triple → 409.
- **Relationship delete:** hard-deletes, audit `RELATIONSHIP_DELETED` written.
- **Audit:** every mutation writes exactly one audit row with the right `entity_type`, `entity_id`, `actor_user_id`, `effective_org_id`.
