---
name: Authentication Flow and Session
overview: Implement the /auth/* Express endpoints, Passport.js strategies, Aurora-backed session store, hardened session cookies, and rate limiting / timing-uniform responses on /auth/initiate. Consumes Plan 03 services.
todos:
  - id: auth-routes
    content: Implement /auth/initiate, /auth/callback, /auth/token, /auth/logout, /auth/session Express routes
    status: completed
  - id: passport-strategies
    content: Wire passport-openidconnect for OIDC/SAML IdPs and passport-custom for Cognito-native flows
    status: completed
  - id: session-store
    content: Aurora-backed session store with HttpOnly Secure SameSite=Lax cookies and refresh-token rotation
    status: completed
  - id: auth-initiate-hardening
    content: Rate limiting and constant-time response envelope on /auth/initiate so user existence is not observable
    status: completed
  - id: cognito-sub-linking
    content: Link cognito_sub on first successful federated login and reject deactivated users
    status: completed
  - id: auth-flow-tests
    content: Integration tests covering each auth endpoint, both happy path and timing/rate-limit assertions
    status: completed
isProject: false
---

# Authentication Flow and Session

## Source of truth

This plan implements the following sections of [01_principals_and_auth_plan_c6d09f92.plan.md](.cursor/plans/01_principals_and_auth_plan_c6d09f92.plan.md):

- Section 2.1 — Cognito topology (single user pool, AWS Managed Login, app clients per surface)
- Section 2.2 — Sign-in flow (email-first domain routing → IdP redirect)
- Section 2.3 — Express integration (Passport, session, ECS task role)
- Section 2.4 — Logout / token refresh
- Section 2.5 — Auth surface hardening (rate limiting, timing uniformity)
- Section 4.1 — `/auth/*` endpoint surface
- Section 7.3 — Cookie attributes (`HttpOnly`, `Secure`, `SameSite=Lax`)

## Scope

- Express router under `/auth`:
  - `POST /auth/initiate { email }` → looks up `auth_domain` by `email`'s domain, returns `{ redirectUrl }` for the matching IdP. Constant-time response shape regardless of whether the email matches anything.
  - `GET /auth/callback` → handles OIDC/SAML callback, exchanges code for tokens, verifies ID token (Plan 03 `tokenVerifier`), upserts/links `user.cognito_sub`, creates session, redirects to `next` URL.
  - `POST /auth/token/refresh` → rotates session if refresh token still valid (uses Cognito `InitiateAuth` with `REFRESH_TOKEN_AUTH`).
  - `POST /auth/logout` → destroys session, calls Cognito `RevokeToken`, clears cookies.
  - `GET /auth/session` → returns the current `principal` shape (or 401). Used by the SPA for hydration.
- Passport setup:
  - `passport-openidconnect` strategy registered dynamically once per OIDC `auth_domain` (configured at boot via `CognitoProvisioningService.listIdentityProviders()` for label/issuer info).
  - `passport-custom` strategy for Cognito-native (USER_PASSWORD_AUTH), since AWS Managed Login also handles native credentials.
  - Strategy verify callbacks land in a single `onAuthSuccess(profile)` that performs `cognito_sub` linking.
- Session store: TypeORM session entity backed by Aurora (`express-session` + `typeorm-store` adapter, or a thin custom store). Session secret loaded via Plan 03 `SecretsLoader` at boot.
- Cookie config: `HttpOnly: true`, `Secure: true`, `SameSite: 'lax'`, `path: '/'`, name `quiver.sid`. Domain set to the parent zone for SPA / API co-domain.
- Hardening on `/auth/initiate`:
  - Per-IP and per-email rate limit (`express-rate-limit` w/ Redis or in-memory backend; fallback to in-memory with documented loss on task restart for v1).
  - Constant ~150ms response time floor — pad with `setTimeout` if processing finished earlier.
  - Response envelope identical for hits and misses (always 200 with `{ redirectUrl: string | null }`).

## Out of scope

- Cognito IdP CRUD — Plan 03.
- Auth-domain CRUD HTTP endpoints (which trigger Cognito sync) — Plan 07.
- Authorization decisions per request (`req.principal` middleware) — Plan 05.
- Session storage migration if we later switch to Redis — left as a note in Plan 01 §10 ADR.

## Implementation steps

1. **Add deps**: `passport`, `passport-openidconnect`, `passport-custom`, `express-session`, `cookie-parser`, `express-rate-limit`, and a session-store adapter for TypeORM.
2. **Bootstrap session store**: create `Session` entity (id, sid, expiresAt, data JSON) and migration; register `express-session` with the store, secret from `SecretsLoader`, cookie options as above.
3. **Build auth router** in `apps/api/src/routes/auth.ts`. Mount at `/auth` in the app entrypoint.
4. **Domain-routing service**: `AuthDomainResolver.resolveByEmail(email)` returns `{ authDomain, redirectUrl }` or `null`. Used by `/auth/initiate`.
5. **OIDC redirect builder**: composes the Cognito Managed Login URL (`https://auth.<brand>.com/oauth2/authorize?...&identity_provider=<providerName>`) for the matching IdP.
6. **Callback handler**:
   - Exchanges `code` for `id_token` + `access_token` + `refresh_token` via Cognito token endpoint.
   - Verifies ID token with Plan 03 `tokenVerifier`.
   - Upserts `User` row by `email` if no `cognito_sub` is set yet, sets `cognito_sub`, audits the link event.
   - Rejects if `user.deactivated_at IS NOT NULL`.
   - Establishes session, redirects to safe `next` URL (allowlisted domains only).
7. **Refresh handler**: calls Cognito `InitiateAuth` with `REFRESH_TOKEN_AUTH`, rotates session, returns the new expiry.
8. **Logout handler**: calls Cognito `RevokeToken` for the refresh token, destroys the session, clears the cookie.
9. **Hardening**:
   - Wrap `/auth/initiate` with rate limiter middleware (5 attempts / 60s / IP, 10 / 60s / email lowercased + hashed).
   - Add `withMinDuration(150ms)` middleware on `/auth/initiate` to pad fast paths.
   - Always return `200 { redirectUrl: null | string }` — never 404 / 401 / 422 from this endpoint.
10. **Audit**: log `LOGIN_SUCCESS`, `LOGIN_FAILURE`, `LOGOUT`, `COGNITO_SUB_LINKED` via Plan 05's audit writer (this plan calls it; the writer itself is Plan 05).

## Files touched

Created:

- `apps/api/src/routes/auth.ts`
- `apps/api/src/services/auth/AuthDomainResolver.ts`
- `apps/api/src/services/auth/onAuthSuccess.ts`
- `apps/api/src/services/auth/tokenExchange.ts`
- `apps/api/src/middleware/withMinDuration.ts`
- `apps/api/src/middleware/authRateLimit.ts`
- `apps/api/src/entities/Session.ts`
- `apps/api/src/migrations/<timestamp>-AddSession.ts`
- `apps/api/src/__tests__/auth/*.test.ts`

Modified:

- `apps/api/src/app.ts` (mount router, configure session middleware, configure passport)
- `apps/api/package.json`

## Tests

- **`/auth/initiate`:**
  - Valid known domain → returns `{ redirectUrl: '<managed-login-url>' }`.
  - Unknown domain → returns `{ redirectUrl: null }` with same shape.
  - Rate limit kicks in after threshold and returns `{ redirectUrl: null }` (still 200, no info leak).
  - Response time delta between hit and miss is < 50ms across 100 trials.
- **`/auth/callback`:**
  - Valid code → session created, `cognito_sub` linked, redirects to safe `next`.
  - Deactivated user → rejected with audit `LOGIN_REJECTED_DEACTIVATED`.
  - Invalid `next` (off-allowlist) → rejected.
- **`/auth/logout`:** destroys session, calls `RevokeToken` (mocked).
- **`/auth/session`:** returns `principal` when authenticated, 401 otherwise.
- **Cookie attributes:** assert `HttpOnly`, `Secure`, `SameSite=Lax` on every Set-Cookie.
