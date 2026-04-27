# API validation (Zod) vs SOLID/DRY cleanup

The **single Zod validation system** (shared `@quiver/types` request schemas + `parseBody` / `parseQuery` in `apps/api/src/util/zodBody.ts`) supersedes the older DRY cleanup item:

- **p3-schema-primitives** (hand-rolled `isPlainObject` / `parseTrimmedString` / `forbidKeys` in `apps/api/src/schemas/`) — **not needed**; those files were removed in favor of Zod.

- **p1-patch-org-guard** (empty `PATCH` body for orgs) — addressed by `patchOrgRequestSchema` in `packages/types/src/schemas/orgs.ts` (`.refine` requiring at least one key).

The remaining SOLID/DRY tasks (audit unification, `clientIp` helper, principal helpers, etc.) are unchanged by this work.

When changing request shapes, update **`packages/types/src/schemas/*`** and rely on the built `dist/` for consumers, or run `pnpm --filter @quiver/types build` before API tests in a clean checkout.
