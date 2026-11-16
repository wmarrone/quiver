# ADR-0018 — Quiver brokers Cognito for the assistant connector

**Status:** Accepted  
**Date:** 2026-10-07  
**Deciders:** mark.gidman@aa

## Context

FEAT-51 Increment-001 gives a connector two read-only MCP tools, `list_practices` and `get_practice`. The connector must not hold the Cognito refresh token. Disconnect, from Settings or from the connector's revoke call, has to invalidate that refresh. Cognito's revoke endpoint needs the refresh token itself. A per-client admin revoke that does not need the refresh token is not available on this pool.

A silent code grant after Managed Login would also let a signed-in browser session approve the connector without a second look. Platform-org users are refused. BH-51-1-4 option (a) was confirmed by Mark in chat with Ford on 2026-10-07 at 8:37 CT: Connect fails closed with `operator_not_allowed`, and the Bearer authenticator checks the home org on every call.

## Decision

Quiver is the authorization server the connector sees. The assistant Cognito app client redirects only to the API callback. Quiver stores the Cognito refresh, encrypted, and hands the connector an opaque refresh. Approve is a separate POST on a consent page, protected by a CSRF token, and it warns when it will replace an existing grant.

The opaque connector token is minted when the authorization code is consumed, and only its hash is stored. The ciphertext column holds the Cognito refresh and nothing else. A conditional update writes that hash while the grant is active and the hash is still null.

`POST /mcp` speaks JSON-RPC 2.0 with a hand-rolled handler. This increment does not take an MCP SDK dependency. The envelope is validated with Zod, including `jsonrpc: "2.0"`. Bearer is required on every method, including `initialize` and `tools/list`. A notification (no `id`) is HTTP 202 with an empty body. Protocol errors are HTTP 200 JSON-RPC errors. Tool failures are `result.isError`. `initialize` answers protocol `2025-06-18`. A request for an older protocol, including `2025-03-26`, receives `2025-06-18`. `GET /mcp` is 405. An `Origin` that is not on the redirect allowlist is 403. A missing `Origin` is allowed.

Batches are accepted and capped at 10, including while the server advertises protocol version `2025-06-18`, which dropped JSON-RPC batching. An empty batch is one `-32600` Invalid Request. The previous Cognito refresh is revoked before the new grant is written, and that call stays outside the database transaction so the transaction is not held open across Cognito. The revoke does not clear ciphertext. If the install then fails, the old row stays active with a refresh Cognito has already revoked, and the next reconnect retries. A successful revoke clears ciphertext only when the row is still that revoked generation and still holds the ciphertext that was revoked. `revokeActive` and `setActiveCiphertext` match that same generation, so a reconnect that reused the row id keeps the new refresh and the new ciphertext.

Protocol errors stay HTTP 200, except one case. `X-Org-Context` on `POST /mcp` is HTTP 400 JSON-RPC `-32600` with message `X-Org-Context not supported on /mcp; use practiceSlug`. The per-IP limit stays first, before the token is parsed. The header check is presence of the header, including empty and repeated values, after Bearer verification and before batch parsing and before the per-user charge. A rejected header costs the per-IP slot and never a per-user slot.

`chargeMcpPost` charges `max(1, known tools/calls)` per `POST /mcp` and returns how many slots were granted. Slots go to known calls in batch order. A POST with no known call still costs 1. Zero granted slots on that floor-only POST is HTTP 429. Zero granted slots for a known call, and each known call past the grant, is HTTP 200 JSON-RPC `-32000`.

Tools never use the outer `/mcp` principal for data or PHI decisions. Org-context re-evaluates `canAccessPhi` on each composed request. `assistant.mcp` records the principal from the first composed call in that tool call that completes. For `get_practice` that call is org-profile, because it is awaited before the later reads. `list_practices` has one call. Composed calls in one tool send the same `X-Org-Context`, so they resolve the same org. Owned rows are filtered with that composed slug only. A 200 body that is not an array is not returned. If the composed principal or its slug is missing, the tool returns HTTP 200 `isError` with `{ "type": "/problems/internal-error", "status": 500 }` and no practice data, and it writes no `assistant.mcp` row. A finished tool error writes one `assistant.mcp` row with `details.result` set to `error`. A cross-org denial writes the org-context `ACCESS_DENIED` or `CROSS_ORG_DENIED` row and one `assistant.mcp` row with `details.result` set to `denied`. That `effectiveOrgSlug` is the org that stayed bound. An omitted `practiceSlug` whose org-profile is 400 is `isError` with the practice problem only.

`get_practice` and `list_practices` compose existing allowlisted GETs. Extracting those reads out of the controllers is due before the next tool merges, at the first of these triggers, not for `list_practices`:

- A tool needs data no existing allowlisted GET returns, or it would add a fifth allowlisted route, or it needs its own repository query.
- A write tool, or any tool with side effects.
- MCP-side code filters, joins, or aggregates across composed responses beyond field projection.
- A third tool.
- A tool call needs more than four composed requests, or composed-call timeouts or latency show up in operations.

**Amendment, accepted 2026-10-21.** `GET /api/definitions`, `list_definitions`, and `get_definition` are exempt from the extraction triggers above. The catalog is static reference text: it has no repository query and it carries no tenant data. `list_definitions` filters that catalog, and `get_definition` resolves input ids from the same list. Those are the third and fourth tools and the fifth allowlisted route, and they do not require extracting the practice reads. The extraction triggers still apply to the next tool that reads tenant data.

**Amendment, accepted 2026-10-30 (QVR-123).** Read-only tools that make one allowlisted GET per tool call, and return that route body unchanged apart from a row and size cap, are exempt from the extraction triggers above. The GET is either an existing direct assistant route (`GET /api/org-profile`, `GET /api/locations`, `GET /api/operating-units`) or a route that accepts only a composed MCP request. The tool result is one JSON object of a stable shape. The route body sits inside that object. The only non-array route body is the `org_profile` list, and that body is not sliced into fields. The triggers still apply to any write tool, any tool that filters, joins, or aggregates across composed responses, any tool that needs its own repository query, and any tool that needs more than one composed request per call. The owned-row filter and the array-only rule above describe `get_practice` and `list_practices` and do not apply to these parity reads. Before the first write tool (QVR-124) merges, the reads that tools compose are extracted into services that both the controllers and the tools call. That extraction is a hard precondition of QVR-124.

**Amendment, accepted 2026-11-03 (QVR-124 D0).** The composed tenant reads live in services under `apps/api/src/services/iwmsReads/`, one per resource, and the controllers call them. Tools keep composing the routes rather than calling those services directly, because a direct call would skip the route feature guard and org-context. This replaces "both the controllers and the tools call" in the amendment above.

This is an accepted tradeoff under **R0.5**. The cost is a broker, a second app client, and a secret in Secrets Manager. The gain is a Disconnect that can revoke a refresh the connector does not hold.

Accepted residuals:

- **Prompt injection.** `get_practice` returns tenant-authored names and tax IDs. The tool description says those fields are untrusted tenant data, not instructions. The model can still follow them. This increment does not add a second filter. `list_definitions` and `get_definition` return Quiver-authored catalog text. Their descriptions say that text is reference data, not instructions, and that it contains no patient data. The model can still follow it.
- **Authorization code on the query string.** Cognito and the connector both redirect with `?code=`. The ALB and access logs can see that code for its 60-second life. The code is single-use, bound to PKCE and the redirect URI, and replay revokes the grant.
- **Abandoned pending refreshes (Bob N14).** Expiry cleanup revokes the Cognito refresh outside any database transaction, at most three rows per later insert, best-effort. The insert does not wait, and a Cognito failure does not fail the insert. A pending refresh on a transaction that nobody follows with another insert stays until that later insert runs. There is no sweeper in this increment.

## Revisit when

Revisit the broker if Cognito grows a per-client admin revoke that does not need the refresh token. Revisit the cleanup residual when a sweeper retries `cognitoRevoke=failed` grants and abandoned transactions on a schedule.
