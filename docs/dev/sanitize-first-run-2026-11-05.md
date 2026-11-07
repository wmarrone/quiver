# Sanitize first-run record (template)

Copy this file to a dated record, fill it in, and have the privacy officer review it. The runbook allows no full `start` until every box below is checked. Record logical names and CloudTrail event ids only. Do not paste account ids, ARNs, key ids, hostnames, or secret values into this file.

## Run

| Field                                      | Value                                                                   |
| ------------------------------------------ | ----------------------------------------------------------------------- |
| Date (UTC)                                 | 2026-11-05                                                              |
| Operator (role session name)               | aa-mark-admin                                                           |
| Image digest pinned in the task definition | sha256:7d3d10ef4291d5a64b3272187156b7dbfd072ed93b37f34b9a76bb92e88448bd |
| Run id of the `--stop-after probe` run     | 20261105-63a94914                                                       |

## The four checks

Each check names the CloudTrail event id that shows it.

1. **Denied production write.** An attempt to modify a production cluster with the sanitize task role was refused. Event id: 0070a247-aa5f-4dfb-b614-698efd349c34
2. **One `GetObject`.** The operator downloaded one pack object through `fetch`. Event id: \_\_\_\_
3. **One `PutObject`.** The task wrote one pack object with the central key. Event id: \_\_\_\_
4. **Probe passed.** Run id: 20261105-63a94914. This is the first successful `--stop-after probe`. The audit log has a `run.start` line and a `run.final` line with outcome `success`, teardown `ok`, `stop_after` `probe`, and smoke `not_run`. The clone was not left available. Earlier probes stay on this record: 20261105-cd264870 was refused (no `run.start`; `run.final` outcome `failed`, teardown `none`); 20261105-4f72a4e0 wrote `run.start` and then `run.final` with outcome `failed` and teardown `ok`, and left no clone; 20261105-9193c658 failed after the tag statement dropped only its `RequestTag` condition (`run.final` outcome `failed`, teardown `ok`, no clone left).

## Evidence trail (BH121-3)

- [x] The organization trail has a data-event selector for the pack bucket (S3 object-level events, read and write).
- [x] Log-file validation is on for that trail.
- [x] Trail log retention is at least 365 days. No expiration rule.
- [x] The audit log group retention is 365 days.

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

## Sign-off

| Role            | Name | Date |
| --------------- | ---- | ---- |
| Operator        |      |      |
| Privacy officer |      |      |

A start line with no final line in the audit log means the run failed.
