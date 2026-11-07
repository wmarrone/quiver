# Repository policies. Push is one role per repository. The seven repository
# admin actions are denied to every principal except ecr_applier_arn_pattern.
# ecr:TagResource tags the repository, not an image. It stays on the push Deny
# with PutImage, so the applier cannot edit repository tags.
# The pattern is ArnLike on aws:PrincipalArn, with the Identity Center suffix
# wildcarded. Reads are not denied. Pull stays on the identity policies.
#
# Apply refuses to write either policy unless the caller is the applier or
# the sanitize release role. The release role is included so a later CI plan
# of an unchanged policy still succeeds. A changed applier value is an ECR
# diff. The pin plan guard rejects that diff. This file does not add a second
# exempt principal.

data "aws_caller_identity" "current" {}

data "aws_iam_session_context" "current" {
  arn = data.aws_caller_identity.current.arn
}

locals {
  ecr_push_actions = [
    "ecr:PutImage",
    "ecr:InitiateLayerUpload",
    "ecr:UploadLayerPart",
    "ecr:CompleteLayerUpload",
    "ecr:TagResource",
  ]
  ecr_admin_actions = [
    "ecr:SetRepositoryPolicy",
    "ecr:DeleteRepositoryPolicy",
    "ecr:PutLifecyclePolicy",
    "ecr:DeleteLifecyclePolicy",
    "ecr:PutImageTagMutability",
    "ecr:DeleteRepository",
    "ecr:BatchDeleteImage",
  ]
}

data "aws_iam_policy_document" "sanitize_repo" {
  statement {
    sid     = "ReleasePush"
    effect  = "Allow"
    actions = local.ecr_push_actions

    principals {
      type        = "AWS"
      identifiers = [module.sanitize_release.role_arn]
    }
  }

  statement {
    sid     = "DenyPushExceptRelease"
    effect  = "Deny"
    actions = local.ecr_push_actions

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "ArnNotLike"
      variable = "aws:PrincipalArn"
      values   = [module.sanitize_release.role_arn]
    }
  }

  statement {
    sid     = "DenyRepoAdminExceptApplier"
    effect  = "Deny"
    actions = local.ecr_admin_actions

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "ArnNotLike"
      variable = "aws:PrincipalArn"
      values   = [var.ecr_applier_arn_pattern]
    }
  }
}

data "aws_iam_policy_document" "sanitize_test_repo" {
  statement {
    sid     = "BuildPush"
    effect  = "Allow"
    actions = local.ecr_push_actions

    principals {
      type        = "AWS"
      identifiers = [module.sanitize_build.role_arn]
    }
  }

  statement {
    sid     = "DenyPushExceptBuild"
    effect  = "Deny"
    actions = local.ecr_push_actions

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "ArnNotLike"
      variable = "aws:PrincipalArn"
      values   = [module.sanitize_build.role_arn]
    }
  }

  statement {
    sid     = "DenyTestRepoAdminExceptApplier"
    effect  = "Deny"
    actions = local.ecr_admin_actions

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "ArnNotLike"
      variable = "aws:PrincipalArn"
      values   = [var.ecr_applier_arn_pattern]
    }
  }
}

resource "aws_ecr_repository_policy" "sanitize" {
  repository = module.ecr.repository_name
  policy     = data.aws_iam_policy_document.sanitize_repo.json

  lifecycle {
    precondition {
      condition = (
        local.caller_may_write_repo_policy &&
        !local.ecr_applier_matches_stack_role &&
        startswith(var.ecr_applier_arn_pattern, "arn:aws:iam::${local.hipaa_account_id}:") &&
        can(regex(local.ecr_applier_pattern_regex, var.ecr_applier_arn_pattern))
      )
      error_message = "The sanitize repository policy can be written only by the applier principal or the sanitize release role. The applier value must be this account's Identity Center path and must not match the release, build, job, or operator role."
    }
  }
}

resource "aws_ecr_repository_policy" "sanitize_test" {
  repository = module.ecr_test.repository_name
  policy     = data.aws_iam_policy_document.sanitize_test_repo.json

  lifecycle {
    precondition {
      condition = (
        local.caller_may_write_repo_policy &&
        !local.ecr_applier_matches_stack_role &&
        startswith(var.ecr_applier_arn_pattern, "arn:aws:iam::${local.hipaa_account_id}:") &&
        can(regex(local.ecr_applier_pattern_regex, var.ecr_applier_arn_pattern))
      )
      error_message = "The sanitize test repository policy can be written only by the applier principal or the sanitize release role. The applier value must be this account's Identity Center path and must not match the release, build, job, or operator role."
    }
  }
}
