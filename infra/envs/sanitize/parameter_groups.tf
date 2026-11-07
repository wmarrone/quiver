# Short-lived clone groups. Same engine family as the prod Aurora cluster.
# Slow log is off. Relaxed durability is omitted: Aurora MySQL does not expose
# innodb_flush_log_at_trx_commit on this family as a clone-safe parameter, and
# ADR 0019 records that omission.

resource "aws_rds_cluster_parameter_group" "sanitize" {
  name        = "${local.name_prefix}-cluster"
  family      = "aurora-mysql8.0"
  description = "Short-lived sanitize clone. TLS required, slow log off."

  parameter {
    name         = "require_secure_transport"
    value        = "ON"
    apply_method = "pending-reboot"
  }

  parameter {
    name         = "slow_query_log"
    value        = "0"
    apply_method = "pending-reboot"
  }
}

resource "aws_db_parameter_group" "sanitize" {
  name        = "${local.name_prefix}-instance"
  family      = "aurora-mysql8.0"
  description = "Short-lived sanitize clone instance group."
}
