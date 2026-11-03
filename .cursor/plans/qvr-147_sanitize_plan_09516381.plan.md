---
name: QVR-147 sanitize plan
overview: "Build plan for QVR-147, revision 2 (folds Bob's and Blackhat's round 1 on PR #79). Build order follows the card: bad-value resilience first (with a mechanical D1 gate), then visibility, the renewable clone lease with its own reaper role, a short-lived clone that copies only the source size, the cheap speed work, one infra PR that is applied once, and last the rebuild and parallelism after a timing run. R-AUTO governs the design: after a one-time cutover, the only human act in the flow is the decision to start a run. Nothing in this plan adds a step that recurs when code, the map, or lease constants change."
todos:
  - id: coordinate
    content: Before PR 3 starts, carry the two-task-definition impact and the R9.5 test-file paths to QVR-146 (Mark or LeBron; agents do not post).
    status: completed
  - id: bad-values
    content: PR 1. Value scan, quarantine, scope report, report in the pack, fetch delivery, mechanical D1 gate. Merge only after Mark signs the addendum (D1).
    status: completed
  - id: measure
    content: PR 2. Visibility only, the Dockerfile native-addon guard, first-run runbook lessons.
    status: completed
  - id: lease-reaper
    content: PR 3. Lease renewal, delete rules, reaper code and entry point, audit stream, task tags at start. Code only; no Terraform.
    status: completed
  - id: clone-shape
    content: PR 4. Source instance class read in the task, short-lived settings on the create calls, provenance read-back, autocommit per table. Code only.
    status: completed
  - id: speed-cheap
    content: PR 5. Drop the unused index, unique_checks if used, TRUNCATE only if the first timing run shows it matters and the schema allows it.
    status: completed
  - id: infra-bundle
    content: PR 6. Every infra/envs/sanitize change for this card in one PR and one apply (reaper role and family, schedule, tag split, task tagging, alarms, sanitize parameter groups, removals). Merges last, applied once.
    status: completed
  - id: speed-rebuild
    content: PR 7. Rebuild and parallelism, second review checkpoint, only after the first normal run's timings are in.
    status: pending
  - id: docs-tests
    content: Each PR updates the docs and tests for what it changes, including ADR 0019, the runbook, the first-run record, and pnpm updocs.
    status: completed
isProject: false
---

# QVR-147 build plan

## Where the card stands

[QVR-147](https://linear.app/arrow-audiology/issue/QVR-147/sanitize-pipeline-speed-as-prod-grows-clone-lifetime-and-bad-values) is **Specifying Requirements**, assigned to Mark, labels `human:plan` and `human:dev`. This plan is [PR #79](https://github.com/arrow-audiology/quiver/pull/79). Round 1 reviews on it:

- **Bob (craft):** CHANGES, two blockers (build order; a bad DATETIME stopping the run) and eight fold-ins.
- **Blackhat (security):** OK with fold-ins BH147P-1 through BH147P-9. His R2 marks BH147P-9 as superseded by the card's F1 rulings. He rules that no real prod run happens before QVR-151 ships and D1 is signed, and that D1 becomes a mechanical gate.

Related cards: [QVR-146](https://linear.app/arrow-audiology/issue/QVR-146) (CI build and pin by digest; in Planning the Build) and [QVR-151](https://linear.app/arrow-audiology/issue/QVR-151) (`start` pin-catch-up check; Specifying Requirements). Mark builds both. QVR-150 blocks nothing here.

PR #79 adds three commits over its base. The plan commit and two documentation and Dockerfile commits touch none of the code this plan cites, so the file and function names below hold on master (Bob checked them at the current master commit). The plan names functions, not line numbers.

This session does not move the card or post to Linear.

### Round 1 fold-in map

| Finding | Where it lands |
| --- | --- |
| Bob C1 (order contradicts card) | Order of work now follows card Step 0 first (Review and merge split) |
| Bob C2, BH147P-3 (bad DATETIME stops the run) | New reason code `datetime_unreadable`; never a stop (Bad values) |
| Bob F1 (agreement claim) | Plan follows the card's F1 rulings |
| Bob F2, BH147P-8 (unmapped ACs) | Which PR carries which AC, now complete (Docs and tests) |
| Bob F3 (scan list, notice alarm) | Scan table with class and test; notice alarm in the infra PR (Bad values) |
| Bob F4 (human steps) | New Manual steps section; two applies per PR removed; staged post-apply runs removed |
| Bob F5 (guardrail 6, BH-SPD-14, BH-SPD-8) | One-time checklist in the first-run record, owners named |
| Bob F6 (test gaps) | Missing create time rule with a bound; the in-pass confirming read is dropped, so no time-budget test is needed |
| Bob F7 (Dockerfile) | Native-addon guard in PR 2 |
| Bob F8 (base) | Corrected above |
| BH147P-1 (no real run before QVR-151 and D1) | No post-apply runs; the first run is a normal `start` |
| BH147P-2 (D1 mechanical) | Pinned addendum hash in code; preflight refuses a real run (Bad values) |
| BH147P-4 (wording, ListTasks, create time, test hook) | Lease and reaper |
| BH147P-5, -6, -7 (role and clone details) | Lease and reaper; Clone shape; infra PR contents tests |

## Manual steps (R-AUTO)

Mark's rule: the only human act in the flow is deciding to start a run. This plan adds no recurring human step. Every human act it needs is one-time, listed here with an owner and what happens if it is skipped.

**Design rules that keep it that way**

1. **One infra apply, once.** Every `infra/envs/sanitize` change this card needs lands in one PR (PR 6) and is applied once. A change to L, R, G, N or Lmax needs no apply. A change to the reaper interval also changes `rate(...)` in `reaper.tf` and is an exceptional human apply.
2. **One window where new code meets old IAM.** Code PRs merge and release first, and the infra PR merges last and includes the removals in the same apply. From the new image's pin until PR 6 is applied, the old hourly schedule runs the new `reap` code under the job role. That role has no `ecs:DescribeTasks` and no `reap/*` write, so every pass fails on the lookup-error path with no alarm until PR 6 is applied. This is safe only while no clone exists, and it ends when PR 6 is applied. No real run happens in that window (BH147P-1).
3. **Nothing is typed by hand into Terraform.** The on-call topic is reached by name with a data source, not a variable or an ARN. The sanitize parameter group names are constants shared by code and Terraform and checked by a parity test.
4. **Every later change ships through QVR-146's CI build and pin.** Lease constants, delete rules, bad-value rules (after D1), speed work and the map are code. The lease constants and the reaper interval have a parity test, so drift fails CI, not a person.
5. **Every failure is loud and fails closed.** A skipped one-time step shows up as a refused run, a failed create, or an alarm, never as a silent gap.

**One-time (owner Mark unless stated)**

| # | Step | If skipped |
| --- | --- | --- |
| 1 | Sign the bad-value addendum. The signed text is committed before PR 1 merges. PR 1 merges with `BAD_VALUE_ADDENDUM_SHA256 = null` (D1, sign now) | PR 1 does not merge |
| 2 | Apply the infra PR once, from a clean `origin/master` checkout | The new image's clone create is denied before any data is read; the run fails and tears down |
| 3 | Before the first real run: PR 6 adds a script that runs the AC 25 and AC 27 policy-simulator cases and records the result (card gap 10) | The runbook allows no full `start` until the first-run record shows the script result |
| 4 | Before the first real run: PR 6 adds a script that confirms the organization trail records RDS management events and records the result in the first-run record (card gap 11, guardrail 6) | The runbook allows no full `start` until the record shows it (same rule as the S3 data-event prerequisite) |
| 5 | Same session: confirm no `/aws/rds/cluster/quiver-sanitize-*` log groups exist (BH-SPD-14) and no backup selection or organization backup policy covers the clones (gap 9) | The reaper's recovery-point alarm is the standing backstop for backups; log-group exports are off on every clone by provenance |
| 6 | Add the CloudTrail event id, session name, time and new value of the first-run TTL extension to the first-run record (BH-SPD-2) | Historical record stays incomplete; no effect on runs |
| 7 | Pin last. Mark's commit fills `BAD_VALUE_ADDENDUM_SHA256` and the `expert-determination.yaml` record after PRs 1–6 merge, PR 6 is applied, QVR-151 ships, and steps 3–6 are done | Preflight refuses every real run |

**Recurring, exceptional, unchanged from the card:** a clone with `DeletionProtection` turned on after create (gap 4), a persistent reaper failure (gap 5), and a stop that needs a code or map fix (gap 6). Each raises an alarm or a run report; none is new.

**Not manual:** staged `--stop-after` runs after an apply, a timing run, a pin-then-apply sequence, or a per-PR apply. Nothing in this plan needs them.

## Additions beyond the card

- **Provenance checks the exact tag-key set** (new; turns BH147S3-12's "does not copy source tags" into a check).

## Review and merge split

The order follows the card's Order of work. D1 gates the blanking merge (card R-BV-5); with the mechanical gate below it also gates every real run. Nothing ships earlier than PR 1 anyway, because QVR-146 R9.5 refuses to push an image unless the bad-value tests exist and pass.

- **PR 1 — bad values (card Step 0).** Value scan, quarantine ledger, scope report, report in the pack, fetch delivery, the mechanical D1 gate, the `datetime_unreadable` path. Merge waits for Mark's signature (D1).
- **PR 2 — measure.** Per-table and per-statement timing, largest-table row counts, the Dockerfile native-addon guard, the first-run runbook lessons. Small and safe.
- **PR 3 — lease and reaper (code).** Config module, renewal, the seven delete rules, reaper entry point, audit lines on `run/*` and `reap/*` (the reaper emits only `reap.delete`, `reap.skip` and `task-stop`), task tags set by `start`. No Terraform.
- **PR 4 — clone shape (code).** Source class read in the task, create-call settings, provenance read-back, delete helper flags, autocommit per table, sanitize parameter group names as constants.
- **PR 5 — cheap speed (code).** Drop the unused index, `unique_checks` if used with its duplicate scan. `TRUNCATE` only under the condition in Speed work.
- **PR 6 — infra bundle.** Everything in `infra/envs/sanitize` for this card: the reaper task role and family, the 15-minute schedule, the tag split, task tagging, alarms, sanitize parameter groups and grants, the on-call topic data source, and the removals. Reviewed by Blackhat. Merges last and is applied once.
- **PR 7 — rebuild and parallelism.** Second review checkpoint. Starts only after the first normal run's timings are in.

This work lives in `infra/ops/sanitize` and `infra/envs/sanitize`, not the product API. The done bar is: acceptance criteria met, PHI out of logs and audit `details`, docs and ADR 0019 updated, and `pnpm updocs` run for [docs/sanitized-data-operations.md](docs/sanitized-data-operations.md). Branch coverage stays at the package threshold (90%, `vitest.config.ts`).

### One-time cutover

In this order, each step fails closed if skipped:

1. Mark signs the addendum, and it is committed before PR 1 merges. PR 1 merges with `BAD_VALUE_ADDENDUM_SHA256 = null`, so preflight refuses every real run.
2. PRs 2–5 merge. A release builds and pins the image (QVR-146's flow once it lands; the current flow until then).
3. PR 6 merges. Mark applies it once from a clean `origin/master` checkout (`git status --porcelain` empty, HEAD on `origin/master`) and runs the scripted checks (Manual steps 3–6). Once QVR-146's pin guard exists, a merged-but-unapplied infra change rejects the pin plan, so the apply follows the merge directly.
4. QVR-151's `start` check is in place.
5. Mark's commit fills `BAD_VALUE_ADDENDUM_SHA256` and the `expert-determination.yaml` record after PRs 1–6 merge, PR 6 is applied, QVR-151 ships and Manual steps 3–6 are done. The next `start` is a normal run and also produces the visibility timings. Mark's decision to start is the only act.

From the new image's pin until PR 6 is applied, the old hourly schedule runs the new `reap` code under the job role. That role has no `ecs:DescribeTasks` and no `reap/*` write, so every pass fails on the lookup-error path with no alarm until PR 6 is applied. This is safe only while no clone exists, and it ends when PR 6 is applied.

## Cross-card contracts

### QVR-146 (CI build, promote and pin)

- **A second task definition breaks the pin plan unless QVR-146 covers it.** R4.2 lets the guarded pin apply change only `aws_ecs_task_definition.sanitize` (image only) and the schedule's target ARN. R6.3 limits `iam:PassRole` to the job and execution roles. A reaper task definition with its own task role fails the guard and cannot be registered by the release role. Ask QVR-146 to name both families in R4.2, R6.3, R6.5 and the AC 19 fixtures: image-only change on each, `PassRole` on the reaper task role, schedule target on the reaper definition. Both definitions take `image` from `local.sanitize_image`, so one digest pins both.
- **Fallback if QVR-146 cannot take it:** one task definition, with the reaper's `taskRoleArn` and `command` set in the schedule `input`. The guard sees no second family. Costs: the scheduler role must pass the override role, and an `input` regression runs `reap` under the job role. This plan prefers two families so the scheduler can drop its job-role pass.
- **R7.1 and the schedule state.** QVR-146 keeps the schedule `DISABLED` until a digest is pinned. Keep that expression in `reaper.tf` when the interval and target change, and make the heartbeat alarm follow it.
- **R9.5 test names.** PR 1 creates the files the gate requires and lists the paths in the PR text: `infra/ops/sanitize/src/badValues/badValues.integration.test.ts` (AC 1, 4), `noLeak.integration.test.ts` (AC 2, 3), `preflightSmoke.integration.test.ts` (AC 5). The paths are sent to QVR-146 before PR 1 merges.
- **R4.2 and `input`.** Any schedule `input` change is a human apply; PR 6 is that one apply.

### QVR-151 (`start` pin-catch-up check)

- **Same files, one merge order.** `startRun` and `runPipeline` change there too. The shared `RunTask` call gets QVR-151's `family:revision` and this plan's task tags. Suggested order: QVR-151's check, then PR 3's tags; rebase, never build both on `start.ts` in parallel.
- **Task tags.** QVR-151 R2a allows run-time task tagging only if QVR-147's task tags land; they land in PR 3.
- **One list of fail-closed stops.** QVR-151 R11 adds `schema_mismatch` and `safe_column_unknown` as class B stops. Keep the class B list in one module so they slot in.
- **`run.check`.** The "start with no final means failed" reader ignores `run.check`, `run.notice` and any line type it does not know.
- **The reaper runs no pin check** (QVR-151 R8). The reaper family is outside QVR-151's sanitize-family constant.

## Decisions this plan locks

- **Failed renewal does not fail the run.** Each renewal and each miss is a task-log line (run id, clone id, new lease time, miss count; no values). A RUNNING matched task keeps its clone until N whatever the lease says. Renewal stops when `finishRun` begins, which covers both a normal end and SIGTERM. The timer is cleared in a `finally`.
- **Renewal timing.** `onCluster` fires before the restore request, and `isolateCluster` then waits up to 30 minutes for availability, equal to L. Start the timer when the restore call returns, not at `onCluster`. The tag set at create is now + L (replacing the fixed 2-hour `ttlIso`).
- **Bad JSON leaves.** A bad DOB, a bad `DATETIME`, and a bad `scrub_fake` leaf become **NULL** (key kept). A non-numeric child in a numeric object is a **key drop**, counted through the same path. Unreadable JSON outside the one NULL-allowed vendor column stays fail-closed (class B).
- **Scope report** is a named file, `edge-case-report.json`, inside the pack object and covered by the pack hash. Fields per checked column or JSON path: reason code, action (`blanked_to_null` or `json_key_dropped`), rows affected, non-NULL rows, share, where found (`preflight` or `write`), and a fixed description keyed by reason code. Every checked column is listed, including zeros. No raw values, raw ids, or per-row hashes in that file. The manifest, delivered with the pack, carries the same counts and up to 100 pepper-keyed original-id hashes per column, and holds nothing that cannot travel with the pack. `run.final` carries the same counts and hashes.
- **High share** is share > 1% of that column's non-NULL count. It sets a notice in the report, writes a `run.notice` audit line, and raises the notice-only alarm (infra PR). It never stops the run.
- **Serverless writer:** if the source writer has no provisioned class, the task fails closed before any create. Prod is provisioned today (`infra/envs/prod/aurora.tf`). No instance-class condition on `CreateDBInstance` (accepted cost call, BH147S3-13).
- **A failed tag read is not an expired lease.** On a `ListTasks`, `DescribeTasks`, `failures` entry or tag-read failure, delete clones past the hard cap, and delete a clone inside the cap only when its tag was read on this pass and its effective lease lapsed more than G ago. Delete nothing else. Then exit non-zero.
- **A failed audit write never blocks a delete.** Delete first, write the line, exit non-zero if the write failed.
- **The reaper is stateless.** No clone tag, no log read, no second read. The age floor is the only protection for a starting run.

## Lease and reaper

Config lives in one module, `infra/ops/sanitize/src/isolate/leaseConfig.ts`. Defaults: L = Lmax = 30 min, R = 10 min, G = 15 min, N = 24 h, reaper interval = 15 min. Validation: 1 min ≤ R < L/2, R < L ≤ Lmax ≤ 30 min, 5 min ≤ G ≤ 30 min, N > L and N ≤ 24 h, interval ≤ G. Changing a value is a code change reviewed like an IAM statement; not an env var, task override, or operator setting. The loader takes the candidate config as a parameter. Production entry points pass the module's constants; the CLI and the environment never reach the parameter, and a content test asserts `leaseConfig.ts` reads no `process.env` and the CLI forwards nothing into it. `start` refuses an invalid config. The reaper falls back to the defaults, still reaps, and exits non-zero. The interval constant is a second source of truth for `rate(15 minutes)` in `reaper.tf`; a content test asserts they are equal, so drift fails CI.

`runPipeline` owns renewal (timing under Decisions). Each renewal sets `quiver:ttl` to at most now + Lmax, on this run's cluster and instance. The reaper still reads the cluster tag.

**Per-clone inputs**, read once per pass:

- **Name guards** (kept from `isExpiredClone`): id starts `quiver-sanitize-`, contains neither `prod` nor `test`, and the cluster carries `quiver:sanitize-clone=true`. Anything else is never touched (BH121-8).
- **createdAt:** the earlier of `ClusterCreateTime` and the instance's `InstanceCreateTime`, never a tag. A cluster whose status is `creating` and has no create time yet is skipped as `creating` for this pass. A cluster in any other status with no readable create time is treated as past N: deleted as `hard-max`, logged as a data fault, and the pass exits non-zero (never a quiet skip of the hard cap).
- **Effective lease:** a readable tag gives min(tag, reaper-now + Lmax, createdAt + N). A missing or unparseable tag counts as lapsed at createdAt. The reaper's clock is the only clock.
- **Matched task:** the task whose run id equals the clone's `quiver:run-id`. List with `startedBy = quiver-sanitize-run` and `desiredStatus` of `RUNNING` and of `STOPPED` (paginated), then `DescribeTasks` in batches of 100 with `include: TAGS`. Filter to the run family from the described task (`taskDefinitionArn`), not from the list call, so correctness never depends on how `ListTasks` combines its `family` and `startedBy` filters (the API reference lists them as independent optional filters; a mocked-SDK contract test pins the request shape). The run id comes from the task tag `quiver:run-id`; if absent (a task started by the previous image), from the `SANITIZE_RUN_ID` override on the `sanitize` container's `overrides`.

**Rules, first match wins.** Delete reasons: `hard-max`, `task-stopped`, `lease-lapsed`, `garbage`, `task-missing`. Skip reasons: `teardown-in-progress`, `live`, `stop-grace`, `starting`, `creating`. Every delete and skip is one audit line. `creating` is only the cluster that is still `creating` and has no create time yet.

1. Cluster status `deleting`: skip, `teardown-in-progress`.
2. now ≥ createdAt + N: StopTask the matched RUNNING task if any, then delete, `hard-max`. A StopTask error still deletes and the pass exits non-zero.
3. Matched task RUNNING: skip, `live`. A garbage or lapsed lease changes nothing. A RUNNING task with another run id, or a reap task, protects nothing.
4. Matched task with `stoppedAt`: delete at stoppedAt + G, `task-stopped`; before that, skip `stop-grace`. The lease is not consulted.
5. Matched task STOPPING or DEACTIVATING: with `stoppingAt`, the same G rule from `stoppingAt`. Without `stoppingAt`, fall to rule 7 (the card's "first time the reaper sees it" would need state; the age floor covers it).
6. Matched task PENDING, PROVISIONING or ACTIVATING: skip `starting` until the effective lease has lapsed at least G ago and the clone is at least G old; then delete `lease-lapsed`, or `garbage` for an unreadable tag.
7. No usable match: delete `task-missing` once now ≥ createdAt + Lmax + G (45 minutes at the defaults), whatever the lease says. Younger: skip `starting`.

A far-future lease clamps to reaper-now + Lmax and never lapses on its own. Such a clone leaves by rule 4, rule 7 or the hard cap, never as `lease-lapsed` (AC 18).

**StopTask** only at rule 2, only from the reaper role. ECS supports `aws:ResourceTag` as a StopTask condition (confirmed in the ECS documentation on tag-based access control), so the tag is the IAM control, with the `ecs:cluster` condition. `start` tags the run task at `RunTask` with `quiver:sanitize-run=true` and `quiver:run-id`. The operator role gets `ecs:TagResource` only with `ecs:CreateAction = RunTask` and only those two keys. The job and reaper roles are denied `ecs:TagResource` and `ecs:UntagResource`. The scheduler target sets no `propagate_tags` and the reaper definition carries no `quiver:sanitize-run` tag, so reap tasks stay unstoppable (content tests). The code also checks the family, `startedBy`, and that the task's run id equals the clone's. A previous-image task has no tag, so a StopTask at N is denied; the delete still happens and the pass exits non-zero. Every stop writes a `task-stop` audit line, including a failed stop.

**Roles.** Today the schedule runs `aws_ecs_task_definition.sanitize`, so the reap task holds the job role. Change that:

- New file `infra/envs/sanitize/iam_reaper.tf` holds the reaper **task** role, `${name_prefix}-reaper-task`, distinct from the existing scheduler role `aws_iam_role.reaper`. Add it to the pinned file lists in [iamRoles.test.ts](infra/ops/sanitize/src/infra/iamRoles.test.ts) and [terraformContents.test.ts](infra/ops/sanitize/src/infra/terraformContents.test.ts); update "exactly four roles", the audit-Deny count, and the role count in ADR 0019. The role includes `deny_audit_log_mutation`.
- New task definition `aws_ecs_task_definition.sanitize_reaper`, family `${name_prefix}-reaper`, command `["reap"]`, the same `local.sanitize_image` and execution role, 256 CPU and 512 MB. Its environment has only region, cluster name, audit group name and run family name.
- The reaper role has only: `rds:DescribeDBClusters` (existing cluster-wildcard R8.7 pattern), `rds:DescribeDBInstances` and `rds:ListTagsForResource` on clones; `rds:DeleteDBInstance` and `rds:DeleteDBCluster` on the clone prefix with `quiver:sanitize-clone=true`; if teardown needs `rds:DeleteDBClusterAutomatedBackup`, that action only, scoped to clone resources; `ecs:ListTasks` and `ecs:DescribeTasks` with `ecs:cluster` (registered like the existing `ListTasks` row); the scoped `ecs:StopTask`; `backup:ListRecoveryPointsByResource` read-only, scoped to clone ARNs if supported and otherwise registered in R8.7; log-stream writes on `run/*` and `reap/*`. No tagging, create, pepper, S3 or KMS.
- Confirm whether `ecs:DescribeTasks` with `include: TAGS` needs `ecs:ListTagsForResource`. The DescribeTasks API returns tags in that response when `include` is `TAGS`; `ListTagsForResource` is a separate action. The AC 25 simulator case is the proof. If that call is denied without `ecs:ListTagsForResource`, grant it only on sanitize-cluster tasks (`ecs:cluster` condition), add it to this role list, and add it to the AC 24 contents test. If `ecs:DescribeTasks` alone allows the call, do not grant `ecs:ListTagsForResource`.
- The scheduler role's `RunReapTask` and `PassTaskRoles` switch to the reaper family, the reaper task role and the execution role. It can no longer pass the job role. The job role's `DenyStartTask` grows to the reaper family and role. The schedule becomes `rate(15 minutes)` and the description and runbook stop saying "hourly".

**Tag split** on the run role, replacing the single `RdsTagClone` statement:

- Tag-on-create only: keys `quiver:sanitize-clone`, `quiver:run-id`, `quiver:ttl`, with `Null` on `aws:ResourceTag/quiver:sanitize-clone`, on both cluster ARNs and `db:` instance clone ARNs, so it can never rewrite an existing clone. RDS authorizes tags passed on the create calls through `rds:AddTagsToResource`, which is why the statement exists.
- Renew only `quiver:ttl` (`ForAllValues:StringEquals` on `aws:TagKeys`), on cluster ARNs and `db:` instance clone ARNs already tagged `quiver:sanitize-clone=true` with the clone prefix. The AC 27 simulator case covers both resource types.
- No `RemoveTagsFromResource`. Explicit Deny of clone tag add and remove for the CI, operator and reaper roles.
- The old `RdsTagClone` statement is removed in the same apply (BH147P-7). With no real run before the apply, nothing runs against the old statement. A contents test asserts the renew statement lists only `quiver:ttl` and the create statement carries the `Null` condition. A contents test fails if the job role has any `rds:AddTagsToResource` statement other than these two (PR 6, AC 27).

**Audit and alarms.** The reaper task role writes `run/*` and `reap/*` streams in the QVR-121 audit group. It emits only `reap.delete`, `reap.skip` and `task-stop`, each with run id, clone id and reason, never values. A unit test shows the reaper's audit builder cannot emit `run.start`, `run.check` or `run.final`. A contents test shows the role's stream scope is `run/*` and `reap/*` (PR 3 builds the events; PR 6 asserts the role). The lines use a `reap/<pass>` stream. Each of these has a fixed log line and alarm, all through the existing metric-filter-plus-alarm pattern to the on-call topic: a failed reap, a clone with `DeletionProtection` on, a recovery point for a clone, a high-share `run.notice`, and a heartbeat. The heartbeat is a metric filter on one fixed `reap pass ok` line per pass, with an alarm that breaches on missing data over about three intervals and follows the schedule state. It catches a reaper that never starts (image pull, `PassRole`, a deleted schedule). The on-call topic is reached with `data "aws_sns_topic"` by name (`oncall-prod`, created by the prod stack's observability module in the same account), so there is no variable, tfvars value, or literal ARN. A content test asserts that.

**Previous-image clones.** A clone with the old 2-hour tag and no renewal is matched through the container override fallback. RUNNING keeps it until create + N; STOPPED deletes it at stop + G; no match makes it `task-missing` at create + 60 minutes. One unit test names this case.

**F2 bounds to test**, defaults: stopped clone gone within stop + 30 min; missing or unmatched clone gone within create + 60 min; any clone gone within create + N + one interval; on a lookup error, a lapsed lease gone within lapse + G + one interval; failed teardown blocks the next run for at most 30 min after stop; a clone with no readable create time and a status other than `creating` is deleted on the first pass. AC 31 is two cases: a 46-minute-old clone with no match is deleted, a 44-minute-old one is kept. `assertNoSanitizeCluster` now says 30 minutes, not "within the hour".

## Clone shape

In [cloneCluster.ts](infra/ops/sanitize/src/isolate/cloneCluster.ts), drop `INSTANCE_CLASS`. The **task** (`isolateCluster`) reads the source writer's class; `start` does not (BH147P-6). It uses `DescribeDBClusters` on the source for the writer member, then a new read-only `DescribeDBInstances` on `db:quiver-prod-aurora-*` (prod instances are `quiver-prod-aurora-<n>` per `infra/modules/aurora/main.tf`). Zero or several writers, `db.serverless`, or an unreadable class: fail closed before the create. `run.start` logs the class. `DenyProdTestRds` still blocks every prod write.

**On the restore call**, set: `BackupRetentionPeriod: 1`, `CopyTagsToSnapshot: false`, no log exports, `DeletionProtection: false`, `VpcSecurityGroupIds` equal to the sanitize group only, the subnet group unchanged, no `KmsKeyId` (same key as the source), and the sanitize cluster parameter group. **On the instance create**, set: one writer, the class read above, `PubliclyAccessible: false`, Performance Insights off, `MonitoringInterval: 0`, and the sanitize instance parameter group. If the read-back shows retention is not 1, provenance fails closed and tears the clone down on the first mismatch. `ModifyDBCluster` is used only for password rotation.

**Provenance** ([provenanceGate.ts](infra/ops/sanitize/src/isolate/provenanceGate.ts)) takes the cluster and the instance and fails closed on any mismatch. It reads: retention equal to 1, `CopyTagsToSnapshot` false, security groups equal to exactly the sanitize group, no log exports, no activity stream, deletion protection off, encrypted **with the same key id as the source**, one member, Performance Insights off, monitoring interval 0, not publicly accessible, the parameter group names, and the **tag-key set equal to exactly the three `quiver:` keys** (Additions beyond the card; a unit test with a copied source tag proves it). A failed gate tears the clone down before the watermark and before any write.

**One delete helper.** `teardownClone` is the single delete path for the run and for the reaper (a test asserts the reaper imports it, not a second implementation). It passes `SkipFinalSnapshot: true` and, on `DeleteDBCluster`, `DeleteAutomatedBackups: true`. The API reference defaults it to true unless an AWS Backup policy has a point-in-time rule, so passing it explicitly removes the doubt. The Aurora member delete takes no such flag. Contents tests show the run and reaper roles have no snapshot, export, global-cluster, replica or backup-replication actions. The backup-selection check is Manual step 5; the reaper's recovery-point alarm is the standing backstop.

## Bad values (Must, first; merge blocked on D1)

Same check functions for the value scan and for the writes. Class A problems (bad DOB, bad `DATETIME`, bad vendor-JSON leaf) become the quarantine ledger. Class B (structure and the checks below) stops the run with `table.column` and a count. No threshold stop. The class B list lives in one module (QVR-151 adds to it).

**Mechanical D1 gate (BH147P-2).** The addendum text is a committed file (`infra/ops/sanitize/determination-addendum-bad-values.md`). A constant `BAD_VALUE_ADDENDUM_SHA256` in code pins its hash. PR 1 merges with that constant `null`. Mark's own later commit fills it, together with an entry in [expert-determination.yaml](infra/ops/sanitize/expert-determination.yaml) naming Mark as determiner, and only after PRs 1–6 merge, PR 6 is applied, QVR-151 ships, and Manual steps 3–6 are done. The config `preflight()` for `source = 'prod-clone'` refuses when the constant is null, the file is missing, its hash differs from the constant, or the yaml record is absent or disagrees. `source = 'local'` is unaffected, so CI and the synthetic path work. Tests cover each refusal and one pass with a fixture pin. No agent edits the constant or the yaml record; the PR text says so. Extends AC 11.

**Naming.** [isolate/preflight.ts](infra/ops/sanitize/src/isolate/preflight.ts) is already the config preflight (mysqldump version, map, determination, run id). The new module is `src/badValues/`, function `scanBadValues`. The CLI phase stays `preflight` because card AC 5 and QVR-146 R9.5 name `--stop-after preflight`.

**What the scan covers (card R-BV-4), each with a class and a test.** AC 5's test iterates the exported class-B list, one planted value per kind, so a new kind without a planted case fails.

| Scan item | Class | Reason code or stop | Test |
| --- | --- | --- | --- |
| Every DOB (`id, date_of_birth`) | A | `dob_unreadable`, `dob_year_out_of_range` | AC 1, 14, 15 |
| `DATETIME` and `TIMESTAMP` values in columns the map transforms | A | `datetime_unreadable` | AC 1, 15 (new case) |
| JSON leaf types at `scrub_fake` and numeric-object paths | A | `json_value_unreadable` (blank), or key drop for a non-numeric child | AC 1, 3, 15 |
| JSON id paths and composite keys against source ids | B | stop with `table.column count=N` | AC 4, 5 |
| `host_type` codes against the codebooks | B | stop | AC 5 |
| Minimum id per remapped table (zero, negative, non-integer) | B | stop | AC 5 |
| Orphan counts over the ceiling | B | stop | AC 5 |
| Unmapped table or column, map or determination mismatch, watermark, identity probe, provenance | B | stop (existing) | AC 4 |

**Placement.** In `sanitizeConnection`, run it after `coverageGate`, `jsonPathWalk` and `assertSafeJsonIds`, before `transformAndCheck` and the watermark. It is read-only. Share the cursor with the JSON walk where both visit a column; otherwise log the scan time. `--stop-after preflight` works in **both** places the flag is parsed: `run`/`start` in [cli.ts](infra/ops/sanitize/src/cli.ts) (clone, probe, coverage, scan, teardown, print counts) and `transform --local`, because QVR-146's gate runs it locally. Extend the `StopAfter` union, the parser error and the usage text.

`generalizeDob` builds the date with `setUTCFullYear` so years 0001–0099 are detected and blanked, and a non-throwing classifier returns a reason code for the shared check functions. DATE columns already arrive as strings (`dateStrings: ['DATE']`), so a zero date is seen as text. The `DATETIME` `RangeError` comes from `textOrNull` in [applyColumnWrites.ts](infra/ops/sanitize/src/transform/applyColumnWrites.ts); a value that fails to parse there becomes NULL, counted as `datetime_unreadable`, in both the scan and the write path. Before coding, list the mapped `DATETIME` columns; the list is the fixture for the AC 1 case. The addendum's "known PHI column" wording covers it, as Blackhat noted. `datetime_unreadable` is the card's reason code for a bad `DATETIME` (R-BV-2, AC 15).

**Ledger.** An in-memory record replaces the quarantine helper table (AC 16). It holds only `table`, `column`, the keyed hash, the count and the reason code. No raw values and no raw ids. Original ids are held only long enough to hash. No helper table exists, and nothing about bad values is persisted to the clone. The manifest still records counts per reason code. A value first seen at write time is still blanked, counted, and hashed when the original id is known. The test asserts all four: the record's fields, no helper table, nothing persisted to the clone, and the manifest counts.

**Audit size.** `run.final` is one CloudWatch event, limit 256 KB. 100 hashes of 64 hex is about 7 KB per column. A test builds the worst case (every checkable column at 100 hashes) and asserts the line stays under 200 KB; if it cannot, shorten each hash to 32 hex or split into `run.quarantine` lines on the same stream. A failed `run.final` after a good pack is the worst outcome (`rethrowCleanup` reports a failed run). `buildRunFinal` has a fixed field list and `assertNoSecret` rejects any value containing `@`; add the new fields there, and add `run.notice` as its own builder.

**Log allowlist.** `logSafeError` drops any message that is not a closed pattern ([log.ts](infra/ops/sanitize/src/log.ts)). Add the `table.column count=N` message next to `COUNT_MESSAGE` and `ORPHAN_MESSAGE`, with a test that a cell-like value in the same position is dropped.

**Pack and fetch.** [packDump.ts](infra/ops/sanitize/src/pack/packDump.ts) still uploads one pack object and then the manifest. The pack object is a gzip whose contents are two named members, `dump.sql` and `edge-case-report.json`. The pack hash is the sha256 of that gzip, so the report is inside the pack and covered by the pack hash (R-BV-2(a), AC 3). It is not a second object, not a `PackSuffix`, and not a separate report sha256. The manifest also carries up to 100 pepper-keyed original-id hashes per column, plus the per-column counts with reason codes. It is delivered with the pack and holds nothing that cannot travel with it. The report file has no hashes. `fetchPack` refuses when the pack hash does not match the manifest. AC 2 and AC 3 scan the extracted report. A test shows `dump.sql` still restores. Packs made before this change have no report member and expire in 14 days. Local packs use the same two members inside the local pack. The runbook tells an operator who holds the pepper to read the hashes from the manifest and `run.final`. AC 3 asserts the report is that named file inside the pack, covered by the pack hash.

The map stays v6 and [expert-determination.yaml](infra/ops/sanitize/expert-determination.yaml)'s existing entries are untouched. Synthetic seed gets the AC 1 planted values. QVR-146's promote gate is not implemented here, but PR 1 creates the test files it requires.

## Speed work

Equivalence test on every slice that changes rows: same pepper, same synthetic input, same pack, and the restored schema still has every index.

PR 2 (measure):

1. **Visibility.** Per-table and per-statement timing and largest-table row counts. Lines hold phase, table, column label, row count and milliseconds only (BH-SPD-9). `logInfo` fields are not filtered, so a test asserts the new lines carry only those keys. Performance Insights stays off; use these timings plus `performance_schema` digest summaries (digest and timing only) read before teardown. There is no separate timing run: the first normal `start` after the cutover produces the numbers PR 7 needs.
2. **Dockerfile native-addon guard.** PR #79's Dockerfile change runs the pruner and build stages on `$BUILDPLATFORM`, on the claim that the prod dependency closure has no native addons. Add a `RUN` after the prod-deps step that fails the image build if the closure contains any `*.node` file or `binding.gyp`, so a later native dependency fails CI, not a wrong-architecture runtime. A content test asserts the guard is present. If QVR-146 builds on a native amd64 runner, `$BUILDPLATFORM` equals the target and the flag is harmless.

PR 4 and PR 5:

3. **Autocommit per table** in `assignSurrogates` and `applyRemap` (PR 4). Log each table as it finishes. `FOREIGN_KEY_CHECKS` stays restored in the existing `finally`. A failure now leaves a part-remapped clone, which is safe because the run tears the clone down (no resume) and the pack refuses unless every step completed in this run. A test kills a run between two tables and asserts no pack object exists.
4. **Sanitize parameter groups.** Terraform creates them in the infra PR (`require_secure_transport=ON`, slow log off; family equal to the source's engine family; relaxed durability only if the parameter exists for the current Aurora MySQL version, otherwise left out and noted in the ADR). PR 4's code carries their names as constants and passes them on `RestoreDBClusterToPointInTime` and `CreateDBInstance`; they are never attached later. A parity test checks the names against the Terraform. The infra PR removes the `quiver-prod-*` parameter-group grants from the task role and adds the prod groups to `DenyProdTestRds`. Provenance checks the group names, and the identity probe checks `@@require_secure_transport = 1`.
5. **Index.** Dropping `idx_sanitize_idmap_new` is safe on this tree: every reader of `_sanitize_idmap` filters on `table_name` (the primary-key prefix) or `old_id`; `new_id` is only selected. Edit `IDMAP_SQL` in [assignSurrogates.ts](infra/ops/sanitize/src/remap/assignSurrogates.ts). Re-grep before the PR.
6. **`unique_checks=0`.** If used, restore it in a `finally`, and add a post-load duplicate check on every unique index and a `GROUP BY table_name, new_id HAVING COUNT(*) > 1` scan of `_sanitize_idmap`. Any duplicate fails the run.
7. **`TRUNCATE`.** Runs on the throwaway clone during the sanitize step, before the dump. It would replace the `DELETE FROM` in [deleteRows.ts](infra/ops/sanitize/src/sql/deleteRows.ts) for `delete_rows` tables. It is not a drop-in: DDL with an implicit commit, resets `AUTO_INCREMENT`, refused for tables other tables reference, and skips `ON DELETE` actions. The card calls the gain trivial. Default is to leave `DELETE FROM`. Use `TRUNCATE` only if the first normal run's timings show `delete rows` is material, and then only for tables with no inbound foreign key and no child cascade in the live schema.

PR 7, second review checkpoint, after the first normal run's timings:

8. **Rebuild** the largest tables as `_sanitize_rebuild_*`, `INSERT ... SELECT`, indexes added after, one atomic `RENAME TABLE`, the old copy dropped in that step. Columns, keys, indexes, FKs, charset, collation and triggers match (`SHOW CREATE TABLE` plus trigger list). Dump Pass 1 becomes an allowlist of map tables, or coverage re-runs as an exact set match immediately before the dump. A leftover table that is not `_sanitize_*` makes the pack refuse.
9. **Parallelism** only after the rebuild. Every pooled connection hits the gate endpoint, then the identity probe and the watermark, before its first write. Stop on the first worker error.
10. **Memory.** Stream or chunk id permutations and whole-table map loads only if the timings show the 8 GiB task is at risk. The read-only redesign stays out of scope.

## Docs and tests

Whichever PR changes the behavior updates [docs/sanitized-data-operations.md](docs/sanitized-data-operations.md) and [docs/adr/0019-sanitize-pipeline-simplification.md](docs/adr/0019-sanitize-pipeline-simplification.md): the lease guardrails and the reason list, N = 24 h from the cluster create time, the 15-minute reaper (the runbook still says "up to three hours"), no manual or break-glass extension, the `reap/*` stream and the heartbeat, how to read the scope report, that the keyed hashes are in the manifest and `run.final`, the role count, and that the reaper task role writes `run/*` and `reap/*` while emitting only `reap.delete`, `reap.skip` and `task-stop`, the mechanical D1 gate, and the Manual steps table. The first-run lessons (buildx and `linux/amd64`, the full Identity Center role ARN in `operator_trust_role_arns`, staged `--stop-after`, immutable-tag pushes) go in PR 2, and `runbook.test.ts` asserts those headings exist. Run `pnpm updocs` in each PR that edits the runbook; the in-app copy must stay byte-identical. The first-run record ([docs/dev/sanitize-first-run-2026-11-01.md](docs/dev/sanitize-first-run-2026-11-01.md)) gets the one-time checklist items from Manual steps 3–6 with blanks for Mark; the builder does not guess the CloudTrail event id.

**Tests that change, not only new ones.** [reaper.test.ts](infra/ops/sanitize/src/isolate/reaper.test.ts) currently asserts a malformed `quiver:ttl` is **kept**; that inverts. The BH121-8 name-guard case stays. `iamRoles.test.ts` and `terraformContents.test.ts` change with the new role and family. `cloneCluster.test.ts`, `provenanceGate.test.ts`, `start.test.ts`, `runPipeline.test.ts` and `pipelineFixture.ts` all reference `quiver:ttl` or the fixed class and must be updated.

**Which PR carries which AC (card numbering).** A test that mirrors the code it tests does not count (R10); each criterion names a case that fails without the change.

| PR | Acceptance criteria and checks |
| --- | --- |
| 1 Bad values | 1, 2, 3, 4, 5, 7, 11 (with the mechanical gate), 14, 15, 16, the `run.final` size test, the log allowlist test, the restore-of-`dump.sql` test |
| 2 Measure | BH-SPD-9 line test, the Dockerfile guard test, the first-run lessons headings |
| 3 Lease and reaper | 6 (no resume path, content test), 8, 9, 12, 13, 17, 18, 19, 26, 28, 29 (reaper unit test), 31, hard-cap with a far-future lease, garbage lease with a non-RUNNING task, missing create time (status `creating` skips as `creating`; any other status deletes as `hard-max`), previous-image clone, the interval parity test, no `process.env` in the config module, the audit-builder test that the reaper cannot emit `run.start`, `run.check` or `run.final` |
| 4 Clone shape | 20, 21 (request shape), 22, 23, autocommit with a kill between two tables writing no pack, R-AUTO end to end (one `start` runs clone, scan, sanitize, pack, report, teardown with no human action) and an injected failure tearing down and reporting |
| 5 Cheap speed | `unique_checks` duplicate test with a planted duplicate, index equivalence, TRUNCATE tests only if adopted |
| 6 Infra bundle | 10 (all alarms and the on-call data source, no literal ARN), 24 (including the `run/*` and `reap/*` stream scope), 25, 27 (both resource types; the simulator script from Manual step 3; a contents test that fails if the job role has any `rds:AddTagsToResource` statement other than the two split statements), 29 (backup-selection check), 30, `aws:TagKeys` conditions on both tag statements, no prod parameter group in any allow statement, `require_secure_transport=ON`, heartbeat and notice alarms |
| 7 Rebuild and parallelism | Leftover non-`_sanitize_` table refuses the pack, `SHOW CREATE TABLE` and trigger list match, worker-error stop, the R-AUTO end-to-end test rerun |

Synthetic fixtures only; nothing under `_sandbox/` or `_localdata/`. A test pepper only.

## Open items for plan review

1. **QVR-146 coordination** (blocking PR 3's release, not its merge): two task definitions or one with an override. Default here is two families. Owner: Mark or LeBron.
2. **Mark:** sign the addendum before PR 1 merges. The hash pin is the last commit, after PRs 1–6 merge, PR 6 is applied, QVR-151 ships, and Manual steps 3–6 are done. Until that pin, preflight refuses every real run.

## What this plan does not do

- Sign or edit the addendum text, or fill the pinned hash. That is Mark's commit.
- Apply Terraform, run the policy simulator, or make any AWS call.
- Implement QVR-146's promote gate or pin guard, QVR-151's `start` check, table trimming, or the read-only redesign.
- Post to Linear or move the card.
