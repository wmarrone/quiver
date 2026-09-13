# App-fields CMKs — one per environment for direct Encrypt/Decrypt of
# org-scoped database fields (external credentials, EHR bearer tokens,
# auth-domain OIDC client secrets). See docs/adr/0005-application-field-encryption.md.
#
# These keys intentionally have NO kms:ViaService condition. The central CMK
# keeps ViaService; punching it open would also decrypt Aurora/S3. Principals
# and encryption-context conditions are the isolation boundary here.

locals {
  app_fields_encryption_context_keys = ["env", "purpose", "subject"]

  # Task role names match infra/modules/ecs_service/iam.tf and
  # infra/envs/{env}/cdr_harvest.tf:
  #   name = "${var.name_prefix}-api-task" / "${var.name_prefix}-cdr-harvest-task"
  #   with name_prefix = "quiver-${env}"
  #
  # These keys have no root delegation to HIPAA-Production: every caller is
  # named below by role ARN, so a grant in the caller's own identity policy is
  # necessary but never sufficient. Adding a caller means editing this file, and
  # the role has to exist first or KMS rejects the policy. Apply the env that
  # creates quiver-*-cdr-harvest-task before this stack.
  app_fields_test_task_role_arn    = "arn:aws:iam::${var.hipaa_prod_account_id}:role/quiver-test-api-task"
  app_fields_test_harvest_role_arn = "arn:aws:iam::${var.hipaa_prod_account_id}:role/quiver-test-cdr-harvest-task"
  app_fields_prod_task_role_arn    = "arn:aws:iam::${var.hipaa_prod_account_id}:role/quiver-prod-api-task"
  app_fields_prod_harvest_role_arn = "arn:aws:iam::${var.hipaa_prod_account_id}:role/quiver-prod-cdr-harvest-task"
}

# ── Shared statement fragments ──────────────────────────────────────────────

data "aws_iam_policy_document" "app_fields_test" {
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
    sid    = "AllowTestApiTaskRoleDirectCrypto"
    effect = "Allow"
    principals {
      type        = "AWS"
      identifiers = [local.app_fields_test_task_role_arn]
    }
    actions = [
      "kms:Encrypt",
      "kms:Decrypt",
      "kms:DescribeKey",
    ]
    resources = ["*"]

    condition {
      test     = "Null"
      variable = "kms:EncryptionContext:env"
      values   = ["false"]
    }
    condition {
      test     = "Null"
      variable = "kms:EncryptionContext:purpose"
      values   = ["false"]
    }
    condition {
      test     = "Null"
      variable = "kms:EncryptionContext:subject"
      values   = ["false"]
    }
    condition {
      test     = "ForAllValues:StringEquals"
      variable = "kms:EncryptionContextKeys"
      values   = local.app_fields_encryption_context_keys
    }
  }

  statement {
    sid    = "AllowTestHarvestTaskRoleDirectCrypto"
    effect = "Allow"
    principals {
      type        = "AWS"
      identifiers = [local.app_fields_test_harvest_role_arn]
    }
    actions = [
      "kms:Encrypt",
      "kms:Decrypt",
      "kms:DescribeKey",
    ]
    resources = ["*"]

    condition {
      test     = "Null"
      variable = "kms:EncryptionContext:env"
      values   = ["false"]
    }
    condition {
      test     = "Null"
      variable = "kms:EncryptionContext:purpose"
      values   = ["false"]
    }
    condition {
      test     = "Null"
      variable = "kms:EncryptionContext:subject"
      values   = ["false"]
    }
    condition {
      test     = "ForAllValues:StringEquals"
      variable = "kms:EncryptionContextKeys"
      values   = local.app_fields_encryption_context_keys
    }
  }

  # Local-dev Identity Center roles that create/reveal credentials. Empty by
  # default — set var.app_fields_test_developer_role_arns out of band after
  # naming the SSO roles (QuiverLocalDev, etc.). Never add these to prod.
  dynamic "statement" {
    for_each = length(var.app_fields_test_developer_role_arns) > 0 ? [1] : []
    content {
      sid    = "AllowTestDeveloperSsoDirectCrypto"
      effect = "Allow"
      principals {
        type        = "AWS"
        identifiers = var.app_fields_test_developer_role_arns
      }
      actions = [
        "kms:Encrypt",
        "kms:Decrypt",
        "kms:DescribeKey",
      ]
      resources = ["*"]

      condition {
        test     = "Null"
        variable = "kms:EncryptionContext:env"
        values   = ["false"]
      }
      condition {
        test     = "Null"
        variable = "kms:EncryptionContext:purpose"
        values   = ["false"]
      }
      condition {
        test     = "Null"
        variable = "kms:EncryptionContext:subject"
        values   = ["false"]
      }
      condition {
        test     = "ForAllValues:StringEquals"
        variable = "kms:EncryptionContextKeys"
        values   = local.app_fields_encryption_context_keys
      }
    }
  }
}

data "aws_iam_policy_document" "app_fields_prod" {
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

  # Prod: API task role and dedicated harvest task role. No developer SSO. No auditor.
  statement {
    sid    = "AllowProdApiTaskRoleDirectCrypto"
    effect = "Allow"
    principals {
      type        = "AWS"
      identifiers = [local.app_fields_prod_task_role_arn]
    }
    actions = [
      "kms:Encrypt",
      "kms:Decrypt",
      "kms:DescribeKey",
    ]
    resources = ["*"]

    condition {
      test     = "Null"
      variable = "kms:EncryptionContext:env"
      values   = ["false"]
    }
    condition {
      test     = "Null"
      variable = "kms:EncryptionContext:purpose"
      values   = ["false"]
    }
    condition {
      test     = "Null"
      variable = "kms:EncryptionContext:subject"
      values   = ["false"]
    }
    condition {
      test     = "ForAllValues:StringEquals"
      variable = "kms:EncryptionContextKeys"
      values   = local.app_fields_encryption_context_keys
    }
  }

  statement {
    sid    = "AllowProdHarvestTaskRoleDirectCrypto"
    effect = "Allow"
    principals {
      type        = "AWS"
      identifiers = [local.app_fields_prod_harvest_role_arn]
    }
    actions = [
      "kms:Encrypt",
      "kms:Decrypt",
      "kms:DescribeKey",
    ]
    resources = ["*"]

    condition {
      test     = "Null"
      variable = "kms:EncryptionContext:env"
      values   = ["false"]
    }
    condition {
      test     = "Null"
      variable = "kms:EncryptionContext:purpose"
      values   = ["false"]
    }
    condition {
      test     = "Null"
      variable = "kms:EncryptionContext:subject"
      values   = ["false"]
    }
    condition {
      test     = "ForAllValues:StringEquals"
      variable = "kms:EncryptionContextKeys"
      values   = local.app_fields_encryption_context_keys
    }
  }

}

resource "aws_kms_key" "app_fields_test" {
  description              = "Quiver app-fields encryption (test / local). Direct Encrypt/Decrypt for org-scoped DB columns."
  deletion_window_in_days  = 30
  enable_key_rotation      = true
  customer_master_key_spec = "SYMMETRIC_DEFAULT"
  policy                   = data.aws_iam_policy_document.app_fields_test.json

  tags = {
    Name        = "quiver-app-fields-test"
    project     = "quiver"
    environment = "test"
    purpose     = "app-fields"
  }

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_kms_alias" "app_fields_test" {
  name          = "alias/quiver-app-fields-test"
  target_key_id = aws_kms_key.app_fields_test.key_id
}

resource "aws_kms_key" "app_fields_prod" {
  description              = "Quiver app-fields encryption (prod). Direct Encrypt/Decrypt for org-scoped DB columns."
  deletion_window_in_days  = 30
  enable_key_rotation      = true
  customer_master_key_spec = "SYMMETRIC_DEFAULT"
  policy                   = data.aws_iam_policy_document.app_fields_prod.json

  tags = {
    Name        = "quiver-app-fields-prod"
    project     = "quiver"
    environment = "prod"
    purpose     = "app-fields"
  }

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_kms_alias" "app_fields_prod" {
  name          = "alias/quiver-app-fields-prod"
  target_key_id = aws_kms_key.app_fields_prod.key_id
}
