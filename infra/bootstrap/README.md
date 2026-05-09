# infra/bootstrap

One-shot Terraform that provisions the S3 state bucket every other env will store its Terraform state in.

This is one of two pieces of Quiver Terraform whose state lives **locally** (`terraform.tfstate*` in this directory, gitignored). The other is `infra/security-audit/`, which manages the central CMK's key policy in `828078129782`. Both stay on local state to avoid the chicken-and-egg with the very state bucket this composition creates. Everything downstream uses this bucket as its remote state store with `use_lockfile = true` (S3-native locking, Terraform ≥ 1.10) — no DynamoDB lock table.

## What it creates

A single S3 bucket in the **Management account (`183992491952`) `us-east-2`**:

- Name: `quiver-tfstate-mgmt-us-east-2`
- KMS-encrypted with the central CMK in Security-Audit (`arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b`), bucket-key enabled to keep KMS API costs sane
- Versioning on; non-current versions expire after 90 days
- All four public-access blocks on
- `BucketOwnerEnforced` (ACLs disabled)
- Bucket policy denies non-TLS access, plain `PutObject` without `aws:kms`, and `PutObject` with the wrong KMS key

Cross-account access for the GitHub Actions roles (`github-actions-pr-plan`, `github-actions-deploy-test`, `github-actions-deploy-prod` — all in AA-HIPAA-Production `419022575367`) is **not** managed here. Those Allow statements are added later by `infra/modules/iam_oidc_github` once those roles exist; until then the bucket is reachable only from Management-account principals.

Cross-account use of the **central CMK** (which encrypts everything written to this bucket) is similarly out of scope here. That's owned by `infra/security-audit/`, which has to be applied **after** `infra/bootstrap/` and **before** any downstream env's first `terraform plan`/`apply` against this bucket — otherwise state-lock writes get a `kms:GenerateDataKey` AccessDenied.

## Prerequisites

- Terraform ≥ 1.10
- AWS CLI v2 with an IAM Identity Center session for a **Management-account** profile whose permission set can manage S3 buckets and bucket policies in `us-east-2`
- The central CMK in Security-Audit (already exists; its key policy already supports cross-account use)

## Apply

```bash
cd infra/bootstrap

# Pick whichever Management-account SSO profile you have configured in ~/.aws/config
export AWS_PROFILE=<management-sso-profile>
aws sso login --profile "$AWS_PROFILE"

terraform init
terraform plan
terraform apply
```

The provider is locked to `allowed_account_ids = ["183992491952"]`, so Terraform will refuse to apply if you accidentally hand it a session for any other account.

## After apply

Copy the `backend_hcl_snippet` output into each `infra/envs/<env>/backend.hcl` (replacing `<env>`):

```bash
terraform output -raw backend_hcl_snippet
```

That snippet plus `terraform init -backend-config=backend.hcl` is all every downstream env needs to wire itself to this bucket.

## Updating later

You should rarely need to touch this. If you do (e.g. tighter lifecycle rules), retrieve a copy of the local `terraform.tfstate` from whoever last applied it and drop it next to these files before planning. If the state file is genuinely lost, `terraform import` the bucket and its sub-resources back in — every name is deterministic and lives in `variables.tf`.

## Why local state and not remote?

Chicken-and-egg: this module creates the bucket that remote state would live in. Once it exists every other Quiver env uses it, and `bootstrap/` becomes inert.
