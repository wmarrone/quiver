# Suno Hub — CDR patient sync

> Companion to [Clinical Data Repository — Architectural Reference](clinical-data-repository-architecture.md). Implements the Cursor plan **CDR patient Suno fields** ([`../.cursor/plans/cdr_patient_suno_fields_f597414c.plan.md`](../.cursor/plans/cdr_patient_suno_fields_f597414c.plan.md)).

## Deferred scope (first build)

Per plan §0 — **not** modeled as discrete columns, **not** primary Suno extension asks: `box_folder_id`, scheduling moments, nested appointments → `cdr_visit`, discrete emergency-contact columns (v1 emergency fields may still appear in `cdr_source_capture.raw_payload`).

## Suno surfaces — assumptions and vendor checklist

| Surface           | Example                         | Role                                                                                       |
| ----------------- | ------------------------------- | ------------------------------------------------------------------------------------------ |
| Partner REST (v1) | `GET …/v1/patients/`            | Default roster/demographics source.                                                        |
| Internal-style    | `GET …/api/patients/?query={…}` | Optional overlay for fields not yet on v1; **not** assumed stable until Suno contracts it. |

**Checklist for Suno (confirm before production ingest):**

- [ ] Partner sync is **`/v1/`** list + **`/v1/patients/{id}/`** detail only, or is **`/api/patients`** + `query` supported for third parties?
- [ ] Does patient **detail** on v1 expose Tier 1–4 fields from the plan (managed care, referral, comms, PCP/referring, tags) when the list does not?

## Frozen discrete column allowlist (first build)

Mapped into schema by migration `CdrInitialSchema1745645100001` and [`apps/api/src/cdr/adapters/suno/`](../apps/api/src/cdr/adapters/suno/).

### `cdr_patient` (additive)

| Column                                                                      | Source (conceptual)                                                                                                                                                                    |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `middle_name`, `preferred_name`, `display_full_name`                        | v1 name fields / `full_name`                                                                                                                                                           |
| `gender`                                                                    | v1 `gender` (+ `gender_other` merged in adapter when needed)                                                                                                                           |
| `address_line1`, `address_line2`, `city`, `state`, `country`, `postal_code` | v1 primary address                                                                                                                                                                     |
| `preferred_clinic_ehr_id`, `preferred_provider_ehr_id`                      | v1 `preferred_clinic.id`, `preferred_provider` id                                                                                                                                      |
| `preferred_communication_method`, `do_not_email`, `do_not_message`          | `/api` overlay or future v1                                                                                                                                                            |
| `photo_url`                                                                 | `/api` or future v1 `photo`                                                                                                                                                            |
| Referral + PCP columns                                                      | `/api` or future v1 (`referral_source`, `sub_referral_source`, physicians)                                                                                                             |
| `crm_segment`, `unread_inbound_message_count`                               | `/api` or future v1                                                                                                                                                                    |
| `ehr_updated_at`                                                            | Suno patient `updated_at` (or confirmed name) on v1 and/or `/api` overlay; **pending Suno partner API** — not Hub `last_accessed` (chart open time); distinct from Quiver `updated_at` |

`deactivated_at` continues to reflect vendor inactive state (e.g. v1 `is_active === false`).

**Practice scope:** Suno `practice` (including `practice.id`) stays in `cdr_source_capture.raw_payload` and in the v1 **hash** projection (`practice` subset in `sunoPatientHashRecipe.ts`) for dedup. There is **no** `ehr_practice_id` on `cdr_patient`; bind the vendor practice to the org via **`org.ehr_practice_id`** (and `org.ehr_system`) so ingest can assert payloads match the configured practice.

### `cdr_patient_policy`

| Column       | Source                         |
| ------------ | ------------------------------ |
| `plan_notes` | Suno managed care plan `notes` |

Existing `carrier_name` / `plan_name` / `ehr_id` map from `managed_care_provider.name`, plan `name`, plan `id` in the adapter when overlay is present.

## Adapter and deduplication

- **Projections:** `projectCdrPatientFromSunoV1`, `mergeCdrPatientFromSunoApiOverlay`, `projectManagedCarePolicyFromSunoApi` in [`sunoPatientProjections.ts`](../apps/api/src/cdr/adapters/suno/sunoPatientProjections.ts).
- **Hash:** `buildSunoPatientV1HashInput` + `hashSunoPatientV1Payload` in [`sunoPatientHashRecipe.ts`](../apps/api/src/cdr/adapters/suno/sunoPatientHashRecipe.ts). Recipe **excludes** `emergency_*` and `tertiary_emergency_*` top-level keys from the hash input (version **1**) so deferred emergency data does not drive dedup churn; full payload remains in `raw_payload` when stored.
