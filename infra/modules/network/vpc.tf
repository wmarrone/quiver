data "aws_region" "current" {}

resource "aws_vpc" "this" {
  cidr_block           = var.vpc_cidr
  enable_dns_hostnames = true
  enable_dns_support   = true

  tags = {
    Name = var.name_prefix
  }
}

# Lock down the default security group: AWS-default behaviour allows all intra-SG
# traffic, which is a recurring HIPAA finding. Strip both ingress and egress.
resource "aws_default_security_group" "default" {
  vpc_id = aws_vpc.this.id

  tags = {
    Name = "${var.name_prefix}-default-locked"
  }
}
