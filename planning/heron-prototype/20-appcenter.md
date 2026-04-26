# AppCenter-dev — User / Role / Auth0 Admin API

**Repo path:** `Software/GitHub Code/AppCenter-dev`
**Stack:** ASP.NET Core 8 Web API, Dapper + Npgsql (PostgreSQL), Auth0 Management API via RestSharp, Swashbuckle, Newtonsoft.Json
**Deployed:** Render as `appcenter-843i.onrender.com` on port `5070`

---

## 1. Intent

AppCenter is the **user and role administration service**. It bridges Auth0 (identities) and the two application databases (app-specific profile + company membership + role + UI-section permissions).

Responsibilities:

- **Auth0 user lifecycle** — list, create, block, unblock users via the Management API (M2M client-credentials token).
- **User mirror** — create corresponding rows in the local `"user"` table (AppCenter DB) and link them to companies through `company_user` (Equilibrium DB).
- **Role assignment** — set `company_user_role` rows per company membership.
- **Preview / access level** — write `user_preview_access` rows.
- **UI-section gating catalog** — aggregate `ui_section` + `role_permission` + `role` for the SPA to gate routes.
- **JWT-gated API** — all admin endpoints accept Auth0-issued JWTs, with a dev bypass and a shared-secret header bypass.

## 2. Projects

| Project                    | Role                                                                              | References                                                                |
| -------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `AppCenter` (web)          | Host, controllers, Swagger, JWT, `Startup`, `AppStart`, `SwaggerAuthMiddleware`   | `AppCenter.Business`, `AppCenter.Models` + `Insight.Common.Utilities.dll` |
| `AppCenter.Business`       | Auth0 REST calls (`Auth0` static class), orchestration (`User`, `RolePermission`) | `AppCenter.DataRepository`, `AppCenter.Models`, `RestSharp`               |
| `AppCenter.DataRepository` | Dapper + Npgsql repositories                                                      | `AppCenter.Models`                                                        |
| `AppCenter.Models`         | DTOs                                                                              | (leaf)                                                                    |

`Insight.Common.Utilities` is referenced as a **binary DLL** (config helper + logging). Its public surface includes `ConfigHelper.Get`, `GetConnectionString`, `LogHelper`, and related members.

## 3. Auth0 integration

### Token acquisition

`Auth0.GenerateToken` does client-credentials to `{BaseApiUrl}oauth/token` with `audience = {BaseApiUrl}api/v2/`. Config keys:

```
Auth0 {
  BaseApiUrl, Domain, ClientId, ClientSecret, PostLogoutUri
}
```

**The `ClientSecret` is committed in-repo** — treat the committed tree as compromised.

### Management API calls used

| Op                 | Verb  | Path                                                                                                                |
| ------------------ | ----- | ------------------------------------------------------------------------------------------------------------------- |
| List users (paged) | GET   | `api/v2/users?per_page=100&include_totals=true&page={n}`                                                            |
| Create user        | POST  | `api/v2/users` (body: `name`, `email`, `app_metadata` (roles array), `connection: "email"`, `email_verified: true`) |
| Patch user         | PATCH | `api/v2/users/{auth0_user_id}` (body `{ blocked }` or metadata)                                                     |
| Users by email     | GET   | `api/v2/users-by-email?email=...` (defined, not wired into a controller)                                            |

Roles are stored in `app_metadata.roles` as a **string array** like `[ "userid:42" ]`. It embeds the local numeric user id in a free-text field; it is not Auth0 Roles.

### Incoming JWT validation (`Auth0Config.cs`)

- JWT Bearer scheme: `Authority = https://{Domain}/`, `Audience = Auth0:ClientId` (unusual; normally the API identifier).
- `ValidateIssuer` and `ValidateAudience` are **both false**.
- `OnAuthenticationFailed` **redirects** to Auth0 logout — wrong for an API.

### Shared-secret bypass

`ApiActionFilter` (applied via `BaseApiController`):

- **Development:** returns immediately, no auth.
- Otherwise: allow if `User.Identity.IsAuthenticated`, else allow if request header `connectionId` equals `MasterConnectionId` from config, else 401.

This header-based bypass is the backdoor the frontend uses when it has not yet attached a bearer token. It is a **security hazard**.

### `ActionContextModel`

Every request on a controller deriving from `BaseApiController` has an `ActionContext()` method that builds:

```csharp
ActionContextModel {
  UserId, CompanyId, ConnectionId, Authorization, Env,
  EventDateTime = UtcNow,
  Client (from Host),
  UrlReferer
}
```

**Crucial:** `UserId` and `CompanyId` come from **request headers**, **not JWT claims**. The service trusts the caller to supply tenancy. This is unsafe for multi-tenant correctness.

## 4. Controllers

Base route `[Area("Api")]` + `[Route("[controller]")]`. Verify actual URL at deploy time (`/User/...` vs `/Api/User/...`).

### `UserController`

| Action            | Verb | Route                      | Input                                    | Output                                                                                                                                                                                                    |
| ----------------- | ---- | -------------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CreateUser        | POST | `CreateUser`               | body `UserModel`                         | `UserModel`; if `user_id == 0` also creates Auth0 user; always ensures `company_user` row for `ActionContext.CompanyId`; if `role_ids` present, calls `UpdateUserRole` with hard-coded `access_level = 3` |
| BlockUsers        | POST | `BlockUsers`               | `List<UserEmailModel>` (no `[FromBody]`) | string; PATCH Auth0 `{blocked:true}` + update local `status`                                                                                                                                              |
| UnblockUsers      | POST | `UnblockUsers`             | `List<UserEmailModel>`                   | string; PATCH `{blocked:false}`                                                                                                                                                                           |
| CheckExistingUser | GET  | `CheckExistingUser?email=` | query email                              | `UserModel` or 404                                                                                                                                                                                        |

### `RolePermissionController`

| Action           | Verb | Route                     | Input                                         | Output                                                                                                          |
| ---------------- | ---- | ------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| UpdateUserRole   | POST | `UpdateUserRole/{userId}` | route `userId` + body `UpdateUserRoleRequest` | Ok/BadRequest; transactionally rewrites `company_user_role` rows and upserts `user_preview_access.access_level` |
| GetUISectionData | GET  | `GetUISectionData`        | —                                             | anonymous-shaped JSON: UI sections with the role IDs that may see them                                          |

### `Auth0Controller`

| Action   | Verb | Route      | Behavior                                 |
| -------- | ---- | ---------- | ---------------------------------------- |
| GetUsers | GET  | `GetUsers` | `Auth0.GetAuth0Users()` → paginated list |

### `HomeController`

MVC `Controller` with `Index` → `Views/Home/Index.cshtml` (empty placeholder). Not API-secured.

## 5. Data model

See `81-cross-cutting-data-model.md` for the canonical schema. Tables AppCenter owns:

- `"user"` (AppCenter DB) — `user_id`, `auth0_user_id`, `first_name`, `last_name`, `email`, `status`
- `ui_section` (AppCenter DB) — `ui_section_id`, `name`, `path`, `parent_id`, `sequence`, `access_level`
- `role` (AppCenter DB) — `role_id`, `name`
- `role_permission` (AppCenter DB) — `role_id`, `ui_section_id`
- `user_preview_access` (AppCenter DB) — `company_user_id`, `access_level`
- `company_user` (Equilibrium DB, writes through AppCenter) — `company_user_id`, `company_id`, `user_id`, `status`
- `company_user_role` (Equilibrium DB) — `company_user_id`, `role_id`

## 6. Config / deployment

### `appsettings.json`

Structure (keys only, secrets redacted):

- `Logging`, `AllowedHosts`
- `Auth0` (see above)
- `ConnectionStrings: { DefaultConnection, EqConnection }`
- `AllowSpecificOrigins` (pipe-separated)
- `MasterConnectionId` (GUID used as the shared-secret bypass)

`launchSettings.json` — HTTP `5019`, HTTPS `7151`.

### Swagger

`SwaggerConfig` registers a Bearer scheme; `SwaggerAuthMiddleware` implements **HTTP Basic** protecting `/swagger` with hard-coded credentials (`EQUser` / `EQ#1234`). The middleware is currently **commented out of the pipeline**, which means Swagger is public. Fix either by removing Swagger in prod or by proper auth.

### Docker

| File                          | Behavior                                                                            |
| ----------------------------- | ----------------------------------------------------------------------------------- |
| `AppCenter/Dockerfile`        | Multi-stage; `EXPOSE 5070`; `ASPNETCORE_URLS=http://+:5070`; `dotnet AppCenter.dll` |
| `docker-compose.yml`          | Maps 5070:5070; mounts `appsettings.Development.json` read-only                     |
| `docker-compose.override.yml` | Same + optional hot reload (commented)                                              |

Compose does not start Postgres or Auth0 — both are external.

## 7. Bugs / sharp edges to be aware of

- `Auth0.UpdateAuth0User` PATCHes `api/v2/users/{user.UserRoles}` — `UserRoles` is `string[]`, not `auth0_user_id`. The helper `RestClientCall` also ignores the `methodType` parameter and always uses PATCH. Metadata sync is broken.
- `UserRepository.UpdateUserAuth0Id`: name says one thing, SQL updates name/email/status by `user_id` and does not touch `auth0_user_id`.
- `RolePermissionRepository.UpdateUserPreviewAccess`: takes a `companyId` argument that the SQL does not use.
- `UserController.BlockUsers` / `UnblockUsers` take `List<UserEmailModel>` without `[FromBody]` — JSON model-binding can fail.
- `ApiActionFilter` disables all auth in `Development`, and `BaseApiController.ActionContext` reads `userId` / `CompanyId` from headers — tenancy is header-driven, not claim-driven.
- `ValidateIssuer` and `ValidateAudience` are off.
- `user.UserRoles = new[] { $"userid:{user.user_id}" }` is the entire "role" stored in Auth0 `app_metadata` — not real role information.
- `UserCreationModel` is defined but unreferenced; `GetUserByEmail` is implemented but unreferenced.
