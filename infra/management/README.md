# infra/management

Reference artifacts for things owned in the **Management account (`183992491952`)** that aren't yet codified as Terraform. Treat the JSON files here as the source of truth for what was applied; commit a new file here every time we touch one of these out-of-band.

## Service Control Policies

### `scp-hipaa-region-lock.json` — `p-onxy1gtd`, attached to AA-HIPAA-Production (`419022575367`)

The HIPAA region lock SCP. Two Deny statements:

1. `DenyUsWest1ForHIPAA` — flat block on us-west-1 (we never plan to deploy there).
2. `DenyUsEast1ForHIPAAExceptGlobalServiceCarveOuts` — block on us-east-1 with `NotAction` carve-outs for `iam:*`, `organizations:*`, `route53:*`, `support:*`, `cloudfront:*`, `acm:*`, and `kms:*`. CloudFront is global (its API endpoint resolves to us-east-1) and CloudFront viewer certs must live in us-east-1 — the `cloudfront:*` and `acm:*` carve-outs make `infra/envs/test/cloudfront_web` and the `aws_acm_certificate.web` cert in `infra/envs/test/acm.tf` work. The `kms:*` carve-out is required because ACM internally calls `kms:DescribeKey` against the AWS-managed `aws/acm` key in us-east-1 when issuing a cert; without it `aws_acm_certificate.web` fails at the KMS step even though the ACM call itself was permitted.

us-east-2 (primary) and us-west-2 (DR posture) are not in either Deny region list, so they're unaffected.

#### How this was applied

```bash
aws organizations update-policy \
  --profile aa-management \
  --policy-id p-onxy1gtd \
  --content "$(cat infra/management/scp-hipaa-region-lock.json)"
```

#### Verifying

```bash
aws organizations describe-policy \
  --profile aa-management \
  --policy-id p-onxy1gtd \
  --query 'Policy.Content' --output text | jq .
```

## Future: codify in Terraform

Bring this folder under Terraform when we have more than two artifacts to manage. Likely shape:

```
infra/management/
  README.md
  scp-hipaa-region-lock.json   <- kept as the canonical policy text
  main.tf                      <- aws_organizations_policy + aws_organizations_policy_attachment
  providers.tf                 <- single provider, locked to 183992491952
  versions.tf                  <- local state (state is small and recovery is trivial)
```

Until then, every change goes through `aws organizations update-policy` and a matching commit of the JSON here.
