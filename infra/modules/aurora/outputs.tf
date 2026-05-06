output "cluster_id" {
  description = "RDS cluster identifier (e.g. quiver-test-aurora). Use as the `aurora_cluster_identifier` for the observability module's alarms."
  value       = aws_rds_cluster.this.cluster_identifier
}

output "cluster_arn" {
  description = "RDS cluster ARN."
  value       = aws_rds_cluster.this.arn
}

output "cluster_resource_id" {
  description = "RDS cluster resource ID (DbClusterResourceId). Required for IAM database authentication policies."
  value       = aws_rds_cluster.this.cluster_resource_id
}

output "writer_endpoint" {
  description = "Cluster writer endpoint (read/write). Use for application connections."
  value       = aws_rds_cluster.this.endpoint
}

output "reader_endpoint" {
  description = "Cluster reader endpoint (load-balanced across readers). Empty in single-instance test mode but always returned by AWS."
  value       = aws_rds_cluster.this.reader_endpoint
}

output "port" {
  description = "TCP port."
  value       = aws_rds_cluster.this.port
}

output "database_name" {
  description = "Initial database name."
  value       = aws_rds_cluster.this.database_name
}

output "master_username" {
  description = "Master username."
  value       = aws_rds_cluster.this.master_username
}

output "master_user_secret_arn" {
  description = "ARN of the RDS-managed master-user secret. Null when manage_master_user_password = false. Wire this into the API task role's GetSecretValue policy."
  value       = try(aws_rds_cluster.this.master_user_secret[0].secret_arn, null)
}

output "security_group_id" {
  description = "Cluster security group id; pass to add_ingress hooks in callers (e.g. bastion access)."
  value       = aws_security_group.this.id
}

output "subnet_group_name" {
  description = "DB subnet group name."
  value       = aws_db_subnet_group.this.name
}
