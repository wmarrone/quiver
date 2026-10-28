# QVR-19 + QVR-20 INFRA-56 Increment-002 and Increment-003: sanitized DB pipeline (plan only)

Plan only. This pull request adds this file and no other path. The implementation pull request builds what this file says and does not edit or delete it.

Checked against master `b3539cb2b4e1a03f3c1da1a88660f1e80d5f81d9` (`Merge pull request #64`). Every file:line below was read on that commit. There is no `docs/research/QVR-19.md` and no `docs/research/QVR-20.md`. The spec is the card copy and the attached Linear Documents in the builder brief (`QVR-19` document `e49aeadd-75bd-4d94-a91e-5ac714715842`, `QVR-20` document `4c903075-ae02-44da-a3bc-b523e90e2423`), including Mark's locks of 2026-10-27. Blackhat's `rx` rechecks are **OK**. Crazy Uncle Bob's round-2 `rx` rechecks are **OK**.

`infra/environments/` does not exist. Workload Terraform is `infra/envs/`. This plan does not create `infra/environments/prod/`.

## Left to a human

1. Merging this pull request, and merging the later implementation pull request, stays with Mark. This plan does not merge, approve, or tag.
2. Mark's approval of the implementation pull request is the expert determination for `map_version: 5` (`BH-20-6`). There is no separate pre-step.
3. Applying Terraform in `infra/security-audit/` and `infra/envs/sanitize/` is Mark's. The implementation pull request only adds the files. `app_fields_kms.tf:20-21` records that a key policy which names a role is applied after that role exists. Apply order is in Deploy.
4. The master ruleset is not in git. `R8.4` already describes code-owner review as in force, and `.github/CODEOWNERS:3` is `* @mark-arrowaud`. Mark confirms the master ruleset still requires a review from code owners (`BH-20-4`). The implementation pull request adds an explicit CODEOWNERS line for the determination file. It does not call the GitHub rulesets API.
5. The Census 2020 DHC ZCTA population file is downloaded once while building the implementation, from the Census Bureau, and committed as the extract named in `census/PROVENANCE.md`. This plan does not invent a ZIP3 population. No network call at sanitize time (`R10.7`).
6. A production sanitize run is an operator action after the Terraform apply. It is not part of either pull request.

No card step starts with "Human step:" beyond those locks. None are skipped.

## Open questions

None blocking. Mark locked `map_version: 5`, the clone shape `1 × db.r6g.large` (`instance_count = 1`, no reader), the five `BH-19-13` barriers, the 14-day S3 lifecycle, and the `map_version: 5` determination seed.

Choices below are decisions for this plan. They are flagged for Blackhat in Attack surface. They are not re-opened product questions.

## Decision ledger

| Id | Decision | Where it is locked |
| --- | --- | --- |
| D1 | One implementation pull request builds both increments. The entrypoint, lock, and teardown exist once (`QVR-19` item 6a, `QVR-20` item 7). | Cards. |
| D2 | The package is `@quiver/sanitize` at `infra/ops/sanitize`. It does not import `apps/api` or `packages/api-client` (`R1.1`). It may depend on `@quiver/types` for closed enums that the map codebook is tested against (`R1.2`). | `pnpm-workspace.yaml:1-3` has only `apps/*` and `packages/*`. |
| D3 | `map_version` becomes `5`. `classification-map.yaml:1` is `4` today. | Mark 2026-10-27. `README.md:9`. |
| D4 | The TypeORM ledger table is `typeorm_migrations`, columns `id`, `timestamp`, `name`, action `keep`, role `operational_metadata`. The spec's word "migrations" is this table. | `apps/api/src/db/data-source.ts:484`. Drift note below. |
| D5 | `noah_es_event.reference_ids_json` stays parent `keep` with `reference_ids_json[].rel` `keep` and `reference_ids_json[].resourceId` `scrub_fake` (`external_person_key`, `identifies: patient`). Unparseable text becomes SQL `NULL`. | Spec's path option. Column is `text NULL` at `NoahEsEvent.ts:81-82`. |
| D6 | `workflow_access_grant` stays. `token_hash` becomes a unique deterministic 64-hex digest. `revoked_at` is set to the clone as-of time when it is null. The table is not `delete_rows`, because `audit_log.actor_grant_id` references it. | `1745645100031-GuestWorkflowPlatform.ts:109,121,150-154`. |
| D7 | Nullable `secrets_null` columns are SQL `NULL`. The eight `NOT NULL` columns use the typed empties in `QVR-19` item 2c. | Entities and migrations cited under Evidence. |
| D8 | `GENERATED ALWAYS` columns are never in `UPDATE ... SET`. The writer reads `INFORMATION_SCHEMA.COLUMNS.EXTRA`. | Six columns under Evidence. MySQL error 3105. |
| D9 | `location_id` values `<= 0` (`-1` and `0`) are fixed points. `NULL` stays `NULL`. | `RptOrgPlannerMetricSnapshot.ts:17-19,25,39-41`. `vcpAttributedLocation.ts:5`. `RptOrgMonthlyCohortMember.ts:36-41`. |
| D10 | US country predicate for ZIP: `NULL` or case-insensitive trim equal to `US`, `USA`, or `UNITED STATES`. Any other country sets `postal_code` to null. | `CdrPatient.ts:118-119` (`varchar(128)` nullable). Spec item 2b. |
| D11 | Age cap runs after the first-of-month shift. Reference date is the clone as-of UTC date. Age is completed years. Anyone 90 or older becomes 1 January of `(asOf.year - 90)`. | `BH-19-6`. |
| D12 | Census input is the real 2020 DHC Table P1 total population by ZCTA5, rolled up by the first three digits. `'000'` is a string. No invented population in git. | Spec item 2b. Clinical-reference rule applied to official statistics. |
| D13 | Clone Terraform does not edit `infra/envs/prod/aurora.tf`. SGs are created in the prod VPC by tag lookup (`Name = quiver-prod`, private `tier = private`). | `aurora.tf:16,29`. `network/vpc.tf:8-10`. `network/subnets.tf:27-29`. |
| D14 | Pepper CMK and audit CMK are new keys in `infra/security-audit/`, same account as the central CMK, no `AllowHipaaProdWorkloads` root grant. The central CMK is not used for the pepper. | `main.tf:146-169`. `BH-19-7`, `BH-19-12`. |
| D15 | The non-PHI audit record is a DynamoDB item, not a row on the clone and not prod Aurora. | `QVR-19` item 6c. |
| D16 | Distribution bucket uses the central CMK with `kms:ViaService` for S3. Lifecycle expiration is 14 days. Presign expiry is 900 seconds. | Mark 2026-10-27. `R8.2`. `BH-20-5`. |
| D17 | API integration stays on `mysql:8.4`. Sanitize integration is a new job on `mysql:8.0` with a MySQL 8.0 client. | `ci-pr.yml:66`. `variables.tf:48-51`. `BH-20-9`. |
| D18 | Secondary `operator_status` is set to `'revoked'`, not `'disconnected'`. `'disconnected'` is not in `NOAH_ES_OPERATOR_STATUSES`. Subscription id is `NULL` and `event_subscription_state` is `'not_registered'`. | Drift note. `noahEs.ts:5-12`. `NoahEsConnection.ts:92-93`. `noahEsEventCatchUp.ts:20`. |
| D19 | No product route, no `@quiver/types` slug, no `packages/api-client` method, no UI, no `apps/api` migration, no feature flag. `docs/dev/sanitized-data.md` stays out of operator-docs. | `manifest.ts:8`. Done bar note. |
| D20 | `workflow_access_grant.token_hash` digest is `SHA-256(utf8(pepper) || 0x00 || utf8("workflow_access_grant.token_hash") || 0x00 || utf8(decimal id))` as 64 lowercase hex chars. | D6. |

## Drift called out

1. **Ledger table name.** The spec says map `migrations`. The physical table is `typeorm_migrations` (`data-source.ts:484`). Mapping a table named `migrations` would fail the coverage gate in both directions (`README.md:50`): the live table would be unmapped, and the map entry would name a table that is not there. Stage 2 maps `typeorm_migrations` only.
2. **`operator_status`.** The card text says `'disconnected'`. That string is not a member of `NOAH_ES_OPERATOR_STATUSES` (`packages/types/src/noahEs.ts:5-12`). The catch-up arms only `connected_full` and `connected_partial` (`noahEsEventCatchUp.ts:20`). Stage 2 writes `'revoked'`, which is in the enum and outside that set, and still clears the subscription columns the spec names. Blackhat can require an enum addition; this plan does not add one.
3. **`omitted_paths_json` parent.** The spec's 24 guarded entries count `omitted_paths_json[]` once. The parent column's bytes change when a segment is nulled, so the parent column entry (`classification-map.yaml:3492`) also gets `guard: plain_path_segments` and is excluded from the byte-identical sample. That is 25 YAML entries carrying `guard`, and 24 guard sites in the spec's list plus this parent.
4. **`org_ehr_connection.base_url` / `ehr_practice_id`.** Those columns are not on `OrgEhrConnection.ts` and not in the map. The practice id that is `env_bound_config` is `org.ehr_practice_id` (`classification-map.yaml:6123`). Stage 2 scrubs the 28 `semantic_role: env_bound_config` entries that exist, not a guessed column list.
5. **Terraform matrix.** `classify-pr-paths.test.sh` line 197 expects `["test","prod"]` and line 198 expects `infra/envs/${{ matrix.env }}`. Adding `sanitize` updates that expected JSON in the same implementation pull request. `infra/security-audit` is a separate job so the working-directory formula stays true.
6. **Root `test:integration`.** `package.json:16` stays `--filter=@quiver/api`. Sanitize MySQL tests are a new job. Folding them into the API job would run them on `mysql:8.4` (`ci-pr.yml:66`).
7. **README line 48.** It says the only generated columns are the two from `1745644800002`. Master has four more. The README edit that removes the stale tombstone sentence also names all six.

## Evidence on master `b3539cb2`

### Map, README, workspace, CI

- `infra/ops/sanitize/classification-map.yaml:1` is `map_version: 4`. The file is 10,669 lines. It names 93 tables. Action counts: `keep` 1230, `structural_remap` 338, `scrub_fake` 117, `delete_rows` 69, `secrets_null` 19, `non_phi` 6.
- Table-level `delete_rows` (no column, no path): `assistant_oauth_grant` `:3`, `assistant_oauth_transaction` `:116`, `auth_otp_attempt` `:457`, `express_session` `:4260`, `guest_verification_attempt` `:4457`, `marketing_guest_otp_attempt` `:4906`, `rate_limit_hit` `:6627`. `README.md:63` names those seven.
- `infra/ops/sanitize/README.md` is 93 lines. `:9` records versions 1 through 4. `:28` says bump `map_version` when an entry's action, role, subject, or path set changes. `:37-38` is the `errors_summary` exception. `:46` ends with the stale sentence that this tree has no tombstone-guid table and no `merge_survivor_guid`, `reference_ids_json`, or `merged_into_guid`. `:48` names only two generated columns. `:50` fails closed in both directions. `:57` says the map does not contain hostnames. `:66-82` is the prose guard list, including the monthly note at `:76-78` that values are numbers or booleans.
- `pnpm-workspace.yaml:1-3` is `apps/*` and `packages/*` only.
- `package.json:16` is `turbo run test:integration --filter=@quiver/api`.
- `.github/workflows/ci-pr.yml` is 178 lines. `:66` is `image: mysql:8.4`. `:102-113` runs `pnpm test:integration` in `apps/api`. `:151-155` matrix is `env: [test, prod]` with `working-directory: infra/envs/${{ matrix.env }}`. `:173-178` is `terraform fmt`, `init -backend=false`, `validate`.
- `.github/scripts/classify-pr-paths.sh:12` allowlists `^\.cursor/plans/.+\.md$`. `:197` of `classify-pr-paths.test.sh` locks the Terraform env list. This plan-only pull request stays inside that allowlist.
- `.github/CODEOWNERS:3` is `* @mark-arrowaud`. `:10` covers `/infra/`.
- `apps/api/docker-compose.test.yml:6` is `image: mysql:8.4`.
- `infra/modules/aurora/variables.tf:48-51` pins `8.0.mysql_aurora.3.12.0`.
- `apps/api/src/operatorDocs/manifest.ts:8` says subfolders under `docs/` are never listed. `docs/dev/sanitized-data.md` does not exist yet and is not added to the manifest. No `pnpm updocs` for this doc.

### Schema catch-up (`BH-19-9`)

- `apps/api/src/entities/*.ts` is 96 files including `index.ts`, so 95 entity classes. The map's 93 tables plus the two unmapped tombstone entities account for them.
- `apps/api/src/migrations/` has 130 files. The newest is `1745645100116-AssistantOauthGrant.ts`. `1745645100117` is not on this commit. `data-source.ts:480-481` registers `NoahEsCertFollowup1745645100115` and `AssistantOauthGrant1745645100116`.
- `1745645100115-NoahEsCertFollowup.ts:14-22` adds `cdr_patient.noah_deleted_at` and `noah_merged_into_patient_id` with `FK_cdr_patient_noah_merged_into`. `:24-26` adds `noah_es_action_locator.removed_at`. `:33-37` adds `noah_es_event.transmission_at`, `merge_survivor_guid`, `reference_ids_json`. `:39-59` creates `noah_es_guid_tombstone`, including `:49` `event_at datetime(3) GENERATED ALWAYS AS (COALESCE(transmission_at, created_at)) STORED`. `:61-72` creates `noah_es_action_tombstone`.
- `NoahEsGuidTombstone.ts:12-35` has no `event_at` property. An entity scan misses it. `information_schema` will not.
- `NoahEsActionTombstone.ts:10-24`. `NoahEsActionLocator.ts:38-40`. `NoahEsEvent.ts:75-89` (`run_id` is `varchar(32)` at `:88-89`). `CdrPatient.ts:50-55`.
- `noahEsLifecycleWriter.ts:6-10` classes `reference_ids_json` with `resource_id`.
- Audiogram paths are in `packages/types/src/audiogram/audgDataV1.ts`: `levelUnit` `:78-81`, Weber `:100-113`, additional masking `:116-122`, ear `transducer` `:124-127`, speech `transducer` `:139-142`, document `:148-169`. Writers: `sunoNoahHimsaProjections.ts:221-236` (`transducer`) and `:379-408` (`additionalMasking`). None of the 16 paths are in the map. `data.payload` is `secrets_null` at `classification-map.yaml:2497-2501`.
- Guard and generalize anchors (table-entry start line): `cdr_patient.date_of_birth` `:1884`, `postal_code` `:2010`, `country` `:1860`, `state` `:2100`. Catalog: `cdr_fee_mapping.description` `:876`, `cdr_line_item.assigned_tags` `:1452`, `cdr_line_item.description` `:1500`, `cdr_payment.refund_reason` `:3252`, `cdr_visit.assigned_tags` `:3678`, `cdr_visit.outcome_reason` `:3828`. Errors: `org_ehr_connection.last_test_error` `:6291`, `scheduled_work_item.last_error` `:7424`, `cdr_ingestion_run.errors_summary` `:1194`. Omitted paths: column `:3492`, path `:3499`. Clinical open maps: `:2323`, `:2407`, `:2485`, `:2551`, `:2599`, `:2641`, `:2761`, `:2767`, `:2821`. VCP monthly paths: `:8025`, `:9015`, `:9453`. `optionWeights` `:10485`. `subscales` `:10599`.
- `packages/types/src/archimedes/types.ts:14-28` is `VcpCommittedOutputs` and `VcpScenarioMonthOverride`. `:44` is `monthly?: Record<string, VcpScenarioMonthOverride>`.
- `NoahEsHarvestService.ts:609-645` writes `errors_summary` with the three `records_*_by_kind` objects and a nested `noah_es` object that includes string `stopReason` and `fieldsOmitted`. `scheduledHarvestJob.ts:163-166` reads `feed_drain.skipResidual` as a boolean.

### MySQL constraints (`BH-19-11`)

`GENERATED ALWAYS` on this commit:

| Column | Where | Map today |
| --- | --- | --- |
| `org_relationship.active_flag` | `1745644800002-PracticeOwnershipAndHipaa.ts:24-26` VIRTUAL | `:6519` `keep` |
| `org_relationship.owner_active_target` | same file `:31-33` VIRTUAL | `:6561-6566` `structural_remap` |
| `cdr_visit.visit_anchor_at` | `1745645100055-CdrVisitVisitAnchorAt.ts:15` VIRTUAL | `:3918` |
| `location_ehr_link.cdr_primary_ehr_id` | `1745645100084-LocationEhrLinkCdrPrimary.ts:18` STORED | `:4714` |
| `scheduled_work_item.open_slot` | `1745645100099-ScheduledWorkItem.ts:29` | `:7430` |
| `noah_es_guid_tombstone.event_at` | `1745645100115:49` STORED | absent |

`NOT NULL` `secrets_null` columns:

| Column | DDL |
| --- | --- |
| `audit_log.details` | `1745644800000-InitialSchema.ts:144` `json NOT NULL`. Map `:271`. |
| `auth_domain.provider_config` | `InitialSchema.ts:61` `json NOT NULL`. Map `:379`. Also `env_bound_config`. |
| `workflow_response.answers` | `1745645100031:93` `json NOT NULL`. Map `:10556`. |
| `org_ehr_connection.bearer_token_ciphertext` | `OrgEhrConnection.ts:28` `text` not nullable. Map `:6201`. |
| `org_ehr_connection.bearer_token_preview` | `OrgEhrConnection.ts:32` `varchar(16)` not nullable. Map `:6207`. |
| `external_credential.password_preview` | Map `:4337`. |
| `external_credential_rotation.password_preview` | Map `:4397`. |
| `workflow_access_grant.token_hash` | `1745645100031:109,121` `char(64) NOT NULL` plus `UNIQUE KEY IX_workflow_access_grant_token_hash`. Map `:9962`. `revoked_at` is nullable (`:115`). Map `:9956`. |

Other `secrets_null` columns are nullable and take SQL `NULL`: `auth_domain.oidc_client_secret_ciphertext` (`AuthDomain.ts:44`), `auth_domain.verification_token` (`:48`), `cdr_inbound_drop.header_line` (`CdrInboundDrop.ts:71`), `cdr_source_capture.raw_payload` (`CdrSourceCapture.ts:63`), `external_credential.password_ciphertext` (`ExternalCredential.ts:50`), `marketing_support_list.webhook_headers_json` (`MarketingSupportList.ts:59`), `noah_es_connection.event_notification_secret_ciphertext` (`NoahEsConnection.ts:78`), `noah_es_connection.grant_snapshot_ciphertext` (`:54`), `org_ehr_connection.harvest_state` (`OrgEhrConnection.ts:56`), `org_relationship.metadata` (`OrgRelationship.ts:42-43`).

Sentinels and composites:

- `PRACTICE_SLICE_LOCATION_ID = -1` at `RptOrgPlannerMetricSnapshot.ts:25`. Comment `:17-19` and column `:39-41`. Map `location_id` `:6848`.
- `UNATTRIBUTED_LOCATION_ID = 0` at `apps/api/src/services/vcp/vcpAttributedLocation.ts:5`. Cohort column `RptOrgMonthlyCohortMember.ts:36-41`. Map `:6776`. The review's cite `financialLocationPredicates.ts:12` is `SqlPredicate.params` on this commit, not the sentinel.
- `document.host_id` `Document.ts:33-35` with `host_type` `:30-31`. Codes `packages/types/src/documentHostTypes.ts:12-43` (`org` 1, `location` 2, `equipment` 3, `vendor_contract` 4, `ops_license` 5).
- `external_credential.host_id` `ExternalCredential.ts:32-34`. Codes `externalCredentialHostTypes.ts:13-49` (the same five plus `vendor` 6).
- `audit_log.resource_id` `AuditLog.ts:48-49` nullable after `1745645100115:75`. Discriminator `resource_type` `:45-46`. Original `InitialSchema.ts:143` was `NOT NULL`.
- `vcp_plan_unit.scope_key` `VcpPlanUnit.ts:47-52`. Map `:9602`. Frozen month map `:8600`. JSON `scopeKey` path `:9159`.
- `marketing_support_list_membership.trigger_key` map `:5349`. Formats `visit:${id}` and `device:${id}` at `packages/types/src/marketingSupportLists.ts:333-338`, used at `evaluateMatch.ts:117` and `:128`. Union at `candidateGraph.ts:53-54`.
- `noah_es_authorization_request.idempotency_key` map `:5547`. Shape `noah-es-${slug}-${tenantId}-${12 hex}` and reconnect suffix `-r${generation}` at `noahEsConnectionService.ts:63-83`.
- `noah_es_event.run_id` map `:5847`.

### Accounts, Aurora, sessions (`BH-19-12`, `BH-19-13`, `BH-20-10`)

- `infra/README.md:36-46`: workloads in account `419022575367`, region `us-east-2`, central CMK in `828078129782`. `infra/envs/prod/main.tf:1-11` sets `name_prefix = quiver-prod` and the same ids. `infra/envs/test/main.tf:22-29` is `arwaud.com` and `10.20.0.0/16`. Prod VPC CIDR is `10.30.0.0/16` at `prod/main.tf:36`.
- `infra/envs/prod/aurora.tf:16` `allowed_security_group_ids = [module.ecs_service.task_security_group_id]`. `:23-25` `db.r6g.large` and `instance_count = 2` (writer and reader). `:29` `deletion_protection = true`. `:36` `manage_master_user_password = false`. The clone is `instance_count = 1`. It matches the instance class, not the reader.
- Cluster id is `${var.name_prefix}-aurora` (`infra/modules/aurora/main.tf:2`), so prod is `quiver-prod-aurora` and test is `quiver-test-aurora`.
- SG ingress is only from `allowed_security_group_ids` (`infra/modules/aurora/network.tf:11-35`).
- Central CMK statement `AllowHipaaProdWorkloads` is `infra/security-audit/main.tf:146-169`. `via_service_workload_list` `:25-33` is S3, RDS, Secrets Manager, Logs, SNS, SQS, ECR. DynamoDB is not on that list. This plan does not add it.
- App-fields keys are the pattern for a CMK with no account-root grant (`app_fields_kms.tf:1-7,17-21`).
- Prod does not output `vpc_id`. It does output `private_subnet_ids` (`outputs.tf:56-59`) and `task_security_group_id` (`:51-54`). The VPC `Name` tag is the name prefix (`network/vpc.tf:8-10`). Private subnets are tagged `tier = private` (`network/subnets.tf:27-29`).
- `express_session` is queried from `typeOrmSessionStore.ts:11`. `rate_limit_hit` is written at `TypeOrmRateLimitStore.ts:35-39`. Both entities are on `AppDataSource` (`data-source.ts:263-265,296-299,348`).
- `tests/integration/globalSetup.ts:21` calls `runMigrations()`. `apps/api/src/db/migrate.ts:13` does the same. Neither file names the table; `migrationsTableName` does.
- `1745644800005-FixPlatformDomainPerEnv.ts:18-20` and `:33-36`: prod domain `arrowaud.io`, test domain `arwaud.com`.
- Test schedules: `infra/envs/test/cdr_harvest.tf:1-3` and `work_queue.tf:1-2` are EventBridge every 30 minutes. `prepareNoahEsEventCatchUp` is `noahEsEventCatchUp.ts:36-43`.
- `MARKETING_SUPPORT_LIST_STATUSES` is `draft`, `active`, `paused` (`packages/types/src/marketingSupportLists.ts:7`).
- `event_subscription_state` includes `not_registered` (`NoahEsConnection.ts:92-93`).
- No `CREATE TRIGGER` under `apps/api/src/migrations/`.

### Env-bound columns (28)

All `semantic_role: env_bound_config` on this map, table-entry start line:

`auth_domain.cognito_idp_name` `:331`, `auth_domain.provider_config` `:379` (`secrets_null`), `cdr_inbound_drop.source_bucket` `:996`, `cdr_inbound_drop.source_key` `:1008`, `cdr_inbound_file.split_s3_key` `:1128`, `cdr_inbound_file.suno_practice_id` `:1140`, `cdr_ingestion_run.archive_uri` `:1170`, `cdr_ingestion_run.source_ref` `:1248`, `cdr_source_capture.archive_uri` `:3420`, `document.storage_key` `:4098`, `external_credential.portal_url` `:4349`, `location.website` `:4708`, `marketing_support_list.webhook_url` `:5127`, `noah_es_authorization_request.app_portal_url` `:5517`, `noah_es_connection.api_base_url` `:5595`, `app_connection_id` `:5601`, `claimed_tenant_id` `:5607`, `event_subscription_endpoint_url` `:5631`, `event_subscription_id` `:5643`, `tenant_id` `:5739`, `noah_es_event.tenant_id` `:5859`, `ops_license.portal_url` `:6051`, `org.ehr_practice_id` `:6123`, `platform_setting.setting_key` `:6597`, `platform_setting.value_json` `:6609`, `sage_export_publish.outbound_key` `:7316`, `vendor.website` `:9734`, `vendor_contract.portal_url` `:9836`.

`org_ehr_connection.auto_sync_enabled` is `keep` / `operational_metadata` at `:6177`, not env-bound. Disarm is a separate write.

## Stage 2 file inventory

TypeScript files are new unless marked modify. Budgets: file ≤ 500 lines, function ≤ 60 lines, cyclomatic complexity ≤ 15. `classification-map.yaml` is the source of truth and is already 10,669 lines. It stays one file. The 500-line budget applies to TypeScript and to Terraform, not to that YAML. `classify-pr-paths.test.sh` is 847 lines today. Stage 2 adds the matrix assertion and the new job guards there because `ci-pr.yml:26` runs that script by the exact command the self-test locks. Do not split that script in this change.

`apps/api/src/db/data-source.ts` is 485 lines. Stage 2 does not edit it.

### Package and map

| File | Responsibility | Lines |
| --- | --- | --- |
| `infra/ops/sanitize/package.json` | Name `@quiver/sanitize`, scripts `build`, `lint`, `typecheck`, `test`, `test:integration`, bin `quiver-sanitize`. | ~40 |
| `infra/ops/sanitize/tsconfig.json` | Extends `@quiver/tsconfig`. | ~20 |
| `infra/ops/sanitize/eslint.config.js` | Shared base config. `no-restricted-imports` denies `apps/api` and `packages/api-client`. | ~30 |
| `infra/ops/sanitize/vitest.config.ts` | Unit coverage, `perFile: true`, lines 90, branches 90. | ~40 |
| `infra/ops/sanitize/vitest.integration.config.ts` | MySQL 8.0 files plus the unit include, same thresholds. | ~40 |
| `pnpm-workspace.yaml` | Add `infra/ops/sanitize`. Modify. | +1 |
| `classification-map.yaml` | `map_version: 5`, new columns and paths, `generalize`, `guard`, `remap_format`, `remap_domain`, `fake_format`. Modify. | existing |
| `expert-determination.yaml` | One determination, `map_version: 5`. | ~25 |
| `README.md` | Version line, delete the stale tombstone sentence on `:46`, fix `:48` and `:76-78`, add the barrier section and the pipeline pointer. Modify. | ~220 |
| `census/PROVENANCE.md` | DHC P1 product, edition, download date, ZCTA-to-ZIP3 roll-up, both SHA-256s. | ~40 |
| `census/buildZip3Table.ts` | Regenerates `zip3-population.json` from the committed ZCTA extract. Not used at run time. | ~120 |
| `census/dhc-zcta-p1.csv` | Real ZCTA5 population extract. Data, not code. | data |
| `census/zip3-population.json` | `{ zip3: population }` integers. Generated. | data |

### Pipeline modules (`src/`)

| File | Responsibility | Lines |
| --- | --- | --- |
| `cli.ts` | Parse argv. Commands `run`, `reap`, `restore`, `presign`. Call `runPipeline` or the named module. No business rules. | ~120 |
| `runPipeline.ts` | Order: lock, isolate, provenance, password, connect, coverage, watermark, triggers, delete, remap, scrub, generalize, guards, secrets, smoke, pack, audit, teardown in `finally`. | ~200 |
| `map/mapSchema.ts` | Zod for one entry. Exhaustive `action` and `guard` unions (`R3.6`). | ~180 |
| `map/loadMap.ts` | Read YAML, reject duplicate table+column and table+path, require `fake_format` on every `scrub_fake`. | ~120 |
| `coverage/liveSchema.ts` | `INFORMATION_SCHEMA.COLUMNS` and `TRIGGERS` queries. | ~80 |
| `coverage/coverageGate.ts` | Both directions for tables and columns. Allowlist only `_sanitize_clone_watermark` when it already exists. | ~150 |
| `coverage/jsonPathWalk.ts` | Recursive key walk. Stop at `secrets_null` and at `guard` open maps. | ~160 |
| `sql/generatedColumns.ts` | Skip `EXTRA` containing `GENERATED`. | ~50 |
| `sql/secretsNull.ts` | `NULL`, `'{}'`, `''`, or the token-hash digest. | ~80 |
| `sql/deleteRows.ts` | `DELETE` for table-level `delete_rows` after triggers are gone. | ~40 |
| `sql/dropTriggers.ts` | `INFORMATION_SCHEMA.TRIGGERS` then `DROP TRIGGER IF EXISTS`. | ~50 |
| `sql/watermark.ts` | Create, insert, and `SELECT` on the same connection. | ~70 |
| `remap/assignSurrogates.ts` | Disjoint new ids. Two-phase offset. | ~120 |
| `remap/applyRemap.ts` | `FOREIGN_KEY_CHECKS` off, apply, on, then a dangling-FK query before commit. | ~150 |
| `remap/polymorphic.ts` | `host_id`, `resource_id` from codebook. | ~100 |
| `remap/composites.ts` | `scope_key`, `trigger_key`, `idempotency_key`, `run_id`, JSON `scopeKey`. | ~150 |
| `transform/usCountry.ts` | D10 predicate. | ~30 |
| `transform/generalizeDob.ts` | Shift then cap. | ~60 |
| `transform/generalizeZip.ts` | ZIP3 and the census floor. | ~70 |
| `transform/zip3Table.ts` | Load JSON, export SHA check helper. | ~40 |
| `transform/scrubFake.ts` | Pepper HMAC, `fake_format`, fit to `CHARACTER_MAXIMUM_LENGTH`. | ~100 |
| `transform/guardFrequency.ts` | `min_count_5_or_fake`. | ~50 |
| `transform/guardErrorLine.ts` | `redact_error_line_200`. | ~70 |
| `transform/guardPaths.ts` | `plain_path_segments`. | ~50 |
| `transform/guardErrorsSummary.ts` | `errors_summary_counts`. | ~80 |
| `transform/guardOpenMap.ts` | `open_map_scalars_or_short_codes`. | ~50 |
| `transform/guardVcpMonthly.ts` | `vcp_monthly_override_map`. | ~90 |
| `transform/guardNumberMap.ts` | `option_weights_number_map` and `subscales_number_map`. | ~70 |
| `isolate/provenanceGate.ts` | Five `DescribeDBClusters` checks. Pure given the API result. | ~100 |
| `isolate/cloneCluster.ts` | Restore, tag, one `db.r6g.large`, SG, snapshot alternate. | ~180 |
| `isolate/clonePassword.ts` | In-memory password, `ModifyDBCluster`, `ApplyImmediately: true`, wait. | ~80 |
| `isolate/runLock.ts` | Conditional DynamoDB put. | ~60 |
| `isolate/teardown.ts` | Delete instance then cluster. Idempotent. | ~70 |
| `isolate/reaper.ts` | Delete sanitize clusters whose TTL tag is past. | ~80 |
| `smoke/smokeRules.ts` | DOB, age, ZIP, sentinels, generated owner column, byte sample, guards. | ~180 |
| `smoke/practiceWalk.ts` | One synthetic org, one audiogram with the 16 paths, names faked, measures kept. | ~120 |
| `audit/auditRow.ts` | Non-PHI item. Refuse if a value looks like the pepper. | ~80 |
| `pack/expertGate.ts` | Smoke passed and `map_version` has a determination. | ~50 |
| `pack/mysqldumpArgs.ts` | Fixed flags plus generated `--ignore-table`. | ~60 |
| `pack/definerStrip.ts` | DDL and `/*!500…*/` only. | ~80 |
| `pack/packDump.ts` | Data pass, schema pass, gzip, SHA-256, manifest. | ~140 |
| `restore/restorePack.ts` | Verify SHA-256, import, refuse on mismatch. | ~80 |
| `aws/presign.ts` | `Expires: 900`. | ~40 |
| `secondary/targetLock.ts` | Cluster id must be `quiver-test-aurora`. | ~40 |
| `secondary/envBoundScrub.ts` | The 28 entries. | ~120 |
| `secondary/disarmJobs.ts` | Auto-sync, Noah, marketing webhook. | ~70 |
| `secondary/secondarySmoke.ts` | `BH-20-3` fail closed. | ~80 |

Tests live beside those files as `*.test.ts` and `*.integration.test.ts`. Each test file stays ≤ 500 lines. Split by AC group if one file would cross that.

### Terraform and CI

| File | Responsibility | Lines |
| --- | --- | --- |
| `infra/security-audit/sanitize_kms.tf` | Pepper CMK and audit CMK. Key policies name only the sanitize role. `prevent_destroy` on both keys (`R8.5`). | ~200 |
| `infra/envs/sanitize/versions.tf` | Terraform `>= 1.10.0`, AWS `~> 5.70`, S3 backend stub matching `prod/versions.tf:1-15`. | ~20 |
| `infra/envs/sanitize/providers.tf` | `us-east-2` only (`R8.1`). Workload account. No `us-east-1`. | ~40 |
| `infra/envs/sanitize/network.tf` | Data sources for VPC `Name=quiver-prod` and private subnets. `sanitize_task_sg`, `sanitize_clone_sg`. | ~80 |
| `infra/envs/sanitize/iam.tf` | Job role and fetch role. Allows and the five Deny barriers. | ~220 |
| `infra/envs/sanitize/iam_fetch.tf` | Eng/QA fetch role. S3 Get, KMS decrypt via S3. | ~80 |
| `infra/envs/sanitize/pepper_secret.tf` | Secret, resource policy `Deny` `ArnNotEquals`. | ~70 |
| `infra/envs/sanitize/audit_table.tf` | DynamoDB on-demand, audit CMK, PITR on. | ~60 |
| `infra/envs/sanitize/distribution.tf` | Bucket, BPA, TLS deny, 14-day expiration, central CMK. | ~100 |
| `infra/envs/sanitize/reaper.tf` | EventBridge hourly, same task image, command `reap`. | ~80 |
| `infra/envs/sanitize/cluster.tf` | Dedicated ECS cluster and task definition. Not the API task role. | ~80 |
| `infra/envs/sanitize/outputs.tf` | Role ARN, secret ARN, bucket name, table name. No passwords. | ~40 |
| `infra/envs/sanitize/README.md` | Apply order. No prod Aurora edit. | ~60 |
| `.github/workflows/ci-pr.yml` | Matrix gains `sanitize`. New jobs `sanitize-integration` and `terraform-check-security-audit`. Modify. | ~178 to ~280 |
| `.github/scripts/classify-pr-paths.test.sh` | W45 expects `["test","prod","sanitize"]`. New job guards. Modify. | ~847 to ~900 |
| `.github/CODEOWNERS` | `/infra/ops/sanitize/expert-determination.yaml @mark-arrowaud` after the `*` line. Modify. | +1 |
| `docs/dev/sanitized-data.md` | Consumer doc plus the barrier section, acceptable use, restore, empty `delete_rows` DDL. | ~280 |
| `docs/dev/engineering-standards.md` | One `R8.7` exception row for the two sanitize CMKs. Modify. The file is 444 lines. | +8 |
| `infra/ops/sanitize/Dockerfile` | Node 24 image for the Fargate task. Digest pin is an operator step when the image is pushed (`R8.6`). | ~25 |

No file under `apps/api/`, `packages/api-client/`, or `packages/types/src` changes except the test that the codebook matches `DOCUMENT_HOST_TYPES` and `EXTERNAL_CREDENTIAL_HOST_TYPES`, and that test lives in `@quiver/sanitize` and imports those constants.

`docs/dev/engineering-standards.md` is an operator-docs path only if it were at `docs/*.md`. It is under `docs/dev/`, so `pnpm updocs` is not run.

## Map v5 entries to add

`generalize` and `guard` are absent or present. They are not a second `action`. `action` stays the six-way enum in `README.md:13-22`.

New physical columns:

| Table.column | action | role | identifies | notes |
| --- | --- | --- | --- | --- |
| `noah_es_guid_tombstone.id` | `structural_remap` | `quiver_surrogate` | `none` | PK. `remap_format: surrogate_int`. |
| `noah_es_guid_tombstone.org_id` | `structural_remap` | `quiver_surrogate` | `organization` | FK `org.id`. |
| `noah_es_guid_tombstone.noah_guid` | `scrub_fake` | `external_person_key` | `patient` | `fake_format: guid`. |
| `noah_es_guid_tombstone.kind` | `keep` | `operational_metadata` | `none` | Closed `deleted` or `merged`. |
| `noah_es_guid_tombstone.merged_into_guid` | `scrub_fake` | `external_person_key` | `patient` | `fake_format: guid`. Null stays null. |
| `noah_es_guid_tombstone.patient_id` | `structural_remap` | `quiver_surrogate` | `patient` | FK `cdr_patient.id`. |
| `noah_es_guid_tombstone.transmission_at` | `keep` | `operational_metadata` | `none` | |
| `noah_es_guid_tombstone.created_at` | `keep` | `operational_metadata` | `none` | |
| `noah_es_guid_tombstone.event_at` | `keep` | `operational_metadata` | `none` | STORED generated. Never `SET`. |
| `noah_es_action_tombstone.id` | `structural_remap` | `quiver_surrogate` | `none` | |
| `noah_es_action_tombstone.org_id` | `structural_remap` | `quiver_surrogate` | `organization` | |
| `noah_es_action_tombstone.action_id` | `scrub_fake` | `external_person_key` | `patient` | `fake_format: opaque`. |
| `noah_es_action_tombstone.transmission_at` | `keep` | `operational_metadata` | `none` | |
| `noah_es_action_tombstone.created_at` | `keep` | `operational_metadata` | `none` | |
| `cdr_patient.noah_deleted_at` | `keep` | `clinical_chronology` | `none` | |
| `cdr_patient.noah_merged_into_patient_id` | `structural_remap` | `quiver_surrogate` | `patient` | Self-FK. Same patient id map. |
| `noah_es_action_locator.removed_at` | `keep` | `operational_metadata` | `none` | |
| `noah_es_event.transmission_at` | `keep` | `operational_metadata` | `none` | |
| `noah_es_event.merge_survivor_guid` | `scrub_fake` | `external_person_key` | `patient` | `fake_format: guid`. |
| `noah_es_event.reference_ids_json` | `keep` | `operational_metadata` | `patient` | Parent of the two paths below. |
| `reference_ids_json[].rel` | `keep` | `operational_metadata` | `none` | |
| `reference_ids_json[].resourceId` | `scrub_fake` | `external_person_key` | `patient` | `fake_format: opaque`. |
| `typeorm_migrations.id` | `keep` | `operational_metadata` | `none` | |
| `typeorm_migrations.timestamp` | `keep` | `operational_metadata` | `none` | |
| `typeorm_migrations.name` | `keep` | `operational_metadata` | `none` | |

Sixteen `cdr_patient_measure` paths, each `action: keep`, `semantic_role: clinical_measurement`, `identifies: none`:

`data.ears[].transducer`, `data.ears[].tonePoints[].levelUnit`, `data.uncomfortableLevel[].transducer`, `data.uncomfortableLevel[].tonePoints[].levelUnit`, `data.speechDiscrimination[].transducer`, `data.speechReception[].transducer`, `data.sections[].transducer`, `data.weber.earSide`, `data.weber.transducer`, `data.weber.points[].frequencyHz`, `data.weber.points[].lateralization`, `data.additionalMasking[].frequencyHz`, `data.additionalMasking[].maskingLevelDb`, `data.additionalMasking[].earSide`, `data.additionalMasking[].stimulusOutput`, `data.additionalMasking[].transducer`.

`generalize` on existing entries: `cdr_patient.date_of_birth` `dob_month_cap90`, `cdr_patient.postal_code` `zip3_min_pop`. `action` stays `keep`.

`guard` on existing entries:

| guard | entries |
| --- | --- |
| `min_count_5_or_fake` | the six catalog columns |
| `redact_error_line_200` | `org_ehr_connection.last_test_error`, `scheduled_work_item.last_error` |
| `plain_path_segments` | `omitted_paths_json` and `omitted_paths_json[]` |
| `errors_summary_counts` | `cdr_ingestion_run.errors_summary` |
| `open_map_scalars_or_short_codes` | the nine clinical paths |
| `vcp_monthly_override_map` | the three `scenarios[].monthly` paths |
| `option_weights_number_map` | `schema.scoring[].terms[].optionWeights` |
| `subscales_number_map` | `scores[].subscales` |

`remap_format` on the composite and polymorphic entries listed in the evidence table. `location_id` on the two report tables gets `remap_format: sentinel_location`. Every other `structural_remap` integer FK gets `remap_format: surrogate_int` and `remap_domain` set to the referenced table from `INFORMATION_SCHEMA.KEY_COLUMN_USAGE` when that constraint exists. Where no constraint exists, `remap_domain` is written in the YAML. A `structural_remap` entry with neither a discovered FK nor `remap_domain` fails `loadMap` before any AWS call.

`fake_format` is required on every `scrub_fake` entry. Allowed values: `guid`, `email`, `phone`, `slug`, `opaque`. `email` renders `f` + 16 hex + `@example.invalid`. `phone` renders `+1555555` plus four hex-derived digits (the 555 exchange). `guid` is 8-4-4-4-12 hex. `slug` is 24 characters from the existing slug alphabet. `opaque` is lowercase hex truncated to the column's max length, at least 8 when the column allows it. The format comes from the map, not from the column name.

If Stage 2's base has migrations after `1745645100116`, those columns are added in this same `map_version: 5` bump before the coverage test runs. They do not become `map_version: 6`.

## Behavior

### Isolate

`runPipeline` takes a run id matching `^[a-z0-9-]{8,40}$`. The clone identifier is `quiver-sanitize-` plus that id.

1. Take the DynamoDB lock. A second run exits before `RestoreDBClusterToPointInTime`.
2. `DescribeDBClusters` and refuse when 15 clusters already match `quiver-sanitize-`.
3. `RestoreDBClusterToPointInTime` from `quiver-prod-aurora`, `RestoreType = copy-on-write`, `UseLatestRestorableTime = true`, `DeletionProtection = false`, `VpcSecurityGroupIds = [sanitize_clone_sg]`, tags `quiver:sanitize-clone=true`, `quiver:run-id=<runId>`, `quiver:ttl=<asOf plus 2 hours ISO>`. DB subnet group is the prod Aurora subnet group. One instance, class `db.r6g.large`, no reader. Public access off. Copy-on-write storage is extra cost on top of the spec's `$0.26/hr` instance figure (`~$0.09–$0.13` for 20–30 minutes, `$0.52` cap at 2 hours). Parallel Query stays off.
4. If restore fails, restore the latest automated snapshot of `quiver-prod-aurora` into a new cluster with the same name, tags, SG, and instance. Record `snapshot` instead of `clone` on the audit item.
5. Generate the master password in memory. `ModifyDBCluster` with `ApplyImmediately: true` on that cluster only. Wait until the cluster is available. Do not log the password. Do not call `GetSecretValue` on any secret whose name starts with `quiver-prod` or `quiver-test`.
6. Provenance gate, then connect to the endpoint the gate returned.
7. Coverage gate, then create `_sanitize_clone_watermark (run_id VARCHAR(64) PRIMARY KEY, source_cluster VARCHAR(128) NOT NULL, created_at DATETIME(6) NOT NULL)` and insert the run id. Creating the watermark is the first write, and it happens after the gate. The gate's allowlist names this table only when the table is already present (re-run against a leftover). It is not a map entry.

Provenance fails closed unless all of these hold: identifier matches `^quiver-sanitize-[a-z0-9-]+$` and does not contain `prod` or `test`; `CloneGroupId` is non-empty, or the identifier equals the snapshot cluster this run just created; `DeletionProtection === false`; both tags match this run; the socket host equals the described endpoint.

Every later phase calls `assertWatermark(connection, runId)` on that same connection before `DROP TRIGGER`, `DELETE`, or `UPDATE`. A miss throws and the `finally` still tears the clone down.

### Coverage

Compare `INFORMATION_SCHEMA.COLUMNS` for `TABLE_SCHEMA = DATABASE()` with the map.

- A live table or column with no map entry fails before any write.
- A map column entry whose table or column is absent fails the same way.
- `typeorm_migrations` is a mapped table, so it passes.
- `_sanitize_clone_watermark` is the only extra table the gate ignores, and only after it has been created.

JSON: for each `keep` parent that has path entries, load every distinct document (`SELECT DISTINCT column`) and walk keys. A path the map does not list fails the run. Recursion does not enter a path whose action is `secrets_null` (`data.payload` and any other `secrets_null` path). Recursion does not enter a path whose `guard` is an open map (`open_map_scalars_or_short_codes`, `vcp_monthly_override_map`, `option_weights_number_map`, `subscales_number_map`, `errors_summary_counts`, `plain_path_segments`). Those values are checked by the guard, not by static paths. The walk's elapsed milliseconds go on the audit item.

### Writes

Order inside one transaction per phase, watermark checked first:

1. Drop triggers on `delete_rows` tables discovered from `INFORMATION_SCHEMA.TRIGGERS`. `DROP TRIGGER IF EXISTS`. Zero triggers is success.
2. `DELETE FROM` each table-level `delete_rows` table.
3. Build surrogate maps. New integer ids come from a range that starts at `MAX(id) + 1000000` for that table so phase 1 (`id + offset`) and phase 2 (final id) cannot collide. `FOREIGN_KEY_CHECKS = 0` for the remap transaction. Set it back to `1` and run a dangling-FK count before commit. A count other than 0 rolls back.
4. `scrub_fake`, then `generalize`, then `guard`, then `secrets_null`.
5. Generated columns are omitted from every `SET` list. After remap, smoke reads `owner_active_target` and expects the MySQL expression: `target_org_id` when `context = 0` and `deactivated_at` is null, otherwise null (`1745644800002:31-33`).

`secrets_null` writes:

- nullable column: SQL `NULL`
- `json NOT NULL`: `'{}'`
- `text` or `varchar NOT NULL` without a unique key: `''`
- `workflow_access_grant.token_hash`: D20, and `revoked_at = asOf` where `revoked_at` is null

`min_count_5_or_fake`: group by the stored value. Count `>= 5` keeps the value. A rarer value is replaced with `scrub_fake` format `opaque`. The count is the whole column on the clone.

`redact_error_line_200`: first line only. Redact an email, a URL that contains `?`, a bearer-like token (`Bearer` plus a token, or a `sk_`/`eyJ` prefix run), a run of 6 or more digits, and a GUID. If the redacted line is empty or still matches one of those, store null. Otherwise truncate to 200 characters.

`plain_path_segments`: each segment is a key matching `^[A-Za-z0-9_]+$` or an array index of decimal digits. Anything else becomes null at that segment.

`errors_summary_counts`: walk the JSON. Keep numbers, booleans, and null. Replace strings with null. Keep one-level objects whose values are numbers, booleans, or null. Recurse into deeper objects with the same rule so `noah_es.fieldsOmitted` number maps survive and `stopReason` does not. This is the reading of `BH-19-10` that does not drop the numeric `noah_es` block at `NoahEsHarvestService.ts:623-645`.

`open_map_scalars_or_short_codes`: keep numbers, booleans, and strings matching `^[A-Za-z0-9_.:-]{1,32}$`. Null every other value. Null nested objects.

`vcp_monthly_override_map`: keys must match `^\d{4}-\d{2}$`. Each value is an object with only `drivers` and `outputs`, either optional. `drivers` values are number or boolean. `outputs` values are number or null, and the only keys are `revenuePriv`, `revenueTpa`, `unitsPriv`, `unitsTpa`, `newBuyersPriv`, `newBuyersTpa`, `hoursAvailable` (`types.ts:14-28`). Any other key or a string value is removed. A scalar monthly value is removed. This replaces the prose at `README.md:76-78`.

`option_weights_number_map`: values must be numbers. Null anything else.

`subscales_number_map`: number values only. Allowed keys are the subscale names on the questionnaire definition linked from that response. A key that is not on the definition is removed. If the definition cannot be resolved, the subscales object becomes `{}`.

`scope_key` and JSON `scopeKey`: `org:{id}`, `org:{id}:loc:{id}`, `org:{id}:ou:{id}` using the org, location, and operating-unit maps. A non-null value that does not match aborts the run. Null stays null.

`trigger_key`: `visit:{id}` or `device:{id}` using the visit and patient-device id maps. A non-null mismatch aborts.

`idempotency_key`: replace the connection slug using the `noah_es_connection.slug` map. Leave the tenant id and the hash for the primary pass (tenant id is env-bound and the secondary pass scrubs it). A non-null value that is not the `noahEsIdempotencyKey` shape becomes `NULL` (the column is nullable). Do not leave the original slug in place.

`run_id`: when the string is a decimal integer, replace it with the new `cdr_ingestion_run.id`. Otherwise abort that run's remap.

`host_id`: codebook from `documentHostTypes.ts` or `externalCredentialHostTypes.ts`, selected by `remap_domain: document_host` or `external_credential_host` and the `host_type` column. A code the codebook does not contain aborts. A test fails if the YAML codebook diverges from those two `as const` arrays.

`audit_log.resource_id`: codebook of `resourceType:` string literals found under `apps/api/src` at implementation time, each pointed at a surrogate domain (`org`, `user`, `location`, …). `organization` uses the org id map. A runtime type that is not in the codebook still gets a new id from a reserved `audit_unlisted` domain so the production id does not pass through. Null stays null. A unit test fails when a new `resourceType:` literal in `apps/api/src` is missing from the codebook.

### Generalize

DOB, UTC dates, synthetic literals the tests assert:

- As-of `2026-03-15`, DOB `1936-03-20` shifts to `1936-03-01`, which is 90 completed years, then caps to `1936-01-01` (`BH-19-6`).
- As-of `2026-03-15`, DOB `1936-04-10` shifts to `1936-04-01` and stays, because the completed age is 89.
- As-of `2026-03-01`, DOB `1936-03-01` is exactly 90 and caps to `1936-01-01`.
- A DOB whose day is not `01` after the transform fails smoke.

ZIP:

- US predicate D10. Non-US, empty, and non-5-digit values become null.
- ZIP+4 (`12345-6789` or `123456789`) uses the first three digits of the five-digit part, then the population rule.
- A 5-digit ZIP uses its first three digits.
- Population `< 20000` stores the string `'000'`. Otherwise store the three digits, including a leading zero.
- The under-20k literal in the test is copied from the generated table after the real extract is hashed. This plan does not name that ZIP3.

### Smoke

Fail the run, then teardown, when any of these is true:

- an email shape, a phone shape, or an MRN-like run of digits remains in a `scrub_fake` column (the fake formats above do not produce those)
- a DOB day is not `01`, or a completed age on the as-of date is over 90, or a 90-year-old's DOB is not 1 January of the cap year
- a `postal_code` is five digits, or a ZIP3 whose census population is under 20,000 is anything but `'000'`
- `state` or `country` changed (they are `keep` with no `generalize` and no `guard`)
- `owner_active_target` disagrees with the generated expression
- a `location_id` of `-1` or `0` changed
- a sampled `keep` column that has neither `generalize` nor `guard` differs from a snapshot taken before the write phases
- a guarded column violates its guard
- the practice-walk audiogram lost `frequencyHz` or a threshold `levelDb`, or kept a patient `given_name`

The byte-identical sample is every unguarded, ungeneralized `keep` column on the fixture, and on a production run it is 50 rows per such column or the whole column when smaller. Guarded and generalized columns are not in that sample.

### Pack

Refuse when smoke did not pass, or when `expert-determination.yaml` has no entry whose `map_version` equals `classification-map.yaml`'s `map_version`.

Determination file:

```yaml
determinations:
  - map_version: 5
    date: 2026-10-27
    determiner: Mark
    role: privacy officer
    rationale: "Identity unlink for eng/QA at map_version 5: month-capped DOB, ZIP3 with the Census floor, deterministic fakes, secrets cleared."
```

`date: 2026-10-27` is the date Mark locked `map_version: 5`. His approval of the implementation pull request is the determination.

Data-bearing `mysqldump` flags, in this order: `--single-transaction --routines --triggers --events=false --set-gtid-purged=OFF --no-tablespaces --hex-blob --default-character-set=utf8mb4 --skip-comments`, then one `--ignore-table=<db>.<table>` for each table-level `delete_rows` entry, plus `--ignore-table=<db>._sanitize_clone_watermark`. The sanitize audit store is DynamoDB, so it has no `--ignore-table` entry. The test's expected ignore list is exactly those eight names and nothing else.

Second pass: same flags plus `--no-data`, and the positional table list is only the `delete_rows` tables. `_sanitize_clone_watermark` is not in the schema pass. `typeorm_migrations` is in the data pass.

`definerStrip` removes `DEFINER=` from `CREATE` statements for triggers, procedures, functions, and views, and from `/*!50013` / `/*!50017` comments. It does not scan inside `INSERT INTO` string literals. A row whose text contains the characters `DEFINER=` is unchanged.

Gzip the concatenated SQL. Manifest JSON beside it:

- `map_version`, `sanitizer_commit`, `clone_id` or `snapshot_id`, `as_of`, `smoke: pass`, `sha256` of the `.sql.gz` bytes
- no row counts that could be a patient census, no pepper, no endpoint hostname

`restorePack` recomputes SHA-256 and refuses before `mysql` sees the file when the digest differs.

### Secondary path

Not the day-1 operator command. `runPipeline` does not call it. `cli.ts` command `refresh-test` does, and only when `SANITIZE_SECONDARY=1`.

1. `DescribeDBClusters` and refuse unless the target identifier is exactly `quiver-test-aurora`.
2. IAM on the refresh role: `Deny` `rds:Modify*`, `rds:Delete*`, `rds-db:connect` on `quiver-prod-aurora`. Allow those modifies only on `quiver-test-aurora`.
3. For each `env_bound_config` entry whose action is `keep`, rewrite string values: `arrowaud.io` becomes `arwaud.com`; a `quiver-prod-` prefix becomes `quiver-test-`. `platform_setting.setting_key` is not rewritten (it is a catalog key, `:6597`); only `value_json` string values are. `auth_domain.provider_config` is already `'{}'` from `secrets_null` and is not rewritten again.
4. Noah URL columns that are env-bound (`api_base_url`, `event_subscription_endpoint_url`, `app_portal_url`) are set to `NULL`. This plan does not invent a QA host.
5. Disarm: `org_ehr_connection.auto_sync_enabled = 0`. `noah_es_connection.operator_status = 'revoked'` (D18). `event_subscription_id = NULL`. `event_subscription_state = 'not_registered'`. `marketing_support_list.webhook_url = NULL`. Where `status = 'active'`, set `status = 'paused'`.
6. Smoke fails if any env-bound `keep` string still contains `arrowaud.io` or `quiver-prod-`, if a Noah URL column is non-null, if `auto_sync_enabled` is not `0`, if `operator_status` is `connected_full` or `connected_partial`, if `event_subscription_id` is non-null, if `event_subscription_state` is `active`, or if `webhook_url` is non-null or `status` is `active`.

### Docs

Both `infra/ops/sanitize/README.md` and `docs/dev/sanitized-data.md` get a heading `Production Protection Barriers (BH-19-13)` with the five layers: SG isolation, Secrets Manager `Deny` plus the ephemeral password, RDS `Deny` plus the tag condition, the `DescribeDBClusters` gate, and `_sanitize_clone_watermark`. The dev doc also states acceptable use: a pack is for the named purpose on the audit item, it is not re-shared, and it is deleted when that purpose ends (`BH-20-2`). It states that `delete_rows` tables restore as empty `CREATE TABLE` bodies so `express_session` and `rate_limit_hit` exist, and that the watermark does not. It points at `classification-map.yaml` instead of copying the map.

### IAM shape

Job role, workload account, region `us-east-2`. Resource ARNs use the account id already at `infra/envs/prod/main.tf:6`. No `Resource: "*"` (`R8.3`) except where the RDS API has no resource ARN, and those go in the `R8.7` register if they appear.

Allow:

- `rds:RestoreDBClusterToPointInTime` and `rds:DescribeDBClusters` on `cluster:quiver-prod-aurora` (the source) and on `cluster:quiver-sanitize-*`
- `rds:CreateDBInstance`, `rds:ModifyDBCluster`, `rds:DeleteDBCluster`, `rds:DeleteDBInstance`, `rds:AddTagsToResource` on `quiver-sanitize-*` with `aws:RequestTag/quiver:sanitize-clone=true` on create and `aws:ResourceTag/quiver:sanitize-clone=true` on later calls
- `secretsmanager:GetSecretValue` on the pepper secret only
- `kms:Decrypt` and `kms:DescribeKey` on the pepper CMK and the audit CMK
- `dynamodb:PutItem`, `GetItem`, `DeleteItem` on the audit table
- `s3:PutObject` on the distribution bucket prefix `packs/`
- `ecs:RunTask` is not granted to the job role. The operator role starts the task. The task role cannot start itself.

Deny, explicit:

- `secretsmanager:GetSecretValue` on `secret:quiver-prod-*` and `secret:quiver-test-*`
- `rds:Modify*`, `rds:Delete*`, `rds:Reboot*`, `rds:Failover*`, `rds-db:connect` on `cluster:quiver-prod-*`, `db:quiver-prod-*`, `cluster:quiver-test-*`, `db:quiver-test-*`

Pepper secret resource policy: `Deny` `secretsmanager:GetSecretValue` when `aws:PrincipalArn` is not the sanitize task role. KMS key policy does not grant `419022575367:root`.

Fetch role: `s3:GetObject` on `packs/*`, `kms:Decrypt` with `kms:ViaService = s3.us-east-2.amazonaws.com` on the central CMK. No `PutObject`. Presign is 900 seconds, one URL per named fetch, not written to the audit item.

### CI

`validate` already runs `pnpm test`. Once the package is in the workspace, unit tests and the 90% unit floor run there.

New job `sanitize-integration`:

- `if` matches the other heavy jobs (skip when `plan_only` is true)
- service `mysql:8.0`, database `quiver_sanitize`, root password only in the workflow env, not a secret
- install the MySQL 8.0 client so `mysqldump --version` contains `8.0.`
- `pnpm --filter @quiver/sanitize test:integration`
- coverage report as an artifact

`terraform-check` matrix `env` becomes `test`, `prod`, `sanitize`. Update the self-test expected array to `["test","prod","sanitize"]`.

New job `terraform-check-security-audit`: `working-directory: infra/security-audit`, same fmt / init `-backend=false` / validate steps, same plan-only skip. The self-test asserts the job's `if`, the guard step, and the working directory.

A static test reads `infra/envs/prod/aurora.tf` and fails if `allowed_security_group_ids` is not the ECS task SG line, if `deletion_protection` is not `true`, or if `instance_count` is not `2`. That is the git proof Layer 1 did not open prod.

### Tests and coverage

Unit tests mock only the AWS SDK and the MySQL driver. Integration tests use real MySQL 8.0 and `aws-sdk-client-mock` for RDS, Secrets Manager, S3, and DynamoDB. Fixtures are synthetic. No `_sandbox` and no `_localdata` (`R9.9`). Assertions use literals from this plan (`'{}'`, `''`, `'000'`, `1936-01-01`, `900`, the mysqldump flag string, `quiver-test-aurora`, `'revoked'`, `'not_registered'`), not imported constants that the implementation also imports.

Reverting a phase must turn the named AC red. A test that only imports the map and checks a string it just wrote does not count (`R10.2`, `R10.4`).

## AC traceability

Entry point for pipeline rows is `runPipeline` in `infra/ops/sanitize/src/runPipeline.ts`, which `cli.ts` calls. The red condition is the edit that makes that test fail.

| Id | Proves | Entry | Assertion literals | Turns red when |
| --- | --- | --- | --- | --- |
| QVR-19-AC1 | Five barriers refuse (`BH-19-13`) | `runPipeline` with a fake describer and a MySQL fixture | `^quiver-sanitize-`, `DeletionProtection`, tag `quiver:sanitize-clone` | a barrier check is removed or prod SG line in `aurora.tf:16` changes |
| QVR-19-AC2 | `NOT NULL` secrets (`BH-19-11`) | `runPipeline` on a fixture with the eight columns | `'{}'`, `''`, 64-hex, `revoked_at` set | a `NOT NULL` column is set to SQL `NULL` |
| QVR-19-AC3 | Practice walk | `practiceWalk` inside `runPipeline` | audiogram `frequencyHz` kept, `given_name` not equal to the fixture name | scrub skips names or drops `levelDb` |
| QVR-19-AC4 | Map is the only policy (`BH-19-1`) | `runPipeline` twice, second with one YAML action flipped | treatment of `cdr_patient.given_name` changes only after the flip | a column name is hard-coded in a writer |
| QVR-19-AC5 | Coverage fails closed (`BH-19-2`) | `runPipeline` after `ALTER TABLE` adds `evil_col` | run throws before `DELETE`/`UPDATE` | the gate logs and continues |
| QVR-19-AC6 | DOB, age, ZIP, state, country (`BH-19-3`) | `smokeRules` after `runPipeline` | day `01`, no age over 90, no 5-digit ZIP, state unchanged | smoke does not query those columns |
| QVR-19-AC7 | No over-scrub (`BH-19-5`, `BH-19-10`) | `smokeRules` | unguarded `keep` bytes match the pre-image; a rare description does not | the sample includes a `guard` column and expects equality |
| QVR-19-AC8 | No `SET` on generated columns (`BH-19-11`) | `runPipeline` against MySQL 8.0 | `UPDATE` text has no `owner_active_target` or `event_at`; owner column equals remapped `target_org_id`; `location_id` `-1` and `0` remain | a generated column is added to `SET` |
| QVR-19-AC9 | Audit item | `auditRow` from `runPipeline` | keys `map_version`, `clone_id` or `snapshot_id`, `as_of`, `smoke`; no `@` email | the writer inserts a name or the pepper |
| QVR-19-AC10 | No product UI | repo search test in the package | no new route under `apps/api/src/routes` | a route file is added by the implementation |
| QVR-19-AC11 | Machine-readable generalize and guard | `loadMap` then `runPipeline` | `generalize: dob_month_cap90` moves a DOB; removing the field from a fixture map leaves the DOB unchanged | the transform switches on the column name |
| QVR-19-AC12 | Under-20k ZIP3 | `generalizeZip` | result `'000'` for the census literal chosen at implementation; a ZIP3 at or above 20000 stays three digits | the floor comparison is removed |
| QVR-19-AC13 | Census SHA-256 | `zip3Table` test | SHA-256 literal equals the file bytes | the JSON is edited without the test literal |
| QVR-19-AC14 | ZIP edges | `generalizeZip` | ZIP+4 `12345-6789` becomes the ZIP3 or `'000'`; `ABCDE`, country `Canada`, and `''` become null | those branches return the raw value |
| QVR-19-AC15 | Age cap | `generalizeDob` | as-of `2026-03-15`, input `1936-01-15` becomes `1936-01-01`; input `1940-06-02` becomes `1940-06-01` | the cap year is wrong |
| QVR-19-AC16 | Shift then cap (`BH-19-6`) | `generalizeDob` | as-of `2026-03-15`, input `1936-03-20` becomes `1936-01-01` | cap runs before the shift and leaves `1936-03-01` |
| QVR-19-AC17 | Teardown on failure | `runPipeline` with smoke forced to fail | describer shows the cluster gone; a second `runPipeline` completes | `finally` is removed |
| QVR-19-AC18 | Reaper and lock | `reaper` and `runLock` | a cluster tagged past TTL is deleted; a second lock put fails | the lock condition is removed |
| QVR-19-AC19 | Terraform contents | `terraform validate` on `infra/envs/sanitize` plus a unit read of the `.tf` sources | `db.r6g.large`, `instance_count` absent from Terraform (the CLI sets it), pepper CMK in `sanitize_kms.tf` | the SG is added to `aurora.tf` |
| QVR-19-AC20 | Pepper absent (`BH-19-7`) | `runPipeline` log capture and audit item | the pepper fixture string is in none of them | the audit writer copies the secret |
| QVR-19-AC21 | Budgets | a test or review script counts lines | every new `src/**/*.ts` file ≤ 500 and every function ≤ 60 | a module is concatenated |
| QVR-19-AC22 | Audit not on the clone | `mysqldump` args and DynamoDB mock | no audit table in the dump; one PutItem | the item is inserted with SQL on the clone |
| QVR-19-AC23 | JSON walk (`BH-19-10`) | `runPipeline` | a key `data.ears[].surprise` fails before writes; a key under `data.payload` does not; a new key under `measurementConditions` is judged by the guard | the walk treats `data.payload` as a missing path |
| QVR-19-AC24 | Trigger drop | `runPipeline` on MySQL | fixture `BEFORE DELETE` trigger is gone and the `delete_rows` table is empty; a schema with no triggers still finishes | `DROP TRIGGER` is issued without `IF EXISTS` and without a lookup |
| QVR-19-AC25 | Coverage floor | `vitest --coverage` | per-file lines and branches ≥ 90 | a new file has an untested branch |
| QVR-19-AC26 | Barrier docs (`BH-19-4`, `BH-19-13`) | doc test | both docs contain `Production Protection Barriers (BH-19-13)` and the five layer names | a layer paragraph is deleted |
| QVR-20-AC1 | Determination gate (`BH-20-1`, `BH-20-6`) | `packDump` | file seed `map_version: 5`; pack throws when the determination says `4` | the compare is removed |
| QVR-20-AC2 | CODEOWNERS (`BH-20-4`) | a test reads `.github/CODEOWNERS` | a line for `expert-determination.yaml` names `@mark-arrowaud` | the line is deleted |
| QVR-20-AC3 | 14-day lifecycle | a test reads `distribution.tf` | `expiration` `days = 14` | the number changes |
| QVR-20-AC4 | Bucket hygiene (`BH-20-5`) | presign unit test and a read of the bucket policy | `Expires` `900`; policy denies `aws:SecureTransport` false; public access block is all true | expiry becomes `3600` |
| QVR-20-AC5 | Restore and checksum | `restorePack` against MySQL 8.0 | a flipped byte refuses before import; `SELECT VERSION()` starts with `8.0` | verify runs after import |
| QVR-20-AC6 | FK to an excluded table | `restorePack` on the fixture | child FK to a `delete_rows` parent imports; parent has `0` rows; doc says empty DDL | the schema pass is omitted |
| QVR-20-AC7 | `DEFINER=` | `definerStrip` | DDL and `/*!50017 DEFINER=` lose `DEFINER=`; an `INSERT` value `DEFINER=` stays | the stripper is a global replace |
| QVR-20-AC8 | Dump flags and ignores (`BH-20-8`) | `mysqldumpArgs` and a real `mysqldump` | the fixed flag string; ignore list equals the seven `delete_rows` tables plus `_sanitize_clone_watermark`; `typeorm_migrations` has its rows; `express_session` exists with `0` rows | an ignore entry is dropped or the schema pass is skipped |
| QVR-20-AC9 | Failure, re-run, lock | `runPipeline` | same as AC17 and AC18, and a failed pack still deletes the cluster | pack errors skip `finally` |
| QVR-20-AC10 | Package CI (`BH-20-9`) | the new workflow job | `mysql:8.0` and `mysqldump` present; coverage gate on | the job is pointed at the API MySQL service |
| QVR-20-AC11 | Manifest (`BH-20-1`) | `packDump` | manifest has `map_version`, commit, clone or snapshot id, as-of, `smoke`, `sha256`; smoke failure throws | pack runs when smoke is `fail` |
| QVR-20-AC12 | Empty session tables | `restorePack` | `express_session` and `rate_limit_hit` exist and `COUNT(*) = 0` | those names leave the schema pass |
| QVR-20-AC13 | Secondary lock (`BH-20-10`) | `refresh-test` | target other than `quiver-test-aurora` throws | the id compare is removed |
| QVR-20-AC14 | Env-bound scrub and disarm (`BH-20-3`) | `refresh-test` on a fixture | no `arrowaud.io`, no `quiver-prod-`, `auto_sync_enabled` `0`, status not `connected_full`, `webhook_url` null, list `status` `paused` | a column in the 28 is skipped |
| QVR-20-AC15 | Acceptable use (`BH-20-2`) | doc test | `sanitized-data.md` says the pack is not re-shared and is deleted when the purpose ends | the sentence is removed |
| QVR-20-AC16 | CLI only | same as AC10 | `cli.ts` exports `run` and no Express import exists in the package | `express` is added |

`QVR-20-AC2` does not change the GitHub ruleset. The human confirmation is Deploy item 4 of "Left to a human".

## Invariants

1. No phase opens a MySQL connection until the provenance gate returns.
2. No `DROP TRIGGER`, `DELETE`, or `UPDATE` runs without a matching watermark row on that connection.
3. The prod Aurora security group id is not an ingress source on `sanitize_clone_sg`, and `sanitize_task_sg` is not an ingress source on the prod Aurora security group.
4. The task role's identity policy contains the prod and test RDS `Deny` and the prod and test secret `Deny`.
5. The pepper string is not an argument, a log field, an audit attribute, or a pack byte.
6. A `keep` value changes only when that entry has `generalize` or `guard`.
7. A generated column is not a `SET` target.
8. `location_id` of `-1` or `0` is the same number after remap.
9. A `delete_rows` table contributes no `INSERT` to the data dump and does contribute `CREATE TABLE` on the schema pass.
10. `_sanitize_clone_watermark` contributes neither.
11. `typeorm_migrations` rows are in the data dump.
12. Pack throws when smoke is not `pass` or the determination `map_version` differs.
13. `restorePack` throws before import when the SHA-256 differs.
14. `refresh-test` throws before any test-cluster `UPDATE` when the identifier is not `quiver-test-aurora`.
15. Two `runPipeline` calls cannot both hold the lock.
16. `finally` deletes the clone after success, after smoke failure, and after an exception. The reaper deletes a cluster whose TTL tag is past even if `finally` did not run.
17. The package graph has no edge to `apps/api`.

## Attack surface (for Blackhat)

1. **Same account as prod.** The five barriers are the control. A bug that points the host at `quiver-prod-aurora` still fails the name check, the tag check, `DeletionProtection`, the secret `Deny`, the RDS `Deny`, the SG, and the missing watermark. The tests remove one barrier at a time.
2. **`RestoreDBClusterToPointInTime` on the prod cluster** is an allow. It is not in the `Deny` list because the clone cannot be taken without it. The allow is the prod cluster ARN only, not `quiver-prod-*` as a prefix on delete or modify.
3. **Inherited master password.** The clone copies prod's password until `ModifyDBCluster`. The job never reads it. The window is closed by rotating before the first TCP connect. Blackhat should confirm `ApplyImmediately` on Aurora MySQL 3 actually replaces the password before the waiter returns.
4. **New CMKs.** Pepper and audit keys have no `kms:ViaService` and no account-root grant. That is an `R8.7` exception, same shape as app-fields (`engineering-standards.md` exception register). Central CMK policy is not widened to DynamoDB.
5. **Distribution bucket holds a deidentified dump, not a raw clone.** `R8.2` still says sensitive buckets use the central CMK, so the bucket is SSE-KMS with that key even though Mark ruled the artifact is not ePHI. Lifecycle is 14 days. Presign is 900 seconds. Block Public Access and TLS are on.
6. **`audit_unlisted` surrogate** keeps an unknown `resource_type` from passing its production id through. It does not abort the run. Aborting would be stricter and would stop a run on one historical audit row.
7. **`errors_summary` recursion** keeps numeric nests such as `noah_es` and nulls strings. A string that is actually a patient name becomes null. A number that is a patient id would be kept. The codebook of keys is not closed. Flagged.
8. **Short-code regex** `^[A-Za-z0-9_.:-]{1,32}$` is this plan's reading of "short code strings". A longer clinical code would be nulled.
9. **Secondary `'revoked'`** is drift D18. The security property is "not in the catch-up `CONNECTED` set" plus a null subscription id.
10. **Noah URLs set to `NULL`** rather than a guessed QA host. Test catch-up cannot call HIMSA with a leftover prod URL.
11. **Operator trust.** The human who can assume the operator role can still change Terraform later. CODEOWNERS and the ruleset confirmation are the git side of that. The task role cannot.
12. **Logs.** The CLI logger redacts the keys `password`, `pepper`, `authorization`, and `token`. A test feeds a connection URL with a password and expects the line to contain `***`.
13. **No PHI in this plan's fixtures.** Dates `1936-03-20` and ZIP examples are synthetic. The census file is population by geography, not a patient table.

## Deploy

No `apps/api` migration and no API image change. Existing product paths are untouched because no route, guard, or client method changes. There is no feature flag to leave off.

Order:

1. Merge the implementation pull request. CI has passed `validate`, `sanitize-integration`, and both Terraform validate jobs.
2. Apply `infra/envs/sanitize` far enough to create the task role (SGs, role, cluster). Do not create the pepper secret yet.
3. Apply `infra/security-audit` so the key policies name that role.
4. Apply the rest of `infra/envs/sanitize` (secret, DynamoDB, bucket, reaper).
5. Build and push the sanitize image to the sanitize ECR repo. Mark records the digest.
6. An operator assumes the operator role and starts `quiver-sanitize run` as a Fargate task in `sanitize_task_sg`. The task is not started from a laptop (`QVR-19` item 6b).
7. The task tears the clone down. The pack lands in the bucket. Fetch uses `quiver-sanitize presign` with a named purpose written to the audit item.
8. `refresh-test` is a later explicit command, not this run.

If step 6 stops halfway, `finally` deletes the clone. If the task is killed before `finally`, the hourly reaper deletes a cluster whose `quiver:ttl` is past, and the lock item has a TTL so a later run can proceed. Prod Aurora is not modified in any step. No expand/contract migration is involved.

## Implementation done bar

This change is ops tooling.

- No new public slug in `@quiver/types`.
- No API route and no guard.
- No `packages/api-client` method. The CLI is the client.
- No product UI. Loading, empty, and error states are process exit codes and the audit item's `smoke` field.
- `docs/dev/sanitized-data.md` is the consumer doc. It is not on the operator-docs manifest (`manifest.ts:8`). `pnpm updocs` is not required.
- The audit record is the DynamoDB item in `auditRow.ts`, not `req.audit.log`. It has no PHI.
- The AC table is the test set that fails when the behavior is removed.

## What Stage 2 must not do

- Edit this plan file.
- Edit `infra/envs/prod/aurora.tf` `allowed_security_group_ids`, `deletion_protection`, or `instance_count`.
- Add `sanitize_task_sg` to the prod Aurora security group.
- Put the pepper on the central CMK.
- Read `quiver-prod-*` secrets.
- Add a product route, a feature flag, or an `apps/api` migration.
- Import `apps/api` from `@quiver/sanitize`.
- Ship a `delete_rows` `INSERT` or omit the empty `CREATE TABLE`.
- Call the network from the census lookup at run time.
- Invent a ZIP3 population or a Noah QA URL.
- Write `operator_status = 'disconnected'`.
- Map a table named `migrations`.
