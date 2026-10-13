# infra/envs/test

The deployed `test` environment for Quiver. Lives in **AA-HIPAA-Production (`419022575367`) `us-east-2`**, owns the `arwaud.com` domain (zone in **Management `183992491952`**), and uses synthetic data only — no PHI.

Driven by [.cursor/plans/00_aws-github-cicd-infra_32eaab02.plan.md](../../../.cursor/plans/00_aws-github-cicd-infra_32eaab02.plan.md).

## What this composition stands up

- **Network**: VPC `10.20.0.0/16`, 2 AZs (`us-east-2a`, `us-east-2b`), 2 public + 2 private subnets, single shared NAT, VPC endpoints for `secretsmanager`/`ecr`/`logs`/`sts`/`kms`/`ecs`, KMS-encrypted flow logs.
- **ECR**: `quiver-api-test`, immutable tags, scan-on-push.
- **Secrets Manager**: `quiver/test/db-credentials` (filled by the aurora module), `quiver/test/session-secret` (operator-populated), `quiver/test/cognito-app-client` (operator-populated). All KMS-encrypted with the central CMK.
- **Cognito**: brand-new `quiver-test` user pool (advanced security ENFORCED, MFA OPTIONAL, deletion protection ACTIVE), Cognito-issued domain.
- **Aurora**: Aurora MySQL 8.0 Serverless v2, 0.5–4 ACU, 7-day backups, central CMK, Terraform-owned master credential mirrored into `quiver/test/db-credentials`.
- **ALB + ECS Fargate**: public ALB on `api.arwaud.com` (HTTPS only, HTTP→HTTPS redirect), task SG ingressed only from the ALB SG, 2 tasks, rolling deploy 100/200, target-group health check `/healthz`. Image is bootstrap-tagged on first apply and switched to immutable digest on every subsequent deploy.
- **CloudFront + S3**: `app.arwaud.com` SPA host, CMK-encrypted versioned bucket, OAC origin lock, SPA 403/404 → `/index.html`. Viewer cert in `us-east-1`.
- **ACM**: two DNS-validated certs (`api.arwaud.com` in us-east-2, `app.arwaud.com` in us-east-1), validation records written cross-account into Management's `arwaud.com` zone.
- **Route53**: `api.arwaud.com` A-alias → ALB; `app.arwaud.com` A-alias → CloudFront. Both written cross-account into Management's `arwaud.com` zone.
- **Observability**: API + migration log groups (KMS-encrypted, 90d retention), on-call SNS topic with `quiveradminalerts@arrowaudiology.com` subscribed, baseline ALB / ECS / Aurora alarms.
- **GitHub Actions OIDC**: provider (singleton in this account) plus `github-actions-deploy-test` (full deploy). The `test` environment allows that job only from `master`, and administrators cannot bypass that policy. Deploy-test trusts `environment:test` and `environment:test:ref:refs/heads/master`. The environment-only subject is temporary; remove it after the repository OIDC subject customization includes `repo`, `context`, and `ref`. There is no pull-request plan role. The state bucket is scoped to the `envs/test/` prefix.

## Providers

The composition wires three named providers:

| Alias            | Account                              | Region      | Used for                                                   |
| ---------------- | ------------------------------------ | ----------- | ---------------------------------------------------------- |
| `aws` (default)  | AA-HIPAA-Production (`419022575367`) | `us-east-2` | All workload resources                                     |
| `aws.us_east_1`  | AA-HIPAA-Production (`419022575367`) | `us-east-1` | CloudFront viewer cert (CloudFront requires us-east-1)     |
| `aws.management` | Management (`183992491952`)          | `us-east-2` | Route53 records in `arwaud.com` (zone lives in Management) |

Each picks its credentials via an SSO profile name passed in `terraform.tfvars`. `allowed_account_ids` is set on every provider as belt-and-braces against an SSO profile pointing somewhere unexpected.

## Prerequisites

1. Terraform ≥ 1.10.
2. AWS CLI v2 with **two** IAM Identity Center profiles configured in `~/.aws/config`:
   - One for AA-HIPAA-Production with permissions to create the workload resources (PowerUser or admin in `419022575367`).
   - One for Management with permissions to write Route53 records in `arwaud.com` and to read/write the state bucket (PowerUser or admin in `183992491952`).
3. Both SSO sessions active: `aws sso login --profile <name>` for each.
4. The state bucket exists (apply `infra/bootstrap/` once if not).
5. The `arwaud.com` Route53 hosted zone exists in Management. (This composition looks it up; it does not create it.)
6. `infra/bootstrap/` already applied — its outputs feed `backend.hcl`.

## First apply (developer SSO; CI cannot bootstrap itself)

```bash
cd infra/envs/test

# Copy the example tfvars and fill in your local SSO profile names.
cp terraform.tfvars.example terraform.tfvars
$EDITOR terraform.tfvars

# Init talks to the state bucket (Management). Use the Management profile.
export AWS_PROFILE=<management-sso>
aws sso login --profile "$AWS_PROFILE"
terraform init -backend-config=backend.hcl

# Refresh whichever profiles are still expired before plan/apply. The two
# `profile = ...` provider attributes pick up the right credentials regardless
# of which AWS_PROFILE happens to be exported at the time.
aws sso login --profile <hipaa-prod-sso>
aws sso login --profile <management-sso>

terraform plan
terraform apply
```

The first apply takes 10–15 minutes (Aurora cluster + CloudFront distribution dominate; ACM DNS validation is usually under 60s now that the records are written by the same apply).

### Two-step path if needed

If you hit a circular-dependency error on first apply (rare, but possible because module outputs feed `local.api_task_role_policy_json` and an unresolved Cognito output upstream of `ecs_service` may cause a plan-time substitution failure), fall back to:

```bash
terraform apply -target=module.cognito \
                -target=module.network \
                -target=module.ecr \
                -target=module.secrets \
                -target=module.observability \
                -target=aws_acm_certificate.api \
                -target=aws_acm_certificate.web \
                -target=aws_route53_record.api_cert_validation \
                -target=aws_route53_record.web_cert_validation \
                -target=aws_acm_certificate_validation.api \
                -target=aws_acm_certificate_validation.web
terraform apply
```

## Post-apply: populate the two operator-supplied secrets

After the first apply, populate the secrets the modules can't fill in for you. Outputs print the exact secret names; `terraform output -raw cognito_app_client_secret` is what you pipe.

```bash
# Pick a strong session secret. Anything ≥32 bytes; this is the cookie sig key.
SESSION=$(openssl rand -base64 36)
aws secretsmanager put-secret-value \
  --secret-id "$(terraform output -raw secret_names | jq -r .session_secret)" \
  --secret-string "$SESSION"

# Cognito app client secret comes from Terraform itself (sensitive output).
APP_CLIENT_SECRET=$(terraform output -raw cognito_app_client_secret)
APP_CLIENT_ID=$(terraform output -raw cognito_app_client_id)
USER_POOL_ID=$(terraform output -raw cognito_user_pool_id)
OAUTH_BASE_URL=$(terraform output -raw cognito_oauth_base_url)

aws secretsmanager put-secret-value \
  --secret-id "$(terraform output -raw secret_names | jq -r .cognito_app_client)" \
  --secret-string "$(jq -n \
      --arg id "$APP_CLIENT_ID" \
      --arg secret "$APP_CLIENT_SECRET" \
      --arg pool "$USER_POOL_ID" \
      --arg base "$OAUTH_BASE_URL" \
      '{ clientId: $id, clientSecret: $secret, userPoolId: $pool, oauthBaseUrl: $base }')"
```

`db-credentials` does NOT need a `put-secret-value` step — `module.aurora` writes the full `{ username, password, host, port, dbname }` JSON via `aws_secretsmanager_secret_version` on apply.

## Wiring the GitHub deploy workflow

After the first apply, set one repo-level var (Settings → Environments → test → Variables):

```bash
terraform output deploy_test_role_arn       # → AWS_DEPLOY_TEST_ROLE_ARN
```

It is a **var**, not a secret. Every other per-env value the workflow needs (web bucket, CloudFront id, ECR url, ECS cluster/service names, task/execution role ARNs, subnets, task SG) is resolved live via `terraform output` inside `deploy-test.yml` after the OIDC handshake — see the header comment at `.github/workflows/deploy-test.yml:28-30`. The role ARN is the only thing that _must_ be a repo var because it's needed _before_ AWS auth has happened; everything else can be sourced from Terraform state at run time so there's no second source of truth to drift. If `AWS_PR_PLAN_ROLE_ARN` is still set, delete it. The next apply of this composition destroys `github-actions-pr-plan`.

## Deploy-time updates from CI

Subsequent applies are run by `.github/workflows/deploy-test.yml` via the `github-actions-deploy-test` role. The workflow injects the new image digest:

```bash
terraform apply -auto-approve -var "api_image_digest=sha256:<hex>"
```

This is the only var that changes per-deploy; all the others are baked into `terraform.tfvars` (kept in the workflow's GitHub vars) or have safe defaults.

## Costs (rough order of magnitude, idle test traffic)

- NAT gateway: ~$32/mo.
- Aurora Serverless v2 floor (0.5 ACU): ~$45/mo + storage.
- ECS Fargate 2× (512 vCPU, 1024 MiB): ~$30/mo.
- ALB: ~$20/mo + data.
- CloudFront PriceClass_100: pennies until traffic ramps.
- KMS, Secrets Manager, log groups: ~$10/mo combined.

Total ~$140–170/mo. Hibernation lever: scale ECS desired_count to 0 and lower Aurora min ACU; the ALB and CloudFront are essentially free at zero traffic.

## Tearing down

```bash
# Drop the SecretVersion, deletion protection toggles, and destroy.
terraform destroy
```

This composition is intentionally OK to destroy in test (no `prevent_destroy`, `deletion_protection = false` everywhere, `skip_final_snapshot = true` on Aurora). Don't copy these flags into prod.
