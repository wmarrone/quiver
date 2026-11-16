# Audit group. One JSON line per run event or fetch event, in a stream per run
# (`run/<id>`, written by the task role) or per fetch (`fetch/<id>/<epoch>`,
# written by the operator role). 365 days of retention.
#
# Encryption is the CloudWatch Logs default, on purpose (ruling BH121P-2): no
# customer key means no key policy change on the shared CMK, and every role
# below is denied AssociateKmsKey so the group cannot be moved off it. The
# group holds run ids, hashes, operator role session names, and purposes the
# purpose check has already screened. No patient data.

resource "aws_cloudwatch_log_group" "audit" {
  name              = local.audit_log_group_name
  retention_in_days = 365

  tags = {
    Name = local.audit_log_group_name
  }

  lifecycle {
    prevent_destroy = true
  }
}

# One Deny document, included by all four roles. No sanitize role can delete the
# group or a stream, shorten retention, change the key, change data protection,
# or replace the resource policy. DeleteLogStream names streams, the rest name
# the group.
data "aws_iam_policy_document" "deny_audit_log_mutation" {
  statement {
    sid    = "DenyAuditLogMutation"
    effect = "Deny"
    actions = [
      "logs:DeleteLogGroup",
      "logs:DeleteLogStream",
      "logs:PutRetentionPolicy",
      "logs:DeleteRetentionPolicy",
      "logs:AssociateKmsKey",
      "logs:DisassociateKmsKey",
      "logs:PutDataProtectionPolicy",
      "logs:DeleteDataProtectionPolicy",
      "logs:PutResourcePolicy",
      "logs:DeleteResourcePolicy",
    ]
    resources = [
      aws_cloudwatch_log_group.audit.arn,
      "${aws_cloudwatch_log_group.audit.arn}:*",
    ]
  }
}
