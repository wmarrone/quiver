# Audit table. Append-only. PITR on, no TTL. The job, operator, execution,
# and reaper roles each Deny UpdateItem, DeleteItem, and BatchWriteItem in
# their identity policies. This resource policy repeats that Deny.

resource "aws_dynamodb_table" "audit" {
  count        = var.audit_kms_key_arn == "" ? 0 : 1
  name         = local.audit_table_name
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "pk"

  attribute {
    name = "pk"
    type = "S"
  }

  server_side_encryption {
    enabled     = true
    kms_key_arn = var.audit_kms_key_arn
  }

  point_in_time_recovery {
    enabled = true
  }

  deletion_protection_enabled = true

  tags = {
    Name = local.audit_table_name
  }

  lifecycle {
    prevent_destroy = true
  }
}

data "aws_iam_policy_document" "audit_table" {
  count = length(aws_dynamodb_table.audit)

  statement {
    sid    = "DenyAuditMutation"
    effect = "Deny"
    principals {
      type = "AWS"
      identifiers = [
        aws_iam_role.job.arn,
        aws_iam_role.execution.arn,
        aws_iam_role.operator.arn,
        aws_iam_role.reaper.arn,
      ]
    }
    actions = [
      "dynamodb:UpdateItem",
      "dynamodb:DeleteItem",
      "dynamodb:BatchWriteItem",
    ]
    resources = [aws_dynamodb_table.audit[0].arn]
  }
}

resource "aws_dynamodb_resource_policy" "audit" {
  count        = length(aws_dynamodb_table.audit)
  resource_arn = aws_dynamodb_table.audit[0].arn
  policy       = data.aws_iam_policy_document.audit_table[0].json
}
