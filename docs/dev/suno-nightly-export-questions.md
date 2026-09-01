# Suno nightly export — open questions

> Audience: engineering, and shareable with Suno as-is. This is a **question list** for the nightly
> CSV export feed, not an ingest contract and not operator documentation; do not add it to the
> operator-docs manifest.
>
> Companion: [suno-billing-csv-vs-api.md](suno-billing-csv-vs-api.md), which covers a **different**
> path — the Reports → Line Items / Payments exports a human downloads from the Suno UI. Those have
> different column names from this feed, remain in use as a manual fallback, and are not superseded
> by it.
>
> Drafted 2026-08-30 against the seven sample headers (`adjustment`, `appointment`, `line_item`,
> `patient`, `payment`, `refund`, `sale`) and Suno API Documentation v2.0.

## Context

Quiver is moving bulk Suno ingest from the Partner v1 API to the nightly SFTP CSV feed. The API
stays in the picture for reference data (clinics, staff, appointment types, tags, managed care
plans, referral sources), for records the files do not carry (insurance policies, devices, NOAH
sessions), and for a small number of fields the files do not carry.

The driver is scale. Three recently onboarded practices took Quiver from roughly 1,000 patients to
nearly 200,000. A full API patient walk now runs well over six hours, which does not fit any
reasonable operating window. The file feed solves that, and the sale, payment, refund, and
adjustment files additionally cover records the API has no endpoint for at all.

Because some entities will arrive through both channels, Quiver will resolve conflicts by comparing
the **row's own updated timestamp** from each source rather than by which arrived last. Several of
the questions below exist to make that rule safe.

## 1. Echo the from-timestamp you already use (not blocking)

The filename already carries a UTC job-start stamp (`payment_report_08_31_2026_02_00_23.csv`).
That is when the job started processing, not the window the file covers. Because the pipeline
auto-backfills from the last successful run, a file stamped 08/31 may cover several nights.

You already track an internal export cursor — the same “specific point in time” used to retrigger
a diff. **Ask (cheap, not blocking):** can that from-timestamp appear next to the job-start stamp,
in the filename or a header? That would let us assert continuity without guessing from row
timestamps.

This is no longer a go/no-go. Quiver accepts the residual gap risk with a missing-report-type
warning, your auto-backfill, re-export on request, and human observation. Echoing the cursor is
still the cheapest upgrade if you can do it.

## 2. Are the CSV ids the same ids the API returns?

Quiver keys records on the Suno id, so the two channels must agree or we will create duplicates.

- Is `patient.csv.patient_id` the same integer as the API patient primary key (the `{id}` in
  `GET /v1/patients/{id}/`)?
- Is `line_item.csv.sale_item_id` the same integer as `id` on `GET /v1/sale-items/`?
- Is `appointment.csv.appointment_id` the same integer as `id` on `GET /v1/appointments/`?
- Is `line_item.csv.sale_id` / `sale.csv.sale_id` the same value as the `sale` field on
  `GET /v1/sale-items/`?
- Is `patient.csv.clinic_id` the same integer as the API clinic id?

If any of these differ, please say which — we can map, but only if we know.

## 3. Timestamp semantics

Every file carries `*_created_at` and `*_updated_at` columns, and our conflict resolution compares
them directly against the API's `updated_at`.

- Are the CSV `*_created_at` / `*_updated_at` values **UTC**, matching the API convention, or clinic
  local time?
- What format should we expect — ISO-8601 with an offset, or a fixed local format?
- Does `*_updated_at` change on **every** write, including changes to fields not present in the
  export? (We use it as a freshness signal, so a field-scoped timestamp would behave differently
  than a row-scoped one.)

The API documentation notes that business datetimes such as appointment start are clinic-local while
`created_at` / `updated_at` are UTC. Confirming the CSV follows the same split would be ideal.

## 4. Deletes and discards — answered

Confirmed 2026-08-31: all reports include a respective `discarded_at` column. When a record is
discarded, the status change is captured and the updated record is included in the next scheduled
report. Quiver treats `*_discarded_at` as the only tombstone; absence from tonight’s file is never
deletion.

Remaining nuance (not blocking): are discarded records included in ongoing exports indefinitely,
or only in the export covering the discard event? Are hard deletes possible?

## 5. File delivery mechanics

Naming and multi-practice layout are confirmed (see §9). Remaining:

- **Zero-row file (the sharpened ask).** One file per report type per night, containing all
  practices. Does a type with **zero rows across all practices** still produce a file (headers
  only), or is it omitted? `refund` and `adjustment` can legitimately be empty; until this is
  answered, a missing type is a warning, not a page.
- Is there any completion signal — a manifest file, a `.done` marker, or a checksum — so we know a
  file finished uploading rather than reading a partial object?
- Expected delivery window each night, so we can size the lateness grace window.
- Any compression, or plain CSV?
- Character encoding, quoting, and newline conventions, particularly for free-text fields such as
  `outcome_notes` and `patient_feedback_text`.

## 5b. What is `hearing_aid_report`?

Vendor naming includes `hearing_aid_report_MM_DD_YYYY_HH_MM_SS.csv` alongside the seven sampled
kinds. Our samples were header-only and did not include this file.

**Ask:** please send the header row, and confirm whether these rows correspond to hearing-aid /
device records (Partner `GET /v1/devices/`). Until the headers land, Quiver does not restructure
the source map or treat devices as settled API-only.

## 6. Re-export requests

Replay is confirmed (see §9). Remaining, to make it a routine operation rather than an ad-hoc one:

- What is the preferred way to request a re-export — email, support ticket, or something automated?
- What granularity can be requested: a specific date range, a specific practice, a specific record
  type, or all three combined?
- Typical turnaround?
- Will a re-exported file be delivered to the same SFTP location with the same naming, so it flows
  through our normal path?

Re-imports are safe on our side — repeated rows are deduplicated by content and resolved by
timestamp — so an overlapping window is harmless. We would rather re-request a wider range than a
narrower one.

## 7. Fields present in the API but not the files

Not blocking, but it determines how much API traffic we keep. These appear on
`GET /v1/sale-items/` and have no column in `line_item.csv`:

- `patient_responsibility`
- `insurer_responsibility`
- `billable`

The payer split is genuinely useful to us and currently the only reason to keep calling sale-items
per practice. Adding those three columns to `line_item.csv` would let us drop that harvest entirely.

Conversely, several `line_item.csv` columns have no API equivalent — `item_type`, `item_subtype`,
`product_tier`, `serial_number`, `supplier_price`, `amount_paid`, `amount_adjusted`, and the
warranty expiration dates. Those were open asks in our earlier billing gap review, and the feed
carries them. Thank you — that closes a real gap for us.

One clarification so the two are not confused on either side: this feed does **not** replace the
Reports → Line Items / Payments exports downloaded from the Suno UI. Those use different column
names and we are keeping them as a manual fallback. The asks in that earlier review still stand for
the API surface itself.

## 8. Is there a reference endpoint for insurers?

Partner v1 documents tags, managed-care plans, and referral sources as listable catalogs. There is **no** `GET /v1/insurers/` (or equivalent) in the vendor snapshot. Quiver therefore cannot harvest an insurer catalog the same way it hydrates tags.

Until one exists, CSV `patient_primary_insurer` / insurer-name columns soft-resolve against distinct `cdr_patient_policy.carrier_name` (and `ehr_carrier_id` when present). That catalog is empty on Day 0, before any policies have been harvested — unresolved names stay null. Walking every policy row to synthesize a catalog is out of scope.

**Ask:** does a practice-wide insurers (or carriers) list endpoint exist, or is one planned? If yes: path, pagination, whether `is_active` defaults to active-only, and whether the id matches `ehr_carrier_id` on insurance policies.

## 9. Confirmed, recorded here so nobody re-asks

- Re-export of an arbitrary historical window is available on request.
- The first export for a practice is a full backfill and will be substantially larger than a
  nightly delta.
- Each file contains multiple practices, distinguished by the `practice_id` column.
- The previously reported `500` errors on the unscoped insurance-policies list are resolved, and the
  practice-wide list is usable again.
- **Naming (2026-08-31).** File names are `<report_type>_report_MM_DD_YYYY_HH_MM_SS.csv` with a UTC
  timestamp of when the job started processing. Observed types: `payment`, `adjustment`, `refund`,
  `line_item`, `hearing_aid`, `appointment`, `patient`, `sale`. The stamp is job-start, not a
  covered window.
- **Discards (2026-08-31).** All reports include a respective `discarded_at` column. When a record
  is discarded, the status change is captured and the updated record is included in the next
  scheduled report.
- **Replay (2026-08-31).** Internal process to retrigger the data diff export from a specific point
  in time. If the pipeline fails, it automatically backfills from the last successful run date.
  Auto-backfill covers their pipeline failing; a job that completes and advances the cursor while
  the upload truncates, or a file lost on our side, still needs the manual retrigger.
