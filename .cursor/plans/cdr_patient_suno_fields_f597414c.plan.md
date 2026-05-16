---
name: CDR patient Suno fields
overview: Compare Suno `/v1/patients/` list payloads with the `/api/patients/?query=...` bundle, map gaps to Suno asks vs CDR schema. **First build defers** `box_folder_id`, scheduling hints + nested appointments, and discrete modeling of emergency contact blocks (v1 may still carry them in `raw_payload`).
todos:
  - id: confirm-suno-surfaces
    content: "Confirm with Suno: v1 list vs detail vs /api/patients for partner sync; which fields they will add to v1 (given deferred scope in plan §0)"
    status: completed
  - id: product-allowlist
    content: Product sign-off on revised tiers after §0 deferrals + discrete column allowlist
    status: completed
  - id: schema-migration
    content: Author additive cdr_patient (and related) migration + CdrPatient entity after field list is frozen
    status: completed
  - id: adapter-mapping
    content: Implement Suno adapter projections + hash recipe per ehr_record_kind when ingest lands
    status: completed
isProject: false
---

# CDR patient fields vs Suno Hub payloads

## 0. Scope — explicitly deferred (not in first build)

The following are **out of scope for the first CDR / Suno modeling pass**; do not add discrete columns, vendor asks, or adapter projections for them until product re-opens them.

| Deferred item | Notes |
|---------------|--------|
| **`box_folder_id`** | Omit from Suno extension asks and from `cdr_patient` for now. |
| **Scheduling hints** | `previous_appointment_moment`, `next_appointment_moment`, `following_appointment_moment` — no v1 ask, no denormalized visit instants on `cdr_patient` in this pass. |
| **Nested appointments** | `previous_appointment`, `next_appointment`, `following_appointment` objects — no population of `cdr_visit` (or snapshots) from this bundle in this pass. |
| **Emergency contact blocks** | v1 list still includes primary/secondary/tertiary emergency fields; they may appear in **`cdr_source_capture.raw_payload`** when ingesting v1, but **no dedicated CDR columns** or normalized emergency tables in this pass. |

Everything below is written **for the scope that remains** after these deferrals.

---

## Context

- **Standard API** sample: [`_sandbox/hub-api-responses/patients_list.json`](_sandbox/hub-api-responses/patients_list.json) — `http://prod.suno.tech/v1/patients/...`. One result object is a wide **demographics + contacts** record (`practice`, full address blocks, emergency contacts in payload only — **not modeled discretely in v1 pass**, see §0), `sex`/`gender`, `preferred_provider` as a **numeric id**, rich `preferred_clinic` object, etc.). A repo grep shows **no** `referral_source`, `managed_care`, `assigned_tags`, or `next_appointment` keys anywhere in this file.
- **React / internal-style API** sample: [`_sandbox/hub-api-manual-capture/patients_list.jsonc`](_sandbox/hub-api-manual-capture/patients_list.jsonc) — `http://prod.suno.tech/api/patients/...` with a **`query={...}`** field selection (documented on line 1). Results include **managed care**, **referral**, **tags**, **comms flags**, etc. **Scheduling-oriented fields** (moments + nested appointments) are **deferred** (§0); they remain background context for a later phase.
- **Current CDR** ([`apps/api/src/migrations/1745644800009-CdrInitialSchema.ts`](apps/api/src/migrations/1745644800009-CdrInitialSchema.ts), [`apps/api/src/entities/CdrPatient.ts`](apps/api/src/entities/CdrPatient.ts)): `given_name`, `family_name`, `date_of_birth`, `sex`, `email`, `phone`, `ehr_id`, `deactivated_at` — minimal scaffolding; [`cdr_patient_policy`](apps/api/src/migrations/1745644800009-CdrInitialSchema.ts) already exists for payer/plan-style rows.

Important nuance: differences are **not only "React has more"**. The React `query=` **omits** most of what `/v1/patients/` returns (no `practice`, no street-level address, no `sex` in the selected query string). Ingestion may still use **two projections** (demographics from v1, CRM/comms/referral-style fields from `/api` or extended v1) unless Suno unifies one list response — **without** the deferred scheduling pieces in §0.

---

## A. Fields the React scheduling payload has that the v1 list sample does not

Treat these as **candidates to request from Suno on the canonical integration surface** (ideally `/v1/patients/` list and/or `GET /v1/patients/{id}/` with the same shape), or to confirm are stable on `/api/patients` if v1 cannot be extended — **excluding §0 deferrals**.

**Top-level / simple**

| Area               | Fields (from jsonc + `query=` line 1)                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| Physicians         | `primary_care_physician` (`full_name`), `referring_physician` (`full_name`)                                                    |
| Referral           | `referral_source` (`id`, `name`, `referred_type`), `sub_referral_source` (`id`, `name`, `object_id`, `object_type`, `parent{id}`) |
| CRM                | `crm_segment` only (`box_folder_id` **deferred** — §0)                                                                         |
| Comms              | `preferred_communication_method`, `do_not_email`, `do_not_message`                                                             |
| Media              | `photo`                                                                                                                        |
| Managed care       | `managed_care_plan` (`id`, `name`, `notes`, `managed_care_provider{name}`)                                                   |
| Inbox              | `unread_inbound_message_count`                                                                                                 |
| Tags               | `assigned_tags` (large graph including nested `tag`, `created_by` with **presigned S3 URLs**)                                |
| Other              | `created_at_display` (display string), `last_accessed`                                                                         |

**Deferred (not in table above):** scheduling moments, nested appointments, `box_folder_id` — §0.

**Shape differences (same concept, different representation)**

| Concept              | v1 list sample                                                 | React sample                                                             |
| -------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `preferred_provider` | Scalar **user id** (e.g. `9130`)                               | **Object** (`id`, names, `title`, `is_active`, …)                        |
| `preferred_clinic`   | Rich clinic object (address, phone, fax, `google_place_id`, …) | **Subset** (`id`, `name`, `display_name`, `timezone`, `region` in query) |

For CDR you may only need **stable foreign keys** (`preferred_provider` id, `preferred_clinic` id) from either surface; expanded names are a "nice to have" on the list endpoint to avoid N+1 staff lookups.

---

## B. Rich data already in `/v1/patients/` that the React query does not pull (no Suno gap)

If ingestion uses the v1 list (or patient detail on v1), you can populate CDR **without** asking Suno for the React-only fields in §A — but you **can** add columns/tables for:

- `practice` (`id`, name, timezone)
- Name parts: `middle_name`, `preferred_name`, `suffix`, `title`, `name` / `full_name`
- `gender`, `gender_other`, `marital_status`
- Full **primary and secondary** address and contact channels (non-emergency)
- `age_years`, `phone_type`, `effective_email`, `is_active`, contact notes
- Full **preferred_clinic** address/geo/phone (stronger than city/state alone)

**Emergency contact blocks:** present on v1 payloads; **no discrete CDR extraction in this pass** (§0) — optional retention via full payload on `cdr_source_capture` only.

**Verify with Suno** whether `GET /v1/patients/{id}/` exposes any of the React-only fields (PCP, referral, managed care, tags) even if the list does not — that would reduce "must extend list" scope to what you truly need on roster sync.

---

## C. Recommended CDR direction (not mutually exclusive with Suno asks)

1. **`cdr_patient` expansions** (normalized, queryable): `ehr_practice_id`, `middle_name`, `preferred_name`, `full_name` or `display_name`, `is_active` / `deactivated_at` mapping from `is_active`, `city`, `state`, `country`, `postal_code`, line1/line2 (or one JSON column if you prefer fewer migrations), `gender` text, `preferred_clinic_ehr_id`, `preferred_provider_ehr_id`, `preferred_communication_method`, `do_not_email`, `do_not_message`, `photo_url` (or omit URL and store external ref if URLs are volatile PHI-adjacent). **No** `next_visit_scheduled_at` / `previous_visit_scheduled_at` in this pass (§0).
2. **Appointments / `cdr_visit`:** **Deferred** — no ingestion from nested appointment objects in this pass (§0). Revisit when scheduling returns to scope.
3. **Managed care:** Map `managed_care_plan` into **`cdr_patient_policy`** (`carrier_name` ← `managed_care_provider.name`, `plan_name`, optional `ehr_id` ← plan `id`, `plan_notes` if needed) or a dedicated extension if one patient can have multiple active plans.
4. **Tags / CRM:** Avoid storing full `assigned_tags` blobs with staff **photos/signatures** in MySQL; ask Suno for a **trimmed tag projection** (`tag.id`, `name`, `color`, `is_active`, assignment `created_at`) or a separate tags endpoint. Optionally `cdr_patient_measure` with a CRM class/type and small JSON — only if you need tags as clinical artifacts.
5. **Referral / physicians:** Either new narrow columns on `cdr_patient` (referral source id + name, PCP/referring names) or child rows — depends on reporting needs.

---

## D. Concrete ask list for Suno (prioritized, revised for §0)

**Tier 1 — data needed for CRM / policy / comms parity (no scheduling, no Box)**

- `managed_care_plan` (or equivalent) on v1 for sync into `cdr_patient_policy`.
- `referral_source` / `sub_referral_source` on v1 if CRM reporting matters.
- `do_not_email`, `do_not_message`, `preferred_communication_method`.

**Tier 2 — engagement / workflow**

- `unread_inbound_message_count`, `last_accessed`, `crm_segment`. (**`box_folder_id` deferred** — §0.)

**Tier 3 — clinical directory**

- `primary_care_physician`, `referring_physician` on v1 patient detail at minimum.

**Tier 4 — tags**

- Either v1 list includes **redacted/slim** `assigned_tags`, or a separate `GET /v1/patients/{id}/tags` with no presigned user media URLs.

**Deferred — do not ask Suno for these in the first pass (§0)**

- Appointment moments and nested next/previous/following appointment objects on v1 (or partner commitment to `/api/patients?query=` for scheduling) — revisit in a later tier when scheduling returns to scope.
- **`box_folder_id`**
- Any ask to extend v1 **solely** for emergency-contact normalization (raw v1 payload suffices for capture until product wants discrete emergency rows).

---

## E. Implementation sequence (after product sign-off)

1. Lock **which Suno endpoint(s)** are contractually supported for batch sync (v1 only vs v1 + `/api`).
2. Finalize **allowlist** of discrete columns per table vs JSON in `cdr_patient_measure` / `raw_payload` re-extraction — **respecting §0** (no appointment snapshot columns, no emergency columns, no `box_folder_id`).
3. Add additive migration(s) for `cdr_patient` (+ policy notes if needed), entity updates, and adapter mapping; keep `cdr_source_capture.raw_payload` as the legal source for re-extraction per existing CDR design ([`.cursor/plans/clinical_cdr_foundation_bb04e58c.plan.md`](.cursor/plans/clinical_cdr_foundation_bb04e58c.plan.md)).

No code changes in this step — this document is the gap analysis and prioritization for Suno + schema work.
