output "domains_account_id" {
  description = "ID of the arrow-marketing-domains account. Read by ../baseline through remote state. Do not paste into Linear, chat, or the repo."
  value       = aws_organizations_account.domains.id
}

output "admin_role_name" {
  description = "Role in the new account that the management account assumes."
  value       = aws_organizations_account.domains.role_name
}
