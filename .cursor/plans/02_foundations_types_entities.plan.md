---
name: Foundations - Shared Types, Entities, Migrations
overview: Establish the shared TypeScript constants and TypeORM entities for the seven core identity tables (org, org_relationship, auth_domain, user, location, audit_log) plus initial expand-only migrations. No HTTP layer, no AWS calls.
todos:
  - id: shared-types
    content: Build packages/types with ORG_TYPES, RELATIONSHIP_CONTEXTS, HIERARCHICAL_CONTEXTS, LocationType, and slug helper
    status: completed
  - id: entity-definitions
    content: Define TypeORM entities for org, org_relationship, auth_domain, user, location, audit_log in apps/api
    status: completed
  - id: initial-migrations
    content: Generate initial expand-only migrations for all seven tables with required indexes and unique constraints
    status: completed
  - id: entity-tests
    content: Unit tests for slug generation, soft-delete behavior, unique constraint enforcement, and audit_log immutability
    status: completed
isProject: false
---

# Foundations: Shared Types, Entities, Migrations

## Source of truth

This plan implements the following sections of [01_principals_and_auth_plan_c6d09f92.plan.md](.cursor/plans/01_principals_and_auth_plan_c6d09f92.plan.md):

- Section 1 (1.1 through 1.7) — all seven entity definitions with column types, indexes, constraints
- Section 8 — shared package layout (`packages/types`, `apps/api`)
- Section 9.2 — N-1 migration safety contract (expand → migrate/backfill → contract)

Architectural decisions, data models, account/region placement, and HIPAA controls are owned by Plan 01. This plan covers only the implementation details for its scope.

## Scope

- `packages/types` — shared TypeScript module exporting:
  - `ORG_TYPES` lookup constant (`{ code, name, description, key }` per Plan 01 §1.2)
  - `RELATIONSHIP_CONTEXTS` lookup constant with `isHierarchical` flag (Plan 01 §1.3)
  - `HIERARCHICAL_CONTEXTS` set derived from above for fast checks
  - `LocationType` literal type (`'physical' | 'virtual'`)
  - `generateSlug()` helper — CSPRNG-based, lowercase alphanumeric, length 24
- `apps/api/src/entities/` — TypeORM entity classes for:
  - `Org`, `OrgRelationship`, `AuthDomain`, `User`, `Location`, `AuditLog`
- `apps/api/src/migrations/` — initial migration set:
  - One migration per table OR a single bootstrap migration creating all seven (decide based on team norm; bootstrap is simpler for a greenfield repo)
  - All migrations are expand-only — no destructive ops
  - All required indexes from Plan 01 §1.x are created in the same migration
- Entity-level unit tests using a SQLite or test-Aurora harness:
  - Slug uniqueness and format
  - Soft-delete via `deactivated_at` (entity is hidden from default queries)
  - Unique constraints (`org.slug`, `auth_domain.domain`, `user.email`, `user.cognito_sub`, `(source_org_id, target_org_id, context)`)
  - `audit_log` rejects UPDATE and DELETE at the repository layer

## Out of scope

- Any HTTP route handlers — Plans 04, 06, 07, 08
- Any AWS SDK calls — Plan 03
- Authorization middleware that consumes these entities — Plan 05
- The `audit_log` writer service that calls `INSERT` on this table — Plan 05

## Implementation steps

1. **Bootstrap `packages/types`** if it does not already exist as a Turborepo package. Add to root `tsconfig.json` references and `package.json` workspaces.
2. **Define constants** in `packages/types/src/orgTypes.ts`, `relationshipContexts.ts`, `locationType.ts`, `slug.ts`. Re-export from `index.ts`.
3. **Add slug helper** using `crypto.randomBytes` (Node) with a base32-style alphabet (`abcdefghijklmnopqrstuvwxyz0123456789`) producing exactly 24 characters.
4. **Configure TypeORM** in `apps/api` (DataSource pointing at Aurora; reads creds from Secrets Manager — actual loading lives in Plan 03, but the DataSource config uses the documented secret name).
5. **Create entity classes** one-to-one with Plan 01 §1.x tables. Use TypeORM column decorators that match the documented types exactly (`int` AUTO_INCREMENT for IDs, `tinyint` for `org.type` and `org_relationship.context`, `bigint` for `audit_log.id`, `json` for `metadata`/`details`/`provider_config`).
6. **Define indexes** with `@Index` decorators matching Plan 01 §1.x (every "Indexes:" line is implemented).
7. **Generate migrations** using `typeorm migration:generate` (or hand-written if generator output is too noisy). Verify expand-only.
8. **Add `@BeforeInsert` slug hook** on all entities except `AuditLog` (which has no slug) to auto-populate `slug` if not provided.
9. **Repository guards**: override `update()` and `delete()` on the `AuditLog` repository to throw, enforcing append-only at the code layer (DB-level enforcement is via not exposing those endpoints).
10. **Tests** — see Tests section below.

## Files touched

Created:

- `packages/types/package.json`
- `packages/types/tsconfig.json`
- `packages/types/src/index.ts`
- `packages/types/src/orgTypes.ts`
- `packages/types/src/relationshipContexts.ts`
- `packages/types/src/locationType.ts`
- `packages/types/src/slug.ts`
- `packages/types/src/__tests__/slug.test.ts`
- `apps/api/src/data-source.ts`
- `apps/api/src/entities/Org.ts`
- `apps/api/src/entities/OrgRelationship.ts`
- `apps/api/src/entities/AuthDomain.ts`
- `apps/api/src/entities/User.ts`
- `apps/api/src/entities/Location.ts`
- `apps/api/src/entities/AuditLog.ts`
- `apps/api/src/repositories/AuditLogRepository.ts` (append-only guard)
- `apps/api/src/migrations/<timestamp>-Bootstrap.ts`
- `apps/api/src/__tests__/entities/*.test.ts`

Modified:

- Root `package.json` (add workspace if needed)
- Root `tsconfig.base.json` (add path mapping if needed)

## Tests

- **Slug helper:** generates 24-char lowercase alphanumeric, 10k iterations have zero collisions, no uppercase or special chars.
- **Each entity:** can be inserted, retrieved, and soft-deleted (queries with default scope hide `deactivated_at IS NOT NULL` rows).
- **Uniqueness:** insert duplicate `org.slug`, `auth_domain.domain`, `user.email`, `user.cognito_sub`, and `(source_org_id, target_org_id, context)` triple — each must throw a constraint violation.
- **AuditLog append-only:** repository `update()` and `delete()` throw; raw `INSERT` works.
- **N-1 sanity:** migration can be applied to an empty DB and rolled back without data loss for the empty case (rollback exists but is not exercised in production).
