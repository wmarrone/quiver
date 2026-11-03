---
name: QVR-151 pin catch-up
overview: Build plan for QVR-151. One local change. start and the task refuse unless the latest sanitize revision's digest carries the deployed release's tags, the task is the revision that was checked, and the clone's migrations and safe-table columns match the image. The reaper loses run/* and alarms on an untagged clone.
todos:
  - id: pin-module
    content: Shared pin module, deployed-release format, fixture, and constants. The bootstrap tag and the 64-zero sentinel both refuse pin_missing before any image lookup, on start and on the task. No network in unit tests.
    status: completed
  - id: start-path
    content: Wire start, the rollout wait, start.check, stdout refusals, and the exact family:revision RunTask.
    status: completed
  - id: task-recheck
    content: Task re-check, run-id binding, refuse unless quiver:sanitize-run is exactly true, run.check before run.start, and the D1 gate inside the audited block.
    status: completed
  - id: schema
    content: R11 from the applied typeorm_migrations set, both documents committed, drift check immediately after the migrate step, local package-root lookup, cloud fixed paths only, Dockerfile copies them, class B.
    status: completed
  - id: reaper
    content: Duplicate run-id fault, including a task created after the clone and a null clone create time, and the untagged-or-wrong-value clone log line.
    status: completed
  - id: terraform
    content: Parameter and narrow PutParameter created by the row 3a release-prod apply, contents test fails unless the only infra/envs/test diff is the deploy-test Deny, IAM, denies, alarm, R8.7 rows, reaper stream narrowing, ADR 0019.
    status: completed
  - id: scripts
    content: Fix both check scripts so each prints pass only when every case passed, and cover fail and pass with a stubbed aws.
    status: completed
  - id: docs
    content: Runbook, consumer note, pnpm updocs.
    status: completed
isProject: false
---

# QVR-151 build plan

## Where the card stands

[QVR-151](https://linear.app/arrow-audiology/issue/QVR-151/sanitize-start-refuse-while-the-image-pin-lags-the-deployed-release) is **Reviewing Build Plan**, assigned to Mark, labels `human:dev`, `human:plan`, and `Feature`. The spec on the card is the source of truth. It was rewritten after QVR-147 merged (`eb2a76c2`). Bob's round 2, Blackhat's round 2, and LeBron's round 2 are OK with fold-ins. Those fold-ins are in this plan: release row 3a, the test-env diff guard, the `quiver:sanitize-run` task check, the local and cloud document paths, the null clone create time, the drift-check timing, and the rulings below. No question for Mark is open. Q1, Q2, and Q3 are decided. The plan review's PM calls are accepted: the two `run.check` lines and the documented Fargate metadata sample (decisions 3 and the index-pin paragraph), the Dockerfile copies the committed documents (decision 11), `run_id_mismatch` is binding until the live simulator proof (decision 12), `addendum_refused` is in the closed reason list (decision 4), and the prod deploy role gets a narrow `ssm:PutParameter` in this card, created by the row 3a release (§6). LeBron updates the card for R5, R6, and AC 5, and notes decisions 2, 3, 6, and 7 as accepted deviations. This pass does not edit the card.

Related: [QVR-146](https://linear.app/arrow-audiology/issue/QVR-146) owns the CI build, the pin, and the release-workflow writer. [QVR-147](https://linear.app/arrow-audiology/issue/QVR-147) has merged. This change does not edit the signed addendum. Mark's later D1 pin commit must contain the one R11 line the card quotes. [PR 89](https://github.com/arrow-audiology/quiver/pull/89) is the plan-only review. This session does not move the card.

The work lives in `infra/ops/sanitize`, `infra/envs/sanitize`, `infra/envs/prod`, and `infra/envs/test`. It is not a product API feature. The done bar is the card's acceptance criteria, PHI out of logs and audit lines, the runbook and ADR 0019 updated, and `pnpm updocs` for `docs/sanitized-data-operations.md`. Package coverage stays at the existing threshold. Tests follow R10.1 and R10.5 in `docs/dev/engineering-standards.md`: each one fails if the rule is removed, and each refusal has a negative case.

## Decisions this plan makes

The spec left these to the plan. They are choices, recorded so a review can overrule one without rereading the card.

1. **The task reads tags with `ecs:ListTagsForResource`, not `taskWithTags`.** Fargate's metadata v4 paths are the container, `/task`, `/stats`, and `/task/stats`. `taskWithTags` is documented for EC2, where it calls `ListTagsForResource`, and it is not a Fargate path. Family, revision, image, and image id come from `/task`, which needs no IAM. AWS defines `Family`, `Revision`, `Containers[].Image` ("the image for the container"), and `Containers[].ImageID` ("the SHA-256 digest of the image manifest"). The run-id tag is `ListTagsForResource` on the task ARN from that response. The resource is `task/quiver-sanitize/*` with the sanitize-cluster condition. `DescribeTasks` is the worse fit: it cannot be scoped to one task and would be another `Resource: "*"` exception. The reaper's existing `DescribeTasks` grant stays as it is.

2. **Audit lines store a digest, never an image reference.** `assertNoSecret` rejects `@` on every field except `operator_arn`. An ECR reference is `repo@sha256:…`, and the spec also forbids a registry URL on the refusal line. The check compares the full reference in memory (constant repo name, `@sha256:` plus 64 lowercase hex). `run.check`, `start.check`, and stdout record `sha256:` plus 64 hex. A value that fails that shape is the word `malformed`.

3. **There are two `run.check` lines (D1).** The pin check runs before the clone, so it cannot yet know the migration set. That line is written before `run.start`, with migration fields set to the fixed word `unread`. After the clone, `runPipeline` writes a second line on both an allowed and a refused schema check, with the migration head, the name-set outcome, and the safe-column outcome. `finishRun` writes the one `run.final`. A refusal's final carries the same reason code. Audit is append-only, so the second line does not replace the first. Both lines carry the same run id, the task id from `/task`, and the digest. LeBron updates card R6 and AC 5 to describe the two lines. This pass does not edit the card.

4. **The D1 Should is in this change.** Only `assertBadValueAddendum` moves into the audited `try`, still before the clone. `assertMysqldumpVersion`, `loadMap`, `assertDetermined`, and `assertRunId` stay before that `try`, in that order. `assertRunId` stays before any audit write, because the stream name depends on it. `buildRunFinal` requires the map's 64-hex hash, so the addendum check cannot stay buried in `preflight()`, where a throw would discard the map. A mysqldump, map, determination, or run-id failure stays outside the audited block and writes no line. An addendum failure writes `run.final` failed with reason `addendum_refused` and creates no clone. It does not write `run.check`, because the pin check has not run. A task where only the pin check refuses still writes `run.check` and `run.final`. `addendum_refused` and `sanitize_run_tag` are in the closed reason-code constant the format check uses. A test rejects a code that is not in that constant. LeBron adds both codes to card R5, and adds `addendum_refused` to AC 30. This pass does not edit the card.

5. **The baked commit is recorded and does not refuse.** The reason list has no code for a commit-file mismatch, and the spec makes that comparison a Should. This card's Dockerfile writes the commit to a file. `run.check` records it. `SANITIZE_COMMIT` is not read for this. A mismatch does not fail the run.

6. **The writer function ships here. The workflow call stays on QVR-146.** `steadyWriteDecision` is a pure function with the AC 22 fixture. `release-prod.yml` is not edited. Row 3a creates the parameter with value `unset`. Until QVR-146 calls the writer, every `start` refuses. The writer never creates the parameter. A missing parameter fails the writer before migrations.

7. **Two Shoulds stay deferred.** Readers do not call `GetParameterHistory`. R2a's grant is `ssm:GetParameter` on the one parameter and nothing else in the parameter store. The Management-account SCP is Mark's, applied by hand, same pattern as QVR-146. Neither is required for the acceptance criteria.

8. **The two sentinels and any other tag-pinned image split by the spec's codes.** The image whose last path segment is the tag `bootstrap` is `pin_missing`. QVR-146's unpullable sentinel, `sha256:` followed by 64 zeros, is also `pin_missing`. `pinClients` returns that code before it calls `DescribeImages`, and `evaluatePin` returns it again if a caller already fetched tags. `start` and the task both use that path, so neither asks ECR about either sentinel. Any other tag-pinned image is `pin_unresolved`. A digest that `DescribeImages` does not find is `pin_missing`.

9. **A duplicate run id is its own reaper fact.** Two non-stopped tasks with one run id fault the pass and delete that clone only at the hard cap. A RUNNING match whose task `createdAt` is after the clone's create time is the same fault, including a decoy started after the real task has stopped. The real task always predates its clone. A RUNNING match whose clone create time is null is the same fault, and it is not a live match. `earlierCreate` returns null when neither `ClusterCreateTime` nor the instance create time is a timestamp. That null must not fall through to `decideReap`'s `live` skip. A `creating` clone is skipped. Any other status is the existing null-create-time hard cap: stop every non-stopped task with that run id, then delete. A lapsed lease does not keep the clone by treating the match as live. At the cap the reaper stops every non-stopped task with that run id, then deletes. The reaper does not reuse `lookup: 'failed'`. That path also deletes a clone whose lease is past its grace, which would let a decoy destroy a clone that still has a running task.

10. **The reaper's family filter uses the same constant.** `SANITIZE_RUN_FAMILY` may be empty or equal `RUN_FAMILY`. Any other value faults the pass, and the reaper does not match clones against that other family.

11. **This card edits the Dockerfile. QVR-146 builds and verifies it.** The Dockerfile copies the two committed documents, `image-migrations.json` and `image-safe-columns.json`, and writes `image-commit` from the `SANITIZE_COMMIT` build arg. It does not scan `apps/api` and it does not generate either document. QVR-146 does not edit that file for the bake. Its CI build runs the Dockerfile, and its image check verifies the three files are present and valid. This card does not add a release workflow or a CI build job. LeBron changes QVR-146 R1.8 from "generated in the Docker build" to "copied from the committed, CI-checked file." This pass does not edit QVR-146.

12. **`run_id_mismatch` is the binding control until the live simulator proves the tag conditions, and it stays the binding control if they are unsupported (D3).** `RunSanitizeTask` still gains the two `aws:RequestTag` conditions. AC 26, the live simulator proof of those conditions, is met at first-run step 7, not at merge. From the first build until `policy-simulator.sh` prints `policy-simulator: pass` at that step, the task's `run_id_mismatch` check is the control that refuses a missing or different run id before the clone. The stubbed CI test does not prove what AWS honors. AC 9's simulator half and AC 26 are proven only by that live run, which is required before the first `start`. If the live simulator shows `ecs:RunTask` does not support those conditions (a tagged call is not allowed, an untagged call is not denied, or the condition key does not apply), the conditions are removed before the first `start` and `run_id_mismatch` is the only binding control. The runbook records the simulator result. An empty decision or an AWS error is `fail`, not proof.

13. **There is no prod migration-list check before the first start.** Mark, 7:29 AM CT. A legacy prod migration row makes runs refuse with `schema_mismatch`. That fails closed. This plan adds no step that compares prod's migration list before the first `start`.

### Rulings

These are already decided.

- **D1.** Two `run.check` lines. The pin line is written before `run.start`, with migration fields `unread`. The second line carries the migration fields after the clone. Decision 3.
- **D2.** The R8 metadata sample is the first real `run.check`. A `/task` shape other than the documented one fails closed. The metadata fixture in §3.
- **D3, decision 12.** AC 26 is met at first-run step 7, not at merge. If `RunTask` does not honor the tag conditions, those conditions are removed and `run_id_mismatch` is the only binding control.
- **D4.** The closed reason list includes `addendum_refused`. Decision 4.
- **No prod migration-list check before the first start.** Decision 13. A legacy row refuses with `schema_mismatch`.

## What stays on QVR-146

- The release workflow writes the parameter: `deploying` before migrations, `steady` only when `steadyWriteDecision` returns allow. A circuit-breaker rollback writes nothing. The Q12 rollback path uses the same call. The writer never creates the parameter. A missing parameter fails the writer before migrations. Row 3a creates it first: release-prod runs Terraform after migrations, and this writer runs before them.
- The pin job reads only this parameter and imports this card's fixture and pattern.
- The account-wide test that no task definition under `infra/` carries a secret-looking plaintext environment value. This card's `ecs:DescribeTaskDefinition` exception names that test as its compensating control.
- This card edits `infra/ops/sanitize/Dockerfile` so the image copies the committed migration document and the committed safe-column document, and writes `image-commit` from the build arg. QVR-146 builds that Dockerfile in CI and verifies the three files. It does not edit the Dockerfile for the bake. This card does not add a release workflow or a CI build job. LeBron changes QVR-146 R1.8 to "copied from the committed, CI-checked file." This pass does not edit QVR-146.
- The QVR-146 build role and sanitize release role do not exist yet. This card leaves a deny document they must attach. The contents test fails if a role with either name appears under `infra/` without that deny.

## Order of work

One change, in this order. Tests land with the slice they lock. No new environment variable can skip or weaken a check (R6: the targets and the wait bounds are constants).

### 1. Shared module

New directory `infra/ops/sanitize/src/pin/`.

| File | Responsibility |
| --- | --- |
| `targets.ts` | `RUN_FAMILY = 'quiver-sanitize'`, `REAPER_FAMILY = 'quiver-sanitize-reaper'`, `SANITIZE_REPOSITORY = 'quiver-sanitize'`, `DEPLOYED_RELEASE_PARAMETER = 'quiver-prod-deployed-release'`, `BOOTSTRAP_TAG = 'bootstrap'`, and the sentinel digest `sha256:` plus 64 zeros. `assertConstant(actual, expected)` refuses with `pin_unresolved` when a configured value is present and different. Empty means "use the constant." |
| `deployedRelease.ts` | The one pattern `^(deploying\|steady) [0-9a-f]{40} v[0-9]{4}\.[0-9]{2}\.[0-9]{2}\.[0-9]+$`. `parseDeployedRelease` returns the state, commit, and tag, or `deployed_unreadable`. |
| `steadyWrite.ts` | `steadyWriteDecision({ releaseCommit, appliedRevision, deployment })`. Allow only when there is exactly one deployment, it is PRIMARY, its rollout is COMPLETED, that deployment's task definition is the revision this job just applied, and that task definition has `QUIVER_COMMIT_SHA` equal to this run's commit. A different revision refuses even when the commit matches. Anything else, including a rollback onto the previous revision, returns refuse. QVR-146 AC 43 imports this function, so the signature is the cross-card contract. |
| `deployedReleaseFixture.ts` | Steady, deploying, placeholder, empty, extra field, extra whitespace, uppercase hex, missing. Imported by this card's tests. QVR-146 imports the same module. |
| `pinCheck.ts` | Pure `evaluatePin(input) -> { outcome: 'allowed', compared } \| { outcome: 'refused', reason, compared }`. No AWS SDK calls. Callers pass already-fetched values. |
| `pinClients.ts` | The AWS reads: one `DescribeTaskDefinition` of the family constant (latest ACTIVE), one `GetParameter`, one `DescribeImages` by digest. The `bootstrap` tag and the 64-zero sentinel return `pin_missing` before `DescribeImages`. Per-call timeout 10 seconds. One pass's deadline is 60 seconds, not counting the rollout wait. Access denied and validation errors are not retried. Other errors retry 3 times with backoff, then `lookup_failed`. An unknown digest is `pin_missing`. |
| `rolloutWait.ts` | Bounds are constants: interval 10 seconds, cap 15 minutes. While the parsed state is `deploying`, sleep and re-read. At the cap, or when the state becomes `steady`, return. The caller then runs `evaluatePin` once more from scratch and uses only that pass. |
| `imageSchema.ts` | Load and validate the baked documents from fixed paths. Cloud reads only `/opt/sanitize/image-migrations.json`, `/opt/sanitize/image-safe-columns.json`, and `/opt/sanitize/image-commit`. Local `transform` reads the two committed JSON documents from the package root `cli.ts` already uses for `classification-map.yaml`: `join(packageRoot(), 'image-migrations.json')` and `join(packageRoot(), 'image-safe-columns.json')`. Local does not read `/opt/sanitize` and does not require `image-commit`. A missing or malformed document is a refusal, not a default. An environment value that names any of the three paths refuses `pin_unresolved`. |

`evaluatePin` allows only when all of these hold:

- the described revision is `quiver-sanitize:<digits>`
- its sanitize container image matches `<path>/quiver-sanitize@sha256:<64 hex>`, is not the `bootstrap` tag, and is not the 64-zero sentinel
- the parameter parsed as `steady`
- `DescribeImages` on that digest lists both `pinned-<commit>` and the deployed `v*` tag

Otherwise it returns the R5 code. It never treats the task definition's own digest as the published digest. The revision is the one `DescribeTaskDefinition` of the family constant, which is the latest ACTIVE revision. Nothing lists revisions. The task-side call passes the revision and image reference from metadata; a mismatch with the described pin is `image_not_pinned` before the tag check.

### 2. `start`

`start` in `cli.ts` keeps reading the cluster, subnets, security groups, and operator ARN from the environment. The task-definition family, the parameter name, and the repository may only repeat the constants.

`startRun` in `start.ts` becomes:

1. `assertNoLiveRun`
2. `generateRunId`
3. Resolve the pin. The `bootstrap` tag and the 64-zero sentinel refuse `pin_missing` before `DescribeImages`. A `deploying` parameter waits inside `rolloutWait`, then the whole check runs again.
4. Write one `start.check` on `start/<run id>`, for a refusal and for an allow. A failed write refuses `audit_failed` and does not call `RunTask`.
5. On allow, `RunTask` the exact `family:revision`, with `quiver:sanitize-run=true`, `quiver:run-id` equal to that same run id, and the existing container environment overrides. The command override for `--stop-after` stays. There is no flag that skips the check.

A refusal calls `logInfo` with the reason code and the compared fields, then throws. `reportCommandFailure` still drops arbitrary error text. The `logInfo` line is what the operator sees. AC 16 drives `main` through that path.

Compared fields on the line and on `start.check`: reason, pinned commit, release tag, digest, deployed commit, deployed tag, family, revision, and the wait duration. Unreadable sides are the word `unreadable`. Format failures are `malformed`.

### 3. The task

`runPipeline` order becomes:

1. `assertMysqldumpVersion`, then `loadMap`, then `assertDetermined`, then `assertRunId`, in that order. A failure here stays outside the audited block and writes no audit line. `assertRunId` stays before any audit write, because the stream name depends on it.
2. Build the run state from that map.
3. Enter the audited `try`.
4. Run `assertBadValueAddendum` only. On failure, `finishRun` writes `run.final` failed with `addendum_refused`. No `run.check`, and no clone.
5. Refuse `pin_unresolved` when the task environment names a family, parameter, repository, or any of the three image-document paths other than the constants. The check still reads the family, revision, and image from metadata, and the deployed release from the constant parameter.
6. Read `/task` and `ListTagsForResource`. A `ListTagsForResource` error refuses `lookup_failed` before the clone. Run the shared `evaluatePin`. The `bootstrap` tag and the 64-zero sentinel refuse `pin_missing` here, before any image lookup, the same as `start`. Do not wait. `deploying` is `api_deploying` immediately.
7. Refuse `run_id_mismatch` when the `quiver:run-id` tag is missing, differs from `SANITIZE_RUN_ID`, or fails `RUN_ID_PATTERN`. The audit line stores `malformed` rather than the raw tag. Also refuse before the clone unless `quiver:sanitize-run` is exactly `true`. A missing tag and any other value are the same refusal, reason `sanitize_run_tag`, because the reaper's hard-cap `ecs:StopTask` allows only that tag value. The test covers a missing tag, a value other than `true`, and the value `true`, which does not refuse on this check.
8. Write the first `run.check`, with migration fields `unread`, the task id from `/task`, and the digest. On refusal, `finishRun` writes the one `run.final` with that reason and does not clone.
9. Write `run.start` with that same task id, then the existing `executeRun`.

`sanitizeConnection` throws on a schema or safe-column refusal. It writes no audit line and it does not tear a clone down. It takes an optional `onSchemaChecked` callback and calls it after the migration check and the coverage-gate column check have both passed, before the bad-value scan and the dump. The cloud callback writes the allowed second `run.check`. The local path passes no callback. `runPipeline` catches a later throw, including the pre-dump column check, and writes a refused `run.check`. The existing `finally` calls `finishRun`, which writes the one `run.final` and tears the clone down. The local path has no `runPipeline` catch, so the same throw ends the run with no audit line and no pack.

`run.final` gains a `reason` field and the task id from `/task`. Success and the existing failure paths use null for `reason`. The "start with no final means failed" reader is unchanged. Nothing else writes `run.final`. `run.check`, `run.start`, and `run.final` carry the same task id. A direct tagged `RunTask` whose environment and tag both name some other run writes on that run's stream. The runbook says a run stream whose lines carry two task ids is a decoy.

`operator_arn` on `run.check` stays the override value. The line adds `operator_arn_source: 'supplied'`. The runbook says the authoritative actor is the CloudTrail `RunTask` event.

The reaper command does not run this check.

Metadata fixture, for the index-pin case (D2): `Image` ends in `@sha256:` plus one 64-hex digest, `ImageID` is `sha256:` plus a different 64-hex digest, `Family` is `quiver-sanitize`, `Revision` is digits. The check allows when the reference and revision match the pin, and `run.check` records the reported image id as `sha256:` plus hex or `malformed`. This is the documented Fargate shape. The R8 metadata sample is the first real `run.check` from the first `start`. A `/task` body that lacks `Family`, `Revision`, `Containers[].Image`, or `Containers[].ImageID`, or that puts them in another shape, fails closed: the task refuses before the clone and does not treat the missing fields as a match. This plan does not start a task.

### 4. Schema match (R11)

Inside `sanitizeConnection`, after the existing config load and before `coverageGate`:

- Read `name` and `timestamp` from `typeorm_migrations`. A missing table, an empty table, a head that is not 13 digits, or a baked document that fails validation throws `schema_mismatch`.
- Throw unless the set of `name` values equals the baked set and the max timestamp equals the baked head. Equal heads with an extra older-timestamp name still throw. This is the out-of-order case. `scripts/migration-lint.ts` only sorts names, so the head alone is not the check.

`assertLiveColumnsMapped` keeps skipping `safe` tables. A `safe` table cannot list columns, so dropping that skip would fail every real `safe` column as `unmapped_column`. A new check, called from the coverage gate and again immediately before the dump, throws `safe_column_unknown` when a live column on a `safe` table is absent from the baked column set. A column that is in the snapshot passes without a map entry. `coverageGate.test.ts` currently expects an unknown safe column to pass; that test is updated to expect `safe_column_unknown`.

Both codes go into `CLASS_B_STOPS`, with `requireClassB` at each throw. The comment on `classB.ts` stops pointing at a `PLANTED` list. The list test is not the proof. The proof is a real `sanitizeConnection` on a migrated synthetic database, same style as `preflightSmoke.integration.test.ts`, for the migration mismatch, the out-of-order name, the unknown safe column, and the local path. One of those tests adds a column on a `safe` table after the coverage gate passes, through `onSchemaChecked`, and asserts `safe_column_unknown` with no pack. That test fails if the check before the dump is removed.

The generator `infra/ops/sanitize/src/pin/generateImageSchema.ts` is one function. The package script is `pnpm --filter @quiver/sanitize generate:image-schema`. It reads the database `sanitize-integration` already migrates with `pnpm --filter @quiver/api migration:run`. It does not scan `apps/api/src/migrations`.

- Migration document: `name` and `timestamp` from `typeorm_migrations` on that database. Head is the max timestamp. The set is the names TypeORM applied. `1745645100036-ArrowSpeechIndexViewerFeature.ts` is marked `@migration-unregistered`, sets `name`, and is not in the `migrations:` array of `apps/api/src/db/data-source.ts`, so it is absent. A directory scan would bake that name, and every prod run and every local run would refuse `schema_mismatch`.
- Safe-column document: `information_schema` on that same database, for tables the map classes `safe`.

Both files are committed generated output: `infra/ops/sanitize/image-migrations.json` and `infra/ops/sanitize/image-safe-columns.json`. The `sanitize-integration` job (`.github/workflows/ci-pr.yml`) runs the migration-list drift check immediately after the step "Migrate the real schema on MySQL 8.0", before the coverage-gate step drops that database. Today that drop is the step at lines 270–276, whose comment says the suite drops `DB_NAME`. The check fails if either committed file differs from that freshly migrated database. A database a later step has dropped is not the input. The failure line is `image schema drift: run pnpm --filter @quiver/sanitize generate:image-schema and commit the result`. That is what master enforces: the job is red on a drift, and QVR-146 R1.6 / R9.5 pushes no sanitize image unless `sanitize-integration` is green on that exact SHA. A plan-only pull request skips the job. An implementation change does not. An API developer runs that command against a freshly migrated database when a migration or a map change touches either file. The sanitize run itself has no new manual step. There is no prod migration-list check before the first `start` (decision 13).

The tests replace the directory self-compare. The baked set equals the names and the max timestamp on that migrated database. The unregistered file is absent. A newly registered migration without a regenerated file fails the drift check.

`@quiver/sanitize` does not depend on the API package, so `turbo prune` drops `apps/api`. This card edits `infra/ops/sanitize/Dockerfile`. The runtime stage copies the two committed documents. It does not scan `apps/api`. It writes `image-commit` from the `SANITIZE_COMMIT` build arg. That arg is the image build's argument, not an environment variable the task can override. The three image paths are the constants in `imageSchema.ts`. `SANITIZE_MAP_PATH` and `SANITIZE_DETERMINATION_PATH` stay environment values. The three document paths do not, because a `RunTask` override can change an environment value. QVR-146 does not edit this Dockerfile. Its CI build runs it, and its image check verifies `/opt/sanitize/image-migrations.json`, `/opt/sanitize/image-safe-columns.json`, and `/opt/sanitize/image-commit`. This card does not add that CI job. Loading either document still refuses when the file is missing or malformed. Local `transform` and the image read the same two JSON documents. Local resolves them from the package root, the parent of the compiled module directory, the same root `cli.ts` uses for `classification-map.yaml`. The image reads only the three fixed `/opt/sanitize` paths. A test fails if the cloud loader opens any other path, including a path taken from the environment. Neither path migrates a scratch database to build its expectations. A test fails if the generator's output for the checkout differs from the committed files.

`safe_column_unknown` names the table and column in the task log only when both match the closed identifier pattern already used by `log.ts`. The audit line carries the reason code, not the column list.

### 5. Reaper

R12 is IAM and docs only. The reaper already writes `reap/<pass id>` and `buildReapEvent` already rejects run events.

`reap()` compares `SANITIZE_RUN_FAMILY` with `RUN_FAMILY` before it lists tasks. Empty uses the constant. A different value faults the pass.

R13: `TaskView` gains `createdAt` from the described task. It does not have that field today. In `considerClone`, before `matchClone` is treated as live, three cases set a duplicate fact on that clone and set the pass fault. Two or more tasks with the same run id are not `STOPPED`. A RUNNING match whose `createdAt` is after the clone's create time is the same fault, including a decoy started after the real task has stopped. The real task always predates its clone. A RUNNING match whose clone create time is null is the same fault. `earlierCreate` returns null when neither create time is a timestamp, and that null is not a live match. `decideReap` must not return `live` for it. A `creating` clone is skipped. Any other null-create-time status is the hard-cap delete. `decideReap` deletes a clone with a known create time only at the hard cap and skips it otherwise, including when its lease is past the grace. At the cap, `applyDecision` stops every non-stopped task with that run id, then deletes. Today it stops only `matched.taskArn`, and `matchClone` returns the first task. Other clones in the pass keep the normal rules. The pass still logs `reap pass failed`, which is the existing alarm. Tag match stays first. A test covers a null clone create time with a RUNNING match for status `creating` (fault, not `live`, no delete) and status `available` (fault, not `live`, stop every matching task, then delete).

R14: the log is emitted from the `acceptedId` return when the name is `quiver-sanitize-*`, `TagList` was read, and `namedClone` is false. That covers a missing `quiver:sanitize-clone` tag and any value other than `true`. Names containing `prod` or `test` return earlier and do not log. A task cannot create a clone with those names, so that path never reaches this log. `considerClone` returns before any later log when `acceptedId` returns undefined, so a log added after that call never runs. The line is `logInfo('reap untagged clone', { cloneId })`. It does not fault the pass. Unit cases cover an absent tag and the value `false`. The metric filter and its own alarm match the existing reap-failed alarm, on the same task log group, pattern `"reap untagged clone"`. The line has no tag values.

### 6. Terraform and IAM

**Parameter.** `infra/envs/prod` creates an `aws_ssm_parameter` named `quiver-prod-deployed-release`, type `String`, no key. The value is `unset`, which fails the format check. `lifecycle { ignore_changes = [value] }` so a later prod apply does not overwrite a real write. A parity test reads this name and `DEPLOYED_RELEASE_PARAMETER`.

**Who may write.** `github-actions-deploy-prod` gains one `aws_iam_role_policy` in `infra/envs/prod/iam_github.tf`, the same shape as the existing policies on that role: `ssm:PutParameter` on the one parameter and no other SSM action. The allow is a no-op while `AdministratorAccess` is attached, and it is the grant that remains after QVR-137. The deploy role being an administrator is out of scope for this card. That residual is QVR-137. The runbook still names it until then. `terraformContents.test.ts` already reads that file. The contents test (AC 9 and AC 21) fails if the allow is missing or wider than `PutParameter` on that parameter. Every other role in the R0 list gets an explicit Deny on `ssm:PutParameter`, `ssm:DeleteParameter`, `ssm:DeleteParameters`, `ssm:LabelParameterVersion`, `ssm:AddTagsToResource`, and `ssm:RemoveTagsFromResource` for that one parameter ARN:

- sanitize operator, job, reaper task, reaper scheduler, execution
- `github-actions-deploy-test`
- the deny document QVR-146's two future roles must attach

**Test env.** `deploy-test.yml` applies `infra/envs/test` on every push to master, so a post-merge plan review cannot stop an unexpected test change. The only allowed change under `infra/envs/test` is the Deny on `github-actions-deploy-test` in `infra/envs/test/iam_github.tf`, for the parameter write actions listed above. `terraformContents.test.ts` runs `git diff` against the merge base for `infra/envs/test` and fails unless that is the only diff: any other path under that directory fails, and any other hunk in `iam_github.tf` fails. A missing Deny, a wider Deny, a task definition, an image pin, and a schedule change fail that same test.

**Who may read.** `ssm:GetParameter` on that parameter only, for the operator role, the job role, and a small policy document the QVR-146 pin-job role will attach. No `GetParameters`, no `GetParametersByPath`, no writes, no key actions.

**Images and task definitions.** Operator and job: `ecr:DescribeImages` on the `quiver-sanitize` repository only. Operator and job: `ecs:DescribeTaskDefinition` on `*`, with a new R8.7 row. Compensating control: the QVR-146 content test. No pulls, no `BatchGetImage`, no task-definition listing.

**RunTask tags.** `RunSanitizeTask` gains `aws:RequestTag/quiver:sanitize-run` = `true` and `aws:RequestTag/quiver:run-id` present (`Null` = `false`). `TagStartedTask` stays as it is. These conditions are the IAM control when the live simulator shows a tagged `RunTask` allowed and an untagged `RunTask` denied. Decision 12 covers the result when `ecs:RunTask` does not support them.

**Own-task tags.** Job role: `ecs:ListTagsForResource` on `task/quiver-sanitize/*` with the sanitize-cluster condition. The reaper does not receive the new reads. R15's simulator shows an untagged `RunTask` denied, a tagged `RunTask` allowed, `ListTagsForResource` allowed on a sanitize task and denied on `*`, and the reaper denied `run/*` and allowed `reap/*`. The same script denies `ssm:GetParameter` on any parameter other than `quiver-prod-deployed-release`, and denies `ecr:DescribeImages` on any repository other than `quiver-sanitize`, for the operator role and the job role. It also denies the reaper task role `ssm:GetParameter`, `ecr:DescribeImages`, `ecs:DescribeTaskDefinition`, and `ecs:ListTagsForResource`. If the simulator shows `ecs:cluster` is not a condition key for `ListTagsForResource`, the resource stays `task/quiver-sanitize/*`. It is not widened to `*`.

**Audit streams.** Operator allow adds `start/*` and keeps `fetch/*`. Reaper `AuditReapWrite` drops `run/*`. Job keeps `run/*` and is the only sanitize role that has it. `STREAM` in `auditRecord.ts` gains `start/<YYYYMMDD>-<8 hex>` with no suffix, and rejects `start/x/y`. `run.check` is a run event. `buildReapEvent` cannot emit it.

**Alarm.** The untagged-clone filter and alarm in `infra/envs/sanitize/alarms.tf`.

**Org trail.** `PutParameter` is a management event. `org-trail-check.sh` already requires management events and fails if RDS is excluded. This change also fails if an advanced selector excludes `ssm.amazonaws.com`. That is the confirmation that a parameter write is recorded. The script does not create a trail.

**R8.7.** One new row: `ecs:DescribeTaskDefinition` on `*` for the operator and job roles. Justification: the API has no resource-level permission for that action. Compensating control: QVR-146's plaintext-environment content test, plus the code reading only the `quiver-sanitize` family. `ListTagsForResource` is resource-scoped, so it is not an exception. The `Resource "*"` expects in `terraformContents.test.ts` for `iam.tf` and `iam_operator.tf` (today only `EcsListRunTasks`) gain the new `DescribeTaskDefinition` sid. `auditLogTerraform.test.ts` keeps the job role on `run/*` only and gains the reaper task role on `reap/*` only.

### 7. Scripts

`policy-simulator.sh` uses `#!/usr/bin/env bash`. An empty or unknown `EvalDecision` fails both `is_allowed` and `not_allowed`. The script calls `aws iam get-role` for every role input first and fails if any is missing. It prints `policy-simulator: pass` and exits 0 only when every case passed. Any other result prints `policy-simulator: fail` and exits non-zero.

`org-trail-check.sh` keeps a POSIX shell if the bash-only syntax is not needed. An empty trail name, an AWS error, or a selector that excludes SSM prints `org-trail: fail` and exits non-zero. The early `exit 0` on a missing trail name goes away. It prints `org-trail: pass` and exits 0 only when the trail records management events and no selector excludes `ssm.amazonaws.com`.

A test puts a stub `aws` on `PATH`. It asserts the `fail` line for an error, an empty decision, and a missing role, and it asserts the `pass` line when every stubbed case succeeds. For `RunTask` it asserts the exact invocations and context entries, untagged and tagged: `aws:RequestTag/quiver:sanitize-run`, `aws:RequestTag/quiver:run-id`, `aws:TagKeys`, and `ecs:cluster`. It also asserts the reaper task role is denied `ssm:GetParameter`, `ecr:DescribeImages`, `ecs:DescribeTaskDefinition`, and `ecs:ListTagsForResource`. Every case passes `aws:RequestedRegion` set to `us-east-2`. That context does not prove the Management-account SCP. The SCP stays the deferred Should in decision 7. The stub is what CI runs. It does not prove what AWS honors. AC 9's simulator half and AC 26 are proven only by the live scripts at first-run step 7, not at merge, before the first `start`. Both scripts must print their `pass` line and exit 0. A run that was only recorded, or that printed `fail`, does not complete the step. Until that live proof, `run_id_mismatch` is the binding control. If the live simulator shows `RunTask` does not honor the tag conditions, those conditions are removed and `run_id_mismatch` is the only binding control (decision 12).

### 8. Docs

`docs/sanitized-data-operations.md` and the sentence in `docs/dev/sanitized-data.md` that says a new safe column does not stop a pack:

- `start` compares the deployed-release parameter with the registry tags on the pinned digest. There is no manual pre-run check and no override.
- Each reason code, including `addendum_refused`, and what clears it: a later release that pins, or a schema that matches the image. A release stuck at `deploying` clears only when a later release writes `steady`. An unpinned addendum clears when the D1 pin commit is in the image.
- The coverage gate still does not walk a `safe` table. The baked column set is what stops a new column (`safe_column_unknown`). A change that adds no migration and no column is still invisible to both checks.
- `docs/dev/sanitized-data.md` names `pnpm --filter @quiver/sanitize generate:image-schema` and quotes the CI failure line `image schema drift: run pnpm --filter @quiver/sanitize generate:image-schema and commit the result`. Regenerating needs a freshly migrated database, the one `migration:run` just applied. A database a later CI step has dropped is not that input. That is the one new step for an API developer. The sanitize run itself has no new manual step. There is no prod migration-list check before the first `start`.
- `run.check` is the record of what ran. `start.check` is advisory. `operator_arn` on the run line is the value `start` supplied. CloudTrail's `RunTask` event is the actor. A run stream whose lines carry two task ids is a decoy.
- Until QVR-137, an administrator can write the parameter and can write `run/*`. The narrow `ssm:PutParameter` allow on the prod deploy role is what remains after that. The runbook says so.
- A `quiver-sanitize-*` cluster whose `quiver:sanitize-clone` tag is absent or any value other than `true` raises the alarm. IAM cannot delete it. A person deletes it.
- The runbook's first-run gate requires `policy-simulator.sh` to print `policy-simulator: pass` and `org-trail-check.sh` to print `org-trail: pass`, each exiting 0. A recorded result is not enough. The gate is one-time, at first-run step 7, not at merge and not a step at each `start`. Until that proof, and if the simulator shows the tag conditions are unsupported, the conditions are removed and the runbook names `run_id_mismatch` as the only binding control and records the simulator result.
- The one-time applies below.

ADR 0019's audit sentence becomes: the reaper task role writes `reap/*` only. `terraformContents.test.ts` asserts the reaper policy does not contain `:log-stream:run/*` and does contain `:log-stream:reap/*`.

Run `pnpm updocs`. The runbook's byte-copy test must pass. Do not add account ids, ARNs, hostnames, or secret names.

Do not edit `determination-addendum-bad-values.md`. Mark's D1 pin commit adds: "Sanitize runs also fail closed on any live column of a `safe` table that is not in the image's build-time column list (QVR-151 R11); this only adds a stop, the map stays v6 and nothing released changes."

## Manual steps

The rows follow QVR-146 R7.2. Do not set `reaper_schedule_state`. Under option A the schedule follows the pin, and the reaper turns on at step 6 with no human step. Master still has that variable. If this apply runs before option A lands, keep the variable at its `DISABLED` default. Stop if the plan changes the schedule.

| # | Who | Step | If skipped |
| --- | --- | --- | --- |
| 1 | QVR-146 | No clone. Both families on the 64-zero sentinel. Schedule `DISABLED`. | A runnable image can be pinned before this card's checks exist. |
| 2 | Mark | QVR-147 infra apply, verify. Done. | A missing reaper family means step 3's plan is not the one this card describes. |
| 3 | Mark | QVR-151 merges, then the guarded sanitize apply, after step 1 and before QVR-146 apply #1. The sanitize plan shows no task-definition, image, or schedule change. Both families stay on the sentinel and the schedule stays `DISABLED`. Stop if that plan shows anything else. `deploy-test.yml` auto-applies `infra/envs/test` on every push to master, so there is no post-merge stop on the test plan. The test-env guard is the contents test in §6 and AC 21: `git diff` against the merge base fails unless the only change under `infra/envs/test` is the Deny on `github-actions-deploy-test` in `iam_github.tf`. Both families stay on the sentinel and the schedule stays `DISABLED`. | An unguarded sanitize apply can move the pin or the schedule. Any other test-env diff fails the contents test, and what remains applies on the merge. |
| 3a | Mark | Cut a `v*` release from a master commit that includes QVR-151 and does not include QVR-146's writer. The release-prod Terraform apply creates the parameter and the narrow `ssm:PutParameter` grant on the prod deploy role. The apply shows only those changes: the parameter plus that one grant. After the release, the parameter reads `unset`. This release ships before any release that carries the QVR-146 writer. Release-prod runs Terraform after migrations, and the writer writes `deploying` before migrations. The writer never creates the parameter, and it fails before migrations if the parameter is missing. The contents test (AC 9 and AC 21) locks the grant to that one action on that one parameter. The deploy role being an administrator is QVR-137. | A release that carries the writer before this one writes `deploying` against a parameter that does not exist and fails before migrations. |
| 4 | QVR-146 | QVR-146 apply #1. | The check scripts have no roles to simulate. |
| 5 | Mark | D1 pin commit includes the R11 line. | A release before this pin is fail-closed and wasted. A missing line means R11 needs its own re-sign. |
| 6 | Mark, with QVR-146 | The next `v*` release that carries QVR-146's writer, after row 3a. The workflow writes `deploying`, then `steady` only when `steadyWriteDecision` allows. The Dockerfile copies the committed documents. The reaper turns on with that pin. | Every `start` keeps refusing. That is the intended fail-closed behavior. A writer release before row 3a fails before migrations because the parameter is missing. |
| 7 | Mark | After the QVR-146 roles exist, and before the first `start`, run `policy-simulator.sh` and `org-trail-check.sh`. Each must print its `pass` line and exit 0. | The first `start` waits. A recorded run that does not print `pass` does not count. If the simulator shows `RunTask` does not support the tag conditions, decision 12 applies before that `start`. |
| 8 | Mark | Confirm exactly one ACTIVE revision per family. | A just-deregistered revision can still start. |
| 9 | Mark | First `start`. | |

A release left at `deploying` is exceptional, outside this order. The next successful release clears it. No other repair. Until then, `start` refuses `api_deploying` after the 15-minute wait.

The SCP Should is not one of these steps. Mark applies it when he applies the QVR-146 SCP, if he wants it.

## Acceptance criteria

| AC | Where it is locked |
| --- | --- |
| 1 | `pinCheck` unit cases for the `bootstrap` tag and the 64-zero sentinel, each `pin_missing` before any image lookup, on `start` and on the task, plus a `cli` stdout case for one refusal |
| 2 | `startRun` test: the fake client returns one revision from `DescribeTaskDefinition`; `RunTask` receives that `family:revision` and the run id. The test does not list revisions |
| 3 | Contents test: no skip flag, no env override of the wait bounds; `--stop-after` goes through `evaluatePin` |
| 4 | Runbook byte-copy test |
| 5 | Audit builder tests, stream regex test, terraform contents for `start/*`, `reap/*`, and `run/*`. Both `run.check` lines and `run.final` carry the same run id, task id, and digest |
| 6 | `runPipeline` test with injected metadata and clients; no clone on `image_not_pinned` or `api_deploying` |
| 7 | Fixture: rollback commit without `pinned-` refuses; the next fixture's tags allow |
| 8 | Wait fixture: becomes steady, stays deploying, pin changes during the wait; bounds are constants |
| 9 | Terraform contents, including the narrow `ssm:PutParameter` allow. Simulator cases, proven only by the live run at QVR-146 R7.2 step 7: `ssm:GetParameter` on another parameter is denied, and `ecr:DescribeImages` on another repository is denied, for the operator role and the job role. The reaper task role is denied `ssm:GetParameter`, `ecr:DescribeImages`, `ecs:DescribeTaskDefinition`, and `ecs:ListTagsForResource`. The stub does not prove what AWS honors |
| 10 | Review the diff for new account ids, ARNs, hostnames, and secret names |
| 11 | Stale-but-self-consistent pin refuses `pin_behind_api`; contents test shows the check reads tags and the parameter |
| 12, 20, 29 | `sanitizeConnection` fixtures, including out-of-order names. The baked set equals `typeorm_migrations` on the database `sanitize-integration` migrates, the unregistered file is absent, and a new migration without a regenerated file fails the drift check. That check runs immediately after "Migrate the real schema on MySQL 8.0", before the coverage-gate step drops that database |
| 13, 14 | `deploying` refuses in a `start` unit test. The `schema_mismatch` half is a real `sanitizeConnection` on a database migrated one migration past the baked document, never a hand-built head |
| 15 | Coverage-gate fixture and the check before the dump. The map-column skip for `safe` tables stays. The updated `coverageGate` test expects `safe_column_unknown`. One real `sanitizeConnection` adds a column after the gate, through `onSchemaChecked`, and asserts `safe_column_unknown` with no pack |
| 16 | `cli.test.ts` through `reportCommandFailure` |
| 17 | A foreign family, parameter, repository, or image-document path refuses `pin_unresolved` in `start` and in the task |
| 18 | Shared fixture module, imported by the pin tests and by `steadyWrite` |
| 19 | Index-pin metadata fixture |
| 21 | Contents test for the placeholder, `ignore_changes`, each Deny, and the narrow `ssm:PutParameter` allow on the prod deploy role. The same test runs `git diff` against the merge base for `infra/envs/test` and fails unless the only change is the Deny on `github-actions-deploy-test` in `infra/envs/test/iam_github.tf` for the parameter write actions in §6. Any other path under that directory fails. Any other hunk in that file fails. A missing or wider Deny, a task definition, an image pin, or a schedule change fails that same test |
| 22 | `steadyWrite` fixture: rollback deployment, a re-run whose commit differs, and a PRIMARY COMPLETED deployment whose revision differs from the revision this job applied, even when the commit matches |
| 23 | Local `transform` reads the committed documents from the package root. A matching checkout passes. An extra applied migration fails `schema_mismatch`. An unknown `safe` column fails `safe_column_unknown`. A test fails if the generator's output differs from the committed files. A test fails if the cloud loader opens any path other than the three `/opt/sanitize` files |
| 24 | Reaper contents test, header comment, ADR sentence |
| 25 | Task test for a missing run-id tag, a tag that fails `RUN_ID_PATTERN` (`malformed` on the line), and a `ListTagsForResource` error (`lookup_failed`, no clone). Task test for `quiver:sanitize-run`: missing and any value other than `true` refuse with `sanitize_run_tag` and no clone; the value `true` does not refuse on this check. Reaper test: two non-stopped tasks with one run id fault the pass; a RUNNING match created after the clone does too, including a decoy started after the real task stopped; a RUNNING match whose clone create time is null faults the pass and is not `live` (`creating` skips, any other status stops every matching task and deletes); the clone stays while under the hard cap; a lapsed lease does not delete it; the hard cap stops every matching task |
| 26, 28 | Stubbed simulator and org-trail script: each prints its `fail` line on an error, an empty decision, and a missing role, and prints its `pass` line when every case succeeds. The stub asserts the exact `RunTask` context and the reaper denies. AC 26 is met at first-run step 7, not at merge: the live scripts print `pass` before the first `start`. If `RunTask` does not honor the tag conditions, those conditions are removed and `run_id_mismatch` is the only binding control |
| 27 | Reaper unit test and alarm contents test. The log fires when `quiver:sanitize-clone` is absent and when its value is not `true`. Names containing `prod` or `test` do not log |
| 30 | Pipeline test: D1 and pin both refuse writes only `run.final` with `addendum_refused`; pin alone writes `run.check` and `run.final` |

## Edge cases

Each row is one unit test, covered by the AC above: release in progress, circuit-breaker rollback, partial pin, older revision, API rollback that leaves migrations, same commit under a new tag, rollback to a previously pinned commit, malformed parameter, the `bootstrap` tag, the 64-zero sentinel, digest missing from the repository, pin moves after the check, decoy task, a decoy started after the real task stopped, a RUNNING match whose clone create time is null, a clone tag whose value is not `true`, untagged clone, a task whose `quiver:sanitize-run` tag is missing or any value other than `true`, and a release that starts after `start` allowed.

The residual stays in the runbook and out of the code: a person with administrator access, or a console rollback, can make the parameter disagree with what the API serves. R11 is the schema backstop. A cross-check that the API image itself carries the deployed tag is out of scope.
