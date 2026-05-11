# modules/ses_identity

Verifies an SES domain identity and publishes DKIM + MAIL FROM DNS records into
a Route53 hosted zone (cross-account via the `aws.management` provider alias).

## What it builds

- `aws_ses_domain_identity` — registers the domain with SES in the workload
  region (us-east-2, HIPAA-compliant).
- `aws_ses_domain_identity_verification` — blocks until the verification TXT
  propagates. **First-apply may pause for a few minutes.**
- `aws_ses_domain_dkim` + 3 Route53 CNAME records — enables DKIM signing.
- `aws_ses_domain_mail_from` + Route53 MX + SPF TXT — routes bounces through
  `bounce.<domain>` for clean SPF alignment.

All Route53 records are published in the Management-account hosted zone via the
`aws.management` provider alias.

## Inputs

| Variable              | Default   | Notes                                             |
| --------------------- | --------- | ------------------------------------------------- |
| `domain`              | —         | Email domain to verify (e.g. `arwaud.com`)        |
| `route53_zone_id`     | —         | Zone ID from `data.aws_route53_zone.mgmt.zone_id` |
| `from_local_part`     | `noreply` | Local part of the From address                    |
| `mail_from_subdomain` | `bounce`  | Subdomain for MAIL FROM SPF alignment             |
| `record_ttl`          | `300`     | DNS TTL in seconds                                |

## Outputs

| Output             | Description                                                |
| ------------------ | ---------------------------------------------------------- |
| `identity_arn`     | SES identity ARN — pass to `cognito.otp_ses_identity_arn`  |
| `from_address`     | Full From address — pass to `cognito.otp_ses_from_address` |
| `mail_from_domain` | MAIL FROM subdomain (for SPF debugging)                    |

## Provider aliases required

```hcl
module "ses_identity" {
  source  = "../../modules/ses_identity"
  providers = {
    aws            = aws
    aws.management = aws.management
  }
  domain          = local.zone_name
  route53_zone_id = data.aws_route53_zone.mgmt.zone_id
}
```

## HIPAA notes

- SES domain identity is created in the workload account (`us-east-2`). Per the
  workspace HIPAA rule, only `us-east-2` or `us-west-2` are permitted for HIPAA
  workloads.
- DKIM signing and MAIL FROM SPF alignment are required for reliable email
  delivery and phishing-risk reduction.
- No `Resource: *` IAM policies are created by this module.
