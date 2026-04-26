# Prototype Ecosystem — Overview

This document set reverse-engineers the code under `Software/GitHub Code/`. It is a **descriptive record of what the prototype contains**, independent of any decisions about what to carry forward.

The prototype is **not** a source of truth for code, architecture, or UX. It **is** a reasonably faithful source of information about:

- Product vocabulary (Equilibrium, Hear Number, Hear Score, EqData, ClinicDailyData, Bullseye, Care Report, Acquisitions P&L, etc.)
- The shape of the main domain entities (clinics, companies, users, patients, appointments, staff, EQ parameters)
- The REST surface the React app consumes
- The clinical / financial algorithms that have already been encoded (Equilibrium simulation via `EQEngine.Lib`, Hear Score weighted audiometry, Acquisitions P&L decomposition, clinic daily-data generator)
- The user-role taxonomy and UI-section gating model as implemented

---

## 1. Product identity

The prototype carries two overlapping product identities:

| Brand / codename                       | Where it appears                                                                  | What it refers to                                                               |
| -------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| **HearNumberPro** / **Heron Equities** | `Home-dev` landing copy, production domains (`*.hearnumberpro.com`)               | Customer-facing marketing + app portal                                          |
| **HeronEQ** / **Equilibrium**          | `EQApp-dev`, `EQAlpine-dev`, `EQService-dev`, Auth0 tenant `heroneq.us.auth0.com` | The product itself — a hearing-care analytics + scheduling + acquisitions suite |

The codename the new architecture document uses is **Quiver**. The branding in the prototype (`HearNumberPro / HeronEQ / Equilibrium`) is recorded here only because it appears throughout the code.

---

## 2. Ecosystem map

Seven distinct code drops; all are prototypes with overlapping scope.

```mermaid
flowchart LR
    User[(Clinic user / Manager)]
    Home[Home-dev<br/>ASP.NET MVC landing + SSO launcher]
    EQApp[EQApp-dev<br/>React + Vite SPA<br/>Flagship app]
    EQAlpine[EQAlpine-dev<br/>Alpine.js static SPA<br/>Early / demo sibling]
    Acq[Acquisitions-dev<br/>Vite SPA + .NET API<br/>P&L + valuation tool]
    AppCenter[AppCenter-dev<br/>.NET API<br/>User & role mgmt + Auth0 bridge]
    EQService[EQService-dev<br/>.NET API + SignalR<br/>Primary Equilibrium backend]
    Specs[Specs-main<br/>Product specs]
    Auth0[(Auth0 tenant<br/>heroneq.us.auth0.com)]
    AppDB[(PostgreSQL<br/>AppCenter DB)]
    EQDB[(PostgreSQL<br/>Equilibrium DB)]
    Retool[(Retool<br/>heroneq.retool.com)]

    User --> Home
    Home -->|deep links| EQApp
    Home -->|deep links| Acq
    Home -->|deep links, gated by @insightresults.com| Retool
    Home -->|deep links, gated by @insightresults.com| EQService
    Home <--> Auth0
    EQApp <--> Auth0
    EQAlpine <--> Auth0
    Acq <--> Auth0
    EQApp -->|REST + SignalR| EQService
    EQApp -->|REST| AppCenter
    EQAlpine -->|REST| EQService
    Acq -->|REST| Acq
    AppCenter <--> Auth0
    AppCenter --> AppDB
    AppCenter --> EQDB
    EQService --> EQDB
    EQService --> AppDB
```

### Per-project purpose at a glance

| Project            | Type                                           | Role                                                                                                                                                                         | Status                                                            |
| ------------------ | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `Home-dev`         | ASP.NET Core 8 MVC + Razor                     | Marketing landing + Auth0 login + **dashboard of deep-links** to other apps, gated by email domain                                                                           | Small and shippable; login redirects work, no data persistence    |
| `AppCenter-dev`    | ASP.NET Core 8 Web API                         | **User / role / UI-section admin** service; bridges to Auth0 **Management API**; writes to two PostgreSQL databases                                                          | Works; security posture weak (see notes)                          |
| `EQService-dev`    | ASP.NET Core 8 Web API + SignalR               | **Primary Equilibrium backend**: clinics, patients, staff, EQ data & parameters, daily data + generator, simulation, audiogram, hear-score, connection audit                 | Most complete backend; several SQL bugs                           |
| `EQApp-dev`        | React 18 + Vite + TypeScript + MUI             | **Flagship SPA**: Dashboard, Smart Scheduler, Hear Number, Equilibrium, Clinics, Admin. Redux Toolkit + axios + SignalR client + Plotly                                      | Largest surface; several WIP areas                                |
| `EQAlpine-dev`     | Alpine.js + CDN libs + tiny Node static server | **Earlier lightweight sibling** of EQApp; Dashboard/Equilibrium/Locations/Settings; Auth0 currently disabled → mock user; talks to the same `eqservice.onrender.com` backend | Demo / prototype; inconsistent render deploy                      |
| `Acquisitions-dev` | React + Vite SPA + ASP.NET Core 8 Web API      | Standalone **acquisitions P&L + valuation calculator**: parameter editor, pre-acq vs pro-forma P&L, EBITDA multiples, purchase price table                                   | Self-contained; mostly client-side calc, read-only parameters API |
| `Specs-main`       | Markdown only                                  | Product feature specs for Clinic Dashboard, Managerial Dashboard, Database (patient book), Mapping, Smart Scheduler, Smart Scheduler Model View, users/roles                 | Sparse but names many of the product surfaces above               |

---

## 3. Shared runtime infrastructure

Every backend service and every SPA assumes:

- **Identity:** single **Auth0** tenant `heroneq.us.auth0.com` (OIDC for web apps, **Management API via M2M client credentials** for AppCenter). Home-dev uses Auth0 OIDC with a cookie session; SPAs use `@auth0/auth0-react`; EQAlpine uses `auth0-spa-js` (currently disabled). See `80-cross-cutting-auth.md`.
- **Persistence:** two **PostgreSQL** databases — `AppCenterConnection` (users / UI sections / previews) and `DefaultConnection` (Equilibrium tenant data). They are **not** logically separated at the domain level; `EQService-dev` reads users from both DBs in one query. See `81-cross-cutting-data-model.md`.
- **Primary API:** `https://eqservice.onrender.com` (EQService-dev, `/clinics`, `/patients`, `/MasterData`, `/EqData`, `/Equilibrium`, `/ClinicData`, `/api/ConnectionLog`, `/connectionHub`).
- **Admin / user API:** `https://appcenter-843i.onrender.com` (AppCenter-dev, `/User`, `/RolePermission`, `/Auth0`).
- **Deployment:** all backends run on **Render.com** as Docker web services. SPAs are served from their API host's `wwwroot/` (Acquisitions) or from static hosting (EQAlpine, EQApp).
- **Shared branding:** Auth0 tenant, `heroneq` Retool workspace, domains `hearnumberpro.com` / `hearnumberpro.net` (prod vs dev).

---

## 4. User / role model

From `Specs-main/users.md` plus the AppCenter / EQService `role`, `role_permission`, `ui_section`, `company_user_role` tables:

| Role (spec)         | Apparent mapping in code                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Admin**           | `company_user_role.role_id` row; distinct `access_level` (1–3)                                                           |
| **Config**          | Ditto                                                                                                                    |
| **Provider**        | Ditto; also represented as a `staff` row of `type=Provider` attached to a `clinic` via `staff_clinic`                    |
| **In Clinic** (PCC) | Ditto; staff of `type=PCC`                                                                                               |
| **Manager**         | Role rows; no hard cap on multi-clinic assignment                                                                        |
| **Power User**      | Used in copy and the **Smart Scheduler Model View** spec; in code, effectively “user with access to beta/admin surfaces” |

The **UI-section gating model** is how the prototype authorizes UI: `ui_section` rows describe nav/UI units (with `path`, `parent_id`, `sequence`, `access_level`); `role_permission` joins `role_id` ↔ `ui_section_id`; SPAs call `GET /RolePermission/GetUISectionData` and gate routes accordingly.

---

## 5. Core product surfaces (across projects)

The flagship `EQApp-dev` sidebar is the canonical list; other surfaces (Acquisitions, AppCenter) are reached outside the SPA:

| Route          | Feature             | Notes                                                                                                                                                                  |
| -------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`            | **Dashboard**       | Clinic-level metrics (dotplot, trajectory, price histogram, target-vs-size scatter). `Specs-main/dashboard-clinic/*` and `dashboard-managerial/*` describe the intent. |
| `/scheduler`   | **Smart Scheduler** | UI exists but is a placeholder; `calendarData.json` is the only data source. Spec intent is **revenue-aware scheduling** protecting new-patient capacity.              |
| `/hearnumber`  | **Hear Number**     | Patient audiogram / score / bullseye / Care Report / PDF preview. Heavy WIP.                                                                                           |
| `/equilibrium` | **Equilibrium**     | Parameter entry + 12-period simulation (via `EQEngine.Lib` on the server) + stacked and difference charts + scatter + PDF preview.                                     |
| `/clinics`     | **Clinics**         | Clinic + address + staff + staff-clinic management (tabbed). Includes the `eqData2` tab and `Competitors` map.                                                         |
| `/admin`       | **Admin**           | Company edit + user list + role assignment + daily-data generator.                                                                                                     |

Additional surfaces outside EQApp:

- **Acquisitions** (standalone SPA): Acquisition Summary, P&L Summary, Parameter Editor.
- **Home / Launcher** (Home-dev): landing, app tiles.
- **Retool “App Center”** (external): referenced from Home-dev for `@insightresults.com` users.

---

## 6. Document map

| File                                                                   | Purpose                                                                                                                   |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [`00-overview.md`](./00-overview.md)                                   | This document — ecosystem map, branding, shared infra                                                                     |
| [`10-home-portal.md`](./10-home-portal.md)                             | Home-dev (landing + launcher)                                                                                             |
| [`20-appcenter.md`](./20-appcenter.md)                                 | AppCenter-dev (users, roles, Auth0 bridge)                                                                                |
| [`30-equilibrium-service.md`](./30-equilibrium-service.md)             | EQService-dev (primary backend)                                                                                           |
| [`40-eqapp.md`](./40-eqapp.md)                                         | EQApp-dev (flagship SPA)                                                                                                  |
| [`50-eqalpine.md`](./50-eqalpine.md)                                   | EQAlpine-dev (earlier Alpine.js SPA)                                                                                      |
| [`60-acquisitions.md`](./60-acquisitions.md)                           | Acquisitions-dev (P&L + valuation tool)                                                                                   |
| [`70-specs-summary.md`](./70-specs-summary.md)                         | Specs-main — feature specs consolidated                                                                                   |
| [`80-cross-cutting-auth.md`](./80-cross-cutting-auth.md)               | Auth flows, Auth0 tenant, claim mapping, UI-section gating                                                                |
| [`81-cross-cutting-data-model.md`](./81-cross-cutting-data-model.md)   | Consolidated schema (AppCenter DB + Equilibrium DB)                                                                       |
| [`82-cross-cutting-api-surface.md`](./82-cross-cutting-api-surface.md) | Every REST endpoint and SignalR method in one place                                                                       |
| [`83-cross-cutting-algorithms.md`](./83-cross-cutting-algorithms.md)   | Equilibrium simulation, Hear Score, Audiogram, Acquisitions P&L, ClinicDataGenerator                                      |
| [`90-migration-notes.md`](./90-migration-notes.md)                     | Consolidated findings: security issues, bugs, cross-project inconsistencies, incomplete functionality, and open questions |
