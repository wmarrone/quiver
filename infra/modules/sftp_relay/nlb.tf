resource "aws_lb" "sftp" {
  name               = "${var.name_prefix}-sftp"
  load_balancer_type = "network"
  internal           = false
  subnets            = var.public_subnet_ids
  security_groups    = [aws_security_group.nlb.id]

  enable_cross_zone_load_balancing = true
  ip_address_type                  = "ipv4"

  tags = {
    Name = "${var.name_prefix}-sftp"
  }
}

resource "aws_lb_target_group" "sftp" {
  name        = "${var.name_prefix}-sftp"
  vpc_id      = var.vpc_id
  port        = 2022
  protocol    = "TCP"
  target_type = "ip"

  # Preserve partner source IPs for SFTPGo defender bans and audit logs.
  preserve_client_ip = true

  health_check {
    enabled             = true
    protocol            = "TCP"
    port                = "traffic-port"
    healthy_threshold   = 2
    unhealthy_threshold = 2
    interval            = 30
  }

  tags = {
    Name = "${var.name_prefix}-sftp"
  }

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_lb_listener" "sftp" {
  load_balancer_arn = aws_lb.sftp.arn
  port              = 22
  protocol          = "TCP"

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.sftp.arn
  }
}
