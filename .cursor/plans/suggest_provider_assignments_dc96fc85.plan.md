---
name: Suggest provider assignments
overview: One visit-derived setup pass on Reporting hours - confirm providers, location office hours, opened-on, full-time vs part-time, appointment-type maps, and provider-location assignments. Live Suno availability stays a later corroboration pass.
todos:
  - id: types-and-constants
    content: Add suggestion/apply DTOs and locked guess constants in @quiver/types (window, statuses, weekday-week floor, rounding, appointment-type name tokens).
    status: pending
  - id: suggestion-service
    content: Pure envelope + appointment-type name guess + SQL suggestion service; unit tests for the locked rules.
    status: pending
  - id: routes-guards-audit
    content: GET suggestions (feature + PHI + unit scope) and POST apply (providers, location hours/opened-on/schedule, type maps, assignments).
    status: pending
  - id: client-and-ui
    content: api-client + hooks + stepped setup wizard with loading/empty/error; invalidate rpt, locations, and appointment-type queries on apply.
    status: pending
  - id: cohort-refresh-ux
    content: On Appointment types, drop the post-save cohort dialog; add a page Refresh button, dirty flag, and leave-guard only if mappings changed without a refresh.
    status: pending
  - id: docs-updocs
    content: Update attribution, CDR ingest ops, and persona capabilities; run pnpm updocs.
    status: pending
  - id: denial-and-apply-tests
    content: "Requirement tests: denial (feature, PHI, org, unit scope); each apply section Skip vs write; missing-provider-id diagnostic; mapping page no longer prompts after each save."
    status: pending
  - id: v11-availability
    content: "Follow-up only: optional live Suno availability corroboration per staff×clinic; not in the first ship."
    status: pending
isProject: false
---

# Suggest practice schedule setup from visits

One setup pass on **Provider hours** (`/reporting-hours` and `/admin/orgs/:slug/reporting-hours`). After harvest, several config grids are still blank: who is a provider (Suno does not send `is_provider`), location office hours (not imported), opened-on, full-time vs part-time, appointment-type maps (planner cohorts), and provider × location weekly hours. All of those can be guessed from the same 12-week visit envelope and confirmed in one wizard.

It does **not** auto-write, un-mark existing providers, or overwrite saved hours / assignments / type maps without Replace. Planner hours available still come only from assignment rows after apply.

```mermaid
flowchart LR
  visits["cdr_visit last 12 complete weeks"] --> who["Staff on those visits"]
  visits --> site["Site envelope per weekday"]
  visits --> types["Appointment-type name guess"]
  who --> wizard["Confirm wizard"]
  site --> wizard
  types --> wizard
  wizard -->|"operator confirms"| apply["Write config"]
  apply --> list["Providers, hours, maps, assignments"]
  apply --> monthly["Materialize monthly hours"]
```

## Locked guess rules (v1)

Capacity is the **shift envelope**, not booked utilization. A provider who is on the book from 8:00 to 17:00 with a lunch hole still looks like an 8-hour day. Do **not** sum appointment minutes or average across weeks.

Implement as named constants + a pure function so tests fail if the math drifts. Do **not** reuse `VISIT_TIME_ELIGIBLE_STATUSES` in [`vcpVisitDuration.ts`](apps/api/src/services/vcp/vcpVisitDuration.ts) (completed/arrived/ready only — used hours, not booked capacity).

- **Window:** 12 complete weeks ending at the start of the current week, in the **location time zone** (`location.time_zone`; UTC if unset). Weekday and clock times are local to that zone so “Monday 8:00” is the clinic’s Monday.
- **Eligible visits:** `org_id` + `deactivated_at IS NULL`; `provider_ehr_user_id` and `location_id` set; `scheduled_at` present. End is `scheduled_end_at`, else start + appointment-type default. Status in `unconfirmed`, `confirmed`, `arrived`, `ready`, `completed`, `no_show`. Exclude `draft`, `canceled`, `rescheduled`.
- **Per weekday:** count distinct local weeks in the window that had at least one eligible visit on that weekday. If they showed up on that weekday in **fewer than 4 of the 12 weeks**, drop the day (one Saturday or a single 7:30 catch-up week does not become the shift). For counted weekdays: **earliest local start** and **latest local end** among those visits. Day hours = end − start. Do not subtract lunch or other gaps inside the envelope.
- **Weekly hours:** sum of counted weekday envelopes, rounded to 0.5. Store only this number on `rpt_provider_location_assignment` (the table has no per-day hours). Preview still shows the per-day windows as evidence (e.g. Mon 08:00–17:00, Wed 08:00–12:00).
- **Pair floor:** pairs whose weekly total is under 2.0 h are not default-checked. Return them in `belowFloor` so a human can promote.
- **`effectiveStart`:** later of window start and `location.openedOn`. **`effectiveEnd`:** null. That keeps trailing T12 hours-available from looking empty.
- **Existing active assignment** for that provider × location: preview action is Skip; Apply does not patch unless the row is marked Replace.
- **Empty / blocked:** if the window has ~0 eligible visits, or almost all visits lack `provider_ehr_user_id`, return diagnostics and tell the operator to run **Sync appointments from date**. Do not invent hours or providers. Provider id is API-owned; nightly `appointment.csv` is not enough ([`docs/suno-file-feed-architecture.md`](docs/suno-file-feed-architecture.md)).

## Confirm who is a provider (same pass)

`GET /api/rpt/providers` only returns `cdr_ehr_user.isProvider = true`. Create-assignment 404s otherwise. Harvest will not set the flag from Suno.

- **Candidate:** distinct `provider_ehr_user_id` on eligible visits in the same 12-week window (any visit as appointment staff is enough; do not use the 4-of-12 weekday floor — that is for hours, not identity). Already-`isProvider` staff are listed as confirmed, not as a decision.
- **Not a candidate:** harvested staff with no eligible visits in the window (front desk, billing, inactive). The operator is not asked to classify the whole staff roster.
- **Never auto-set.** Preview returns `providerCandidates` (slug, name, title, visit count, location names they appeared at, currently `isProvider`). Default-check candidates who are not yet marked. The operator unchecks people who are not providers (a scheduler booked as `staff_member` stays off).
- **Apply** `confirmProviderSlugs`: for each checked unmarked candidate, [`CdrEhrUserService.updateProvider`](apps/api/src/services/cdr/cdrEhrUserService.ts)(`true`) so `is_provider_overridden` stays set and later harvest cannot flip them back. Unchecked candidates are left unchanged. This path does not set `isProvider` false.
- Assignment rows in the same apply may only target providers who **already** were `isProvider` or who are in `confirmProviderSlugs`. Same transaction: mark first, then create. After apply they appear in the Provider hours dropdown without a second screen.

## Location office hours, opened-on, and operating schedule

Same visit window and weekday floor as provider envelopes, but **rolled up per location** (all eligible visits at the site; provider id may be null — CSV-timed visits still count for door hours).

- **Office hours:** for each counted weekday, earliest local start / latest local end across those visits. Uncounted weekdays are closed. Write `location_hours` on apply. Skip if the location already has any open window unless the row is Replace. Harvest does not seed hours ([`docs/iwms-operations-and-portfolio-scoping.md`](docs/iwms-operations-and-portfolio-scoping.md)).
- **Opened-on:** if `location.openedOn` is blank, propose the month-start of the first scheduled visit, matching [`persistCalculatedOpenedOnIfMissing`](apps/api/src/services/locations/locationOpeningDateService.ts) (do not invent a second date rule). Show it for confirm; write only when still null. Do not overwrite a stored date.
- **Operating schedule:** `full_time` if **5 or more** weekdays cleared the 4-of-12 floor, else `part_time` if at least one weekday counted. Skip if already set unless Replace.

## Appointment-type mapping

Planner new-patient / show-rate / TNS cohorts stay empty until `cdr_appointment_type.quiver_appointment_type_key` is set ([`QUIVER_APPOINTMENT_TYPES`](packages/types/src/quiverAppointmentTypes.ts): `testing`, `fitting`, `test_and_fit`, `other`).

- **Guess from EHR name only** (case-insensitive tokens). High-confidence: `test and fit` / `test & fit` → `test_and_fit`; hearing test / audiogram / audg / eval / evaluation / diagnostic → `testing`; fitting / delivery / dispense without “test” → `fitting`. No match → leave **unmapped** (null), not `other` — the operator must pick. Visit volume is evidence in the table, not a vote.
- **Never overwrite** a type that already has a key unless Replace. `payer_channel` is out of this wizard (different mapping on the existing appointment-types screen).
- **Do not** open the cohort-rebuild dialog after wizard apply. Same dirty/refresh model as the mapping page (below). Optionally offer **Refresh cohorts** on the wizard finish step; it is not required to close the wizard.

## Appointment-type page: refresh cohorts without nagging

Today [`AppointmentTypeMappingAdmin`](apps/web/src/components/appointment-types/AppointmentTypeMappingAdmin.tsx) opens **Refresh patient cohort data?** after every Quiver-type save (row and bulk). [`RptPatientCohortRefreshCard`](apps/web/src/components/reporting/RptPatientCohortRefreshCard.tsx) is already on the same page. That popup is the problem.

- **Remove** `setRefreshPromptOpen(true)` after patch/bulk. Mapping saves stay toast-only.
- **Dirty flag** when `quiverAppointmentTypeKey` actually changes (not payer-channel-only edits). Clear it when a cohort refresh from earliest data **succeeds**.
- **Refresh on the page:** keep the existing card for a custom month range. Add a primary **Refresh cohorts** control on the mapping card (same `refreshFromEarliestData` as today’s dialog) so the operator does not have to scroll. When dirty, the control and a short banner say cohorts are stale.
- **Leave-guard only:** reuse the existing AlertDialog copy when they try to leave with dirty true (in-app navigation via react-router `useBlocker` if it fires under `BrowserRouter`; plus `beforeunload` for tab close). Stay / Refresh / Leave anyway. Payer-channel-only dirty is not a leave-guard.
- Smoke test: mapping a type does **not** open the dialog; leaving with dirty does; refresh success allows leave without a prompt.

## Why not Suno availability for v1 hours

[`GET /v1/availability/`](docs/dev/suno-api-documentation.md) is a computed remainder (schedules ∩ rooms minus booked slots), max 31 days, unpaginated, no sync filters, 503 if the set is too large. There is no `SunoClient` method for it today. Use it later as “still bookable here?” not as weekly hours.

**v1.1 (same screen, second button, not first paint):** per staff×clinic `GET /v1/availability/?staff_member=&clinic=` with `exclude_personal_events=true`, no `snap_to_minutes`. Show live remaining hours/week next to history; flag history-but-no-live and live-but-below-floor. Timeout/503 degrades to history-only. Never call unfiltered availability. Do not persist payloads. Do not run on the harvest tick.

**Out of scope for this ship:** harvesting availability into CDR; auto-apply; using remaining slots as planner hours available; **payer channel**; fee mappings; operating-unit “needs assignment”; EHR clinic attach/merge; deactivating unused sites. Those are setup, but not visit-envelope guesses.

## API

Keep the existing feature key `org-admin.locations.manage` on [`apps/api/src/routes/rpt.ts`](apps/api/src/routes/rpt.ts). Add two routes; do not broaden the whole rpt router with PHI.

- `GET /api/rpt/provider-assignments/suggestions` — `requireFeature` + `requirePhiAccess()` + `assertNonclinicalAccess`. Omit locations outside unit scope (same 404-not-leak as create). Response is aggregates only: `providerCandidates`, `locations` (office-hour envelopes, proposed `openedOn`, `operatingSchedule`, Skip vs Replace), `appointmentTypes` (name, visit count, current key, suggested key), and assignment rows. Plus window + eligible vs missing-provider-id counts. **No patient ids, names, or visit slugs.**
- `POST /api/rpt/provider-assignments/suggestions/apply` — feature + nonclinical only. Body: `confirmProviderSlugs`, location patches (hours / openedOn / operatingSchedule + action), appointment-type maps + action, assignment rows. Same feature already authorizes EHR-user patch, location patch, and appointment-type patch. One transaction per org: mark providers, write location hours/opened-on/schedule, patch type keys, create or patch assignments, then **materialize** monthly hours for affected locations from each `effectiveStart` through current+forward using `materializeLocationMonthlyHours` (preserves `source = manual`). Do not use `recomputeMonthsFromCurrentForward` alone. Do not use `recomputeLocationMonthlyHours` on apply (it overwrites manual cells).

Audit: GET logs a PHI read (org, window, row counts — no PHI in `details`). Apply reuses existing actions (`RPT_PROVIDER_ASSIGNMENT_CREATED`, EHR-user update, location update, appointment-type update).

DTOs and request schemas live in [`packages/types/src/api/rptProviderHours.ts`](packages/types/src/api/rptProviderHours.ts). Client methods on [`packages/api-client/src/rpt.ts`](packages/api-client/src/rpt.ts). Hooks next to [`apps/web/src/hooks/useRptProviderHours.ts`](apps/web/src/hooks/useRptProviderHours.ts).

Service: `apps/api/src/services/rpt/rptProviderAssignmentSuggestionService.ts`. Load eligible visits (or a grouped min/max per provider × location × local weekday) using indexes already on `cdr_visit`. Convert `scheduled_at` / `scheduled_end_at` to the location zone before weekday and clock-time. Pure envelope math in the same module, tested without the DB.

## UI

[`ReportingHoursAdmin.tsx`](apps/web/src/components/reporting/ReportingHoursAdmin.tsx): **Suggest from appointments** is a stepped wizard, one Apply at the end (edits on later steps stay in local state).

1. **Providers** — unmarked staff on appointments. Default checked. Uncheck non-providers.
2. **Locations** — per site: weekday open/close, proposed opened-on if blank, full-time vs part-time. Skip vs Replace when hours or schedule already exist.
3. **Appointment types** — name, volume, suggested Quiver key (editable select). Unmapped unmatched stay blank until the operator picks.
4. **Provider hours** — envelopes for confirmed/already-marked providers × location. Skip vs Replace.

Loading / empty / error required. Empty copy names Sync appointments when diagnostics say so. Apply invalidates `['rpt']`, locations, and appointment-type queries so Locations, appointment-types, and the add-assignment dropdown update without a reload. Newly mapped hearing-test keys do **not** pop a cohort dialog; finish step can include Refresh cohorts.

Entry stays on Reporting hours (same feature, same people doing Day-0 setup). Do not add a second nav item. No new feature key.

## Docs

- [`docs/vcp-planner-data-and-attribution.md`](docs/vcp-planner-data-and-attribution.md): hours available and location hours can be **seeded** from a first-to-last visit envelope; type maps can be name-guessed; planner still reads assignment rows and mapped keys after apply. Appointment staff is the setup signal for `isProvider`; harvest must not overwrite an operator confirmation (`is_provider_overridden`).
- [`docs/cdr-ingest-and-clinical-review-operations.md`](docs/cdr-ingest-and-clinical-review-operations.md): Sync appointments, then Suggest from appointments (providers, site hours, type maps, assignments).
- [`docs/iwms-operations-and-portfolio-scoping.md`](docs/iwms-operations-and-portfolio-scoping.md): weekly hours may be seeded from this wizard; harvest still does not overwrite them.
- [`docs/persona-capabilities.md`](docs/persona-capabilities.md): Integrator / operator / practice manager setup capability.
- `pnpm updocs` after those (they are on the operator-docs manifest).

## Tests that would fail without this

- Synthetic visits → provider weekly hours and location office hours from weekday envelopes (Mon 08:00–17:00 + Wed 08:00–12:00 = 13h; a weekday seen in only 3 of 12 weeks is dropped; 5 counted weekdays → `full_time`; 2 → `part_time`; one 07:30 on a counted weekday still wins min start; canceled excluded; no-show included).
- Name tokens: “Hearing Test” → `testing`; “Test and Fit” → `test_and_fit`; “Follow-up” stays unmapped; already-mapped types are Skip.
- Missing provider id → no provider candidates + diagnostic; location hours can still suggest from timed visits.
- Denial: missing feature 403; `canAccessPhi=false` 403s **preview**; wrong org; unit-scoped caller does not see another unit’s sites.
- Apply: `confirmProviderSlugs` sets override and they appear on `GET /api/rpt/providers`; unchecked stay false; assignment for an unmarked person not in the confirm list is 400; Skip does not clobber hours, opened-on, schedule, type maps, or assignments; Replace updates the chosen section.
- Appointment types page: saving a Quiver type does not open the cohort dialog; a dirty banner + Refresh control appear; leave-guard fires only while dirty.
- Query reset: suggestions query key includes org context and is cleared on org switch / logout with the existing reset path.
