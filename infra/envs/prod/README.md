# infra/envs/prod

The deployed `prod` environment for Quiver. Lives in **AA-HIPAA-Production (`419022575367`) `us-east-2`**, owns the `arrowaud.io` domain (zone in **Management `183992491952`**), and is the only env that ever touches PHI.

Driven by [.cursor/plans/00_aws-github-cicd-infra_32eaab02.plan.md](../../../.cursor/plans/00_aws-github-cicd-infra_32eaab02.plan.md) §12.7. Most of the moving parts are intentionally identical to [`infra/envs/test`](../test/README.md) — this file calls out only the **prod-specific differences** and the **operator sequence** for the first apply.

## What this composition stands up

A near-clone of envs/test, with these deliberate diffs:

| Concern           | test                                                        | prod                                                                                                                                                     |
| ----------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AWS account       | `419022575367` (HIPAA-Prod)                                 | `419022575367` (HIPAA-Prod) — same account, isolated everything else                                                                                     |
| Apex domain       | `arwaud.com`                                                | `arrowaud.io`                                                                                                                                            |
| Public hostnames  | `api.arwaud.com`, `app.arwaud.com`                          | `api.arrowaud.io`, `app.arrowaud.io`                                                                                                                     |
| VPC CIDR          | `10.20.0.0/16`                                              | `10.30.0.0/16` (disjoint — must not overlap test)                                                                                                        |
| NAT topology      | single shared NAT (~$32/mo)                                 | NAT per AZ (AZ-failure-tolerant egress, ~+$32/mo)                                                                                                        |
| Aurora            | Serverless v2 0.5–4 ACU, 7d backups, no deletion protection | Provisioned 1 writer + 1 reader on `db.r6g.large`, 35d backups, **deletion protection on**, final snapshot required                                      |
| ECS desired count | 2                                                           | 3 (≥1 task per AZ + spare)                                                                                                                               |
| ALB               | deletion protection off                                     | deletion protection on                                                                                                                                   |
| Log retention     | 90d (CloudWatch + Cognito OTP)                              | 365d                                                                                                                                                     |
| Aurora alarm cap  | 1000 connections (~80% alarm)                               | 2000 connections (~80% alarm) — matches db.r6g.large's ~1700 default                                                                                     |
| GitHub OIDC roles | `deploy-test` only                                          | `deploy-prod` only (PR CI does not assume an AWS role)                                                                                                   |
| OIDC provider     | declared (singleton owner)                                  | reused via data source (one provider per account)                                                                                                        |
| Deploy trigger    | `push` to `master` (`test` env allows only that branch)     | `push` of a calver tag `vYYYY.MM.DD.N`. Gate: `release-tags`, `production` env allows only `v*` tags, tag commit on `master`, role trusts `refs/tags/v*` |

Everything else (Cognito posture, Secrets Manager layout, SES wiring, CloudFront/S3 OAC, cross-account Route53, central CMK encryption, task role policy substitution) is exactly the same shape as test.

## Providers

Same three named providers as test (`aws`, `aws.us_east_1`, `aws.management`); the management role-chain `session_name` is `quiver-deploy-prod` so CloudTrail entries distinguish prod from test apply runs.

## Operator sequence for the first apply

This is the as-built ordering from plan §12.7. Each step is gated by the previous one; don't skip ahead.

### 1. Prerequisites

1. Terraform ≥ 1.10.
2. AWS CLI v2 with **two** IAM Identity Center profiles configured in `~/.aws/config`:
   - One for AA-HIPAA-Production with admin/PowerUser in `419022575367`.
   - One for Management with the ability to read/write the state bucket and to write Route53 records in `arrowaud.io`.
3. Both SSO sessions active: `aws sso login --profile <name>` for each.
4. The `arrowaud.io` Route53 hosted zone exists in Management. (This composition looks it up; it does not create it.)
5. `infra/bootstrap/` already applied at least once. The OIDC provider is reused from envs/test (which must have been applied first).
6. **SES production access** (plan §15.1) — file the support case opportunistically before this first apply if it hasn't been granted yet. The case is account-scoped, so the test-env case (if it has landed) already covers arrowaud.io too. Until it's granted, OTP sends to unverified recipients hard-fail; verify operator addresses with `aws ses verify-email-identity --email-address <op>@arrowaud.io` in the meantime.

### 2. Bootstrap re-apply: add the deploy-prod role to both cross-account lists

The deploy-prod IAM role doesn't exist until step 3 below, so this step is genuinely "happens after step 3 the first time". On the first prod apply you have to either:

- **Option A (preferred):** apply step 3 first with `management_assume_role_arn = null` and the management profile providing creds for cross-account Route53 writes (same as the test first-apply), then come back and re-apply bootstrap with the role ARN populated, then re-apply prod to flip the workflow over to the cross-account role; or
- **Option B:** stage step 3 narrowly with `-target` to create the role first (no Route53 writes), then re-apply bootstrap, then `terraform apply` the rest.

Re-apply infra/bootstrap with **both** lists growing to include the new role ARN:

```bash
cd infra/bootstrap
export AWS_PROFILE=<management-sso>
aws sso login --profile "$AWS_PROFILE"

terraform apply \
  -var 'cross_account_principal_arns=[
    "arn:aws:iam::419022575367:role/github-actions-deploy-test",
    "arn:aws:iam::419022575367:role/github-actions-deploy-prod"
  ]' \
  -var 'deploy_management_role_principals=[
    "arn:aws:iam::419022575367:role/github-actions-deploy-test",
    "arn:aws:iam::419022575367:role/github-actions-deploy-prod"
  ]'
```

The role ARN list is stable — every subsequent prod-side apply just re-uses what bootstrap already has on file. Re-apply is a no-op once the lists are populated.

**Note:** there is **no `infra/security-audit/` change needed** for prod. The existing CMK policy already covers any HIPAA-Prod workload regardless of env (the `kms:ViaService` + `aws:SourceAccount` grants are account-scoped, not env-scoped).

### 3. First Terraform apply (developer SSO — CI cannot bootstrap its own role)

```bash
cd infra/envs/prod

cp terraform.tfvars.example terraform.tfvars
$EDITOR terraform.tfvars   # fill in the two SSO profile names

# Init talks to the state bucket (Management). Use the Management profile.
export AWS_PROFILE=<management-sso>
aws sso login --profile "$AWS_PROFILE"
terraform init -backend-config=backend.hcl

# Refresh both SSO sessions; the two `profile = ...` provider attributes pick
# up the right credentials regardless of which AWS_PROFILE is exported.
aws sso login --profile <hipaa-prod-sso>
aws sso login --profile <management-sso>

terraform plan
# First stand-up of an empty account only. After ECS is digest-pinned, never
# pass this flag on a laptop apply — a null digest plus this flag can still
# retag live tasks to :bootstrap. Day-two applies use gitignored tfvars pins
# from `pnpm tf:sync-prod-digests`.
terraform apply -var allow_bootstrap_image=true
```

The first apply takes **10–15 minutes** — Aurora cluster (provisioned writer + reader) and CloudFront distribution dominate; ACM DNS validation is usually under 60s now that the records are written by the same apply.

#### Possible staged apply

The test composition needed a multi-stage apply on first run because several `count` / `for_each` expressions depend on resource-derived values that Terraform can't plan when they're `(known after apply)`. Prod hit the same pattern on 2026-05-17. Fall back to this four-stage sequence — note that `module.observability` is **not** targeted as a whole module, because the alarms inside it have `count = var.alb_arn_suffix == null ? 0 : 1` which can't plan until the ALB exists; target the non-alarm subresources explicitly instead and let the alarms land in stage 4. Add `-var allow_bootstrap_image=true` to every apply in this first-stand-up sequence.

```bash
terraform apply -target=module.cognito \
                -target=module.network \
                -target=module.ecr \
                -target=module.secrets \
                -target=module.ses_identity \
                -target=module.observability.aws_cloudwatch_log_group.api \
                -target=module.observability.aws_cloudwatch_log_group.migrations \
                -target=module.observability.aws_sns_topic.oncall \
                -target=module.observability.aws_sns_topic_subscription.oncall_email \
                -target=module.iam_deploy_prod_role \
                -target=aws_acm_certificate.api \
                -target=aws_acm_certificate.web \
                -target=aws_route53_record.api_cert_validation \
                -target=aws_route53_record.web_cert_validation \
                -target=aws_acm_certificate_validation.api \
                -target=aws_acm_certificate_validation.web
terraform apply -target=module.ecs_alb \
                -target=module.ecs_service \
                -target=module.cloudfront_web \
                -target=aws_route53_record.api \
                -target=aws_route53_record.app
terraform apply -target=module.aurora
terraform apply   # 6 alarms + any leftover, then converge
```

Wall-time on the 2026-05-17 first apply: ~3.5 min (stage 1) + ~4 min (stage 2) + ~10.5 min (stage 3, Aurora `db.r6g.large` writer + reader) + ~10 sec (stage 4) = ~18 min total. Final state is 139 resources; `terraform plan` is a no-op.

### 4. Populate the two operator-supplied secrets

After the first apply, populate the secrets the modules can't fill in for you. `db-credentials` does NOT need a manual step — `module.aurora` writes the full `{ username, password, host, port, dbname }` JSON via `aws_secretsmanager_secret_version` on apply.

`secret_names` is an object output, so it needs `terraform output -json … | jq` — `-raw` errors with "Unsupported value for raw output". Everything else uses `-raw` because they're string/sensitive-string scalars.

```bash
SESSION=$(openssl rand -base64 36)
aws secretsmanager put-secret-value \
  --profile <hipaa-prod-sso> --region us-east-2 \
  --secret-id "$(terraform output -json secret_names | jq -r .session_secret)" \
  --secret-string "$SESSION"

APP_CLIENT_SECRET=$(terraform output -raw cognito_app_client_secret)
APP_CLIENT_ID=$(terraform output -raw cognito_app_client_id)
USER_POOL_ID=$(terraform output -raw cognito_user_pool_id)
OAUTH_BASE_URL=$(terraform output -raw cognito_oauth_base_url)

aws secretsmanager put-secret-value \
  --profile <hipaa-prod-sso> --region us-east-2 \
  --secret-id "$(terraform output -json secret_names | jq -r .cognito_app_client)" \
  --secret-string "$(jq -n \
      --arg id "$APP_CLIENT_ID" \
      --arg secret "$APP_CLIENT_SECRET" \
      --arg pool "$USER_POOL_ID" \
      --arg base "$OAUTH_BASE_URL" \
      '{ clientId: $id, clientSecret: $secret, userPoolId: $pool, oauthBaseUrl: $base }')"
```

### 5. Bootstrap admin user in the new prod Cognito pool

The bootstrap migration (`1745644800001-BootstrapArrowAudiology`) seeds an `admin@<env-default>` user row in the DB; the corresponding Cognito identity has to be created out-of-band:

```bash
aws cognito-idp admin-create-user \
  --profile <hipaa-prod-sso> \
  --region us-east-2 \
  --user-pool-id "$(terraform output -raw cognito_user_pool_id)" \
  --username admin@arrowaud.io
```

Confirm migration `1745644800006-RealignPlatformDomainAfterEnvFix` resolved `QUIVER_ENV=prod` → `arrowaud.io` against the prod DB before attempting to log in (the migrate task definition already passes `QUIVER_ENV`; this was fixed during the test rollout).

### 6. Wire the GitHub Actions release workflow

The `production` GitHub Environment has no required reviewers and no wait timer. It allows deployments only from tags matching `v*`, and administrators cannot bypass that policy. The `test` environment allows deployments only from `master`, and administrators cannot bypass that policy either. Pushing a `v*` tag starts `release-prod.yml` immediately.

What gates a prod deploy:

- Only @mark-arrowaud may create `v*` tags, enforced by the `release-tags` ruleset. He is the only bypass actor on that ruleset, which also blocks moving and deleting `refs/tags/v*`.
- Production deploys only from `v*` tags on `master`. `release-prod.yml` checks that the tag is on `master` before AWS credentials are issued. The `production` environment allows the job only for tags matching `v*`.
- Test deploys only from `master`.
- `github-actions-deploy-prod` trusts both `repo:<org>/<repo>:environment:production` and `repo:<org>/<repo>:environment:production:ref:refs/tags/v*`. The environment-only subject is temporary. Remove it after the repository OIDC subject customization includes `repo`, `context`, and `ref`. Until that customization is on, GitHub still omits the ref, so the new subject matches nothing.

#### Operating posture

`master` is covered by two active rulesets, not by an open direct-push policy:

- **`master-baseline`** blocks direct pushes, force-pushes, and deletion, and requires the `ci-pr.yml` checks. It has no bypass actors.
- **`master-review`** requires one approval, code-owner review, approval of the latest push, and resolved review threads. `CODEOWNERS` has a `* @mark-arrowaud` default, so every path needs Mark's review. `mark-arrowaud` can bypass this ruleset on pull requests. He still needs a pull request and green checks, because `master-baseline` has no bypass.

Repo admins: `cravelight` is Mark's personal account. `alyssaK26` is a dormant second admin, kept because the org requires two admins until an IT director is assigned. This is an accepted risk; the account must have 2FA, and admin activity is reviewed in the audit log.

`deploy-test.yml` still re-runs `pnpm migration:lint` on every test deploy, because the merge commit can differ from the pull request head.

Under that environment's **Variables** tab (not Secrets — it isn't sensitive), set exactly one:

```bash
terraform output deploy_prod_role_arn   # → AWS_DEPLOY_PROD_ROLE_ARN
```

That's the only repo/env-level var `release-prod.yml` needs — same shape as `deploy-test.yml` (see the comment at `.github/workflows/deploy-test.yml:28-30`). Everything else (web bucket, CloudFront id, ECR url, ECS cluster/service names, task/execution role ARNs, subnets, task SG) is resolved live via `terraform output` inside the workflow after the OIDC handshake. Two reasons:

1. The role ARN has to exist as a repo var because you need it _before_ you can authenticate to AWS — there's no "look it up from state" path until OIDC has minted a session.
2. Everything else can be sourced from state at run time, so there's no second source of truth to drift. Rename an ECR repo or recreate a CloudFront distribution and the next workflow run picks up the new value automatically; no GitHub-vars panel to update in lockstep.

## Deploy-time updates from CI

Subsequent applies are run by [.github/workflows/release-prod.yml](/Users/mark/code/quiver/.github/workflows/release-prod.yml) via the `github-actions-deploy-prod` role, triggered on `push` of a calver tag (`vYYYY.MM.DD.N`). The gate is the `release-tags` ruleset, the `production` environment's `v*` tag policy, the on-master check in that workflow, and the role's `refs/tags/v*` trust.

Release contract:

The API is **promoted by digest** (never rebuilt) — the bytes that shipped to
test are exactly the bytes that ship to prod. The SPA and Care/Apex guest apps
are **rebuilt on purpose** so prod `VITE_*` values (`VITE_API_BASE_URL=https://api.arrowaud.io`,
`VITE_APP_ENV=prod`, `VITE_APP_VERSION=<tag>`) are baked in; the test bundles
point at `api.arwaud.com` and cannot be reused.

1. **Cut the tag from green master.** `pnpm release` runs `scripts/release/tag.sh`, which refuses to tag unless local master is up to date with origin/master, the working tree is clean, and HEAD isn't already tagged. It creates the annotated tag locally and prints the `git push origin <tag>` command — pushing is a separate operator step because that's what triggers the deploy. After `release-prod.yml` is green, run `pnpm tf:sync-prod-digests` before any local apply so gitignored `terraform.tfvars` tracks the new API digest (SFTP stays on the running relay pin until you rebuild that image).
2. **Tag push fires `release-prod.yml`.** The job checks that the tag is calver and that the tagged commit is on `master` before AWS credentials are issued, then assumes `github-actions-deploy-prod`. There is no reviewer pause.
3. **The workflow promotes the test image by digest** — `aws ecr describe-images --repository-name quiver-api-test` finds the image whose tag matches `sha-<tag-commit>-*`, captures its digest, then `docker pull` / `docker tag` / `docker push` re-tags it as `vYYYY.MM.DD.N` in `quiver-api-prod`. No rebuild.
4. **Build SPA (prod-pinned)** — `pnpm --filter @quiver/web build` with `VITE_API_BASE_URL=https://api.arrowaud.io`, `VITE_APP_ENV=prod`, and `VITE_APP_VERSION=<tag>` baked in.
5. **Build guest delivery apps + sync web bundle** — `pnpm --filter @quiver/care build` and `pnpm --filter @quiver/apex build` (same prod `VITE_*` pins), then `aws s3 sync apps/web/dist/` to the prod web bucket + CloudFront invalidation.
6. **Migrations run on a one-off Fargate task** (`scripts/cd/run-migration-task.sh prod ...`), gated on exit code before the live service is touched.
7. **Cognito OTP lambda bundle** — `pnpm build:cognito-otp-lambda` (gitignored `packages/cognito-email-otp-lambda/dist/`; Terraform `archive_file` needs it during apply, same as `deploy-test.yml`).
8. **`terraform apply` re-registers the API task definition** with the new digest + version:

   ```bash
   terraform apply -auto-approve \
     -var "api_image_digest=sha256:<hex>" \
     -var "sftp_relay_image_digest=sha256:<running-relay-hex>" \
     -var "api_version=vYYYY.MM.DD.N" \
     -var "management_assume_role_arn=arn:aws:iam::183992491952:role/quiver-deploy-management"
   ```

9. **Deploy guest delivery bundles** — `scripts/cd/deploy-guest-bundles.sh prod` syncs Care/Apex to their S3 buckets + invalidates CloudFront. Runs after apply so first-deploy creates those buckets/distributions before the sync.
10. **`aws ecs wait services-stable`** confirms rolling deploy + target-group health.
11. **Smoke** — `pnpm test:smoke` against `https://api.arrowaud.io`.

If step 3 fails because no matching test image exists, the operator hasn't shipped this commit to test. Fix by triggering a `workflow_dispatch` of `deploy-test.yml` against the same master commit (or re-tag a commit test has already deployed); re-tagging cleans up after itself because the `pnpm release` preflight rejects HEAD if it's already tagged.

## Costs (rough order of magnitude, light prod traffic)

- NAT gateways (2× for AZ-HA): ~$64/mo.
- Aurora `db.r6g.large` × 2 (writer + reader): ~$280/mo + storage (35d backups inflate this).
- ECS Fargate 3× (512 vCPU, 1024 MiB): ~$45/mo.
- ALB: ~$20/mo + data.
- CloudFront PriceClass_100: pennies until traffic ramps.
- KMS, Secrets Manager, log groups (365d retention): ~$20/mo combined.
- OTP Lambda + SES: pennies/mo at the current volume.

Total ~$430–500/mo before any meaningful traffic. The two big levers (Aurora reader, NAT-per-AZ) are deliberately on day-one — both are HIPAA/availability calls, not cost-optimization opportunities to revisit lightly.

## Tearing down

**Don't.** This composition uses `deletion_protection = true` on Aurora, `deletion_protection = true` on the ALB, `skip_final_snapshot = false` on Aurora, and `deletion_protection = "ACTIVE"` on the Cognito pool. A `terraform destroy` will hard-fail on each of those resources until they're individually re-applied with the protection bits off. That's the point — `destroy` should never be a casual operation on prod.
