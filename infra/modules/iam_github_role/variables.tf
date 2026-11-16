variable "role_name" {
  description = "IAM role name (must be unique in the account)."
  type        = string
}

variable "role_description" {
  description = "Free-form description shown in the IAM console."
  type        = string
  default     = null
}

variable "oidc_provider_arn" {
  description = "ARN of the GitHub Actions OIDC provider in this account. Get from modules/iam_oidc_github or via aws_iam_openid_connect_provider data source."
  type        = string
}

variable "sub_claims" {
  description = <<-EOT
    List of `token.actions.githubusercontent.com:sub` patterns the role accepts (StringLike).

    Common formats:
      - 'repo:org/repo:environment:test'           — workflow with `environment: test`
      - 'repo:org/repo:environment:production'     — workflow with `environment: production`
      - 'repo:org/repo:pull_request'               — pull_request-triggered workflow
      - 'repo:org/repo:ref:refs/heads/master'      — push to master, no environment
      - 'repo:org/repo:ref:refs/tags/v*'           — tag push (use StringLike wildcard)

    Note: the repository OIDC subject customization includes ["repo","context","ref"],
    so a job that declares `environment:` receives
    `repo:org/repo:environment:NAME:ref:refs/...`. The environment-only subjects
    are removed. Quiver's `production` environment has no required reviewers
    and no wait timer.
  EOT
  type        = list(string)

  validation {
    condition     = length(var.sub_claims) > 0
    error_message = "Provide at least one sub_claim — an unscoped role would be assumable from any GitHub workflow."
  }
}

variable "job_workflow_ref" {
  description = "Optional job_workflow_ref claim. No repo: prefix. Null omits the condition, so a deploy role that does not set it keeps its current trust. StringLike, because a release ref may contain a wildcard."
  type        = string
  default     = null
}

variable "managed_policy_arns" {
  description = "AWS-managed (or customer-managed) policy ARNs to attach. A read-only role uses ['arn:aws:iam::aws:policy/ReadOnlyAccess']. Deploy roles use ['arn:aws:iam::aws:policy/AdministratorAccess'] until we tighten."
  type        = list(string)
  default     = []
}

variable "inline_policies" {
  description = "Map of policy_name -> JSON to attach inline. Use for narrowly-scoped extras."
  type        = map(string)
  default     = {}
}

variable "enable_state_access" {
  description = "Attach the state-bucket policy. Default true, so existing deploy roles keep it. A role that must not read state sets this false and omits the state arguments."
  type        = bool
  default     = true
}

variable "state_bucket_arn" {
  description = "ARN of the Terraform state S3 bucket (e.g. arn:aws:s3:::quiver-tfstate-mgmt-us-east-2). Required when enable_state_access is true."
  type        = string
  default     = null
}

variable "state_key_prefix" {
  description = "S3 key prefix this role can access in the state bucket, e.g. envs/test/. Trailing slash is required. Required when enable_state_access is true."
  type        = string
  default     = null

  validation {
    # Terraform 1.10 evaluates both sides of ||. endswith rejects null.
    condition     = var.state_key_prefix == null || try(endswith(var.state_key_prefix, "/"), false)
    error_message = "state_key_prefix must end with a slash so the s3:prefix scoping doesn't accidentally match other env keys."
  }
}

variable "state_kms_key_arn" {
  description = "KMS CMK that encrypts state objects. Pass the central CMK. Required when enable_state_access is true."
  type        = string
  default     = null
}

variable "state_read_only" {
  description = "If true, the role only gets s3:Get/List + kms:Decrypt against the state bucket. If false, full read/write."
  type        = bool
  default     = false
}

variable "ecr_repo_arns" {
  description = "ECR repository ARNs the role can push to / pull from. Empty for non-deploy roles."
  type        = list(string)
  default     = []
}

variable "max_session_duration" {
  description = "Maximum role session duration in seconds. GitHub jobs default to 1h; raise for jobs that legitimately need longer."
  type        = number
  default     = 3600

  validation {
    condition     = var.max_session_duration >= 3600 && var.max_session_duration <= 43200
    error_message = "max_session_duration must be between 3600 (1h) and 43200 (12h) seconds."
  }
}
