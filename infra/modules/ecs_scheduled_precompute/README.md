# Nightly VCP Planner precompute (hours + cohort materialization).

#

# EventBridge Scheduler → one-off ECS Fargate task running

# `node dist/jobs/precompute/run.js`. Image tracks the API digest on each

# terraform apply. Manual / CI one-off runs can also use

# `scripts/cd/run-precompute-task.sh` (sibling of the migrate runner).

#

# Inputs: cluster, API task/execution roles, private subnets, task SG, image,

# DB secret mappings, log group. Toggle with `enabled`.
