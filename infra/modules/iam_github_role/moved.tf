# Terraform 1.1 and later already moves a resource to its [0] address when
# count is added. This block records that move. The policy document is a data
# source. It is not in state, so it has no move.

moved {
  from = aws_iam_role_policy.state_access
  to   = aws_iam_role_policy.state_access[0]
}
