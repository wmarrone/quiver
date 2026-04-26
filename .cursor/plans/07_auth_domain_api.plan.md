---
name: Auth Domain API and DNS Verification
overview: Endpoints for managing auth_domain records, orchestration with CognitoProvisioningService for IdP sync (with rollback on failure), and a DNS TXT challenge flow that prevents unauthorized domain claiming. Records the synchronous-vs-async DNS verification ADR.
todos:
  - id: auth-domain-controller
    content: Implement /api/orgs/:slug/auth-domains and /api/auth-domains/:slug CRUD with platform-admin guard
    status: completed
  - id: cognito-sync-orchestration
    content: Wire CognitoProvisioningService for create/update/delete with transactional rollback on Cognito or DB failure
    status: completed
  - id: dns-verification-flow
    content: Generate TXT challenge token on create; POST /api/auth-domains/:slug/verify performs DNS lookup and flips verification state
    status: completed
  - id: rollback-paths
    content: Test and document the rollback paths for partial Cognito provisioning and reconciliation job for drift
    status: completed
  - id: auth-domain-tests
    content: Integration tests covering each provider type, verify happy/sad paths, and Cognito rollback
    status: completed
isProject: false
---

# Auth Domain API and DNS Verification

## Source of truth

This plan implements the following sections of [01_principals_and_auth_plan_c6d09f92.plan.md](.cursor/plans/01_principals_and_auth_plan_c6d09f92.plan.md):

- Section 4.4 — `/api/orgs/:slug/auth-domains` and `/api/auth-domains/:slug` endpoint surface
- Section 5.2 — Auth Domain Sync Protocol (with rollback)
- Section 5.5 — Domain ownership verification (DNS TXT challenge)

## ADR captured by this plan

Plan 01 §10 lists synchronous vs async DNS verification as an open ADR. **This plan picks synchronous verification** with a 5-second DNS-resolution timeout — chosen for simpler UX (admin clicks "Verify" and gets immediate feedback) and acceptable failure mode (admin can retry). Asynchronous verification (poller + webhook) is deferred until SLA pressure justifies the operational complexity. Decision is recorded in `docs/adr/0001-auth-domain-dns-verification.md`.

## Scope

- Endpoints (all platform-admin guarded):
  - `POST /api/orgs/:slug/auth-domains` — create draft auth domain (verification pending, IdP not yet provisioned).
  - `GET /api/orgs/:slug/auth-domains` — list domains for an org.
  - `GET /api/auth-domains/:slug` — read.
  - `PATCH /api/auth-domains/:slug` — update `provider_config` (triggers Cognito IdP update).
  - `DELETE /api/auth-domains/:slug` — soft-delete + Cognito IdP delete (with rollback if Cognito fails).
  - `POST /api/auth-domains/:slug/verify` — performs DNS TXT lookup, flips `verified_at`, then provisions Cognito IdP.
- Sync state machine on `auth_domain.sync_status`:
  - `unverified` → `verifying` → `verified` → `provisioning` → `active` (Cognito IdP exists) → `deprovisioning` → `inactive`.
  - Failed transitions revert and are audited.
- Sync orchestration:
  - DB transaction wraps the local row mutation; Cognito call happens inside a try/catch; on Cognito failure, transaction rolls back and audit `COGNITO_SYNC_FAILED` is written.
  - Reconciliation job (cron-style, but implemented as an API endpoint a scheduler hits) compares DB rows to `CognitoProvisioningService.listIdentityProviders()` and reports drift.
- DNS verification:
  - On create, generate a CSPRNG token: `quiver-verify=<base32-32>`; store in `auth_domain.verification_token`.
  - `verify` endpoint resolves `_quiver-verify.<domain>` TXT record and matches the token.
  - 5-second timeout, configurable retries (default 3), constant-time response.
  - Audit entries: `DOMAIN_VERIFY_ATTEMPTED`, `DOMAIN_VERIFIED`, `DOMAIN_VERIFY_FAILED`.

## Out of scope

- The Cognito SDK integration itself — Plan 03 (this plan calls it).
- Auth flow consumption of the `auth_domain` table — Plan 04 (`AuthDomainResolver`).
- Admin UI for managing these domains — Plan 11.

## Implementation steps

1. **Schemas** in `apps/api/src/schemas/authDomains.ts` — provider-type-conditional bodies (OIDC vs SAML vs Cognito-native).
2. **Controller** `authDomainController.ts` with all six endpoints.
3. **Sync orchestrator** `apps/api/src/services/authDomainSync/AuthDomainSyncService.ts`:
   - `provision(authDomain)` → calls `CognitoProvisioningService.createIdentityProvider`, sets `cognito_provider_name`, `sync_status=active`.
   - `update(authDomain)` → calls `CognitoProvisioningService.updateIdentityProvider`.
   - `deprovision(authDomain)` → calls `CognitoProvisioningService.deleteIdentityProvider`, soft-deletes row.
   - All operations are wrapped in DB transaction + try/catch with audit on failure.
4. **DNS verifier** `apps/api/src/services/authDomainSync/DnsVerifier.ts`:
   - Uses `dns/promises` (`resolveTxt`) with 5s `AbortController` timeout.
   - Returns `{ verified: boolean, observedRecords: string[] }`.
5. **Verify endpoint** chains: lookup TXT → match token → set `verified_at` → kick off `provision()`.
6. **Reconciliation endpoint** `POST /api/internal/auth-domains/reconcile` — for the scheduler. Authenticated via a dedicated internal task IAM role (not user session); v1 may simply gate on platform-admin.
7. **Provider-config secrets**: when the body includes a `client_secret` (OIDC), the controller writes it to Secrets Manager at `quiver/<env>/auth-domain/<slug>` and stores only the secret ARN reference in `provider_config`. The DB never holds raw client secrets.
8. **ADR doc** committed at `docs/adr/0001-auth-domain-dns-verification.md`.
9. **Tests** — see Tests section.

## Files touched

Created:

- `apps/api/src/controllers/authDomainController.ts`
- `apps/api/src/routes/authDomains.ts`
- `apps/api/src/schemas/authDomains.ts`
- `apps/api/src/services/authDomainSync/AuthDomainSyncService.ts`
- `apps/api/src/services/authDomainSync/DnsVerifier.ts`
- `apps/api/src/__tests__/authDomains/*.test.ts`
- `docs/adr/0001-auth-domain-dns-verification.md`

Modified:

- `apps/api/src/app.ts` (mount router)
- `packages/types/src/index.ts` (request/response shapes for auth-domain endpoints)

## Tests

- **Create:** OIDC body with `client_secret` → secret stored in Secrets Manager, DB row references the ARN, `sync_status=unverified`, response includes `verification_record` (`{ host: '_quiver-verify.<domain>', value: 'quiver-verify=<token>' }`).
- **Verify happy path:** mock `dns/promises` to return matching TXT → row flipped to `verified` → Cognito create called → row flipped to `active`.
- **Verify TXT mismatch:** stays `unverified`, audit `DOMAIN_VERIFY_FAILED`.
- **Verify timeout:** stays `unverified`, error returned.
- **Cognito failure during provision:** `verified_at` is still set (verification succeeded) but `sync_status` reverts to `verified`, audit `COGNITO_SYNC_FAILED`. Retry endpoint can re-attempt provision.
- **Update:** changes `provider_config`, calls Cognito update; failure rolls back DB row.
- **Delete:** soft-deletes DB row, calls Cognito delete; if Cognito delete fails, row is reverted and audited.
- **Reconciliation:** seeds DB with row that has no Cognito IdP → reconciler reports drift; runs again after fix → no drift.
