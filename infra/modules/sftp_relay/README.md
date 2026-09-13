# modules/sftp_relay

HIPAA-aligned passive SFTP file relay: **SFTPGo on Fargate** behind an internet-facing **NLB**, storing objects in a **KMS-encrypted S3 bucket**.

## What it builds

- S3 bucket `${name_prefix}-file-relay-<account-id>` — versioning, SSE-KMS, 90-day lifecycle (configurable), EventBridge notifications
- Secrets Manager secret `quiver/<env>/sftp-relay-config` — SFTPGo `loaddata` JSON (users, passwords or SSH keys; values populated OOB)
- Secrets Manager secret `quiver/<env>/sftp-relay-hostkeys` — SSH server host private keys (JSON; populated OOB once)
- NLB TCP/22 → Fargate task port 2022 (`preserve_client_ip = true` for defender/audit)
- ECS service on an **existing** cluster (typically the API cluster)
- Dedicated task + execution IAM roles (S3, KMS, config secret read)

Partner isolation is still SFTP `key_prefix` (Suno inbound vs Sage outbound). The task role is also prefix-scoped: List/Get/Put/Delete only on `partners/suno/inbound/` and `partners/sage/outbound/`. It must not List, Get, Put, or Delete `cdr/suno/split/` or `cdr/suno/archive/`. A new partner home needs both a loaddata user **and** an IAM prefix grant in `iam.tf`.

## Inputs (highlights)

| Variable                                    | Default | Notes                          |
| ------------------------------------------- | ------- | ------------------------------ |
| `name_prefix`                               | —       | e.g. `quiver-prod`             |
| `env`                                       | —       | Secrets path segment           |
| `kms_key_arn`                               | —       | Central CMK                    |
| `ecs_cluster_arn`                           | —       | Existing cluster               |
| `ecr_repository_url` / `ecr_repository_arn` | —       | Wrapper image                  |
| `image_digest`                              | `null`  | Prefer digest over `image_tag` |
| `object_retention_days`                     | `90`    | S3 expiration                  |
| `desired_count`                             | `1`     | Nightly batch; single task OK  |

## Outputs

`bucket_name`, `bucket_arn`, `nlb_dns_name`, `nlb_zone_id`, `config_secret_name`, `host_keys_secret_name`, `service_name`, `log_group_name`

## Operator docs

See [`docs/sftp-relay-operations.md`](../../docs/sftp-relay-operations.md).

## Cost (order of magnitude)

~$40–55/mo: 1× Fargate 512/1024 + NLB + low S3 volume.
