# Denies shared by the two CI roles. Audit-log reads are an explicit Deny,
# not only a missing Allow. Pepper reads, pack-object reads, clone-tag
# changes, and RDS modify, delete, and connect are denied too.

data "aws_iam_policy_document" "deny_audit_log_read" {
  statement {
    sid    = "DenyAuditLogRead"
    effect = "Deny"
    actions = [
      "logs:GetLogEvents",
      "logs:FilterLogEvents",
      "logs:StartQuery",
      "logs:GetQueryResults",
      "logs:StartLiveTail",
    ]
    resources = [
      aws_cloudwatch_log_group.audit.arn,
      "${aws_cloudwatch_log_group.audit.arn}:*",
    ]
  }
}

data "aws_iam_policy_document" "ci_boundary_deny" {
  statement {
    sid    = "DenyCloneTagChange"
    effect = "Deny"
    actions = [
      "rds:AddTagsToResource",
      "rds:RemoveTagsFromResource",
    ]
    resources = [
      "${local.rds_arn}:cluster:quiver-sanitize-*",
      "${local.rds_arn}:db:quiver-sanitize-*",
    ]
  }

  statement {
    sid    = "DenyPepperRead"
    effect = "Deny"
    actions = [
      "secretsmanager:GetSecretValue",
    ]
    resources = [
      aws_secretsmanager_secret.pepper.arn,
      "arn:aws:secretsmanager:${local.aws_region}:${local.hipaa_account_id}:secret:quiver-prod-*",
      "arn:aws:secretsmanager:${local.aws_region}:${local.hipaa_account_id}:secret:quiver-test-*",
    ]
  }

  statement {
    sid    = "DenyPackObjectRead"
    effect = "Deny"
    actions = [
      "s3:GetObject",
      "s3:GetObjectVersion",
    ]
    resources = ["arn:aws:s3:::${local.distribution_bucket}/packs/*"]
  }

  statement {
    sid    = "DenyRdsModifyDelete"
    effect = "Deny"
    actions = [
      "rds:ModifyDBCluster",
      "rds:DeleteDBCluster",
      "rds:ModifyDBInstance",
      "rds:DeleteDBInstance",
      "rds:RebootDBInstance",
      "rds:FailoverDBCluster",
      "rds:ModifyDBClusterParameterGroup",
      "rds:DeleteDBClusterParameterGroup",
      "rds:ModifyDBParameterGroup",
      "rds:DeleteDBParameterGroup",
    ]
    resources = [
      "${local.rds_arn}:cluster:quiver-*",
      "${local.rds_arn}:db:quiver-*",
      "${local.rds_arn}:cluster-pg:quiver-*",
      "${local.rds_arn}:pg:quiver-*",
    ]
  }

  statement {
    sid       = "DenyIamDbAuth"
    effect    = "Deny"
    actions   = ["rds-db:connect"]
    resources = ["arn:aws:rds-db:${local.aws_region}:${local.hipaa_account_id}:dbuser:*"]
  }
}
