# Scheduled one-off ECS Fargate job (EventBridge Scheduler).

Originally built for nightly VCP Planner precompute; parameterized so CDR harvest
(and future jobs) can share the same module without renaming existing VCP
resources. Image tracks the API digest on each terraform apply.

Manual / CI one-off runs:

- VCP: `scripts/cd/run-precompute-task.sh`
- CDR harvest: `scripts/cd/run-cdr-harvest-task.sh` (requires `APP_FIELDS_KMS_KEY_ARN`)
- Suno inbound splitter: `scripts/cd/run-suno-split-task.sh` (requires `FILE_RELAY_BUCKET`; dedicated task role, no app-fields KMS)

Inputs: cluster, API task/execution roles, private subnets, task SG, image,
DB secret mappings, log group. Toggle with `enabled`. Pass `schedule_group_name`
for a dedicated Scheduler group (new PHI jobs); omit it to stay on `default`
so live harvest/VCP schedules are not replaced. The scheduler assume role
requires `aws:SourceAccount` and `aws:SourceArn` on a **schedule group** —
AWS rejects a per-schedule SourceArn.

VCP callers must pass historical `task_family` / `scheduler_policy_name` so
Terraform does not replace the live schedule.
