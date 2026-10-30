# Sanitize environment

Workload account, region `us-east-2` only. This composition creates the sanitize task, its roles, the clone security group, the pack bucket, and the audit log group. It does not edit `infra/envs/prod/aurora.tf`. Do not add the sanitize task security group to the prod Aurora security group.

Prod Aurora account id, region, and the central CMK ARN are copied from `infra/envs/prod/main.tf`. The pepper secret, and the pack bucket use the central CMK. The audit log group uses the CloudWatch Logs default encryption (BH121P-2). There is no separate sanitize key.

`terraform.tfvars` is gitignored. It holds the Identity Center operator role ARN and, once Mark names it, the break-glass role ARNs for `break_glass_role_arns`. Do not commit it. There is no IAM user.

## Apply order

Initialize with `terraform init -backend-config=backend.hcl`. The state key is `envs/sanitize/terraform.tfstate` in the management state bucket.

1. Set `operator_trust_role_arns` to the Identity Center permission-set role that may start a run. Set `break_glass_role_arns` to the role Mark names, or leave it empty. Only those roles and the operator role can read a pack.
2. Apply this directory. It creates the roles, the ECR repository, the security groups, the cluster, the pack bucket, the pepper secret (no value; write it out of band), and the audit log group.
3. Write the pepper value into the secret out of band. The key is the central CMK, so no other stack has to be applied first.
4. Confirm the bucket policy: a read by any role other than the operator and break-glass roles is denied, and an upload that names a key other than the central CMK is denied.
5. Build and push the image to the ECR URL this directory outputs. Record the digest and set `sanitize_image_digest` (`sha256:...`) on the task definition. The Dockerfile does not pin a digest.
6. An operator assumes the operator role and runs the first probe. Prod Aurora is not modified.

The container receives non-secret names only: `SANITIZE_PEPPER_SECRET_ID`, `SANITIZE_AUDIT_LOG_GROUP`, `SANITIZE_DISTRIBUTION_BUCKET`, `SANITIZE_CLONE_SECURITY_GROUP_ID`, `SANITIZE_SOURCE_CLUSTER_ID`, `SANITIZE_DB_SUBNET_GROUP`, and `SANITIZE_CENTRAL_CMK_ARN`. `SANITIZE_SOURCE_CLUSTER_ID` is `quiver-prod-aurora`. The job refuses any other value.

The clone is one `db.r6g.large` writer. The CLI sets that class. This Terraform does not create the clone.
