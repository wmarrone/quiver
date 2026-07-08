resource "aws_cloudwatch_log_group" "sftp_relay" {
  name              = "/aws/ecs/${var.name_prefix}/sftp-relay"
  retention_in_days = var.log_retention_days
  kms_key_id        = var.kms_key_arn

  tags = {
    Name = "${var.name_prefix}-sftp-relay"
  }
}
