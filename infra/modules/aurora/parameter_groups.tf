locals {
  # Engine family is "aurora-mysql8.0" for any 8.0.* engine_version.
  parameter_group_family = "aurora-mysql8.0"

  # Cluster-level defaults applied to both serverless_v2 and provisioned. Static
  # parameters (e.g. require_secure_transport) need a reboot/restart to take effect;
  # Aurora propagates that automatically on first apply.
  baseline_cluster_parameters = {
    require_secure_transport = "ON" # forces TLS for client connections (HIPAA-friendly)
    slow_query_log           = "1"
    long_query_time          = "1"
    log_output               = "FILE" # CloudWatch slow-query log export reads from FILE-mode
  }

  cluster_parameters = merge(local.baseline_cluster_parameters, var.extra_cluster_parameters)
}

resource "aws_rds_cluster_parameter_group" "this" {
  name        = "${var.name_prefix}-aurora-cluster"
  family      = local.parameter_group_family
  description = "Cluster baseline for ${var.name_prefix} Aurora."

  dynamic "parameter" {
    for_each = local.cluster_parameters
    content {
      name         = parameter.key
      value        = parameter.value
      apply_method = "pending-reboot"
    }
  }

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_db_parameter_group" "this" {
  name        = "${var.name_prefix}-aurora-instance"
  family      = local.parameter_group_family
  description = "DB instance baseline for ${var.name_prefix} Aurora."

  dynamic "parameter" {
    for_each = var.extra_db_parameters
    content {
      name         = parameter.key
      value        = parameter.value
      apply_method = "immediate"
    }
  }

  lifecycle {
    create_before_destroy = true
  }
}
