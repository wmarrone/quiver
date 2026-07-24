# modules/ecs_service

ECS Fargate cluster + service + task definition for the API. Image is pinned to a digest passed in by the caller (the deploy workflow injects it every run).

## What it builds

- `aws_ecs_cluster` `<name_prefix>` with Container Insights on; capacity providers FARGATE + FARGATE_SPOT (default strategy = FARGATE)
- `aws_ecs_task_definition` `<name_prefix>-api`
  - cpu/memory from vars (default 512 / 1024)
  - awsvpc network mode, FARGATE compatibility, X86_64
  - Container `api` pulls `<repo>@<digest>` (or `<repo>:<tag>` for first-apply bootstrap), publishes port 3000, awslogs to the caller-supplied log group, container `healthCheck` hitting `/healthz`, `stopTimeout = 30s` to align with the API's SIGTERM grace
- `aws_ecs_service` `<name_prefix>-api`
  - desired_count from var (default 2), `minimumHealthyPercent=100`, `maximumPercent=200`, `healthCheckGracePeriodSeconds=60`
  - circuit breaker enabled with rollback (failed deploy → automatic rollback to last good)
  - `enable_execute_command` toggleable (default off)
  - `ignore_changes = [desired_count]` so autoscaling doesn't fight Terraform
- `aws_iam_role` task role — inline policy = `var.task_role_policy_json` (composition renders from `docs/iam/api-task-role.policy.json`); ECS Exec actions added when `enable_execute_command = true`
- `aws_iam_role` execution role — ECR pull on `var.ecr_repository_arn`, log writes on the supplied log group, optional `secretsmanager:GetSecretValue` + `kms:Decrypt` when `var.execution_secret_arns` is non-empty
- `aws_security_group` task SG — egress all; ingress 3000 from `var.alb_security_group_id` only
- _(optional)_ Application Auto Scaling target + CPU + memory target-tracking policies

## Inputs (highlights)

| Variable                          | Default       | Notes                                                                                  |
| --------------------------------- | ------------- | -------------------------------------------------------------------------------------- |
| `name_prefix`                     | —             | e.g. `quiver-test`                                                                     |
| `vpc_id`, `private_subnet_ids`    | —             | 2 AZs                                                                                  |
| `alb_security_group_id`           | —             | From `ecs_alb.alb_security_group_id`                                                   |
| `target_group_arn`                | —             | From `ecs_alb.target_group_arn`                                                        |
| `image_repo_url`                  | —             | From `ecr.repository_url`                                                              |
| `image_digest`                    | `null`        | The deploy workflow injects this; preferred                                            |
| `image_tag`                       | `bootstrap`   | Used only when `image_digest` is null (first apply / emergencies)                      |
| `task_cpu`, `task_memory`         | `512`, `1024` | Sized for ~50 RPS at the test profile                                                  |
| `desired_count`                   | `2`           | HA across the 2 private subnets                                                        |
| `task_role_policy_json`           | —             | Composition renders + substitutes `<env>` / `<pool-id>` / `<hipaa-prod-account-id>`    |
| `execution_secret_arns`           | `[]`          | Empty unless the task def's `secrets` array references something                       |
| `ecr_repository_arn`              | —             | Scopes the execution role's ECR pull                                                   |
| `log_group_name`, `log_group_arn` | —             | From `observability.api_log_group_name` / `_arn`                                       |
| `kms_key_arn`                     | —             | Central CMK; used by the execution role for `kms:Decrypt` when secret refs are present |
| `aws_region`                      | `us-east-2`   | Drives the awslogs `region` field                                                      |
| `enable_autoscaling`              | `false`       | `true` flips on App Auto Scaling on CPU + memory                                       |

## Outputs

`cluster_name`, `cluster_arn`, `service_name`, `service_arn`, `task_definition_family`, `task_definition_arn`, `task_role_arn`, `task_role_name`, `execution_role_arn`, `execution_role_name`, `task_security_group_id`.

`task_security_group_id` is what the Aurora module's `allowed_security_group_ids` and the network module's interface-endpoint SG reference.

## How the deploy workflow uses this

Plan §6.3 ordering:

1. CI builds + pushes the API image, captures the immutable digest.
2. CI runs the migration ECS task **before** touching the service. The migration script (`scripts/cd/run-migration-task.sh`) registers a fresh `<name_prefix>-migrate` task definition pinned to the **new** digest, runs it with the same task role + execution role + log group as the API service (different log group: the observability module's `migrations_log_group_name`), and gates on `containers[0].exitCode == 0`.
3. CI then runs `terraform apply -var "api_image_digest=<digest>"`. Terraform re-registers the API task definition, ECS rolls the service to the new revision under `minimumHealthyPercent=100`.
4. CI waits on `aws ecs wait services-stable` and runs `pnpm test:smoke`.

The migration task definition is **not** modeled here on purpose — Terraform-managed migration TD would always lag the workflow's freshly-pushed digest by one apply.

## Why `ignore_changes = [desired_count]`

If autoscaling is on, the auto-scaling target owns `desired_count`. Without `ignore_changes`, every Terraform plan after a scale-out shows drift and would scale the service back to the static value mid-deploy. With autoscaling off, the value is set on creation and rarely changes; if you need to manually set it, do it in Terraform and accept that it's a one-time edit.

## Conscious omissions (day-2)

- **Migration task definition managed by Terraform** — see above. Operators who need a one-off run from the laptop can use the API task definition with `aws ecs run-task --overrides '{containerOverrides:[{name:"api",command:["node","dist/db/migrate.js"]}]}'`.
- **CodeDeploy blue/green** — the plan's day-2 path. Today's rolling deploy uses the deployment circuit breaker to roll back automatically on health-check failure, which is good enough for first launch.
- **Service Connect / App Mesh** — single-service deployment doesn't need either.
- **EFS mounts** — stateful storage stays in Aurora and S3, so no volume mounts.
- **EventBridge scheduled tasks** — VCP Planner precompute uses `aws_scheduler_schedule` in `infra/modules/ecs_scheduled_precompute` (nightly ECS RunTask).
