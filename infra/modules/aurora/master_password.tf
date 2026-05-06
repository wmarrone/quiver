# Terraform-owned master password. Alphanumeric only — Aurora MySQL forbids '/',
# '"', '@', and space in master passwords, and excluding the rest of the symbol
# set keeps us out of shell-quoting / JSON-encoding edge cases on the operator
# path. 32 alphanumerics ≈ 190 bits of entropy.
#
# To rotate: `terraform apply -replace=module.aurora.random_password.master[0]`.
# Aurora performs an in-place master-password modify (~1–2 minutes), and the
# matching SecretVersion below is rewritten in the same apply, so the API only
# sees the new password at the moment its SecretsLoader cache TTL expires
# (default 5m). When manage_master_user_password = true this resource is
# count=0 — RDS owns the password instead.

resource "random_password" "master" {
  count = var.manage_master_user_password ? 0 : 1

  length  = var.master_password_length
  upper   = true
  lower   = true
  numeric = true
  special = false

  # `keepers` is intentionally empty: we don't want a password regen every
  # time something cosmetic changes. Use -replace= for explicit rotations.
}

resource "aws_secretsmanager_secret_version" "db_credentials" {
  count = var.manage_master_user_password || var.db_credentials_secret_id == null ? 0 : 1

  secret_id = var.db_credentials_secret_id

  secret_string = jsonencode({
    username = aws_rds_cluster.this.master_username
    password = random_password.master[0].result
    host     = aws_rds_cluster.this.endpoint
    port     = aws_rds_cluster.this.port
    dbname   = aws_rds_cluster.this.database_name
  })
}
