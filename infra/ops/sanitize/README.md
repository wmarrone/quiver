# Sanitize classification map

This directory is the Increment-001 inventory for an Expert Determination–style identity unlink of a sanitized production database clone. The map classifies every live physical column, and every known nested JSON path under a kept document. It does not contain scrub SQL, a pipeline, AWS layout, a pepper, or replacement hostnames.

Identity unlink keeps diagnostic, audiogram, and measurement payloads. Visit and test chronology stays once people are unlinked. This is not a Safe Harbor date wipe. Nested clinical JSON keeps the document and classifies nested fields on their own path entries.

## How to read an entry

`classification-map.yaml` has `map_version` (integer; first publication was `1`, and the re-inventory after the NOAH schema landed is `2`) and `entries`. Each entry names a `table` and exactly one of `column` or `path`, plus `action`, `semantic_role`, `identifies`, and `notes`.

`column` is the TypeORM physical name: the decorator `name` when set, otherwise the TypeScript property name. There is no snake-case naming strategy. `path` is a dot path whose first segment is that physical column. Array elements use `[]`. Notes explain the role. They do not contain SQL, sample names, sample dates of birth, sample record numbers, ciphertext, or secrets.

`action` is exactly one of:

| Action | Meaning |
| --- | --- |
| `keep` | Leave the value. Used for measurements, clinical chronology, operational codes, env-bound config, and org or location labels the ledger keeps. |
| `scrub_fake` | Replace with a deterministic fake in Increment-002. Used for direct identifiers, quasi-identifiers such as date of birth, external person keys, and free text that can name a person. |
| `structural_remap` | Replace with a new value from a closed set so joins still work and production identifiers do not leave with the dump. Quiver primary keys, foreign keys, and slugs. |
| `secrets_null` | Null the value. Ciphertext, secret previews, sessions, tokens, and open bags that cannot be allowlisted. |
| `non_phi` | Already cleared as non-PHI. Inventory serials on a non-patient path, and the payment reference and charge id Mark cleared. |

`semantic_role` is one of: `direct_identifier`, `quasi_identifier`, `external_person_key`, `external_catalog_key`, `quiver_surrogate`, `clinical_measurement`, `clinical_chronology`, `free_text`, `secret`, `session_or_token`, `env_bound_config`, `already_non_phi`, `operational_metadata`, `audit_metadata`.

`identifies` is who the value is about: `patient`, `staff_user`, `contact_or_physician`, `organization`, `location`, `patient_device`, `inventory_device`, `environment`, or `none`. When a value is about more than one subject, the entry picks the subject that would re-attach a person first and mentions the other in notes.

Bump `map_version` when an entry’s action, role, subject, or path set changes. Increment-002 records this integer on its non-PHI audit row.

## Parent JSON columns

When a column has path entries, those paths are authoritative for every declared key. The parent column entry only records that the physical column exists.

Parent `action` is only `keep` or `secrets_null`.

- `keep` means the document stays. Apply each path entry’s action. A kept clinical document with path-level `scrub_fake`, `secrets_null`, or `non_phi` is the normal case. Increment-002 aborts when a stored document contains a path this map does not declare for that column.
- `secrets_null` means the whole column is nulled. That column has no path entries. Open bags classified this way include `cdr_source_capture.raw_payload`, `audit_log.details`, and `org_ehr_connection.harvest_state`. `harvest_state` is not env-bound config.

A parent `scrub_fake` that still keeps child clinical paths is not a legal shape.

`platform_setting.value_json` stays parent `keep`. Scalar catalog keys have no nested keys. `bullseye.defaultChart` is a closed object, and its `rings` and `breakpoints` paths are entries. An unknown key under that object aborts in Increment-002.

NOAH identifiers that re-attach a person are `scrub_fake` and `external_person_key`. That includes `cdr_patient.noah_patient_guid`, measure and locator session ids, the action id, event `resource_id`, event `href` (it embeds the patient, session, and action ids), and `noah_es_write_echo.patient_resource_id`. HIMSA tenant ids and API or portal URLs stay `env_bound_config`. Grant and event-notification ciphertext is `secrets_null`. `cdr_source_capture.omitted_paths_json` is an open list of vendor key paths and is parent `secrets_null` with no path entries, the same rule as `raw_payload`. The schema on this tree has no tombstone-guid table and no `merge_survivor_guid`, `reference_ids_json`, or `merged_into_guid` column.

## Coverage fails closed

Every live physical column from `apps/api/src/entities` is one `column` entry. Two generated columns that exist only in migration `1745644800002` are included: `org_relationship.active_flag` and `org_relationship.owner_active_target`. Tables created and later dropped (`org_feature_override`, `cdr_scheduled_harvest_lock`) are not entries.

A column with no defensible role is still listed. Its `action` is `secrets_null` and its notes start with `FAIL CLOSED:`. This publication has no such row. Increment-002 must refuse to sanitize when the live schema and the map disagree in either direction: a column the map does not name, or a map entry whose column is gone.

A migration that adds or renames a column, or a writer that stores a new JSON key under a parent `keep` column, without a map update is a HIPAA failure. The sanitizer must not guess from `Id`, `name`, `date`, `email`, or `phone` suffixes. Increment-002 enforces the abort. This increment does not ship a coverage checker.

## Environment-bound config is a separate concern

Columns such as platform settings, object-storage keys, webhook URLs, portal URLs, and vendor practice ids are classified `env_bound_config` and `keep`. Identity unlink does not rewrite them. A later optional refresh of quiver-test-aurora remaps those values. This map does not contain hostnames or pool ids to substitute.

`user.cognito_sub` is the overlap: it is env-bound to production Cognito and it re-attaches a staff person. Identity unlink wins, so the action is `scrub_fake`. `auth_domain.provider_config` is an open bag that can still hold a secret, so the whole column is `secrets_null` even though some keys would otherwise be env-bound.

## Residual risk the ledger accepted

Org and location display names and street addresses stay (`keep`, `direct_identifier`) so engineering and QA clones retain practice labels. Org and location ids and slugs still remap. If this dump leaves Arrow, a small panel of clinics can re-identify a practice from the kept name and street address. That residual risk is accepted for this increment.

Sex, gender, marital status, and the patient title code stay (`keep`, `operational_metadata`). In a small clinic those fields can narrow a person even after names are faked. That small-cell risk is accepted for v1 unless the clearance is expanded.

Date of birth is `scrub_fake` and `quasi_identifier`. Whether Increment-002 emits a full fake date or an age band is still open. The action does not change either way. This map does not encode a band.

## Still open in the Spec Docs

This increment does not decide: how many days a sanitized clone may live, which practice is the smoke seed, date-of-birth band versus full fake, whether the pepper lives forever or rotates, what artifact proves the map was reviewed, how INFRA-48 hands off a shared production source cluster versus a snapshot, or which operators besides the named reviewer may run the job.
