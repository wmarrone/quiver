# modules/cloudfront_web

S3 + CloudFront SPA host: KMS-encrypted versioned bucket, OAC-locked origin, externally-supplied ACM cert, and SPA-friendly 403/404 → `/index.html` rewrites.

## What it builds

- `aws_s3_bucket` `<name_prefix>-web-<account_id>` — public access fully blocked, versioning on, KMS-encrypted with the central CMK, lifecycle to expire non-current versions after 30d
- `aws_s3_bucket_policy` — only the CloudFront distribution may read; non-TLS access is denied
- `aws_cloudfront_origin_access_control` — modern OAC (replaces OAI), `sigv4` always-sign
- `aws_cloudfront_distribution`
  - `aliases = [var.app_domain]`, IPv6 + HTTP/2 on, `price_class = PriceClass_100`
  - Default cache behavior: `redirect-to-https`, AWS-managed CachingOptimized + CORS-S3Origin policies
  - Custom error responses 403, 404 → `/index.html` with 200 (SPA routing)
  - Viewer cert with `minimum_protocol_version = TLSv1.2_2021`, SNI-only

## Cert ownership lives in the composition

CloudFront viewer certs MUST live in `us-east-1`. Rather than provision the cert here (which races the distribution — CloudFront refuses an unvalidated cert and Terraform's graph won't wait), the module takes a fully-issued cert ARN as input. The composition owns the `aws_acm_certificate` (in its `aws.us_east_1` provider), the Route53 validation records (in whichever zone the domain lives), and the `aws_acm_certificate_validation` that gates the distribution's creation.

```hcl
resource "aws_acm_certificate" "web" {
  provider          = aws.us_east_1
  domain_name       = "app.arwaud.com"
  validation_method = "DNS"
}

resource "aws_route53_record" "web_cert_validation" {
  for_each = { for o in aws_acm_certificate.web.domain_validation_options : o.domain_name => o }
  provider = aws.management   # Route53 zone lives in Management
  zone_id  = data.aws_route53_zone.mgmt.zone_id
  name     = each.value.resource_record_name
  type     = each.value.resource_record_type
  records  = [each.value.resource_record_value]
  ttl      = 60
}

resource "aws_acm_certificate_validation" "web" {
  provider                = aws.us_east_1
  certificate_arn         = aws_acm_certificate.web.arn
  validation_record_fqdns = [for r in aws_route53_record.web_cert_validation : r.fqdn]
}

module "cloudfront_web" {
  source = "../../modules/cloudfront_web"

  name_prefix         = "quiver-test"
  app_domain          = "app.arwaud.com"
  kms_key_arn         = local.central_cmk
  acm_certificate_arn = aws_acm_certificate_validation.web.certificate_arn
}
```

## Inputs (highlights)

| Variable                   | Default                          | Notes                                                              |
| -------------------------- | -------------------------------- | ------------------------------------------------------------------ |
| `name_prefix`              | —                                | e.g. `quiver-test`                                                 |
| `app_domain`               | —                                | e.g. `app.arwaud.com` (no scheme)                                  |
| `kms_key_arn`              | —                                | Central CMK                                                        |
| `acm_certificate_arn`      | —                                | ISSUED cert ARN, must be in `us-east-1`                            |
| `bucket_name`              | `<name_prefix>-web-<account_id>` | Override only when account_id-suffix collides                      |
| `price_class`              | `PriceClass_100`                 | NA + EU                                                            |
| `default_root_object`      | `index.html`                     |                                                                    |
| `spa_routing_error_code`   | `[403, 404]`                     | Set `[]` for non-SPA static sites                                  |
| `default_ttl_seconds`      | `300`                            | Used by the AWS-managed CachingOptimized policy ID; informational  |
| `minimum_protocol_version` | `TLSv1.2_2021`                   |                                                                    |
| `log_bucket_domain_name`   | `null`                           | Pass an S3 bucket regional domain to enable CloudFront access logs |

## Outputs

`web_bucket_name`, `web_bucket_arn`, `distribution_id`, `distribution_arn`, `distribution_domain_name`, `distribution_hosted_zone_id`, `oac_id`.

`distribution_domain_name` + `distribution_hosted_zone_id` feed the composition's `aws_route53_record` for the `app.<domain>` A-alias.

## Cache invalidation contract

The deploy workflow (`deploy-test.yml`) runs `aws cloudfront create-invalidation --distribution-id <distribution_id> --paths '/*'` after `aws s3 sync` finishes. We don't try to be clever about partial invalidations — the SPA bundle is small and the deploy frequency is low.

## Conscious omissions (day-2)

- **CloudFront access logs to S3 by default** — off; turn on by setting `log_bucket_domain_name`. CloudFront's request log volume is significant, and the test env doesn't need it for audit yet.
- **WAFv2 web ACL on the distribution** — `aws_wafv2_web_acl_association` (us-east-1) attaches once we know what to block (rate-limit, bot, OWASP managed rules).
- **CloudFront Functions / Lambda@Edge** — not needed for SPA routing thanks to custom error responses; revisit if we add request rewriting (e.g. dropping a `Strict-Transport-Security` header, or HTML-injecting a feature flag).
- **Multiple origins (e.g. ALB origin for `/api/*`)** — the API has its own ALB + hostname (`api.<domain>`), so a single-origin CloudFront in front of S3 is the right shape. Adding the ALB as a second origin is a path-based-routing decision we can revisit if cookie domains become a pain point.
- **Origin Shield** — adds a regional caching layer; helps when the request rate justifies extra hops. Negligible benefit at test traffic.
- **Pre-warm / cache-policy customisation** — using AWS-managed CachingOptimized is good enough; replace with `aws_cloudfront_cache_policy` once we have measured a need.
- **Route53 records** — created by the composition (cross-account zone lives in Management). Module exposes everything the composition needs.
