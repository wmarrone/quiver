# Suno — CDR patient sync

> Companion to [Clinical Data Repository — Architectural Reference](clinical-data-repository-architecture.md).

## Scope

> HTTP remains the incremental roster source. The nightly SFTP feed applies patient, appointment, billing, and hearing-aid practice files on the scheduled tick; watermarked incremental of patient, appointment, and line-item stays on the tick. See [Suno file feed — architecture](./suno-file-feed-architecture.md). Tables below describe HTTP harvest.

**Live:** patients, policies, clinics (→ `location`), staff (→ `cdr_ehr_user`), appointment types (→ `cdr_appointment_type`), appointments (→ `cdr_visit`), devices (→ `cdr_patient_device`), NOAH clinical measures (→ `cdr_patient_measure` via API **or** [NOAH KB batch import](./noah-kb-export-import.md)), **billing** (→ `cdr_invoice` / `cdr_line_item` / `cdr_payment` / `cdr_adjustment` via the nightly feed; UI-report Line Items / Payments CSV stays break-glass; `cdr_line_item` also via `/v1/sale-items/` after the remap stamp).

**Phase 4 (live):** harvest of patient, visit, and line item, and the UI-report line-item writer, use equal-trust timestamp merge (`mergeEqualTrust`) instead of last-writer-wins. **Refresh API data** is the live attended incremental (Phase 8).

**Billing:** Invoices, lines, payments, refunds, and adjustments apply from the nightly feed. UI-report Line Items / Payments CSV (`batch_file`) stays break-glass and, after any `billing_ids_remapped_at` stamp, is update-only. Sale-item harvest skips while the stamp is null and billing facts exist, then attaches incrementally from **`GET /v1/sale-items/`** during **Refresh API data** / **Break-glass full harvest** (see [§ Sale items — API harvest](#sale-items--api-harvest)). See [§ Outstanding API billing gaps](#outstanding-api-billing-gaps).

[Suno file feed — architecture](./suno-file-feed-architecture.md) — **not** modeled as discrete columns: `box_folder_id`, discrete emergency-contact columns (v1 emergency fields may still appear in `cdr_source_capture.raw_payload`). Patient `*_display` rollups are not projected.

## Suno surfaces — assumptions and vendor checklist

| Surface           | Example                                     | Role                                                                                                                                                                                                                            |
| ----------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Partner REST (v1) | `GET …/v1/clinics/`                         | Reference data — **`location`** (EHR-projected; ingest **before** patients).                                                                                                                                                    |
| Partner REST (v1) | `GET …/v1/staff/`                           | Reference data — `cdr_ehr_user` (ingest **before** patients).                                                                                                                                                                   |
| Partner REST (v1) | `GET …/v1/patients/`                        | Default roster/demographics source.                                                                                                                                                                                             |
| Partner REST (v1) | `GET …/v1/insurance-policies/`              | **Canonical** source for `cdr_patient_policy` (`updated_at__gte` after catch-up). Nested `?patient=` is watermarked incremental overlap and on-demand.                                                                          |
| Partner REST (v1) | `GET …/v1/clinics/{id}/appointment-types/`  | Reference data — `cdr_appointment_type` (per-clinic list; practice-global dedup).                                                                                                                                               |
| Partner REST (v1) | `GET …/v1/tags/`                            | Reference data — `cdr_tag` (full catalog; two-pass union: omit + `is_active=false`, same as clinics — vendor “include inactive” is Django only-inactive). Hydrate + prefix of every harvest. Operators browse at **EHR lists**. |
| Partner REST (v1) | `GET …/v1/managed-care-plans/`              | Reference data — `cdr_managed_care_plan` (payer/network catalog, not staff). Hydrate + prefix of every harvest. Operators browse at **EHR lists**.                                                                              |
| Partner REST (v1) | `GET …/v1/referral-sources/`                | Reference data — `cdr_referral_source`. Hydrate + prefix of every harvest. Operators browse at **EHR lists**.                                                                                                                   |
| Partner REST (v1) | `GET …/v1/appointments/?from_moment=…`      | Visits — `cdr_visit` (windowed harvest; see [§ Appointment harvest](#appointment-harvest)).                                                                                                                                     |
| Partner REST (v1) | `GET …/v1/devices/`                         | Device inventory — `cdr_patient_device` serial/model/ear (practice-wide paginated harvest). Nightly `hearing_aid.csv` overlays unique columns and may thin-insert; `deactivated_at` only from `returned_at`.                    |
| Partner REST (v1) | `GET …/v1/sale-items/?after_service_date=…` | Line items — `cdr_line_item` (service-date window + `updated_at__gte` watermark; see [§ Sale items — API harvest](#sale-items--api-harvest)).                                                                                   |
| Partner REST (v1) | `GET …/v1/patients/{id}/noah-sessions/`     | NOAH sessions — `cdr_patient_measure` + device enrichment (per-patient batch, default 10/run).                                                                                                                                  |
| Internal-style    | `GET …/api/patients/?query={…}`             | Optional overlay for fields not yet on v1; **not** assumed stable until Suno contracts it.                                                                                                                                      |

**Checklist for Suno (confirm before production ingest):**

- [x] EHR staff list: `GET /v1/staff/` (was `/v1/users/`).
- [ ] Confirm clinic list path and pagination with Suno (`/v1/clinics/` assumed).
- [x] Do clinic/user list responses embed a `practice` block for tenant validation? Confirmed on `GET /v1/clinics/?limit=1` — `results[0].practice` is `{ id, name, timezone }`. Test connection gates success on that block matching `org.ehr_practice_id`.
- [x] List pagination: `limit` / `offset` with absolute `next` / `previous` URLs (e.g. `http://prod.suno.tech/v1/staff/?limit=5&offset=10`). Client rewrites `next` to the configured Suno API base URL host (https).
- [ ] Partner sync is **`/v1/`** list + **`/v1/patients/{id}/`** detail only, or is **`/api/patients`** + `query` supported for third parties?
- [ ] Does patient **detail** on v1 expose Tier 1–4 fields from the plan (managed care, referral, comms, PCP/referring, tags) when the list does not?

## Frozen discrete column allowlist (first build)

Mapped into schema by migration `CdrInitialSchema1745645100001` and [`apps/api/src/cdr/adapters/suno/`](../apps/api/src/cdr/adapters/suno/).

### `cdr_patient` (additive)

| Column                                                                      | Source (conceptual)                                                                                                                                     |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `middle_name`, `preferred_name`, `display_full_name`                        | v1 name fields / `full_name`                                                                                                                            |
| `title`                                                                     | v1 `title` (Suno fixed code set — translated to Quiver `PERSON_TITLES`; see [§ Suno code sets](#suno-code-sets))                                        |
| `gender`                                                                    | v1 `gender` (+ `gender_other` merged in adapter when needed)                                                                                            |
| `marital_status`                                                            | v1 `marital_status` (Suno fixed code set — translated to Quiver `MARITAL_STATUSES`)                                                                     |
| `phone_type`, `secondary_phone`, `secondary_phone_type`                     | v1 `phone_type`, `secondary_phone`, `secondary_phone_type` (Suno fixed code set — translated to Quiver `PHONE_TYPES`)                                   |
| `address_line1`, `address_line2`, `city`, `state`, `country`, `postal_code` | v1 primary address                                                                                                                                      |
| `preferred_clinic_ehr_id`, `preferred_provider_ehr_id`                      | v1 `preferred_clinic.id`, `preferred_provider` id                                                                                                       |
| `preferred_communication_method`, `do_not_email`, `do_not_message`          | `/api` overlay or future v1 (Suno fixed code set on `preferred_communication_method` — translated to Quiver `COMMUNICATION_METHODS`)                    |
| `photo_url`                                                                 | `/api` or future v1 `photo`                                                                                                                             |
| Referral + PCP columns                                                      | `/api` or future v1 (`referral_source`, `sub_referral_source`, physicians)                                                                              |
| `crm_segment`, `unread_inbound_message_count`                               | `/api` or future v1 (Suno fixed code set on `crm_segment` — translated to Quiver `CRM_SEGMENTS`)                                                        |
| `ehr_created_at`                                                            | Suno `created_at` (or `created_on` / `inserted_at`) on all list resources; informational — excluded from hash recipes                                   |
| `ehr_updated_at`                                                            | Suno `updated_at` (or `modified_at` / `modified_on`) on v1 and/or `/api` overlay; drives incremental sync watermarks; distinct from Quiver `updated_at` |

`deactivated_at` on the patient (and visit) is a **discard** tombstone from feed `*_discarded_at` (empty cell → present null). API harvest does **not** map v1 `is_active` (or appointment canceled) onto `deactivated_at`. `patient_is_active` is a different vendor flag (inactive-but-retained) and is not projected. Policy / clinic / tag / referral catalog rows still map `is_active === false` onto catalog `deactivated_at`. Device `deactivated_at` is only a parseable `/v1/devices/` `returned_at` — harvest omits the key when that cell is empty so last-writer `Object.assign` cannot clear a historical deactivation. CSV `Discarded At` is `discarded_at`; CSV `Is Active` is CSV-owned `is_active`. Serial, model, and ear stay API-owned; the nightly hearing-aid file overlays unique columns and may thin-insert when the API never listed that product.

**Practice scope:** Suno `practice` (including `practice.id`) stays in `cdr_source_capture.raw_payload` and in the v1 **hash** projection (`practice` subset in `sunoPatientHashRecipe.ts`) for dedup. There is **no** `ehr_practice_id` on `cdr_patient`; bind the vendor practice to the org via **`org.ehr_practice_id`** (and `org.ehr_system`) so ingest can assert payloads match the configured practice.

### `cdr_patient_policy`

**Canonical source:** Suno `GET /v1/insurance-policies/` (practice-wide list, `updated_at__gte` after the first catch-up), via `projectCdrPatientPolicyFromSunoInsuranceV1`. Nested `GET /v1/insurance-policies/?patient={ehrId}` runs only on a **watermarked incremental** patient walk (both `patient` and `patient_policy` watermarks set) so a newly listed patient still gets policies that did not themselves change. Unscoped incremental walks, first patient-CSV apply, and full walks are list-only. Crash retries the first-CSV catch-up while `harvest_state.policyCatchUpAfterCsvGate` is missing (lost-lease / fatal still skip `harvest_state`). A successful finishing write keeps the stamp and advances `patient_policy.updatedThrough` to run start — stamp present plus a null watermark is not the healthy end state. The Hub `/api/patients` `managed_care_plan` overlay (`projectManagedCarePolicyFromSunoApi`) is a **degraded fallback** when only plan id/name/notes/carrier are available.

| Column                         | Source (Suno `/v1/insurance-policies/`)                                               |
| ------------------------------ | ------------------------------------------------------------------------------------- |
| `ehr_id`                       | `id`                                                                                  |
| `carrier_name`                 | `insurer.name`                                                                        |
| `plan_name`                    | `plan_name`                                                                           |
| `plan_notes`                   | `notes`                                                                               |
| `member_id`                    | `policyholder_member_id`                                                              |
| `group_number`                 | `policyholder_group_number`                                                           |
| `effective_date`               | `effective_date`                                                                      |
| `expiration_date`              | `expiration_date`                                                                     |
| `payer_id`                     | `insurer.payer_id`                                                                    |
| `hearing_benefit_amount_cents` | `hearing_benefit` (decimal string → cents)                                            |
| `deductible_amount_cents`      | `deductible`                                                                          |
| `copay_amount_cents`           | `copay`                                                                               |
| `has_hearing_aid_benefit`      | `has_hearing_aid`                                                                     |
| `policy_type`                  | `policy_type` → Quiver `POLICY_TYPES` (see [§ Suno code sets](#suno-code-sets))       |
| `policy_rank`                  | `type` → Quiver `POLICY_RANKS` (**not** `policy_type`)                                |
| `payer_type`                   | Suno `coverage_type` → Quiver `PAYER_TYPES` (see [§ Suno code sets](#suno-code-sets)) |
| `policyholder_relationship`    | `policyholder_relationship` → Quiver `POLICYHOLDER_RELATIONSHIPS`                     |
| `verified_at`                  | `verified` (true → `ehr_updated_at` or ingest time)                                   |
| `ehr_updated_at`               | `updated_at` / `modified_at` / `modified_on`                                          |
| `ehr_created_at`               | `created_at` / `created_on` / `inserted_at`                                           |
| `ehr_carrier_id`               | `insurer.id`                                                                          |
| `deactivated_at`               | `is_active === false`                                                                 |

**Deferred to `raw_payload` (no column):** all `policyholder_*` PII beyond relationship code, insurer address/contact fields beyond `payer_id`/`id`, `insurance_card_*`, embedded `patient` object.

**Overlay fallback** (`managed_care_plan` on `/api/patients`): `ehr_id`, `plan_name`, `plan_notes`, `carrier_name` from plan id/name/notes and `managed_care_provider.name`.

## Adapter and deduplication

- **Projections:** `projectCdrPatientFromSunoV1`, `mergeCdrPatientFromSunoApiOverlay`, `projectCdrPatientPolicyFromSunoInsuranceV1`, `projectManagedCarePolicyFromSunoApi` in [`sunoPatientProjections.ts`](../apps/api/src/cdr/adapters/suno/sunoPatientProjections.ts); `projectLocationFromSunoClinicV1` in [`sunoClinicProjections.ts`](../apps/api/src/cdr/adapters/suno/sunoClinicProjections.ts) (writes **`location`**, not a separate clinic table); `projectCdrEhrUserFromSunoV1` in [`sunoEhrUserProjections.ts`](../apps/api/src/cdr/adapters/suno/sunoEhrUserProjections.ts).
- **HTTP client:** [`SunoClient.ts`](../apps/api/src/cdr/adapters/suno/SunoClient.ts) — bearer auth against the resolved Suno API base URL (Platform admin → Platform settings; default `https://prod.suno.tech`). `SUNO_API_BASE_URL` remains a break-glass env override. List endpoints accept optional `updatedSince` → `updated_at__gte` + `ordering=updated_at` for incremental harvest. Clinic, tag, managed-care plan, and referral-source lists union an omit pass with `is_active=false` (`is_active=false` is Django only-inactive; the omit pass returns live rows). Staff cannot be filtered for inactive.
- **Inactive clinics:** re-harvest of a known clinic updates `location_ehr_link.deactivated_at` only (the Location stays operator-owned). **First insert** of a clinic that is already inactive creates the Location already deactivated so a long-closed site does not appear as a live IWMS Location.
- **Insurer names:** there is no `GET /v1/insurers/`. CSV insurer / `patient_primary_insurer` strings soft-resolve against distinct `cdr_patient_policy.carrier_name` (and `ehr_carrier_id` when present). Unresolved names stay null. Walking policies to synthesize a catalog is out of scope.
- **EHR timestamps:** [`sunoEhrTimestamps.ts`](../apps/api/src/cdr/adapters/suno/sunoEhrTimestamps.ts) — `parseEhrCreatedAt`, `parseEhrUpdatedAt`, `applyEhrTimestamps` on all Suno projections. Timestamps are **excluded** from hash recipes (no `hash_version` bump when Suno adds them).
- **Ingest order:** clinic → ehr_user → appointment_type → tag → managed_care_plan → referral_source → patient (watermarked incremental only: nested `?patient=` after each patient commits) → patient_policy (practice-wide list) → visit → device. The **`clinic`** kind upserts **`location`**; **`ehr_user`** upserts **`cdr_ehr_user`**. If a policy references a patient not yet in `cdr_patient`, ingest projects the embedded `patient` block from the insurance-policy payload when it matches `org.ehr_practice_id`. **Hydrate metadata** stops after `referral_source`.
- **Hash (patient):** `buildSunoPatientV1HashInput` + `hashSunoPatientV1Payload` in [`sunoPatientHashRecipe.ts`](../apps/api/src/cdr/adapters/suno/sunoPatientHashRecipe.ts). Recipe **excludes** `emergency_*` and `tertiary_emergency_*` top-level keys from the hash input (version **1**) so deferred emergency data does not drive dedup churn; full payload remains in `raw_payload` when stored.
- **Hash (policy):** `buildSunoInsurancePolicyV1HashInput` + `hashSunoInsurancePolicyV1Payload` in [`sunoInsurancePolicyHashRecipe.ts`](../apps/api/src/cdr/adapters/suno/sunoInsurancePolicyHashRecipe.ts) for `ehr_record_kind = patient_policy`. Prunes `insurer` to `{id, name, payer_id}`; excludes embedded `patient`, card image URLs, and vendor timestamps.
- **Code translation:** Suno's numeric code sets (see below) are translated to Quiver-normalized codes at projection time via helpers in [`sunoCodeSets.ts`](../apps/api/src/cdr/adapters/suno/sunoCodeSets.ts) — CDR rows never store a raw Suno code. Unknown vendor values project to `NULL`.

## Suno code sets

Suno serves the following fields as **bare integers** referencing fixed, **non-clinic-modifiable** enumerations. They are vendor namespaces — different EHR vendors will collide on the same integers with different meanings — so the adapter translates them to Quiver-normalized vocabularies in `@quiver/types` before writing to `cdr_patient`. Reference table:

| Suno field                         | Suno code → label                                                                                                                                  | Quiver vocabulary (DB target)                                                                                                       |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `phone_type`                       | 1=Mobile · 2=Landline · 3=Work                                                                                                                     | [`PHONE_TYPES`](../packages/types/src/phoneTypes.ts) → `cdr_patient.phone_type`                                                     |
| `secondary_phone_type`             | _same as `phone_type`_                                                                                                                             | [`PHONE_TYPES`](../packages/types/src/phoneTypes.ts) → `cdr_patient.secondary_phone_type`                                           |
| `title`                            | 1=Dr · 2=Mr · 3=Mrs · 4=Ms                                                                                                                         | [`PERSON_TITLES`](../packages/types/src/personTitles.ts) → `cdr_patient.title`                                                      |
| `marital_status`                   | 1=Single · 2=Married · 3=Divorced · 4=Domestic Partner · 5=Legally Separated · 6=Widowed · 99=Other                                                | [`MARITAL_STATUSES`](../packages/types/src/maritalStatuses.ts) → `cdr_patient.marital_status`                                       |
| `preferred_communication_method`   | 1=Text/SMS · 2=Email · 3=Voice Call · 4=Direct Mail · 5=Do Not Contact · 6=Fax                                                                     | [`COMMUNICATION_METHODS`](../packages/types/src/communicationMethods.ts) → `cdr_patient.preferred_communication_method`             |
| `crm_segment`                      | 1=Prospect · 2=Not Converted · 3=HA User · 4=End of Warranty                                                                                       | [`CRM_SEGMENTS`](../packages/types/src/crmSegments.ts) → `cdr_patient.crm_segment`                                                  |
| `policy_type` (insurance policy)   | 1=Commercial · 2=PPO · 3=HMO · 4=EPO · 5=POS · 6=SNP · 7=Medicaid · 8=Workers Compensation · 9=Third Party · 10=Medicare · 11=Supplement · 12=HDHP | [`POLICY_TYPES`](../packages/types/src/policyTypes.ts) → `cdr_patient_policy.policy_type`                                           |
| `type` (insurance policy)          | 1=Primary · 2=Secondary · 3=Tertiary · 99=Other                                                                                                    | [`POLICY_RANKS`](../packages/types/src/policyRanks.ts) → `cdr_patient_policy.policy_rank`                                           |
| `coverage_type` (insurance policy) | 1=Medicare · 2=Medicaid · 3=TRICARE · 4=CHAMPVA · 5=Group Health Plan · 6=FECA Black Lung · 99=Other                                               | [`PAYER_TYPES`](../packages/types/src/payerTypes.ts) → `cdr_patient_policy.payer_type` (Suno field name is misleading)              |
| `policyholder_relationship`        | 0=Self · 1=Spouse · 2=Sibling · 3=Parent · 4=Child · 5=Partner · 6=Caregiver · 99=Other                                                            | [`POLICYHOLDER_RELATIONSHIPS`](../packages/types/src/policyholderRelationships.ts) → `cdr_patient_policy.policyholder_relationship` |
| `contact_relationship` (patient)   | policyholder set plus 7=Friend · 8=Grandchild · 9=Guardian · 10=Relative · 99=Other                                                                | [`CONTACT_RELATIONSHIPS`](../packages/types/src/contactRelationships.ts) — no `cdr_patient` column yet (deferred)                   |
| `status` (appointment)             | 0=Draft · 1=Unconfirmed · 2=Confirmed · 3=Canceled · 4=No Show · 5=Arrived · 6=Ready · 7=Rescheduled · 99=Completed                                | [`APPOINTMENT_STATUSES`](../packages/types/src/appointmentStatuses.ts) → `cdr_visit.status` (varchar key)                           |

**Visit timestamps (appointments → `cdr_visit`):**

| Suno / projection                        | `cdr_visit` column                  | Notes                                                                                     |
| ---------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------- |
| `start_moment` / `end_moment`            | `scheduled_at` / `scheduled_end_at` | Booked slot start and end; reliable for capacity and visit-length metrics.                |
| Status timeline first **Arrived** (5)    | `started_at`                        | Operational check-in stamp, not encounter start.                                          |
| Status timeline first **Completed** (99) | `ended_at`                          | Operational close-out stamp; staff often set this hours or days after the patient leaves. |

The span `started_at` → `ended_at` is **not** a reliable encounter duration. VCP Planner visit-time actuals use **scheduled slot length** (`scheduled_at` → `scheduled_end_at`, else appointment-type default) until close-out hygiene improves; actual-time hydration may be revisited later.

| `type` (device / line item) | 1=Service · 2=Hearing Aid · 3=Accessory · 4=Fee · 5=Supply · 6=Cochlear Implant (Suno `/v1/devices/` int; Line Items / Payments CSV `Type` label) | [`PRODUCT_TYPES`](../packages/types/src/productTypes.ts) → `cdr_patient_device.type_code`, `cdr_line_item.type_code` (char 4) |
| `subtype` (device / line item) | 1=Receiver · 2=Earmold · 3=Tube · 4=Dome · 5=Battery · 6=Charger · 7=Warranty · 8=Repair · 9=Remote · 10=Shipping & Handling · 11=Exam · 12=Restocking · 13=Service Plan · 999=Other | [`PRODUCT_SUBTYPES`](../packages/types/src/productSubtypes.ts) → `cdr_patient_device.subtype_code`, `cdr_line_item.subtype_code` (char 4) |

**Product type disambiguation:** Devices use Suno **numeric** `type`/`subtype` from `/v1/devices/`. Line items and payment→line matching use Suno **CSV display labels** (`Type`/`Subtype` columns). Both project to the same Quiver `PRODUCT_TYPES` / `PRODUCT_SUBTYPES` 4-char codes.

**Insurance field disambiguation:** `policy_type` = plan product (PPO, HMO, …); `policy_rank` ← Suno `type`; `payer_type` ← Suno `coverage_type` (payer program category, not network shape).

Implementation notes:

- Source-of-truth tables and Suno → Quiver helpers live in [`sunoCodeSets.ts`](../apps/api/src/cdr/adapters/suno/sunoCodeSets.ts) (`SUNO_PHONE_TYPES`, `SUNO_PERSON_TITLES`, `SUNO_MARITAL_STATUSES`, `SUNO_COMMUNICATION_METHODS`, `SUNO_CRM_SEGMENTS`, `SUNO_POLICY_TYPES`, `SUNO_POLICY_RANKS`, `SUNO_PAYER_TYPES`, `SUNO_POLICYHOLDER_RELATIONSHIPS`, `SUNO_CONTACT_RELATIONSHIPS`, `SUNO_APPOINTMENT_STATUSES`, `SUNO_PRODUCT_TYPES`, `SUNO_PRODUCT_SUBTYPES`, `SUNO_PRODUCT_TYPE_LABELS`, `SUNO_PRODUCT_SUBTYPE_LABELS`, plus `sunoProductTypeToCode`, `sunoProductSubtypeToCode`, `sunoProductTypeLabelToCode`, `sunoProductSubtypeLabelToCode`). `SUNO_CODE_SET_VERSION` is **5** (Jun 2026 Suno code-set reference; 1-based product types).
- The Quiver codes are stable and **owned by Quiver**; they intentionally do not mirror Suno's numbering. `marital_status` Suno `99` (Other) maps to Quiver code `7` (`other`); all other Suno codes happen to share their numeric value with the seeded Quiver code today but **must not** be assumed equal — always go through the helper.
- The `raw_payload` on the matching `cdr_source_capture` row keeps the original Suno integer, so any future translation issue is recoverable by re-projecting.
- Bump `SUNO_CODE_SET_VERSION` and review the projection when Suno publishes a new value (or moves an existing one). When adding a value with no Quiver equivalent, extend the Quiver vocabulary first, then the Suno table.

## Appointment harvest

Suno `/v1/appointments/` supports two query modes:

| Mode                  | Query params                                                                 | When used                                                                        |
| --------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| **Incremental**       | `updated_at__gte` + `ordering=updated_at`                                    | **Refresh API data** and **Break-glass full harvest** (default incremental path) |
| **Windowed backfill** | `from_moment` (+ optional `to_moment`; max 180-day span without `to_moment`) | **Sync appointments from date** only                                             |

**Record kinds:** `appointment_type` (hash v1: [`sunoAppointmentTypeHashRecipe.ts`](../apps/api/src/cdr/adapters/suno/sunoAppointmentTypeHashRecipe.ts)) and `visit` (hash v1: [`sunoAppointmentHashRecipe.ts`](../apps/api/src/cdr/adapters/suno/sunoAppointmentHashRecipe.ts)).

**Harvest order:** `clinic` → `ehr_user` → `appointment_type` → `tag` → `managed_care_plan` → `referral_source` → `patient` (watermarked incremental: nested policies) → `patient_policy` (practice-wide list) → `visit` → `device`.

**Appointment types:** iterate each org `location` with `ehr_id`; `GET /v1/clinics/{ehr_id}/appointment-types/` returns a bare array. Identical `(org_id, ehr_system, ehr_id)` dedupes to one `cdr_appointment_type` row even when seen from multiple clinics. Full per-clinic pull every run (small lists; no incremental watermark).

### Incremental sync (Refresh API data)

**Refresh API data** (`POST …/ehr-connection/sync` with `{ mode: "incremental" }`, default) pulls only records changed since the last successful run per kind. It does not import practice files. The API returns 422 while `patient_csv_imported_at` is null **or** `pending_file_import_at` is set (Import pending drain). 409 stays already-running.

| Kind           | Suno endpoint                                                | Watermark key                                                                                                                                                                         |
| -------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| clinic         | `/v1/clinics/`                                               | `harvest_state.incremental.clinic.updatedThrough`                                                                                                                                     |
| ehr_user       | `/v1/staff/`                                                 | `harvest_state.incremental.ehr_user.updatedThrough`                                                                                                                                   |
| patient        | `/v1/patients/`                                              | `harvest_state.incremental.patient.updatedThrough`                                                                                                                                    |
| patient_policy | `/v1/insurance-policies/` (`updated_at__gte` after catch-up) | `harvest_state.incremental.patient_policy.updatedThrough`. The list kind owns this watermark. Watermarked incremental also nests `?patient=` for yielded patients (no policy filter). |
| visit          | `/v1/appointments/`                                          | `harvest_state.incremental.visit.updatedThrough`                                                                                                                                      |
| device         | `/v1/devices/`                                               | `harvest_state.incremental.device.updatedThrough`                                                                                                                                     |

After each kind completes without error, its watermark advances to the **run start time** (ISO string). Overlap is safe — capture dedup absorbs re-seen rows. A failed kind does **not** advance its watermark. The first practice-wide policy run after this channel shipped nulls a stale `patient_policy.updatedThrough` (it had been advanced from patient success) and pulls the unscoped list once — minutes-to-longer for a large catalog, not a 6-hour patient walk. The first patient-CSV apply (gate open, `policyCatchUpAfterCsvGate` missing) does the same: it nulls that watermark in memory and lists unscoped; a successful finish stamps the catch-up and advances the watermark to run start. Crash retries while the stamp is missing. Any practice that already has `patient_csv_imported_at` and no stamp takes that one-time unscoped list on the next incremental (minutes-to-longer per already-gated org after this lands). Later watermarked ticks use `updated_at__gte` and nest `?patient=` for yielded patients. Nested failures skip that patient, increment skipped counts, log `CDR harvest nested patient_policy failed`, and record `nested_patient_policy_failures` on the run; they do not hold the patient watermark, appear in `kind_errors`, or make the run `partial` by themselves. Failed nested ids are retried on a later **watermarked** incremental tick (cleared if this run's unscoped/full policy list succeeds). A failed **list** kind is a `patient_policy` kind error and does not advance the policy watermark.

**Scheduled incremental** with a null `patient` / `visit` / `line_item` watermark **skips** that kind (no unscoped patient list, no 180-day visit bootstrap, no unfiltered sale-item sweep). Init on gate-open fills those watermarks from the patient file’s `max_source_updated_at` when this tick opened the gate and that max is non-null, otherwise `run.startedAt`, and persists `harvest_state` immediately after the walker — including on an Import-pending drain that still has files remaining. A later tick must not overwrite those watermarks with its own `run.startedAt`.

**Queued `pending_full_resync_at`** is due-now **watermarked incremental** (`source_ref = suno-scheduled-incremental`), not `mode: full`. The flag clears only when a dual-write kind (`patient`, `visit`, or `line_item`) is in `kindsSucceeded`. Day 0 skip-on-null retains the flag (metadata-only until the first patient CSV). A gated `partial` that wrote metadata and failed all three dual-write kinds retains it.

**Attended Full resync** (`{ mode: "full" }`) ignores incremental watermarks and re-pulls full lists (visits use windowed backfill from `EARLIEST_BACKFILL_EPOCH`). Policy / device / sale-item / NOAH still wait on the first patient CSV. The unwatermarked sale-item service-date sweep is break-glass on a **gated** attended Full, not a refresh.

Run summaries record `harvest_mode`, `records_created_by_kind`, `records_updated_by_kind`, and `records_unchanged_by_kind` in `cdr_ingestion_run.errors_summary`.

### Historical appointment backfill

Explicit history uses **Sync appointments from date** (`POST …/sync-appointments` with `fromMoment`). Cursors in `harvest_state.appointments` track backward progress only:

- `backfillFromMoment` — earliest ingested moment (advances backward)
- `backfillCompletedAt` — set when history reaches `EARLIEST_BACKFILL_EPOCH` (default now − 5y; `SUNO_APPOINTMENT_BACKFILL_EARLIEST_EPOCH` env override)

The former `forwardThroughMoment` forward catch-up cursor is **superseded** by the visit incremental watermark above.

Per-window results appear in `cdr_ingestion_run.errors_summary.appointment_windows[]`. A failed window does not advance its cursor.

## Sale items — API harvest

> **Live (Phase 6 / 7).** Attach-only during **Refresh API data** after `billing_ids_remapped_at`. While that stamp is null and billing facts exist, sale-item harvest skips so it cannot write a numeric sibling beside an unremapped synthetic. Payer-split columns (`patient_responsibility_cents`, `insurer_responsibility_cents`, `billable`) are API-owned and live; the feed omits them. A full service-date sweep after a watermark reset is break-glass (gated attended Full), not refresh. See [Suno file feed — architecture](./suno-file-feed-architecture.md).

Suno `GET /v1/sale-items/` requires **`after_service_date`** and **`before_service_date`** (max 365-day span, filters on `service_date`). It also supports **`updated_at__gte`** + **`ordering=updated_at`** (confirmed in testing).

**Harvest kind:** `line_item` — runs as step 8 in **Refresh API data** / **Break-glass full harvest** (after `device`).

**Dual constraint model:** each run sweeps `[earliestBackfillEpoch, now]` in ≤365-day service-date windows. `earliestBackfillEpoch` reuses `SUNO_APPOINTMENT_BACKFILL_EARLIEST_EPOCH` (default now − 5y; no dedicated sale-item env in v1). In **incremental** mode each window also passes `updated_at__gte` from the per-kind watermark (`harvest_state.incremental.line_item.updatedThrough`). This catches edits to old sales (recent `updated_at`, old `service_date`) that a single recent window would miss. On successful completion the watermark advances to the run start time (both **Refresh API data** and **Break-glass full harvest**); a failed kind does not advance.

**Attach-existing-only:** the sale-items payload has no patient/clinic/staff/status. The API `sale` integer equals the **invoice number** shown in the Suno UI (same as CSV `Invoice No.` → `cdr_invoice.ehr_id`, stored as the raw trimmed invoice number). Line items are ingested only when that invoice already exists in CDR (typically from a prior Line Items CSV import). Orphan lines (no matching invoice) are skipped.

**Orphan recovery:** if **Refresh API data** saw sale items before their parent invoices existed (CSV not yet imported), those lines are skipped and incremental runs will not re-pull them unless Suno bumps their `updated_at` past the watermark. After importing **Line Items CSV**, run **Break-glass full harvest** to sweep all service-date windows without an `updated_at__gte` filter, attach previously-orphaned lines, and advance the line_item watermark.

**Line `ehr_id`:** the API's stable numeric `id` (not the CSV synthetic `{invoiceNo}:{occurrence}` scheme). Clinics using both CSV and API paths may have duplicate line rows until CSV is retired. **Payments CSV side effect:** when both CSV and API lines exist on the same invoice, `resolvePaymentLineItemId` may find multiple matches (same type/subtype/description) and leave `cdr_payment.line_item_id` null.

**Projection gaps (API v1):** `type_code`/`subtype_code` (needs products endpoint), `cost_cents`, paid/adjusted/returned amounts, and CSV-only fields (`serial_number`, `tier`, `referral_source`, `sub_referral_source`). Nightly `line_item` files write `type_code` and `subtype_code` from `item_type` and `item_subtype` when the label maps; sale-item HTTP harvest still leaves those codes null until a products endpoint. `returned_at` / `exchanged_at` / `delivered_at` are projected when the capture is new; unchanged hashes do not re-project existing rows. Full payload remains in `cdr_source_capture.raw_payload`.

## Billing — Line Items CSV (v1)

**Export path:** Suno → **Reports → Sales → Line Items** (turn off all filters) → download CSV (42 columns, case-sensitive header).

**Import:** Platform admin → org → **Data file imports** → **Break-glass UI-report CSVs** (closed by default) → **Import billing CSV** → `POST /api/orgs/:slug/ehr-connection/import-billing-csv` (`import_mechanism = batch_file`). Nightly `sale` / `line_item` files are the bulk path; after `billing_ids_remapped_at` this upload is update-only.

### Column mapping (selected)

| CSV column                                                           | CDR destination                                                                                                                                              |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Invoice No.`                                                        | `cdr_invoice.ehr_id`; capture group key                                                                                                                      |
| `Service Date`                                                       | `cdr_invoice.issued_at`                                                                                                                                      |
| `Status`                                                             | `cdr_invoice.status` (`Completed` → `completed`, `Ready To Bill` → `ready_to_bill`, `Draft` → `draft`, `In Billing` → `in_billing`, `Canceled` → `canceled`) |
| `Patient ID`                                                         | patient lookup (`cdr_patient.ehr_id`)                                                                                                                        |
| `Item`                                                               | `cdr_line_item.description`                                                                                                                                  |
| `Quantity`                                                           | `cdr_line_item.quantity`                                                                                                                                     |
| `Unit Price`                                                         | `cdr_line_item.unit_amount_cents`                                                                                                                            |
| `Line Total`                                                         | `cdr_line_item.total_amount_cents`                                                                                                                           |
| `Returned At` / `Exchanged At` / `Delivered At`                      | `cdr_line_item.returned_at` / `exchanged_at` / `delivered_at`                                                                                                |
| `Serial Number` / `Tier` / `Referral Source` / `Sub-Referral Source` | `cdr_line_item.serial_number` / `tier` / `referral_source` / `sub_referral_source`                                                                           |
| CPT, Type, payment source, staff, clinic, tax, cost, paid/adjusted   | Projected to `cdr_invoice` / `cdr_line_item` on import; full CSV row remains in `cdr_source_capture.raw_payload`                                             |

Patient first/last name columns are **not** stored in slim capture (PHI minimization).

### Capture + hash

One `cdr_source_capture` per invoice group (`ehr_record_kind = invoice`) with embedded `lines[]`. Hash recipe: [`sunoInvoiceCsvHashRecipe.ts`](../apps/api/src/cdr/adapters/suno/sunoInvoiceCsvHashRecipe.ts) v1.

### Synthetic line `ehr_id`

CSV has no stable line-item id. Lines use `{invoiceNo}:{occurrenceKey}` where `occurrenceKey` is a content hash plus 1-based occurrence index among duplicate rows within the invoice (bilateral HA dispenses).

## Billing — limitations (CSV v1)

- Break-glass UI-report export from **Reports → Sales → Line Items** (all filters off) + upload (not part of **Refresh API data**; nightly `sale` / `line_item` is the bulk path)
- Patients must exist in CDR before import
- Overlapping re-exports dedupe unchanged invoices
- Export date/filter scope is whatever the operator chose in Suno

Full list: [clinical-data-repository-architecture.md § Billing CSV limitations](./clinical-data-repository-architecture.md#billing-csv-limitations-v1).

## Billing — Payments CSV (v1)

**Export path:** Suno UI → **Reports → Payments** — enable **Refunds** and **Credit Payments**; include all 29 columns.

**Import:** Platform admin → org → **Data file imports** → **Break-glass UI-report CSVs** (closed by default) → **Import payments CSV** → `POST /api/orgs/:slug/ehr-connection/import-payments-csv`. Nightly `payment` / `refund` files are the bulk path; after remap this upload is update-only.

| CSV column                                                  | CDR destination                                             |
| ----------------------------------------------------------- | ----------------------------------------------------------- |
| `Invoice Number`                                            | `cdr_payment.invoice_id` (FK lookup)                        |
| `Date`                                                      | `cdr_payment.paid_at`                                       |
| `Patient ID`                                                | patient lookup; skip if missing                             |
| `Clinic`, `Staff`                                           | name columns + FK resolve (same as line items)              |
| `Payment Method`, `Transaction Type`, `Amount`              | fact columns                                                |
| `Product Type`, `Product Subtype`, `Description`            | import-time keys for `line_item_id` (not stored on payment) |
| `Tilled *`, `QBO ID`, `Sync Status`, `Supervising Provider` | capture only                                                |

One capture per row (`ehr_record_kind = payment`). `ehr_id` = `Charge ID` when present, else synthetic `{invoiceNo}:{occurrenceKey}`.

## Billing — future API harvest

> **Live (Phase 6).** `sale.csv`, `payment.csv`, `refund.csv`, and `adjustment.csv` replace “when Suno ships sales/payments endpoints.” UI-report Line Items / Payments CSV stays break-glass and update-only after the remap stamp. The checklist below remains the live Partner-API gap list. See [Suno file feed — architecture](./suno-file-feed-architecture.md).

**Vendor ask checklist:**

- [ ] Partner **sales/invoices** endpoint with patient, clinic, staff, status, payment source, and invoice-level totals (needed to create/enrich `cdr_invoice` without CSV)
- [ ] Partner **products** endpoint (resolve `product` id → type/subtype labels for `cdr_line_item.type_code`/`subtype_code`)
- [ ] Partner **payments** endpoint (replace Payments CSV import)
- [x] Partner sale-items list: `/v1/sale-items/` with stable line-item ids, service-date windowing, and `updated_at__gte` filtering — **live** (line-item attach-only harvest)
- [ ] Pagination and practice scoping on any new billing endpoints (same as other v1 lists)
- [ ] Status enum documentation matching CSV values
- [ ] OpenAPI spec

## Outstanding API billing gaps

Even with sale-items API harvest live, the billing API path is **incomplete**. CSV imports remain required for several areas:

| Gap                            | Impact                                                                                                                                                                                                                       | Workaround (v1)                                                                                                             |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **No sales/invoices endpoint** | Cannot create or enrich `cdr_invoice` from API; no patient, clinic, staff, status, payment source on sale-items payload                                                                                                      | Import Line Items CSV first; API sale-items attach lines to existing invoices only                                          |
| **No products endpoint**       | `product` is a bare integer id; `type_code`/`subtype_code` stay null on API-sourced lines                                                                                                                                    | Nightly `line_item` files write the codes from `item_type` / `item_subtype`. UI-report CSV still maps Type/Subtype columns. |
| **No payments endpoint**       | No API harvest for `cdr_payment`; payment→line linking unavailable via API                                                                                                                                                   | Payments CSV import (`CdrPaymentsCsvImportService`)                                                                         |
| **Line-item column gaps**      | API omits cost, paid/adjusted/returned amounts, serial, tier, referral vs CSV; dates are projected on new captures only. Payer split (`patient_responsibility`, `insurer_responsibility`, `billable`) is live and API-owned. | CSV import for CSV-owned columns; payer split fills on the next API sighting                                                |

**Migration considerations:** new hash recipes at higher `hash_version` when invoice API lands; CSV rows with synthetic line ids remain valid; optional backfill to native API ids when endpoints ship. See [clinical-data-repository-architecture.md § Billing — path to API harvest](./clinical-data-repository-architecture.md#billing--path-to-api-harvest).

## Patient intake form harvest (GET-only)

When a practice has an active `cdr_intake_form_assignment`, the `intake_submission` ingest graph node pulls completed submissions incrementally via `GET /v1/forms/:formId/submissions/` using `updated_at__gte` from `cdr_intake_sync_state.submissions_updated_through` (advanced monotonically via SQL `CASE` only after a clean run completes). Operator schema proposals call `GET /v1/forms/:formId/` on demand and never read patient answers.

- Only completed submissions are imported; drafts and in-progress submissions are skipped.
- A dedicated 5-minute visit-day pull (Lane B inside `cdr_visit_window`, bounded to concurrency 2 with a 60-second budget and dedicated `cdr_intake_visit_day_lease`) refreshes intake submissions alongside appointment/patient visit-window syncs without sharing Lane A's org ingest lease.
- Deactivating an assignment stops all Suno form HTTP calls on the next scheduled and visit-day ticks while leaving existing snapshots and unmatched rows readable.
