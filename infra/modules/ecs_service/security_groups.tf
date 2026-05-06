resource "aws_security_group" "task" {
  name        = "${var.name_prefix}-api-task"
  description = "ECS API task SG: ingress on container_port from the ALB only; egress all (Aurora, Secrets Manager, ECR, etc.)."
  vpc_id      = var.vpc_id

  egress {
    description = "All egress (VPC endpoints + NAT cover the AWS API and JWKS surface)"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "${var.name_prefix}-api-task"
  }
}

resource "aws_security_group_rule" "ingress_from_alb" {
  type                     = "ingress"
  security_group_id        = aws_security_group.task.id
  from_port                = var.container_port
  to_port                  = var.container_port
  protocol                 = "tcp"
  source_security_group_id = var.alb_security_group_id
  description              = "API container_port from the ALB"
}
