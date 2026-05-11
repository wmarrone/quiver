variable "domain" {
  description = "Email domain to verify in SES (e.g. arwaud.com). Must match the Route53 zone."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9.-]+\\.[a-z]{2,}$", var.domain))
    error_message = "domain must be a valid lowercase DNS name."
  }
}

variable "route53_zone_id" {
  description = "Route53 hosted zone ID where SES verification, DKIM, and MAIL FROM records will be published (lives in the Management account)."
  type        = string
}

variable "from_local_part" {
  description = "Local part of the SES From address (before the @). Combined with `domain` to form the full address returned in `from_address`."
  type        = string
  default     = "noreply"

  validation {
    condition     = can(regex("^[a-z0-9._%+\\-]+$", var.from_local_part))
    error_message = "from_local_part must be a valid email local part."
  }
}

variable "mail_from_subdomain" {
  description = "Subdomain used as the MAIL FROM domain for SPF alignment (e.g. 'bounce' → bounce.<domain>)."
  type        = string
  default     = "bounce"
}

variable "record_ttl" {
  description = "TTL (seconds) for SES verification and DKIM DNS records."
  type        = number
  default     = 300
}
