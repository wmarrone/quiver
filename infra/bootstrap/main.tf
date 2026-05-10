# State bucket for every downstream Terraform composition (envs/test, envs/prod, ...).
#
# Native S3 locking (use_lockfile = true, Terraform >= 1.10) means we do NOT
# provision a DynamoDB lock table here. The bucket itself is the lock store.
#
# Cross-account read/write for the GitHub Actions deploy roles (which live in
# AA-HIPAA-Production) is wired in via the cross_account_principal_arns variable
# below. On first apply that list is empty (the roles don't exist yet); after
# the workload envs have been created, re-apply bootstrap with the role ARNs
# populated so the bucket policy combines the Deny defenses with scoped Allows.

resource "aws_s3_bucket" "tfstate" {
  bucket = var.bucket_name
}

resource "aws_s3_bucket_ownership_controls" "tfstate" {
  bucket = aws_s3_bucket.tfstate.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_versioning" "tfstate" {
  bucket = aws_s3_bucket.tfstate.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "tfstate" {
  bucket = aws_s3_bucket.tfstate.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = var.central_cmk_arn
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_public_access_block" "tfstate" {
  bucket = aws_s3_bucket.tfstate.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_lifecycle_configuration" "tfstate" {
  bucket = aws_s3_bucket.tfstate.id

  rule {
    id     = "expire-noncurrent-versions"
    status = "Enabled"

    filter {}

    noncurrent_version_expiration {
      noncurrent_days = var.noncurrent_version_retention_days
    }

    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }

  depends_on = [aws_s3_bucket_versioning.tfstate]
}

data "aws_iam_policy_document" "tfstate" {
  statement {
    sid    = "DenyInsecureTransport"
    effect = "Deny"

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    actions = ["s3:*"]
    resources = [
      aws_s3_bucket.tfstate.arn,
      "${aws_s3_bucket.tfstate.arn}/*",
    ]

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }

  statement {
    sid    = "DenyUnencryptedObjectUploads"
    effect = "Deny"

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.tfstate.arn}/*"]

    condition {
      test     = "StringNotEquals"
      variable = "s3:x-amz-server-side-encryption"
      values   = ["aws:kms"]
    }
  }

  statement {
    sid    = "DenyWrongKmsKey"
    effect = "Deny"

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.tfstate.arn}/*"]

    condition {
      test     = "StringNotEqualsIfExists"
      variable = "s3:x-amz-server-side-encryption-aws-kms-key-id"
      values   = [var.central_cmk_arn]
    }
  }

  # Cross-account access for principals (typically GitHub Actions roles in
  # HIPAA-Production). Bucket-level + object-level statements split because
  # ListBucket/GetBucketLocation operate on the bucket ARN while object actions
  # operate on bucket/*. Per-env prefix scoping is enforced by each role's
  # own inline IAM policy, not here.
  dynamic "statement" {
    for_each = length(var.cross_account_principal_arns) > 0 ? [1] : []

    content {
      sid    = "AllowCrossAccountListAndLocate"
      effect = "Allow"

      principals {
        type        = "AWS"
        identifiers = var.cross_account_principal_arns
      }

      actions   = ["s3:ListBucket", "s3:GetBucketLocation"]
      resources = [aws_s3_bucket.tfstate.arn]
    }
  }

  dynamic "statement" {
    for_each = length(var.cross_account_principal_arns) > 0 ? [1] : []

    content {
      sid    = "AllowCrossAccountStateObjects"
      effect = "Allow"

      principals {
        type        = "AWS"
        identifiers = var.cross_account_principal_arns
      }

      actions = [
        "s3:GetObject",
        "s3:GetObjectVersion",
        "s3:PutObject",
        "s3:DeleteObject",
        "s3:DeleteObjectVersion",
      ]
      resources = ["${aws_s3_bucket.tfstate.arn}/*"]
    }
  }
}

resource "aws_s3_bucket_policy" "tfstate" {
  bucket = aws_s3_bucket.tfstate.id
  policy = data.aws_iam_policy_document.tfstate.json

  depends_on = [aws_s3_bucket_public_access_block.tfstate]
}
