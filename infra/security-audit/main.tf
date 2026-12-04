# Owns the key policy on the central CMK in AA-Security-Audit (828078129782).
#
# This is the cross-account on-ramp for everything else: the workspace rule
# requires every workload S3 / Aurora / Secrets Manager / log group to encrypt
# with this key, and the Terraform state bucket in Management uses it too.
# The pre-existing console-rolled key policy granted Management only
# kms:DescribeKey + kms:CreateGrant, which is enough to set a bucket's default
# encryption config but not enough to actually write encrypted state objects.
# This composition takes ownership of the policy and adds the missing grants.

data "aws_kms_key" "central" {
  key_id = var.central_cmk_key_id
}

# kms:ViaService values are interpolated against var.aws_region so the same
# code generalizes if we ever stand up an additional region.
locals {
  via_service_s3         = "s3.${var.aws_region}.amazonaws.com"
  via_service_rds        = "rds.${var.aws_region}.amazonaws.com"
  via_service_secretsmgr = "secretsmanager.${var.aws_region}.amazonaws.com"
  via_service_logs       = "logs.${var.aws_region}.amazonaws.com"
  via_service_sns        = "sns.${var.aws_region}.amazonaws.com"
  via_service_sqs        = "sqs.${var.aws_region}.amazonaws.com"
  via_service_ecr        = "ecr.${var.aws_region}.amazonaws.com"
  via_service_workload_list = [
    local.via_service_s3,
    local.via_service_rds,
    local.via_service_secretsmgr,
    local.via_service_logs,
    local.via_service_sns,
    local.via_service_sqs,
    local.via_service_ecr,
  ]

  # CloudWatch Logs and SNS encrypt with this key as their own service
  # principal (not as the calling user), so they need explicit allow
  # statements distinct from the kms:ViaService user grants. Encryption
  # context conditions scope each grant to log groups / topics in the
  # accounts we control. List of accounts to allow extends across the
  # workload accounts (HIPAA-Prod for test+prod) plus Management (for any
  # ops log groups we might encrypt with the central CMK later).
  service_principal_workload_account_ids = [
    var.hipaa_prod_account_id,
    var.management_account_id,
  ]
  log_group_arns = [
    for acct in local.service_principal_workload_account_ids :
    "arn:aws:logs:${var.aws_region}:${acct}:log-group:*"
  ]
}

data "aws_iam_policy_document" "central_cmk" {
  # ── Pre-existing statements (preserved verbatim from the console) ────────

  # MUST exist or the key becomes unrecoverable. Lets Security-Audit IAM
  # administer the key.
  statement {
    sid    = "Enable IAM User Permissions"
    effect = "Allow"

    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::${var.audit_account_id}:root"]
    }

    actions   = ["kms:*"]
    resources = ["*"]
  }

  # Org-wide CloudTrail uses this key to encrypt log files in
  # s3://aa-central-audit-logs-2026 (Security-Audit account).
  statement {
    sid    = "Allow CloudTrail Service"
    effect = "Allow"

    principals {
      type        = "Service"
      identifiers = ["cloudtrail.amazonaws.com"]
    }

    actions = [
      "kms:GenerateDataKey*",
      "kms:DescribeKey",
      "kms:Decrypt",
    ]
    resources = ["*"]
  }

  # Original Management cross-account stub. DescribeKey is needed so any
  # account-A IAM principal can resolve the key by ARN, and CreateGrant is
  # what RDS / similar services use to attach an ephemeral grant during
  # cluster creation. Workload-action grants live in the new statements
  # below.
  statement {
    sid    = "Allow Cross Account Management Access"
    effect = "Allow"

    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::${var.management_account_id}:root"]
    }

    actions = [
      "kms:DescribeKey",
      "kms:CreateGrant",
    ]
    resources = ["*"]
  }

  # ── New statements added 2026-05-08 ──────────────────────────────────────

  # Lets the Management account encrypt/decrypt Terraform state objects in
  # s3://quiver-tfstate-mgmt-us-east-2. kms:ViaService scopes this to S3 so
  # the grant can't be reused for arbitrary KMS-using services in Management.
  statement {
    sid    = "AllowMgmtForTerraformStateS3"
    effect = "Allow"

    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::${var.management_account_id}:root"]
    }

    actions = [
      "kms:Decrypt",
      "kms:Encrypt",
      "kms:GenerateDataKey*",
      "kms:ReEncrypt*",
      "kms:DescribeKey",
    ]
    resources = ["*"]

    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = [local.via_service_s3]
    }
  }

  # Lets HIPAA-Production workloads encrypt/decrypt across the services that
  # actually need the central CMK in test and prod: S3 (web bucket, ALB access
  # logs), Aurora storage, Secrets Manager values, CloudWatch Logs (creator
  # path), SNS topics (creator path), SQS, and ECR repositories. kms:CreateGrant
  # is needed because RDS / Secrets Manager attach grants during create and
  # snapshot copy.
  statement {
    sid    = "AllowHipaaProdWorkloads"
    effect = "Allow"

    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::${var.hipaa_prod_account_id}:root"]
    }

    actions = [
      "kms:Decrypt",
      "kms:Encrypt",
      "kms:GenerateDataKey*",
      "kms:ReEncrypt*",
      "kms:DescribeKey",
      "kms:CreateGrant",
    ]
    resources = ["*"]

    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = local.via_service_workload_list
    }
  }

  # CloudWatch Logs encrypts log events as the service principal
  # logs.<region>.amazonaws.com, NOT as the user that created the log group.
  # Without this statement the user-side grant above is enough to create the
  # log group, but every PutLogEvents call would still be denied. Scoped via
  # encryption-context to log groups in the workload accounts we control
  # (HIPAA-Prod + Management).
  statement {
    sid    = "AllowCloudWatchLogsEncryptForWorkloadAccounts"
    effect = "Allow"

    principals {
      type        = "Service"
      identifiers = [local.via_service_logs]
    }

    actions = [
      "kms:Encrypt*",
      "kms:Decrypt*",
      "kms:ReEncrypt*",
      "kms:GenerateDataKey*",
      "kms:Describe*",
    ]
    resources = ["*"]

    condition {
      test     = "ArnLike"
      variable = "kms:EncryptionContext:aws:logs:arn"
      values   = local.log_group_arns
    }
  }

  # SNS server-side topic encryption is handled by the SNS service principal
  # acting on behalf of publishers. Without this grant, kms_master_key_id =
  # central CMK on a topic outside Security-Audit will deny on Publish even
  # though topic creation worked. SourceAccount narrows the grant to topics
  # in the accounts we control.
  statement {
    sid    = "AllowSnsEncryptForWorkloadAccounts"
    effect = "Allow"

    principals {
      type        = "Service"
      identifiers = ["sns.amazonaws.com"]
    }

    actions = [
      "kms:GenerateDataKey*",
      "kms:Decrypt",
      "kms:DescribeKey",
    ]
    resources = ["*"]

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = local.service_principal_workload_account_ids
    }
  }

  # EventBridge rules (such as the NOAH ES audit alarm tamper alert) publish
  # to KMS-encrypted SNS topics as events.amazonaws.com. Without this grant,
  # EventBridge delivery to oncall-${env} is silently denied by KMS.
  statement {
    sid    = "AllowEventBridgeEncryptSnsForWorkloadAccounts"
    effect = "Allow"

    principals {
      type        = "Service"
      identifiers = ["events.amazonaws.com"]
    }

    actions = [
      "kms:GenerateDataKey*",
      "kms:Decrypt",
    ]
    resources = ["*"]

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = local.service_principal_workload_account_ids
    }
  }

  # CloudFront fetching an SSE-KMS-encrypted S3 origin via Origin Access
  # Control needs kms:Decrypt as the CloudFront service principal — the
  # AllowHipaaProdWorkloads grant above only covers user-side kms:ViaService
  # calls (i.e. the deploy role uploading objects), not the service-side
  # decrypt CloudFront does on every viewer GET. Without this, the SPA at
  # https://app.<env-domain>/ returns a raw S3 AccessDenied XML even though
  # the bucket policy allows CloudFront via OAC. SourceAccount mirrors the
  # SNS grant pattern: any CloudFront distribution in our workload accounts
  # can use the key, and adding a new env doesn't require a key-policy
  # update.
  statement {
    sid    = "AllowCloudFrontDecryptS3OriginsInWorkloadAccounts"
    effect = "Allow"

    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }

    actions   = ["kms:Decrypt"]
    resources = ["*"]

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = local.service_principal_workload_account_ids
    }
  }
}

resource "aws_kms_key_policy" "central" {
  key_id = data.aws_kms_key.central.id
  policy = data.aws_iam_policy_document.central_cmk.json
}
