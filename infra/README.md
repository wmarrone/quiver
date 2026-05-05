# infra/

Terraform that builds the AWS runtime for Quiver. Driven by [.cursor/plans/00_aws-github-cicd-infra_32eaab02.plan.md](../.cursor/plans/00_aws-github-cicd-infra_32eaab02.plan.md).

## Layout

- [`bootstrap/`](./bootstrap) — one-shot Terraform with **local state** that creates the S3 bucket every other env will use as its remote state store. Apply this once with a Management-account SSO session before anything else. See [`bootstrap/README.md`](./bootstrap/README.md).
- `modules/` — composable infra modules (network, ECR, IAM/OIDC, secrets, observability, ECS, Aurora, Cognito, CloudFront/web). Not built yet.
- `envs/` — per-environment compositions (`test/`, `prod/`). Not built yet.

## State

After `bootstrap/` is applied, every env stores its state in `s3://quiver-tfstate-mgmt-us-east-2` under `envs/<env>/terraform.tfstate` with S3-native locking (`use_lockfile = true`, Terraform ≥ 1.10), KMS-encrypted with the central CMK in the Security-Audit account.

## Account, region, and identity locks

| Plane                  | Account                              | Region      |
| ---------------------- | ------------------------------------ | ----------- |
| Terraform state bucket | Management (`183992491952`)          | `us-east-2` |
| Workloads (test, prod) | AA-HIPAA-Production (`419022575367`) | `us-east-2` |
| Central KMS CMK        | AA-Security-Audit (`828078129782`)   | `us-east-2` |

- HIPAA workloads are SCP-locked to `us-east-2` / `us-west-2`. Day-1 region is `us-east-2`.
- All workload S3, Aurora, and Secrets Manager use the central CMK `arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b`. Never SSE-S3.
- Humans use IAM Identity Center; CI uses GitHub OIDC + IAM Roles. Zero IAM users, zero static keys.
