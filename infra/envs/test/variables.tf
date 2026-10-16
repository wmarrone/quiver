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
  description = "Immutable image digest (sha256:<hex>) for the API container image. The deploy workflow injects this on every run. Leave null on first apply — Aurora + ALB + ECR can stand up before any image exists; the ECS service falls back to image_tag for the bootstrap revision."
  type        = string
  default     = null

  validation {
    condition     = var.api_image_digest == null || can(regex("^sha256:[a-f0-9]{64}$", var.api_image_digest))
    error_message = "api_image_digest, when set, must look like sha256:<64 hex chars>."
  }
}

variable "api_image_tag" {
  description = "Image tag the ECS task definition uses while api_image_digest is null. Pinned to 'bootstrap' on first apply; the deploy workflow always supplies a digest, so this only matters until the first green deploy."
  type        = string
  default     = "bootstrap"
}

variable "api_commit_sha" {
  description = "Full git commit SHA exposed as QUIVER_COMMIT_SHA. Deploy workflows pass GITHUB_SHA. The backfill summary reads this variable; it does not parse the image tag."
  type        = string
  default     = ""
}

variable "clinical_measures_backfill_image_digest" {
  description = "Immutable digest for the one-off clinical-measures backfill task. Independent of the API service image so a dry run can use the 2b digest while the service stays on the current image. Null follows api_image_digest."
  type        = string
  default     = null

  validation {
    condition     = var.clinical_measures_backfill_image_digest == null || can(regex("^sha256:[a-f0-9]{64}$", var.clinical_measures_backfill_image_digest))
    error_message = "clinical_measures_backfill_image_digest, when set, must look like sha256:<64 hex chars>."
  }
}

variable "api_version" {
  description = "Human-readable build version (e.g. v0.1.0 or v0.1.0-12-gabc1234). The deploy workflow injects this on every run via `git describe --tags --always --dirty`. Surfaced in the SPA footer, the API X-Quiver-Version response header, and the /healthz body. Defaults to 'unknown' on first apply (before the deploy workflow has ever run)."
  type        = string
  default     = "unknown"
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
