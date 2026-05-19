---
name: aws-github-cicd-infra
overview: HIPAA-aware AWS + GitHub Actions deployment plan for the Quiver monorepo (Express API on ECS Fargate, Vite SPA on CloudFront/S3, Aurora MySQL via Terraform), trunk-based with rolling zero-downtime deploys and N-1 migration discipline. Targets a real first deploy to a `test` environment, then promotes via release tags to `prod`. Reviewed and rewritten 2026-05-03 against the current codebase.
todos:
  - id: write-api-dockerfile
    content: Add apps/api/Dockerfile (multi-stage Node 24 + pnpm 10, non-root, /healthz HEALTHCHECK), .dockerignore, and apps/api/src/db/migrate.ts standalone migration entrypoint.
    status: completed
  - id: add-migration-lint
    content: Add scripts/migration-lint.ts that scans apps/api/src/migrations/*.ts for N-1 contract patterns and gates PRs.
    status: completed
  - id: ci-pr-workflow
    content: Promote api-integration workflow into ci-pr.yml covering lint/typecheck/build/unit/integration plus migration-lint plus terraform fmt/validate/plan.
    status: completed
  - id: bootstrap-tf-state
    content: Create infra/bootstrap/ Terraform that provisions the S3 state bucket (KMS-encrypted, versioned, native locking) in Management us-east-2 and apply once with SSO.
    status: completed
  - id: tf-foundational-modules
    content: Implement infra/modules/{network,ecr,secrets,observability,iam_oidc_github,iam_github_role,security_baseline} (the §12.3 batch; iam role split into a sibling module so the OIDC provider stays a singleton).
    status: completed
  - id: tf-workload-modules
    content: Implement infra/modules/{cognito,aurora,ecs_alb,ecs_service,cloudfront_web} (the workload-tier modules consumed by envs/test in §12.4).
    status: completed
  - id: tf-test-env
    content: Compose infra/envs/test/ (Aurora Serverless v2, ECS Fargate API, CloudFront/S3 web, fresh Cognito pool, ACM, Route53 records).
    status: completed
  - id: github-deploy-test-workflow
    content: Add .github/workflows/deploy-test.yml using OIDC, including ECS one-off migration task before service update and pnpm test:smoke at the end.
    status: completed
  - id: first-test-deploy
    content: Apply test env Terraform with SSO, populate Secrets Manager values out-of-band, run deploy-test.yml from master, verify pnpm test:smoke passes against api.arwaud.com.
    status: completed
  - id: tf-prod-env
    content: Clone infra/envs/test → infra/envs/prod with Multi-AZ provisioned Aurora, separate Cognito pool, prod domains, GitHub `production` environment with required reviewers. See §12.7 for the as-built operator playbook. Code scaffold landed 2026-05-16 ([infra/envs/prod](/Users/mark/code/quiver/infra/envs/prod)); first apply landed 2026-05-17 — 139 resources, plan is a no-op, operator secrets + admin user populated, bootstrap re-applied with deploy-prod role ARN in both cross-account lists. GitHub `production` environment wired (self-reviewer, `AWS_DEPLOY_PROD_ROLE_ARN` only, `v*` tag restriction) as part of the first release on 2026-05-18.
    status: completed
  - id: release-prod-workflow
    content: Add .github/workflows/release-prod.yml triggered on v* tags with manual approval gate, then cut a first calver tag via `pnpm release`. Merged to master 2026-05-18 (PR #1); first green release `v2026.05.18.1` — digest promotion from test ECR, prod migrations, terraform apply, ECS stable, smoke green; operator login at https://app.arrowaud.io verified. Follow-up fix same day — `pnpm build:cognito-otp-lambda` added to release-prod.yml (parity with deploy-test; first run failed on missing gitignored lambda dist during apply).
    status: completed
  - id: runbooks
    content: Author docs/runbooks/{deployment-rollforward-rollback,aurora-restore,incident-response-oncall,migration-release-contract}.md.
    status: pending
  - id: ses-production-access
    content: Open AWS support case to move SES out of sandbox in AA-HIPAA-Production us-east-2 (one case covers both test/arwaud.com and prod/arrowaud.io). Until granted, verify each tester's recipient email via `aws ses verify-email-identity`. See §15.1.
    status: pending
  - id: dev-otp-mode
    content: Decide and document the dev/laptop story for email OTP (the hand-rolled dev Cognito pool has no Custom-Auth Lambdas, so OTP is a runtime no-op). Default = exercise OTP via integration tests + test env; document the .env swap pattern for end-to-end laptop testing. See §15.3.
    status: pending
isProject: false
---

# AWS / GitHub CI/CD Plan (HIPAA, Trunk-Based)

## 0. Decisions log (locked)

These decisions came out of the 2026-05-03 plan review and govern the rest of this document:

| # | Decision | Source |
|---|---|---|
| 1 | The deployed `test` environment lives in **AA-HIPAA-Production** (`419022575367`) `us-east-2`. **Synthetic data only**: no PHI, no `is_hipaa_ce` orgs in test seeds. | constraint |
| 2 | Build **fresh per-env Cognito pools** (`quiver-test`, `quiver-prod`). The existing `us-east-2_d4BDhcxWp` pool stays as the laptop-`dev` pool. | constraint |
| 3 | `test` Aurora is **Aurora Serverless v2** with a 0.5-ACU floor; `prod` is **Multi-AZ provisioned**. | constraint |
| 4 | Env names are **`dev` / `test` / `prod`**. Secret prefixes are `quiver/test/...` and `quiver/prod/...`. The laptop uses `quiver/dev/...` (or `.env`). | constraint |
| 5 | **Bedrock is out of scope for day 1.** No Bedrock IAM, no diagram entry. Will return when a feature actually calls it. | constraint |
| 6 | GitHub OIDC trust is scoped to **`repo:arrow-audiology/quiver`** with per-env ref conditions. | constraint |
| 7 | Region lock: HIPAA workloads use **`us-east-2`** (primary). `us-west-2` is the documented DR posture but not built day-1. | [AWS_ARCHITECTURE.md](/Users/mark/code/quiver/AWS_ARCHITECTURE.md) §2 |
| 8 | All workload S3 buckets and Aurora storage are encrypted with the central CMK `arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b`. Never SSE-S3. | workspace rule |
| 9 | All AWS access is via **IAM Identity Center** for humans and **IAM Roles + GitHub OIDC** for CI. Zero IAM users, zero static keys. | workspace rule |
| 10 | **Terraform state lives in Management (`183992491952`) `us-east-2`** in S3 bucket `quiver-tfstate-mgmt-us-east-2` with `use_lockfile = true` (Terraform ≥ 1.10 native locking, no DynamoDB), KMS-encrypted with the central CMK, versioned, public-access-blocked. | constraint |
| 11 | **Per-env separate domains, not subdomains.** Test owns `arwaud.com` (`app.arwaud.com`, `api.arwaud.com`); prod owns `arrowaud.io` (`app.arrowaud.io`, `api.arrowaud.io`). Both hosted zones live in Management. This makes the test/prod boundary unambiguous at the DNS, cookie, and CORS layers. | constraint |

### Notes on the locked decisions

- The Terraform state bucket has cross-account read for the `github-actions-pr-plan` role and read/write for `github-actions-deploy-test` / `github-actions-deploy-prod`, scoped by `s3:prefix` to each env's state key. The bucket policy mirrors the central CMK's cross-account grants.
- The central CMK's key policy was originally console-rolled with only `kms:DescribeKey` + `kms:CreateGrant` for Management and no statement at all for HIPAA-Production. That's enough to set bucket-default encryption (no actual KMS API calls) but blocks the very first state-lock write from any downstream Terraform composition. `infra/security-audit/` (added 2026-05-08) takes ownership of that policy and adds the missing workload grants, scoped by `kms:ViaService`. That composition has to be applied after `infra/bootstrap/` and before any env's first plan against the state bucket.
- DNS validation for ACM certs uses Route53 `aws_route53_record` resources via cross-account `aws_route53_zone` data lookups. The Management account holds both hosted zones; the env's deploy role gets `route53:ChangeResourceRecordSets` on only its own zone.
- The example placeholder URL `api-nonprod.example.com` in [scripts/README.smoke.md](/Users/mark/code/quiver/scripts/README.smoke.md) and [scripts/smoke.ts](/Users/mark/code/quiver/scripts/smoke.ts) can be tidied to `api.arwaud.com` (test) when we ship.

---

## 1. Source context and constraints

- Code lives in `arrow-audiology/quiver`. Node 24, pnpm 10, Turborepo. The API ([apps/api](/Users/mark/code/quiver/apps/api)) is Express + TypeORM against MySQL/Aurora; the SPA ([apps/web](/Users/mark/code/quiver/apps/web)) is Vite + React.
- The runtime contract is enforced in code today:
  - `/health` and `/healthz` ([apps/api/src/routes/health.ts](/Users/mark/code/quiver/apps/api/src/routes/health.ts)).
  - Graceful SIGTERM ([apps/api/src/index.ts](/Users/mark/code/quiver/apps/api/src/index.ts)).
  - `TRUST_PROXY`, `SESSION_COOKIE_SECURE`, `SESSION_COOKIE_DOMAIN` env switches ([apps/api/src/config/env.ts](/Users/mark/code/quiver/apps/api/src/config/env.ts)).
  - Secrets Manager paths: `quiver/{env}/db-credentials`, `quiver/{env}/session-secret`, `quiver/{env}/cognito-app-client`, `quiver/{env}/auth-domain/<slug>/client_secret` ([apps/api/src/services/secrets/SecretsLoader.ts](/Users/mark/code/quiver/apps/api/src/services/secrets/SecretsLoader.ts)).
  - Reference task-role policy: [docs/iam/api-task-role.policy.json](/Users/mark/code/quiver/docs/iam/api-task-role.policy.json) (Terraform consumes this; do not duplicate).
  - 5 TypeORM migrations registered explicitly in [apps/api/src/db/data-source.ts](/Users/mark/code/quiver/apps/api/src/db/data-source.ts).
  - Smoke runner already in place: [scripts/smoke.ts](/Users/mark/code/quiver/scripts/smoke.ts) with `pnpm test:smoke`.
- AWS ground truth from [AWS_ARCHITECTURE.md](/Users/mark/code/quiver/AWS_ARCHITECTURE.md):
  - Org SCPs lock all accounts to four regions; the HIPAA account is further locked to `us-east-2` / `us-west-2`.
  - Org-wide CloudTrail to `aa-central-audit-logs-2026` (Security-Audit account).
  - Central KMS CMK lives in Security-Audit; cross-account key policy already exists.
- Auth/identity ops doc ([docs/identity-and-auth-operations.md](/Users/mark/code/quiver/docs/identity-and-auth-operations.md)) is the canonical reference for env-specific Cognito setup; this plan's Cognito work conforms to §11.4 and §11.5.

## 2. Deployment strategy (locked)

| Aspect | Choice |
|---|---|
| Branch model | Trunk-based on `master`; calver release tags `vYYYY.MM.DD.N` for prod (e.g. `v2026.05.16.1`). `N` is the day-counter — the second release on the same day is `.2`, etc. `pnpm release` (script at `scripts/release/tag.sh`) computes the next tag and creates it. |
| Day-1 strategy | Rolling ECS/Fargate (`minimumHealthyPercent=100`, `maximumPercent=200`, `healthCheckGracePeriodSeconds=60`). |
| Health check | ALB target group hits `/healthz`; ECS uses HTTP `/healthz` for container health. |
| Migrations | Run as a **separate one-off Fargate task** (same image, command override) **before** the ECS service is updated to the new task definition. Never on container boot. |
| Default compute | ECS on Fargate. |
| Compute exception | Elastic Beanstalk only for dedicated high-volume import/export workloads with a dedicated ADR. None planned day-1. |
| Day-2 path | Blue/green via CodeDeploy + dual ALB target groups. Adopt when traffic warrants it. |
| Rollback | ECS auto-rollback on health-check failure; Aurora restore via PITR snapshots; web bucket via S3 versioning + CloudFront invalidation. |
| Image promotion | Prod releases promote a **digest** from the test ECR repo into the prod repo. No rebuilds for releases. |

## 3. Account, region, and environment matrix

```
                   ┌──────────────────────────────────────────────┐
                   │ Management (183992491952) us-east-2          │
                   │  - Terraform state S3 (use_lockfile=true)    │
                   │  - Route53 zones: arwaud.com, arrowaud.io    │
                   │  - GitHub OIDC provider (one)                │
                   └──────────────┬───────────────────────────────┘
                                  │ assume-role (cross-account)
            ┌─────────────────────┼─────────────────────┐
            ▼                     ▼                     ▼
┌─────────────────────┐ ┌─────────────────────┐ ┌─────────────────────┐
│ AA-HIPAA-Production │ │ AA-HIPAA-Production │ │ AA-Security-Audit   │
│ (419022575367)      │ │ (419022575367)      │ │ (828078129782)      │
│ us-east-2 — TEST    │ │ us-east-2 — PROD    │ │ us-east-2           │
│  Cognito quiver-test│ │  Cognito quiver-prod│ │  Central CMK        │
│  Aurora SLSv2       │ │  Aurora MAZ prov.   │ │  CloudTrail S3      │
│  ECS Fargate        │ │  ECS Fargate        │ │                     │
│  CloudFront+S3 (web)│ │  CloudFront+S3 (web)│ │                     │
│  ECR (test repo)    │ │  ECR (prod repo)    │ │                     │
└─────────────────────┘ └─────────────────────┘ └─────────────────────┘
```

`test` and `prod` share an account but have **fully separate IAM, VPCs, Aurora clusters, Cognito pools, ECR repos, and Secrets Manager prefixes**. The only shared infra is the central CMK and the org-wide CloudTrail.

`dev` (laptop) keeps using the existing `us-east-2_d4BDhcxWp` pool and `quiver/dev/...` secrets only when a developer chooses to test against AWS. Day-to-day local work uses MySQL via [apps/api/docker-compose.test.yml](/Users/mark/code/quiver/apps/api/docker-compose.test.yml) and the local `.env`.

## 4. Target AWS runtime architecture

```mermaid
flowchart LR
  user[End users] --> cf[CloudFront]
  cf --> s3web[S3 web bucket]
  cf --> alb[ALB]
  alb --> ecs[ECS Fargate API service]
  ecs --> aurora[Aurora MySQL]
  ecs --> cognito[Cognito pool]
  ecs --> secrets[Secrets Manager]
  ecs --> cw[CloudWatch + X-Ray]
  cognito -.federation.-> idp[Customer IdPs]
```

Per-env components (test and prod):

- **Web**: Vite build → S3 (CMK-encrypted, versioned) → CloudFront with ACM cert in `us-east-1` (CloudFront is global; that exception is allowed by SCPs). Origin is the S3 bucket via OAC.
- **API**: ECS Fargate service in private subnets, ALB in public subnets across 2 AZs, ACM cert in `us-east-2`, target group health check `/healthz`. Minimum 2 tasks (test) / 3 tasks (prod).
- **Aurora**: Subnet group across 2 AZs, KMS-encrypted with the central CMK, automated backups (test 7d / prod 35d), PITR. Test = Serverless v2 (0.5–4 ACU). Prod = `db.r6g.large` writer + reader (Multi-AZ).
- **Cognito**: One user pool per env, Managed Login enabled, central app client, hosted-login domain on the AWS-issued URL (custom domain post-launch).
- **Secrets Manager**: Four secrets per env (`db-credentials`, `session-secret`, `cognito-app-client`, plus `auth-domain/<slug>/client_secret` created on demand by the API). All with the central CMK.
- **ECR**: One repo per env (`quiver-api-test`, `quiver-api-prod`), immutable tags, image scan on push.
- **Observability**: CloudWatch log groups with 90d (test) / 365d (prod) retention; X-Ray opt-in; baseline alarms (ALB 5xx, ECS task crash, Aurora CPU/connections/storage) → SNS (`oncall-test`, `oncall-prod`).
- **Network egress**: VPC endpoints for Secrets Manager, ECR, CloudWatch Logs, STS, KMS to keep app→AWS traffic off the public internet and reduce NAT data costs. NAT only for Cognito JWKS and other public dependencies.

## 5. HIPAA + 24/7 operational controls

- AWS BAA covers the account; only HIPAA-eligible services touch PHI paths.
- All in-transit (ACM TLS) + at-rest (KMS) encryption. Central CMK from Security-Audit is the only KMS key for workload S3, Aurora, Secrets Manager, and ALB access logs.
- Private subnets for ECS + Aurora; only the ALB has public ingress.
- IAM is least-privilege per role (deploy roles, task roles); see §8.5 for the role inventory.
- Audit-event stream covered by `audit_log` (app) + CloudTrail (AWS).
- Multi-AZ for ALB/ECS/Aurora; alarms drive on-call at the SNS topic.
- Backup/restore runbook (see §11) covers Aurora PITR drills and S3 versioning rollback.

## 6. CI/CD design

### 6.1 Workflow inventory

| Workflow | Trigger | Purpose | OIDC role |
|---|---|---|---|
| `ci-pr.yml` | `pull_request` to `master` | Lint, typecheck, unit tests, integration tests (MySQL service), build, migration-lint, terraform fmt/validate/plan (read-only against test) | `github-actions-pr-plan` (read-only on test, no apply, no ECR push) |
| `deploy-test.yml` | `push` to `master` | Build + push API image, sync web bundle, run migration task, ECS rolling update, smoke | `github-actions-deploy-test` |
| `release-prod.yml` | `push` of tag `v*` (calver `vYYYY.MM.DD.N`) | Promote already-built image digest to prod, run prod migrations, ECS prod rolling update, smoke | `github-actions-deploy-prod` (requires reviewer approval via `production` GitHub environment) |

`migration-lint` is a job inside `ci-pr.yml` (no AWS access needed).

### 6.2 PR pipeline (`ci-pr.yml`) — required checks

Jobs, all on `ubuntu-latest`, Node 24, pnpm 10:

1. **`validate`**: checkout → setup-node 24 → setup-pnpm 10 → `pnpm install --frozen-lockfile` → `pnpm lint` → `pnpm typecheck` → `pnpm build` → `pnpm test`.
2. **`integration`**: same setup with a MySQL 8.4 service, `QUIVER_INTEGRATION_DB=1`, `pnpm test:integration` (see job `integration` in [.github/workflows/ci-pr.yml](/Users/mark/code/quiver/.github/workflows/ci-pr.yml)).
3. **`migration-lint`**: `pnpm tsx scripts/migration-lint.ts` — fails on `DROP COLUMN`, `DROP TABLE`, `RENAME COLUMN`, `RENAME TABLE`, or `NOT NULL` adds without a `DEFAULT`, unless the migration carries a top-of-file `@migration-contract:` annotation (see §7).
4. **`terraform-check`**: `terraform -chdir=infra/envs/test fmt -check`, `terraform validate`, then assume `github-actions-pr-plan`, `terraform init -backend-config=backend.hcl`, `terraform plan -lock=false -out=tfplan` (no apply). Plan output published as a job artifact.

### 6.3 Test deploy (`deploy-test.yml`) — high-level

Skeleton; the actual file lives in [.github/workflows/deploy-test.yml](/Users/mark/code/quiver/.github/workflows/deploy-test.yml). One material divergence from the sketch below: the as-built sources every per-env identifier (bucket, distribution id, ECR url, cluster/service names, task/execution role ARNs, subnets, task SG) from `terraform output` after `terraform init`, not from `vars.WEB_BUCKET_TEST` / `vars.CLOUDFRONT_TEST` etc. The role ARN stays as a repo var (it has to — it's needed *before* OIDC auth happens); everything else lives in Terraform state to avoid a second source of truth. See the as-built file's header comment for the rationale.

```yaml
name: deploy-test
on:
  push:
    branches: [master]

concurrency:
  group: deploy-test
  cancel-in-progress: false

jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: test
    permissions:
      id-token: write
      contents: read
    env:
      AWS_REGION: us-east-2
      ECR_REPOSITORY: quiver-api-test
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with: { version: 10 }
      - uses: actions/setup-node@v4
        with: { node-version: '24', cache: 'pnpm' }

      - run: pnpm install --frozen-lockfile
      - run: pnpm lint
      - run: pnpm typecheck
      - run: pnpm test
      - run: pnpm build

      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: ${{ vars.AWS_DEPLOY_TEST_ROLE_ARN }}
          aws-region: ${{ env.AWS_REGION }}

      - uses: aws-actions/amazon-ecr-login@v2
        id: ecr

      # 1. Build and push API image; capture immutable digest
      - name: Build & push API image
        env:
          IMAGE_URI: ${{ steps.ecr.outputs.registry }}/${{ env.ECR_REPOSITORY }}
        run: |
          docker buildx build \
            --platform linux/amd64 \
            -t $IMAGE_URI:sha-$GITHUB_SHA \
            -t $IMAGE_URI:branch-master \
            -f apps/api/Dockerfile \
            --push .
          DIGEST=$(docker buildx imagetools inspect \
            $IMAGE_URI:sha-$GITHUB_SHA --format '{{.Manifest.Digest}}')
          echo "IMAGE_DIGEST=$DIGEST" >> $GITHUB_ENV

      # 2. Build SPA pinned to the test API origin
      - name: Build SPA
        env:
          VITE_API_BASE_URL: https://api.arwaud.com
        run: pnpm --filter @quiver/web build

      # 3. Sync web bundle + invalidate CloudFront
      - name: Deploy web
        run: |
          aws s3 sync apps/web/dist/ s3://${{ vars.WEB_BUCKET_TEST }}/ \
            --delete --cache-control "public, max-age=300, s-maxage=86400"
          aws cloudfront create-invalidation \
            --distribution-id ${{ vars.CLOUDFRONT_TEST }} --paths '/*'

      # 4. Register a fresh migration task definition revision pinned to the new digest,
      #    run it, and gate on a clean exit code BEFORE touching the live service.
      - name: Run migrations (one-off ECS task)
        run: scripts/cd/run-migration-task.sh test "$IMAGE_DIGEST"

      # 5. Apply Terraform with the new digest — re-registers the API service task def
      #    and triggers the rolling deploy.
      - uses: hashicorp/setup-terraform@v3
      - run: terraform -chdir=infra/envs/test init -backend-config=backend.hcl
      - run: terraform -chdir=infra/envs/test apply -auto-approve \
          -var "api_image_digest=${IMAGE_DIGEST}"

      - name: Wait for service stability
        run: aws ecs wait services-stable \
          --cluster quiver-test --services quiver-api

      # 6. Smoke against the public endpoint
      - name: Smoke
        env:
          SMOKE_BASE_URL: https://api.arwaud.com
        run: pnpm test:smoke
```

`scripts/cd/run-migration-task.sh` (added with the build) renders a task-def JSON template with the new image digest, calls `aws ecs register-task-definition`, then `aws ecs run-task --launch-type FARGATE` against that revision, then `aws ecs wait tasks-stopped` and asserts `containers[0].exitCode == 0`. Keeping this in a script (not inline YAML) makes it testable locally.

### 6.4 Prod release (`release-prod.yml`)

As-built at [.github/workflows/release-prod.yml](/Users/mark/code/quiver/.github/workflows/release-prod.yml). **First green release:** `v2026.05.18.1` on 2026-05-18 — smoke green, operator login at `https://app.arrowaud.io` verified. Triggered on tag push matching `v*` (workflow itself validates the full calver shape `vYYYY.MM.DD.N` and fails closed on anything else, so `git push origin v0.1` can't sneak through the glob). Same overall shape as `deploy-test.yml` except:

- Uses `github-actions-deploy-prod` role. **Trust is bound to the GitHub environment, not the tag pattern**: `sub_claims = ["repo:arrow-audiology/quiver:environment:production"]`. The "only calver tags can deploy to prod" guarantee comes from layered defenses: the `on: push: tags: ['v*']` filter (layer 1), the in-workflow regex check (layer 1b), the required-reviewer rule on the `production` GitHub Environment (layer 2), and the OIDC trust matching the env-bound sub claim that GitHub overrides into the token when `environment:` is declared (layer 4). GitHub overrides the sub claim regardless of which ref triggered the run, so a trust pinned to `refs/tags/v*` would never match — the env-bound claim is what the token actually carries.
- The `production` GitHub environment is reviewer-gated; current solo-dev posture is single self-reviewer + wait timer 0 + deployment-branches-and-tags restricted to `v*` (so the env can't be selected from a `workflow_dispatch` against master). See §10.1 for the trigger to tighten to external reviewer + 5-min timer when team headcount grows.
- The image is **promoted by digest, never rebuilt.** The workflow runs `aws ecr describe-images --repository-name quiver-api-test` to find the image whose tag matches `sha-<tag-commit>-*` (the format deploy-test stamps every push with), then `docker pull` / `docker tag` / `docker push` re-tags it as the calver tag in `quiver-api-prod`. Fails closed if no test image exists for the commit — operator has to ship to test first (typical flow: merge to master → deploy-test → smoke → `pnpm release` → tag push → reviewer approval → release-prod).
- The deploy-prod role can pull from `quiver-api-test` because it currently holds `AdministratorAccess` (plan §8.5 acknowledges the temporary broad grant). When we tighten to least-privilege, that role will need explicit `ecr:BatchGetImage` / `ecr:GetDownloadUrlForLayer` on the test repo ARN.
- Source of truth for non-bootstrap values: `terraform output` against `infra/envs/prod` (everything per-env) + `aws ecr describe-repositories --repository-names quiver-api-test` (the test ECR url, which the prod state can't expose because the deploy-prod role's state access is scoped to `envs/prod/`).
- Migrations run against the prod cluster via the same `scripts/cd/run-migration-task.sh` + `scripts/cd/migrate-taskdef.template.json` test uses — only the env name (`prod`) and the resolved per-env env vars differ.
- **`pnpm build:cognito-otp-lambda` before terraform apply** — same as deploy-test; the OTP bundle under `packages/cognito-email-otp-lambda/dist/` is gitignored and required by `archive_file` during apply (added 2026-05-18 after the first release run failed without it).
- SPA build uses `VITE_API_BASE_URL=https://api.arrowaud.io` and `VITE_APP_ENV=prod`.
- Smoke runs against `https://api.arrowaud.io`.
- `concurrency.group: release-prod` + `cancel-in-progress: false` — never abort an in-flight prod release; half-applied state is worse than waiting in line.

### 6.5 Deployment safety gates

- ECR `scanOnPush = true`; the workflow fails if findings of severity HIGH or CRITICAL are present.
- Migration-lint blocks any contract-phase DDL without an explicit annotation.
- Migration task's exit code blocks the ECS service update.
- Smoke job is required and gates the workflow's success.
- `concurrency: deploy-test` (and `deploy-prod`) prevents racing deploys.

## 7. N-1 database compatibility (executable, not just policy)

- **Discipline**: every migration is `expand`, `migrate/backfill`, or `contract` — declared in a top-of-file annotation. Default is `expand` if absent.
- **Allowed by default**: `CREATE TABLE`, `ADD COLUMN` (NULL or with `DEFAULT`), `CREATE INDEX` (online), additive enum widening.
- **Disallowed without an annotation**: `DROP COLUMN`, `DROP TABLE`, `RENAME COLUMN/TABLE`, `ADD COLUMN ... NOT NULL` without `DEFAULT`, `MODIFY COLUMN` that narrows type or removes nullability without backfill.
- **Annotation format** (in the migration file's leading JSDoc):
  ```ts
  /**
   * @migration-contract: drop_legacy_org_metadata_column_after_v1.4.0
   * @migration-phase: contract
   * @released-with: v1.5.0  (assumes v1.4.x is no longer running)
   */
  ```
- `scripts/migration-lint.ts` parses each `apps/api/src/migrations/*.ts` and:
  1. Extracts the annotation block.
  2. Greps the SQL strings for the disallowed patterns.
  3. Fails the job unless every disallowed pattern in that file is paired with an annotation.
- The migration release contract is documented at `docs/runbooks/migration-release-contract.md` (added with the runbook batch).

## 8. Terraform planning approach

### 8.1 Repository scaffold

```
infra/
  README.md
  bootstrap/                    # one-time, local state, applied with SSO
    main.tf
    variables.tf
    versions.tf
  modules/
    network/                    # VPC, subnets (2 AZ), NAT, VPC endpoints
    iam_oidc_github/            # GitHub OIDC provider + per-env deploy roles
    ecr/                        # immutable repo + scan-on-push
    ecs_alb/                    # ALB, listeners, ACM cert wiring
    ecs_service/                # cluster, service, task def(s), target group attach
    aurora/                     # cluster, subnet group, parameter groups, master secret rotation
    cognito/                    # user pool + central app client (no IdPs; created at runtime by API)
    cloudfront_web/             # S3 web bucket + OAC + distribution + ACM (us-east-1)
    secrets/                    # 4 named secrets (no values), KMS = central CMK
    observability/              # log groups, alarms, SNS topic
    security_baseline/          # asserts CloudTrail/GuardDuty/SecurityHub/Config are on at the org
  envs/
    test/
      main.tf
      providers.tf
      versions.tf
      backend.hcl               # S3 state bucket + key + use_lockfile
      variables.tf
      terraform.tfvars
    prod/
      main.tf
      providers.tf
      versions.tf
      backend.hcl
      variables.tf
      terraform.tfvars
.github/
  workflows/
    ci-pr.yml
    deploy-test.yml
    release-prod.yml
apps/
  api/
    Dockerfile
    .dockerignore
    src/db/migrate.ts           # standalone entrypoint that runs AppDataSource migrations and exits
docs/
  runbooks/
    deployment-rollforward-rollback.md
    aurora-restore.md
    incident-response-oncall.md
    migration-release-contract.md
scripts/
  migration-lint.ts
  cd/
    run-migration-task.sh
    migrate-taskdef.template.json
```

### 8.2 Versions and providers

```hcl
# infra/envs/test/versions.tf
terraform {
  required_version = ">= 1.10.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.70" }
  }
}
```

```hcl
# infra/envs/test/providers.tf
provider "aws" {
  region = var.aws_region   # "us-east-2"
  default_tags {
    tags = {
      project     = "quiver"
      environment = "test"
      managed_by  = "terraform"
      owner       = "platform"
    }
  }
}

# us-east-1 alias for CloudFront ACM certs only
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"
  default_tags {
    tags = {
      project     = "quiver"
      environment = "test"
      managed_by  = "terraform"
    }
  }
}
```

### 8.3 Backend (native locking, no DynamoDB)

```hcl
# infra/envs/test/backend.hcl
bucket       = "quiver-tfstate-mgmt-us-east-2"
key          = "envs/test/terraform.tfstate"
region       = "us-east-2"
use_lockfile = true
encrypt      = true
kms_key_id   = "arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b"
```

`terraform init -backend-config=backend.hcl` is what every env uses. The bucket itself is built by `infra/bootstrap/`, which uses local state and is applied once by hand with SSO.

### 8.4 Composition sketch (test env)

```hcl
# infra/envs/test/main.tf
locals {
  name_prefix = "quiver-test"
  app_domain  = "app.arwaud.com"
  api_domain  = "api.arwaud.com"
  zone_name   = "arwaud.com"
  central_cmk = "arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b"
}

module "network" {
  source             = "../../modules/network"
  name_prefix        = local.name_prefix
  vpc_cidr           = "10.20.0.0/16"
  availability_zones = ["us-east-2a", "us-east-2b"]
}

module "ecr" {
  source         = "../../modules/ecr"
  repository     = "quiver-api-test"
  scan_on_push   = true
  immutable_tags = true
}

module "iam_oidc_github" {
  source         = "../../modules/iam_oidc_github"
  github_org     = "arrow-audiology"
  github_repo    = "quiver"
  test_role_name = "github-actions-deploy-test"
  pr_role_name   = "github-actions-pr-plan"
  ecr_repo_arns  = [module.ecr.repository_arn]
  state_bucket   = "quiver-tfstate-mgmt-us-east-2"
  state_key      = "envs/test/terraform.tfstate"
}

module "secrets" {
  source      = "../../modules/secrets"
  env         = "test"
  kms_key_arn = local.central_cmk
  # Creates secrets without values; populated out-of-band by an operator.
}

module "cognito" {
  source        = "../../modules/cognito"
  name_prefix   = local.name_prefix
  callback_urls = ["https://${local.api_domain}/auth/callback"]
  logout_urls   = ["https://${local.app_domain}/logged-out"]
}

module "aurora" {
  source             = "../../modules/aurora"
  name_prefix        = local.name_prefix
  vpc_id             = module.network.vpc_id
  private_subnet_ids = module.network.private_subnet_ids
  engine_mode        = "serverless_v2"
  min_capacity       = 0.5
  max_capacity       = 4
  backup_retention   = 7
  kms_key_arn        = local.central_cmk
  master_secret_name = module.secrets.db_credentials_name
}

module "ecs_alb" {
  source            = "../../modules/ecs_alb"
  name_prefix       = local.name_prefix
  vpc_id            = module.network.vpc_id
  public_subnet_ids = module.network.public_subnet_ids
  api_domain        = local.api_domain
  zone_name         = local.zone_name
}

module "ecs_service" {
  source                 = "../../modules/ecs_service"
  name_prefix            = local.name_prefix
  vpc_id                 = module.network.vpc_id
  private_subnet_ids     = module.network.private_subnet_ids
  target_group_arn       = module.ecs_alb.api_target_group_arn
  image_repo_url         = module.ecr.repository_url
  image_digest           = var.api_image_digest # set by the workflow
  container_port         = 3000
  desired_count          = 2
  deployment_min_healthy = 100
  deployment_max_percent = 200
  health_check_path      = "/healthz"
  task_role_policy_json  = file("${path.module}/../../../docs/iam/api-task-role.policy.json")
  environment = {
    NODE_ENV                     = "production"
    QUIVER_ENV                   = "test"
    AWS_REGION                   = "us-east-2"
    COGNITO_USER_POOL_ID         = module.cognito.user_pool_id
    COGNITO_APP_CLIENT_ID        = module.cognito.app_client_id
    COGNITO_OAUTH_BASE_URL       = module.cognito.oauth_base_url
    API_PUBLIC_BASE_URL          = "https://${local.api_domain}"
    SPA_BASE_URL                 = "https://${local.app_domain}"
    SESSION_COOKIE_SECURE        = "true"
    TRUST_PROXY                  = "1"
    AUTH_REDIRECT_HOST_ALLOWLIST = local.app_domain
  }
}

module "cloudfront_web" {
  source      = "../../modules/cloudfront_web"
  providers   = { aws = aws, aws.us_east_1 = aws.us_east_1 }
  name_prefix = local.name_prefix
  app_domain  = local.app_domain
  zone_name   = local.zone_name
  kms_key_arn = local.central_cmk
}

module "observability" {
  source         = "../../modules/observability"
  name_prefix    = local.name_prefix
  env            = "test"
  retention_days = 90
  ecs_cluster    = module.ecs_service.cluster_name
  ecs_service    = module.ecs_service.service_name
  alb_arn        = module.ecs_alb.alb_arn
  aurora_id      = module.aurora.cluster_id
}
```

### 8.5 IAM role inventory

| Role | Purpose | Trust |
|---|---|---|
| `github-actions-pr-plan` (test only) | `terraform plan` against test, no apply | OIDC, `repo:arrow-audiology/quiver:pull_request` |
| `github-actions-deploy-test` | full test deploy + ECR push + state writes | OIDC, `repo:arrow-audiology/quiver:ref:refs/heads/master` |
| `github-actions-deploy-prod` (prod only) | full prod deploy + ECR pull/promote + state writes | OIDC, `repo:arrow-audiology/quiver:environment:production` (the GitHub env override forces the env sub claim regardless of tag — match what the token actually sends, not what we'd like it to say). Tag enforcement is done in the workflow's `on: push: tags: ['v*']` filter, not in OIDC trust. Gated by `production` GitHub env (required reviewers). |
| `quiver-api-task` | API runtime task role | ECS task assume; permissions = [docs/iam/api-task-role.policy.json](/Users/mark/code/quiver/docs/iam/api-task-role.policy.json) |
| `quiver-api-execution` | ECS task execution role | ECS task execution; ECR pull + Secrets Manager `GetSecretValue` for the four env secrets + CloudWatch Logs write |
| `quiver-api-migrate-task` | Migration runner task role | Same as api-task minus Cognito IdP CRUD; can be the same role to start |
| `quiver-deploy-management` (Management acct) | Cross-account role assumed by HIPAA-Production deploy roles for Route53 ops in Management (added 2026-05-09). Local dev bypasses this via a second SSO profile; CI assumes it via `sts:AssumeRole`. | Trust = `arn:aws:iam::419022575367:role/github-actions-deploy-test` (and later …`-deploy-prod`); inline `route53:Get*` / `route53:List*` / `route53:ChangeResourceRecordSets` on `*`. Created by [infra/bootstrap/cross_account_role.tf](/Users/mark/code/quiver/infra/bootstrap/cross_account_role.tf). |

Trust statement skeleton (for the deploy-test role):

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": { "Federated": "arn:aws:iam::419022575367:oidc-provider/token.actions.githubusercontent.com" },
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {
      "StringEquals": {
        "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
        "token.actions.githubusercontent.com:sub": "repo:arrow-audiology/quiver:ref:refs/heads/master"
      }
    }
  }]
}
```

## 9. Dockerfile spec

`apps/api/Dockerfile` (multi-stage, Node 24, pnpm 10, non-root):

```dockerfile
# syntax=docker/dockerfile:1.7
FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable && corepack prepare pnpm@10.33.2 --activate

FROM base AS build
WORKDIR /app
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY packages/types/package.json packages/types/
COPY packages/api-client/package.json packages/api-client/
COPY packages/eslint-config/package.json packages/eslint-config/
COPY packages/tsconfig/package.json packages/tsconfig/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm fetch
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --offline
RUN pnpm --filter @quiver/types... build && pnpm --filter @quiver/api build
RUN pnpm --filter @quiver/api deploy --prod /out

FROM node:24-bookworm-slim AS runtime
RUN groupadd -g 10001 nodeapp && useradd -r -u 10001 -g nodeapp nodeapp
WORKDIR /app
COPY --from=build --chown=nodeapp:nodeapp /out /app
USER nodeapp
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]
```

`apps/api/.dockerignore` includes `node_modules`, `dist`, `**/.env*`, `**/*.test.ts`, `coverage`, `.git`, `.turbo`, etc.

`apps/api/src/db/migrate.ts` is a small standalone entrypoint that imports `AppDataSource`, calls `initialize()` then `runMigrations({ transaction: 'each' })`, logs each applied migration, and `process.exit(0|1)`. The migration ECS task overrides `command` to `["node", "dist/db/migrate.js"]`.

## 10. GitHub environment and protection

- Branch protection on `master`: **deferred** while solo-dev (see "Solo-dev operating posture" below). Target state when the team grows: require `ci-pr.yml` jobs, linear history, no force pushes, signed commits.
- GitHub environments:
  - **`test`**: no required reviewers, used by `deploy-test.yml`.
  - **`production`**: required reviewer = self (solo-dev), wait timer = 0 (solo-dev), deployment branches/tags restricted to `v*`, used by `release-prod.yml`. Future tightening: external required reviewers, 5-minute wait timer, GPG-signed tags.
- Repository **vars** (not secrets) hold the **role ARNs only**: `AWS_DEPLOY_TEST_ROLE_ARN`, `AWS_PR_PLAN_ROLE_ARN`, `AWS_DEPLOY_PROD_ROLE_ARN`. Every other per-env identifier (bucket names, distribution ids, ECR repo url, ECS cluster/service names, task/execution role ARNs, subnets, task SG) is sourced from `terraform output` at workflow time so there's no second source of truth to drift — see the header comment in [.github/workflows/deploy-test.yml](/Users/mark/code/quiver/.github/workflows/deploy-test.yml). The role ARN is the only thing that has to live as a repo var because it's needed *before* the OIDC handshake authenticates the runner to AWS.
- No long-lived AWS keys in GitHub.

### 10.1 Solo-dev operating posture (revisit when team grows)

Two protection levers are intentionally relaxed while the project has one developer and a tiny prod user base:

| Lever | Target (team mode) | Current (solo mode) | Trigger to flip |
|---|---|---|---|
| `production` env wait timer | 5 min | 0 | Second human in the approval loop. The timer exists so an approver who clicked "Approve" on autopilot has a window to abort; with a single approver who's already paying attention, the friction outweighs the safety value. |
| Branch protection on `master` (require PR + `ci-pr.yml` green) | on | off | Second developer who can act as the reviewer. Until then PRs would self-approve, which isn't real review. The N-1 contract still gets enforced on the deploy path because `deploy-test.yml` re-runs `pnpm migration:lint` on every push (added 2026-05-18 as the belt-and-braces for this posture). |
| `production` env required reviewer | external (`@arrow-audiology/maintainers`) | self | Same trigger as branch protection. Keep self-reviewer on regardless — it's a single-click "yes I really meant to push that tag" confirmation that catches accidental `git push --tags` for zero cost. |

Things that stay tight regardless of headcount:

- Deployment branches/tags restriction on `production` env (`v*` only) — prevents `workflow_dispatch` from master accidentally selecting prod.
- ECR `imageTagMutability = IMMUTABLE` — no in-place image swaps.
- `deletion_protection = true` on prod Aurora, ALB, Cognito; `skip_final_snapshot = false` on Aurora.
- All AWS access via OIDC + IAM roles (no long-lived keys), `kms:ViaService`-scoped CMK use.
- Migration-lint runs on both `ci-pr.yml` (when PRs happen) and `deploy-test.yml` (always).

## 11. Runbooks (to author with the build)

`docs/runbooks/`:

- `deployment-rollforward-rollback.md` — how to roll forward (re-run the workflow against the previous good SHA), how to roll back ECS (deploy previous task definition revision), what to do when a contract migration is involved (don't roll back the DB; roll forward with a corrective expand migration).
- `aurora-restore.md` — PITR procedure, snapshot-based clone for incident triage, switchover steps.
- `incident-response-oncall.md` — alarm → SNS → on-call playbook, severity rubric, comm channels.
- `migration-release-contract.md` — what `expand`, `migrate/backfill`, `contract` mean here, the annotation format, and the worked example for a column rename across two releases.

## 12. Implementation sequence (build-day order)

This is the sequence to execute when running this plan. Each step is a small reviewable commit unless noted.

1. **Repo prep — no AWS yet**
   1. `apps/api/Dockerfile` + `.dockerignore` + `apps/api/src/db/migrate.ts` standalone migration entrypoint.
   2. `scripts/migration-lint.ts` + `scripts/cd/run-migration-task.sh` + `scripts/cd/migrate-taskdef.template.json`.
   3. `.github/workflows/ci-pr.yml` (lint/typecheck/build/unit + integration + migration-lint + terraform fmt/validate) — **done** (replaced `api-integration.yml`).
2. **Bootstrap state (one-shot, manual SSO)**
   1. `infra/bootstrap/` Terraform (local state) — creates `quiver-tfstate-mgmt-us-east-2` (KMS-encrypted, versioned, public-access-blocked) in the Management account.
   2. Apply once with a Management-account SSO profile (the bucket lives in Management). Commit the bootstrap code with state local.
   3. `infra/security-audit/` Terraform (local state) — owns the **key policy** on the central CMK in AA-Security-Audit (`828078129782`). Adds Mgmt `kms:ViaService=s3.us-east-2.amazonaws.com` workload actions and HIPAA-Prod via-service grants for S3/RDS/Secrets/Logs/SNS/SQS. Apply with an AA-Security-Audit SSO profile.
3. **Foundational modules**
   1. `modules/network`, `modules/ecr`, `modules/iam_oidc_github`, `modules/secrets`, `modules/observability`, `modules/security_baseline`.
4. **Test env**
   1. `infra/envs/test/` composition (network + ecr + secrets + cognito + aurora + ecs_alb + ecs_service + cloudfront_web + observability + iam_oidc_github with the test/PR roles).
   2. `terraform init -backend-config=backend.hcl` + first `apply` from a developer SSO session (CI cannot create CI's own role).
   3. Populate test secrets out-of-band (`aws secretsmanager put-secret-value` for each of the four; values generated with `openssl rand -base64 36` etc.).
5. **Test deploy workflow**
   1. `.github/workflows/deploy-test.yml`.
   2. Configure GitHub `test` environment + the `AWS_DEPLOY_TEST_ROLE_ARN` repo var + the bucket/CF vars.
   3. Push to master. First green run is the milestone.
6. **Smoke + iteration**
   1. Confirm `pnpm test:smoke` green against `https://api.arwaud.com`.
   2. Resolve any sharp edges in the migration-task pattern.
7. **Prod env** (as-built playbook — refines the original sketch with test-build learnings)
   1. Scaffold `infra/envs/prod/` as a near-clone of `infra/envs/test/` (same 22 files), diffing only:
      - `local.env = "prod"`, `local.name_prefix = "quiver-prod"`, `local.zone_name = "arrowaud.io"` (api/app derived).
      - `local.vpc_cidr = "10.30.0.0/16"` (must not overlap `10.20.0.0/16` test).
      - `local.ecr_repository_name = "quiver-api-prod"`.
      - `backend.hcl`: `key = "envs/prod/terraform.tfstate"`.
      - `cognito.tf`: identical shape, log_retention_days = 365.
      - `ses.tf`: same module, now resolving `arrowaud.io`. (One SES production-access case covers both arwaud.com and arrowaud.io — no second case.)
      - `network.tf`: flip `single_nat_gateway = false` for AZ-failure-tolerant egress (HA cost ≈ +1 NAT/month).
      - `aurora.tf`: `engine_mode = "provisioned"`, `instance_class = "db.r6g.large"`, `instance_count = 2` (writer + reader, Multi-AZ), `backup_retention_period = 35`, `deletion_protection = true`, `skip_final_snapshot = false`. Keep `manage_master_user_password = false` + secret-mirror — same auth path as test.
      - `ecs_service.tf`: `desired_count = 3`; same cpu/memory as test unless load testing says otherwise.
      - `observability.tf`: `log_retention_days = 365`, raise `aurora_max_connections` to the provisioned-instance default.
      - `ecs_alb.tf`: `deletion_protection = true`.
      - `iam_github.tf`: **do not** invoke `iam_oidc_github` (singleton already exists from test). Use the data source pattern from [infra/modules/iam_oidc_github/README.md](/Users/mark/code/quiver/infra/modules/iam_oidc_github/README.md). Define one role only: `github-actions-deploy-prod` with `sub_claims = ["repo:arrow-audiology/quiver:environment:production"]` (match the env-bound pattern test uses — the GitHub `production` environment's required-reviewer gate becomes the real auth control). Skip a prod `pr-plan` role: PR CI plans against test only.
      - `outputs.tf`: same shape; the prod deploy workflow reads them just like test.
   2. **Bootstrap re-apply (one-time, before first prod apply).** From a Management SSO session, add the new deploy-prod role ARN to both lists in `infra/bootstrap/terraform.tfvars`:
      - `cross_account_principal_arns += "arn:aws:iam::419022575367:role/github-actions-deploy-prod"` (state-bucket cross-account access).
      - `deploy_management_role_principals += "arn:aws:iam::419022575367:role/github-actions-deploy-prod"` (Route53 cross-account role).
      Re-apply. Same chicken-and-egg pattern as test: the role doesn't exist until step 3 below, so step 2 actually happens *after* step 3 the first time. Subsequent re-applies hit a no-op.
   3. **First Terraform apply** from a developer SSO session (CI cannot bootstrap its own role). Expect 10–15 min; possible **staged apply** like test (network/ECR/secrets/cognito/IAM/ACM/ALB/observability/ECS/CloudFront/DNS first, then aurora, then alarms) if Terraform balks on `(known after apply)` values in `count`/`for_each`. **No `infra/security-audit/` change** — the existing CMK policy already covers any HIPAA-Prod via-service workload regardless of env.
   4. **Populate operator secrets**: `quiver/prod/session-secret` (`openssl rand -base64 36`), `quiver/prod/cognito-app-client` (from `terraform output -raw cognito_app_client_secret`). The `quiver/prod/db-credentials` value is module-owned.
   5. **Bootstrap admin user** in the new Cognito pool: `aws cognito-idp admin-create-user --user-pool-id <prod-pool> --username admin@arrowaud.io`. Confirm migration `1745644800006-RealignPlatformDomainAfterEnvFix` resolved `QUIVER_ENV=prod` → `arrowaud.io` against the prod DB before logging in (the migrate task definition already passes `QUIVER_ENV`, fixed during test rollout).
   6. **GitHub `production` environment**: required reviewers (`@arrow-audiology/maintainers` or equivalent), 5-minute wait timer. Repo vars: `AWS_DEPLOY_PROD_ROLE_ARN`. (Bucket / distribution ids are read from `terraform output` at workflow time, same as deploy-test.)
8. **Release pipeline** — **done (2026-05-18).** `release-prod.yml` merged; first calver tag `v2026.05.18.1` shipped via digest promotion; smoke + operator login verified. See changelog entry 2026-05-18 (first green prod release).
9. **Runbooks**
   1. Author the four `docs/runbooks/*.md` files — **next up** now that the first green prod release has landed; procedures should match what shipped.

## 13. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Rolling deploy + N-1 incompatible migration | `migration-lint.ts` blocks at PR; expand-only is the default; one-off ECS migration task runs before the service update. |
| GitHub OIDC trust scope drift | Trust policies pinned to specific refs; PR plan role cannot apply or push to ECR. |
| Secrets in Terraform state | `secrets` module creates secret resources but never values; values are operator-supplied via `aws secretsmanager put-secret-value`. |
| Region misconfiguration | `aws_region` defaulted in `providers.tf`; `AWS_REGION=us-east-2` set in workflow envs; SCPs would block accidental other regions anyway. |
| CloudFront ACM cert region requirement (us-east-1) | Dedicated `aws.us_east_1` provider alias; documented in §8.2. |
| Cost drift from idle test env | Aurora Serverless v2 floor 0.5 ACU; ECS desired_count = 2 is the minimum for HA; CloudFront price class 100. Document a "stop test" lever if needed (scale ECS to 0; lowering Aurora min_capacity is a TF change). |
| Master-vs-tag image drift on prod release | Prod release promotes by **digest**, never rebuilds from source. |
| First deploy bootstrap chicken-and-egg | `bootstrap/` uses local state and SSO; subsequent envs never need that path again. |
| PHI accidentally landing in test | Test seed data is synthetic only; `is_hipaa_ce` orgs are not provisioned in test; CI seed scripts assert this when run against `QUIVER_ENV=test`. |

## 14. Notes for build day

- Templates in §6.3, §8, and §9 are starting points; keep naming consistent (`quiver-{env}-…`) and prefer adding fields to a module over duplicating the call site.
- Don't merge a contract-phase migration unless the previous expand release has been running in prod for at least one full release window; the migration-lint annotation is a forcing function, not an exception ramp.
- Resist the urge to switch to blue/green or to add Bedrock IAM until a feature actually demands it.
- The reference task-role policy ([docs/iam/api-task-role.policy.json](/Users/mark/code/quiver/docs/iam/api-task-role.policy.json)) is the source of truth — do not duplicate or hand-edit; Terraform consumes it via `file()`.

## 15. Email OTP follow-ups (Test / Prod / Dev)

The 2026-05-11 changelog entry wired email OTP into the test env's Terraform but stopped short of the AWS-account-state changes and the local-dev story. This section captures everything still left to do.

### 15.1 SES production-access support case (Test + Prod, one case)

SES domain identities in any new AWS account start in **sandbox mode**:

- Only 200 outgoing messages per 24h.
- Sends only succeed to **verified recipient identities** — i.e., your own mailboxes that have clicked an SES verification email. Sends to anyone else hard-fail with `MessageRejected`.

SES production access is **account + region scoped**, not domain scoped, so a single support case in AA-HIPAA-Production us-east-2 covers both `arwaud.com` (test) and `arrowaud.io` (prod, when `tf-prod-env` lands).

**Procedure:**

1. Sign into AA-HIPAA-Production with an SSO session that has support-case rights.
2. Console → SES (us-east-2) → Account dashboard → "Request production access".
3. Answer the questionnaire:
   - **Mail type:** Transactional.
   - **Website URL:** `https://app.arwaud.com` (cite `https://app.arrowaud.io` as a planned second tenant on the same account).
   - **Use case description:** *"Authentication one-time-passcode emails for a HIPAA-covered audiology platform. Emails are user-initiated (the user enters their email at sign-in and we send them a 6-digit OTP). Volume estimate: under 5,000 emails/month at full rollout. No marketing or bulk sends."*
   - **Mailing list practices:** N/A — we do not send marketing or bulk email.
   - **Bounce/complaint handling:** Initially manual via SES Console; an SNS-backed `aws_sesv2_configuration_set` for programmatic bounce/complaint capture is a documented day-2 follow-up (see [Risks](#13-risks-and-mitigations)).
   - **Compliance:** Confirm AWS AUP + anti-spam policy.
4. AWS typically replies within 24h. If they ask for a configuration set or rate-limit cap, accept the cap (we are nowhere near 200/24h day-one) and add the configuration-set work to the day-2 backlog rather than blocking on it.

**Sandbox workaround (use until production access is granted):** for each tester's email address, run

```sh
aws ses verify-email-identity \
  --profile quiver-hipaa-dev \
  --region us-east-2 \
  --email-address admin@arwaud.com
```

The recipient gets an SES verification email (subject "Amazon Web Services – Email Address Verification Request"), clicks the link, and is then eligible to receive OTPs. Without this step every OTP send to that address fails server-side and the `auth_otp_attempt` row never gets a successful delivery — the UI just sits at "code sent" forever.

### 15.2 Prod env mirrors (lands with `tf-prod-env`)

When `infra/envs/prod/` is composed, mirror the test-env wiring exactly:

- **`infra/envs/prod/ses.tf`** — `module "ses_identity"` for `arrowaud.io`, route53 records into the Management `arrowaud.io` zone via the `aws.management` alias (same cross-account pattern as ACM). `from_local_part = "noreply"` → from-address is `noreply@arrowaud.io`.
- **`infra/envs/prod/cognito.tf`** — pass `email_otp_challenge_enabled = true`, `otp_ses_from_address = module.ses_identity.from_address`, `otp_ses_identity_arn = module.ses_identity.identity_arn`, `log_retention_days = 365` (prod retention; test is 90), `log_kms_key_arn = local.central_cmk_arn`.
- **No second support case** — §15.1 already lifts the whole HIPAA-Prod us-east-2 SES account out of sandbox.
- **Bootstrap admin user** — after `tf-prod-env` applies, create `admin@arrowaud.io` in the prod pool (`aws cognito-idp admin-create-user --profile <prod-sso> --region us-east-2 --user-pool-id <prod-pool-id> --username admin@arrowaud.io`) and confirm migration `1745644800006-RealignPlatformDomainAfterEnvFix` correctly resolved `QUIVER_ENV=prod` → `arrowaud.io` against the prod DB.

### 15.3 Dev / laptop mode

The dev (laptop) Cognito pool is `us-east-2_d4BDhcxWp` (`DevLocal-ArrowAudiology`, account `419022575367`). It predates this plan and is **not managed by Terraform** — it has no Custom-Auth Lambda triggers, and its app client almost certainly omits `ALLOW_CUSTOM_AUTH` from `ExplicitAuthFlows`. Consequences:

- `POST /auth/otp/start` from the laptop API calls Cognito `InitiateAuth` with `AuthFlow=CUSTOM_AUTH`, which the dev pool rejects with `InvalidParameterException: Auth flow not enabled for this client` (or, if the flow is enabled, `NotAuthorizedException: Custom auth lambda trigger is not configured`).
- The `apps/api` route catches the error and surfaces a generic 400 to the SPA; no email is sent.
- The migration and the admin-UI toggle work fine — the runtime gap is purely on the Cognito side.

**Three options, ordered by recommended-default first:**

#### Option A — Don't (recommended default)

OTP behavior is exercised by:

- Unit + integration tests in `apps/api/src/__tests__/auth/auth.router.test.ts`, which mock the Cognito SDK and cover the happy path, expiry, retry, and rate-limit branches.
- End-to-end tests against the test env (`https://app.arwaud.com`) once §15.1 lands.

For day-to-day local dev of the OTP UI, the back-end can be configured to return a deterministic short-circuit response — but that's deferred until / unless someone actually feels the friction. Today the safest answer is "don't try to test OTP from the laptop."

#### Option B — Point laptop API at the test Cognito pool (one-off, no infra change)

For end-to-end verification of an OTP flow before pushing:

1. Edit `apps/api/.env`:

   ```sh
   QUIVER_ENV=test                                                       # so platformDomain() resolves to arwaud.com
   COGNITO_USER_POOL_ID=us-east-2_lb7Zm78Ns                              # test pool
   COGNITO_APP_CLIENT_ID=<test app client id>                            # from terraform output or SSM
   COGNITO_APP_CLIENT_SECRET=<test app client secret>                    # from Secrets Manager: quiver/test/cognito-app-client
   COGNITO_OAUTH_BASE_URL=https://us-east-2lb7zm78ns.auth.us-east-2.amazoncognito.com
   ```

2. Keep `AWS_PROFILE=quiver-hipaa-dev` — the test pool lives in HIPAA-Prod, and that SSO session has the necessary `cognito-idp:*` perms.
3. Restart `pnpm --filter @quiver/api dev`. The laptop now talks to the real test pool + real OTP Lambdas + real test SES.
4. **Important:** until §15.1 grants production access, the laptop developer's email must have been verified as an SES recipient identity in HIPAA-Prod us-east-2 first (see §15.1 workaround). Otherwise the OTP send no-ops.
5. **Tradeoff:** the local DB is still the docker-compose `quiver_dev` schema, but the auth domain now needs to match `arwaud.com`. Either run the migrations with `QUIVER_ENV=test` set, or hand-update the local `auth_domain.domain` to `arwaud.com` for the duration of testing. Revert `.env` once done.

Document this procedure verbatim in [docs/identity-and-auth-operations.md](/Users/mark/code/quiver/docs/identity-and-auth-operations.md) §12 ("Local development & smoke testing") under a "Testing email OTP locally" subheading when this TODO is closed.

#### Option C — Stand up `infra/envs/dev/` Terraform composition (not recommended)

Replace the hand-rolled dev pool with a managed one in a small dev account, mirroring the test env at minimum scope. This is the most production-faithful path but:

- Adds a fourth env's worth of Aurora / ECS / SES costs (the OTP Lambdas pull in CloudWatch Logs + KMS + SES verification + …).
- Conflicts with the docker-compose-MySQL local dev story this plan is built around — the laptop is intentionally cheap and offline-capable.
- The maintenance overhead (rotating dev pool admins, keeping a fourth Terraform composition in sync) outweighs the value when Option B exists.

Not on the table unless laptop OTP testing becomes a frequent operation; if it does, revisit.

### 15.4 Open infrastructure items (not blocking first deploy)

Tracked here so they don't get lost — none of these gate the test-env OTP rollout itself:

- **SES configuration set + SNS bounce/complaint topic.** Day-2 deliverability hygiene. AWS may require it as a condition of production access; if so, prioritize.
- **DMARC TXT record** at `_dmarc.arwaud.com` / `_dmarc.arrowaud.io`. We publish SPF (via MAIL FROM domain) and DKIM today; DMARC turns those into an enforceable receiver policy. Start at `p=none; rua=mailto:dmarc@…` for observation.
- **DKIM rotation policy.** SES rotates DKIM signing keys automatically; the three CNAME records we publish are stable forever. No action unless we ever switch to BYOD DKIM, which is unlikely.
- **Operator runbook entry** under `docs/runbooks/incident-response-oncall.md` (when `runbooks` TODO lands) for: "OTPs are not being received." Triage path: SES sandbox status → recipient identity verified? → CloudWatch logs on the three OTP Lambdas → SES sending events.

---

## Change log

- **2026-05-16 (prod env composition scaffolded)** — Added [infra/envs/prod/](/Users/mark/code/quiver/infra/envs/prod) as a near-clone of [infra/envs/test/](/Users/mark/code/quiver/infra/envs/test). 22 files: main / providers / versions / variables / backend.hcl / terraform.tfvars.example / network / ecr / secrets / acm / aurora / cognito / ses / ecs_alb / ecs_service / cloudfront_web / observability / iam_github / dns / outputs / README. Concrete diffs from test (per §12.7 of this plan):

  - `main.tf`: `env = "prod"`, `name_prefix = "quiver-prod"`, `zone_name = "arrowaud.io"` (api/app derived), `vpc_cidr = "10.30.0.0/16"` (must not overlap test's `10.20.0.0/16`).
  - `backend.hcl`: `key = "envs/prod/terraform.tfstate"`.
  - `providers.tf`: management role-chain `session_name = "quiver-deploy-prod"` so CloudTrail entries distinguish prod from test apply runs.
  - `network.tf`: `single_nat_gateway = false` (NAT per AZ for AZ-failure-tolerant egress, ~+$32/mo HA cost).
  - `aurora.tf`: `engine_mode = "provisioned"`, `instance_class = "db.r6g.large"`, `instance_count = 2` (writer + reader, Multi-AZ), `backup_retention_period = 35`, `deletion_protection = true`, `skip_final_snapshot = false`. Keeps `manage_master_user_password = false` + secret-mirror — same auth path as test.
  - `ecs_service.tf`: `desired_count = 3`; same cpu/memory as test.
  - `ecs_alb.tf`: `deletion_protection = true`.
  - `cognito.tf`: `log_retention_days = 365` (prod retention; test is 90).
  - `observability.tf`: `log_retention_days = 365`, `aurora_max_connections = 2000` (matches db.r6g.large's ~1700 default + headroom; alarm fires at 80% = 1600).
  - `iam_github.tf`: does **not** invoke `iam_oidc_github` (singleton already exists from test); reuses the provider via `data "aws_iam_openid_connect_provider" "github"`. Single role `github-actions-deploy-prod` with `sub_claims = ["repo:arrow-audiology/quiver:environment:production"]` (GitHub's env-bound sub claim is what the token actually carries — the `production` GitHub Environment's required-reviewer gate becomes the real auth control). No prod `pr-plan` role: PR CI plans against test only.
  - `outputs.tf`: same shape as test but exports `deploy_prod_role_arn` (instead of `deploy_test_role_arn` + `pr_plan_role_arn`).
  - `ses.tf` / `cognito.tf` (OTP wiring): identical shape to test; same support case (HIPAA-Prod us-east-2, account-scoped) covers both arwaud.com and arrowaud.io — no second SES production-access case.
  - `cloudfront_web.tf`, `secrets.tf`, `ecr.tf`, `dns.tf`, `acm.tf`: same module calls, just the prod domain/CIDR/name_prefix locals flowing through.

  Fmt clean, validate clean. **No `infra/security-audit/` change** — the existing CMK policy already covers any HIPAA-Prod via-service workload regardless of env.

  The composition has **not** been applied yet. Remaining operator steps (documented in [infra/envs/prod/README.md](/Users/mark/code/quiver/infra/envs/prod/README.md)):

  1. **Bootstrap re-apply.** From a Management SSO session, add `arn:aws:iam::419022575367:role/github-actions-deploy-prod` to both `cross_account_principal_arns` and `deploy_management_role_principals` in the bootstrap apply call. Chicken-and-egg: the role doesn't exist until step 2 below, so on the very first prod apply this happens *after* step 2 (or staged by `-target`-creating just the role first).
  2. **First Terraform apply** from a developer SSO session (CI cannot bootstrap its own role). Expect 10–15 min; possible staged apply if Terraform balks on `(known after apply)` values in `count` / `for_each` (same pattern as test's first apply, fall-back command documented in the README).
  3. **Populate operator secrets**: `quiver/prod/session-secret` (`openssl rand -base64 36`) and `quiver/prod/cognito-app-client` (from `terraform output -raw cognito_app_client_secret`). `quiver/prod/db-credentials` is module-owned.
  4. **Bootstrap admin user** in the new Cognito pool: `aws cognito-idp admin-create-user --user-pool-id <prod-pool> --username admin@arrowaud.io`.
  5. **GitHub `production` environment**: required reviewers, 5-min wait timer, deployment-tag pattern `v*`. Repo var: `AWS_DEPLOY_PROD_ROLE_ARN` only — every other per-env identifier is sourced from `terraform output` inside the workflow (same pattern as deploy-test; see `.github/workflows/deploy-test.yml:22-24`).
  6. **SES production access** (plan §15.1) — file opportunistically before first apply if not already granted. Account-scoped, so the test-env case covers arrowaud.io too.

  After those land, the `release-prod-workflow` todo (next infra item) can be the actual `.github/workflows/release-prod.yml` — promoting image digests from the test ECR repo into the prod ECR repo on calver tag push, with reviewer-gated GitHub Environment approval.

- **2026-05-03 (initial rewrite)** — Full rewrite. Reflected the 4-account AWS topology, locked region to `us-east-2`, swapped to Node 24 / pnpm 10 toolchain, replaced the `nonprod` env name with `test`, added Dockerfile spec and migration ECS task pattern, swapped DynamoDB locking for S3 native locking (Terraform 1.10), made the N-1 contract executable via `migration-lint.ts`, dropped Bedrock from day-1 scope, scoped GitHub OIDC trust to `repo:arrow-audiology/quiver`. Decisions log captured at §0.
- **2026-05-03 (decisions update)** — Locked the two open items: (1) Terraform state in Management `us-east-2` with S3 native locking + central CMK; (2) per-env separate domains, not subdomains — test owns `arwaud.com`, prod owns `arrowaud.io`. Updated all hostnames in the deploy-test workflow skeleton (§6.3), the prod release description (§6.4), the Terraform composition sketch (§8.4), and the implementation sequence (§12) accordingly.
- **2026-05-06 (test env composed)** — Composed `infra/envs/test/` against the actual built modules (the §8.4 sketch was a starting point; the real composition diverges in a few places — see [infra/envs/test/README.md](/Users/mark/code/quiver/infra/envs/test/README.md)). Notable adjustments: (a) split the OIDC singleton from the role module, so the env wires `iam_oidc_github` once + two `iam_github_role` calls (`pr-plan`, `deploy-test`); (b) ALB + CloudFront ACM certs and DNS validation are owned by the env composition (cross-account Route53 to Management's `arwaud.com` zone) and gated on `aws_acm_certificate_validation` so neither service binds a `PENDING_VALIDATION` cert; (c) `cloudfront_web` was patched to take an external `acm_certificate_arn` (mirroring `ecs_alb`) — the prior in-module cert raced the distribution; (d) the env renders the API task-role policy from `docs/iam/api-task-role.policy.json` with `<env>` / `<pool-id>` / `<hipaa-prod-account-id>` substitutions; (e) three providers wire up via SSO profile names from `terraform.tfvars` (default + `aws.us_east_1` in HIPAA-Prod; `aws.management` for Mgmt Route53). Status: code complete, fmt-clean, `terraform validate` green; first apply still pending operator SSO sessions.
- **2026-05-08 (central CMK key policy adopted as code)** — First `terraform init`/`plan` against `infra/envs/test/` failed at state-lock acquisition with `kms:GenerateDataKey` AccessDenied: the live console-rolled policy on the central CMK granted Management only `DescribeKey` + `CreateGrant` and HIPAA-Prod nothing. Bootstrap apply got away with this because `aws_s3_bucket_server_side_encryption_configuration` doesn't actually exercise KMS at apply time. Added `infra/security-audit/` (local state, single provider locked to `828078129782`) that takes ownership of the key policy via `aws_kms_key_policy`, preserves the three pre-existing statements verbatim, and adds: `AllowMgmtForTerraformStateS3` (Mgmt can `GenerateDataKey`/`Decrypt`/etc. via S3 only, for state encryption), `AllowHipaaProdWorkloads` (HIPAA-Prod user-side grants via `kms:ViaService` for S3/RDS/Secrets/Logs/SNS/SQS/ECR), `AllowCloudWatchLogsEncryptForWorkloadAccounts` (the `logs.us-east-2.amazonaws.com` service-principal grant CloudWatch Logs needs to actually encrypt events, scoped via `kms:EncryptionContext:aws:logs:arn`), and `AllowSnsEncryptForWorkloadAccounts` (the analogous `sns.amazonaws.com` service-principal grant for topic encryption). Also fixed a missing `backend "s3" {}` declaration in `infra/envs/test/versions.tf` that had silently fallen through to local state. The implementation sequence (§12) now lists `security-audit` as step 2.3 between bootstrap and the foundational modules.
- **2026-05-08 (test env applied; SCP, Aurora module fixes; tf-test-env todo closed)** — First green `terraform apply` against `infra/envs/test/` is in. Three real bugs / gaps were uncovered and fixed during the staged apply:
  1. SCP `p-onxy1gtd` (account-attached to AA-HIPAA-Production) was a single Deny against any action in us-east-1 / us-west-1 except `iam:*`, `organizations:*`, `route53:*`, `support:*`. The plan §0.7 / §4 assumed CloudFront-with-ACM-us-east-1 was carved out; it wasn't. Replaced with two Deny statements: us-west-1 stays a flat block, and us-east-1 carves out `cloudfront:*`, `acm:*`, and `kms:*` on top of the original four (CloudFront's API endpoint resolves to us-east-1 even though resources are global; `kms:*` is needed because ACM internally calls `kms:DescribeKey` against the AWS-managed `aws/acm` key when issuing a cert). New canonical SCP body lives at [infra/management/scp-hipaa-region-lock.json](/Users/mark/code/quiver/infra/management/scp-hipaa-region-lock.json); applied via `aws organizations update-policy`. Codifying that folder into Terraform is a follow-up; until then, every change goes through the CLI plus a matching commit of the JSON.
  2. `infra/modules/aurora/main.tf` was sending `manage_master_user_password = false` to `aws_rds_cluster.this` — the AWS API rejects `false` alongside an explicit `master_password` (the two are tri-state-aliased, not boolean-aliased). Fixed to `var.manage_master_user_password ? true : null` so the field is omitted when the module is owning the password itself.
  3. `infra/modules/aurora/variables.tf` defaulted `engine_version` to `8.0.mysql_aurora.3.07.1`, which AWS retired in 2026 (`InvalidParameterCombination: Cannot find version 8.0.mysql_aurora.3.07.1`). Bumped to `8.0.mysql_aurora.3.12.0` (latest available 3.x in us-east-2 at the time of apply) and rewrote the variable description + README to make "always pin the latest available 8.0.\* on each module bump" the documented policy.
  
  Apply ran in three explicit stages because the env composition has several `count` / `for_each` expressions that depend on resource-derived values (`module.secrets.db_credentials_arn`, `module.ecs_service.task_security_group_id`, `module.ecs_alb.alb_arn_suffix`, `module.aurora.cluster_id`) and Terraform won't plan those when they're `(known after apply)`. Stage 1 = network + ECR + secrets + cognito + IAM github roles + ACM/DNS validation + ALB + observability log groups + SNS + ECS service + CloudFront + DNS aliases (24 targeted resources), stage 2 = `module.aurora`, stage 3 = no-target apply for the 6 alarms. Final converged state is ~95 resources; `terraform plan` is a no-op. Operator-supplied secrets (`session-secret`, `cognito-app-client`) populated via `aws secretsmanager put-secret-value`. SNS subscription confirmation to `quiveradminalerts@arrowaudiology.com` is a deferred Microsoft-365 distribution-list configuration task; an interim subscription on a personal address is in place so alarms can still fire. Public DNS resolves and TLS handshake completes for both `api.arwaud.com` (503 from ALB — expected, no image yet) and `app.arwaud.com` (403 from S3 — expected, bucket empty). Two latent module quirks worth filing as separate follow-ups: (a) the `count = var.foo == null ? 0 : 1` pattern in `infra/modules/observability` and `infra/modules/aurora` forced the staged apply — a future refactor should thread an explicit boolean (`alarms_enabled`, `manage_master_user_password`) so first applies plan in one shot; (b) the `infra/management/` folder should graduate to a real Terraform composition once we have a second SCP or a Route53-zone resource to manage there.
- **2026-05-09 (DB credentials wired through ECS-native secret injection)** — First end-to-end deploy run failed at the migration step with `Error: connect ECONNREFUSED 127.0.0.1:3306` from `dist/db/migrate.js`. Root cause: neither the API task definition (rendered by `infra/modules/ecs_service`) nor `scripts/cd/migrate-taskdef.template.json` had a `secrets` block, so `apps/api/src/db/data-source.ts` fell through to its localhost defaults inside the container. The `db-credentials` Secrets Manager value already had the right shape (`{host, port, username, password, dbname}`) and the execution role's inline policy already had `GetSecretValue` on every env secret via `module.secrets.all_secret_arns_for_iam`; only the `secrets[].valueFrom` mappings were missing. Fixes: (a) added `secret_env_mappings` (map of env-var-name → ECS `valueFrom` string) to `infra/modules/ecs_service` and emitted the corresponding `secrets` array via `merge()` (omits the key entirely when the map is empty so existing no-secret task defs don't churn); (b) wired `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` / `DB_NAME` from the `db-credentials` JSON keys in `infra/envs/test/ecs_service.tf`; (c) added the same `secrets` block to `scripts/cd/migrate-taskdef.template.json`, parameterized by a new required `DB_CREDENTIALS_SECRET_ARN` env var on `scripts/cd/run-migration-task.sh`; (d) `.github/workflows/deploy-test.yml` resolves the secret ARN at runtime via `aws secretsmanager describe-secret --secret-id quiver/test/db-credentials --query ARN`, deliberately *not* via `terraform output`. The first push that introduced this fix was rejected because a freshly-added `db_credentials_secret_arn` output isn't in state until the next apply, but the workflow needs the value *before* the apply step that registers the new task-def revision — chicken-and-egg. Looking up the value through the AWS API breaks that cycle, fits the same hardcoded-name pattern already used for the migrations log group, and makes the workflow tolerant of any future "new infra → workflow needs the value on the same run" scenario.

  The next run got the secret-injection plumbing right and started failing differently: ECS could see the `secrets` block and tried to resolve it, but `secretsmanager:GetSecretValue` was denied on the execution role even though the policy "looked" like it allowed every env secret. The bug was in `module.secrets.all_secret_arns_for_iam`: the output appended `-*` to each static-secret ARN — but `aws_secretsmanager_secret.x.arn` already returns the full ARN including the random 6-char suffix AWS appends, so the policy resource pattern came out as `…/db-credentials-VqGeZB-*`, which IAM treats as "VqGeZB followed by a literal hyphen and zero or more characters". The actual GetSecretValue call uses the bare ARN `…/db-credentials-VqGeZB`, no trailing dash → no match → AccessDenied. The `-*` suffix is only correct when starting from a secret *name* (no random suffix), e.g. for the auth-domain wildcard. Fixed by changing the three static-secret entries from `"${arn}-*"` to just `arn`, leaving the auth-domain wildcard pattern untouched. The fix is in code; the live IAM policy needs one targeted `terraform apply -target=module.ecs_service.aws_iam_role_policy.execution_inline` from a developer SSO session to re-render before the next workflow run can get past the migration step (the workflow's own `terraform apply` runs *after* migration by design, to enforce the N-1 expand-only release contract).

  Net effect across both fixes: the ECS-native injection path now feeds DB config to both the long-running API task and the one-off migration task, with the secret ARN resolving from the secrets module's stable name contract → AWS Secrets Manager API → workflow env → migration script — no app-side refactor and no operator step.

  After the IAM-policy fix-up landed, the migration container actually reached Aurora and got the next layer of feedback: `Error: Connections using insecure transport are prohibited while --require_secure_transport=ON.` That cluster-parameter setting is correct for HIPAA, so the fix is on the client. Plumbed TLS end-to-end: (a) `apps/api/Dockerfile` now `ADD`s the AWS RDS Global Root CA bundle from `https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem` into the runtime stage (chain-of-trust starts from the Debian base image's `ca-certificates` validating the AWS endpoint, not from the bundle itself); (b) `apps/api/src/db/data-source.ts` reads `DB_SSL_CA_PATH` and passes `{ ca, rejectUnauthorized: true }` through to mysql2 — unset defaults to no TLS so docker-compose mysql in local dev still works; (c) `infra/envs/test/ecs_service.tf` sets `DB_SSL_CA_PATH` on the API task, and (d) `scripts/cd/migrate-taskdef.template.json` hardcodes the same path in its `environment` block (same image, same path, same contract). Explicit CA over Node's default trust store is the AWS-recommended pattern: RDS's intermediate CAs are not in Mozilla's bundle, and even where they happen to chain to a root that is, validating against the published RDS bundle gives us a stable, AWS-authoritative trust anchor independent of OS/Node updates.

  First attempt baked the bundle at `/etc/ssl/rds-global-bundle.pem`. That ran *node* itself into `OpenSSL configuration error: ... fopen(/etc/ssl/openssl.cnf, rb) Permission denied` at startup — `BuildKit`'s `ADD --chmod=644` against a path inside `/etc/ssl/` resets the parent directory's mode in a way that the non-root `nodeapp` user (uid 10001) loses traverse rights and can't even reach `openssl.cnf`. Moved the bundle to `/opt/aws-rds/global-bundle.pem` instead. `/opt/` is the canonical drop site for vendor data the image owns outright, doesn't touch system trust paths, and sidesteps the openssl.cnf side effect; updated the env-var values in `infra/envs/test/ecs_service.tf` and `scripts/cd/migrate-taskdef.template.json` accordingly. The bundle moved but the underlying BuildKit behavior didn't — second attempt still failed with `Error: EACCES: permission denied, open '/opt/aws-rds/global-bundle.pem'` because `ADD --chmod=644` only sets the *file* mode; the parent directory it auto-creates inherits a default mode the non-root user can't traverse. Final shape pre-creates the directory with an explicit `RUN mkdir -p /opt/aws-rds && chmod 755 /opt/aws-rds` before the ADD, which sidesteps both the openssl.cnf side effect and the parent-dir-traversal trap.

- **2026-05-09 (cross-account Route53 from CI via sts:AssumeRole)** — With migrations finally green, the workflow's `Terraform apply (digest pin)` step blew up at `Error: No value for required variable hipaa_aws_profile` / `management_aws_profile`. Both vars existed only to feed `provider "aws" { profile = ... }` for local SSO sessions; CI authenticates via OIDC-issued env credentials and has no profile concept. Worse, the `aws.management` provider needs cross-account Route53 access that local dev bridges with a *second* SSO profile — there's no such bridge in CI without an explicit `sts:AssumeRole` chain.

  Made both auth paths first-class: (a) defaulted `hipaa_aws_profile` and `management_aws_profile` to `null` in `infra/envs/test/variables.tf` so CI can omit them and the AWS provider falls through to env-credential discovery; (b) added a new `management_assume_role_arn` variable plus a `dynamic "assume_role"` block on the `aws.management` provider in `infra/envs/test/providers.tf` so when the var is set the provider chains from HIPAA-Prod creds → Management; (c) created `infra/bootstrap/cross_account_role.tf` which provisions `quiver-deploy-management` in Management (trust policy: the `deploy_management_role_principals` var, scoped to the deploy-test role ARN; permissions: minimal Route53 read/write); (d) the deploy-test workflow's apply step now passes `-var "management_assume_role_arn=arn:aws:iam::183992491952:role/quiver-deploy-management"`. Local applies are unaffected (both profile vars still set in `terraform.tfvars`, `management_assume_role_arn` left null → no chain).

  Bootstrap re-apply gets one more knob: in addition to `cross_account_principal_arns` for the state bucket, populate `deploy_management_role_principals` with the deploy-test role ARN so the cross-account role exists with the right trust policy. README updated to document both inputs together. After the user re-applies bootstrap once with these vars set, the workflow can run end-to-end without any further developer-side action.

  First end-to-end run with the cross-account role wired then 403'd one layer deeper — `route53:ListTagsForResource` denied. The Terraform AWS provider's `aws_route53_zone` data source refreshes the zone's tags every plan, but the hand-curated action list on `quiver-deploy-management` only had record-set ops. Switched the read statement from a fixed enumeration (`route53:GetHostedZone`, `route53:ListResourceRecordSets`, ...) to `route53:Get*` / `route53:List*` to stop chasing each new provider read call one-at-a-time; Route53 doesn't support hosted-zone-scoped IAM for List* anyway, so the wildcard is the same blast radius as fully enumerating it. Write stays explicit and limited to `route53:ChangeResourceRecordSets` — no zone create/delete, no DNSSEC, no traffic-policy mutations.

- **2026-05-09 (first green deploy + SPA OAC/KMS grant)** — End-to-end deploy ran clean: image built, migration container connected over TLS to Aurora and applied the schema, Terraform pinned the new digest, ECS rolled the API task to revision N+1, `services-stable` came back, and `pnpm test:smoke` against `https://api.arwaud.com` passed. `/healthz` reports OK. The first real green deploy of the test env.

  The SPA at `https://app.arwaud.com/` returned a raw S3 `AccessDenied` XML though, even with the cloudfront_web module's OAC bucket policy in place and `default_root_object = "index.html"` set. Root cause: the web bucket is encrypted with the central CMK in Security-Audit (per the workspace rule that forbids SSE-S3 for sensitive data), and the CMK's key policy didn't grant the CloudFront service principal `kms:Decrypt`. The existing `AllowHipaaProdWorkloads` statement only covers *user-side* `kms:ViaService` calls (the deploy role uploading objects); CloudFront's OAC fetch is a *service-side* decrypt that needs a separate `Service: cloudfront.amazonaws.com` grant. Added an `AllowCloudFrontDecryptS3OriginsInWorkloadAccounts` statement to `infra/security-audit/main.tf`, scoped via `aws:SourceAccount` to the workload account list (same pattern as the existing SNS grant — no per-distribution churn when a new env stands up). Re-applied via Security-Audit SSO; SPA serves `index.html` correctly afterward and the SPA-routing 403/404 → /index.html rewrite works.

- **2026-05-09 (migrate task missing QUIVER_ENV — bootstrap admin landed at admin@dev.arwaud.com)** — Login still failed after the CORS fix and the `…1745644800005` realignment landed: typing `admin@arwaud.com` returned the SPA's `redirectUrl: null` toast, "No identity route found for that email domain". Root cause: the migrate-taskdef rendered by `scripts/cd/migrate-taskdef.template.json` only carried `DB_SSL_CA_PATH` and the Secrets-Manager-injected DB credentials — it never set `QUIVER_ENV`. So both the original `BootstrapArrowAudiology1745644800001` *and* the freshly-shipped `FixPlatformDomainPerEnv1745644800005` ran with `process.env.QUIVER_ENV === undefined`, fell through their `?? 'dev'` defaults, and wrote `auth_domain.domain = 'dev.arwaud.com'` / `user.email = 'admin@dev.arwaud.com'` instead of `arwaud.com` / `admin@arwaud.com`. The lookup `auth_domain.domain = 'arwaud.com'` (from `AuthDomainResolver.resolveByEmail`) found nothing → the API correctly returned `{ redirectUrl: null }` and the SPA surfaced its "no identity route" copy. Note `infra/envs/test/ecs_service.tf` already passes `QUIVER_ENV = local.env` to the API task — only the migrate task definition was missing it; this is the kind of drift that's easy to introduce when the migration container is its own narrow taskdef rather than reusing the API's. Three-part fix: (a) added `QUIVER_ENV` (and `AWS_REGION` while there, even though the SDK reads it from elsewhere) to the migrate task's `environment` array, (b) exported `ENV_NAME` in `scripts/cd/run-migration-task.sh` so envsubst can substitute it, and (c) added `apps/api/src/migrations/1745644800006-RealignPlatformDomainAfterEnvFix.ts` — same logic as `…05` but a new class name so TypeORM (which keys `typeorm_migrations` by name) actually re-runs the UPDATE. With the env var now present, the new migration evaluates `QUIVER_ENV = 'test'` and writes the correct `arwaud.com` / `admin@arwaud.com` values.

- **2026-05-09 (CORS middleware added for cross-origin SPA→API fetch)** — First login attempt from `https://app.arwaud.com` failed at `POST https://api.arwaud.com/auth/initiate` with a CORS preflight error. The express app in `apps/api/src/app.ts` had no CORS middleware mounted at all — it was relying on tests using same-origin supertest and on local dev being either same-origin or bridged by the Vite dev proxy, neither of which holds in deployed envs where the SPA and API live on separate hostnames. Fix: added `cors` (+`@types/cors`) to `@quiver/api`, mounted `cors({ origin: getSpaBaseUrl(), credentials: true })` immediately after `trust proxy` and before `cookieParser` / session / passport so OPTIONS preflights return 204 without paying for session lookup. `credentials: true` is required because `packages/api-client` issues `fetch(..., { credentials: 'include' })` to round-trip the session cookie. The single allowed origin is sourced from `SPA_BASE_URL`, which `infra/envs/test/ecs_service.tf` already wires to `https://${local.app_domain}` (= `https://app.arwaud.com` for test, `https://app.arrowaud.io` for prod once that env exists), so no new env knob was needed. If a future preview/staging deploy needs multiple origins we can extend the helper to accept a comma-separated `CORS_ALLOWED_ORIGINS` override; not added yet to avoid speculative config.

- **2026-05-09 (bootstrap admin email aligned with per-env-separate-domain decision)** — Logging in for the first time exposed a stale assumption in `apps/api/src/migrations/1745644800001-BootstrapArrowAudiology.ts`: its `platformDomain()` returned `<env>.arwaud.com` for non-prod and `arwaud.com` for prod, predating the decision (recorded earlier in this changelog) that test owns `arwaud.com` and prod owns `arrowaud.io` as separate apex domains rather than subdomains of one zone. As a result, the test DB seeded `auth_domain.domain = test.arwaud.com` and `user.email = admin@test.arwaud.com`, while the actual deployed Cognito user pool authenticates emails like `admin@arwaud.com`. `services/auth/onAuthSuccess` looks the user up by exact lowercased email and the auth domain is `cognito_native` (which deliberately disables JIT provisioning), so a Cognito admin login was guaranteed to throw `UserNotProvisionedError` — no DB row matched. Editing migration 1 in-place doesn't help because TypeORM tracks migrations by name, so it never re-runs on test once recorded in `typeorm_migrations`. Fix: added `apps/api/src/migrations/1745644800005-FixPlatformDomainPerEnv.ts`, which idempotently UPDATEs the bootstrap rows (matched by their fixed slugs `arrowaudiologyauthdom001` / `arrowaudiologyadmin00001`) to the correct per-env mapping — `prod → arrowaud.io`, `test → arwaud.com`, anything else → `<env>.arwaud.com`. Registered the migration in `apps/api/src/db/data-source.ts`. Once the deploy applies, the test admin row reads `admin@arwaud.com` and the auth_domain matches `arwaud.com`, so creating that user in the test Cognito pool (`us-east-2_lb7Zm78Ns`, `--profile quiver-hipaa-dev`) lets onAuthSuccess find the row, link `cognito_sub`, and complete login. The original bootstrap migration is left untouched on purpose: it's append-only history, and the new migration is idempotent enough to land the right state on prod's first apply too (where bootstrap will still seed `arwaud.com` per its old mapping, then this migration corrects it to `arrowaud.io`).

- **2026-05-16 (test env stable; plan synced; prod env still pending)** — Several weeks of feature work have shipped on top of the test env without infra regressions: email OTP login, impersonation, organization features, multi-tenancy with org memberships, auth-domain membership management, multi-org auth, CI workflow hardening. Multiple deploy-test runs per day with no broken merges. Test env is the daily-driver path. Plan housekeeping:
  1. Marked `github-deploy-test-workflow` and `first-test-deploy` `completed` in the frontmatter — both have been live for >1 week with the as-built workflow at [.github/workflows/deploy-test.yml](/Users/mark/code/quiver/.github/workflows/deploy-test.yml).
  2. Added the `quiver-deploy-management` row to §8.5 (the cross-account Route53 role landed during the 2026-05-09 deploy fixes but was never added to the role inventory).
  3. Rewrote §12.7 as an as-built operator playbook for prod composition — distills the test-build learnings (singleton OIDC reuse via data source, env-bound OIDC trust beats branch/tag trust because the GitHub environment's reviewer gate becomes the auth boundary, bootstrap re-apply chicken-and-egg, no second SES case needed, no security-audit change needed, NAT-HA flip, Aurora provisioned shape, etc.) into a step-by-step recipe instead of the original "(clone of test)" sketch.
  4. Did **not** touch §15 — the SES production-access case (§15.1) is still pending and now also blocks prod email OTP at first use; the prod composition's `ses_identity` apply will fail closed until the case lands, so file the case opportunistically before the first prod apply if possible.

  Remaining infra todos in scope of this plan: `runbooks`, `ses-production-access`, `dev-otp-mode`. None block ongoing test or prod development.

- **2026-05-11 (email OTP wired into test env — infra harmonised with CICD plan)** — Merged the email-OTP feature branch (app layer was clean; five infra issues needed correction before apply). Changes:

  1. **Lambda build artifacts removed from git.** The agent had written the esbuild output (`infra/modules/cognito/lambda_dist/*.js`) to a path outside the package and staged it as a 28k-line blob. Added `infra/modules/cognito/lambda_dist/` to `.gitignore`, rewired `packages/cognito-email-otp-lambda/esbuild.config.mjs` to output to the package's own `dist/` (covered by turbo's `outputs: ["dist/**"]` cache), and updated `lambda_otp.tf`'s `archive_file` source_dir to `packages/cognito-email-otp-lambda/dist`. Root `build:cognito-otp-lambda` script now uses `turbo run build --filter=@quiver/cognito-email-otp-lambda...` so `@quiver/email-branding` builds first.

  2. **Scoped CloudWatch IAM; explicit log groups with retention + central CMK.** Replaced the `aws_iam_role_policy_attachment` for `AWSLambdaBasicExecutionRole` (grants `logs:*` on `Resource: *` — prohibited by the workspace HIPAA rule) with a narrow inline policy allowing only `logs:CreateLogStream` and `logs:PutLogEvents` on the three log group ARNs this module owns. Added `aws_cloudwatch_log_group` for each of the three triggers with `retention_in_days` and `kms_key_id` variables (defaults: 90 days, null → AWS-owned; set to central CMK in deployed envs). Lambda functions now `depends_on` their log group so Lambda never auto-creates an unencrypted group.

  3. **`check` block → `lifecycle.precondition`.** The non-blocking `check "email_otp_ses_config"` emitted only a warning — with `email_otp_challenge_enabled = true` and empty SES vars, lambdas would be created with `OTP_SES_FROM_ADDRESS=""` and fail silently at runtime. Replaced with a `lifecycle.precondition` on `aws_lambda_function.otp_create` that hard-fails the apply.

  4. **New `infra/modules/ses_identity/`.** Codifies the SES domain identity, DKIM configuration, and MAIL FROM subdomain in Terraform — same pattern as the other workload modules. Publishes the verification TXT, three DKIM CNAMEs, and MAIL FROM MX/SPF TXT into the Management-account Route53 zone via the `aws.management` provider alias (identical cross-account pattern to `acm.tf`). Declares `configuration_aliases = [aws.management]` in `versions.tf`; env composition passes both providers explicitly. The `aws_ses_domain_identity_verification` resource blocks the apply until DNS propagates — expect a few minutes on first apply. HIPAA: SES identity created in us-east-2 only.

  5. **Test env OTP enabled.** `infra/envs/test/cognito.tf` now passes `email_otp_challenge_enabled = true`, `otp_ses_from_address = module.ses_identity.from_address` (`noreply@arwaud.com`), `otp_ses_identity_arn = module.ses_identity.identity_arn`, `log_retention_days = 90`, `log_kms_key_arn = local.central_cmk_arn`. `infra/envs/test/ses.tf` wires up the new `ses_identity` module.

  6. **`deploy-test.yml` — lambda build step added.** Inserted `pnpm build:cognito-otp-lambda` after the `pnpm build` gate and before the Terraform apply step. Without this, turbo's `dist/**` output restore would not produce the `lambda_dist/` path the old code expected; and with the corrected path, the step is required in CI because the lambda package `dist/` is gitignored.

  **First-apply sequence after this PR** (developer SSO session): `ses_identity` module applies first (SES verification + DNS propagation), then cognito applies (attaches Lambdas to the pool). The next `deploy-test.yml` run handles this automatically — the OTP Lambdas are part of the Terraform apply step, which runs after the lambda bundle is built.

- **2026-05-17 (prod env applied; tf-prod-env todo closed)** — First green `terraform apply` against `infra/envs/prod/` is in. End-state: **139 resources**, `terraform plan -detailed-exitcode` is a no-op, the deploy-prod role exists, has cross-account access to both the state bucket and the `quiver-deploy-management` role, and the two operator-supplied secrets + the bootstrap admin Cognito user are in place. The composition is ready for `release-prod.yml` once that workflow is written.

  Operator path was Option A from `infra/envs/prod/README.md` (apply prod first with the management SSO profile providing cross-account creds directly, then re-apply bootstrap with the now-existing deploy-prod role ARN, no `-target` dance for the chicken-and-egg). One genuine fix lifted into the README during the apply:

  1. **README stage-1 target list was wrong.** The original §12.7 sketch (and the README it generated) listed `-target=module.observability` in stage 1. That pulls the alarm resources inside the module, whose `count = var.alb_arn_suffix == null ? 0 : 1` can't plan because ALB isn't in stage 1 yet. The test build's 2026-05-08 changelog already documents the working shape ("observability log groups + SNS"); the README now reflects that — `-target=module.observability.aws_cloudwatch_log_group.api / .migrations / aws_sns_topic.oncall / aws_sns_topic_subscription.oncall_email`, and the alarms drop in on the stage-4 no-target converge. Plus a small `terraform output -raw secret_names` → `-json secret_names | jq -r .session_secret` fix in the post-apply secret-write block (object outputs reject `-raw`).

  Wall-time, four stages: ~3.5 min (stage 1: network + cognito + ECR + secrets + SES + log groups/SNS + deploy-prod role + ACM/DNS-validation, 78 resources) + ~4 min (stage 2: ALB + ECS service + CloudFront + DNS aliases, 25 resources, CloudFront distribution dominates) + ~10.5 min (stage 3: Aurora `db.r6g.large` writer + reader, 12 resources, writer instance alone is ~9m51s) + ~10 sec (stage 4: 6 alarms). 121 resource creates from the apply + ~18 created during refresh/validation passes = 139 in state.

  Bootstrap re-apply was non-destructive — 2 resources changed, 0 added, 0 destroyed: `aws_s3_bucket_policy.tfstate` (state bucket now grants the deploy-prod role read+write on `envs/prod/`) and `aws_iam_role.deploy_management` (trust policy now lists both deploy-test and deploy-prod). No `infra/security-audit/` change needed — the central CMK policy is account-scoped via `kms:ViaService` and `aws:SourceAccount`, not env-scoped, so prod workloads inherit access from the existing `AllowHipaaProdWorkloads` and `AllowCloudWatchLogsEncryptForWorkloadAccounts` statements that landed for test on 2026-05-08.

  Two follow-up items deliberately deferred out of this commit:
  - **GitHub `production` environment wiring.** Required-reviewer config + the single `AWS_DEPLOY_PROD_ROLE_ARN` repo var on that environment (everything else gets read from `terraform output` at workflow time, same as deploy-test — see `.github/workflows/deploy-test.yml:22-24`). Doing it now without `release-prod.yml` existing makes the env reviewer-gated for a workflow that doesn't exist; doing it as part of the `release-prod-workflow` todo keeps the wiring and the consumer in one reviewable change.
  - **First prod release / `release-prod.yml`.** The ECS service is currently scheduled on the bootstrap tag with no real image; tasks are flapping on health checks (expected). The release workflow promotes by digest from the test ECR repo and is the first thing that will put a real image in front of the ALB. Tracked under the existing `release-prod-workflow` todo.

  No new module changes, no new SCP changes, no new bootstrap or security-audit code changes beyond the role-ARN list updates. `tf-prod-env` todo is closed.

- **2026-05-17 (release-prod.yml + ci-pr prod terraform-check matrix)** — Added the prod release workflow on `feature/release-prod-workflow`. Wires up the digest-promotion path the plan has been describing since §6.4 was first written: tag push (`v*`) triggers, the `production` GitHub Environment reviewer rule fires before any step runs, then the workflow promotes the test image by digest, runs prod migrations, applies Terraform with the digest pin + calver version, waits for ECS stability, and smokes against `https://api.arrowaud.io`.

  Source-of-truth contract matches deploy-test: only `AWS_DEPLOY_PROD_ROLE_ARN` lives as a repo/env var (it has to — it's needed before OIDC auth happens). Everything else is sourced live: `terraform output` against prod state for per-env values, `aws ecr describe-repositories --repository-names quiver-api-test` for the cross-env test ECR url (the deploy-prod role's state access is scoped to `envs/prod/`, so it can't `terraform output` against test state).

  Three design choices worth flagging:

  1. **In-workflow calver-shape check.** The `on: push: tags: ['v*']` filter is a glob, so `v0.1` would otherwise match. The workflow's first real step regexes the tag against `^v[0-9]{4}\.[0-9]{2}\.[0-9]{2}\.[0-9]+$` and fails closed otherwise. Belt + braces with `scripts/release/tag.sh`, which is the only sanctioned tag-creation path.

  2. **Promote-by-digest is JMESPath-via-jq, not pure AWS CLI.** `aws ecr describe-images --query` on a nested filter (find images whose `imageTags` array contains an entry starting with `sha-<commit>-`, sorted by `imagePushedAt`, take the latest) is technically expressible in JMESPath but reads like APL. The workflow pipes `--output json` through `jq` instead — readable and easy to extend if we add tag-based discovery for other purposes (e.g. matching the test digest in a rollback workflow). Tradeoff: one more command in the chain; on the upside, jq has been on `ubuntu-latest` forever.

  3. **No `ecr:BatchGetImage` grant added to the deploy-prod role.** The role currently holds `AdministratorAccess` (plan §8.5's documented temporary broad grant), which subsumes the cross-repo pull permission. When that grant tightens, the prod role will need explicit pull access to `arn:aws:ecr:us-east-2:419022575367:repository/quiver-api-test`. Filed implicitly via the §8.5 tightening note; no action right now.

  Also generalized [ci-pr.yml](/Users/mark/code/quiver/.github/workflows/ci-pr.yml) `terraform-check` to a `matrix: env: [test, prod]` job so PR-time fmt/validate gating now covers both compositions. Was overdue — the prod composition has been validate-clean since it was scaffolded, but nothing in CI was enforcing it. `fail-fast: false` so a test-only or prod-only issue surfaces independently.

  Operator path from here:
  1. Merge `feature/release-prod-workflow` to master.
  2. Confirm the GitHub `production` environment has `AWS_DEPLOY_PROD_ROLE_ARN` set as a **variable** (not a secret); single self-reviewer + tag-pattern restriction in place (no wait timer per §10.1 solo-dev posture).
  3. From green master, `pnpm release` → push the printed tag → approve the reviewer prompt → watch the run.

  First green release closes the `release-prod-workflow` todo. Until then it's `in_progress`: the workflow exists in master but hasn't been exercised against a real tag.

- **2026-05-18 (PR CI catches first-merge gap; solo-dev operating posture documented)** — Opening the first-ever PR (`feature/release-prod-workflow`) triggered `ci-pr.yml` on master for the first time and surfaced two latent issues that direct-merge-to-master had been silently bypassing:

  1. **Migration 7 was unannotated contract-phase DDL.** `1745644800007-CollapseAppLayerAndImpersonation.ts` drops `org_app_override` and `app_default` in `up()` but had no `@migration-phase: contract` annotation, so `pnpm migration:lint` failed the PR. Fixed by adding the standard annotation block per §7.4 retroactively — the migration had already shipped to test weeks ago and the app code that referenced those tables was removed in the same PR that introduced it, so this is paperwork catching up to behavior. Prod is unaffected (it runs the same forward sequence from scratch on first apply, net schema identical to test).

  2. **`deploy-test.yml` re-gated lint/typecheck/test/build on every push but skipped `pnpm migration:lint`.** With direct-merge-to-master as the current workflow and `ci-pr.yml` only running on PRs (which we rarely opened), there was no path that ran migration-lint against every commit headed for test. Added `pnpm migration:lint` to the `deploy-test.yml` re-gate so contract-phase DDL can't slip into a deploy regardless of whether a PR was opened — see the new comment block on the gate-steps section that explains the bypass concern.

  Both fixes landed on `feature/release-prod-workflow` since they were discovered while pushing it; not worth splitting into a separate PR.

  At the same time, **documented the solo-dev operating posture explicitly** (§10.1) so the gap between what the plan said ("required reviewers", "5-min wait timer", "branch protection on master") and what's actually live (self-reviewer, wait timer 0, no branch protection) stops looking like drift and starts looking like a deliberate, time-limited choice with a clear trigger to flip. Levers tied to "more than one human in the loop":

  - `production` env wait timer: target 5 min, current 0. Flip when a second developer joins.
  - Branch protection on master (require PR + green `ci-pr.yml`): target on, current off. Flip when a second developer joins.
  - `production` env required reviewer: target external team (e.g. `@arrow-audiology/maintainers`), current self. Flip when a second developer joins.

  Things that stay tight regardless: `v*` deployment-tag restriction on prod env, immutable ECR tags, deletion protection on Aurora/ALB/Cognito, OIDC-only AWS access, `kms:ViaService`-scoped CMK use, migration-lint on the deploy path. The solo-dev posture relaxes "who has to click yes" — it does not relax any data-plane or blast-radius controls.

  Updated places: §6.4 sketch + §10 GitHub envs + the new §10.1 "Solo-dev operating posture" subsection in the plan, plus the prod env README's `Wire the GitHub Actions release workflow` step which now shows the current setting plus a "revisit when team grows" note alongside the actual configuration values. The README is the operator-facing one; the plan is the design-intent one.

  No infra or workflow code change beyond the migration annotation and the one-line `pnpm migration:lint` step add. No closed todos.

- **2026-05-18 (first green prod release — `v2026.05.18.1`)** — Closed `release-prod-workflow`. Operator path: merge `feature/release-prod-workflow` → master (PR #1), wire GitHub `production` environment (`AWS_DEPLOY_PROD_ROLE_ARN` variable, self-reviewer, `v*` deployment-tag restriction, wait timer 0 per §10.1), `pnpm release` → `git push origin v2026.05.18.1` → approve environment gate → watch `release-prod.yml`.

  **First run** failed at `Terraform apply (digest pin)` with `archive creation error: could not archive missing directory: …/packages/cognito-email-otp-lambda/dist`. Root cause: `release-prod.yml` omitted `pnpm build:cognito-otp-lambda`, which `deploy-test.yml` has had since 2026-05-11 — the OTP bundle is gitignored and Terraform's `archive_file` data source reads it during every apply. Earlier steps on that run (digest promotion, SPA sync to `quiver-prod-web-*`, prod migration task) likely completed; operator re-ran after the fix landed on master.

  **Fix:** added `Build Cognito OTP lambda bundle` step to [.github/workflows/release-prod.yml](/Users/mark/code/quiver/.github/workflows/release-prod.yml) immediately before the digest-pin apply (same placement rationale as deploy-test). Documented in [infra/envs/prod/README.md](/Users/mark/code/quiver/infra/envs/prod/README.md) release contract and [infra/modules/cognito/README.md](/Users/mark/code/quiver/infra/modules/cognito/README.md).

  **Second run (re-run or post-fix tag push)** completed the full contract: promote test image `sha-e780870…` by digest to `quiver-api-prod` as `v2026.05.18.1`, migrations, terraform apply with `api_image_digest` + `api_version` + `management_assume_role_arn`, `aws ecs wait services-stable`, `pnpm test:smoke` against `https://api.arrowaud.io`. Operator confirmed login at `https://app.arrowaud.io` (bootstrap admin `admin@arrowaud.io` in prod Cognito pool + DB rows from forward migrations).

  **Milestone:** trunk-based deploy path is now end-to-end — `master` → test (`deploy-test.yml`), calver tag → prod (`release-prod.yml`). Remaining plan todos: `runbooks`, `ses-production-access`, `dev-otp-mode`.
