---
name: FEAT-51 Increment-001 Agent OAuth and get_practice
overview: Plan only. Agent OAuth for a Quiver Assistant Cognito client plus one read-only MCP tool, get_practice. No application code until Bob and Blackhat clear this plan.
todos:
  - id: cognito-broker
    content: Assistant Cognito app client and resource server, OAuth broker, grant table, bearer verification, disconnect revoke.
    status: pending
  - id: mcp-get-practice
    content: In-process MCP Streamable HTTP get_practice composing the four existing reads.
    status: pending
  - id: settings-flag
    content: platform.assistant_mcp default off, Settings connect/disconnect/status, api-client and account menu.
    status: pending
  - id: docs-tests
    content: Identity, secrets, assistant docs, ADR-0018, pnpm updocs, and the tests in section 11.
    status: pending
isProject: false
---

# FEAT-51 Increment-001 — Agent OAuth + `get_practice` (implementation plan)

**Status:** Plan only. No application code, infra, migrations, tests, or docs in this pull request. Bob (craft) and Blackhat (security) review this file. Implementation stays on this branch after Ford says they have cleared it. Mark Gidman merges. Mark applies Terraform and populates the assistant client secret himself. This pull request stays draft.

**Baseline:** `master` @ `c4f09a15` (2026-10-07, `Merge remote-tracking branch 'origin/feature/feat-24-bullseye-inc-002'`). The brief's `c4f09a1` is this commit. Line numbers below are from that tip.

**Locks (do not reopen):** Scope is A (Quiver Assistant OAuth client) plus exactly one read-only MCP tool, `get_practice`. Nothing in the brief's Do-not-build list. Authorization code + PKCE. No `client_credentials` and no other machine grant. Bearer access token only on the assistant path. `sub` maps to an existing DB principal. No trusted authz claims in the token. Audit on existing `audit_log` as the human. Org context is only what that human can already do in the SPA. The tool composes the four existing endpoints in the brief's table. Flag `platform.assistant_mcp`, default off. No PHI in this increment.

## Rules this implementation exercises

Cite these in the implementation PR (**R9.11**).

- **R0.1, R0.2, R1.5.** The MCP server runs inside the existing Express app. A second Fargate service is not justified. This is the charter's "One Express application" tradeoff, not a new one.
- **R3.1, R3.2, R3.4.** New HTTP handlers parse and call a service. Grant persistence and token verification are services. Controllers do not touch TypeORM.
- **R3.6.** The platform-setting env switch gains a `case` and keeps the `never` default.
- **R4.1, R4.5, R4.6, R4.9, R4.10.** Assistant HTTP errors are `sendProblem`. Request and tool schemas live in `@quiver/types`. The new api-client methods run `parseWithSchema`.
- **R5.4, R5.5.** DTOs live in `@quiver/types`. The assistant client secret uses the existing Secrets Manager loader pattern. Field encryption uses `EncryptedFieldService`. No second cipher.
- **R6.1, R6.5, R6.6, R6.7.** New env reads go through `apps/api/src/config/env.ts` and `.env.example`. Test and prod task definitions both set the new variable names. The assistant client secret is a new Secrets Manager secret. The Cognito refresh token stored on the grant is an encrypted column (ADR-0005), because it is a per-user secret, not a boot secret.
- **R7.2.** No tokens, refresh material, or ciphertext in logs or audit `details`.
- **R8.1, R8.2, R8.4.** Cognito stays in the existing `us-east-2` pools. No new CMK. No IAM users.
- **R9.10.** Schema change is a new migration registered in `data-source.ts`. Expand-only, so no `@migration-phase: contract`.
- **R10.1, R10.2, R10.5, R10.7.** Tests in section 11 assert the brief's Done-when lines, including denials. Fixtures are synthetic. No `_sandbox/` or `_localdata/`.

No new feature-catalog key. `platform.assistant_mcp` is a rollout switch, not a customer capability. Adding it to `FEATURE_KEYS` would be a new privilege surface.

## 1. Survey (`master` `c4f09a15`)

### 1.1 Session auth path

Every `/api` request today requires a Passport session. There is no Bearer path.

| Piece | Where | What is true today |
| --- | --- | --- |
| Cookie session | `apps/api/src/app.ts` lines 221–242 | `quiver.sid` (override `SESSION_COOKIE_NAME`) on `/auth` and `/api` only. `httpOnly`, `secure`, `sameSite: 'lax'`, rolling 24h. Store is `express_session`. |
| Guest cookie | same file lines 244–258 and 373 | `quiver.guest.sid` is host-only and mounted on `/guest` only. |
| Principal | `apps/api/src/middleware/principal.ts` lines 20–31 and 82–107 | Missing session, deactivated user, or deactivated org is 401 `/problems/auth-required`. Home org comes from `session.activeOrgId` or the user's default org (`resolveHomeOrgForUser`). New principal has `actingAsUserId: null` and `canAccessPhi: true` for the home org, then `attachNonclinicalScope`. |
| Impersonation | `apps/api/src/middleware/impersonation.ts` lines 14–18 | Reads `session.actingAsUserId`. Not used unless that session field is set. |
| Org context | `apps/api/src/middleware/orgContext.ts`, mounted at `app.ts` lines 311–324 | `X-Org-Context` is resolved by `CrossOrgAccessResolver` after the principal exists. |
| Audit writer | `app.ts` line 310 | `createAuditContextMiddleware` attaches `req.audit` for the whole app, including `/auth`. |
| ID token check | `apps/api/src/services/cognito/tokenVerifier.ts` lines 29–32 and 94–105 | Verifies Cognito **ID** tokens only: `iss`, `aud` = SPA app client id, `exp`, `token_use: id`, `sub`. JWKS cached 10 minutes. |
| Login | identity §5.1–5.2; `POST /auth/initiate`, `GET /auth/callback` | Code exchange, `req.login`, refresh token stored on the server session. SPA holds no tokens. |
| Refresh and logout | `apps/api/src/routes/auth.ts` lines 444–466; `revokeRefreshToken` in `apps/api/src/services/auth/tokenExchange.ts` lines 94–117 | Logout audits `LOGOUT`, calls Cognito `/oauth2/revoke` for the **SPA client's** refresh token, destroys the session. |
| SPA client secret | `apps/api/src/services/auth/loadCognitoAppClient.ts` lines 9–16 | `quiver/{env}/cognito-app-client`. Env fallback `COGNITO_APP_CLIENT_ID` / `COGNITO_APP_CLIENT_SECRET`. |

`GET /api` with `Authorization: Bearer` and no cookie is 401 today, because `principal.ts` lines 22–30 require `req.isAuthenticated()`.

### 1.2 Cognito Terraform

| Piece | Where | What is true today |
| --- | --- | --- |
| SPA app client | `infra/modules/cognito/main.tf` lines 122–172 | One client, `${name_prefix}-app`, `generate_secret = true`. `allowed_oauth_flows = ["code"]`. Scopes `openid`, `email`, `profile`. `explicit_auth_flows` are `ALLOW_USER_SRP_AUTH`, `ALLOW_REFRESH_TOKEN_AUTH`, plus `ALLOW_CUSTOM_AUTH` when email OTP is on. `enable_token_revocation = true`. No `client_credentials`. |
| Callbacks | `infra/envs/test/cognito.tf` lines 9–10; `infra/envs/prod/cognito.tf` lines 10–11 | Test: `https://api.arwaud.com/auth/callback`. Prod: `https://api.arrowaud.io/auth/callback`. Logout URL is the SPA `/logged-out`. |
| Token TTL | `infra/modules/cognito/README.md` lines 36–38; `variables.tf` | Access token default 60 minutes. Refresh default 30 days. The SPA client is not changed by this increment. |
| IdP attach | `CognitoProvisioningService.ts` lines 241–290 | `attachIdpToAppClient` / detach describe **one** client (`this.appClientId`, the SPA client) and echo every mutable field. A second client is not updated. Terraform `ignore_changes = [supported_identity_providers]` on the SPA client (main.tf lines 169–171) keeps apply from wiping runtime IdPs. |
| Secret delivery | `infra/modules/secrets/main.tf` line 35; env READMEs | Placeholder secret `quiver/{env}/cognito-app-client`. Mark pipes `terraform output -raw cognito_app_client_secret` into Secrets Manager after apply. |
| Domains | `infra/envs/test/main.tf` lines 23–25; `infra/envs/prod/main.tf` lines 25–27 | Test API `api.arwaud.com`, app `app.arwaud.com`. Prod API `api.arrowaud.io`, app `app.arrowaud.io`. |

There is no Cognito resource server and no second app client.

### 1.3 Feature flags and platform settings

`platform.assistant_mcp` does not exist.

Customer capabilities are `FEATURE_KEYS` in `packages/types/src/featureCatalog.ts` lines 7–21. They are per-org grants. Operator tools are not feature keys (file header lines 1–5). None of those keys is a global on/off switch.

Global on/off tunables are `platform_setting` (`packages/types/src/platformSettingsCatalog.ts`). `PlatformSettingValueKind` includes `'boolean'` (line 18). No boolean key is registered yet; every current key is a string, number, or the Bullseye JSON chart. Precedence is env, else DB, else catalog default (`PlatformSettingsService.getEffective`). In-process TTL is 60 seconds (`PlatformSettingsService.ts` line 64). `readEnvOverride` is an exhaustive switch (lines 98–144). Operators edit them at Platform admin → Platform settings (`requireOperator()`). The generic input renders numbers as numbers and everything else as text (`apps/web/src/routes/admin/platform-settings/index.tsx` lines 350–352), so a boolean would show as the string `"true"` / `"false"` until that form grows a checkbox.

### 1.4 Audit

| Piece | Where | What is true today |
| --- | --- | --- |
| Row | `apps/api/src/entities/AuditLog.ts` | `actor_user_id` nullable, `acting_as_user_id` nullable (lines 24–36), `action` `varchar(50)` (line 42), `resource_id` int not null (line 49), `details` JSON. Append-only repository. |
| Writer | `apps/api/src/services/audit/AuditLogWriter.ts` lines 30–64 and 84–91 | `actorUserId` defaults to `principal.homeUserId`. `actingAsUserId` defaults to `principal.actingAsUserId`. `redactDetails` redacts keys matching password / token / secret. Nested objects are redacted. Arrays are not. |
| Contract | identity §8.4 | Canonical actions are upper snake case (`LOGIN_SUCCESS`, `LOGOUT`, …). The brief's `assistant.connect` / `assistant.disconnect` are not in that list. The column has no check constraint, so the brief's names fit (longest is 21 characters). |
| These four reads | org-profile `get` (`orgProfileController.ts` lines 246–280), location `list` (lines 371–436), operating-unit `list` (lines 184–211), ops-scope `listPractices` (lines 11–54) | They do not call `req.audit.log` on success. Assistant audit cannot depend on them. |

### 1.5 The four endpoints

Mounts in `apps/api/src/app.ts`: locations line 331, operating-units line 332, org-profile line 336, ops-scope line 340. All sit behind the session principal stack (line 324).

| Part | Route file | Gate | Handler behavior on this tip |
| --- | --- | --- | --- |
| Practice details | `apps/api/src/routes/orgProfile.ts` lines 6–12 | `requireFeature(..., 'operational.facilities.manage')` on the whole router, so GET, PATCH, and DELETE share it | `get` (`orgProfileController.ts` lines 246–280) calls `assertNonclinicalAccess`, then `resolveProfileTargetOrgIdForRead` (lines 161–202). `ownerPracticeSlug` must be in IWMS ops scope or 404 `Practice not found: <slug>`. Omitted: effective org must be a practice or a practice-group Network, else 400 detail `ownerPracticeSlug is required when operating as a Network that is not a practice group`. Response shape is `OrgOperationalProfileResponse` (`packages/types/src/api/orgProfile.ts` lines 4–26): legal / DBA names, tax ID, entity structure, year founded, HQ address, acquisition date, notes, contact **slugs**. It also includes numeric `id` and `orgId`, which the SPA already receives. |
| Locations | `apps/api/src/routes/locations.ts` lines 14–18 | GET is any of `org-admin.locations.manage`, `operational.facilities.manage`, `vcp.planner`. Writes use the two manage keys only. | `list` (lines 371–436) is the caller's whole ops scope (`resolveOpsScopeOrgIds`), then nonclinical location ids. Each row has `ownerOrgSlug` (`packages/types/src/api/locations.ts` line 24) plus the business fields the brief names. |
| Operating units | `apps/api/src/routes/operatingUnits.ts` lines 12–16 | GET is any of `operational.facilities.manage`, `operational.equipment.manage`, `vcp.planner` | `list` (lines 184–211) is the whole ops scope, then nonclinical unit ids. `ownerOrgSlug`, `name`, `code`, `kind` (`leaf` / `group`), `memberLeafUnits`, `memberLocations` (`packages/types/src/api/operatingUnits.ts` lines 19–39). |
| Practice picker | `apps/api/src/routes/opsScope.ts` lines 13–21 | any of facilities, equipment, `vcp.calculator`, `vcp.planner` | `listPractices` returns `{ practices[].orgSlug, selfOrgSlug, ... }` (`opsScopeController.ts` lines 23–53). When the effective org is itself a practice, `practices` is empty and the handler adds self. |

`/api/orgs/*` is `requireOperator` (`app.ts` line 326). This increment does not call it.

### 1.6 Settings page

There is no user Settings page. The account menu is the header user dropdown. `ShellSelector` passes `onSignOut` (`apps/web/src/shells/ShellSelector.tsx` lines 176–181), and `nav-user.tsx` line 41 treats that as `minimal`, which hides the unused Account / Billing / Notifications placeholders (lines 115–141). The menu is identity, Working as, and Log out. `App.tsx` has no `/settings` route.

Platform settings (`/admin/platform-settings`) is the operator tunable page, not the connect UX.

## 2. Settled answers

### 2.1 Where the MCP server runs

**Inside `apps/api`, on the existing API task. Transport is stateless MCP Streamable HTTP. One POST endpoint.**

| Environment | MCP URL |
| --- | --- |
| Test | `https://api.arwaud.com/mcp` |
| Prod | `https://api.arrowaud.io/mcp` |
| Local | `{API_PUBLIC_BASE_URL}/mcp`, which is `http://localhost:3000/mcp` when that variable is unset (`env.ts` lines 89–94) |

Why this and not a second service:

- The tool must return the same status and problem body the SPA gets. Those are produced by the existing routers, guards, and `assertNonclinicalAccess`. An in-process dispatch runs that stack. A second service would HTTP-call back into the API and would be a new deployable, certificate, and on-call surface (**R0.1**, **R1.5**).
- Grok's connector takes a remote MCP URL. Streamable HTTP is that remote transport: one POST of JSON-RPC, no long-lived SSE connection on the API task, no stdio. The official MCP TypeScript SDK's stateless Streamable HTTP transport is the implementation. Do not invent a private protocol.
- Discovery documents, so a connector can find the broker without a hardcoded Quiver path in the bot:
  - `GET /.well-known/oauth-protected-resource` and `GET /.well-known/oauth-protected-resource/mcp` return the same document. `resource` is the MCP URL above. `authorization_servers` is the API origin.
  - `GET /.well-known/oauth-authorization-server` lists the broker endpoints in §2.3, `code`, `S256`, and scopes `openid` and `quiver/api.read`.
  - Flag off: all three, and `POST /mcp`, are **404**.

`POST /mcp` is not mounted under `/api` and not under `/guest`. It does not create `quiver.sid`.

### 2.2 How Disconnect kills access

The connector holds a refresh credential. Quiver holds the Cognito refresh token, encrypted, so Disconnect can revoke it. A grant row is checked on every Bearer call, so a still-unexpired access token dies at Quiver even when Cognito would still accept it.

**Window.** After the revoke transaction commits, the next Bearer call is 401. There is no grant-status cache. The only requests that can still succeed are ones that already passed the grant check before the commit. Access-token lifetime does not extend acceptance. Cognito access-token TTL on this client is 15 minutes; that bounds a bug that skipped the grant check. It is not the success path.

**Test.** Issue an assistant access token, call `get_practice` and get 200, Disconnect, send the same access token again and get 401, send the connector's refresh token to the token endpoint and get `invalid_grant`, and with the SPA session cookie `GET /auth/session` and a normal cookie-authenticated API call still succeed. Section 11 names the files.

Mechanism, in order:

1. One `assistant_oauth_grant` row per user and assistant client (§3). Status `active` or `revoked`.
2. Every assistant Bearer call loads that row by the DB user (from `sub`) and the allowlisted `client_id`. Status must be `active`, `deactivated_at` null, and `revoked_at` null. Otherwise 401. This lookup is not cached.
3. Disconnect (SPA session, not Bearer) sets `status = revoked` and `revoked_at`, and clears `connector_refresh_hash`, in one transaction. That alone stops the API and the connector's refresh.
4. After commit, the API decrypts `cognito_refresh_ciphertext` and calls the existing Cognito `/oauth2/revoke` path (`tokenExchange.ts` lines 94–117) with the **assistant** client id and secret. On success it nulls the ciphertext. On failure it keeps the ciphertext, writes `details.cognitoRevoke = 'failed'` on the disconnect audit row (no token), and the grant stays revoked so the API is already closed. A later Disconnect retry can call revoke again while ciphertext remains.
5. Cognito refresh-token rotation is not turned on in Terraform (AWS provider `~> 5.70` does not document a stable rotation block we should depend on). If a refresh response includes a new Cognito refresh token, the service replaces the ciphertext. The connector never receives the Cognito refresh token. It receives an opaque refresh token (§2.3). Presenting that opaque token after Disconnect fails the hash check.

Do not call `AdminUserGlobalSignOut`. That would revoke the SPA client's refresh token too, and the brief requires SPA login to keep working.

### 2.3 OAuth redirect URLs

**Cognito assistant client — exact callbacks, no wildcards:**

| Environment | Callback registered on the Cognito client |
| --- | --- |
| Test | `https://api.arwaud.com/auth/assistant/callback` |
| Prod | `https://api.arrowaud.io/auth/assistant/callback` |

That is the only redirect Cognito is allowed to make. Logout URL for this client is the SPA settings page with no query (`https://app.arwaud.com/settings/assistant`, and the prod host). It is not an OAuth redirect.

**Connector redirect URIs are not registered on the Cognito client.** They are an exact allowlist the broker checks before it redirects the browser to the connector. Cognito only ever redirects to the API callback above, which is what lets Quiver see the authorization code, store the Cognito refresh token, and revoke it on Disconnect (§2.2). Registering the connector's URI on Cognito would let a code flow finish at Cognito, and Quiver would not hold the refresh token.

Allowlist rules:

- Env `ASSISTANT_OAUTH_REDIRECT_URIS`, comma-separated, set on both test and prod task definitions (**R6.6**). Read only in `env.ts`.
- Boot rejects the process if any entry contains `*`, has userinfo, has a query or fragment, or is not `https`. Comparison is exact equality on the normalized URI (scheme, host, port, path). No prefix match and no host-only match.
- A connector `redirect_uri` that is not on the list is 400 `/problems/bad-request`. The browser is not redirected there.
- Adding a host is a pull request that adds one full URI to that env value, then Mark's Terraform apply. No console wildcard, no platform-setting URL (an operator typo would be an open redirect).

The list ships **empty of third-party URIs**. Settings Connect does not need a connector URI (§4). The actual Grok callback string is an open question (§13). Do not invent one.

## 3. Scope string

**`quiver/api.read`.**

Cognito custom scopes are resource-server scopes and must be `identifier/name`. Resource server identifier `quiver`, scope name `api.read`, scope string `quiver/api.read`. The other candidate, `quiver.read`, has no `/`, so it cannot be registered on a Cognito resource server.

The resource server defines that one scope and no write scope. The assistant app client's `allowed_oauth_scopes` are `openid` and `quiver/api.read` only. No `email`, no `profile`, no Entra or Graph scope.

## 4. OAuth broker and Bearer path

Quiver is the authorization server the connector sees. Cognito remains the place the human authenticates. The assistant client is confidential (`generate_secret = true`). The connector is a public PKCE client and never sees the client secret.

```mermaid
sequenceDiagram
    participant Connector
    participant Browser
    participant API as QuiverAPI
    participant Cognito

    Connector->>Browser: authorize redirect to API
    Browser->>API: GET /assistant/oauth/authorize
    API->>API: allowlist redirect_uri, store PKCE transaction
    API->>Browser: redirect to Cognito code plus PKCE
    Browser->>Cognito: login (IdP session often already present)
    Cognito->>API: GET /auth/assistant/callback?code
    API->>Cognito: exchange code with assistant client secret
    API->>API: encrypt Cognito refresh on the grant
    API->>Browser: redirect to connector with Quiver code
    Connector->>API: POST /assistant/oauth/token
    API-->>Connector: Cognito access token plus opaque refresh
    Connector->>API: POST /mcp Authorization Bearer
```

Endpoints (flag off → 404, except where noted):

| Method and path | Who calls it | Behavior |
| --- | --- | --- |
| `GET /assistant/oauth/authorize` | Connector, via the browser | Requires `response_type=code`, `code_challenge_method=S256`, `scope` exactly `openid quiver/api.read` (order-independent, no extras), and an allowlisted `redirect_uri`. Stores a 10-minute transaction. Redirects to Cognito. Does not mint `quiver.sid`. |
| `GET /auth/assistant/connect` | Settings, browser, SPA session required | Same Cognito leg, but the return is `302` to `{SPA_BASE_URL}/settings/assistant?status=connected` with no code and no token. Missing session redirects to the SPA sign-in page. |
| `GET /auth/assistant/callback` | Cognito | Exchanges the code. `sub` must already equal `user.cognito_sub`. Unknown sub, deactivated user, or `sub` that does not match the SPA session user (Settings path) fails closed and does not insert a user or bind a sub. Writes or reactivates the grant. |
| `POST /assistant/oauth/token` | Connector | `authorization_code` (PKCE verifier) or `refresh_token` (opaque). Returns the Cognito **access** token and a new opaque refresh (rotated on each refresh). Rejects `client_credentials` and every other `grant_type`. |
| `POST /assistant/oauth/revoke` | Connector | Revokes the opaque refresh the same way Disconnect does, including the Cognito revoke. |

Already logged in: the Settings path and, when `quiver.sid` is present on authorize, the connector path look up the user's auth domain and set Cognito `identity_provider` the way `AuthDomainResolver` does today. That is why Entra often does not prompt again. The API still performs the code exchange. It does not mint an assistant token from the session alone.

Cognito assistant client (new resource in `infra/modules/cognito`, wired from test and prod):

- Name `${name_prefix}-assistant`.
- `allowed_oauth_flows = ["code"]` only. No `client_credentials`.
- `explicit_auth_flows = ["ALLOW_REFRESH_TOKEN_AUTH"]` only. No SRP, no custom auth, no `ALLOW_USER_PASSWORD_AUTH`, no `ALLOW_ADMIN_USER_PASSWORD_AUTH`.
- `access_token_validity = 15` minutes. `refresh_token_validity = 30` days. `enable_token_revocation = true`.
- `callback_urls` and `logout_urls` are the exact URLs in §2.3.
- `lifecycle.ignore_changes = [supported_identity_providers]`, same reason as the SPA client.
- Client id → ECS env `COGNITO_ASSISTANT_APP_CLIENT_ID` (not a secret).
- Client secret → Secrets Manager `quiver/{env}/cognito-assistant-app-client`, JSON `{ clientId, clientSecret }`, central CMK, populated by Mark after apply the same way as `cognito-app-client`. New `SecretsLoader` helper. Not committed. Not logged.

IdP attach and detach (`CognitoProvisioningService.ts` lines 241–290) must update **both** clients. Each update describes that client and echoes that client's fields. A test must show the assistant client's scopes and callback URLs are unchanged after an attach. Drift reconciliation must compare both clients.

### 4.1 Bearer verification

New `CognitoAccessTokenVerifier`. Do not reuse `CognitoIdTokenVerifier`: that class requires `token_use: id` and `aud` equal to the SPA client id (`tokenVerifier.ts` lines 94–105).

On an assistant request the verifier checks:

- Signature against the existing pool JWKS.
- `iss` equals `buildCognitoIssuerIdToken` for this pool.
- `exp` (5 second clock skew, same as the ID verifier).
- `token_use === 'access'`.
- `client_id` equals the assistant client id. SPA client id is rejected. A token with no `client_id` is rejected.
- `scope` contains `quiver/api.read` as a whole space-delimited scope, not as a substring.
- `sub` is a non-empty string.

Cognito access tokens do not include `aud`. Section 13 asks Blackhat to confirm that `client_id` plus the resource-server scope is the audience check. Do not add a user-pool pre-token Lambda to inject `aud` unless they say so: `lambda_config` is pool-wide and a failure there breaks SPA login.

Then:

- Flag off → 401 `/problems/auth-required`. Do not fall through to the cookie.
- No active grant → 401.
- Load `user` by `cognito_sub`. Missing or deactivated → 401. Do not JIT. Do not write `cognito_sub`.
- Build the principal with the same home-org function the session path uses, passing **no** `activeOrgId`. That is the user's default org. `actingAsUserId` stays null. `canAccessPhi` is the home-org value (`true`), then `attachNonclinicalScope`. Impersonation middleware returns immediately when the request was authenticated by Bearer, even if a `quiver.sid` with `actingAsUserId` is also present.
- `X-Org-Context`, when the caller sent it, still runs through `createOrgContextMiddleware`. The tool does not invent the header.
- Bearer present and invalid → 401. No cookie fallback.
- Bearer on a route that is not in the allowlist below → 401, including writes on the same routers (`POST /api/locations` and the rest). SPA cookie calls are unchanged because they do not send `Authorization: Bearer`.

Allowlist (method + path, no prefix match):

- `GET /api/org-profile`
- `GET /api/locations`
- `GET /api/operating-units`
- `GET /api/ops-scope/practices`

`POST /mcp` is the fifth assistant surface. It verifies the same Bearer rules and then runs the tool.

Omitted `practiceSlug` therefore means the default org, not the hat selected in the SPA. A connector that needs another org the human can already open sends `X-Org-Context`. Section 13 records that as a confirm, with this as the planned behavior.

### 4.2 `get_practice`

Input schema in `@quiver/types`: `{ practiceSlug?: string }` where the string is the existing slug rule (`packages/types/src/schemas/_fields.ts` lines 19–26, 1–24 alphanumeric). Anything else is 400 from the tool and does not call the APIs.

Composition is in-process. The tool service takes a port `compose(method, path, query, headers) → { status, body }`. The production port calls the already-mounted Express `app.handle` with a request the tool builds. That request carries:

- `Authorization: Bearer` set to the same access token the MCP request presented.
- `X-Org-Context` only when the MCP request included it.
- No `Cookie`. No URL, host, or path taken from the model. The four paths are constants. `practiceSlug` is copied into the `ownerPracticeSlug` query only after the slug schema accepts it.

An internal symbol on that request object (not a header a client can send) tells the Bearer audit path not to write a second row. External clients cannot set the symbol. This is not a network loopback, so there is no SSRF target. Do not `fetch` `127.0.0.1` or `API_PUBLIC_BASE_URL`.

Calls, matching the brief:

| Part | Call |
| --- | --- |
| Practice | `GET /api/org-profile` with `ownerPracticeSlug` when the input has one, and without it when the input does not |
| Locations | `GET /api/locations` with no extra query (SPA default: active rows only) |
| Operating units | `GET /api/operating-units` with no extra query |
| Picker | `GET /api/ops-scope/practices` when the input has a slug (to decide 404) and when org-profile returns the Network 400 |

Resolution:

- **Slug provided.** If `orgSlug` is not in the ops-scope practice list and is not `selfOrgSlug` on a practice self row, the tool returns **404** for the whole call and does not return locations or operating units. The problem detail matches the SPA: `Practice not found: <slug>`.
- **Slug omitted and org-profile is 400.** Return that problem body as `practice` and the ops-scope JSON as `practices`. Do not call locations or operating units (those lists are the whole ops scope, and the tool must not return them unfiltered).
- **Otherwise.** `resolvedSlug` is the input slug, or `principal.effectiveOrgSlug` when the input is omitted. Keep location and operating-unit rows whose `ownerOrgSlug === resolvedSlug`. A practice-group hat with no `practiceSlug` therefore returns the group's own profile and only rows owned by that group's slug. Member practices are not unioned in. The caller passes `practiceSlug` for one of them.
- A 403 (or any other non-200) on one part becomes `{ status, problem }` for that part. The other parts are still returned. A denial does not widen the rest.

Output is the endpoint JSON, not a new field set. Numeric `id` / `orgId` stay because the SPA responses include them. Do not add fields. Do not call `/api/orgs/*`.

One audit row for the MCP call (§5), `details.mcpTool = 'get_practice'`.

## 5. Audit

Use `req.audit.log`. Do not add a table.

| Event | When | `action` | `resource_type` | `resource_id` | `details` |
| --- | --- | --- | --- | --- | --- |
| Connect | Grant becomes active | `assistant.connect` | `assistant_oauth_grant` | grant numeric id | `authMethod=oauth_bearer_assistant`, `oauthClientId` |
| Disconnect | Revoke transaction commits | `assistant.disconnect` | `assistant_oauth_grant` | grant numeric id | same, plus `cognitoRevoke` of `ok` or `failed` |
| Tool | `get_practice` invoked | `assistant.mcp` | `assistant_oauth_grant` | grant numeric id | same, plus `mcpTool=get_practice` |
| Direct Bearer read | Allowlisted GET not marked as internal composition | `assistant.api` | `assistant_oauth_grant` | grant numeric id | `authMethod` and `oauthClientId`, no `mcpTool` |

`actor_user_id` is `principal.homeUserId`. The writer already does that (`AuditLogWriter.ts` lines 84–85). Pass `actingAsUserId: null` explicitly so a future default cannot fill impersonation. `effective_org_id` is the principal's effective org after org-context middleware.

Never put access tokens, refresh tokens, authorization codes, PKCE verifiers, or ciphertext in `details`. `oauthClientId` does not match the redaction regex; that is fine because the client id is not a secret. Do not log the `Authorization` header. Identity §8.4 gains these four action names even though they are not upper snake case; the brief locks the connect and disconnect strings.

Denied Bearer attempts (bad signature, wrong client, flag off, revoked grant) write `LOGIN_FAILURE` with a `reason` code and no token material, `actor_user_id` set when `sub` mapped to a user and null otherwise. Reasons are stable strings: `flag_off`, `bad_token`, `wrong_client`, `wrong_scope`, `grant_revoked`, `user_unknown`, `user_deactivated`.

## 6. Data model

Migration `apps/api/src/migrations/1745645100115-AssistantOauthGrant.ts`, class registered in `apps/api/src/db/data-source.ts` next to `NoahEsEventCreatedIndex1745645100114` (import line 193, array line 469). `up()` is `CREATE TABLE` only. Contract lint allows that. `down()` may `DROP TABLE`. No `@migration-phase: contract`. No new `NOT NULL` column on an existing table.

### 6.1 `assistant_oauth_grant`

Soft-revoked, never hard-deleted. One row per (`user_id`, `oauth_client_id`); reconnect reactivates it.

| Column | Notes |
| --- | --- |
| `id` | int PK. Audit `resource_id` only. Not a client handle. |
| `slug` | `generateSlug()`, unique. Public handle. Encryption-context `subject`. |
| `user_id` | FK `user.id` `ON DELETE RESTRICT`. |
| `oauth_client_id` | varchar(128). Assistant client id. Not a secret. |
| `status` | `active` or `revoked`. |
| `cognito_refresh_ciphertext` | text, nullable. `EncryptedFieldService` purpose `assistant_oauth.refresh` (add to the union in `EncryptedFieldService.ts` lines 3–9). Context `{ env, purpose, subject: slug }`. Null after a successful Cognito revoke. |
| `connector_refresh_hash` | char(64), nullable. SHA-256 of the opaque refresh. Cleared on revoke. |
| `connected_at`, `revoked_at`, `deactivated_at` | datetimes. `deactivated_at` is unused by Disconnect (status + `revoked_at` is the kill). It exists so a later admin retire is a soft delete. |
| `created_at`, `updated_at` | datetimes. |

Unique key on (`user_id`, `oauth_client_id`).

If the Cognito refresh token exceeds the 4 KB plaintext cap, connect fails with 502 and no active grant. No plaintext column. That is ADR-0005's loud failure.

### 6.2 `assistant_oauth_transaction`

Ephemeral PKCE dance, same class as `auth_otp_attempt` (hard-deleted past `expires_at`, 10-minute TTL). Identity §2.8 gains a named exception for this table. It is not an org-graph or audit row.

Columns: `slug`, nullable `user_id`, `connector_redirect_uri`, `connector_state`, `connector_code_challenge`, `cognito_pkce_verifier_ciphertext` (same field purpose, subject = transaction slug), `cognito_state_hash`, nullable `authorization_code_hash`, `expires_at`, nullable `consumed_at`. Consumed and expired rows are deleted. The authorization code and the opaque refresh are stored only as hashes.

## 7. Flag and Settings UX

**Flag.** Catalog key `platform.assistant_mcp`, group `platform`, field `assistantMcp`, `valueKind: 'boolean'`, `defaultValue: false`, env `PLATFORM_ASSISTANT_MCP`. Catalog default matches the `env.ts` fallback (`false`). Env wins when set to `true` or `false`; an empty or non-boolean value is not an override (same pattern as the numeric readers). Do not set the env in test or prod Terraform, so the catalog default stays off until an operator saves `true`. "Do not unflag in prod until Mark says" is that save, or a later task-def env, not a code change.

The assistant auth path calls a method on `PlatformSettingsService` that uses the same precedence and **does not use the 60-second cache**. One primary-key read. A kill switch that waited on the cache would stay open for up to a minute on other tasks.

Platform settings form: boolean keys render as a checkbox, not `String(false)`. The new group card is "Assistant". Saving still audits `platform_setting.updated`. Fixtures that send a full settings body must include `platform.assistantMcp`.

**When the flag is off**

- Settings Connect, Disconnect, authorize, token, revoke, well-known, and `POST /mcp` are 404.
- A Bearer access token on the allowlisted GETs is 401.
- The Settings page is reachable and shows the off state (below). No Connect button.

**Settings page.** Route `/settings/assistant` inside the authenticated shell in `App.tsx`. Not gated by an IWMS feature. Any signed-in user may connect; the tool still returns the SPA's 403 when they lack a feature.

Account menu: add an optional link slot on the core-ui user dropdown (the minimal menu stays free of the placeholder Account/Billing items). Web passes "Assistant" → `/settings/assistant` only when status says the flag is on.

API (session cookie, principal stack, not `requireOperator`, not a feature guard, no PHI):

| Method and path | Flag off | Flag on |
| --- | --- | --- |
| `GET /api/me/assistant-grant` | 200 `{ enabled: false }` | 200 `{ enabled: true, status: 'none' \| 'connected' \| 'revoked', slug, connectedAt }` |
| `POST /api/me/assistant-grant/disconnect` | 404 | Revoke as in §2.2. 204. |

No ciphertext, hash, or token in the JSON. `packages/api-client` methods `assistantGrant.get` and `assistantGrant.disconnect` parse the response schema. The page imports them. Connect is a full navigation to `GET /auth/assistant/connect` so the session cookie is sent. `assistantGrant.connectPath()` returns that path. The UI imports it.

Page states:

- **Loading.** Skeleton.
- **Error.** The problem message and a retry. Disconnect disabled.
- **Flag off.** "Assistant connection is not available." No Connect, no Disconnect.
- **None / revoked.** Status text "Not connected" or "Disconnected", and Connect.
- **Connected.** "Connected", the connected time, and Disconnect. Disconnect does not call logout and does not call `resetAllQueries` (no org switch, no PHI cache to drop). It invalidates the assistant-grant query only.

## 8. Threats

| Threat | How this plan closes it |
| --- | --- |
| Token confusion (SPA access token, SPA ID token, raw Entra token, opaque refresh used as Bearer) | Issuer, signature, `token_use=access`, assistant `client_id` allowlist, and scope `quiver/api.read`. Entra tokens fail `iss`. SPA tokens fail `client_id`. ID tokens fail `token_use`. Opaque refresh fails JWT verification. Tests in section 11 send each one. |
| Cookie and Bearer mixed, or impersonation carried onto the assistant | Bearer present → no cookie fallback. Impersonation middleware no-ops. `acting_as_user_id` is null. Session `actingAsUserId` is not read. |
| Replay after Disconnect | Grant row checked every call, no cache. Opaque refresh hash cleared in the same transaction. Cognito refresh revoked after commit. Replay test uses the original access token. |
| Org escalation | Same `CrossOrgAccessResolver` and the same feature guards. No grant-replace route. No agent-only org switch. Tool does not set `X-Org-Context` itself. `/api/orgs/*` is not called. Bearer writes are 401. |
| Guest token reuse | MCP and the broker are not on `/guest` and do not read `quiver.guest.sid`. |
| SSRF / loopback in composition | In-process `app.handle` to four constant paths. Slug schema before the query string. No `fetch` of user input or of the public API origin. |
| Open redirect | Connector `redirect_uri` exact-matched to the env allowlist. No wildcards. Settings return URL is `SPA_BASE_URL` plus a fixed path, not a caller-supplied `next`. |
| Error leakage | `sendProblem` only. Tool parts embed that problem JSON. No stack, SQL, token, or `Authorization` value. Audit redaction stays. |
| Rate limit | `TypeOrmRateLimitStore`, same as auth initiate. Authorize 10/min/IP, token 20/min/IP, MCP 60/min/user and 120/min/IP. Over the limit: 429 `/problems/rate-limited`. Integration runs use the same raised ceiling pattern as `authInitiateRateLimitMax`. |
| Flag left on by the 60s settings cache | Assistant flag read bypasses that cache. |
| Refresh token in the database | App-fields CMK, purpose-scoped context, ciphertext never in API responses. Over 4 KB fails the connect. |
| Second identity | Unknown `sub` does not insert `user` and does not set `cognito_sub`. |

## 9. What the implementation ships (after this plan is cleared)

Types → services and routes with the guards in §4 and §7 → `packages/api-client` → Settings page → docs and `pnpm updocs` → audit → the tests in section 11.

Terraform for the client, resource server, secret placeholder, and task env is in the implementation PR. Nobody runs `terraform apply` from the agent. Mark does.

New ADR `docs/adr/0018-assistant-oauth-broker.md`: Quiver brokers Cognito so Disconnect can revoke a refresh token the connector would otherwise be the only holder of. Revisit if Cognito grows a per-client admin revoke that does not need the refresh token. Index it in `docs/adr/README.md`.

## 10. Docs

Update these in the implementation, then `pnpm updocs` (they are on the operator-docs manifest, or will be):

| Doc | Change |
| --- | --- |
| `docs/identity-and-auth-architecture.md` | §2 entities and the transaction hard-delete exception. §4 Bearer branch (no session). §5 assistant broker, separate from the SPA callback. §8.4 the four assistant actions. §9 routes. §10.1 the new env vars. §10.2 `quiver/{env}/cognito-assistant-app-client`. |
| `docs/identity-and-auth-operations.md` | How an operator turns the flag on, what Connect / Disconnect does, and that SPA login is unaffected. |
| `docs/secrets-and-encryption.md` | New Secrets Manager secret, and purpose `assistant_oauth.refresh`. Ciphertext never in list/get. |
| `docs/assistant-mcp-architecture.md` | New. Broker, Bearer rules, `get_practice` composition, flag. |
| `docs/assistant-mcp-operations.md` | New. Settings connect, MCP URLs per env, how a connector redirect URI is added. |
| `apps/api/src/operatorDocs/manifest.ts` | Entries for the two new root docs. Group `identity`. |

Do not add `AGENTS.md`, this plan, or `docs/adr/*` to the manifest. ADR lives under `docs/adr/`, which operators do not get. Do not link operator docs at repo-only paths.

`apps/api/.env.example` documents `COGNITO_ASSISTANT_APP_CLIENT_ID`, `PLATFORM_ASSISTANT_MCP`, and `ASSISTANT_OAUTH_REDIRECT_URIS` with empty or obviously fake placeholders.

## 11. Tests

Each row is a behavior the brief or this plan requires. Assert the HTTP status, the body, and the audit row. Do not assert private call counts.

| Done-when / rule | Test | Outcome |
| --- | --- | --- |
| Connect without a second identity | Integration, existing user with `cognito_sub` | Settings connect (session cookie) ends `active` on that user. User count unchanged. `cognito_sub` unchanged. Audit `assistant.connect`, `actor_user_id` = that user, `acting_as_user_id` null, details have `oauthClientId` and no token string. |
| Unknown sub | Integration | Callback does not insert `user`. Grant stays absent. Client sees the failure redirect with no token in the query. |
| `get_practice` matches the SPA | Integration, user who can read all three | MCP result `practice`, filtered `locations`, and filtered `operatingUnits` deep-equal the three cookie GETs (locations and units filtered by the same `ownerOrgSlug` the tool uses). |
| Same 403 the SPA returns | Integration, user missing `operational.facilities.manage` but holding `vcp.planner` | `practice` is the org-profile 403 problem. Locations still return if the SPA's location GET would. A missing feature does not get filled with data. |
| Same 400 the SPA returns | Integration, Network that is not a practice group, no `practiceSlug` | `practice` is the 400 problem with the SPA detail string. `practices` equals `GET /api/ops-scope/practices`. Locations and operating units are absent. |
| Out-of-scope practice | Integration | `practiceSlug` not in the ops-scope list → MCP **404**, problem detail `Practice not found: <slug>`. No location payload. |
| Malformed slug | API test | 400. Compose port is not called. |
| Disconnect stops assistant access | Integration | After Disconnect, the same access token is 401 on `POST /mcp` and on `GET /api/org-profile`. Token endpoint with the old opaque refresh is `invalid_grant`. Grant `status` is `revoked`. |
| SPA login still works | Same test, same user | `GET /auth/session` with `quiver.sid` is 200. A cookie `GET` of an existing route that user can call is 200. `express_session` row still present. Logout is a separate request. |
| Audit of the tool | Integration | The `get_practice` row has `actor_user_id` = human, `acting_as_user_id` null, `details.authMethod = oauth_bearer_assistant`, `details.oauthClientId` = assistant client id, `details.mcpTool = get_practice`. The access token string is not in `details`. |
| Flag off | Integration, flag false | Connect URL 404. `POST /mcp` 404. Bearer on `GET /api/org-profile` 401. Settings status `{ enabled: false }`. Cookie SPA call still 200. |
| Flag on is explicit | Platform settings test | Catalog default false. Env `PLATFORM_ASSISTANT_MCP=true` wins. Garbage env does not. |
| Wrong tokens | API test with the test JWKS helper | SPA-client access token, ID token (`token_use=id`), wrong `iss`, expired `exp`, missing scope, and a non-JWT each 401. |
| No cookie fallback | API test | Invalid Bearer plus a valid session cookie is 401, not the cookie user. |
| No impersonation | API test | Session has `actingAsUserId`. Bearer call's audit `acting_as_user_id` is null and the principal user is the token's human. |
| Writes rejected | API test | Bearer `POST /api/locations` and Bearer `PATCH /api/org-profile` are 401. Cookie POST still reaches the existing guard. |
| PHI route not opened | API test | Bearer `POST /api/bullseye/preview` (or another PHI route on this tip) is 401. |
| Org header | Integration | `X-Org-Context` for an org the user cannot access is the SPA's 403 `/problems/cross-org-denied`. An allowed org matches the cookie call with that header. |
| Open redirect | API test | `redirect_uri` off the allowlist, and one with `*`, is 400 and does not redirect. |
| Rate limit | API test | Token endpoint over the ceiling is 429 `/problems/rate-limited`. |
| UI | `apps/web` test | Flag off: no Connect button. Connected: Disconnect calls `assistantGrant.disconnect` and does not call `auth.logout`. Error state renders. Loading state renders. |
| IdP attach isolation | `CognitoProvisioningService` test | Attach updates both client ids. Assistant callback URLs and `quiver/api.read` are still on the assistant update input. |

Rebuild `@quiver/types` before API tests that import the new schemas (**R4.10**).

## 12. Out of scope

- Any MCP tool other than `get_practice`, including the rest of the IWMS pack (Increment-002) and dashboard aggregates (Increment-003).
- Write or mutation tools, and Bearer acceptance on any route outside §4.1.
- React SPA landmarks, scraping, or an agent-navigable UI.
- A bot Entra application, Graph scopes, or a shared bot principal.
- `acting_as_user_id` for assistant calls, grant-replace, guest tokens, and minting `quiver.sid` for assistants.
- Reusing the SPA Cognito client. Changing the SPA client's TTL, scopes, or callbacks.
- `client_credentials` or any machine grant.
- Shipping `AGENTS.md` or this plan into deploy or `/admin/docs`.
- FEAT-46, Bedrock, and prompt logs.
- First-party Grok catalog listing.
- Terraform apply, unflagging prod, and merging this pull request.
- PHI to a non-BAA assistant host. Not this increment's data.

## 13. Open questions

The brief's product scope is closed. These three are implementation facts the brief does not decide. Do not guess past them in code; the recommendations below are what this plan will implement if review agrees.

1. **Audience claim.** Cognito access tokens have no `aud`. This plan treats audience as `client_id` ∈ {assistant client} plus scope `quiver/api.read`. A pool pre-token Lambda could inject `aud`, and it would also run on SPA token issue. Confirm the `client_id` + scope check is enough.
2. **Connector redirect URI.** The Grok (or other) callback URL is not in the brief or the repo. The allowlist ships with no third-party entries. Settings Connect still works. A connector cannot complete OAuth until Mark adds the exact `https` URI. Do not invent a Grok URL.
3. **Omitted `practiceSlug` and the SPA hat.** Bearer has no `session.activeOrgId`, so the omitted slug resolves to the user's default org, not the hat selected in the SPA. `X-Org-Context` still works when that human could send it. This plan does not snapshot the hat onto the grant (it would go stale and would be an agent-only org pin). Confirm the default-org behavior.
