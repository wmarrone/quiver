# modules/observability

CloudWatch log groups for the API and migration tasks, an on-call SNS topic, and the baseline alarms called out in the plan (§4 / §5).

## What it builds

- `aws_cloudwatch_log_group` × 3: `/aws/ecs/<prefix>/api`, `/aws/ecs/<prefix>/migrations`, and `/aws/ecs/<prefix>/precompute` (KMS-encrypted with central CMK)
- `aws_sns_topic` `oncall-<env>` (KMS-encrypted)
- Optional email subscriptions to the topic
- Alarms (each conditional on the relevant identifier being non-null):
  - `<prefix>-alb-5xx` — ALB-origin 5xx (proxy errors, ALB itself unhappy)
  - `<prefix>-target-5xx` — target-origin 5xx (likely API bug)
  - `<prefix>-target-unhealthy` — at least one unhealthy target
  - `<prefix>-ecs-running-tasks-low` — running task count < 1 (deploy failure or crash loop)
  - `<prefix>-aurora-cpu` — sustained > 80% for ~6m
  - `<prefix>-aurora-connections` — > 80% of `aurora_max_connections`

Every alarm fires `alarm_actions` and `ok_actions` to the on-call topic so we get both the page and the recovery.

## Inputs

| Variable                               | Default | Notes                                                                     |
| -------------------------------------- | ------- | ------------------------------------------------------------------------- |
| `name_prefix`                          | —       | e.g. `quiver-test`                                                        |
| `env`                                  | —       | drives the SNS topic name                                                 |
| `log_retention_days`                   | `90`    | Plan calls for 90 (test) / 365 (prod)                                     |
| `log_kms_key_arn`                      | —       | Central CMK                                                               |
| `oncall_email_addresses`               | `[]`    | Each subscriber confirms via AWS-sent email                               |
| `alb_arn_suffix`                       | `null`  | When set, ALB 5xx alarm is created                                        |
| `target_group_arn_suffix`              | `null`  | When set with `alb_arn_suffix`, target 5xx + unhealthy alarms are created |
| `ecs_cluster_name`, `ecs_service_name` | `null`  | When both set, ECS running-task alarm is created                          |
| `aurora_cluster_identifier`            | `null`  | When set, CPU + connections alarms are created                            |
| `aurora_max_connections`               | `1000`  | Threshold = floor(value × 0.8)                                            |

Pass `null` to any optional input to skip its alarm group; useful during the first apply when not every resource exists yet.

## Outputs

`api_log_group_name`/`_arn`, `migrations_log_group_name`/`_arn`, `oncall_sns_topic_arn`.

## Conscious omissions (day-2)

- **Composite alarms** (e.g. "5xx AND deploy in progress = ignore") — punted; current alarms are individually noisy-friendly via `evaluation_periods`/`datapoints_to_alarm`.
- **Slack / PagerDuty integration** — subscribe out-of-band rather than baking secrets into Terraform. The output gives you the topic ARN.
- **Aurora storage / replica-lag alarms** — Serverless v2 doesn't have a storage cap and we're single-writer for day-1; revisit when we add a reader.
- **X-Ray** — enable in the task definition (env composition), not here.
- **Dashboards** — consider a `aws_cloudwatch_dashboard` once we know which graphs we actually look at.
