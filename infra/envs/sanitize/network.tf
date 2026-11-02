# Prod VPC by tag. This composition does not edit infra/envs/prod/aurora.tf
# and does not add the sanitize task security group to prod Aurora (D13).
# The clone security group does not take the prod Aurora security group as
# an ingress source. SG isolation is layer 1 of BH-19-13.

data "aws_vpc" "prod" {
  filter {
    name   = "tag:Name"
    values = ["quiver-prod"]
  }
}

data "aws_subnets" "private" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.prod.id]
  }

  filter {
    name   = "tag:tier"
    values = ["private"]
  }
}

resource "aws_security_group" "task" {
  name        = "${local.name_prefix}-task"
  description = "Sanitize Fargate task. No ingress. Egress to AWS APIs and the clone."
  vpc_id      = data.aws_vpc.prod.id

  egress {
    description = "AWS APIs and the clone (the clone SG is what limits MySQL)"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "${local.name_prefix}-task"
  }
}

resource "aws_security_group" "clone" {
  name        = "${local.name_prefix}-clone"
  description = "Sanitize Aurora clone. Ingress 3306 from the sanitize task only."
  vpc_id      = data.aws_vpc.prod.id

  egress {
    description = "No required outbound; engine default kept explicit and empty of ingress"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "${local.name_prefix}-clone"
  }
}

resource "aws_security_group_rule" "clone_from_task" {
  type                     = "ingress"
  security_group_id        = aws_security_group.clone.id
  from_port                = 3306
  to_port                  = 3306
  protocol                 = "tcp"
  source_security_group_id = aws_security_group.task.id
  description              = "MySQL from the sanitize task"
}
