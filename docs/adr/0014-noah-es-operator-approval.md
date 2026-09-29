# ADR-0014 — The operator submits the NOAH ES tenant and approval happens in the Noah portal

**Status:** Accepted  
**Date:** 2026-09-29  
**Deciders:** mark.gidman@aa

## Context

Increment-001 connects one practice to one NOAH ES tenant. HIMSA does not give a Business System Service App a redirect URI (NES-10418; Quiver is HS-1688), so Quiver cannot run an interactive HIMSA sign-in. The first design was a Quiver-issued approval link: the practice's Noah admin would open it without a Quiver login, type the tenant ID, and approve on HIMSA's portal. That link was not what shipped.

The build posts the App Connection from the practice page after a platform operator types the tenant ID. HIMSA returns a portal URL. Someone then approves in the Noah portal. `AppConnection` and `GetCurrentDataAccess` do not return a tenant or company name, so Quiver cannot check that the tenant belongs to the practice.

Care signup (FEAT-41) is still the later entry source. It is not built.

## Decision

The operator confirms the tenant ID with the practice and submits it on the practice page. Approval is one of two routes, and both are allowed:

- The operator approves in the Noah portal with a Noah admin login the practice has provided, or
- The operator forwards the portal URL Quiver stored and the practice's Noah admin approves.

Quiver does not collect the Noah password, does not email a link, and does not issue its own approval token. Ongoing API access stays on the platform client-credentials token. This is an accepted tradeoff under **R0.5**.

## Conditions this decision must meet

- The operator confirms the tenant ID with the practice before submitting. The runbook says so.
- A posted App Connection is not "connected" until Refresh grant reads a grant.
- The portal URL is shown only after the host allowlist check.
- A missing or wrong-target platform secret makes no HIMSA call, releases the tenant claim, and is audited as `client_secret_invalid`.
- The connection check on Refresh grant stores no patient id, name, or birth date.

The ownership check is manual. That condition is met by the runbook, not by a HIMSA field Quiver does not have.

## Consequences

When the operator approves, Arrow staff use a login the practice provided. Quiver does not store that password. A wrong tenant can be bound and approved, and the product will not catch it. The operator sees the tenant ID they submitted and nothing else that names the Noah account.

There is no public Quiver landing and no approval-link pepper.

## Alternatives considered

- **Quiver-issued approval link.** The Noah admin types the tenant ID and approves, and Arrow never holds the practice login. Rejected for Increment-001. Care signup is the next entry source, not a later link increment.
- **Refuse operator approval and only forward the portal URL.** Safer on credential custody. Rejected because the operator sometimes is the person the practice asks to finish approval, and both routes are in use.
- **Block until HIMSA returns a tenant name.** That field does not exist on `AppConnection` or `CurrentDataAccess`. Waiting would stop the connection that QA already proved.

## Revisit triggers

- Care signup ships and becomes the path a practice uses instead of operator entry.
- HIMSA exposes a tenant or company name on the App Connection response, so Quiver can reject a mismatch.
- A practice is connected to the wrong tenant, or a practice Noah password is handled somewhere other than the Noah portal.
