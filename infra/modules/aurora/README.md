# modules/aurora

Aurora MySQL cluster (Serverless v2 or provisioned) with KMS-encrypted storage, a Terraform-owned master credential synced into the API's `db-credentials` secret, and a baseline parameter group that forces TLS connections.

## What it builds

- `aws_rds_cluster` — `aurora-mysql` 8.0, single Serverless v2 instance for test or N-instance provisioned for prod
- `aws_rds_cluster_instance` × N — `db.serverless` (SLSv2) or `var.instance_class` (provisioned), Performance Insights on, Enhanced Monitoring at 60s
- `aws_rds_cluster_parameter_group` — forces `require_secure_transport=ON`, enables slow-query logging
- `aws_db_parameter_group` — empty placeholder, ready for instance-level overrides
- `aws_db_subnet_group` — across the 2 caller-supplied private subnets
- `aws_security_group` — egress-only by default; ingress rules added per `allowed_security_group_ids`
- `aws_iam_role` for Enhanced Monitoring
- `random_password.master` (when `manage_master_user_password = false`, default) — 32-char alphanumeric, kept stable across applies
- `aws_secretsmanager_secret_version` (when `db_credentials_secret_id` is set) — writes the full `{ username, password, host, port, dbname }` JSON into the secret created by the `secrets` module
- CloudWatch log exports: `error`, `slowquery`

## Credential management

Two modes, controlled by `manage_master_user_password`:

| Mode (var)                         | Who owns the master password                                            | API behaviour                                                                                        | Rotation                                                                                                                                   |
| ---------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `false` (**default, recommended**) | This module (`random_password`)                                         | API reads `quiver/<env>/db-credentials`, which this module fills in via `SecretVersion`              | `terraform apply -replace=module.aurora.random_password.master[0]` (one operator action; both Aurora and the API secret update atomically) |
| `true`                             | RDS (auto-rotated `rds!cluster-<uuid>` every 7 days, **can't disable**) | API would need to read the RDS-managed ARN directly (env var like `DB_SECRET_ARN`) — not wired today | RDS-managed, every 7 days                                                                                                                  |

We default to `false` because the `true` path has a 7-day failure fuse: RDS rotates the `rds!cluster-<uuid>` secret on a cadence we can't turn off, but the API reads from `quiver/<env>/db-credentials` which only updates when _we_ update it. Without an extra sync mechanism (Lambda mirroring the rotation event, or an app-side change to read from `DB_SECRET_ARN` directly), the API hits `ER_ACCESS_DENIED_ERROR` on day 8.

The `true` mode is preserved for the future world where the API reads from `DB_SECRET_ARN` directly. Until then, leave it `false`.

## Trade-off the default accepts

The Terraform-generated password lives in the **state file** (KMS-encrypted in `s3://quiver-tfstate-mgmt-us-east-2`, blast radius identical to any other `aws_secretsmanager_secret_version`). The plan's `modules/secrets` README argues against putting secret values in Terraform state for the static secrets, and we honour that — `secrets` itself never sees a value. The master DB password is a different category: it has a chicken-and-egg with the cluster existing, and Terraform writing it eliminates the operator copy step _and_ the day-8 cliff.

## Inputs (highlights)

| Variable                              | Default                   | Notes                                                                                                                                                                                                                                                                                         |
| ------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name_prefix`                         | —                         | e.g. `quiver-test`                                                                                                                                                                                                                                                                            |
| `vpc_id`, `private_subnet_ids`        | —                         | Subnets must span 2 AZs                                                                                                                                                                                                                                                                       |
| `allowed_security_group_ids`          | `[]`                      | Pass `[ecs_service.task_security_group_id]`                                                                                                                                                                                                                                                   |
| `kms_key_arn`                         | —                         | Central CMK; storage + Performance Insights (and the RDS-managed master secret if you flip the toggle)                                                                                                                                                                                        |
| `engine_mode`                         | `serverless_v2`           | `provisioned` for prod                                                                                                                                                                                                                                                                        |
| `engine_version`                      | `8.0.mysql_aurora.3.12.0` | **Policy: always pin the latest available 8.0.\*** (run `aws rds describe-db-engine-versions --engine aurora-mysql --region us-east-2 --query 'DBEngineVersions[?Status==\`available\`].EngineVersion'` and take the highest 3.x.x). Aurora doesn't ship 8.4 yet. Bump on every module touch. |
| `serverlessv2_min_capacity` / `max`   | `0.5` / `4`               | Floor of 0.5 ACU = warm instance + ~0.06 GB/s throughput                                                                                                                                                                                                                                      |
| `instance_class` / `instance_count`   | `db.r6g.large` / `2`      | Provisioned only                                                                                                                                                                                                                                                                              |
| `database_name`                       | `quiver`                  | Created at cluster bootstrap                                                                                                                                                                                                                                                                  |
| `master_username`                     | `quiver_admin`            |                                                                                                                                                                                                                                                                                               |
| `manage_master_user_password`         | `false`                   | See trade-off above                                                                                                                                                                                                                                                                           |
| `master_password_length`              | `32`                      | Aurora MySQL caps at 41                                                                                                                                                                                                                                                                       |
| `db_credentials_secret_id`            | `null`                    | Pass `module.secrets.db_credentials_arn` from the composition                                                                                                                                                                                                                                 |
| `backup_retention_period`             | `7`                       | Plan defaults: 7 (test) / 35 (prod)                                                                                                                                                                                                                                                           |
| `deletion_protection`                 | `false`                   | Flip on for prod                                                                                                                                                                                                                                                                              |
| `skip_final_snapshot`                 | `true`                    | Flip off for prod                                                                                                                                                                                                                                                                             |
| `performance_insights_retention_days` | `7`                       | Free tier; bump to 731 for long retention (paid)                                                                                                                                                                                                                                              |
| `extra_cluster_parameters` / `_db_`   | `{}`                      | Map merged onto the baseline parameter groups                                                                                                                                                                                                                                                 |

## Outputs

`cluster_id`, `cluster_arn`, `cluster_resource_id`, `writer_endpoint`, `reader_endpoint`, `port`, `database_name`, `master_username`, `master_user_secret_arn` (set only when `manage_master_user_password = true`), `security_group_id`, `subnet_group_name`.

## Composition wiring

```hcl
module "secrets" {
  source = "../../modules/secrets"
  env    = "test"
  # ... creates quiver/test/db-credentials with no value
}

module "aurora" {
  source = "../../modules/aurora"

  # ... vpc, subnets, kms, engine_mode, etc.
  db_credentials_secret_id = module.secrets.db_credentials_arn
}
```

That single line wires the master-password lifecycle into the API secret. The `secrets` module stays a static placeholder for the other two secrets (`session-secret`, `cognito-app-client`) — those still get populated out-of-band per its README.

## Rotation runbook

```bash
# 1. Replace the random_password (Aurora performs an in-place modify; ~1–2 min)
terraform -chdir=infra/envs/test apply \
  -replace='module.aurora.random_password.master[0]'

# 2. (Optional) Force the API to drop its secret cache immediately
aws ecs update-service \
  --cluster quiver-test \
  --service quiver-test-api \
  --force-new-deployment

# Without step 2, the API picks up the new password within the SecretsLoader
# TTL (default 5 minutes). Existing pooled DB connections stay valid until they
# close — Aurora doesn't terminate sessions on master-password change.
```

## TLS to MySQL

`require_secure_transport=ON` rejects non-TLS connections. The app must connect with TLS (TypeORM's MySQL driver defaults to non-TLS). When wiring the test env, set `DB_SSL=true` in the API task environment and ensure the data source forwards that as `extra: { ssl: { ... } }`. The Aurora certificate bundle is auto-trusted by the MySQL driver when SSL is on; no custom CA needed for managed RDS.

## Conscious omissions (day-2)

- **`manage_master_user_password = true` with API-side `DB_SECRET_ARN`** — eliminates the rotation runbook and the Terraform-owned password entirely. Adopt with the next round of `apps/api` work; this module's `manage_master_user_password = true` mode is already in place for that day.
- **RDS Proxy** — burst protection for connection storms is overkill for day-1 traffic; revisit when ECS scales past ~10 tasks.
- **IAM database authentication** — eliminates the password-rotation problem entirely. Requires app-side AWS SDK lookup per connection. Adopt with the connection-pool refactor.
- **Read replicas in SLSv2** — supported (extra `aws_rds_cluster_instance` with `promotion_tier > 0`) but not needed for test traffic. Set `instance_count > 1` and flip to `provisioned` mode when ready.
- **Cross-region read replica / global cluster** — DR posture is documented but not built day-1.
- **Dedicated app user provisioned by SQL** — currently the app uses the master user. A `quiver_app` user with table-level grants is a tightening pass after the first migrations stabilise.
