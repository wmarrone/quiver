# Cross-cutting: Consolidated Data Model

The prototype stores data in **two PostgreSQL databases**:

- **AppCenter DB** (`ConnectionStrings.DefaultConnection` in AppCenter-dev / `AppCenterConnection` in EQService-dev) — global users + UI-section / role catalog.
- **Equilibrium DB** (`ConnectionStrings.EqConnection` in AppCenter-dev / `DefaultConnection` in EQService-dev) — companies, clinics, staff, patients, appointments, EQ data, EQ parameters, connection audit, etc.

The name `DefaultConnection` refers to **different databases depending on which service you are in**. This is a source of confusion when reading across the two .NET services.

The tables below are inferred from SQL strings in the Dapper repositories; columns not referenced in code are marked `?`.

---

## 1. AppCenter DB (global identity + UI catalog)

### `"user"` (quoted because `user` is reserved)

| Column          | Type     | Notes                                  |
| --------------- | -------- | -------------------------------------- | ----- |
| `user_id`       | `int` PK | App-side user id referenced everywhere |
| `auth0_user_id` | `text`   | Auth0 user id (`auth0                  | ...`) |
| `first_name`    | `text`   |                                        |
| `last_name`     | `text?`  |                                        |
| `email`         | `text?`  |                                        |
| `status`        | `int`    | Active / blocked                       |

Written by `AppCenter.DataRepository.UserRepository`. Read cross-DB by `EQService-dev`'s `MasterData.GetUsers`.

### `user_preview_access`

| Column            | Type  | Notes                                                                                              |
| ----------------- | ----- | -------------------------------------------------------------------------------------------------- |
| `company_user_id` | `int` | FK → `company_user` (Eq DB)                                                                        |
| `access_level`    | `int` | 1–3 (upsert keyed on `company_user_id`; `company_id` is accepted by the method but ignored in SQL) |

### `ui_section`

| Column          | Type     | Notes                                   |
| --------------- | -------- | --------------------------------------- |
| `ui_section_id` | `int` PK |                                         |
| `name`          | `text`   | Display label                           |
| `path`          | `text`   | SPA route fragment (`/dashboard`, etc.) |
| `parent_id`     | `int`    | Hierarchical parent section             |
| `sequence`      | `int`    | Ordering within parent                  |
| `access_level`  | `int`    | Required level                          |

### `role`

| Column    | Type     | Notes                                                  |
| --------- | -------- | ------------------------------------------------------ |
| `role_id` | `int` PK |                                                        |
| `name`    | `text`   | E.g. `Admin`, `Manager`, `Provider`, `In Clinic`, etc. |

### `role_permission`

| Column          | Type  | Notes             |
| --------------- | ----- | ----------------- |
| `role_id`       | `int` | FK → `role`       |
| `ui_section_id` | `int` | FK → `ui_section` |

Composite PK implied. Pairings authorize a role to a UI section.

---

## 2. Equilibrium DB (tenant data)

### `company`

| Column           | Type         | Notes                                                                                       |
| ---------------- | ------------ | ------------------------------------------------------------------------------------------- |
| `company_id`     | `int` PK     |                                                                                             |
| `name`           | `text` (req) |                                                                                             |
| `status`         | `int`        |                                                                                             |
| `is_acquisition` | `bool`       | Not on the C# model but filtered in `MasterDataRepository` (`WHERE is_acquisition = false`) |
| `pp_percent`     | `decimal?`   | Joined into `EqData2` reads                                                                 |

### `company_user`

| Column            | Type     | Notes                   |
| ----------------- | -------- | ----------------------- |
| `company_user_id` | `int` PK |                         |
| `company_id`      | `int`    | FK → `company`          |
| `user_id`         | `int`    | FK → AppCenter `"user"` |
| `status`          | `int`    |                         |

### `company_user_role`

| Column            | Type   | Notes                           |
| ----------------- | ------ | ------------------------------- |
| `company_user_id` | `int`  | FK → `company_user`             |
| `role_id`         | `int`  | FK → AppCenter `role`           |
| `access_level`    | `int?` | Optional per-company role level |

### `address`

| Column                              | Type                                                     | Notes |
| ----------------------------------- | -------------------------------------------------------- | ----- |
| `address_id`                        | `int` PK                                                 |       |
| `address_line1`                     | `text` (req)                                             |       |
| `address_line2`–`country`, `county` | `text?`                                                  |       |
| `phone1`                            | `text?`                                                  |       |
| `email`                             | `text?`                                                  |       |
| **Audit (from `ModelBase`)**        | `created_by`, `created_on`, `modified_by`, `modified_on` |       |

### `clinic`

| Column       | Type         | Notes                                             |
| ------------ | ------------ | ------------------------------------------------- |
| `clinic_id`  | `int` PK     |                                                   |
| `company_id` | `int`        | FK → `company`                                    |
| `name`       | `text` (req) |                                                   |
| `region_id`  | `int?`       |                                                   |
| `status`     | `int`        |                                                   |
| `address_id` | `int?`       | FK → `address` (via `ClinicModel : AddressModel`) |
| `pp_percent` | `decimal?`   | Joined into EqData2 reads                         |
| Audit fields |              |                                                   |

### `patient`

| Column                                      | Type     | Notes          |
| ------------------------------------------- | -------- | -------------- |
| `patient_id`                                | `int` PK |                |
| `clinic_id`                                 | `int?`   | FK → `clinic`  |
| `first_name` / `last_name` / `middle_name?` | `text`   |                |
| `gender`                                    | `text`   |                |
| `date_of_birth`                             | `date?`  |                |
| `patient_type`                              | `text`   |                |
| `address_id`                                | `int?`   | FK → `address` |
| `status`                                    | `int`    |                |

### `appointment`

| Column           | Type        | Notes          |
| ---------------- | ----------- | -------------- |
| `appointment_id` | `int` PK    |                |
| `clinic_id`      | `int`       | FK → `clinic`  |
| `patient_id`     | `int`       | FK → `patient` |
| `date_time`      | `timestamp` |                |
| `duration`       | `int`       | minutes        |
| `type`           | `text?`     |                |
| `is_revenue`     | `bool`      |                |
| `staff_id`       | `int?`      | FK → `staff`   |
| `status`         | `text`      |                |
| `remarks`        | `text?`     |                |

### `staff`

| Column                                                                    | Type     | Notes                   |
| ------------------------------------------------------------------------- | -------- | ----------------------- |
| `staff_id`                                                                | `int` PK |                         |
| `company_id`                                                              | `int?`   | FK → `company`          |
| `title`, `first_name` (req), `middle_name?`, `last_name?`, `display_name` | `text`   |                         |
| `type`                                                                    | `text`   | `Provider`, `PCC`, etc. |
| `phone`, `email`                                                          | `text?`  |                         |
| `status`                                                                  | `int`    |                         |

### `staff_clinic`

| Column            | Type     | Notes         |
| ----------------- | -------- | ------------- |
| `staff_clinic_id` | `int` PK |               |
| `staff_id`        | `int?`   | FK → `staff`  |
| `clinic_id`       | `int?`   | FK → `clinic` |
| `start_date`      | `date`   |               |
| `end_date`        | `date?`  | Null = active |

### `user_clinic`

| Column           | Type     | Notes                   |
| ---------------- | -------- | ----------------------- |
| `user_clinic_id` | `int` PK |                         |
| `user_id`        | `int`    | FK → AppCenter `"user"` |
| `clinic_id`      | `int`    | FK → `clinic`           |
| Audit fields     |          |                         |

Used by EQApp's global clinic filter (`useFilteredClinics`).

### `eq_parameter`

| Column            | Type     | Notes         |
| ----------------- | -------- | ------------- |
| `eq_parameter_id` | `int` PK |               |
| `section`         | `text`   | Grouping      |
| `parameter`       | `text`   | Label         |
| `sequence`        | `int`    | Display order |

### `eq_current_data`

| Column               | Type      | Notes                                   |
| -------------------- | --------- | --------------------------------------- |
| `eq_current_data_id` | `int` PK  |                                         |
| `company_id`         | `int`     | FK → `company` — company-level override |
| `eq_parameter_id`    | `int`     | FK → `eq_parameter`                     |
| `value`              | `decimal` |                                         |

Upserted by `EqAnalysisDataRepository.SaveCompanyEquilibriumData` in a transaction.

### `eq_data` (original fact table)

Denormalized per-clinic-per-year equilibrium facts. Fields (all nullable):

- `eq_data_id`, `clinic_id`, `year`
- Patient counts: `new_patient_count`, `existing_patient_count`, `last5yr_lost_patient_count`, `last5yr_remaining_patient_count`, `new_patient_appt_count`, `new_patient_purchase_count`, `existing_patient_purchase_count`
- Hours: `new_patient_help_hours`, `new_patient_no_help_hours`, `existing_patient_hours`
- Capacity / revenue: `annual_capacity`, `annual_revenue_target`, `net_revenue`, `past_year_net_revenue`, `total_purchase_amount`, `total_purchase_count`
- `pp_percent`

### `eq_data_2` (TPA / PP split)

Same grain, but every metric comes in a TPA and PP variant, plus:

- `tpa_new_patient_count`, `pp_new_patient_count`, etc.
- `tpa_capacity_used`, `pp_capacity_used`
- `eq_data_id?` (references legacy `eq_data`)

Read path joins `clinic.pp_percent` onto each row (`GetEqData2ByCompanyId`).

### `clinic_daily_data`

| Column                    | Type       | Notes                             |
| ------------------------- | ---------- | --------------------------------- |
| `clinic_daily_data_id`    | `int` PK   |                                   |
| `clinic_id`               | `int`      | FK → `clinic`                     |
| `date`                    | `date`     | Business day                      |
| `remaining_business_days` | `int`      | Mon–Fri count to month-end        |
| `scheduled`               | `int`      | Appointments scheduled            |
| `completed`               | `int`      |                                   |
| `hear_loss`               | `int`      | Found-loss count                  |
| `purchased`               | `int`      |                                   |
| `device_count`            | `int`      | `2 × purchased` in generated rows |
| `revenue`                 | `decimal`  |                                   |
| `monthly_target`          | `decimal?` |                                   |
| Audit fields              |            |                                   |

Bulk insert via PostgreSQL routine `sp_insert_clinic_daily_data(jsonb, ...)` and `fn_insert_clinic_daily_data_bulk(jsonb)`. The range-query SQL has a bug (bare `WHERE AND`).

### `connection` (presence audit)

| Column          | Type         | Notes                                         |
| --------------- | ------------ | --------------------------------------------- |
| `site_id`       | `text`/`int` | From `SiteId` config                          |
| `connection_id` | `text`       | SignalR `Context.ConnectionId`                |
| `user_id`       | `int`        |                                               |
| `in_time`       | `timestamp`  |                                               |
| `out_time`      | `timestamp?` | Null or `1900-01-01` = still active           |
| `ip_address`    | `text?`      | Excluded for localhost                        |
| `user_agent`    | `text?`      |                                               |
| `is_timeout`    | `bit(1)`     | `true` when session expired or browser closed |

### `parameter` + `parameter_schema` (Acquisitions-dev only)

Acquisitions-dev uses a separate PostgreSQL instance with these two tables:

**`parameter_schema`:** `parameter_schema_id`, `sequence`, `category`, `sub_category`, `head`, `type` (`Percentage` or `Amount`).

**`parameter`:** `parameter_id`, `sequence`, `value`, `small`, `large`.

Joined on `sequence`. Note that `parameter_id` is selected but `value` is not (the frontend ignores `value` and keeps overrides in `localStorage`).

---

## 3. Relationship map

```
company (1)──┬────< clinic (1)──< staff_clinic >── staff
             │             └──< patient (1)──< appointment
             ├────< company_user (1)──< company_user_role >── role
             ├────< eq_current_data >── eq_parameter
             └────< eq_data / eq_data_2     (per-year per-clinic facts)

"user" (AppCenter) ── auth0_user_id
                   ── company_user (Eq DB)
                   ── user_clinic  (Eq DB)
                   ── user_preview_access (AppCenter DB)

role ──< role_permission >── ui_section
```
