# Assistant MCP — operations

The assistant connection is off until an operator turns on the platform setting `platform.assistant_mcp`. The catalog default is off. An environment value overrides the database only when `PLATFORM_ASSISTANT_MCP` is exactly `true` or exactly `false`. Deployed tasks leave that variable unset. Turning the setting on does not sign anyone in and does not change the SPA login at `/auth/initiate`.

## What a signed-in user sees

When the setting is on, the account menu shows **Assistant**. The page is `/settings/assistant`.

- **Turned off.** The page says assistant connections are turned off. There is no Connect link.
- **Not connected.** Connect opens the API at `/auth/assistant/connect`. The user signs in at Cognito if needed, then approves on the consent page.
- **Connected.** The page shows the connection time and a Disconnect button. Disconnect revokes the assistant grant. It does not log the user out of Quiver and it does not clear the rest of the app.
- **Disconnected.** The page says Disconnected and offers Connect again.

Tax IDs and practice and location contact details are sent to the assistant host as sensitive business data (no PHI). These reads are not patient records.

A user whose home organization is the platform organization cannot connect. The consent step refuses with `operator_not_allowed`, and a later API call with an assistant token refuses the same way if that user's home organization becomes the platform organization after they connected.

## MCP addresses

| Environment | MCP                           |
| ----------- | ----------------------------- |
| Test        | `https://api.arwaud.com/mcp`  |
| Production  | `https://api.arrowaud.io/mcp` |

Two tools are available. `get_practice` returns the practice profile, locations, and operating units for one organization the signed-in user can already reach. Pass `practiceSlug` to read another organization that same person can open in the web app, including a network or a stakeholder organization. Omit `practiceSlug` to read the home organization. `list_practices` returns the downward operations-scope list the practice picker shows: each entry has a slug, a name, and a numeric id. It does not take `practiceSlug`.

Do not send `X-Org-Context` on `POST /mcp`. Quiver rejects that header with HTTP 400. Put the organization on `practiceSlug` instead. If a tool call cannot resolve the composed organization, the result is an internal error and contains no practice data. A part the web app would reject comes back as `isError` and does not include the practice list.

A batch is at most 10 messages. Each known tool call in the batch uses one per-user slot, in order. A call that does not name a known tool still uses one slot for the whole POST. When the slots run out, a known call comes back as a rate-limit error and does not run. A POST that is only a listing or a handshake and is over the limit is HTTP 429.

## Connector redirect allowlist

`ASSISTANT_OAUTH_REDIRECT_URIS` ships empty. With an empty list, no connector can finish authorize, and any `Origin` header on `POST /mcp` is rejected with 403. A missing `Origin` is allowed. An empty batch is rejected. A POST with no known tool call still counts as one per-user slot.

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

## What an operator applies

Terraform creates the assistant Cognito app client, the `quiver` resource server (`api.read`), and an empty secret named `quiver/<env>/cognito-assistant-app-client` under the central CMK. After apply, write the client id and secret into that secret as JSON `{ "clientId", "clientSecret" }`. The API task also needs `COGNITO_ASSISTANT_APP_CLIENT_ID`. Leave `PLATFORM_ASSISTANT_MCP` unset until you choose to turn the setting on in Platform settings.

The SPA app client is unchanged. Its scopes stay `openid`, `email`, and `profile`.
