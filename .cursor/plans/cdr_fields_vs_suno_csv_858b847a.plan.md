---
name: CDR fields vs Suno CSV
overview: Gap analysis between Hub Suno export columns and the implemented `cdr_*` tables ([CdrPatient](apps/api/src/entities/CdrPatient.ts), [CdrVisit](apps/api/src/entities/CdrVisit.ts), [CdrPatientDevice](apps/api/src/entities/CdrPatientDevice.ts), [CdrInvoice](apps/api/src/entities/CdrInvoice.ts), [CdrLineItem](apps/api/src/entities/CdrLineItem.ts), plus [CdrPatientPolicy](apps/api/src/entities/CdrPatientPolicy.ts) for payer context), with prioritized field suggestions—not implementation in this step.
todos:
  - id: prioritize-patient
    content: "Decide patient v2 columns: address + preferred_name + comm prefs vs keep in capture only"
    status: pending
  - id: prioritize-visit
    content: "Decide visit v2: appointment_type, durations, outcome block, hearing_test, companion/feedback"
    status: pending
  - id: prioritize-device
    content: "Decide device v2: warranty dates, delivered_at, device_style, location_id, invoice FK"
    status: pending
  - id: prioritize-billing
    content: "Decide invoice/line v2: CPT, tax/discount/cost/payment cents, service_at, serial on line"
    status: pending
  - id: policy-extensions
    content: Align cdr_patient_policy with Payment Source Name / Insurance Policy from line items
    status: pending
isProject: false
---

# CDR schema vs Hub Suno exports — suggested additional fields

The foundation plan intentionally kept fact tables minimal; the Suno CSVs expose many **discrete** columns that are useful for ingest, billing, and operations without replacing `raw_payload` on [`cdr_source_capture`](apps/api/src/entities/CdrSourceCapture.ts). Below: what maps today, then **recommended additions** grouped by table. Prefer **normalized Quiver columns** for stable concepts (address, CPT, money); use **`ehr_*` varchar** when the value is vendor-specific free text (referral labels, “tags” blobs) until you standardize vocabularies.

---

## Current coverage (high level)

| Suno export                                    | Maps today to                                                                                                                                             |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Patient ID → `ehr_id` on patient               | [CdrPatient](apps/api/src/entities/CdrPatient.ts)                                                                                                         |
| First/last name, DOB, email, phone             | `given_name`, `family_name`, `date_of_birth`, `email`, `phone`                                                                                            |
| Primary Insurer / Managed Care Plan            | Partially: [CdrPatientPolicy](apps/api/src/entities/CdrPatientPolicy.ts) `carrier_name`, `plan_name` (no “payment source” key, no policy on invoice/line) |
| Clinic                                         | [`cdr_visit.location_id`](apps/api/src/entities/CdrVisit.ts) / future invoice location only—**not** on patient or device today                            |
| Appointment date/time + status                 | `scheduled_at` / `started_at` / `ended_at` / `status` on visit (CSV splits date + time; adapter combines)                                                 |
| HA model, ear, serial                          | `model`, `ear`, `serial_number` on device                                                                                                                 |
| Invoice number, line money + qty + description | `ehr_id` on invoice/line + cents + `quantity` + `description`                                                                                             |

---

## 1. [`cdr_patient`](apps/api/src/entities/CdrPatient.ts) — gaps vs [patient_report](_sandbox/hub-suno-exports/patient_report_05_11_2026_20_27_11_6663.csv)

**Demographics / contact**

- **`preferred_name`** (varchar) — “Patient Preferred Name”.
- **Address block** (all nullable): `address_line1`, `address_line2`, `city`, `region` (state/province), `postal_code`, `country` — CSV has split lines; align with existing identity patterns if any.
- **`ehr_created_at`** (datetime(3)) — “Date created” in source; distinct from Quiver `created_at`.

**Care team / acquisition (often `ehr_*` until normalized)**

- `ehr_preferred_provider_name`, `ehr_referral_source`, `ehr_sub_referral_source`
- `ehr_primary_care_physician`, `ehr_referring_physician` (or FK later if you dedupe providers).

**Rollups duplicated on patient export** (optional: either **denormalize on patient** for fast lists, or **derive from visits/devices** in queries; if ingest is nightly full export, denorm is cheap)

- Last / first completed appointment **datetime** + **type** strings; upcoming appointment **datetime** + **type**.
- “Last Audio”, “Last ICD 10 Codes” — better long-term in **`cdr_patient_measure`** and a **diagnosis/coding** story; short term could be `ehr_last_icd10_codes` text or JSON array of codes.

**Hearing-specific rollups on patient row** (overlap with device table)

- Last HA purchase / left / right purchase dates; L/R manufacturer — if you keep [`cdr_patient_device`](apps/api/src/entities/CdrPatientDevice.ts) as source of truth, these may stay **computed**; if Suno only gives rollups, add **`ehr_*`** snapshot fields or accept recompute from devices.

**Clinical / CRM**

- `ehr_left_hearing_loss_severity`, `ehr_right_hearing_loss_severity` (or structured later).
- Last outcome **on patient** is usually a **visit rollup** — prefer **`cdr_visit`** outcome fields (below); optional `ehr_last_outcome_*` on patient for export parity.

**Communication / compliance**

- `preferred_communication_method` (varchar or small enum later).
- Booleans: `do_not_call`, `do_not_email`, `do_not_message`, `do_not_direct_mail` (TCPA/marketing).

**Tags**

- `ehr_tags` (varchar 1024 or text) **or** JSON array of strings — until a proper tag entity exists.

**Active**

- CSV “Active” ↔ you already have **`deactivated_at`**; consider documenting mapping `Active=false` → set `deactivated_at`, or add explicit `ehr_active` if you must preserve “inactive but not deactivated” semantics.

---

## 2. [`cdr_visit`](apps/api/src/entities/CdrVisit.ts) — gaps vs [appointments_report](_sandbox/hub-suno-exports/appointments_report_05_11_2026_20_27_51_c206.csv)

**Classification**

- **`appointment_type`** (varchar 255 or text) — distinct from visit `status`.
- **`ehr_payment_source`** (varchar) — “Private Pay” / “Managed Care”; ties to billing; may later FK to policy.

**People (no FK in v1 unless you map staff to `user`)**

- `ehr_staff_name`, `ehr_supervising_provider_name` (and optionally `ehr_created_by`).

**Scheduling detail**

- **`scheduled_duration_minutes`** and **`actual_duration_minutes`** — CSV provides both; you can derive one from `started_at`/`ended_at` but scheduled duration is not always derivable if times are placeholders.

**Clinical / workflow**

- **`hearing_test_performed`** (boolean nullable).
- **`outcome`**, **`outcome_reason`**, **`outcome_notes`** (varchar/text) — core for pipeline reporting.
- **`demo_performed`**, **`companion_present`**, `ehr_companion_type`, `ehr_companion_name`.
- **`patient_feedback_rating`** (smallint or decimal), **`patient_feedback_text`**.

**Meta**

- **`ehr_created_at`** (datetime(3)) — “Created At”.
- **`opportunity`** (boolean) if you care about CRM funnel.
- **`appointment_notes`** (text), **`ehr_tags`** (text/json).

**Referral** (may duplicate patient)

- `ehr_referral_source`, `ehr_sub_referral_source` on visit for export fidelity.

---

## 3. [`cdr_patient_device`](apps/api/src/entities/CdrPatientDevice.ts) — gaps vs [hearing-aids_report](_sandbox/hub-suno-exports/hearing-aids_report_05_11_2026_20_32_16_8c62.csv)

**Device detail**

- **`device_style`** or split: **`ehr_hearing_aid_type`** (e.g. “Mini RIC”) — CSV separates long marketing name (`model`) from type.

**Lifecycle / commerce**

- **`invoice_id`** (nullable FK → `cdr_invoice`) if the export’s invoice date ties to a header you ingest.
- **`sold_or_invoiced_at`**, **`delivered_at`** (datetime(3)) — “Invoice Date”, “Delivered At”.

**Warranties / service**

- **`manufacturer_warranty_expires_at`**, **`loss_damage_warranty_expires_at`**, **`service_plan_expires_at`** (date or datetime) — CSV has odd legacy values; store normalized when parseable.

**Context**

- **`location_id`** (nullable FK → `location`) for “Clinic” on the device row (patient may visit multiple sites).
- `ehr_staff_name` (fitter), `ehr_tags`.

**Rollups** (same tradeoff as patient)

- Last/upcoming appointment fields on the CSV are **patient-level**; avoid duplicating unless you need export round-trip without joining visits.

---

## 4. [`cdr_invoice`](apps/api/src/entities/CdrInvoice.ts) / [`cdr_line_item`](apps/api/src/entities/CdrLineItem.ts) — gaps vs [line_items_report](_sandbox/hub-suno-exports/line_items_report_05_11_2026_20_31_12_e15b.csv)

**Invoice header additions**

- **`location_id`** (nullable) — “Clinic” on every line; same org guard as visits.
- **`ehr_payment_source`**, **`ehr_payment_source_name`** — complements patient policy when the charge is tied to a specific payer channel.
- Optional **`patient_policy_id`** (nullable FK) when the line export names a managed care plan you’ve normalized into [`cdr_patient_policy`](apps/api/src/entities/CdrPatientPolicy.ts).

**Line item — billing identity**

- **`cpt_code`** (varchar, often 5 + modifiers later) — high priority for audiology revenue and reporting.
- **`item_type`**, **`item_subtype`**, **`tier`** (varchar nullable) — Suno-specific taxonomy; keep as `ehr_*` unless you unify across EHRs.

**Line item — money (all bigint cents to match existing pattern)**

- **`line_total_before_discount_cents`**, **`discount_total_cents`**, **`unit_discount_cents`**
- **`line_total_before_tax_cents`**, **`tax_amount_cents`**, **`taxable_amount_cents`**
- **`tax_rate_basis_points`** or `tax_rate_percent_scaled` — avoid float; store integer (e.g. basis points) + display formatting in app.
- **`is_taxable`** (boolean).
- **`cost_cents`** — COGS / unit cost from export.
- **Payment state**: `amount_paid_cents`, `amount_adjusted_cents`, `amount_returned_cents`.

**Line item — dates**

- **`service_at`** (datetime(3) or date) — “Service Date” (often the clinical/billing date; differs from `cdr_invoice.issued_at`).
- **`returned_at`**, **`exchanged_at`**, **`delivered_at`** (datetime(3) nullable).

**Line item — clinical / device link**

- **`serial_number`** (varchar nullable) — ties a charge to a device when present.
- **`repair_warranty_expires_at`**, **`loss_damage_warranty_expires_at`** if you need line-level warranty columns separate from device.

**Line item — misc**

- **`ehr_referral_source`**, **`ehr_sub_referral_source`**, **`ehr_external_account`**, **`ehr_tags`**.

---

## 5. [`cdr_patient_policy`](apps/api/src/entities/CdrPatientPolicy.ts) — small extensions

For Suno parity with line items: consider **`policy_number`** or reuse `member_id`, and **`ehr_payment_source_key`** (varchar) to align “Managed Care” / “Private Pay” with a normalized code later. “Insurance Policy” column may map to **`group_number`** or a new **`policy_id`** string.

---

## Design notes (to avoid scope creep)

1. **Tags everywhere**: a single `ehr_tags` text column per fact table is enough for ingest v1; a normalized `cdr_tag` + junction table is a separate product decision.
2. **Provider / staff names**: varchar snapshots first; FK to a future `cdr_provider` or `user` when you have stable identifiers from Suno.
3. **ICD / severity / “last audio”**: prefer **`cdr_patient_measure`** + future coding table per architecture doc; patient-level text only if you must mirror exports before parsers exist.
4. **Uniques**: new nullable `ehr_*` columns do not change upsert keys; adding required business keys (e.g. composite invoice line) may require adapter-defined `ehr_id` composition — document in the Suno adapter, not necessarily schema.

No code or migration changes in this plan step; next implementation pass would be a follow-up migration + entity updates + doc column tables in [docs/clinical-data-repository-architecture.md](docs/clinical-data-repository-architecture.md).
