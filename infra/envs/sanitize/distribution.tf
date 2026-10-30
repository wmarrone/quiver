# Pack bucket. SSE-KMS with the central CMK (R8.2). Objects expire after
# 14 days. Block Public Access is on. TLS is required.

resource "aws_s3_bucket" "distribution" {
  bucket        = local.distribution_bucket
  force_destroy = false

  tags = {
    Name = local.distribution_bucket
  }
}

resource "aws_s3_bucket_public_access_block" "distribution" {
  bucket = aws_s3_bucket.distribution.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "distribution" {
  bucket = aws_s3_bucket.distribution.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = local.central_cmk_arn
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "distribution" {
  bucket = aws_s3_bucket.distribution.id

  rule {
    id     = "expire-packs"
    status = "Enabled"

    filter {}

    expiration {
      days = 14
    }

    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }
}

data "aws_iam_policy_document" "distribution" {
  statement {
    sid    = "DenyUnencryptedTransport"
    effect = "Deny"

    principals {
      type        = "AWS"
      identifiers = ["*"]
    }

    actions = ["s3:*"]
    resources = [
      aws_s3_bucket.distribution.arn,
      "${aws_s3_bucket.distribution.arn}/*",
    ]

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }

  # Only the operator role and the break-glass roles read a pack. The task
  # role only puts, so it is not on this list and holds no s3:GetObject.
  statement {
    sid    = "DenyGetObjectExceptOperator"
    effect = "Deny"

    principals {
      type        = "AWS"
      identifiers = ["*"]
    }

    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.distribution.arn}/*"]

    condition {
      test     = "StringNotLike"
      variable = "aws:PrincipalArn"
      values   = concat([aws_iam_role.operator.arn], var.break_glass_role_arns)
    }
  }

  # An upload that names a key must name the central CMK. An upload that names
  # none takes the bucket default, which is the central CMK.
  statement {
    sid    = "DenyPutWithOtherKey"
    effect = "Deny"

    principals {
      type        = "AWS"
      identifiers = ["*"]
    }

    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.distribution.arn}/*"]

    condition {
      test     = "Null"
      variable = "s3:x-amz-server-side-encryption-aws-kms-key-id"
      values   = ["false"]
    }

    condition {
      test     = "StringNotEquals"
      variable = "s3:x-amz-server-side-encryption-aws-kms-key-id"
      values   = [local.central_cmk_arn]
    }
  }

  # An upload that names a server-side encryption type must name aws:kms. The
  # IfExists form leaves an upload that names none to the bucket default, which
  # is SSE-KMS with the central CMK. This blocks an explicit AES256 (SSE-S3).
  statement {
    sid    = "DenyPutNotKms"
    effect = "Deny"

    principals {
      type        = "AWS"
      identifiers = ["*"]
    }

    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.distribution.arn}/*"]

    condition {
      test     = "StringNotEqualsIfExists"
      variable = "s3:x-amz-server-side-encryption"
      values   = ["aws:kms"]
    }
  }
}

resource "aws_s3_bucket_policy" "distribution" {
  bucket = aws_s3_bucket.distribution.id
  policy = data.aws_iam_policy_document.distribution.json

  depends_on = [aws_s3_bucket_public_access_block.distribution]
}
