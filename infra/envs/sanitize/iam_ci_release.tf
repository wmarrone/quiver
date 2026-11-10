# Production release role. Trusts the same v* subject as the prod deploy role.
# It pushes only quiver-sanitize. Pull of the test repo is a separate statement
# with no PutImage and no TagResource. State stays on envs/sanitize/.
# CI does not create or edit this role.

data "aws_iam_openid_connect_provider" "github" {
  url = "https://token.actions.githubusercontent.com"
}

data "aws_iam_policy_document" "sanitize_release" {
  source_policy_documents = [
    data.aws_iam_policy_document.deny_deployed_release.json,
    data.aws_iam_policy_document.read_deployed_release.json,
    data.aws_iam_policy_document.deny_audit_log_mutation.json,
    data.aws_iam_policy_document.deny_audit_log_read.json,
    data.aws_iam_policy_document.ci_boundary_deny.json,
  ]

  # R8.7. One statement, this action only. AWS has no family resource for it.
  statement {
    sid       = "DescribeSanitizeTaskDefinition"
    effect    = "Allow"
    actions   = ["ecs:DescribeTaskDefinition"]
    resources = ["*"]
  }

  # R8.7. The service authorization reference lists no resource type for
  # DeregisterTaskDefinition, so a family ARN does not authorize the call.
  statement {
    sid       = "DeregisterSanitizeTaskDefinition"
    effect    = "Allow"
    actions   = ["ecs:DeregisterTaskDefinition"]
    resources = ["*"]
  }

  # Register is authorized against the family ARN with no revision, and against
  # family:revision. These four ARNs are the two families only.
  statement {
    sid     = "RegisterSanitizeTaskDefinitions"
    effect  = "Allow"
    actions = ["ecs:RegisterTaskDefinition"]
    resources = [
      "arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task-definition/${local.name_prefix}",
      "arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task-definition/${local.name_prefix}:*",
      "arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task-definition/${local.name_prefix}-reaper",
      "arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task-definition/${local.name_prefix}-reaper:*",
    ]
  }

  # TagResource on register uses the revision ARN. The provider reads task
  # definition tags with DescribeTaskDefinition Include=TAGS, not ListTagsForResource.
  statement {
    sid     = "TagRegisteredTaskDefinition"
    effect  = "Allow"
    actions = ["ecs:TagResource"]
    resources = [
      "arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task-definition/${local.name_prefix}:*",
      "arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task-definition/${local.name_prefix}-reaper:*",
    ]

    condition {
      test     = "StringEquals"
      variable = "ecs:CreateAction"
      values   = ["RegisterTaskDefinition"]
    }
  }

  statement {
    sid       = "PutHeartbeatAlarm"
    effect    = "Allow"
    actions   = ["cloudwatch:PutMetricAlarm"]
    resources = ["arn:aws:cloudwatch:${local.aws_region}:${local.hipaa_account_id}:alarm:${local.name_prefix}-reap-heartbeat"]
  }

  # R8.7. DescribeAlarms has no alarm resource.
  statement {
    sid       = "DescribeAlarms"
    effect    = "Allow"
    actions   = ["cloudwatch:DescribeAlarms"]
    resources = ["*"]
  }

  statement {
    sid       = "ListSanitizeAlarmTags"
    effect    = "Allow"
    actions   = ["cloudwatch:ListTagsForResource"]
    resources = ["arn:aws:cloudwatch:${local.aws_region}:${local.hipaa_account_id}:alarm:${local.name_prefix}-*"]
  }

  # R8.7. These EC2 describe actions have no resource type.
  statement {
    sid    = "DescribeSanitizeNetwork"
    effect = "Allow"
    actions = [
      "ec2:DescribeVpcs",
      "ec2:DescribeSubnets",
      "ec2:DescribeSecurityGroups",
      "ec2:DescribeSecurityGroupRules",
    ]
    resources = ["*"]
  }

  # DescribeVpcAttribute is required by the aws_vpc data source. It takes the VPC ARN.
  statement {
    sid       = "DescribeProdVpcAttribute"
    effect    = "Allow"
    actions   = ["ec2:DescribeVpcAttribute"]
    resources = [data.aws_vpc.prod.arn]
  }

  statement {
    sid    = "RefreshSanitizeRoles"
    effect = "Allow"
    actions = [
      "iam:GetRole",
      "iam:GetRolePolicy",
      "iam:ListRolePolicies",
      "iam:ListAttachedRolePolicies",
      "iam:ListInstanceProfilesForRole",
      "iam:ListRoleTags",
    ]
    resources = [
      "arn:aws:iam::${local.hipaa_account_id}:role/${local.name_prefix}-*",
      "arn:aws:iam::${local.hipaa_account_id}:role/github-actions-sanitize-release*",
    ]
  }

  statement {
    sid       = "ReadGithubOidcProvider"
    effect    = "Allow"
    actions   = ["iam:GetOpenIDConnectProvider"]
    resources = ["arn:aws:iam::${local.hipaa_account_id}:oidc-provider/token.actions.githubusercontent.com"]
  }

  # R8.7. Lookup by URL lists providers. GetOpenIDConnectProvider is not that call.
  statement {
    sid       = "ListOpenIDConnectProviders"
    effect    = "Allow"
    actions   = ["iam:ListOpenIDConnectProviders"]
    resources = ["*"]
  }

  statement {
    sid    = "RefreshEcsCluster"
    effect = "Allow"
    actions = [
      "ecs:DescribeClusters",
      "ecs:ListTagsForResource",
    ]
    resources = [aws_ecs_cluster.sanitize.arn]
  }

  # R8.7. DescribeLogGroups has no resource type. Both log groups are refreshed
  # with this action. DescribeMetricFilters and ListTagsForResource stay on the
  # log group ARNs below.
  statement {
    sid       = "DescribeLogGroups"
    effect    = "Allow"
    actions   = ["logs:DescribeLogGroups"]
    resources = ["*"]
  }

  statement {
    sid    = "RefreshLogGroups"
    effect = "Allow"
    actions = [
      "logs:DescribeMetricFilters",
      "logs:ListTagsForResource",
    ]
    resources = [
      aws_cloudwatch_log_group.sanitize.arn,
      "${aws_cloudwatch_log_group.sanitize.arn}:*",
      aws_cloudwatch_log_group.audit.arn,
      "${aws_cloudwatch_log_group.audit.arn}:*",
    ]
  }

  statement {
    sid    = "RefreshPackBucketConfig"
    effect = "Allow"
    actions = [
      "s3:GetAccelerateConfiguration",
      "s3:GetBucketAcl",
      "s3:GetBucketCORS",
      "s3:GetBucketLocation",
      "s3:GetBucketLogging",
      "s3:GetBucketObjectLockConfiguration",
      "s3:GetBucketOwnershipControls",
      "s3:GetBucketPolicy",
      "s3:GetBucketRequestPayment",
      "s3:GetBucketTagging",
      "s3:GetBucketVersioning",
      "s3:GetBucketWebsite",
      "s3:GetEncryptionConfiguration",
      "s3:GetLifecycleConfiguration",
      "s3:GetBucketPublicAccessBlock",
      "s3:GetReplicationConfiguration",
      "s3:ListBucket",
    ]
    resources = ["arn:aws:s3:::${local.distribution_bucket}"]
  }

  statement {
    sid    = "RefreshPepperSecret"
    effect = "Allow"
    actions = [
      "secretsmanager:DescribeSecret",
      "secretsmanager:GetResourcePolicy",
      "secretsmanager:ListSecretVersionIds",
    ]
    resources = [aws_secretsmanager_secret.pepper.arn]
  }

  # DescribeDBClusterParameters takes the cluster-pg ARN. DescribeDBParameters
  # takes the pg ARN. The service authorization reference lists those resource
  # types, so neither action is a star. The group describes stay on the same ARNs.
  statement {
    sid    = "RefreshParameterGroups"
    effect = "Allow"
    actions = [
      "rds:DescribeDBClusterParameterGroups",
      "rds:DescribeDBClusterParameters",
      "rds:DescribeDBParameterGroups",
      "rds:DescribeDBParameters",
      "rds:ListTagsForResource",
    ]
    resources = [
      aws_rds_cluster_parameter_group.sanitize.arn,
      aws_db_parameter_group.sanitize.arn,
    ]
  }

  statement {
    sid    = "RefreshReaperSchedule"
    effect = "Allow"
    actions = [
      "scheduler:GetSchedule",
      "scheduler:UpdateSchedule",
    ]
    resources = ["arn:aws:scheduler:${local.aws_region}:${local.hipaa_account_id}:schedule/default/${local.name_prefix}-reaper"]
  }

  statement {
    sid    = "ReadTestRepository"
    effect = "Allow"
    actions = [
      "ecr:BatchGetImage",
      "ecr:GetDownloadUrlForLayer",
      "ecr:BatchCheckLayerAvailability",
      "ecr:DescribeImages",
      "ecr:DescribeRepositories",
      "ecr:GetRepositoryPolicy",
      "ecr:GetLifecyclePolicy",
      "ecr:ListTagsForResource",
    ]
    resources = [module.ecr_test.repository_arn]
  }

  statement {
    sid    = "ReadProdRepositoryPolicy"
    effect = "Allow"
    actions = [
      "ecr:GetRepositoryPolicy",
      "ecr:GetLifecyclePolicy",
      "ecr:ListTagsForResource",
    ]
    resources = [module.ecr.repository_arn]
  }

  statement {
    sid    = "EcrKms"
    effect = "Allow"
    actions = [
      "kms:Encrypt",
      "kms:Decrypt",
      "kms:GenerateDataKey",
      "kms:GenerateDataKeyWithoutPlaintext",
    ]
    resources = [local.central_cmk_arn]

    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["ecr.${local.aws_region}.amazonaws.com"]
    }
  }

  statement {
    sid     = "DescribeOncallTopic"
    effect  = "Allow"
    actions = ["sns:GetTopicAttributes", "sns:ListTagsForResource"]
    resources = [
      "arn:aws:sns:${local.aws_region}:${local.hipaa_account_id}:oncall-prod",
    ]
  }

  # R8.7. Lookup by name lists topics. GetTopicAttributes is not that call.
  statement {
    sid       = "ListTopics"
    effect    = "Allow"
    actions   = ["sns:ListTopics"]
    resources = ["*"]
  }

  statement {
    sid     = "PassTaskRoles"
    effect  = "Allow"
    actions = ["iam:PassRole"]
    resources = [
      aws_iam_role.job.arn,
      aws_iam_role.execution.arn,
      aws_iam_role.reaper_task.arn,
    ]

    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["ecs-tasks.amazonaws.com"]
    }
  }

  statement {
    sid       = "PassSchedulerRole"
    effect    = "Allow"
    actions   = ["iam:PassRole"]
    resources = [aws_iam_role.reaper.arn]

    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["scheduler.amazonaws.com"]
    }
  }
}

module "sanitize_release" {
  source = "../../modules/iam_github_role"

  role_name        = "github-actions-sanitize-release"
  role_description = "GitHub Actions OIDC role for the sanitize release. Trust is environment:production:ref:refs/tags/v*. Pushes quiver-sanitize and applies the image pin."

  oidc_provider_arn = data.aws_iam_openid_connect_provider.github.arn
  sub_claims = [
    "repo:${var.github_org}/${var.github_repo}:environment:production:ref:refs/tags/v*",
  ]
  job_workflow_ref = "${var.github_org}/${var.github_repo}/.github/workflows/release-prod.yml@refs/tags/v*"

  state_bucket_arn  = local.state_bucket_arn
  state_key_prefix  = "envs/sanitize/"
  state_kms_key_arn = local.central_cmk_arn

  ecr_repo_arns = [module.ecr.repository_arn]

  inline_policies = {
    sanitize-release = data.aws_iam_policy_document.sanitize_release.json
  }
}
