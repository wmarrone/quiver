# infra/

Terraform that builds the AWS runtime for Quiver. Driven by [.cursor/plans/00_aws-github-cicd-infra_32eaab02.plan.md](../.cursor/plans/00_aws-github-cicd-infra_32eaab02.plan.md).

## Layout

- [`bootstrap/`](./bootstrap) — one-shot Terraform with **local state** that creates the S3 bucket every other env will use as its remote state store. Apply this once with a Management-account SSO session before anything else. See [`bootstrap/README.md`](./bootstrap/README.md).
- `modules/` — composable infra modules. Each has its own README:
  - **Foundational tier**:
    - [`network/`](./modules/network) — VPC, 2-AZ public + private subnets, IGW, NAT, VPC endpoints, flow logs.
    - [`ecr/`](./modules/ecr) — immutable repo with scan-on-push, KMS encryption (central CMK), and a lifecycle policy.
    - [`secrets/`](./modules/secrets) — the three Quiver Secrets Manager entries per env (no values; populated out-of-band).
    - [`observability/`](./modules/observability) — log groups, on-call SNS topic, and baseline ALB / ECS / Aurora alarms.
    - [`iam_oidc_github/`](./modules/iam_oidc_github) — singleton GitHub Actions OIDC provider for the account.
    - [`iam_github_role/`](./modules/iam_github_role) — one IAM role assumable from a specific repo / ref via the OIDC provider, with state-bucket access scoped by S3 prefix.
    - [`security_baseline/`](./modules/security_baseline) — opt-in GuardDuty + Security Hub for accounts not covered by org-level delegation.
  - **Workload tier**:
    - [`aurora/`](./modules/aurora) — Aurora MySQL cluster (Serverless v2 or provisioned), KMS-encrypted, RDS-managed master credentials, TLS-required parameter group.
    - [`ecs_alb/`](./modules/ecs_alb) — public ALB with HTTP→HTTPS redirect, target group on `/healthz`, optional CMK-encrypted access-log bucket. Caller provides the ACM cert ARN.
    - [`ecs_service/`](./modules/ecs_service) — ECS Fargate cluster + service + task definition pinned to an immutable image digest; task and execution roles; optional App Auto Scaling.
    - [`cognito/`](./modules/cognito) — Cognito user pool + OAuth-enabled app client on the AWS-issued domain; advanced security `ENFORCED`, MFA `OPTIONAL` (TOTP).
    - [`cloudfront_web/`](./modules/cloudfront_web) — KMS-encrypted versioned S3 bucket + OAC + CloudFront distribution + ACM cert in us-east-1 (via `aws.us_east_1` provider alias); SPA-friendly 403/404 → `/index.html`.
    - [`sftp_relay/`](./modules/sftp_relay) — SFTPGo on Fargate + NLB + KMS S3 bucket for partner file relay (`sftp.arrowaud.io` in prod). See [`docs/sftp-relay-operations.md`](../docs/sftp-relay-operations.md).
    - [`documents_bucket/`](./modules/documents_bucket) — KMS-encrypted, versioned, CORS-enabled S3 bucket for operational documents (non-PHI; HIPAA-grade controls). See [`docs/operational-documents-storage.md`](../docs/operational-documents-storage.md).
- [`marketing-domains/`](./marketing-domains) — QVR-169. Separate `arrow-marketing-domains` AWS account (non-HIPAA, no Quiver) where the Domain Daddy agent manages marketing and clinic domains. Two local-state stacks: `account/` (management account) and `baseline/` (IAM user, purchase and transfer-in alerts).
- `envs/` — per-environment compositions:
  - [`dev/`](./envs/dev) — documents bucket only, for local API development against a real S3 bucket in AA-HIPAA-Production `us-east-2`. SSO apply; no CI.
  - [`test/`](./envs/test) — Aurora Serverless v2 + ECS Fargate API + CloudFront/S3 SPA on `arwaud.com`, deployed to AA-HIPAA-Production `us-east-2`. See [`envs/test/README.md`](./envs/test/README.md) for the walkthrough.
  - [`prod/`](./envs/prod) — same shape as test on `arrowaud.io`, plus the SFTP relay. See [`envs/prod/README.md`](./envs/prod/README.md).

## State

After `bootstrap/` is applied, every env stores its state in `s3://quiver-tfstate-mgmt-us-east-2` under `envs/<env>/terraform.tfstate` with S3-native locking (`use_lockfile = true`, Terraform ≥ 1.10), KMS-encrypted with the central CMK in the Security-Audit account.

## Account, region, and identity locks

| Plane                       | Account                              | Region       |
| --------------------------- | ------------------------------------ | ------------ |
| Terraform state bucket      | Management (`183992491952`)          | `us-east-2`  |
| Workloads (dev, test, prod) | AA-HIPAA-Production (`419022575367`) | `us-east-2`  |
| Central KMS CMK             | AA-Security-Audit (`828078129782`)   | `us-east-2`  |
| Non-HIPAA workloads (other) | Dedicated non-HIPAA account          | other region |

The fourth (non-HIPAA) account is intentionally unused for Quiver documents — see [`docs/operational-documents-storage.md`](../docs/operational-documents-storage.md) for why.

- HIPAA workloads are SCP-locked to `us-east-2` / `us-west-2`. Day-1 region is `us-east-2`.
- All workload S3, Aurora, and Secrets Manager use the central CMK `arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b`. Never SSE-S3.
- Humans use IAM Identity Center; CI uses GitHub OIDC + IAM Roles. Zero IAM users, zero static keys.
