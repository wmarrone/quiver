# Sanitize first-run record (template)

Copy this file to a dated record, fill it in, and have the privacy officer review it. The runbook allows no full `start` until every box below is checked. Record logical names and CloudTrail event ids only. Do not paste account ids, ARNs, key ids, hostnames, or secret values into this file.

## Run

| Field                                      | Value |
| ------------------------------------------ | ----- |
| Date (UTC)                                 |       |
| Operator (role session name)               |       |
| Image digest pinned in the task definition |       |
| Run id of the `--stop-after probe` run     |       |

## The four checks

Each check names the CloudTrail event id that shows it.

1. **Denied production write.** An attempt to modify a production cluster with the sanitize task role was refused. Event id: \_\_\_\_
2. **One `GetObject`.** The operator downloaded one pack object through `fetch`. Event id: \_\_\_\_
3. **One `PutObject`.** The task wrote one pack object with the central key. Event id: \_\_\_\_
4. **Probe passed.** The `--stop-after probe` run reached the identity probe and tore down the clone. The audit log shows a `run.start` line and a `run.final` line with outcome `success` and teardown `ok`. Run id: \_\_\_\_

## Evidence trail (BH121-3)

- [ ] The organization trail has a data-event selector for the pack bucket (S3 object-level events, read and write).
- [ ] Log-file validation is on for that trail.
- [ ] Trail log retention is at least 365 days.
- [ ] The audit log group retention is 365 days.

## Rows the migrations insert (BF-2)

The real-schema test seeds synthetic rows on a freshly migrated schema and empties the rows the migrations themselves insert (stub workflows, feature grants, leases), so it does not run the classification rules over them. The first full run is the first time the transforms see those rows in a real clone. Record the result.

- [ ] The first full run finished its post-sanitize checks with no failure on the rows the migrations insert.
- [ ] A spot check of the restored pack shows those rows carry no value from production that the classification map is meant to replace.

## Step 3a — deployed-release parameter

Fill this in after step 3, the guarded sanitize apply, and before step 4, any release that contains the QVR-146 deployed-release writer. The release is a normal `v*` CI apply from a commit that contains QVR-151 and not that writer. There is no laptop or manual apply. The release applies with `-auto-approve`, so read the plan from the release log after the apply. Stop if the plan showed an IAM change other than `put_deployed_release` and IAM that only follows a task-definition ARN, or any new IAM resource other than the prod clone-tag Deny.

| Field                                                                                                                                  | Value |
| -------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| Tag and commit                                                                                                                         |       |
| Parameter reads `unset`                                                                                                                |       |
| Release-log plan was `put_deployed_release`, IAM that only follows a task-definition ARN, the prod clone-tag Deny, and the API rollout |       |

## Before the next full start (QVR-147)

The policy simulator and the organization-trail check print their own `pass` or `fail`. Nobody runs them by hand and types the result into this record.

- Policy simulator: `infra/ops/sanitize/scripts/policy-simulator.sh` prints `policy-simulator: pass` or `policy-simulator: fail`.
- Organization trail: `infra/ops/sanitize/scripts/org-trail-check.sh` prints `org-trail: pass` or `org-trail: fail`.
- [ ] CloudTrail event id for any historical lease extension: \_\_\_\_
- [ ] Session name, time, and new TTL value of any historical lease extension: \_\_\_\_
- [ ] No log group `/aws/rds/cluster/quiver-sanitize-*` and no backup selection covers the clones: \_\_\_\_
- [ ] Sanitize infra apply that adds the reaper family has been applied. Event or apply id: \_\_\_\_

## Timings (QVR-256)

Fill this in from the `phase_totals` on the `run.final` line of the first normal run after the QVR-256 release, then again after any change to workers or paging. Record the worker count and page size next to the table. The numbers are the evidence for the Cheap speed note in the runbook: nobody starts a table rebuild from a guess. Milliseconds and row counts only. No row values.

| Phase                                 | ms  | Rows | Note |
| ------------------------------------- | --- | ---- | ---- |
| `clone`                               |     |      |      |
| `rotate_password`                     |     |      |      |
| `connect`                             |     |      |      |
| `probe`                               |     |      |      |
| `schema`                              |     |      |      |
| `preflight`                           |     |      |      |
| `coverage`                            |     |      |      |
| `json_walk`                           |     |      |      |
| `scan`                                |     |      |      |
| `delete_rows`                         |     |      |      |
| `assign`                              |     |      |      |
| `remap`                               |     |      |      |
| `slug_remap`                          |     |      |      |
| `json_path_remap`                     |     |      |      |
| `polymorphic`                         |     |      |      |
| `composite`                           |     |      |      |
| `column_writes`                       |     |      |      |
| `json_writes`                         |     |      |      |
| `secrets_null`                        |     |      |      |
| `smoke`                               |     |      |      |
| `pack`                                |     |      |      |
| Whole run (`clone_ready_to_final_ms`) |     |      |      |

The longest phase is: \_\_\_\_

## Sign-off

| Role            | Name | Date |
| --------------- | ---- | ---- |
| Operator        |      |      |
| Privacy officer |      |      |

A start line with no final line in the audit log means the run failed.
