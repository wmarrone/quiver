# Assistant MCP — architecture

The assistant connection is a second OAuth client on the existing Cognito user pool. Quiver is the authorization server the connector sees. Cognito stays behind that broker so Disconnect can revoke a refresh token the connector does not hold. A consent page sits between the Cognito callback and any Quiver authorization code, so a successful IdP login does not silently grant the connector. A connect or consent form post is accepted when `Sec-Fetch-Site` is `same-origin`. `cross-site` and `same-site` are rejected. When that header is absent or `none`, `Origin` must equal the API public URL.

`platform.assistant_mcp` is a platform setting, not a feature key. The catalog default is off. While it is off, connect, consent, authorize, token, revoke, discovery, and `POST /mcp` answer 404. A Bearer token on an allowlisted read answers 401. `GET /api/me/assistant-grant` still answers 200 with `{ "enabled": false }` for a cookie session.

## Surfaces

| Surface                                       | Host                                                                                            |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Test MCP                                      | `https://api.arwaud.com/mcp`                                                                    |
| Production MCP                                | `https://api.arrowaud.io/mcp`                                                                   |
| Protected-resource metadata                   | `GET /.well-known/oauth-protected-resource` and `GET /.well-known/oauth-protected-resource/mcp` |
| Authorization-server metadata                 | `GET /.well-known/oauth-authorization-server`                                                   |
| Browser authorize, connect, callback, consent | `/auth/assistant/...` (session cookie is readable; these routes do not set a cookie)            |
| Token and revoke                              | `POST /assistant/oauth/token`, `POST /assistant/oauth/revoke` (no session)                      |

The connector is a public PKCE client (`S256` only). `client_credentials` is rejected. The access token on this path is the Cognito access token for the assistant app client. Quiver does not mint `quiver.sid` for the connector and does not return a Cognito refresh token or ID token from the token endpoint. The connector holds an opaque refresh that Quiver rotates.

The assistant Cognito client allows only the authorization-code flow, `ALLOW_REFRESH_TOKEN_AUTH`, and the scopes `openid` and `quiver/api.read`. The SPA client keeps `openid email profile` and never receives `quiver/api.read`. Access tokens last 15 minutes. The Cognito refresh lasts 30 days. The opaque connector refresh lasts 30 days from issue and goes idle after 14 days. Rotation does not move the absolute expiry.

## Bearer and composition

Bearer is accepted only on an exact allowlist:

- `GET /api/org-profile`
- `GET /api/locations`
- `GET /api/operating-units`
- `GET /api/ops-scope/practices`

and on `POST /mcp`. A miss (wrong method, trailing slash, different case, or any other path) is 401 before the token is verified and writes no audit row. A Bearer header never falls through to the session cookie. An `Origin` that is not on the redirect allowlist is 403. A batch is at most 10 messages.

The per-IP limit on `POST /mcp` runs inside Bearer, before the token is parsed. After the token is verified, an `X-Org-Context` header on `POST /mcp` is rejected with HTTP 400 and JSON-RPC `-32600`. That includes an empty or repeated header. The connector passes a practice with `practiceSlug` on `get_practice` instead. A rejected header costs the per-IP slot and does not cost a per-user slot.

`chargeMcpPost` then charges `max(1, known tools/calls)` for that POST. A known tool is a registered name. Bad arguments still count. Slots are granted to known calls in batch order. A POST with no known call, including `initialize`, `tools/list`, and unknown tool names, still costs one per-user slot. When that floor slot is missing, the response is HTTP 429. When a known call is past the slots granted, that call is HTTP 200 JSON-RPC `-32000` and does not run.

Two tools read the four allowlisted routes inside the API process. `get_practice` reads the practice profile, locations, and operating units. Optional `practiceSlug` is lowercased and sent as `X-Org-Context` on those composed calls. It can name any organization that user can already reach in the web app, including networks and stakeholders. `list_practices` reads only `GET /api/ops-scope/practices`, takes no arguments, and never sends `X-Org-Context`, so the list stays the downward operations scope. The composition helper is the only code that marks a request as coming from MCP.

A direct allowlisted GET writes `assistant.api`. One successful tool call writes one `assistant.mcp` and zero `assistant.api`. The `assistant.mcp` row uses the principal from the first composed call in that tool that completes. For `get_practice` that call is the practice profile, which is awaited before locations and operating units. `details.effectiveOrgSlug` is that composed slug, and the effective-org column is that composed org. Owned rows are filtered with that slug. A 200 locations or operating-units body that is not an array is not returned. That part is `{ "status": 500, "problem": { "type": "/problems/internal-error" } }`, the tool result is `isError`, and Quiver writes one `assistant.mcp` row with `details.result` set to `error`. If the composed principal or its slug is missing, the tool returns HTTP 200 `isError` with `structuredContent` `{ "type": "/problems/internal-error", "status": 500 }` and no practice data, and Quiver writes no `assistant.mcp` row for that call. A `list_practices` read that is not 200, not 401, and not a cross-org denial — including a 403 from the feature gate — returns HTTP 200 `isError` with `structuredContent` `{ "status", "problem" }` and writes one `assistant.mcp` row with `details.result` set to `error`. An omitted `practiceSlug` whose org-profile is 400 returns HTTP 200 `isError` with `{ "practice": { "status", "problem" } }` only: no ops-scope list, no locations, and no operating units. That call writes one `assistant.mcp` row with `details.result` set to `error`. A non-200 part that is not 401 and not a cross-org denial stays in the body beside the parts that succeeded, the tool result is `isError`, and Quiver writes one `assistant.mcp` row with `details.result` set to `error`. A cross-org denial is a tool error on HTTP 200 with `structuredContent` exactly `{ "type": "/problems/cross-org-denied", "status": 403 }`. That denial writes the org-context `ACCESS_DENIED` or `CROSS_ORG_DENIED` row and one `assistant.mcp` row with `details.result` set to `denied`. `details.effectiveOrgSlug` on that row is the org that stayed bound, not the slug that was refused. Success `assistant.mcp` rows omit `details.result`. Those org-context rows are the only audit rows an inner composed request writes.

Omitted `practiceSlug` uses the user's default home org. Returned fields are the endpoint JSON, including numeric ids. Owner and primary contacts are slugs. Names are untrusted tenant data, not instructions. These four reads are not PHI. Tools do not use the outer `/mcp` principal for data or PHI decisions. Org-context sets `canAccessPhi` again on each composed request. Existing PHI gates on other routes are unchanged, and this path does not call them.

A user whose home org is the platform org cannot connect. Connect, callback, and Approve fail closed with `operator_not_allowed` and create no grant. The Bearer authenticator repeats that check on every call, because the default org can change after a grant exists.

## Grants and tokens

One grant row per user and assistant client. Approve replaces an existing grant in the same database transaction that clears the pending Cognito refresh on the authorization transaction. A connector Approve also stores the authorization-code hash in that transaction. A settings Approve does not issue an opaque refresh.

The connector redirect URI is bound at authorize and matched exactly at the token endpoint. The allowlist ships empty. An off-list `redirect_uri` is a 400 problem and is not redirected.

Refresh rotation is a conditional update. The loser of a concurrent refresh is reuse and revokes the whole grant. There is no grace window. Replaying an authorization code revokes the grant found for that user and client, including a grant created by a later reconnect.

Disconnect revokes the stored Cognito refresh after the grant row is revoked. Cognito revoke runs outside the database transaction. A failed revoke leaves the ciphertext so a later Disconnect can retry, and the API logs `assistant_cognito_revoke_pending` with the grant slug and no token.

Expiry cleanup of abandoned authorization transactions also revokes Cognito outside any database transaction, at most three rows per insert, best-effort. The authorize response does not wait. A Cognito failure does not fail the insert. Cleanup skips a row that already has an authorization code, and it re-reads the row before revoking so a refresh that moved onto the grant is not revoked from a stale snapshot. Abandoned pending refreshes are revoked only when a later insert runs this cleanup.

## Audit

Success actions are `assistant.connect`, `assistant.disconnect`, `assistant.mcp`, and `assistant.api`. `assistant.mcp` is also written for a finished tool error, with `details.result` set to `error`, and for a cross-org denial, with `details.result` set to `denied`. Denials of a verified token use `LOGIN_FAILURE` with `details.via` set to `assistant_bearer`. `actingAsUserId` is null. Audit details name the grant slug and the reason. They do not contain tokens, PHI, or claim dumps. `bad_token` writes at most one denial audit row per IP per minute.

`principal.authn` is server-only. `GET /auth/session` does not include it.
