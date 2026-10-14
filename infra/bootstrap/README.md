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

Cross-account access for the GitHub Actions deploy roles (`github-actions-deploy-test`, `github-actions-deploy-prod` — both in AA-HIPAA-Production `419022575367`) is wired in via the `cross_account_principal_arns` variable. On first apply that list is empty (the roles don't exist yet, since they're created by `infra/envs/*/iam_github.tf`); after the workload envs have been stood up, **re-apply this bootstrap** with the role ARNs populated. Per-environment scoping (`envs/test/*` vs `envs/prod/*`) is enforced by each role's own inline IAM policy via `s3:prefix` conditions; the bucket policy stays permissive at the bucket level.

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

### Re-apply after workload envs exist (cross-account access)

Once `infra/envs/test/` (and later `infra/envs/prod/`) has been applied and the
GitHub Actions roles exist, re-apply this composition with two cross-account
inputs populated:

- `cross_account_principal_arns` — role ARNs that can read+write the **state
  bucket** in this account.
- `deploy_management_role_principals` — role ARNs that can assume the
  `quiver-deploy-management` IAM role this composition creates. That role
  carries scoped Route53 permissions and is what the deploy-test workflow
  uses to manipulate DNS records in the **arwaud.com** zone (which lives in
  Management) without each developer needing a second SSO profile.

```bash
terraform apply \
  -var 'cross_account_principal_arns=[
    "arn:aws:iam::419022575367:role/github-actions-deploy-test"
  ]' \
  -var 'deploy_management_role_principals=[
    "arn:aws:iam::419022575367:role/github-actions-deploy-test"
  ]'
```

After `github-actions-pr-plan` is destroyed, drop its ARN from your local bootstrap vars before the next bootstrap apply. S3 rejects a policy naming a deleted role (Invalid principal).

Without `cross_account_principal_arns`, `terraform init` from any
HIPAA-Production-side role fails with `403 HeadObject` against
`envs/<env>/terraform.tfstate` — the role's IAM policy alone cannot grant
access across an account boundary; the bucket policy must explicitly allow it
too.

Without `deploy_management_role_principals`, the `terraform apply` step in
the deploy-test workflow fails refresh of any `aws_route53_record` resource
because the `aws.management` provider's `assume_role` lookup can't find the
target role in Management.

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
