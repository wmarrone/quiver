resource "aws_db_subnet_group" "this" {
  name        = "${var.name_prefix}-aurora"
  description = "Aurora subnet group for ${var.name_prefix}."
  subnet_ids  = var.private_subnet_ids

  tags = {
    Name = "${var.name_prefix}-aurora"
  }
}

resource "aws_security_group" "this" {
  name        = "${var.name_prefix}-aurora"
  description = "Ingress 3306 from approved app security groups for ${var.name_prefix} Aurora."
  vpc_id      = var.vpc_id

  egress {
    description = "All egress (engine-managed; no sensitive outbound expected)"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "${var.name_prefix}-aurora"
  }
}

# One ingress rule per allowed source SG. Keeping these as separate resources lets
# the composition add/remove sources without cluster-affecting churn.
resource "aws_security_group_rule" "ingress_from_apps" {
  for_each = toset(var.allowed_security_group_ids)

  type                     = "ingress"
  security_group_id        = aws_security_group.this.id
  from_port                = var.port
  to_port                  = var.port
  protocol                 = "tcp"
  source_security_group_id = each.key
  description              = "Aurora 3306 from ${each.key}"
}
