---
name: Cognito Service Layer
overview: Build the Cognito-facing service module - IdP CRUD via CognitoProvisioningService, JWT/JWKS token verification, and a Secrets Manager loader keyed on the documented secret-name convention. No HTTP layer.
todos:
  - id: cognito-provisioning-service
    content: Implement CognitoProvisioningService with IdP create/update/delete/describe against the configured user pool
    status: completed
  - id: token-verifier
    content: Implement JWT verifier with JWKS caching, issuer/audience validation, and cognito_sub consistency check
    status: completed
  - id: secrets-loader
    content: Implement Secrets Manager loader using documented secret-name convention with in-process caching and rotation-safe refresh
    status: completed
  - id: iam-policy-spec
    content: Commit the ECS task-role IAM policy spec from Plan 01 5.1 as a reference doc consumed by the infra (Plan 00) work
    status: completed
  - id: unit-tests
    content: Mocked-AWS unit tests for provisioning, token verification (valid/expired/wrong-aud/missing-sub), and secrets caching
    status: completed
isProject: false
---

# Cognito Service Layer

## Source of truth

This plan implements the following sections of [01_principals_and_auth_plan_c6d09f92.plan.md](.cursor/plans/01_principals_and_auth_plan_c6d09f92.plan.md):

- Section 5.0 — Service placement (HIPAA-Prod, `us-east-2`)
- Section 5.1 — `CognitoProvisioningService` interface + ECS task-role IAM policy
- Section 5.3 — Provider configuration (OIDC / SAML / Cognito-native) and Secrets Manager naming convention
- Section 5.4 — User pool configuration (claims expected, `cognito_sub` mapping)
- Section 5.6 — Disaster recovery posture (single-region multi-AZ for v1)

Architectural decisions, encryption (CMK), and DR are owned by Plan 01.

## Scope

- `apps/api/src/services/cognito/CognitoProvisioningService.ts` — class wrapping `@aws-sdk/client-cognito-identity-provider` with these methods:
  - `createIdentityProvider(authDomain)` — maps `provider_type` + `provider_config` to a Cognito IdP
  - `updateIdentityProvider(authDomain)` — idempotent update by provider name
  - `deleteIdentityProvider(providerName)` — by name
  - `describeIdentityProvider(providerName)` — for sync-state checks
  - `listIdentityProviders()` — for reconciliation jobs
  - All calls use the SDK's default credential provider chain — no static keys, ECS task role only.
- `apps/api/src/services/cognito/tokenVerifier.ts` — verifies Cognito-issued JWTs:
  - Fetches and caches JWKS from `https://cognito-idp.us-east-2.amazonaws.com/<pool-id>/.well-known/jwks.json`
  - Validates `iss`, `aud` (app client id), `exp`, `iat`, `token_use`
  - Returns the decoded payload + a normalized `cognito_sub` (`sub` claim)
  - Rotates JWKS cache on `kid` miss
- `apps/api/src/services/secrets/SecretsLoader.ts` — typed wrapper around `@aws-sdk/client-secrets-manager`:
  - Resolves names per Plan 01 §5.3 convention: `quiver/<env>/db-credentials`, `quiver/<env>/session-secret`, `quiver/<env>/cognito-app-client`, `quiver/<env>/auth-domain/<authDomainSlug>`
  - In-process LRU cache with TTL (default 5 min) — survives request scope, rebuilds on next call after TTL
  - Optional force-refresh hook for rotation handlers
- `docs/iam/api-task-role.policy.json` — verbatim policy from Plan 01 §5.1 committed as a reference artifact for the Terraform/CDK work in Plan 00. Includes the central CMK ARN.

## Out of scope

- Express routes that invoke these services — Plans 04, 07.
- The auth-domain HTTP CRUD that orchestrates `CognitoProvisioningService` — Plan 07.
- The Terraform/CDK that actually attaches the IAM policy to the ECS task role — Plan 00 / infra work, this plan only commits the policy doc.
- Any session storage / cookie work — Plan 04.

## Implementation steps

1. **Add SDK dependencies** to `apps/api/package.json`: `@aws-sdk/client-cognito-identity-provider`, `@aws-sdk/client-secrets-manager`, `jose` (or `jsonwebtoken` + `jwks-rsa`).
2. **Implement `SecretsLoader`** first — every other service depends on it for runtime config. Cache key is the secret name; cache value is the parsed JSON payload.
3. **Implement `CognitoProvisioningService`** with one method per IdP CRUD operation. Use `@aws-sdk/client-cognito-identity-provider`'s `Create/Update/Delete/DescribeIdentityProviderCommand`.
4. **Map `provider_type` → SDK call**:
   - `oidc` → `ProviderType: 'OIDC'`, `ProviderDetails` includes `client_id`, `client_secret` (loaded from Secrets Manager — never stored in DB), `authorize_scopes`, `oidc_issuer`.
   - `saml` → `ProviderType: 'SAML'`, `ProviderDetails` includes `MetadataURL` or `MetadataFile`, `IDPSignout`.
   - `cognito_native` → no IdP CRUD at all; this provider type uses the user pool's built-in directory.
5. **Implement `tokenVerifier`** with `jose`'s `createRemoteJWKSet` for caching and rotation. Default cache age 10 min.
6. **Add `verifyCognitoSub(token)`** helper that returns `{ sub, email, email_verified, ... }` for use by Plan 04's auth callback.
7. **Commit `docs/iam/api-task-role.policy.json`** with the policy from Plan 01 §5.1 verbatim. Add a README in `docs/iam/` explaining that this is the source-of-truth policy for the Terraform module that creates the ECS task role.
8. **Wire env config**: introduce `apps/api/src/config/env.ts` reading `AWS_REGION`, `COGNITO_USER_POOL_ID`, `COGNITO_APP_CLIENT_ID`, `ENV_NAME` from environment (the values themselves come from Secrets Manager / SSM at task startup; `env.ts` only reads what's already been injected).
9. **Tests** — see Tests section.

## Files touched

Created:

- `apps/api/src/services/cognito/CognitoProvisioningService.ts`
- `apps/api/src/services/cognito/tokenVerifier.ts`
- `apps/api/src/services/cognito/types.ts`
- `apps/api/src/services/secrets/SecretsLoader.ts`
- `apps/api/src/config/env.ts`
- `apps/api/src/__tests__/cognito/CognitoProvisioningService.test.ts`
- `apps/api/src/__tests__/cognito/tokenVerifier.test.ts`
- `apps/api/src/__tests__/secrets/SecretsLoader.test.ts`
- `docs/iam/api-task-role.policy.json`
- `docs/iam/README.md`

Modified:

- `apps/api/package.json` (new deps)

## Tests

- **CognitoProvisioningService:** with `aws-sdk-client-mock`, verify each method issues the right SDK command shape for OIDC / SAML / native; `update` is idempotent (calling twice yields a single end state); errors from the SDK propagate as typed `CognitoSyncError`.
- **tokenVerifier:**
  - Valid token → returns payload with `cognito_sub`.
  - Expired token → throws `TokenExpiredError`.
  - Wrong audience → throws `TokenAudienceError`.
  - Missing `sub` → throws `MissingSubError`.
  - Unknown `kid` → triggers JWKS refresh, then verifies.
- **SecretsLoader:** first call hits SDK, second call within TTL hits cache (no SDK call), call after TTL hits SDK again, force-refresh always hits SDK.
- All tests run with `aws-sdk-client-mock` — no real AWS calls.
