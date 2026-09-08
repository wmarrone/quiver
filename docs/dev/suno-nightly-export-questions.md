# Suno nightly export — open questions

> Audience: engineering, and shareable with Suno as-is. This is a **question list** for the nightly
> CSV export feed, not an ingest contract and not operator documentation; do not add it to the
> operator-docs manifest.
>
> Companion: [suno-billing-csv-vs-api.md](suno-billing-csv-vs-api.md), which covers a **different**
> path — the Reports → Line Items / Payments exports a human downloads from the Suno UI. Those have
> different column names from this feed, remain in use as a manual fallback, and are not superseded
> by it. `hearing_aid_report` column comparison:
> [suno-hearing-aid-report-vs-other-sources.md](suno-hearing-aid-report-vs-other-sources.md).
>
> Drafted 2026-08-30 against the seven sample headers (`adjustment`, `appointment`, `line_item`,
> `patient`, `payment`, `refund`, `sale`) and Suno API Documentation v2.0. `hearing_aid_report`
> headers landed 2026-09-01; CSV datetimes confirmed UTC the same day.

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
the **row's own updated timestamp** from each source rather than by which arrived last. Identity
equality, record-stamp provenance, and CSV datetime timezone (UTC) are confirmed (see §9). The
remaining questions below are about delivery mechanics and fields the files do not carry.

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

## 2. Timestamp rendering — answered

Confirmed 2026-09-01: datetime fields in the SFTP export files are **UTC**. Provenance was already
confirmed (see §9): these are the record’s own values, not export-job stamps. Do **not** re-ask
timezone.

Quiver parses both channels to absolute instants. A bare CSV datetime is UTC. API `created_at` /
`updated_at` stay UTC `Z`; API business datetimes such as appointment `start_moment` stay
clinic-local. Wire format (ISO with an offset versus naive) is a parser concern, not a vendor ask.

## 3. Id column formatting (same ids, parser concern)

CSV ids are the same database ids the API returns (see §9). The residual is mechanical: does the
CSV emit them **bare integers**, or quoted, zero-padded, or float-formatted by a spreadsheet
round-trip? That belongs in the parser, not in a mapping layer.

Do **not** re-ask whether `patient_id` / `sale_item_id` / `appointment_id` / `sale_id` / `clinic_id`
match the API keys. They do.

## 4. Deletes and discards — answered

Confirmed 2026-08-31: all reports include a respective `discarded_at` column. When a record is
discarded, the status change is captured and the updated record is included in the next scheduled
report. Quiver treats `*_discarded_at` as the only tombstone; absence from tonight’s file is never
deletion.

Remaining nuance (not blocking): are discarded records included in ongoing exports indefinitely,
or only in the export covering the discard event? Are hard deletes possible?

## 5. File delivery mechanics

Naming and multi-practice layout are confirmed (see §9). Remaining:

- Is there any completion signal — a manifest file, a `.done` marker, or a checksum — so we know a
  file finished uploading rather than reading a partial object?
- Expected delivery window each night, so we can size the lateness grace window.
- Any compression, or plain CSV?
- Character encoding, quoting, and newline conventions, particularly for free-text fields such as
  `outcome_notes` and `patient_feedback_text`.

## 5b. What is `hearing_aid_report`? — answered

Headers landed 2026-09-01; **Practice Id / Clinic Id landed 2026-09-04**. The file is hearing-aid
**device instances** (Partner `GET /v1/devices/`), not a new entity and not a billing line. Unique
yield versus the devices API and `line_item.csv` is sale FKs, device `Discarded At`, and
`Is Active` / `Is In Use` (proven not always true). Quiver **splits** the file by `Practice Id`.
Facts are not applied until Phase 5b; devices stay API-only until then. Comparison:
[suno-hearing-aid-report-vs-other-sources.md](suno-hearing-aid-report-vs-other-sources.md).

Do not re-ask for `practice_id` on this file.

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
- Each of the seven bulk files contains multiple practices, distinguished by the `practice_id`
  column. `hearing aid_report` also contains multiple practices, distinguished by Title Case
  `Practice Id` (and `Clinic Id`; see §5b). It is an eighth **split** kind, not an import
  candidate until Phase 5b.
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
- **Identity (2026-08-31).** CSV ids are the same database ids the API returns.
  `patient.csv.patient_id` matches the API patient primary key; `line_item.csv.sale_item_id` matches
  `id` on `GET /v1/sale-items/`; `appointment.csv.appointment_id` matches `id` on
  `GET /v1/appointments/`; `sale_id` matches the API `sale` field; `clinic_id` matches the API clinic
  id. There is no mapping layer.
- **Timestamp provenance (2026-08-31).** `*_created_at` / `*_updated_at` are the record’s own
  values, not stamps applied by the export job. They are a valid precedence discriminator.
- **Timestamp timezone (2026-09-01).** Datetime fields in the SFTP export files are UTC. Do not
  re-ask. Wire format is a parser concern. See §2.
- **`hearing_aid_report` (2026-09-04).** Practice Id / Clinic Id landed. Hearing-aid device
  instances. Quiver splits the file by `Practice Id`. Facts are not applied until Phase 5b;
  devices stay API-only until then. See §5b.
- **Zero-row / empty file (2026-09-08).** Observed send-empty: a quiet type produced a
  header-only file (refund and hearing-aid, trailing CRLF) while sibling kinds that night
  had rows. Omit is disproved. This does **not** prove they never omit a kind later; a
  missing type after grace is still a warning (accepted false-alarm residual if they omit).
  Do not re-ask whether empty nights produce a file.
