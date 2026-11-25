# Sanitized data — operations

This is the one procedure for producing, fetching, and restoring a sanitized copy of production. A sanitized pack is a MySQL dump of a short-lived clone of production that has been unlinked from patients and staff, then destroyed. The pack is for a local or isolated dev machine. It is not a second production database and it is not a refresh of the test cluster. The classification rules live in `infra/ops/sanitize/classification-map.yaml`. This page does not copy them. The decision record for the shape of the pipeline is `docs/adr/0019-sanitize-pipeline-simplification.md`.

All commands below run from the repository root after the package is built:

```sh
pnpm --filter @quiver/sanitize build
```

## Who and acceptable use

Only a person holding the sanitize operator role may start a run or fetch a pack. Every fetch names a purpose, and the purpose is recorded before the download starts. A purpose is plain words: at most 200 characters, with no email address, URL, GUID, or run of six or more digits. The purpose must not name a person, because the audit log keeps it for 365 days.

A pack is for its named purpose. It is not re-shared, and it is deleted when the purpose ends. The pack bucket expires objects after 14 days, but that lifecycle is not a substitute for deleting your local copy when the purpose ends. The pack still contains environment-bound configuration such as vendor URLs, so it belongs on a local or isolated machine and never on a shared test cluster. A local pack made with `transform --local` lives only on an encrypted disk, and is never committed to a repository or shared with anyone.

## Prerequisites

Before the first apply, confirm each of these.

- You have an Identity Center session for the hipaa workload account with a permission set that can assume the sanitize operator role. There is no IAM user and no access key.
- **Organization trail data events (one-time, owned by Mark).** The organization trail must record S3 object-level read and write events for the pack bucket, with log-file validation on and a retention of at least 365 days. This is the only evidence of who read a pack object. No Terraform in this repository creates it.
- The MySQL 8.0 client is on your path, and Docker is available if you will test locally first.
- `terraform.tfvars` in `infra/envs/sanitize` is gitignored. It holds `operator_trust_role_arns` and, once Mark names them, `break_glass_role_arns`.

**No full `start` until the first-run record is complete.** Copy `docs/dev/sanitize-first-run-record.md`, run the first probe (below), and fill it in. A full `start` is allowed only when the record shows that the organization trail data-event selector exists for the pack bucket, that log-file validation is on, that retention is at least 365 days, that `policy-simulator.sh` printed `policy-simulator: pass` and `org-trail-check.sh` printed `org-trail: pass` (each exiting 0), and that the sanitize infra apply which adds the reaper family has been applied. A recorded result that did not print `pass` does not complete that step. The check is one-time, at first-run step 5, not at merge and not a step you repeat at each `start`. Until that live proof, a run id that does not match the task tag (`run_id_mismatch`) is the binding control. If the live simulator shows that `RunTask` does not honor the tag conditions, those conditions are removed and `run_id_mismatch` is the only binding control.

## Test locally first

Run the transforms on your own machine before you touch the cloud. Local mode uses the same transforms and checks as the cloud run, against a MySQL server on loopback, and writes a file pack. It builds no AWS client and uploads nothing.

**Local mode is for synthetic data only. Never load a prod copy into it.** It refuses a host that is not loopback, a pepper shorter than 32 bytes, an unset database, the application database names `quiver` and `quiver_dev`, an Aurora server, and any server that looks like RDS. Create a throwaway database first. Never point it at `quiver_dev`.

1. Start a MySQL 8.0 server in Docker and create a scratch database in it. Give the server a password through your shell, never a literal in a file.
2. Migrate the real schema into that scratch database (`pnpm --filter @quiver/api migration:run` with `DB_NAME` set to it), and seed synthetic rows.
3. Set the environment and run the transform:

```sh
export SANITIZE_DATABASE=scratch_local
export SANITIZE_DB_USER=root
read -rs SANITIZE_DB_PASSWORD && export SANITIZE_DB_PASSWORD
export SANITIZE_LOCAL_PEPPER="$(openssl rand -hex 32)"
pnpm --filter @quiver/sanitize exec node ./dist/cli.js transform --local --pack-out ./sanitize-local-out
```

`SANITIZE_DB_PASSWORD` must be non-empty. A local server with no password has to be given one first. `SANITIZE_DB_HOST` defaults to `127.0.0.1` and `SANITIZE_DB_PORT` defaults to `3306`. In local mode, `SANITIZE_MAP_PATH`, `SANITIZE_DETERMINATION_PATH`, and `SANITIZE_COMMIT` override the packaged map, the packaged determination, and the commit recorded in the manifest. Leave them unset for a normal run. The cloud run does not honor an override: it reads only the packaged map and the packaged determination, and it stops if either variable names another file. A determination row authorizes a prod-clone pack only when its signer is on the accepted list, which today holds the privacy officer alone.

The result is two files named `local-<runId>.sql.gz` and `local-<runId>.manifest.json`, in a directory only you can open. Their manifest source is `local`. A local pack is never uploaded to the pack bucket and `fetch` refuses it.

The integration suite is the second local check. It needs a throwaway MySQL 8.0 server and the migrated schema, and it refuses a non-local `DB_HOST` and the application database names:

```sh
pnpm --filter @quiver/sanitize test:integration realSchema
```

Pass the file name after the script name with no `--`. A name after `--` is forwarded with the `--` and runs the whole suite. Passing the real-schema test proves that every live column is covered by the map and that, on synthetic rows in the migrated schema, a date of birth moves to the first of its month and caps at 90, a ZIP3 below the floor is nulled, fakes match their formats, `delete_rows` tables are empty, secrets are nulled, surrogate ids change while joins still hold, non-Platform auth domains end in `.example.com`, no helper table reaches the pack, and the same pepper gives the same output while a different pepper does not. It does not prove anything about production data, about AWS permissions, or about the clone. The continuous-integration schema gate is what proves the migrated schema on every change.

## Apply once

Initialize with `terraform init -backend-config=backend.hcl` in `infra/envs/sanitize`. The state key is `envs/sanitize/terraform.tfstate` in the management state bucket. Set `operator_trust_role_arns`, and leave `break_glass_role_arns` empty, which is the expected default, unless Mark names a role. It takes exact role ARNs only and rejects any value containing `*` or `?`. Only those roles and the operator role can read a pack. Apply the directory. It creates the roles, the image repository, the security groups, the cluster, the pack bucket, the pepper secret with no value, the audit log group, and the reaper schedule. The schedule is DISABLED because no real digest is pinned yet, so this apply does not start a reaper task. It does not edit the production Aurora configuration, and the sanitize task security group is never added to the production Aurora security group. Never run an apply against production from an agent session.

After the apply, confirm the bucket policy: a read by any role other than the operator and break-glass roles is denied, an upload that names a key other than the central key is denied, and an upload that names any encryption type other than `aws:kms` is denied.

### Apply #1 (step 3b)

From a clean checkout of merged master:

1. Run `pnpm tf:sync-sanitize-digest`.
2. Set `ecr_applier_arn_pattern` in local tfvars to your permission-set pattern, with the generated suffix wildcarded.
3. `terraform plan` must show no change to the reaper task role, no image change, the schedule DISABLED, the heartbeat actions off, the two repositories, the two repository policies, the two CI roles, and the two RunTask policies losing only their revision entry.
4. Record who applied it and when in `docs/dev/sanitize-first-run-2026-11-01.md` under "Step 3b".

### ECR repository policy lockout

Sign in with the named permission set and apply. If that permission set is gone, re-create it with the same name and apply. Do not create a permission set whose name is the applier's name plus `_`. The pattern rejects that underscore, and the new set would not match. If neither is possible, open an AWS Support case. There is no account-root procedure that replaces an ECR repository policy, and the Deny applies to the account root as well. CI cannot repair it. Repository tags cannot be changed while `ecr:TagResource` is in the push Deny (`ecr_policy.tf`).

## Write the pepper out of band

The pepper is a secret and is written into the pepper secret by a person, from their own machine, once. Take the secret from the Terraform output `pepper_secret_arn` and write a value of at least 32 random bytes with `aws secretsmanager put-secret-value`, reading the value from standard input so it does not enter your shell history or a file. Do not paste the value, an ARN, or an account id into a ticket, a chat, or this page. The key is the central key, so no other stack has to be applied first. Whether the pepper ever rotates is still open in the spec documents.

## The image and the pin

Continuous integration builds the image on every push to master and on a manual `workflow_dispatch` of `sanitize-image`. The candidate is pushed untagged. The `sha-` tag is added only after the local transform check. A failed candidate stays untagged. The next `v*` tag, a hotfix included, promotes that digest and pins it. Every `v*` tag is annotated (`git tag -a`). Verify rejects a lightweight tag.

After the two sanitize CI trust policies are applied, dispatch `sanitize-image` on master once before the first `v*` tag, even when the merge push already built the image. Cut that tag only after the dispatched run is green.

The reaper schedule is DISABLED while the sentinel is pinned and is ENABLED by the first CI pin. There is no variable to set. A release that pins while a run is live hands the live clone to the new reaper's baked-in lease and hard-maximum limits, which may stop the run. Operators who need an uninterrupted run avoid cutting a release during it.

The two list values `OPERATOR_TRUST_ROLE_ARNS` and `BREAK_GLASS_ROLE_ARNS` are JSON arrays. `ECR_APPLIER_ARN_PATTERN` is one string. The pin job reads them as `TF_VAR_operator_trust_role_arns`, `TF_VAR_break_glass_role_arns`, and `TF_VAR_ecr_applier_arn_pattern`.

Step 3 is the guarded sanitize apply under Apply once. Step 3a is the release before the deployed-release writer. Step 3b is Apply #1. Step 3c is Mark's D1 pin commit, the signed bad-value addendum. Step 4 is any release that contains the QVR-146 writer, and the first one is the first pin. Step 5 is both one-time check scripts printing pass. Step 6 confirms exactly one ACTIVE revision of each family, waits out the deregister window, and confirms one reap pass. Step 7 is the first start. Steps 5 through 7 stay manual. Steps 5 and 6 are one-time.

## Step 6 and the first start

Step 6 confirms exactly one ACTIVE revision of `quiver-sanitize` and of `quiver-sanitize-reaper`, waits out the window of up to 10 minutes in which a just-deregistered revision can still start, and confirms one reap pass logged `reap pass ok`.

Step 7 is the first start. The first real run stops after the identity probe and writes nothing. Set the six start variables from the Terraform outputs. None of them is a secret. From the repository root, `pnpm --silent tf:sanitize-env` prints them as `export` lines (the command is shown below).

| Variable                   | Where it comes from                                              |
| -------------------------- | ---------------------------------------------------------------- |
| `SANITIZE_ECS_CLUSTER`     | Terraform output `cluster_arn`                                   |
| `SANITIZE_TASK_DEFINITION` | Terraform output `task_definition_family`                        |
| `SANITIZE_SUBNETS`         | Terraform output `private_subnet_ids`, joined with commas        |
| `SANITIZE_SECURITY_GROUPS` | Terraform output `task_security_group_id`                        |
| `SANITIZE_AUDIT_LOG_GROUP` | Terraform output `audit_log_group_name`                          |
| `SANITIZE_OPERATOR_ARN`    | The Identity Center session ARN of the person who starts the run |

```sh
pnpm --filter @quiver/sanitize exec node ./dist/cli.js start --stop-after probe
```

The helper reads exactly six named Terraform outputs and nothing else. It never reads the pepper and never dumps the whole output set. It needs an Identity Center profile that can read the Terraform state, and optionally the profile signed in to the operator role, from which it derives `SANITIZE_OPERATOR_ARN`:

```sh
eval "$(SANITIZE_MGMT_PROFILE=<state profile> SANITIZE_OPERATOR_PROFILE=<operator profile> pnpm --silent tf:sanitize-env)"
```

The command prints a run id. Fill in the first-run record with its four checks, in its order:

1. A deliberate attempt to modify a production cluster with the task role was denied, and the organization trail shows the denial. The person who holds the role makes that call.
2. The organization trail shows one `GetObject` on the pack bucket. This one can only be filled in after the first full run and fetch below.
3. The organization trail shows one `PutObject` on the pack bucket, also after the first full run.
4. The probe passed: the identity probe returned the clone's instance id, the run stopped at `probe`, and the audit log has a `run.start` line and a `run.final` line for the run id with outcome `success` and teardown `ok`.

The evidence-trail items in the record (selector, log-file validation, retention) are the ones that gate a full `start`. Checks 2 and 3 are filled in afterwards.

### Step 3a, before any writer release

Step 3a comes after step 3 and before step 4. Step 3 is the guarded sanitize apply under Apply once. Step 4 is any release that contains the deployed-release writer. Do this step before that release.

Cut a `v*` release from a commit that contains QVR-151 but not the QVR-146 deployed-release writer. Its normal CI apply creates the deployed-release parameter and the narrow `ssm:PutParameter` grant. There is no laptop or manual apply.

After the release, record three things in the first-run record: the tag and commit, that the parameter reads `unset`, and that the release log's Terraform plan added only the deployed-release parameter and the `put_deployed_release` role policy, plus the normal API rollout.

The release applies with `-auto-approve`, so this check is read from the release log after the apply. If the plan showed anything else, stop and raise it before any QVR-146 writer release.

Mocks and continuous integration do not prove these. Production Aurora is not modified by the apply or by a run.

## Start a run

Once the record is complete, start a full run:

```sh
pnpm --filter @quiver/sanitize exec node ./dist/cli.js start
```

`start` refuses if a run task is already running. It also compares the deployed-release parameter with the registry tags on the pinned digest, and `--stop-after` goes through that same check. There is no per-run manual check and no override. Steps 5 and 6 are one-time. A refusal prints one reason code and writes `start.check`. `start.check` is advisory. `run.check` is the record of what the task ran. `operator_arn` on that run line is the value `start` supplied. The CloudTrail `RunTask` event is the actor. A run stream whose lines carry two task ids is a decoy: the task created after the clone is not the one that owns the clone. The task refuses again if any other run task is running, or if any `quiver-sanitize-*` clone cluster still exists, and it names the cluster that blocks it. The clone lease is 30 minutes, and the running task renews it every 10 minutes. The hard cap is 24 hours from the cluster create time. There is no manual or break-glass extension of the lease. A prod-clone run also refuses until the bad-value addendum is pinned. The run restores a one-instance clone of production at the source writer's instance class, replaces its password, proves by the identity probe that it is talking to the clone and that the clone requires secure transport, sanitizes it, checks it, writes the pack to the pack bucket with the central key, and deletes the clone.

A refusal uses one of these codes. A later release that pins the same commit the API is running clears `pin_behind_api`, `pin_missing`, `pin_unresolved`, and `image_not_pinned`. `api_deploying` clears only when a later release writes `steady`. A release stuck at `deploying` does not clear itself. `deployed_unreadable` clears when the parameter matches the steady format. `lookup_failed` clears when the read succeeds. `audit_failed` clears when the start check can be written. `run_id_mismatch` and `sanitize_run_tag` clear when the task's own tags are the run id and `quiver:sanitize-run` equals `true`. `schema_mismatch` clears when the applied migrations match the image. `safe_column_unknown` clears when the live safe columns match the image's baked column list. `addendum_refused` clears when the bad-value addendum pin commit is in the image. The reaper command does not run this check. The coverage gate does not walk a `safe` table, and a change that adds no migration and no column is invisible to both checks.

Until the administrator policy is replaced, an administrator can still write the deployed-release parameter and can still write `run/*`. The narrow `ssm:PutParameter` allow on the production deploy role is the grant that remains after that replacement. That replacement is a separate change.

## Watching a run

A full run is long, and a quiet log is not by itself a failure. There is no fixed quiet threshold in this runbook, and nobody should stop a run because a number of minutes passed. Before you stop a run, make all three checks, in this order.

1. **`status`.** It reads the ECS task state, the run's `run.start` and `run.final` lines, and the latest progress line of the task's own log. It prints the run id, the task state, whether the run has started, the outcome if it has finished, and the latest phase, table, rows done, rows per second, worker number, and the age in seconds of that progress line. It prints no value from the data.

   ```sh
   pnpm --filter @quiver/sanitize exec node ./dist/cli.js status --run <run id>
   ```

2. **The task log.** The progress line is written when a table or phase moves. A large table can take a long time between lines. Read the task's own log stream in CloudWatch for the lines around the age that `status` reports. A repeating error there ends the wait; silence does not.
3. **Database metrics.** On the clone cluster, look at DML throughput, commit latency, and active statements in the RDS metrics. A clone that is writing, with commits completing and statements running, is working even when the log is quiet. A clone with no statements running and no DML while the task is still running is the case to raise with Mark.

`status` needs `SANITIZE_ECS_CLUSTER` and `SANITIZE_AUDIT_LOG_GROUP`, and the operator role session. It is read only.

To end a run on purpose, stop it:

```sh
pnpm --filter @quiver/sanitize exec node ./dist/cli.js stop --run <run id>
```

`stop` finds the task that belongs to that run id and refuses any task that does not carry the sanitize run tag. IAM refuses it as well. It writes a `stop.intent` line to the `stop/<run id>/<time>` stream of the audit log before it calls `StopTask`, and refuses to continue if that write fails. The stop reason is the fixed text `operator-stop`. After the call it writes an outcome line of `stopped` or `failed`. A stopped task writes `run.final` when it can. If its teardown did not finish, the reaper removes the clone. A `stop.intent` line followed by a `failed` outcome, or by no outcome line, means the stop may not have happened: check `status`.

## Fetch a pack

Fetch with your operator role session and a purpose in plain words. Fetch needs two more names from the Terraform outputs, and neither is a secret.

| Variable                       | Where it comes from                         |
| ------------------------------ | ------------------------------------------- |
| `SANITIZE_AUDIT_LOG_GROUP`     | Terraform output `audit_log_group_name`     |
| `SANITIZE_DISTRIBUTION_BUCKET` | Terraform output `distribution_bucket_name` |

```sh
pnpm --filter @quiver/sanitize exec node ./dist/cli.js fetch --run <run id> --purpose "<why you need it>" --out <new directory>
```

`fetch` writes the purpose record to the audit log before it reads the manifest or any other object, and refuses to continue if that write fails. It then reads the manifest and refuses any pack whose source is not `prod-clone`. Every refusal after the purpose record is written adds an outcome line of `refused` with the reason, and a failed download adds `failed`. It downloads the manifest and the pack to temporary files, checks the SHA-256 against the manifest, and moves them into the output directory only when the digest matches. It refuses to overwrite an existing file. The output directory is set to owner-only access, even when it already existed. The files are `<run id>.sql.gz` and `<run id>.manifest.json`, readable only by you. On any failure no file is left at the final path. The purpose record stays.

## Restore a pack

Set the restore variables. The database must already exist: the restore drops and recreates the pack's tables with `DROP TABLE IF EXISTS`, does not run `CREATE DATABASE`, and leaves any table that is not in the pack alone.

| Variable                 | Meaning                                                                  |
| ------------------------ | ------------------------------------------------------------------------ |
| `SANITIZE_RESTORE_HOST`  | The MySQL host to restore into                                           |
| `SANITIZE_PACK_PATH`     | The `.sql.gz` file                                                       |
| `SANITIZE_MANIFEST_PATH` | The `.manifest.json` file                                                |
| `SANITIZE_DATABASE`      | The target database, which must already exist                            |
| `SANITIZE_DB_USER`       | The MySQL user, `quiver_admin` if unset                                  |
| `SANITIZE_DB_PASSWORD`   | The MySQL password. It must be non-empty                                 |
| `SANITIZE_DB_PORT`       | The MySQL port, `3306` if unset. An empty or malformed value is an error |
| `DB_SSL_CA_PATH`         | The CA file. Required when the host is not loopback                      |

Verify the digest first. It does not touch a database:

```sh
pnpm --filter @quiver/sanitize exec node ./dist/cli.js restore --verify-only
```

Then restore:

```sh
pnpm --filter @quiver/sanitize exec node ./dist/cli.js restore
```

The restore prints `PACK SOURCE:` and the label prominently. A pack written before the label existed prints `UNLABELLED`. A restore refuses the database name `quiver`. A host that is not on this machine needs `--allow-remote-host`. A host that is not loopback also needs `DB_SSL_CA_PATH` and verifies the server's identity. A host that starts with a slash is refused. `--verify-only` checks the pack digest and does not import.

To sign in to a restored copy there are two paths, and no others. Impersonation of any non-Platform staff user works because every non-Platform auth domain is rewritten to an impersonation-only domain. For one local Platform operator, add `--dev-operator`:

```sh
pnpm --filter @quiver/sanitize exec node ./dist/cli.js restore --dev-operator <your email>
```

`--dev-operator` runs only against a local host. It takes the active Platform user with the lowest id, sets that user's email to the one you gave, clears the Cognito subject, and sets that user as an admin of the Platform org. It also points one active Platform auth domain at the email's domain with native Cognito and no identity-provider name, so sign-in uses the local API's Cognito pool. If that domain is already on the Platform org, that row is reused. If another org owns the domain, the restore stops. An email on `example.com`, including `example.com` itself, is refused. The Cognito user must already exist. The sanitizer does not create it. Running it again re-imports the pack and links the same user again. Without a value or without an `@` it stops before any connection.

## When a run fails

Read the audit log group for the run id. Every run writes a `run.start` line before it clones, and a `run.final` line when it ends, whether it succeeded, failed, or was stopped. **A start line with no final line means the run failed**, usually because the task was killed before it could write. A `run.final` line with teardown `failed` means the clone may still exist: do not start another run, wait for the reaper, which runs every 15 minutes, or ask Mark to remove it. A failed run whose `run.final.reason` is `unmapped_json_path:<table>.<path>` met a JSON path the map does not cover. The code is not limited to the walk of phi JSON columns: a safe table's identifier-shaped key that the map does not list raises it too. Classify the path in `classification-map.yaml`: a path entry under the phi column, or a `key_path_remap` entry for an identifier key inside safe JSON. Then bump `map_version` and add a determination row for it, which Mark signs (see Schema changes under Maintenance); a prod-clone run refuses an unsigned version. The reason names the first failing path only, with arrays written as `[]`. When the path is too long (the whole reason is capped at 200 characters) or is not a plain schema path, the reason is the bare `unmapped_json_path`. The stored value is never on the line. A column that drops unknown keys does not fail for those keys. `json_key_drops` on the final line is a record of that drop, not a failure. A `run.notice` line means one column had a high share of unreadable values. It does not stop the run. The final line also carries the quarantine counts and the keyed hashes, each with its table, column, and reason. When that line would pass 200 KB, the rest travel on `run.quarantine` lines on the same stream. If `start` or the task says a run is already live, wait for it to finish. If it names a clone cluster, wait for the reaper. Do not delete anything with a production or test name.

A failed pin names four states: each family's revision and digest, the schedule target and state, and whether the heartbeat actions are enabled. It also names the commit on the live image's `pinned-` tag next to this release's commit, when that tag is present. Re-run the failed pin job. A re-run is accepted when one family is already on the verified digest and the other is still on the previous real digest. Two different real digests are refused when neither of them is the verified digest. The production schema may already be at the new release while the pin is still on the previous image. A plan that is only a warning about `DescribeRouteTables` is noise from a denied call. That warning is not a failed plan, and the action is not granted. The evidence of a pin is the image attestation, the CloudTrail register of the task definitions, the schedule and alarm events, and the next `run.start`.

An API-only rollback is an annotated tag. `pnpm release` refuses an older commit by design, so the tag is created with `git tag -a` and the message contains this exact line:

```text
Sanitize-Rollback: api-only
```

While the deployed-release parameter reads `unset`, that marker cannot help. A dropped image build is recovered by a `workflow_dispatch` of `sanitize-image` on master and by tagging that HEAD. The verify error says so. Every `v*` tag needs a green `sanitize-build` on that commit.

## Delete a pack

No sanitize role can delete a pack object, and no sanitize role can shorten or delete the audit log. The pack bucket expires every object after 14 days. Delete your local copy as soon as the purpose ends: remove the `.sql.gz` and `.manifest.json` files, and drop the database you restored into. A local pack made with `transform --local` is the same: it exists only on your machine, it is never uploaded, and you delete it when you are done with it. If a pack object must disappear sooner than 14 days, that is a request to Mark, outside these roles.

## Maintenance

- **Schema changes.** The coverage gate refuses a run when a live table has no class, or when a phi table's columns disagree with the map. The coverage gate does not walk a `safe` table. A new column on a safe table stops the pack when it is absent from the image's baked column list (`safe_column_unknown`). A change that adds no migration and no column is still invisible to both checks. A column whose name looks like a person field, and is not an id, slug, or foreign key, is logged during the run and fails the continuous-integration schema check. An id, a slug, a column ending in `_id` or `_slug`, or a foreign key must be listed in `key_remap` or named in a waiver. A foreign key to a phi table, or to a table whose id is remapped, has to be in `key_remap`. A waiver is not enough for that key. Identifier-shaped keys inside safe JSON must be listed in `key_path_remap`. The sanitize unit tests read the code for each path-mapped column. A failure that says `key "<name>" has no map entry` means that field needs a path in `classification-map.yaml`. A new path-mapped column also has to be added to `PATH_MAPPED_COLUMNS`, the closed list the same tests check. An audit `resource_id` of 0 or a keep rule is left unchanged, a lookup rule rewrites it through the named table and uses a second table only when the first has no row, a `delete_rows` type and a missing parent id are cleared on a local run and on a prod clone with the count in the pack manifest up to the orphan ceiling, and any other type whose id map is empty still stops the run. A map change updates the expert determination for the current `map_version`. `transform --local` accepts a draft signer when the version and the hash match. A prod-clone run and its pack do not. Do not edit the map to get past a refusal. There is no production migration-list check before the first `start`.
- **Table class.** Every table is `safe`, `phi`, or `delete_rows`. A table is phi only when it holds data about a patient, a staff member, or another individual. Safe tables are copied as stored. They still fake listed contact and free-text columns, null listed secrets, and remap `id`, `slug`, and `*_id` so a phi table that remaps the same key still joins. Safe tables are `typeorm_migrations`, `typeorm_metadata`, `workflow_definition`, `platform_setting`, `rpt_org_planner_metric_snapshot`, `rpt_org_monthly_cohort_materialized`, `rpt_location_monthly_hours`, `vcp_plan`, `vcp_plan_unit`, `vcp_plan_revision`, `vcp_plan_frozen_month`, `vcp_plan_group`, `org`, `location`, `location_hours`, `location_tag`, `location_tag_assignment`, `location_ehr_link`, `equipment_location`, `feature_default`, `marketing_support_list_delivery`, `operating_unit_member_location`, `operating_unit_member_unit`, `ops_license_location`, `ops_license_practice`, `org_feature_grant`, `org_relationship`, `sage_export_publish`, `sage_export_publish_lease`, `vendor_contract_location`, `vendor_contract_practice`, `noah_es_authorization_request`, `equipment`, `operating_unit`, `org_operational_profile`, `rpt_provider_location_assignment`, `sage_export_allowlist_entry`, `marketing_support_list_run`, `noah_es_connection`, `vendor`, `vendor_contract`, `marketing_support_list`, and `marketing_support_list_download_grant`. A phi JSON column from Noah ES or HIMSA (`cdr_patient_measure.data`, `noah_es_event.reference_ids_json`) sets `unmapped: drop`: an unknown key is removed. The report and the log store the nearest mapped ancestor, `<other>`, and a count, with no raw key and no value, at most 20 entries per column. Past that cap, the rest of the counts are added to `<column>.<other>`. An unknown key at the top of the column uses that same path, so the overflow and a top-level unknown key are one row. `scheduled_work_item.result_counts` is a whole column with the numeric guard. `workflow_response.scoring_provenance` is a whole column copied as stored: there is no guard and no key walk, so a string field in that array is kept, and the code key check does not cover it. `cdr_source_capture.omitted_paths_json` stays on its column guard, which nulls a segment that is not a plain key or an array index, including a GUID or an email. JSON that Quiver writes stays fail-closed, with one exception: `scheduled_work_item.payload_json` is `json_walk: ignore`. The sanitizer copies that whole column as stored and does not walk its keys, so visit-date, precompute, cohort-recompute, and NOAH-drain payloads pass through unchanged, and location slugs inside it are not remapped. Only that one column may carry the setting; the loader rejects it anywhere else, and rejects path children or `unmapped` on it.
- **Closed numeric objects.** A JSON object that holds only counts and amounts can be one path with `shape: numeric_object`. Each child must be a finite number or an array of finite numbers. A non-numeric child is dropped and counted. A child that is not a number, such as a list of calendar month labels, stays its own path entry. The rule covers that one object and nothing outside it.
- **A new image.** Master builds it. The next `v*` tag pins the digest. Do not build or push this image from a laptop.
- **The reaper.** A schedule runs the `reap` command every 15 minutes on its own task definition and task role. It does not run the pin check. It deletes only clusters whose name begins `quiver-sanitize-`, which carry the sanitize tag with the value `true`, and which the lease rules say are finished. A `quiver-sanitize-*` cluster whose `quiver:sanitize-clone` tag is absent, or any value other than `true`, raises the untagged-clone alarm. IAM cannot delete that cluster. A person deletes it. The reaper writes `reap.delete`, `reap.skip`, and `task-stop` on a `reap/` stream only. A pass logs `reap pass ok`. A missing heartbeat over about three intervals raises the on-call alarm. Changing that interval is a Terraform change: edit the schedule and apply `infra/envs/sanitize`.
- **The scope report.** The pack contains `edge-case-report.json` beside `dump.sql`. The report lists table, column, reason code, action, and counts. It cannot show the stored value, the original id, or the hash. The keyed hashes travel in the manifest and in `run.final`, each with its table, column, and reason. When that line would pass 200 KB, the rest travel on `run.quarantine` lines on the same stream. Reason codes are `dob_unreadable`, `dob_year_out_of_range`, `datetime_unreadable`, and `json_value_unreadable`. An operator who has the pepper finds the production row by recomputing HMAC-SHA256 of the pepper over the four parts `quarantine`, the table, the column, and a candidate id, joined by a NUL byte, and comparing that digest to a hash in the manifest or in `run.final`. After a fetch, `restore --print-report` writes `edge-case-report.json` to standard output. It needs `SANITIZE_PACK_PATH` and `SANITIZE_MANIFEST_PATH` and does not import the pack.
- **Cheap speed.** The unused surrogate index is gone. Surrogate loads set `unique_checks` off and then scan for a duplicate surrogate. `TRUNCATE` was not adopted. Writes go in pages of primary keys, and the set-based statements (one `UPDATE` or `INSERT ... SELECT` over a helper table instead of a row loop) replace the per-row loops. The remap updates every foreign-key column of a table in one statement. Up to four tables are written at once, each on its own connection and its own transaction, and the pack is byte-identical to the serial one. Each run record carries the timings per phase. Rebuilding the largest tables is not done: it waits for a normal run's timings to show that the writes are still the longest phase. Do not start that work from a guess.

### Image build

Continuous integration builds with buildx for `linux/amd64` and pushes an immutable digest. The `sha-` tag is added only after the local check. Do not move a tag that a task definition already runs.

### Operator trust

`operator_trust_role_arns` takes the full Identity Center role ARN of the permission set, not a short name.

### Staged start

The first run used `--stop-after gate`, then `--stop-after probe`, then `--stop-after coverage`, then `--stop-after preflight`, before a full start. That sequence is a lesson from that run. It is not a step in a later run. A prod-clone preflight refuses while the bad-value addendum pin is empty.

### Image tags

The pin job adds the release tag and the `pinned-` tag on the prod repository. Both are immutable. A moved tag does not change a task that is already pinned to a digest. Do not push this image from a laptop.

- **Census input.** The ZIP3 floor uses the census file in the package. A new edition changes the determination and needs the same re-signing as a map change.
