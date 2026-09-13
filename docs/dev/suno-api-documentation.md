# Suno Partner API v1 — snapshot for Quiver agents

**Retrieved:** 2026-08-29 (America/Chicago)
**Vendor page last updated:** July 2026 (Documentation Version 2.0)
**Recent-updates section dated:** June 2026
**Source (public Notion site):** https://sunosoftware.notion.site/Suno-API-Documentation-2bdfc6f4bb358163b408e30bed5cf545
**Source (app URL Mark shared):** https://app.notion.com/p/sunosoftware/Suno-API-Documentation-2bdfc6f4bb358163b408e30bed5cf545
**Swagger UI (sign-in):** https://prod.suno.tech/docs/swagger-ui/v1/

This file is a point-in-time extract of Suno's Partner API documentation so Cursor agents can work without Notion access. It is **vendor contract**, not Quiver harvest behavior. Do not invent endpoints that are not listed here.

**Not in this API** (as of this snapshot): invoices / sale headers (only a `sale` id on line items), payments, rooms as a list resource, inventory products as a list resource, chart Visit (2) or Billing (3) notes.

Chart Notes (`/v1/chart-notes/`) is documented on the page (July 2026) but **omitted from the page's own Endpoints Summary table**.

---

## Quick reference

Read-only unless noted. Bearer API key. Automatically scoped to the practice.

| Endpoint | Methods | Description |
| --- | --- | --- |
| `/v1/clinics/` | GET | List/retrieve clinics |
| `/v1/clinics/{clinic_id}/appointment-types/` | GET | List/retrieve a clinic's appointment types |
| `/v1/staff/` | GET | List/retrieve staff members |
| `/v1/patients/` | GET, POST, PATCH | List/retrieve/create/update patients |
| `/v1/patients/{patient_id}/noah-sessions/` | GET | List/retrieve a patient's raw Noah (HIMSA) session data |
| `/v1/appointments/` | GET, POST, PATCH | List/retrieve/create/update appointments |
| `/v1/availability/` | GET | List available time slots |
| `/v1/devices/` | GET | List/retrieve patient devices |
| `/v1/insurance-policies/` | GET | List/retrieve insurance policies |
| `/v1/managed-care-plans/` | GET | List/retrieve managed care plans |
| `/v1/referral-sources/` | GET | List/retrieve referral sources |
| `/v1/tags/` | GET | List/retrieve tags |
| `/v1/sale-items/` | GET | List/retrieve sale line items |
| `/v1/chart-notes/` | GET, POST | Create and list General/Phone chart notes (not in summary table) |

Recommended scheduling workflow (vendor): `GET /v1/staff/{id}/` → `GET /v1/clinics/{clinic_id}/appointment-types/` → `GET /v1/availability/?clinic={clinic_id}&staff_member={staff_id}` → `POST /v1/patients/` → `POST /v1/appointments/`.

---

## Authentication

```
Authorization: Bearer <api_key>
```

Scheme is **Bearer**, not Token.

- API key must belong to a valid, active user with external API access.
- Practice must have external API access enabled.
- All requests are scoped to that practice.

Missing, malformed, invalid, or revoked key — or a practice without external API access — returns **403 Forbidden**. This API does **not** use 401.

---

## Base URL and versioning

- Base URL: `https://prod.suno.tech`
- Current version: **v1**
- All endpoints are prefixed with the version (`/v1/clinics/`).

---

## Error handling

| Status | Meaning |
| --- | --- |
| 200 | Success |
| 201 | Created |
| 400 | Bad Request — invalid query parameters or request body (field-level message) |
| 403 | Forbidden — missing/invalid/revoked API key, or practice lacks external API access (used in place of 401) |
| 404 | Not Found — resource does not exist or belongs to another practice |
| 429 | Too Many Requests — rate limit; see `Retry-After` |
| 500 | Internal Server Error |
| 503 | Service Unavailable — the read took too long and was stopped. **Narrow the result set** (smaller date window / fewer records) and retry |

Most errors (auth, permission, not found, rate limit, timeout):

```json
{ "detail": "Error message description" }
```

Validation errors (400) are keyed by field:

```json
{ "before_service_date": ["The service_date range must not exceed 366 days."] }
```

---

## Pagination

Most list endpoints: `limit` + `offset`.

- `limit`: default **5**, maximum **300**. `limit=0` returns the count only, with an empty `results` array.
- `offset`: number of results to skip.

Envelope:

```json
{
  "count": 100,
  "next": "https://prod.suno.tech/v1/patients/?limit=20&offset=40",
  "previous": "https://prod.suno.tech/v1/patients/?limit=20&offset=0",
  "results": []
}
```

**Not paginated** (plain JSON array, no envelope, no `limit`/`offset`):

- `/v1/availability/`
- `/v1/clinics/{clinic_id}/appointment-types/`

---

## Filtering, sorting, incremental sync

Sorting: `ordering=<field>` (prefix `-` for descending), e.g. `?ordering=-updated_at`. Each endpoint documents sortable fields and default.

Incremental-sync filters on every list endpoint backed by stored records (ISO-8601 datetime, e.g. `2026-06-03T12:00:00Z`):

| Parameter | Description |
| --- | --- |
| `updated_at__gte` | Updated at or after this time |
| `updated_at__lte` | Updated at or before this time |
| `created_at__gte` | Created at or after this time |
| `created_at__lte` | Created at or before this time |

Recommended sync pattern: poll `?updated_at__gte=<last_sync>&ordering=updated_at`, page through results, store the **largest `updated_at` you see** as the next cursor.

```
GET /v1/patients/?updated_at__gte=2026-06-01T00:00:00Z&ordering=updated_at&limit=300
```

Sparse fieldsets: `?query={field1,field2,nested{subfield}}`

```
GET /v1/patients/?query={id,external_id,updated_at}
```

`/v1/availability/` is computed on the fly and does **not** support the sync timestamp filters.

Chart-notes list timestamps **must** use the `Z` suffix (`2026-03-01T00:00:00Z`). A `+00:00` offset is decoded as a space in a query string and returns 400.

### `is_active=false` is Django BooleanFilter (Quiver observation)

Suno is Django. On a boolean field, `?is_active=false` means **`WHERE is_active = false` (inactive only)**, not “include inactive.” Omit usually means **active only**. There is no single query that means “return both.”

Vendor copy on **clinics** and **tags** says the opposite (“Pass `is_active=false` to include inactive”). That wording is wrong against live Partner v1 (observed 2026-08). Treat those sentences as documentation errors.

Quiver’s harvest therefore **unions two passes** (omit, then `is_active=false`, dedupe by `id`) for clinics, tags, managed-care plans, and referral sources. A single `is_active=false` pass stores only inactive rows and marks them deactivated — that is what happened on tags before the union.

Do **not** “fix” a catalog by passing only `is_active=false`. Do **not** trust “include inactive” on this page without a live probe.

Other lists we call **do not** pass `is_active=false`, so they do not have that exact footgun:

| Endpoint | `is_active` in vendor doc | What Quiver sends |
| --- | --- | --- |
| `/v1/clinics/`, `/v1/tags/`, `/v1/managed-care-plans/`, `/v1/referral-sources/` | Filter present; clinics/tags wrongly say `false` includes inactive | Two-pass union |
| `/v1/staff/` | Not returned, not filterable | Omit (active staff only; vendor cannot list inactive) |
| `/v1/patients/` | Field on the row; **no** list filter documented | Omit + `updated_at` watermark (inactive patients only if they appear on that walk) |
| `/v1/insurance-policies/` | Filter “Active/inactive”; default unspecified | Omit (nested `?patient=`; may be active-only if Django default applies) |
| `/v1/clinics/{id}/appointment-types/` | Filter only; **`is_active` is not on the row** | Omit (likely active-only; we cannot project `deactivated_at`) |
| `/v1/appointments/`, `/v1/devices/`, `/v1/sale-items/` | Devices: `is_active` always `true`; others no include-inactive story | Omit / date window |

If you add a new list that has `is_active`, assume Django BooleanFilter until a probe proves otherwise.

---

## Rate limiting

Per API key. Over limit → `429 Too Many Requests` with `Retry-After` (seconds to wait). `/v1/sale-items/` list **may** have a separate limit. Honor 429 + `Retry-After`. Avoid tight polling. Limits may change.

---

## Datetime and decimals

- ISO 8601 with timezone: `YYYY-MM-DDTHH:MM:SS±HH:MM`
- Example: `2025-10-16T14:30:00-04:00`
- `created_at` / `updated_at` are UTC (`Z`) for incremental sync
- Business datetimes such as appointment `start_moment` / `end_moment` are returned in the **clinic's local timezone**
- Decimals (prices, amounts, quantities) are **strings** (e.g. `"2500.00"`)

---

## Recent updates (June 2026, vendor)

- New endpoints documented: `/v1/managed-care-plans/`, `/v1/referral-sources/`, `/v1/tags/`, `/v1/sale-items/`, `/v1/patients/{id}/noah-sessions/` (last two folded in from separate docs). Chart Notes was added later (July 2026) and is not in this list.
- Incremental sync on every list endpoint (`created_at__gte` / `updated_at__gte` / `__lte` + `ordering=updated_at`).
- Appointment `status` is an **integer** (e.g. `2` = Confirmed, `99` = Completed), not a string. `status_display` is the label.
- Appointment list requires a bounded window: `from_moment` (or a sync lower bound). Max window **180 days**.
- Field name corrections: clinics/patients use `phone` (not `phone_number`) and `street_address_1` / `street_address_2` (not `address`); emergency contacts use `emergency_contact_first_name` / `emergency_contact_last_name`.
- On devices and insurance policies, `patient` (and `insurer`) are full nested objects, not bare IDs.
- New status codes: 429 and 503.

---

## Clinics

### `GET /v1/clinics/`

Default: **active only**. Pass `is_active=false` to include inactive.

**Quiver:** that “include inactive” sentence is **false** on live Partner v1 — `is_active=false` is inactive-only (Django BooleanFilter). See [is_active=false is Django BooleanFilter](#is_activefalse-is-django-booleanfilter-quiver-observation).

| Parameter | Type | Description |
| --- | --- | --- |
| `search` | string | Search by clinic name |
| `is_active` | boolean | Filter active/inactive (default: active only) |
| `type` | integer/csv | Filter by clinic type(s) |
| `region` | integer/csv | Filter by region ID(s) |
| `ordering` | string | `name`, `type`, `created_at`, `updated_at` (default: `name`) |
| `updated_at__gte` / `__lte`, `created_at__gte` / `__lte` | datetime | Incremental-sync filters |
| `limit` / `offset` | integer | Pagination |

| Field | Type | Description |
| --- | --- | --- |
| `id` | integer | Clinic ID |
| `name` | string | Clinic name |
| `display_name` | string | Display name |
| `practice` | object | `{ id, name, timezone }` |
| `timezone` | string | IANA timezone |
| `street_address_1`, `street_address_2` | string | Address lines (**not** `address`) |
| `city`, `state`, `country`, `zip_code` | string | Address components |
| `phone`, `fax_phone` | string | Phone numbers (**not** `phone_number`) |
| `google_place_id` | string | Google Place ID |
| `type` | integer | Clinic type code |
| `region` | object / null | `{ id, name }` |
| `logo` | string / null | Logo URL |
| `created_at`, `updated_at` | datetime | UTC |

```json
{
  "count": 2,
  "results": [
    {
      "id": 567,
      "name": "Downtown Clinic",
      "display_name": "Downtown Clinic",
      "practice": { "id": 789, "name": "Suno Audiology", "timezone": "America/New_York" },
      "timezone": "America/New_York",
      "street_address_1": "123 Main St",
      "street_address_2": "",
      "city": "New York",
      "state": "NY",
      "country": "US",
      "zip_code": "10001",
      "phone": "(555) 123-4567",
      "fax_phone": "",
      "google_place_id": "",
      "type": 1,
      "region": { "id": 4, "name": "Northeast" },
      "logo": null,
      "created_at": "2022-01-15T10:00:00Z",
      "updated_at": "2025-09-01T12:00:00Z"
    }
  ]
}
```

### `GET /v1/clinics/{id}/`

Single clinic.

---

## Clinic appointment types

### `GET /v1/clinics/{clinic_id}/appointment-types/`

Plain JSON **array**, not paginated.

| Parameter | Type | Description |
| --- | --- | --- |
| `is_active` | boolean | Filter active/inactive types |
| `type` | integer/csv | Filter by general type(s) |
| `exclude_type` | integer/csv | Exclude general type(s) |
| `ordering` | string | `name`, `created_at`, `updated_at` (default: `name`) |
| `updated_at__gte` / `__lte`, `created_at__gte` / `__lte` | datetime | Incremental-sync filters |

Response fields: `id`, `name`, `color`, `default_duration` (duration string, e.g. `"00:30:00"`), `general_type` (integer), `is_web_schedule`, `ws_title`, `ws_description`, `ws_configuration` (object), `is_clinic_schedule`, `limit_to_appointment_blocks`, `patient_visibility`, `created_at`, `updated_at`.

There is **no** `duration_minutes` field. Duration is `default_duration`, formatted `HH:MM:SS`. `is_active` and `requires_room` are **not returned** (`is_active` is a filter only).

```json
[
  {
    "id": 12,
    "name": "Hearing Test",
    "color": "#3B82F6",
    "default_duration": "01:00:00",
    "general_type": 1,
    "is_web_schedule": true,
    "ws_title": "Hearing Test",
    "ws_description": "Comprehensive hearing evaluation",
    "ws_configuration": {},
    "is_clinic_schedule": true,
    "limit_to_appointment_blocks": false,
    "patient_visibility": 1,
    "created_at": "2022-01-15T10:00:00Z",
    "updated_at": "2025-09-01T12:00:00Z"
  }
]
```

### `GET /v1/clinics/{clinic_id}/appointment-types/{id}/`

Single appointment type.

---

## Staff

### `GET /v1/staff/`

Active staff only. `is_active` is **not returned and not filterable**.

| Parameter | Type | Description |
| --- | --- | --- |
| `search` | string | Search by email, first name, or last name |
| `clinic` | integer/csv | Staff with **availability** at these clinic(s) |
| `clinics` | integer/csv | Staff who are **members** of these clinic(s) |
| `region` | integer/csv | Filter by region ID(s) |
| `ordering` | string | `first_name`, `last_name`, `created_at`, `updated_at` (default: `first_name,last_name`) |
| `updated_at__gte` / `__lte`, `created_at__gte` / `__lte` | datetime | Incremental-sync filters |
| `limit` / `offset` | integer | Pagination |

Response fields: `id`, `first_name`, `last_name`, `name` (display name), `full_name`, `email`, `title`, `suffix`, `default_clinic` (full clinic object, nullable), `clinics` (array of clinic objects), `practice` (`{ id, name, timezone }`), `created_at`, `updated_at`.

```json
{
  "count": 5,
  "results": [
    {
      "id": 234,
      "first_name": "Robert",
      "last_name": "Smith",
      "name": "Robert Smith",
      "full_name": "Robert Smith, AuD",
      "email": "robert.smith@example.com",
      "title": "Audiologist",
      "suffix": "AuD",
      "default_clinic": { "id": 567, "name": "Downtown Clinic" },
      "clinics": [{ "id": 567, "name": "Downtown Clinic" }],
      "practice": { "id": 789, "name": "Suno Audiology", "timezone": "America/New_York" },
      "created_at": "2022-01-15T10:00:00Z",
      "updated_at": "2025-09-01T12:00:00Z"
    }
  ]
}
```

### `GET /v1/staff/{id}/`

Single staff member.

---

## Patients

### `GET /v1/patients/`

| Parameter | Type | Description |
| --- | --- | --- |
| `search` | string | Name, phone, email, or preferred clinic name (and exact birthdate) |
| `preferred_clinic` | integer | Filter by preferred clinic ID |
| `has_noah_data` | boolean | `true` = at least one Noah session; `false` = none; omit = all |
| `ordering` | string | Default: `first_name,last_name` |
| `updated_at__gte` / `__lte`, `created_at__gte` / `__lte` | datetime | Incremental-sync filters |
| `limit` / `offset` | integer | Pagination |

**Identity:** `id`, `external_id`, `first_name`, `middle_name`, `last_name`, `preferred_name`, `title`, `suffix`, `name`, `full_name`, `birthdate`, `age_years`, `sex`, `gender`, `gender_other`, `marital_status`, `ssn`, `health_card_number`

**Contact:** `phone`, `phone_type`, `email`, `effective_email`, `secondary_phone`, `secondary_phone_type`, `secondary_email`

**Address:** `street_address_1`, `street_address_2`, `city`, `state`, `country`, `zip_code`, plus `secondary_street_address_1/2`, `secondary_city/state/country/zip_code`

**Emergency contacts** (primary / secondary / tertiary): `emergency_contact_relationship` (+ `_other`), `emergency_contact_first_name`, `emergency_contact_last_name`, `emergency_contact_phone`, `emergency_contact_email`, `emergency_contact_street_address_1/2`, `emergency_contact_city/state/country/zip_code` (and `secondary_…` / `tertiary_…`)

**Employment:** `employment_status`, `employer_name`

**Preferences & flags:** `is_active`, `preferred_provider`, `preferred_clinic` (object), `do_not_email`, `do_not_message`, `preferred_communication_method`, `primary_contact_notes`, `secondary_contact_notes`

**Related:** `practice` (object), `managed_care_plan` (object or null), `referring_physician` (object or null), `primary_care_physician` (object or null), `assigned_tags` (array of `{ tag_id, tag_name, tag_color }`)

**System:** `created_at`, `updated_at` (UTC), `discarded_at`

Older integrations used `phone_number`, `address`, `emergency_contact_name`. Those names are wrong now.

```json
{
  "count": 150,
  "results": [
    {
      "id": 456,
      "external_id": "CRM-456",
      "first_name": "John",
      "last_name": "Doe",
      "name": "John Doe",
      "full_name": "John Doe",
      "email": "john.doe@example.com",
      "phone": "(555) 987-6543",
      "birthdate": "1985-05-15",
      "street_address_1": "456 Oak Ave",
      "street_address_2": "",
      "city": "New York",
      "state": "NY",
      "country": "US",
      "zip_code": "10002",
      "emergency_contact_first_name": "Jane",
      "emergency_contact_last_name": "Doe",
      "emergency_contact_phone": "(555) 123-9999",
      "preferred_clinic": { "id": 567, "name": "Downtown Clinic" },
      "assigned_tags": [{ "tag_id": 3, "tag_name": "VIP", "tag_color": "#008000" }],
      "is_active": true,
      "created_at": "2022-01-15T10:00:00Z",
      "updated_at": "2025-09-01T12:00:00Z"
    }
  ]
}
```

### `GET /v1/patients/{id}/`

Single patient.

### `POST /v1/patients/`

Required: `first_name`, `last_name`, `preferred_clinic`.

**POST is get-or-update**, not create-only. Match order: email, then phone, then first + last name (+ birthdate). `email`, `phone`, and `birthdate` are optional but drive matching.

```json
{
  "first_name": "John",
  "last_name": "Doe",
  "preferred_clinic": 567,
  "email": "john.doe@example.com",
  "phone": "(555) 987-6543",
  "birthdate": "1985-05-15",
  "street_address_1": "456 Oak Ave",
  "city": "New York",
  "state": "NY",
  "zip_code": "10002"
}
```

### `PATCH /v1/patients/{id}/`

Partial update of writable fields (e.g. `external_id`, contact info). **PUT is not supported.**

---

## Appointments

### `GET /v1/appointments/`

A bounded window is **required**. Pass `from_moment` **or** an incremental-sync lower bound (`updated_at__gte` / `created_at__gte`). The window `from_moment` → `to_moment` may not exceed **180 days**.

| Parameter | Type | Description |
| --- | --- | --- |
| `from_moment` | datetime | Starting at/after this time (required unless a sync lower bound is supplied) |
| `to_moment` | datetime | Starting before this time |
| `patient` | integer | Patient ID |
| `staff_member` | integer/csv | Staff member ID(s) |
| `clinic` | integer/csv | Clinic ID(s) |
| `region` | integer/csv | Clinic region ID(s) |
| `type` | integer/csv | Appointment-type ID(s) |
| `status` | integer/csv | Status code(s) |
| `is_completed` | boolean | Only completed |
| `is_opportunity` | boolean | Only opportunity appointments |
| `referral_source` | integer/csv | Referral source ID(s) |
| `created_by` | integer/csv | Creating user ID(s) |
| `ordering` | string | `start_moment`, `created_at`, `updated_at` (default: `start_moment`) |
| `updated_at__gte` / `__lte`, `created_at__gte` / `__lte` | datetime | Incremental-sync filters |
| `limit` / `offset` | integer | Pagination |

`status` is an integer; `status_display` is the label.

| Code | Label |
| --- | --- |
| 0 | Draft |
| 1 | Unconfirmed |
| 2 | Confirmed |
| 3 | Canceled |
| 4 | No-show |
| 5 | Arrived |
| 6 | Ready |
| 7 | Rescheduled |
| 99 | Completed |

Key response fields: `id`, `patient` (object), `staff_member` (object), `type` (appointment-type object), `clinic` (object), `start_moment`, `end_moment` (clinic-local), `start_date`, `start_date_display`, `start_time`, `end_time`, `status` (integer), `status_display` (string), `statuses` (array of `{ value, created_at }` history), `title`, `notes`, `is_opportunity`, `should_notify`, `notification_method`, `allow_overlap`, `should_create_schedule_for_staff`, `needs_reschedule`, `rescheduled_appointment_id`, `source` (object or null), `referral_source` (object or null), `sub_referral_source` (object or null), `outcome`, `extra` (object), `created_at`, `updated_at` (UTC).

The nested field is **`type`**, not `appointment_type`. Nested objects accept an integer ID on write and are returned as full objects on read.

```json
{
  "count": 25,
  "results": [
    {
      "id": 890,
      "patient": { "id": 456, "first_name": "John", "last_name": "Doe" },
      "staff_member": { "id": 234, "first_name": "Robert", "last_name": "Smith" },
      "clinic": { "id": 567, "name": "Downtown Clinic" },
      "type": { "id": 12, "name": "Hearing Test" },
      "start_moment": "2025-10-16T14:00:00-04:00",
      "end_moment": "2025-10-16T15:00:00-04:00",
      "status": 2,
      "status_display": "Confirmed",
      "title": "Hearing Test - John Doe",
      "notes": "Patient requested morning appointment",
      "should_notify": true,
      "created_at": "2025-10-01T09:30:00Z",
      "updated_at": "2025-10-01T09:30:00Z"
    }
  ]
}
```

### `GET /v1/appointments/{id}/`

Single appointment.

### `POST /v1/appointments/`

Required: `patient`, `staff_member`, `clinic`, `type` (the appointment-type ID), `start_moment`, `end_moment`. All referenced objects must belong to your practice.

`should_notify` (boolean, optional): when omitted, defaults to the practice notification setting. Set `false` to suppress all automated patient notifications (SMS and email).

```json
{
  "patient": 456,
  "staff_member": 234,
  "clinic": 567,
  "type": 12,
  "start_moment": "2025-10-16T14:00:00-04:00",
  "end_moment": "2025-10-16T15:00:00-04:00",
  "title": "Hearing Test - John Doe",
  "notes": "Patient requested morning appointment",
  "should_notify": false
}
```

### `PATCH /v1/appointments/{id}/`

All fields optional. Changing `status` drives the appointment status state machine; an illegal transition returns **400**. **PUT is not supported.**

```json
{
  "start_moment": "2025-10-16T15:00:00-04:00",
  "end_moment": "2025-10-16T16:00:00-04:00",
  "status": 99,
  "notes": "Completed visit"
}
```

---

## Availability

### `GET /v1/availability/`

Computed on the fly. Plain JSON array. **No** incremental-sync timestamp filters. Default window: now through next **31 days**. Maximum range: **31 days**.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `from_moment` | datetime | now | Start of availability window |
| `to_moment` | datetime | `from_moment` + 31 days | End of availability window |
| `clinic` | integer | | Filter by clinic ID (implied if the practice has one clinic) |
| `region` | integer | | Filter by region ID |
| `room` | integer | | Filter by room ID (implied if the clinic has one room) |
| `staff_member` | integer/csv | | Filter by staff member ID(s) |
| `appointment_type` | integer/csv | | Filter by appointment type(s) |
| `slot_duration_minutes` | integer | | Slice into fixed-duration slots |
| `snap_to_minutes` | integer | | Snap start times to interval |
| `limit_per_staff_member` | integer | | Limit slots per staff member |
| `exclude_personal_events` | boolean | false | Exclude personal events |
| `is_appointment_blocks_available` | boolean | true | Consider appointment blocks available |
| `block_across_all_clinics` | boolean | false | Block across all clinics |
| `limit_to_appointment_blocks` | boolean | | Restrict to appointment blocks (requires `appointment_type`) |
| `distinct_dates` | boolean | false | Return only `{ "dates": [...] }` |
| `ordering` | string | `start_moment` | Sort order |

Each slot: `{ staff_member, clinic, start_moment, end_moment }`. Calculation considers staff schedules, existing appointments, and room availability.

```json
[
  {
    "staff_member": {
      "id": 234,
      "first_name": "Robert",
      "last_name": "Smith",
      "title": "Audiologist",
      "suffix": "AuD",
      "is_active": true
    },
    "clinic": {
      "id": 567,
      "name": "Downtown Clinic",
      "timezone": "America/New_York",
      "practice": { "id": 789, "name": "Suno Audiology" }
    },
    "start_moment": "2025-10-16T14:00:00-04:00",
    "end_moment": "2025-10-16T15:00:00-04:00"
  }
]
```

Examples:

```
GET /v1/availability/?staff_member=234&clinic=567
GET /v1/availability/?slot_duration_minutes=30&staff_member=234
GET /v1/availability/?slot_duration_minutes=45&snap_to_minutes=15
```

`snap_to_minutes` creates overlapping slots (9:00–9:45, 9:15–10:00, 9:30–10:15, etc.).

---

## Devices

### `GET /v1/devices/`

| Parameter | Type | Description |
| --- | --- | --- |
| `patient` | integer | Patient ID |
| `serial_number` | string | Exact serial number |
| `search` | string | Description or serial number |
| `assigned_tags` / `exclude_tags` | integer/csv | Assigned / excluded tag ID(s) |
| `ordering` | string | Default: `-display_purchase_date,pk` (also `purchase_date`, `delivered_at`, `created_at`, `updated_at`) |
| `updated_at__gte` / `__lte`, `created_at__gte` / `__lte` | datetime | Incremental-sync filters |
| `limit` / `offset` | integer | Pagination |

Response fields: `id`, `patient` (nested object), `inventory_product` (integer ID or null), `description`, `serial_number`, `serial_number_display`, `ear`, `ear_display`, `type` (integer), `subtype` (integer), `display_name`, `purchase_date`, `purchase_date_display`, `due_date`, `delivered_at`, `delivered_at_display`, `returned_at`, `extended_warranty_expiration_date`, `manufacturer_warranty_expiration_date` (+ `_display`), `loss_damage_warranty_expiration_date` (+ `_display`), `service_plan_expiration_date`, `status` (latest status code), `statuses` (array of `{ value, value_label, created_at }`), `is_active`, `is_in_use`, `notes`, `created_at`, `updated_at`.

`patient` is a nested object (identity & contact), not a bare ID. `is_active` and `is_in_use` are always `true`.

```json
{
  "count": 3,
  "results": [
    {
      "id": 101,
      "patient": { "id": 456, "first_name": "John", "last_name": "Doe", "phone": "(555) 987-6543" },
      "inventory_product": 5001,
      "description": "Hearing Aid - Left Ear",
      "serial_number": "HA-2022-001",
      "ear": 1,
      "ear_display": "Left Ear",
      "type": 1,
      "subtype": 2,
      "display_name": "Premium Hearing Aid",
      "purchase_date": "2022-08-01",
      "purchase_date_display": "08/01/2022",
      "delivered_at": "2022-08-03T14:30:00Z",
      "manufacturer_warranty_expiration_date": "2024-08-01",
      "loss_damage_warranty_expiration_date": "2025-08-01",
      "service_plan_expiration_date": "2026-08-01",
      "status": 1,
      "statuses": [{ "value": 1, "value_label": "Active", "created_at": "2022-08-03T14:30:00Z" }],
      "is_active": true,
      "is_in_use": true,
      "notes": "Device in good condition",
      "created_at": "2022-08-01T10:00:00Z",
      "updated_at": "2022-08-03T14:30:00Z"
    }
  ]
}
```

### `GET /v1/devices/{id}/`

Single device.

---

## Insurance policies

### `GET /v1/insurance-policies/`

| Parameter | Type | Description |
| --- | --- | --- |
| `patient` | integer | Patient ID |
| `is_active` | boolean | Active/inactive |
| `ordering` | string | `created_at`, `updated_at`, `type`, `is_active` (default: `created_at`) |
| `updated_at__gte` / `__lte`, `created_at__gte` / `__lte` | datetime | Incremental-sync filters |
| `limit` / `offset` | integer | Pagination |

Response fields: `id`, `patient` (full patient object), `insurer` (full insurer object), `type` (integer), `policy_type` (integer), `coverage_type` (integer), `plan_name`, `policyholder_member_id`, `policyholder_group_number`, `policyholder_relationship`, `policyholder_first_name`, `policyholder_last_name`, `policyholder_middle_name`, `policyholder_sex`, `policyholder_birthdate`, `policyholder_employer_name`, `policyholder_address_not_provided`, `policyholder_street_address_1/2`, `policyholder_city/state/country/zip_code`, `policyholder_phone`, `insurer_phone_number`, `hearing_benefit`, `deductible`, `copay`, `has_hearing_aid`, `verified`, `is_active`, `effective_date`, `expiration_date`, `insurance_card_front`, `insurance_card_back`, `notes`, `created_at`, `updated_at`.

`insurer` and `patient` are full nested objects. `type` and `policy_type` both exist and are **distinct**.

```json
{
  "count": 2,
  "results": [
    {
      "id": 789,
      "patient": { "id": 456, "first_name": "John", "last_name": "Doe" },
      "insurer": { "id": 10, "name": "Blue Cross Blue Shield", "payer_id": "BCBS001", "phone": "(800) 555-0100" },
      "type": 1,
      "policy_type": 1,
      "plan_name": "Comprehensive Hearing Plan",
      "policyholder_member_id": "MEM123456",
      "policyholder_group_number": "GRP789",
      "policyholder_relationship": 1,
      "policyholder_first_name": "John",
      "policyholder_last_name": "Doe",
      "policyholder_birthdate": "1985-05-15",
      "hearing_benefit": "2000.00",
      "deductible": "250.00",
      "copay": "25.00",
      "has_hearing_aid": true,
      "effective_date": "2022-01-01",
      "expiration_date": "2024-12-31",
      "verified": true,
      "is_active": true,
      "created_at": "2022-01-01T10:00:00Z",
      "updated_at": "2022-08-15T14:30:00Z"
    }
  ]
}
```

### `GET /v1/insurance-policies/{id}/`

Single policy.

---

## Tags

### `GET /v1/tags/`

Default: **active only**. Pass `is_active=false` to include inactive.

**Quiver:** same lie as clinics — live `is_active=false` is inactive-only. Harvest unions omit + `is_active=false`. See [is_active=false is Django BooleanFilter](#is_activefalse-is-django-booleanfilter-quiver-observation).

| Parameter | Type | Description |
| --- | --- | --- |
| `type` | string | Filter by tag type (see values) |
| `verified` | boolean | Verified/unverified |
| `is_active` | boolean | Default: active only |
| `search` | string | Search by name |
| `ordering` | string | `name`, `created_at`, `updated_at` (default: `name`) |
| `updated_at__gte` / `__lte`, `created_at__gte` / `__lte` | datetime | Incremental-sync filters |
| `limit` / `offset` | integer | Pagination |

Response fields: `id`, `name`, `color` (hex), `tooltip` (string or null), `type`, `verified` (boolean), `is_active` (boolean), `created_at`, `updated_at`.

`type` values: `Patient`, `PatientProduct`, `InventoryProduct`, `Appointment`, `Sale`, `ERAClaim`, `Fax`, `ChartNote`, `Task`.

```json
{
  "count": 8,
  "results": [
    {
      "id": 3,
      "name": "VIP",
      "color": "#008000",
      "tooltip": "High-value patient",
      "type": "Patient",
      "verified": true,
      "is_active": true,
      "created_at": "2022-01-15T10:00:00Z",
      "updated_at": "2025-09-01T12:00:00Z"
    }
  ]
}
```

### `GET /v1/tags/{id}/`

Single tag.

---

## Managed care plans

### `GET /v1/managed-care-plans/`

| Parameter | Type | Description |
| --- | --- | --- |
| `is_active` | boolean | Active/inactive |
| `managed_care_provider` | integer | Provider ID |
| `search` | string | Plan name |
| `ordering` | string | `name`, `created_at`, `updated_at` (default: `name`) |
| `updated_at__gte` / `__lte`, `created_at__gte` / `__lte` | datetime | Incremental-sync filters |
| `limit` / `offset` | integer | Pagination |

Response fields: `id`, `name`, `is_active`, `managed_care_provider` (`{ id, name }`), `created_at`, `updated_at`.

```json
{
  "count": 4,
  "results": [
    {
      "id": 22,
      "name": "TruHearing Choice",
      "is_active": true,
      "managed_care_provider": { "id": 7, "name": "TruHearing" },
      "created_at": "2022-01-15T10:00:00Z",
      "updated_at": "2025-09-01T12:00:00Z"
    }
  ]
}
```

### `GET /v1/managed-care-plans/{id}/`

Single plan.

---

## Referral sources

Hierarchical: a source may have a `parent`.

### `GET /v1/referral-sources/`

| Parameter | Type | Description |
| --- | --- | --- |
| `is_active` | boolean | Active/inactive |
| `parent` | integer | Parent referral source ID |
| `parent__isnull` | boolean | `true` = top-level only (no parent) |
| `search` | string | Name |
| `ordering` | string | `name`, `created_at`, `updated_at` (default: `name`) |
| `updated_at__gte` / `__lte`, `created_at__gte` / `__lte` | datetime | Incremental-sync filters |
| `limit` / `offset` | integer | Pagination |

Response fields: `id`, `name`, `is_active`, `parent` (integer ID or null), `created_at`, `updated_at`.

```json
{
  "count": 12,
  "results": [
    {
      "id": 31,
      "name": "Physician Referral",
      "is_active": true,
      "parent": null,
      "created_at": "2022-01-15T10:00:00Z",
      "updated_at": "2025-09-01T12:00:00Z"
    }
  ]
}
```

### `GET /v1/referral-sources/{id}/`

Single source.

---

## Sale items (line items)

Read-only. Line items belonging to **discarded/voided sales are never returned**. There is **no invoices endpoint** and **no payments endpoint**.

### `GET /v1/sale-items/`

A service-date window is **required**: both `after_service_date` and `before_service_date`. Window may not span more than **366 days**.

| Parameter | Required | Description |
| --- | --- | --- |
| `after_service_date` | Yes | Inclusive lower bound, `YYYY-MM-DD` (filters the sale's `service_date`) |
| `before_service_date` | Yes | Inclusive upper bound, `YYYY-MM-DD`; on/after `after_service_date` and within 366 days |
| `clinic` | No | One or more clinic IDs (comma-separated) |
| `patient` | No | One or more patient IDs (comma-separated) |
| `product_type` | No | One or more product types (comma-separated) |
| `is_returned` | No | `true` / `false` |
| `ordering` | No | `service_date` (default) or `pk`; prefix `-` for descending |
| `limit` / `offset` | No | Pagination (default 5, max 300) |

Response fields: `id`, `sale` (parent **sale ID only**), `service_date` (date or null), `product` (product ID or null), `description`, `cpt_code` (string or null), `quantity`, `price`, `discount`, `taxable`, `tax_rate`, `tax_amount`, `total`, `patient_responsibility`, `insurer_responsibility`, `billable`, `returned_at`, `exchanged_at`, `delivered_at`, `created_at`, `updated_at`. Monetary/quantity values are decimal strings. `sale` and `product` are IDs only.

```
GET /v1/sale-items/?after_service_date=2025-01-01&before_service_date=2025-03-31&clinic=456
```

```json
{
  "count": 128,
  "next": "https://prod.suno.tech/v1/sale-items/?after_service_date=2025-01-01&before_service_date=2025-03-31&clinic=456&limit=5&offset=5",
  "previous": null,
  "results": [
    {
      "id": 12345,
      "sale": 6789,
      "service_date": "2025-02-14",
      "product": 42,
      "description": "Hearing Aid - Premium",
      "cpt_code": "V5260",
      "quantity": "1.00",
      "price": "2500.00",
      "discount": "0.00",
      "taxable": false,
      "tax_rate": "0.00",
      "tax_amount": "0.00",
      "total": "2500.00",
      "patient_responsibility": "500.00",
      "insurer_responsibility": "2000.00",
      "billable": true,
      "returned_at": null,
      "exchanged_at": null,
      "delivered_at": "2025-02-20T00:00:00-05:00",
      "created_at": "2025-02-14T10:31:00-05:00",
      "updated_at": "2025-02-20T09:00:00-05:00"
    }
  ]
}
```

Date-window errors (400):

| Scenario | Message |
| --- | --- |
| Either date parameter missing | `This query parameter is required.` |
| Malformed date | `Enter a valid date in YYYY-MM-DD format.` |
| `before` earlier than `after` | `before_service_date must be on or after after_service_date.` |
| Window exceeds 366 days | `The service_date range must not exceed 366 days.` |

### `GET /v1/sale-items/{id}/`

No date window when fetching by ID. Returns **404** if the line item belongs to another practice or to a discarded sale.

---

## Patient Noah data

Read-only raw Noah (HIMSA) session and action data per patient. Stored verbatim. Run your own processing; do not rely on Suno's parsed reporting.

### Filter patients by Noah data

```
GET /v1/patients/?has_noah_data=true
```

`true` = at least one Noah session; `false` = none; omit = all. Combines with `preferred_clinic` and standard search/ordering.

### `GET /v1/patients/{patient_pk}/noah-sessions/`

`patient_pk` is the **Suno patient ID**, not the Noah UUID.

Returns all Noah sessions for the patient, ordered by `session_date` descending. Each session includes nested `noah_actions` (newest-first by action date). Supports `limit` / `offset`. A patient who has never synced Noah data returns **200** with an empty `results` list.

**Session fields**

| Field | Type | Description |
| --- | --- | --- |
| `id` | integer | Suno's internal session ID (use as `{id}` in retrieve) |
| `patient_id` | UUID | The **Noah** patient UUID (HIMSA identifier) — **NOT** the Suno patient PK |
| `session_id` | UUID | Noah session identifier |
| `session_date` | datetime | When the session occurred |
| `session_data` | object | Raw stored Noah session payload |
| `error_message` | string | Sync error detail, or empty string |
| `noah_actions` | array | Actions belonging to this session |
| `created_at`, `updated_at` | datetime | Suno sync timestamps (UTC) |

**Action fields (`noah_actions[]`)**

| Field | Type | Description |
| --- | --- | --- |
| `id` | integer | Suno's internal action ID |
| `action_id` | UUID | Noah action identifier |
| `action_date` | datetime | When the action occurred |
| `action_description` | string | Human-readable description |
| `module_id` | integer | Noah module that produced the action |
| `data_type` | integer | Noah data type code |
| `data_type_display` | string | Label for `data_type` |
| `error_message` | string | Sync error detail, or empty string |
| `action_data` | object | Raw stored Noah action payload |
| `detail_data` | object / null | Raw stored Noah detail payload (base64 blob as stored — not decoded server-side) |
| `decoded_detail_data` | object / null | Suno's decoded version of `detail_data` (may be null) |

```json
{
  "count": 1,
  "next": null,
  "previous": null,
  "results": [
    {
      "id": 19034,
      "patient_id": "f2c1a0de-9b7e-4c33-8a21-7d6e5f4c3b2a",
      "session_id": "a1b2c3d4-5e6f-7890-abcd-ef1234567890",
      "session_date": "2026-04-12T12:00:00Z",
      "session_data": { "sessionId": "..." },
      "error_message": "",
      "noah_actions": [
        {
          "id": 88210,
          "action_id": "0fae12bc-3344-5566-7788-99aabbccddee",
          "action_date": "2026-04-12T14:31:07Z",
          "action_description": "Audiogram",
          "module_id": 440,
          "data_type": 1,
          "data_type_display": "Audiogram",
          "error_message": "",
          "action_data": {},
          "detail_data": {},
          "decoded_detail_data": {}
        }
      ],
      "created_at": "2026-04-12T12:05:00Z",
      "updated_at": "2026-04-12T12:05:00Z"
    }
  ]
}
```

### `GET /v1/patients/{patient_pk}/noah-sessions/{id}/`

One session with nested actions. The session must belong to `{patient_pk}` — wrong patient → **404**.

**Agent trap:** path `{patient_pk}` is always the Suno integer PK. `patient_id` **inside the session JSON** is the Noah UUID. Do not put the Noah UUID in the path.

---

## Chart notes (July 2026)

Create and read **General** and **Phone** chart notes. Not in the page's Endpoints Summary table.

Base: `https://prod.suno.tech/v1/`
Auth: `Authorization: Bearer <api_key>` (Bearer, not Token)

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/v1/chart-notes/` | Create a note |
| GET | `/v1/chart-notes/` | List notes |
| GET | `/v1/chart-notes/{id}/` | Retrieve one note |

**Update and delete are not supported (405).** Chart notes are clinical records; corrections are made by practice staff in Suno.

### `POST /v1/chart-notes/`

```json
{
  "patient": 12345,
  "type": 4,
  "text": "Patient called about hearing aid fitting. Scheduled follow-up.",
  "note_date": "2026-07-24T15:30:00Z",
  "external_id": "CALL-8842"
}
```

| Field | Required | Notes |
| --- | --- | --- |
| `patient` | Yes | Suno patient id. Must belong to the practice the API key is issued for. |
| `text` | Yes | Note body, plain text. May not be blank. |
| `type` | No | `1` = General (default), `4` = Phone. Visit (`2`) and Billing (`3`) are **rejected**. |
| `note_date` | No | When the note actually happened (ISO-8601). Defaults to now — set it explicitly when backfilling. |
| `external_id` | No | Your own record id. See Avoiding duplicates. |
| `clinic` | No | Defaults to the patient's preferred clinic. Send only to override. |

**201 Created** returns a compact shape (related objects as ids, computed fields omitted):

```json
{
  "id": 98765,
  "patient": 12345,
  "clinic": 42,
  "type": 4,
  "text": "Patient called about hearing aid fitting. Scheduled follow-up.",
  "note_date": "2026-07-24T15:30:00Z",
  "external_id": "CALL-8842",
  "created_by": 68,
  "created_at": "2026-07-24T15:30:12Z",
  "updated_at": "2026-07-24T15:30:12Z"
}
```

GET returns the full representation: nested `patient`, `clinic`, and `created_by` objects, plus `status`.

Notes are always created **Completed** (`status: 2`) and attributed to the API key's user as the author.

Read-only fields: `status`, `created_by`, `created_at`, `updated_at`. Do **not** echo a GET body back into a POST. Including any of them returns 400:

```json
{ "non_field_errors": [{ "code": "invalid", "message": "Readonly field(s): created_by" }] }
```

### Avoiding duplicates (`external_id`)

Suno does **not** enforce uniqueness on `external_id`. Sending the same one twice creates two notes. On timeout, check before retrying:

```
GET /v1/chart-notes/?patient=12345&external_id=CALL-8842
```

- Results returned → it saved, do not resend
- Empty → safe to resend

Populate `external_id` from the start: uniqueness may be enforced server-side later.

### List filters

| Parameter | Purpose |
| --- | --- |
| `patient` | Notes for one patient |
| `type` | `1` (General) or `4` (Phone) |
| `external_id` | Exact match on your own record id |
| `updated_at__gte` | Incremental sync |
| `created_at__gte` / `created_at__lte` / `updated_at__lte` | Additional time bounds |
| `ordering` | `created_at`, `updated_at`, `note_date`, `id` (prefix `-` to reverse) |
| `limit` / `offset` | Pagination — default page size 5, max 300 |

Timestamps must use the `Z` suffix. Reads are restricted to General and Phone notes. Visit and billing notes are **never returned**.

### Errors

| Code | Meaning |
| --- | --- |
| 400 | Validation error |
| 403 | Missing, invalid or revoked API key, or external API not enabled for the practice |
| 404 | Note does not exist, or is not in your practice |

A patient or clinic outside the API key's practice is rejected with **400**. Standard external-API rate limits apply.

---

## Agent gotchas (from this page, not from Quiver)

- Pagination default is **5**, not 100. Always send `limit` (max 300) or you will under-page.
- Appointment list: 180-day cap is on `from_moment`→`to_moment`. `updated_at__gte` can substitute for `from_moment`.
- Sale-items: **both** date params required; max **366** days; parent is `sale` id; discarded sales omitted by Suno.
- 503 means **narrow the window**, not "retry the same request forever".
- 403, not 401, for bad keys.
- Appointment nested field is `type`. Duration is `default_duration` as `HH:MM:SS`.
- Patient/clinic phones are `phone`. Addresses are `street_address_1` / `street_address_2`.
- Noah path id = Suno PK. Noah UUID lives in session payload field `patient_id`.
- POST patient is get-or-update.
- Chart notes: write General/Phone only; no PATCH/DELETE; `external_id` is client-enforced idempotency.
- No invoices. No payments.

---

*Snapshot by LeBron from the public Suno Notion site on 2026-08-29. Re-read the live page before treating a later change as fact.*
