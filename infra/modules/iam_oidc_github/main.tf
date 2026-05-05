# Singleton: ONE OIDC provider per AWS account. Invoke this module from exactly
# one composition per account (e.g. envs/test for HIPAA-Production). Other
# compositions in the same account look the provider up via data source instead
# of re-declaring it.
#
# Audience is the AWS-fixed value `sts.amazonaws.com` (configured per role's
# trust policy via the `aud` condition; the provider itself just lists the
# expected audiences).

resource "aws_iam_openid_connect_provider" "github" {
  url             = "https://token.actions.githubusercontent.com"
  client_id_list  = ["sts.amazonaws.com"]
  thumbprint_list = var.thumbprint_list

  lifecycle {
    # Thumbprints can rotate when GitHub renews intermediates. AWS's own
    # validation no longer depends on them, so don't churn the resource.
    ignore_changes = [thumbprint_list]
  }
}
