# Cross-account access role for Management-side ops that downstream envs need
# to drive from CI. The deploy-test (and later deploy-prod) GitHub Actions
# roles live in AA-HIPAA-Production; their AdministratorAccess managed policy
# lets them call sts:AssumeRole on this role, and once assumed they get the
# scoped Route53 permissions below in the Management account.
#
# Locally, developers don't go through this role — they use a separate SSO
# profile (`management_aws_profile`) that already authenticates directly
# against Management. The role is only relevant to CI.
#
# Re-apply bootstrap after the workload envs are up so this role exists with
# the correct trust policy. Empty principals list = role isn't created at all
# (the same shape as `cross_account_principal_arns` for the state bucket).

resource "aws_iam_role" "deploy_management" {
  count = length(var.deploy_management_role_principals) > 0 ? 1 : 0

  name        = "quiver-deploy-management"
  description = "Cross-account role assumed by HIPAA-Production deploy roles for Management-side ops (cross-account Route53 to the arwaud.com / arrowaud.io zones for ACM DNS validation and api/app A-aliases)."

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "AllowDeployRolesFromHipaaProd"
        Effect = "Allow"
        Principal = {
          AWS = var.deploy_management_role_principals
        }
        Action = "sts:AssumeRole"
      },
    ]
  })
}

# Inline policy: Route53 read + ChangeResourceRecordSets, scoped to `*`
# because Route53 List* / Get* / ListTagsForResource calls (which the
# Terraform AWS provider exercises every refresh against zones and records)
# don't accept hosted-zone-level resource conditions.
#
# Read actions are wildcarded (route53:Get*, route53:List*) instead of
# enumerated to stay ahead of the AWS provider adding new refresh-time
# read calls — first refresh hit a 403 on `route53:ListTagsForResource`
# from a hand-curated list, and chasing each new action one-at-a-time
# is whack-a-mole. Write stays explicit and limited to record-set
# changes (no zone create/delete, no DNSSEC, no traffic policies).
resource "aws_iam_role_policy" "deploy_management_inline" {
  count = length(var.deploy_management_role_principals) > 0 ? 1 : 0

  role = aws_iam_role.deploy_management[0].name
  name = "deploy-management-inline"

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "Route53Read"
        Effect = "Allow"
        Action = [
          "route53:Get*",
          "route53:List*",
        ]
        Resource = "*"
      },
      {
        Sid    = "Route53Write"
        Effect = "Allow"
        Action = [
          "route53:ChangeResourceRecordSets",
        ]
        Resource = "*"
      },
    ]
  })
}
