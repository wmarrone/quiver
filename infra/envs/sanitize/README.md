# Sanitize environment

Workload account, region `us-east-2` only. This composition creates the sanitize task, its roles, the clone security group, the pack bucket, and the audit log group. It does not edit `infra/envs/prod/aurora.tf`. Do not add the sanitize task security group to the prod Aurora security group.

Prod Aurora account id, region, and the central CMK ARN are copied from `infra/envs/prod/main.tf`. The pepper secret, and the pack bucket use the central CMK. The audit log group uses the CloudWatch Logs default encryption (BH121P-2). There is no separate sanitize key.

`terraform.tfvars` is gitignored. It holds the Identity Center operator role ARN, `ecr_applier_arn_pattern`, and, once Mark names them, the break-glass role ARNs for `break_glass_role_arns`. Do not commit it. There is no IAM user.

Run `pnpm tf:sync-sanitize-digest` before every laptop apply. It records whether the task definition families exist and writes `sanitize_image_digest`. The plan reads the live image from ECS when the families exist, so a second copy of the digest in tfvars is not the guard. `sanitize_families_recorded = false` does not allow a real digest. A real digest cannot be applied back to the sentinel.

The apply order, the pepper step, the image digest, the first probe, and the first-run record are in `docs/sanitized-data-operations.md`. That page is the one procedure. Do not repeat the steps here.

Initialize with `terraform init -backend-config=backend.hcl`. The state key is `envs/sanitize/terraform.tfstate` in the management state bucket.

The container receives non-secret names only: `SANITIZE_PEPPER_SECRET_ID`, `SANITIZE_AUDIT_LOG_GROUP`, `SANITIZE_DISTRIBUTION_BUCKET`, `SANITIZE_CLONE_SECURITY_GROUP_ID`, `SANITIZE_SOURCE_CLUSTER_ID`, `SANITIZE_DB_SUBNET_GROUP`, and `SANITIZE_CENTRAL_CMK_ARN`. `SANITIZE_SOURCE_CLUSTER_ID` is `quiver-prod-aurora`. The job refuses any other value.

The clone is one `db.r6g.large` writer. The CLI sets that class. This Terraform does not create the clone.
