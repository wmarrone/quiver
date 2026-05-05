# Slice the VPC /16 into four /20s.
# 0,1 → public (2 AZs); 2,3 → private (2 AZs). 4094 IPs per subnet, well sized for ECS + Aurora.
locals {
  public_subnet_cidrs  = [for i in range(2) : cidrsubnet(var.vpc_cidr, 4, i)]
  private_subnet_cidrs = [for i in range(2) : cidrsubnet(var.vpc_cidr, 4, i + 2)]
}

resource "aws_subnet" "public" {
  count                   = 2
  vpc_id                  = aws_vpc.this.id
  cidr_block              = local.public_subnet_cidrs[count.index]
  availability_zone       = var.availability_zones[count.index]
  map_public_ip_on_launch = false # ALB assigns its own ENIs; nothing else lives here

  tags = {
    Name = "${var.name_prefix}-public-${var.availability_zones[count.index]}"
    tier = "public"
  }
}

resource "aws_subnet" "private" {
  count             = 2
  vpc_id            = aws_vpc.this.id
  cidr_block        = local.private_subnet_cidrs[count.index]
  availability_zone = var.availability_zones[count.index]

  tags = {
    Name = "${var.name_prefix}-private-${var.availability_zones[count.index]}"
    tier = "private"
  }
}
