resource "aws_security_group" "nlb" {
  name        = "${var.name_prefix}-sftp-nlb"
  description = "Internet-facing NLB for SFTP relay (TCP/22)."
  vpc_id      = var.vpc_id

  ingress {
    description = "SFTP from the public internet (SSH key auth; no IP allowlist v1)"
    from_port   = 22
    to_port     = 22
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    description = "Forward to Fargate tasks"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "${var.name_prefix}-sftp-nlb"
  }
}

resource "aws_security_group" "task" {
  name        = "${var.name_prefix}-sftp-task"
  description = "SFTPGo Fargate task: ingress from NLB only."
  vpc_id      = var.vpc_id

  egress {
    description = "S3 via VPC gateway endpoint, Secrets Manager, ECR, CloudWatch Logs"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "${var.name_prefix}-sftp-task"
  }
}

resource "aws_security_group_rule" "task_ingress_from_nlb" {
  type                     = "ingress"
  security_group_id        = aws_security_group.task.id
  from_port                = 2022
  to_port                  = 2022
  protocol                 = "tcp"
  source_security_group_id = aws_security_group.nlb.id
  description              = "SFTPGo container port from NLB"
}
