# infra/security-audit

One-shot Terraform that owns the **key policy** on the central CMK in **AA-Security-Audit (`828078129782`) `us-east-2`** (`arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b`). This composition does **not** create the key — that already exists. It manages the cross-account grants every other Quiver Terraform composition depends on.

State lives **locally** (`terraform.tfstate*` here, gitignored). Same chicken-and-egg reasoning as `infra/bootstrap/`: the only S3 bucket we'd want to keep state in is encrypted with the very key whose policy this composition manages, so we keep state local and treat the AWS API as the source of truth.

## What this manages

The key policy on the central CMK, with seven statements:

| Sid                                             | Principal                                | Purpose                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Enable IAM User Permissions`                   | `828078129782:root`                      | Lets Security-Audit IAM administer the key. Mandatory — losing this locks the key.                                                                                                                                                                                                         |
| `Allow CloudTrail Service`                      | `cloudtrail.amazonaws.com`               | Org-wide CloudTrail trail encrypts log files with this key.                                                                                                                                                                                                                                |
| `Allow Cross Account Management Access`         | `183992491952:root`                      | `kms:DescribeKey` + `kms:CreateGrant`, the original console-rolled cross-account stub.                                                                                                                                                                                                     |
| `AllowMgmtForTerraformStateS3`                  | `183992491952:root`                      | `kms:GenerateDataKey*` / `Decrypt` / etc. scoped via `kms:ViaService=s3.us-east-2.amazonaws.com`. Needed for `s3://quiver-tfstate-mgmt-us-east-2` Terraform state encryption.                                                                                                              |
| `AllowHipaaProdWorkloads`                       | `419022575367:root`                      | Same encrypt/decrypt actions plus `kms:CreateGrant`, scoped via `kms:ViaService` to S3, RDS, Secrets Manager, CloudWatch Logs, SNS, SQS, ECR. Needed for every workload resource the test and prod envs encrypt with the central CMK from a user/role identity.                            |
| `AllowCloudWatchLogsEncryptForWorkloadAccounts` | `logs.us-east-2.amazonaws.com` (service) | Lets the CloudWatch Logs service itself encrypt log events with this key. Distinct from the user-side grant above because PutLogEvents runs as the service principal, not the log-group creator. Scoped via `kms:EncryptionContext:aws:logs:arn` to log groups in HIPAA-Prod + Management. |
| `AllowSnsEncryptForWorkloadAccounts`            | `sns.amazonaws.com` (service)            | Same idea for SNS topic server-side encryption: SNS publishes/decrypts as its own service principal. Scoped via `aws:SourceAccount` to topics in HIPAA-Prod + Management.                                                                                                                  |

## Prerequisites

- Terraform ≥ 1.10.
- AWS CLI v2.
- An IAM Identity Center profile in `~/.aws/config` whose permission set in **AA-Security-Audit** includes `kms:GetKeyPolicy` and `kms:PutKeyPolicy` on this key (`Full-Admin-Access` is plenty).

Example block to append to `~/.aws/config`:

```ini
[profile aa-security-audit]
sso_start_url  = https://arrowaudiology.awsapps.com/start
sso_region     = us-east-2
sso_account_id = 828078129782
sso_role_name  = Full-Admin-Access
region         = us-east-2
output         = json
```

## Apply

```bash
cd infra/security-audit

cp terraform.tfvars.example terraform.tfvars
$EDITOR terraform.tfvars   # set audit_aws_profile

aws sso login --profile aa-security-audit

terraform init
terraform plan
terraform apply
```

Apply takes ~2 seconds (a single `aws_kms_key_policy` PUT). Confirm afterward:

```bash
aws kms get-key-policy \
  --profile aa-security-audit \
  --region us-east-2 \
  --key-id arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b \
  --policy-name default \
  --query Policy --output text | jq '.Statement | length'
# → 7
```

## App-fields CMKs (ADR-0005)

This composition also creates the **per-environment app-fields keys** used for direct `kms:Encrypt` / `kms:Decrypt` of org-scoped database columns (external credentials, EHR bearer tokens, auth-domain OIDC client secrets). See [docs/adr/0005-application-field-encryption.md](../../docs/adr/0005-application-field-encryption.md).

| Resource                                                       | Purpose                                                                             |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `aws_kms_key.app_fields_test` + `alias/quiver-app-fields-test` | Test / local. API task role + named developer SSO roles.                            |
| `aws_kms_key.app_fields_prod` + `alias/quiver-app-fields-prod` | Prod. API task role only — no developer, no auditor.                                |

Both keys require encryption context keys `env`, `purpose`, and `subject` (Null + ForAllValues). Purpose values are **not** enumerated in the key policy so adding a field (e.g. staff SSN) needs no Terraform.

Unlike the central CMK, these keys grant **no** `:root` delegation to HIPAA-Production. Every caller is named in the key policy by role ARN, so an IAM grant in the workload account is necessary but never sufficient. Two consequences:

- A new caller means editing this file, and the role has to exist before you apply — KMS rejects a key policy naming a principal that does not exist yet.
- Renaming or recreating a task role silently breaks encryption until the statement here is updated.

### Local development

Without a developer principal on the **test** key, local create/reveal fails with AccessDenied. After naming the Identity Center role:

1. Look up the HIPAA-Prod SSO role ARN (e.g. `AWSReservedSSO_QuiverLocalDev_*`).
2. Set `app_fields_test_developer_role_arns` in `terraform.tfvars` (see `terraform.tfvars.example`).
3. `terraform apply` here.
4. Grant the same role `kms:Encrypt` / `kms:Decrypt` / `kms:DescribeKey` on that key ARN in the Identity Center permission set (out of band — same pattern as the documents bucket).
5. Point local `APP_FIELDS_KMS_KEY_ARN` at `terraform output -raw app_fields_test_key_arn` — the **key ARN**, never the alias.

Never add developer or auditor principals to the prod app-fields key.

After apply, wire the key ARNs into the env compositions:

```bash
terraform output -raw app_fields_test_key_arn
# → paste into infra/envs/test/main.tf as local.app_fields_kms_key_arn

terraform output -raw app_fields_prod_key_arn
# → paste into infra/envs/prod/main.tf as local.app_fields_kms_key_arn
```

## Why this is safe to apply

`aws_kms_key_policy` is a full-policy replace, not a merge. The Terraform document above includes the `Enable IAM User Permissions` statement verbatim, which is what AWS uses to decide whether a key policy is recoverable; without it the API rejects the put with a lockout warning. We do **not** set `bypass_policy_lockout_safety_check`, so if a future edit accidentally drops the admin grant, the apply fails before any damage is done.

The new cross-account statements use `Principal: <account>:root` plus a `kms:ViaService` condition. The `:root` form delegates the actions to IAM in the foreign account — it does NOT mean the root user. The actual principal still has to be granted these actions in its own IAM (Identity Center permission sets, ECS task roles, etc.). The `kms:ViaService` condition prevents the foreign account from using the key for anything outside the listed services, which is what limits blast radius.

## Drift / re-apply

This composition now owns the policy. Don't edit it in the AWS console — `terraform apply` here will overwrite console changes on the next run. If you need to add a service to the workload via-service list, update `local.via_service_workload_list` in `main.tf` and apply.

## Why local state and not remote?

Same answer as `infra/bootstrap/`: the only encrypted state bucket is `s3://quiver-tfstate-mgmt-us-east-2`, which depends on the very key policy this composition manages. Storing state there would create a circular dependency at recovery time. Local state, gitignored, with the AWS-side policy as the source of truth.

## Order with respect to the other compositions

```
infra/bootstrap/         (runs first; creates the state bucket; doesn't write KMS-encrypted objects)
infra/security-audit/    (runs second; this composition; grants Mgmt + HIPAA-Prod workload use of the CMK)
infra/envs/test/         (runs third; first plan/apply needs the state lock, which needs this composition)
infra/envs/prod/         (eventually; same story)
```
