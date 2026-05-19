# SES domain identity for the prod env (arrowaud.io).
#
# Verification TXT, DKIM CNAMEs, and MAIL FROM records are published into
# Management's arrowaud.io hosted zone via aws.management — the same cross-
# account path used by ACM certificate validation (see acm.tf).
#
# The `identity_arn` and `from_address` outputs feed directly into the cognito
# module (see cognito.tf) to enable email OTP.
#
# HIPAA: SES identity is created in us-east-2 (the workload region). The
# `aws_ses_domain_identity_verification` resource blocks the apply until the
# verification TXT propagates — allow a few minutes on first apply.
#
# SES production access: the support case opened for the test env (see plan
# §15.1) covers the entire HIPAA-Prod us-east-2 SES account, so no second
# case is needed for arrowaud.io. If the case has not yet been granted at
# first prod apply, every OTP send to an unverified recipient will hard-fail
# server-side — verify operator addresses via `aws ses verify-email-identity`
# in the interim.

module "ses_identity" {
  source = "../../modules/ses_identity"

  providers = {
    aws            = aws
    aws.management = aws.management
  }

  domain          = local.zone_name
  route53_zone_id = data.aws_route53_zone.mgmt.zone_id
  from_local_part = "noreply"
}
