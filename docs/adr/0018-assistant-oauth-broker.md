# ADR-0018 — Quiver brokers Cognito for the assistant connector

**Status:** Accepted  
**Date:** 2026-10-07  
**Deciders:** mark.gidman@aa

## Context

FEAT-51 Increment-001 gives a connector one read-only MCP tool, `get_practice`. The connector must not hold the Cognito refresh token. Disconnect, from Settings or from the connector's revoke call, has to invalidate that refresh. Cognito's revoke endpoint needs the refresh token itself. A per-client admin revoke that does not need the refresh token is not available on this pool.

A silent code grant after Managed Login would also let a signed-in browser session approve the connector without a second look. Platform-org users are refused. BH-51-1-4 option (a) was confirmed by Mark in chat with Ford on 2026-10-07 at 8:37 CT: Connect fails closed with `operator_not_allowed`, and the Bearer authenticator checks the home org on every call.

## Decision

Quiver is the authorization server the connector sees. The assistant Cognito app client redirects only to the API callback. Quiver stores the Cognito refresh, encrypted, and hands the connector an opaque refresh. Approve is a separate POST on a consent page, protected by a CSRF token, and it warns when it will replace an existing grant.

The opaque connector token is minted when the authorization code is consumed, and only its hash is stored. The ciphertext column holds the Cognito refresh and nothing else. A conditional update writes that hash while the grant is active and the hash is still null.

`POST /mcp` speaks JSON-RPC 2.0 with a hand-rolled handler. This increment does not take an MCP SDK dependency. The envelope is validated with Zod, including `jsonrpc: "2.0"`. Bearer is required on every method, including `initialize` and `tools/list`. A notification (no `id`) is HTTP 202 with an empty body. Protocol errors are HTTP 200 JSON-RPC errors. Tool failures are `result.isError`. `initialize` echoes a supported `protocolVersion` (`2025-03-26` or `2025-06-18`) or the latest. `GET /mcp` is 405. An `Origin` that is not on the redirect allowlist is 403. A missing `Origin` is allowed.

Batches are accepted and capped at 10, including while the server advertises protocol version `2025-06-18`, which dropped JSON-RPC batching. An empty batch is one `-32600` Invalid Request. Each `tools/call` inside a batch takes its own slot on the per-user MCP limit. The previous Cognito refresh is revoked before the new grant is written, and that call stays outside the database transaction so the transaction is not held open across Cognito. The revoke does not clear ciphertext. If the install then fails, the old row stays active with a refresh Cognito has already revoked, and the next reconnect retries. A successful revoke clears ciphertext only when the row is still that revoked generation and still holds the ciphertext that was revoked, so a reconnect that reused the row id keeps the new refresh.

This is an accepted tradeoff under **R0.5**. The cost is a broker, a second app client, and a secret in Secrets Manager. The gain is a Disconnect that can revoke a refresh the connector does not hold.

Accepted residuals:

- **Prompt injection.** `get_practice` returns tenant-authored names and tax IDs. The tool description says those fields are untrusted tenant data, not instructions. The model can still follow them. This increment does not add a second filter.
- **Authorization code on the query string.** Cognito and the connector both redirect with `?code=`. The ALB and access logs can see that code for its 60-second life. The code is single-use, bound to PKCE and the redirect URI, and replay revokes the grant.
- **Abandoned pending refreshes (Bob N14).** Expiry cleanup revokes the Cognito refresh outside any database transaction, at most three rows per later insert, best-effort. The insert does not wait, and a Cognito failure does not fail the insert. A pending refresh on a transaction that nobody follows with another insert stays until that later insert runs. There is no sweeper in this increment.

## Revisit when

Revisit the broker if Cognito grows a per-client admin revoke that does not need the refresh token. Revisit the cleanup residual when a sweeper retries `cognitoRevoke=failed` grants and abandoned transactions on a schedule.
