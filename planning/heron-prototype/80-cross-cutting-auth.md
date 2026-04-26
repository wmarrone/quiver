# Cross-cutting: Auth, Identity, and UI Gating

This consolidates how the code drops share (and mishandle) identity, as observed in the prototype.

---

## 1. Auth0 tenant (de facto single tenant)

- **Tenant:** `heroneq.us.auth0.com`
- **Every app** (`Home-dev`, `EQApp-dev`, `EQAlpine-dev`, `Acquisitions-dev` SPA, `AppCenter-dev` API, `EQService-dev` API) points at this tenant.
- **Applications in the tenant (implied):**
  - A **web app** (OIDC) for Home-dev's cookie-backed session (`Auth0.AspNetCore.Authentication` 1.4.1).
  - **SPA** clients for EQApp, EQAlpine, Acquisitions. Each is given a `VITE_AUTH0_CLIENT_ID`. `cacheLocation: 'localstorage'`, `useRefreshTokens: true`.
  - An **M2M** application used by AppCenter-dev to call the Management API via client credentials (`Auth0:ClientId` + `Auth0:ClientSecret` in its `appsettings.json`).
- **Custom claim:** user roles are delivered as a JSON-encoded string on the token (key like `"https://schemas.heron.com/roles"` or `"userRoles"` depending on project). The SPA parses it and specifically extracts `userid:N` to get the numeric app-side user id.
- **`app_metadata.roles`** is used by AppCenter-dev to store role-like strings — but as a weak convention (the array holds a single string like `userid:42` rather than named roles).

## 2. Sign-in surfaces

| App                    | Auth handler                                                           | Default post-login target                    |
| ---------------------- | ---------------------------------------------------------------------- | -------------------------------------------- |
| `Home-dev`             | Auth0 OIDC middleware + application cookie                             | `returnUrl` query param, default `/`         |
| `EQApp-dev`            | `@auth0/auth0-react` (`loginWithRedirect`, `getAccessTokenSilently`)   | Whatever route `ProtectedRoute` was guarding |
| `EQAlpine-dev`         | `auth0-spa-js` directly (currently `enabled=false` → mock `Demo User`) | `/#dashboard`                                |
| `Acquisitions-dev` SPA | `@auth0/auth0-react`                                                   | `/`                                          |
| `AppCenter-dev` API    | JWT Bearer middleware (or `MasterConnectionId` header bypass)          | n/a (API)                                    |
| `EQService-dev` API    | JWT Bearer middleware (or `MasterConnectionId` header bypass)          | n/a (API)                                    |

Both .NET APIs disable issuer + audience validation and redirect to Auth0 logout on failure (inappropriate for a JSON API). Both also short-circuit all checks when `ASPNETCORE_ENVIRONMENT == Development`.

## 3. `ActionContextModel` — the tenancy shim

All three .NET services define an identical shape:

```csharp
ActionContextModel {
  int UserId;
  int CompanyId;
  string ConnectionId;
  string Authorization;
  string Env;
  DateTime EventDateTime;
  string Client;
  string UrlReferer;
}
```

- `Acquisitions-dev` defines it but never uses it.
- `AppCenter-dev` and `EQService-dev` populate it per request in `BaseApiController.ActionContext()` — **from HTTP headers**, not JWT claims.
- Headers read: `userId`, `CompanyId`, `connectionId`, `Authorization`, `env`; plus derived `Client` (from Host) and `UrlReferer`.
- `ApiActionFilter` only checks **authentication**, never compares `CompanyId` against the token. A caller with a valid token can claim to be in **any** company.

This is the single biggest security issue in the prototype.

## 4. Management API usage (AppCenter)

AppCenter's `Auth0` static class (in `AppCenter.Business`) is the only Management-API client:

| Operation      | Verb  | Path                                                                         |
| -------------- | ----- | ---------------------------------------------------------------------------- |
| Token          | POST  | `oauth/token` (`grant_type=client_credentials`, audience `{baseUrl}api/v2/`) |
| List users     | GET   | `api/v2/users?per_page=100&include_totals=true&page={n}` (pages)             |
| Create user    | POST  | `api/v2/users`                                                               |
| Patch user     | PATCH | `api/v2/users/{auth0_user_id}`                                               |
| Users by email | GET   | `api/v2/users-by-email?email=`                                               |

Bugs: `UpdateAuth0User` puts `UserRoles` (a `string[]`) where `auth0_user_id` should be; `RestClientCall` ignores its `methodType` argument.

## 5. SignalR + connection audit

EQService-dev's `ConnectionHub` is the session-awareness channel:

- Connects at `/connectionHub`. Negotiation headers: `userId`, `Authorization`.
- Server broadcasts `UserConnected` / `UserDisconnected` / `ReceiveMessage` / `UserJoinedGroup` / `UserLeftGroup`.
- Client invocations: `SendMessage`, `JoinGroup`, `LeaveGroup`, `NotifyLogout`.
- `connection` audit table is written on connect and updated on disconnect (`out_time`, `is_timeout`). REST mirror is `GET/POST /api/ConnectionLog/...` with an `[AllowAnonymous]` timeout endpoint.
- EQApp's `useSignalR` + `signalRService.ts` echo `connectionId` back as an HTTP header on every subsequent REST call.

Purpose is **presence and session-expiry coordination**, not product data push.

## 6. Roles and UI gating

Schema (AppCenter DB):

```
role            (role_id, name)
ui_section      (ui_section_id, name, path, parent_id, sequence, access_level)
role_permission (role_id, ui_section_id)
user_preview_access (company_user_id, access_level)
```

Schema (Equilibrium DB):

```
company_user         (company_user_id, company_id, user_id, status)
company_user_role    (company_user_id, role_id, access_level?)
```

Contract:

1. `GET /RolePermission/GetUISectionData` (AppCenter) returns every `ui_section` joined with the role ids that may see it.
2. SPA stores that map at login.
3. SPA gates routes / components by `(userRoles ∩ section.roles) != ∅` and/or `access_level`.
4. Writing is done via `POST /RolePermission/UpdateUserRole/{userId}` and (separately) `user_preview_access` via AppCenter.

The specs define the six roles (`Admin`, `Config`, `Provider`, `In Clinic`, `Manager`, `Power User`) but the code does not wire named roles to specific UI sections. The `role` table content is the single source of truth at runtime.
