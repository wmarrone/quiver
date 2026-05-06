variable "name_prefix" {
  description = "Resource name prefix, e.g. quiver-test."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]+$", var.name_prefix))
    error_message = "name_prefix must be lowercase, start with a letter, and contain only [a-z0-9-]."
  }
}

variable "app_domain" {
  description = "Public hostname the SPA is served on, e.g. app.arwaud.com. Becomes the CloudFront alias."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9.-]+$", var.app_domain))
    error_message = "app_domain must be a hostname (lowercase, no scheme, no trailing slash)."
  }
}

variable "kms_key_arn" {
  description = "Central CMK ARN used to encrypt the web bucket."
  type        = string
}

variable "acm_certificate_arn" {
  description = "ARN of an ISSUED ACM certificate in us-east-1 covering app_domain. The composition is responsible for provisioning and validating the cert (so the distribution doesn't race the cert's PENDING_VALIDATION state)."
  type        = string

  validation {
    condition     = can(regex("^arn:aws:acm:us-east-1:[0-9]{12}:certificate/", var.acm_certificate_arn))
    error_message = "acm_certificate_arn must be a us-east-1 ACM certificate ARN (CloudFront viewer certs are required to live in us-east-1)."
  }
}

variable "bucket_name" {
  description = "Override for the web bucket name. Defaults to <name_prefix>-web-<account_id>."
  type        = string
  default     = null
}

variable "price_class" {
  description = "CloudFront price class. PriceClass_100 (NA + EU) is the cheapest tier and the right default until we have non-NA/EU users."
  type        = string
  default     = "PriceClass_100"

  validation {
    condition     = contains(["PriceClass_All", "PriceClass_200", "PriceClass_100"], var.price_class)
    error_message = "price_class must be PriceClass_All, PriceClass_200, or PriceClass_100."
  }
}

variable "default_root_object" {
  description = "Object served when the request path is `/`."
  type        = string
  default     = "index.html"
}

variable "spa_routing_error_code" {
  description = "When CloudFront receives a 403 or 404 from S3, rewrite to /index.html with a 200 so the SPA router can resolve the path. Disable by setting to an empty list (e.g. for non-SPA static sites)."
  type        = list(number)
  default     = [403, 404]
}

variable "default_ttl_seconds" {
  description = "Default cache TTL for objects without explicit Cache-Control headers."
  type        = number
  default     = 300
}

variable "max_ttl_seconds" {
  description = "Cap on cache TTL even if origin Cache-Control says higher."
  type        = number
  default     = 86400
}

variable "minimum_protocol_version" {
  description = "TLS floor served to viewers."
  type        = string
  default     = "TLSv1.2_2021"
}

variable "log_bucket_domain_name" {
  description = "Optional CloudFront access-log target (S3 bucket regional domain). Off by default; CloudWatch + bucket access logs cover day-1."
  type        = string
  default     = null
}
