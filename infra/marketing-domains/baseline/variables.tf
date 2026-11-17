variable "management_aws_profile" {
  description = "Local AWS CLI profile for the Arrow Organization management account. Terraform assumes the admin role in the domains account through it."
  type        = string
  default     = "aa-management"
}

variable "alert_email" {
  description = "Mark's mailbox for purchase and transfer-in alerts. He must click the SNS confirmation email after apply."
  type        = string

  validation {
    condition     = can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.alert_email))
    error_message = "alert_email must be an email address."
  }
}

variable "bot_user_name" {
  description = "IAM user for Domain Daddy."
  type        = string
  default     = "domain-daddy"
}
