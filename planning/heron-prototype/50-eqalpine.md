# EQAlpine-dev — Early Alpine.js SPA

**Repo path:** `Software/GitHub Code/EQAlpine-dev`
**Stack:** Plain HTML + Alpine.js 3 (CDN), axios 1.6 (CDN), Auth0 SPA JS 2.1 (CDN — **disabled**), tiny Node `http` static server (`server.js`)
**Deployed:** Render `eqalpine-static-site` as a **static** service (the Node server is dev-only)

---

## 1. Intent

A **lightweight sibling / earlier prototype** of the flagship SPA. It targets the same Equilibrium backend (`eqservice.onrender.com`) and the same product surface (Dashboard, Equilibrium, Locations, Settings), but without any build step: CDN Alpine.js reactivity with `x-html` injection of page fragments from `pages/*.html`.

Purpose in the prototype set:

- Proof-of-concept that a **much lighter client** can talk to the same API.
- Testbed for Auth0 integration (currently disabled → runs as a mock `Demo User`).
- Minimal location-management CRUD.

It is not feature-complete. Several pages are mocked and the production Render config serves it as a static site (which is fine — the Node server is only used locally).

## 2. Structure

```
index.html                 ← shell (sidebar + <main x-html="content">)
server.js                  ← Node http server, port 8000, no env, serves ./ and falls back to index.html
package.json               ← start/dev = node server.js; deps axios, auth0-js (unused)
.render.yaml               ← type: static, publish path /
auth/
  config.js                ← Auth0 config + enabled=false + mockUser
  authService.js           ← Auth0 SPA flow + local mock fallback + localStorage keys
  useAuth0.js              ← Alpine composable; hasRole/hasPermission are stubs
assets/
  app.js                   ← spaApp() Alpine component: state, navigation, locations CRUD, companies
  styles.css               ← layout, cards, modals, tabs
  heroneq.png              ← brand logo
pages/
  dashboard.html           ← empty placeholder cards
  equilibrium.html         ← static form layout (KPI / Database / Capacity inputs, no Calculate handler)
  locations.html           ← grid of location cards + add/edit/delete modals
  settings.html            ← tabs for Profile (bound to user) and System (no handlers)
services/
  axiosActions.js          ← base URL = https://eqservice.onrender.com, 10s timeout, getAxios/postAxios/...
  locations.js             ← getLocations, insertLocation, updateLocation, deleteLocation
  masterData.js            ← getCompanies (with hardcoded fallback on error)
```

## 3. Runtime flow

1. User hits `/` → `index.html` loads.
2. Alpine `x-data="spaApp"` is defined in `assets/app.js`, `x-init="init()"` runs.
3. `init()` reads `localStorage` for stored auth; if present, hydrates `user` and `isAuthenticated`.
4. `goTo('dashboard')` fetches `pages/dashboard.html` via axios and sets `content` into `<main x-html="content">`.
5. Navigation in the sidebar uses `@click.prevent="goTo('...')"`, and `history.pushState` updates the URL to `#dashboard`, `#equilibrium`, etc.
6. For `locations`, `loadLocations()` calls `https://eqservice.onrender.com/locations/getlocations` (optionally with `?company_id={id}`) and renders the grid.

There is no build step, no bundler, no TypeScript. All styling is in `assets/styles.css` and an inline `<style>` in `index.html`.

## 4. API surface it depends on

Base URL hard-coded in `services/axiosActions.js`: `https://eqservice.onrender.com`.

| Verb   | Path                                      | Caller                    |
| ------ | ----------------------------------------- | ------------------------- |
| GET    | `/locations/getlocations`                 | `getLocations()`          |
| GET    | `/locations/getlocations?company_id={id}` | `getLocations(companyId)` |
| POST   | `/locations/CreateLocation`               | `insertLocation(data)`    |
| PUT    | `/locations/UpdateLocation/{locationId}`  | `updateLocation(data)`    |
| DELETE | `/locations/DeleteLocation/{locationId}`  | `deleteLocation(id)`      |
| GET    | `/MasterData/GetCompanies`                | `getCompanies()`          |

Note: **EQService-dev as inspected does not expose `/locations/*`.** The flagship app uses `/clinics/*` instead. Either these `/locations/*` routes existed in an older branch of the service or the EQAlpine code predates the `clinic` rename.

No `Authorization` header is attached — even when Auth0 is enabled, the SPA does not forward a bearer token. The service either is unauthenticated or relies on the `MasterConnectionId` header bypass.

## 5. Auth (disabled)

`auth/config.js`:

- `auth0Config.enabled = false` — the app runs as a mock user (`Demo User <demo@example.com>`).
- When enabled, config targets `heroneq.us.auth0.com`, response type `code`, PKCE, `cacheLocation: localstorage`.

`auth/authService.js`:

- With `enabled=false`: sets `isAuthenticated=true`, `user=mockUser`, stores `auth0_authenticated` + `auth0_user` in localStorage.
- With `enabled=true`: intercepts `?code=` callbacks (`handleRedirectCallback`), then calls `getUser` + `/userinfo` with Bearer; `loginWithRedirect` / `logout`; cleans URL.

`auth/useAuth0.js`:

- Provides `init`, `login`, `logout`, `getAccessToken`, `getUser`, `refreshUser`.
- `hasRole` / `hasPermission` **stubs** that return `isAuthenticated` — no real RBAC.

If Auth0 were re-enabled, `createAuth0()` calls `createAuth0Client` synchronously; SPA-JS v2 returns a Promise, so this is likely a latent bug.

## 6. Pages

| Page               | What it is                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `dashboard.html`   | Two Bootstrap-like cards ("Quick Stats", "Recent Activity") with placeholder copy — no data, no actions                                     |
| `equilibrium.html` | Static form: Core KPI, Database, Capacity sections with numeric inputs; Calculate button has no handler; Summary / Results empty            |
| `locations.html`   | `x-data` grid of `locations`; loading / error / retry states; Add, Edit, Delete flows with modal dialogs; uses `status === 1` = Active      |
| `settings.html`    | Nested `x-data="{ tab: 'profile' }"` tabs: Profile (readonly bindings to `user.*`), System (Theme / Language selects, non-persistent Apply) |

## 7. Deployment

`package.json`:

```
"start": "node server.js",
"dev":   "node server.js"
dependencies: axios, auth0-js
```

No `engines` field. `auth0-js` is listed but unused (SDK loaded from CDN as `auth0-spa-js`).

`.render.yaml`:

```
type: static
env: static
buildCommand: ''
staticPublishPath: /
name: eqalpine-static-site
```

So production on Render serves files directly; the Node server is a local-dev convenience.

## 8. Observations / inconsistencies

- `package.json` keywords include `"spa"` while the name is `alpine-multipage-app`; runtime is hybrid (multi-file fragments, single-shell navigation).
- Render static vs `npm start` Node server mismatch.
- `auth0-js` vs `auth0-spa-js` — one in `package.json`, the other actually used.
- `init()` may call `goTo` twice (once in the auth branch, once unconditionally afterward).
- `selectCompany` references `this.currentPage` but `currentPage` is only defined on a nested `x-data`; company-change reload of locations may not work.
- `masterData.getCompanies` returns three hardcoded fake companies (Acme, TechStart, Global Enterprises) on API error.
- No bearer token on API calls.
- `.gitignore` excludes `/package-lock.json` — unusual for reproducible deploys.
