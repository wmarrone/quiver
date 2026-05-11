output "identity_arn" {
  description = "ARN of the verified SES domain identity. Pass to the cognito module's `otp_ses_identity_arn`."
  value       = aws_ses_domain_identity.this.arn
  depends_on  = [aws_ses_domain_identity_verification.this]
}

output "from_address" {
  description = "Full From address (from_local_part@domain). Pass to the cognito module's `otp_ses_from_address`."
  value       = "${var.from_local_part}@${var.domain}"
}

output "mail_from_domain" {
  description = "MAIL FROM subdomain (e.g. bounce.arwaud.com). Useful for SPF debugging."
  value       = aws_ses_domain_mail_from.this.mail_from_domain
}
