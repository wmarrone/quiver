# Pepper CMK and audit CMK for the sanitize pipeline. Same account as the
# central CMK. Neither key grants the workload account root
# (arn:aws:iam::<hipaa prod>:root). Callers are named roles, and the role has
# to exist before this policy is applied or KMS rejects it. Apply
# infra/envs/sanitize far enough to create quiver-sanitize-task and
# quiver-sanitize-operator before this stack. See that env's README.
#
# R8.7 (engineering-standards register): the only actions without
# kms:ViaService are kms:DescribeKey, and apply-role kms:CreateGrant
# conditioned on kms:GrantIsForAWSResource. Data-use actions carry
# kms:ViaService (Secrets Manager for the pepper, DynamoDB for the audit key).

locals {
  sanitize_secretsmanager_via = "secretsmanager.${var.aws_region}.amazonaws.com"
  sanitize_dynamodb_via       = "dynamodb.${var.aws_region}.amazonaws.com"

  # Lockstep with infra/envs/sanitize role names.
  sanitize_job_role_arn      = "arn:aws:iam::${var.hipaa_prod_account_id}:role/quiver-sanitize-task"
  sanitize_operator_role_arn = "arn:aws:iam::${var.hipaa_prod_account_id}:role/quiver-sanitize-operator"
}

data "aws_iam_policy_document" "sanitize_pepper" {
  statement {
    sid    = "EnableIAMUserPermissions"
    effect = "Allow"
    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::${var.audit_account_id}:root"]
    }
    actions   = ["kms:*"]
    resources = ["*"]
  }

  statement {
    sid    = "JobRoleDecrypt"
    effect = "Allow"
    principals {
      type        = "AWS"
      identifiers = [local.sanitize_job_role_arn]
    }
    actions   = ["kms:Decrypt"]
    resources = ["*"]

    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = [local.sanitize_secretsmanager_via]
    }
  }

  # R8.7: DescribeKey is not conditioned on kms:ViaService.
  statement {
    sid    = "JobRoleDescribe"
    effect = "Allow"
    principals {
      type        = "AWS"
      identifiers = [local.sanitize_job_role_arn]
    }
    actions   = ["kms:DescribeKey"]
    resources = ["*"]
  }

  # CreateSecret validates the CMK with GenerateDataKey and Decrypt even when
  # the secret has no value yet. PutSecretValue uses GenerateDataKey, and
  # Decrypt when it compares an existing version. The job role only calls
  # GetSecretValue, so it keeps Decrypt alone.
  # https://docs.aws.amazon.com/secretsmanager/latest/userguide/security-encryption.html
  dynamic "statement" {
    for_each = length(var.sanitize_apply_role_arns) > 0 ? [1] : []
    content {
      sid    = "ApplyRolePepperData"
      effect = "Allow"
      principals {
        type        = "AWS"
        identifiers = var.sanitize_apply_role_arns
      }
      actions = [
        "kms:GenerateDataKey",
        "kms:Decrypt",
      ]
      resources = ["*"]

      condition {
        test     = "StringEquals"
        variable = "kms:ViaService"
        values   = [local.sanitize_secretsmanager_via]
      }
    }
  }

  dynamic "statement" {
    for_each = length(var.sanitize_apply_role_arns) > 0 ? [1] : []
    content {
      sid    = "ApplyRoleDescribe"
      effect = "Allow"
      principals {
        type        = "AWS"
        identifiers = var.sanitize_apply_role_arns
      }
      # R8.7: DescribeKey is not conditioned on kms:ViaService.
      actions   = ["kms:DescribeKey"]
      resources = ["*"]
    }
  }

  dynamic "statement" {
    for_each = length(var.sanitize_apply_role_arns) > 0 ? [1] : []
    content {
      sid    = "ApplyRoleCreateGrant"
      effect = "Allow"
      principals {
        type        = "AWS"
        identifiers = var.sanitize_apply_role_arns
      }
      actions   = ["kms:CreateGrant"]
      resources = ["*"]

      # R8.7: CreateGrant uses GrantIsForAWSResource, not kms:ViaService.
      condition {
        test     = "Bool"
        variable = "kms:GrantIsForAWSResource"
        values   = ["true"]
      }
    }
  }
}

data "aws_iam_policy_document" "sanitize_audit" {
  statement {
    sid    = "EnableIAMUserPermissions"
    effect = "Allow"
    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::${var.audit_account_id}:root"]
    }
    actions   = ["kms:*"]
    resources = ["*"]
  }

  statement {
    sid    = "JobRoleData"
    effect = "Allow"
    principals {
      type        = "AWS"
      identifiers = [local.sanitize_job_role_arn]
    }
    actions = [
      "kms:Decrypt",
      "kms:Encrypt",
      "kms:GenerateDataKey*",
      "kms:ReEncrypt*",
    ]
    resources = ["*"]

    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = [local.sanitize_dynamodb_via]
    }
  }

  # R8.7: DescribeKey is not conditioned on kms:ViaService.
  statement {
    sid    = "JobRoleDescribe"
    effect = "Allow"
    principals {
      type        = "AWS"
      identifiers = [local.sanitize_job_role_arn]
    }
    actions   = ["kms:DescribeKey"]
    resources = ["*"]
  }

  statement {
    sid    = "OperatorRoleData"
    effect = "Allow"
    principals {
      type        = "AWS"
      identifiers = [local.sanitize_operator_role_arn]
    }
    actions = [
      "kms:Encrypt",
      "kms:GenerateDataKey*",
      "kms:Decrypt",
    ]
    resources = ["*"]

    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = [local.sanitize_dynamodb_via]
    }
  }

  # R8.7: DescribeKey is not conditioned on kms:ViaService.
  statement {
    sid    = "OperatorRoleDescribe"
    effect = "Allow"
    principals {
      type        = "AWS"
      identifiers = [local.sanitize_operator_role_arn]
    }
    actions   = ["kms:DescribeKey"]
    resources = ["*"]
  }

  dynamic "statement" {
    for_each = length(var.sanitize_apply_role_arns) > 0 ? [1] : []
    content {
      sid    = "ApplyRoleDescribe"
      effect = "Allow"
      principals {
        type        = "AWS"
        identifiers = var.sanitize_apply_role_arns
      }
      # R8.7: DescribeKey is not conditioned on kms:ViaService.
      actions   = ["kms:DescribeKey"]
      resources = ["*"]
    }
  }

  dynamic "statement" {
    for_each = length(var.sanitize_apply_role_arns) > 0 ? [1] : []
    content {
      sid    = "ApplyRoleCreateGrant"
      effect = "Allow"
      principals {
        type        = "AWS"
        identifiers = var.sanitize_apply_role_arns
      }
      actions   = ["kms:CreateGrant"]
      resources = ["*"]

      # R8.7: CreateGrant uses GrantIsForAWSResource, not kms:ViaService.
      condition {
        test     = "Bool"
        variable = "kms:GrantIsForAWSResource"
        values   = ["true"]
      }
    }
  }
}

resource "aws_kms_key" "sanitize_pepper" {
  description              = "Quiver sanitize pepper. Secrets Manager Decrypt via the job role only."
  deletion_window_in_days  = 30
  enable_key_rotation      = true
  customer_master_key_spec = "SYMMETRIC_DEFAULT"
  policy                   = data.aws_iam_policy_document.sanitize_pepper.json

  tags = {
    Name    = "quiver-sanitize-pepper"
    project = "quiver"
    purpose = "sanitize-pepper"
  }

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_kms_alias" "sanitize_pepper" {
  name          = "alias/quiver-sanitize-pepper"
  target_key_id = aws_kms_key.sanitize_pepper.key_id
}

resource "aws_kms_key" "sanitize_audit" {
  description              = "Quiver sanitize audit and lock tables. DynamoDB use via named roles only."
  deletion_window_in_days  = 30
  enable_key_rotation      = true
  customer_master_key_spec = "SYMMETRIC_DEFAULT"
  policy                   = data.aws_iam_policy_document.sanitize_audit.json

  tags = {
    Name    = "quiver-sanitize-audit"
    project = "quiver"
    purpose = "sanitize-audit"
  }

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_kms_alias" "sanitize_audit" {
  name          = "alias/quiver-sanitize-audit"
  target_key_id = aws_kms_key.sanitize_audit.key_id
}

output "sanitize_pepper_key_arn" {
  description = "Pepper CMK ARN. Paste into infra/envs/sanitize as pepper_kms_key_arn. Not an alias."
  value       = aws_kms_key.sanitize_pepper.arn
}

output "sanitize_audit_key_arn" {
  description = "Audit CMK ARN. Paste into infra/envs/sanitize as audit_kms_key_arn. Not an alias."
  value       = aws_kms_key.sanitize_audit.arn
}
