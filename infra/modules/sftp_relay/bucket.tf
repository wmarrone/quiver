data "aws_caller_identity" "current" {}

locals {
  bucket_name = "${var.name_prefix}-file-relay-${data.aws_caller_identity.current.account_id}"
}

resource "aws_s3_bucket" "relay" {
  bucket        = local.bucket_name
  force_destroy = false

  tags = {
    Name = local.bucket_name
  }
}

resource "aws_s3_bucket_public_access_block" "relay" {
  bucket = aws_s3_bucket.relay.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "relay" {
  bucket = aws_s3_bucket.relay.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "relay" {
  bucket = aws_s3_bucket.relay.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = var.kms_key_arn
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "relay" {
  bucket = aws_s3_bucket.relay.id

  rule {
    id     = "expire-relay-objects"
    status = "Enabled"

    filter {}

    expiration {
      days = var.object_retention_days
    }

    noncurrent_version_expiration {
      noncurrent_days = var.object_retention_days
    }

    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }

  rule {
    id     = "cleanup-delete-markers"
    status = "Enabled"

    filter {}

    expiration {
      expired_object_delete_marker = true
    }
  }
}

resource "aws_s3_bucket_notification" "relay" {
  count = var.enable_eventbridge_notifications ? 1 : 0

  bucket      = aws_s3_bucket.relay.id
  eventbridge = true
}

data "aws_iam_policy_document" "relay_bucket" {
  statement {
    sid    = "DenyUnencryptedTransport"
    effect = "Deny"

    principals {
      type        = "AWS"
      identifiers = ["*"]
    }

    actions   = ["s3:*"]
    resources = [aws_s3_bucket.relay.arn, "${aws_s3_bucket.relay.arn}/*"]

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "relay" {
  bucket = aws_s3_bucket.relay.id
  policy = data.aws_iam_policy_document.relay_bucket.json
}
