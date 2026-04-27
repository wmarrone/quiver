# ADR: OIDC login flow (Plan 04)

## Status

Accepted — documents the implementation as of Plan-01 remediation.

## Context

Plan 04 originally described Passport-driven `/auth/initiate` and `/auth/callback` using registered OIDC strategies. The codebase registers Passport strategies in `registerPassportStrategies.ts` but the HTTP surface for browser OAuth uses **hand-rolled** handlers in `apps/api/src/routes/auth.ts`:

- `POST /auth/initiate` resolves the auth domain, builds Cognito authorize URLs, and signs OAuth `state` (no `passport.authenticate`).
- `GET /auth/callback` exchanges the authorization code via `tokenExchange`, verifies the ID token with `verifyCognitoIdToken`, calls `onAuthSuccess`, and establishes the Express session.

Passport remains in use for **session serialization** and optional **resource-owner password** (`passport-custom`) flows where applicable.

## Decision

Keep the **hand-rolled initiate/callback** pipeline as the supported architecture for Cognito-hosted UI + multi-domain auth routing. Passport OIDC strategy types stay registered where they support future consolidation, but productized login is defined by `routes/auth.ts` + `oauthState` + `tokenExchange` + `onAuthSuccess`.

## Consequences

- **Pros:** Explicit control over email-based auth-domain resolution, signed `state`, rate limits, and timing (`withMinDuration`) without fighting Passport callback URL wiring for every IdP.
- **Cons:** Two mental models (Passport vs hand-rolled); OIDC strategy code paths must be kept in sync if strategies are ever re-enabled for `/auth/*`.
- **Tests:** Auth behavior is validated via `__tests__/auth/auth.router.test.ts`, `auth.callback.flow.test.ts`, and integration auth tests—not solely via Passport strategy unit tests.

## Alternatives considered

1. **Full Passport `passport.authenticate('openidconnect')` for `/auth/initiate` and `/auth/callback`** — deferred; would require reconciling per–auth-domain issuer/client metadata with Passport’s static strategy model or dynamic strategy registration.

## References

- `apps/api/src/routes/auth.ts`
- `apps/api/src/services/auth/registerPassportStrategies.ts`
- `.cursor/plans/01_principals_and_auth_plan_c6d09f92.plan.md` (Plan 04 alignment)
