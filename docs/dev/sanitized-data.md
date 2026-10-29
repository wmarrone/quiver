# Sanitized data

A sanitized pack is a MySQL dump of a short-lived clone of production. The clone is unlinked from patients and staff, then destroyed. The pack is what an engineer restores on a local or isolated dev box. It is not a second production database, and it is not a refresh of the test Aurora cluster.

The classification rules live in `infra/ops/sanitize/classification-map.yaml`. This page does not copy the map. The runnable command is `quiver-sanitize` from `infra/ops/sanitize`.

## Acceptable use

A pack is for the named purpose on its audit item. It is not re-shared, and it is deleted when the purpose ends. Fetch URLs last 15 minutes. The distribution bucket expires objects after 14 days. That lifecycle is not a substitute for deleting a local copy when the purpose ends.

The pack still contains environment-bound configuration (for example vendor URLs). It is for a local or isolated dev box. Disarming those values for a shared test cluster is a separate change and is not part of this pipeline.

## Production Protection Barriers (BH-19-13)

Five layers stand between the job and production:

1. **SG isolation.** The clone accepts MySQL only from the sanitize task security group. That task security group is not an ingress source on the production Aurora security group.
2. **Secrets Manager Deny.** The job role is denied `GetSecretValue` on production and test secrets. The clone's inherited master password is replaced with an ephemeral password before the first connection.
3. **RDS Deny.** The job role is denied modify, delete, reboot, failover, and database connect on production and test clusters and instances. Clone writes require the `quiver:sanitize-clone` tag. Each write statement carries one kind of tag condition.
4. **DescribeDBClusters gate.** Before any connection, the job describes clusters and refuses a target that is not a tagged sanitize clone.
5. **identity probe.** The job reads `@@aurora_server_id` and requires it to equal the clone's instance id. That probe is what proves the connection is the clone. The watermark only pins later phases to that connection.

CloneGroupId is not an independent barrier.

## What a restore contains

Tables marked `delete_rows` restore as empty `CREATE TABLE` bodies. `express_session` and `rate_limit_hit` exist and have no rows. The other `delete_rows` tables (`assistant_oauth_grant`, `assistant_oauth_transaction`, `auth_otp_attempt`, `guest_verification_attempt`, `marketing_guest_otp_attempt`, `rpt_org_cohort_recompute_lock`, and `cohort_recompute_receipt`) are empty the same way. Helper tables whose names start with `_sanitize_` are not in the pack.

`typeorm_migrations` and `typeorm_metadata` rows are in the data dump. The migration ledger is what makes a restored copy match the schema the pack was built from. The metadata table stores expression-generated column definitions, not row values.

## Login on a restored copy

Two paths, and no others:

- Impersonation of any non-Platform staff user. Non-Platform auth domains are rewritten so impersonation can sign in on a dev or test configuration.
- `restore --dev-operator` for one local Platform operator. It runs only against a local host. It sets that user's email and clears the Cognito subject.

## First run

`quiver-sanitize start` reads five environment variables. None of them is a secret. Take the values from the sanitize Terraform outputs. Do not paste subnet ids or account ids into this page.

| Variable                   | Where it comes from                                              |
| -------------------------- | ---------------------------------------------------------------- |
| `SANITIZE_ECS_CLUSTER`     | Terraform output `cluster_arn`                                   |
| `SANITIZE_TASK_DEFINITION` | Terraform output `task_definition_family`                        |
| `SANITIZE_SUBNETS`         | Terraform output `private_subnet_ids`, joined with commas        |
| `SANITIZE_SECURITY_GROUPS` | Terraform output `task_security_group_id`                        |
| `SANITIZE_OPERATOR_ARN`    | The Identity Center session ARN of the person who starts the run |

The first real run is `quiver-sanitize start --stop-after probe`. Confirm each of these before any write-phase run:

1. The identity probe returned the clone's instance id. The run reached `probe` and stopped.
2. The password change applied before the first connect. The connect succeeded with the in-memory password.
3. The KMS grants worked for the clone restore and, on a later full run, for the pack upload.
4. A deliberate attempt to modify a production cluster was denied, and CloudTrail shows that deny. The person who holds the job role makes that call.

Mocks and CI do not prove those four. Production Aurora is not modified by the apply or by the run.
