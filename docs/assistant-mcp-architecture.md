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

The assistant Cognito client allows only the authorization-code flow, `ALLOW_REFRESH_TOKEN_AUTH`, and the scopes `openid`, `quiver/api.read`, and `quiver/api.write`. A token verifies only when its scope is exactly the read pair or exactly those three. The SPA client keeps `openid email profile` and never receives `quiver/api.read` or `quiver/api.write`. Access tokens last 15 minutes. The Cognito refresh lasts 30 days. The opaque connector refresh lasts 30 days from issue and goes idle after 14 days. Rotation does not move the absolute expiry.

## Bearer and composition

Bearer is accepted only on an exact allowlist:

- `GET /api/org-profile`
- `GET /api/locations`
- `GET /api/operating-units`
- `GET /api/ops-scope/practices`
- `GET /api/definitions`

and on `POST /mcp`. A miss (wrong method, trailing slash, different case, or any other path) is 401 before the token is verified and writes no audit row.

These list and get paths accept an assistant token only on a composed MCP request. A direct Bearer call is 401 before the token is verified and writes no `assistant.api` row:

- `GET /api/location-tags` and `GET /api/location-tags/:slug`
- `GET /api/contacts` and `GET /api/contacts/:slug`
- `GET /api/vendors` and `GET /api/vendors/:slug`
- `GET /api/equipment` and `GET /api/equipment/:slug`
- `GET /api/vendor-contracts` and `GET /api/vendor-contracts/:slug`
- `GET /api/ops-licenses` and `GET /api/ops-licenses/:slug`
- `GET /api/documents` and `GET /api/documents/:slug`
- `GET /api/locations/:slug`
- `GET /api/operating-units/:slug`

`GET /api/documents/:slug/content` stays off that list. The slug match is two segments, the resource segment is exact lowercase, and the slug is 1–24 alphanumeric characters. A trailing slash, an extra segment, an encoded slash, or a mixed-case resource prefix does not match. A Bearer header never falls through to the session cookie. An `Origin` that is not on the redirect allowlist is 403. A batch is at most 10 messages.

The per-IP limit on `POST /mcp` runs inside Bearer, before the token is parsed. Setting that limit to 0 removes the only throttle on `/mcp` before sign-in. After the token is verified, an `X-Org-Context` header on `POST /mcp` is rejected with HTTP 400 and JSON-RPC `-32600`. That includes an empty or repeated header. The connector passes a practice with `practiceSlug` on `get_practice` instead. A rejected header costs the per-IP slot and does not cost a per-user slot.

`chargeMcpPost` then charges `max(1, known tools/calls)` for that POST. A known tool is a registered name. Bad arguments still count. Slots are granted to known calls in batch order. A POST with no known call, including `initialize`, `tools/list`, and unknown tool names, still costs one per-user slot. When that floor slot is missing, the response is HTTP 429. When a known call is past the slots granted, that call is HTTP 200 JSON-RPC `-32000` and does not run.

A tool result carries the payload only in `structuredContent`. `content` is an empty array and does not repeat that JSON. `initialize` answers protocol `2025-06-18`. A request for `2025-03-26` receives `2025-06-18`.

Six tools read allowlisted GETs inside the API process. `list_iwms_records` and `get_iwms_record` each make one GET. They do not send `X-Org-Context` and they do not take `practiceSlug`. The list is the caller's home organization, the same view as the web app. Success is always `{ body, truncated, hint }`. `body` is the route JSON. A list over 1,000 rows or 140,000 characters of the serialized JSON-RPC response is cut from the end, `truncated` is true, and `hint` is the static text `Narrow the list with a filter.` The hint does not include a slug, a filter, or row data. `org_profile` is list-only. Its body is one object and is not sliced into fields. Contact names, emails, and phones, location and practice tax IDs, and vendor-contract account numbers reach the assistant host as sensitive business data, the same class as the practice read below. Document file bytes stay off. Composed reads skip the per-IP limit, so the ceiling is about 300 calls per minute times 140,000 characters per user. `GET /api/locations`, `GET /api/operating-units`, and `GET /api/ops-scope/practices` still skip that cap when called directly.

Four of those tools read the original five allowlisted routes. `get_practice` reads the practice profile, locations, and operating units. Optional `practiceSlug` is lowercased and sent as `X-Org-Context` on those composed calls. It can name any organization that user can already reach in the web app, including networks and stakeholders. `list_practices` reads only `GET /api/ops-scope/practices`, takes no arguments, and never sends `X-Org-Context`, so the list stays the downward operations scope. `list_definitions` and `get_definition` read `GET /api/definitions` and never send `X-Org-Context`. The catalog is the same for every organization. The composed route allows the call when the user holds `vcp.calculator`, `vcp.planner`, `financial.dashboard.practice`, or `financial.dashboard.portfolio`. A 403 from that gate is an `isError` tool result and one `assistant.mcp` row with `details.result` set to `error`. An unknown id or arguments the tool does not accept are an `isError` result and write no `assistant.mcp` row. The composition helper is the only code that marks a request as coming from MCP.

A direct allowlisted GET writes `assistant.api`. One successful tool call writes one `assistant.mcp` and zero `assistant.api`. The `assistant.mcp` row uses the principal from the first composed call in that tool that completes. For `get_practice` that call is the practice profile, which is awaited before locations and operating units. `details.effectiveOrgSlug` is that composed slug, and the effective-org column is that composed org. Owned rows are filtered with that slug. A 200 locations or operating-units body that is not an array is not returned. That part is `{ "status": 500, "problem": { "type": "/problems/internal-error" } }`, the tool result is `isError`, and Quiver writes one `assistant.mcp` row with `details.result` set to `error`. If the composed principal or its slug is missing, the tool returns HTTP 200 `isError` with `structuredContent` `{ "type": "/problems/internal-error", "status": 500 }` and no practice data, and Quiver writes no `assistant.mcp` row for that call. A `list_practices` read that is not 200, not 401, and not a cross-org denial — including a 403 from the feature gate — returns HTTP 200 `isError` with `structuredContent` `{ "status", "problem" }` and writes one `assistant.mcp` row with `details.result` set to `error`. An omitted `practiceSlug` whose org-profile is 400 returns HTTP 200 `isError` with `{ "practice": { "status", "problem" } }` only: no ops-scope list, no locations, and no operating units. That call writes one `assistant.mcp` row with `details.result` set to `error`. A non-200 part that is not 401 and not a cross-org denial stays in the body beside the parts that succeeded, the tool result is `isError`, and Quiver writes one `assistant.mcp` row with `details.result` set to `error`. A cross-org denial is a tool error on HTTP 200 with `structuredContent` exactly `{ "type": "/problems/cross-org-denied", "status": 403 }`. That denial writes the org-context `ACCESS_DENIED` or `CROSS_ORG_DENIED` row and one `assistant.mcp` row with `details.result` set to `denied`. `details.effectiveOrgSlug` on that row is the org that stayed bound, not the slug that was refused. Success `assistant.mcp` rows omit `details.result`. Those org-context rows are the only audit rows an inner composed request writes.

Omitted `practiceSlug` uses the user's default home org. Returned fields are the endpoint JSON, including numeric ids. Owner and primary contacts are slugs. Names are untrusted tenant data, not instructions. These five reads are not PHI. Tools do not use the outer `/mcp` principal for data or PHI decisions. Org-context sets `canAccessPhi` again on each composed request. Existing PHI gates on other routes are unchanged, and this path does not call them.

A user whose home org is the platform org cannot connect. Connect, callback, and Approve fail closed with `operator_not_allowed` and create no grant. The Bearer authenticator repeats that check on every call, because the default org can change after a grant exists.

## Grants and tokens

One grant row per user and assistant client. Approve replaces an existing grant in the same database transaction that clears the pending Cognito refresh on the authorization transaction. A connector Approve also stores the authorization-code hash in that transaction. A settings Approve does not issue an opaque refresh.

The settings path is a sign-in check, not a connection. Its pages say **Check sign-in** and **Finish**, and they never name a connector. A grant from the check holds no connector refresh hash. The consent page warns that finishing disconnects an assistant only when the active grant it would replace holds a connector refresh hash.

With the setting on, `GET /api/me/assistant-grant` returns `status`, `slug`, `connectedAt`, and these setup details:

- `connectedVia` — `assistant` when the active grant holds a connector refresh hash, `settings` when it does not, and null when no grant is active.
- `canConnect` — false when the user's home org is the platform org.
- `mcpUrl` — `API_PUBLIC_BASE_URL` followed by `/mcp`.
- `connectors` — one `{ kind, name }` per allowlist entry, in allowlist order. `name` is the entry's display name. `kind` is `claude` or `grok_bot` when the entry's callback URI is that assistant's known callback, and `other` otherwise. The callback URIs themselves are not returned. Known callbacks live in `apps/api/src/services/assistant/assistantConnectors.ts`, and naming a callback there never allows it.

The connector redirect URI is bound at authorize and matched exactly at the token endpoint. The allowlist ships empty. An off-list `redirect_uri` is a 400 problem and is not redirected.

Refresh rotation is a conditional update. The loser of a concurrent refresh is reuse and revokes the whole grant. There is no grace window. Replaying an authorization code revokes the grant found for that user and client, including a grant created by a later reconnect.

Disconnect revokes the stored Cognito refresh after the grant row is revoked. Cognito revoke runs outside the database transaction. A failed revoke leaves the ciphertext so a later Disconnect can retry, and the API logs `assistant_cognito_revoke_pending` with the grant slug, the Cognito HTTP status, and the OAuth error code, and no token.

Approving a new connection revokes the stored Cognito refresh first, whether the old grant is active or already disconnected, because the install overwrites the only copy. If that revoke fails, the approval stops, the old row is unchanged, and the user sees **Connection failed** with a request to wait and start again. The API logs `assistant_cognito_revoke_failed` with the status and error code. Cognito answers success for a refresh that is already revoked or invalid, so a failure means the old token may still be live; it is never skipped. The one exception is a stored refresh that can never be decrypted (malformed ciphertext, or KMS `InvalidCiphertextException` or `IncorrectKeyException`). No retry could revoke it, so the approval continues, the API logs `assistant_cognito_refresh_unreadable`, and Cognito expires the token on its own. A KMS failure that could succeed on retry, such as throttling, still stops the approval. The `assistant.connect` audit event records `previousCognitoRevoke` as `ok` or `unreadable` when there was a previous refresh.

Cognito's revoke endpoint requires a client with a secret to authenticate with HTTP Basic. A secret in the form body, which the token endpoint accepts, is refused with `401 invalid_client`.

Expiry cleanup of abandoned authorization transactions also revokes Cognito outside any database transaction, at most three rows per insert, best-effort. The authorize response does not wait. A Cognito failure does not fail the insert. Cleanup skips a row that already has an authorization code, and it re-reads the row before revoking so a refresh that moved onto the grant is not revoked from a stale snapshot. Abandoned pending refreshes are revoked only when a later insert runs this cleanup.

## Audit

Success actions are `assistant.connect`, `assistant.disconnect`, `assistant.scope_change`, `assistant.mcp`, and `assistant.api`. `assistant.mcp` is also written for a finished tool error, with `details.result` set to `error`, and for a cross-org denial, with `details.result` set to `denied`. Denials of a verified token use `LOGIN_FAILURE` with `details.via` set to `assistant_bearer`. `actingAsUserId` is null. Audit details name the grant slug and the reason. They do not contain tokens, PHI, or claim dumps. `bad_token` writes at most one denial audit row per IP per minute.

`principal.authn` is server-only. `GET /auth/session` does not include it.

## Writes

`platform.assistant_mcp_write` is the write kill switch. Production leaves it off until QVR-36 is Released. The catalog default is off, and it is read uncached, the same way as `platform.assistant_mcp`. Cognito is asked for `quiver/api.write` only when the connector requested that exact set and the switch is on. The grant's `scope_level` is `read` or `read_write`. `read_write` requires the consent tick, a write scope on the Cognito token, and the switch. A reconnect without the tick stores `read`. The token response `scope` field follows the grant. Discovery `scopes_supported` lists `quiver/api.write` only when the switch is on, and it does not vary per grant.

The live grant decides write. A composed `/api` request whose method is not GET passes only when it is on the write allowlist, the switch was read and is on, the token has write, the grant is `read_write`, and `req.audit` is present. A miss is 403 `write_not_permitted` and names one gate: `allowlist`, `setting`, `token`, `grant`, or `audit`. `POST /mcp` is not a write. A read-only grant can still call read tools. `tools/list` includes `create_iwms_record`, `update_iwms_record`, and `deactivate_iwms_record` only when the switch is on and `authn.writeAllowed` is true. `preview_iwms_deactivation` is a read, so it is listed whenever the connection is on. Each schema is rendered with `z.toJSONSchema(schema, { io: 'input' })`. A schema that cannot be rendered is dropped.

Those tools compose the home org and do not send `X-Org-Context`. `create_iwms_record` covers location tag, location, operating unit, contact, vendor, equipment, vendor contract, and ops license. `update_iwms_record` covers those eight plus the practice profile (`PATCH /api/org-profile`, no slug) and operating-unit members (`PUT /api/operating-units/<slug>/members`). That members route is the only composed `PUT`. `preview_iwms_deactivation` and `deactivate_iwms_record` cover six resources: location tag, contact, vendor, equipment, vendor contract, and ops license. Deactivate composes `DELETE` on that record's route and only when the request is composed. A direct Bearer `DELETE` stays 401 and writes no assistant row. The record is deactivated, not deleted. A tag's location assignments are removed for good. They don't come back if the tag is restored. There's no undo through the agent; a person restores records. The tools do not take `practiceSlug`. The agent cannot retire a vendor or contact that active records still reference, which is narrower than the web Delete button. Locations, operating units, and the practice profile stay human-only. Each write uses the route's feature gate: `operational.facilities.manage`, except equipment (`operational.equipment.manage`), contacts and vendors (either facilities or equipment), and locations (`org-admin.locations.manage` or facilities). `tagSlugs`, hours, and group members replace the whole set. Moving a location into a unit removes its direct group memberships and records `operatingUnit` as `{ from, to }` plus `removedGroupUnitSlugs`, on the location route and on location import. A member replace records `previousLeafUnitSlugs` and `previousLocationSlugs`. Import stays on the never-agent list, with equipment import. `data` over 16 KB is rejected before composition. A create idempotency key is claimed before the attempt row. An in-progress row is HTTP 200 `isError` with status 409 and type `/problems/idempotency-in-progress`. A different payload for the same key is status 422 and type `/problems/idempotency-mismatch`. Neither composes and neither writes an `assistant.mcp` row. The attempt row is written before compose and fails closed. The result row shares `mcpCallId`. Field values stay out of both rows. `details.assistant` on the entity row carries `via`, `grantSlug`, `oauthClientId`, and `mcpCallId`.

The router charges `user:mcp-write:min:<id>` and `user:mcp-write:day:<id>` before `execute` for a write tool that does not defer that charge, beside the call slot. `deactivate_iwms_record` defers it. A refused confirmation, including a record whose `updatedAt` moved, uses `user:mcp-deactivate:hour:<id>` and does not use the write buckets. A dependent that appears after the token is claimed does the same, and the token stays spent. The hour setting is `platform.assistant_mcp_deactivate_per_hour` (default 60, a higher value is treated as 60, 0 means no hourly cap). 0 means no limit. A negative or non-numeric max refuses the first hit. The per-minute write ceiling and the two MCP call ceilings are 300. The daily cap has no 300 ceiling. Call-path limits still rise under `QUIVER_INTEGRATION_DB=1`. Write limits and the deactivation hour limit do not.
