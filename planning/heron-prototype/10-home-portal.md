# Home-dev — Landing + SSO Launcher

**Repo path:** `Software/GitHub Code/Home-dev`
**Stack:** ASP.NET Core 8 MVC + Razor Views, `Auth0.AspNetCore.Authentication` 1.4.1, Bootstrap + jQuery Validation, Dockerfile for Render.com

---

## 1. Intent

The **front door** of the HearNumberPro / HeronEQ ecosystem. It does three things:

1. Presents a **marketing-style landing page** (HearNumberPro hero).
2. Runs **Auth0 OIDC login** (cookie session on this domain).
3. After login, renders a **dashboard of tiles** that deep-link in new tabs to sibling apps and tools, with **email-domain gating** for internal-only tiles.

It is **not** an identity broker itself — Auth0 is the broker. It is **not** a token relay — sibling apps each authenticate independently against Auth0. Its job is "you arrived at `hearnumberpro.com`, now where do you want to go?".

## 2. Deep-link catalog (hard-coded in `Views/Home/Index.cshtml`)

| Tile                 | Target URL                                                | Gate                                           |
| -------------------- | --------------------------------------------------------- | ---------------------------------------------- |
| Equilibrium (EQApp)  | `https://eq.hearnumberpro.com/`                           | Authenticated                                  |
| Acquisitions         | `https://aq.hearnumberpro.com/`                           | Authenticated                                  |
| EQ Service (Swagger) | `https://eqservice.onrender.com/swagger`                  | Email ends with `@insightresults.com`          |
| App Center (Retool)  | `https://heroneq.retool.com/app/heroneq/home?_embed=true` | Email ends with `@insightresults.com`          |
| Dev Equilibrium      | `https://eq.hearnumberpro.net/`                           | `@insightresults.com` **or** allowlisted email |
| Dev Acquisitions     | `https://aq.hearnumberpro.net/`                           | `@insightresults.com` **or** allowlisted email |

The allowlist and domain checks are done **client-side in the Razor view**; there is no server-side authorization policy enforcing them. That is acceptable for a link-launcher but must not be relied on for secrets.

## 3. Controllers

### `HomeController`

| Action    | Verb | Route           | Behavior                                                                                          |
| --------- | ---- | --------------- | ------------------------------------------------------------------------------------------------- |
| `Index`   | GET  | `/`             | Landing / dashboard view; passes `ViewData["sites"]` (placeholder 1–10) + `LastLogin` from claims |
| `Privacy` | GET  | `/Home/Privacy` | Privacy view                                                                                      |
| `Error`   | GET  | `/Home/Error`   | Default error view + `ErrorViewModel`                                                             |

### `AccountController`

| Action         | Verb        | Route                       | Behavior                                                                                  |
| -------------- | ----------- | --------------------------- | ----------------------------------------------------------------------------------------- |
| `Login`        | GET         | `/Account/Login?returnUrl=` | `ChallengeAsync(Auth0Constants.AuthenticationScheme)`, default `returnUrl=/`              |
| `Logout`       | POST (form) | `/Account/Logout`           | Auth0 `SignOutAsync` → redirect to `/Home/Index`, then cookie `SignOutAsync`              |
| `Profile`      | GET         | `/Account/Profile`          | `[Authorize]` — displays claims                                                           |
| `Settings`     | GET         | `/Account/Settings`         | `[Authorize]` — shows `LastLogin`                                                         |
| `AccessDenied` | GET         | `/Account/AccessDenied`     | Error page                                                                                |
| `Error`        | GET         | `/Account/Error`            | If `?error=login_required` → redirect `/Home/Index?sso_checked=true`; else `AccessDenied` |

Auth0 OIDC callback is `/callback` (handled by middleware, not a controller).

## 4. Auth configuration

`appsettings.json` holds the full Auth0 block:

```
Auth0 {
  Domain         : heroneq.us.auth0.com
  ClientId       : <committed secret>
  ClientSecret   : <committed secret>
  Audience       : <committed secret>
  PostLogoutUri  : https://hearnumberpro.com/
}
```

- Scopes requested: `openid profile email updated_at`.
- Cookie: `HttpOnly`, `SameSite=Lax`, `Secure` (always, except Development).
- `ForwardedHeaders` + a small middleware that forces `Request.Scheme` from `X-Forwarded-Proto` (Render is behind a proxy).
- `_Layout.cshtml` embeds a **hidden silent-SSO iframe** (`prompt=none`) for unauthenticated visitors; when the iframe returns a `code=`, the page navigates to `/Account/Login`.

The `PostLogoutUri` in config is not read by code; the real post-logout URL is `/Home/Index` on the current host. The allowed logout URLs in Auth0 must therefore list every host Home-dev runs on.

## 5. Static assets

`wwwroot/js/site.js` adds minor UX niceties (profile dropdown click handler, focus/blur input styling, toast-style `showNotification`). It references a `toggleProfileDropdown()` that is actually declared inline in `_Layout.cshtml` — leaving this file partly redundant.

`wwwroot/lib/` has the standard template set: Bootstrap, jQuery, jquery-validation, jquery-validation-unobtrusive.

## 6. Deployment

`Dockerfile` (two-stage, `sdk:8.0` → `aspnet:8.0`):

- `EXPOSE 7131`, `ASPNETCORE_URLS=http://+:7131`
- Entrypoint `dotnet src.dll`

`appsettings.Production.json` separately pins Kestrel to `5017`; the Dockerfile overrides via env. Expect Render to proxy `443` → container port.
