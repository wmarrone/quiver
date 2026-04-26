# Cross-cutting: Consolidated API Surface

All REST endpoints the prototype exposes, across the three backends. Authentication is Auth0 JWT on every surface, with the caveats in `80-cross-cutting-auth.md`.

Legend:

- `TENANT` = derived from `ActionContext.CompanyId` header (see `80-cross-cutting-auth.md` for how this is populated).
- **(!)** = known defect as observed in the prototype code.

---

## 1. `https://eqservice.onrender.com` — EQService-dev

Base path: no prefix (controllers at `/{Controller}/{Action}`), except `ConnectionLogController` at `/api/ConnectionLog`.

### Clinics (`/Clinics`)

| Verb   | Path                              | Input                   | Output                             |
| ------ | --------------------------------- | ----------------------- | ---------------------------------- |
| GET    | `/Clinics/GetClinics`             | —                       | `ClinicModel[]` scoped to `TENANT` |
| GET    | `/Clinics/GetClinic/{id}`         | path                    | `ClinicModel` or 404               |
| POST   | `/Clinics/CreateClinic`           | body `ClinicModel`      | 201                                |
| PUT    | `/Clinics/UpdateClinic/{id}`      | body `ClinicModel`      | Ok / 400                           |
| DELETE | `/Clinics/DeleteClinic/{id}`      | —                       | Ok / 404                           |
| POST   | `/Clinics/CreateStaff`            | body `StaffModel`       | Ok / 400                           |
| PUT    | `/Clinics/UpdateStaff/{id}`       | body `StaffModel`       | Ok / 404                           |
| DELETE | `/Clinics/DeleteStaff/{id}`       | —                       | Ok / 404                           |
| POST   | `/Clinics/AddStaffClinic`         | body `StaffClinicModel` | Ok / 400                           |
| PUT    | `/Clinics/UpdateStaffClinic/{id}` | body `StaffClinicModel` | Ok / 400                           |

### Patients (`/Patients`)

| Verb   | Path                           | Input               | Output                          |
| ------ | ------------------------------ | ------------------- | ------------------------------- |
| GET    | `/Patients/GetPatients`        | —                   | Patients + grouped appointments |
| GET    | `/Patients/GetPatient/{id}`    | path                | PatientModel                    |
| POST   | `/Patients/CreatePatient`      | body `PatientModel` | 201                             |
| PUT    | `/Patients/UpdatePatient/{id}` | body `PatientModel` | Ok / 404                        |
| DELETE | `/Patients/DeletePatient/{id}` | —                   | Ok / 404                        |
| GET    | `/Patients/PatientExists/{id}` | —                   | `bool`                          |

### Users (`/Users`)

| Verb | Path                                           | Input                   | Output   |
| ---- | ---------------------------------------------- | ----------------------- | -------- |
| POST | `/Users/UpdateUserClinicAssociations/{userId}` | body `int[]` clinic ids | Ok / 400 |

### MasterData (`/MasterData`)

| Verb | Path                                  | Input                        | Output                                                                |
| ---- | ------------------------------------- | ---------------------------- | --------------------------------------------------------------------- |
| GET  | `/MasterData/GetCompanies`            | —                            | Companies visible to caller                                           |
| GET  | `/MasterData/GetEqParameters`         | —                            | `EqParameterModel[]`                                                  |
| GET  | `/MasterData/GetUsers`                | —                            | Aggregated users + roles + preview access (cross-DB)                  |
| GET  | `/MasterData/GetMasterData`           | —                            | Bundle: eq_parameters, roles, staff, staff_clinic, user_clinics       |
| POST | `/MasterData/UpdateUserRole/{userId}` | body `UpdateUserRoleRequest` | Ok / 400. **(!)** `access_level` field is accepted but not persisted. |
| PUT  | `/MasterData/UpdateCompany/{id}`      | body `CompanyModel`          | Ok / 404                                                              |

### EqData (`/EqData`)

| Verb | Path                                      | Input               | Output                                            |
| ---- | ----------------------------------------- | ------------------- | ------------------------------------------------- | ----- | ------------------------ |
| GET  | `/EqData/GetEqData`                       | —                   | `EqDataModel[]`                                   |
| GET  | `/EqData/GetEqData2`                      | —                   | `EqData2Model[]`                                  |
| POST | `/EqData/CreateEqData`                    | body `EqDataModel`  | 201                                               |
| PUT  | `/EqData/UpdateEqData/{id}`               | body `EqDataModel`  | Ok / 404                                          |
| POST | `/EqData/CreateEqData2`                   | body `EqData2Model` | 201. **(!)** Action internally named `GetEqData`. |
| PUT  | `/EqData/UpdateEqData2/{id}`              | body `EqData2Model` | Ok / 400                                          |
| GET  | `/EqData/GetEqParameters?type=`           | query `type = PP    | TPA                                               | Both` | `EqLocationInputModel[]` |
| GET  | `/EqData/EquilibriumDataClinicWise?type=` | query `type`        | `Dictionary<int, SimResponse>`                    |

Frontend note: EQApp additionally expects `GET /DailyData/GetDailyDataByCompany/:companyId`, `.../ByClinic/:clinicId`, `.../ByDateRange?...`, `PUT .../UpdateDailyData/:id`, `DELETE .../DeleteDailyData/:id`. No `DailyDataController` exists in the code reviewed — these are either implemented elsewhere or broken.

### Equilibrium (`/Equilibrium`)

| Verb | Path                                      | Input                       | Output                                                                                                          |
| ---- | ----------------------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------- |
| GET  | `/Equilibrium/GetEquilibriumData`         | —                           | Join of `eq_parameter` + `eq_current_data` for `TENANT`                                                         |
| POST | `/Equilibrium/SaveCompanyEquilibriumData` | body `EqCurrentDataModel[]` | Ok / 400                                                                                                        |
| POST | `/Equilibrium/GetSimulatedData`           | body `EqInputModel`         | `metricsArray[]`. **(!)** Always returns 200 because check is `result != null`.                                 |
| POST | `/Equilibrium/GetSimulatedData2`          | body `SimInputModel`        | `SimResponseModel`-shaped. **(!)** `type == "Both"` overwrites PP inputs with TPA inputs.                       |
| GET  | `/Equilibrium/GetAudiogram/{age}`         | path                        | `{ audiogram, sii, target }`                                                                                    |
| POST | `/Equilibrium/GetChartData`               | body `EqInputModel`         | Plotly-ready JSON                                                                                               |
| POST | `/Equilibrium/GetHearScore`               | body shape TBD              | Hear score (**referenced by EQApp but no controller action exists** — `Hearscore` service is not wired to HTTP) |

### ClinicData (`/ClinicData`)

| Verb | Path                                           | Input                           | Output                                                              |
| ---- | ---------------------------------------------- | ------------------------------- | ------------------------------------------------------------------- |
| POST | `/ClinicData/BulkUploadDailyData`              | body `ClinicDailyDataModel[]`   | Success/message                                                     |
| GET  | `/ClinicData/GetDailyData?startDate=&endDate=` | optional                        | Company-scoped list. **(!)** Date-range SQL has a bare `WHERE AND`. |
| POST | `/ClinicData/GenerateClinicData`               | body `ClinicDataGeneratorModel` | Success metadata only                                               |

### ConnectionLog (`/api/ConnectionLog`)

| Verb | Path                                           | Input                                | Output                                                       |
| ---- | ---------------------------------------------- | ------------------------------------ | ------------------------------------------------------------ |
| GET  | `/api/ConnectionLog`                           | query `fromDate,toDate,userId,limit` | Logs                                                         |
| GET  | `/api/ConnectionLog/active-count`              | —                                    | Active count                                                 |
| GET  | `/api/ConnectionLog/statistics`                | `fromDate,toDate` (default 7 days)   | Aggregates                                                   |
| POST | `/api/ConnectionLog/cleanup?daysToKeep=`       | —                                    | Deletes old rows                                             |
| GET  | `/api/ConnectionLog/connection/{connectionId}` | —                                    | Exists + scan last 1000 rows                                 |
| POST | `/api/ConnectionLog/browser-close`             | body `BrowserCloseData`              | Marks latest active connection for user as `is_timeout=true` |
| POST | `/api/ConnectionLog/timeout`                   | body `SessionTimeoutData`            | `[AllowAnonymous]`. Updates by `connectionId`.               |

### SignalR Hub (`/connectionHub`)

| Direction | Name                                  | Purpose                                   |
| --------- | ------------------------------------- | ----------------------------------------- |
| C→S       | `SendMessage(message)`                | Broadcast `ReceiveMessage` to all clients |
| C→S       | `JoinGroup(groupName)`                | Add to group, notify `UserJoinedGroup`    |
| C→S       | `LeaveGroup(groupName)`               | Remove from group, notify `UserLeftGroup` |
| C→S       | `NotifyLogout()`                      | Mark `IsLogout` for disconnect handler    |
| S→C       | `UserConnected(user, activeCount)`    | On new connection                         |
| S→C       | `UserDisconnected(user, activeCount)` | On close                                  |
| S→C       | `ReceiveMessage(message)`             | From any client                           |
| S→C       | `UserJoinedGroup(user, groupName)`    |                                           |
| S→C       | `UserLeftGroup(user, groupName)`      |                                           |

---

## 2. `https://appcenter-843i.onrender.com` — AppCenter-dev

### User (`/User`)

| Verb | Path                             | Input                                                                     | Output                                                                                                                                |
| ---- | -------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| POST | `/User/CreateUser`               | body `UserModel`                                                          | `UserModel`; creates Auth0 user if `user_id == 0`; ensures `company_user` row; optionally sets roles with hard-coded `access_level=3` |
| POST | `/User/BlockUsers`               | body `List<UserEmailModel>` — **(!)** no `[FromBody]`, JSON bind may fail | string                                                                                                                                |
| POST | `/User/UnblockUsers`             | same                                                                      | string                                                                                                                                |
| GET  | `/User/CheckExistingUser?email=` | query                                                                     | `UserModel` or 404                                                                                                                    |

### RolePermission (`/RolePermission`)

| Verb | Path                                      | Input                        | Output                                                                                              |
| ---- | ----------------------------------------- | ---------------------------- | --------------------------------------------------------------------------------------------------- |
| POST | `/RolePermission/UpdateUserRole/{userId}` | body `UpdateUserRoleRequest` | Ok / 400. Transactionally rewrites `company_user_role`. Upserts `user_preview_access.access_level`. |
| GET  | `/RolePermission/GetUISectionData`        | —                            | UI sections with allowed role ids                                                                   |

### Auth0 (`/Auth0`)

| Verb | Path              | Input | Output                                       |
| ---- | ----------------- | ----- | -------------------------------------------- |
| GET  | `/Auth0/GetUsers` | —     | Paged list of Auth0 users via Management API |

> `[Area("Api")]` on `BaseApiController` may prepend `/Api`; confirm at deploy time.

---

## 3. `https://acquisitions-{env}.onrender.com` — Acquisitions-dev API

| Verb | Path                                 | Input             | Output                                                                                             |
| ---- | ------------------------------------ | ----------------- | -------------------------------------------------------------------------------------------------- |
| GET  | `/Health`                            | —                 | Public health snapshot. **(!)** Render `healthCheckPath` is `/health` — case sensitivity on Linux. |
| GET  | `/Health/protected`                  | —                 | `[Authorize]` demo                                                                                 |
| GET  | `/Parameter/GetParametersWithSchema` | —                 | `ParameterWithSchemaModel[]`. **(!)** Unauthenticated. **(!)** Query does not select `value`.      |
| PUT  | `/Parameter/SaveCompanyParameter`    | (expected by SPA) | **(!)** Not implemented in this repo.                                                              |

---

## 4. Endpoints the SPAs consume but that do not obviously exist in the code

The React SPAs reference several routes that do not map to a controller action in the reviewed source:

- `GET /locations/getlocations`, `POST /locations/CreateLocation`, `PUT /locations/UpdateLocation/{id}`, `DELETE /locations/DeleteLocation/{id}` — used by EQAlpine-dev. Likely an older alias of `/Clinics/*`.
- `GET /DailyData/GetDailyDataByCompany/{companyId}`, `.../ByClinic/{clinicId}`, `.../ByDateRange?startDate=&endDate=&companyId=&clinicId=`, `PUT .../UpdateDailyData/{id}`, `DELETE .../DeleteDailyData/{id}` — EQApp admin uses these but there is no `DailyDataController` in EQService-dev.
- `POST /Equilibrium/GetHearScore` — EQApp calls it; service exists but is not wired.

## 5. Base URLs summary

| Service            | Dev URL                                            | Prod URL                                |
| ------------------ | -------------------------------------------------- | --------------------------------------- |
| `Home-dev`         | `https://localhost:7131`                           | `https://hearnumberpro.com`             |
| `EQService-dev`    | `http://localhost:5070`                            | `https://eqservice.onrender.com`        |
| `AppCenter-dev`    | `http://localhost:5019` / `https://localhost:7151` | `https://appcenter-843i.onrender.com`   |
| `Acquisitions-dev` | `https://localhost:7129` or `7154` (inconsistent)  | `https://aq.hearnumberpro.com` / `.net` |
| `EQApp-dev`        | Vite dev server                                    | `https://eq.hearnumberpro.com` / `.net` |
| `EQAlpine-dev`     | `http://localhost:8000`                            | Render static site                      |
