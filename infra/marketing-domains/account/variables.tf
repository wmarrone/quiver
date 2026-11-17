variable "management_aws_profile" {
  description = "Local AWS CLI profile for the Arrow Organization management account."
  type        = string
  default     = "aa-management"
}

variable "management_account_id" {
  description = "12-digit ID of the Arrow Organization management account. The provider refuses to run against any other account."
  type        = string

  validation {
    condition     = can(regex("^[0-9]{12}$", var.management_account_id))
    error_message = "management_account_id must be a 12-digit AWS account ID."
  }
}

variable "account_name" {
  description = "Name of the new member account."
  type        = string
  default     = "arrow-marketing-domains"
}

variable "account_root_email" {
  description = "Root email for the new account. Must be an Arrow-controlled mailbox that has never been used for another AWS account."
  type        = string

  validation {
    condition     = can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.account_root_email))
    error_message = "account_root_email must be an email address."
  }
}
