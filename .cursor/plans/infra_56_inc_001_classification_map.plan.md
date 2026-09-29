---
name: INFRA-56 Increment-001 classification map
overview: "Plan-only for INFRA-56 Increment-001. After Blackhat clears this plan, produce infra/ops/sanitize/classification-map.yaml and infra/ops/sanitize/README.md. Schema source of truth is TypeORM entities plus migrations. Inventory stays under infra/ops/sanitize/ only — not apps/api, docs/, or infra/modules/. No pipeline, AWS, scrub SQL, Terraform, or CLI."
todos:
  - id: discover-columns
    content: "After clearance: inventory every physical column from TypeORM entities, cross-check migrations, and list nested JSON paths from committed schemas and writers. No Aurora connection and no production rows."
    status: pending
  - id: write-map
    content: "After clearance: write classification-map.yaml at the locked path using the format and decision ledger in this plan. map_version header. No PHI, samples, secrets, or scrub SQL."
    status: pending
  - id: write-readme
    content: "After clearance: write infra/ops/sanitize/README.md covering action enum, coverage fail-closed, schema-drift HIPAA failure mode, and env-bound config as a separate concern."
    status: pending
isProject: false
---

# INFRA-56 Increment-001 — classification inventory plan (plan-only)

**Status:** Blackhat cleared this plan on 2026-09-29, including the D18 and D24 overrides below. Crazy Uncle Bob craft review is **changes-needed**. B1–B3 are folded in this revision. **Map body still held for Bob re-ack.** Do not add `infra/ops/sanitize/classification-map.yaml` or `infra/ops/sanitize/README.md` until that re-ack.

**Work item:** Sanitized Prod DB for Eng/QA (INFRA-56). Increment-001 only.
**Anchor commit for discovery:** `master` at `e25443a1` (re-inventory on the commit where the map is written; the map must match that tree).
**PHI:** The inventory classifies semantic roles. The map and README contain no live values, no sample payloads, and no secrets.
**Product surface:** None. Completeness items in `AGENTS.md` (types, route, api-client, UI, updocs, `req.audit.log`, denial test) do not apply. This is ops inventory under `infra/ops/sanitize/`, not a Quiver feature.

## Blackhat path confirmation (2026-09-29)

Blackhat confirmed the map format already in this plan, with two placement refinements. Both are locked.

1. **Schema source of truth is TypeORM.** Physical tables and columns come from `apps/api/src/entities/` and `apps/api/src/migrations/`. Map rows key to those table and column names, plus nested JSON identity paths under those columns. The inventory is committed in the same repository as the schema, and it lives under `infra/ops/sanitize/`. It is not colocated under the API app (`apps/api`).
2. **Only `infra/ops/sanitize/`.** The map and README do not go under `docs/` or `infra/modules/` either. Those trees are operator docs and Terraform modules. The two files are `infra/ops/sanitize/classification-map.yaml` and `infra/ops/sanitize/README.md`.

## Locked product (do not reopen)

Expert Determination–style **identity unlink**. Keep diagnostic, audiogram, and measurement payloads. Visit and test chronology stays once people are unlinked. Nested clinical JSON: scrub nested identity fields; the document stays. Direct identifiers are `scrub_fake` (deterministic fake is an Inc-002 algorithm; this map only classifies). Quiver surrogate ids and foreign keys are a closed set: `structural_remap`, or `keep` only when the ledger below says the value is not a join key that must leave production identity behind. `EncryptedField` ciphertext, sessions, and tokens are `secrets_null`. Columns Mark already cleared as non-PHI (inventory serials on a non-patient path) are `non_phi`.

Environment-bound config for a later **quiver-test-aurora** refresh (API URLs, Cognito, S3, EHR/Suno endpoints, secrets, platform settings) is a **separate** concern from patient identity unlink. The map classifies those columns. It does not invent replacement values.

Schema drift that ships a column or JSON path the map does not name is the HIPAA failure mode. Unknown physical columns fail closed. Inc-002 enforces that. This increment documents it in the README.

## Sources scouted

- Uploaded Spec Docs: INFRA-56 Requirements, STATUS, Increment-001 (2026-09-22 locks and 2026-09-23 packaging locks).
- Schema: TypeORM entity classes in `apps/api/src/entities/` and migrations in `apps/api/src/migrations/`. There is no Drizzle schema and no `NamingStrategy` in `apps/api`. No `CREATE VIEW` in migrations.
- Secrets: `docs/adr/0005-application-field-encryption.md` and ciphertext columns on `external_credential`, `org_ehr_connection`, `auth_domain`, plus marketing webhook header ciphertext.
- Clinical JSON shape (synthetic schema, not prod data): `packages/core-ui/src/components/audiogram/audg-data.ts` (`audgDataV1Schema`). Measure rows store that document in `cdr_patient_measure.data`.
- Ops placement: `infra/README.md` is Terraform. Sanitize inventory is a new `infra/ops/sanitize/` tree only. Do not edit `infra/README.md`, `docs/`, or `infra/modules/` in the map change.

## Out of scope (this increment and this plan’s follow-up)

- Aurora COW clone, snapshot restore, sanitizer job, smoke, pack, TTL, IAM, Terraform, CLI, runbook steps that execute the pipeline (Inc-002 / Inc-003).
- AWS account layout, CMK, pepper, and scrub SQL.
- Any file under `apps/api` (including colocating the map next to entities or migrations), `apps/web`, `packages/`, or product UI.
- Any copy of the map or README under `docs/` or `infra/modules/`.
- A coverage unit test. Inc-002 enforces fail-closed. Inc-001 does not add a checker, and a checker must not land under `apps/api`.
- Deciding the still-open Spec Doc items: TTL days, smoke practice seed, DOB full-fake vs age-band, pepper rotation, what proves “map reviewed”, INFRA-48 handoff, designated operators. The map records DOB as `scrub_fake` either way. The README points at those opens and does not close them.

---

## 1. Deliverables after clearance

| Path | Role |
| --- | --- |
| `infra/ops/sanitize/classification-map.yaml` | One entry per physical column, plus one entry per known nested JSON path |
| `infra/ops/sanitize/README.md` | How to read the map, how coverage fails closed, drift rule, env-bound note |

No other paths in that change. Same-repo PR: the YAML keys match TypeORM tables and columns, and the files stay under `infra/ops/sanitize/` rather than beside the entity sources.

## 2. How columns and paths are discovered

Discovery is static. Do not connect to Aurora, do not read `_localdata/` or `_sandbox/`, and do not paste production JSON into the map or the README.

### 2.1 Physical columns

1. Walk every `apps/api/src/entities/*.ts` class decorated with `@Entity`.
2. **Table name** is the `@Entity('…')` string.
3. **Physical column name** is the decorator `name` when set (`@Column`, `@PrimaryColumn`, `@PrimaryGeneratedColumn`, `@CreateDateColumn`, `@UpdateDateColumn`). When `name` is omitted, the physical name is the TypeScript property name. TypeORM is not configured with a snake-case naming strategy, so `make` stays `make` and `serialNumber` is `serial_number` only because the decorator says `name: 'serial_number'`.
4. Include primary keys, foreign keys, slugs, timestamps, and nullable columns. Relation-only fields (`@ManyToOne` without its own column) are not columns; the `@JoinColumn` target already is.
5. Cross-check migrations: collect `CREATE TABLE` names from `up()` and subtract tables dropped by a later `up()`. Diff that set against entity table names. As of `e25443a1`, `org_feature_override` and `cdr_scheduled_harvest_lock` are created and later dropped; they are not live. `cdr_org_ingest_lease` and `cdr_ingest_acquire_latch` are live and have entities. Any live table that has no entity still gets a map entry, taken from the migration column list.
6. The inventory is the union. A column that exists only in an old migration and was dropped is not an entry.

### 2.2 Nested JSON paths

JSON and longtext columns that hold structured documents get a parent **column** entry. Path entries are added only when the parent `action` is `keep` (§3.2). A parent `action` of `secrets_null` has no path entries.

Find paths from committed contracts and writers, in this order:

- Zod (and equivalent) schemas in `packages/types` and `packages/core-ui` (audiogram `audgDataV1Schema` and sibling measure projections).
- Entity comments that name the JSON shape (for example marketing `webhook_headers_json` as `{ name, ciphertext }`).
- The adapter or service that builds the object, read only to list keys. Do not copy fixture values into the map.

`path` is a dot path whose first segment is the physical column (`data.audiometer.serialNumber`, `details.resourceSlug`). Array elements use `[]` (`data.ears[].tonePoints[].frequencyHz`). No sample values.

Open bags named here are ledger rows, not guesses from field-name patterns: vendor `cdr_source_capture.raw_payload` (D19), `audit_log.details` (D21), `z.record` bags such as audiogram `conditions` (D22), and `org_ehr_connection.harvest_state` (D26). `harvest_state` is an open bag. It is not env-bound config (D23).

### 2.3 What is not a discovery rule

Do not assign `action` from the suffix or substring `Id`, `id`, `name`, `date`, `email`, or `phone`. Two `ehr_id` columns can identify different subjects. Two `serial_number` columns can be inventory (cleared) or a patient-joined device. Read the entity, the writer, and who the value is about.

## 3. Map format

YAML document. Header, then `entries`. Encoding UTF-8. Keys in the order below so diffs stay stable. Sort entries by `table`, then `column` or the column prefix of `path`, then `path`.

```yaml
map_version: 1
entries:
  - table: cdr_patient
    column: given_name
    action: scrub_fake
    semantic_role: direct_identifier
    identifies: patient
    notes: Patient given name. Fake generation is Inc-002.
  - table: cdr_patient_measure
    path: data.ears[].tonePoints[].levelDb
    action: keep
    semantic_role: clinical_measurement
    identifies: none
    notes: Audiogram threshold. Parent column data stays.
```

Rules:

- `map_version` is an integer at the document root. First publication is `1`. Any later semantic change increments it. Inc-002 will record this integer on the non-PHI audit row.
- Each entry has `table`, exactly one of `column` or `path`, `action`, `semantic_role`, `identifies`, and `notes`.
- `action` is exactly one of: `keep` | `scrub_fake` | `structural_remap` | `secrets_null` | `non_phi`.
- `notes` states why the role was chosen and which code or doc was read. Notes do not contain SQL, pepper material, example names, example dates of birth, example MRNs, or ciphertext.
- A physical column has one `column` entry. Nested paths follow §3.2.
- Duplicate `(table, column)` or `(table, path)` is an error in review.

### 3.2 Parent JSON column semantics (Bob B1)

When a column has one or more `path` entries, those paths are authoritative for every declared key.

- The parent `column` entry records that the physical column exists. Its `notes` name the schema source.
- Parent `action` is only:
  - `keep` — the document stays. Apply each path entry’s action. Inc-002 aborts on an undeclared path.
  - `secrets_null` — the whole column is nulled. Path entries for that column are omitted and forbidden.
- A parent `keep` together with path-level `scrub_fake`, `secrets_null`, or `non_phi` is the normal clinical-JSON case (measure `data` kept, nested identity or an open bag handled on the path).
- A parent `scrub_fake` that still keeps child clinical paths is not a legal shape. Identity fields are path entries. The parent stays `keep` or the whole column is `secrets_null`.

### 3.1 Controlled vocabularies (locked if this plan is cleared unchanged)

`semantic_role`:

| Role | Use |
| --- | --- |
| `direct_identifier` | Name, address, phone, email, photo, MRN, member id, free text that can name a person |
| `quasi_identifier` | DOB and similar attributes that are not a name but narrow a person. Action stays `scrub_fake` |
| `external_person_key` | EHR / Suno / NOAH / Cognito id that re-attaches a person. Not a Quiver surrogate |
| `external_catalog_key` | External id of a non-person catalog row (appointment type, fee, tag) |
| `quiver_surrogate` | Quiver primary key, foreign key, or slug in the closed remap set |
| `clinical_measurement` | Audiogram and other diagnostic or measurement payload |
| `clinical_chronology` | Visit, test, or observed-at timestamps kept after unlink |
| `free_text` | Notes, reasons, descriptions that can carry identity |
| `secret` | `EncryptedField` ciphertext, previews of secrets, webhook header ciphertext |
| `session_or_token` | Session rows, OTP attempts, OAuth/Cognito session material |
| `env_bound_config` | URLs, pool ids, bucket names, platform settings, endpoints. Classified only |
| `already_non_phi` | Cleared inventory / manufacturer serials on a non-patient path |
| `operational_metadata` | Counts, status codes, money cents, booleans that do not name a person |
| `audit_metadata` | Audit columns that are not themselves a direct identifier |

`identifies` (who the value is about): `patient` | `staff_user` | `contact_or_physician` | `organization` | `location` | `patient_device` | `inventory_device` | `environment` | `none`.

If one column is about more than one subject, pick the subject that would re-attach a person first (`patient` before `organization`) and say the other subject in `notes`.

## 4. Coverage

**Physical columns.** After the union in §2.1, every live column has exactly one `column` entry. A column with no defensible role does not get a default of `keep`. It is listed with `action: secrets_null`, `semantic_role` left as the closest role, and `notes` prefixed with `FAIL CLOSED:` so a reviewer sees it. The README states the same rule: unknown column, sanitizer aborts (Inc-002). Inc-001 does not leave the column off the map.

**Nested paths.** Fail-closed on JSON drift needs a declared key set. Listing only identity paths would let a new key hide inside a parent marked `keep`. For every column whose parent `action` is `keep`, every **known** path from §2.2 is an entry: identity paths get `scrub_fake`, `structural_remap`, `secrets_null`, or `non_phi`, and kept clinical or metadata paths get `keep`. Those path entries are authoritative for every declared key (§3.2). Inc-002 aborts when a stored document contains a path the map does not declare for that column. Blackhat confirmed this width on 2026-09-29. A parent `secrets_null` column has no path entries.

**Open bags** that have no closed key set in code use an explicit ledger row. Whole-column open bags are parent `secrets_null` with no paths: `cdr_source_capture.raw_payload` (D19), `audit_log.details` (D21), `org_ehr_connection.harvest_state` (D26). An open map nested inside a kept document is path-level `secrets_null` only: audiogram `conditions` and the same shape elsewhere (D22). `harvest_state` is not classified under D23.

**README statements (write these in full sentences, not as a stub):**

- Identity unlink keeps measurements and chronology; it does not shred clinical content (Safe Harbor date wipe is out of scope).
- The action enum, the two vocabularies, and the `column` vs `path` rule.
- Every physical column is in the map. A migration that adds or renames a column without a map update is a HIPAA failure. Inc-002 must refuse to sanitize when the live schema and the map disagree in either direction (extra column or stale entry).
- Nested JSON: parent `action` is only `keep` or `secrets_null` (§3.2). Under `keep`, known paths are entries and an unknown path aborts in Inc-002. Under `secrets_null`, the column has no path entries.
- No PHI, samples, secrets, or scrub SQL in this directory.
- Env-bound columns are classified here and remapped only on the optional quiver-test-aurora path in a later increment. This map does not contain hostnames to substitute.
- `map_version` bumps when an entry’s action, role, subject, or path set changes.
- Pointer to the still-open Spec Doc questions (TTL, smoke seed, DOB band vs full fake, pepper lifetime, map-reviewed proof, INFRA-48, designated operators). DOB’s action is `scrub_fake` regardless of band vs full fake.

## 5. Decision ledger

Blackhat cleared these rows on 2026-09-29, including the D18 and D24 overrides. Bob B1–B3 are folded here. The map body waits on Bob’s re-ack. Do not reopen the PHI locks while applying B1–B3.

| ID | Subject | Decision to apply | Why |
| --- | --- | --- | --- |
| D1 | Quiver `id` / FK columns (`org_id`, `patient_id`, `user_id`, `location_id`, visit and order ids, and the same pattern on every entity) and `slug` | `structural_remap`, `quiver_surrogate`, subject is whoever the row is | Closed set so joins survive and production identifiers do not. Slugs are in the set with numeric ids. A slug is a public handle, still a stable production id. |
| D2 | Patient and staff direct identifiers: names, email, phones, address lines, city, state, postal code, country, photo URL, display strings, physician and referral-source **names** | `scrub_fake`, `direct_identifier` | Spec list. Includes `cdr_patient` demographics and the same roles on `user`, `contact`, and copied name columns such as `cdr_payment.staff_name`. |
| D3 | `date_of_birth` and any other DOB column | `scrub_fake`, `quasi_identifier`, `patient` | Band vs full fake stays open. The map does not encode an age band. |
| D4 | Sex, gender, marital status, title codes on the patient | `keep`, `operational_metadata`, `patient` | Blackhat confirmed. Not in the locked direct-identifier list. README states the small-cell risk, accepted for v1 unless Mark expands. |
| D5a | Patient, visit, and test observed times (`observed_at`, visit timestamps, `paid_at`, `ehr_created_at`, `ehr_updated_at`) | `keep`, `clinical_chronology` | One role. Event chronology stays after unlink. These are not Safe Harbor dates to wipe. Bob B3. |
| D5b | Row `created_at` / `updated_at` bookkeeping on every table | `keep`, `operational_metadata` | One role. Insert and update stamps are not clinical chronology. Bob B3. |
| D6 | `cdr_patient_measure.data` parent and audiogram paths in `audgDataV1Schema` (thresholds, frequencies, speech scores, PTA) | Parent `action` `keep` (§3.2), `clinical_measurement`. Closed clinical paths `keep`, `clinical_measurement` | Diagnostic payload stays. Path entries are authoritative. D7 and D22 override specific paths. |
| D7 | `data.audiometer.serialNumber` (and make/model / calibration inside the audiogram) | `non_phi`, `already_non_phi`, `inventory_device` | Clinic instrument identity inside a kept document. Not a patient serial. |
| D8 | `equipment.serial_number` | `non_phi`, `already_non_phi`, `inventory_device` | IWMS inventory serial Mark cleared. Equipment is non-PHI and not patient-joined. |
| D9 | `cdr_patient_device.serial_number` and `cdr_line_item.serial_number` | `scrub_fake`, `direct_identifier`, `patient_device` | Patient-joined device serial can re-attach the person through the manufacturer. Different subject from D8. |
| D10 | Patient `ehr_id`, `noah_patient_guid`, policy `member_id`, and other external ids whose row is a person | `scrub_fake`, `external_person_key` | Re-attach a person. Not Quiver surrogates, so not `structural_remap`. |
| D11 | `ehr_id` on catalog rows (appointment type, fee, tag, referral-source **id** where the name is handled by D2, managed-care plan id) | `keep`, `external_catalog_key`, `none` | Identifies a catalog object. Does not by itself name a patient. Referral-source and physician **names** stay D2. |
| D12 | `user.cognito_sub` | `scrub_fake`, `external_person_key`, `staff_user` | Re-attaches the staff person and is also env-bound to prod Cognito. Identity unlink wins. README notes the env-bound overlap. No substitute pool id in the map. |
| D13 | Ciphertext columns (`password_ciphertext`, `bearer_token_ciphertext`, `oidc_client_secret_ciphertext`, `webhook_headers_json`) and secret previews (`bearer_token_preview`, `password_preview`) | `secrets_null`, `secret` | ADR-0005 material and previews. Prod CMK stays out of sanitize. |
| D14 | `express_session` (all columns), `auth_otp_attempt.cognito_session`, guest and marketing OTP attempt secrets | `secrets_null`, `session_or_token` | Sessions and tokens are deleted or nulled. Inc-002 chooses null vs delete. |
| D15 | Free text that can name a person: patient-facing notes, `refund_reason`, `refunded_to`, `description` on payments, questionnaire free-text answers, marketing templates if they embed values | `scrub_fake`, `free_text` | Spec includes free-text notes and reasons. |
| D16 | `equipment.notes` | `scrub_fake`, `free_text`, `staff_user` | Serial is cleared (D8). Notes are not. Fail closed because notes can name a person. |
| D17 | Money, status codes, counts, booleans, enum tinyints that are not identity (amounts, `do_not_email`, CRM segment codes, feature flags) | `keep`, `operational_metadata`, `none` | Shape of the business without naming the person. `do_not_email` is a preference flag, not an address. |
| D18 | `cdr_payment.payment_reference`, `charge_id`, `legacy_ehr_id` | `payment_reference` and `charge_id`: `non_phi`, `already_non_phi`, `none`. `legacy_ehr_id`: `scrub_fake`, `external_person_key`, `patient` | Blackhat lock. Mark cleared `payment_reference` and `charge_id` on 2026-09-10 (kept as non-PHI). `legacy_ehr_id` still re-attaches a person. `refund_reason` and `refunded_to` stay D15. |
| D19 | `cdr_source_capture.raw_payload` | Parent `secrets_null`, `free_text`, `patient`. No path entries (§3.2) | Blackhat confirmed. Vendor ingest document, not the projected audiogram. Typed columns and `cdr_patient_measure.data` hold the kept clinical values. An open vendor key set cannot be allowlisted without reading prod. |
| D20a | `audit_log.ip_address` | `scrub_fake`, `direct_identifier`, `staff_user` | One role. The address identifies the actor. Bob B3. |
| D20b | `audit_log.user_agent`, `audit_log.request_path` | `scrub_fake`, `audit_metadata`, `staff_user` | One role. Not direct identifiers. The path can still carry a slug, so the action stays `scrub_fake`. Bob B3. |
| D21 | `audit_log.details` | Parent `secrets_null`, `audit_metadata`, `patient`. No path entries (§3.2) | Contract says details should not hold PHI. The JSON shape is open, so fail closed nulls the column rather than sampling rows to prove the contract. Actor FKs on the same table stay D1. |
| D22 | Audiogram `conditions` (`z.record`) and any other open map inside an otherwise kept document | `secrets_null` on that path only | The surrounding measurement paths stay `keep` (D6). The open map does not. |
| D23 | `platform_setting.value_json`, EHR base URLs, S3 bucket/key columns, Cognito identifiers other than `cognito_sub`, webhook URLs | `keep`, `env_bound_config`, `environment` | Identity unlink does not rewrite them. README states secondary quiver-test-aurora remap is later and out of this file. Secret-bearing URL userinfo still follows D13 if a column is actually a secret. `org_ehr_connection.harvest_state` is not this row; it is D26. |
| D24 | Org and location **display names and street addresses** | `keep`, `direct_identifier`, `organization` or `location` | Blackhat override. Names and street addresses stay so eng/QA clones keep practice labels. README must state the residual small-panel re-identification risk if the dump leaves Arrow. Org and location **ids and slugs stay D1** `structural_remap`. |
| D25 | Workflow `answers` / definition JSON | Parent `action` `keep` (§3.2) for a closed schema. Closed score and item-id paths `keep`. Free-text item paths `scrub_fake` (D15). Unknown item shapes `secrets_null` on that path only (D22) | Discover paths from the questionnaire schema in `packages/types` during the follow-up, not from responses in a database. Parent is not `scrub_fake`. |
| D26 | `org_ehr_connection.harvest_state` | Parent `secrets_null`, `operational_metadata`, `none`. No path entries (§3.2) | Bob B2. Open bag named in §2.2. Fail closed. Not D23 env-bound `keep`. |

Blackhat’s 2026-09-29 PHI locks stand: D1 slugs remap with numeric surrogates; D4 sex/gender `keep` with a README small-cell note; D18 and D24 as overridden above; D19 `raw_payload` `secrets_null`; §4 known-path width. Bob B1–B3 are the only craft deltas since that clear.

## 6. Follow-up procedure (only after Bob re-ack)

1. Re-run §2 on the commit where the map is written. Write a scratch column list locally; do not commit the scratch list.
2. Apply §3, §3.2, and §5 to every column and known path. Parent JSON `action` is only `keep` or `secrets_null`. Anything §5 does not cover is `secrets_null` with `notes` starting `FAIL CLOSED:` and a one-line reason from the entity (no values).
3. Write `classification-map.yaml` and `README.md` only.
4. Self-check before push: `action` enum exact; every entity and live migration column present; dropped migration tables absent; `table` / `column` values match TypeORM physical names; no SQL; no `@` secrets; no quoted production-like samples; `map_version: 1`; the only new inventory files are `infra/ops/sanitize/classification-map.yaml` and `infra/ops/sanitize/README.md` (not `apps/api`, `docs/`, or `infra/modules/`). This plan file may gain a status line in the same commit.
5. Do not start Inc-002.

## 7. Open questions

Blackhat closed the classification questions in §5 on 2026-09-29. Still open, and this increment will not decide them: DOB band vs full fake (action stays `scrub_fake`), pepper lifetime, what proves “map reviewed”, TTL days, smoke seed, INFRA-48 handoff, designated operators.

Craft gate: Bob re-ack of B1–B3 before any map or README commit.
