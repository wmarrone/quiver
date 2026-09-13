# Suno billing: file imports versus Partner API

> Audience: engineering, and shareable with Suno as-is. This is a **gap inventory** — what the
> Suno report CSVs give Quiver that the Partner v1 API does not, and the reverse. It is **not**
> the ingest contract and not operator documentation; do not add it to the operator-docs manifest.
>
> **Scope:** this file describes the Suno **UI report** exports (Reports → Line Items / Payments),
> not the nightly SFTP feed. Those are different column names. This path stays break-glass and is
> **not** superseded. After any `billing_ids_remapped_at` stamp (including no-op) it is
> **update-only** via `legacy_ehr_id` and cannot seed invoices, lines, or payments. The nightly
> feed has its own page ([suno-file-feed-architecture.md](../suno-file-feed-architecture.md)).
>
> **Do not implement new ingest behavior from this file.** The live contract is
> [suno-cdr-patient-sync.md](../suno-cdr-patient-sync.md) and
> [clinical-data-repository-architecture.md](../clinical-data-repository-architecture.md) §§15–16.
>
> Companion: [noah-kb-export-vs-suno-api.md](noah-kb-export-vs-suno-api.md), which covers the NOAH
> Knowledge Base XML import. That is a NOAH ES file, not a Suno one, and nothing here applies to it.
>
> Verified against the live tree and live API responses on 2026-08-23. If the code disagrees with
> this file, the code wins and this file is stale.

## Scope

Quiver ingests a practice's Suno data almost entirely through the Partner v1 API: clinics, staff,
appointment types, patients, insurance policies, appointments, devices, and NOAH clinical sessions
all arrive over HTTP on a schedule an operator triggers. Two things do not, and both are manual
file uploads of a report a human exports from the Suno UI:

| File                        | Suno export path             | What it creates in Quiver         |
| --------------------------- | ---------------------------- | --------------------------------- |
| Line Items CSV (42 columns) | Reports → Sales → Line Items | `cdr_invoice` and `cdr_line_item` |
| Payments CSV (29 columns)   | Reports → Payments           | `cdr_payment`                     |

This document explains why those two uploads still exist. The short version is that there is no
sales or invoices endpoint, no products endpoint, and no payments endpoint on Partner v1.

## What the Partner API already provides

`GET /v1/sale-items/` is live and runs during every sync. Confirmed against a 300-row response
spanning 142 sales and 75 distinct products, the payload carries exactly 21 fields, and the key set
is identical on every row:

`id`, `sale`, `service_date`, `product`, `description`, `cpt_code`, `quantity`, `price`,
`discount`, `taxable`, `tax_rate`, `tax_amount`, `total`, `patient_responsibility`,
`insurer_responsibility`, `billable`, `returned_at`, `exchanged_at`, `delivered_at`, `created_at`,
`updated_at`.

**The detail response for a single sale item returns the same 21 fields.** It is not a richer
projection of the list row, so none of the gaps below can be worked around by fetching each line
individually. A products endpoint remains the only path to resolving the `product` id.

Two structural limits follow from this payload:

- **Line items can attach, but cannot create.** The `sale` integer is the invoice number, and a
  harvested line is skipped entirely when no `cdr_invoice` with that `ehr_id` already exists. The
  payload has no patient, clinic, staff, or status, so an invoice cannot be built from it.
- **`product` is a bare integer.** With no catalog to resolve it, `type_code` and `subtype_code`
  stay null on every API-sourced line, which is what the CSV's `Type` and `Subtype` columns supply.

## How to read the fill-rate column

The tables below report how often a column carries a value in a real Line Items export: 2244 rows,
exported 2026-05-31, from **one practice in one state with one workflow**.

**That number is context, not an argument.** Quiver is multi-tenant, and a column that is empty for
this practice may be routine for the next one. `Taxable Amount` is the clearest case: it is empty in
every row here because the sample state exempts hearing-aid items from sales tax, which says
nothing about a practice in a taxing state. No field is excluded from the vendor ask below because
its fill rate is low.

Money columns are always physically present in the CSV, usually as `0.00`. The percentages report
rows carrying a **non-zero** value, since a column full of zeros means the practice does not use
that field.

## Invoice-level fields: CSV only

Every column in this table is a real `cdr_invoice` column, and **none** of them appear on any
Partner v1 payload. This is the single largest gap: without the CSV there are no invoices at all,
and therefore nowhere for API-harvested line items to attach.

| CSV column            | Quiver destination                    | Notes                                                                  |
| --------------------- | ------------------------------------- | ---------------------------------------------------------------------- |
| `Invoice No.`         | `cdr_invoice.ehr_id`                  | Also the capture group key, and the join target for `sale`             |
| `Service Date`        | `cdr_invoice.issued_at`               |                                                                        |
| `Status`              | `cdr_invoice.status`                  | Observed values: Draft, In Billing, Ready To Bill, Completed, Canceled |
| `Patient ID`          | patient lookup                        | Row is skipped when the patient is not already in CDR                  |
| `Clinic`              | `clinic_name` plus `location_id`      | Display name only; resolved by case-insensitive match                  |
| `Staff`               | `staff_name` plus `staff_ehr_user_id` | Same name-matching caveat                                              |
| `Payment Source`      | `cdr_invoice.payment_source`          |                                                                        |
| `Payment Source Name` | `cdr_invoice.payment_source_name`     |                                                                        |
| `Managed Care Plan`   | `cdr_invoice.managed_care_plan`       | Populated on 57.5% of sample rows                                      |
| `Insurance Policy`    | `cdr_invoice.insurance_policy`        | Empty throughout the sample                                            |
| (derived)             | `cdr_invoice.total_amount_cents`      | Sum of the group's `Line Total` values, not a CSV column               |

`Patient First Name` and `Patient Last Name` are also in the export. Quiver **strips both before
persisting** — they never reach the stored capture, per minimum-necessary handling of PHI.

## Line-level fields

Two questions are independent here, so the table answers both: whether the field exists on Partner
v1, and where it lands in Quiver. "Capture only" means the value is parsed and retained in
`cdr_source_capture.raw_payload` but has no column on `cdr_line_item`.

| CSV column                     | On Partner v1?             | Quiver destination           | Non-zero in sample      |
| ------------------------------ | -------------------------- | ---------------------------- | ----------------------- |
| `Item`                         | Yes — `description`        | `description`                | 100%                    |
| `CPT Code`                     | Yes — `cpt_code`           | `cpt_code`                   | 2.9%                    |
| `Quantity`                     | Yes — `quantity`           | `quantity`                   | 100%                    |
| `Unit Price`                   | Yes — `price`              | `unit_amount_cents`          | 34.2%                   |
| `Line Total`                   | Yes — `total`              | `total_amount_cents`         | 34.0%                   |
| `Taxable`                      | Yes — `taxable`            | `taxable`                    | 100% present, all false |
| `Tax Rate (%)`                 | Yes — `tax_rate`           | `tax_rate`                   | 100% present, all zero  |
| `Line Tax`                     | Yes — `tax_amount`         | `line_tax_cents`             | 0%                      |
| `Returned At`                  | Yes — `returned_at`        | `returned_at`                | 3.9%                    |
| `Exchanged At`                 | Yes — `exchanged_at`       | `exchanged_at`               | 2.8%                    |
| `Delivered At`                 | Yes — `delivered_at`       | `delivered_at`               | 91.4%                   |
| `Unit Discount`                | Partly — single `discount` | Capture only                 | 1.7%                    |
| `Discount Amount (Total)`      | Partly — single `discount` | Capture only                 | 1.7%                    |
| `Line Total Before Discount`   | Derivable                  | Capture only                 | 34.2%                   |
| `Line Total Before Tax`        | Derivable                  | Capture only                 | 34.0%                   |
| **`Type`**                     | **No**                     | `type_code`                  | 100%                    |
| **`Subtype`**                  | **No**                     | `subtype_code`               | 71.3%                   |
| **`Cost`**                     | **No**                     | `cost_cents`                 | 5.7%                    |
| **`Taxable Amount`**           | **No**                     | `taxable_amount_cents`       | 0% (state exempt)       |
| **`Line Amount Paid`**         | **No**                     | `line_amount_paid_cents`     | 2.7%                    |
| **`Line Amount Adjusted`**     | **No**                     | `line_amount_adjusted_cents` | 0%                      |
| **`Line Returned Amount`**     | **No**                     | `line_amount_returned_cents` | 0.1%                    |
| **`Serial Number`**            | **No**                     | `serial_number` (CSV only)   | 29.7%                   |
| **`Repair Warranty`**          | **No**                     | Capture only                 | 28.8%                   |
| **`Loss and Damage Warranty`** | **No**                     | Capture only                 | 19.2%                   |
| **`Tier`**                     | **No**                     | `tier` (CSV only)            | 3.3%                    |
| **`Referral Source`**          | **No**                     | `referral_source` (CSV only) | 75.2%                   |
| **`Sub-Referral Source`**      | **No**                     | `sub_referral_source` (CSV only) | 0.6%                |
| **`Tags`**                     | **No**                     | Capture only                 | 3.5%                    |
| **`External Account`**         | **No**                     | Capture only                 | 0%                      |

Three notes on the rows that are not a clean yes or no:

- **`Serial Number` is stored on `cdr_line_item.serial_number` (CSV path) and remains load-bearing
  for identity.** The CSV has no stable line-item id, so Quiver synthesizes one as
  `{invoiceNo}:{occurrenceKey}`, and the serial is part of the content hash that distinguishes
  otherwise-identical lines — the bilateral hearing-aid dispense being the common case. Losing it
  from the hash would collapse two real lines into one. Partner v1 still does not expose serial.
- **The discount columns are one open question, not four missing fields.** The API returns a single
  `discount` where the CSV splits unit and total. Only 3 of 300 sampled rows carry a non-zero
  discount, and at quantity 1 the per-unit and line-total readings are indistinguishable. The one
  row with quantity above 1 fits a per-unit reading. That is a single data point, so it needs
  confirmation rather than assumption.
- **`Line Total Before Discount` and `Line Total Before Tax` are computable** from `price`,
  `quantity`, `discount`, and `tax_amount`. They are listed for completeness and are not part of
  the ask.

## The API is not a subset of the CSV

Three fields exist on `/v1/sale-items/` with **no CSV column at all**:

| API field                | Meaning                                 |
| ------------------------ | --------------------------------------- |
| `patient_responsibility` | Portion of the line owed by the patient |
| `insurer_responsibility` | Portion owed by the insurer             |
| `billable`               | Whether the line is billable            |

The split is reliable: `patient_responsibility + insurer_responsibility` equals `total` on **all
300** sampled rows, with 116 rows carrying a non-zero split. Payer attribution at line level is
therefore available **only** on the API path, and any future decision to lean harder on CSV imports
would lose it.

## Payments: no API path at all

There is no payments endpoint on Partner v1, so the entire `cdr_payment` table comes from the
Payments CSV. The export must be taken with **Refunds** and **Credit Payments** enabled, or those
transaction types are silently missing.

| CSV column                                                                                                                              | Quiver destination                                                     |
| --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `Invoice Number`                                                                                                                        | `invoice_id` by lookup                                                 |
| `Date`                                                                                                                                  | `paid_at`                                                              |
| `Amount`                                                                                                                                | `amount_cents`                                                         |
| `Transaction Type`                                                                                                                      | `transaction_type` (payment, refund, credit payment)                   |
| `Payment Method`                                                                                                                        | `payment_method`                                                       |
| `Payer Type`, `Insurer`, `Managed Care Plan`                                                                                            | `payer_type`, `insurer`, `managed_care_plan`                           |
| `Charge ID`                                                                                                                             | `charge_id`; also the `ehr_id` when present                            |
| `Clinic`, `Staff`                                                                                                                       | Name columns plus resolved `location_id` / `staff_ehr_user_id`         |
| `Sale Taxable Total`, `Sale Non-Taxable Total`, `Sale Total Tax`, `Sale Total`, `Sale Returns Total`, `Sale Unpaid Total Tax Remaining` | Six sale-level rollup columns copied onto the payment row              |
| `Patient ID`                                                                                                                            | Patient lookup; row skipped when unknown                               |
| `Product Type`, `Product Subtype`, `Description`                                                                                        | Import-time keys used to resolve `line_item_id`; not stored on the row |
| `Supervising Provider`, `Tilled Payment Status`, `Tilled Payout ID`, `Payment Reference`, `QBO ID`, `Sync Status`                       | Capture only                                                           |

Two behaviors worth stating plainly. When `Charge ID` is absent — cash, check, and many refunds —
Quiver synthesizes `{invoiceNo}:{occurrenceKey}` as the identifier. And re-importing a partial
export **upserts only**; it does not tombstone payments missing from the newer file, unlike the
line-items path which soft-deletes lines that disappear from an invoice group.

As with line items, `Patient First Name` and `Patient Last Name` are present in the export and are
stripped before persisting.

## Consequences of the current split

Because the CSV and the API mint line-item identifiers differently, the two paths can disagree
about how many lines an invoice has. CSV lines use the synthetic `{invoiceNo}:{occurrenceKey}`
scheme; API lines use Suno's stable numeric `id`. A practice running both will accumulate duplicate
rows on the same invoice until the CSV path is retired.

That has a visible downstream effect. Payment-to-line matching resolves by product type, subtype,
and description within an invoice, so when duplicates exist the match becomes ambiguous and
`cdr_payment.line_item_id` is left null rather than guessing. A sales or invoices endpoint would
remove the duplicate-identity problem at the root.

## Quiver-side follow-ups, not vendor asks

Recorded here so they are not mistaken for gaps in Suno's API. Three fields are returned on
`/v1/sale-items/` today and Quiver still does not store them as fact columns:

`patient_responsibility`, `insurer_responsibility`, `billable`.

The payer split is the most valuable of the three, precisely because no CSV column carries it.

`returned_at`, `exchanged_at`, and `delivered_at` are now projected onto `cdr_line_item` from both
CSV import and sale-items harvest. Serial, tier, and referral fields are projected from CSV only.
Existing API-sourced rows fill the three dates only when the sale-item capture hash changes (harvest
does not re-project unchanged captures); re-upload the Line Items CSV to fill historical CSV rows.

One measurement worth recording so nobody re-investigates it: `cpt_code` is non-null on 1.3% of
sampled API rows while the CSV's `CPT Code` is populated on 2.9% of export rows. Both are sparse in
this practice, so there is **no evidence the API drops CPT relative to the CSV**. A practice that
bills insurance heavily would populate it far more, and this comparison should be re-run before
anyone treats the API as an unreliable CPT source.

## Asks for Suno

Ordered by what unblocks the most Quiver functionality, not by how often the field appears in one
practice's data.

1. **A sales or invoices endpoint** carrying patient, clinic, staff, status, payment source, and
   invoice-level totals. This is the one that eliminates a manual upload rather than improving it,
   and it removes the duplicate line-identity problem described above.
2. **A products endpoint** resolving the `product` id to type and subtype. Today `type_code` and
   `subtype_code` are null on every API-sourced line, which breaks product reporting for anyone not
   also importing the CSV.
3. **A payments endpoint.** There is no API path to payment data of any kind; `cdr_payment` is
   entirely file-sourced.
4. **The remaining line-item fields**, in rough order of need: `Cost`; the paid, adjusted, and
   returned amounts; `Taxable Amount`; `Serial Number`; the repair and loss-and-damage warranty
   dates; `Tier`; the referral fields; and `Tags`. Several of these are sparse in the sample export
   for reasons specific to that practice, and `Taxable Amount` in particular is empty only because
   the sample state exempts hearing-aid items from sales tax.
5. **Clarify the `discount` field**: per-unit or line-total.
6. **Pagination and practice scoping** on any new billing endpoint, matching the other v1 lists.
7. **Documented status values** matching the CSV's Draft, In Billing, Ready To Bill, Completed, and
   Canceled.
8. **An OpenAPI specification** for the billing surface.

Several of the fields in item 4 already appear on Suno's own internal product endpoints, including
product tier, serial number, warranty expirations, delivery and return dates, assigned tags, and a
sale's payment source and provider. That surface is shaped around products and devices rather than
sale lines, so it is not a like-for-like mapping — but it does suggest the underlying data exists
and the request is to expose it on v1 rather than to build it.

Already delivered, and worth acknowledging: `/v1/sale-items/` with stable line ids, service-date
windowing, and `updated_at__gte` filtering.

## Bottom line

Invoices and all invoice context, product type and subtype labels, line cost, the paid, adjusted,
and returned amounts, and every payment remain file-only. Line items are the sole part of billing
the API can maintain, and only for invoices a CSV import has already created.
