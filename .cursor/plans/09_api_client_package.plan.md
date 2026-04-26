---
name: API Client Package
overview: Typed REST wrapper at packages/api-client covering every endpoint shipped by Plans 04, 06, 07, 08. Re-exports types from packages/types, handles RFC 7807 problem JSON, and is consumed by the web app and (later) the Chrome extension.
todos:
  - id: api-client-bootstrap
    content: Scaffold packages/api-client (TypeScript, Turborepo workspace, fetch-based, framework-agnostic)
    status: completed
  - id: auth-client-methods
    content: Implement initiate, callback, refresh, logout, and session methods
    status: completed
  - id: org-and-relationship-client
    content: Implement org and org-relationship CRUD methods
    status: completed
  - id: auth-domain-client
    content: Implement auth-domain CRUD methods plus the verify endpoint
    status: completed
  - id: user-and-location-client
    content: Implement user and location CRUD methods with optional X-Org-Context header
    status: completed
  - id: error-envelope-handling
    content: Parse RFC 7807 problem JSON into a typed ApiError class with type/title/detail/status fields
    status: completed
isProject: false
---

# API Client Package

## Source of truth

This plan implements the following sections of [01_principals_and_auth_plan_c6d09f92.plan.md](.cursor/plans/01_principals_and_auth_plan_c6d09f92.plan.md):

- Section 8 — Shared Packages (`packages/api-client`, `packages/types`)
- Sections 4.1–4.6 — REST endpoint surface (each method here corresponds to one endpoint)

## Scope

- New Turborepo package `packages/api-client`:
  - Pure TypeScript, no React-specific bindings (so the Chrome extension can use it later).
  - Uses `fetch` (with optional injectable `fetch` for SSR or testing).
  - Reads base URL from constructor config.
  - Sends cookies (`credentials: 'include'`) on all auth-related requests.
  - Optional per-call `X-Org-Context` header.
- Module structure:
  - `client.ts` — `ApiClient` class, common request method, error parsing.
  - `errors.ts` — `ApiError` class implementing the RFC 7807 problem JSON shape.
  - `auth.ts` — `initiate`, `callback` (called by the SPA only when handling the redirect bounce, not the OIDC callback itself), `refresh`, `logout`, `session`.
  - `orgs.ts`, `orgRelationships.ts`, `authDomains.ts`, `users.ts`, `locations.ts` — CRUD methods returning the typed shapes from `packages/types`.
- `packages/api-client` re-exports request/response types from `packages/types` so consumers import everything from one place.
- Minimal runtime — no axios, no react-query bindings. Consumers can wrap with their tool of choice in Plans 10–12.

## Out of scope

- Any UI code — Plans 10, 11, 12.
- Auto-generated clients from an OpenAPI spec — out of scope for v1; we hand-roll for clarity.
- Token storage — sessions are cookie-based; the client is stateless.

## Implementation steps

1. **Scaffold package** with Turborepo conventions: `package.json` (`type: module`, `exports`), `tsconfig.json` extending root base, declared as a workspace.
2. **`ApiClient` core**:
   - Constructor takes `{ baseUrl, fetch?, defaultHeaders? }`.
   - `request<T>(method, path, { body, query, headers })` returns `Promise<T>`.
   - On non-2xx, parses problem JSON if `Content-Type: application/problem+json`; otherwise wraps body in a generic `ApiError`.
   - Always sends `credentials: 'include'`.
3. **`ApiError`** with fields `{ type, title, status, detail, instance }` plus `cause`.
4. **Auth client** methods 1:1 with Plan 04 endpoints, plus a `currentSession(): Promise<Principal | null>` convenience that swallows 401 to `null`.
5. **Org & relationship client** methods 1:1 with Plan 06 endpoints.
6. **Auth-domain client** methods 1:1 with Plan 07 endpoints, including `verify(slug)` and `reconcile()` (gated; SPA may not call this).
7. **User & location client** methods 1:1 with Plan 08 endpoints; accept optional `xOrgContext` parameter that maps to the `X-Org-Context` header.
8. **Type re-exports** — `export * from '@quiver/types'` (or whatever the workspace name resolves to).
9. **Tests** with `msw` to mock the API surface; one happy-path test per method, one error-envelope test per error class.

## Files touched

Created:

- `packages/api-client/package.json`
- `packages/api-client/tsconfig.json`
- `packages/api-client/src/index.ts`
- `packages/api-client/src/client.ts`
- `packages/api-client/src/errors.ts`
- `packages/api-client/src/auth.ts`
- `packages/api-client/src/orgs.ts`
- `packages/api-client/src/orgRelationships.ts`
- `packages/api-client/src/authDomains.ts`
- `packages/api-client/src/users.ts`
- `packages/api-client/src/locations.ts`
- `packages/api-client/src/__tests__/*.test.ts`

Modified:

- Root `package.json` (add workspace if needed)
- Root `tsconfig.base.json` (path mapping)

## Tests

- **`request`:** sends correct method/path/body, includes credentials, parses JSON.
- **Problem JSON:** server returns `application/problem+json` 422 → `ApiError` thrown with `status=422`, `type`, `detail` populated.
- **Per method:** assert URL, query string, headers (especially `X-Org-Context` when provided), body shape match the endpoint specs in Plans 04, 06, 07, 08.
- **`currentSession`:** 200 returns principal; 401 returns `null`; other errors propagate.
