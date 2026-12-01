# Sanitize classification map

This directory is the classification map and the sanitize pipeline for an Expert Determination–style identity unlink of a production database clone. The map classifies every live physical column, and every known nested JSON path under a kept document. The command is `quiver-sanitize`. The procedure to produce, fetch, and restore a pack is `docs/sanitized-data-operations.md`. Consumer notes are in `docs/dev/sanitized-data.md`. AWS layout is `infra/envs/sanitize`. The map does not contain a pepper or replacement hostnames.

The variables each command needs are listed in `docs/sanitized-data-operations.md`. Do not paste subnet ids or account ids into docs.

Identity unlink keeps diagnostic, audiogram, and measurement payloads. Visit and test chronology stays once people are unlinked. This is not a Safe Harbor date wipe. Nested clinical JSON keeps the document and classifies nested fields on their own path entries.

## How to read an entry

`classification-map.yaml` has `map_version` (integer; first publication was `1`, the NOAH re-inventory is `2`, Mark’s 2026-10-13 relaxation is `3`, the assistant OAuth tables are `4`, the sanitize pipeline is `5`, the closed orphan and remap rules are `6`, the KPI snapshot numeric object is `7`, the adjustment-type map is `8`, the marketing guest-download tables are `9`, the assistant write tables are `10`, the consent tables are `11`, the document upload columns are `12`, the parse-rejection column is `13`, the payload_json ignore is `14`, the result_counts whole-column guard is `15`, the presenter session tables are `16`, the per-person network feature assignments are `17`, the operator agent platform tables are `18`, the questionnaire signature tables are `19`, and the current map, which adds the Arrow Care visit workspace table, is `20`) and `entries`. A column or path entry names a `table` and exactly one of `column` or `path`, plus `action`, `semantic_role`, `identifies`, and `notes`. A `delete_rows` entry names the `table` and has neither `column` nor `path`.

`column` is the TypeORM physical name: the decorator `name` when set, otherwise the TypeScript property name. There is no snake-case naming strategy. `path` is a dot path whose first segment is that physical column. Array elements use `[]`. Notes explain the role. They do not contain SQL, sample names, sample dates of birth, sample record numbers, ciphertext, or secrets.

`action` is exactly one of:

| Action             | Meaning                                                                                                                                                                                |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `keep`             | Leave the value, unless the notes name a guard Increment-002 must apply. Used for measurements, clinical chronology, operational codes, env-bound config, and labels the ledger keeps. |
| `scrub_fake`       | Replace with a deterministic fake in Increment-002. Used for direct identifiers, external person keys, and free text that can name a person.                                           |
| `structural_remap` | Replace with a new value from a closed set so joins still work and production identifiers do not leave with the dump. Quiver primary keys, foreign keys, and slugs.                    |
| `secrets_null`     | Null the value. Ciphertext, secret previews, and open bags that cannot be allowlisted.                                                                                                 |
| `non_phi`          | Already cleared as non-PHI. Inventory serials on a non-patient path, and the payment reference and charge id Mark cleared.                                                             |
| `delete_rows`      | Delete every row of the table. Increment-002 does not null the columns one by one.                                                                                                     |

`semantic_role` is one of: `direct_identifier`, `quasi_identifier`, `external_person_key`, `external_catalog_key`, `quiver_surrogate`, `clinical_measurement`, `clinical_chronology`, `free_text`, `secret`, `session_or_token`, `env_bound_config`, `already_non_phi`, `operational_metadata`, `audit_metadata`.

`identifies` is who the value is about: `patient`, `staff_user`, `contact_or_physician`, `organization`, `location`, `patient_device`, `inventory_device`, `environment`, or `none`. When a value is about more than one subject, the entry picks the subject that would re-attach a person first and mentions the other in notes.

Bump `map_version` when an entry’s action, role, subject, or path set changes. Increment-002 records this integer on its non-PHI audit row.

## Parent JSON columns

When a column has path entries, those paths are authoritative for every declared key. The parent column entry only records that the physical column exists.

Parent `action` is only `keep` or `secrets_null`.

- `keep` means the document stays. Apply each path entry’s action. A kept clinical document with path-level `scrub_fake`, `secrets_null`, or `non_phi` is the normal case. A phi column sets `unmapped` to `drop` or `fail`. Omit it and the column fails: Increment-002 aborts when a stored document contains a path this map does not declare. `drop` keeps the mapped paths, removes the unmapped key, and records the table, path, and a count. The record has no stored value. `cdr_patient_measure.data` and `noah_es_event.reference_ids_json` are `drop` because the document comes from Noah ES / HIMSA. JSON that Quiver writes stays `fail`. A mapped `secrets_null` or open-guard path is left for that path's own rule.
- `secrets_null` means the whole column is nulled. That column has no path entries. Open bags classified this way include `cdr_source_capture.raw_payload`, `audit_log.details`, and `org_ehr_connection.harvest_state`. `harvest_state` is not env-bound config.
- `cdr_ingestion_run.errors_summary` is the exception. Its parent action is `keep` and it has no path entries. Increment-002 applies one rule to each value: keep a number or a boolean under a known key, and null text.

A parent `scrub_fake` that still keeps child clinical paths is not a legal shape.

A path may set `shape: numeric_object` when its action is `keep` and it has no generalize, guard, or rewrite. That one object may contain any child key. Each child must be a finite number or an array of finite numbers. A string, boolean, null, nested object, or an array that contains anything else is dropped and quarantined. The note names the table, column path, and key, never the stored value. A child that already has its own path entry is left to that entry. A class-safe table cannot list that path in `entries`. `key_path_remap` carries it instead, and the writer enforces the expanded shape. `rpt_org_location_monthly_kpi_snapshot.primitives` is that numeric object: the counts and cent fields are that one path. The rule does not cover any path outside that object.

`platform_setting.value_json` stays parent `keep`. Scalar catalog keys have no nested keys. `bullseye.defaultChart` is a closed object, and its `rings` and `breakpoints` paths are entries. An unknown key under that object aborts in Increment-002.

NOAH identifiers that re-attach a person are `scrub_fake` and `external_person_key`. That includes `cdr_patient.noah_patient_guid`, measure and locator session ids, the action id, event `resource_id`, event `href` (it embeds the patient, session, and action ids), and `noah_es_write_echo.patient_resource_id`. HIMSA tenant ids and API or portal URLs stay `env_bound_config`. Grant and event-notification ciphertext is `secrets_null`. `cdr_source_capture.omitted_paths_json` is a whole column on the `plain_path_segments` guard. `cdr_source_capture.parse_rejections_json` is `keep` and holds a reason code and a byte size. The guard nulls a segment that is not a plain key name or an array index, including a GUID or an email.

## Coverage fails closed

Every live table has one class: `safe`, `phi`, or `delete_rows`. `phi` is a table that holds data about a patient, a staff member, or another individual. A remapped key or a scrubbed clinic contact field does not make a table phi. A live table with no class aborts the run. Every physical column of a `phi` table is one `column` entry. A `safe` table has no column entries. A column added to a safe table later does not abort a run when it is not an id, a slug, or a foreign key. An id, a slug, a column ending in `_id` or `_slug`, or a foreign key must be listed in `key_remap` or the run aborts. A foreign key to a phi table, or to a table whose id is remapped, cannot be waived. Identifier-shaped keys inside safe JSON must be listed in `key_path_remap`. Safe tables still fake the listed contact and free-text columns and null the listed secret columns. Those rules live on the map root and are expanded when the map loads. Seven expression-generated columns are included: `org_relationship.active_flag`, `org_relationship.owner_active_target`, `cdr_visit.visit_anchor_at`, `location_ehr_link.cdr_primary_ehr_id`, `scheduled_work_item.open_slot`, `noah_es_guid_tombstone.event_at`, and `care_presenter_session.active_presenter_user_id`. The writer skips a column whose `EXTRA` is `STORED GENERATED` or `VIRTUAL GENERATED`. A timestamp default (`DEFAULT_GENERATED`) is an ordinary column. TypeORM also creates `typeorm_metadata` when those expression columns exist; its six columns are `keep`. Tables created and later dropped (`org_feature_override`, `cdr_scheduled_harvest_lock`) are not entries.

A column with no defensible role is still listed. Its `action` is `secrets_null` and its notes start with `FAIL CLOSED:`. This publication has no such row. Increment-002 must refuse to sanitize when the live schema and the map disagree in either direction: a column the map does not name, or a map entry whose column is gone.

A migration that adds or renames a column, or a writer that stores a new JSON key under a parent `keep` column, without a map update is a HIPAA failure. The sanitizer must not guess from `Id`, `name`, `date`, `email`, or `phone` suffixes. Increment-002 enforces the abort. This increment does not ship a coverage checker.

## Environment-bound config is a separate concern

Columns such as platform settings, object-storage keys, webhook URLs, portal URLs, and vendor practice ids are classified `env_bound_config` and `keep`. Identity unlink does not rewrite them. A later optional refresh of quiver-test-aurora remaps those values. This map does not contain hostnames or pool ids to substitute.

`user.cognito_sub` is the overlap: it is env-bound to production Cognito and it re-attaches a staff person. Identity unlink wins, so the action is `scrub_fake`. `auth_domain.provider_config` is an open bag that can still hold a secret, so the whole column is `secrets_null` even though some keys would otherwise be env-bound.

## Residual risk the ledger accepted

Org and location display names and street addresses stay (`keep`, `direct_identifier`) so engineering and QA clones retain practice labels. Org and location ids and slugs still remap. If this dump leaves Arrow, a small panel of clinics can re-identify a practice from the kept name and street address. That residual risk is accepted for this increment.

Sex, gender, marital status, and the patient title code stay (`keep`, `operational_metadata`). In a small clinic those fields can narrow a person even after names are faked. That small-cell risk is accepted for v1 unless the clearance is expanded.

`cdr_patient.date_of_birth` is `keep` and `quasi_identifier`. This is the expert-determination posture. Increment-002 moves each date to the first of its month. Anyone 90 or older is set so they show as exactly 90. It does not emit a full fake date and it does not drop the year.

`cdr_patient.state` and `cdr_patient.country` stay `keep`, with `semantic_role` `quasi_identifier`. Street address lines on the patient stay `scrub_fake`. `cdr_patient.postal_code` keeps only its first 3 digits, and Increment-002 nulls that value when the 3-digit area has fewer than 20,000 people. Location and org street addresses are unchanged.

## Rows deleted instead of nulled

`delete_rows` is table-scoped. The map has one table-level entry, with no `column` and no `path`, for `assistant_deactivate_token`, `assistant_oauth_grant`, `assistant_oauth_transaction`, `assistant_write_idempotency`, `auth_otp_attempt`, `cohort_recompute_receipt`, `express_session`, `guest_verification_attempt`, `marketing_guest_otp_attempt`, `rate_limit_hit`, and `rpt_org_cohort_recompute_lock`. `assistant_oauth_grant` and `assistant_oauth_transaction` are deleted because they hold refresh ciphertext, PKCE verifiers, and token hashes. `assistant_write_idempotency` is deleted because its stored tool results include route bodies. `assistant_deactivate_token` is deleted because each row names a user, a grant, and a record slug. Every physical column of those tables repeats `delete_rows` so coverage still names the column. Increment-002 deletes the rows. It does not null the columns.

## Consent rows kept

`consent_document` is safe. Its draft title, summary, and body are free-text scrubbed. `consent_document_version` and `consent_approval` are safe. Their ids and user ids are remapped. Published title, summary, body, hashes, and dates stay as stored. `consent_served`, `consent_decision`, and `consent_withdrawal` are phi. Their ids are remapped, the content stays, and dates follow the phi bookkeeping rule (`keep`, D5b). `consent_decision.ip` is a fake IP, the same format as `audit_log.ip_address`. `consent_decision.user_agent` is nulled. No consent table is `delete_rows`.

Those five tables have `BEFORE UPDATE` triggers that always reject an update, and `BEFORE DELETE` triggers that allow only the consent purge account. Migration `1745645100134` already installed that SQL and is left as it ran. The sanitize job does not change those bodies. On the watermarked clone only, after the watermark and before surrogate assignment, the job drops `<table>_bu` and `<table>_bd` for those five tables. After the column writes, and before `mysqldump --triggers`, it recreates the same bodies from `@quiver/types/consent-append-only`. A test reads the applied migration and fails if those builders drift from it. If the edit or the recreate fails, the run fails and no pack is produced. A pack is dumped only after the triggers are back, so a restored copy still rejects a raw update.

## Guards on values that stay

Measure `measurementConditions`, the `conditions` maps under `curves[]`, `ears[]`, `sections[]`, `speechDiscrimination[]`, `speechReception[]`, and `uncomfortableLevel[]`, plus `tympanogram` and `usage`, are `keep`. Increment-002 keeps only numbers, booleans, and short code strings. It nulls anything else.

`scenarios[].monthly` on `vcp_plan`, `vcp_plan_unit`, and `vcp_plan_revision` uses guard `vcp_monthly_override_map`. Keys must match `^\d{4}-\d{2}$`. Each value is an object with only `drivers` and `outputs`, either optional. `drivers` values are a number or a boolean. `outputs` values are a number or null, and the only keys are `revenuePriv`, `revenueTpa`, `unitsPriv`, `unitsTpa`, `newBuyersPriv`, `newBuyersTpa`, and `hoursAvailable`. Any other key or a string value is removed. A scalar monthly value is removed. `workflow_definition` option weights use `option_weights_number_map`: values must be numbers, and anything else is null. `workflow_response` `scores[].subscales` uses `subscales_number_map`: number values only, keys must be subscale names on the linked questionnaire definition, a key that is not on the definition is removed, and an unresolved definition becomes `{}`.

Catalog text stays when the same value appears at least 5 times. Increment-002 fakes the rest. That rule covers `cdr_line_item.description`, `cdr_fee_mapping.description`, `assigned_tags` on `cdr_line_item` and `cdr_visit`, `cdr_payment.refund_reason`, and `cdr_visit.outcome_reason`.

`cdr_ingestion_run.errors_summary` keeps a number or a boolean under a known key and nulls text, one value at a time. `scheduled_work_item.last_error` and `org_ehr_connection.last_test_error` keep the first line only, at most 200 characters, after redacting emails, URLs that have a query string, bearer-like tokens, runs of 6 or more digits, and GUIDs. If that cannot be done, Increment-002 nulls the value.

Business phone, fax, and email are unchanged.

## Increment-002 requirements

- Free-text "other" answers must never be copied into kept scores.
- Audiometer serials must never match a patient's hearing-aid serial.

## Still open in the Spec Docs

This increment does not decide: which practice is the smoke seed, whether the pepper rotates, or which operators besides the named reviewer may run the job.

## Decisions the code depends on

These came from the first pipeline plan (QVR-19 and QVR-20). The plan itself is retired and stays in git history. The pipeline was later simplified under QVR-121; where that changed a decision, the current rule is the one written here.

- **Package boundary.** `@quiver/sanitize` does not import `apps/api` or `packages/api-client`. It may use `@quiver/types` for closed enums that the map is tested against. No product route, no UI, no feature flag, and no `apps/api` migration belong to it.
- **Map version and determination.** `map_version` is `20`. The expert determination binds to the SHA-256 of `classification-map.yaml`, not only to the version. A pack is refused unless both match, the row's signer is on a fixed accepted list (the privacy officer alone), and the cloud run reads the packaged map and determination files rather than a path from the environment. The version 5 through 12 rows are signed, version 14 is signed for the payload_json ignore, and version 15 is signed for the result_counts whole-column guard. Versions 13, 16, 17, 18, and 19 are unsigned drafts for the parse-rejection column, the presenter session tables, the per-person network feature assignments, the operator agent platform tables, and the questionnaire signature table. Version 20 adds `care_visit_workspace` as `phi` (with remapped surrogates and whole-column `secrets_null` on all eight counseling JSON columns) and is an unsigned draft. It does not authorize a pack until Mark signs it. Any later change to `classification-map.yaml` changes the hash and needs a new version and a new signed row before a prod-clone pack is allowed.
- **Writes.** Generated columns are never an `UPDATE` target (MySQL error 3105); the writer reads `INFORMATION_SCHEMA.COLUMNS.EXTRA`. A `location_id` of `-1` or `0` is a fixed point through remap, and `NULL` stays `NULL`. Nullable `secrets_null` columns become SQL `NULL`; `NOT NULL` ones take a typed empty. No `DROP TRIGGER`, `DELETE` or `UPDATE` runs without a watermark row on that connection. `delete_rows` tables drop their triggers before the delete. The five append-only consent tables are not in that set. Their triggers are dropped only for the clone edit window and recreated before the dump, from the same SQL the migration installs.
- **Surrogate ids** are a keyed permutation held in a helper table on the clone. Every helper table name starts with `_sanitize_`, and both coverage and the dump derive their exclusions from that prefix. `typeorm_migrations` rows stay in the data dump. A `delete_rows` table contributes its `CREATE TABLE` and no `INSERT`.
- **Dates and ZIP.** Date of birth moves to the first of its month, and the age cap runs after that shift, using the clone as-of UTC date and completed years. The US predicate for ZIP is `NULL`, or a trimmed, case-insensitive `US`, `USA` or `UNITED STATES`; any other country nulls the postal code. The census input is the real 2020 DHC Table P1 total population by ZCTA5, rolled up by the first three digits. `'000'` is a string.
- **`workflow_access_grant`** stays. `token_hash` becomes `SHA-256(pepper || 0x00 || "workflow_access_grant.token_hash" || 0x00 || decimal id)` as lowercase hex, and an open `revoked_at` is set to the as-of time. The table is not deleted because `audit_log.actor_grant_id` references it.
- **Impersonation.** Every non-Platform `auth_domain.domain` becomes `<24 hex>.example.com` with `provider_type` `cognito_native` and JIT and email OTP off, so a restored copy works with the impersonation the API already has in `dev` and `test`. Staff `user.email` is faked into the same domain. `restore --dev-operator <email>` makes one local Platform-org user signable, points that org's auth domain at the email domain for the local Cognito pool, and runs only against a local host.
- **Provenance.** No connection opens until the provenance gate returns, and no write runs until the identity probe has matched `@@aurora_server_id` to the clone's instance id. The pepper is never an argument, a log field, an audit field or a pack byte.
- **Refusals.** The pack step throws unless smoke passed. A restore throws before import when the SHA-256 differs. The pack is streamed; no file the size of the database is written.
- **Clone.** One writer, at the source writer's instance class (`readWriterClass` in `cloneCluster.ts`), and no reader. The task refuses any other live sanitize run or clone. The reaper deletes a clone whose TTL tag is past even if teardown did not run.
- **Test image.** API integration stays on `mysql:8.4`. Sanitize integration runs on `mysql:8.0` with a MySQL 8.0 client, plus a second `mysql:8.4` service used only to restore a pack, because dev and agent machines run 8.4.
- **Deferred.** The secondary `quiver-test-aurora` refresh is a follow-up card. The 28 `env_bound_config` map entries stay in the map. The finding for that card: `'disconnected'` is not a NOAH ES operator status; the value to write is `'revoked'`, with the subscription id `NULL` and `event_subscription_state` `'not_registered'`.

## Production Protection Barriers (BH-19-13)

Five layers stand between the job and production:

1. **SG isolation.** The clone accepts MySQL only from the sanitize task security group. That task security group is not an ingress source on the production Aurora security group.
2. **Secrets Manager Deny.** The job role is denied reads of production and test secrets. The clone's inherited master password is replaced with an ephemeral password before the first connection.
3. **RDS Deny.** The job role is denied modify, delete, reboot, failover, and database connect on production and test clusters and instances. Clone writes require the sanitize-clone tag.
4. **DescribeDBClusters gate.** Before any connection, the job describes clusters and refuses a target that is not a tagged sanitize clone.
5. **identity probe.** The job reads `@@aurora_server_id` and requires it to equal the clone's instance id. That probe is what proves the connection is the clone. The watermark only pins later phases to that connection.

CloneGroupId is not an independent barrier.
