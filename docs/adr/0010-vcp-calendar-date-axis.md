# ADR-0010 — VCP planner uses one calendar-date time axis

**Status:** Accepted  
**Date:** 2026-09-21  
**Deciders:** platform engineering

## Context

VCP planner actuals compared two clocks. Invoice `issued_at` is a Suno service date stored at UTC midnight. Visit `visit_anchor_at` is `COALESCE(scheduled_at, started_at)`, and that instant means different things by ingest channel. The nightly file stores `appointment_date` plus a 12-hour clock as UTC parts; the file-feed architecture forbids applying the clinic zone to that compose. HTTP harvest stores a real instant (`start_moment` or the status timeline).

A same-day hearing-aid invoice therefore failed `issued_at >= test_at` whenever the visit instant was later that calendar day. Close rate, channel close, repurchase close, and opportunistic close were low; tested-not-sold was high; visit-time helped buckets moved the wrong way. HTTP visits near local midnight also landed in the UTC month, so the planner and the month-to-date dashboard disagreed on which month an evening visit belonged to.

`visit_anchor_at` is still the right order key (earliest test of a day, last-seen location). Invoice windowing already uses calendar dates: `issued_at` bounds are UTC-midnight dates.

## Decision

Persist `cdr_visit.visit_anchor_date` and compare every planner visit bucket and every invoice follow-up window to that date (and to cohort `test_date`). Derivation is channel-aware (engineering-standards **R0**, **R4.8**):

- The visit date follows the channel that owns `scheduled_at`, not the channel of the current write. CSV owns that stamp only when `csv_source_updated_at` equals `shared_fields_source_updated_at` (the merge sets both only when the file feed applied shared fields). A losing write does not redate the other channel's stamp.
- When CSV owns the stamp and `scheduled_at` is set: UTC calendar date of that composed instant. Clinic zone is not applied, and `started_at` is not a fallback. A file row can win shared fields without a parseable appointment time; `scheduled_at` stays null, and the date is then the clinic-local day of `started_at` (an API instant) so the visit does not drop out of the date filters.
- Otherwise: calendar date of `scheduled_at` (else `started_at`) in the location time zone. A missing or invalid zone uses `America/Chicago`. Sample seed uses this HTTP rule.
- Historical rows with a null date, including the in-migration fill: `DATE(COALESCE(scheduled_at, started_at))` in UTC. That matches the file feed, which is the bulk path. HTTP evening rows correct on the next harvest write or on `precompute:run --recompute-visit-dates`.

The planner’s completed-month boundary is the America/Chicago wall month, shared by live reads and `trailingPrecomputeRange`. It is not per location. A Pacific site still closes its month about two hours early. That is an accepted cost tradeoff (**R0.5**): a scope-dependent zone would make snapshot month keys disagree with the live window.

`computation_version` on the planner snapshot is bumped with this definition change so a fresh pre-fix slice is a miss inside the 36-hour window.

## Conditions this decision must meet

- A sale on the same calendar day as the test counts. Day 89 of the 90-day window counts; day 90 does not. `issued_at` stays unwrapped so the invoice index remains usable.
- CSV appointment days do not move when the clinic zone changes.
- A null `visit_anchor_date` is filled before cohort recompute on the nightly job. A skipped fill is visible as a miss (`versionMismatch` or a null date that drops the visit), not as a silent zero that looks complete.
- `visit_anchor_at` indexes stay. Ordering still uses that instant.

## Consequences

- Re-import of an unchanged file does not backfill the date. Hash-skip returns before derive. History depends on the migration fill, the null-date precompute pass, or `--recompute-visit-dates`.
- HTTP visits harvested before a location has a time zone stay on the Central day until the zone is set and dates are recomputed.
- Pacific locations close the planner month about two hours before local midnight. Month-to-date still uses each location’s zone for the in-progress month, so the two products can still disagree for those two hours.
- After deploy, precompute must run before snapshot hits return. Existing slices are version 0 and miss.

## Alternatives considered

- Compare `issued_at` to the visit instant in each location’s zone inside every query. Correct for HTTP, wrong for CSV (a 1:00 AM composed stamp would fall on the previous Chicago day), and it wraps or abandons the sargable range on about ten queries.
- Always store the location-local day, including CSV. Rejected: it reopens the file-feed lock on `composeUtcAppointmentInstant`.
- Per-location month close. Rejected: `trailingMonthWindow` is shared by actuals, snapshot read, snapshot write, and breakout. One zone keeps those month keys identical.
- Drop `IX_cdr_visit_org_anchor_active` and `IX_cdr_visit_org_anchor_loc`. Rejected: `ORDER BY visit_anchor_at` still needs them. Date filters use the new `visit_anchor_date` indexes.

## Revisit triggers

- File-feed architecture accepts applying clinic zone to CSV compose. Revisit the CSV arm of the derivation rule in the same change.
- A Pacific (or other non-Central) practice treats the two-hour-early month close as a reported actuals defect. Revisit only with a design that keeps snapshot and live month keys identical.
- HTTP evening rows remain on the UTC day after harvest because locations are still created without `time_zone`. Revisit harvest location create, not this comparison rule.

## Amendment (2026-10-22)

The visit date (`visit_anchor_date`) also places a completed-visit service in the financial Delivered classification. The Delivered card currently uses the location-time-zone day of `scheduled_at`. For a nightly-file visit that compose is UTC parts, and applying the clinic zone moves an early-morning visit to the previous day. The same file-feed rule that keeps the planner on `visit_anchor_date` applies to Delivered. Status stays Accepted. The card still closes its in-progress month in the location time zone; the planner still closes completed months on the Central calendar.
