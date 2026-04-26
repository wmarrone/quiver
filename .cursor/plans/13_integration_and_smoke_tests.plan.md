---
name: Integration and Smoke Tests
overview: End-to-end test coverage for the auth flow, Cognito sync, cross-org access resolution, and admin CRUD - plus a deployable smoke-test harness for the post-deploy gate.
todos:
  - id: auth-flow-e2e
    content: E2E tests for /auth/initiate -> /auth/callback -> /auth/session for both Cognito-native and one mocked federated IdP path
    status: completed
  - id: cognito-sync-e2e
    content: E2E test that creates an auth_domain, verifies it, asserts Cognito IdP exists, deactivates it, and asserts removal
    status: completed
  - id: cross-org-access-tests
    content: Coverage for each relationship context (parent/child, partner, vendor, BA, custodian) including X-Org-Context switching
    status: completed
  - id: admin-crud-coverage
    content: End-to-end coverage of org, relationship, user, location admin flows from API client through DB and audit log
    status: completed
  - id: smoke-test-runner
    content: Smoke runner runnable against deployed nonprod that exercises auth + read-only admin endpoints
    status: completed
isProject: false
---

# Integration and Smoke Tests

## Source of truth

This plan implements the following sections of [01_principals_and_auth_plan_c6d09f92.plan.md](.cursor/plans/01_principals_and_auth_plan_c6d09f92.plan.md):

- Section 9.6 — Post-deploy smoke checks
- Implicit E2E coverage for sections 2 (Authentication) and 3 (Authorization)

## Scope

- **Local E2E suite** (`apps/api/test-e2e` or `tests/integration/`) running against a local DB + LocalStack/Cognito mock:
  - **Auth flow E2E**: spin up the API, hit `/auth/initiate` with a known email, follow the redirect to a mocked IdP, return a signed mock ID token, hit `/auth/callback`, assert session cookie + `principal` in `/auth/session`.
  - **Cognito-native flow** using AWS Managed Login mock for username/password.
  - Verify `cognito_sub` linking on first login.
  - Verify deactivated-user rejection.
- **Cognito sync E2E**: with `aws-sdk-client-mock` (or LocalStack):
  - `POST /api/orgs/:slug/auth-domains` (OIDC) → row created, `verification_record` returned.
  - Stub DNS TXT lookup → `POST /api/auth-domains/:slug/verify` → assert Cognito `CreateIdentityProviderCommand` was issued and row is `active`.
  - `DELETE /api/auth-domains/:slug` → assert `DeleteIdentityProviderCommand` was issued and row is soft-deleted.
- **Cross-org access tests**: seed an org graph (parent A → child B, partner C, BA D, vendor E), then for each principal-target pairing assert the resolver returns the expected `CrossOrgAccess[]` and that controllers honor `X-Org-Context` accordingly. Negative case: org F with no relationship → 403.
- **Admin CRUD coverage**: golden-path tests for org, relationship, auth-domain, user, location create/read/update/delete via `packages/api-client` going through real Express → DB → audit_log row inserted.
- **Smoke runner** for deployed nonprod (`tests/smoke/` or `scripts/smoke.ts`):
  - Read base URL and a session token (or service-account credentials for the smoke account) from env.
  - Hit `/healthz`, `/auth/session` (anonymous → 401), `/api/orgs` (with admin session → 200), `/api/auth-domains` (with admin session → 200).
  - Exits non-zero on any failure. Used by the post-deploy gate in CI/CD (referenced in Plan 00).

## Out of scope

- Load testing (deferred).
- Chaos / failure-injection testing for Cognito (deferred to ops).
- Cross-region failover testing — DR is ADR-deferred per Plan 01 §5.6.

## Implementation steps

1. **Test harness**:
   - Choose runner: Vitest or Jest. Match the rest of the repo.
   - Spin up Aurora-compatible DB (containerized MySQL or sqlite-with-MySQL-flavor, depending on what the entities tolerate).
   - Configure AWS SDK mocks via `aws-sdk-client-mock`.
   - Mock Cognito Managed Login by intercepting redirects and signing JWTs locally with a test JWKS.
2. **Seed helpers**: `seedOrg`, `seedUser`, `seedAuthDomain`, `seedRelationship` for use across tests.
3. **Auth flow E2E**: tests live in `tests/integration/auth/`.
4. **Cognito sync E2E**: tests live in `tests/integration/auth-domains/`.
5. **Cross-org tests**: tests live in `tests/integration/cross-org/`. Drive via real HTTP to ensure middleware ordering is correct.
6. **Admin CRUD E2E**: tests live in `tests/integration/admin/`.
7. **Smoke runner**: standalone TypeScript file that can be run via `tsx scripts/smoke.ts --base-url=https://api-nonprod.quiver.example.com`. Reads creds from env (CI provides via OIDC-federated role, not static keys).
8. **CI wiring**: integration suite runs on PR (referenced from Plan 00 CI/CD); smoke runner runs as a post-deploy job with a 5-minute hard timeout.

## Files touched

Created:

- `tests/integration/setup.ts`
- `tests/integration/auth/auth-flow.test.ts`
- `tests/integration/auth-domains/cognito-sync.test.ts`
- `tests/integration/cross-org/access-resolution.test.ts`
- `tests/integration/admin/orgs.test.ts`
- `tests/integration/admin/auth-domains.test.ts`
- `tests/integration/admin/users.test.ts`
- `tests/integration/admin/locations.test.ts`
- `tests/integration/seed/index.ts`
- `tests/integration/seed/seedOrg.ts`
- `tests/integration/seed/seedUser.ts`
- `tests/integration/seed/seedAuthDomain.ts`
- `tests/integration/mocks/cognitoMock.ts`
- `tests/integration/mocks/dnsMock.ts`
- `scripts/smoke.ts`
- `scripts/README.smoke.md`

Modified:

- Root `package.json` (`test:integration`, `test:smoke` scripts)
- CI workflow file referenced from Plan 00 (post-deploy job entry calling `scripts/smoke.ts`)

## Tests

This plan **is** the test plan. Verification is that all of the above suites pass, including:

- **Auth flow** end-to-end: 4 scenarios (Cognito-native, federated, deactivated user, invalid `next` redirect).
- **Cognito sync**: 3 scenarios (provision, deactivate, drift detection).
- **Cross-org**: 1 scenario per relationship context + 1 negative.
- **Admin CRUD**: full create/read/update/delete + audit-row assertions for orgs, relationships, auth domains, users, locations.
- **Smoke runner**: exits 0 against a healthy nonprod, exits non-zero with a clear log line on the first broken endpoint.
