# The member account that holds Arrow's marketing and clinic domains (QVR-169).
#
# Route 53 domain registrations belong to the account that holds them, so a
# separate account is the real boundary between Domain Daddy and the app
# domains in AA-HIPAA-Production.
resource "aws_organizations_account" "domains" {
  name  = var.account_name
  email = var.account_root_email

  # Lets IAM users with the right policy read billing. This is a root-only
  # setting after creation, so it is set here. It cannot be changed later
  # without replacing the account, hence the ignore_changes below.
  iam_user_access_to_billing = "ALLOW"

  # Default role that Mark's admin access (and the baseline stack) assumes.
  role_name = "OrganizationAccountAccessRole"

  # Never close the account because Terraform state was destroyed.
  close_on_deletion = false

  lifecycle {
    prevent_destroy = true
    ignore_changes  = [role_name, iam_user_access_to_billing]
  }
}
