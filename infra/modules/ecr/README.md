# modules/ecr

Single ECR repository with immutable tags, KMS encryption (central CMK), CVE scan-on-push, and a lifecycle policy that keeps recent images and expires the rest.

## What it builds

- `aws_ecr_repository` — `IMMUTABLE` tags, `KMS` encryption, scan-on-push
- `aws_ecr_lifecycle_policy` with two rules:
  1. Expire untagged images after `untagged_image_expiry_days` (default 7)
  2. Keep the most recent `image_retention_count` tagged images whose tags are listed as `sha-*`, `branch-*`, and `v*` (default 30); older tagged images expire. Amazon's rule is AND: an image is selected only when it matches every pattern, so a normal `sha-*` tag matches almost nothing. An OR reading selects an image that matches any one pattern. `v*` is not an exemption under that reading. A tag outside all three patterns, including `pinned-`, is selected by neither reading.

## Inputs (highlights)

| Variable                     | Default     | Notes                                                               |
| ---------------------------- | ----------- | ------------------------------------------------------------------- |
| `repository_name`            | —           | e.g. `quiver-api-test`                                              |
| `kms_key_arn`                | —           | Central CMK ARN                                                     |
| `image_tag_mutability`       | `IMMUTABLE` | Keep this on for any prod-bound repo                                |
| `scan_on_push`               | `true`      | Basic scanner; enhanced scanning is registry-level (separate setup) |
| `image_retention_count`      | `30`        | Tagged images kept                                                  |
| `untagged_image_expiry_days` | `7`         | Untagged image grace period                                         |

## Outputs

`repository_name`, `repository_arn`, `repository_url`, `registry_id`.

## Notes

- **No `force_delete`.** ECR `force_delete = true` is destructive and silently nukes images on `terraform destroy`. Default `false` makes us re-confirm.
- **Cross-account / cross-region pulls** are off — same-account pull only. The prod release workflow pulls from `quiver-api-test` and re-tags into `quiver-api-prod` within the same account, so no cross-account policy is needed today.
- **Enhanced Scanning** (Inspector v2) is a registry-level setting, not per-repo. Enable separately if/when we want continuous CVE scans.
