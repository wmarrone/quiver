# Acquisitions-dev — P&L and Valuation Calculator

**Repo path:** `Software/GitHub Code/Acquisitions-dev`
**Stack:** ASP.NET Core 8 Web API + Dapper + Npgsql (PostgreSQL) hosting a Vite + React 19 + TypeScript SPA (MUI v6 + Material React Table + Redux Toolkit + Auth0 React)
**Deployed:** Render Docker (two environments: `acquisitions-dev` on `dev-release` / `aq.hearnumberpro.net`, `acquisitions-prod` on `main` / `aq.hearnumberpro.com`)

---

## 1. Intent

A **standalone financial modeling tool** for hearing-care practice acquisitions. It lets an analyst:

1. Load a set of **parameters** (category → sub-category → head) for a practice.
2. Override any parameter's **value** (as `Percentage` or `Amount`) and choose a **location size** (`small` / `large` / `multi`).
3. View a derived **P&L** decomposed into Revenue, COGS, Payroll, Marketing, Rent, Other, EBITDA, Margin (the **P&L Detail / Parameters** page and the **P&L Summary** page).
4. View an **Acquisition Summary**: pre-acquisition vs COGS savings vs revenue marketing enhancement vs pro forma, plus a **valuation table** (purchase price at configurable EBITDA multiples and implied revenue multiples).

The backend only supplies the **parameter catalog**. All calculation happens client-side. Parameter overrides and P&L improvements persist only in the browser's `localStorage`.

## 2. Solution layout

`Acquisitions.sln`:

| Project                          | Role                                                                                                                                              |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Acquisitions.Webapi` (`net8.0`) | Host: API + static file serving + SPA fallback. Depends on `Acquisitions.Services` + `.Models`. Packages: `JwtBearer`, `SpaProxy`, `Swashbuckle`. |
| `Acquisitions.Services`          | `ParameterService` — pure pass-through to the repository                                                                                          |
| `Acquisitions.DataRepository`    | `ParameterRepository` using Dapper + Npgsql. Also references EF Core and `Microsoft.Extensions.Configuration` (EF Core unused).                   |
| `Acquisitions.Models`            | DTOs: `ParameterModel`, `ParameterSchemaModel`, `ParameterWithSchemaModel`, `ActionContextModel`                                                  |
| `Acquisitions.App` (`.esproj`)   | Vite + React SPA                                                                                                                                  |

SPA proxy: `Acquisitions.Webapi.csproj` sets `SpaProxyLaunchCommand` / `SpaProxyServerUrl = https://localhost:52910`.

## 3. Backend

### Data model

- `ParameterModel`: `ParameterSchemaId`, `sequence`, `value`, `small`, `large` (decimals)
- `ParameterSchemaModel`: `parameter_schema_id`, `sequence`, `category`, `sub_category`, `head`, `type` (`Percentage`|`Amount`)
- `ParameterWithSchemaModel`: flattened join of both (except **`value` is not selected** by the actual query, so it defaults to 0 in the response)
- `ActionContextModel`: same shape as the other services, but **never referenced** elsewhere in this solution (placeholder)

### Repository

`ParameterRepository.GetParametersWithSchema` runs one SQL:

```sql
SELECT parameter_id, category, sub_category, head, type, p.sequence, small, large
FROM parameter p
JOIN parameter_schema ps ON p.sequence = ps.sequence
```

Connection: `ConnectionStrings:DefaultConnection`. Errors are **swallowed and return `new List<>`** — the UI just shows an empty parameter set on DB failure.

### REST

| Verb | Path                                 | Auth          | Behavior                                   |
| ---- | ------------------------------------ | ------------- | ------------------------------------------ |
| GET  | `/Health`                            | none          | `{ Status, Timestamp, Service, Version }`  |
| GET  | `/Health/protected`                  | `[Authorize]` | Same + `Message: "You are authenticated!"` |
| GET  | `/Parameter/GetParametersWithSchema` | **none**      | `List<ParameterWithSchemaModel>`           |

`parameterSlice.ts` dispatches a `PUT /Parameter/SaveCompanyParameter` for saves — **but that controller action does not exist** in this repo.

### Auth

- JWT Bearer (`Auth0:Domain` / `Auth0:Audience`), `NameClaimType = "name"`, `RoleClaimType = "https://schemas.heron.com/roles"`.
- CORS policy `AllowAll` — any origin / method / header / credentials (`AllowedOrigins` in `appsettings.Production.json` is unused).
- Swagger enabled only in Development.

### Static hosting

`UseDefaultFiles` + `UseStaticFiles` + `MapFallbackToFile("/index.html")` — the SPA lives at the root of the API.

## 4. Frontend

### Stack

React 19 + TypeScript + Vite 7 + Redux Toolkit + react-router-dom v6 + MUI v6 + Emotion + Material React Table + `@auth0/auth0-react` + axios + date-fns + Montserrat font. `msw` listed as a dependency but not wired.

### Routes

| Path          | Component                           |
| ------------- | ----------------------------------- |
| `/`           | `AcquisitionSummary`                |
| `/pnlsummary` | `PNLSummary`                        |
| `/parameters` | `Parameters` (from `pnlDetail.tsx`) |

### Pages

#### P&L Detail / Parameters (`pnlDetail.tsx`)

Hierarchical editor grouped by `category → sub_category → head`:

- Shows monthly / annual computed columns + benchmark `small` / `large` / `multi` columns.
- Injects synthetic subtotal rows: provider/tech/office totals, marketing/rent/payroll/other totals, revenue total, COGS total, gross profit, operating-expenses total, EBITDA, margin.
- Percentage heads are edited in the "Current Value" column; amount heads (except salaries 51, 53, 55) edit the monthly column; salaries edit the annual column (monthly = annual / 12 in the hook).
- Parameter ids **49** and **50** are excluded from initialization (used as default improvement-% drivers on the P&L Summary).
- Overrides persist to `localStorage` key `parameter_${locationSize}`.

#### P&L Summary (`pnlSummary.tsx`)

Line-by-line **pre-acquisition → improvement → pro forma** for the full P&L plus percent-of-revenue rows. Editable cells:

- Improvement column, rows 1, 4, 5, 6, 7 — absolute dollar deltas.
- Pro forma column, rows 2, 10, 12 — percentages / derived values that back-propagate into other rows.

State saved to `localStorage` key `pnlsummary_${locationSize}`.

#### Acquisition Summary (`acquisitionSummary.tsx`)

Top-level view:

- **Summary table** — Revenue / EBITDA / Margin across Pre-Acquisition / COGS Savings / Revenue Marketing Enhancement / Pro Forma columns.
- **Valuation table** — purchase price at user-editable EBITDA multiples (default `[5,6,7,8,9,10]`), with implied revenue multiples for pre-acquisition (`RPA`) and pro-forma (`RPF`).
- Polls `localStorage` every 500 ms to sync with P&L Summary changes.

### State and hooks

- `parameterSlice` stores the raw parameter list. `saveCompanyParameter` thunk PUTs to a non-existent endpoint.
- `useParameterCalculation(parameters, locationSize, locationCount, parameterValues?)` — the crown-jewel of this app. See `83-cross-cutting-algorithms.md` for the full formulas. Exposes:
  - `getValue(parameterId, isPercent?)` — resolves override vs default, handles `multi` scaling with exceptions (param ids 42, 43, 48 never multiplied by `locationCount`; user-edited values not multiplied).
  - `getMonthlyValue(param)` — for `Amount` types, uses override + multi scaling; for `Percentage`, delegates to `calculateMonthlyValue(parameter_id)`.
  - `calculateMonthlyValue` — per-id switch that maps specific `parameter_id` values to P&L components (HASales, service cost, shipping, commissions, margin, etc.).
  - Aggregates: `getTotalRevenue`, `getTotalCogs`, `getTotalPayroll`, `getTotalMarketing`, `getTotalRent`, `getOtherExpenses`, plus salary helpers.

### Auth

`auth0-config.ts` reads `VITE_AUTH0_*` with fallbacks to the HeronEQ tenant. `ProtectedRoute` wraps the app. `apiClient.ts` sets only `Content-Type` — **no bearer interceptor** — so API calls are unauthenticated.

### Config resolution

`api-config.ts` base URL:

1. `VITE_API_BASE_URL` if set.
2. Else in prod: `window.location.origin`.
3. Else dev default: `https://localhost:7154` (but `launchSettings.json` uses `https://localhost:7129` — inconsistent).

`vite.config.ts` (dev) uses `dotnet dev-certs` exported PEM and port `DEV_SERVER_PORT` / 52910. Proxy is stale (`/weatherforecast` only).

## 5. Deployment

`Dockerfile` (three-stage):

1. `node:20` — `npm install --legacy-peer-deps`, `npx vite build --config vite.config.production.ts`.
2. `dotnet/sdk:8.0` — restore / publish `Acquisitions.Webapi`; copies SPA `dist` → `wwwroot`.
3. `aspnet:8.0` — non-root `appuser`, `ASPNETCORE_URLS=http://+:8080`, `EXPOSE 8080`, healthcheck `curl /health`.

`render.yaml`:

- Two Docker web services: `acquisitions-dev` (`dev-release` branch, `aq.hearnumberpro.net`) and `acquisitions-prod` (`main`, `aq.hearnumberpro.com`).
- `healthCheckPath: /health` (lowercase) but the controller route is `/Health` — case-sensitive on Linux hosts. Potential deployment bug.
- Env vars: `ASPNETCORE_ENVIRONMENT`, `ASPNETCORE_URLS`, `Auth0__Domain`, `Auth0__Audience`, plus `VITE_*` for build. `VITE_AUTH0_CLIENT_ID` marked `sync: false`.

## 6. Known issues

- `appsettings.json` embeds a live-style Postgres URL with credentials. Secret leak.
- `PUT /Parameter/SaveCompanyParameter` called from the SPA is unimplemented.
- `GET /Parameter/GetParametersWithSchema` is unauthenticated; axios has no bearer.
- SQL omits `value` from the select but `ParameterWithSchemaModel` has it — default 0 in response.
- Health path case sensitivity `/health` vs `/Health`.
- Vite proxy still references the stale `/weatherforecast` template path.
- Dev port mismatch between `launchSettings` (7129) and `api-config` (7154).
- `ActionContextModel` unused.
- EF Core package referenced but no `DbContext`.
- CORS `AllowedOrigins` key present but not wired (always `AllowAll`).
- `msw` listed but not set up.
- Duplicate Redux `parameter.types.ts` stale next to `parameterSlice.ts`.
- Typos: `HARevnue`, `Commision`.
- `parameterValues` keyed inconsistently (numeric vs string).
