variable "hipaa_aws_profile" {
  description = "AWS CLI profile (IAM Identity Center) with permissions in AA-HIPAA-Production (419022575367). Used by the default and aws.us_east_1 providers. Set in terraform.tfvars for local applies; leave null in CI so the AWS provider falls through to the OIDC-issued env credentials."
  type        = string
  default     = null
}

variable "management_aws_profile" {
  description = "AWS CLI profile (IAM Identity Center) with permissions in the Management account (183992491952). Used by the aws.management provider for cross-account Route53 access in local applies. Leave null in CI and instead populate management_assume_role_arn — local dev bridges accounts via a second SSO profile, CI bridges via sts:AssumeRole."
  type        = string
  default     = null
}

variable "management_assume_role_arn" {
  description = "ARN of the cross-account role the aws.management provider assumes (typically `arn:aws:iam::183992491952:role/quiver-deploy-management`, created by infra/bootstrap/cross_account_role.tf). Mutually meaningful with management_aws_profile: leave one of them null."
  type        = string
  default     = null
}

variable "api_image_digest" {
  description = "Immutable image digest (sha256:<hex>) for the API container image. The release-prod workflow injects this on every tag-triggered run (promoted by digest from the test ECR repo — no rebuild). Leave null on first apply — Aurora + ALB + ECR can stand up before any image exists; the ECS service falls back to image_tag for the bootstrap revision."
  type        = string
  default     = null

  validation {
    condition     = var.api_image_digest == null || can(regex("^sha256:[a-f0-9]{64}$", var.api_image_digest))
    error_message = "api_image_digest, when set, must look like sha256:<64 hex chars>."
  }
}

variable "api_image_tag" {
  description = "Image tag the ECS task definition uses while api_image_digest is null. Pinned to 'bootstrap' on first apply; the release workflow always supplies a digest, so this only matters until the first green release."
  type        = string
  default     = "bootstrap"
}

variable "api_version" {
  description = "Human-readable build version (calver `vYYYY.MM.DD.N`, e.g. v2026.05.16.1). The release-prod workflow injects this from the triggering tag. Surfaced in the SPA footer, the API X-Quiver-Version response header, and the /healthz body. Defaults to 'unknown' on first apply (before the release workflow has ever run)."
  type        = string
  default     = "unknown"
}

variable "sftp_relay_image_digest" {
  description = "Immutable digest (sha256:<hex>) for the SFTP relay container. Set after a local ECR build/push (see docs/sftp-relay-operations.md); not deployed via release-prod.yml."
  type        = string
  default     = null

  validation {
    condition     = var.sftp_relay_image_digest == null || can(regex("^sha256:[a-f0-9]{64}$", var.sftp_relay_image_digest))
    error_message = "sftp_relay_image_digest, when set, must look like sha256:<64 hex chars>."
  }
}

variable "sftp_relay_image_tag" {
  description = "Image tag fallback while sftp_relay_image_digest is null (bootstrap only)."
  type        = string
  default     = "bootstrap"
}

variable "oncall_email_addresses" {
  description = "Email addresses subscribed to the on-call SNS topic. Each subscriber confirms via the AWS-sent email after the first apply."
  type        = list(string)
  default     = ["quiveradminalerts@arrowaudiology.com"]
}

variable "github_org" {
  description = "GitHub organization that owns the repo. Used in the OIDC trust sub claims."
  type        = string
  default     = "arrow-audiology"
}

variable "github_repo" {
  description = "GitHub repository name. Used in the OIDC trust sub claims."
  type        = string
  default     = "quiver"
}
