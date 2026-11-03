---
name: QVR-146 sanitize image CI
overview: "Build and promote the sanitize image the way the API image already works: every master push builds it, every v* release promotes that digest, and a guarded CI apply pins both task-definition families. Grounded on master d1ff1fea (tag v2026.11.03.1). No open questions for Mark."
todos:
  - id: tf-sentinel-roles
    content: "Sanitize stack: sentinel local, computed schedule, drop revision ARNs, test repo and policies, two CI roles with shipped Denies"
    status: pending
  - id: prod-writer-grants
    content: Extend the prod deploy role narrow grant and its lock test; register DescribeTaskDefinition
    status: pending
  - id: master-build
    content: Split sanitize-integration from the build job; environment test; provenance; host-network start check; then sha- tag
    status: pending
  - id: release-pin
    content: Verify job, writer script, imagetools promote, plan guard, pin job; Q12 annotated-tag marker
    status: pending
  - id: docs-tests
    content: Runbook and in-app copy, ADR-0019 addendum, R8.7 rows, content and guard fixtures, updocs
    status: pending
isProject: false
---

# QVR-146: CI-build and digest-pin the sanitize image

Card: [QVR-146](https://linear.app/arrow-audiology/issue/QVR-146/ci-builds-and-promotes-the-sanitize-job-image-by-digest-like-the-api), status **Planning the Build**. Spec is the Linear description as folded 2026-11-03 ~2:20 PM CT (Bob CHANGES G1–G4, Blackhat OK WITH FOLD-INS BH146R-1..9). No attachments and no Linear documents. Research brief PR 81 is background only (Mark: the card is self-contained).

**Grounding.** `origin/master` is `d1ff1fea` (tag `v2026.11.03.1`), the SHA the 2026-11-03 fold-in claims. It contains QVR-147 (PR 79), PR 88 (`reaper_schedule_state`), and QVR-151 (PR 89). The working branch `feature/deident-data-rollup` is that commit plus one doc commit, `ca7f2c0a`, which is not on master.

QVR-151 already shipped the pieces this card must call, not rebuild: `steadyWriteDecision` ([infra/ops/sanitize/src/pin/steadyWrite.ts](infra/ops/sanitize/src/pin/steadyWrite.ts) lines 20–28), `parseDeployedRelease` / `deployedReleaseText` ([deployedRelease.ts](infra/ops/sanitize/src/pin/deployedRelease.ts) lines 1–27), `SENTINEL_DIGEST` and `pinned-<commit>` ([targets.ts](infra/ops/sanitize/src/pin/targets.ts) line 10, [pinCheck.ts](infra/ops/sanitize/src/pin/pinCheck.ts) lines 111–112 and 138–141), the parameter and write Denies ([deployed_release.tf](infra/envs/sanitize/deployed_release.tf)), the Dockerfile bake, and committed [image-migrations.json](infra/ops/sanitize/image-migrations.json) / [image-safe-columns.json](infra/ops/sanitize/image-safe-columns.json). `scripts/cd/sanitize-deployed-release.ts` does not exist yet. The `iam_github_role` module has no `job_workflow_ref` (trust is `aud` + `sub` only in [infra/modules/iam_github_role/main.tf](infra/modules/iam_github_role/main.tf)).

## Stale citations

These do not match master. Implement from the current lines.

- **R5.1 `auditRecord.ts:66`.** Line 66 is `taskId`. The 40-hex check is [auditRecord.ts](infra/ops/sanitize/src/audit/auditRecord.ts) line 124. Leave it unchanged.
- **R5.4 `auditRecord.ts:76`.** Line 76 is `packKey`. `sanitizer_commit` is written at line 134.
- **R3.7 `sanitizeConnection.ts:197`.** Line 197 closes the local-pack destination helper. The coverage gate runs at [sanitizeConnection.ts](infra/ops/sanitize/src/sanitizeConnection.ts) line 255. `assertAppliedMigrations` at line 253 is correct.
- **R9.5 `badValues.integration.test.ts:134`.** Line 134 is `DROP DATABASE` in `afterAll`. The real pipeline test is the `it` at line 138.
- **R9.5 `preflightSmoke.integration.test.ts:149-170`.** That span is the tail of a helper. The `host_type` plant is line 172. `min_id` and `orphan_ceiling` do not appear in that file (they live in `classB.ts`). The gate still requires the file to pass; do not assert those two names there.
- **R7.1 `variables.tf:51-61`.** [variables.tf](infra/envs/sanitize/variables.tf) ends at line 60. `reaper_schedule_state` is lines 51–60.
- **R2.1 `infra/terraformContents.test.ts:470-480`.** That path does not exist. The lock test is [infra/ops/sanitize/src/infra/terraformContents.test.ts](infra/ops/sanitize/src/infra/terraformContents.test.ts) lines 470–480.
- **R8.2 `runbook.test.ts:99-101` and `:171-177`.** Byte-copy is the test at line 104. Lines 171–177 are CLI calls. Hygiene patterns are lines 187–200.
- **Security note `Dockerfile:10-16`.** `COPY` of `apps` / `packages` / `infra` is lines 14–17; `turbo prune` is line 20. The Problem section already has those lines. Out-of-scope `Dockerfile:7` is a comment; base images are lines 11 and 36, remote inputs lines 39–51. Base-image digest pinning stays out of scope (engineering-standards R8.6 is a different rule; do not reuse that number).

**Drifted ranges, same symbols.** Use the current spans: sanitize task definition [cluster.tf](infra/envs/sanitize/cluster.tf) 112–164 (card 109–160); reaper task definition 166–211 (card 163–207); scheduler schedule [reaper.tf](infra/envs/sanitize/reaper.tf) 92–126 (card 89–123; `rate(15 minutes)` is line 95). `coverageGate.ts` and `safeTablePhi.ts` live under `src/schema-coverage/`, not `smoke/`. Their cited lines match. `smoke/schemaCheck.ts:36-43` is the migration-head compare and is correct.

**Stale prose, not a line.** Q11 still says QVR-151 is in Specifying Requirements. It merged at `d1ff1fea`. R7.2 step 3 still says the QVR-151 sanitize apply is unrecorded. `ca7f2c0a` (this branch only) records that apply at 3:02 PM CT under the heading “Step 3b”, which is Blackhat’s old number. On this card, step 3 is that QVR-151 apply (done) and step 3b is QVR-146 apply #1 (not done). Do not re-apply the QVR-151 stack changes.

**Still true, do not “correct” them.** Prod trust subject is [infra/envs/prod/iam_github.tf](infra/envs/prod/iam_github.tf) lines 35–37 (`environment:production:ref:refs/tags/v*`). AdministratorAccess is line 41, not 35. Revision-specific RunTask ARNs are [iam_operator.tf](infra/envs/sanitize/iam_operator.tf) line 34 and [reaper.tf](infra/envs/sanitize/reaper.tf) line 58; the family `:*` form is lines 35 and 59. Bootstrap fallback is [cluster.tf](infra/envs/sanitize/cluster.tf) lines 104–110. `HARD_MAX_HOURS = 24` is [leaseConfig.ts](infra/ops/sanitize/src/isolate/leaseConfig.ts) line 6, inside the cited 2–7. ECR `image_retention_count` is [infra/modules/ecr/variables.tf](infra/modules/ecr/variables.tf) lines 33–37, and `tagPatternList` is [main.tf](infra/modules/ecr/main.tf) lines 35–45. `ci-pr.yml` is pull_request only, so a green PR check is a different SHA and does not satisfy R1.6.

## Decisions this plan keeps

All of Q1–Q13 are decided. LeBron’s PM calls are the spec: test repo `quiver-sanitize-test` in `infra/envs/sanitize` (not `infra/envs/test`); entry point `scripts/cd/sanitize-deployed-release.ts`; Dockerfile bake and the committed schema files stay on QVR-151; this card adds the writer’s read grants on the prod deploy role.

Engineering calls the card left open:

- **Promote by `docker buildx imagetools create` from `<test-repo>@<digest>`**, not pull/tag/push. R3.2 prefers pull/tag/push only until a fixture shows a registry copy keeps the digest. R3.6 requires the whole artifact, attestations included, and strict equality of the top-level digest (`imagetools inspect … {{.Manifest.Digest}}`). Pull/tag/push drops attestation manifests. Do not push an extra scratch tag into `quiver-sanitize`. The proof is the first real promote's step summary (both digests and the attestation list) recorded on the PR. If those digests differ, stop and do not weaken equality.
- **`job_workflow_ref` is not in the module.** Trust the same `v*` subject as prod (lines 35–37) and say so in the ADR addendum. File a follow-up to add `job_workflow_ref`. The one module change this card does make is below: state access has to be optional, because the module always attaches a state policy today and the build role must not have one.
- **Release-role ECR is split.** The module's `ecr_repo_arns` policy is push and pull on every ARN in the list ([iam_github_role/main.tf](infra/modules/iam_github_role/main.tf) lines 122–137). Pass only `quiver-sanitize` there. A separate inline statement grants pull and describe on `quiver-sanitize-test` and does not grant `PutImage` or `TagResource`. The test repo policy is the second stop, not the only one.
- **`Resource: "*"` allowlist is the R8.7 register.** The R6.5 content test today allows a star only for `ecr:GetAuthorizationToken`. Change that test so a star is allowed only for actions registered in engineering-standards R8.7, and add each new star to the register in the same change. `ecs:RegisterTaskDefinition` and the EC2 describes, if AWS cannot scope them, are release-role register rows. Confirm each one against current AWS docs while writing the policy.
- **The release role gets `ecs:DescribeTaskDefinition` on `Resource: "*"`.** Decided. Q4 says CI applies the pin. The AWS provider refreshes `aws_ecs_task_definition` with that action, and AWS has no family resource for it, so the first `terraform plan` fails without it. Leaving the action off means CI cannot pin. The operator and job roles already hold the same statement (`DescribeSanitizeTaskDefinition` in [iam_operator.tf](infra/envs/sanitize/iam_operator.tf) lines 57–63 and [iam.tf](infra/envs/sanitize/iam.tf) lines 253–259), already registered. Add a register row for the release role. The control is the plan guard: the role can read every task definition in the account and can apply only an image pin. It still has no `ecs:DescribeServices` on the prod API service, no ECS write on the prod API, and it does not use a task definition as the serving-commit source. That source is the deployed-release parameter. The prod writer keeps its own `DescribeTaskDefinition` grant for the steady check (AC 46). AC 36 is the compensating control for both grants. AC 35's "no `DescribeTaskDefinition` on the prod API" cannot be written as a resource limit. The content test asserts the action is only `Resource: "*"`, that the register names it, and that the policy does not name the prod API service. It does not assert the action is absent.
- **Do not change the shared ECR lifecycle JSON.** A `v*` tag is not an exemption under the OR reading, and the AND reading matches almost nothing. The pin tag sits outside `sha-*`, `branch-*`, and `v*`. Clarify that in [infra/modules/ecr/README.md](infra/modules/ecr/README.md). A policy-JSON test evaluates both readings.

**Rollback marker,** since `release-prod.yml` has no inputs: an annotated tag whose message contains the exact line `Sanitize-Rollback: api-only`. Honored only when the tag commit is an ancestor of the deployed-release parameter’s commit, the sanitize lookup returned empty without error, and the pin is left unchanged. A forward commit, or a lookup error, fails the release (R9.3).

**Candidate tag** on the test repo, ignored by release lookup and by the rollback fallback: `cand-<40-hex>-r<run>.<attempt>`. The `sha-<commit>-r<run>.<attempt>` tag is added to that same digest only after the start check passes.

## What ships in code

```mermaid
flowchart TD
  deploy[existing test deploy and its gate]
  integ[sanitize-integration job]
  build[sanitize-build job environment test]
  verify[verify job outputs digest]
  api[API deploy writes deploying then steady]
  pin[promote and guarded pin]
  deploy --> integ
  integ --> build
  verify --> api
  api --> pin
```

### 1. Sanitize Terraform (human SSO apply #1, not CI)

In [infra/envs/sanitize](infra/envs/sanitize):

- Remove `sanitize_image_tag` and `reaper_schedule_state`. Delete [terraform.tfvars.example](infra/envs/sanitize/terraform.tfvars.example) (it is only that variable). A null digest renders a named local equal to `SENTINEL_DIGEST`, imported from the TypeScript constant in the contract test, never written out as 64 zeros in comments, docs, or tickets. Validation accepts only null, that sentinel, or `^sha256:[0-9a-f]{64}$`. Both families use `<repo>@<digest>`. No `:bootstrap` form remains.
- Schedule `state` is `ENABLED` only for a real digest, `DISABLED` for null or the sentinel. Heartbeat `actions_enabled` already follows the schedule ([alarms.tf](infra/envs/sanitize/alarms.tf) line 84).
- Drop `aws_ecs_task_definition.sanitize.arn` from `RunSanitizeTask` and `aws_ecs_task_definition.sanitize_reaper.arn` from `RunReapTask`. Keep the family `:*` form. The schedule target at reaper.tf line 116 stays a revision ARN. The guard never allows an IAM diff.
- Add `quiver-sanitize-test` beside [ecr.tf](infra/envs/sanitize/ecr.tf), both `IMMUTABLE` and scan-on-push. Repository policies: push and tag only for the release role on `quiver-sanitize`, and only for the build role on the test repo; explicit Deny of those actions for every other principal; repo-admin actions and `ecr:BatchDeleteImage` denied to everyone except the Terraform applier. The applier is a required variable holding Mark's Identity Center permission-set role ARN, the same class as `operator_trust_role_arns`, with no default and no literal ARN. Apply #1 is that same SSO session. A wrong ARN means the next apply cannot `SetRepositoryPolicy`; CI is not the applier and the plan guard rejects an ECR diff, so nobody else can repair it. No break-glass pusher. `BatchDeleteImage` is absent from both CI roles' allow lists. A failed candidate tag therefore stays in the test repo until Mark deletes it. Pull stays allowed for the execution role and for the release role's re-inspect.
- Two roles via `infra/modules/iam_github_role`, no managed policies, each in its own file so QVR-151’s walk at terraformContents.test.ts lines 456–468 sees them. That walk matches any `infra/**/*.tf` whose text contains `pin-job` or `sanitize-release` and then requires `deny_deployed_release` in the same file. Do not put those role-name strings in [infra/envs/prod/iam_github.tf](infra/envs/prod/iam_github.tf). `github-actions-sanitize-release` goes in `iam_ci_release.tf` (production `v*` subject, state prefix `envs/sanitize/`, push/pull on `quiver-sanitize` only through the module, pull/describe on the test repo through the inline statement above, KMS Encrypt/Decrypt/GenerateDataKey* on the central CMK with `kms:ViaService` for ECR in us-east-2, PassRole on job, execution, and reaper task to `ecs-tasks.amazonaws.com`, PassRole on the scheduler role to EventBridge Scheduler, schedule Get/Update on `quiver-sanitize-reaper`). `github-actions-sanitize-release-build` goes in `iam_ci_build.tf` (test/master subject, push/pull on the test repo only, same ECR KMS grant, no apply, no Secrets Manager, no SSM). Both attach the shipped `deny_deployed_release` through `source_policy_documents`. The release role also attaches shipped `read_deployed_release`. No new copy of those documents. Reuse `local.deployed_release_parameter_arn` and `local.sanitize_repository_arn`.
- **Refresh allows (R6.3).** The release role also gets read-only Describe, Get, and List on the sanitize stack's resource types so `terraform plan` can refresh, including `ecs:DescribeTaskDefinition` on `Resource: "*"` and EC2 describe for the prod VPC and private subnet data sources ([network.tf](infra/envs/sanitize/network.tf) lines 6–22). Family-scoped ECS describe and list where the API allows it, for `quiver-sanitize` and `quiver-sanitize-reaper` only. It does not get `ecs:DescribeServices` on the prod API. It does not get `secretsmanager:GetSecretValue`, pack-object `s3:GetObject`, or `logs:GetLogEvents` / `FilterLogEvents` on the audit group, and no RDS write or connect. `RegisterTaskDefinition` and `DeregisterTaskDefinition` are scoped by family where AWS allows; an unscoped action is an R8.7 row, not a silent star.
- The module requires `state_bucket_arn`, `state_key_prefix`, and `state_kms_key_arn`, and it always attaches the state policy. Add `enable_state_access` (default `true`). The build role sets it false and does not get those arguments. The release role leaves it true. This is the only change to `infra/modules/iam_github_role`.
- Clone-tag Deny on both CI roles, same shape as [infra/envs/prod/iam_github.tf](infra/envs/prod/iam_github.tf) lines 87–107. Pepper, pack-object, audit-mutation, and RDS modify/delete/connect Denies on both.
- OIDC provider: a data source in the sanitize stack for the provider the prod stack already uses. Do not create a second provider. CI does not create or edit these roles.
- Laptop safety (R4.5): `pnpm tf:sync-sanitize-digest`, modeled on [scripts/cd/sync-prod-image-digests.sh](scripts/cd/sync-prod-image-digests.sh), writes the live task-definition digest into gitignored tfvars. A Terraform check refuses a plan whose digest differs from the live pin unless `-var allow_sanitize_digest_change=true`. That flag still cannot move a real digest back to the sentinel or null. CI sets the flag; a laptop apply of a non-pin change does not.

Do not edit the central key policy. Do not add `quiver-sanitize` to the AdministratorAccess deploy roles. Do not touch the test-env lock ([tfLockCatalog.ts](infra/ops/sanitize/src/testSetup/tfLockCatalog.ts)).

### 2. Prod writer grants only

Extend the existing narrow grant at [infra/envs/prod/iam_github.tf](infra/envs/prod/iam_github.tf) lines 109–123 from `ssm:PutParameter` to `ssm:GetParameter` and `ssm:PutParameter` on that one parameter, `ecs:DescribeServices` on the prod API service, and `ecs:DescribeTaskDefinition` (unscoped, registered). Update the lock test at terraformContents.test.ts lines 416–427 (“allows only PutParameter”) to that exact list. Do not create the parameter, its placeholder, or its write Denies again.

### 3. Master build in deploy-test.yml

`ci-pr.yml` does not run on push to master. Leave the existing deploy job's gate where it is ([deploy-test.yml](.github/workflows/deploy-test.yml) lines 109–114, including `pnpm migration:lint` and `pnpm build`). Lifting those steps into their own job would split the checkout, the version capture, and the Cognito bundle away from the apply that reads them.

Two new jobs, not one. A workflow content test asserts the push step `needs` the integration job (AC 14). Putting both in one job makes that test a lie.

- `sanitize-integration` `needs` the deploy job, so the merged-commit gate has already passed. It runs the same suite as `ci-pr.yml`'s `sanitize-integration`, including the R9.5 files, `realSchemaRoundTrip.sh`, and the committed-file drift check, on this `GITHUB_SHA`. No `continue-on-error`. A missing named test file fails the job. An unframed pack (no `quiver-pack/1` header) fails this gate (AC 39). That assertion lives in the gate, not only in the image start check. `extractPack`'s empty-report fallback stays; removing it is out of scope.
- `sanitize-build` `needs` `sanitize-integration`. It sets `environment: test`, or the OIDC subject will not be `environment:test:ref:refs/heads/master` and the build role will refuse it. It assumes `github-actions-sanitize-release-build` only. `timeout-minutes` at least 60. No `paths` filter.

`sanitize-build` then:

- `docker buildx build --platform linux/amd64 --provenance=mode=max` from the repo root (R5.3), `SANITIZE_COMMIT=${GITHUB_SHA}`, OCI labels `org.opencontainers.image.revision` and `org.opencontainers.image.source`. If ECR or KMS rejects the attestation, document why in the ADR addendum and keep the R5.2 job summary. The primary `sha-` lookup still works. The rollback fallback fails closed until an attestation is actually stored, because that fallback requires it.
- Push the candidate tag first. Run that digest with no AWS credentials and with `--network host`, because `transform --local` accepts only `localhost`, `127.0.0.1`, or `::1` ([localHost.ts](infra/ops/sanitize/src/localHost.ts)). A GitHub service hostname fails the check every time. The runner's MySQL service is published on `127.0.0.1`.
- Override `SANITIZE_DATABASE`. The image defaults it to `quiver`, and local mode refuses `quiver` and `quiver_dev` ([integrationGuard.ts](infra/ops/sanitize/src/integrationGuard.ts)). Use a scratch name and a test pepper of at least 32 bytes. Migrate that database with `pnpm --filter @quiver/api migration:run` in this job, then run CLI help, `transform --local`, and `restore --print-report`. Require a `quiver-pack/1` frame. Confirm the three baked documents are present and the commit file equals `GITHUB_SHA`.
- The one-migration-short case is a second scratch database in the same job. Its `schema_mismatch` is the expected result and must not fail the step under `set -e`. An unexpected success, or a failure of the fully migrated database, does fail the step.
- A deliberately broken image (bad entrypoint or a failed start-check command) fails before the `sha-` tag (AC 24). That is a fixture of the tag decision, not only a comment that a failure skips the tag.
- On success of the full database only, add the `sha-` tag to that same digest. A missing document or a broken image does not get the `sha-` tag.
- Write the R5.2 record to the job summary: commit, workflow run id and attempt, source tag (`sha-…`), and the digest. Promoted tag, prod digest, ECR scan status, and the pinned task-definition revision are written by the promote job, which is the only place those exist.
- Primary lookup later takes the latest image whose tags start with `sha-<commit>-`, same as the API lookup at [release-prod.yml](.github/workflows/release-prod.yml) lines 221–224. A second master build of the same commit is normal. "Two candidates fail" applies to the rollback fallback, not to two `sha-` tags.

The test repo does not exist until apply #1. The first `sanitize-build` run after merge fails closed with an error that names R7.2 step 3b. The API deploy job can still have succeeded. Recovery is Mark's SSO apply, then `workflow_dispatch` of deploy-test. That is not a seed path. Do not cut a `v*` tag until `sanitize-build` is green for that commit: the writer and the pin ship in the same merge, and a missing image fails the API release (R9.3) rather than only the pin.

### 4. Release workflow

In [release-prod.yml](.github/workflows/release-prod.yml) (trigger lines 49–51, calver 94–104, on-master 106–111, web sync 277–286, migrations 292–297, apply 328–338):

- **Verify job**, before any prod side effect. It uses `environment: production` and assumes `github-actions-sanitize-release` only, never the prod deploy role. Lookup the latest `sha-<commit>-` image in `quiver-sanitize-test` (same "latest by push time" rule as the API). Empty success may fall back only to exact `pinned-<commit>` or a prior `v*` tag of that commit, then re-check revision label, `SANITIZE_COMMIT`, the provenance attestation from R5.3, and a successful `sanitize-build` job on that SHA (`gh run list` for `deploy-test.yml`, `permissions: actions: read`). A lookup error fails closed. No attestation means no fallback. Two fallback digests fail. The primary `sha-` lookup does not require the attestation. Output `digest` and `rollback`. The checkout must fetch the tag object (`git fetch origin tag`) or an annotated message is invisible and a missing image fails closed. No `docker build`.
- **API job** `needs` verify and does not `needs` the pin job. It calls `scripts/cd/sanitize-deployed-release.ts` (`tsx`). Before migrations: `ssm:GetParameter`. `ParameterNotFound` or any read error fails with zero puts. A successful read of the placeholder `unset` is the expected first write, not a failure: readers refuse it, the writer replaces it. Then write `deploying <commit> <tag>`. Write `steady` only after the stability wait and after smoke, and only when `steadyWriteDecision` returns allow for the one PRIMARY COMPLETED deployment on the revision this job applied. Smoke stays in this job today; writing `steady` before smoke would let `start` proceed on a red release. Circuit-breaker rollback ([ecs_service/main.tf](infra/modules/ecs_service/main.tf) lines 125–127), a FAILED rollout, a commit mismatch, or a failed smoke writes nothing more and fails the job, leaving `deploying`. The Q12 path writes the parameter the same way, sets `rollback` so the pin job is skipped, and prints `sanitize pin behind API (API-only rollback)`.
- **Promote + pin job** `needs` the API job and verify, `environment: production`, and `if` the verify output is not the rollback. It uses `needs.<verify>.outputs.digest` and does not look the image up again. Promote with `imagetools create` onto the `v*` tag and `pinned-<40-hex>`. Re-inspect; inequality fails. Idempotent if those tags already point at that digest. Then `terraform init -backend-config=backend.hcl` and `terraform plan -out=plan.bin` in `infra/envs/sanitize` (R4.1) with `-var sanitize_image_digest=<digest>` and `-var allow_sanitize_digest_change=true`. Leave `hipaa_aws_profile` null so the ambient OIDC credentials are used, and keep `allowed_account_ids` (R4.4). Pass `operator_trust_role_arns` and `break_glass_role_arns` as `TF_VAR_*` JSON from GitHub `production` environment variables (not secrets, not workflow literals, not printed). Apply the saved plan only. `break_glass_role_arns` stays empty. The job summary completes the R5.2 record: promoted tag, prod digest, ECR scan status, and the task-definition revision that was pinned.
- Before plan, the pin job refuses unless the parameter is `steady` and its commit and tag equal this release. Fixed reason phrases only; never print the raw value. Assume `github-actions-sanitize-release` only.

**Plan guard** (new script, fixture-tested, no live AWS): allow an image-only replace of both families to the same verified digest, and the reaper schedule’s `task_definition_arn` only. First-pin exception is exact: prior digest null or sentinel, planned digest real, schedule `DISABLED` to `ENABLED`, heartbeat actions `false` to `true`, both families, nothing else. Reject the reverse move, any state/digest disagreement, a one-family plan, an IAM diff (including an ARN-only policy update), environment/command/role changes, schedule `input` or expression changes, and any other alarm change. On reject, exit non-zero and do not apply. A partial apply is possible. The failure summary reports what it read after the failure (AC 28): the live latest ACTIVE revision of each family and that revision's image digest or commit, the reaper schedule's target revision, the pinned commit, and the release commit. It does not assume nothing changed.

### 5. Docs

Rewrite the laptop-build sections in [docs/sanitized-data-operations.md](docs/sanitized-data-operations.md) (lines 68–72, 190, 195–197) to the CI path, and remove every other laptop-build or break-glass image instruction in the runbook, the Dockerfile header, and [infra/envs/sanitize/README.md](infra/envs/sanitize/README.md). AC 8 is the whole doc set, not those three paragraphs. A broken CI path is fixed by re-running CI and then cutting a release. Say how to read `start`'s refusal, and where the job summary and ECR show the digest, commit, and run id (R8.1, R8.4).

Delete the tfvars enable paragraph (line 72) and reword the Apply once sentence at line 60. It currently says the schedule is created DISABLED so the apply does not start a reaper. It should say the schedule is DISABLED because no real digest is pinned yet (R8.8).

The failure and recovery section (R8.6) states that the prod schema may already be at N while the pin is at N-1, how to read the failure summary, and how to re-run the failed job. The tag match is the requirement. The baked commit file compared with the deployed commit is only a should. Name `schema_mismatch` and `safe_column_unknown`. There is no manual check before `start`. Map each state to the code in [pin/reasons.ts](infra/ops/sanitize/src/pin/reasons.ts) lines 5–19: parameter `unset` to `deployed_unreadable`, the sentinel before the first pin to `pin_missing`, a release in progress to `api_deploying` (`start` waits up to 15 minutes, [targets.ts](infra/ops/sanitize/src/pin/targets.ts) line 25), pin-behind and a Q12 rollback to `pin_behind_api`, a read failure to `lookup_failed`. Also name the two coverage-gate blind spots, and that a release during a live run may stop that run (no test).

Renumber the first-run gate at line 26 to step 5 and require both check scripts to print `pass`. Reword [docs/dev/sanitize-first-run-record.md](docs/dev/sanitize-first-run-record.md) so the step 3a check matches the fold-in: no IAM change except `put_deployed_release` and IAM changes that only follow a task-definition ARN, and no other new IAM resource except the PR 79 clone-tag Deny (R8.7). The record's current "parameter, writer grant, and API rollout only" wording is the stale check.

Keep [apps/api/content/operator-docs/sanitized-data-operations.md](apps/api/content/operator-docs/sanitized-data-operations.md) byte-identical via `pnpm updocs`. Add an ADR-0019 addendum: CI-built images, the two extra roles outside the five, the repo policy, the plan guard, Q1–Q13, and, if it happens, why ECR or KMS rejected provenance attestations. Register new `Resource: "*"` uses in engineering-standards R8.7. Fix the "Four roles" comment at [iamRoles.test.ts](infra/ops/sanitize/src/infra/iamRoles.test.ts) line 4; leave the five-name assertion at line 13.

Production modules under `infra/ops/sanitize/src/**` stay untouched. Tests and the shared fixture in that tree do change. Do not assert a clean `src/**` diff: that assertion fails AC 19, 35, 36, 40, 41, 44, and 45. No PHI in docs, comments, or the plan guard's output.

## Operator sequence after the code is on master

This is Mark’s work, not the agent’s apply.

1. Step 1 (sentinel in tfvars) was reported applied. Confirm no `quiver-sanitize-*` clone before any further SSO apply.
2. Step 3 (QVR-151 stack) is recorded on this branch as applied 3:02 PM CT. Confirm that plan had no image or schedule change. If it was not actually applied, it has to run before apply #1 or the pin guard will reject QVR-151’s IAM and alarm diffs.
3. Step 3a (`v2026.11.03.1`) is done. Confirm the parameter still reads `unset` before the writer merges.
4. Step 3b, SSO apply #1 from a clean checkout: repos, policies, both CI roles, sentinel local, computed schedule, revision-ARN removal. Digest stays the sentinel, so the schedule stays `DISABLED`.
5. Mark adds the release role to `cross_account_principal_arns` and applies bootstrap in the Management account. He sets the two GitHub `production` environment variables and deletes leftover `reaper_schedule_state` / `sanitize_image_tag` lines from local tfvars.
6. Re-run deploy-test so the merge commit has a green `sanitize-build` job. Do not cut a `v*` tag before that.
7. Step 3c (D1 pin, signed addendum text including the QVR-151 R11 line) is Mark's commit, separate from this wiring.
8. The next `v*` release is the first pin (step 4) and the R3.6 proof. Its step summary records both digests and the attestation list. It must show no IAM diff. Steps 5–7 (both scripts print `pass`, one ACTIVE revision per family, first `start`) stay manual. QVR-151 already blocks `start` until the pin matches.

## Tests that would fail without this change

Beside [terraformContents.test.ts](infra/ops/sanitize/src/infra/terraformContents.test.ts) and [prodImageDigestPin.test.ts](apps/api/src/__tests__/infra/prodImageDigestPin.test.ts):

- Sentinel and null plan to `DISABLED` with heartbeat actions off; a real digest plans to `ENABLED` with actions on. No `reaper_schedule_state` remains. Both families render `@<digest>` and the validation rejects a tag.
- No sanitize IAM document references `aws_ecs_task_definition.<name>.arn`.
- Repo policy allow/Deny, including `BatchDeleteImage` and the applier-only admin exemption. A policy-simulator or plan fixture shows that principal can still apply `infra/envs/sanitize` and that the release role cannot `SetRepositoryPolicy` (AC 30). A string match that the exemption exists is not that test. Lifecycle JSON test under both AND and OR readings rejects a rule that would select `pinned-`.
- CI role trust, no managed policies, build role has no state and no write on `quiver-sanitize`, every `kms:` statement has `kms:ViaService`, both roles attach `deny_deployed_release`, release role attaches `read_deployed_release`, a fixture without the Deny fails. `Resource: "*"` is allowed only for actions in the R8.7 register. The release role has the R6.3 refresh reads, including `ecs:DescribeTaskDefinition` on `*` and no `ecs:DescribeServices` on the prod API. It has none of the forbidden secret, pack-object, or audit-log reads. Account-wide plaintext `environment` scan over `infra/` task definitions, with a planted failing fixture.
- Contract test: Terraform sentinel equals `SENTINEL_DIGEST`, promote tag is `pinned-` plus 40 hex on the same digest as the `v*` tag, repository is `quiver-sanitize`.
- Guard fixtures for every accepted and rejected case in AC 19, including an ARN-only IAM diff. The partial-apply summary fixture includes each family's revision and image digest or commit, the schedule target, and the pinned commit next to the release commit (AC 28).
- Workflow content tests for the push step `needs` `sanitize-integration`, `environment: test` on `sanitize-build`, `--provenance=mode=max`, no path filter, no second digest lookup, verify before web sync and migrations, API job does not `needs` the pin job, `terraform init -backend-config=backend.hcl`, candidate tags ignored by lookup and fallback, writer Get-before-Put and zero puts when missing, Q12 marker behavior. A broken-image fixture fails before the `sha-` tag (AC 24). An unframed pack fails the R9.5 gate (AC 39).
- `scripts/cd/sanitize-deployed-release.ts` imports `steadyWriteDecision` and the parse/format functions; a test fails if those bodies are copied. Extend [deployedReleaseFixture.ts](infra/ops/sanitize/src/pin/deployedReleaseFixture.ts), which today only builds steady and deploying text. Add placeholder, malformed, and missing there. QVR-151's tests already import it. Do not add a second fixture.
- Runbook byte-copy and hygiene stay green. Add an assertion that the laptop `docker build` paragraph is gone.

No AC and no test for a pin during a live run (Mark’s option (a)).

## Out of this change

QVR-137 (AdministratorAccess), QVR-150 (running digest on `run.start`), SFTP relay CI, sanitize production modules, running `start` from CI, on-demand promotion, and base-image digest pins. `extractPack`'s empty-report fallback stays.

Deferred Shoulds, not silent omissions: a bounded self-retry of the promote and pin jobs on the same verified digest (manual-step gap 6), an alarm when some principal other than the writer writes the deployed-release parameter, a Management-account SCP on that parameter, and `job_workflow_ref` on the role module. None of these are in this build.
