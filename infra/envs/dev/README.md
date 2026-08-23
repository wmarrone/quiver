# infra/envs/dev

Minimal composition for local development: provisions only the **operational documents S3 bucket** in **AA-HIPAA-Production (`419022575367`) `us-east-2`**. No VPC, ECS, Cognito, or DNS — those stay local.

There is no CI/OIDC role for this env. Apply via developer SSO only.

## What this composition stands up

- S3 bucket `quiver-dev-documents-419022575367` — versioned, SSE-KMS (central CMK), TLS-only, CORS for `http://localhost:3001` and `http://localhost:5173`.

See [`docs/operational-documents-storage.md`](../../../docs/operational-documents-storage.md) for posture and local-dev wiring.

## Prerequisites

1. Terraform ≥ 1.10.
2. AWS CLI v2 with **two** IAM Identity Center profiles:
   - One for AA-HIPAA-Production (creates the bucket).
   - One for Management (reads/writes the state bucket during `terraform init`).
3. Both SSO sessions active.
4. `infra/bootstrap/` already applied (state bucket exists).
5. Developer SSO permission set grants scoped `s3:PutObject` / `GetObject` / `DeleteObject` / `ListBucket` plus `kms:Decrypt` / `GenerateDataKey` on this bucket (managed out-of-band in IAM Identity Center).

## First apply

```bash
cd infra/envs/dev

cp terraform.tfvars.example terraform.tfvars
$EDITOR terraform.tfvars

# Init talks to the state bucket (Management).
export AWS_PROFILE=<management-sso>
aws sso login --profile "$AWS_PROFILE"
terraform init -backend-config=backend.hcl

# Provider uses hipaa_aws_profile from terraform.tfvars for the bucket.
aws sso login --profile <hipaa-prod-sso>

terraform plan
terraform apply
```

## Outputs

| Output                  | Use                                               |
| ----------------------- | ------------------------------------------------- |
| `documents_bucket_name` | Set as `DOCUMENTS_BUCKET_NAME` in `apps/api/.env` |

Also set in `apps/api/.env` (from the app-fields key output):

```bash
# Key ARN only — never an alias ARN (IAM ignores aliases). Paste from:
#   cd infra/security-audit && terraform output -raw app_fields_test_key_arn
APP_FIELDS_KMS_KEY_ARN=arn:aws:kms:us-east-2:828078129782:key/<app-fields-test-key-id>
```

Required for every encrypted column — IWMS external-credential passwords, EHR bearer tokens, and auth-domain OIDC client secrets. Point local dev at the **test** app-fields key ARN, never a production key and never an alias ARN. `SECRETS_MANAGER_KMS_KEY_ARN` is retired: no request path creates a Secrets Manager entry any more.

```bash
terraform output -raw documents_bucket_name
# → quiver-dev-documents-419022575367
```
