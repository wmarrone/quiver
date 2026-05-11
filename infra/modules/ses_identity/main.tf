# SES domain identity with DKIM and MAIL FROM.
#
# All SES resources live in the workload account (default `aws` provider,
# us-east-2 — HIPAA region).  DNS records are published into the
# Management-account Route53 zone via the `aws.management` alias, which
# the env composition passes in through `providers = { ... }`.
#
# First-apply note: `aws_ses_domain_identity_verification` blocks until the
# verification TXT propagates — allow a few minutes for DNS.

# ---------------------------------------------------------------------------
# Domain identity
# ---------------------------------------------------------------------------

resource "aws_ses_domain_identity" "this" {
  domain = var.domain
}

resource "aws_route53_record" "ses_verification" {
  provider = aws.management

  zone_id = var.route53_zone_id
  name    = "_amazonses.${var.domain}"
  type    = "TXT"
  ttl     = var.record_ttl
  records = [aws_ses_domain_identity.this.verification_token]
}

resource "aws_ses_domain_identity_verification" "this" {
  domain = aws_ses_domain_identity.this.domain

  depends_on = [aws_route53_record.ses_verification]
}

# ---------------------------------------------------------------------------
# DKIM — 3 CNAME records published into Management Route53.
# ---------------------------------------------------------------------------

resource "aws_ses_domain_dkim" "this" {
  domain = aws_ses_domain_identity.this.domain
}

resource "aws_route53_record" "dkim" {
  provider = aws.management

  count = 3

  zone_id = var.route53_zone_id
  name    = "${aws_ses_domain_dkim.this.dkim_tokens[count.index]}._domainkey.${var.domain}"
  type    = "CNAME"
  ttl     = var.record_ttl
  records = ["${aws_ses_domain_dkim.this.dkim_tokens[count.index]}.dkim.amazonses.com"]
}

# ---------------------------------------------------------------------------
# MAIL FROM — SPF alignment via a dedicated subdomain.
# Required records:
#   MX  bounce.<domain>  → feedback-smtp.<region>.amazonses.com (priority 10)
#   TXT bounce.<domain>  → "v=spf1 include:amazonses.com ~all"
# ---------------------------------------------------------------------------

data "aws_region" "current" {}

resource "aws_ses_domain_mail_from" "this" {
  domain           = aws_ses_domain_identity.this.domain
  mail_from_domain = "${var.mail_from_subdomain}.${var.domain}"
}

resource "aws_route53_record" "mail_from_mx" {
  provider = aws.management

  zone_id = var.route53_zone_id
  name    = aws_ses_domain_mail_from.this.mail_from_domain
  type    = "MX"
  ttl     = var.record_ttl
  records = ["10 feedback-smtp.${data.aws_region.current.name}.amazonses.com"]
}

resource "aws_route53_record" "mail_from_spf" {
  provider = aws.management

  zone_id = var.route53_zone_id
  name    = aws_ses_domain_mail_from.this.mail_from_domain
  type    = "TXT"
  ttl     = var.record_ttl
  records = ["v=spf1 include:amazonses.com ~all"]
}
