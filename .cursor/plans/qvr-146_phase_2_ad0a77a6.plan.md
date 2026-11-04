---
name: QVR-146 phase 2
overview: "Phase 1 of QVR-146 is already on master and applied. This plan is the remaining workflow half: build the sanitize image on every master push, then verify, promote, and digest-pin it on the next v* release."
todos:
  - id: master-build
    content: Add sanitize-image.yml. Push the candidate untagged. Tag sha- only after the local transform check. Assume the build role only for push, pull, and imagetools.
    status: completed
  - id: release-pin
    content: Split release-prod.yml. Allowlist plan guard. Verify binds one sha- run. Promote inspects before create. Same ci/ module for the parameter check and the writer.
    status: completed
  - id: trust-workflow
    content: Optional job_workflow_ref on the two sanitize CI roles only. Mark SSO-applies that trust change before the first pin.
    status: completed
  - id: fixtures
    content: Real scrubbed plan JSON, unreadable priors, partial-first-pin orders, dispatch binding, zero imagetools on refusal, and the AC table.
    status: completed
  - id: docs
    content: Runbook step 5, lockout underscore, evidence chain, instance class and map v6, and pnpm updocs.
    status: completed
isProject: false
---

# QVR-146 phase 2: build, promote, and pin the sanitize image

Card [QVR-146](https://linear.app/arrow-audiology/issue/QVR-146/ci-builds-and-promotes-the-sanitize-job-image-by-digest-like-the-api) is still **Planning the Build** on the board. The comments are ahead of that status. Agents do not move the card.

**Already done (do not rebuild).** Phase 1 merged as PR 93. Apply #1, the bootstrap state-bucket grant, and the three GitHub `production` variables are recorded. `v2026.11.04.1` (`90fd8004`, release-prod run 41872014297) applied the prod writer grants and moved `state_access` to `state_access[0]`. The deployed-release parameter still reads `unset`. The sentinel, computed schedule, test repo, both CI roles, digest guard, and ADR-0019 amendment are on `origin/master`.

**This change** is sections 3–5 of the parent plan at [`.cursor/plans/qvr-146_sanitize_image_ci_6dc43a4c.plan.md`](.cursor/plans/qvr-146_sanitize_image_ci_6dc43a4c.plan.md). The numbers below are this document's. Fold-ins B1–B3 and F1–F17 from the phase-2 plan review are in this text. Attended session: leave the diff in the working tree until Mark asks for the implementation branch and the `(implementation)` pull request.

**Branch.** [PR 96](https://github.com/arrow-audiology/quiver/pull/96) lands the v2026.11.04.1 record. `4e3ac75b` is on that branch. The implementation branch is cut from master and does not carry that commit.

Q13 is closed. Mark confirmed option (a) on 2026-11-04: a release that pins while a run is live hands the live clone to the new reaper's baked-in lease and hard-maximum limits, which may stop the run. Operators who need an uninterrupted run avoid cutting a release during it. There is no test. The runbook uses that sentence.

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

## Mark's decisions

- **`job_workflow_ref` is in this change.** Both sanitize CI role trusts require the workflow file, not only the repo, branch, or environment. The module today matches `aud` and `sub` only ([`infra/modules/iam_github_role/main.tf`](infra/modules/iam_github_role/main.tf) lines 11–23). Add an optional `job_workflow_ref`. Null omits the condition, so the test and prod deploy roles render the same trust they have now. A plan of those two stacks that shows a trust change means stop. The condition is `StringLike`, the same as `sub`, because the release value contains `v*`. `StringEquals` would never match that wildcard. The claim has no `repo:` prefix. The build role sets `.github/workflows/sanitize-image.yml@refs/heads/master`. The release role sets `.github/workflows/release-prod.yml@refs/tags/v*`. The content test asserts those two full values on those two roles, not merely that a `job_workflow_ref` condition exists. A different filename or ref fails the test. A null value does not emit the claim. That is what keeps a wrong file from passing CI and failing closed only after Mark's apply.
- **That trust edit is Mark's SSO apply, not the pin job.** The pin guard rejects every IAM address. After this merges, and before the first `v*` tag, Mark applies the sanitize stack from a clean checkout. The plan is the two trust policies only. The digest stays the sentinel and the schedule stays `DISABLED`. If that plan shows anything else, stop.
- **Action SHA pins stay on QVR-106.** This change keeps the existing `uses:` tags. That is an accepted residual.
- **An administrator can write the deployed-release parameter, and there is no alarm.** Accepted risk. No alarm work.
- **The production environment has no required reviewer.** The plan guard is the only stop before apply.
- **A failed candidate is pushed untagged.** No `cand-*` tag and no lifecycle edit. The existing untagged rule expires it after 7 days ([`infra/modules/ecr/main.tf`](infra/modules/ecr/main.tf) lines 26–31). The `sha-` tag is added only after the local check passes. The `v*` and `pinned-` tags are added only by the pin job.

## O1–O4, folded 2026-11-04

Mark accepted O1 (comment 573e4442). O2–O4 are the round-2 fold-ins. The card states them in R3.7, R4.2, R6.2, and AC 28.

- **O1. A re-run finishes a split between two real digests.** The only target is the verified digest D, which is verify's output. Never P, the sentinel, or a third digest. The live family digests are exactly D and P. P is real. The pin job reads from the prod registry that P carries a `pinned-<40-hex>` tag and passes P into the guard. The guard does not infer P from the split. The P-family replace passes the same image-only compare as any pin. Only the family images and the schedule `task_definition_arn` move. The schedule is already `ENABLED` and heartbeat actions are already on. Any state or alarm change is rejected, including turning the schedule on or flipping the alarm. The guard stays an allowlist: this adds one accepted shape and no address or attribute. Accepted fixtures, one per register order: the run family on D and the reaper not; the reaper on D and the run family not, with the schedule on the old target; both families on D with only the schedule target left. Rejected fixtures: P without a `pinned-` tag; a finish toward P; a third digest; a P-family that differs outside the image; a state or alarm flip.
- **O2. `job_workflow_ref` rendering.** A null value renders no condition, through a `dynamic` block, never a wildcard default. `sub` stays the exact environment subject on both sanitize roles. Both sanitize roles set a non-null value. The test and prod deploy roles render byte-identical trust JSON with the null value. The test parses the rendered trust and asserts the exact workflow path and ref: `sanitize-image.yml@refs/heads/master` for build, `release-prod.yml@refs/tags/v*` for release. Neither workflow may become a `workflow_call` or reusable workflow. A content test asserts that neither file declares `workflow_call`, and that verify, pin, and `sanitize-build` are defined in those files, with no local `uses:` workflow job.
- **O3. Plan summaries on the pull request before merge.** Mark records read-only plans of the test and prod stacks, showing that the deploy-role trust is unchanged. Post resource addresses, add/change/destroy counts, and "trust unchanged" only. Never the raw plan text, which prints role and provider identifiers.
- **O4. Always dispatch `sanitize-image` after the trust apply.** Do it once on master, after Mark's trust SSO apply and before the first-pin `v*`, even when the merge push was already green. Record the run on the pull request. The release-role trust is first used at the first pin's verify. If it fails there, the fix is an SSO trust apply, not a re-run.

## Role ARNs and Terraform variables, before merge

[`infra/envs/sanitize/outputs.tf`](infra/envs/sanitize/outputs.tf) already exports `sanitize_build_role_arn` and `sanitize_release_role_arn`. The workflows name variables and contain no ARN. Mark sets both and records who, when, and why before this pull request merges:

- Test environment: `AWS_SANITIZE_BUILD_ROLE_ARN`
- Production environment: `AWS_SANITIZE_RELEASE_ROLE_ARN`

The three production variables GitHub stored in uppercase ([`docs/dev/sanitize-first-run-2026-11-01.md`](docs/dev/sanitize-first-run-2026-11-01.md) lines 94–100) map to lowercase Terraform names:

- `OPERATOR_TRUST_ROLE_ARNS` (JSON list) → `TF_VAR_operator_trust_role_arns`
- `BREAK_GLASS_ROLE_ARNS` (JSON list, empty) → `TF_VAR_break_glass_role_arns`
- `ECR_APPLIER_ARN_PATTERN` (plain string) → `TF_VAR_ecr_applier_arn_pattern`

## 1. Image workflow

New [`.github/workflows/sanitize-image.yml`](.github/workflows/sanitize-image.yml). Do not edit the `deploy` job in [`.github/workflows/deploy-test.yml`](.github/workflows/deploy-test.yml). Trigger: `push` to `master`, and `workflow_dispatch`. Concurrency group `sanitize-image`, `cancel-in-progress: false`.

- `gate` runs the merged-commit commands at deploy-test lines 109–114: install, lint, typecheck, test, `migration:lint`, and build. It does not deploy and it does not run smoke.
- `sanitize-integration` `needs: gate`. Same suite as [`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) lines 192–310. No `continue-on-error`. A missing named test file fails the job. An unframed pack fails this gate. Leave `extractPack`'s empty-report fallback alone.
- `sanitize-build` `needs: sanitize-integration`, `environment: test`. `timeout-minutes` at least 60. No `paths` filter. Its own MySQL 8.0 service on `127.0.0.1`.

The new workflow sets job permissions, the same way release-prod does. `gate` and `sanitize-integration` set `contents: read` only. `sanitize-build` sets `contents: read` and `id-token: write`. No job sets `actions: write`.

Install, migrate, and seed the scratch database before the job assumes a role. The build role is used only to push the untagged image, pull it back, and run `imagetools`. `start` is not this job and does not run here. The check is `transform --local` ([`cli.ts`](infra/ops/sanitize/src/cli.ts) lines 242–256), which reaches `assertAppliedMigrations` ([`sanitizeConnection.ts`](infra/ops/sanitize/src/sanitizeConnection.ts) lines 113–136 and 253). Local mode refuses Aurora ([`transformLocal.ts`](infra/ops/sanitize/src/local/transformLocal.ts) lines 109–129) and refuses `quiver` and `quiver_dev` at lines 86–89.

Then:

- Build `--platform linux/amd64 --provenance=mode=max` from the repo root, `SANITIZE_COMMIT=${GITHUB_SHA}`, with OCI labels `org.opencontainers.image.revision` and `org.opencontainers.image.source`. Push to `quiver-sanitize-test` with no tag. `buildx --output type=registry` without a tag is the push. Record the digest.
- Pull that digest and run it with an environment allowlist, no AWS credentials, no `~/.aws`, and `--network host`. Set `SANITIZE_DB_USER=root` (the image default is `quiver_admin`, Dockerfile line 62). Set `DB_NAME` and `SANITIZE_DATABASE` to the same scratch name. `migration:run` defaults `DB_NAME` to `quiver_dev` ([`data-source.ts`](apps/api/src/db/data-source.ts) line 255). Point both hosts at `127.0.0.1`. Generate the pepper with `openssl rand` and do not echo it.
- The seed is `ci/realSchemaSeed.ts`, run on the host before assume-role. The integration test imports that file. It is outside `src/**`. There is not a second seed after the pull.
- The entrypoint is the CLI and the user is `node` (Dockerfile lines 67–68). Two `docker run`s share one volume that `node` can write. `transform --local --pack-out` writes `local-<runId>.sql.gz` and `local-<runId>.manifest.json` ([`localPackName`](infra/ops/sanitize/src/pack/packNames.ts) lines 15–16). Pass those paths as `SANITIZE_PACK_PATH` and `SANITIZE_MANIFEST_PATH` into `restore --print-report`. Require a `quiver-pack/1` frame. The three pin documents are `image-migrations.json`, `image-safe-columns.json`, and `image-commit`. The commit file equals `GITHUB_SHA`. Also run CLI help.
- Second scratch database, still before assume-role: `migration:run`, then one `migration:revert`. Run `transform --local` against that database. Non-zero exit and output containing `schema_mismatch`. A crash, a bad entrypoint, or a refused connection is a different failure. Success of the short database, or failure of the full database, fails the job.
- A broken image gets no tag. On success of the full database only, add `sha-<commit>-r<run>.<attempt>` with `imagetools create` from that digest, re-inspect, and fail if the digests differ. List attestations in the step summary. If ECR or KMS rejects the attestation, record why in the ADR-0019 amendment and keep the summary. The rollback fallback fails closed until an attestation is stored.
- Job summary, build half: commit, workflow run id and attempt, source tag, digest.

The proof dispatch runs this workflow on master.

## 2. Where the new code lives

Under `infra/ops/sanitize/ci/`, run with `pnpm --filter @quiver/sanitize exec tsx`. That package already depends on the SSM and ECS clients. Do not add them to the root `package.json`. Do not add methods to [`pinAws.ts`](infra/ops/sanitize/src/pin/pinAws.ts).

| File | Role |
| --- | --- |
| `ci/realSchemaSeed.ts` | The one synthetic seed |
| `ci/sanitizeReleaseGate.ts` | Lookup, fallback, and the Q12 decision. Injected ECR, git, and Actions results |
| `ci/sanitizePlanGuard.ts` | Allowlist over plan JSON, plus the summary formatter |
| `ci/sanitizeDeployedRelease.ts` | Writer. Imports `steadyWriteDecision` and the parse/format functions. The pin job's parameter check calls this same module |

AWS I/O is an injected interface. Decision functions do not import the SDK. Tag names, tag messages, and job outputs reach a script only through `env:`. The pin job re-checks that the digest matches `sha256:` plus 64 hex before it uses it. `plan.bin` and the plan JSON are never uploaded or printed.

Vitest include gains `ci/**/*.test.ts`. Coverage include gains `ci/**/*.ts` except the thin SDK entry files, at the same 90% line and branch thresholds ([`vitest.config.ts`](infra/ops/sanitize/vitest.config.ts)). A test asserts the sanitize build output does not contain `src/testSetup/**`. `eslint .` already walks `ci/`.

## 3. Release workflow

Split [`release-prod.yml`](.github/workflows/release-prod.yml). Do not change the API image's pull/tag/push path. The release-tags ruleset gates who may push the tag.

Delete the workflow-level `permissions` block. The verify job sets `contents: read`, `id-token: write`, and `actions: read`. The API job and the pin job each set `contents: read` and `id-token: write`, and do not set `actions: read`. A content test asserts that set. Do not add `actions: write`.

All three jobs set `environment: production`. Verify and pin assume `vars.AWS_SANITIZE_RELEASE_ROLE_ARN` only. The API job assumes `vars.AWS_DEPLOY_PROD_ROLE_ARN` only. Install runs before either assume-role step. The writer's `ecs:DescribeServices` stays in the API job.

- **Verify**, before any prod side effect. Calver and the on-master check are its first steps, before assume-role. Checkout fetches the tag object. No `docker build` and no `buildx build` for the sanitize image. A content test asserts release-prod has neither for sanitize. Verify owns `rollback`.
  - Primary: latest `sha-<commit>-` image in `quiver-sanitize-test`. Parse run id and attempt from that tag. On that run require workflow `sanitize-image.yml`, `head_sha` equal to the tag commit, branch `master`, and event `push` or `workflow_dispatch`. `sanitize-integration` and `sanitize-build` succeeded in that attempt. The highest run id, then attempt, wins. On this path require both `org.opencontainers.image.revision` and `ENV SANITIZE_COMMIT`. Read the env with `imagetools inspect`. Do not start a container to read `image-commit`.
  - Empty success may fall back only to exact `pinned-<commit>` or a prior `v*` tag of that commit. Provenance is required for fallback only. A lookup error fails closed. No attestation means no fallback. Two fallback digests fail.
  - The marker is the exact line `Sanitize-Rollback: api-only`, read from the annotated tag object that points at the commit. `git merge-base --is-ancestor` exit 0 means ancestor. Exit 1 is a forward commit and fails. Any other exit fails closed. Both `deploying` and `steady` supply the deployed commit. A marker together with a found image fails. `unset`, missing, or malformed fails the release. The raw value is not printed.
  - Outputs `digest` and `rollback` (`true` or `false`).
- **API job** `needs` verify and does not `needs` the pin job. It keeps today's prod steps. `GITHUB_ENV` does not cross jobs. It calls `ci/sanitizeDeployedRelease.ts`.
  - Before migrations: `ssm:GetParameter`. A read error fails with zero puts. Placeholder `unset` is the expected first write. Then write `deploying <commit> <tag>`.
  - Write `steady` only after stability and smoke, and only when `steadyWriteDecision` allows the one PRIMARY COMPLETED deployment on the revision this job applied. A failed rollout or a failed smoke writes nothing more and leaves `deploying`.
  - When `rollback` is `true`, this job still writes the parameter, prints `sanitize pin behind API (API-only rollback)`, and the pin job does not run.
- **Promote + pin** `needs` the API job and verify, and runs only when `rollback` is not `true`. It uses verify's digest and does not look the image up again.
  - The parameter check is the first step after assume-role, and it calls the read entry of `ci/sanitizeDeployedRelease.ts`. That entry calls `ssm:GetParameter` and does not call `PutParameter`. The release role attaches `deny_deployed_release` ([`deployed_release.tf`](infra/envs/sanitize/deployed_release.tf) lines 10–23), so a put from this job is a failed release. Refuse unless the parameter is `steady` and its commit and tag equal this release. Fixed reason phrases only. A refusal makes zero `imagetools create` calls.
  - Tags are immutable, and they are created on the prod repository `quiver-sanitize`. The source is the verified digest in `quiver-sanitize-test`. The release role already has `ReadTestRepository` on the test repo ([`iam_ci_release.tf`](infra/envs/sanitize/iam_ci_release.tf) lines 243–257) and push on the prod repo. For each of `v*` and `pinned-<40-hex>`: already on the verified digest means skip; on another digest means fail; missing means `imagetools create`, re-inspect, and require equality. A re-run with both tags already on that digest makes zero creates. Scan status comes from `DescribeImages` on the prod repository. Record it. Do not fail the release on findings.
  - `terraform init -backend-config=backend.hcl` and `terraform plan -out=plan.bin` in `infra/envs/sanitize`. Pass the digest, `allow_sanitize_digest_change=true`, and the three `TF_VAR_*` names. Leave `hipaa_aws_profile` null. Apply the saved plan only. A no-op plan is accepted and skips apply.
  - Job summary: promoted tag, prod digest, scan status, pinned revision.

### Plan guard

`ci/sanitizePlanGuard.ts` is an allowlist. It reads `resource_changes` from `terraform show -json`. It does not read `output_changes`. Fixtures pass JSON. One accept fixture and one reject fixture come from a real scrubbed `terraform show -json` of this stack. No live AWS inside the function. Output is addresses, attribute paths, and fixed reason words only.

A saved plan lists every resource. Ignore `actions: ["no-op"]`. Ignore `mode: "data"` when the action is exactly `read` and the change is not deferred. A deferred read still fails. `terraform_data.require_sanitize_digest` stays a no-op on a pin because its `input` is a constant ([`sanitize_digest_guard/main.tf`](infra/modules/sanitize_digest_guard/main.tf) lines 73–75). If the scrubbed plan contains any other managed change, stop. Do not widen this allowlist in the same change.

Only these four addresses may have a managed change:

- `aws_ecs_task_definition.sanitize`, actions create and delete
- `aws_ecs_task_definition.sanitize_reaper`, actions create and delete
- `aws_scheduler_schedule.reaper`, update, and only `state` plus `ecs_parameters.task_definition_arn`
- `aws_cloudwatch_metric_alarm.reap_heartbeat`, update, and only `actions_enabled`

The schedule resource is the one in [`reaper.tf`](infra/envs/sanitize/reaper.tf) lines 91–96. The alarm is the one in [`alarms.tf`](infra/envs/sanitize/alarms.tf) lines 72–84. The reaper role policy interpolates `family:*` ([`reaper.tf`](infra/envs/sanitize/reaper.tf) lines 57–59), so a new revision does not change that policy.

Anything else fails, including another address, another action, another attribute on the schedule or the alarm, `forget`, an import, a `moved` previous address, a deferred data read, `errored`, an empty or unparseable plan, and an unknown `format_version` major.

`create_before_destroy` is why a pin is create plus delete ([`cluster.tf`](infra/envs/sanitize/cluster.tf) lines 116–117 and 176–177). For each family, parse `container_definitions` as JSON. They are equal except `[0].image`. The repository portion of the image does not change. Both `after` digests equal the digest the guard was given, which is verify's output. Compare with [`digestFromImage`](infra/ops/sanitize/src/pin/pinCheck.ts) lines 53–59. The scrubbed plan names the task-definition attributes that differ because they are computed. The test allows that list and no other attribute change. `arn`, `revision`, and `id` are the start of that list; `arn_without_revision` is added only if the scrubbed plan shows it.

A first pin is accepted only when each family's prior digest is exactly `SENTINEL_DIGEST`, or there is no prior, and the planned digest is real. The schedule moves `DISABLED` to `ENABLED` and heartbeat actions move false to true. An image `digestFromImage` cannot read is rejected with `prior image unreadable`. Fixtures: another repository, a tag form, and a malformed digest.

A re-run after a partial first pin is accepted only when the planned digest D is real, D equals verify's digest, D equals at least one live family digest, and every live family digest is D or the sentinel. The only other moves are a sentinel family to D, the schedule target to the new reaper revision, `DISABLED` to `ENABLED`, and heartbeat false to true. Never the reverse. Add one accepted fixture for each order: run-family register, reaper-family register, schedule update, alarm update. Reject a finish toward a third digest, and a finish that turns the schedule or the alarm off. A split between two real digests is the O1 finish above, and only when the guard is given P. The laptop module's broader `split_recoverable` is unchanged.

`data.aws_vpc.prod` calls `ec2:DescribeRouteTables` ([`network.tf`](infra/envs/sanitize/network.tf) lines 6–11). Provider 5.100.0 logs a warning when that call is denied. A warning is not a failed plan. Do not grant the action. The runbook names that noise.

The failure summary says which of the four states it found: each family's revision and digest, the schedule target and state, heartbeat `actions_enabled`, and the pinned commit next to the release commit. It formats injected results. The runbook says to re-run the failed pin job.

Give verify about 15 minutes, the API job today's 40, and the pin job at least 30.

## 4. Docs

In [`docs/sanitized-data-operations.md`](docs/sanitized-data-operations.md):

- Line 26 calls the one-time check step 7. Card R8.7 makes it step 5. Change that number. Delete the stale sentence in that paragraph, and delete the line 204 sentence that says the pin-check apply leaves the schedule disabled and does not change the image.
- Line 132 becomes: no per-run manual check; steps 5 and 6 are one-time.
- Replace the heading "Push the image and pin the digest", the `docker build` paragraph (line 83), "A new image" (line 203), and "Build the image" (lines 208–210). Replace the step 3a sentence (line 116). Reword line 60: the schedule is DISABLED because no real digest is pinned yet.
- Name steps 3, 3a, 3b, 3c, then 4 through 7. Step 3c is Mark's signed addendum. Steps 5 through 7 stay manual.
- Repeat the two blind spots next to the refusal codes. They are already under Schema changes (line 200): a `safe` table is not walked, and a change with no migration and no new column is invisible to both checks.
- The lockout paragraph, in both copies, says not to create a permission set whose name is the applier's name plus `_`.
- The failure section names the four guard states and says to re-run the failed pin job. Prod schema may already be at N while the pin is at N-1.
- The evidence chain is the attestation, the CloudTrail register, the schedule and alarm events, and `run.start`. Note the expected `DescribeRouteTables` denial noise.
- A rollback tag is `git tag -a`, with the exact marker line in the message. `pnpm release` refuses an older commit by design. After this merges, every `v*` tag, hotfixes included, needs a green `sanitize-build` on that commit. While the parameter reads `unset`, the Q12 marker cannot help. A dropped build is recovered by `workflow_dispatch` of `sanitize-image` on master and tagging that HEAD. The verify error says so. This replaces "no release freeze".
- The live-run sentence is required. Mark confirmed option (a) on 2026-11-04: the new reaper's baked-in lease and hard-maximum limits apply to the live clone and may stop the run. Operators who need an uninterrupted run avoid cutting a release during it. Add no test.
- [`infra/envs/sanitize/README.md`](infra/envs/sanitize/README.md) has no laptop image paragraph. Keep its sync line. Both that README and [`infra/ops/sanitize/README.md`](infra/ops/sanitize/README.md) say the clone uses the source writer's instance class (`readWriterClass` in [`cloneCluster.ts`](infra/ops/sanitize/src/isolate/cloneCluster.ts)), not a fixed `db.r6g.large`, and that `map_version` is 6. The ops README history line still stops at 5 (line 11) and the clone line still says `db.r6g.large` (line 112).

Run `pnpm updocs`. Extend the ADR-0019 amendment only if provenance is rejected. No PHI in docs, comments, or guard output.

## 5. Tests

Do not edit a repository policy or a role grant. The trust condition above is the only IAM edit, and Mark applies it before the pin. The first pin plan shows no IAM diff.

- Release-gate fixtures: no image, digest mismatch, revision label not the tag commit, label-only match, two candidates, ECR error, a different workflow, a different `head_sha`, a job that failed in this attempt, two tags where the higher run id then attempt wins, and a `workflow_dispatch` on `master` accepted. Rollback fixtures: marker with no image ships the API and does not promote; marker plus a found image fails; forward commit fails; a non-0-or-1 ancestry exit fails; `unset` fails; a normal release with no image fails.
- Plan-guard fixtures from section 3, including a no-op ignored, a data read allowed only at a data address the sanitize stack declares, any other data read rejected, a deferred read rejected, the three unreadable priors, the four partial-first-pin orders, the three O1 register orders, and the O1 rejects (P without a `pinned-` tag, a finish toward P, a third digest, a P-family that differs outside the image, a state or alarm flip). A scrubbed `terraform show -json` capture is not in this change. A refusal fixture makes zero `imagetools create` calls. The pin path makes zero `PutParameter` calls. A re-run with both tags present makes zero creates.
- Writer: Get-before-Put with zero puts when missing. The test fails if `steadyWriteDecision` or the parse/format functions are copied. The pin check and the writer call the same module.
- Workflow content tests: build `needs` integration, `deploy-test.yml` has no sanitize job, the integration file lists match, environments, provenance, no path filter, no second digest lookup, calver and on-master before assume-role, verify before web sync and migrations, API job does not `needs` the pin job, backend init, the three `TF_VAR_*` names, both role-ARN variable names and no ARN literal, no `secrets.` pepper, install before assume-role, outputs only through `env:`, verify's permission set, image-workflow permissions as in section 1, no `actions: write`, no sanitize `docker build` in release-prod, `job_workflow_ref` `StringLike` with the exact build value `.github/workflows/sanitize-image.yml@refs/heads/master` and the exact release value `.github/workflows/release-prod.yml@refs/tags/v*`, a wrong filename failing that test, and prod tags created from the test-repo digest.
- `rg` over the diff finds no new account IDs, ARNs, KMS key IDs, or production domains. The existing management-role ARN in `release-prod.yml` stays.
- Runbook byte-copy stays green. The laptop `docker build` paragraph is gone.
- Assert `DenyPushExceptRelease` and `DenyPushExceptBuild`. Add the real-to-null fixture in [`pin.tftest.hcl`](infra/modules/sanitize_digest_guard/tests/pin.tftest.hcl). Tighten the task-definition ARN walk, the deployed-release parser tests, and the `pinned-` plus 40 hex contract.
- `terraform test` evaluates `caller_may_write_repo_policy` with no AWS: an SSO caller passes, the release role passes, the operator and job roles fail, and a pattern that matches a stack role fails. A test asserts the validation regex equals `local.ecr_applier_pattern_regex`. The TypeScript `iamArnLike` test stays as the string lock. The data source in [`image.tf`](infra/envs/sanitize/image.tf) lines 34–35 is not called by the fixture. The fixture supplies the caller and role ARNs to the same expression.
- [`plaintextEnvironmentNames`](infra/ops/sanitize/src/testSetup/tfText.ts) throws when `bodiesNamed` gets an empty body or `listEntries` stops early. Plant an unparsed fixture and a multi-line list fixture. That helper is the only non-test file under `src/**` this pull request may change. The permission-set pattern's rejection of underscores stays.
- An AC-to-test table maps each acceptance criterion this change claims to the fixture that proves it. ACs 3, 6, 21, and 32 are marked proved only after the live runs, not by a fixture.

## Out of this change

Action SHA pins (QVR-106). An alarm on a non-writer parameter write. A required reviewer on the production environment. `cand-*` lifecycle rules. QVR-137, QVR-150, SFTP relay CI, running `start` from CI, on-demand promotion, and base-image digest pins. `ec2:DescribeRouteTables`. Changing the laptop module's `split_recoverable`.

## After this merges

1. Mark's SSO apply of the two trust policies, digest still the sentinel.
2. `workflow_dispatch` of `sanitize-image` on master once, after the trust apply and before the first-pin `v*`, even when the merge push was already green. No `v*` tag until `sanitize-build` is green on this merge commit. Record the run, both digests, and the attestation list on the pull request first. A forward tag before then fails. While the parameter reads `unset`, the Q12 marker cannot help. If verify then fails the release-role trust, the fix is another SSO trust apply, not a re-run of the pin job.
3. The next `v*` release is the first pin. Its plan shows no IAM diff. The pull request body says that, that every later `v*` tag needs a green `sanitize-build` on that commit, and that only a real Q12 rollback ships the API without a pin.
