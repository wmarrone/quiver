# EQApp-dev — Flagship SPA

**Repo path:** `Software/GitHub Code/EQApp-dev`
**Stack:** React 18 + Vite + TypeScript, Redux Toolkit, axios, `@auth0/auth0-react`, `@microsoft/signalr`, MUI v6 + Emotion, Material React Table, Plotly / `react-plotly.js`, jsPDF + html2canvas, PapaParse, lodash, date-fns, Leaflet + `react-leaflet` (competitors map)
**Deployed:** static hosting (Render). Backend at `VITE_API_BASE_URL` (prod: `https://eqservice.onrender.com`); AppCenter at `VITE_APP_CENTER_URL` (prod: `https://appcenter-843i.onrender.com`).

---

## 1. Intent

The flagship product. Six top-level surfaces (sidebar):

| Route          | Feature         | Status                                                                       |
| -------------- | --------------- | ---------------------------------------------------------------------------- |
| `/`            | Dashboard       | Mostly done, four charts driven by live daily data                           |
| `/scheduler`   | Smart Scheduler | Placeholder — empty events array                                             |
| `/hearnumber`  | Hear Number     | Heavy WIP — client-side PTA calc, Bullseye, Care Report, PDF                 |
| `/equilibrium` | Equilibrium     | Parameter editor + 12-period simulation (server-driven) + multi-chart layout |
| `/clinics`     | Clinics         | Four-tab workspace: Clinics, Equilibrium Data, Staff, Competitors            |
| `/admin`       | Admin           | Four-tab admin: Company, Users, Roles, Daily Data                            |

A global **clinic multi-select** lives in the `TopBar` and is only visible on `/` and `/equilibrium`.

## 2. Provider stack and entry

`src/main.tsx` mounts a provider tree (roughly):

```
BrowserRouter
 └ Auth0Provider
    └ Redux Provider
       └ NotificationProvider
          └ SessionContextProvider
             └ UserProvider
                └ ThemeProvider (MUI)
                   └ SignalRProvider
                      └ <App />
```

`src/app.tsx` declares routes under a `MainLayout` (Sidebar + TopBar + `<Outlet />`) inside a `<ProtectedRoute>`. The Auth0 redirect callback lands on the same app, the user-profile hook parses the custom `userRoles` claim, and the sidebar / pages render.

There is a **duplicate `ThemeProvider`** in `main.tsx` and `app.tsx`, and the `TokenDebugger` utility is not actually rendered anywhere in the reviewed tree.

## 3. State layer

All slices live in `src/store/slices/`.

| Slice              | Shape / role                                                                                                                                                                                       |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apiSlice`         | **Not RTK Query.** A thin axios wrapper in a Redux slice — base URL from `appConfig.apiBaseUrl`, `Authorization` + `connectionId` + `userId` injected, per-call loading flags. Name is misleading. |
| `masterDataSlice`  | EQ parameters, roles, staff, staff-clinic, user-clinics, companies (via `GET /masterData/getCompanies`) — populated from `GET /MasterData/GetMasterData`                                           |
| `patientsSlice`    | Patients + grouped appointments from `GET /patients/GetPatients`                                                                                                                                   |
| `clinicsSlice`     | Clinics, staff, staff-clinic from `GET /clinics/getclinics` + `GET /masterData/getUsers`                                                                                                           |
| `staffSlice`       | Staff CRUD                                                                                                                                                                                         |
| `dailyDataSlice`   | `GET /ClinicData/GetDailyData` and `/DailyData/...` endpoints; used by dashboard charts                                                                                                            |
| `eqDataSlice`      | `/EqData/...` for `EqData2`, eq params, clinic-wise                                                                                                                                                |
| `equilibriumSlice` | `POST /Equilibrium/GetSimulatedData`, `GetSimulatedData2`, `GetChartData`, `GetHearScore`, `GetAudiogram`; also `saveCompanyEquilibriumData`                                                       |
| `adminSlice`       | Admin workspace state                                                                                                                                                                              |
| `sidebarSlice`     | Collapsed/expanded, selected company                                                                                                                                                               |

The **globally selected clinics** live on the sidebar state and are merged with the user's accessible clinics via `useFilteredClinicIds`.

## 4. Auth

- `src/auth/auth0-config.ts` reads `VITE_AUTH0_DOMAIN`, `VITE_AUTH0_CLIENT_ID`, `VITE_AUTH0_AUDIENCE` with fallbacks to `heroneq.us.auth0.com` / a committed client id / `https://heroneq.us.auth0.com/api/v2/`. **`cacheLocation: 'localstorage'`**, `useRefreshTokens: true`.
- `useAuth0Token` / `useAuthToken` (duplicated) wrap `getAccessTokenSilently`. `useUserProfile` parses the custom `userRoles` claim (JSON string in Auth0 `app_metadata`), extracts `userId` from entries like `userid:42`, and returns a `UserProfile`.
- `ui/components/auth/protectedRoute.tsx` redirects unauthenticated users to `loginWithRedirect`.
- `sessionContext.tsx` tracks idle + notifies the server (`POST /api/ConnectionLog/timeout`), shows a warning dialog, and forces logout on expiry.
- `logoutService.ts` coordinates SignalR `NotifyLogout` + Auth0 logout.

## 5. Contexts

| Context                    | File                                               | Purpose                                                                                                                                                              |
| -------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UserProvider`             | `context/userContext.tsx`                          | Exposes `hasRole`, `hasAnyRole`, `hasAllRoles` against Auth0-derived `userRoles`                                                                                     |
| `NotificationProvider`     | `context/notificationContext.tsx`                  | MUI `Snackbar` + `Alert`; subscribes to SignalR connect/disconnect/message events for toasts                                                                         |
| `SessionContextProvider`   | `context/sessionContext.tsx`                       | Idle timeout + warning + expiry + server sync                                                                                                                        |
| `SignalRProvider`          | `context/sgnalRContext.tsx` (**typo in filename**) | Thin wrapper around `useSignalR`; exposes `setGlobalLoggingOut`                                                                                                      |
| `equilibrium.js` + `.d.ts` | `context/equilibrium.*`                            | **Not a React Context** — a pure TS/JS client-side simulator with `simulateEquilibrium` + `EQ_WEIGHTS`. Currently bypassed; the `/equilibrium` page uses the backend |

## 6. SignalR client

`src/services/signalRService.ts` connects to `${apiBaseUrl}/connectionHub` using `HttpTransportType.LongPolling`, passing `userId` and `Authorization` headers on negotiate. Stores the resulting `connectionId` in `localStorage` (then echoed back on every REST call as a `connectionId` header).

- Server events subscribed: `UserConnected`, `UserDisconnected`, `ReceiveMessage`, `UserJoinedGroup`, `UserLeftGroup`.
- Client invocations on send: `SendMessage`, `JoinGroup`, `LeaveGroup`, on logout `NotifyLogout`.
- Explicit comment: **no auto-reconnect**; closing the socket is intentional on error.

Primary use case is **presence / session awareness**, not data push. The only feature that really needs it is the server-coordinated logout + session expiry.

## 7. Pages and feature components

### `/dashboard` — Dashboard

Assembled in `ui/components/dashboard/index.tsx`:

- **`matrixDotPlot`** — monthly metric dots per clinic vs current month. Data: `useDailyDataMetricsDotplotData` on top of `dailyDataSlice`.
- **`trajectoryPlot`** — daily + monthly revenue trajectories. Data: `useDailyDataTrajectoriesData`.
- **`priceHistogram`** — monthly ASP vs target ASP bars. Data: `useDailyDataMetricsDotplotData`.
- **`targetSizeScatterplot`** — static CSV (`/TargetandSizeScatterplotData.csv`) via PapaParse — not live data. Data: `useTargetSizeScatterplotData`.

Legacy hooks that still exist but are unused by the current dashboard: `useMetricsDotplotData` (reads `/MetricsDotplotData.csv`), `useMTDTrajectoriesData` (reads `/MTDTrajectoriesPlotData.csv`). Both live under `public/` as orphaned CSVs.

### `/scheduler` — Smart Scheduler

Currently `<Scheduler events={[]} />` — no Redux wiring, no API call. A future build should pull from `GET /patients/GetPatients` (appointments are grouped there) or a dedicated `/Appointments/...` surface.

### `/hearnumber` — Hear Number

Rich cluster under `ui/components/hearNumber/`:

- `AddEditPatient`, `patientDetails`, `audiogramDate` — patient CRUD.
- `hearNumberChart` — time-series hear number with target overlay (partially commented out).
- `hearingScore`, `hearScoreTable`, `hearingScoreUtils` — **client-side hearing score**. The core formula is:
  - PTA4 at **500, 1000, 2000, 4000 Hz** per ear → `100 - (avgPTA / 120) * 100`, clamped 0–100.
  - Overall = `(better * 5 + worse * 1) / 6`, rounded.
  - **Mismatch:** the table UI lets users edit thresholds at 250, 750, 1500, 3000 Hz too, which `calculateHearingIndex` ignores.
- `bullseye` — per-patient target overlay (Bullseye visualization).
- `healthCareReport` — composed view for export.
- `pdfPreview` / `pdfPreview2` — jsPDF + html2canvas export.

The server-side `POST /Equilibrium/GetHearScore` is defined in `equilibriumSlice` but the dispatch in `hearScoreTable` is **commented out** — the server version is unfinished.

Static data: `public/hear_number.json` (and duplicate root copy) is a large fixture of audiogram points per patient / appointment.

### `/equilibrium` — Equilibrium

Under `ui/components/equilibrium/`:

1. User selects **payment type** (`TPA`, `PP`, or `Both`).
2. `dispatch(fetchEqParameters(paymentType))` and `fetchEquilibriumDataClinicWise(paymentType)`.
3. Three inputs are built with lodash aggregation: **current** / **future** / **potential** (`potential` uses `getPotentialValue` with **random multipliers** — explicitly not reproducible).
4. Three `dispatch(getSimulatedData(...))` calls, one per scenario.
5. Results are transformed per period into `EquilibriumSeries` (`newRevenue`, `existingRevenue`, `totalRevenue`).
6. `charts.tsx` lays out `stackChart` (three scenarios) + `differenceChart` (future − current) + scatter + tables.
7. `parametersTable` / `ParametersForm` show the editable parameter set.
8. `pdfPreview` exports a PDF.

Supporting components: `eqScatterPlot`, `scatterPlot`, `scatterPlotContainer`, `scatterChart`, `targetVsRevChart` (scatter with symmetric padding + arrow annotation).

The commented-out client-side `simulateEquilibrium` in `context/equilibrium.js` is an **alternative / reference implementation** — useful to document the expected math independently of the `EQEngine.Lib` binary.

### `/clinics` — Clinics workspace

MUI `Tabs`: Clinics, Equilibrium Data, Staff, Competitors.

- Clinics tab — `ClinicManagement`: Material React Table of clinics; `AddEditClinic`, `AddStaffToClinic`, `EditStaffAssignments`, `EditIndividualStaffClinic`, `EditStaffClinic` modals; `EqDataSidePanel` (the `eqData2` flavor) for side-panel editing.
- Equilibrium Data tab — `eqData2/index.tsx` drives a side-panel-style editor for `eq_data_2` rows.
- Staff tab — `staffTable` + `addEditStaff` modal.
- Competitors tab — `CompetitorsMap` using `react-leaflet` + OpenStreetMap tiles + `public/competitors.json` (Google Places–shaped JSON).

### `/admin` — Admin workspace

MUI `Tabs`: Company, Users, Roles, Daily Data.

- Company — `updateCompany` on the active company.
- Users — `getUsers`, `AddUserDialog` (calls AppCenter `POST /User/CheckExistingUser` + `POST /User/CreateUser`), `UserRolesSidePanel` (calls `POST /RolePermission/UpdateUserRole/:user_id`), `updateUserClinicAssociations`.
- Roles — `fetchUISectionData` (`GET /RolePermission/GetUISectionData`) powers a role × ui-section matrix.
- Daily Data — bulk upload + `generateClinicData` dialog (calls `POST /ClinicData/GenerateClinicData`).

### Sidebar / layout

Sidebar nav items (name → path):

| Label           | Path           |
| --------------- | -------------- |
| Dashboard       | `/`            |
| Smart Scheduler | `/scheduler`   |
| Hear Number     | `/hearnumber`  |
| Equilibrium     | `/equilibrium` |
| Clinics         | `/clinics`     |
| Admin           | `/admin`       |

`mainLayout.tsx` conditionally renders the global `ClinicDropdown` only on `/` and `/equilibrium` (`showClinicDropdown`). `TopBar` uses `usePageTitle` (hash → title) for the header.

## 8. Hooks

| Hook                                              | Purpose                                                                          |
| ------------------------------------------------- | -------------------------------------------------------------------------------- |
| `redux`                                           | Typed `useAppDispatch`, `useAppSelector`                                         |
| `useAuth0Token`, `useAuthToken`                   | Auth0 access token (duplicate files)                                             |
| `useUserProfile`                                  | Parse Auth0 profile + `userRoles` claim + `userid:N`                             |
| `usePageTitle`                                    | Path → display title                                                             |
| `useFilteredClinics` / `useFilteredClinicIds`     | Filter company clinics by `userClinics` and merge with globally selected clinics |
| `useSignalR`                                      | SignalR connection lifecycle                                                     |
| `useDailyDataMetricsDotplotData`                  | Monthly metric rows from daily data                                              |
| `useDailyDataTrajectoriesData`                    | Daily / monthly trajectory rows                                                  |
| `useTargetSizeScatterplotData`                    | Static CSV scatter input                                                         |
| `useMetricsDotplotData`, `useMTDTrajectoriesData` | Orphaned CSV readers                                                             |

## 9. Theming

Pure **MUI** (no Chakra, no shadcn). `src/theme/index.ts` + `palette.ts` define an extended palette (brand steps, full error/success/warning/info scales) and overrides for buttons, text fields, outlined input, paper. Some components reference CSS variables like `var(--brand-500)` implying an `index.css` bridge that was not fully cataloged.

## 10. API endpoints consumed

The SPA calls two backends. Full list in `82-cross-cutting-api-surface.md`. Short form:

**Primary (`VITE_API_BASE_URL`):**

- `/masterData/getUsers`, `/masterData/getCompanies`, `/MasterData/GetMasterData`, `/MasterData/UpdateCompany/:id`
- `/Users/UpdateUserClinicAssociations/:userId`
- `/clinics/getclinics`, `/clinics/CreateClinic`, `/clinics/UpdateClinic/:id`, `/clinics/DeleteClinic/:id`
- `/Clinics/CreateStaff`, `/Clinics/UpdateStaff/:id`, `/Clinics/DeleteStaff/:id`, `/Clinics/AddStaffClinic`, `/Clinics/UpdateStaffClinic/:id`
- `/patients/GetPatients`, `/patients/CreatePatient`, `/patients/UpdatePatient/:id`, `/patients/DeletePatient/:id`
- `/ClinicData/GetDailyData`, `/ClinicData/CreateDailyData`, `/ClinicData/BulkUploadDailyData`, `/ClinicData/GenerateClinicData`
- `/DailyData/GetDailyDataByCompany/:companyId`, `.../ByClinic/:clinicId`, `.../ByDateRange?...`, `UpdateDailyData/:id`, `DeleteDailyData/:id`
- `/Equilibrium/GetSimulatedData`, `GetSimulatedData2`, `GetChartData`, `GetHearScore`, `GetAudiogram/:age`
- `/EqData/EquilibriumDataClinicWise?type=`, `GetEqData`, `GetEqData2`, `GetEqParameters?type=`, CRUD for both shapes
- `/api/ConnectionLog/timeout`, `/api/ConnectionLog/browser-close` (raw `fetch` to these, not axios)
- SignalR `${apiBaseUrl}/connectionHub`

**AppCenter (`VITE_APP_CENTER_URL`):**

- `/User/CheckExistingUser?email=`
- `/User/CreateUser`
- `/RolePermission/UpdateUserRole/:user_id`
- `/RolePermission/GetUISectionData`

## 11. Known WIP / inconsistencies

- `apiSlice` is named like RTK Query but is not.
- `sgnalRContext.tsx` typo.
- `useAuth0Token` and `useAuthToken` duplicate each other.
- `hearNumber.tsx` page still exports a component named `Dashboard`.
- Equilibrium `potential` scenario uses random perturbation — demo-grade, not science.
- `createEquilibriumResultFromSeries` synthesizes placeholder EQ KPIs (score from `last totalRevenue * 12 / 10000`, fixed 0.5/0.5 split).
- Hear Score PTA4 mismatch vs table editing frequencies.
- Server-side hear score path is wired but commented.
- Scheduler has no events source.
- Competitors is not a top-level sidebar item; lives under Clinics.
- CSV-based dashboard hooks are orphaned.
- `.env*` not in repo; env.config.js and auth0-config.ts embed template URLs and a client id (treat as secret).
- `TokenDebugger` is not rendered.
