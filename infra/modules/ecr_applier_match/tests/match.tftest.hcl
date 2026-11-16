run "sso_caller_passes" {
  command = plan

  variables {
    caller_arn       = "arn:aws:iam::000000000000:role/aws-reserved/sso.amazonaws.com/us-east-2/AWSReservedSSO_SanitizeApplier_abc"
    release_role_arn = "arn:aws:iam::000000000000:role/github-actions-sanitize-release"
    pattern          = "arn:aws:iam::000000000000:role/aws-reserved/sso.amazonaws.com/*/AWSReservedSSO_SanitizeApplier_*"
    role_arns = [
      "arn:aws:iam::000000000000:role/github-actions-sanitize-release",
      "arn:aws:iam::000000000000:role/github-actions-sanitize-release-build",
      "arn:aws:iam::000000000000:role/sanitize-job",
      "arn:aws:iam::000000000000:role/sanitize-operator",
    ]
  }

  assert {
    condition     = output.caller_may_write_repo_policy && !output.matches_stack_role
    error_message = "An SSO caller for the named permission set may write the policy, and the pattern must miss the stack roles."
  }
}

run "release_role_passes" {
  command = plan

  variables {
    caller_arn       = "arn:aws:iam::000000000000:role/github-actions-sanitize-release"
    release_role_arn = "arn:aws:iam::000000000000:role/github-actions-sanitize-release"
    pattern          = "arn:aws:iam::000000000000:role/aws-reserved/sso.amazonaws.com/*/AWSReservedSSO_SanitizeApplier_*"
    role_arns = [
      "arn:aws:iam::000000000000:role/github-actions-sanitize-release",
      "arn:aws:iam::000000000000:role/sanitize-operator",
    ]
  }

  assert {
    condition     = output.caller_may_write_repo_policy
    error_message = "The release role may write the repository policy."
  }
}

run "operator_and_job_fail" {
  command = plan

  variables {
    caller_arn       = "arn:aws:iam::000000000000:role/sanitize-operator"
    release_role_arn = "arn:aws:iam::000000000000:role/github-actions-sanitize-release"
    pattern          = "arn:aws:iam::000000000000:role/aws-reserved/sso.amazonaws.com/*/AWSReservedSSO_SanitizeApplier_*"
    role_arns = [
      "arn:aws:iam::000000000000:role/sanitize-job",
      "arn:aws:iam::000000000000:role/sanitize-operator",
    ]
  }

  assert {
    condition     = !output.caller_may_write_repo_policy && !output.matches_stack_role
    error_message = "The operator role does not match the permission set and does not match a stack role through this pattern."
  }
}

run "job_role_fails" {
  command = plan

  variables {
    caller_arn       = "arn:aws:iam::000000000000:role/sanitize-job"
    release_role_arn = "arn:aws:iam::000000000000:role/github-actions-sanitize-release"
    pattern          = "arn:aws:iam::000000000000:role/aws-reserved/sso.amazonaws.com/*/AWSReservedSSO_SanitizeApplier_*"
    role_arns = [
      "arn:aws:iam::000000000000:role/sanitize-job",
      "arn:aws:iam::000000000000:role/sanitize-operator",
    ]
  }

  assert {
    condition     = !output.caller_may_write_repo_policy
    error_message = "The job role may not write the repository policy."
  }
}

run "pattern_matching_a_stack_role_fails" {
  command = plan

  variables {
    caller_arn       = "arn:aws:iam::000000000000:role/sanitize-job"
    release_role_arn = "arn:aws:iam::000000000000:role/github-actions-sanitize-release"
    pattern          = "arn:aws:iam::000000000000:role/sanitize-*"
    role_arns = [
      "arn:aws:iam::000000000000:role/sanitize-job",
      "arn:aws:iam::000000000000:role/sanitize-operator",
    ]
  }

  assert {
    condition     = output.matches_stack_role
    error_message = "A pattern that matches a stack role is refused."
  }
}
