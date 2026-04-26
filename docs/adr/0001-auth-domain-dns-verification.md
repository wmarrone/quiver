# ADR 0001: Auth domain DNS verification is synchronous (with timeout)

**Status:** Accepted  
**Date:** 2026-04-26  
**Context:** Plan 01 §10 (open ADR: synchronous vs asynchronous DNS verification for auth domain ownership).  
**Related:** Plan 07 — Auth Domain API and DNS Verification (repository `.cursor/plans/07_auth_domain_api.plan.md`).

## Decision

The API performs **synchronous** DNS `TXT` lookups when a platform admin calls `POST /api/auth-domains/:slug/verify`, using a **5 second** per-attempt resolution budget and **3** retries (defaults). The implementation lives in `apps/api/src/services/authDomainSync/DnsVerifier.ts` and is invoked from `authDomainController`. Resolver-level failures (timeouts, transport errors) are treated like a failed check: the row returns to `unverified`, `DOMAIN_VERIFY_FAILED` is audited with `reason: dns_error`, and the client receives HTTP 400 with a distinct detail string so operators can distinguish DNS infrastructure issues from TXT mismatch.

## Rationale

- **UX:** an admin clicks verify and gets an immediate, deterministic result (or a clear failure with retry).
- **Simplicity:** no poller, queue, or webhook for v1.
- **Acceptable failure mode:** if DNS is slow or the record is not yet published, the request can fail; the admin fixes DNS and calls verify again.
- **Security:** the controller issues a CSPRNG challenge (`quiver-verify=…`) and compares it to TXT at `_quiver-verify.<domain>`.

## Reconciliation and rollback (Cognito)

- **DB + Cognito (PATCH):** a TypeORM transaction updates the row, then `CognitoProvisioningService.updateIdentityProvider` runs. If Cognito throws, the transaction rolls back so the previous `provider_config` remains. A `COGNITO_SYNC_FAILED` audit log entry is written when the service catches a cognito error first (before rethrow, so the transaction can roll back).
- **DELETE (IdP):** a transaction sets `deprovisioning`, calls `deleteIdentityProvider`, then soft-deletes and sets `sync_status=inactive`. On Cognito failure, the transaction rolls back and the row stays active. `COGNITO_SYNC_FAILED` is audited. If there is no IdP in Cognito (never provisioned or `cognito_native`), the row is soft-deleted without calling Cognito.
- **Provision (after verify):** on Cognito `create` failure, `sync_status` is reverted to `verified` (DNS proof is kept) and `COGNITO_SYNC_FAILED` is audited. The admin can call `POST /api/auth-domains/:slug/verify` again to retry provision without repeating DNS.
- **Reconciliation:** `POST /api/internal/auth-domains/reconcile` lists Cognito IdPs and compares to DB rows in `active` with a `cognito_idp_name` set; it reports `cognito_idp_missing` for drift. A future job can re-drive provisioning from this state (not automated in v1).

## Consequences

- Long DNS latency can cause verify to fail; retries and admin re-check of DNS are expected.
- Asynchronous verification (background poller + optional webhook) remains deferred until operational need outweighs the added infrastructure.

## Alternatives considered

- **Asynchronous:** record pending state, poller, notify when done — more moving parts, better for very slow DNS providers or strict SLAs. Deferred.
