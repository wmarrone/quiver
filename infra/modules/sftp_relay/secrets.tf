resource "aws_secretsmanager_secret" "config" {
  name                    = "quiver/${var.env}/sftp-relay-config"
  description             = "SFTPGo loaddata JSON for ${var.env} relay (users, passwords or SSH keys, S3 bindings). Populated out-of-band after first apply."
  kms_key_id              = var.kms_key_arn
  recovery_window_in_days = var.config_secret_recovery_window_days
}

resource "aws_secretsmanager_secret" "host_keys" {
  name                    = "quiver/${var.env}/sftp-relay-hostkeys"
  description             = "SFTP server host private keys (JSON map filename -> PEM). Populated out-of-band after first apply."
  kms_key_id              = var.kms_key_arn
  recovery_window_in_days = var.config_secret_recovery_window_days
}
