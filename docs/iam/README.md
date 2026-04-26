# IAM reference policies

## `api-task-role.policy.json`

This file is the **source-of-truth** JSON that Terraform/CDK in Plan 00 should merge or attach to the **ECS Fargate API task role** in `AA-HIPAA-Production` (`us-east-2` only).

- Replace the placeholders: `<hipaa-prod-account-id>`, `<pool-id>`, `<env>`.
- Do not widen Cognito or Secrets Manager `Resource` to `*`.
- The KMS `Resource` is the org central CMK; keep it on that ARN.

Application code in `@quiver/api` only **documents** this policy; the running task must receive the real IAM role from infrastructure.

## Mapping to Plan 01

Defined in [01_principals_and_auth_plan_c6d09f92.plan.md](../../.cursor/plans/01_principals_and_auth_plan_c6d09f92.plan.md) — Section 5.1 (ECS task role policy).
