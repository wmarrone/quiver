# Lock table. Deletable. TTL attribute expires_at. Created on the second
# apply, after audit_kms_key_arn is set. Encrypted with the audit CMK.

resource "aws_dynamodb_table" "lock" {
  count        = var.audit_kms_key_arn == "" ? 0 : 1
  name         = local.lock_table_name
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "lock_id"

  attribute {
    name = "lock_id"
    type = "S"
  }

  ttl {
    attribute_name = "expires_at"
    enabled        = true
  }

  server_side_encryption {
    enabled     = true
    kms_key_arn = var.audit_kms_key_arn
  }

  point_in_time_recovery {
    enabled = false
  }

  tags = {
    Name = local.lock_table_name
  }
}
