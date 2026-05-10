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

# Inline policy: the smallest set of Route53 actions that
# `data "aws_route53_zone"` + `aws_route53_record` need. List* actions don't
# accept resource-level scoping; the read/write ones are scoped to `*` for
# now and can be tightened to the specific hosted-zone ARNs later (the zone
# IDs are stable and the bootstrap can take them as another input).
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
          "route53:ListHostedZones",
          "route53:ListHostedZonesByName",
          "route53:GetHostedZone",
          "route53:ListResourceRecordSets",
          "route53:GetChange",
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
