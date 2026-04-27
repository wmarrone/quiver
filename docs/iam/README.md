# IAM reference policies

## `api-task-role.policy.json`

This file is the **source-of-truth** JSON that Terraform/CDK should merge or attach to the **ECS Fargate API task role** in `AA-HIPAA-Production` (`us-east-2` only).

- Replace the placeholders: `<hipaa-prod-account-id>`, `<pool-id>`, `<env>`.
- Do not widen Cognito or Secrets Manager `Resource` to `*`.
- The KMS `Resource` is the org central CMK; keep it on that ARN.

Application code in `@quiver/api` only **documents** this policy; the running task must receive the real IAM role from infrastructure.

## Canonical reference

The runtime expectations for this role — region lock, encryption, secrets paths, Cognito and KMS use — are documented in [identity-and-auth-architecture.md](../identity-and-auth-architecture.md) §10.4 (Identity (IAM)). Operator-facing prose lives in [identity-and-auth-operations.md](../identity-and-auth-operations.md) §10.5.
