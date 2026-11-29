# ADR-0019 — The sanitize pipeline drops its extra keys and tables

**Status:** Accepted  
**Date:** 2026-10-29  
**Deciders:** mark.gidman@aa

## Context

The first sanitize pipeline (QVR-19 and QVR-20) shipped with more machinery than a job that runs a few times a quarter needs. It had a sanitize-only pepper key and a sanitize-only audit key in the security account, a DynamoDB lock table and a DynamoDB audit table, presigned download URLs, a snapshot fallback for the clone, byte sampling in the smoke checks, a practice-walk check, and three documents that each told part of the operator procedure. Every extra piece was one more thing to apply, review, and keep in step with the others. Blackhat and Bob reviewed the plan for QVR-121 and Mark accepted the trade below on 2026-10-29.

The non-negotiables did not change. The classification map, its coverage gate, and the determination hash are untouched; `classification-map.yaml` keeps its signed SHA-256, so there is no re-sign. All transforms and the keyed pepper stay. So do the census ZIP3 floor, the clone-only production mode with its provenance gate, aurora probe and IAM Deny, clone password rotation, SSE-KMS on every object, and the reaper.

## Decision

**One central key.** The pepper secret and the pack bucket use the central CMK. The sanitize keys are deleted. Separation of duties on that key is weaker than a dedicated key would give. We accept that, and we scope it instead: the task role may decrypt only through Secrets Manager and only for the pepper secret's encryption context; the operator may decrypt only through S3 and only for the pack bucket's encryption context; the pepper secret's resource policy denies everyone but the task role; the bucket policy denies `GetObject` to every principal except the operator role and the named break-glass roles, and denies an upload that names a different key or any encryption type other than `aws:kms`. The 14-day pack expiry is deliberately shorter than the 365-day audit records: the pack is a working copy that should not outlive its purpose, while the record of who took it and why must outlast it. The central key policy is not edited.

**No DynamoDB.** The lock table is gone. One live run is enforced by ECS instead: `start` refuses when a run task is already running, the task refuses when any other run task is running (it reads its own task ARN from the container metadata and refuses if it cannot), and the task refuses when any `quiver-sanitize-*` cluster exists. The error names the blocking cluster and says the reaper clears a finished clone. The lease is 30 minutes, renewed every 10 minutes by the running task, with a hard cap of 24 hours from create. The reaper runs every 15 minutes. The audit table is gone too. Both checks need read-only `ecs:ListTasks`, which has no cluster resource type, so it is registered as an R8.7 exception with the `ecs:cluster` condition as the compensating control.

**Audit in CloudWatch Logs.** One log group holds one JSON line per event: `run.start` before the clone call (fail closed), `run.final` in `finally` for every outcome including a SIGTERM abort, `fetch.purpose` before any download, and `fetch.outcome`. Retention is 365 days, the group has `prevent_destroy`, and it uses the CloudWatch Logs default encryption so the central key policy stays untouched. The job role writes `run/*` streams, the operator writes `fetch/*` and `start/*` streams, and the reaper task role writes `reap/*` streams only. The reaper emits only `reap.delete`, `reap.skip`, and `task-stop`. The operator cannot forge a run record. All five roles are denied the delete, retention, key, data-protection, and resource-policy actions on the group. A high share of unreadable values writes `run.notice` and does not stop the run. Keyed quarantine hashes stay on `run.final` with table, column, and reason. A line that would pass 200 KB continues on `run.quarantine` on the same stream. A start line with no final line means the run failed. Pack objects carry tags, and the read and write of the pack bucket is evidenced by S3 data events on the organization trail (see the runbook prerequisite).

**Five roles stay.** Job, execution, scheduler-invoke, operator, and the reaper task role. Collapsing them would erase the boundaries above, so statements are consolidated and every explicit Deny is kept and tested. The reaper task role is separate from the scheduler role that starts it.

**`fetch` replaces presigned URLs.** The operator runs `fetch`, which writes the purpose record first (before it reads the manifest or any object, and failing closed), reads the manifest, downloads the pack to temporary files with a per-run user agent, verifies the SHA-256, and renames into place. It refuses a manifest whose source is not `prod-clone`, and every refusal after the purpose record is written an outcome line of `refused`. No presigned URL is ever minted.

**Smoke is trimmed.** Byte sampling and the practice walk are removed. Shape, leak, schema, and guard checks stay, and so does the JSON inner-path comparison.

**Local mode.** `transform --local` runs the same transforms against a MySQL server on the same machine and writes a file pack labelled `local`. It builds no AWS client, accepts loopback hosts only, needs a 32-byte pepper, and refuses an unset database, an application database name, Aurora, and any server that looks like RDS. It is for synthetic data only. A `local` pack is never fetched from or uploaded to the production bucket.

**Restore.** A restore to a host that is not loopback needs `DB_SSL_CA_PATH` and verifies the server identity. A leading-slash host is refused. `--dev-operator` runs only against a local host.

**Snapshot fallback deferred.** When copy-on-write is unavailable the run fails with a named error and makes no snapshot call.

**One operator page.** `docs/sanitized-data-operations.md` is the runbook, also served in the app. The Terraform README and the package README link to it instead of repeating it.

**Prerequisite owned by Mark.** Enable S3 object-level data events for the pack bucket on the organization trail, with log-file validation on and retention of at least 365 days. No Terraform trail is created. The runbook allows no full `start` until the first-run record shows this.

## Amendment (QVR-147)

The clone uses its own parameter groups, family `aurora-mysql8.0`, with `require_secure_transport` on and the slow log off. Relaxed durability (`innodb_flush_log_at_trx_commit`) is omitted because that parameter is not set on the short-lived group. The unused surrogate index is dropped. Surrogate loads turn `unique_checks` off and then fail if a duplicate surrogate id exists. `TRUNCATE` was not adopted. Rebuilding the largest tables and running writes in parallel stay closed until a normal run records its timings. The bad-value addendum pin stays empty until Mark fills it, and a prod-clone preflight refuses until then. Tag on create and lease renewal are separate IAM statements. The reaper schedule, role, and task definition ship in one apply and are not applied by this change.

## Amendment (QVR-256)

Speed and visibility, with the same pack. The golden output stays byte-identical, and a golden that goes red is never fixed by editing its fixture.

Rebuilds and parallel writes were closed until a normal run recorded its timings. That closure is lifted for the parts below. The run now records its timings per phase, and the slices that change write order each prove the same pack against the golden at serial, one worker, four workers, and a small page size.

- **Set-based SQL.** Row loops in the assign, remap, and JSON-path phases become `UPDATE` and `INSERT ... SELECT` statements over helper tables. The pepper never appears in SQL text, the environment, or an argument list.
- **One remap pass per table.** Every non-unique foreign-key column of a table is rewritten in one statement, and the dangling checks of a table are one query. Unique-index columns keep the three-step shift.
- **Parallel writes.** Up to four tables are written at once, each on its own connection and transaction. A cross-worker test fails if a worker reads another table's written ids. Paging is by primary key only, with no catch or skip inside a page loop, and transactions never nest.
- **Operator read of a run.** `status --run` reads the task state, the run's audit lines, and the latest progress line of the task's own log. It prints phase names, table names, and numbers only. The operator role gets resource-scoped reads for those three sources. It gets no key grant: the task log group uses the central key. If the first `status` fails on decryption, the key policy goes back to security review before anything is widened.
- **Operator stop.** `stop --run` refuses any task without the sanitize run tag, in the client and in IAM. It writes `stop.intent` to a `stop/<run id>/<time>` stream before it calls `StopTask`, and fails closed if that write fails. The stop reason is a fixed string.
- **Still closed.** Rebuilding the largest tables, because the writes may no longer be the longest phase. Any change to the classification map or to the signed determination.

Accepted tradeoffs: `READ COMMITTED` for the write connections needs a `binlog_format` of `ROW` or `OFF` on the clone; there is no deadlock retry; the transaction scope is one per table; a stopped task is given ten seconds to finish its current statement before the process exits.

## Amendment (QVR-146)

CI builds the sanitize image. Two roles sit outside the five: `github-actions-sanitize-release` trusts the production `v*` subject and applies the pin, and `github-actions-sanitize-release-build` trusts the test subject and pushes only the test repository. The module's state policy is optional so the build role does not receive one, and a `moved` block keeps the test and prod deploy roles on the same policy address. The repository policy denies the seven repository-admin actions to every principal except an `ArnLike` pattern for the Identity Center permission set. `ecr:TagResource` stays on the push Deny, so the applier cannot edit repository tags. The release role can still plan an unchanged policy. `job_workflow_ref` is a later change to the existing OIDC subject template. The pin plan guard, the writer, and the workflow are a second pull request.

Q1: every `v*` release promotes the sanitize image. Q2: master builds only `quiver-sanitize-test`, and the release copies that digest into `quiver-sanitize` and pins it. There is no break-glass image principal. Q3: the build runs on every master push, with no path filter. Q4: a guarded CI apply on a `v*` tag is how the pin changes. Q5: recording the running image digest is a follow-up, not this change. Q6: both CI roles live in the sanitize stack, and the release role's state-bucket grant is a separate bootstrap apply. The build role has no state access. Q7: there is no break-glass image path. Q8: the build role trusts the test subject and the release role trusts the production `v*` subject. Q9: the promoted digest must equal the tested digest. Any difference fails the release. Q10: the image must pass the no-PHI start check before it can be promoted. Q11: `start` refuses until the pin matches, and that check is already merged. Q12: an API-only rollback leaves the pin unchanged, and `start` stays closed until a later release pins. Q13: a pin during a live run is accepted and documented, with no test, and the pin job does not wait for a clone to disappear.

A null digest renders the sentinel. The reaper schedule is `ENABLED` only when the pinned digest is a real digest, and `DISABLED` for null or the sentinel. The heartbeat alarm follows that schedule state. There is no bootstrap tag.

Promotion copies the test-repository digest into `quiver-sanitize` with `imagetools create` from that digest, then re-inspects and requires the top-level digest to match. The proof is the first green `sanitize-build` on the test repository. No scratch tag is pushed to `quiver-sanitize`. Provenance is `mode=max`. If ECR or KMS rejects attestations, that fact is added here when it happens. The primary lookup does not require the attestation. The rollback fallback fails closed until an attestation is stored.

An annotated tag whose message contains `Sanitize-Rollback: api-only` is a rollback marker. It is honored only when that tag's commit is an ancestor of the commit recorded in the deployed-release parameter, the sanitize lookup returned empty without error, and the pin is left unchanged. A forward commit or a lookup error fails the release. A normal release tag does not contain that line.

The pin plan guard allows an image-only replace of both task families to the same verified digest, and the reaper schedule's task-definition ARN to follow that revision. The first pin also allows the schedule to move from `DISABLED` to `ENABLED` and the heartbeat actions to move from false to true. It rejects the reverse move, a plan that changes only one family, two different digests, any change to environment, command, or role, any change to the schedule input or expression, any other alarm change, and any IAM diff, including a changed applier value.

## Cost

The central key is shared with other workloads, so a mistake in a scoping condition has a wider blast radius than it would on a dedicated key. The org trail is the only evidence of who read a pack object, and it lives outside this repository. One live run at a time means a second request waits for the first. With no snapshot fallback, a region where copy-on-write is unavailable cannot run the job at all.

## Revisit when

- A second operator group is added, or any audit finding concerns access through the shared key.
- Concurrent runs are needed.
- Copy-on-write is unavailable on two consecutive attempts.
- The organization-trail selector cannot be enabled.
