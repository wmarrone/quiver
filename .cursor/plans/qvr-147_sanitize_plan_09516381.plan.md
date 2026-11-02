---
name: QVR-147 sanitize plan
overview: "Build plan for QVR-147: bad-value quarantine and a pack scope report, a renewable clone lease with a separate reaper role, a short-lived clone that copies only the source size, then the in-scope speed work. Written against the card description as updated 2026-11-02 10:45 AM CT, which already folds in Bob's and Blackhat's round 3 and Blackhat's 10:41 AM ruling on a missing task. Blanking merges only after the addendum (D1); the lease and clone shape do not wait on it. Release and apply order is coupled to QVR-146 and QVR-151 (see Cross-card contracts)."
todos:
  - id: coordinate
    content: Before PR 1 starts, put the two-task-definition impact and the R9.5 test-file names in front of QVR-146 (Mark or LeBron carries it; agents do not post)
    status: pending
  - id: lease-reaper
    content: Lease renewal, pinned delete reasons, separate reaper task role and family, StopTask, audit stream, alarms with a heartbeat (can merge before D1)
    status: pending
  - id: clone-shape
    content: Source instance class, short-lived settings on the restore call itself, provenance read-back, delete backups (can merge before D1)
    status: pending
  - id: speed-cheap
    content: Visibility, autocommit, parameter groups set on create, index, unique_checks; TRUNCATE only if safe (can merge before D1)
    status: pending
  - id: bad-values
    content: Value scan, quarantine, scope report, report in the pack, fetch delivery (separate PR; merge only after Mark signs D1)
    status: pending
  - id: speed-rebuild
    content: Rebuild and parallelism, second review checkpoint, only after a timing run from the visibility slice
    status: pending
  - id: docs-tests
    content: Each PR updates the docs and tests for the behavior it changes, including ADR 0019, the runbook, the first-run record, and pnpm updocs
    status: pending
isProject: false
---

# QVR-147 build plan

## Where the card stands

[QVR-147](https://linear.app/arrow-audiology/issue/QVR-147/sanitize-pipeline-speed-as-prod-grows-clone-lifetime-and-bad-values) is **Specifying Requirements**, assigned to Mark, labels `human:plan` and `human:dev`. The description was updated at 10:45 AM CT. It now carries Bob's round 3 confirm (comment `923858da`, OK with fold-ins), Blackhat's round 3 (comment `9b6b35d8`, BH147S3-1 through BH147S3-13, folded as ACs 24–31), and Blackhat's 10:41 AM ruling that a missing or unmatched task is deleted as `task-missing` at an age floor of Lmax + G. **The card and this plan therefore agree; the plan no longer overrides it.** The deliberate differences are listed in the next section so reviewers can accept or reject each one.

Related cards:

- [QVR-146](https://linear.app/arrow-audiology/issue/QVR-146) is in **Planning the Build**. It builds, promotes and pins the sanitize image from CI, and it owns the promote gate. It constrains this plan (see Cross-card contracts).
- [QVR-151](https://linear.app/arrow-audiology/issue/QVR-151) is in **Specifying Requirements**. It adds the `start` pin-catch-up check and edits the same `start.ts` and `runPipeline.ts`. Mark builds both.
- QVR-150 (image digest in `run.start`) is an Idea and blocks nothing here.

The research brief is PR #80 (`docs/research/QVR-147.md`); it is not in the working tree. The card's line numbers are against `ce19c040`. This branch (`feature/deident-data-rollup`) is eight commits past that, so this plan names files and functions, not lines. This session does not move the card. Infra apply stays a human apply from a clean `origin/master` checkout.

## Where this plan differs from the card

Each of these is deliberate. A reviewer who disagrees changes this section, not the build.

1. **Hashes stay out of the manifest.** The card allows the per-row keyed hashes on the "operator-facing manifest". [fetchPack](infra/ops/sanitize/src/fetch/fetchPack.ts) writes the manifest into the same directory as the dump, so the manifest travels with the pack. Hashes go in `run.final` only. Per-column counts and reason codes still go in the manifest (AC 3, AC 15); only hashes stay out.
2. **The restore call sets backup retention itself.** The card says the restore API cannot set retention, so a `ModifyDBCluster` follows. The current RDS API reference lists `BackupRetentionPeriod` (1–35, default "uses existing setting") on `RestoreDBClusterToPointInTime` for Aurora, and the installed SDK (`@aws-sdk/client-rds` 3.1154.0) types it. Passing `1` on the restore removes a window where the clone holds the source's retention and removes a failure path. The provenance read-back stays.
3. **The reaper writes only `reap/*` audit streams, not `run/*`.** ADR 0019 says only the task role writes `run/*`, so the operator cannot forge a run record. The card's F3 gives the reaper `run/*` and `reap/*`. `run/*` would let the reaper write a line shaped like a `run.final`. Every reaper line carries the run id, so nothing is lost.
4. **Lease renewal tags the cluster only.** The reaper reads only the cluster's `TagList` (`reaper.ts`), so renewing the instance tag renews nothing and widens the IAM statement.
5. **"An earlier pass also missed it" is met inside one pass** (Lease and reaper, rule 6). The reaper is stateless and may not tag, so a cross-pass memory has no home. This is the one interpretation that needs Blackhat's explicit yes.
6. **Provenance also asserts the clone's exact tag-key set.** It turns the card's "the plan confirms the restore does not copy source tags" (BH147S3-12) into a mechanical check that fails closed.

## Review and merge split

D1 blocks blanking only. The lease, the reaper role, and clone shape contain no blanking, so they can merge while the addendum is unsigned. Rebuild and parallelism are a second review checkpoint: they wait until the visibility slice has a timing run, because that is the change that can pack a leftover unscrubbed table.

- **PR 1 — lease and reaper.** Renewal, delete reasons, reaper task role and family, StopTask, audit stream, alarms, the `start` task tags.
- **PR 2 — clone shape.** Source instance class, short-lived settings on the restore, provenance read-back, delete with backups removed.
- **PR 3 — cheap speed.** Visibility, autocommit per table, sanitize parameter groups set on the create calls, drop the unused id-map index, `unique_checks` if used. `TRUNCATE` only under the condition in Speed work.
- **PR 4 — bad values.** Value scan, quarantine, scope report, report in the pack, fetch delivery. Written whenever, merged only after Mark signs D1. No agent signs it.
- **PR 5 — rebuild and parallelism.** Starts only after PR 3's timing numbers exist, and only after Bob and Blackhat review that slice.

This work lives in `infra/ops/sanitize` and `infra/envs/sanitize`, not the product API. The done bar here is: behavior matches the acceptance criteria, PHI stays out of logs and audit `details`, operator docs and ADR 0019 are updated, and `pnpm updocs` is run for [docs/sanitized-data-operations.md](docs/sanitized-data-operations.md). Branch coverage must stay at the package threshold (90%, `vitest.config.ts`).

### Apply order and release coupling

Merging is not shipping. Three things decide when a merged change is live.

- **A human applies `infra/envs/sanitize`.** Apply each infra-touching PR from a clean `origin/master` checkout, immediately after merge and before the next `v*` tag. Once QVR-146 lands, its guarded pin plan will contain any merged-but-unapplied change, the plan guard will reject it, the pin will not move, and `start` will refuse (QVR-151). Before QVR-146 lands this is only hygiene.
- **Additive first, removals after the pin.** An old image keeps running until the release pins the new one. In PR 1 and PR 3, apply the additions (reaper role and family, new tag statements, operator task tagging, sanitize parameter groups and their grants) before the release that carries the code. Apply the removals (the `quiver-prod-*` parameter-group grants, the old tag statement) only after that release is pinned. The old image passes the prod parameter groups and would fail closed on a missing grant. The old image's `reap` works under the reaper role, because it only describes, lists tags and deletes.
- **IAM cannot be fully proven offline.** The policy simulator does not model create-time authorization, so the tag-on-create condition is only proven by a real create. After each apply, the first check is `start --stop-after gate`, then `probe`, then `coverage`, then the first full run. Each infra change must be separately revertible.

D1 is on the release critical path, not only the merge path. QVR-146 R9.5 refuses to push or promote an image unless the bad-value tests pass on the same commit, and fails closed if the files are missing. Those tests need the blanking code. Once QVR-146 is in place, no image carrying PR 1–3 ships until PR 4 merges, and PR 4 waits on Mark's signature.

## Cross-card contracts

### QVR-146 (CI build, promote and pin)

- **A second task definition breaks the pin plan unless QVR-146 covers it.** QVR-146 R4.2 lets the guarded pin apply change only `aws_ecs_task_definition.sanitize` (image only) and the schedule's target ARN. R6.3 limits `iam:PassRole` to the job and execution roles. A reaper task definition with its own task role fails the guard and cannot be registered by the release role. Ask QVR-146 to name both families in R4.2, R6.3, R6.5 and the AC 19 fixtures: image-only change on each, `PassRole` on the reaper task role, schedule target pointing at the reaper definition. Both definitions take `image` from `local.sanitize_image`, so one digest pins both.
- **Fallback if QVR-146 cannot take it:** keep one task definition and set the reaper's `taskRoleArn` and `command` in the schedule `input`. The guard then sees no second family. Costs: the scheduler role must be able to pass the override role (and possibly the definition's own job role), and an `input` regression runs `reap` under the job role. This plan prefers two families because the scheduler role can then drop its job-role pass.
- **R7.1 and the schedule state.** QVR-146 keeps the schedule `DISABLED` until a digest is pinned. Keep that expression in `reaper.tf` when the interval and target change, and make the heartbeat alarm follow it.
- **R9.5 test names.** The gate needs files it can require by path. PR 4 creates them and the PR text lists the paths: `infra/ops/sanitize/src/badValues/badValues.integration.test.ts` (AC 1, 4), `noLeak.integration.test.ts` (AC 2, 3), `preflightSmoke.integration.test.ts` (AC 5, one planted DOB, `--stop-after preflight` then a full local run). The paths are a proposal; whatever is chosen is sent to QVR-146 before PR 4 merges.
- **R4.2 and `input`.** Any schedule `input` change is a human apply (that is why PR 1 is one).

### QVR-151 (`start` pin-catch-up check)

- **Same files, one merge order.** `startRun` (QVR-151 R1, R7) and `runPipeline` (QVR-151 R8) change there too. The shared `RunTask` call gets QVR-151's `family:revision` and this plan's task tags. Agree the order with Mark (suggested: QVR-151's check first, then PR 1's tags) and rebase; do not build both in parallel on `start.ts`.
- **Task tags.** QVR-151 R2a allows "run-time task tagging only if QVR-147's task tags land". They land in PR 1 (see Lease and reaper).
- **One list of fail-closed stops.** QVR-151 R11 adds `schema_mismatch` and `safe_column_unknown` as class B stops. Keep the class B list in one module so those slot in without a second list.
- **`run.check`.** QVR-151 writes a `run.check` line on `run/<id>` before `run.start`. The "start with no final means failed" reader must ignore `run.check`, `run.notice` and anything else it does not know.
- **The reaper runs no pin check.** QVR-151 R8 says `reap` skips it. The reaper family is not covered by QVR-151's "sanitize family" constant.

## Decisions this plan locks

- **Failed renewal does not fail the run.** Each renewal and each miss is a task-log line (run id, clone id, new lease time, miss count). A RUNNING matched task keeps its clone until N whatever the lease says (guardrail 5). Renewal stops when `finishRun` begins, which covers both a normal end and SIGTERM. The timer is cleared in a `finally` so it cannot hold the Node process open.
- **Renewal timing.** `onCluster` fires before the restore request, and `isolateCluster` then waits up to 30 minutes for availability, which equals L. Start the timer when the restore call returns (the cluster exists), not at `onCluster` and not at the isolate return. The tag set at create is now + L (replacing the fixed 2-hour `ttlIso`), so a slow restore never outlives its first lease.
- **Bad JSON leaves.** A bad DOB, a `DATETIME` that throws `RangeError`, and a bad `scrub_fake` leaf become **NULL** (key kept). A non-numeric child in a numeric object is a **key drop**, counted with the same reason-code path. Unreadable JSON outside the one NULL-allowed vendor column stays fail-closed (class B).
- **Scope report file** is `edge-case-report.json`, uploaded beside the dump. The manifest stores its sha256 and the per-column counts with reason codes. The report is always present and lists every checked column, including zeros. Fields: reason code, action, rows affected, non-NULL rows, share, where found (`preflight` or `write`), and a description from a fixed list. No raw values, raw ids, or per-row hashes. Up to 100 pepper-keyed original-id hashes per column go in `run.final` only (difference 1).
- **High share** is share > 1% of that column's preflight non-NULL count. It sets a notice on the report and writes a `run.notice` audit line. It never stops the run.
- **Serverless writer:** if the source writer has no provisioned class, `start` fails closed before any create. Prod is provisioned today (`infra/envs/prod/aurora.tf`). No instance-class condition on `CreateDBInstance` (accepted cost call, BH147S3-13).
- **A failed tag read is not an expired lease.** On `ListTasks`, `DescribeTasks`, a `DescribeTasks` `failures` entry, or a tag-read failure, delete clones past the hard cap, and delete a clone inside the cap only when its tag was read on this pass and its effective lease lapsed more than G ago. Delete nothing else. Then exit non-zero.
- **A failed audit write never blocks a delete.** The reaper deletes first, then writes the line, and exits non-zero if the write failed.

## Lease and reaper

Config lives in one module, `infra/ops/sanitize/src/isolate/leaseConfig.ts`. Built-in defaults: L = Lmax = 30 min, R = 10 min, G = 15 min, N = 24 h, reaper interval = 15 min. Validation: 1 min ≤ R < L/2, R < L ≤ Lmax ≤ 30 min, 5 min ≤ G ≤ 30 min, N > L and N ≤ 24 h, interval ≤ G. Changing them is a code change, reviewed like the IAM statements. They are not env vars, task overrides, or operator settings. The loader takes the candidate config as a parameter (production passes the module's constants), so tests can inject an invalid one: `start` refuses an invalid config, and the reaper falls back to the built-in defaults, still reaps, and exits non-zero. The reaper never reads tags, `RunTask` overrides, or the run's env for N, Lmax or G. The interval constant is a second source of truth for `rate(15 minutes)` in `reaper.tf`, so a content test asserts they are equal.

`runPipeline` owns renewal (timing under Decisions). Each renewal sets the cluster's `quiver:ttl` to at most now + Lmax, on this run's cluster only.

**Per-clone inputs**, each read once per pass:

- **Name guards** (kept from `isExpiredClone`): id starts `quiver-sanitize-`, contains neither `prod` nor `test`, and the cluster carries `quiver:sanitize-clone=true`. Anything else is never touched (BH121-8).
- **createdAt**: the earlier of the cluster's `ClusterCreateTime` and the instance's `InstanceCreateTime`, never from a tag. A cluster with no instance yet (restore returned, instance create not) uses the cluster time alone. A create-time field that is absent on a resource that does exist is a data fault: skip the hard-cap rule for that clone this pass and alarm.
- **Effective lease:** a readable tag gives min(tag, reaper-now + Lmax, createdAt + N). A missing or unparseable tag counts as lapsed at createdAt. The reaper's clock is the only clock.
- **Matched task:** the task whose run id equals the clone's `quiver:run-id`. List the run family only (`family` filter, so reap tasks never appear) with `startedBy = quiver-sanitize-run`, for both `RUNNING` and `STOPPED`, paginated, then `DescribeTasks` in batches of 100 with `include: TAGS`. Take the run id from the task tag `quiver:run-id`; if the tag is absent (a task started by the previous image), take it from the `SANITIZE_RUN_ID` entry in the `sanitize` container's `overrides`, which `DescribeTasks` returns. Without that fallback a live previous-image run would look unmatched.

**Rules, first match wins.** Delete reasons are `hard-max`, `task-stopped`, `lease-lapsed`, `garbage`, `task-missing`. Skip reasons are `teardown-in-progress`, `live`, `stop-grace`, `starting`. Every delete and skip is one audit line.

1. Cluster status `deleting`: skip, `teardown-in-progress`.
2. now ≥ createdAt + N: StopTask the matched RUNNING task if any, then delete, `hard-max`. A StopTask error still deletes, and the pass exits non-zero.
3. Matched task RUNNING: skip, `live`. A garbage or lapsed lease changes nothing. A RUNNING task with another run id, or a reap task, protects nothing.
4. Matched task with `stoppedAt`: delete at stoppedAt + G, `task-stopped`; before that, skip `stop-grace`. The lease is not consulted.
5. Matched task STOPPING or DEACTIVATING: with `stoppingAt`, the same G rule from `stoppingAt` (`task-stopped` or `stop-grace`). Without `stoppingAt`, fall to rule 7.
6. Matched task PENDING, PROVISIONING or ACTIVATING: skip `starting` until the effective lease has lapsed at least G ago and the clone is at least G old; then delete `lease-lapsed`, or `garbage` when the tag is unreadable.
7. No usable match: delete once now ≥ createdAt + Lmax + G (45 minutes at the defaults) **and** the confirming read also finds no match, reason `task-missing`, whatever the lease says. Younger than that: skip `starting`.

**The confirming read** (BH147S3-3, "never the pass that first fails to see it"). The reaper keeps no state and may not tag, so a cross-pass memory has nowhere to live. Inside the same pass, before deleting under rule 7, wait a fixed short interval (60 seconds, a code constant) and repeat the list-and-describe; delete only if both reads miss and neither returned a `failures` entry or a partial page. This covers the real cause of a false miss (ECS list lag or a partial result). If Blackhat requires evidence across passes, the alternative is a read-only `logs:FilterLogEvents` grant on the `reap/*` streams so a pass can see that the previous pass logged the same clone; that is one added read statement and a contents-test line, not a redesign. The 45-minute floor already covers an ECS task that has not been listed yet.

A far-future lease clamps to reaper-now + Lmax and never lapses on its own. Such a clone leaves by rule 4, rule 7 or the hard cap, never as `lease-lapsed` (AC 18). The tolerated edge is a task that stays PENDING past 45 minutes; ECS stops a provisioning failure long before that, and the hard cap bounds it at N regardless.

**StopTask** only at rule 2, only from the reaper role. `start` tags the run task at `RunTask` with `quiver:sanitize-run=true` and `quiver:run-id=<run id>`. The operator role gets `ecs:TagResource` only with `ecs:CreateAction = RunTask` and only those two keys. The job and reaper roles are denied `ecs:TagResource` and `ecs:UntagResource`, so a run cannot remove its own tag or tag a reap task. The scheduler target sets no `propagate_tags` and the reaper definition carries no `quiver:sanitize-run` tag, so reap tasks stay unstoppable; a content test asserts both. The IAM condition is the control (ECS has no family condition for StopTask). The code also checks the family, `startedBy`, and that the task's run id equals the clone's. Every stop writes a `task-stop` audit line, including a failed stop. If StopTask cannot be scoped to the cluster, register it in the R8.7 exception register with the tag condition as the control.

**Roles.** Today the schedule in [reaper.tf](infra/envs/sanitize/reaper.tf) runs `aws_ecs_task_definition.sanitize`, so the reap task holds the job role in [iam.tf](infra/envs/sanitize/iam.tf) (tag, pepper, pack, clone create). Change that:

- New file `infra/envs/sanitize/iam_reaper.tf` holds the reaper **task** role, named `${name_prefix}-reaper-task` so it is not confused with the existing scheduler role `aws_iam_role.reaper`. Add the file to the pinned file lists in [iamRoles.test.ts](infra/ops/sanitize/src/infra/iamRoles.test.ts) and [terraformContents.test.ts](infra/ops/sanitize/src/infra/terraformContents.test.ts). Those tests read named files, so a role in an unlisted file would escape them. Update "exactly four roles" and "audit Deny in all four roles (count 4)", and the role count in ADR 0019.
- New task definition `aws_ecs_task_definition.sanitize_reaper`, family `${name_prefix}-reaper`, command `["reap"]`, the same `local.sanitize_image` and execution role, and 256 CPU / 512 MB (it only makes API calls, and it now runs four times as often). Its environment holds only the region, cluster name, audit group name and the run family name; no pepper id, bucket or key.
- The reaper role has only: `rds:DescribeDBClusters` (cluster wildcard, existing R8.7 pattern), `rds:DescribeDBInstances` and `rds:ListTagsForResource` on clones; `rds:DeleteDBInstance` and `rds:DeleteDBCluster` on the clone prefix with `quiver:sanitize-clone=true`; `ecs:ListTasks` and `ecs:DescribeTasks` with `ecs:cluster` (registered like the existing `ListTasks` row); the scoped `ecs:StopTask`; `backup:ListRecoveryPointsByResource` read-only, scoped to clone ARNs if the action supports it and otherwise registered in R8.7; log-stream writes on `reap/*`. No tagging, create, pepper, S3 or KMS.
- The scheduler role's `RunReapTask` and `PassTaskRoles` switch to the reaper family, the reaper task role and the execution role. It can no longer pass the job role. The job role's `DenyStartTask` grows to the reaper family and role. The schedule becomes `rate(15 minutes)` and its description and the runbook stop saying "hourly".

**Tag split** on the run role, replacing the single `RdsTagClone` statement:

- Tag-on-create only, keys `quiver:sanitize-clone`, `quiver:run-id` and `quiver:ttl`, with `Null` on `aws:ResourceTag/quiver:sanitize-clone` so it can never rewrite an existing clone. RDS authorizes tags passed on the create calls through `rds:AddTagsToResource`, which is why the statement exists.
- Renew only `quiver:ttl` (`ForAllValues:StringEquals` on `aws:TagKeys`), on **cluster** ARNs already tagged `quiver:sanitize-clone=true` with the clone prefix.
- No `RemoveTagsFromResource`. Explicit Deny of clone tag add and remove for the CI, operator and reaper roles.

Prove both statements with a terraform-contents test and in the policy simulator (review gate, not an agent AWS call). See the apply-order note: the create-time condition is only proven by the first real create.

**Audit and alarms.** The reaper writes to `reap/<pass>` streams in the QVR-121 audit group: `reap.delete`, `reap.skip` and `task-stop` lines with run id, clone id and reason, never values. `DeletionProtection`, a failed reap, and any recovery point for a clone each log one fixed line, and each uses the existing log-metric-filter plus alarm pattern to the on-call topic, wired by variable or data source (no literal ARN). The reaper also logs one fixed `reap pass ok` line every pass.

**Add a heartbeat alarm.** A metric filter on `reap pass ok` with an alarm that breaches on missing data, over a window of about three intervals. The failed-reap alarm cannot see a reaper that never starts (image pull failure, a `PassRole` regression, a deleted schedule), and that is exactly the failure that would leave PHI clones to the 24-hour cap unnoticed. The alarm's actions follow the schedule state so a `DISABLED` schedule before the first pin does not page.

**Previous-image clones** (BH147S3-3, Blackhat 10:41). A clone with the old 2-hour tag and no renewal is matched through the container override fallback. A RUNNING match keeps it until create + N. A STOPPED match deletes it at stop + G. No match makes it `task-missing` at create + Lmax + G + one interval (create + 60 min). One unit test names this case. A previous-image task has no `quiver:sanitize-run` tag, so a StopTask at N is denied; the delete still happens and the pass exits non-zero.

F2 bounds to test, defaults: stopped clone gone within stop + G + one interval (stop + 30 min); missing or unmatched clone gone within create + Lmax + G + one interval (create + 60 min); any clone gone within create + N + one interval (24 h 15 min); on a lookup error, a lapsed lease gone within lapse + G + one interval; failed teardown blocks the next run for at most 30 min after stop. AC 31 is two cases: a 46-minute-old clone with no match is deleted, a 44-minute-old one is kept. Confirm the "one run at a time" refusal in `assertNoSanitizeCluster` now says 30 minutes, not "within the hour".

## Clone shape

In [cloneCluster.ts](infra/ops/sanitize/src/isolate/cloneCluster.ts), drop `INSTANCE_CLASS`. Read the source writer's class: `DescribeDBClusters` on the source (the job role can already describe clusters) gives the writer member, then a new read-only `DescribeDBInstances` on `db:quiver-prod-aurora-*` (prod instances are `${name_prefix}-aurora-${n}`; confirm in `infra/modules/aurora/main.tf`). Zero or several writers, `db.serverless`, or an unreadable class: fail closed before create. `run.start` logs the class. `DenyProdTestRds` still blocks every prod write.

**On the restore call**, set explicitly: `BackupRetentionPeriod: 1`, `CopyTagsToSnapshot: false`, no log exports (empty list), `DeletionProtection: false`, `VpcSecurityGroupIds` equal to the sanitize security group only, the subnet group unchanged, no `KmsKeyId` (same key as the source), and the sanitize cluster parameter group (PR 3). **On the instance create**, set: one writer, the class read above, `PubliclyAccessible: false`, Performance Insights off, `MonitoringInterval: 0`, and the sanitize instance parameter group (PR 3). No later modify is used to reach this shape, because a modify can reboot the clone mid-run. Keep `ModifyDBCluster` only for password rotation.

**Provenance** ([provenanceGate.ts](infra/ops/sanitize/src/isolate/provenanceGate.ts)) takes the cluster and the instance, so it can read both, and fails closed on any mismatch. It reads: retention equal to 1, `CopyTagsToSnapshot` false, security groups equal to exactly the sanitize group, no log exports, no activity stream, deletion protection off, encrypted, one member, Performance Insights off, monitoring interval 0, not publicly accessible, the parameter group name, and the **tag-key set equal to exactly the three `quiver:` keys** (difference 6; a copied source tag fails here, and a unit test with a source-tag fixture proves it). A failed gate tears the clone down before the watermark and before any write.

Teardown ([teardown.ts](infra/ops/sanitize/src/isolate/teardown.ts)) and the reaper delete with `SkipFinalSnapshot=true`. Pass `DeleteAutomatedBackups: true` on `DeleteDBCluster`; the API reference defaults it to true unless an AWS Backup policy has a point-in-time rule, which is why it is passed explicitly. The Aurora member instance delete takes no such flag, so do not pass one there. If a real teardown shows an extra IAM action is needed, add only that action. Contents tests show the run and reaper roles have no snapshot, export, global-cluster, replica or backup-replication actions. In-repo backup selections must not cover RDS by wildcard or by a tag the clone carries. The org-level backup policy is a one-time human check recorded as a manual-step gap, because it is not in this repo; the reaper's recovery-point alarm is the standing backstop.

## Bad values (Must, merge blocked on D1)

Same check functions for the value scan and for the writes. Class A (bad DOB, bad vendor-JSON leaf) becomes the quarantine list. Class B (structure, unmapped tables or columns, map or determination mismatch, watermark, identity probe, provenance, and the existing smoke stops) still stops the run with `table.column` and a count. No threshold stop. Keep the class B list in one module (QVR-151 adds to it).

**Naming.** [isolate/preflight.ts](infra/ops/sanitize/src/isolate/preflight.ts) is already the config preflight (map, determination, `mysqldump` version, run id). Name the new module `src/badValues/` and its function `scanBadValues`, so the two never collide. The CLI phase stays `preflight` because the card and QVR-146 R9.5 name `--stop-after preflight`.

**Placement.** In `sanitizeConnection`, run it after `coverageGate`, `jsonPathWalk` and `assertSafeJsonIds`, before `transformAndCheck` and the watermark. It is read-only. Where the JSON walk already visits the same columns, share the cursor instead of reading twice; otherwise log the scan time. `--stop-after preflight` must work in **both** places the flag is parsed: `run` and `start` in [cli.ts](infra/ops/sanitize/src/cli.ts) (clone, probe, coverage, scan, teardown, print counts) and `transform --local`, because QVR-146's gate runs it locally with no clone. Extend the `StopAfter` union, the parser error text and the usage text.

`generalizeDob` builds the date with `setUTCFullYear` so years 0001–0099 are detected and blanked, and a non-throwing classifier returns a reason code for the same check functions to share. DATE columns already arrive as strings (`dateStrings: ['DATE']` in `connectMysql.ts`), so a zero date is seen as text; keep that. The `DATETIME` `RangeError` comes from `textOrNull` in [applyColumnWrites.ts](infra/ops/sanitize/src/transform/applyColumnWrites.ts). Before coding, list the mapped columns that are `DATETIME` or `TIMESTAMP` and pass through that function. If a DOB column is among them, use `dob_unreadable`. If none exist, the guard is defensive and a hit stops the run as class B rather than inventing a fourth reason code (AC 15 names three).

**Ledger and helper table.** Hold findings in an in-memory ledger from the scan: per column, counts and up to 100 pepper-keyed original-id hashes. Original ids are held only long enough to hash. Because the scan runs before the watermark and must stay read-only, create `_sanitize_quarantine` (columns `table`, `column`, keyed hash, reason code) **after** the watermark write and fill it from the ledger. Its `_sanitize_` prefix keeps it out of the dump ([mysqldumpArgs.ts](infra/ops/sanitize/src/pack/mysqldumpArgs.ts)). Reason codes: `dob_unreadable`, `dob_year_out_of_range`, `json_value_unreadable`. Share denominator is the scan's non-NULL count. A value first seen at write time is still blanked, counted, and hashed when the original id is known. Nothing reads the table back, so if Blackhat accepts an in-memory ledger alone as meeting AC 16, drop the table.

**Audit size.** `run.final` is one CloudWatch event and the limit is 256 KB. 100 hashes of 64 hex is about 7 KB per column. Add a test that builds the worst case (every checkable column from the map at 100 hashes) and asserts the line stays under 200 KB. If it cannot, shorten each hash to 32 hex or split into `run.quarantine` lines on the same stream. A failed `run.final` write after a good pack is the worst outcome (`rethrowCleanup` reports a failed run), so this is a Must. `buildRunFinal` has a fixed field list and `assertNoSecret` rejects any value containing `@`; add the new fields there, and add `run.notice` as its own builder.

**Log allowlist.** `logSafeError` drops any message that is not a closed pattern ([log.ts](infra/ops/sanitize/src/log.ts)). Add the `table.column count=N` message to the closed patterns (next to `COUNT_MESSAGE` and `ORPHAN_MESSAGE`), with a test that a cell-like value in the same position is dropped.

**Pack and fetch.** [packDump.ts](infra/ops/sanitize/src/pack/packDump.ts) uploads the dump, then the manifest. The report goes between them as a `PackInput` field, uploaded before the manifest, so a manifest always implies a report. `PackSuffix` in [packNames.ts](infra/ops/sanitize/src/pack/packNames.ts) gains `edge-case-report.json`. The manifest gains the report sha256 and the per-column counts with reason codes, and no hashes. `fetchPack` reads the manifest, downloads the report, checks its hash, and writes it into `--out` next to the dump and the manifest. Extend `targets`, `refuseEarly` (no overwrite), the temp files, the rename order and the cleanup on failure. A manifest with no report hash, or a report whose hash differs, refuses the fetch the way a bad dump hash does; packs made before this change have no report and expire in 14 days. Local packs write `local-<runId>.edge-case-report.json`. The runbook tells an operator who holds the pepper to read the hashes from `run.final`.

Synthetic seed gets the AC 1 planted values. Map stays v6; [expert-determination.yaml](infra/ops/sanitize/expert-determination.yaml) is not re-signed on this card. QVR-146's promote gate is not implemented here, but PR 4 creates the test files it requires (see Cross-card contracts).

## Speed work

Equivalence test on every slice that changes rows: same pepper, same synthetic input, same pack, and the restored schema still has every index.

PR 3, which can merge before D1:

1. **Visibility.** Per-table and per-statement timing and largest-table row counts. Lines hold phase, table, column label, row count and ms only (BH-SPD-9). `logInfo` fields are not filtered, so add a test that the new lines carry only those keys. Performance Insights stays off; use these timings plus `performance_schema` digest summaries (digest and timing only) read before teardown. This slice produces the timing run that gates PR 5; Mark starts one real run after it ships.
2. **Autocommit per table** in `assignSurrogates` and `applyRemap`. Log each table as it finishes. Each table's two-step offset update stays inside one table's work, and `FOREIGN_KEY_CHECKS` stays restored in the existing `finally`. A failure now leaves a part-remapped clone, which is safe because the run fails and tears the clone down (no resume), and the pack refuses unless every step completed in this run.
3. **Sanitize parameter groups** in `infra/envs/sanitize` only: `require_secure_transport=ON`, slow log off. Their family must equal the source's engine family. Pass the names on `RestoreDBClusterToPointInTime` and `CreateDBInstance`; do not attach them later. Relaxed durability only if the parameter exists for the current Aurora MySQL version; otherwise leave it out and say so in the ADR. Remove the `quiver-prod-*` parameter-group grants from the task role (after the pin, see apply order), name only the sanitize groups, and add the prod groups to `DenyProdTestRds`. Provenance checks the clone's group names; the identity probe checks `@@require_secure_transport = 1`.
4. **Small items.**
   - **Index.** Dropping `idx_sanitize_idmap_new` is safe on this tree: every reader of `_sanitize_idmap` filters on `table_name` (the primary key prefix) or `old_id`; none uses `new_id` as a key. Re-grep before the PR. Edit the `IDMAP_SQL` in [assignSurrogates.ts](infra/ops/sanitize/src/remap/assignSurrogates.ts). The key was never unique, so it enforced nothing.
   - **`TRUNCATE`.** Not a drop-in for `DELETE FROM` in [deleteRows.ts](infra/ops/sanitize/src/sql/deleteRows.ts). It is DDL (implicit commit), resets `AUTO_INCREMENT`, is refused for a table another table references, and skips `ON DELETE` actions that `DELETE` would run on child rows. The card calls the gain trivial today. Do it only if the timing run shows `delete rows` is material, and then only for tables with no inbound foreign key and no child cascade in the live schema. Otherwise leave it.
   - **`unique_checks=0`.** If used for bulk loads, restore it in a `finally`. It does not relax primary-key checks, so it helps only unique secondary indexes. Add a duplicate check on every unique index and a `GROUP BY table_name, new_id HAVING COUNT(*) > 1` scan of `_sanitize_idmap`, once after the load. Any duplicate fails the run.

PR 5, second review checkpoint, after a timing run from step 1:

5. **Rebuild** the largest tables as `_sanitize_rebuild_*`, `INSERT ... SELECT`, add indexes after, one atomic `RENAME TABLE`, drop the old copy in that step. Columns, keys, indexes, FKs, charset, collation and triggers match (`SHOW CREATE TABLE` plus trigger list). Dump Pass 1 becomes an allowlist of map tables, or coverage re-runs as an exact set match immediately before the dump. A leftover table that is not `_sanitize_*` makes the pack refuse. The quarantine table is already excluded by the `_sanitize_` dump prefix; this PR adds the allowlist so a leftover rebuilt copy cannot be packed.
6. **Parallelism** only after the rebuild. Every pooled connection hits the gate endpoint, then the identity probe and the watermark, before its first write. Stop on the first worker error.
7. **Memory.** Stream or chunk id permutations and whole-table map loads only if the visibility slice shows the 8 GiB task is at risk. The read-only redesign stays out of scope.

## Docs and tests

Whichever PR changes the behavior updates [docs/sanitized-data-operations.md](docs/sanitized-data-operations.md) and [docs/adr/0019-sanitize-pipeline-simplification.md](docs/adr/0019-sanitize-pipeline-simplification.md): the lease guardrails and the reason list, N = 24 h from the cluster create time, the 15-minute reaper (the runbook still says a clone can block the next run for "up to three hours"), no manual or break-glass extension, the `reap/*` stream and the heartbeat, how to read the scope report, that the keyed hashes are only in `run.final`, the role count and the "only the task role writes `run/*`" sentence, and the first-run lessons (buildx and `linux/amd64`, full Identity Center role ARN in `operator_trust_role_arns`, staged `--stop-after`, immutable-tag pushes). Run `pnpm updocs` in each PR that edits the runbook; the in-app copy must stay byte-identical (`runbook.test.ts`).

The first-run record ([docs/dev/sanitize-first-run-2026-11-01.md](docs/dev/sanitize-first-run-2026-11-01.md)) already describes the manual TTL extension. BH-SPD-2 also wants the CloudTrail event id, the session name, the time and the new value. Those are Mark's to supply; the builder leaves marked blanks and does not guess. If the docs hygiene test rejects a UUID-shaped event id, record the id outside the repo.

**Tests that change, not only new ones.** [reaper.test.ts](infra/ops/sanitize/src/isolate/reaper.test.ts) currently asserts a malformed `quiver:ttl` is **kept**; that inverts (garbage counts as lapsed). The BH121-8 name-guard case stays as is. `iamRoles.test.ts` and `terraformContents.test.ts` (reaper statements, the no-`*` check on `reaper.tf`) change with the new role and family. `cloneCluster.test.ts`, `provenanceGate.test.ts`, `start.test.ts`, `runPipeline.test.ts` and `pipelineFixture.ts` all reference `quiver:ttl` or the fixed class and must be updated.

**Which PR carries which AC.** PR 1: 6, 8, 9, 10, 12, 13, 17, 18, 19, 24, 25, 26, 27, 28, 29 (the reaper unit test), 30, 31. PR 2: 20, 21, 22, 23, 29 (the backup-selection check), 30. PR 3: the equivalence, parameter-group and no-prod-group tests, and the BH-SPD-9 line test. PR 4: 1, 2, 3, 4, 5, 7, 11, 14, 15, 16. PR 5: leftover-table, `SHOW CREATE TABLE`, and the `unique_checks` duplicate tests. A test that mirrors the code it tests does not count (R10); each AC names a case that fails without the change.

Synthetic fixtures only; nothing under `_sandbox/` or `_localdata/`. A test pepper only.

## Open items for plan review

These are decisions this plan makes that a reviewer must confirm. Numbers match the differences above where they overlap.

1. **QVR-146 coordination (blocking for PR 1's release, not its merge).** Two task definitions or one with an override. Owner: Mark or LeBron, to QVR-146. Default here is two families.
2. **Blackhat:** is the in-pass confirming read an acceptable reading of "an earlier pass also missed it", or does he want the read-only audit-stream lookup?
3. **Blackhat and Bob:** reaper audit on `reap/*` only, not `run/*` (difference 3).
4. **Blackhat:** is an in-memory ledger alone enough for AC 16, or must `_sanitize_quarantine` exist?
5. **Builder, with Blackhat:** the `DATETIME` reason code, settled by the list of mapped `DATETIME` columns before PR 4 is coded.
6. **Mark:** sign D1 early. With QVR-146's R9.5 gate it blocks every image build, not only the blanking merge.

## What this plan does not do

- Sign or edit the addendum text beyond leaving D1 as a merge gate.
- Apply Terraform, change the reaper schedule in AWS, run the policy simulator, or make any AWS call.
- Implement QVR-146's promote gate or pin guard, QVR-151's `start` check, table trimming, or the read-only redesign.
- Post to Linear or move the card.
