# Sanitize first-run record (2026-11-01)

Copy this file to a dated record, fill it in, and have the privacy officer review it. The runbook allows no full `start` until every box below is checked. Record logical names and CloudTrail event ids only. Do not paste account ids, ARNs, key ids, hostnames, or secret values into this file.

## Run

| Field                                      | Value                                                                                        |
| ------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Date (UTC)                                 | 2026-11-01                                                                                   |
| Operator (role session name)               | mark-sanitize                                                                                |
| Image digest pinned in the task definition | sha256:4329e7f6266053e07a0d4eb0b7aa9716dd5a2cf9e9a6accfbd1b6c2f606dd10b (image tag ce19c040) |
| Run id of the `--stop-after probe` run     | 20261101-02edde27                                                                            |

## The four checks

Each check names the CloudTrail event id that shows it.

1. **Denied production write.** An attempt to modify a production cluster with the sanitize task role was refused. Event id: none. No person can assume the task role, so a live denied call was not made. **Ruling (operator and privacy officer, 2026-11-01): the IAM policy simulation below plus the passing gate, probe and coverage runs are accepted in place of a CloudTrail denial event.** See "Check 1 evidence" below.
2. **One `GetObject`.** The operator downloaded one pack object through `fetch`. Event id: \_\_\_\_
3. **One `PutObject`.** The task wrote one pack object with the central key. Event id: \_\_\_\_
4. **Probe passed.** The `--stop-after probe` run reached the identity probe and tore down the clone. The audit log shows a `run.start` line and a `run.final` line with outcome `success` and teardown `ok`. Run id: 20261101-02edde27. A `--stop-after gate` run (20261101-246b06eb) also ended `success` with teardown `ok` first, and a `--stop-after coverage` run (20261101-bb692ce3) ended `success` with teardown `ok` after the live-schema coverage gate and JSON path walk.

## Check 1 evidence (policy simulation)

Run 2026-11-01 with `aws iam simulate-principal-policy` against the sanitize task role, with `aws:RequestedRegion` set to the workload region so the organization policy evaluates correctly. The same results came from `simulate-custom-policy` on the role's inline policy alone. Without the region context value the simulator reports a blanket denial that comes from the organization policy, not from the role. Logical names only.

| Action on resource                                                                     | Decision      | Decided by             |
| -------------------------------------------------------------------------------------- | ------------- | ---------------------- |
| modify, delete, reboot, or fail over the production cluster or its instance            | explicit deny | `DenyProdTestRds`      |
| modify or delete the test cluster                                                      | explicit deny | `DenyProdTestRds`      |
| read a production or test secret                                                       | explicit deny | `DenyProdTestSecrets`  |
| connect with IAM database authentication                                               | explicit deny | `DenyIamDbAuth`        |
| delete or modify a sanitize-named cluster that carries the `quiver:sanitize-clone` tag | allowed       | `RdsCloneModifyDelete` |
| delete a sanitize-named cluster without the tag                                        | implicit deny | no allow matches       |
| read the pepper secret                                                                 | allowed       | `PepperSecret`         |

The allowed rows are the positive control: the simulation denies production specifically and still allows the role to do its own work. The gate, probe, and coverage runs each ended with outcome `success` and teardown `ok`, so the allowed paths also work against the real clone. A simulation is evidence of policy, not a CloudTrail event, and that is the ruling above.

## Evidence trail (BH121-3)

- [x] The organization trail has a data-event selector for the pack bucket (S3 object-level events, read and write).
- [x] Log-file validation is on for that trail.
- [x] Trail log retention is at least 365 days.
- [x] The audit log group retention is 365 days.

## Rows the migrations insert (BF-2)

The real-schema test seeds synthetic rows on a freshly migrated schema and empties the rows the migrations themselves insert (stub workflows, feature grants, leases), so it does not run the classification rules over them. The first full run is the first time the transforms see those rows in a real clone. Record the result.

- [ ] The first full run finished its post-sanitize checks with no failure on the rows the migrations insert.
- [ ] A spot check of the restored pack shows those rows carry no value from production that the classification map is meant to replace.

## Exceptions

- **Clone TTL extended on the first full run.** The full run was still in the remap phase after about 45 minutes, and the hourly reaper would have deleted the clone shortly after its two-hour time to live, before the dump could finish. At 6:50 PM local the operator, using the HIPAA workload admin session rather than the sanitize operator role, moved the `quiver:ttl` tag on that one clone cluster forward by two hours. No other resource was changed. The sanitize roles cannot change this tag, which is why the admin session was used. Follow-up: the surrogate and remap phases took far longer on a copy-on-write clone than the probes suggested. Make the time to live a setting, or a lease the running task renews, before the next run.

## Before the next full start (QVR-147)

The policy simulator and the organization-trail check print their own `pass` or `fail`. Nobody runs them in order to type a result into this record. The historical lease extension on this record has no CloudTrail event id yet.

- [ ] CloudTrail event id for the historical lease extension: \_\_\_\_
- [ ] Session name, time, and new TTL value of the historical lease extension: \_\_\_\_
- [ ] No log group `/aws/rds/cluster/quiver-sanitize-*` and no backup selection covers the clones: \_\_\_\_
- [ ] Sanitize infra apply that adds the reaper family has been applied. Event or apply id: \_\_\_\_

## Step 3

Step 3, QVR-151 guarded sanitize apply on d1ff1fea: 2 add / 5 change, all QVR-151 items (including the armed untagged-clone alarm, operator start/\* audit and DescribeTaskDefinition). No task definition, image or schedule change. Applied by Mark at 3:02 PM CT.

## Step 3a — deployed-release parameter

Tag `v2026.11.03.1`, commit `d1ff1fea`, release-prod run 41701215987. The plan was accepted: 10 to add, 17 to change, 7 to destroy. The release finished successfully.

## Step 3b — QVR-146 apply #1

Applied by Mark at 11:05 PM CT on 2026-11-03 from clean master `9c4f321a204b` (merge of pull request 93).

Plan and apply: 12 added, 2 changed, 0 destroyed. No change to the reaper task role and no image change. The schedule and the heartbeat alarm were not in the plan. The two updates dropped only the revision entry from the operator and reaper RunTask policies. The adds were the test repository and its lifecycle policy, both repository policies, both CI roles and their policies, and the digest guard. A follow-up plan reported no changes.

Steps 1 and 2 of the first-run order were confirmed before this apply.

The release role's `sanitize-release` inline policy is 8,790 non-whitespace characters, 1,450 under the 10,240 limit.

CloudTrail event names for Mark's SSO Terraform session, workload region, 10:57 PM through 11:11 PM CT: `CreateRepository`, `PutLifecyclePolicy`, `SetRepositoryPolicy`, `DescribeAlarms`, `DescribeClusters`, `DescribeDBClusterParameterGroups`, `DescribeDBClusterParameters`, `DescribeDBParameterGroups`, `DescribeDBParameters`, `DescribeLogGroups`, `DescribeMetricFilters`, `DescribeRepositories`, `DescribeRouteTables`, `DescribeSecret`, `DescribeSecurityGroupRules`, `DescribeSecurityGroups`, `DescribeSubnets`, `DescribeTaskDefinition`, `DescribeVpcAttribute`, `DescribeVpcs`, `GetAccelerateConfiguration`, `GetBucketAcl`, `GetBucketCors`, `GetBucketEncryption`, `GetBucketLifecycle`, `GetBucketLogging`, `GetBucketObjectLockConfiguration`, `GetBucketPolicy`, `GetBucketPublicAccessBlock`, `GetBucketReplication`, `GetBucketRequestPayment`, `GetBucketTagging`, `GetBucketVersioning`, `GetBucketWebsite`, `GetCallerIdentity`, `GetLifecyclePolicy`, `GetRepositoryPolicy`, `GetResourcePolicy`, `GetSchedule`, `ListTagsForResource`, `ListTopics`. This lookup is the workload region only, so IAM control-plane names are not in it.

`TagResource` was not called. Mark's SSO Terraform session called `ec2:DescribeRouteTables`. The release role does not need that action.

### State-bucket grant

Applied by Mark at 8:05 AM CT on 2026-11-04 from clean master `45f29675`.

Plan and apply: 0 added, 1 changed, 0 destroyed. The only change was the state bucket policy. It added the sanitize release role and removed the deleted `github-actions-pr-plan` principal. `github-actions-deploy-test` and `github-actions-deploy-prod` stayed. The management deploy-role trust was unchanged. The build role was not added.

### Production environment variables

Set by Mark at 8:08 AM CT on 2026-11-04. The phase 2 release job has no `terraform.tfvars`, so it reads these `production` environment variables. GitHub stored the names in uppercase. The values are not written here.

- `operator_trust_role_arns`: a JSON list of one role ARN, taken from the local sanitize tfvars.
- `break_glass_role_arns`: an empty JSON list.
- `ecr_applier_arn_pattern`: the pattern string from the local sanitize tfvars.

A later change to any of these is an IAM change.

### Release v2026.11.04.1

Tag `v2026.11.04.1`, commit `90fd8004`, release-prod run 41872014297. Finished green at 10:59 AM CT on 2026-11-04.

Plan and apply: 7 added, 15 changed, 7 destroyed. The seven replacements were task definitions in the API rollout. `put_deployed_release` was updated in place: `ssm:GetParameter` joined `ssm:PutParameter`, and the policy gained `ecs:DescribeServices` on the prod API service and `ecs:DescribeTaskDefinition`. `state_access` moved to `state_access[0]` with no destroy. The other IAM updates follow the new task-definition revisions. The deployed-release parameter still reads `unset`.

## Sign-off

| Role            | Name | Date |
| --------------- | ---- | ---- |
| Operator        |      |      |
| Privacy officer |      |      |

A start line with no final line in the audit log means the run failed.
