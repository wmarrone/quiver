# Prototype findings and open questions

This document is a **consolidated findings summary** from the deep inspection of the prototype. It deliberately does **not** prescribe what the future system should keep, rework, or drop. Every design concept, schema, algorithm, and endpoint in the prototype is a candidate for reconsideration.

Detailed descriptions live in the other documents in this folder:

- `00-overview.md` — ecosystem map + document index
- `10-home-portal.md` … `60-acquisitions.md` — per-project deep dives
- `70-specs-summary.md` — product feature specs
- `80-cross-cutting-auth.md` — identity/tenancy as implemented
- `81-cross-cutting-data-model.md` — schemas as implemented
- `82-cross-cutting-api-surface.md` — endpoints and SignalR methods as implemented
- `83-cross-cutting-algorithms.md` — formulas as implemented

This document only collects findings across those.

---

## 1. Security issues observed in the prototype

All of these are present in the committed code at the time of inspection. Each is a finding about the prototype, not a requirement on any replacement.

- **Committed secrets.** `appsettings.json` files in `Acquisitions-dev`, `AppCenter-dev`, `EQService-dev`, and `Home-dev` contain live-looking Postgres connection strings and Auth0 client secrets. `EQAlpine-dev/src/main.js` contains an Auth0 SPA client id. Anyone with the repo has these.
- **Disabled JWT validation.** `AppCenter-dev` and `EQService-dev` configure JwtBearer with `ValidateIssuer = false` and `ValidateAudience = false`. Token signature still verifies but any Auth0 tenant's token is accepted, and any `aud` claim is accepted.
- **Header-driven tenancy.** `ActionContextModel` is populated from request headers (`UserId`, `CompanyId`) in `AppCenter-dev` and `EQService-dev`. A client can set arbitrary values and thereby read or write against a tenant they do not belong to.
- **Header-driven user identity.** The same model populates `UserId` from a header in those services; no code cross-checks the header against the token subject.
- **Shared-secret bypass header.** A `MasterConnectionId` header, compared to a value from configuration, skips authentication checks in non-development environments.
- **Redirects on API authentication failure.** JwtBearer in `AppCenter-dev` and `EQService-dev` is wired to redirect to an Auth0 logout URL on `OnChallenge`/`OnAuthenticationFailed`, which is inappropriate for a JSON API and can mask failures to clients.
- **Unauthenticated data endpoint.** `Acquisitions-dev` exposes `GET /Parameter/GetParametersWithSchema` without `[Authorize]`; the API is otherwise behind Auth0.
- **Client-side domain allowlist as access control.** `Home-dev` gates tiles in `Views/Home/Index.cshtml` by inspecting the user's email domain in client-side JavaScript. Any authenticated user can view the hidden tiles by editing the page.
- **Inconsistent CORS.** Services have permissive or divergent CORS origins configured.

---

## 2. Bugs observed in the prototype

Functional defects found during inspection. File references point to where they live.

### Backend

- **`EqAnalysis.GetSimulatedData2`** (`EQService-dev`): when `type == "Both"`, sequential `if` blocks without `else` cause the TPA-averaged inputs to **overwrite** the PP-averaged inputs before the model runs, so "Both" effectively runs against TPA-only data.
- **`EquilibriumController.GetSimulatedData`**: always returns `Ok(result)` even when `result` carries an internal error state; callers cannot tell success from failure from the HTTP status.
- **`ClinicDailyDataRepository.GetClinicDailyDataByDateRange`**: the `WHERE` clause is malformed, so the returned set does not reflect the requested date range.
- **`ClinicRepository.InsertClinicWithAddress`**: the address insert is executed twice inside the same operation, producing a duplicate `address` row per new clinic.
- **`Auth0.UpdateAuth0User`** (`AppCenter-dev`): the PATCH URL is built with `UserRoles` (a `string[]`) in the slot that should hold `auth0_user_id`, and `RestClientCall` ignores its `methodType` argument. Auth0 metadata sync is effectively broken.
- **`Hearscore` service is never exposed via HTTP** in `EQService-dev`. The dispatch in `EQApp-dev` that would call it is commented out, so no client can currently trigger the server-side Hear Score algorithm.
- **Missing `DailyDataController`** in `EQService-dev`. `EQApp-dev` calls `GET /DailyData/...` routes that do not exist.
- **`PUT /Parameter/SaveCompanyParameter`** (`Acquisitions-dev`): the SPA calls this endpoint, but it is not implemented on the backend.

### Frontend

- **Typos and identifier drift** in `Acquisitions-dev`: `HARevnue` (should be `HARevenue`), `providerCommision` / `techCommision` / `officeCommision` (should be `Commission`).
- **Mixed key types** for `parameterValues`: the Amount branch uses a numeric key, the Percentage branch uses a string key, for the same underlying parameter id.
- **Renamed component export:** `hearNumber.tsx` exports a `Dashboard` default, not a `HearNumber`.
- **File typo:** `sgnalRContext.tsx` (missing `i`).
- **`createAuth0()` called synchronously** in `EQAlpine-dev/src/main.js`. In Auth0 SPA JS v2 the factory returns a Promise; the prototype uses the returned object immediately.
- **Hear Score: two algorithms disagree.** Server-side `Hearscore.cs` computes a weighted-PTA 1–10 score over 6 frequencies; `EQApp-dev/ui/components/hearNumber/hearingScoreUtils.ts` computes a PTA4-based 0–100 score. Same feature name, different math.
- **Smart Scheduler is a placeholder** in `EQApp-dev`. No event source drives it.

### Deployment / configuration

- **EQAlpine render type mismatch:** `.render.yaml` declares a `static` site, but `package.json`'s `start` script runs a Node server. One of the two is wrong.
- **Acquisitions healthcheck case:** Dockerfile healthcheck hits `/health`, but the controller is `/Health`. On case-sensitive Linux hosts this fails.
- **Acquisitions dev-port mismatch:** `launchSettings.json` uses port 7129, `api-config.ts` uses 7154.

---

## 3. Cross-project inconsistencies

Cases where multiple parts of the prototype disagree about the same concept.

- **Two databases.** `AppCenter-dev` and `EQService-dev` each define a `DefaultConnection` pointing at **different** Postgres databases (`AppCenter`, `Equilibrium`). A schema named `DefaultConnection` in one app does not match `DefaultConnection` in the other.
- **Role model.** `role` + `role_permission` + `ui_section` live in the AppCenter DB; `company_user_role` lives in the Equilibrium DB. There are two parallel role assignment stores; no code keeps them in sync.
- **Clinic API path divergence.** `EQApp-dev` calls `EQService-dev` via `/clinics/*`. `EQAlpine-dev` calls what looks like the same backend via `/locations/*`. The Equilibrium service exposes `/clinics/*`, so EQAlpine's API calls do not match the server it points at (`eqservice.onrender.com`).
- **`eq_data` vs `eq_data_2`.** Both exist in the schema; `eq_data` is legacy and partially referenced, `eq_data_2` is the source of truth for the newer flows. Which is authoritative depends on the code path.
- **Tenancy source.** Some endpoints read `CompanyId` from the header-populated `ActionContextModel`. Others hard-code it or omit it entirely. There is no single place that defines how tenancy is resolved.
- **SignalR session lifecycle.** The `connection` table is used both as real-time presence state and as a long-lived audit log; rows are rarely cleaned up.
- **Route casing.** `EQService-dev` and `AppCenter-dev` use PascalCase ASP.NET routes; `Acquisitions-dev` mixes PascalCase routes with a lowercase `/health` healthcheck; `EQAlpine-dev`'s intended backend paths are lowercase.
- **Auth integration patterns differ per app.** `Home-dev` uses Auth0 OIDC with cookie auth; `AppCenter-dev` and `EQService-dev` use JwtBearer (weakened); `Acquisitions-dev` uses JwtBearer with partial validation; `EQAlpine-dev` has Auth0 SDK code but login is disabled and a mock user is injected.
- **Company vs clinic vs location.** The domain uses three words for roughly two concepts. `company` is a tenant in the Equilibrium DB; `clinic` is a location inside a tenant; `location` appears in EQAlpine URLs and some docs. The Specs folder uses yet different terminology in places.

---

## 4. Incomplete or stubbed functionality

Features that are present by name but do not fully work end-to-end.

- **Smart Scheduler** (EQApp): placeholder page, no backend.
- **Dashboard components**: some charts render against data the backend does not produce (e.g. the `/DailyData/...` routes that don't exist).
- **Mapping / census** (from specs): no prototype implementation.
- **Managerial dashboard** (from specs): partially stubbed in EQApp.
- **Hear Score server integration** (EQApp): dispatch commented out.
- **Acquisitions "Save"**: the UI implies server persistence, but the endpoint is not implemented; overrides only persist to `localStorage`.
- **EQAlpine Dashboard / Equilibrium pages**: placeholders only; only `Locations` is functional.
- **Audiogram simulator**: a demo-only randomized generator; no clinical data source behind it.

---

## 5. Things the prototype tells us clearly

Independent of implementation quality, the inspection surfaced domain information worth knowing.

- **Six product surfaces.** The flagship SPA (`EQApp-dev`) organizes the product into Dashboard, Scheduler, Hear Number, Equilibrium, Clinics, and Admin. Not all are fleshed out, but this is the mental model the prototype expresses.
- **Two distinct user taxonomies.**
  - The Specs folder describes six user archetypes (see `70-specs-summary.md`).
  - The code implements a six-row `role` table with `role_permission` + `ui_section` gating plus an orthogonal `company_user_role`.
  - These do not cleanly correspond to each other.
- **Tenancy unit is "company".** In the code, a tenant is a `company` row with `company_user` and `company_user_role` edges. A tenant has many `clinic` rows (locations).
- **Equilibrium analysis inputs are derived from `eq_data_2`.** The aggregation formulas in `EqData.GetEqParameters` and `AverageEqParams` define the mapping from per-clinic raw metrics to model inputs (documented in `83-cross-cutting-algorithms.md`).
- **The Equilibrium simulation core is a closed NuGet package.** `EQEngine.Lib` 0.0.5. No source is in this repo. There is a client-side reference implementation in `EQApp-dev/context/equilibrium.js` that approximates the same shape.
- **The Acquisitions P&L model is fully in one hook.** `useParameterCalculation.ts`. All formulas — revenue, COGS, payroll, marketing, rent, other, multiples — can be read in one place.
- **The Hear Score algorithm has a precise spec on the server.** `Hearscore.cs` defines the weighted-PTA 6-frequency algorithm (full weights and thresholds in `83-cross-cutting-algorithms.md`).

---

## 6. Open questions surfaced by the prototype

Decisions the prototype does not answer, collected from the inspection. Framed as questions, not recommendations.

1. **Which Hear Score algorithm is canonical?** Server (weighted PTA, 6 frequencies, 1–10) or SPA (PTA4, 0–100)?
2. **What is the authoritative role model?** The AppCenter `role` / `role_permission` / `ui_section` trio, or the Equilibrium `company_user_role` assignment, or neither?
3. **What is the relationship between `company` (tenant), `clinic` (location), and `location` (EQAlpine)?** Are these three names for two concepts, or three concepts?
4. **What is the scope of `eq_data` vs `eq_data_2`?** Is `eq_data` legacy data to be discarded, or is it still authoritative for some flows?
5. **What is the status of the `EQEngine.Lib` binary?** Do we have source rights, is the math re-derivable from `equilibrium.js`, or is a third option required?
6. **What is the status of the Smart Scheduler spec?** The Specs folder describes it in detail; the code does not implement it. Is the spec current?
7. **What user taxonomy is canonical — the Specs six archetypes, or the code's six roles?** They overlap but are not the same.
8. **Are the committed secrets in `appsettings.json` and `main.js` production credentials or demo credentials?** Either way they need to be rotated if reachable from the internet; the answer determines urgency.
9. **What is the intended source of the data that drives the dashboards?** The prototype generates demo data via `ClinicDataGenerator`; the Specs imply integration with real clinical and business systems.
10. **Which parts of the prototype, if any, are expected to be executed or demoed in their current form?** That changes how much of the security/deployment list above needs immediate remediation vs. is archived with the code.

---

## 7. How to use these documents

- Treat the per-project and cross-cutting documents as **descriptive references** for what the prototype contains.
- Treat this document as a **list of things worth raising** about the prototype, not as a migration plan.
- Design decisions for any replacement live elsewhere (e.g. `planning/context/system-architecture.md`). Whether and how to reuse any prototype concept — data model, algorithm, endpoint, feature — is an independent decision from these findings.
