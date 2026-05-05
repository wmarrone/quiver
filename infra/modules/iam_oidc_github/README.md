# modules/iam_oidc_github

Creates the **singleton** GitHub Actions OIDC provider in the current AWS account. Pair with `modules/iam_github_role` to actually create the IAM roles that trust this provider.

## Singleton constraint

AWS allows exactly **one** OIDC provider per `(account, issuer URL)`. Invoke this module from **exactly one composition per account**:

- HIPAA-Production (`419022575367`): invoke from `envs/test/` (`test` is built before `prod`).
- `envs/prod/` reuses the provider via a data source:

  ```hcl
  data "aws_iam_openid_connect_provider" "github" {
    url = "https://token.actions.githubusercontent.com"
  }
  ```

  Then pass `data.aws_iam_openid_connect_provider.github.arn` to any `iam_github_role` invocations.

If you ever need to invoke this module from a brand-new account, that account just gets its own provider — there's no cross-account sharing.

## What it builds

- `aws_iam_openid_connect_provider` for `https://token.actions.githubusercontent.com`
- `client_id_list = ["sts.amazonaws.com"]` (AWS-fixed audience)
- `thumbprint_list` defaulted to GitHub's current + prior intermediates; `lifecycle.ignore_changes` so thumbprint rotations don't churn the resource

## Inputs

| Variable          | Default                    | Notes                                                                                                                         |
| ----------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `thumbprint_list` | GitHub's well-known SHA-1s | AWS no longer validates these against the actual chain (it uses its own trust store), but a non-empty list is still required. |

## Outputs

`provider_arn`, `provider_url`.
