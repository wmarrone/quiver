resource "aws_rds_cluster" "this" {
  cluster_identifier = "${var.name_prefix}-aurora"

  engine         = "aurora-mysql"
  engine_mode    = "provisioned" # the resource attribute is "provisioned" for both Serverless v2 and standard provisioned; SLSv2 is selected via instance class.
  engine_version = var.engine_version

  database_name           = var.database_name
  master_username         = var.master_username
  master_password         = var.manage_master_user_password ? null : random_password.master[0].result
  port                    = var.port
  backup_retention_period = var.backup_retention_period

  # AWS rejects `manage_master_user_password = false` alongside an explicit
  # master_password, so we send `null` (i.e. omit the field) when we're
  # managing the password ourselves via random_password + the secrets module.
  manage_master_user_password   = var.manage_master_user_password ? true : null
  master_user_secret_kms_key_id = var.manage_master_user_password ? var.kms_key_arn : null

  preferred_backup_window      = var.preferred_backup_window
  preferred_maintenance_window = var.preferred_maintenance_window

  db_subnet_group_name             = aws_db_subnet_group.this.name
  vpc_security_group_ids           = [aws_security_group.this.id]
  db_cluster_parameter_group_name  = aws_rds_cluster_parameter_group.this.name
  db_instance_parameter_group_name = aws_db_parameter_group.this.name

  storage_encrypted = true
  kms_key_id        = var.kms_key_arn

  deletion_protection       = var.deletion_protection
  skip_final_snapshot       = var.skip_final_snapshot
  final_snapshot_identifier = var.skip_final_snapshot ? null : "${var.name_prefix}-aurora-final-${formatdate("YYYYMMDDhhmmss", timestamp())}"
  copy_tags_to_snapshot     = true

  enabled_cloudwatch_logs_exports = ["error", "slowquery"]
  apply_immediately               = false

  dynamic "serverlessv2_scaling_configuration" {
    for_each = var.engine_mode == "serverless_v2" ? [1] : []
    content {
      min_capacity = var.serverlessv2_min_capacity
      max_capacity = var.serverlessv2_max_capacity
    }
  }

  lifecycle {
    # final_snapshot_identifier uses timestamp() (only used on destroy) which
    # otherwise causes spurious diffs every plan.
    ignore_changes = [final_snapshot_identifier]
  }

  tags = {
    Name = "${var.name_prefix}-aurora"
  }
}

# One instance per slot. SLSv2 → instance_class = "db.serverless"; provisioned →
# var.instance_class. Index 0 is the writer; index >= 1 are readers.
resource "aws_rds_cluster_instance" "this" {
  count = var.engine_mode == "serverless_v2" ? 1 : var.instance_count

  identifier         = "${var.name_prefix}-aurora-${count.index}"
  cluster_identifier = aws_rds_cluster.this.id
  engine             = aws_rds_cluster.this.engine
  engine_version     = aws_rds_cluster.this.engine_version

  instance_class = var.engine_mode == "serverless_v2" ? "db.serverless" : var.instance_class

  db_subnet_group_name    = aws_db_subnet_group.this.name
  db_parameter_group_name = aws_db_parameter_group.this.name

  publicly_accessible = false
  promotion_tier      = count.index # 0 = primary candidate; higher = later

  performance_insights_enabled          = true
  performance_insights_kms_key_id       = var.kms_key_arn
  performance_insights_retention_period = var.performance_insights_retention_days

  monitoring_interval = 60
  monitoring_role_arn = aws_iam_role.enhanced_monitoring.arn

  tags = {
    Name = "${var.name_prefix}-aurora-${count.index}"
    role = count.index == 0 ? "writer" : "reader"
  }
}
