# Pepper secret. Not the central CMK. Terraform does not write the pepper
# value. Created on the second apply, after pepper_kms_key_arn is set.
# The resource policy denies GetSecretValue unless the caller is the job role.

resource "aws_secretsmanager_secret" "pepper" {
  count                   = var.pepper_kms_key_arn == "" ? 0 : 1
  name                    = local.pepper_secret_name
  description             = "Sanitize pepper. Value is written out of band after apply. Job role only."
  kms_key_id              = var.pepper_kms_key_arn
  recovery_window_in_days = 30

  tags = {
    Name = local.pepper_secret_name
  }
}

data "aws_iam_policy_document" "pepper_secret" {
  count = length(aws_secretsmanager_secret.pepper)

  statement {
    sid    = "DenyNotJobRole"
    effect = "Deny"

    principals {
      type        = "AWS"
      identifiers = ["*"]
    }

    actions   = ["secretsmanager:GetSecretValue"]
    resources = [aws_secretsmanager_secret.pepper[0].arn]

    condition {
      test     = "ArnNotEquals"
      variable = "aws:PrincipalArn"
      values   = [aws_iam_role.job.arn]
    }
  }
}

resource "aws_secretsmanager_secret_policy" "pepper" {
  count      = length(aws_secretsmanager_secret.pepper)
  secret_arn = aws_secretsmanager_secret.pepper[0].arn
  policy     = data.aws_iam_policy_document.pepper_secret[0].json
}
