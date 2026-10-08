---
name: FEAT-51 Increment-001 Agent OAuth and get_practice
overview: Implementation. Mark closed BH-51-1-4 option (a) on 2026-10-07. Platform-org users cannot connect, and the Bearer path repeats that check.
todos:
  - id: cognito-broker
    content: Broker services, grant state machine, consent POST, origin_jti binding, refresh reuse revoke, split encryption purposes.
    status: completed
  - id: mcp-get-practice
    content: In-process MCP get_practice via createComposedRequest, authn.via=mcp, shared allowlist.
    status: completed
  - id: settings-flag
    content: platform.assistant_mcp default off, render-only Settings Connect, consent page, api-client.
    status: completed
  - id: docs-tests
    content: Docs, ADR-0018, pnpm updocs, and the section 11 tests including 90% on the new modules. Mark's operator choice first.
    status: completed
  - id: practice-switching
    content: Delta only. list_practices, per-call practiceSlug, and the 716597fb follow-ups. No application code this round.
    status: pending
isProject: false
---

# FEAT-51 Increment-001 — Agent OAuth + `get_practice` (implementation plan)

**Status:** Implemented on this branch. Craft passed tip `80bd89b9`. Blackhat cleared it with nits. Mark closed BH-51-1-4 as option (a) on 2026-10-07 (§13). Mark Gidman merges. Mark applies Terraform and populates the assistant client secret himself. This pull request stays draft.

**Delta (2026-10-08).** Mark added practice switching, with the ruling from Blackhat and LeBron. Bob and Blackhat returned changes-needed on the plan at `e371fa8e`. The section **Delta: practice switching** at the end of this file is the rewritten proposal. It is not implemented. No application code in this round.

**Baseline:** `master` @ `c4f09a15` (2026-10-07, `Merge remote-tracking branch 'origin/feature/feat-24-bullseye-inc-002'`). The brief's `c4f09a1` is this commit. Line numbers below are from that tip.

## Review fold (2026-10-07, tip `2409269d`)

Direction from both reviews stands: in-process MCP, Quiver brokers Cognito, grant checked on every Bearer call, no `client_credentials`.

**Closed.**

- **Q1 audience.** `client_id` allowlist plus an exact scope set `{openid, quiver/api.read}` is the audience check. No pre-token Lambda. Verifier extras from BH-51-1-5 are in §4.1 through §4.3.
- **Q2 redirects.** The connector allowlist ships empty. Mark adds each exact `https` URI later. Each addition gets a Blackhat glance (exact `https`, owned by the connector vendor).
- **Q3 omitted `practiceSlug`.** Resolves to the user's default (home) org. The grant does not store a hat. `X-Org-Context` stays limited to what that human can already do in the SPA.

**Closed by Mark (2026-10-07).** BH-51-1-4 is option (a). Connect fails closed for a platform-org home with `operator_not_allowed`. The Bearer authenticator repeats that check on every call. Option (b) is not implemented.

**Locks (do not reopen):** Scope is A (Quiver Assistant OAuth client) plus exactly one read-only MCP tool, `get_practice`. Nothing in the brief's Do-not-build list. Authorization code + PKCE. No `client_credentials` and no other machine grant. Bearer access token only on the assistant path. `sub` maps to an existing DB principal. No trusted authz claims in the token. Audit on existing `audit_log` as the human. Org context is only what that human can already do in the SPA. The tool composes the four existing endpoints in the brief's table. Flag `platform.assistant_mcp`, default off. No PHI in this increment.

## Review fold round 2 (2026-10-07, tip `2f93466a`)

Blackhat is clear with nits. Bob's remaining items need no restructure. Mark later closed BH-51-1-4 as option (a); see §13. Option (b) is not in this plan.

- The transaction service calls `AssistantGrantService.revoke`. It never updates `assistant_oauth_grant` itself.
- **B5.** The Cognito refresh waits on the transaction until Approve. Deny and expiry revoke it. `/assistant/oauth/token` mints access tokens from the stored refresh.
- **B6.** `via:'mcp'` is `isComposedRequest()` on a private `WeakSet`. Inner requests copy the outer IP and are exempt from the four-GET limiter (120/min/IP).
- **B7 / Blackhat N-2.** Under (a), the authenticator also returns `operator_not_allowed` on every call. The home org can change after connect. Mark picked (a) on 2026-10-07.
- **Blackhat N-1.** The loser of a concurrent refresh is reuse and revokes the grant. No grace window.
- **N9.** Cognito revoke runs after the database commit, including on refresh reuse.
- **N10.** Each transition writes at most one audit row.
- **N11.** Replaying an old code after reconnect, which revokes the new grant, is accepted.
- **N12.** `POST /assistant/oauth/revoke` has a spec and a test.
- **N13.** Code replay is one test row.
- **Blackhat N-3.** A stuck `cognitoRevoke=failed` ciphertext emits the log counter `assistant_cognito_revoke_pending`.

## Rules this implementation exercises

Cite these in the implementation PR (**R9.11**).

- **R0.1, R0.2, R1.5.** The MCP server runs inside the existing Express app. A second Fargate service is not justified. This is the charter's "One Express application" tradeoff, not a new one.
- **R3.1, R3.2, R3.3, R3.4, R3.5.** Thin routers. `AssistantGrantService` is the only writer of `assistant_oauth_grant`. Transaction `kind` is one exhaustive switch. Org scoping stays inside the existing routers (there is no `scopedRepository`). New controllers do not touch TypeORM.
- **R3.6.** The platform-setting env switch gains a `case` and keeps the `never` default.
- **R4.1, R4.5, R4.6, R4.9, R4.10.** Assistant HTTP errors are `sendProblem`. Request and tool schemas live in `@quiver/types`. The new api-client methods run `parseWithSchema`.
- **R5.4, R5.5.** DTOs live in `@quiver/types`. The access-token verifier shares the JWKS and issuer helper with `CognitoIdTokenVerifier`. Field encryption uses `EncryptedFieldService`. No second cipher. The MCP surface is a thin JSON-RPC handler in `assistantMcp.ts` (initialize, tools/list, tools/call). The official SDK was not added: the allowlist, composed-request audit rule, and origin check run before any tool, and a second Zod peer was not worth it (**R9.7**). The tool schema stays in `@quiver/types`.
- **R6.1, R6.5, R6.6, R6.7.** New env reads go through `apps/api/src/config/env.ts` and `.env.example`. Test and prod task definitions both set the new variable names. The assistant client secret is a new Secrets Manager secret. The Cognito refresh token stored on the grant is an encrypted column (ADR-0005), because it is a per-user secret, not a boot secret.
- **R7.2.** No tokens, refresh material, or ciphertext in logs or audit `details`.
- **R8.1, R8.2, R8.4.** Cognito stays in the existing `us-east-2` pools. No new CMK. No IAM users.
- **R9.10.** Schema change is a new migration registered in `data-source.ts`. Expand-only, so no `@migration-phase: contract`.
- **R10.1, R10.2, R10.3, R10.5, R10.7.** Tests in §11 assert the brief's Done-when lines, including denials. The new modules are at or above 90% line and branch coverage, reported in the implementation PR. The repo-wide coverage gate stays aspirational. Fixtures are synthetic. No `_sandbox/` or `_localdata/`.

No new feature-catalog key. `platform.assistant_mcp` is a rollout switch, not a customer capability. Adding it to `FEATURE_KEYS` would be a new privilege surface.

## 1. Survey (`master` `c4f09a15`)

### 1.1 Session auth path

Every `/api` request today requires a Passport session. There is no Bearer path.

| Piece | Where | What is true today |
| --- | --- | --- |
| Cookie session | `apps/api/src/app.ts` lines 221–242 | `quiver.sid` (override `SESSION_COOKIE_NAME`) on `/auth` and `/api` only (line 240). `httpOnly`, `secure`, `sameSite: 'lax'`, rolling 24h. Store is `express_session`. A route outside those two mounts cannot read the session. |
| Guest cookie | same file lines 244–258 and 373 | `quiver.guest.sid` is host-only and mounted on `/guest` only. |
| Principal | `apps/api/src/middleware/principal.ts` lines 20–31 and 82–107 | Missing session, deactivated user, or deactivated org is 401 `/problems/auth-required`. Home org comes from `session.activeOrgId` or the user's default org (`resolveHomeOrgForUser`). New principal has `actingAsUserId: null` and `canAccessPhi: true` for the home org, then `attachNonclinicalScope`. |
| Impersonation | `apps/api/src/middleware/impersonation.ts` lines 14–18 | Reads `session.actingAsUserId`. Not used unless that session field is set. |
| Operator | `apps/api/src/services/authz/operatorAccess.ts` lines 12–14 | `isOperator` is `homeIsAdmin && homeOrgType === platform && actingAsUserId == null`. |
| Org context | `apps/api/src/middleware/orgContext.ts` lines 64–68 and 93, mounted at `app.ts` lines 311–324 | `X-Org-Context` calls `CrossOrgAccessResolver` with `isPlatformAdmin: isOperator(p)`. An operator match becomes unrestricted nonclinical scope. |
| Cognito refresh | `apps/api/src/services/auth/tokenExchange.ts` lines 61–71 | `refreshWithRefreshToken` needs `cognitoUsername` to build `SECRET_HASH` when the client has a secret. The SPA keeps that username on the session. |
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
| Writer | `apps/api/src/services/audit/AuditLogWriter.ts` lines 30–64, 84–91, and 96 | `actorUserId` defaults to `principal.homeUserId`. `actingAsUserId` defaults to `principal.actingAsUserId`. Missing `actorOrgId` throws. `redactDetails` redacts keys matching password / token / secret. The request path stored on the row has the query stripped. |
| Pre-login org | `apps/api/src/routes/auth.ts` lines 289–298 | `LOGIN_FAILURE` with no principal sets `actorOrgId: getAuthSystemAuditOrgId()`. The OTP path puts `e.message` in `details`. The assistant path must not copy that. |
| Field cipher | `apps/api/src/services/crypto/EncryptedFieldService.ts` lines 3–9 and 41 | Purpose is a closed union. `MAX_PLAINTEXT_BYTES` is 3072, not 4096. |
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
- Grok's connector takes a remote MCP URL. Streamable HTTP is that remote transport: one POST of JSON-RPC, no long-lived SSE connection on the API task, no stdio. Use the official MCP TypeScript SDK's stateless Streamable HTTP transport. Pin `@modelcontextprotocol/sdk` in `apps/api`. Its Zod peer must resolve to the workspace Zod 4 (**R9.7**). The tool's input and output schemas stay in `@quiver/types`.
- Discovery documents:
  - `GET /.well-known/oauth-protected-resource` and `GET /.well-known/oauth-protected-resource/mcp` return the same document. `resource` is the MCP URL. `authorization_servers` is the API origin.
  - `GET /.well-known/oauth-authorization-server` lists the endpoints in §4, `code`, `S256`, and scopes `openid` and `quiver/api.read`. `authorization_endpoint` is `/auth/assistant/authorize` (session mount). `token_endpoint` and `revocation_endpoint` stay session-less under `/assistant/oauth/`.
  - Flag off: all three, and `POST /mcp`, are **404**.
- `POST /mcp` rejects a request whose `Origin` is present and not an origin of an allowlisted connector redirect URI. A missing `Origin` (non-browser connector) is allowed. While the allowlist is empty, any `Origin` is rejected. 401 responses include `WWW-Authenticate: Bearer resource_metadata="<API origin>/.well-known/oauth-protected-resource"`.
- `POST /mcp` is not under `/api` or `/guest`. It does not create `quiver.sid`.

### 2.2 How Disconnect kills access

The connector holds an opaque refresh. Quiver holds the Cognito refresh, encrypted, so Disconnect can revoke it. Every Bearer call checks the grant row and the current Cognito refresh session. A still-unexpired access token from a previous session is 401.

**Window.** After the revoke transaction commits, the next Bearer call is 401. There is no grant-status cache. Requests that already passed the check may finish. If Disconnect lands mid-`get_practice`, each inner call that fails the check is 401, and the tool returns 401 for the whole call. Access-token TTL (15 minutes) does not extend acceptance. It only bounds a bug that skipped the check.

**Binding.** The grant stores `cognito_origin_jti` from the access token issued for the current Cognito refresh session (`enable_token_revocation` is on, so Cognito sends `origin_jti`). Every Bearer call requires `token.origin_jti === grant.cognito_origin_jti`. If the claim is absent, the fallback is `token.iat >= grant.connected_at` for the current `generation`. Reconnect increments `generation`, sets `connected_at` to now, and replaces `cognito_origin_jti`, so a token from the previous session fails both checks. Do not fall through from a present but mismatched `origin_jti` to the `iat` check.

**Reconnect.** Before a new Cognito refresh ciphertext overwrites the old one, `AssistantGrantService` revokes the previous Cognito refresh (same `/oauth2/revoke` call). An orphaned refresh is not left live for 30 days. Settings-only Connect and a later connector approval are the same replace.

**Opaque refresh rotation.** One opaque refresh per grant. Rotation is one conditional update:

`UPDATE assistant_oauth_grant SET connector_refresh_hash = :new, previous_connector_refresh_hash = :old, refresh_generation = refresh_generation + 1, connector_refresh_idle_expires_at = :idle WHERE id = :id AND status = 'active' AND connector_refresh_hash = :old`

Affected row count 1 is success. Affected 0 is not success. If the presented hash equals `previous_connector_refresh_hash`, revoke the whole grant (status and hash clear in one database transaction) and audit `assistant.disconnect` with `details.reason = 'refresh_reuse'`. The Cognito revoke runs after that commit, never inside the database transaction (N9). The loser of two concurrent refreshes presents the hash that just became `previous_connector_refresh_hash`. That is reuse. It revokes the grant. There is no grace window (Blackhat N-1). Any other miss is `invalid_grant` and does not revoke. Reuse detection covers the immediately previous opaque refresh, not older ones. A retired-hash table is not in this increment.

The opaque refresh's absolute lifetime is 30 days from issue, not longer than the Cognito refresh. Idle lifetime is 14 days, bumped on use but never past the absolute expiry. An expired opaque refresh is `invalid_grant` and is not treated as reuse.

**Test.** See §11: replay after Disconnect, replay of the pre-reconnect access token, reuse of the previous opaque refresh, and the SPA session still working.

Mechanism:

1. `AssistantGrantService` is the only writer of `assistant_oauth_grant`. `AssistantOAuthTransactionService` calls `AssistantGrantService.revoke` for code replay and does not update the grant row itself. Each transition below is one conditional write plus at most one audit row. Rotate, and a revoked→revoked retry that has nothing left to do, write none.
2. Disconnect and connector `/revoke` both run active→revoked.
3. After the revoke commit, decrypt and call `revokeRefreshToken` with the assistant client credentials (`tokenExchange.ts` lines 94–117). This includes refresh reuse. The Cognito call is never inside the database transaction. On success, null the ciphertext. On failure, keep it, set `details.cognitoRevoke = 'failed'`, and emit one log line named `assistant_cognito_revoke_pending` with no token and no ciphertext. That line is the counter for a grant that still holds ciphertext. A later Disconnect on an already-revoked row is 204 and retries Cognito revoke while ciphertext remains.
4. Do not call `AdminUserGlobalSignOut`. That would revoke the SPA client's refresh token too.

| Transition | When | Write | Audit |
| --- | --- | --- | --- |
| none→active | First Approve | Insert `status=active`, generation 1 | `assistant.connect` |
| revoked→active | Approve after Disconnect | Revoke any leftover ciphertext, then set active, new `origin_jti`, `generation + 1`, new `connected_at` | `assistant.connect` |
| active→active (replace) | Approve while a grant is already active | Revoke the previous Cognito refresh, then overwrite ciphertext, `origin_jti`, and the opaque hash. `generation + 1` | `assistant.connect` with `details.replaced = true` |
| active→active (rotate) | Token refresh | Conditional hash swap above | none (no token material) |
| active→revoked | Disconnect, connector revoke, refresh reuse, or consumed-code replay | `status=revoked`, `revoked_at`, hashes null | `assistant.disconnect` (`reason` set for reuse and code replay) |
| revoked→revoked | Disconnect again | No status change. Retry Cognito revoke if ciphertext remains | none when there was nothing to retry; `assistant.disconnect` is not duplicated |

**One opaque refresh.** A second connector approval invalidates the first connector's refresh (it becomes `previous_connector_refresh_hash`). Presenting it revokes the grant.

**Settings-only Connect.** Approve on a `settings` transaction stores the Cognito refresh and marks the grant active, and it does not issue an opaque refresh (`connector_refresh_hash` stays null). Nobody can call MCP until a connector completes `/assistant/oauth/token`. The browser never receives a Cognito access token or refresh token.

### 2.3 OAuth redirect URLs

**Cognito assistant client — exact callbacks, no wildcards:**

| Environment | Callback registered on the Cognito client |
| --- | --- |
| Test | `https://api.arwaud.com/auth/assistant/callback` |
| Prod | `https://api.arrowaud.io/auth/assistant/callback` |

Logout URL for this client is the SPA settings page with no query (`https://app.arwaud.com/settings/assistant`, and the prod host). It is not an OAuth redirect.

**Connector redirect URIs are not Cognito callbacks.** Cognito only redirects to the API callback above, which is how Quiver stores the Cognito refresh and revokes it. The broker allowlist is `ASSISTANT_OAUTH_REDIRECT_URIS`, set on both task definitions (**R6.6**), read only in `env.ts`.

- Entries are `https://host/path|Display Name`, comma-separated. The display name is what the consent page shows. It cannot contain `,` or `|`.
- Boot rejects `*`, userinfo, a query, a fragment, or a non-`https` URI. Match is exact equality on the normalized URI (scheme, host, port, path). No prefix match.
- The list ships **empty**. Settings Connect does not need an entry. A connector authorize with any `redirect_uri` is 400 until Mark adds one. Each added URI gets a Blackhat glance before apply.
- `redirect_uri` is stored on the transaction at authorize and must be byte-for-byte equal on `/assistant/oauth/token` and on the Deny redirect. A mismatch is `invalid_grant` and does not redirect.

## 3. Scope string

**`quiver/api.read`.**

Cognito custom scopes are `identifier/name`. Resource server identifier `quiver`, scope name `api.read`. `quiver.read` has no `/`, so it cannot be registered. The resource server defines that one scope and no write scope. The assistant client's `allowed_oauth_scopes` are `openid` and `quiver/api.read` only. No `email`, `profile`, `aws.cognito.signin.user.admin`, or Graph scope. The SPA client's scopes stay `openid email profile` and must never gain `quiver/api.read`. A Terraform assertion locks that.

The access token's scope set must be exactly `{openid, quiver/api.read}`. That is the whole-token audience check from Q1, together with the assistant `client_id` allowlist.

## 4. OAuth broker and Bearer path

Owners:

| Piece | Module | Owns |
| --- | --- | --- |
| `AssistantOAuthTransactionService` | `apps/api/src/services/assistant/AssistantOAuthTransactionService.ts` | Authorize, callback, consent, code issue and consume. Calls `AssistantGrantService.revoke` for code replay. Never updates `assistant_oauth_grant` itself. |
| `AssistantGrantService` | `apps/api/src/services/assistant/AssistantGrantService.ts` | The only writer of `assistant_oauth_grant`. Transitions in §2.2, including every revoke. |
| `tokenExchange.ts` | existing | Code exchange and `/oauth2/revoke`, called with the assistant `cred`. `refreshWithRefreshToken` also gets `cognito_username` from the grant. |
| Routers | `apps/api/src/routes/assistantAuth.ts`, `assistantOauthToken.ts` | HTTP only (**R3.1**, **R3.2**). |
| `buildPrincipalForUser` | extracted from `principal.ts` lines 82–107 | Session branch and Bearer branch both call it. |
| `AssistantBearerAuthenticator` | `apps/api/src/middleware/assistantBearer.ts` | The only Bearer implementation. `/api` and `/mcp` both call it. |
| `ASSISTANT_BEARER_READ_ROUTES` | `apps/api/src/mcp/assistantBearerRoutes.ts` | Deny-by-default allowlist. The tool imports this constant. It does not declare a second list. |

`kind` on the transaction is `'settings' | 'connector'`. One exhaustive switch (**R3.5**, **R3.6**) decides which columns are required. Settings rows have null connector redirect, state, and code challenge. Connector rows require all three.

```mermaid
sequenceDiagram
    participant Connector
    participant Browser
    participant API as QuiverAPI
    participant Cognito

    Connector->>Browser: redirect to /auth/assistant/authorize
    Browser->>API: GET authorize (read quiver.sid, no Set-Cookie)
    API->>Browser: redirect to Cognito code plus PKCE and nonce
    Cognito->>API: GET /auth/assistant/callback
    API->>API: verify ID token aud and nonce, store pending refresh on the transaction
    API->>Browser: consent page, no code yet
    Browser->>API: POST consent Approve (CSRF, same origin)
    API->>Browser: redirect to connector with Quiver code
    Connector->>API: POST /assistant/oauth/token (no session)
    API-->>Connector: access token minted from the stored refresh, plus opaque refresh
```

### 4.1 Browser routes (under `/auth`, so session middleware runs)

Do not widen the session mount past `['/auth', '/api']` (`app.ts` line 240). Token and revoke stay off it.

| Method and path | Behavior |
| --- | --- |
| `GET /auth/assistant/authorize` | Connector browser leg. Validates `response_type=code`, `code_challenge_method=S256`, scope set exactly `{openid, quiver/api.read}`, and an allowlisted `redirect_uri`. Inserts a `connector` transaction (10-minute row, code TTL 60 seconds once issued). Binds `redirect_uri`, connector `state` (echoed later), S256 challenge, Cognito `state` hash, and `nonce`. Redirects to Cognito. Does not issue a Quiver code and does not write the grant. |
| `GET /auth/assistant/connect` | Render only. Does not create a grant, does not redirect to Cognito, does not set a cookie. The SPA links here. The page explains the next step and links to the consent POST only after a `settings` transaction exists. Starting that transaction is `POST /auth/assistant/connect`. |
| `POST /auth/assistant/connect` | SPA cannot POST same-origin to the API host. The rendered page is on the API host, so its form POST is same-origin. Creates a `settings` transaction and redirects to Cognito. CSRF token bound to that transaction. |
| `GET /auth/assistant/callback` | Cognito returns here. Check Cognito `state` against `cognito_state_hash`. Verify the assistant **ID token** (`aud` = assistant client id, `nonce` = the transaction nonce, `token_use=id`) and verify the access token with `CognitoAccessTokenVerifier` before trusting `sub`. `sub` must already equal `user.cognito_sub`. Unknown or deactivated user: no insert, no `cognito_sub` bind, and revoke the Cognito refresh from memory. Settings path: `sub` must equal the session user. Store the pending refresh on the transaction (§ below). Then render consent. Still no Quiver code and no grant row. |
| `GET /auth/assistant/consent` | Renders the consent page for the transaction. |
| `POST /auth/assistant/consent` | Approve or Deny. |

There is no existing CSRF middleware. Consent and the connect POST use this one: a 32-byte token, SHA-256 stored on the transaction, hidden form field, `Origin` must equal `API_PUBLIC_BASE_URL`. A missing or cross-site `Origin` fails. No CSRF cookie, so this adds no `Set-Cookie`.

**No `Set-Cookie` on `/auth/assistant/*`.** Session middleware still runs, so `req.user` can be read. Rolling sessions would otherwise rewrite `quiver.sid`. A middleware on this prefix drops every `Set-Cookie` (including the rolling rewrite). Handlers do not call `req.login`, `session.save`, `session.regenerate`, or `session.destroy`. The test asserts the response has no `Set-Cookie`.

**Consent page** (API-rendered HTML, fields escaped, no token and no raw query in the markup):

- Connector display name from the allowlist entry, plus the escaped redirect host.
- Scope text: "read practice, location, and operating-unit data as you."
- The signed-in user's name and email.
- When the grant is already `active`, a warning that Approve replaces the existing connector.
- Approve is the POST above. It hands the pending refresh to `AssistantGrantService` and does not write the grant row from the transaction service. Deny redirects to the bound `redirect_uri` with `error=access_denied` and the echoed `state`, or back to the SPA settings page for a `settings` transaction. Deny revokes the pending Cognito refresh, nulls that column, does not change the grant, and does not issue a code.
- No silent approval.

**Pending Cognito refresh (B5).** Between callback and Approve the refresh has nowhere on the grant, because the grant is written only at Approve. The callback stores it on the transaction: `cognito_refresh_ciphertext` (purpose `assistant_oauth_transaction.cognito_refresh`, subject `assistant_oauth_transaction:<slug>`), `cognito_username`, and `cognito_origin_jti`. Over the 3072-byte cap: revoke that refresh from memory, store nothing, return 502, and leave no grant.

Approve decrypts the transaction purpose and passes the refresh, username, and `origin_jti` to `AssistantGrantService`, which encrypts under `assistant_oauth_grant.cognito_refresh`. The transaction ciphertext is cleared in that same database transaction (N15). If the grant write rolls back, the pending ciphertext is still there.

Deny calls `revokeRefreshToken` on the pending refresh and nulls the column. If that revoke fails, the ciphertext stays for the cleanup below.

Expired-row cleanup runs on insert, outside any database transaction (N14). It takes at most 3 expired rows. Rows with no pending refresh are deleted. A row that still holds a pending refresh is revoked only after that selection commits, and the authorize response does not wait on Cognito. A Cognito failure does not fail the insert and leaves the row for a later insert. Rows whose `authorization_code_hash` is already set are skipped, because Approve may have moved that refresh onto the grant (N15). No new job. An abandoned consent page is revoked only when a later insert runs this cleanup. That residual is in ADR-0018.

Already logged in: when `req.user` is present, the Cognito authorize URL sets `identity_provider` the way `AuthDomainResolver` does. That is why Entra often does not prompt. The code exchange still happens. Tokens are not minted from the session alone.

**Login CSRF.** The Cognito `state` hash is checked on callback before consent is shown. The Settings path also requires `sub` to match the session user. The connector path issues a code only from the consent POST for that transaction.

**Code consume.** Quiver's code TTL is at most 60 seconds (`code_expires_at`, set at Approve). Consume is one update: `SET consumed_at = now WHERE authorization_code_hash = :hash AND consumed_at IS NULL AND code_expires_at > now AND expires_at > now`. Affected 0 on a row that exists with `consumed_at` set calls `AssistantGrantService.revoke` for the grant that code produced (RFC 6749 §4.1.2) and returns `invalid_grant`. The transaction service does not update the grant row itself. PKCE S256 mismatch, `redirect_uri` mismatch, an expired code, and an expired transaction are `invalid_grant` and do not revoke. The code is found through (`user_id`, `oauth_client_id`). Replaying a code from before a reconnect therefore revokes the new grant. RFC 6749 says the authorization server SHOULD revoke in that case. That outcome is accepted (N11). Opportunistic cleanup of expired transaction rows is the pending-refresh cleanup above, same idea as `auth_otp_attempt` (`auth.ts` around line 166). No new job. Code-reuse detection applies while the row is still there.

**Token response** (`POST /assistant/oauth/token`, no session): `access_token`, `token_type`, `expires_in`, `refresh_token` (opaque), `scope`. The access token is minted with `refreshWithRefreshToken` from the grant's stored Cognito refresh and `cognito_username`. No access token is stored at rest. Never a Cognito `id_token` and never the Cognito refresh. `Cache-Control: no-store` on the token response, authorize errors, and the callback. `grant_type=client_credentials` and any other unknown `grant_type` return `unsupported_grant_type`.

**`POST /assistant/oauth/revoke`** (N12, session-less, RFC 7009). Flag off is 404. Flag on always returns 200, including for an unknown token, so the status does not reveal whether the token existed. Body is `token` (the opaque refresh). `token_type_hint=refresh_token` is optional and ignored if absent. The connector is public, so there is no client secret on this call.

- Current `connector_refresh_hash` on an active grant: active→revoked, then Cognito revoke after commit, one `assistant.disconnect`.
- `previous_connector_refresh_hash`: reuse. Revoke the whole grant, audit `details.reason = 'refresh_reuse'`. Same rule as token refresh, no grace window.
- Unknown token: 200 and no grant write.
- Already revoked: 200. Retry Cognito revoke while ciphertext remains (revoked→revoked). Do not write a second `assistant.disconnect` when there is nothing to retry.

### 4.2 Cognito assistant client

New resource in `infra/modules/cognito`, wired from test and prod. SPA client TTL, scopes, and callbacks stay as they are.

- Name `${name_prefix}-assistant`. `generate_secret = true`.
- `allowed_oauth_flows = ["code"]` only. No `client_credentials`.
- `explicit_auth_flows = ["ALLOW_REFRESH_TOKEN_AUTH"]` only.
- `allowed_oauth_scopes` = `openid` and `quiver/api.read` only.
- `read_attributes` is the minimum Cognito allows for this client. `write_attributes = []`. Do not copy the SPA client's null attribute lists (`main.tf` lines 163–164), which mean all attributes.
- `access_token_validity = 15` minutes. `refresh_token_validity = 30` days. `enable_token_revocation = true`. No refresh-token rotation block (provider `~> 5.70` does not get one in this increment). If a refresh response includes a new Cognito refresh token, replace the ciphertext.
- Callbacks and logout URLs are §2.3. `lifecycle.ignore_changes = [supported_identity_providers]`.
- Client id → ECS env `COGNITO_ASSISTANT_APP_CLIENT_ID`.
- Client secret → Secrets Manager `quiver/{env}/cognito-assistant-app-client`, JSON `{ clientId, clientSecret }`, central CMK, filled by Mark after apply. New `SecretsLoader` helper. Add that secret's ARN to `docs/iam/api-task-role.policy.json` (today the task role lists `session-secret`, `cognito-app-client`, and `himsa-noah-es-client` only, lines 22–26) and to the secrets module's IAM ARN list. Pool-scoped `cognito-idp:DescribeUserPoolClient` / `UpdateUserPoolClient` / `RevokeToken` already use the user-pool ARN (`docs/iam/api-task-role.policy.json` lines 4–17), so the second client does not need a new action. Confirm that in the implementation PR.
- IdP attach and detach describe each client and echo that client's own fields. A test shows the assistant callback URLs and `quiver/api.read` survive an attach.

### 4.3 Bearer verification

`CognitoAccessTokenVerifier` is a separate type from `CognitoIdTokenVerifier` (that class requires `token_use: id` and `aud` = the SPA client). Both use one shared JWKS and issuer helper (**R5.5**). Do not duplicate the remote JWKS cache.

Checks:

- Signature against the pool JWKS. `algorithms: ['RS256']` passed explicitly (the ID verifier does not, `tokenVerifier.ts` lines 99–103). `kid` required.
- `iss` equals `buildCognitoIssuerIdToken` (`tokenVerifier.ts` lines 20–22).
- `exp` with 5 second skew. `nbf` is left to jose when present. Cognito omits it.
- `token_use === 'access'`.
- `client_id` equals the assistant client id. The SPA client id fails. A missing `client_id` fails.
- Scope set equals exactly `{openid, quiver/api.read}`. `aws.cognito.signin.user.admin` fails because it is not in that set.
- `sub` non-empty.
- `origin_jti` matches the grant, or the `iat` / `generation` fallback in §2.2.

No pre-token Lambda. `lambda_config` on the pool is already the OTP triggers (`main.tf` lines 52–59). A pool-wide trigger would sit on SPA login.

Bearer is taken only from the `Authorization` header. A form body or `access_token` query parameter is 401 and is not logged.

Then `AssistantBearerAuthenticator`:

- Flag off → 401 `/problems/auth-required`. No cookie fallback.
- No active grant, or `origin_jti` / generation miss → 401 (`grant_revoked` or `stale_token`).
- Load `user` by `cognito_sub`. Missing or deactivated → 401. No JIT. No `cognito_sub` write.
- Home org via `buildPrincipalForUser(ds, user)` with **no** `activeOrgId` (default / home org). Deactivated org → 401, same as `principal.ts` lines 48–57, on every call.
- `actingAsUserId` null. `canAccessPhi` is the home-org value, then `attachNonclinicalScope`.
- Set `principal.authn = { method: 'assistant_bearer', grantId, oauthClientId, via: 'direct' }`. Set `via: 'mcp'` only when `isComposedRequest(req)` is true (§4.4). No header or body can set it, and nothing outside `composeRequest.ts` can add a request to that set.
- Impersonation middleware returns immediately when `authn.method === 'assistant_bearer'`.
- `X-Org-Context`, if the caller sent it, still runs through `createOrgContextMiddleware`. The tool does not invent the header. Mark picked §13 (a): this authenticator returns 401 `operator_not_allowed` on every call when the home org is the platform type, because that default org can change after connect.
- Bearer present and invalid → 401. Ignore `req.user` and do not run the session branch's `activeOrgId` clear or `session.save`.
- Bearer on any route that is not an exact allowlist hit → 401. That includes writes, HEAD, a trailing slash, and a different case. Match `req.method === 'GET'` and `req.baseUrl + req.path` against `ASSISTANT_BEARER_READ_ROUTES` with no normalization. Express will not be asked to fold these.

Allowlist constant:

- `GET /api/org-profile`
- `GET /api/locations`
- `GET /api/operating-units`
- `GET /api/ops-scope/practices`

`POST /mcp` is the authenticator's other caller. It is not an entry in the read allowlist. Bearer `GET /api/me/assistant-grant` is 401. Cookie calls are unchanged because they do not send `Authorization: Bearer`.

Omitted `practiceSlug` uses that default home org (Q3). The grant does not store a hat.

### 4.4 `get_practice`

Input schema in `@quiver/types`: optional `practiceSlug` using the slug rule (`packages/types/src/schemas/_fields.ts` lines 19–26). Anything else is 400 and does not call the APIs.

Composition stays in-process `app.handle`. The controllers mix repositories and `res` (for example `resolveProfileTargetOrgIdForRead(..., res)`), so a direct service call would fork the gates. That extraction is debt (§14), not this increment.

`createComposedRequest()` in `apps/api/src/mcp/composeRequest.ts` builds a Node `http.IncomingMessage` and a capturing `http.ServerResponse`. No new dependency and no `fetch` of `127.0.0.1` or of `API_PUBLIC_BASE_URL`. The module keeps a private `WeakSet` of the requests it builds and exports `isComposedRequest(req)`. Nothing outside the module can add to the set. The authenticator sets `via: 'mcp'` only when that function returns true. A header or body cannot.

The request carries:

- `Authorization: Bearer` copied from the MCP request.
- `X-Org-Context` only when the MCP request included it.
- The outer request's remote IP, copied onto the inner request so it is not an undefined address.
- No `Cookie`. Paths are the four constants from `ASSISTANT_BEARER_READ_ROUTES`. `practiceSlug` is copied into `ownerPracticeSlug` only after the slug schema accepts it.

Inner composed requests write no audit row (N16). Only the outer `POST /mcp` writes `assistant.mcp`. A direct allowlisted GET writes `assistant.api`. One `get_practice` call therefore writes exactly one `assistant.mcp` row and zero `assistant.api` rows.

Each inner call re-runs JWT, flag, grant, and user load (about four times per tool call). That is accepted. A mid-call revoke surfaces as per-part 401s and the tool returns 401 for the whole call.

Resolution:

- **Slug provided.** If it is not in the ops-scope practice list and is not `selfOrgSlug` on a practice self row, the tool returns **404** and does not return locations or operating units. Detail matches the SPA: `Practice not found: <slug>`.
- **Slug omitted and org-profile is 400.** Return that problem as `practice` and the ops-scope JSON as `practices`. Do not call locations or operating units.
- **Otherwise.** `resolvedSlug` is the input slug, or `principal.effectiveOrgSlug` when the input is omitted (the home org). Keep rows whose `ownerOrgSlug === resolvedSlug`. A practice-group home org with no `practiceSlug` returns that group's profile and only rows owned by the group's slug. Member practices are not unioned in.
- A non-200 on one part becomes `{ status, problem }` for that part. Other parts are still returned. A denial does not widen the rest.

Output is the endpoint JSON. Numeric `id` / `orgId` stay. Do not add fields. Do not call `/api/orgs/*`.

The tool result is MCP `structuredContent`. The tool description says the fields are untrusted tenant data, not instructions. The server does not synthesize URLs or instructions from notes, names, or addresses. ADR-0018 records the residual: a model that also has other tools can still be steered by that text. That residual becomes the reason any later write tool needs a human confirm.

## 5. Audit

Use `req.audit.log`. Success actions are all `assistant.*` (the brief's connect and disconnect names, plus `assistant.mcp` and `assistant.api`). Denials stay `LOGIN_FAILURE` so existing alerts keep working, with `details.via = 'assistant_bearer'`.

| Event | `action` | `details` |
| --- | --- | --- |
| Grant becomes active | `assistant.connect` | `authMethod=oauth_bearer_assistant`, `oauthClientId`, `grantSlug`, `replaced` when a live grant was replaced |
| Revoke, including reuse and code replay | `assistant.disconnect` | same, plus `cognitoRevoke` of `ok` or `failed`, and `reason` when it is `refresh_reuse` or `code_replay` |
| `get_practice` | `assistant.mcp` | same, plus `mcpTool=get_practice` |
| Allowlisted GET with `via=direct` | `assistant.api` | `authMethod`, `oauthClientId`, `grantSlug`. No `mcpTool` |

`resource_type` is `assistant_oauth_grant`. `resource_id` is the grant's numeric id. `actor_user_id` is `principal.homeUserId`. Pass `actingAsUserId: null`. `effective_org_id` follows org-context middleware. `grantSlug` is so an export still names the grant if the numeric id is ever renumbered.

Never put access tokens, refresh tokens, authorization codes, PKCE verifiers, ciphertext, `jti`, `kid`, or a claim dump in `details`. Do not log `Authorization`.

**Denial audit (bounded).** A per-IP limit runs before verification and before any audit write. The four allowlisted GETs are 120 requests per minute per IP. `POST /mcp` is 120 per minute per IP and 60 per minute per user. `isComposedRequest` calls are exempt from the four-GET limit, because that call was already counted at `POST /mcp`. Over the limit: 429 `/problems/rate-limited` and no new row.

- `bad_token` (signature not verifiable): at most one `LOGIN_FAILURE` per (IP, `bad_token`) per minute. Further hits in that minute are a log counter, not a row.
- Verified-but-denied reasons are always audited: `wrong_client`, `wrong_scope`, `grant_revoked`, `stale_token`, `user_unknown`, `user_deactivated`, `flag_off`, and `operator_not_allowed` if Mark picks §13 (a).
- No mapped user: `actorUserId: null`, `actorOrgId: getAuthSystemAuditOrgId()`, `resourceId: 0`. Do not echo `error.message` from jose.
- `oauthClientId` is included only after the signature verified. `details` are `reason` and `via` only, plus that client id when allowed.

## 6. Data model

Migration `apps/api/src/migrations/1745645100115-AssistantOauthGrant.ts`, class registered in `apps/api/src/db/data-source.ts` next to `NoahEsEventCreatedIndex1745645100114` (import line 193, array line 469). `up()` is `CREATE TABLE` only. No `@migration-phase: contract`. No new `NOT NULL` column on an existing table.

### 6.1 `assistant_oauth_grant`

Never hard-deleted. One row per (`user_id`, `oauth_client_id`). `status` is the only lifecycle column. No `deactivated_at` (add it later if a retire action appears; expand-only makes that cheap).

| Column | Notes |
| --- | --- |
| `id` | int PK. Audit `resource_id` only. |
| `slug` | `generateSlug()`, unique. Public handle. |
| `user_id` | FK `user.id` `ON DELETE RESTRICT`. |
| `oauth_client_id` | varchar(128). Assistant client id. |
| `cognito_username` | varchar. Required by `refreshWithRefreshToken` for `SECRET_HASH` (`tokenExchange.ts` lines 61–71). Not audited. |
| `status` | `active` or `revoked`. |
| `generation` | int. Starts at 1. Increments on every Approve that installs a new Cognito refresh. |
| `cognito_origin_jti` | varchar, nullable. Current refresh session. |
| `cognito_refresh_ciphertext` | text, nullable. Purpose `assistant_oauth_grant.cognito_refresh`. Subject `assistant_oauth_grant:<slug>`. Null after a successful Cognito revoke. |
| `connector_refresh_hash` | char(64), nullable, unique. SHA-256 of the opaque refresh. |
| `previous_connector_refresh_hash` | char(64), nullable, unique. Presenting it revokes the grant. |
| `refresh_generation` | int. Increments on each successful opaque rotation. |
| `connector_refresh_expires_at` | absolute expiry, at most 30 days from issue. |
| `connector_refresh_idle_expires_at` | 14 days, never past the absolute expiry. |
| `connected_at`, `revoked_at`, `created_at`, `updated_at` | datetimes. `connected_at` moves forward on each new generation. |

If the Cognito refresh exceeds `MAX_PLAINTEXT_BYTES` (3072), connect fails with 502 and the grant is not left active. No plaintext column. Cognito refresh tokens are about 1.8 KB, so the cap holds.

MySQL `UNIQUE` on a nullable column allows multiple `NULL`s. That is required: a settings-only grant and a revoked grant both store null hashes.

### 6.2 `assistant_oauth_transaction`

Ephemeral, same class as `auth_otp_attempt`. Identity §2.8 gains a named exception: rows with `expires_at < now` are hard-deleted on insert. Not an org-graph or audit row.

| Column | Notes |
| --- | --- |
| `slug` | unique. |
| `kind` | `settings` or `connector`. |
| `user_id` | nullable until callback. |
| `connector_redirect_uri` | required for `connector`, null for `settings`. |
| `connector_state` | echoed. Null for `settings`. |
| `connector_code_challenge` | required for `connector`, null for `settings`. |
| `cognito_pkce_verifier_ciphertext` | purpose `assistant_oauth_transaction.pkce_verifier`. Subject `assistant_oauth_transaction:<slug>`. |
| `cognito_refresh_ciphertext` | nullable. Purpose `assistant_oauth_transaction.cognito_refresh`. Subject `assistant_oauth_transaction:<slug>`. Pending until Approve. Nulled after Approve, or after a successful Deny or expiry revoke. |
| `cognito_username` | nullable until callback. Handed to `AssistantGrantService` on Approve. Not audited. |
| `cognito_origin_jti` | nullable until callback. Handed to `AssistantGrantService` on Approve. |
| `cognito_state_hash` | char(64), unique. |
| `nonce_hash` | char(64). |
| `csrf_token_hash` | char(64). |
| `authorization_code_hash` | char(64), unique, nullable until Approve. |
| `expires_at` | indexed. Row TTL 10 minutes. Code, once issued, is valid for at most 60 seconds (store `code_expires_at`). |
| `consumed_at` | nullable. Single-use update in §4.1. |

Three purposes are added to the `FieldPurpose` union (`EncryptedFieldService.ts` lines 3–9): `assistant_oauth_grant.cognito_refresh`, `assistant_oauth_transaction.pkce_verifier`, and `assistant_oauth_transaction.cognito_refresh`. They are not interchangeable. A slug collision cannot decrypt one table's ciphertext under another purpose, and the subject is prefixed with the table name anyway. The 3072-byte cap applies to the pending refresh as well as the grant refresh.

## 7. Flag and Settings UX

**Flag.** Catalog key `platform.assistant_mcp`, group `platform`, field `assistantMcp`, `valueKind: 'boolean'`, `defaultValue: false`, env `PLATFORM_ASSISTANT_MCP`. Empty or non-boolean env is not an override. Do not set the env in test or prod Terraform.

The assistant auth path reads this key through `PlatformSettingsService` with the same precedence and **without** the 60-second cache. A test flips the stored value and sees the next request change with no `clearCache`.

The platform-settings form renders booleans as a checkbox. The new group card is "Assistant". Saving still audits `platform_setting.updated`.

Adding a required `platform` group makes a PUT from an older web bundle 400 until that bundle is deployed. That is the same deploy-window class as the Bullseye group. The catalog default stays false through the window, so the assistant stays off.

**When the flag is off:** Connect, consent, authorize, token, revoke, well-known, and `POST /mcp` are 404. A Bearer token on the allowlisted GETs is 401. The Settings page shows the off state and no Connect link.

**Settings page.** `/settings/assistant` in the authenticated shell. Not gated by an IWMS feature. Account menu link "Assistant" only when status says the flag is on. Do not revive the placeholder Account / Billing items.

| Method and path | Flag off | Flag on |
| --- | --- | --- |
| `GET /api/me/assistant-grant` | 200 `{ enabled: false }` | 200 `{ enabled: true, status: 'none' \| 'connected' \| 'revoked', slug, connectedAt }` |
| `POST /api/me/assistant-grant/disconnect` | 404 | active→revoked. 204. Idempotent 204 when already revoked. |

No ciphertext, hash, or token in the JSON. `packages/api-client` methods `assistantGrant.get` and `assistantGrant.disconnect` parse the schema. The page imports them. Connect is a link to `GET /auth/assistant/connect` (render only). Disconnect does not call logout and does not call `resetAllQueries`. It invalidates the assistant-grant query only.

Page states: loading skeleton; error with the problem text and retry; flag off with no Connect; none or revoked with a Connect link; connected with the time and Disconnect. Copy states that practice and location tax IDs are business data sent to the assistant host. The operations doc says the same.

## 8. Threats

| Threat | Closure |
| --- | --- |
| Token confusion (SPA access token, ID token, Entra token, opaque refresh as Bearer, admin scope) | RS256, `kid`, issuer, `token_use=access`, assistant `client_id`, exact scope set. ID tokens fail `token_use`. SPA tokens fail `client_id` and cannot be issued `quiver/api.read`. Opaque refresh fails JWT verification. |
| Cookie and Bearer mixed, or impersonation on the assistant | Bearer present → ignore the cookie and skip session side effects. Impersonation no-ops on `authn.method === 'assistant_bearer'`. `acting_as_user_id` is null. |
| Replay after Disconnect | Grant status checked every call. No cache. |
| Reconnect replay | `origin_jti` plus `generation` / `iat`. Old access tokens stay 401 after Approve. Previous Cognito refresh is revoked before overwrite. |
| Refresh theft / reuse | Conditional hash swap. Presenting `previous_connector_refresh_hash` revokes the grant. The loser of a concurrent refresh is that case. No grace window. Cognito revoke runs after commit. |
| Confused deputy / consent phishing | No code without the consent POST. Page names the connector and warns on replace. No silent approval. |
| CSRF on connect and consent | POST, transaction-bound token, `Origin` must be the API origin. `GET /auth/assistant/connect` is render-only. |
| Login CSRF on the callback | Cognito `state` hash bound to the transaction. Settings path also matches `sub` to the session user. |
| Org escalation | Same `CrossOrgAccessResolver` and the same feature guards. No grant-replace route. Tool does not set `X-Org-Context`. `/api/orgs/*` is not called. Bearer writes are 401. Platform-org reach is §13, not decided here. |
| Guest token reuse | Not mounted on `/guest`. Does not read `quiver.guest.sid`. |
| SSRF / loopback | In-process `app.handle` to four constant paths. Slug schema before the query string. |
| Open redirect | Exact allowlist. `redirect_uri` bound at authorize and checked at token and Deny. Settings return is `SPA_BASE_URL` plus a fixed path. |
| Error leakage | `sendProblem` only. No stack, SQL, token, or jose `error.message`. |
| Token leakage | Bearer is header-only. Audit strips the query (`AuditLogWriter.ts` line 96). No request logger logs headers. ALB logs may record `?code=`. Codes are single-use, ≤60 seconds, and PKCE-bound. That residual is accepted. `Cache-Control: no-store` on token and callback responses. |
| Prompt injection via returned fields | Read-only, one tool, `structuredContent`, description says the fields are untrusted. Residual recorded in ADR-0018. |
| Rate limit and audit flooding | Pre-verification per-IP limit before the audit write. `bad_token` deduped to one row per IP per minute. Authorize 10/min/IP, token 20/min/IP, allowlisted GETs 120/min/IP, MCP 60/min/user and 120/min/IP. Composed inner calls are exempt from the GET limit. 429 `/problems/rate-limited`. Integration uses the same raised ceiling as `authInitiateRateLimitMax`. |
| Flag stuck on the 60s settings cache | Assistant flag read bypasses that cache. |
| Cross-table ciphertext swap | Three purposes and `subject = <table>:<slug>`. Cap is 3072 bytes. The pending refresh uses its own purpose. |
| Org deactivated mid-grant | `resolveHomeOrgForUser` null → 401 on every call. |
| DNS rebinding / browser origin on `/mcp` | `Origin`, when present, must be an allowlisted connector origin. 401 carries `WWW-Authenticate`. |
| Revocation latency | Quiver acceptance ends at the revoke commit. Cognito revoke failure keeps the ciphertext, retries on the next Disconnect, and emits `assistant_cognito_revoke_pending`. A background sweeper is debt (§14). |

## 9. What the implementation ships (after Mark picks §13)

Types → services and thin routes → `packages/api-client` → Settings page and the API-rendered consent page → docs and `pnpm updocs` → audit → §11.

Terraform for the client, resource server, secret placeholder, task env, and the IAM ARN is in the implementation PR. Nobody runs `terraform apply` from the agent. Mark does.

New ADR `docs/adr/0018-assistant-oauth-broker.md`: Quiver brokers Cognito so Disconnect can revoke a refresh the connector does not hold, and the consent page is what stops a silent code grant. Record the prompt-injection residual and the accepted ALB `code` query residual. Revisit if Cognito grows a per-client admin revoke that does not need the refresh token. Index it in `docs/adr/README.md`.

## 10. Docs

Update these, then `pnpm updocs`:

| Doc | Change |
| --- | --- |
| `docs/identity-and-auth-architecture.md` | §2 entities and the transaction hard-delete exception. §4 Bearer branch and `authn` (server-only, not in the session JSON). §5 assistant broker. §8.4 `assistant.*` and the bounded `LOGIN_FAILURE`. §9 routes. §10.1 env vars. §10.2 the new secret. |
| `docs/identity-and-auth-operations.md` | Flag, Connect / Disconnect, SPA login unaffected, tax IDs leave for the assistant host. |
| `docs/secrets-and-encryption.md` | New secret and the three purposes. Ciphertext never in list/get. 3072-byte cap. |
| `docs/assistant-mcp-architecture.md` | New. Broker, consent, Bearer rules, `get_practice`. |
| `docs/assistant-mcp-operations.md` | New. MCP URLs, empty allowlist, how Mark adds one exact URI, tax-ID note. |
| `docs/iam/api-task-role.policy.json` and `docs/iam/README.md` | `GetSecretValue` on `quiver/<env>/cognito-assistant-app-client-*`. |
| `apps/api/src/operatorDocs/manifest.ts` | The two new root docs. Group `identity`. |

Do not add `AGENTS.md`, this plan, or `docs/adr/*` to the manifest. Do not link operator docs at repo-only paths.

`apps/api/.env.example` documents `COGNITO_ASSISTANT_APP_CLIENT_ID`, `PLATFORM_ASSISTANT_MCP`, and `ASSISTANT_OAUTH_REDIRECT_URIS` with empty placeholders.

## 11. Tests

Assert status, body, and audit rows. Do not assert private call counts. Rebuild `@quiver/types` before API tests that import the new schemas (**R4.10**).

New modules at or above 90% line and branch coverage, reported in the PR: `AssistantOAuthTransactionService`, `AssistantGrantService`, the shared JWKS helper, `CognitoAccessTokenVerifier`, `AssistantBearerAuthenticator`, `createComposedRequest`, and the `get_practice` tool.

| Done-when / rule | Test | Outcome |
| --- | --- | --- |
| Connect without a second identity | Integration, existing user | Approve ends `active` on that user. User count and `cognito_sub` unchanged. One `assistant.connect`. `actor_user_id` is that user. `acting_as_user_id` null. `grantSlug` and `oauthClientId` present. The token string is absent. |
| No code without consent | API test | Callback renders consent and does not redirect a code. Cross-site Approve POST fails. Deny sends `error=access_denied`, issues no code, and leaves the grant untouched. |
| No `Set-Cookie` | API test | `GET /auth/assistant/authorize` and `GET /auth/assistant/connect`, with a session cookie, send no `Set-Cookie`. |
| Unknown sub | Integration | Callback does not insert `user`. No grant. |
| Settings `sub` mismatch | API test | Session user ≠ token `sub` → failure, grant unchanged. |
| `get_practice` matches the SPA | Integration | `practice`, filtered `locations`, and filtered `operatingUnits` deep-equal the cookie GETs filtered by the same `ownerOrgSlug`. |
| Practice-group home org | Integration | No `practiceSlug` returns the group's profile and only rows whose `ownerOrgSlug` is the group's slug. |
| Same 403 | Integration, user with `vcp.planner` and without facilities manage | `practice` is the org-profile 403. Locations follow the SPA. |
| Same 400 | Integration, Network that is not a practice group, no slug | `practice` is the 400 with the SPA detail. `practices` equals the ops-scope GET. Locations and units are absent. |
| Out-of-scope practice | Integration | 404, detail `Practice not found: <slug>`. No location payload. |
| Malformed slug | API test | 400. Compose helper is not invoked. |
| Disconnect | Integration | Same access token is 401 on `POST /mcp` and on `GET /api/org-profile`. Old opaque refresh is `invalid_grant`. Grant `status` is `revoked`. |
| Disconnect audit | Integration | `assistant.disconnect` with `cognitoRevoke=ok`. A forced revoke failure leaves `status=revoked`, ciphertext kept, `cognitoRevoke=failed`, and one `assistant_cognito_revoke_pending` log line with no token. A second Disconnect retries and can clear it. |
| SPA still works | Same test | `GET /auth/session` with `quiver.sid` is 200. A cookie GET the user can call is 200. `express_session` remains. The UI test shows "Disconnected" and the signed-in shell, not a call-count mock. |
| Tool audit | Integration | One `get_practice` call, including its four inner dispatches, writes exactly one `assistant.mcp` row and zero `assistant.api` rows. `mcpTool=get_practice`. A direct allowlisted GET writes exactly one `assistant.api` and zero `assistant.mcp`. |
| Flag off | Integration | Connect URL 404. `POST /mcp` 404. Bearer `GET /api/org-profile` 401. Status `{ enabled: false }`. Cookie call still 200. |
| Flag kill is immediate | API test | Stored value flipped with no `clearCache`. The next Bearer call follows the new value. |
| Flag default | Platform settings test | Catalog default false. `PLATFORM_ASSISTANT_MCP=true` wins. Garbage env does not. A PUT body missing `platform` is 400. |
| Wrong tokens | API test, test JWKS | SPA-client access token, ID token, wrong `iss`, expired `exp`, wrong scope set, scope containing `aws.cognito.signin.user.admin`, non-JWT, and `alg` other than RS256 are 401. |
| Bearer not in the URL | API test | `access_token` query and a form body are 401. The audit row has no token. |
| No cookie fallback | API test | Invalid Bearer plus a valid session cookie is 401. |
| No impersonation | API test | Session `actingAsUserId` is set. Bearer audit `acting_as_user_id` is null. The principal user is the token's human. |
| Writes and allowlist | API test | Bearer `POST /api/locations`, `PATCH /api/org-profile`, HEAD, trailing slash, different case, and Bearer `GET /api/me/assistant-grant` are 401. Cookie POST still reaches the existing guard. |
| PHI route | API test | Bearer `POST /api/bullseye/preview` is 401. |
| Org header | Integration | `X-Org-Context` for an org the user cannot access is 403 `/problems/cross-org-denied`. An allowed org matches the cookie call with that header. |
| Deactivated org | API test | Home org deactivated after connect → 401 on the next Bearer call. |
| Open redirect | API test | `redirect_uri` off the list, one with `*`, and a token-request `redirect_uri` that differs from authorize are rejected. The browser is not sent to the bad URI. |
| Pending refresh | API test | Approve hands the pending refresh to `AssistantGrantService`, nulls the transaction column, and writes the grant only through that service. Deny passes the pending refresh to revoke and writes no grant. An expired abandoned transaction does the same on the next insert's cleanup. |
| Code and PKCE | API test | A second consume of a consumed code returns `invalid_grant` and revokes the grant that code produced. PKCE mismatch and an expired code or transaction are `invalid_grant` and do not revoke. A replay after reconnect revokes the new grant. That is the accepted N11 outcome. |
| Rotation | API test | Two concurrent refreshes: exactly one succeeds. The loser is reuse, the grant is revoked, and the next Bearer call is 401. No grace window. A later replay of `previous_connector_refresh_hash` does the same. |
| Connector revoke | API test | `POST /assistant/oauth/revoke` with the current opaque refresh returns 200 and revokes the grant. The previous hash returns 200 and revokes the grant as reuse. An unknown token returns 200 and does not change a grant. |
| Reconnect | Integration | After Disconnect, Approve works. The pre-reconnect access token is 401 `stale_token`. The previous Cognito refresh was passed to revoke before the ciphertext changed. |
| `client_credentials` | API test | `client_credentials` and an unknown `grant_type` are `unsupported_grant_type`. |
| Rate limit and audit cap | API test | Token endpoint over the ceiling is 429. The four GETs are 120/min/IP. Eleven `bad_token` Bearers from one IP in one minute write one `LOGIN_FAILURE`. A `wrong_client` token still writes a row. Unmapped `sub` uses `getAuthSystemAuditOrgId()`. Several `get_practice` calls from different IPs do not 429 each other on the four-GET limit, because the inner calls are exempt. |
| IdP attach | `CognitoProvisioningService` test | Both client ids are updated. The assistant update still carries its callback URLs and `quiver/api.read`. |
| SPA scopes | Terraform assertion or plan test | SPA `allowed_oauth_scopes` does not include `quiver/api.read`. Assistant `write_attributes` is empty. |
| Origin on `/mcp` | API test | A foreign `Origin` is rejected. A request with no `Origin` is not rejected for that reason. |
| `via` cannot be injected | API test | A header or body field named `via` or `mcp` does not set `authn.via`. `via` is `mcp` only when `isComposedRequest` is true. |
| UI | `apps/web` test | Flag off: no Connect link. After Disconnect the page says Disconnected and the session shell is still there. Error and loading states render. |

Mark picked (a). Write both (a) tests. Do not write the (b) test.

## 12. Out of scope

- Any MCP tool other than `get_practice`. Increment-002 and Increment-003.
- Bearer acceptance outside §4.3.
- React SPA landmarks, scraping, or an agent-navigable UI.
- A bot Entra application, Graph scopes, or a shared bot principal.
- `acting_as_user_id` for assistant calls, grant-replace, guest tokens, and minting `quiver.sid` for assistants.
- Reusing the SPA Cognito client or changing its TTL, scopes, or callbacks.
- `client_credentials` or any machine grant. A pre-token Lambda.
- Shipping `AGENTS.md` or this plan into deploy or `/admin/docs`.
- FEAT-46, Bedrock, and prompt logs.
- First-party Grok catalog listing.
- Terraform apply, unflagging prod, and merging this pull request.
- PHI to a non-BAA assistant host.

## 13. Closed by Mark (2026-10-07)

**BH-51-1-4, option (a).** A platform-org admin has `actingAsUserId == null`, so `isOperator` is true (`operatorAccess.ts` lines 12–14). Org-context middleware then passes `isPlatformAdmin: true` (`orgContext.ts` lines 64–68) and, on a match, clears nonclinical scope (`orgContext.ts` line 93). Mark closed this as option (a). Option (b) is not implemented.

- Callback fails closed when the user's home org is the platform type. `LOGIN_FAILURE` reason `operator_not_allowed`. No grant row. Inc-001 connects customer users only.
- `AssistantBearerAuthenticator` returns 401 `operator_not_allowed` on every call when the home org is the platform type. The home org is `resolveHomeOrgForUser` (the default org), which can change after connect.
- Tests: a platform-org admin's Approve does not create a grant and does not issue a code. A user's default org switched to the platform type after connect makes the next Bearer call 401 `operator_not_allowed`.

Q1, Q2, and Q3 are closed in the review fold. They are not open.

## 13.1 Round-3 non-blocking folds

- **N14.** Expiry-cleanup Cognito revoke runs outside any database transaction, at most 3 rows, best-effort. The authorize response does not wait. Abandoned refreshes are revoked only on a later insert. ADR-0018 records that residual.
- **N15.** Approve clears the transaction refresh in the same database transaction as the grant write. Cleanup also skips rows that already have an authorization code.
- **N16.** Inner composed requests write no audit row. Only the outer `POST /mcp` writes `assistant.mcp`.
- **N17.** The operations doc says that, with no grace window, a refresh retried after a timeout revokes the grant.

## 14. Debt (not this increment)

- **N6.** Stays debt for the practice-switching delta. Do not extract the read services for `list_practices`. That tool adds no query and no business rule: it composes `GET /api/ops-scope/practices`, which `get_practice` already composes, and projects fields. The switch adds no authz logic in `mcp/`. Authz stays in org-context and `CrossOrgAccessResolver`, reached through `app.handle`. Extracting services now would fork those gates outside the middleware chain. `get_practice` stays on `app.handle`. The registry and the shared composed-GET helper in the delta remove the plumbing duplication. They are not a domain extraction. N6 becomes due, before the next tool merges, at the first of these triggers. ADR-0018 records the same five triggers when this delta is implemented.
  - **T1.** A tool needs data no existing allowlisted GET returns, or it would add a fifth `ASSISTANT_BEARER_READ_ROUTES` entry, or it needs its own repository query.
  - **T2.** A write tool, or any tool with side effects.
  - **T3.** MCP-side code filters, joins, or aggregates across composed responses beyond field projection. That is a new domain rule in `mcp/`. `get_practice`'s existing `slugAllowed` / `filterOwned` is grandfathered until this delta removes the pre-check. It is not a precedent for a new rule.
  - **T4.** A third tool.
  - **T5.** A tool call needs more than four composed requests, or composed-call timeouts or latency show up in operations.
- **I-3.** A sweeper that retries Cognito revoke while `status=revoked` and ciphertext remains. This increment retries on the next Disconnect and revokes the previous refresh on replace. A failed revoke that still holds ciphertext emits `assistant_cognito_revoke_pending` so the stuck refresh is visible inside 30 days. No new job.
- Repo-wide coverage threshold (**R10.3**) stays off. Only the new modules are held to 90%.

## Delta: practice switching

**Plan only (2026-10-08), rewritten after review.** Mark's scope addition, with the ruling from Blackhat and LeBron. Bob passed and Blackhat cleared the code at `716597fb` (`ci-pr` run `37654435111`). Both then returned changes-needed on this plan at `e371fa8e` (Bob S1–S7, Blackhat P-1–P-4). This section replaces that draft. Write no application code, tests, or doc edits in this round. Operator rule (a) in §13 is unchanged. Q1 and Q2 are unchanged. Omitted `practiceSlug` still means the home org (Q3).

The resolution table below replaces the sentence-by-sentence patches of §4.4. §12's "any MCP tool other than `get_practice`" allows `list_practices` only. §14 N6 stays debt, with triggers T1–T5.

### Stateless switching

Each `get_practice` call carries its own optional `practiceSlug`. The server does not remember the last slug. There is no `set_current_practice` tool, no MCP session, and no hat on the grant. `list_practices` takes no slug.

### Outer `X-Org-Context` on `/mcp`

Reject the header. This replaces the earlier sentence that forwarded an outer `X-Org-Context`, and it replaces the test note that kept that header row.

`/mcp` is outside the `/api` org-context stack. The only reader of the header on this route is `orgHeader` in `assistantMcp.ts` (line 232). Delete that read. Composed calls take `X-Org-Context` only from the zod-validated, lowercased `practiceSlug`. They never copy `req.headers`.

Reject when `req.headers['x-org-context'] !== undefined`. That includes an empty value, a whitespace-only value, and a repeated value. The per-IP limit stays first and unchanged, inside `authenticate`, before the token is parsed (`assistantBearer.ts`). The header reject runs after Bearer verification, before batch parsing, and before the per-user charge. A rejected header costs that per-IP slot and never a per-user slot.

The response is HTTP 400 with this JSON-RPC body and no other keys in `error`:

```json
{ "jsonrpc": "2.0", "id": null, "error": { "code": -32600, "message": "X-Org-Context not supported on /mcp; use practiceSlug" } }
```

This is the one protocol error on `/mcp` that is HTTP 400 rather than HTTP 200. ADR-0018 records that exception when this delta is implemented. No composed call runs, and no `assistant.mcp` row is written.

Tests, each HTTP 400 `-32600` with that message, no composed call, and no `assistant.mcp` row: a single call; a batch; an empty value; the header together with `practiceSlug`.

### Outer principal

Tools never use the outer `/mcp` principal for data or PHI decisions. Each composed request rebuilds its principal through the `/api` stack. Org-context re-evaluates `canAccessPhi` from the grant for that effective org (`orgContext.ts` sets `canAccessPhi` from `grants[0]`). A future PHI tool uses that composed value. None of the four allowlisted GETs read `canAccessPhi`, and none returns PHI today. ADR-0018 records the same sentence.

### Reach of `practiceSlug`

`practiceSlug` reaches whatever the org graph grants, the same orgs the web app can put in `X-Org-Context`: portfolio, holding, and support-service practices, and also stakeholder targets and non-practice orgs such as networks. `list_practices` is narrower. It walks the downward ops-scope edges only. LeBron and Mark may later restrict `practiceSlug` to practice-type orgs. Until they do, the switch matches the web app, and it is wider than today's `get_practice` ops-scope pre-check.

### Resolution

This table is the post-delta resolution. It replaces §4.4's "slug provided → 404 `Practice not found`" bullet and the threat-row sentence "Tool does not set `X-Org-Context`". The practices pre-check (`slugAllowed` in `getPracticeTool.ts`) is removed. A reachable org that is not a practice no longer falls through that pre-check into the old 404.

`practiceSlug` is lowercased in the `@quiver/types` schema before the alphanumeric check, so `ABC` is `abc`. Generated slugs are already lowercase (`packages/types/src/slug.ts`). `ownerPracticeSlug` and `filterOwned` use that canonical value. The raw argument is not logged and is not compared case-sensitively.

| Case | Composed calls | `ownerPracticeSlug` | Result |
| --- | --- | --- | --- |
| Outer `X-Org-Context` on `POST /mcp`, including empty or repeated, with or without `practiceSlug` | None. The per-IP slot is taken first, during Bearer. The reject then runs before batch parsing and before the per-user charge. | None | HTTP 400, JSON-RPC `-32600`, message `X-Org-Context not supported on /mcp; use practiceSlug`. No `assistant.mcp` row. The per-user counter is unchanged. |
| Malformed `practiceSlug` | None | None | HTTP 200 tool result, `isError: true`, a 400-style error. The name matched, so the call counts as a known tool. |
| Slug omitted, no header | Home org. Today's Q3 path: org-profile, then locations and operating units, or the practices list when org-profile is 400. | Omitted | Home-org payload, deep-equal to the cookie calls with no header. |
| Accepted practice | Org-context on every composed call with the lowercased slug, then org-profile, locations, and operating units. | That lowercase slug | HTTP 200 for that practice. Not the home payload. |
| Accepted org that is not a practice (network, stakeholder, or another type the graph grants) | The same three calls inside that org. | That lowercase slug | HTTP 200. The old 404 `Practice not found` is gone. org-profile's existing problem, including the 400 for a network that is not a practice group, stays embedded in that part. Locations and units follow those handlers for the effective org. |
| Unknown or unreachable slug, including a practice user sending the platform org's slug | The first composed call only. Stop when the problem type is `/problems/cross-org-denied`. Do not dispatch the rest of that tool call. Do not retry without the header. | Not sent. The call stops on the header check inside org-context. | See Denial. Unknown and unreachable look the same. |

A 403 whose type is not `/problems/cross-org-denied` is a feature-guard (or the org-profile 400 above). It stays embedded in that part, and the other parts of that tool call still run, as `get_practice` does today. The stop rule keys on the problem type only.

### Denial

A cross-org denial is a per-call `tools/call` result with `isError: true` inside HTTP 200. It is not an HTTP 403 on `POST /mcp`. One denied batch entry does not discard sibling results. A revoked grant is still HTTP 401 with `WWW-Authenticate` for the whole call, because the token is dead.

`structuredContent` is exactly `{ "type": "/problems/cross-org-denied", "status": 403 }`. No `detail`, no slug, and no practice, location, or unit keys. Unknown and unreachable slugs return that same body. Org-context may still write different audit actions (`ACCESS_DENIED` for an unknown or inactive slug, `CROSS_ORG_DENIED` for a known slug the human cannot access). The tool body does not reveal which one fired.

### `list_practices`

Read-only. It takes no `practiceSlug` and never sends `X-Org-Context`, from an argument or from the outer request. That matches `useOpsScopePractices.ts`: the practice gate lists from the hat, because sending the selected practice would collapse ops-scope to that practice alone. A "list within a switched org" mode is not this tool. It would need its own reason and its own test.

`listPracticesInputSchema` in `@quiver/types` is an empty strict object. An input that includes `practiceSlug` fails that schema, does not compose, and does not return a collapsed list.

The tool calls only `GET /api/ops-scope/practices`, through the shared composed-GET helper and `app.handle`, with the same Bearer re-checks as `get_practice`. A mid-call revoke is HTTP 401 for the whole call. The route is already the fourth entry of `ASSISTANT_BEARER_READ_ROUTES`:

- `GET /api/org-profile`
- `GET /api/locations`
- `GET /api/operating-units`
- `GET /api/ops-scope/practices`

Leave that constant as that exact list. Do not add a route or a fifth entry. Bearer writes stay 401.

Project each practices-array row to `{ slug, name, id }` where `slug` is `orgSlug`, `name` is `name`, and `id` is `orgId`. Include the self row the handler appends when the effective org is itself a practice. Drop `ehrSystem`, `ehrPracticeId`, `isSelf`, and the wrapper fields. The output schema is `{ practices: { slug: string, name: string, id: number }[] }`. The exact key set on each practice is those three. Names are untrusted tenant data, the same residual ADR-0018 already records for `get_practice`. The numeric `id` is the `orgId` the SPA already receives. The slug is the handle a later `get_practice` passes as `practiceSlug`.

No new feature key, AWS resource, SPA change, or `packages/api-client` method.

The parity test deep-equals the cookie `GET /api/ops-scope/practices` with no `X-Org-Context`, projected the same way. The negative test calls `list_practices` again after a successful `get_practice` that used an allowed `practiceSlug`: the list is unchanged and still matches that no-header cookie GET.

### Tool registry

One registry, `{ name, description, inputSchema, execute }`, in `apps/api/src/mcp/tools.ts`. It drives `tools/list` (`z.toJSONSchema` on each `inputSchema`), the name check before the rate count, dispatch, and `details.mcpTool`. There is no second `if` for `list_practices`.

Both tools import one composed-GET helper, `apps/api/src/mcp/composedGet.ts` (the timeout and `createComposedRequest` wrapper that today sits inside `executeGetPractice`). `list_practices` lives in `apps/api/src/mcp/listPracticesTool.ts`. `getPracticeTool.ts` stays and calls the helper.

Those three paths join the single covered-file list (Bob N19) at the 90% branch floor, with `assistantBearerRoutes.ts`.

### Audit

A successful `tools/call` writes one `assistant.mcp` row and zero `assistant.api` rows. `details` keep `authMethod`, `oauthClientId`, `grantSlug`, and `mcpTool`, and add `effectiveOrgSlug`.

Take `effectiveOrgId` and `effectiveOrgSlug` from the composed request's `req.principal` after org-context has run, not from the input string and not from the outer `/mcp` principal. The outer principal is always the home org, because org-context does not run on `/mcp`. Pass the audit writer a principal copy carrying the composed `effectiveOrgId` and `effectiveOrgSlug`. `AuditLogWriter` sets the column from `effectiveOrgId` and strips `details.effectiveOrgId` on purpose. The column is authoritative. `details.effectiveOrgSlug` is the composed `effectiveOrgSlug`, the same org. An omitted slug has no header on the composed call, so both the column and the slug are the home org. An upper-case `practiceSlug` logs the canonical lowercase slug.

Do not put the org name, tax id, address, token, or the raw slug argument in `details`.

**One exception to "inner composed requests write no audit row"** (this sentence qualifies §4.4 and §13.1 N16, and it is the only place that exception is stated). Org-context denial rows written from a composed request are kept. They are the only inner rows. A denial therefore writes one `ACCESS_DENIED` or `CROSS_ORG_DENIED` row, zero `assistant.mcp` rows, and zero `assistant.api` rows. A 401 writes no successful `assistant.mcp` row.

### Rate limit

Blackhat P-4 wins, reconciled with Bob S4. One function, `chargeMcpPost(userId, knownCount): Promise<number>` in `apps/api/src/mcp/mcpRateCharge.ts`, charges `max(1, knownCount)` per `POST /mcp`. It returns `grantedCount`. Both the single-message path and the batch path call it. Delete `consumeUserMcp`. Remove the authenticator's per-user consume for `POST /mcp` and the per-call consume at `assistantMcp.ts` lines 219–225.

`chargeMcpPost` drives the existing `AssistantLimiter.allow('user:mcp:'+userId, assistantLimit(60))` once per slot and stops at the first `false`. It does not ask the store for a multi-hit increment. `grantedCount` is how many of those `allow` calls returned true. The MySQL test writes `rate_limit_hit` for key `asst:user:mcp:<userId>` with `hits = ceiling - K` and a future `expires_at`. `ceiling` is `assistantLimit(60)` (1000 when `QUIVER_INTEGRATION_DB=1`). The next POST then grants exactly K.

The name check against the registry happens before `knownCount`. A known tool is a registry name. A known tool with bad arguments counts: a malformed `practiceSlug` costs its slot and still performs no composed call. Slots are granted to known calls in batch-array order. The first `grantedCount` known calls run. Each later known call is throttled and does not run.

`initialize`, `tools/list`, notifications, unknown tools, and bad bodies have zero known calls, so `knownCount` is 0 and the function still requests the floor of 1. They keep a per-user limit. An unknown tool does not add to `knownCount`. The per-IP limit stays first, inside Bearer, before the token is parsed. The header reject costs that per-IP slot and never a per-user slot.

The batch cap stays 10. An empty batch or a batch over 10 stays one JSON-RPC `-32600`. A batch of N known calls costs N slots. With K slots left and N known calls, the first K run and the rest get `-32000`.

`grantedCount` of 0 on a POST with no known calls is HTTP 429 `/problems/rate-limited`. `grantedCount` of 0 for a known call, and each known call past `grantedCount`, is HTTP 200 with JSON-RPC code `-32000` and a rate-limit message. That replaces `-32603`.

### Operator rule (a)

Unchanged. A platform-org home still cannot connect (`operator_not_allowed`). The authenticator still returns 401 `operator_not_allowed` on every call when the home org is the platform type, before any tool and before any composed call. `practiceSlug` does not bypass it. Option (b) stays unimplemented.

### Tests

MySQL, `tests/integration/assistant/assistantMcp.test.ts`, through `createApp`, except the malformed-slug row, which may be the API test that already asserts the compose helper is not invoked. The rate-limit rows use the real limiter (Blackhat nit A), not a mock of `consumeUserMcp`.

| Case | Outcome |
| --- | --- |
| Allowed non-home org | `get_practice` with that practice's `practiceSlug` and no outer header returns HTTP 200. The payload matches the cookie calls that send the same `X-Org-Context`. It is not the home payload. |
| Omitted slug | No `practiceSlug` and no header. The payload deep-equals the home cookie calls. |
| Disallowed or unknown slug | HTTP 200, `isError: true`, `structuredContent` exactly `{ type: '/problems/cross-org-denied', status: 403 }`. No slug and no practice, location, or unit keys. A single call, and the same body for an unknown slug and an unreachable slug. |
| Mixed batch | One batch: an allowed slug, a denied slug, and no slug. Each entry has its own outcome. No entry inherits another's org. HTTP 200 for the batch. |
| `list_practices` matches the UI | The `practices` array deep-equals the cookie GET with no header, projected to `{ slug, name, id }`, including the self row when the effective org is a practice. Each object has exactly those three keys. |
| `list_practices` unchanged | After a switched `get_practice`, a new `list_practices` call still matches that no-header cookie GET. |
| Revoked grant | After Disconnect, the same access token is HTTP 401 on `list_practices` and on `get_practice` with a `practiceSlug`. |
| Outer header | Single call, batch, empty value, and header together with `practiceSlug`: HTTP 400 `-32600` and the message above. No composed call. No `assistant.mcp` row. The per-IP `rate_limit_hit` for `asst:ip:mcp:<ip>` advances by one. The per-user key `asst:user:mcp:<userId>` is unchanged. |
| Audit, switched and home | A switched call's `effective_org_id` column is the target org id and `details.effectiveOrgSlug` is that org's lowercase slug. A home call records the home org in both. An upper-case `practiceSlug` logs the lowercase slug. |
| Denial audit | A denied slug writes one org-context denial row (`ACCESS_DENIED` or `CROSS_ORG_DENIED`) and no `assistant.mcp` row and no `assistant.api` row. |
| Operator with `practiceSlug` | A platform-home token is HTTP 401 `operator_not_allowed` on `tools/call` with a customer `practiceSlug`. No composed call runs. |
| Platform org slug | A practice user sending the platform org's slug gets the fixed denial body. It does not reveal that the org exists. |
| Malformed slug | HTTP 200, `isError: true`, 400-style error. No composed call. |
| Rate limit, single | One known `get_practice` costs one slot on the real limiter. A second charge is not taken. |
| Rate limit, batch | N known calls cost N slots. A throttled entry is `-32000`. A batch with no known call (unknown tool names) costs 1. `initialize` and `tools/list` each cost 1 and no more. With K slots left and N known calls, the first K run and the rest are `-32000`. |

### Follow-ups from the `716597fb` review

Fold these in the same implementation. The N-numbers here are Bob's on the 716597fb craft re-review. They are not §13.1 N14–N17.

**Blackhat BH-51-R-2 (Low).** `revokeActive` (`typeormAssistantStore.ts` lines 130–144) and `setActiveCiphertext` (lines 168–176) match `id` and `status` only. Add the `generation` the caller read, in both updates and in the memory store, the same predicate `clearRevokedCiphertext` already uses. A reconnect reuses the row id and increments `generation`, so the old refresh matches zero rows. One MySQL test overlaps a refresh with a reconnect and shows the new generation stays active with its own ciphertext. It fails if either update can still match on `id` and `status` alone. Cover the revoke path and the ciphertext-rotation path.

**Blackhat nits.**

- **A.** The rate-limit rows above, on the real limiter, for a single call and a batch. A batch with no known call still costs 1.
- **B.** The impersonation-plus-Bearer test writes `actingAsUserId = 42` onto the session row. Drive a real impersonation through `POST /api/me/impersonate`: an operator session acting as a real user, that cookie sent with a practice user's Bearer. `acting_as_user_id` on the audit row stays null. The principal is the token's human. Operator rule (a) is unchanged.
- **C.** Fill the PR section "Coverage from CI" from the green `ci-pr` integration job for the implementation commit (between `ASSISTANT_COVERAGE_BEGIN` and `ASSISTANT_COVERAGE_END`). The table from run `37654435111` omits `assistantBearerRoutes.ts`, so it is not the table to publish. Add that file, `tools.ts`, `composedGet.ts`, `listPracticesTool.ts`, and `mcpRateCharge.ts` to the 90% branch gate through the single list in Bob N19.

**Bob N15–N20.**

- **N15.** Rename the `covers protocol edges, tool failures, and a batch 401` case in `assistantRoutes.test.ts` to the behaviour it proves. Rename `assistantHttpCoverage.test.ts` to match its describe (connect, consent, and token routes). At `assistantRuntime.test.ts` line 34, assert that `record` resolves and writes no row when `req.audit` is absent.
- **N16.** Satisfied by the rate-limit section: one charging function, `max(1, known tools/calls)`, no second consume at lines 219–225, name check before the count. P-4 keeps the floor of 1 for a POST with no known call.
- **N17.** The throttled known call uses `-32000`, as the rate-limit section says.
- **N18.** Remove the dead notification check at `assistantMcp.ts` lines 343–350. Lines 343–346 already return 202 for a notification.
- **N19.** One covered-file list. The paths are copied today in `apps/api/vitest.config.ts` (`assistantSources`), `apps/api/vitest.integration.config.ts` (the coverage `include`), and `apps/api/scripts/checkAssistantCoverage.ts` (`required`). One list feeds the coverage include and the 90% gate.
- **N20.** Restore `pnpm test:integration` in the API integration job, or explain the parity in the PR. The repo script is `turbo run test:integration --filter=@quiver/api`, which depends on `^build` and runs `vitest.integration.config.ts` without `ASSISTANT_COVERAGE`. The job on `716597fb` builds with `turbo run build --filter=@quiver/api^...` and runs that config under `ASSISTANT_COVERAGE=1`, which adds the assistant unit tests. A restored script must still run the MySQL suite and the branch floor. An explanation must cover the turbo dependency build, the same integration config and MySQL env, and the extra assistant unit files the floor needs.

### ADR-0018 text for the implementation

When this delta is implemented, ADR-0018 gains these paragraphs. This round does not edit the ADR.

- **HTTP 400 on `/mcp`.** Protocol errors stay HTTP 200, except one case: `X-Org-Context` on `POST /mcp` is HTTP 400 JSON-RPC `-32600` with message `X-Org-Context not supported on /mcp; use practiceSlug`. The per-IP limit stays first, before the token is parsed. The header check is presence of the header, including empty and repeated values, after Bearer verification and before batch parsing and before the per-user charge. A rejected header costs the per-IP slot and never a per-user slot.
- **Per-user charge.** One function charges `max(1, known tools/calls)` per `POST /mcp`. A POST with no known call still costs 1.
- **PHI.** Tools never use the outer `/mcp` principal for data or PHI decisions. Org-context re-evaluates `canAccessPhi` on each composed request.
- **N6 triggers.** The same T1–T5 text as §14. Extraction is due at the first of those triggers, not for `list_practices`.

### Later, after this plan is clear

Types in `@quiver/types` (lowercased `practiceSlug` on `get_practice`, empty strict `listPracticesInputSchema`, the list output schema), then the registry, the shared helper, the MCP handler, and the audit field, then the MySQL tests and the `716597fb` follow-ups. Update `docs/assistant-mcp-architecture.md`, `docs/assistant-mcp-operations.md`, and ADR-0018 with the paragraphs above, then `pnpm updocs`. Hold the registry modules and `assistantBearerRoutes.ts` at the 90% branch floor. No Terraform, no feature key, and no SPA change.
