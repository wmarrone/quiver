# Sanitize environment

Workload account, region `us-east-2` only. This composition creates the sanitize task, its roles, the clone security group, the pack bucket, and the lock and audit tables. It does not edit `infra/envs/prod/aurora.tf`. Do not add the sanitize task security group to the prod Aurora security group.

Prod Aurora account id, region, and the central CMK ARN are copied from `infra/envs/prod/main.tf`. The pepper and audit CMKs are created in `infra/security-audit` (`sanitize_kms.tf`). They are not the central CMK.

`terraform.tfvars` is gitignored. It holds the Identity Center operator role ARN and, after the key apply, the two key ARNs. Do not commit it. There is no IAM user.

## Apply order

Initialize with `terraform init -backend-config=backend.hcl`. The state key is `envs/sanitize/terraform.tfstate` in the management state bucket.

1. Set `operator_trust_role_arns` to the Identity Center permission-set role that may start a run. Leave `pepper_kms_key_arn` and `audit_kms_key_arn` empty.
2. Apply this directory far enough to create the job role (`quiver-sanitize-task`), the execution role, the operator role, the ECR repository, the security groups, and the cluster. The pepper secret and the DynamoDB tables stay absent while those key ARNs are empty.
3. Apply `infra/security-audit` with `sanitize_apply_role_arns` set to the Identity Center role that applies this directory. The key policies name the job role, the operator role, and those apply roles, next to the audit-account root statement. Copy `sanitize_pepper_key_arn` and `sanitize_audit_key_arn` into this directory's tfvars. Use the key ARN, not the alias.
4. Apply the rest of this directory. That creates the pepper secret (no value; write it out of band), the lock table, the audit table, and leaves the bucket and the reaper in place. Do not clear `audit_kms_key_arn` after the audit table exists. `prevent_destroy` will refuse to drop it.
5. Build and push the image to the ECR URL this directory outputs. Record the digest and set `sanitize_image_digest` (`sha256:...`) on the task definition. The Dockerfile does not pin a digest.
6. An operator assumes the operator role and runs the first probe. Prod Aurora is not modified.

The container receives non-secret names only: `SANITIZE_PEPPER_SECRET_ID`, `SANITIZE_LOCK_TABLE`, `SANITIZE_AUDIT_TABLE`, `SANITIZE_DISTRIBUTION_BUCKET`, `SANITIZE_CLONE_SECURITY_GROUP_ID`, `SANITIZE_SOURCE_CLUSTER_ID`, `SANITIZE_DB_SUBNET_GROUP`, and `SANITIZE_CENTRAL_CMK_ARN`. `SANITIZE_SOURCE_CLUSTER_ID` is `quiver-prod-aurora`. The job refuses any other value.

The clone is one `db.r6g.large` writer. The CLI sets that class. This Terraform does not create the clone.
