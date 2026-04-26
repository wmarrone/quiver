# EQService-dev — Equilibrium Backend

**Repo path:** `Software/GitHub Code/EQService-dev`
**Stack:** ASP.NET Core 8 Web API, Dapper + Npgsql (PostgreSQL), SignalR, Serilog (Console/File/PostgreSQL sinks), Swashbuckle, JWT Bearer, `EQEngine.Lib` 0.0.5 (external simulation package)
**Deployed:** Render as `eqservice.onrender.com` on port `5070`

---

## 1. Intent

The **primary backend** for `EQApp-dev` and `EQAlpine-dev`. It owns:

- **Tenancy scaffolding** — companies, company-users, company-user-roles, users (read from two databases).
- **Clinical operations domain** — clinics, addresses, patients, appointments, staff, staff-clinic assignments, user-clinic associations.
- **Equilibrium data** — two parallel fact tables (`eq_data` and `eq_data_2`), plus editable per-company parameter values (`eq_current_data`) keyed by `eq_parameter`.
- **Daily operational metrics** — `clinic_daily_data` loaded by bulk import or by a synthetic generator.
- **Simulation endpoints** — wrap `EQEngine.Lib`'s `Model1` / `Model2` simulation and `Audiology` helpers into REST.
- **Hear Score calculator** — implemented, not exposed via HTTP.
- **Presence / live session** — SignalR hub `/connectionHub` plus a `connection` audit table, with REST endpoints under `/api/ConnectionLog` for browser-close and timeout signals.

## 2. Projects

| Project                      | Role                                                                | Key dependencies                                                                                                     |
| ---------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `Equilibrium.WebApi`         | Host, controllers, auth, Swagger, middleware, SignalR hubs, Serilog | `JwtBearer`, `SignalR` 1.2, `Swashbuckle` 6.4, Serilog (+ PostgreSQL sink), Npgsql 9, `Insight.Common.Utilities.dll` |
| `Equilibrium.Services`       | Business services                                                   | `EQEngine.Lib` 0.0.5                                                                                                 |
| `Equilibrium.DataRepository` | Dapper repositories                                                 | `Dapper`, `Npgsql`, Newtonsoft.Json                                                                                  |
| `Equilibrium.Models`         | Entities + DTOs                                                     | —                                                                                                                    |

The math/simulation core (`EQEngine.Lib`) is **closed-source, vendored as a NuGet package**. See `83-cross-cutting-algorithms.md` for the behaviors observable from how the service calls it.

## 3. Entities (summarized — full details in `81-cross-cutting-data-model.md`)

- `ModelBase`: `created_by`, `created_on`, `modified_by`, `modified_on`
- `AddressModel : ModelBase`: `address_id`, lines / city / state / zip / county / country / phone1 / email
- `ClinicModel : AddressModel`: `clinic_id`, `company_id`, `name`, `region_id?`, `status`
- `PatientModel : AddressModel`: `patient_id`, `clinic_id`, name parts, `gender`, `date_of_birth`, `patient_type`, `address_id`, `status`
- `AppointmentModel : ModelBase`: `appointment_id`, `clinic_id`, `patient_id`, `date_time`, `duration`, `type`, `is_revenue`, `staff_id`, `status`, `remarks`
- `CompanyModel`: `company_id`, `name`, `status` (+ implicit `is_acquisition` column filtered in SQL)
- `CompanyUserModel`: `company_user_id`, `company_id`, `user_id`, `status`
- `CompanyUserRoleModel`: `company_user_id`, `role_id`, `access_level`
- `UserModel`: `user_id`, `auth0_user_id`, `first_name`, `last_name`, `email`, `status` (stored in quoted `"user"` in AppCenter DB)
- `UserClinicModel : ModelBase`: `user_clinic_id`, `user_id`, `clinic_id`, `clinic_name` (joined)
- `RoleModel`: `role_id`, `name`
- `StaffModel`: `staff_id`, `company_id`, `title`, name parts, `display_name`, `type`, `phone`, `email`, `status`
- `StaffClinicModel`: `staff_clinic_id`, `staff_id`, `clinic_id`, `start_date`, `end_date?`
- `EqDataModel` / `EqData2Model`: factual per-clinic-per-year EQ metrics; `EqData2Model` splits TPA / PP with `pp_percent`
- `EqCurrentDataModel`: `eq_current_data_id`, `company_id`, `eq_parameter_id`, `value` (decimal)
- `ConnectionModel`: `site_id`, `connection_id`, `user_id`, `in_time`, `out_time`, `ip_address`, `user_agent`, `is_timeout`

**Two databases**:

- `DefaultConnection` — the Equilibrium tenant data DB (most tables above).
- `AppCenterConnection` — `"user"` and `user_preview_access` live here.

Cross-DB joins happen in application code (C#) via two `Query<>` calls and an in-memory merge (`MasterData.GetUsers`).

## 4. Services (public methods)

See files under `Equilibrium.Services/`.

| Service               | Responsibility                                                                                                                                                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Addresses`           | CRUD + search (min length 2) + `IsAddressInUse`                                                                                                                                                                                   |
| `Clinics`             | CRUD clinics (transactional with address); CRUD staff; `CreateStaffClinic`, `UpdateStaffClinic`                                                                                                                                   |
| `Patients`            | CRUD patients (transactional with address); `GetPatients` bundles patient + grouped appointments; `PatientExists`                                                                                                                 |
| `UserClinics`         | CRUD `user_clinic`; `UpdateUserClinicAssociations` = delete-all-then-reinsert                                                                                                                                                     |
| `MasterData`          | `GetCompanies`, `GetEqParameters`, `GetMasterData` (bundle), `GetUsers` (cross-DB join), `UpdateUserRole`, `UpdateCompany`, `GetCompanyById`                                                                                      |
| `EqData`              | `GetEqData`, `GetEqData2`, CRUD for both; `GetEqData2ByType(type)` returns collapsed `EqDataModel` for `TPA` / `PP` / `Both`; `GetEqParameters(type, ctx)` → `List<EqLocationInputModel>` with derived rates (see algorithms doc) |
| `EqAnalysis`          | `GetEquilibriumData`, `SaveCompanyEquilibriumData`, `GetSimulatedData`, `GetSimulatedData2`, `GetChartData`, `EquilibriumDataClinicWise` / `…Wise2`, `GetAudiogram`, `AverageEqParams`, `GetInputData`                            |
| `Hearscore`           | `HearScoreConfig` + `GetHearScore` — weighted-PTA style ear and overall score; **not wired to any controller** in this repo                                                                                                       |
| `ClinicDataGenerator` | `CreateClinicData(year, clinicId, ctx)` and `CreateClinicDataByDateRange(req, ctx)` — synthetic day-by-day insertion with random ranges                                                                                           |

## 5. REST API

Conventionally `[Route("[controller]")]`. `ConnectionLogController` uses `[Route("api/[controller]")]`. Most controllers inherit `BaseApiController` which applies `ApiActionFilter`.

### `/Clinics`

| Verb   | Path                              | Input              | Output                                                   |
| ------ | --------------------------------- | ------------------ | -------------------------------------------------------- |
| GET    | `/Clinics/GetClinics`             | —                  | `List<ClinicModel>` (company-scoped via `ActionContext`) |
| GET    | `/Clinics/GetClinic/{id}`         | —                  | `ClinicModel` or 404                                     |
| POST   | `/Clinics/CreateClinic`           | `ClinicModel`      | 201 / 400                                                |
| PUT    | `/Clinics/UpdateClinic/{id}`      | `ClinicModel`      | Ok / 400                                                 |
| DELETE | `/Clinics/DeleteClinic/{id}`      | —                  | Ok / 404                                                 |
| POST   | `/Clinics/CreateStaff`            | `StaffModel`       | Ok / 400                                                 |
| PUT    | `/Clinics/UpdateStaff/{id}`       | `StaffModel`       | Ok / 404                                                 |
| DELETE | `/Clinics/DeleteStaff/{id}`       | —                  | Ok / 404                                                 |
| POST   | `/Clinics/AddStaffClinic`         | `StaffClinicModel` | Ok / 400                                                 |
| PUT    | `/Clinics/UpdateStaffClinic/{id}` | `StaffClinicModel` | Ok / 400                                                 |

### `/Patients`

| Verb   | Path                           | Input          | Output                          |
| ------ | ------------------------------ | -------------- | ------------------------------- |
| GET    | `/Patients/GetPatients`        | —              | Patients + grouped appointments |
| GET    | `/Patients/GetPatient/{id}`    | —              | PatientModel or 404             |
| POST   | `/Patients/CreatePatient`      | `PatientModel` | 201                             |
| PUT    | `/Patients/UpdatePatient/{id}` | `PatientModel` | Ok / 404                        |
| DELETE | `/Patients/DeletePatient/{id}` | —              | Ok / 404                        |
| GET    | `/Patients/PatientExists/{id}` | —              | `bool`                          |

### `/Users`

| Verb | Path                                           | Input                  | Output   |
| ---- | ---------------------------------------------- | ---------------------- | -------- |
| POST | `/Users/UpdateUserClinicAssociations/{userId}` | `List<int>` clinic ids | Ok / 400 |

### `/MasterData`

| Verb | Path                                  | Input                   | Output                                                          |
| ---- | ------------------------------------- | ----------------------- | --------------------------------------------------------------- |
| GET  | `/MasterData/GetCompanies`            | —                       | Companies visible to the caller                                 |
| GET  | `/MasterData/GetEqParameters`         | —                       | `List<EqParameterModel>`                                        |
| GET  | `/MasterData/GetUsers`                | —                       | Cross-DB aggregated users with roles + preview access           |
| GET  | `/MasterData/GetMasterData`           | —                       | Bundle: eq_parameters, roles, staff, staff_clinic, user_clinics |
| POST | `/MasterData/UpdateUserRole/{userId}` | `UpdateUserRoleRequest` | Ok / 400                                                        |
| PUT  | `/MasterData/UpdateCompany/{id}`      | `CompanyModel`          | Ok / 404                                                        |

### `/EqData`

| Verb | Path                                      | Input                        | Output                                    |
| ---- | ----------------------------------------- | ---------------------------- | ----------------------------------------- |
| GET  | `/EqData/GetEqData`                       | —                            | `List<EqDataModel>`                       |
| GET  | `/EqData/GetEqData2`                      | —                            | `List<EqData2Model>`                      |
| POST | `/EqData/CreateEqData`                    | `EqDataModel`                | 201                                       |
| PUT  | `/EqData/UpdateEqData/{id}`               | `EqDataModel`                | Ok / 404                                  |
| POST | `/EqData/CreateEqData2`                   | `EqData2Model`               | 201 (action name is `GetEqData` — quirky) |
| PUT  | `/EqData/UpdateEqData2/{id}`              | `EqData2Model`               | Ok / 400                                  |
| GET  | `/EqData/GetEqParameters?type=`           | `type` (`PP`, `TPA`, `Both`) | `List<EqLocationInputModel>`              |
| GET  | `/EqData/EquilibriumDataClinicWise?type=` | `type`                       | `Dictionary<clinicId, SimResponse>`       |

### `/Equilibrium`

| Verb | Path                                      | Input                      | Output                                                    |
| ---- | ----------------------------------------- | -------------------------- | --------------------------------------------------------- |
| GET  | `/Equilibrium/GetEquilibriumData`         | —                          | Company-scoped join of `eq_parameter` + `eq_current_data` |
| POST | `/Equilibrium/SaveCompanyEquilibriumData` | `List<EqCurrentDataModel>` | Ok / 400                                                  |
| POST | `/Equilibrium/GetSimulatedData`           | `EqInputModel`             | `List<metricsArray>` (always 200)                         |
| POST | `/Equilibrium/GetSimulatedData2`          | `SimInputModel`            | Simulation from DB                                        |
| GET  | `/Equilibrium/GetAudiogram/{age}`         | —                          | `{ audiogram, sii, target }`                              |
| POST | `/Equilibrium/GetChartData`               | `EqInputModel`             | Plot JSON (Plotly scatter)                                |

### `/ClinicData`

| Verb | Path                                           | Input                        | Output                                                 |
| ---- | ---------------------------------------------- | ---------------------------- | ------------------------------------------------------ |
| POST | `/ClinicData/BulkUploadDailyData`              | `List<ClinicDailyDataModel>` | Success/message                                        |
| GET  | `/ClinicData/GetDailyData?startDate=&endDate=` | optional dates               | Company-scoped list (**the date-range SQL is broken**) |
| POST | `/ClinicData/GenerateClinicData`               | `ClinicDataGeneratorModel`   | Metadata only                                          |

### `/api/ConnectionLog` (SignalR companion)

| Verb | Path                                              | Input                                   | Output                                                       |
| ---- | ------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------ |
| GET  | `/api/ConnectionLog`                              | `fromDate`, `toDate`, `userId`, `limit` | Logs                                                         |
| GET  | `/api/ConnectionLog/active-count`                 | —                                       | Count                                                        |
| GET  | `/api/ConnectionLog/statistics?fromDate=&toDate=` | default 7 days                          | Aggregates                                                   |
| POST | `/api/ConnectionLog/cleanup?daysToKeep=`          | —                                       | Deletes old rows                                             |
| GET  | `/api/ConnectionLog/connection/{connectionId}`    | —                                       | Exists + recent scan                                         |
| POST | `/api/ConnectionLog/browser-close`                | `BrowserCloseData`                      | Updates latest active connection for user, `is_timeout=true` |
| POST | `/api/ConnectionLog/timeout`                      | `SessionTimeoutData`                    | `[AllowAnonymous]` — updates by `connectionId`               |

Full endpoint table is in `82-cross-cutting-api-surface.md`.

## 6. SignalR — `/connectionHub`

**Transport:** both WebSockets and LongPolling (clients prefer LongPolling). **Headers read on negotiate:** `userId`, `Authorization`, plus `connectionId` header on subsequent REST calls.

### Client → server

| Method                  | Purpose                                                            |
| ----------------------- | ------------------------------------------------------------------ |
| `SendMessage(message)`  | Broadcast `ReceiveMessage` to all clients                          |
| `JoinGroup(groupName)`  | Add to SignalR group, notify `UserJoinedGroup`                     |
| `LeaveGroup(groupName)` | Remove, notify `UserLeftGroup`                                     |
| `NotifyLogout()`        | Mark `Context.Items["IsLogout"] = true` for the disconnect handler |

### Server → client events

`UserConnected`, `UserDisconnected`, `ReceiveMessage`, `UserJoinedGroup`, `UserLeftGroup`.

### Lifecycle

- `OnConnectedAsync`: reads `userId` from headers or JWT; `site_id` from `ConfigHelper.Get("SiteId")`; inserts `connection` row unless the IP looks like localhost; broadcasts `UserConnected` with active-connection count.
- `OnDisconnectedAsync`: updates `out_time` + `is_timeout` based on logout flag, exception message containing `"timeout"`, or `NotifyLogout`; broadcasts `UserDisconnected`.

The hub is **presence / session awareness**, not product data push. The one real REST endpoint that depends on it is `/api/ConnectionLog/browser-close`.

## 7. Auth / tenancy

Identical pattern to AppCenter:

- JWT Bearer via Auth0, but `ValidateIssuer` + `ValidateAudience` are off. `Authority = https://{Domain}/` (key discovery still works). `NameClaimType = ClaimTypes.NameIdentifier`.
- `OnAuthenticationFailed` redirects to Auth0 logout (inappropriate for an API).
- `ApiActionFilter`: dev bypass + `MasterConnectionId` header bypass.
- `ActionContextModel` populated from headers (`userId`, `CompanyId`, `connectionId`, `Authorization`, `env`), not claims.
- `Auth0:Audience` is referenced in code / Swagger but **not present** in committed `appsettings.json`.

## 8. Logging pipeline

`Program.cs` → Serilog:

1. `ApiLoggingSettings` from `appsettings.json` with sub-keys `EnableLogging`, `EnabledSinks` (`console`, `file`, `database`), `EnabledRequestTypes`, `File`, `ApplicationInsights`, `Database.TableName` (default `apilog`).
2. `SerilogConfigurationService.ConfigureSerilog`: default enrichers + `UserContextEnricher` + `ConnectionIdEnricher` + `Application` + `SiteId`; sinks per config.
3. `RequestLoggingMiddleware`: logs start / complete with duration for allowed request types (categorized by `RequestTypeCategorizer`).
4. `UserContextEnricher`: adds `ClientId`, `CompanyId`, `UserId`, connection id variants, `IpAddress`, `RequestType` from headers + claims. Contains `Console.WriteLine` debug spam.

## 9. Config / deployment

```
Logging {...}
ConnectionStrings { DefaultConnection, AppCenterConnection }
Auth0 { Domain, ClientId, ClientSecret, PostLogoutUri }   // NB: Audience is referenced in code but not in JSON
AllowSpecificOrigins : pipe-separated
AllowedHosts : "*"
SiteId : string
ApiLoggingSettings { EnableLogging, EnabledSinks, EnabledRequestTypes, File{...}, ApplicationInsights{...}, Database{ ConnectionString, TableName, AutoCreateTable } }
MasterConnectionId : GUID
```

Base `appsettings.json` contains live-looking PostgreSQL credentials and Auth0 client secret — treat as compromised.

Dockerfile: `EXPOSE 5070`, `ASPNETCORE_URLS=http://+:5070`, `dotnet Equilibrium.WebApi.dll`.

## 10. Known bugs / design risks

- `appsettings.json` has production-style secrets committed.
- Issuer/audience validation disabled in JWT bearer.
- `ApiActionFilter` disables auth in Development and accepts a shared-secret header in other environments.
- Tenancy (`company_id`, `user_id`) is **header-driven**, not claim-driven.
- `ClinicDailyDataRepository.GetClinicDailyDataByDateRange` has a broken `WHERE` clause.
- `ClinicRepository.InsertClinicWithAddress` runs the address insert twice (duplicate `Execute` after `QuerySingle`).
- `EqAnalysis.GetSimulatedData2` with `type == "Both"` overwrites PP inputs with TPA inputs (sequential `if`s, no `else`).
- `EquilibriumController.GetSimulatedData` returns `Ok` even for error objects (checks only `result != null`).
- `UpdateUserRoleRequest.access_level` parameter is ignored by the repository.
- `Hearscore` service implemented but **no HTTP exposure**.
- `AddDirectoryBrowser()` registered but not mapped.
- `PatientRepository.GetAppointments` returns `null` on exception despite typed `List` return.
- Header casing inconsistency (`companyId` in enricher vs `CompanyId` in controllers).
- Connection hub crashes are swallowed; `Console.WriteLine` debug noise throughout the logging path.
