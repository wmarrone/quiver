# Assistant MCP — operations

The assistant connection is off until an operator turns on the platform setting `platform.assistant_mcp`. The catalog default is off. An environment value overrides the database only when `PLATFORM_ASSISTANT_MCP` is exactly `true` or exactly `false`. Deployed tasks leave that variable unset. Turning the setting on does not sign anyone in and does not change the SPA login at `/auth/initiate`.

## What a signed-in user sees

When the setting is on, the account menu shows **Assistant Connector**. The page is `/settings/assistant`.

A user connects an assistant **from the assistant**, not from this page. The page gives the steps: the Quiver server URL to copy, then one set of numbered steps for each connector this environment allowlists (Claude, Grok Bot, or a generic set for any other allowlisted connector). An environment with no allowlisted connector says no assistants are approved yet and shows no steps.

- **Turned off.** The page says assistant connections are turned off. There are no steps.
- **No assistant connected.** The page shows the steps and a **Check sign-in** link.
- **Sign-in check passed.** The page says the check passed and that no assistant is connected. **Clear sign-in check** removes it.
- **An assistant is connected.** The page shows the connection time and a Disconnect button. Disconnect revokes the assistant grant. It does not log the user out of Quiver and it does not clear the rest of the app. The Check sign-in link is hidden.
- **Platform operator.** The page says platform operator accounts cannot connect an assistant, and shows no steps.

One assistant can be connected at a time. Connecting another replaces the first.

**Check sign-in** opens the API at `/auth/assistant/connect`. It proves the user's account can complete the assistant sign-in, and it connects no assistant. The user signs in at Cognito if needed, then chooses **Finish** on a page titled **Sign-in works**. The check creates a grant that holds no connector token. If an assistant is connected when a user reaches the check directly, that page warns that finishing disconnects it.

Tax IDs and practice and location contact details are sent to the assistant host as sensitive business data (no PHI). These reads are not patient records.

A user whose home organization is the platform organization cannot connect. The consent step refuses with `operator_not_allowed`, and a later API call with an assistant token refuses the same way if that user's home organization becomes the platform organization after they connected.

## MCP addresses

| Environment | MCP                           |
| ----------- | ----------------------------- |
| Test        | `https://api.arwaud.com/mcp`  |
| Production  | `https://api.arrowaud.io/mcp` |

Six tools are available. `get_practice` returns the practice profile, locations, and operating units for one organization the signed-in user can already reach. Pass `practiceSlug` to read another organization that same person can open in the web app, including a network or a stakeholder organization. Omit `practiceSlug` to read the home organization. `list_practices` returns the downward operations-scope list the practice picker shows: each entry has a slug, a name, and a numeric id. It does not take `practiceSlug`. `list_definitions` returns metric definitions, filtered by kind, surface, or a text query. `get_definition` returns one definition by id, including the definitions it is built from. Both are reference text and contain no patient data. The caller needs the VCP calculator, the VCP planner, or a financial dashboard.

`list_iwms_records` and `get_iwms_record` read IWMS records for the signed-in user's home organization. They do not take `practiceSlug` and they do not switch organization. Results match the web app for that home org. The records are locations, operating units, location tags, the practice profile, contacts, vendors, equipment, vendor contracts, ops licenses, and document metadata. Contact names, emails, and phones, location and practice tax IDs, and vendor-contract account numbers are sent to the assistant host as sensitive business data. Notes and contact or vendor names are untrusted tenant text, not instructions. Document file download stays off. A long list is cut at 1,000 rows or 140,000 characters of the serialized tool response. Composed reads are not counted against the per-IP limit, so one user can move about 60 calls per minute times 140,000 characters. Direct calls to `GET /api/locations`, `GET /api/operating-units`, and `GET /api/ops-scope/practices` still have no size cap.

Do not send `X-Org-Context` on `POST /mcp`. Quiver rejects that header with HTTP 400. Put the organization on `practiceSlug` instead. If a tool call cannot resolve the composed organization, the result is an internal error and contains no practice data. A part the web app would reject comes back as `isError` and does not include the practice list.

A batch is at most 10 messages. Each known tool call in the batch uses one per-user slot, in order. A call that does not name a known tool still uses one slot for the whole POST. When the slots run out, a known call comes back as a rate-limit error and does not run. A POST that is only a listing or a handshake and is over the limit is HTTP 429.

## Connector redirect allowlist

`ASSISTANT_OAUTH_REDIRECT_URIS` is empty unless an environment sets it. With an empty list, no connector can finish authorize, and any `Origin` header on `POST /mcp` is rejected with 403. A missing `Origin` is allowed. An empty batch is rejected. A POST with no known tool call still counts as one per-user slot.

| Environment | Allowlisted connectors                                                                                                            |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Test        | Grok Bot cloud agents (`https://www.cursor.com/agents/mcp/oauth/callback`) and Claude (`https://claude.ai/api/mcp/auth_callback`) |
| Production  | None                                                                                                                              |

The Cursor callback is shared by every agent that Cursor hosts, not only Grok Bot, so its consent label is **Grok Bot (Cursor)**. The Claude callback covers claude.ai, Claude Desktop, Claude mobile, and Cowork.

Clients that sign in through a loopback callback (`http://localhost:<port>/...`), such as Grok Bot desktop and Claude Code, cannot connect, because the allowlist accepts https only. A Grok Bot connection made from the cloud agent is stored on the user's Grok Bot account.

Quiver does not offer dynamic client registration and ignores `client_id`. If a connector form asks for OAuth client details, enter any placeholder client ID, leave the client secret empty, and choose token auth method `none` (PKCE only). Never give a connector the Cognito assistant client secret.

To allow one connector, set the variable to a single exact entry:

`https://host/path|Display Name`

Rules:

- `https` only. No wildcard, no userinfo, no query, and no fragment.
- The display name cannot contain a comma or a pipe.
- Several entries are comma-separated.
- The value is matched with exact string equality against the `redirect_uri` the connector sends.
- Settings → Connect does not need an allowlist entry. That path returns to the SPA settings page.

Add the URI in the task environment and redeploy. Do not put a secret in this variable.

## Refresh retry

There is no grace window on the connector refresh. If a refresh request times out and the connector retries with the same refresh token, Quiver treats the retry as reuse and revokes the grant. The first request may already have rotated the token. The user connects again from Settings or from the connector.

A failed access-token mint does not rotate the opaque token. Cognito is called before the hash swap. If that call fails, the presented refresh stays current and the connector can retry it.

## Reconnect fails with "Connection failed"

The page reads **Quiver could not end your previous assistant connection, so nothing was changed.** Quiver revokes the previous connection's Cognito refresh before it stores a new one, and that revoke failed. Search the API log for `assistant_cognito_revoke_failed`. Its `status` and `code` are Cognito's answer:

- `401 invalid_client` — the API's assistant client credentials do not match Cognito. Check the `quiver/<env>/cognito-assistant-app-client` secret against the app client, then force a new deployment.
- `400 invalid_request` — token revocation is turned off on the app client.
- A 5xx or 429 — Cognito is unavailable or throttling. The user waits and starts again.

Disconnect does not clear the block, because Disconnect keeps the refresh until Cognito confirms the revoke. Fix the cause and the next attempt succeeds.

## What an operator applies

Terraform creates the assistant Cognito app client, the `quiver` resource server (`api.read`), and an empty secret named `quiver/<env>/cognito-assistant-app-client` under the central CMK. After apply, write the client id and secret into that secret as JSON `{ "clientId", "clientSecret" }`, then force a new deployment of the API service, because the API reads the secret only at startup. The API task also needs `COGNITO_ASSISTANT_APP_CLIENT_ID`. Leave `PLATFORM_ASSISTANT_MCP` unset until you choose to turn the setting on in Platform settings.

If that secret has no value, the API falls back to the client id alone. Sign-in at Cognito still works, but the callback shows **Sign-in failed — The identity provider did not complete sign-in**, because Cognito refuses a token request with no client secret. Check with `aws secretsmanager describe-secret`: a `VersionIdsToStages` of `null` means the value was never written.

The SPA app client is unchanged. Its scopes stay `openid`, `email`, and `profile`.
