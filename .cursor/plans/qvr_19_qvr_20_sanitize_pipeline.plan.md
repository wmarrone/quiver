# QVR-19 + QVR-20 INFRA-56 Increment-002 and Increment-003: sanitized DB pipeline (plan only)

Plan only. The pull request that carries this file changes no other path. The implementation pull request builds what this file says and does not edit or delete it.

Re-baselined 2026-10-27 (Amendment 1) against master `22c57f3273397278b21fb4707904583c1285db98` (`Merge pull request #66`). Every file:line below was re-read on that commit. The first review baseline was `b3539cb2b4e1a03f3c1da1a88660f1e80d5f81d9`; master has moved since (see Drift called out, item 8). There is no `docs/research/QVR-19.md` and no `docs/research/QVR-20.md`. The spec is the card copy and the attached Linear Documents in the builder brief (`QVR-19` document `e49aeadd-75bd-4d94-a91e-5ac714715842`, `QVR-20` document `4c903075-ae02-44da-a3bc-b523e90e2423`), including Mark's locks of 2026-10-27. Blackhat's and Crazy Uncle Bob's `rx` rechecks of the first version were **OK**. Bob and Blackhat review the completed implementation before Mark merges it.

Where this plan and the Linear documents disagree, this plan wins. The disagreements are listed under Drift called out so no one has to find them by reading both.

`infra/environments/` does not exist. Workload Terraform is `infra/envs/`. This plan does not create `infra/environments/prod/`.

## Amendment 1 changelog (index only)

This list is an index for reviewers. Every change below is already written into the section named. A builder does not need this list; the sections are complete without it.

| Id | Change | Section edited |
| --- | --- | --- |
| A1 | Re-baselined to `22c57f32`; cites and counts refreshed. | Header, Drift, Evidence |
| A2 | Map v5 gains migrations `1745645100117`-`121`; `delete_rows` tables 7 to 9; stop rule for anything newer. | Map v5 entries, Implementer guardrails |
| A3 | Blackhat's note on `vcp_driver_entry`, `metric_definition` does not match this repo. | Drift item 9 |
| A4 | Smoke checks every faked value against its format regex. Closed list of 16 formats and the entry-to-format assignment. | Fake formats, Smoke |
| A5 | Unique-index collision rule for faked values. | Writes, Fake formats |
| A6 | Surrogate ids are a keyed permutation held in `_sanitize_idmap`; `AUTO_INCREMENT` reset; slug remap (one `newSlug(domain, oldSlug)`, `_sanitize_slugmap`) and the 12 JSON paths defined. | Writes, Map v5 entries |
| A7 | ZIP3 missing from the census table becomes `'000'`. | Generalize |
| A8 | Auth-domain `rewrite` so restored copies use `*.example.com` impersonation domains. | Map v5 entries, Writes |
| A9 | `restore --dev-operator` for a local Platform operator. | Pack, Restore |
| A10 | Practice walk uses real rows and an in-memory pre-image. | Smoke |
| A11 | Real-schema round trip replaces an API boot in CI (the job has no Cognito or session material). The spec's "app boots" smoke item is replaced by this and by the schema check. A deviation: see Deviations from Amendment 1. | CI, AC table |
| A12 | Restore checks run on MySQL 8.0 and 8.4. | CI, AC table |
| A13 | Schema-only dump pass drops `--routines`. | Pack |
| A14 | Pack streams to S3. | Pack |
| A15 | Dockerfile installs `mysqldump` 8.0; preflight refuses otherwise. | Isolate, File inventory |
| A16 | Dump ignore list is derived from the map; the real list is pinned by a separate test. | Pack, AC table |
| A17 | Determination binds to `map_sha256`. | Pack, Determination file |
| A18 | Layer 5 gains an identity probe; `CloneGroupId` caveat; generated run ids. | Isolate, Docs |
| A19 | Terraform inventory gains ECR, execution role, log group, operator role, lock table. | Terraform and CI, IAM shape |
| A20 | Job role gets the KMS, RDS, and DynamoDB actions it needs, written out. | IAM shape |
| A21 | No separate engineer fetch role; presign runs under the operator role. | IAM shape |
| A22 | Lock table and append-only audit table; full audit fields; purpose validation. | Isolate, IAM shape |
| A23 | JSON key walk streams rows. | Coverage |
| A24 | Secondary `quiver-test-aurora` path moved to a follow-up card; D18 superseded. | Deferred to follow-up card |
| A25 | CI migrates the real schema and runs the coverage gate on every non-plan-only PR, so every migration or entity change is covered. No `classify-pr-paths.sh` change is needed. A deviation (no path filter): see Deviations from Amendment 1. | CI |
| A26 | `run --stop-after` dry run and Mark's first-run checklist. | Isolate, Left to a human |
| A27 | Worked examples appendix. | Appendix A |
| A28 | Exact schemas appendix. | Appendix B |
| A29 | Implementer guardrails: build order, stop rules, never list. | Implementer guardrails |

## Deviations from Amendment 1 (Mark and Blackhat decide)

Two items in this plan do something other than what Amendment 1 asked for. Each has a reason, a cost, and a way back. The plan builds the version written in the sections named; a builder does not switch to the amendment's version unless Mark says so in the pull request.

1. **A11, no API boot in CI.** The amendment asked for a `restore-boot` job that starts the built `apps/api` and checks `/healthz`. This plan replaces it with the real-schema round trip (CI) and the production-run schema check (Smoke). Reason: booting needs session and Cognito app-client material (`app.ts:136-160`, `loadCognitoAppClient.ts:13-25`) that the integration job does not set (`ci-pr.yml:79-85`). What is lost: proof that the built API process starts against a restored database. What stays: proof that the restored schema matches the code's migrations (`migration:show` has no pending lines) and that every mapped table exists. Way back: set `SESSION_SECRET` and the Cognito app-client variables to dummy values in the job (both are read from the environment before Secrets Manager, Evidence, "Login and impersonation") and add the `/healthz` step. Nobody has run that, so the first attempt is a spike, not a given. Blackhat OKs the replacement or asks for the boot.
2. **A25, no path filter.** The amendment asked for the schema-drift job to trigger only when `apps/api/src/migrations/**`, `apps/api/src/entities/**`, or `infra/ops/sanitize/**` change, with `classify-pr-paths.sh` and its self-test updated. This plan adds the job to the set that already runs on every pull request that is not plan-only (`ci-pr.yml:35,61,125,146`), so `classify-pr-paths.sh` does not change. Reason: the script's self-test files are tightly constrained (`classify-pr-paths-mutations.sh` is exactly 500 lines, so every added line must be paid for), and a path list is a second thing to keep true. Cost: one extra MySQL job on every pull request. Way back: add the filter in `classify-pr-paths.sh` and its three test files in the same pull request; the plan's `classify-pr-paths-*` rows already say how those files are kept in step. Mark OKs or asks for the filter.

## Implementer guardrails

**Build order.** One implementation pull request, built in this order. Each step is green (`pnpm --filter @quiver/sanitize lint`, `typecheck`, `test`, and `test:integration` once MySQL tests exist) before the next step starts. Commit at each step.

1. Package skeleton, workspace entry, the logger (`log.ts`), map schema and `loadMap`, map v5 entries, determination file and its sha test.
2. Coverage gate, JSON key walk, and the schema-drift CI job (A25).
3. SQL writers against local MySQL only: triggers, delete, remap with the id map (surrogate ids, slugs and `_sanitize_slugmap`, JSON paths, composites, polymorphic codebooks), rewrite, scrub, generalize, guards, secrets.
4. Smoke, practice walk, schema check.
5. Pack, restore, definer strip, the 8.0 and 8.4 matrix, the real-schema round trip.
6. AWS modules against SDK mocks: preflight, lock, clone, provenance gate, password, identity probe, teardown, reaper, audit and purpose check, stream upload, presign, `start`.
7. Terraform, Dockerfile, CI jobs and `classify-pr-paths` updates, docs.

**Stop and ask Mark instead of improvising when:**

- a cited file:line does not match what is on disk
- a table or column has no rule in this plan, including a column newer than migration `1745645100121`
- a test can only pass by loosening its assertion
- a step needs real AWS credentials or a network call
- a map entry's action would change outside the list under Map v5 entries
- a rule here appears to contradict another rule here

**Never:**

- run anything against an AWS account
- read `_sandbox/` or `_localdata/`
- edit `infra/envs/prod/*`
- write a script that updates `map_sha256`
- delete or weaken an existing test under `apps/api`
- import `apps/api` or `packages/api-client` from `infra/ops/sanitize/src`

## Left to a human

1. Merging the implementation pull request stays with Mark. Bob and Blackhat review the finished code before he merges. Mark may move card gates himself. This plan does not merge, approve, or tag.
2. Mark's approval of the implementation pull request is the expert determination for `map_version: 5` and for the `map_sha256` the pull request carries (`BH-20-6`, D23). He sets the determination `date` to the day he approves. There is no separate pre-step. Any later map change needs a new determination entry from Mark.
3. Applying Terraform in `infra/security-audit/` and `infra/envs/sanitize/` is Mark's. The implementation pull request only adds the files. `app_fields_kms.tf:20-21` records that a key policy which names a role is applied after that role exists. Apply order is in Deploy.
4. The master ruleset is not in git. `R8.4` already describes code-owner review as in force, and `.github/CODEOWNERS:5` is `* @mark-arrowaud`, so the explicit CODEOWNERS line for the determination file is documentation, not a new control. The controls are the master ruleset (Mark confirms it still requires a code-owner review, `BH-20-4`) and the `map_sha256` test (D23). The implementation pull request does not call the GitHub rulesets API.
5. The Census 2020 DHC ZCTA population file is downloaded once while building the implementation, from the Census Bureau, and committed as the extract named in `census/PROVENANCE.md`. This plan does not invent a ZIP3 population. No network call at sanitize time (`R10.7`).
6. A production sanitize run is an operator action after the Terraform apply. It is not part of either pull request.
7. **First run checklist.** The first real run is `quiver-sanitize start --stop-after probe`. Mocks cannot prove these four things, so Mark confirms each one before any write-phase run:
   1. The identity probe returned the clone's instance id (the run reached `probe` and stopped).
   2. The password change applied before the first connect (the connect succeeded with the in-memory password).
   3. The KMS grants worked for the clone restore and, on a later full run, for the S3 upload.
   4. CloudTrail shows a deliberate call to modify a `quiver-prod-*` cluster was denied. Mark makes that call himself with the job role.
8. Mark decides whether to open the follow-up card for the deferred test-Aurora refresh (see Deferred to follow-up card).

No card step starts with "Human step:" beyond those locks. None are skipped.

## Open questions

None blocking. Mark locked `map_version: 5`, the clone shape `1 × db.r6g.large` (`instance_count = 1`, no reader), the five `BH-19-13` barriers, the 14-day S3 lifecycle, and the `map_version: 5` determination seed. On 2026-10-27 Mark also chose to move the secondary `quiver-test-aurora` refresh out of this build.

Choices below are decisions for this plan. They are flagged for Blackhat in Attack surface. They are not re-opened product questions.

## Decision ledger

| Id | Decision | Where it is locked |
| --- | --- | --- |
| D1 | One implementation pull request builds both increments. The entrypoint, lock, and teardown exist once (`QVR-19` item 6a, `QVR-20` item 7). | Cards. |
| D2 | The package is `@quiver/sanitize` at `infra/ops/sanitize`. It does not import `apps/api` or `packages/api-client` (`R1.1`). It may depend on `@quiver/types` for closed enums that the map codebook is tested against (`R1.2`). | `pnpm-workspace.yaml:1-3` has only `apps/*` and `packages/*`. |
| D3 | `map_version` becomes `5`. `classification-map.yaml:1` is `4` today. | Mark 2026-10-27. `README.md:9`. |
| D4 | The TypeORM ledger table is `typeorm_migrations`, columns `id`, `timestamp`, `name`, action `keep`, role `operational_metadata`. The spec's word "migrations" is this table. | `apps/api/src/db/data-source.ts:498`. Drift note below. |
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
| D17 | API integration stays on `mysql:8.4`. Sanitize integration is a new job on `mysql:8.0` with a MySQL 8.0 client, plus a second `mysql:8.4` service used only to restore a pack, because dev and agent boxes run 8.4. | `ci-pr.yml:66`. `docker-compose.test.yml:6`. `variables.tf:48-51`. `BH-20-9`. |
| D18 | **Superseded by D27.** The secondary refresh is not built here. The finding stays on record for the follow-up card: `'disconnected'` is not in `NOAH_ES_OPERATOR_STATUSES`; the value to write is `'revoked'`, with subscription id `NULL` and `event_subscription_state` `'not_registered'`. | Deferred to follow-up card. `noahEs.ts:5-12`. `NoahEsConnection.ts:92-93`. `noahEsEventCatchUp.ts:20`. |
| D19 | No product route, no `@quiver/types` slug, no `packages/api-client` method, no UI, no `apps/api` migration, no feature flag. `docs/dev/sanitized-data.md` stays out of operator-docs. | `manifest.ts:8`. Done bar note. |
| D20 | `workflow_access_grant.token_hash` digest is `SHA-256(utf8(pepper) || 0x00 || utf8("workflow_access_grant.token_hash") || 0x00 || utf8(decimal id))` as 64 lowercase hex chars. | D6. |
| D21 | Restored copies must be usable with the impersonation the API already has in `dev` and `test`. Every non-Platform `auth_domain.domain` is rewritten to `<24 hex>.example.com`, `provider_type` to `cognito_native`, `allow_jit_provisioning` and `email_otp_login_enabled` to `0`. These are the creation rules for impersonation-only domains. Staff `user.email` is faked into the same domain (`email_org_domain`). | `packages/types/src/reservedAuthDomains.ts:7-10`. `authDomainController.ts:132-166`. `env.ts:130-134`. `AuthDomain.ts:27`. `User.ts:36`. |
| D22 | `restore --dev-operator <email>` makes one local Platform-org user signable. It runs only against a local host. | `onAuthSuccess.ts:137,262`. |
| D23 | The expert determination binds to the SHA-256 of `classification-map.yaml`, not only to `map_version`. The pack refuses unless both match. | `BH-20-1`, `BH-20-6`. |
| D24 | Surrogate ids are a keyed permutation held in a helper table on the clone. Every helper table name starts with `_sanitize_`. Coverage and the dump derive their exclusions from that prefix. | `BH-19-5`, `BH-19-13`. |
| D25 | Two DynamoDB tables: a lock table the job role may delete from, and an append-only audit table no sanitize role may update or delete. | `QVR-19` items 6a and 6c. `BH-19-12`. |
| D26 | Layer 5 of `BH-19-13` is an identity probe plus the watermark. The probe compares the server's own instance id with the clone's instance id from `DescribeDBClusters`, before any write. | `BH-19-13`. |
| D27 | The secondary `quiver-test-aurora` refresh is deferred to a follow-up card. The 28 `env_bound_config` map entries stay in the map. | Mark 2026-10-27. Deferred to follow-up card. |

## Drift called out

1. **Ledger table name.** The spec says map `migrations`. The physical table is `typeorm_migrations` (`data-source.ts:498`). Mapping a table named `migrations` would fail the coverage gate in both directions (`README.md:50`): the live table would be unmapped, and the map entry would name a table that is not there. Stage 2 maps `typeorm_migrations` only.
2. **`operator_status`.** The `QVR-20` card text says `'disconnected'`. That string is not a member of `NOAH_ES_OPERATOR_STATUSES` (`packages/types/src/noahEs.ts:5-12`). The catch-up arms only `connected_full` and `connected_partial` (`noahEsEventCatchUp.ts:20`). The secondary refresh that would write it is deferred (D27). The follow-up card writes `'revoked'`, which is in the enum and outside that set, and still clears the subscription columns the spec names. Nothing in this build writes either value.
3. **`omitted_paths_json` parent.** The spec's 24 guarded entries count `omitted_paths_json[]` once. The parent column's bytes change when a segment is nulled, so the parent column entry (`classification-map.yaml:3492`) also gets `guard: plain_path_segments` and is excluded from the byte-identical sample. That is 25 YAML entries carrying `guard`, and 24 guard sites in the spec's list plus this parent.
4. **`org_ehr_connection.base_url` / `ehr_practice_id`.** Those columns are not on `OrgEhrConnection.ts` and not in the map. The practice id that is `env_bound_config` is `org.ehr_practice_id` (`classification-map.yaml:6123`). Stage 2 scrubs the 28 `semantic_role: env_bound_config` entries that exist, not a guessed column list.
5. **Terraform matrix.** `classify-pr-paths.test.sh` line 197 expects `["test","prod"]` and line 198 expects `infra/envs/${{ matrix.env }}`. Adding `sanitize` updates that expected JSON in the same implementation pull request. `infra/security-audit` is a separate job so the working-directory formula stays true.
6. **Root `test:integration`.** `package.json:16` stays `--filter=@quiver/api`. Sanitize MySQL tests are a new job. Folding them into the API job would run them on `mysql:8.4` (`ci-pr.yml:66`).
7. **README line 48.** It says the only generated columns are the two from `1745644800002`. Master has four more. The README edit that removes the stale tombstone sentence also names all six.
8. **Master moved.** Between `b3539cb2` and `22c57f32`, migrations `1745645100117` to `121` landed (`data-source.ts:491-495`). They add two tables and five columns the map does not name (Map v5 entries, "Added by migrations 117 to 121"). `classification-map.yaml` is still `map_version: 4`. The coverage gate would fail a run until they are mapped.
9. **Reviewer note that does not match this repo.** Blackhat's 2026-10-27 note says migrations `117` to `121` add `vcp_driver_entry`, `vcp_driver_override`, `metric_definition`, `metric_definition_version`, and generated `org_payer_plan` columns. None of those names exist on `22c57f32` (`rg` over `apps/api/src` finds none). They may come from an unmerged branch. If they are on the build base, the stop rule in Implementer guardrails applies.
10. **Spec wording that this plan overrides.** The `QVR-19` document says `migrations`, 24 guard sites, and a two-column `delete_rows` list; the `QVR-20` document says `'disconnected'`, `org_ehr_connection.base_url`, and a `delete_rows` list that omits the two new tables. This plan is right in each case. LeBron updates the documents; the build does not wait for that.
11. **Smoke list in the spec versus the first plan.** The spec smoke includes "app boots". CI cannot boot the API (it needs session and Cognito app-client material, `app.ts:136-160`), so this plan replaces it with the real-schema round trip (CI) and the schema check (production run).

## Evidence on master `22c57f32`

Files that are not in `git diff b3539cb2..22c57f32` keep their original line numbers. The changed files that this plan cites are `apps/api/src/db/data-source.ts`, `apps/api/src/config/env.ts`, `apps/api/src/app.ts`, `.github/CODEOWNERS`, `apps/api/src/services/marketing/evaluateMatch.ts`, `apps/api/src/services/financial/financialLocationPredicates.ts`, `apps/api/src/operatorDocs/manifest.ts`, and the entities listed under "Added by migrations 117 to 121". Cites into those were re-read and updated on `22c57f32`.

### Map, README, workspace, CI

- `infra/ops/sanitize/classification-map.yaml:1` is `map_version: 4`, unchanged since `b3539cb2`. The file is 10,669 lines. It names 93 tables. Action counts: `keep` 1230, `structural_remap` 338, `scrub_fake` 117, `delete_rows` 69, `secrets_null` 19, `non_phi` 6.
- Table-level `delete_rows` (no column, no path): `assistant_oauth_grant` `:3`, `assistant_oauth_transaction` `:116`, `auth_otp_attempt` `:457`, `express_session` `:4260`, `guest_verification_attempt` `:4457`, `marketing_guest_otp_attempt` `:4906`, `rate_limit_hit` `:6627`. `README.md:63` names those seven.
- `infra/ops/sanitize/README.md` is 93 lines. `:9` records versions 1 through 4. `:28` says bump `map_version` when an entry's action, role, subject, or path set changes. `:37-38` is the `errors_summary` exception. `:46` ends with the stale sentence that this tree has no tombstone-guid table and no `merge_survivor_guid`, `reference_ids_json`, or `merged_into_guid`. `:48` names only two generated columns. `:50` fails closed in both directions. `:57` says the map does not contain hostnames. `:66-82` is the prose guard list, including the monthly note at `:76-78` that values are numbers or booleans.
- `pnpm-workspace.yaml:1-3` is `apps/*` and `packages/*` only.
- `package.json:16` is `turbo run test:integration --filter=@quiver/api`.
- `.github/workflows/ci-pr.yml` is 178 lines. `:66` is `image: mysql:8.4`. `:67-69` is the MySQL service env. `:79-85` is the API job env (`QUIVER_INTEGRATION_DB`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`). `:113` runs `pnpm test:integration` in `apps/api`. `:26-27` runs the classifier self-test. `:152` matrix is `env: [test, prod]` and `:155` is `working-directory: infra/envs/${{ matrix.env }}`. `:173-178` is `terraform fmt`, `init -backend=false`, `validate`.
- `.github/scripts/classify-pr-paths.sh:12` allowlists `^\.cursor/plans/.+\.md$`. `:197` of `classify-pr-paths.test.sh` locks the Terraform env list. This plan-only pull request stays inside that allowlist.
- `.github/CODEOWNERS:5` is `* @mark-arrowaud`. `:10` covers `/infra/`.
- `apps/api/docker-compose.test.yml:6` is `image: mysql:8.4`.
- `infra/modules/aurora/variables.tf:48-51` pins `8.0.mysql_aurora.3.12.0`.
- `apps/api/src/operatorDocs/manifest.ts:8` says subfolders under `docs/` are never listed. `docs/dev/sanitized-data.md` does not exist yet and is not added to the manifest. No `pnpm updocs` for this doc.

### Schema catch-up (`BH-19-9`)

- `apps/api/src/entities/*.ts` is 98 files including `index.ts`, so 97 entity classes. The map's 93 tables plus the two tombstone entities plus `RptOrgCohortRecomputeLock` and `CohortRecomputeReceipt` account for them. The map after v5 names 97 entity tables plus `typeorm_migrations`, which is 98.
- `apps/api/src/migrations/` has 135 `.ts` files. The newest is `1745645100121-CdrLineItemDeliveryDates.ts`. `data-source.ts:489-495` registers `NoahEsCertFollowup1745645100115` through `CdrLineItemDeliveryDates1745645100121`.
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
- `UNATTRIBUTED_LOCATION_ID = 0` at `apps/api/src/services/vcp/vcpAttributedLocation.ts:5`. Cohort column `RptOrgMonthlyCohortMember.ts:36-41`. Map `:6776`. The first review's cite `financialLocationPredicates.ts:12` is a type re-export on this commit, not the sentinel.
- `document.host_id` `Document.ts:33-35` with `host_type` `:30-31`. Codes `packages/types/src/documentHostTypes.ts:12-43` (`org` 1, `location` 2, `equipment` 3, `vendor_contract` 4, `ops_license` 5).
- `external_credential.host_id` `ExternalCredential.ts:32-34`. Codes `externalCredentialHostTypes.ts:13-49` (the same five plus `vendor` 6).
- `audit_log.resource_id` `AuditLog.ts:48-49` nullable after `1745645100115:75`. Discriminator `resource_type` `:45-46`. Original `InitialSchema.ts:143` was `NOT NULL`.
- `vcp_plan_unit.scope_key` `VcpPlanUnit.ts:47-52`. Map `:9602`. Frozen month map `:8600`. JSON `scopeKey` path `:9159`.
- `marketing_support_list_membership.trigger_key` map `:5349`. Formats `visit:${id}` and `device:${id}` at `packages/types/src/marketingSupportLists.ts:333-338`, used at `evaluateMatch.ts:118` and `:129`. Union at `candidateGraph.ts:53-54`.
- `noah_es_authorization_request.idempotency_key` map `:5547`. Shape `noah-es-${slug}-${tenantId}-${12 hex}` and reconnect suffix `-r${generation}` at `noahEsConnectionService.ts:63-83`.
- `noah_es_event.run_id` map `:5847`.

### Accounts, Aurora, sessions (`BH-19-12`, `BH-19-13`)

- `infra/README.md:36-46`: workloads in account `419022575367`, region `us-east-2`, central CMK in `828078129782`. `infra/envs/prod/main.tf:1-11` sets `name_prefix = quiver-prod` and the same ids. `infra/envs/test/main.tf:22-29` is `arwaud.com` and `10.20.0.0/16`. Prod VPC CIDR is `10.30.0.0/16` at `prod/main.tf:36`.
- `infra/envs/prod/aurora.tf:16` `allowed_security_group_ids = [module.ecs_service.task_security_group_id]`. `:23-25` `db.r6g.large` and `instance_count = 2` (writer and reader). `:29` `deletion_protection = true`. `:36` `manage_master_user_password = false`. The clone is `instance_count = 1`. It matches the instance class, not the reader.
- Cluster id is `${var.name_prefix}-aurora` (`infra/modules/aurora/main.tf:2`), so prod is `quiver-prod-aurora` and test is `quiver-test-aurora`.
- SG ingress is only from `allowed_security_group_ids` (`infra/modules/aurora/network.tf:11-35`).
- Central CMK statement `AllowHipaaProdWorkloads` is `infra/security-audit/main.tf:146-169`. `via_service_workload_list` `:25-33` is S3, RDS, Secrets Manager, Logs, SNS, SQS, ECR. DynamoDB is not on that list. This plan does not add it.
- App-fields keys are the pattern for a CMK with no account-root grant (`app_fields_kms.tf:1-7,17-21`).
- Prod does not output `vpc_id`. It does output `private_subnet_ids` (`outputs.tf:56-59`) and `task_security_group_id` (`:51-54`). The VPC `Name` tag is the name prefix (`network/vpc.tf:8-10`). Private subnets are tagged `tier = private` (`network/subnets.tf:27-29`).
- `express_session` is queried from `typeOrmSessionStore.ts:11`. `rate_limit_hit` is written at `TypeOrmRateLimitStore.ts:35-39`. Both entities are on `AppDataSource` (`data-source.ts:272`, `:306`).
- `tests/integration/globalSetup.ts:21` calls `runMigrations()`. `apps/api/src/db/migrate.ts:13` does the same. Neither file names the table; `migrationsTableName` does.
- `1745644800005-FixPlatformDomainPerEnv.ts:18-20` and `:33-36`: prod domain `arrowaud.io`, test domain `arwaud.com`.
- Test schedules: `infra/envs/test/cdr_harvest.tf:1-3` and `work_queue.tf:1-2` are EventBridge every 30 minutes. `prepareNoahEsEventCatchUp` is `noahEsEventCatchUp.ts:36-43`.
- `MARKETING_SUPPORT_LIST_STATUSES` is `draft`, `active`, `paused` (`packages/types/src/marketingSupportLists.ts:7`).
- `event_subscription_state` includes `not_registered` (`NoahEsConnection.ts:92-93`).
- No `CREATE TRIGGER` under `apps/api/src/migrations/`.

### Added by migrations 117 to 121

- `1745645100117-RptOrgCohortRecomputeLock.ts:12-18` creates `rpt_org_cohort_recompute_lock` (`org_id` PK, `holder varchar(64)`, `acquired_at`, `expires_at`). Entity `RptOrgCohortRecomputeLock.ts:3-17` says one holder per org, transient. `holder` can name a task.
- `1745645100118-CohortDefinitionVersion.ts:12-21` adds nullable `definition_version int` to `rpt_org_monthly_cohort_member`, `rpt_org_monthly_cohort_materialized`, and `rpt_org_planner_metric_snapshot`.
- `1745645100119-CohortRecomputeReceipt.ts:12-26` creates `cohort_recompute_receipt` (`id`, `slug` unique, `channel`, `org_id`, `trailing_months`, `definition_version`, `requested_by_user_id`, `acting_as_user_id`, `created_at`, `used_at`, `expires_at`). It is a dry-run receipt that expires. `:29-30` adds `scheduled_work_item.origin varchar(32) NULL`.
- `1745645100120-ScheduledWorkActingAs.ts:12-14` adds `scheduled_work_item.acting_as_user_id int NULL`. It has no foreign key.
- `1745645100121-CdrLineItemDeliveryDates.ts:14-22` creates three indexes on existing `cdr_line_item` columns (`delivered_at`, `returned_at`, `exchanged_at`). The map already names those columns at `classification-map.yaml:1495,1531,1633`. No new entries.
- `classification-map.yaml:236` already maps `audit_log.acting_as_user_id` as `structural_remap`. Nothing in `classification-map.yaml` names the other items above.

### Login and impersonation

- `packages/types/src/reservedAuthDomains.ts:7-10`: a domain is impersonation-only when it ends in `.example.com` and is longer than that suffix.
- `authDomainController.ts:132-166` creates such a domain with no DNS check, `provider_type` `cognito_native`, and JIT provisioning and email OTP both off.
- `apps/api/src/config/env.ts:122-128` `getEnvName()` defaults to `dev`. `:130-134` `isImpersonationAuthDomainsEnabled()` is true for `dev` and `test`.
- `AuthDomain.ts:21` `slug varchar(24)` unique. `:27` `domain varchar(255)` unique.
- `User.ts:28` `email` is nullable. `:36` `org_id`. `orgTypes.ts:11-13` Platform org type code is `0` (`PLATFORM_ORG_TYPE_CODE`, `:58`).
- `onAuthSuccess.ts:137` looks a user up by email and `:262` links `cognito_sub` on first sign-in.
- Booting the API needs session material (`app.ts:136-150`, `SESSION_SECRET` or Secrets Manager) and Cognito app-client credentials (`app.ts:159-160`, `loadCognitoAppClient.ts:13-25`, environment variable or Secrets Manager). The integration job sets neither (`ci-pr.yml:79-85`). CI does not start the built API. The real-schema round trip in CI covers the same failure (a restored copy that does not match the code's schema).
- `apps/api/src/__tests__/support/integrationDbGuard.ts` refuses a database whose name does not match `test|integration`. `tests/integration/globalSetup.ts:21` runs `runMigrations()` against that database.

### Env-bound columns (28)

All `semantic_role: env_bound_config` on this map, table-entry start line:

`auth_domain.cognito_idp_name` `:331`, `auth_domain.provider_config` `:379` (`secrets_null`), `cdr_inbound_drop.source_bucket` `:996`, `cdr_inbound_drop.source_key` `:1008`, `cdr_inbound_file.split_s3_key` `:1128`, `cdr_inbound_file.suno_practice_id` `:1140`, `cdr_ingestion_run.archive_uri` `:1170`, `cdr_ingestion_run.source_ref` `:1248`, `cdr_source_capture.archive_uri` `:3420`, `document.storage_key` `:4098`, `external_credential.portal_url` `:4349`, `location.website` `:4708`, `marketing_support_list.webhook_url` `:5127`, `noah_es_authorization_request.app_portal_url` `:5517`, `noah_es_connection.api_base_url` `:5595`, `app_connection_id` `:5601`, `claimed_tenant_id` `:5607`, `event_subscription_endpoint_url` `:5631`, `event_subscription_id` `:5643`, `tenant_id` `:5739`, `noah_es_event.tenant_id` `:5859`, `ops_license.portal_url` `:6051`, `org.ehr_practice_id` `:6123`, `platform_setting.setting_key` `:6597`, `platform_setting.value_json` `:6609`, `sage_export_publish.outbound_key` `:7316`, `vendor.website` `:9734`, `vendor_contract.portal_url` `:9836`.

`org_ehr_connection.auto_sync_enabled` is `keep` / `operational_metadata` at `:6177`, not env-bound. Disarm is a separate write.

## Stage 2 file inventory

TypeScript files are new unless marked modify. Budgets: file ≤ 500 lines, function ≤ 60 lines, cyclomatic complexity ≤ 15. `classification-map.yaml` is the source of truth and is already 10,669 lines. It stays one file. The 500-line budget applies to TypeScript and to Terraform, not to that YAML. `classify-pr-paths.test.sh` is 847 lines today. Stage 2 adds the matrix assertion and the new job guards there because `ci-pr.yml:26` runs that script by the exact command the self-test locks. Do not split that script in this change.

`apps/api/src/db/data-source.ts` is 499 lines. Stage 2 does not edit it.

### Package and map

| File | Responsibility | Lines |
| --- | --- | --- |
| `infra/ops/sanitize/package.json` | Name `@quiver/sanitize`, scripts `build`, `lint`, `typecheck`, `test`, `test:integration`, bin `quiver-sanitize`. | ~40 |
| `infra/ops/sanitize/tsconfig.json` | Extends `@quiver/tsconfig`. | ~20 |
| `infra/ops/sanitize/eslint.config.js` | Shared base config. `no-restricted-imports` denies `apps/api` and `packages/api-client`. | ~30 |
| `infra/ops/sanitize/vitest.config.ts` | Unit coverage, `perFile: true`, lines 90, branches 90. | ~40 |
| `infra/ops/sanitize/vitest.integration.config.ts` | MySQL 8.0 files plus the unit include, same thresholds. | ~40 |
| `pnpm-workspace.yaml` | Add `infra/ops/sanitize`. Modify. | +1 |
| `classification-map.yaml` | `map_version: 5`, new columns and paths, `generalize`, `guard`, `rewrite`, `remap_format`, `remap_domain`, `fake_format`. Modify. | existing |
| `expert-determination.yaml` | One determination, `map_version: 5` and its `map_sha256` (Appendix B). The builder pastes the hash the determination test prints, last, after the map is frozen; Mark checks it and the date at review. | ~25 |
| `ci/realSchemaRoundTrip.sh` | CI script for the real-schema round trip (CI section). Shell, set -euo pipefail, no AWS. | ~90 |
| `README.md` | Version line, delete the stale tombstone sentence on `:46`, fix `:48` and `:76-78`, add the barrier section and the pipeline pointer. Modify. | ~220 |
| `census/PROVENANCE.md` | DHC P1 product, edition, download date, ZCTA-to-ZIP3 roll-up, both SHA-256s. | ~40 |
| `census/buildZip3Table.ts` | Regenerates `zip3-population.json` from the committed ZCTA extract. Not used at run time. | ~120 |
| `census/dhc-zcta-p1.csv` | Real ZCTA5 population extract. Data, not code. | data |
| `census/zip3-population.json` | `{ zip3: population }` integers. Generated. | data |

### Pipeline modules (`src/`)

The schema-coverage gate lives in `schema-coverage/`, not `coverage/`. The repository `.gitignore` ignores every directory named `coverage` because that is where Vitest and Istanbul write reports. A source directory with that name is dropped on checkout, and `runPipeline.ts` cannot typecheck. The module names stay `coverageGate`, `jsonPathWalk`, and `liveSchema`. `--stop-after coverage` is the phase name and does not change.

| File | Responsibility | Lines |
| --- | --- | --- |
| `log.ts` | The one logger every module uses. Redacts the keys `password`, `pepper`, `authorization`, `token` (case-insensitive) and the password in a connection URL, with `***`. No module calls `console` directly. | ~60 |
| `cli.ts` | Parse argv. Commands `start`, `run`, `reap`, `restore`, `presign`. Call the named module. No business rules. | ~140 |
| `start.ts` | `start`: generate the run id (`<yyyymmdd>-<8 hex>`), run the preflight checks that need no AWS, call ECS `RunTask` with the run id and the caller's ARN as container environment. | ~100 |
| `runPipeline.ts` | Order: preflight, lock, isolate (restore or snapshot fallback), provenance gate, password, connect, identity probe, coverage, watermark, triggers, delete, remap, rewrite, scrub, generalize, guards, secrets, smoke, pack, audit, teardown in `finally`. Honors `--stop-after`. | ~220 |
| `map/mapSchema.ts` | Zod for one entry. Exhaustive `action`, `guard`, `rewrite`, `fake_format`, and `remap_format` unions (`R3.6`). | ~200 |
| `map/loadMap.ts` | Read YAML, reject duplicate table+column and table+path, require `fake_format` on every `scrub_fake`, require `remap_domain` (or a composite `remap_format`) on every `structural_remap` JSON path, reject an unknown guard name, compute `map_sha256` over the file bytes. | ~140 |
| `schema-coverage/liveSchema.ts` | `INFORMATION_SCHEMA.COLUMNS`, `TRIGGERS`, and `STATISTICS` queries. | ~100 |
| `schema-coverage/coverageGate.ts` | Both directions for tables and columns. Ignores tables whose name starts `_sanitize_`. Fails when a `scrub_fake` column in a unique index is shorter than 16 characters, and when a column `structural_remap` integer has neither a discovered FK nor `remap_domain`. | ~170 |
| `schema-coverage/jsonPathWalk.ts` | Streamed row cursor, set of seen key paths, recursion stops at `secrets_null` and at `guard` open maps. | ~170 |
| `sql/generatedColumns.ts` | Skip `EXTRA` containing `GENERATED`. | ~50 |
| `sql/secretsNull.ts` | `NULL`, `'{}'`, `''`, or the token-hash digest. | ~80 |
| `sql/deleteRows.ts` | `DELETE` for table-level `delete_rows` after triggers are gone. | ~40 |
| `sql/dropTriggers.ts` | `INFORMATION_SCHEMA.TRIGGERS` then `DROP TRIGGER IF EXISTS`. | ~50 |
| `sql/watermark.ts` | Create, insert, and `SELECT` on the same connection. | ~70 |
| `remap/assignSurrogates.ts` | Keyed permutation per table whose single-column primary key is named `id` (not for `cdr_org_ingest_lease`, whose primary key is `org_id`), batched inserts into `_sanitize_idmap`, offset overflow check, `AUTO_INCREMENT` reset. | ~160 |
| `remap/applyRemap.ts` | `FOREIGN_KEY_CHECKS` off, `UPDATE child JOIN _sanitize_idmap`, on, then a dangling-FK query before commit. | ~160 |
| `remap/slugRemap.ts` | The 54 `remap_format: slug` columns: `newSlug(domain, oldSlug)`, the collision rule, and `_sanitize_slugmap`. | ~100 |
| `remap/jsonPathRemap.ts` | The 12 JSON `structural_remap` paths: slug paths through `newSlug`, integer-id paths through `_sanitize_idmap`, `scopeKey` through `composites`. | ~120 |
| `remap/polymorphic.ts` | `host_id`, `resource_id` from codebook. | ~100 |
| `remap/composites.ts` | `scope_key`, `trigger_key`, `idempotency_key`, `run_id`, JSON `scopeKey`. | ~150 |
| `transform/rewriteAuthDomain.ts` | `rewrite: auth_domain_impersonation` on non-Platform `auth_domain` rows, and the `email_org_domain` lookup. | ~120 |
| `transform/usCountry.ts` | D10 predicate. | ~30 |
| `transform/generalizeDob.ts` | Shift then cap. | ~60 |
| `transform/generalizeZip.ts` | ZIP3 and the census floor. | ~70 |
| `transform/zip3Table.ts` | Load JSON, export SHA check helper. | ~40 |
| `transform/fakeFormats.ts` | The closed list of 16 `fake_format` values: renderer and exact regex for each (Fake formats, Appendix A). | ~170 |
| `transform/scrubFake.ts` | Pepper HMAC, call `fakeFormats`, collision re-derive loop with counter `n`, fit to `CHARACTER_MAXIMUM_LENGTH`. | ~140 |
| `transform/guardFrequency.ts` | `min_count_5_or_fake`. | ~50 |
| `transform/guardErrorLine.ts` | `redact_error_line_200`. | ~70 |
| `transform/guardPaths.ts` | `plain_path_segments`. | ~50 |
| `transform/guardErrorsSummary.ts` | `errors_summary_counts`: validates every object key (`^[A-Za-z0-9_]{1,64}$`, no run of 6 or more digits) and removes a bad key with its value, then the value rule. | ~90 |
| `transform/guardOpenMap.ts` | `open_map_scalars_or_short_codes`: short-code pattern plus rejection of any 6 or more consecutive digits. | ~50 |
| `transform/guardVcpMonthly.ts` | `vcp_monthly_override_map`. | ~90 |
| `transform/guardNumberMap.ts` | `option_weights_number_map` and `subscales_number_map`. | ~70 |
| `isolate/preflight.ts` | Before any AWS call: `mysqldump --version` contains `8.0.`, the map's SHA-256 has a determination entry, run id matches the generated format. | ~80 |
| `isolate/provenanceGate.ts` | Five `DescribeDBClusters` checks. Pure given the API result. Returns the clone's sole instance id. | ~110 |
| `isolate/identityProbe.ts` | `SELECT @@aurora_server_id` must equal the instance id the gate returned. Read-only. | ~40 |
| `isolate/cloneCluster.ts` | Restore, tag, one `db.r6g.large`, SG, snapshot alternate. | ~180 |
| `isolate/clonePassword.ts` | In-memory password, `ModifyDBCluster`, `ApplyImmediately: true`, then poll `DescribeDBClusters` (10 s, at most 60 polls) until `Status === 'available'` and `PendingModifiedValues?.MasterUserPassword == null`. Also exports the connect retry (6 attempts, 10 s apart, `ER_ACCESS_DENIED_ERROR` only). | ~110 |
| `isolate/runLock.ts` | Conditional put on the lock table, delete on release. | ~60 |
| `isolate/teardown.ts` | Delete instance then cluster. Idempotent. | ~70 |
| `isolate/reaper.ts` | Delete sanitize clusters whose TTL tag is past. | ~80 |
| `smoke/smokeRules.ts` | DOB, age, ZIP, sentinels, generated owner column, byte sample, guards, fake-format regexes, auth-domain rewrite. | ~200 |
| `smoke/practiceWalk.ts` | Real-data walk: pre-image in memory of 20 audiograms from the org with the most, compare after the writes. | ~120 |
| `smoke/schemaCheck.ts` | Every table in `typeorm_migrations` history exists, and `express_session` and `rate_limit_hit` exist. Production-run substitute for an app boot. | ~60 |
| `audit/auditRow.ts` | Non-PHI run item and fetch item with the exact fields in Appendix B. Refuse if a value looks like the pepper. | ~120 |
| `audit/purposeCheck.ts` | Fetch purpose: at most 200 characters; refuses an email, a URL, a GUID, or a run of 6 or more digits. | ~40 |
| `pack/expertGate.ts` | Smoke passed and both `map_version` and `map_sha256` match a determination entry. | ~60 |
| `pack/mysqldumpArgs.ts` | Fixed flags for each pass. Pass 1 adds `--ignore-table` derived from the map's table-level `delete_rows` and from every table starting `_sanitize_`. Pass 2 has no `--ignore-table` and lists only the `delete_rows` tables. | ~80 |
| `pack/definerStrip.ts` | Transform stream. DDL and `/*!500…*/` only. | ~80 |
| `pack/packDump.ts` | Data pass then schema pass, `definerStrip`, gzip, SHA-256 tee, manifest. | ~140 |
| `pack/uploadStream.ts` | S3 multipart upload through `@aws-sdk/lib-storage`, SSE-KMS with the central CMK. | ~70 |
| `restore/restorePack.ts` | Verify SHA-256, import, refuse on mismatch. Option `--dev-operator`. | ~100 |
| `restore/devOperator.ts` | Local-only: set one Platform-org user's email and clear `cognito_sub`. | ~60 |
| `aws/presign.ts` | `Expires: 900`, runs under the operator role, writes the fetch item. | ~50 |

Tests live beside those files as `*.test.ts` and `*.integration.test.ts`. Each test file stays ≤ 500 lines. Split by AC group if one file would cross that.

### Terraform and CI

| File | Responsibility | Lines |
| --- | --- | --- |
| `infra/security-audit/sanitize_kms.tf` | Pepper CMK and audit CMK. Key policies: audit-account root admin, job role, operator role (audit CMK), apply roles (`var.sanitize_apply_role_arns`); no workload-account root (IAM shape). `prevent_destroy` on both keys (`R8.5`). Also edit `variables.tf` for the new variable. | ~240 |
| `infra/envs/sanitize/versions.tf` | Terraform `>= 1.10.0`, AWS `~> 5.70`, S3 backend stub matching `prod/versions.tf:1-15`. | ~20 |
| `infra/envs/sanitize/providers.tf` | `us-east-2` only (`R8.1`). Workload account. No `us-east-1`. | ~40 |
| `infra/envs/sanitize/network.tf` | Data sources for VPC `Name=quiver-prod` and private subnets. `sanitize_task_sg`, `sanitize_clone_sg`. | ~80 |
| `infra/envs/sanitize/iam.tf` | Job role (task role). Allows and the five Deny barriers (IAM shape). | ~240 |
| `infra/envs/sanitize/iam_operator.tf` | Operator role, assumable from the Identity Center permission set. `ecs:RunTask` on the sanitize task definition only, `iam:PassRole` on the task and execution roles only, S3 `GetObject` on `packs/*` for presign, audit-table `PutItem`. | ~100 |
| `infra/envs/sanitize/ecr.tf` | Sanitize image repository through `infra/modules/ecr`. | ~30 |
| `infra/envs/sanitize/pepper_secret.tf` | Secret, resource policy `Deny` `ArnNotEquals`. | ~70 |
| `infra/envs/sanitize/main.tf` | `locals`: `name_prefix = "quiver-sanitize"`, `aws_region`, `hipaa_account_id`, `central_cmk_arn`, copied from `infra/envs/prod/main.tf:1-11`. | ~30 |
| `infra/envs/sanitize/lock_table.tf` | Lock DynamoDB table, on-demand, encrypted with the audit CMK, TTL on `expires_at`. | ~40 |
| `infra/envs/sanitize/audit_table.tf` | Audit DynamoDB table, on-demand, audit CMK, PITR on, explicit `Deny` on `UpdateItem` and `DeleteItem` for every sanitize role. | ~80 |
| `infra/envs/sanitize/distribution.tf` | Bucket, BPA, TLS deny, 14-day expiration, central CMK. | ~100 |
| `infra/envs/sanitize/reaper.tf` | EventBridge Scheduler hourly, same task definition, container command override `reap`, and the reaper schedule role (`ecs:RunTask`, `iam:PassRole`, audit-table Deny; IAM shape). | ~140 |
| `infra/envs/sanitize/cluster.tf` | Dedicated ECS cluster, task definition with explicit `ephemeral_storage`, task execution role, and a log group encrypted with the central CMK. Not the API task role. | ~140 |
| `infra/envs/sanitize/outputs.tf` | Role ARNs, secret ARN, bucket name, lock and audit table names, ECR URL. No passwords. | ~40 |
| `infra/envs/sanitize/README.md` | Apply order. No prod Aurora edit. | ~60 |
| `.github/workflows/ci-pr.yml` | Matrix gains `sanitize`. New jobs `sanitize-integration` and `terraform-check-security-audit`. Modify. | ~178 to ~290 |
| `.github/scripts/classify-pr-paths.test.sh` | W45 expects `["test","prod","sanitize"]`. `:117`, `:160` job lists and the per-job guard checks cover both new jobs. Modify. | ~847 to ~920 |
| `.github/scripts/classify-pr-paths-checks.sh` | `:44` job list gains `sanitize-integration` and `terraform-check-security-audit`. Modify. The file is 427 lines. | +2 |
| `.github/scripts/classify-pr-paths-mutations.sh` | M14 `replace_n` counts at `:238-240`: the long `if` count goes 3 to 4 (new `sanitize-integration`), the `always()` count goes 1 to 2 (new `terraform-check-security-audit`). `:462` killer list updated if a new W id is added. Modify. The file is 500 lines, so any added line must be paid for by removing one. | ±0 |
| `.github/CODEOWNERS` | `/infra/ops/sanitize/expert-determination.yaml @mark-arrowaud` after the `*` line. Modify. | +1 |
| `docs/dev/sanitized-data.md` | Consumer doc plus the barrier section, acceptable use, restore, empty `delete_rows` DDL. | ~280 |
| `docs/dev/engineering-standards.md` | Two `R8.7` register rows after the app-fields row (`:336`). Modify. The file is 444 lines. Row 1, the two sanitize CMKs (pepper, audit): what is excepted is only `kms:DescribeKey` without `kms:ViaService` and the apply roles' `kms:CreateGrant` (with `kms:GrantIsForAWSResource = true`); every data-use action (`Decrypt`, `Encrypt`, `GenerateDataKey*`, `ReEncrypt*`) carries `kms:ViaService` (Secrets Manager for the pepper, DynamoDB for the audit key); why: separate keys keep the pepper and audit data off the central CMK; compensating control: no workload-account root principal, named roles only, `prevent_destroy`. Do not copy the app-fields wording about "no ViaService". Row 2, `rds:DescribeDBClusters` on `cluster:*` (IAM shape). | +10 |
| `infra/ops/sanitize/Dockerfile` | Node 24 image for the Fargate task. Digest pin is an operator step when the image is pushed (`R8.6`). | ~25 |

### Test files

Paths are under `infra/ops/sanitize/src/` unless stated. Each row lists the acceptance criteria that file carries. A criterion can appear in more than one row when the proof is split.

| Test file | Criteria |
| --- | --- |
| `map/loadMap.test.ts` | QVR-19-AC11, QVR-19-AC28, QVR-19-AC4 (action flip) |
| `determination.test.ts` | QVR-20-AC1, QVR-20-AC2, QVR-20-AC22 (real map names), QVR-20-AC11 (manifest keys) |
| `schema-coverage/coverageGate.integration.test.ts` | QVR-19-AC5, QVR-19-AC29 (unique-index length) |
| `schema-coverage/jsonPathWalk.integration.test.ts` | QVR-19-AC23, QVR-19-AC40 |
| `schema-coverage/realSchema.integration.test.ts` | QVR-19-AC35, QVR-20-AC18 (writes the pack for the script) |
| `runPipeline.integration.test.ts` | QVR-19-AC1, QVR-19-AC2, QVR-19-AC3, QVR-19-AC8, QVR-19-AC9, QVR-19-AC17, QVR-19-AC20, QVR-19-AC22, QVR-19-AC24, QVR-19-AC33, QVR-19-AC36, QVR-19-AC37, QVR-19-AC46, QVR-20-AC9, QVR-20-AC21 |
| `smoke/smokeRules.integration.test.ts` | QVR-19-AC6, QVR-19-AC7, QVR-19-AC27 |
| `transform/generalizeDob.test.ts` | QVR-19-AC15, QVR-19-AC16 |
| `transform/generalizeZip.test.ts` | QVR-19-AC12, QVR-19-AC14, QVR-19-AC32 |
| `transform/zip3Table.test.ts` | QVR-19-AC13 |
| `transform/scrubFake.integration.test.ts` | QVR-19-AC29, QVR-19-AC34 |
| `remap/applyRemap.integration.test.ts` | QVR-19-AC30 |
| `remap/slugRemap.integration.test.ts` | QVR-19-AC44 |
| `remap/jsonPathRemap.integration.test.ts` | QVR-19-AC44 |
| `remap/composites.integration.test.ts` | QVR-19-AC42 |
| `remap/polymorphic.integration.test.ts` | QVR-19-AC43 |
| `transform/guardFrequency.test.ts`, `guardErrorLine.test.ts`, `guardPaths.test.ts`, `guardErrorsSummary.test.ts`, `guardOpenMap.test.ts`, `guardVcpMonthly.test.ts`, `guardNumberMap.test.ts` | QVR-19-AC41 |
| `log.test.ts` | QVR-19-AC45 |
| `isolate/clonePassword.test.ts` | QVR-19-AC47 |
| `isolate/runLock.test.ts` | QVR-19-AC18 |
| `isolate/reaper.test.ts` | QVR-19-AC18 |
| `isolate/preflight.test.ts` | QVR-20-AC21 |
| `start.test.ts` | QVR-19-AC37 |
| `audit/auditRow.test.ts` | QVR-19-AC9, QVR-19-AC20, QVR-19-AC39 |
| `aws/presign.test.ts` | QVR-20-AC4, QVR-19-AC39 |
| `pack/mysqldumpArgs.test.ts` | QVR-20-AC8, QVR-20-AC20, QVR-20-AC22, QVR-19-AC22, QVR-19-AC31 |
| `pack/packDump.integration.test.ts` | QVR-20-AC1, QVR-20-AC11, QVR-20-AC19 |
| `pack/definerStrip.test.ts` | QVR-20-AC7 |
| `restore/restorePack.integration.test.ts` | QVR-20-AC5, QVR-20-AC6, QVR-20-AC12, QVR-20-AC17, QVR-19-AC31, QVR-20-AC20 |
| `infra/terraformContents.test.ts` | QVR-19-AC19, QVR-19-AC38, QVR-20-AC3, QVR-20-AC4 (bucket policy) |
| `infra/auroraUnchanged.test.ts` | QVR-19-AC1 (prod SG, `deletion_protection`, `instance_count` lines) |
| `docs/docs.test.ts` | QVR-19-AC26, QVR-20-AC15 |
| `repo/packageBoundary.test.ts` | QVR-19-AC10, QVR-19-AC21, QVR-20-AC16 |
| `.github/scripts/classify-pr-paths.test.sh` (existing, modified) | QVR-20-AC10, QVR-20-AC23 |
| `vitest.config.ts` thresholds | QVR-19-AC25 |
| `ci/realSchemaRoundTrip.sh` (driven by the CI job) | QVR-20-AC18 |

No file under `apps/api/`, `packages/api-client/`, or `packages/types/src` changes except the test that the codebook matches `DOCUMENT_HOST_TYPES` and `EXTERNAL_CREDENTIAL_HOST_TYPES`, and that test lives in `@quiver/sanitize` and imports those constants.

`docs/dev/engineering-standards.md` is an operator-docs path only if it were at `docs/*.md`. It is under `docs/dev/`, so `pnpm updocs` is not run.

## Map v5 entries to add

`generalize`, `guard`, and `rewrite` are absent or present. They are not a second `action`. `action` stays the six-way enum in `README.md:13-22`. A single entry carries at most one of the three.

Added by migrations `1745645100117` to `121` (Evidence, "Added by migrations 117 to 121"). With these, table-level `delete_rows` goes from 7 to 9 tables:

| Table.column | action | role | identifies | notes |
| --- | --- | --- | --- | --- |
| `rpt_org_cohort_recompute_lock` (table) | `delete_rows` | `session_or_token` | `none` | Transient lock. `holder` can name a task. Four column entries repeat `delete_rows`, like `README.md:63` describes for the other seven. |
| `rpt_org_cohort_recompute_lock.org_id` | `delete_rows` | `quiver_surrogate` | `organization` | Covered by the table-level entry. |
| `rpt_org_cohort_recompute_lock.holder` | `delete_rows` | `operational_metadata` | `none` | Covered by the table-level entry. |
| `rpt_org_cohort_recompute_lock.acquired_at` | `delete_rows` | `operational_metadata` | `none` | Covered by the table-level entry. |
| `rpt_org_cohort_recompute_lock.expires_at` | `delete_rows` | `operational_metadata` | `none` | Covered by the table-level entry. |
| `cohort_recompute_receipt` (table) | `delete_rows` | `session_or_token` | `staff_user` | Dry-run receipt that expires. Eleven column entries repeat `delete_rows`: `id`, `slug`, `channel`, `org_id`, `trailing_months`, `definition_version`, `requested_by_user_id`, `acting_as_user_id`, `created_at`, `used_at`, `expires_at`. Same role and notes rule as above; `slug` and the two user columns use `identifies: staff_user`. |
| `rpt_org_monthly_cohort_member.definition_version` | `keep` | `operational_metadata` | `none` | |
| `rpt_org_monthly_cohort_materialized.definition_version` | `keep` | `operational_metadata` | `none` | |
| `rpt_org_planner_metric_snapshot.definition_version` | `keep` | `operational_metadata` | `none` | |
| `scheduled_work_item.origin` | `keep` | `operational_metadata` | `none` | Closed short code (`varchar(32)`). |
| `scheduled_work_item.acting_as_user_id` | `structural_remap` | `quiver_surrogate` | `staff_user` | `remap_format: surrogate_int`, `remap_domain: user`. There is no foreign key, so `remap_domain` is written in the YAML. |

**Surrogate columns with no foreign key.** Across the 134 migrations on `22c57f32`, exactly nine non-`id` `surrogate_int` columns have no physical MySQL `FOREIGN KEY`, so the coverage gate cannot discover their domain. Each of these nine existing or new entries carries `remap_format: surrogate_int` and the `remap_domain` below in the YAML. Without it `QVR-19-AC35` fails on the real migrated schema.

| Column | `remap_domain` |
| --- | --- |
| `audit_log.effective_org_id` | `org` |
| `cdr_org_ingest_lease.org_id` | `org` |
| `org_ehr_connection.billing_remap_cursor_file_id` | `cdr_inbound_file` |
| `rpt_org_monthly_cohort_member.patient_id` | `cdr_patient` |
| `rpt_org_planner_metric_snapshot.org_id` | `org` |
| `scheduled_work_item.org_id` | `org` |
| `scheduled_work_item.requested_by_user_id` | `user` |
| `scheduled_work_item.acting_as_user_id` | `user` |
| `vcp_plan_frozen_month.location_id` | `location` |

`audit_log.acting_as_user_id` is not in this list: it has `FK_audit_log_acting_as_user` (`1745644800007:33`). `location_id` on the two report tables is `sentinel_location` (below). The composite and polymorphic columns (`scope_key`, `trigger_key`, `idempotency_key`, `run_id`, `host_id`, `resource_id`) have their own formats. Any later migration that adds another column without a foreign key hits the gate, and the stop rule applies.

If the build base has a column or table newer than migration `1745645100121`, the schema-drift test (CI section) fails. The builder stops and applies the stop rule in Implementer guardrails. It does not classify the column alone, because a new classification changes what the determination covers.

New physical columns from the first review (tombstones, Noah cert follow-up, migrations table):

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

`rewrite` on existing entries, all `keep`, on `auth_domain`: `domain`, `provider_type`, `allow_jit_provisioning`, `email_otp_login_enabled`. Each carries `rewrite: auth_domain_impersonation`. `domain`'s `semantic_role` stays `direct_identifier`. `user.email` is `scrub_fake` with `fake_format: email_org_domain`. See Writes, "Auth-domain rewrite".

`remap_format` is a closed list: `surrogate_int`, `sentinel_location`, `slug`, `scope_key`, `trigger_key`, `idempotency_key`, `run_id`, `host_id`, `resource_id`.

- `location_id` on the two report tables is `sentinel_location`.
- There are 54 `slug` columns: the 52 `structural_remap` entries whose column is named `slug`, plus `marketing_support_list_membership.activation_destination_slug` and `vcp_plan_frozen_month.unit_slug`. All 54 are `remap_format: slug`. They are 24 hex characters derived from the pepper, not ids. A column named `slug` has the implicit `remap_domain` of its own table. `vcp_plan_frozen_month.unit_slug` has `remap_domain: vcp_plan_unit`. `activation_destination_slug` has `remap_domain: marketing_support_list_membership.activation_destination_slug` (its own column), because no code on `22c57f32` writes it, so its values refer to nothing. If a writer is added later, the stop rule applies.
- The 12 `structural_remap` JSON paths have no foreign key, so each carries `remap_format` and `remap_domain` in the YAML:

| Table | Path | `remap_format` | `remap_domain` |
| --- | --- | --- | --- |
| `marketing_support_list_download_grant` | `member_slugs_json[]` | `slug` | `marketing_support_list_membership` |
| `scheduled_work_item` | `payload_json.locationSlugs[]` | `slug` | `location` |
| `vcp_plan_frozen_month` | `payload.groupSlug` | `slug` | `vcp_plan_group` |
| `vcp_plan_frozen_month` | `payload.parentGroupSlug` | `slug` | `vcp_plan_group` |
| `vcp_plan_revision` | `working_snapshot.groups[].slug` | `slug` | `vcp_plan_group` |
| `vcp_plan_revision` | `working_snapshot.groups[].parentGroupSlug` | `slug` | `vcp_plan_group` |
| `vcp_plan_revision` | `working_snapshot.units[].slug` | `slug` | `vcp_plan_unit` |
| `vcp_plan_revision` | `working_snapshot.units[].groupSlug` | `slug` | `vcp_plan_group` |
| `vcp_plan_revision` | `working_snapshot.units[].locationId` | `surrogate_int` | `location` |
| `vcp_plan_revision` | `working_snapshot.units[].operatingUnitId` | `surrogate_int` | `operating_unit` |
| `vcp_plan_revision` | `working_snapshot.units[].targetOrgId` | `surrogate_int` | `org` |
| `vcp_plan_revision` | `working_snapshot.units[].scopeKey` | `scope_key` | none |

- `scope_key`, `trigger_key`, `idempotency_key`, `run_id`, `host_id`, and `resource_id` go on the composite and polymorphic entries in the evidence table, and on the last row above.
- Every other `structural_remap` integer primary key or foreign key is `surrogate_int`, with `remap_domain` set to the referenced table from `INFORMATION_SCHEMA.KEY_COLUMN_USAGE` when that constraint exists. Where no constraint exists (the nine columns in "Surrogate columns with no foreign key"), `remap_domain` is written in the YAML.
- `loadMap` (no database) fails when a path entry with `structural_remap` has neither `remap_domain` nor a composite `remap_format`. The coverage gate (live schema) fails when a column entry with `surrogate_int` has neither a discovered FK nor `remap_domain`. Both fail before any write; `loadMap` fails before any AWS call.

### Fake formats

`fake_format` is required on every `scrub_fake` entry. The list is closed at 16. The format comes from the map, never from the column name. `h(n)` below is the first `n` characters of the lowercase hex of `HMAC-SHA256(key = UTF-8 pepper, message = UTF-8 table || 0x00 || column || 0x00 || value [|| 0x00 || decimal counter])`, where the optional counter is the collision rule in Writes. `d(k)` is the first 8 hex characters read as an integer, modulo `10^k`, zero-padded to `k` digits. The two halves of `name_full` are hex characters 0 to 7 and 8 to 15 of the same digest. The renderers, regexes, and one worked value each are in Appendix A (A.3). The column must be long enough for the format's minimum length; the coverage gate checks that and fails the run before any write otherwise (all current columns are long enough).

| `fake_format` | Shape | Min length |
| --- | --- | --- |
| `guid` | 8-4-4-4-12 hex | 36 |
| `email` | `f` + `h(16)` + `@example.invalid` | 33 |
| `email_org_domain` | `u` + `h(16)` + `@` + the user's rewritten domain, else `@example.invalid` | 54 (`u` 1 + `h(16)` 16 + `@` 1 + 24 hex + `.example.com` 12) |
| `phone` | `+1555555` + `d(4)` | 12 |
| `phone_ext` | `d(3)` | 3 |
| `name_part` | `N` + `h(8)` | 9 |
| `short_label` | `S` + `h(3)` | 4 |
| `name_full` | `N` + `h(8)` + space + `N` + `h(8)` | 19 |
| `address` | `d(3)` + ` Fake St ` + `h(4)` | 16 |
| `city` | `Fake City ` + `h(4)` | 14 |
| `free_text` | `[redacted ` + `h(8)` + `]` | 19 |
| `ip` | `192.0.2.` + (first 8 hex characters as an integer, modulo 256) | 9 |
| `opaque` | `h(n)` with `n` = the column's maximum length capped at 32, at least 8 | 8 |
| `serial` | `SN` + `h(10)` | 12 |
| `tax_id` | `00-000` + `d(4)` | 10 |
| `url` | `https://example.invalid/` + `h(16)` | 40 |

`opaque` is at least 16 characters when the column is in a unique index (the 11 `ehr_id` unique indexes, `cdr_source_capture.ehr_record_id`, and `noah_es_action_locator.action_id` among them).

Assignment to every `scrub_fake` entry (JSON paths follow their parent table):

| `fake_format` | Entries |
| --- | --- |
| `guid` | `cdr_patient.noah_patient_guid`, `user.cognito_sub`, `noah_es_guid_tombstone.noah_guid`, `noah_es_guid_tombstone.merged_into_guid`, `noah_es_event.merge_survivor_guid` |
| `email` | `cdr_ehr_user.email`, `cdr_patient.email`, `contact.email`, `location.email`, `marketing_support_list_download_grant.recipient_email`, `workflow_assignment.recipient_email` |
| `email_org_domain` | `user.email` |
| `phone` | `cdr_ehr_user.phone`, `cdr_patient.phone`, `cdr_patient.secondary_phone`, `contact.phone`, `location.phone`, `location.fax`, `vendor.phone`, `workflow_assignment.recipient_phone` |
| `phone_ext` | `contact.phone_ext`, `location.phone_ext`, `vendor.phone_ext` |
| `name_part` | `cdr_ehr_user.family_name`, `cdr_ehr_user.given_name`, `cdr_patient.family_name`, `cdr_patient.given_name`, `cdr_patient.middle_name`, `cdr_patient.preferred_name`, `contact.first_name`, `contact.last_name`, `user.first_name`, `user.last_name` |
| `short_label` | `cdr_ehr_user.credentials`, `cdr_ehr_user.title`, `contact.prefix`, `contact.suffix`, `contact.title` |
| `name_full` | `cdr_adjustment.staff_name`, `cdr_ehr_user.full_name`, `cdr_invoice.created_by_name`, `cdr_invoice.payment_source_name`, `cdr_invoice.referral_source`, `cdr_invoice.staff_name`, `cdr_invoice.sub_referral_source`, `cdr_line_item.referral_source`, `cdr_line_item.sub_referral_source`, `cdr_patient.display_full_name`, `cdr_patient.primary_care_physician_name`, `cdr_patient.referral_source_name`, `cdr_patient.referring_physician_name`, `cdr_patient.sub_referral_source_name`, `cdr_payment.refunded_to`, `cdr_payment.staff_name`, `cdr_referral_source.name`, `cdr_visit.companion_name`, `cdr_visit.created_by_name`, `cdr_visit.referral_source_name`, `cdr_visit.sub_referral_source_name`, `workflow_assignment.recipient_name` |
| `address` | `cdr_patient.address_line1`, `cdr_patient.address_line2` |
| `city` | `cdr_patient.city` |
| `free_text` | `audit_log.request_path`, `audit_log.user_agent`, `cdr_adjustment.description`, `cdr_invoice.insurance_policy`, `cdr_patient_measure.data.description`, `cdr_patient_policy.plan_notes`, `cdr_payment.description`, `cdr_visit.notes`, `cdr_visit.outcome_notes`, `cdr_visit.patient_feedback_text`, `contact.notes`, `document.file_name`, `document.notes`, `document.title`, `equipment.notes`, `external_credential.notes`, `external_credential_rotation.note`, `marketing_support_list.description`, `marketing_support_list.webhook_template`, `ops_license.notes`, `org_operational_profile.notes`, `vcp_plan.notes`, `vendor.notes`, `vendor_contract.description`, `vendor_contract.notes` |
| `ip` | `audit_log.ip_address`, `workflow_access_grant.last_used_ip` |
| `opaque` | every `ehr_id`, `legacy_ehr_id`, `ehr_session_id`, `ehr_provider_id`, `ehr_record_id`, `preferred_provider_ehr_id`, `member_id`, `action_id`, `session_id`, `resource_id`, `patient_resource_id`, `license_number`, and `external_credential.username` entry, plus `noah_es_action_tombstone.action_id` and `noah_es_event.reference_ids_json[].resourceId` |
| `serial` | `cdr_line_item.serial_number`, `cdr_patient_device.serial_number`, `cdr_patient_measure.data.device.serialNumber` |
| `tax_id` | `location.tax_id`, `org_operational_profile.tax_id` |
| `url` | `cdr_patient.photo_url`, `noah_es_event.href` |

That is every `scrub_fake` entry in the v4 map (117) plus the five v5 additions. A test lists the live map's `scrub_fake` entries and fails if any has no format or a format outside the list.

`noah_es_guid_tombstone.noah_guid` and the other four tombstone and Noah entries earlier in this section use the same formats as the table above, so the `fake_format: opaque` and `fake_format: guid` notes there agree with it.

If the build base has migrations after `1745645100121`, see the stop rule above. Entries the builder is told to add stay inside this `map_version: 5` bump; they do not become `map_version: 6`.

## Behavior

### Isolate

**Starting a run.** `quiver-sanitize start` runs on the operator's machine and touches no PHI. It generates the run id `<yyyymmdd>-<8 hex>` (UTC date, for example `20261027-3fa91c0e`). It calls ECS `RunTask` on the sanitize task definition with the run id and the caller's principal ARN as container environment, then prints the task ARN. A run id can never contain `prod` or `test`. `runPipeline` takes the run id matching `^\d{8}-[0-9a-f]{8}$`. The clone identifier is `quiver-sanitize-` plus that id. The operator ARN on the audit item is cross-checked against CloudTrail's `RunTask` event by a human. Nothing in the container can prove it.

**Dry run.** `run --stop-after <phase>` accepts `gate`, `probe`, or `coverage`. The run stops right after that phase, writes the audit item with `smoke: not_run`, and tears down. No phase that writes (watermark and later) runs. The first real run uses `--stop-after probe` (Left to a human, item 7).

0. Preflight, before any AWS call: `mysqldump --version` contains `8.0.`, the SHA-256 of `classification-map.yaml` has a determination entry in `expert-determination.yaml`, and the run id matches the format. A miss exits non-zero with the reason.
1. Take the lock: a conditional `PutItem` on the lock table (`attribute_not_exists(lock_id)` on the fixed key `lock_id = "sanitize"`, item TTL of 3 hours, shape in Appendix B). A second run exits before `RestoreDBClusterToPointInTime`. The lock is deleted in `finally`.
2. `DescribeDBClusters` and refuse when 15 clusters already match `quiver-sanitize-`.
3. `RestoreDBClusterToPointInTime` from `quiver-prod-aurora`, `RestoreType = copy-on-write`, `UseLatestRestorableTime = true`, `DeletionProtection = false`, `VpcSecurityGroupIds = [sanitize_clone_sg]`, tags `quiver:sanitize-clone=true`, `quiver:run-id=<runId>`, `quiver:ttl=<asOf plus 2 hours ISO>`. DB subnet group is the prod Aurora subnet group. One instance, class `db.r6g.large`, no reader. Public access off. Copy-on-write storage is extra cost on top of the spec's `$0.26/hr` instance figure (`~$0.09–$0.13` for 20–30 minutes, `$0.52` cap at 2 hours). Parallel Query stays off.
4. If restore fails, restore the latest automated snapshot of `quiver-prod-aurora` into a new cluster with the same name, tags, SG, and instance. Record `snapshot` instead of `clone` on the audit item.
5. Wait until the cluster and its one instance are available, then run the provenance gate (`--stop-after gate` stops here). The gate is the first thing that touches the new cluster, so a cluster that is not the clone never receives a password change. The gate returns the described endpoint and the clone's sole instance identifier.
6. Generate the master password in memory. `ModifyDBCluster` with `ApplyImmediately: true` on the cluster that passed the gate, by the identifier the gate checked. Then poll `DescribeDBClusters` for that identifier every 10 seconds, at most 60 times, until `Status === 'available'` and `PendingModifiedValues?.MasterUserPassword == null`. Both conditions are required: an `available` cluster can still hold the change as pending, and the inherited prod password would still be the live one. Running out of polls throws. Do not log the password. Do not call `GetSecretValue` on any secret whose name starts with `quiver-prod` or `quiver-test`.
7. Connect to the described endpoint, checking that the socket host equals it. The first connects can fail with `ER_ACCESS_DENIED_ERROR` (errno 1045) while the new password propagates to the instance, so the connect retries on that error only, 6 attempts 10 seconds apart; any other error, and the 7th failure, throw. Identity probe (`--stop-after probe` stops here): `SELECT @@aurora_server_id` on that connection must equal the instance identifier the gate returned. The probe is read-only and runs before any write. A mismatch throws.
8. Coverage gate (`--stop-after coverage` stops here), then create `_sanitize_clone_watermark (run_id VARCHAR(64) PRIMARY KEY, source_cluster VARCHAR(128) NOT NULL, created_at DATETIME(6) NOT NULL)` and insert the run id. Creating the watermark is the first write, and it happens after the gate. Every helper table on the clone starts with `_sanitize_` and none is a map entry (`_sanitize_clone_watermark`, `_sanitize_idmap`, `_sanitize_slugmap`). The coverage gate ignores every table whose name starts with `_sanitize_`.

Provenance fails closed unless all of these hold: identifier matches `^quiver-sanitize-[0-9a-f-]+$` and does not contain `prod` or `test`; `CloneGroupId` is non-empty, or the identifier equals the snapshot cluster this run just created; `DeletionProtection === false`; both tags match this run; exactly one cluster member exists. (The check that the socket host equals the described endpoint is made when the connection is opened in step 7, not by the gate.) `CloneGroupId` is not an independent barrier, because a source cluster can have the same group id as its clone. The tests remove each barrier in turn and treat this one as weak.

Every later phase calls `assertWatermark(connection, runId)` on that same connection before `DROP TRIGGER`, `DELETE`, or `UPDATE`. The watermark pins later phases to the connection that passed the probe. It does not prove the host is a clone. The identity probe does. A miss throws and the `finally` still tears the clone down.

### Coverage

Compare `INFORMATION_SCHEMA.COLUMNS` for `TABLE_SCHEMA = DATABASE()` with the map.

- A live table or column with no map entry fails before any write.
- A map column entry whose table or column is absent fails the same way.
- `typeorm_migrations` is a mapped table, so it passes.
- A table whose name matches `^_sanitize_` is ignored. No other table is.
- A `scrub_fake` column that is in a unique index (read from `INFORMATION_SCHEMA.STATISTICS`) must have `CHARACTER_MAXIMUM_LENGTH` of at least 16, and every `scrub_fake` column must be at least as long as its format's minimum (Fake formats). A miss fails the run before any write.
- A `structural_remap` integer column with no discovered FK and no `remap_domain` fails the gate. A generated column (`EXTRA` contains `GENERATED`) that is not `keep` or `structural_remap` fails the gate.

JSON: for each `keep` parent that has path entries, open one streaming cursor over `SELECT column FROM table WHERE column IS NOT NULL` (the mysql2 `.stream()` API, one row at a time, no `DISTINCT`, no full-column load) and walk each document's keys into a set of seen paths. A path the map does not list fails the run. Recursion does not enter a path whose action is `secrets_null` (`data.payload` and any other `secrets_null` path). Recursion does not enter a path whose `guard` is an open map (`open_map_scalars_or_short_codes`, `vcp_monthly_override_map`, `option_weights_number_map`, `subscales_number_map`, `errors_summary_counts`, `plain_path_segments`). Those values are checked by the guard, not by static paths. Memory is bounded by the number of distinct paths, not by the number of rows. The walk's elapsed milliseconds go on the audit item as `json_walk_ms`.

### Writes

Order inside one transaction per phase, watermark checked first:

1. Drop triggers on `delete_rows` tables discovered from `INFORMATION_SCHEMA.TRIGGERS`. `DROP TRIGGER IF EXISTS`. Zero triggers is success.
2. `DELETE FROM` each table-level `delete_rows` table.
3. Surrogate remap (below, "Surrogate ids"). `FOREIGN_KEY_CHECKS = 0` for the remap transaction. Set it back to `1` and run a dangling-FK count before commit. A count other than 0 rolls back.
4. `rewrite` (below, "Auth-domain rewrite"), then `scrub_fake`, then `generalize`, then `guard`, then `secrets_null`. `rewrite` runs first because `email_org_domain` reads the rewritten domain.
5. Generated columns are omitted from every `SET` list (six today, listed in Evidence, "MySQL constraints"; any newer one is found by `EXTRA LIKE '%GENERATED%'`, not by name). After remap, smoke reads `owner_active_target` and expects the MySQL expression: `target_org_id` when `context = 0` and `deactivated_at` is null, otherwise null (`1745644800002:31-33`).

**Surrogate ids.** For each table whose single-column primary key is named `id` and is a `surrogate_int`, order its rows by `HMAC-SHA256(pepper, table || 0x00 || decimal id)` and assign new ids `1..N` in that order. The new id is therefore a keyed permutation of the old ids and is not `old + constant`. Two runs with the same pepper and the same source rows give the same ids.

- The map lives on the clone, not in Node memory: `_sanitize_idmap (table_name VARCHAR(64) NOT NULL, old_id BIGINT NOT NULL, new_id BIGINT NOT NULL, PRIMARY KEY (table_name, old_id))`. It is filled in batches of 5,000 rows. Foreign key and `remap_domain` columns are updated with `UPDATE child JOIN _sanitize_idmap m ON m.table_name = '<domain>' AND m.old_id = child.col SET child.col = m.new_id`.
- `assignSurrogates` builds a permutation only for a table whose single-column primary key is named `id`. A primary key column with another name is a reference, not an id: today that is only `cdr_org_ingest_lease.org_id`, which is its primary key and an org reference. It is updated through the `org` map like any other `org_id`, gets no permutation of its own, and has no `AUTO_INCREMENT` to reset. The org map is a bijection, so the primary key stays unique. A fixture table whose primary key is `org_id` proves it.
- Two phases so a new id never collides with an old one that has not moved yet: phase 1 sets `id = old_id + offset` where `offset = MAX(old_id)`; phase 2 sets the final `new_id`. Every phase 1 id is greater than `MAX(old_id)`, so it cannot equal an old id that has not moved yet, and every phase 2 id (`1..N`, with `N <= MAX(old_id)`) is smaller than every phase 1 id, so phase 2 cannot collide either. Before phase 1, the run checks `2 * MAX(old_id)` against the column's maximum (`2147483647` for `int`, `4294967295` for `int unsigned`, `9223372036854775807` for `bigint`). A table that would overflow fails the run before any write.
- After phase 2, `ALTER TABLE <t> AUTO_INCREMENT = N + 1`. Smoke runs `SET SESSION information_schema_stats_expiry = 0` on its connection and then compares `INFORMATION_SCHEMA.TABLES.AUTO_INCREMENT` with `MAX(id) + 1`. MySQL 8 caches those statistics for 24 hours by default (`information_schema_stats_expiry`), so without the `SET` the check reads a stale number and fails or passes by accident. The integration test remaps a table whose largest id is not its row count and asserts the value read through that `SET`.
- `sentinel_location`: `-1` and `0` stay as they are and every other value uses the `location` map.
- `slug`: one function serves every slug column and every slug JSON path: `newSlug(domain, oldSlug) = h(24)` over `domain || 0x00 || "slug" || 0x00 || oldSlug`, where `domain` is the owning table (the column's `remap_domain`, or its own table for a column named `slug`). The column name is not an input, so a slug and every copy of it (`vcp_plan_frozen_month.unit_slug`, `member_slugs_json[]`, `working_snapshot.units[].slug`, and the other copies in Map v5 entries) get the same fake. The collision rule applies to the owning column's unique index; assignments are recorded in `_sanitize_slugmap (domain VARCHAR(64) NOT NULL, old_slug CHAR(24) NOT NULL, new_slug CHAR(24) NOT NULL, PRIMARY KEY (domain, old_slug))` (a `_sanitize_` table like the others), and a copy reads that map so a collision retry on the owner carries through. A copy whose old slug is not in the map (a dangling reference) uses the same function without a retry.
- JSON paths: `surrogate_int` paths read the `_sanitize_idmap` row for their `remap_domain`; a value with no row (a dangling id) fails the run, naming the table and path and not the value. `slug` paths are rewritten element by element as above. A value of the wrong JSON type fails the run the same way.

**Collision rule.** Applies to a `scrub_fake` or `slug` column that is in a unique index. The writer works through the table in batches of 5,000 primary keys ordered by id. For each row it computes `h` with no counter. If the result equals one already assigned in this batch or earlier in this column, or one that a `SELECT ... WHERE column IN (<batch fakes>)` finds in the table, it recomputes with `n = 1`, then `n = 2`, and so on until the value is free. The loop is bounded at 32 attempts; the 33rd throws and the run aborts. When the index has other columns (for example `org_id`, `ehr_system`), "already assigned" is judged per tuple of those other columns. Because the input is the old value and the counter is deterministic, the outcome is stable between runs. Unique-index columns are at least 16 characters (Coverage), so a collision needs a 64-bit coincidence. The integration fixture forces two source values onto the same fake with a stubbed HMAC and expects the second to use `n = 1`.

`secrets_null` writes:

- nullable column: SQL `NULL`
- `json NOT NULL`: `'{}'`
- `text` or `varchar NOT NULL` without a unique key: `''`
- `workflow_access_grant.token_hash`: D20, and `revoked_at = asOf` where `revoked_at` is null

`min_count_5_or_fake`: group by the stored value. Count `>= 5` keeps the value. A rarer value is replaced with `scrub_fake` format `opaque`. The count is the whole column on the clone.

`redact_error_line_200`: first line only. Redact an email, a URL that contains `?`, a bearer-like token (`Bearer` plus a token, or a `sk_`/`eyJ` prefix run), a run of 6 or more digits, and a GUID. If the redacted line is empty or still matches one of those, store null. Otherwise truncate to 200 characters.

`plain_path_segments`: each segment is a key matching `^[A-Za-z0-9_]+$` or an array index of decimal digits. Anything else becomes null at that segment.

`errors_summary_counts`: walk the JSON. Keys are data here (`records_seen_by_kind` is keyed by record kind, `fieldsOmitted` by field name), so every object key at every depth is validated first: a key that does not match `^[A-Za-z0-9_]{1,64}$`, or that contains a run of 6 or more consecutive digits, is removed together with its value. Then keep numbers, booleans, and null. Replace strings with null. Keep one-level objects whose values are numbers, booleans, or null. Recurse into deeper objects with the same rule so `noah_es.fieldsOmitted` number maps survive and `stopReason` does not. This is the reading of `BH-19-10` that does not drop the numeric `noah_es` block at `NoahEsHarvestService.ts:623-645`.

`open_map_scalars_or_short_codes`: keep numbers, booleans, and strings matching `^[A-Za-z0-9_.:-]{1,32}$` that contain no run of 6 or more consecutive digits (`\d{6,}`; a short code is not allowed to be an id, a phone number, or a date stamp). Null every other value, including a string that matches the pattern but contains such a run. Null nested objects.

`vcp_monthly_override_map`: keys must match `^\d{4}-\d{2}$`. Each value is an object with only `drivers` and `outputs`, either optional. `drivers` values are number or boolean. `outputs` values are number or null, and the only keys are `revenuePriv`, `revenueTpa`, `unitsPriv`, `unitsTpa`, `newBuyersPriv`, `newBuyersTpa`, `hoursAvailable` (`types.ts:14-28`). Any other key or a string value is removed. A scalar monthly value is removed. This replaces the prose at `README.md:76-78`.

`option_weights_number_map`: values must be numbers. Null anything else.

`subscales_number_map`: number values only. Allowed keys are the subscale names on the questionnaire definition linked from that response. A key that is not on the definition is removed. If the definition cannot be resolved, the subscales object becomes `{}`.

`scope_key` and JSON `scopeKey`: `org:{id}`, `org:{id}:loc:{id}`, `org:{id}:ou:{id}` using the org, location, and operating-unit maps. A non-null value that does not match aborts the run. Null stays null.

`trigger_key`: `visit:{id}` or `device:{id}` using the visit and patient-device id maps. A non-null mismatch aborts.

`idempotency_key`: replace the connection slug using `newSlug('noah_es_connection', slug)`. Leave the tenant id and the hash as they are (the tenant id is env-bound config and stays; the deferred test-refresh card handles it). A non-null value that is not the `noahEsIdempotencyKey` shape becomes `NULL` (the column is nullable). Do not leave the original slug in place.

`run_id`: when the string is a decimal integer, replace it with the new `cdr_ingestion_run.id`. Otherwise abort that run's remap.

`host_id`: codebook from `documentHostTypes.ts` or `externalCredentialHostTypes.ts`, selected by `remap_domain: document_host` or `external_credential_host` and the `host_type` column. A code the codebook does not contain aborts. A test fails if the YAML codebook diverges from those two `as const` arrays.

`audit_log.resource_id`: codebook of `resourceType:` string literals found under `apps/api/src` at implementation time, each pointed at a surrogate domain (`org`, `user`, `location`, …). `organization` uses the org id map. A runtime type that is not in the codebook still gets a new id from a reserved `audit_unlisted` domain so the production id does not pass through. Null stays null. A unit test fails when a new `resourceType:` literal in `apps/api/src` is missing from the codebook.

**Auth-domain rewrite (D21).** Entries with `rewrite: auth_domain_impersonation` change only on `auth_domain` rows whose `org_id` belongs to an `org` with `type <> 0` (Platform is code `0`, `orgTypes.ts:11-13`). The rewrite runs after the surrogate remap and before `scrub_fake`, on the same transaction. For each such row:

- `domain` becomes `h(24)` followed by `.example.com`. `h(24)` is the shared helper (Fake formats) called with `("auth_domain", "domain", oldDomain)`, so the message is `auth_domain || 0x00 || domain || 0x00 || oldDomain`. `rewriteAuthDomain.ts` does not build its own message, so `QVR-19-AC33` and `QVR-19-AC34` reproduce the Appendix A.4 literal. The result satisfies `isImpersonationOnlyAuthDomain` (`reservedAuthDomains.ts:7-10`) and fits `varchar(255)` unique (`AuthDomain.ts:27`). The collision rule applies.
- `provider_type` becomes `cognito_native`. `allow_jit_provisioning` and `email_otp_login_enabled` become `0`. These are the creation rules at `authDomainController.ts:132-166`.
- Platform-org `auth_domain` rows are untouched.

`email_org_domain` (only `user.email`): look up that user's org's `auth_domain` rows with `deactivated_at IS NULL`. Exactly one row means `u` + `h(16)` + `@` + that row's rewritten domain. Zero rows, more than one row, or a Platform-org user means `u` + `h(16)` + `@example.invalid`. A user with a null email stays null. The restored copy then works with the impersonation the API already allows in `dev` and `test` (`env.ts:122-134`), and an operator can act as any staff user. A Platform operator cannot log in this way; see Pack, "Restore", for the local-only option.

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
- A ZIP3 that is not a key in `zip3-population.json` (no ZCTA rolls up to it) stores `'000'`. Missing is treated as under 20,000, never as large.
- The under-20k literal in the test is copied from the generated table after the real extract is hashed. This plan does not name that ZIP3.

### Smoke

Fail the run, then teardown, when any of these is true:

- a non-null value in a `scrub_fake` column does not match the full regex of that entry's `fake_format` (Appendix A, A.3). Matching is anchored at both ends. A real email, phone, or MRN-like digit run fails this check because it does not match the fake shape. The check is one regex per column, over every row on the fixture and over 50 rows or the whole column on a production run
- a DOB day is not `01`, or a completed age on the as-of date is over 90, or a 90-year-old's DOB is not 1 January of the cap year
- a `postal_code` is five digits, or a ZIP3 whose census population is under 20,000 or missing is anything but `'000'`
- `state` or `country` changed (they are `keep` with no `generalize`, no `guard`, and no `rewrite`)
- `owner_active_target` disagrees with the generated expression
- a `location_id` of `-1` or `0` changed
- a sampled `keep` column that has none of `generalize`, `guard`, or `rewrite` differs from a snapshot taken before the write phases, or an inner `keep` path of a JSON parent whose other paths change differs (below)
- a guarded column violates its guard
- a non-Platform `auth_domain.domain` does not end in `.example.com`, or its `provider_type` is not `cognito_native`, or its `allow_jit_provisioning` or `email_otp_login_enabled` is not `0`
- a table's `AUTO_INCREMENT` is not `MAX(id) + 1` after remap
- the practice walk fails (below)
- `schemaCheck` fails (below)

The byte-identical sample is every unguarded, ungeneralized, unrewritten `keep` column on the fixture, and on a production run it is 50 rows per such column or the whole column when smaller. Guarded, generalized, and rewritten columns are not in that sample.

A JSON `keep` parent column is also not in the byte sample when any map entry under it (same `table`, a `path` below that column) has an action other than `keep`, or has `guard`, `generalize`, or `rewrite`. Its bytes change on purpose, so a byte comparison would fail every run. The rule is evaluated from the map, not from a typed list; on `22c57f32` it excludes `cdr_patient_measure.data`, `marketing_support_list_download_grant.member_slugs_json`, `scheduled_work_item.payload_json`, `vcp_plan_frozen_month.payload`, and `vcp_plan_revision.working_snapshot`, plus the `omitted_paths_json` parent (it carries a guard) and any other parent the v5 entries touch. For each excluded parent, smoke compares the inner paths whose entry is `keep`: it reads each one with `JSON_EXTRACT` before and after the write phases on the same sampled rows (mapped through the idmap) and requires equal values. The test is a fixture with one changed path and one unchanged path in the same document; the changed path may differ and the unchanged one may not.

**Practice walk (real data, nothing inserted).** Before the write phases, pick the org with the most `cdr_patient_measure` rows whose audiogram has at least one `tonePoints` entry and whose patient has a non-null, non-empty `given_name` (an empty name would "differ" from nothing and the check would be meaningless), and read 20 of those rows ordered by `id` (all of them when the org has fewer than 20) (id before the remap, so the pre-image is keyed by the old id and the idmap gives the new one). Hold the following in memory only, never in a log, an error message, or the audit item: for each row the list of `frequencyHz` and `levelDb` values by path, and the patient's `given_name`. After the write phases, read the same 20 rows through the idmap. Every numeric value is equal and every `given_name` differs from its pre-image. A mismatch fails smoke with a message that names the table and path, not the value. Nothing synthetic is created, so nothing synthetic can reach the pack. A source with no row that meets both conditions fails smoke with "no practice-walk row"; it is not skipped.

**Schema check (production-run substitute for an app boot).** After the write phases: `typeorm_migrations` has at least one row and its highest `timestamp` equals the clone's value before the write phases (the sanitizer did not touch it), every table the map names exists, `express_session` and `rate_limit_hit` exist, and every `delete_rows` table exists with zero rows. Any miss fails smoke. The CI round trip proves the stronger statement that the restored schema matches the code's migrations (CI section).

Smoke never prints a sampled value. The failure message carries the table, the column, and a count.

### Pack

Refuse unless smoke passed and `expert-determination.yaml` has an entry whose `map_version` **and** `map_sha256` both equal the running map's (D23). The map's hash is the SHA-256 of the bytes of `classification-map.yaml`, computed by `loadMap`. The same check runs in preflight, so a mismatch stops a run before any clone exists.

Determination file (the shape is in Appendix B; `<64 hex>` is replaced by the hash of the final map when Mark approves):

```yaml
determinations:
  - map_version: 5
    map_sha256: "<64 hex>"
    date: 2026-10-27
    determiner: Mark
    role: privacy officer
    rationale: "Identity unlink for eng/QA at map_version 5: month-capped DOB, ZIP3 with the Census floor, deterministic fakes, secrets cleared."
```

`date` is the day Mark approves the implementation pull request. The builder writes the `map_version: 5` entry once, by hand, as the last edit to `classification-map.yaml` in the pull request: it runs the determination test, which fails and prints the expected and the actual hash, and pastes the printed hash into `map_sha256` and the day it finishes into `date`. Mark checks the hash and corrects the date at review. No script writes `map_sha256`. After that, a builder who changes `classification-map.yaml` again has to repeat the paste, so the map is frozen before the entry is written. An agent edits `expert-determination.yaml` only for this one entry. A CI test fails when `classification-map.yaml` changes without a matching entry, which makes every later map edit a determination decision for Mark.

**Streaming.** The pack never lands on a disk the size of the database. `mysqldump` stdout goes through `definerStrip` (a transform stream), then gzip, then a SHA-256 tee, then a multipart upload with `@aws-sdk/lib-storage` to the distribution bucket key `packs/<runId>.sql.gz` with SSE-KMS on the central CMK. The manifest is uploaded as `packs/<runId>.manifest.json` after the stream ends. The task definition sets `ephemeral_storage` explicitly in `cluster.tf` as a fallback buffer (Appendix B gives the value).

**Dump passes.** Pass 1 (data) flags, in this order: `--single-transaction --routines --triggers --events=false --set-gtid-purged=OFF --no-tablespaces --hex-blob --default-character-set=utf8mb4 --skip-comments`, then one `--ignore-table=<db>.<table>` for each table-level `delete_rows` entry in the running map, plus one for every live table whose name starts `_sanitize_`. The ignore list is derived, never typed. For the real map after a full run it is exactly twelve names: the nine `delete_rows` tables (`assistant_oauth_grant`, `assistant_oauth_transaction`, `auth_otp_attempt`, `cohort_recompute_receipt`, `express_session`, `guest_verification_attempt`, `marketing_guest_otp_attempt`, `rate_limit_hit`, `rpt_org_cohort_recompute_lock`) plus `_sanitize_clone_watermark`, `_sanitize_idmap`, and `_sanitize_slugmap`. The sanitize audit store is DynamoDB, so it has no entry.

Pass 2 (schema of the excluded tables) uses the pass 1 flags with two changes: `--routines` is removed (pass 1 already emitted routines) and `--no-data` is added. It has no `--ignore-table` flags at all, because it dumps exactly the tables pass 1 ignores. The positional table list is only the `delete_rows` tables (never a `_sanitize_` table). `typeorm_migrations` is in pass 1. Triggers on the excluded tables were dropped before pass 1, so pass 2's `--triggers` emits none for them.

`definerStrip` removes `DEFINER=` from `CREATE` statements for triggers, procedures, functions, and views, and from `/*!50013` / `/*!50017` comments. It does not scan inside `INSERT INTO` string literals. A row whose text contains the characters `DEFINER=` is unchanged.

**Manifest.** JSON beside the pack:

- exactly these keys, as in Appendix B.3: `run_id`, `map_version`, `map_sha256`, `sanitizer_commit`, `clone_id`, `clone_kind` (`clone` or `snapshot`), `as_of`, `smoke` (always `pass` in a pack), `sha256` of the `.sql.gz` bytes
- no row counts that could be a patient census, no pepper, no endpoint hostname

**Image.** `Dockerfile` installs the MySQL 8.0 client (`mysqldump` 8.0.x). Preflight refuses unless `mysqldump --version` contains `8.0.`. The 8.0 client is required so the dump matches the Aurora 8.0 engine (`variables.tf:48-51`).

**Restore.** `restorePack` recomputes the SHA-256 and refuses before `mysql` sees the file when the digest differs. `--verify-only` checks the digest and exits without importing. It imports into whatever MySQL the operator names. Dev boxes run 8.4 (`docker-compose.test.yml:6`), so CI proves the pack restores on both 8.0 and 8.4 (CI section). Option `--dev-operator <email>` (D22): after the import, set one active Platform-org user's `email` to the given address and `cognito_sub` to `NULL`, so first sign-in links the Cognito subject (`onAuthSuccess.ts:137,262`). It refuses unless the target host is `localhost`, `127.0.0.1`, `::1`, or a Unix socket path, and refuses when no active Platform-org user exists. Non-Platform staff are reached by impersonation (Writes, "Auth-domain rewrite"). The consumer doc explains both paths.

### Audit and lock

Two DynamoDB tables, because the lock must be deletable and the audit record must not be (D25).

- **Lock table** `quiver-sanitize-lock`, key `lock_id`, TTL attribute `expires_at`. The job role may put, get, and delete. One item, `lock_id = "sanitize"`.
- **Audit table** `quiver-sanitize-audit`, key `pk`, PITR on, no TTL. Every write is a `PutItem` with `ConditionExpression attribute_not_exists(pk)`. The job role, the operator role, and the execution role have an explicit `Deny` on `UpdateItem`, `DeleteItem`, and `BatchWriteItem` (IAM shape). An audit row is therefore never edited by the pipeline. Mark's own administrator access is the only way to change one, and CloudTrail records that.

**Run item** (written once per run, including `--stop-after` runs and failed runs, from the `finally` block, with `smoke` set to `pass`, `fail`, or `not_run`): `pk` (`run#<runId>`), `run_id`, `operator_arn` (from the `start` command's container environment), `source_cluster`, `clone_id`, `clone_kind` (`clone` or `snapshot`), `as_of`, `map_version`, `map_sha256`, `sanitizer_commit`, `census_edition`, `census_sha256`, `smoke`, `json_walk_ms`, `pack_key`, `pack_sha256`, `target` (`portable_pack`). The exact attribute types are in Appendix B. No attribute holds a patient or contact email, a name, a hostname, or the pepper. `auditRow` refuses a value that contains `@` in every attribute except `operator_arn` (an Identity Center session name is the operator's work email, which is staff identity, not PHI), and refuses any value equal to the pepper.

**Fetch item** (written by `presign`): `pk` (`fetch#<runId>#<epoch seconds>`), `run_id`, `operator_arn`, `purpose`, `expires_at`. `purpose` is at most 200 characters and `purposeCheck` rejects an email address, a URL, a GUID, or a run of six or more digits. The presigned URL is never written anywhere.

The operator ARN on the run item comes from the caller of `start`. A person who can start tasks can pass any string, so a human cross-checks it against CloudTrail's `RunTask` event; the plan does not claim the item is proof.

### Deferred to follow-up card

Refreshing the secondary `quiver-test-aurora` cluster from a pack is not part of this build (D27, A24). Nothing in this plan connects to, modifies, or tests against that cluster, and `runPipeline` has no command for it. The 28 `env_bound_config` map entries stay in the map as they are. The follow-up card needs these decisions, which this plan does not make:

- A network path from the test VPC (`10.20.0.0/16`) to wherever the refresh runs, or a restore-from-pack design that needs no network path.
- A refresh role and test-environment credentials, with its own Deny on `quiver-prod-*`.
- D18: the disarm value for `noah_es_connection.operator_status` is `'revoked'` (`'disconnected'` is not in `NOAH_ES_OPERATOR_STATUSES`), with `event_subscription_id = NULL` and `event_subscription_state = 'not_registered'`.
- Blackhat's note that `auth_domain.domain` on a test copy must not point at a real production domain. This build already rewrites non-Platform domains to `*.example.com` (D21), which satisfies it for restored copies.
- The disarm list: `org_ehr_connection.auto_sync_enabled`, Noah URL columns, `marketing_support_list.webhook_url`, and `status = 'active'` on marketing lists (`MARKETING_SUPPORT_LIST_STATUSES` is `draft`, `active`, `paused`).
- Rewrite rules for `arrowaud.io` to `arwaud.com` and the `quiver-prod-` prefix to `quiver-test-` in env-bound string values.

Mark or LeBron writes that card.

### Docs

Both `infra/ops/sanitize/README.md` and `docs/dev/sanitized-data.md` get a heading `Production Protection Barriers (BH-19-13)` with the five layers: SG isolation, Secrets Manager `Deny` plus the ephemeral password, RDS `Deny` plus the tag condition, the `DescribeDBClusters` gate, and the identity probe plus the watermark. They state three things plainly: the identity probe (`@@aurora_server_id` equals the clone's instance id) is what proves the connection is the clone; the watermark only pins later phases to that connection; and `CloneGroupId` is not an independent barrier. The dev doc also states acceptable use: a pack is for the named purpose on the audit item, it is not re-shared, and it is deleted when that purpose ends (`BH-20-2`). It states that `delete_rows` tables restore as empty `CREATE TABLE` bodies so `express_session` and `rate_limit_hit` exist, and that the helper tables do not. It explains the two login paths on a restored copy: impersonation of any non-Platform staff user (D21), and `restore --dev-operator` for a local Platform operator (D22). It gives the first-run checklist from Left to a human. It points at `classification-map.yaml` instead of copying the map.

### IAM shape

Four principals: the **job role** (the ECS task role the pipeline and the reaper run as), the **task execution role** (ECS pulls the image and writes logs), the **operator role** (a human starts a run and presigns a fetch), and the **reaper schedule role** (EventBridge Scheduler starts the hourly `reap` task). Region `us-east-2` everywhere (`R8.1`). In the Terraform below, `acct` is `local.hipaa_account_id` (`infra/envs/prod/main.tf:6`) and `region` is `local.aws_region`, copied into `infra/envs/sanitize/main.tf`. The central CMK ARN is `local.central_cmk_arn`, copied from `infra/envs/prod/main.tf:11`; it is never typed anywhere else. No `Resource: "*"` (`R8.3`). One statement uses a resource pattern wider than one name and gets an `R8.7` register row in the same pull request: `rds:DescribeDBClusters` on `cluster:*` (the 15-cluster count has no filter that names a resource). It is read-only.

**Job role Allow** (each bullet is one statement):

| Statement | Actions | Resource, condition |
| --- | --- | --- |
| `RdsDescribe` | `rds:DescribeDBClusters` | `arn:aws:rds:region:acct:cluster:*` |
| `RdsDescribeInstances` | `rds:DescribeDBInstances` | `arn:aws:rds:region:acct:db:quiver-sanitize-*` |
| `RdsRestoreSource` | `rds:RestoreDBClusterToPointInTime`, `rds:RestoreDBClusterFromSnapshot` (step 4 fallback), `rds:AddTagsToResource` (the restore request carries the tags) | `cluster:quiver-prod-aurora` (source), `cluster:quiver-sanitize-*` (target), `cluster-snapshot:rds:quiver-prod-aurora-*` (fallback source), `subgrp:quiver-prod-aurora`, `cluster-pg:quiver-prod-*`, `pg:quiver-prod-*`. Condition `aws:RequestTag/quiver:sanitize-clone = "true"`. |
| `RdsCreateInstance` | `rds:CreateDBInstance`, `rds:AddTagsToResource` | `cluster:quiver-sanitize-*`, `db:quiver-sanitize-*`, `subgrp:quiver-prod-aurora`, `pg:quiver-prod-*`. Condition `aws:RequestTag/quiver:sanitize-clone = "true"`. |
| `RdsCloneModifyDelete` | `rds:ModifyDBCluster`, `rds:DeleteDBCluster`, `rds:DeleteDBInstance`, `rds:ListTagsForResource` | `cluster:quiver-sanitize-*`, `db:quiver-sanitize-*`. Condition `aws:ResourceTag/quiver:sanitize-clone = "true"`. No request-tag condition here, because these calls carry no tags and the request-tag key would make them fail. |
| `RdsDescribeSnapshots` | `rds:DescribeDBClusterSnapshots` | `cluster-snapshot:rds:quiver-prod-aurora-*`. No condition: it is a read and carries no tags. Used by the snapshot fallback (step 4). |
| `PepperSecret` | `secretsmanager:GetSecretValue` | the pepper secret ARN only |
| `SanitizeKeysDescribe` | `kms:DescribeKey` | pepper CMK ARN and audit CMK ARN |
| `PepperKeyViaSecrets` | `kms:Decrypt` | pepper CMK ARN, condition `kms:ViaService = secretsmanager.us-east-2.amazonaws.com` |
| `AuditKeyForDynamo` | `kms:Decrypt`, `kms:Encrypt`, `kms:GenerateDataKey*`, `kms:ReEncrypt*` | audit CMK ARN, condition `kms:ViaService = dynamodb.us-east-2.amazonaws.com` |
| `CentralKeyViaRdsS3` | `kms:CreateGrant`, `kms:Decrypt`, `kms:GenerateDataKey*`, `kms:ReEncrypt*`, `kms:DescribeKey` | `local.central_cmk_arn`, condition `kms:ViaService` is `rds.us-east-2.amazonaws.com` or `s3.us-east-2.amazonaws.com` (two values in one `StringEquals`), and `kms:GrantIsForAWSResource = true` on `CreateGrant`. The clone is encrypted with the source's key and the pack upload uses SSE-KMS, so both need this. There is no key-policy change, because `AllowHipaaProdWorkloads` (`infra/security-audit/main.tf:146-169`) already covers RDS and S3. There is no statement without `kms:ViaService`. |
| `LockTable` | `dynamodb:PutItem`, `dynamodb:GetItem`, `dynamodb:DeleteItem` | lock table ARN |
| `AuditAppendOnly` | `dynamodb:PutItem` | audit table ARN. The application sends `ConditionExpression attribute_not_exists(pk)` on every put, so an existing item can never be overwritten. |
| `PackUpload` | `s3:PutObject`, `s3:AbortMultipartUpload`, `s3:ListMultipartUploadParts` | `distribution bucket ARN/packs/*` |

Each of the three RDS write statements (`RdsRestoreSource`, `RdsCreateInstance`, `RdsCloneModifyDelete`) has exactly one kind of tag condition. A statement that mixed request-tag and resource-tag conditions would deny the calls that carry only one of them, which is why the single `RdsCloneLifecycle` statement is gone. The password rotation (step 6) is `rds:ModifyDBCluster` under `RdsCloneModifyDelete`, so a cluster without the tag cannot receive it even if the gate were bypassed. The dry run is where a missing resource type shows up.

**Job role Deny**, explicit:

- `secretsmanager:GetSecretValue` on `secret:quiver-prod-*` and `secret:quiver-test-*`.
- `rds:Modify*`, `rds:Delete*`, `rds:Reboot*`, `rds:Failover*`, `rds-db:connect` on `cluster:quiver-prod-*`, `db:quiver-prod-*`, `cluster:quiver-test-*`, `db:quiver-test-*`.
- `dynamodb:UpdateItem`, `dynamodb:DeleteItem`, `dynamodb:BatchWriteItem` on the audit table. The same Deny is attached to the operator role, the execution role, and the reaper schedule role.
- `ecs:RunTask`, `ecs:StartTask`, `iam:PassRole`. The task role cannot start or impersonate tasks.

**Task execution role.** The AWS-managed `AmazonECSTaskExecutionRolePolicy` actions written out (not the managed policy ARN), scoped to the sanitize ECR repository and the sanitize log group, plus `kms:Decrypt` on `local.central_cmk_arn` with `kms:ViaService = ecr.us-east-2.amazonaws.com` and `logs.us-east-2.amazonaws.com`. The ECR repository comes from `infra/modules/ecr` (`ecr.tf`, `kms_key_arn = local.central_cmk_arn`).

**Operator role** (`iam_operator.tf`). Trust: the Identity Center permission set role for the operator group in this account (no IAM user, no access key, rule 5). Allow: `ecs:RunTask` on the sanitize task definition ARN only, with `ecs:cluster` condition on the sanitize cluster; `iam:PassRole` on the job role and the execution role only, with `iam:PassedToService = ecs-tasks.amazonaws.com`; `s3:GetObject` on `distribution bucket ARN/packs/*` and `kms:Decrypt` on `local.central_cmk_arn` with `kms:ViaService = s3.us-east-2.amazonaws.com` (needed for the presigned URL to work); `dynamodb:PutItem` on the audit table, and `kms:Encrypt`, `kms:GenerateDataKey*`, `kms:Decrypt`, `kms:DescribeKey` on the audit CMK ARN with `kms:ViaService = dynamodb.us-east-2.amazonaws.com` (DynamoDB needs the key for every write; the audit CMK key policy names this role, see the key policy table). Deny: the audit-table Deny above and `rds:*` on every cluster. Engineers never hold bucket credentials: presign runs under this role, writes the fetch item, and hands out one URL (`Expires: 900`). There is no separate fetch role (A21).

**Reaper schedule role** (`reaper.tf`). The job role cannot start tasks (its Deny above), so the hourly schedule needs its own principal. Trust: `scheduler.amazonaws.com` only. Allow: `ecs:RunTask` on the sanitize task definition ARN and its `:*` revisions, with `ecs:cluster` equal to the sanitize cluster ARN; `iam:PassRole` on the job role and the execution role only, with `iam:PassedToService = ecs-tasks.amazonaws.com`. Deny: the audit-table Deny. This is the shape of `infra/modules/ecs_scheduled_precompute/main.tf:110-148` (`scheduler` role, `RunPrecomputeTask`, `PassTaskRoles`). The builder copies that shape into `reaper.tf` and does not call the module, because the module creates its own task definition (`main.tf:29`) and the sanitize task definition lives in `cluster.tf`. The schedule target overrides the container command to `reap` and passes no run id.

**Pepper secret resource policy**: `Deny` `secretsmanager:GetSecretValue` when `aws:PrincipalArn` is not the job role ARN. 

**Pepper and audit CMK key policies** (`infra/security-audit/sanitize_kms.tf`). Neither key grants `419022575367:root` (the workload account), the same as the app-fields keys (`app_fields_kms.tf:17`). Each policy has these statements, copying the shape of the app-fields keys (`app_fields_kms.tf:32-38`, `:159-165`):

| Statement | Principal | Actions | Why |
| --- | --- | --- | --- |
| `EnableIAMUserPermissions` | `arn:aws:iam::<audit_account_id>:root` (the AA-Security-Audit account, `var.audit_account_id`) | `kms:*` | Without it nobody can administer the key and a policy mistake locks it. This is the account that owns the key, not the workload account. |
| `JobRole` | the job role ARN | pepper CMK: `kms:Decrypt` with `kms:ViaService = secretsmanager.us-east-2.amazonaws.com`, and `kms:DescribeKey`. Audit CMK: `kms:DescribeKey`, and `kms:Decrypt`, `kms:Encrypt`, `kms:GenerateDataKey*`, `kms:ReEncrypt*` with `kms:ViaService = dynamodb.us-east-2.amazonaws.com` | the pipeline reads the pepper secret and writes the audit and lock items |
| `OperatorRole` (audit CMK only) | the operator role ARN | `kms:Encrypt`, `kms:GenerateDataKey*`, `kms:Decrypt`, `kms:DescribeKey` with `kms:ViaService = dynamodb.us-east-2.amazonaws.com` | the operator writes the fetch item (`PutItem` from `presign`), and DynamoDB needs the key for that write. The run item is written by the container under the job role, not by `start` (Audit and lock) |
| `ApplyRole` (audit CMK, and pepper CMK for the secret) | the roles in `var.sanitize_apply_role_arns` (the Identity Center administrator role that applies `infra/envs/sanitize`) | `kms:DescribeKey`, `kms:CreateGrant` with `kms:GrantIsForAWSResource = true` | creating a DynamoDB table or a Secrets Manager secret encrypted with a customer key calls both |

A test reads `sanitize_kms.tf` and asserts that every statement other than `EnableIAMUserPermissions` names a principal, that the audit CMK key policy names the operator role, and that no principal is `419022575367:root`.
A unit test reads the Terraform source (the `aws_iam_policy_document` blocks in `iam.tf`; `terraform show -json` needs a backend and CI has none) and asserts the prod and test Denies, the audit-table Deny, and the absence of any `kms:*` statement without a `kms:ViaService` or an explicit pepper/audit key ARN.

**What mocks cannot prove.** SDK mocks verify that the code calls the right APIs. They cannot verify that IAM allows them, that `kms:CreateGrant` works for the restore, or that RDS accepts the restore with these resource ARNs. The first run is a dry run for exactly that reason (Left to a human, item 7). If the dry run is denied on a resource type this table does not list, Mark edits the Terraform and re-runs; the builder does not guess wider permissions.

### CI

`validate` already runs `pnpm test`. Once the package is in the workspace, unit tests and the 90% unit floor run there.

Jobs in `ci-pr.yml` run on every pull request that is not plan-only (`ci-pr.yml:35,61,125,146`). There is no path filter, so a new job already runs on every migration, entity, or sanitize change. `classify-pr-paths.sh` does not change.

New job `sanitize-integration` (copy the `integration` job's `needs`, long `if` at `ci-pr.yml:61`, and guard steps):

- two services: `mysql:8.0` on host port 3306 (database `quiver_sanitize`) and `mysql:8.4` on host port 3307 (database `quiver_restore`). Root password `root`, only in the workflow env, not a secret. Database names contain neither `prod` nor `test`, and the new tests do not use the API's `integrationDbGuard`.
- install the MySQL 8.0 client (`mysql-client-8.0` from the MySQL APT repository) so `mysqldump --version` contains `8.0.`
- `pnpm --filter @quiver/sanitize test:integration`
- the schema-drift step and the round trip, below
- coverage report as an artifact (`upload-artifact` with `if: always() && !cancelled()`, matching the other jobs, `ci-pr.yml:117`)

**Schema drift caught on every PR (A25).** After the integration tests, one step runs `pnpm --filter @quiver/api migration:run` against the `mysql:8.0` service (env names as `ci-pr.yml:79-85`, database `quiver_sanitize`), then `SANITIZE_REAL_SCHEMA=1 pnpm --filter @quiver/sanitize test:integration -- realSchema` runs `coverageGate` (columns, tables, and the unique-index length rule, not the JSON walk) against the real `classification-map.yaml`. A migration that adds a column or table without a map entry fails the pull request that adds it. Today the README says that is a HIPAA failure (`README.md:50`), and nothing catches it until a production run.

**Real-schema round trip (A11, A12).** After `migration:run` and before it calls `coverageGate` or `packDump`, the `realSchema` test creates the three empty helper tables `_sanitize_clone_watermark`, `_sanitize_idmap`, and `_sanitize_slugmap` in `quiver_sanitize`, using the same DDL `runPipeline` uses (Isolate step 8, Writes). That makes both gates run against a schema that contains helper tables, so the `^_sanitize_` exclusion is exercised in the coverage gate (they are ignored) and in the dump (they are in the pass 1 ignore list). The test then also calls the real `packDump` (both passes, the real map's derived ignore list) against the migrated `quiver_sanitize` database and writes the pack and its manifest to the paths in `SANITIZE_PACK_OUT`. The tables are empty, which is enough: the point is the schema and the DDL, not the rows. Then `ci/realSchemaRoundTrip.sh` runs and does the following, in this order, with `set -euo pipefail`:

1. Verify the pack's SHA-256 with `quiver-sanitize restore --verify-only`.
2. Confirm the manifest carries `map_sha256`.
3. Restore the pack into `quiver_restore` on `mysql:8.4` (port 3307) and, in a second run, into a fresh database on `mysql:8.0`.
4. On the 8.4 database run `cd apps/api && pnpm exec typeorm -d dist/db/data-source.js migration:show` with `DB_HOST=127.0.0.1 DB_PORT=3307 DB_NAME=quiver_restore` and fail if any output line starts with `[ ]` (a pending migration). `apps/api/package.json:31-32` has `migration:run` and `migration:revert` but no `migration:show`, so the script calls the TypeORM binary directly, the same binary and data source those scripts use.
5. On both restored databases assert that each of the nine `delete_rows` tables exists with `COUNT(*) = 0`, that `express_session` and `rate_limit_hit` are among them, and that no table starting `_sanitize_` exists.

This replaces booting the API in CI, which needs session and Cognito material the job does not have (Evidence, "Login and impersonation"). Mark may add an API boot later; the plan does not.

`terraform-check` matrix `env` becomes `test`, `prod`, `sanitize`. Update the self-test expected array to `["test","prod","sanitize"]` (`classify-pr-paths.test.sh:197`). Update M14's `replace_n` counts in `classify-pr-paths-mutations.sh:238-240` in the same change (long `if` 3 to 4, `always()` 1 to 2), and add both new jobs to `classify-pr-paths-checks.sh:44` and to the job lists at `classify-pr-paths.test.sh:117,160`. These files change together, and the self-test and the mutation killers fail if one is left behind.

New job `terraform-check-security-audit`: `working-directory: infra/security-audit`, same fmt / init `-backend=false` / validate steps, same plan-only skip, `if: "${{ always() }}"` like `terraform-check` (`ci-pr.yml:146`). The self-test asserts the job's `if`, the guard step, and the working directory.

A static test reads `infra/envs/prod/aurora.tf` and fails if `allowed_security_group_ids` is not the ECS task SG line, if `deletion_protection` is not `true`, or if `instance_count` is not `2`. That is the git proof Layer 1 did not open prod.

### Tests and coverage

Unit tests mock only the AWS SDK and the MySQL driver. Integration tests use real MySQL 8.0 and `aws-sdk-client-mock` for RDS, Secrets Manager, S3, and DynamoDB. Fixtures are synthetic. No `_sandbox` and no `_localdata` (`R9.9`). Assertions use literals from this plan and Appendix A (`'{}'`, `''`, `'000'`, `1936-01-01`, `900`, the mysqldump flag string, each worked value in A.1 to A.5), not imported constants that the implementation also imports.

Reverting a phase must turn the named AC red. A test that only imports the map and checks a string it just wrote does not count (`R10.2`, `R10.4`).

## AC traceability

Entry point for pipeline rows is `runPipeline` in `infra/ops/sanitize/src/runPipeline.ts`, which `cli.ts` calls. The red condition is the edit that makes that test fail.

| Id | Proves | Entry | Assertion literals | Turns red when |
| --- | --- | --- | --- | --- |
| QVR-19-AC1 | Five barriers refuse (`BH-19-13`), each removed in turn | `runPipeline` with a fake describer and a MySQL fixture | `^quiver-sanitize-`, `DeletionProtection`, tag `quiver:sanitize-clone`, identity probe `SELECT @@aurora_server_id`; `CloneGroupId` is treated as the weak layer | a barrier check is removed or prod SG line in `aurora.tf:16` changes |
| QVR-19-AC2 | `NOT NULL` secrets (`BH-19-11`) | `runPipeline` on a fixture with the eight columns | `'{}'`, `''`, 64-hex, `revoked_at` set | a `NOT NULL` column is set to SQL `NULL` |
| QVR-19-AC3 | Practice walk on real rows | `practiceWalk` inside `runPipeline`, fixture org with 20 audiograms and a second org with 3 | the 20-audiogram org is chosen; every `frequencyHz` and `levelDb` equals the in-memory pre-image; `given_name` differs; nothing is inserted (row count of `cdr_patient_measure` unchanged); a fixture whose only audiograms belong to patients with an empty `given_name` is skipped for those rows, and a fixture with no qualifying row fails with `no practice-walk row` | scrub skips names, drops `levelDb`, or the walk inserts a synthetic org |
| QVR-19-AC4 | Map is the only policy (`BH-19-1`) | `runPipeline` twice, second with one YAML action flipped | treatment of `cdr_patient.given_name` changes only after the flip | a column name is hard-coded in a writer |
| QVR-19-AC5 | Coverage fails closed (`BH-19-2`) | `runPipeline` after `ALTER TABLE` adds `evil_col`, and after a table `_sanitize_x` and a table `sanitize_x` are created | run throws before `DELETE`/`UPDATE` on `evil_col`; `_sanitize_x` is ignored; `sanitize_x` (no leading underscore) throws | the gate logs and continues, or the ignore pattern is looser than `^_sanitize_` |
| QVR-19-AC6 | DOB, age, ZIP, state, country (`BH-19-3`) | `smokeRules` after `runPipeline` | day `01`, no age over 90, no 5-digit ZIP, state unchanged | smoke does not query those columns |
| QVR-19-AC7 | No over-scrub (`BH-19-5`, `BH-19-10`) | `smokeRules` | unguarded, ungeneralized, unrewritten `keep` bytes match the pre-image; a rare description does not; for a JSON parent with one changed path and one unchanged path, the unchanged inner path is equal through `JSON_EXTRACT` and the parent's bytes are not compared | the sample includes a `guard`, `generalize`, or `rewrite` column, or a JSON parent with changing inner paths, and expects equality |
| QVR-19-AC8 | No `SET` on generated columns (`BH-19-11`) | `runPipeline` against MySQL 8.0 | `UPDATE` text has no `owner_active_target`, `event_at`, `active_flag`, `visit_anchor_at`, `cdr_primary_ehr_id`, or `open_slot`; owner column equals remapped `target_org_id`; `location_id` `-1` and `0` remain; a fixture generated column the code has never heard of is also left out of `SET` | a generated column is added to `SET`, or generated columns are detected by name instead of `EXTRA` |
| QVR-19-AC9 | Audit run item | `auditRow` from `runPipeline` and from a `--stop-after probe` run | exactly the 17 keys in Appendix B.4; `smoke` is `pass`, `fail`, or `not_run`; `map_sha256` is 64 hex; no `@` in any attribute except `operator_arn`; the `PutItem` has `ConditionExpression` `attribute_not_exists(pk)` | the writer inserts a name or the pepper, drops a key, or omits the condition |
| QVR-19-AC10 | No product UI | repo search test in the package | no new route under `apps/api/src/routes` | a route file is added by the implementation |
| QVR-19-AC11 | Machine-readable generalize and guard | `loadMap` then `runPipeline` | `generalize: dob_month_cap90` moves a DOB; removing the field from a fixture map leaves the DOB unchanged | the transform switches on the column name |
| QVR-19-AC12 | Under-20k ZIP3 | `generalizeZip` | result `'000'` for the census literal chosen at implementation; a ZIP3 at or above 20000 stays three digits | the floor comparison is removed |
| QVR-19-AC13 | Census SHA-256 | `zip3Table` test | SHA-256 literal equals the file bytes | the JSON is edited without the test literal |
| QVR-19-AC14 | ZIP edges | `generalizeZip` | ZIP+4 `12345-6789` becomes the ZIP3 or `'000'`; `ABCDE`, country `Canada`, and `''` become null | those branches return the raw value |
| QVR-19-AC15 | Age cap | `generalizeDob` | as-of `2026-03-15`, input `1936-01-15` becomes `1936-01-01`; input `1940-06-02` becomes `1940-06-01` | the cap year is wrong |
| QVR-19-AC16 | Shift then cap (`BH-19-6`) | `generalizeDob` | as-of `2026-03-15`, input `1936-03-20` becomes `1936-01-01` | cap runs before the shift and leaves `1936-03-01` |
| QVR-19-AC17 | Teardown on failure | `runPipeline` with smoke forced to fail | describer shows the cluster gone; a second `runPipeline` completes | `finally` is removed |
| QVR-19-AC18 | Reaper and lock | `reaper` and `runLock` | a cluster tagged past TTL is deleted; a second lock put fails | the lock condition is removed |
| QVR-19-AC19 | Terraform contents | `terraform validate` on `infra/envs/sanitize` plus a unit read of the `.tf` sources | `db.r6g.large`, `instance_count` absent from Terraform (the CLI sets it), pepper CMK in `sanitize_kms.tf`; `ephemeral_storage` `size_in_gib = 50`; an `aws_ecr_repository` through `infra/modules/ecr`; a task execution role and a log group with `kms_key_id`; no `iam_fetch.tf` | the SG is added to `aurora.tf`, or the execution role is dropped |
| QVR-19-AC20 | Pepper absent (`BH-19-7`) | `runPipeline` log capture and audit item | the pepper fixture string is in none of them | the audit writer copies the secret |
| QVR-19-AC21 | Budgets | a test or review script counts lines | every new `src/**/*.ts` file ≤ 500 and every function ≤ 60 | a module is concatenated |
| QVR-19-AC22 | Audit not on the clone | `mysqldump` args and DynamoDB mock | no audit table in the dump; one PutItem | the item is inserted with SQL on the clone |
| QVR-19-AC23 | JSON walk (`BH-19-10`) | `runPipeline` | a key `data.ears[].surprise` fails before writes; a key under `data.payload` does not; a new key under `measurementConditions` is judged by the guard; the audit item carries `json_walk_ms` as a number | the walk treats `data.payload` as a missing path |
| QVR-19-AC24 | Trigger drop | `runPipeline` on MySQL | fixture `BEFORE DELETE` trigger is gone and the `delete_rows` table is empty; a schema with no triggers still finishes | `DROP TRIGGER` is issued without `IF EXISTS` and without a lookup |
| QVR-19-AC25 | Coverage floor | `vitest --coverage` | per-file lines and branches ≥ 90 | a new file has an untested branch |
| QVR-19-AC26 | Barrier docs (`BH-19-4`, `BH-19-13`) | doc test | both docs contain `Production Protection Barriers (BH-19-13)`, the five layer names (`SG isolation`, `Secrets Manager Deny`, `RDS Deny`, `DescribeDBClusters gate`, `identity probe`), and the sentence `CloneGroupId is not an independent barrier` | a layer paragraph is deleted |
| QVR-20-AC1 | Determination gate (`BH-20-1`, `BH-20-6`, D23) | `packDump` and preflight | file seed `map_version: 5`; pack throws when the determination says `4`; pack throws when `map_version` matches and `map_sha256` is one hex digit off; preflight throws before any describer call | either compare is removed |
| QVR-20-AC2 | CODEOWNERS (`BH-20-4`) | a test reads `.github/CODEOWNERS` | a line for `expert-determination.yaml` names `@mark-arrowaud` | the line is deleted |
| QVR-20-AC3 | 14-day lifecycle | a test reads `distribution.tf` | `expiration` `days = 14` | the number changes |
| QVR-20-AC4 | Bucket hygiene (`BH-20-5`) | presign unit test and a read of the bucket policy | `Expires` `900`; policy denies `aws:SecureTransport` false; public access block is all true | expiry becomes `3600` |
| QVR-20-AC5 | Restore and checksum, both engines | `restorePack` against MySQL 8.0 and 8.4 | a flipped byte refuses before import; `SELECT VERSION()` starts with `8.0` on one and `8.4` on the other, and both import | verify runs after import, or the matrix drops one engine |
| QVR-20-AC6 | FK to an excluded table, both engines | `restorePack` on the fixture, 8.0 and 8.4 | child FK to a `delete_rows` parent imports; parent has `0` rows; doc says empty DDL | the schema pass is omitted |
| QVR-20-AC7 | `DEFINER=` | `definerStrip` | DDL and `/*!50017 DEFINER=` lose `DEFINER=`; an `INSERT` value `DEFINER=` stays | the stripper is a global replace |
| QVR-20-AC8 | Dump flags and ignores (`BH-20-8`) | `mysqldumpArgs` and a real `mysqldump` | pass 1 flag string `--single-transaction --routines --triggers --events=false --set-gtid-purged=OFF --no-tablespaces --hex-blob --default-character-set=utf8mb4 --skip-comments`; pass 2 is the same minus `--routines` and minus every `--ignore-table`, plus `--no-data`, with only the `delete_rows` tables listed; the fixture ignore list is derived from the fixture map's `delete_rows` tables plus every `_sanitize_` table; `typeorm_migrations` has its rows; `express_session` exists with `0` rows | an ignore entry is dropped, pass 2 keeps `--routines`, or the schema pass is skipped |
| QVR-20-AC9 | Failure, re-run, lock | `runPipeline` | same as AC17 and AC18, and a failed pack still deletes the cluster | pack errors skip `finally` |
| QVR-20-AC10 | Package CI (`BH-20-9`) | the new workflow job | services `mysql:8.0` and `mysql:8.4`; `mysqldump` 8.0 present; coverage gate on | the job is pointed at the API MySQL service |
| QVR-20-AC11 | Manifest (`BH-20-1`) | `packDump` | manifest has exactly the nine keys of Appendix B.3 (`run_id`, `map_version`, `map_sha256`, `sanitizer_commit`, `clone_id`, `clone_kind`, `as_of`, `smoke`, `sha256`) and no others; smoke failure throws | pack runs when smoke is `fail` |
| QVR-20-AC12 | Empty session tables, both engines | `restorePack` on 8.0 and 8.4 | `express_session` and `rate_limit_hit` exist and `COUNT(*) = 0` | those names leave the schema pass |
| QVR-20-AC15 | Acceptable use (`BH-20-2`) and login paths | doc test | `sanitized-data.md` says the pack is not re-shared and is deleted when the purpose ends, and names `--dev-operator` and impersonation | a sentence is removed |
| QVR-20-AC16 | CLI only | same as AC10 | `cli.ts` exports `run`, `start`, `reap`, `restore`, `presign` and no Express import exists in the package | `express` is added |
| QVR-19-AC27 | Fake values match their format (A4) | `smokeRules` after `runPipeline`; a second run with one `scrub_fake` column left unscrubbed | every value in A.3 matches its regex; the unscrubbed `cdr_patient.email` value `jane.doe@example.org` makes smoke fail with the table and column name and not the value | smoke tests for "looks like an email" instead of the exact format |
| QVR-19-AC28 | Every `scrub_fake` entry has a format (A4) | `loadMap` on the real map | 122 `scrub_fake` entries, each with one of the 16 names; a fixture entry with `fake_format: email2` throws before any AWS call | `fake_format` becomes optional or accepts any string |
| QVR-19-AC29 | Unique-index collisions (A5) | `scrubFake` with a stubbed HMAC on MySQL 8.0, and `coverageGate` | two inputs forced to the same digest give the first value and, for the second, the digest with counter `1` (A.5); a `scrub_fake` column of length 12 in a unique index fails the gate | collisions overwrite or throw a duplicate-key error mid-run |
| QVR-19-AC30 | Surrogates are a keyed permutation (A6) | `assignSurrogates` and `applyRemap` on MySQL 8.0 | org ids `10, 20, 30` become `2, 3, 1` with the A.1 pepper; two runs with the same pepper give the same mapping; a different pepper gives a different one; the new id is not `old + constant`; `AUTO_INCREMENT` equals `MAX(id) + 1`; a column whose offset would overflow `int` throws before any write; a fixture table whose primary key is `org_id` (like `cdr_org_ingest_lease`) gets no permutation and no `AUTO_INCREMENT` statement, its `org_id` values are the `org` map's values, and the primary key stays unique | ids are assigned in source order, the idmap is held in Node memory, or a table with a non-`id` primary key is permuted on its own |
| QVR-19-AC31 | Helper tables never leave (A6, A16) | `mysqldumpArgs` and `restorePack` | the ignore list contains `_sanitize_clone_watermark`, `_sanitize_idmap`, and `_sanitize_slugmap`; a restored database has no table starting `_sanitize_` | a helper table is added without the prefix |
| QVR-19-AC32 | ZIP3 missing from the census (A7) | `generalizeZip` with the fixture census in A.2 | ZIP `12345` (ZIP3 `123` absent) becomes `'000'`; `99950` (`999`, population 12000) becomes `'000'`; `55512` (`555`, population 20000) becomes `'555'` | a missing key is treated as large |
| QVR-19-AC33 | Auth-domain rewrite (A8, D21) | `runPipeline` on a fixture with a Platform org and two customer orgs | customer domain `clinic.example.org` becomes the A.4 value; `provider_type` `cognito_native`; both flags `0`; the Platform-org domain is byte-identical; `isImpersonationOnlyAuthDomain` (imported from `@quiver/types`, the one allowed import) is true for every rewritten value | the rewrite touches Platform rows, or a flag is left on |
| QVR-19-AC34 | `email_org_domain` (A8) | `scrubFake` on MySQL 8.0 | user in an org with one active domain gets the A.4 address at that rewritten domain; zero active domains, two active domains, and a Platform user each get `@example.invalid`; a null email stays null | the lookup ignores `deactivated_at` |
| QVR-20-AC17 | Local-only dev operator (A9, D22) | `restorePack --dev-operator` | host `127.0.0.1` updates exactly one active Platform user (email set, `cognito_sub` `NULL`); host `db.internal.example` refuses before any statement runs; no active Platform user refuses | the host check is removed, or more than one user is changed |
| QVR-20-AC18 | Real-schema round trip (A11, A12) | `ci/realSchemaRoundTrip.sh` in `sanitize-integration` | after restore into 8.4, `typeorm migration:show` prints no line starting `[ ]`; the nine `delete_rows` tables exist and are empty; no `_sanitize_` table exists; the same restore works on 8.0 | the script is removed, or a migration is added that the pack cannot restore |
| QVR-19-AC35 | Schema drift caught per PR (A25) | `realSchema` integration test, after the three empty `_sanitize_` helper tables are created in `quiver_sanitize` | `coverageGate` passes on the real migrated schema against the real map, with the helper tables present and ignored; deleting one `definition_version` entry from a copy of the map makes it fail naming `rpt_org_planner_metric_snapshot.definition_version`; removing `remap_domain` from a copy's `scheduled_work_item.org_id` entry makes it fail naming that column; the pack's pass 1 ignore list contains the three helper table names | the test uses the fixture map instead of the real one, the helper tables are not created so the exclusion is never exercised, or one of the nine no-FK columns loses its `remap_domain` unnoticed |
| QVR-20-AC19 | Streaming pack (A14) | `packDump` and `uploadStream` with a stubbed `mysqldump` stream of 200 MiB | the upload receives a stream; no file larger than 1 MiB is written under `os.tmpdir()`; heap growth stays under 100 MiB; the SHA-256 equals an independent hash of the gzip bytes | the dump is written to disk before upload |
| QVR-20-AC20 | Schema pass has no routines (A13) | `mysqldumpArgs` and a restore of a fixture with one stored procedure | pass 1 args contain `--routines`; pass 2 args do not and contain `--no-data`; after restore `SHOW PROCEDURE STATUS` lists the procedure once | pass 2 keeps `--routines` |
| QVR-20-AC21 | Preflight refuses early (A15) | `preflight` and `runPipeline` with SDK mocks | `mysqldump 8.4.1` makes `runPipeline` throw with the RDS mock called `0` times; `mysqldump 8.0.39` passes; a map whose SHA-256 has no determination throws with the RDS mock called `0` times | preflight runs after the lock or the clone |
| QVR-19-AC36 | Identity probe (A18) | `runPipeline` with a mysql stub whose `@@aurora_server_id` differs from the described instance | the run throws before the watermark table is created and `finally` deletes the clone | the probe is skipped or runs after the first write |
| QVR-19-AC37 | Run id and dry run (A18, A26) | `start` and `runPipeline --stop-after probe` | `start` run ids match `^\d{8}-[0-9a-f]{8}$` and contain neither `prod` nor `test`; the dry run writes an audit item with `smoke` `not_run`, creates no `_sanitize_` table, and still deletes the clone | the run id is typed by a human, or a write phase runs on a dry run |
| QVR-19-AC38 | IAM contents (A19, A20, A21) | a unit read of `iam.tf`, `iam_operator.tf`, `reaper.tf`, `audit_table.tf`, and `infra/security-audit/sanitize_kms.tf` | the prod and test RDS Deny; the audit-table Deny on `UpdateItem`, `DeleteItem`, `BatchWriteItem` attached to the job, operator, execution, and reaper schedule roles; every `kms:` statement has `kms:ViaService` or names a sanitize key; the operator role and the reaper schedule role grant `iam:PassRole` only on the job and execution roles; the reaper schedule role trusts only `scheduler.amazonaws.com` and grants `ecs:RunTask` only on the sanitize task definition with the cluster condition; the three RDS write statements each carry one kind of tag condition; both key policies have the audit-account root `EnableIAMUserPermissions` statement and no `419022575367:root` principal; the audit CMK key policy names the operator role; no `iam_fetch.tf`; no `aws_iam_user` | a broader statement is added, or the reaper has no role of its own |
| QVR-19-AC39 | Audit append-only and fetch item (A22) | `auditRow`, `presign`, and `purposeCheck` with a DynamoDB mock | the run `PutItem` has `attribute_not_exists(pk)`; no `UpdateItem` or `DeleteItem` call is made on the audit table; a fetch purpose of 201 characters, `see jane@example.org`, `https://x.example.org`, a GUID, or `ticket 1234567` is rejected, and `QA walk of the audiology report` is accepted | the condition is removed or a purpose check is loosened |
| QVR-19-AC40 | JSON walk streams (A23) | `jsonPathWalk` on MySQL 8.0 with 20,000 rows of one repeated shape | one cursor is used (no `DISTINCT` in the query text); the set of seen paths has the fixture's path count; heap growth stays under 100 MiB | the walk loads the whole column |
| QVR-19-AC41 | The eight guards (A4, A.6) | one test file per guard module (`guardFrequency`, `guardErrorLine`, `guardPaths`, `guardErrorsSummary`, `guardOpenMap`, `guardVcpMonthly`, `guardNumberMap`), each fed the matching A.6 rows by guard name | every A.6 row's output is reproduced exactly; `option_weights_number_map` and `subscales_number_map` are both in `guardNumberMap`; a guard name in the map with no module throws in `loadMap` | a guard is implemented but one A.6 row is not tested, or an unknown guard name is accepted |
| QVR-19-AC42 | Composite remaps | `composites` on MySQL 8.0 with fixture rows for `scope_key` (`org:{id}`, `org:{id}:loc:{id}`, `org:{id}:ou:{id}`), `trigger_key` (`visit:{id}`, `device:{id}`), `idempotency_key`, `run_id`, and a `scopeKey` inside `working_snapshot` | every embedded id is the mapped id and nothing else in the string changes; a `scope_key` that matches none of the three forms aborts; a `trigger_key` mismatch aborts; an `idempotency_key` keeps its tenant id and hash and loses its original slug; a non-matching `idempotency_key` becomes `NULL`; `scope_key` and JSON `scopeKey` give the same output for the same input | a composite is left as the production string, or one mapped id uses a different domain than its table |
| QVR-19-AC43 | Codebooks for polymorphic ids | `polymorphic` on MySQL 8.0 | a `document.host_id` and an `external_credential.host_id` are mapped through the domain the `host_type` names; a `host_type` code outside the codebook aborts; `audit_log.resource_id` for a listed `resource_type` uses that type's domain; an unlisted `resource_type` gets a new id from `audit_unlisted` and the production id appears nowhere; the codebook test fails when `documentHostTypes.ts`, `externalCredentialHostTypes.ts`, or a `resourceType:` literal under `apps/api/src` is not in the YAML codebook | an unlisted type passes its production id through, or a code is added to a TypeScript array without the YAML |
| QVR-19-AC44 | Slug remap and JSON paths | `slugRemap` and `jsonPathRemap` on MySQL 8.0 against the real map's 54 slug columns and 12 JSON paths | `newSlug` of one old slug is equal in the owning column and in every copy named in Map v5 entries (`vcp_plan_frozen_month.unit_slug`, `member_slugs_json[]`, `working_snapshot.units[].slug`); a forced collision on the owner's unique index gives the owner and its copy the same retry value through `_sanitize_slugmap`; the three integer-id paths read `_sanitize_idmap`; a dangling id in a JSON path fails the run naming the table and path and not the value; no old slug appears anywhere in the restored fixture | each column gets an independent value, or a copy keeps the old slug |
| QVR-19-AC45 | Logger redaction (attack surface 12) | `log.ts` | a line for a connection URL with a password, and for an object with keys `password`, `pepper`, `authorization`, and `token`, contains `***` for each value and never the value; keys matching case-insensitively (`Authorization`) are redacted too; a key that is not on the list is printed | a key is left off the list, or the logger prints the object before redacting |
| QVR-19-AC46 | Gate before password (A18) | `runPipeline` with a describer whose clone has no `quiver:run-id` tag, and with one whose clone is correct | the first run throws before `ModifyDBCluster` is called and `finally` deletes the clone; the second run calls `ModifyDBCluster` once, after the gate | the password is rotated before the gate, or on a cluster the gate rejected |
| QVR-19-AC47 | Password wait and connect retry (A18) | `clonePassword` and the connect step with a describer stub and a mysql stub | a describer that returns `available` with `PendingModifiedValues.MasterUserPassword` set keeps polling and returns only after it is gone; 60 polls without that throws; a connect that fails with errno 1045 three times and then succeeds returns the connection; a connect that fails with any other error throws on the first attempt; seven errno 1045 failures throw; the password string appears in no log line | the waiter returns on `available` alone, the retry catches every error, or the retry is unbounded |
| QVR-20-AC22 | Derived ignore list and the real map's names (A16) | `mysqldumpArgs` with the fixture map, and a separate test on the real map | the fixture list follows the fixture map's `delete_rows` tables; the real map's list equals the nine names in Pack, in alphabetical order | the list is typed in code, or a `delete_rows` table is added without a determination |
| QVR-20-AC23 | CI scripts stay in step (A19) | `bash .github/scripts/classify-pr-paths.test.sh` | exits `0` with W45 expecting `["test","prod","sanitize"]` and the two new jobs in the job lists; the M14 mutation still kills with the new counts | a job is added to `ci-pr.yml` without the matching script edit |

`QVR-20-AC2` does not change the GitHub ruleset. The human confirmation is item 4 of "Left to a human".

## Invariants

1. No phase opens a MySQL connection until the provenance gate returns, and no write runs until the identity probe has matched `@@aurora_server_id` to the clone's instance id.
2. No `DROP TRIGGER`, `DELETE`, or `UPDATE` runs without a matching watermark row on that connection.
3. The prod Aurora security group id is not an ingress source on `sanitize_clone_sg`, and `sanitize_task_sg` is not an ingress source on the prod Aurora security group.
4. The task role's identity policy contains the prod and test RDS `Deny` and the prod and test secret `Deny`.
5. The pepper string is not an argument, a log field, an audit attribute, or a pack byte.
6. A `keep` value changes only when that entry has `generalize`, `guard`, or `rewrite`.
7. A generated column is not a `SET` target.
8. `location_id` of `-1` or `0` is the same number after remap.
9. A `delete_rows` table contributes no `INSERT` to the data dump and does contribute `CREATE TABLE` on the schema pass.
10. Every table whose name starts `_sanitize_` (`_sanitize_clone_watermark`, `_sanitize_idmap`, `_sanitize_slugmap`) contributes neither, and the ignore list and the coverage allowlist both derive from that prefix.
11. `typeorm_migrations` rows are in the data dump.
12. Pack throws when smoke is not `pass`, or when the determination's `map_version` or `map_sha256` differs from the running map's.
13. `restorePack` throws before import when the SHA-256 differs.
14. `restorePack --dev-operator` changes at most one row and only against a local host.
15. Two `runPipeline` calls cannot both hold the lock.
16. `finally` deletes the clone after success, after smoke failure, and after an exception. The reaper deletes a cluster whose TTL tag is past even if `finally` did not run.
17. The package graph has no edge to `apps/api`.
18. No sanitize role can update or delete an audit item.
19. A non-Platform `auth_domain.domain` on a pack ends in `.example.com`.
20. The pack is streamed. No file the size of the database is written.

## Attack surface (for Blackhat)

1. **Same account as prod.** The five barriers are the control. A bug that points the host at `quiver-prod-aurora` still fails the name check, the tag check, `DeletionProtection`, the secret `Deny`, the RDS `Deny`, the SG, the identity probe (`@@aurora_server_id` would be a prod instance id), and the missing watermark. The tests remove one barrier at a time. `CloneGroupId` is the weakest check because a source cluster can share a group with its clone; the plan does not count on it.
2. **`RestoreDBClusterToPointInTime` on the prod cluster** is an allow. It is not in the `Deny` list because the clone cannot be taken without it. The allow is the prod cluster ARN only, not `quiver-prod-*` as a prefix on delete or modify.
3. **Inherited master password.** The clone copies prod's password until `ModifyDBCluster`. The job never reads it. The window is closed by rotating before the first TCP connect. The waiter does not rely on `ApplyImmediately` alone: it requires `Status === 'available'` and no pending `MasterUserPassword`, and the connect retries briefly on `ER_ACCESS_DENIED_ERROR`. The first-run checklist (item 2 of Left to a human, item 7) is where Mark sees it work on real Aurora.
4. **New CMKs.** The pepper and audit keys are their own CMKs in the audit account, not the central CMK. Neither trusts the workload account root. Each has an administrator statement for the audit account root and names the job role, the operator role (audit key), and the apply roles. Data-use actions carry `kms:ViaService` (Secrets Manager for the pepper, DynamoDB for the audit key); `kms:DescribeKey` and the apply roles' `kms:CreateGrant` (with `kms:GrantIsForAWSResource`) do not. The `R8.7` exception is narrower than the app-fields one (`engineering-standards.md:336`), which has no `kms:ViaService` on its data-use actions. Here it covers only two things: `kms:DescribeKey` with no `ViaService`, and the apply roles' `kms:CreateGrant` (conditioned on `kms:GrantIsForAWSResource`, not on `ViaService`). The register row says that and does not copy the app-fields wording. Central CMK policy is not widened to DynamoDB.
5. **Distribution bucket holds a deidentified dump, not a raw clone.** `R8.2` still says sensitive buckets use the central CMK, so the bucket is SSE-KMS with that key even though Mark ruled the artifact is not ePHI. Lifecycle is 14 days. Presign is 900 seconds. Block Public Access and TLS are on.
6. **`audit_unlisted` surrogate** keeps an unknown `resource_type` from passing its production id through. It does not abort the run. Aborting would be stricter and would stop a run on one historical audit row.
7. **`errors_summary` recursion** keeps numeric nests such as `noah_es` and nulls strings. A string that is actually a patient name becomes null. A number that is a patient id would be kept. The codebook of keys is not closed. Flagged.
8. **Short-code regex** `^[A-Za-z0-9_.:-]{1,32}$` is this plan's reading of "short code strings". A longer clinical code would be nulled.
9. **Restored copies keep env-bound Noah and EHR config.** With the secondary refresh deferred (D27), a restored copy still carries the 28 `env_bound_config` values (for example Noah URLs and tenant ids) and `org_ehr_connection.auto_sync_enabled`. The pack is for a local or isolated dev box. The consumer doc says so, and the deferred card is where disarming lives. Blackhat should confirm that is acceptable for a pack handed to engineers.
10. **Identity probe depends on the gate.** The probe compares the server's own instance id with the one `DescribeDBClusters` returned. If an attacker controls both (an IAM edit), the probe passes. That is the same trust as Terraform control (item 11).
11. **Operator trust.** The human who can assume the operator role can still change Terraform later. CODEOWNERS and the ruleset confirmation are the git side of that. The task role cannot.
12. **Logs.** The CLI logger (`log.ts`) redacts the keys `password`, `pepper`, `authorization`, and `token`, and the password inside a connection URL. `QVR-19-AC45` proves it: a connection URL with a password must print `***`.
13. **No PHI in this plan's fixtures.** Dates `1936-03-20` and ZIP examples are synthetic. The census file is population by geography, not a patient table.
14. **Append-only audit has an administrator override.** The sanitize roles cannot edit or delete an audit item. Mark's administrator access can; CloudTrail and PITR are the backstop. A table resource policy would not change that.
15. **The determination hash binds map bytes, not behavior.** A code change that makes a `scrub_fake` weaker does not change the map hash. Bob and Blackhat review the code before merge; later code changes go through normal review.
16. **`--dev-operator` is a local-only account takeover by design.** It sets one Platform user's email to an address the engineer chooses and clears the Cognito subject, so anyone with the local database and a matching Cognito login becomes a local Platform operator. The host check is the control (`localhost`, `127.0.0.1`, `::1`, or a socket). A hostname that resolves to loopback is refused because the check is on the literal host string.
17. **Impersonation-only domains.** Rewriting every non-Platform `auth_domain.domain` to `*.example.com` depends on `isImpersonationAuthDomainsEnabled()` being true for the environment that runs the copy, and on `getEnvName()` defaulting to `dev` (`env.ts:122-134`). If an engineer sets `QUIVER_ENV` to anything else, impersonation-only domains are refused (`authDomainController.ts:132-166`) and non-Platform users cannot be reached. That fails closed.
18. **Keyed-permutation surrogates are not a one-way function of the id.** The pepper keys the order. Anyone with the pepper can reproduce the map. The pepper never leaves the job role, so the pack alone does not reveal the mapping.
19. **Fake formats are recognizable.** `N` + 8 hex, `192.0.2.x`, `@example.invalid`, and the rest are deliberately obvious, so a downstream user can tell a fake from a real value.

## Deploy

No `apps/api` migration and no API image change. Existing product paths are untouched because no route, guard, or client method changes. There is no feature flag to leave off.

Order:

1. Merge the implementation pull request. CI has passed `validate`, `sanitize-integration`, and both Terraform validate jobs.
2. Apply `infra/envs/sanitize` far enough to create the job role, the task execution role, the operator role, the ECR repository, the security groups, and the cluster. Do not create the pepper secret yet.
3. Apply `infra/security-audit` so the pepper and audit key policies name the job role, the operator role, and the apply roles (`var.sanitize_apply_role_arns`, set in `terraform.tfvars`), next to the audit-account root statement.
4. Apply the rest of `infra/envs/sanitize` (pepper secret, lock table, audit table, bucket, reaper and its schedule role).
5. Build and push the sanitize image to the sanitize ECR repository. Mark records the digest and pins it in the task definition (`R8.6`).
6. An operator assumes the operator role and runs `quiver-sanitize start --stop-after probe`. `start` generates the run id and asks ECS to run the Fargate task in `sanitize_task_sg`. The pipeline itself runs only as that task. Mark works through the first-run checklist (Left to a human, item 7).
7. After the checklist is true, the operator runs `quiver-sanitize start` with no `--stop-after`. The task tears the clone down. The pack lands in the bucket. Fetch uses `quiver-sanitize presign` with a named purpose written to the audit table.
8. The secondary test refresh is not in this deploy (D27).

If step 6 or 7 stops halfway, `finally` deletes the clone. If the task is killed before `finally`, the hourly reaper deletes a cluster whose `quiver:ttl` is past, and the lock item has a TTL so a later run can proceed. Prod Aurora is not modified in any step. No expand/contract migration is involved.

## Implementation done bar

This change is ops tooling.

- No new public slug in `@quiver/types`.
- No API route and no guard.
- No `packages/api-client` method. The CLI is the client.
- No product UI. Loading, empty, and error states are process exit codes and the audit item's `smoke` field.
- `docs/dev/sanitized-data.md` is the consumer doc. It is not on the operator-docs manifest (`manifest.ts:8`). `pnpm updocs` is not required.
- The audit record is the DynamoDB item in `auditRow.ts`, not `req.audit.log`. It has no PHI.
- The AC table is the test set that fails when the behavior is removed.
- What mocks and CI cannot prove (IAM, KMS grants, the password change timing, the identity probe against a real clone) is not claimed done. It is Mark's first-run checklist (Left to a human, item 7).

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
- Invent a ZIP3 population.
- Add a secondary-refresh command, role, file, or acceptance test (D27).
- Write `operator_status = 'disconnected'` anywhere, including in the follow-up (the value is `'revoked'`).
- Map a table named `migrations`.
- Write a script that computes or updates `map_sha256`.
- Add a map entry, or change an entry's action, outside the lists in Map v5 entries.
- Boot `apps/api` in CI.

## Appendix A: worked examples

Every value is made up. Tests copy these literals. A test never recomputes an expected value with the code it is testing.

The test pepper for every row below is the UTF-8 string `appendix-test-pepper`. `h(n)` and `d(k)` are defined under Fake formats.

### A.1 Surrogate permutation

Table `org`, source ids `10, 20, 30`. Sort key `HMAC-SHA256(pepper, "org" || 0x00 || decimal id)`, first 8 hex characters shown: `30` is `0790da6d`, `10` is `0dd0323a`, `20` is `c836b385`. Ascending order is `30, 10, 20`, so the new ids are:

| Old id | New id |
| --- | --- |
| 10 | 2 |
| 20 | 3 |
| 30 | 1 |

`AUTO_INCREMENT` after remap is `4`. A `slug` of `abcdefghijklmnopqrstuvwx` in `auth_domain.slug` becomes `95c405b0967757595f051ee3` (`h(24)` over the domain `auth_domain`, the literal `slug`, and the old slug). A copy of that slug in any other column or JSON path whose `remap_domain` is `auth_domain` gets the same `95c405b0967757595f051ee3`, because the column name is not an input.

### A.2 Generalize

DOB, as-of date `2026-03-15`:

| Input | Output | Why |
| --- | --- | --- |
| `1936-03-20` | `1936-01-01` | Shifts to `1936-03-01`, which is 90 completed years, then caps. |
| `1936-04-10` | `1936-04-01` | Shifts to `1936-04-01`, 89 completed years, so no cap. |
| `1936-01-15` | `1936-01-01` | Already at the cap year. |
| `1940-06-02` | `1940-06-01` | Under 90. |
| `null` | `null` | Null stays null. |

DOB, as-of date `2026-03-01`: `1936-03-01` is exactly 90 and becomes `1936-01-01`.

ZIP with the fixture census `{"100": 250000, "555": 20000, "999": 12000}` (country `US`):

| Input | Output | Why |
| --- | --- | --- |
| `10001` | `'100'` | Population 250000. |
| `10001-4321` | `'100'` | ZIP+4 uses the five-digit part. |
| `100014321` | `'100'` | Nine digits, same rule. |
| `55512` | `'555'` | Population exactly 20000 is not under 20000. |
| `99950` | `'000'` | Population 12000. |
| `12345` | `'000'` | `123` is not in the census table. |
| `ABCDE` | `null` | Not five digits. |
| `1234` | `null` | Not five digits. |
| `''` | `null` | Empty. |
| `10001` with country `Canada` | `null` | Not US (D10). |

### A.3 Fake formats

For each row the input is made up, the output is what the writer stores, and the regex is what smoke applies (anchored, full string). Digest inputs are in the third column.

| `fake_format` | Table.column and input | Output | Regex |
| --- | --- | --- | --- |
| `guid` | `user.cognito_sub` `11111111-2222-3333-4444-555555555555` | `817e1284-1002-097d-bfa5-f0a55efd3f19` | `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$` |
| `email` | `cdr_patient.email` `jane.doe@example.org` | `f3c2986e618eaa579@example.invalid` | `^f[0-9a-f]{16}@example\.invalid$` |
| `email_org_domain` | `user.email` `staff@clinic.example.org` (one active domain, rewritten per A.4) | `u5756b1181cfb688f@a32779b9e0447cc62a285fe8.example.com` | `^u[0-9a-f]{16}@([0-9a-f]{24}\.example\.com\|example\.invalid)$` |
| `phone` | `cdr_patient.phone` `555-010-0000` | `+15555557019` | `^\+1555555[0-9]{4}$` |
| `phone_ext` | `contact.phone_ext` `123` | `482` | `^[0-9]{3}$` |
| `name_part` | `cdr_patient.given_name` `Jane` | `N341ba377` | `^N[0-9a-f]{8}$` |
| `short_label` | `contact.title` `Dr` | `Scab` | `^S[0-9a-f]{3}$` |
| `name_full` | `cdr_patient.display_full_name` `Jane Doe` | `Nfabed6e0 N8cda8f80` | `^N[0-9a-f]{8} N[0-9a-f]{8}$` |
| `address` | `cdr_patient.address_line1` `12 Elm Street` | `696 Fake St 06be` | `^[0-9]{3} Fake St [0-9a-f]{4}$` |
| `city` | `cdr_patient.city` `Springfield` | `Fake City 03ed` | `^Fake City [0-9a-f]{4}$` |
| `free_text` | `cdr_visit.notes` `Patient reports ringing` | `[redacted 93307ece]` | `^\[redacted [0-9a-f]{8}\]$` |
| `ip` | `audit_log.ip_address` `203.0.113.9` | `192.0.2.241` | `^192\.0\.2\.(25[0-5]\|2[0-4][0-9]\|1[0-9]{2}\|[1-9]?[0-9])$` |
| `opaque` (column length 32 or more) | `cdr_patient.ehr_id` `EHR-1001` | `3403525beb916f758281792e63bf7343` | `^[0-9a-f]{8,32}$` |
| `opaque` (column length 16) | same input | `3403525beb916f75` | `^[0-9a-f]{8,32}$` |
| `serial` | `cdr_patient_device.serial_number` `SN-ABC-123` | `SN9177187463` | `^SN[0-9a-f]{10}$` |
| `tax_id` | `location.tax_id` `12-3456789` | `00-0005062` | `^00-000[0-9]{4}$` |
| `url` | `cdr_patient.photo_url` `https://x.example.org/p.jpg` | `https://example.invalid/5096e4680b4788e6` | `^https://example\.invalid/[0-9a-f]{16}$` |

(In the regex cells, `\|` is a literal pipe character escaped for this table; the regex has a plain `|`.)

A null input stays null for every format. An empty string stays an empty string and is not matched against the regex.

### A.4 Auth-domain rewrite

Non-Platform org `A` has one active `auth_domain` row, `clinic.example.org`, `provider_type` `oidc`, JIT `1`, email OTP `1`. After the rewrite:

| Column | Before | After |
| --- | --- | --- |
| `domain` | `clinic.example.org` | `a32779b9e0447cc62a285fe8.example.com` |
| `provider_type` | `oidc` | `cognito_native` |
| `allow_jit_provisioning` | `1` | `0` |
| `email_otp_login_enabled` | `1` | `0` |

`user.email` for org `A` users (input `staff@clinic.example.org`) becomes `u5756b1181cfb688f@a32779b9e0447cc62a285fe8.example.com`. Other users:

| Case | Output pattern |
| --- | --- |
| Org has two active `auth_domain` rows | `u` + `h(16)` + `@example.invalid` |
| Org has no active `auth_domain` row | `u` + `h(16)` + `@example.invalid` |
| Platform-org user | `u` + `h(16)` + `@example.invalid`; the Platform org's own `auth_domain` rows are untouched |
| `email` is `NULL` | `NULL` |

### A.5 Collision rule

The test replaces the digest function so that any call with three parts returns the digest of `("cdr_patient", "ehr_id", "EHR-1001")`, and any call with a counter uses the real function. `cdr_patient.ehr_id` is `varchar(32)` or longer. Two rows in one org: `EHR-1001` and `EHR-2002`.

| Row | Stored value |
| --- | --- |
| `EHR-1001` | `3403525beb916f758281792e63bf7343` |
| `EHR-2002` | `44947473929e00e40874f268faf4fc09` (the stub returns the first row's digest for the counter-less call, so the writer retries once with counter `1`) |

Without the stub, `EHR-2002` on its own starts `5af6b6a13e2b208c` and needs no retry. The test asserts the counter-`1` value above and that no second retry (counter `2`) is made.

### A.6 Guards

| Guard | Input | Output |
| --- | --- | --- |
| `min_count_5_or_fake` | value `Hearing aid fitting` appears 5 times; value `Rare note xyz` appears once | the first five rows are unchanged; the single row becomes an `opaque` fake |
| `redact_error_line_200` | `Timeout calling https://api.example.invalid/x?token=abc for jane.doe@example.org` then a newline and `stack line` | `Timeout calling [redacted] for [redacted]` |
| `redact_error_line_200` | first line empty, second line `something` | `NULL` |
| `plain_path_segments` | segment `levelDb` and segment `jane doe` | `levelDb` kept; `jane doe` becomes `null` at that segment |
| `errors_summary_counts` | `{"records_seen_by_kind":{"visit":4},"noah_es":{"stopReason":"jane doe","fieldsOmitted":{"a":2}},"retry":true}` | `{"records_seen_by_kind":{"visit":4},"noah_es":{"stopReason":null,"fieldsOmitted":{"a":2}},"retry":true}` |
| `errors_summary_counts` | `{"records_seen_by_kind":{"visit":4,"jane doe":3,"id1234567":1},"retry":true}` | `{"records_seen_by_kind":{"visit":4},"retry":true}` |
| `open_map_scalars_or_short_codes` | `{"a":1,"b":"AB_12","c":"long text with spaces","d":{"x":1}}` | `{"a":1,"b":"AB_12","c":null,"d":null}` |
| `open_map_scalars_or_short_codes` | `{"a":"AB_12","b":"ID123456","c":"x12345y"}` | `{"a":"AB_12","b":null,"c":"x12345y"}` |
| `vcp_monthly_override_map` | `{"2026-01":{"drivers":{"x":1.5,"y":true,"z":"s"},"outputs":{"revenuePriv":10,"other":3}},"bad":{}}` | `{"2026-01":{"drivers":{"x":1.5,"y":true},"outputs":{"revenuePriv":10}}}` |
| `option_weights_number_map` | `{"yes":1,"no":"x"}` | `{"yes":1,"no":null}` |
| `subscales_number_map` | `{"anxiety":3,"jane":4}` with the linked definition listing `anxiety` only | `{"anxiety":3}` |

## Appendix B: exact schemas

### B.1 Map entry

Zod-ready. `classification-map.yaml` is `{ map_version: positive integer, entries: Entry[] }`.

```ts
const Entry = z.object({
  table: z.string().min(1),
  column: z.string().min(1).optional(),
  path: z.string().min(1).optional(),
  action: z.enum(['keep', 'scrub_fake', 'structural_remap', 'secrets_null', 'non_phi', 'delete_rows']),
  semantic_role: z.enum([
    'direct_identifier', 'quasi_identifier', 'external_person_key', 'external_catalog_key',
    'quiver_surrogate', 'clinical_measurement', 'clinical_chronology', 'free_text', 'secret',
    'session_or_token', 'env_bound_config', 'already_non_phi', 'operational_metadata', 'audit_metadata',
  ]),
  identifies: z.enum([
    'patient', 'staff_user', 'contact_or_physician', 'organization', 'location',
    'patient_device', 'inventory_device', 'environment', 'none',
  ]),
  notes: z.string().min(1),
  generalize: z.enum(['dob_month_cap90', 'zip3_min_pop']).optional(),
  guard: z.enum([
    'min_count_5_or_fake', 'redact_error_line_200', 'plain_path_segments', 'errors_summary_counts',
    'open_map_scalars_or_short_codes', 'vcp_monthly_override_map', 'option_weights_number_map',
    'subscales_number_map',
  ]).optional(),
  rewrite: z.enum(['auth_domain_impersonation']).optional(),
  fake_format: z.enum([
    'guid', 'email', 'email_org_domain', 'phone', 'phone_ext', 'name_part', 'short_label', 'name_full',
    'address', 'city', 'free_text', 'ip', 'opaque', 'serial', 'tax_id', 'url',
  ]).optional(),
  remap_format: z.enum([
    'surrogate_int', 'sentinel_location', 'slug', 'scope_key', 'trigger_key', 'idempotency_key',
    'run_id', 'host_id', 'resource_id',
  ]).optional(),
  remap_domain: z.string().min(1).optional(),
}).strict()
```

Refinements, each a `loadMap` failure with the table and column named:

1. Exactly one of `column` or `path`, except a table-level `delete_rows` entry, which has neither.
2. At most one of `generalize`, `guard`, `rewrite`, and any of them only when `action` is `keep`.
3. `fake_format` present if and only if `action` is `scrub_fake`.
4. `remap_format` and `remap_domain` only when `action` is `structural_remap`.
5. No two entries share `(table, column)` or `(table, path)`.
6. Unknown keys are an error (`.strict()`).

### B.2 `expert-determination.yaml`

```ts
const Determination = z.object({
  map_version: z.number().int().positive(),
  map_sha256: z.string().regex(/^[0-9a-f]{64}$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  determiner: z.string().min(1),
  role: z.string().min(1),
  rationale: z.string().min(20),
}).strict()
// file: { determinations: Determination[] }, at least one entry
```

### B.3 Pack manifest (`packs/<runId>.manifest.json`)

```json
{
  "run_id": "20261027-3fa91c0e",
  "map_version": 5,
  "map_sha256": "<64 hex>",
  "sanitizer_commit": "<40 hex>",
  "clone_id": "quiver-sanitize-20261027-3fa91c0e",
  "clone_kind": "clone",
  "as_of": "2026-10-27T14:00:00.000Z",
  "smoke": "pass",
  "sha256": "<64 hex of the .sql.gz bytes>"
}
```

No other keys. No row counts, no pepper, no hostname.

### B.4 Audit run item (17 attributes, DynamoDB types)

| Attribute | Type | Notes |
| --- | --- | --- |
| `pk` | S | `run#<runId>` |
| `run_id` | S | `^\d{8}-[0-9a-f]{8}$` |
| `operator_arn` | S | from the `start` command |
| `source_cluster` | S | `quiver-prod-aurora` |
| `clone_id` | S | `quiver-sanitize-<runId>` |
| `clone_kind` | S | `clone` or `snapshot` |
| `as_of` | S | ISO-8601 UTC |
| `map_version` | N | |
| `map_sha256` | S | 64 hex |
| `sanitizer_commit` | S | 40 hex |
| `census_edition` | S | from `census/PROVENANCE.md` |
| `census_sha256` | S | 64 hex of `zip3-population.json` |
| `smoke` | S | `pass`, `fail`, or `not_run` |
| `json_walk_ms` | N | `0` when the walk did not run |
| `pack_key` | S or NULL | `NULL` when no pack was made |
| `pack_sha256` | S or NULL | `NULL` when no pack was made |
| `target` | S | `portable_pack` |

### B.5 Audit fetch item

| Attribute | Type | Notes |
| --- | --- | --- |
| `pk` | S | `fetch#<runId>#<epoch seconds>` |
| `run_id` | S | |
| `operator_arn` | S | |
| `purpose` | S | at most 200 characters, passes `purposeCheck` |
| `expires_at` | N | epoch seconds, `now + 900` |

### B.6 Lock item and Terraform values

Lock table `quiver-sanitize-lock`: partition key `lock_id` (S). Item: `lock_id` `sanitize`, `run_id` (S), `expires_at` (N, epoch seconds, now plus 10800, the TTL attribute). Audit table `quiver-sanitize-audit`: partition key `pk` (S), PITR on, no TTL.

Task definition: `cpu = 2048`, `memory = 8192`, `ephemeral_storage { size_in_gib = 50 }`, Fargate platform version `LATEST`, `readonlyRootFilesystem = false` (mysqldump and Node need a writable temp), log group retention 365 days (`R8`), task and execution role as in IAM shape.
