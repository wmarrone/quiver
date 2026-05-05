output "vpc_id" {
  description = "VPC id."
  value       = aws_vpc.this.id
}

output "vpc_cidr" {
  description = "VPC CIDR block."
  value       = aws_vpc.this.cidr_block
}

output "public_subnet_ids" {
  description = "Public subnet ids (ALB lives here)."
  value       = aws_subnet.public[*].id
}

output "private_subnet_ids" {
  description = "Private subnet ids (ECS tasks and Aurora live here)."
  value       = aws_subnet.private[*].id
}

output "private_route_table_ids" {
  description = "Private route table ids (one per AZ); useful for additional gateway endpoints."
  value       = aws_route_table.private[*].id
}

output "vpc_endpoints_security_group_id" {
  description = "Security group attached to every interface VPC endpoint; reuse if you add more endpoints."
  value       = aws_security_group.endpoints.id
}

output "nat_gateway_ids" {
  description = "NAT gateway ids (1 if single_nat_gateway, else 2)."
  value       = aws_nat_gateway.this[*].id
}

output "internet_gateway_id" {
  description = "Internet gateway id."
  value       = aws_internet_gateway.this.id
}

output "default_security_group_id" {
  description = "The locked-down default security group; never attach workloads to this — kept neutered as a guardrail."
  value       = aws_default_security_group.default.id
}

output "flow_log_group_name" {
  description = "Name of the VPC flow logs CloudWatch group, or null when disabled."
  value       = var.enable_flow_logs ? aws_cloudwatch_log_group.flow_logs[0].name : null
}
