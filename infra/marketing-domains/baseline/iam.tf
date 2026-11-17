# Domain Daddy's identity (QVR-169 R10, R11).
#
# - No login profile (no console password).
# - Not in any group; permissions come only from the two attachments below.
# - No aws_iam_access_key here. Mark creates the single key in the console so
#   the secret never lands in Terraform state.
resource "aws_iam_user" "domain_daddy" {
  name = var.bot_user_name
  path = "/bots/"

  # The console turns the access key description into a user tag (key ID and
  # label, never the secret). Leave that tag alone instead of deleting it.
  lifecycle {
    ignore_changes = [tags]
  }
}

resource "aws_iam_user_policy" "domain_daddy_route53" {
  name   = "domain-daddy-route53"
  user   = aws_iam_user.domain_daddy.name
  policy = file("${path.module}/domain-daddy-policy.json")
}

resource "aws_iam_user_policy_attachment" "billing_read" {
  user       = aws_iam_user.domain_daddy.name
  policy_arn = "arn:aws:iam::aws:policy/AWSBillingReadOnlyAccess"
}
