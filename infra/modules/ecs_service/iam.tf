data "aws_iam_policy_document" "task_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

# Task role: permissions the *application* needs at runtime. Inline policy comes
# from docs/iam/api-task-role.policy.json via the composition (templated with
# env/pool-id/account-id). Keeping the policy as a single inline document means
# updates to the file flow through Terraform without manual JSON wrangling here.
resource "aws_iam_role" "task" {
  name               = "${var.name_prefix}-api-task"
  description        = "ECS task role for ${var.name_prefix} API."
  assume_role_policy = data.aws_iam_policy_document.task_assume.json
}

resource "aws_iam_role_policy" "task_inline" {
  name   = "api-task"
  role   = aws_iam_role.task.id
  policy = var.task_role_policy_json
}

# Execution role: permissions ECS needs to *start* the task (pull image, fetch
# secrets referenced in the task def's `secrets` array, write to the log group).
# Today the API resolves secrets at runtime via the task role, so the execution
# role's GetSecretValue grant covers `var.execution_secret_arns` defensively —
# pass an empty list to grant nothing.

resource "aws_iam_role" "execution" {
  name               = "${var.name_prefix}-api-execution"
  description        = "ECS execution role for ${var.name_prefix} API (image pull + log push + boot-time secret reads)."
  assume_role_policy = data.aws_iam_policy_document.task_assume.json
}

data "aws_iam_policy_document" "execution_inline" {
  # ecr:GetAuthorizationToken is the AWS-documented exception to Resource:* —
  # the API itself doesn't accept resource-level scoping.
  statement {
    sid       = "EcrAuthToken"
    effect    = "Allow"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }

  statement {
    sid    = "EcrPull"
    effect = "Allow"
    actions = [
      "ecr:BatchCheckLayerAvailability",
      "ecr:GetDownloadUrlForLayer",
      "ecr:BatchGetImage",
    ]
    resources = [var.ecr_repository_arn]
  }

  statement {
    sid    = "Logs"
    effect = "Allow"
    actions = [
      "logs:CreateLogStream",
      "logs:PutLogEvents",
    ]
    # Flatten {primary + additional} groups into [arn, arn:*] tuples. The
    # `:*` form scopes to streams within the group; the bare ARN covers
    # actions like DescribeLogStreams that target the group itself.
    resources = flatten([
      for arn in concat([var.log_group_arn], var.additional_log_group_arns) :
      [arn, "${arn}:*"]
    ])
  }

  dynamic "statement" {
    for_each = length(var.execution_secret_arns) > 0 ? [1] : []
    content {
      sid       = "Secrets"
      effect    = "Allow"
      actions   = ["secretsmanager:GetSecretValue"]
      resources = var.execution_secret_arns
    }
  }

  dynamic "statement" {
    for_each = length(var.execution_secret_arns) > 0 ? [1] : []
    content {
      sid    = "SecretsKms"
      effect = "Allow"
      actions = [
        "kms:Decrypt",
      ]
      resources = [var.kms_key_arn]
    }
  }
}

resource "aws_iam_role_policy" "execution_inline" {
  name   = "api-execution"
  role   = aws_iam_role.execution.id
  policy = data.aws_iam_policy_document.execution_inline.json
}

# ECS Exec needs SSM messaging actions on the task role. Toggleable.
data "aws_iam_policy_document" "exec_command" {
  count = var.enable_execute_command ? 1 : 0

  statement {
    sid    = "AllowExecuteCommand"
    effect = "Allow"
    actions = [
      "ssmmessages:CreateControlChannel",
      "ssmmessages:CreateDataChannel",
      "ssmmessages:OpenControlChannel",
      "ssmmessages:OpenDataChannel",
    ]
    resources = ["*"]
  }
}

resource "aws_iam_role_policy" "exec_command" {
  count  = var.enable_execute_command ? 1 : 0
  name   = "ecs-exec"
  role   = aws_iam_role.task.id
  policy = data.aws_iam_policy_document.exec_command[0].json
}
