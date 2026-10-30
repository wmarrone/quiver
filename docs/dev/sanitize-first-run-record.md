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

## Sign-off

| Role            | Name | Date |
| --------------- | ---- | ---- |
| Operator        |      |      |
| Privacy officer |      |      |

A start line with no final line in the audit log means the run failed.
