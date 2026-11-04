---
name: QVR-146 phase 2
overview: "Phase 1 of QVR-146 is already on master and applied. This plan is the remaining workflow half: build the sanitize image on every master push, then verify, promote, and digest-pin it on the next v* release."
todos:
  - id: master-build
    content: Add sanitize-image.yml with its own concurrency group, the merged-commit gate, integration, and the local transform check
    status: pending
  - id: release-pin
    content: Split release-prod.yml into verify, API writer, and pin; job-level actions:read; gate and guard scripts under infra/ops/sanitize/ci
    status: pending
  - id: fixtures
    content: Fixture-test dispatch-on-master, split-pin recovery, the release gate, the plan guard, and the writer
    status: pending
  - id: docs
    content: Rewrite the laptop image sections, name steps 3c-7 and the two blind spots, and run pnpm updocs
    status: pending
  - id: tracked-tests
    content: Test-only leftovers plus an HCL-evaluated applier matcher. No policy-document edits
    status: pending
isProject: false
---

# QVR-146 phase 2: build, promote, and pin the sanitize image

Card [QVR-146](https://linear.app/arrow-audiology/issue/QVR-146/ci-builds-and-promotes-the-sanitize-job-image-by-digest-like-the-api) is still **Planning the Build** on the board. The comments are ahead of that status. Agents do not move the card.

**Already done (do not rebuild).** Phase 1 merged as PR 93. Apply #1, the bootstrap state-bucket grant, and the three GitHub `production` variables are recorded. `v2026.11.04.1` (`90fd8004`, release-prod run 41872014297) applied the prod writer grants (`ssm:GetParameter` plus the two ECS describes) and moved `state_access` to `state_access[0]`. Mark’s comment today (11:07 AM CT): the deployed-release parameter still reads `unset`, and phase 2 can start. The sentinel, computed schedule, test repo, both CI roles, digest guard, and ADR-0019 amendment are on `origin/master`.

**This change** is sections 3–5 of the parent plan at [`.cursor/plans/qvr-146_sanitize_image_ci_6dc43a4c.plan.md`](.cursor/plans/qvr-146_sanitize_image_ci_6dc43a4c.plan.md). The numbers in this document are its own. Q1–Q13 stay decided. Cut the work from `origin/master` (`90fd8004`). `4e3ac75b` on `feature/deident-data-rollup` is the release-record docs commit and is not on master. Leave it off this branch. Mark lands that commit on its own. It only edits the first-run record, so it does not collide with the runbook rewrite. Attended session: leave the diff in the working tree until Mark asks for the branch and the `(implementation)` pull request.

Q13 (a pin during a live run, option (a), no test) is decided on the card. It is not yet confirmed in a comment from Mark’s own account. That does not block this build. The runbook still uses that sentence.

```mermaid
flowchart TD
  subgraph imageWorkflow [sanitize-image on master]
    gate[merged-commit gate]
    integ[sanitize-integration]
    build[sanitize-build]
    gate --> integ --> build
  end
  subgraph tagPush [release-prod on a v-star tag]
    verify[verify outputs digest and rollback]
    api[API job under the prod deploy role]
    pin[promote and guarded pin]
    verify --> api --> pin
  end
  build -.->|sha tag or verify fails closed| verify
```

## Decisions on the review

- **Seed.** Move `resetAndSeed` to [`infra/ops/sanitize/ci/realSchemaSeed.ts`](infra/ops/sanitize/ci/realSchemaSeed.ts). The integration test imports it and drops its private copy. That is one fixture, not a second. The file is outside `src/**`, so AC 43 holds. The test file under `src` may change. Do not export the helper from the vitest file. That file imports vitest and runs `loadMap` at the top, so a `tsx` step cannot import it.
- **Which run counts.** Verify accepts a run whose ref is `refs/heads/master` and whose event is `push` or `workflow_dispatch`. Requiring `push` would reject the dispatch that proves digest equality.
- **A re-run finishes a split pin.** The guard allows the same case as `split_recoverable` in [`infra/modules/sanitize_digest_guard/main.tf`](infra/modules/sanitize_digest_guard/main.tf) lines 60–66: the families differ, the flag is set, the planned digest is real, and it equals one of the two live digests. A re-run of the failed pin job is the recovery. A laptop apply is not. Any other one-family plan is still rejected.
- **Own workflow.** The two jobs do not join `deploy-test`. That workflow’s group has `cancel-in-progress: false`, and GitHub drops a pending run when a third push arrives. A 60-minute build would hold every test deploy, and a red smoke test would skip the image. Card R1.4 requires the merged-commit gate, not a green smoke. Card R1.1 allows a workflow with the same trigger and `environment: test`.

## Role ARNs, before this merges

[`infra/envs/sanitize/outputs.tf`](infra/envs/sanitize/outputs.tf) already exports `sanitize_build_role_arn` and `sanitize_release_role_arn`. The workflows name variables and contain no ARN:

- Test environment: `AWS_SANITIZE_BUILD_ROLE_ARN`
- Production environment: `AWS_SANITIZE_RELEASE_ROLE_ARN`

Mark sets both from `terraform output` and records who, when, and why. Set the build-role variable before this pull request merges. The merge push runs the new workflow, and a missing variable is what fails that run. They are variables, not secrets.

The three production variables GitHub already stored in uppercase ([`docs/dev/sanitize-first-run-2026-11-01.md`](docs/dev/sanitize-first-run-2026-11-01.md) lines 94–100) map to lowercase Terraform names. Terraform names are case-sensitive:

- `OPERATOR_TRUST_ROLE_ARNS` (JSON list) → `TF_VAR_operator_trust_role_arns`
- `BREAK_GLASS_ROLE_ARNS` (JSON list, empty) → `TF_VAR_break_glass_role_arns`
- `ECR_APPLIER_ARN_PATTERN` (plain string) → `TF_VAR_ecr_applier_arn_pattern`

## 1. Image workflow

New [`.github/workflows/sanitize-image.yml`](.github/workflows/sanitize-image.yml). Do not edit the `deploy` job in [`.github/workflows/deploy-test.yml`](.github/workflows/deploy-test.yml). Trigger: `push` to `master`, and `workflow_dispatch`. Concurrency group `sanitize-image`, `cancel-in-progress: false`. A later master push waits in this group only.

- `gate` runs the merged-commit commands that deploy-test already runs at lines 109–114: `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm migration:lint`, `pnpm build`. It does not deploy and it does not run smoke.
- `sanitize-integration` `needs: gate`. Same suite as [`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) `sanitize-integration` (lines 192–310): MySQL 8.0 and 8.4, `test:integration`, `generate:image-schema --check`, the real-schema vitest files, [`infra/ops/sanitize/ci/realSchemaRoundTrip.sh`](infra/ops/sanitize/ci/realSchemaRoundTrip.sh), and the synthetic end-to-end file. No `continue-on-error`. A missing named test file fails the job. An unframed pack (no `quiver-pack/1` header) fails this gate. Leave `extractPack`’s empty-report fallback alone. A content test asserts this job names the same test files as `ci-pr`.
- `sanitize-build` `needs: sanitize-integration`, `environment: test` (trust is `environment:test:ref:refs/heads/master` in [`infra/envs/sanitize/iam_ci_build.tf`](infra/envs/sanitize/iam_ci_build.tf) lines 39–41). Assume `vars.AWS_SANITIZE_BUILD_ROLE_ARN` only. `timeout-minutes` at least 60. No `paths` filter. Its own MySQL 8.0 service on `127.0.0.1`.

`start` clones Aurora and transforms the clone. This job does not run `start` and does not connect to Aurora. The promotable-image check is `transform --local` ([`cli.ts`](infra/ops/sanitize/src/cli.ts) lines 242–256). Local mode builds no AWS client, takes only `localhost`, `127.0.0.1`, or `::1`, and refuses an Aurora server ([`transformLocal.ts`](infra/ops/sanitize/src/local/transformLocal.ts) lines 109–129). It refuses database names `quiver` and `quiver_dev` at lines 86–89. [`integrationGuard.ts`](infra/ops/sanitize/src/integrationGuard.ts) only holds that set.

`sanitize-build` then:

- `docker buildx build --platform linux/amd64 --provenance=mode=max` from the repo root, `SANITIZE_COMMIT=${GITHUB_SHA}`, OCI labels `org.opencontainers.image.revision` and `org.opencontainers.image.source`. Push `cand-<40-hex>-r<run>.<attempt>` on `quiver-sanitize-test` first. `buildx --push` does not leave a local image. Pull that digest, then run it.
- The container’s environment is an allowlist. No AWS credential variables and no `~/.aws` mount. `--network host`. The pull before that may use the build role. The image reads `SANITIZE_DATABASE`, `SANITIZE_DB_HOST`, `SANITIZE_DB_PORT`, `SANITIZE_DB_USER`, `SANITIZE_DB_PASSWORD`, and `SANITIZE_LOCAL_PEPPER`. Set `SANITIZE_DB_USER=root`. The image default is `quiver_admin` ([`Dockerfile`](infra/ops/sanitize/Dockerfile) line 62). `migration:run` reads `DB_*` and defaults `DB_NAME` to `quiver_dev` ([`apps/api/src/db/data-source.ts`](apps/api/src/db/data-source.ts) line 255). Set `DB_NAME` and `SANITIZE_DATABASE` to the same scratch name, and point both hosts at `127.0.0.1`. Generate the pepper in the step (`openssl rand`, at least 32 bytes) and do not echo it. It is not a GitHub secret and not a workflow literal.
- Migrate with `pnpm --filter @quiver/api migration:run`. Seed by running `ci/realSchemaSeed.ts` with `tsx` under `@quiver/sanitize`. Do not run the vitest file.
- The entrypoint is the CLI and the user is `node` (Dockerfile lines 67–68). Two `docker run`s share one volume. The directory must be writable by that user. `transform --local --pack-out` writes `local-<runId>.sql.gz` and `local-<runId>.manifest.json` ([`localPackName`](infra/ops/sanitize/src/pack/packNames.ts) lines 15–16). Pass those two paths as `SANITIZE_PACK_PATH` and `SANITIZE_MANIFEST_PATH` to `restore --print-report` ([`cli.ts`](infra/ops/sanitize/src/cli.ts) lines 336–342). Do not look for `pack.sql.gz`. That name belongs to the round-trip script, not to local mode.
- Require a `quiver-pack/1` frame. The three pin documents are present: `image-migrations.json`, `image-safe-columns.json`, and `image-commit` ([`CLOUD_DOCUMENT_PATHS`](infra/ops/sanitize/src/pin/targets.ts) lines 16–19). The Dockerfile also copies the map, the determination, and the addendum. Those stay in the image. The commit file equals `GITHUB_SHA`. Also run CLI help.
- Second scratch database: `migration:run`, then one `migration:revert`. Non-zero exit and output containing `schema_mismatch`. A crash, a bad entrypoint, or a refused connection fails the job as a different failure. Success of the short database, or failure of the full database, fails the job.
- A broken image fails before the `sha-` tag. On success of the full database only, add `sha-<commit>-r<run>.<attempt>` with `docker buildx imagetools create` from the candidate digest, re-inspect, and fail if `{{.Manifest.Digest}}` differs. List attestations in the step summary. If ECR or KMS rejects the attestation, record why in the ADR-0019 amendment and keep the summary. The primary `sha-` lookup still works. The rollback fallback fails closed until an attestation is stored.
- Job summary, build half: commit, workflow run id and attempt, source tag, digest. Promoted tag, prod digest, scan status, and pinned revision are the pin job’s summary.

No scratch tag goes into `quiver-sanitize`. Do not add a `cand-*` lifecycle rule. Failed candidates stay until Mark deletes them. The proof dispatch runs this workflow on master. A dispatch from another branch will not match the build role’s subject.

## 2. Where the new code lives

Not under `scripts/cd/`. The root `package.json` does not depend on the SSM or ECS clients. `@quiver/sanitize` does. Not under `src/**`, other than test files and the one scan helper below. Do not add methods to [`pinAws.ts`](infra/ops/sanitize/src/pin/pinAws.ts). It only reads.

| File | Role |
| --- | --- |
| `infra/ops/sanitize/ci/realSchemaSeed.ts` | Synthetic seed the test and the image job share |
| `infra/ops/sanitize/ci/sanitizeReleaseGate.ts` | Lookup, fallback, and the Q12 decision. Injected ECR, git, and Actions results |
| `infra/ops/sanitize/ci/sanitizePlanGuard.ts` | Pure decision over plan JSON, plus a pure summary formatter |
| `infra/ops/sanitize/ci/sanitizeDeployedRelease.ts` | Writer. Imports `steadyWriteDecision` and the parse/format functions. Does not copy them |

Run them with `pnpm --filter @quiver/sanitize exec tsx ci/<file>.ts`. AWS I/O is an injected interface. The entrypoint builds it with the clients this package already has (`GetParameter`, `PutParameter`, `DescribeServices`, and the describe calls the pin job’s summary needs). Decision functions do not import the SDK. Tests pass fakes.

`pnpm --filter @quiver/sanitize test` is what ci-pr runs. Its vitest include is `src/**/*.test.ts` and coverage is `src/**/*.ts` at 90% per file ([`vitest.config.ts`](infra/ops/sanitize/vitest.config.ts)). Add `ci/**/*.test.ts` to the include and `ci/**/*.ts` to coverage, excluding the thin SDK entry files. The decision modules meet the same 90% line and branch thresholds. `eslint .` in that package already walks `ci/`. The `no-console` override is `src/**` only. The scripts still must not print the parameter value or the pepper.

## 3. Release workflow

[`release-prod.yml`](.github/workflows/release-prod.yml) is one `release` job today (trigger lines 49–51, calver 94–104, on-master 106–111, web sync 277–286, migrations 292–297, apply 328–338). Split it. Do not change the API image’s pull/tag/push path. The release-tags ruleset gates who may push the tag. It is not a required status-check name, so the job id may change.

`actions: read` goes on the verify job only. A workflow-level permissions block sets every unnamed scope to none, so verify needs the scope, and the API job should not inherit it. Keep workflow-level `id-token: write` and `contents: read`. Do not add `actions: write`.

All three jobs set `environment: production`, or the OIDC subject will not be `environment:production:ref:refs/tags/v*`. Verify and pin assume `vars.AWS_SANITIZE_RELEASE_ROLE_ARN` only. The API job assumes `vars.AWS_DEPLOY_PROD_ROLE_ARN` only. The writer’s `ecs:DescribeServices` stays in the API job. The release role has no such grant, and the pin job must not call it.

- **Verify**, before any prod side effect. Its first steps are the calver check and the on-master check, copied from today’s lines 94–111, and they run before the role is assumed. Checkout fetches the tag object (`git fetch origin tag <name>`) so an annotated message is visible. No `docker build`. Verify owns the `rollback` output. The API job does not set it.
  - Primary: latest `sha-<commit>-` image in `quiver-sanitize-test`. The run id and attempt come from that tag. The image config `ENV SANITIZE_COMMIT` equals that commit. Read it with `imagetools inspect`. Do not start a container to read `image-commit`. That file was checked when the `sha-` tag was added. The run’s `sanitize-integration` and `sanitize-build` jobs were green, and the run’s ref is `refs/heads/master` with event `push` or `workflow_dispatch`.
  - Empty success may fall back only to exact `pinned-<commit>` or a prior `v*` tag of that commit. Provenance is required for fallback only. A lookup error fails closed. No attestation means no fallback. Two fallback digests fail.
  - Rollback marker: annotated tag message contains the exact line `Sanitize-Rollback: api-only`. Honored only when the tag commit is an ancestor of the commit already in the deployed-release parameter, the sanitize lookup returned empty without error, and the pin is left unchanged. The parameter is read here, before any write, and the raw value is not printed. `unset`, missing, or malformed means there is no deployed commit, so the marker fails the release. A forward commit, or a lookup error, fails the release. A normal tag message must not contain that line.
  - Outputs `digest` and `rollback` (`true` or `false`). Job outputs are strings.
- **API job** `needs` verify and does not `needs` the pin job. It keeps today’s prod deploy role and the existing release steps, including its own checkout, init, and outputs. `GITHUB_ENV` does not cross jobs. It calls `ci/sanitizeDeployedRelease.ts`.
  - Before migrations: `ssm:GetParameter` on `quiver-prod-deployed-release`. `ParameterNotFound` or any read error fails with zero puts. A successful read of placeholder `unset` is the expected first write. Then write `deploying <commit> <tag>`.
  - Write `steady` only after the stability wait and after smoke, and only when `steadyWriteDecision` returns allow for the one PRIMARY COMPLETED deployment on the revision this job applied. Circuit-breaker rollback, a FAILED rollout, a commit mismatch, or a failed smoke writes nothing more and fails the job, leaving `deploying`.
  - When verify set `rollback` to `true`, this job still writes the parameter the same way, prints `sanitize pin behind API (API-only rollback)`, and the pin job does not run.
- **Promote + pin** `needs` the API job and verify, `if` verify’s `rollback` is not `true`. Uses `needs.<verify>.outputs.digest`. Does not look the image up again.
  - `imagetools create` onto the `v*` tag and `pinned-<40-hex>` in `quiver-sanitize`. Re-inspect. Inequality fails. Idempotent when those tags already point at that digest. Record ECR scan status in the summary. Do not fail the release on scan findings.
  - Before plan, refuse unless the parameter is `steady` and its commit and tag equal this release. Fixed reason phrases only. Never print the raw value.
  - `terraform init -backend-config=backend.hcl` and `terraform plan -out=plan.bin` in `infra/envs/sanitize`. [`infra/envs/sanitize/backend.hcl`](infra/envs/sanitize/backend.hcl) is already in the repo. Pass `-var sanitize_image_digest=<digest>` and `-var allow_sanitize_digest_change=true`. Leave `hipaa_aws_profile` null. Keep `allowed_account_ids`. Pass the three `TF_VAR_*` names above. `operator_trust_role_arns` has no default ([`variables.tf`](infra/envs/sanitize/variables.tf) lines 21–31), so a missing variable fails the plan before the guard. `break_glass_role_arns` stays empty. Apply the saved plan only.
  - The plan guard is a pure function over `terraform show -json plan.bin`. Fixtures pass JSON. No live AWS inside that function. Both task definitions use `create_before_destroy` ([`cluster.tf`](infra/envs/sanitize/cluster.tf) lines 116–117 and 176–177), so a pin is a replace, `create` plus `delete`, not an in-place update. Allow that replace only when the image digest is the change. The image value is `<registry>/quiver-sanitize@sha256:<64 hex>`. Compare the digest the way [`digestFromImage`](infra/ops/sanitize/src/pin/pinCheck.ts) does (lines 53–59). A full URI compared with a bare digest is a false reject. Also allow the reaper schedule’s `task_definition_arn` only.
  - The first-pin exception matches the live image apply #1 left behind, which is the sentinel (`SENTINEL_DIGEST` in [`targets.ts`](infra/ops/sanitize/src/pin/targets.ts)), or an image `digestFromImage` cannot read. Planned digest is real, schedule `DISABLED` to `ENABLED`, heartbeat actions `false` to `true`, both families, nothing else.
  - A split pin is allowed only under `split_recoverable`: the planned digest is one of the two live digests, the flag is set, and the other changes are the schedule target still pointing at the old reaper revision. A third digest, a move back to the sentinel, and a one-family plan that is not that finish are rejected.
  - Also reject the reverse move, any state/digest disagreement, an IAM diff, environment/command/role changes, schedule `input` or expression changes, and any other alarm change. On reject, exit non-zero and do not apply.
  - The failure summary formats injected describe results. It does not call AWS itself. The pin job reads, after a failed apply: each family’s latest ACTIVE revision and that revision’s image digest or commit, the schedule target revision, schedule `state`, heartbeat `actions_enabled`, the pinned commit, and the release commit. The runbook says to re-run the failed pin job. That re-run is what finishes a split.
  - Job summary completes the record: promoted tag, prod digest, ECR scan status, pinned task-definition revision.

`data.aws_vpc.prod` is what calls `ec2:DescribeRouteTables` ([`network.tf`](infra/envs/sanitize/network.tf) lines 6–11). There is no route-table resource. Provider 5.100.0 logs a warning when that call is denied. A warning is not a failed plan. Do not grant the action. Stop only if the plan errors on an action the release role does not have. Do not add the grant in this pull request. A policy edit shows up as an IAM diff, and the guard rejects the first pin.

Give verify about 15 minutes, keep the API job at today’s 40, and give the pin job at least 30. Timeouts do not cross jobs.

## 4. Docs

The refusal-code paragraph is already in [`docs/sanitized-data-operations.md`](docs/sanitized-data-operations.md) (line 134). Do not write it again. The two coverage-gate blind spots are already under Schema changes (line 200): the gate does not walk a `safe` table, and a change with no migration and no new column is invisible to both checks. Repeat those two sentences next to the refusal codes. Do not add a third.

Replace the laptop image instructions: the heading "Push the image and pin the digest", the `docker build` paragraph (line 83), "A new image" (line 203), and "Build the image" (lines 208–210). Replace the step 3a sentence (line 116) that still says to cut a release from a commit that does not contain the writer. Reword the Apply once sentence (line 60). It currently says the schedule is created DISABLED so the apply does not start a reaper. It should say the schedule is DISABLED because no real digest is pinned yet.

The runbook names steps 3, 3a, 3b, and 4. Add 3c, then 5 through 7, with the runbook’s step names: 3c is Mark’s signed addendum and is not this change; 4 is the first writer release; 5 through 7 stay manual (both check scripts print `pass`, one ACTIVE revision per family, one `reap pass ok` and no failed-reap alarm, then the first `start`). Do not renumber.

[`infra/envs/sanitize/README.md`](infra/envs/sanitize/README.md) has no laptop image paragraph. Keep its sync-command line. Remove every laptop-build or break-glass image instruction that does exist in the runbook and the Dockerfile header (lines 2–5). A broken CI path is fixed by re-running the image workflow and then cutting a release. Say where the job summary and ECR show the digest, commit, and run id.

Keep `pnpm tf:sync-sanitize-digest` before every laptop apply. Both families are always read; a missing family fails the plan. The module fixture `scratch_stand_up_passes` is module-only. Say that in the runbook. Do not restore a stack-level scratch stand-up.

Add the failure-summary reading: prod schema may already be at N while the pin is at N-1, and a failed pin is recovered by re-running the pin job. For a pin during a live run, use the card’s option (a) sentence and add no test: the new reaper’s baked-in lease and hard-maximum limits apply to the live clone and may stop the run, so operators who need an uninterrupted run avoid cutting a release during it.

Run `pnpm updocs` so [`apps/api/content/operator-docs/sanitized-data-operations.md`](apps/api/content/operator-docs/sanitized-data-operations.md) stays byte-identical. Extend the ADR-0019 amendment only if provenance is rejected. No PHI in docs, comments, or plan-guard output.

## 5. Tests that would fail without this change

Production modules under `infra/ops/sanitize/src/**` stay untouched except `*.test.ts`, [`deployedReleaseFixture.ts`](infra/ops/sanitize/src/pin/deployedReleaseFixture.ts), and the scan helper below. Extend that fixture with placeholder, malformed, and missing. Do not add a second fixture. Do not edit a policy document, a role, or a repository policy. The first pin’s plan must show no IAM diff, and the guard rejects one.

- Release-gate fixtures for each lookup case: no image, digest mismatch after promote, revision label not the tag’s commit, label-only match, two candidates, ECR error, a `workflow_dispatch` run on `refs/heads/master` accepted, a run on any other ref rejected. Rollback fixtures: marker with no image ships the API, leaves the pin, writes the summary, and does not promote or pin; marker on a forward commit fails; marker with a lookup error fails; marker while the parameter is `unset` fails; a normal release with a missing image still fails.
- Plan-guard fixtures for every accepted and rejected case, including an ARN-only IAM diff, a changed `ecr_applier_arn_pattern`, a first pin whose prior image is the sentinel, and a split finish that matches `split_recoverable`. A one-family plan toward a third digest fails. Partial-apply summary fixture includes each field in section 3 and passes those values in. It does not call AWS.
- Pin-job refusal fixtures: commit differs, tag differs, `deploying`, placeholder, malformed, missing.
- Writer test fails if `steadyWriteDecision` or the parse/format functions are copied. Get-before-Put with zero puts when the parameter is missing.
- Workflow content tests, in the sanitize package so ci-pr runs them: the image workflow’s build job `needs` `sanitize-integration`, `deploy-test.yml` has no sanitize job, the two integration jobs name the same test files, `environment: test` on `sanitize-build`, `environment: production` on verify, the API job, and the pin job, `--provenance=mode=max`, no path filter, no second digest lookup, calver and on-master steps are in verify and before the assume-role step, verify before web sync and migrations, API job does not `needs` the pin job, `terraform init -backend-config=backend.hcl`, the three lowercase `TF_VAR_*` names and the three uppercase variable names, the two role-ARN variable names and no role ARN literal, candidate tags ignored by lookup and fallback, no `secrets.` pepper reference, `actions: read` on verify only and `actions: write` absent, CI roles have no path to assume the deploy-test or deploy-prod roles. A broken-image fixture fails before the `sha-` tag. An unframed pack fails the integration gate.
- `rg` over the diff finds no new account IDs, ARNs, KMS key IDs, or production domains. The existing management-role ARN in `release-prod.yml` stays.
- Runbook byte-copy and hygiene stay green. The laptop `docker build` paragraph is gone. The two blind spots appear next to the refusal codes.
- Phase-1 leftovers, test-only. Who may push is already asserted in [`terraformCiContents.test.ts`](infra/ops/sanitize/src/infra/terraformCiContents.test.ts) (unique sids, `ReleasePush`, `BuildPush`, around lines 238–295). Add asserts for the sids `DenyPushExceptRelease` and `DenyPushExceptBuild`, and a no-star Allow assert where that is still missing. Add a real-to-null fixture beside the sentinel runs in [`pin.tftest.hcl`](infra/modules/sanitize_digest_guard/tests/pin.tftest.hcl). Tighten the task-definition ARN walk in `terraformCiContents.test.ts`, the deployed-release parser tests, and the contract that the promote tag is `pinned-` plus 40 hex. Those are the F9 items. They are not named AC 44, AC 17, or AC 45 anywhere in the repo.
- The applier matcher at `terraformCiContents.test.ts` lines 416–430 reimplements `ArnLike` in TypeScript. Add a `terraform test` that evaluates `local.ecr_applier_regex` from [`image.tf`](infra/envs/sanitize/image.tf) lines 22–25, with the same accept and reject cases. No AWS calls. Keep the TypeScript test as the string lock.
- [`plaintextEnvironmentNames`](infra/ops/sanitize/src/testSetup/tfText.ts) silently skips an `environment` assignment when `bodiesNamed` gets an empty body (`if (body)`) or when `listEntries` `break`s. Make that throw, with a planted unparsed fixture. That helper is the only non-test file under `infra/ops/sanitize/src/**` this pull request may change. The account-prefix check is already in [`ecr_policy.tf`](infra/envs/sanitize/ecr_policy.tf) lines 142–143. The permission-set pattern’s rejection of underscores stays. Do not add `job_workflow_ref`.

## Out of this change

Terraform role grants, the module `moved` block, apply #1, bootstrap, the three environment variables Mark already set, and any new IAM action including `ec2:DescribeRouteTables`. QVR-137, QVR-150, SFTP relay CI, sanitize production modules, running `start` from CI, on-demand promotion, and base-image digest pins. A bounded self-retry of promote and pin, an alarm on a non-writer parameter write, and a Management-account SCP stay deferred.

## After this merges

Mark’s steps, not this change. The build-role variable is set before the merge, above.

1. `workflow_dispatch` of `sanitize-image` on master, if the merge push was not already the proof. Do not cut a `v*` tag until `sanitize-build` is green on this merge commit. Record both digests and the attestation list on the pull request before that tag. A forward tag before then fails the release by design.
2. The next `v*` release is the first pin. Its plan must show no IAM diff. The pull request body says that, and that only a real Q12 rollback ships the API without a pin. A normal tag message must not contain `Sanitize-Rollback: api-only`.
3. Land `4e3ac75b` so the v2026.11.04.1 record line is on master. It is not part of this branch.
