# Pepper secret. Encrypted with the central CMK like every other workload
# secret (R8.2). Terraform does not write the pepper value. The resource
# policy denies GetSecretValue unless the caller is the job role.

resource "aws_secretsmanager_secret" "pepper" {
  name                    = local.pepper_secret_name
  description             = "Sanitize pepper. Value is written out of band after apply. Job role only."
  kms_key_id              = local.central_cmk_arn
  recovery_window_in_days = 30

  tags = {
    Name = local.pepper_secret_name
  }
}

data "aws_iam_policy_document" "pepper_secret" {
  statement {
    sid    = "DenyNotJobRole"
    effect = "Deny"

    principals {
      type        = "AWS"
      identifiers = ["*"]
    }

    actions   = ["secretsmanager:GetSecretValue"]
    resources = [aws_secretsmanager_secret.pepper.arn]

    condition {
      test     = "ArnNotEquals"
      variable = "aws:PrincipalArn"
      values   = [aws_iam_role.job.arn]
    }
  }
}

resource "aws_secretsmanager_secret_policy" "pepper" {
  secret_arn = aws_secretsmanager_secret.pepper.arn
  policy     = data.aws_iam_policy_document.pepper_secret.json
}
