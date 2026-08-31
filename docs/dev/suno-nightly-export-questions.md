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

## 1. Does each file declare the time window it covers?

**This is the most important question on the list.**

The feed sends rows added or changed since the last export, which means the delta boundary lives on
Suno's side. If a nightly file never arrives, or arrives truncated, nothing in the protocol tells us
those rows are missing — the next file simply starts where the lost one ended. There is no error to
catch, no failed job, and no operator signal. A patient's address is just quietly stale forever.

If each file states the window it covers, detection becomes trivial: we assert that each file's
window start equals the previous file's window end for that practice and file type, and any hole is
immediately visible.

**Ask:** can the export include the covered window — a `from` and `to` timestamp — in the filename,
a header line, or a companion manifest/trailer file? Any of the three works; the filename is the
easiest for us to act on without parsing.

Worth noting why this matters more for some files than others. For patients, appointments, and line
items we can cross-check counts against the API cheaply. For **sales, payments, refunds, and
adjustments there is no API endpoint at all**, so those records have no second source to reconcile
against — and those are precisely the records least likely to be edited again later, so a lost
window never self-heals.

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

## 4. Deletes and discards

Every file has a `*_discarded_at` column, which we read as a soft-delete tombstone.

- When a record is discarded in Suno, does it appear in the **next** export with `*_discarded_at`
  populated, or does it simply stop appearing?
- Are discarded records included in ongoing exports indefinitely, or only in the export covering the
  discard event?
- Are hard deletes possible, and if so how are they signalled?

If a discard is only ever communicated once, it falls under the same gap risk as question 1.

## 5. File delivery mechanics

- **Naming convention** for the nightly drop, and whether it is stable enough to parse.
- Does a practice with **no changes** produce an empty file (headers only), or no file at all? This
  changes whether a missing file is an alarm or a normal night.
- One file per record type per night containing all practices, as in the samples — is that correct
  and will it stay that way as practice count grows?
- Is there any completion signal — a manifest file, a `.done` marker, or a checksum — so we know a
  file finished uploading rather than reading a partial object?
- Expected delivery window each night, so we can alarm on lateness.
- Any compression, or plain CSV?
- Character encoding, quoting, and newline conventions, particularly for free-text fields such as
  `outcome_notes` and `patient_feedback_text`.

## 6. Re-export requests

We understand re-export of a historical window is supported and has been done before. To make it a
routine operation rather than an ad-hoc one:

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
