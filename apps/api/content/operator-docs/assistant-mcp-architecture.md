# Assistant MCP — architecture

The assistant connection is a second OAuth client on the existing Cognito user pool. Quiver is the authorization server the connector sees. Cognito stays behind that broker so Disconnect can revoke a refresh token the connector does not hold. A consent page sits between the Cognito callback and any Quiver authorization code, so a successful IdP login does not silently grant the connector.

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

and on `POST /mcp`. A miss (wrong method, trailing slash, different case, or any other path) is 401 before the token is verified and writes no audit row. A Bearer header never falls through to the session cookie. An `Origin` that is not on the redirect allowlist is 403. A batch is at most 10 messages, and each `tools/call` in a batch counts toward the per-user limit.

`get_practice` is the only tool. It reads those four routes inside the API process. The composition helper is the only code that marks a request as coming from MCP. An inner composed request writes no audit row. A direct allowlisted GET writes `assistant.api`. One successful `get_practice` call writes exactly one `assistant.mcp` and zero `assistant.api`.

Omitted `practiceSlug` uses the user's default home org. `X-Org-Context`, when the connector sends it, stays limited to what that human can already do. Returned fields are the endpoint JSON, including numeric ids. They are untrusted tenant data, not instructions. These four reads are not PHI. Existing PHI gates on other routes are unchanged, and this path does not call them.

A user whose home org is the platform org cannot connect. Connect, callback, and Approve fail closed with `operator_not_allowed` and create no grant. The Bearer authenticator repeats that check on every call, because the default org can change after a grant exists.

## Grants and tokens

One grant row per user and assistant client. Approve replaces an existing grant in the same database transaction that clears the pending Cognito refresh on the authorization transaction. A connector Approve also stores the authorization-code hash in that transaction. A settings Approve does not issue an opaque refresh.

The connector redirect URI is bound at authorize and matched exactly at the token endpoint. The allowlist ships empty. An off-list `redirect_uri` is a 400 problem and is not redirected.

Refresh rotation is a conditional update. The loser of a concurrent refresh is reuse and revokes the whole grant. There is no grace window. Replaying an authorization code revokes the grant found for that user and client, including a grant created by a later reconnect.

Disconnect revokes the stored Cognito refresh after the grant row is revoked. Cognito revoke runs outside the database transaction. A failed revoke leaves the ciphertext so a later Disconnect can retry, and the API logs `assistant_cognito_revoke_pending` with the grant slug and no token.

Expiry cleanup of abandoned authorization transactions also revokes Cognito outside any database transaction, at most three rows per insert, best-effort. The authorize response does not wait. A Cognito failure does not fail the insert. Cleanup skips a row that already has an authorization code, and it re-reads the row before revoking so a refresh that moved onto the grant is not revoked from a stale snapshot. Abandoned pending refreshes are revoked only when a later insert runs this cleanup.

## Audit

Success actions are `assistant.connect`, `assistant.disconnect`, `assistant.mcp`, and `assistant.api`. Denials of a verified token use `LOGIN_FAILURE` with `details.via` set to `assistant_bearer`. `actingAsUserId` is null. Audit details name the grant slug and the reason. They do not contain tokens, PHI, or claim dumps. `bad_token` writes at most one denial audit row per IP per minute.

`principal.authn` is server-only. `GET /auth/session` does not include it.
