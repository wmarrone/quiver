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
}

resource "aws_s3_bucket_policy" "distribution" {
  bucket = aws_s3_bucket.distribution.id
  policy = data.aws_iam_policy_document.distribution.json

  depends_on = [aws_s3_bucket_public_access_block.distribution]
}
