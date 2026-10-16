---
name: QVR-78 AWS security baseline
overview: Plan only. One implementation PR per row from brief v6. Mark applies the manual roots by hand. Mark's decisions 1–7 stay open.
todos:
  - id: 001a-pre-sa
    content: Hand root — Security-Audit OIDC provider and the two org-security roles
    status: pending
  - id: 001a-pre-bs
    content: Hand root — bootstrap state-bucket principals and quiver-org-security-mgmt
    status: pending
  - id: 001a
    content: Pipeline root, workflows, plan-summary, budget, HIPAA and drift roles
    status: pending
  - id: 001b-pre
    content: Hand — central CMK policy for EventBridge and the Security-Audit SNS source
    status: pending
  - id: 001b
    content: GuardDuty, alert topic, delete the unused security_baseline module
    status: pending
  - id: 001c-pre
    content: Hand — alias/qvr-audit-logs key and policy, plus the third-CMK docs
    status: pending
  - id: 001c
    content: Config bucket on the log key, recorders, Security Hub FSBP
    status: pending
  - id: 001d
    content: Inspector and scan_on_push false
    status: pending
  - id: 001e
    content: 365-day retention guard, Aurora log imports, trail bucket lifecycle only
    status: pending
  - id: 001e-kms
    content: Ordered trail KmsKeyId switch, bucket SSE-KMS, central CMK CloudTrail cleanup
    status: pending
  - id: 002
    content: Separate plan PR — Cognito MFA, after decisions 4 and 5
    status: pending
isProject: false
---

# QVR-78 AWS security baseline

Build contract for Ford. The row text is [brief v6](qvr_78_brief_v6.md). This page does not copy it. The citation check against `master` `32d54ea4` (pin `66d47f54`, infra unchanged) is [the open-questions note](qvr_78_open_questions.md).

Plan only. No `terraform apply`, no AWS role assumption, no workflow or Terraform edits in the plan PR. Mark merges. Each row is its own later PR, merged and checked before the next starts. Rows are not combined.

Account ids stay in the files that already commit them (`infra/security-audit/variables.tf`, `infra/bootstrap/variables.tf`, `AWS_ARCHITECTURE.md`). This page uses the brief's placeholders.

## Pending Mark

Card defaults are what the rows below are specified against. They are not rulings.

| # | Decision | What this plan does while it is open |
| --- | --- | --- |
| 1 | Standard-App included (card default: no) | `include_standard_app` defaults false. The log-key policy omits that account. `AWS_ARCHITECTURE.md` §1 already names the account. |
| 2 | Test CloudWatch retention 365 (card default: yes) | 001e moves test to 365. If Mark declines, test keeps 90 only through `policy/terraform/log_retention_exceptions.json`, and test flow logs get an explicit `90` so the module default of 365 does not sweep them up. |
| 3 | Trail object expiration (card default: 2190, floor 365) | `var.trail_log_expiration_days` default 2190, validation `>= 365`. |
| 4 | `DevLocal-ArrowAudiology`: delete or harden | No change. 002 gathers the evidence the brief names and waits. |
| 5 | Cognito (a) pool `ON` vs (b) app `amr` check | No flip. 002 describes both paths. |
| 6 | Alert mailbox (card: Mark's email only) | No address in git. 001b creates the topic and the rule. The email subscription waits for the address. |
| 7 | Drift roles call `secretsmanager:GetSecretValue` on db-credentials | No grant. `security-drift.yml` does not plan `envs/test` or `envs/prod`. The roles are still created, without that permission. |

## Conflicts, and where the plan puts them

v6 closed the two v5 conflicts (SSE-S3, and the pool formerly called `quiver-dev`). These are the remaining mismatches between v6 and the tree. None of them is a Mark decision.

| Conflict | Plan |
| --- | --- |
| `.cursor/rules/aws-hipaa-cloud.mdc` and `AWS_ARCHITECTURE.md` §3 say two CMK classes. Ruling 1 adds a third key. | 001c-pre updates both, adds ADR-0019, and adds a short section to `docs/secrets-and-encryption.md` (`pnpm updocs`). The log key is not the central CMK and not an app-fields key. |
| 001a's `checks` job lists `log-retention-guard`, and today's tree has defaults of 90. The job would be red, so 001a could not merge. | The guard job and the `org-security.yml` step land in 001e, the PR that makes the tree pass. 001a runs fmt, validate, tflint, pin-check, and the plan-summary fixtures. |
| The guard fails a module variable whose default is under 365 or whose validation is not `>= 365`. The brief names `network/variables.tf` only. `observability`, `cognito`, and `sftp_relay` are in the same position. | 001e edits those three variables in the same PR as the guard. |
| 001c says `config:*` on `qvr-config` is part of the 001a-pre-BS role, and that bullet list does not contain it. Combining it into the 001a-pre PR would mix rows. | The 001c PR adds the statement. Mark re-applies `infra/bootstrap` with the same runbook before the 001c pipeline apply. |
| The build-order cell says "org-security apply/plan". v4 removed the plan role. | Principals are apply, org-security drift, drift-test, and drift-prod. No plan role, no `pull_request` sub. |
| `aa-config-delivery-<suffix>` has no suffix. | Name `aa-config-delivery-us-east-2`, same region pattern as the state bucket. |
| `org-security` and `drift` GitHub environments do not exist. An auto-created environment has no branch rule, so the master-only gate is gone. | Mark creates both, deployment branches limited to `master`, before the 001a merge. The 001a PR records `gh api` output. |
| Ruleset `master-baseline` requires today's ci-pr job names only. A new job can fail and still not block merge. | When 001a and 001e add jobs, Mark adds those job `name:` values to `master-baseline`. Evidence is a `gh api` read in that PR. |
| The README re-apply sample lists only `github-actions-deploy-test`. The bucket policy replaces the principal list. A copy of that sample drops `github-actions-deploy-prod`. | 001a-pre-BS rewrites the sample to the full list. The pasted plan must still contain deploy-prod. |
| RDS log groups already exported at `aurora/main.tf:36` usually exist with no CMK. CloudWatch will not change `kms_key_id` if the provider plans a replace. 001e's done-when says 0 to destroy, and "2 imported". | `--pre aurora` is pasted in the 001e PR. Import count other than 2, or a `delete` on those groups, stops the PR. No `allow-destroy` is assumed. |
| 001e-kms (c) and (d) in one apply can install the PutObject deny before `UpdateTrail`, and the org trail stops delivering. | (c) is its own apply and its own done-when. (d) is a later apply. (e) is hand after (d). |
| `aws_cloudtrail` manages the whole trail. A naive resource diffs more than `kms_key_id`. | The 001e-kms plan shows one update on `AA-Org-Trail` and 0 destroys. Any other diff stops the apply. |
| Ruling 1 gives the apply role only `kms:DescribeKey` on the log key. `PutBucketEncryption` may also demand `GenerateDataKey`. The CloudTrail key statements grant `GenerateDataKey*` and `DescribeKey`, not `Decrypt`. | Do not widen either policy in advance. A deny or a `LatestDeliveryError` stops that PR for a hand amendment. |
| 001a declares `aws.hipaa`, and `quiver-org-security-hipaa` is created by deploy-test on the same merge. | 001a resources do not reference `aws.hipaa`. Terraform skips an unreferenced provider. The first assume is 001c, after the role exists. |
| `security_baseline` has no caller. With the toggle on it forces EBS malware and default Security Hub standards (CIS + FSBP), which rulings 2 and 4 reject. | 001b deletes the module and the `infra/README.md` bullet. |
| `trust-negative` must not remain, or a later PR job holds `id-token: write`. | Removed in the 001b PR. |
| ALB access-log lifecycle defaults to 90 (`ecs_alb` `access_logs_retention_days`, feature off). SFTP object expiration is 90 (`sftp_relay.tf:20`). State noncurrent versions expire at 90. None of these are `aws_cloudwatch_log_group`. | Unchanged. The guard does not see them. |
| Prod flow logs are 90 because neither env sets `flow_logs_retention_days`. The brief's "prod 365" list is observability, Cognito, and SFTP container logs, which are already 365. | The module default moves to 365 in 001e. Test picks it up on that merge's deploy-test. Prod picks it up on the next `v*` tag. |

`infra/modules/aurora/master_password.tf:26` is `aws_secretsmanager_secret_version.db_credentials` (API secret `module.secrets.db_credentials_arn`). Decision 7 is about that secret. Both envs set `manage_master_user_password = false`.

## Rulings 1–13

"Check" is the named test or command. "Fails when" is the change that makes that check fail.

| Ruling | Where it lives | Check | Fails when |
| --- | --- | --- | --- |
| 1 Standard-App excluded unless the flag is on | `infra/org-security/variables.tf` `include_standard_app`; 001c-pre key policy; member/enabler resources | `verify-baseline.sh --scope org` account set; key policy Sid review | Default flips to true, or a resource's `for_each` includes the Standard-App account while the variable is false |
| 2 FSBP only | `infra/org-security/securityhub.tf` | `get-enabled-standards` shows one subscription, FSBP v1.0.0, `READY` | `enable_default_standards = true`, or a CIS `aws_securityhub_standards_subscription` |
| 3 Config scope, daily ECS/ENI, own bucket, retention ≥ 365 | `config.tf` | `describe-configuration-recorders` recording mode; delivery `lastStatus = SUCCESS`; lifecycle ≥ 365 | Recorder is `ALL_SUPPORTED` with no frequency override, delivery uses the trail bucket, or expiration validates below 365 |
| 4 GuardDuty feature set | `guardduty.tf` | `get-detector` / feature API: S3, RDS login, Runtime (Fargate agent), Lambda `ENABLED`; EKS and EBS malware absent or `DISABLED` | An `aws_guardduty_detector_feature` flips one of those, or the deleted module's hardcoded EBS malware block returns |
| 5 KMS split | 001a state via existing `DecryptStateKms`; 001b-pre central CMK; 001c-pre log key; 001e Aurora groups use the central CMK and add no key-policy statement; 001e-kms (e) edits `Allow CloudTrail Service` | 001a-pre plan has 0 changes to `aws_kms_key_policy`; 001b-pre `get-key-policy`; 001c-pre five Sids; 001e-kms central policy after (e) | A state grant gains `kms:ViaService`; 001e adds a central-CMK statement for Aurora; (e) leaves `Allow CloudTrail Service` unconditional |
| 6 One human mailbox | `alerts.tf` subscription | SNS subscription count and the sample-finding email | A second subscription, or an address committed while decision 6 is open |
| 7 OIDC least privilege | `github_oidc.tf`, `org-security.yml`, bootstrap role policy | 001a done-whens 1 and 2; `pin-check`; IAM policy has no `organizations:*Policy*`, no account-lifecycle actions, no `*:*` | A `pull_request` sub, `id-token: write` on `checks`, or an Organizations policy action on `quiver-org-security-mgmt` |
| 8 Security-Audit role can write state | 001a-pre-BS bucket policy + module `DecryptStateKms` on the central CMK | 001a `terraform init` in CI; done-when 3 | Bucket policy omits the apply role (403 `HeadObject`), or a key-policy change is added for state |
| 9 Own Config bucket | `config.tf` bucket `aa-config-delivery-us-east-2` | Delivery channel bucket name; trail bucket policy unchanged in the 001c plan | Delivery channel points at `aa-central-audit-logs-2026` |
| 10 SSE-KMS on `alias/qvr-audit-logs`, bucket keys, no SSE-S3 | `log_kms.tf`; Config bucket; 001e-kms (d) | New Config object `ServerSideEncryption: aws:kms`; trail object the same after (d); `pin` of SSE algorithm in plan JSON | `sse_algorithm = "AES256"`, a missing `bucket_key_enabled`, or the central CMK used as the bucket key |
| 11 `UpdateTrail` on `AA-Org-Trail` only, then central statement cleanup | Bootstrap inline policy; 001e-kms (c) and (e) | IAM simulator or the policy JSON has one CloudTrail action on one trail ARN; `get-trail-status` after (c); central `get-key-policy` after (e) | `cloudtrail:*`, a second trail ARN, or (e) skipped |
| 12 `tfplan` kept 7 days (non-blocking) | `org-security.yml` `actions/upload-artifact` `retention-days: 7` | Artifact list on the apply run shows `tfplan`, `plan.txt`, `plan.json` | `retention-days` removed, or the binary `tfplan` omitted |
| 13 MFA on `quiver-prod` and `quiver-test`; `DevLocal-ArrowAudiology` is decision 4 | 002, `infra/envs/prod/cognito.tf`, `infra/envs/test/cognito.tf` | Done-when in 002; evidence appendix before any DevLocal change | A `quiver-dev` pool resource, or an MFA change while decisions 4 and 5 are open |

## 001a-pre-SA — hand, Security-Audit OIDC and roles

### Touched code

- New `infra/security-audit/github_oidc.tf`. `module "iam_oidc_github"` (`infra/modules/iam_oidc_github`) and two `module "iam_github_role"` (`infra/modules/iam_github_role`).
- `infra/security-audit/README.md` gains the runbook. Local state and `versions.tf:4-8` stay.
- Depends on the module trust at `iam_github_role/main.tf:17-22` (`StringLike` sub, `aud = sts.amazonaws.com`) and on `DecryptStateKms` at `main.tf:92-98` (central CMK ARN, no `kms:ViaService`). Service permissions use the module's `inline_policies`, not a fork.
- State bucket name and central CMK ARN come from variables this root already has, plus the bucket name `quiver-tfstate-mgmt-us-east-2`. No new key id is hardcoded.
- `infra/security-audit/main.tf` is not edited. The central key policy is a dependency that must show 0 changes.

Roles: `gha-org-security-apply` (state prefix `org-security/`, `state_read_only = false`) and `gha-org-security-drift` (`state_read_only = true`, `ReadOnlyAccess` + `SecurityAudit`). Subs are the two master environment subs from the brief. No `pull_request` sub.

### Rulings

| Requirement | Where | Check | Fails when |
| --- | --- | --- | --- |
| Done-when 1, OIDC provider | `github_oidc.tf` | `aws iam list-open-id-connect-providers` on the audit profile lists `token.actions.githubusercontent.com` | Provider URL or client id `sts.amazonaws.com` changes |
| Done-when 2, exact subs | role `sub_claims` | `get-role` trust document | A second sub, a `pull_request` sub, or `StringEquals` on `sub` |
| Done-when 3, central key untouched | plan summary pasted in the PR | 0 changes to `aws_kms_key_policy` | This PR edits `main.tf` |
| Ruling 5, state uses the existing module grant | `iam_github_role` | Policy JSON `DecryptStateKms` has no `kms:ViaService` | The module gains a ViaService condition, or this role gets a second state KMS statement |
| Ruling 7, no `*:*` | inline policy | Policy simulator / JSON review | `Action: "*"` or an unconditioned `iam:CreateServiceLinkedRole` |
| Ruling 10, log key is describe-only | inline statement on `arn:aws:kms:us-east-2:<security-audit-acct>:alias/qvr-audit-logs` | JSON has `kms:DescribeKey` only | `kms:PutKeyPolicy`, `kms:CreateGrant`, `kms:ScheduleKeyDeletion`, or `kms:Decrypt` on that key for either role |
| Drift has no log-key decrypt | drift role policy | No log-key statement on `gha-org-security-drift` | Any log-key action on the drift role |
| SNS data key, ViaService | apply inline, central CMK, `kms:ViaService = sns.us-east-2.amazonaws.com` | Statement present beside `DecryptStateKms`, not inside it | ViaService folded into `DecryptStateKms` (that would break state writes) |

Apply inline actions, all resource-scoped: `guardduty:*`, `securityhub:*`, `inspector2:*`, `config:*` on the names the later rows create; `iam:CreateServiceLinkedRole` with `iam:AWSServiceName` in `guardduty.amazonaws.com`, `securityhub.amazonaws.com`, `inspector2.amazonaws.com`, `config.amazonaws.com`, `malware-protection.guardduty.amazonaws.com`; `s3:*` on `aa-config-delivery-us-east-2` only; `s3:GetBucket*` and `s3:PutBucket{Lifecycle,Versioning,PublicAccessBlock,Policy,Encryption}` on `aa-central-audit-logs-2026` only; `events:*` and `sns:*` on `qvr-security-*`; `sts:AssumeRole` on `quiver-org-security-mgmt` and `quiver-org-security-hipaa` only.

### Security

Trust is GitHub OIDC for this repo, environment `org-security` or `drift`, ref `refs/heads/master` only. The drift role cannot write state (`state_read_only`). State objects use the central CMK through the module grant and `Enable IAM User Permissions` (`main.tf:58-66`); this row does not edit that statement. The log key does not exist yet; the alias ARN in IAM is inert until 001c-pre. No secrets, no access keys. Role ARNs are copied into GitHub repository variables later, not into GitHub secrets.

### Rollout

Mark applies by hand after the PR merges: SSO profile for Security-Audit, local state per the README, plan shows only the provider and two roles plus their policies, apply, paste the summary. Nothing lands on test or prod. The org-security pipeline cannot run until this apply and 001a-pre-BS are done.

## 001a-pre-BS — hand, bootstrap

### Touched code

- New `infra/bootstrap/org_security_role.tf`: `aws_iam_role.quiver_org_security_mgmt` and one inline policy. Pattern is `cross_account_role.tf` (`quiver-deploy-management`), which stays a Route53 role. Do not attach CloudTrail or Organizations to it.
- `infra/bootstrap/README.md` re-apply section (`:44-74`, sample at `:58-66`). The chicken-and-egg section heading is line 95; the sentence is line 97.
- `cross_account_principal_arns` stays the apply-time list (`variables.tf:36-54`). No default principals committed.
- Depends on the roles from 001a-pre-SA existing before they are named in the bucket policy (S3 `Invalid principal`, README line 68). Depends on deploy-test and deploy-prod already existing.

Trust: `gha-org-security-apply` and `gha-org-security-drift` only.

One role, `quiver-org-security-mgmt`, trusted by both org-security role ARNs (done-when 3). Read actions (`List*`, `Describe*`, `Get*`, `budgets:View*`, `cloudtrail:GetTrail`, `cloudtrail:GetTrailStatus` on `AA-Org-Trail`) allow both principals. Write actions (the register/deregister and enable/disable calls, `budgets` writes, `iam:CreateServiceLinkedRole`, `cloudtrail:UpdateTrail` on that one trail ARN) carry `aws:PrincipalArn` = the apply role only. Drift can assume the role and cannot call `UpdateTrail`. `aws.management` in the apply workflow assumes this role. Drift's management provider assumes the same role; the condition is what makes the session read-only.

Denied on both: `organizations:*Policy*`, `CreateAccount`, `InviteAccountToOrganization`, `RemoveAccountFromOrganization`, `LeaveOrganization`, any other `iam:*`.

`config:*` is not in this PR. It arrives with 001c.

### Rulings

| Requirement | Where | Check | Fails when |
| --- | --- | --- | --- |
| Done-when 1, bucket policy | `aws_s3_bucket_policy.tfstate` via `cross_account_principal_arns` | `get-bucket-policy` `AllowCrossAccountStateObjects` contains both org-security role ARNs | Either ARN missing. Account ids in a pasted policy are redacted |
| Done-when 2, init | 001a CI, after this apply | `terraform init` against `infra/org-security` | 403 `HeadObject` / `AccessDenied` (README `:70-74`) |
| Done-when 3, trust | `org_security_role.tf` | `get-role` on `quiver-org-security-mgmt` | A deploy-test ARN, a `pull_request` sub, or any principal other than the two org-security roles |
| Ruling 8 | this policy + `DecryptStateKms` | init succeeds and the central key policy is unchanged | A new key-policy statement "for state" |
| Ruling 11 | inline `cloudtrail:UpdateTrail` | Policy JSON | `cloudtrail:*` or a second resource ARN |
| deploy-prod survives | README sample and the pasted plan | Plan principals include `github-actions-deploy-prod` | The sample's deploy-test-only list is what Mark applies |

### Security

Trust is AWS-principal, not OIDC. Both org-security roles may assume `quiver-org-security-mgmt`. Write actions require `aws:PrincipalArn` of `gha-org-security-apply`. State prefix scoping stays on the caller role in Security-Audit; the bucket policy is bucket-wide for listed principals, which is the existing shape (`bootstrap/main.tf:140-178`). KMS for state stays the central CMK (`DenyUnencryptedObjectUploads` / `DenyWrongKmsKey`, `main.tf:98-133`). No secrets.

### Rollout

Mark, by hand, after 001a-pre-SA:

1. First re-apply: existing deploy-test, deploy-prod, `gha-org-security-apply`, `gha-org-security-drift`. Not drift-test or drift-prod (those roles do not exist). Paste the plan.
2. After 001a's deploy-test has created `github-actions-drift-test`: add that ARN. Paste the plan.
3. After the next `v*` release has created `github-actions-drift-prod`: add that ARN. Paste the plan.

Nothing in this row applies through deploy-test or release-prod. Dropping step 2 or 3 leaves that drift role unable to read state. While decision 7 is open the drift workflow does not assume them; the bucket grants are still required before a later accept.

## 001a — pipeline root

### Touched code

New root `infra/org-security/`:

- `versions.tf` (`required_version = "= 1.10.0"`, AWS provider `~> 5.70`)
- `backend.tf` (`key = "org-security/terraform.tfstate"`, `use_lockfile = true`, `kms_key_id` = central CMK)
- `providers.tf` (default = Security-Audit via the OIDC role already assumed in the workflow, `allowed_account_ids`; `aws.management` assumes `quiver-org-security-mgmt`; `aws.hipaa` block present and unreferenced)
- `variables.tf` with the five flags defaulting false, plus `trail_log_expiration_days` and `config_log_expiration_days` (validation `>= 365`; trail default 2190)
- `budget.tf` only. `guardduty.tf`, `config.tf`, `securityhub.tf`, `inspector.tf`, `trail_bucket.tf`, `alerts.tf` are created by their own rows
- `.terraform.lock.hcl` for `linux_amd64` and `darwin_arm64`
- `.tflint.hcl`, `README.md`

Also:

- `.github/workflows/org-security.yml` and `.github/workflows/security-drift.yml`. Every `uses:` is a full commit SHA with a `# vX.Y.Z` comment.
- `scripts/security/verify-baseline.sh`, `scripts/security/plan-summary.sh`, `scripts/security/plan-summary.test.sh`, `scripts/security/testdata/plan-delete.json`, `plan-replace.json`, `plan-noop.json`.
- `infra/envs/test/iam_github.tf`: `aws_iam_role.quiver_org_security_hipaa` (AWS trust, not `iam_github_role`) and `module "iam_drift_test_role"` (`iam_github_role`, `state_read_only = true`, prefix `envs/test/`, central CMK, `ReadOnlyAccess`).
- `infra/envs/prod/iam_github.tf`: `module "iam_drift_prod_role"` the same way for `envs/prod/`. This resource is in the prod composition, so it is created on the next `v*` tag, not on this merge.
- A final `run` step in `deploy-test.yml` after the digest apply (`:264-272`) and in `release-prod.yml` after "Terraform apply (digest pin)" (`:328-337`): `scripts/security/verify-baseline.sh --scope test-env` or `--scope prod-env`. `run` steps need no action SHA.

`iam_github.tf:5-8` (no pull-request plan role) stays. Prod keeps data-sourcing the OIDC provider (`prod/iam_github.tf:18-20`).

`quiver-org-security-hipaa` is one role, trusted by both org-security ARNs. Read Config actions on recorder and delivery channel `qvr-config` allow both. `config:Put*` / `config:Start*` / `config:Stop*` and `iam:CreateServiceLinkedRole` for `config.amazonaws.com` carry `aws:PrincipalArn` = the apply role only. The recorder names do not exist until 001c; the policy may name them now. No `GetSecretValue`.

### Rulings

| Requirement | Where | Check | Fails when |
| --- | --- | --- | --- |
| Done-when 1, PR job has no AWS | `checks` job | Step `aws sts get-caller-identity` fails the job if it succeeds | The job gains `id-token: write`, a role, or static keys |
| Done-when 2, negative trust | one-off job `trust-negative` on the 001a PR only | Logs show `AccessDenied` on `AssumeRoleWithWebIdentity` for both roles; the assertion fails the job if either assume works | The assertion is removed, or the job treats AccessDenied as success |
| Done-when 2, dispatch half | `drift` environment | A `workflow_dispatch` from a non-master branch is rejected before assume | The environment has no master-only deployment branch rule |
| Done-when 3, first apply | `apply` job | Artifact uploaded, `plan-summary` passes, apply exits 0 | Init 403, or `plan-summary` skipped |
| Done-when 4, drift | budget limit edited by hand in Management, then reverted | `workflow_dispatch` of `security-drift.yml`: `tf-drift[org-security]` exits 2, then a later run exits 0 | `-detailed-exitcode` removed, or exit 2 ignored |
| Done-when 5 | `budget.tf` | `aws budgets describe-budgets` lists `qvr-security-baseline` | Budget name or provider alias changes |
| Done-when 6, pins | both new workflows | `grep -nE 'uses: [^@]+@v[0-9]'` exits 1 (no matches) in `checks` | A `@vN` action tag |
| Done-when 7 | `security-drift.yml` matrix | Env rows absent while decision 7 is open. The PR description says "excluded, decision 7". After a `v*`, drift-prod's absence is still correct until decision 7 | The matrix plans `envs/test` or `envs/prod` with no `GetSecretValue` grant (plan fails on `db_credentials`) or with a grant added early |
| Done-when 8 | `release-prod.yml` step | The next release log contains `verify-baseline --scope prod-env` | The step is placed before the apply, or dropped |
| Done-when 9 | human PR comment ~day 14 | Cost Explorer, Management, this service. Expect ~$0 | Comment missing, or over the high end with no follow-up |
| Done-when 10 | `plan-summary.sh` + fixtures, run from `checks` with no AWS | `plan-delete.json` and `plan-replace.json` (`["delete","create"]`) exit non-zero; both pass when the label input is `allow-destroy`; `plan-noop.json` exits 0; a delete with the label input omitted exits non-zero | Replace treated as safe, or a missing label defaults to allow |
| Done-when 11 | apply step | `terraform apply -input=false tfplan` on that file, no second plan. Log add/change/destroy counts equal the plan. Stale-plan error fails the job | `terraform apply -auto-approve` without `tfplan`, or counts parsed from a different plan |
| Ruling 7 | workflow `on:` | No `workflow_dispatch` on `org-security.yml`. `checks` has no `id-token` | Dispatch added "for convenience" |
| Ruling 8 | `backend.tf` | Init in the apply job | `kms_key_id` omitted (bucket deny) or key prefix other than `org-security/` |
| Ruling 12 | upload-artifact | `retention-days: 7` and the binary `tfplan` | Retention left at the action default, or only the text plan uploaded |
| Code-owner evidence | 001a PR body | `gh api` read of ruleset `master-review` (`require_code_owner_review: true`) | The evidence is a screenshot of CODEOWNERS with no ruleset read |
| Flags default off | `variables.tf` | `terraform validate` and a plan with no `-var` shows no GuardDuty/Config/Inspector/Security Hub | A flag defaults true |

`plan-summary` looks up the merged PR's labels with `pull-requests: read`. Lookup failure with a delete or replace in the plan fails the job. The fixture test covers the label input; the workflow always passes it.

`trust-negative` is the only 001a job with `id-token: write` on a pull request. It is deleted in 001b.

Budget: `aws_budgets_budget.qvr_security_baseline` on `aws.management`, monthly `COST`, $150, services GuardDuty, Security Hub, Inspector, Config, CloudWatch, S3, actual > 80% and forecasted > 100%. The notification needs the one mailbox from decision 6. That address is not in this plan, and 001a does not apply with an empty subscriber list or a guessed address. One subscriber when Mark supplies it. No second subscriber (ruling 6).

### Security

Apply job: `environment: org-security`, `id-token: write`, assumes `gha-org-security-apply` only. Drift job: `environment: drift`, assumes `gha-org-security-drift` for the org-security matrix row. State key `org-security/terraform.tfstate` in the Management bucket, central CMK, `use_lockfile`. HIPAA drift roles, when later used, get `s3:Get*`/`List*` and `kms:Decrypt`/`DescribeKey` on the central CMK only, prefix `envs/<env>/`, covered by `AllowHipaaProdWorkloads` (`main.tf:147-170`, ViaService includes S3). No `GetSecretValue`. No GitHub secrets. Repository variables hold role ARNs: `AWS_ORG_SECURITY_APPLY_ROLE_ARN`, `AWS_ORG_SECURITY_DRIFT_ROLE_ARN`.

`security-drift.yml` schedules `0 11 * * *` and allows `workflow_dispatch`. Exit code 2 or 1 fails `tf-drift`. Publishing to `qvr-security-alerts` is added in 001b; until then failure mail is GitHub's notification.

### Rollout

Mark, before merge: create GitHub environments `org-security` and `drift`, deployment branches = `master` only. Add the new required check contexts to `master-baseline` once the job names exist.

On merge, after Mark has supplied the budget mailbox: `org-security.yml` apply creates the budget in Management. deploy-test creates `quiver-org-security-hipaa` and `github-actions-drift-test`. Mark then does bootstrap re-apply step 2.

On the next `v*` tag: release-prod creates `github-actions-drift-prod` and runs `verify-baseline --scope prod-env`. Mark then does bootstrap re-apply step 3. Prod AWS otherwise unchanged by this row.

## 001b-pre — hand, central CMK alert statements

### Touched code

- `infra/security-audit/main.tf` locals: new `sns_source_account_ids` = HIPAA, Management, Security-Audit. `service_principal_workload_account_ids` and `log_group_arns` (`:42-49`) stay HIPAA + Management so Aurora log ARNs do not grow.
- `AllowSnsEncryptForWorkloadAccounts` (`:208-229`) switches its `aws:SourceAccount` to `sns_source_account_ids`.
- New Sid `AllowEventBridgeToSecurityAlerts`: principal `events.amazonaws.com`, `kms:GenerateDataKey*` and `kms:Decrypt`, `aws:SourceAccount = var.audit_account_id`.
- README statement table.
- Depends on the central key remaining in this root's local state. No org-security resources.

### Rulings

| Requirement | Where | Check | Fails when |
| --- | --- | --- | --- |
| Done-when 1 | key policy | `get-key-policy` shows `AllowEventBridgeToSecurityAlerts` and Security-Audit in the SNS `SourceAccount` | Either diff missing |
| Done-when 2 | end to end with 001b | Sample finding email. Publish fails closed without this statement | 001b is applied first |
| Done-when 3 | plan diff | `Enable IAM User Permissions` unchanged | That Sid's actions or principal change |
| Ruling 5, Aurora needs no new statement | `AllowCloudWatchLogsEncryptForWorkloadAccounts` (`:179-201`) | Plan shows no diff on that Sid or on `log_group_arns` | Security-Audit is added to `log_group_arns` "just in case" |
| CloudFront statement unchanged | `AllowCloudFrontDecryptS3OriginsInWorkloadAccounts` | Absent from the diff | The new local is wired to CloudFront |

### Security

Hand apply, Security-Audit local state, same as 001a-pre-SA. The new statement is a service principal plus `aws:SourceAccount`, the same shape as the existing SNS statement. No workload root grant. No secrets. `Enable IAM User Permissions` stays the admin break-glass for this key.

### Rollout

Mark, by hand, after 001b-pre merges and before 001b's pipeline apply. Plan shows one in-place `aws_kms_key_policy` update with those two diffs. Paste the summary. No test or prod apply.

## 001b — GuardDuty and alerts

### Touched code

- `infra/org-security/guardduty.tf`, `alerts.tf`.
- `scripts/security/verify-baseline.sh` gains the GuardDuty checks.
- Delete `infra/modules/security_baseline/` (no `module "security_baseline"` caller) and the bullet at `infra/README.md:16`. Org-security README says the org trail stays the only trail.
- Remove job `trust-negative` from `org-security.yml`.
- Depends on 001b-pre (central CMK allows EventBridge and SNS in Security-Audit) and on the apply role's GuardDuty and SNS permissions.

Resources: `aws_guardduty_organization_admin_account` on `aws.management` (admin = Security-Audit); detector, org configuration `auto_enable_organization_members = "NEW"`, and `aws_guardduty_member` for in-scope accounts on the default provider. Features via `aws_guardduty_detector_feature`: S3 data events, RDS login, Runtime monitoring with ECS Fargate agent management, Lambda network logs enabled; EKS and EBS malware not enabled. `include_standard_app` adds that account only when true (decision 1).

`aws_sns_topic.qvr_security_alerts` with the central CMK (not the log key), `aws_sns_topic_subscription` omitted until decision 6, `aws_cloudwatch_event_rule` for GuardDuty severity ≥ 7 targeting the topic. `depends_on` for disable: members → org configuration → detector → delegated admin.

### Rulings

| Requirement | Where | Check | Fails when |
| --- | --- | --- | --- |
| Done-when, detectors | `verify-baseline.sh` post-apply | One detector `ENABLED` per in-scope account; delegated admin = Security-Audit; members `Enabled`; the ruling 4 features `ENABLED` | A feature block copied from `security_baseline/main.tf` (EBS malware hardcoded on) |
| 0 to destroy | `plan-summary` | First plan has no `delete` | An import was skipped after `--pre guardduty` found a detector |
| Sample email | Mark, `aws guardduty create-sample-findings` in Security-Audit | Email arrives. Blocked on decision 6 until the subscription exists | The subscription is pointed at a second address |
| Disable artifact | master `apply` job, extra plan `-var enable_guardduty=false`, not applied | Artifact deletes only GuardDuty resources and the GuardDuty EventBridge rule | The plan deletes the topic, the budget, or the log key |
| Day-14 | PR comment | Cost Explorer vs the brief's GuardDuty row ($15–35 HIPAA, $3–8 audit, $3–8 management) | Over the high end and no follow-up |
| Ruling 1 | member `for_each` | Standard-App absent from the plan | Flag default true |
| Ruling 6 | subscription resource | Count 0 while decision 6 is open; count 1 after | A second `aws_sns_topic_subscription` |
| `trust-negative` gone | `org-security.yml` | `checks` still has no `id-token: write`. No job on `pull_request` has it | The job remains |

### Security

Pipeline apply as 001a. SNS encryption is the central CMK; the key policy from 001b-pre is what allows EventBridge to publish. The apply role's SNS KMS statement keeps `kms:ViaService`. No secrets. Findings email is the only human path once decision 6 is set.

### Rollout

On merge, `org-security.yml` applies GuardDuty in Security-Audit and the delegated admin in Management. Members in HIPAA use the org admin APIs from Security-Audit, not `aws.hipaa`. No test or prod composition change. Mark sends the sample finding after the subscription exists.

## 001c-pre — hand, `alias/qvr-audit-logs`

### Touched code

- New `infra/security-audit/log_kms.tf`: `aws_kms_key.audit_logs` (`enable_key_rotation = true`, `deletion_window_in_days` 30, `lifecycle { prevent_destroy = true }`), `aws_kms_alias.audit_logs` name `alias/qvr-audit-logs`, `aws_kms_key_policy.audit_logs`.
- `infra/security-audit/README.md`: this root creates this key. It still does not create the central CMK. App-fields keys stay in `app_fields_kms.tf`.
- `.cursor/rules/aws-hipaa-cloud.mdc` and `AWS_ARCHITECTURE.md` §3: third class, Security-Audit, us-east-2, alias `alias/qvr-audit-logs`. Workload accounts and deploy roles are not principals. Central CMK rules are unchanged. No key id hardcoded before apply; the doc cites the alias and says the ARN is `terraform output` after the hand apply.
- `docs/adr/0019-audit-log-kms-key.md` (next free number if 0019 is taken). Decision: audit logs use this key so `AllowHipaaProdWorkloads` cannot decrypt them. Update the ADR index.
- `docs/secrets-and-encryption.md` short section, then `pnpm updocs`. That page is on the operator-docs manifest. Do not link `AGENTS.md` from it.
- Central `aws_kms_key_policy` is not edited. Org-security does not manage this key. It reads the alias with `data.aws_kms_alias` starting in 001c.

Key policy, exactly these Sids:

1. `EnableSecurityAuditAdmin` — `kms:*` for `<security-audit-acct>` root.
2. `AllowCloudTrailEncrypt` — `cloudtrail.amazonaws.com`, `kms:GenerateDataKey*`, `aws:SourceArn` = the `AA-Org-Trail` ARN, `aws:SourceAccount` = `<mgmt-acct>`, encryption context `aws:cloudtrail:arn` like that trail in any region.
3. `AllowCloudTrailDescribeKey` — `kms:DescribeKey`, same SourceArn and SourceAccount.
4. `AllowConfigDelivery` — `config.amazonaws.com`, `kms:GenerateDataKey` and `kms:Decrypt`, `aws:SourceAccount` in HIPAA, Management, and Security-Audit, `aws:SourceArn` like those accounts' Config ARNs in us-east-2. Standard-App only after decision 1 is yes, as a later hand apply.
5. `AllowLogReadersDecrypt` — Security-Audit root, `kms:Decrypt` and `kms:DescribeKey`, `kms:ViaService = s3.us-east-2.amazonaws.com`, `kms:CallerAccount` = `<security-audit-acct>`.

No HIPAA root, no Management root, no deploy-role principal.

### Rulings

| Requirement | Where | Check | Fails when |
| --- | --- | --- | --- |
| Done-when 1 | `log_kms.tf` | `describe-key --key-id alias/qvr-audit-logs` Enabled, rotation on | Rotation off, or the alias points at the central CMK |
| Done-when 2 | key policy | Exactly the five Sids; no HIPAA or Management principal | A sixth statement, or `AllowHipaaProdWorkloads` copied onto this key |
| Done-when 3 | apply-role IAM from 001a-pre-SA | Policy simulator: `PutKeyPolicy` on this key is deny | The apply role's inline policy gains `kms:Put*` |
| Ruling 1 | Sid 4 account list | Standard-App absent | Decision 1's account added while the flag is still false |
| Ruling 5 and 10 | this file vs `main.tf` | Central `aws_kms_key_policy` has 0 changes in the plan | The CloudTrail statement on the central key is edited in this PR (that is 001e-kms (e)) |
| Docs match the rule | ADR-0019, `aws-hipaa-cloud.mdc`, `AWS_ARCHITECTURE.md` | Grep shows the third class and still forbids SSE-S3 for these buckets | The key is documented as a use of the central CMK |

### Security

Hand apply, local state. Losing `EnableSecurityAuditAdmin` makes the key unmanageable; the plan must show that statement. `prevent_destroy` stops a later flag from deleting it. Readers in Security-Audit decrypt only through S3, and only if their IAM grants `kms:Decrypt`. Workload roles cannot be given decrypt by an IAM policy in HIPAA, because the key policy never delegates to that account. No secrets. The key id is an output, not a committed UUID, until the hand apply has happened. 001c consumes the alias.

### Rollout

Mark, by hand, after this PR merges, before 001c and before 001e-kms. Plan shows the new key, alias, and policy only. Paste the summary. No test, prod, or org-security apply.

## 001c — Config bucket and Security Hub

### Touched code

- `infra/org-security/config.tf`, `securityhub.tf`.
- `data.aws_kms_alias.audit_logs` name `alias/qvr-audit-logs` on the default provider.
- `infra/bootstrap/org_security_role.tf`: `config:*` on recorder and delivery channel named `qvr-config` in Management. Mark re-applies bootstrap first.
- `verify-baseline.sh` gains Config and Security Hub checks.
- Depends on 001c-pre (key and Sid 4) and on `quiver-org-security-hipaa`'s `config:*` from 001a.

Bucket `aa-config-delivery-us-east-2` in Security-Audit: versioning, all public-access blocks, SSE-KMS with the log key, `bucket_key_enabled = true`, lifecycle expiration `var.config_log_expiration_days` (≥ 365), `prevent_destroy`. Bucket policy: `config.amazonaws.com` `GetBucketAcl`, `ListBucket`, `PutObject` with `aws:SourceAccount` and `aws:SourceArn` for in-scope accounts and `s3:x-amz-acl = bucket-owner-full-control`; denies copied from `bootstrap/main.tf:98-133` (non-KMS put, wrong key id) plus non-TLS. Delivery channel `s3_kms_key_arn` is the log key ARN (the key id, not the alias: delivery channels want the key ARN from the data source).

Recorders named `qvr-config` on the default provider, `aws.management`, and `aws.hipaa`. Recording group is the FSBP resource types this estate actually has (the 001c PR lists the types and the controls left without data, per Bob answer 3). `recording_mode` continuous, with daily overrides for `AWS::ECS::TaskDefinition`, `AWS::ECS::Service`, `AWS::EC2::NetworkInterface`. Global types recorded in us-east-2 only. `depends_on` for disable: recorder status → delivery channel → recorder, and the delegated admin last.

Security Hub: `aws_securityhub_organization_admin_account` on `aws.management`; account with `enable_default_standards = false`; org configuration; finding aggregator home us-east-2; one `aws_securityhub_standards_subscription` for FSBP v1.0.0. EventBridge rule for CRITICAL/HIGH, FAILED, ACTIVE, to `qvr-security-alerts`.

### Rulings

| Requirement | Where | Check | Fails when |
| --- | --- | --- | --- |
| Done-when, encryption | a new object in the Config bucket | `ServerSideEncryption` is `aws:kms` and the key id is the log key | SSE-S3, or the central CMK |
| Done-when, recorder and delivery | `verify-baseline.sh` | `recording: true` and both delivery `lastStatus = SUCCESS` per in-scope account | A recorder missing in HIPAA or Management |
| Done-when, Hub | script | FSBP `READY`, one aggregator, delegated admin = Security-Audit | A second standards subscription |
| 0 to destroy | `plan-summary` | `--pre config` output pasted; imports for anything found | A recorder already in an account is created instead of imported |
| Disable artifact | `-var enable_config=false` and `-var enable_securityhub=false` plans, not applied | Each deletes only that service and its EventBridge rule. The bucket has `prevent_destroy`, so the config-off plan must not destroy the bucket | The plan destroys the bucket or the log key |
| Day-14 | PR comment | Brief's Config and Security Hub rows | Over the high end and no scope follow-up (Config scope first) |
| Ruling 2 | `securityhub.tf` | `enable_default_standards = false` and one subscription | CIS ARN added |
| Ruling 3 | recorder `recording_mode` | Daily overrides present for the three types | Overrides removed to "simplify" |
| Ruling 9 | delivery channel | Bucket name is `aa-config-delivery-us-east-2` | Trail bucket name |
| Ruling 10 | encryption resource | `sse_algorithm = "aws:kms"`, `bucket_key_enabled = true` | `AES256` |
| Bootstrap hand before pipeline | `org_security_role.tf` | 001c PR contains Mark's pasted bootstrap plan | Pipeline apply runs first and the Management recorder gets 403 |

### Security

Org-security apply writes the bucket and the Security-Audit recorder with the apply role (`config:*`, `s3:*` on this bucket name, `kms:DescribeKey` on the log key). Management recorder uses `quiver-org-security-mgmt` after the hand re-apply. HIPAA recorder uses `quiver-org-security-hipaa`. Config delivers as `config.amazonaws.com` under Sid 4; the Config service-linked role gets no KMS grant. No secrets. Standard-App stays out (decision 1).

### Rollout

Mark re-applies bootstrap (Config statements only; principal list unchanged) and pastes the plan. Then the merge's `org-security.yml` apply creates the bucket, recorders, and Security Hub. No `envs/test` or `envs/prod` change. HIPAA resources are created through `aws.hipaa` from this pipeline, not by deploy-test.

## 001d — Inspector and `scan_on_push`

### Touched code

- `infra/org-security/inspector.tf` and an Inspector EventBridge rule in `alerts.tf` (CRITICAL → the same topic).
- `verify-baseline.sh`.
- `scan_on_push = false` at `infra/envs/test/ecr.tf:8`, `infra/envs/prod/ecr.tf:8`, `infra/envs/prod/ecr_sftp.tf:8`.
- `infra/modules/ecr/variables.tf` default of `scan_on_push` from `true` to `false`, so a later repository does not turn basic scan back on. The module README table updates with it.
- Depends on the apply role's `inspector2:*` and on `aws.management` delegated-admin permissions from 001a-pre-BS. ECR resources are the test composition (merge) and the prod composition (tag).

Resources: `aws_inspector2_delegated_admin_account` on `aws.management`; enabler for ECR, LAMBDA, and EC2 for in-scope accounts; org configuration auto-enable; member associations. `depends_on`: members → org configuration → enabler → delegated admin. Standard-App only with the flag.

### Rulings

| Requirement | Where | Check | Fails when |
| --- | --- | --- | --- |
| Done-when, org | `verify-baseline.sh` after org-security apply | `batch-get-account-status` ECR, LAMBDA, EC2 `ENABLED` for in-scope accounts | EC2 omitted, or Standard-App included |
| 0 to destroy | `plan-summary` | `--pre inspector` pasted | A found enabler is created instead of imported |
| Test | deploy-test log | ECR `scan_on_push` apply and `verify-baseline --scope test-env` green | The test call site stays `true` |
| Prod | the next `release-prod.yml` log | `scanOnPush=false` on both prod repositories, and the current prod API image `scanStatus ACTIVE` | The check runs in org-security at merge time, while prod has not applied yet |
| Until that tag | prod AWS | Basic scan-on-push may remain. The script's `org` scope must not require prod `scanOnPush=false` | `org` scope fails the 001d merge |
| Disable artifact | `-var enable_inspector=false` plan, not applied | Deletes Inspector resources and the Inspector rule only | The plan also deletes ECR |
| Day-14 | PR comment | Brief's Inspector row | Over the high end and no follow-up |
| Ruling 1 | enabler account list | Flag false keeps three accounts | A hardcoded fourth account |

### Security

Pipeline apply for the org resources. `scan_on_push` is an ECR API attribute on repositories the deploy roles already manage; it does not widen IAM. Image findings go to the same SNS topic. No secrets. No change to the log key.

### Rollout

On merge: org-security enables Inspector for in-scope accounts, and deploy-test sets test `scan_on_push` false. Prod repositories stay scan-on-push until the next `v*` tag, which applies `ecr.tf` and `ecr_sftp.tf` and runs `--scope prod-env`. Mark does not hand-apply this row.

## 001e — retention, Aurora imports, trail lifecycle

### Touched code

CloudWatch, same PR as the guard so `checks` is green:

- `infra/modules/network/variables.tf:55-58`: default 365, validation `>= 365`. Callers in `envs/test/network.tf` and `envs/prod/network.tf` already pass the central CMK and do not set retention, so both inherit 365.
- `infra/modules/observability/variables.tf` `log_retention_days`: default 365, validation `>= 365`. README table. `infra/envs/test/observability.tf:9` set to 365. Prod `:9` is already 365; the comment on line 8 is updated.
- `infra/modules/cognito/variables.tf` `log_retention_days`: default 365. Validation stays inside the CloudWatch allow-list and adds `>= 365` (drops 0 and 90). README. `infra/envs/test/cognito.tf:27` set to 365. Prod `:32` stays 365.
- `infra/modules/sftp_relay/variables.tf` `log_retention_days`: keep default 365, add validation `>= 365`. `object_retention_days` stays 90.
- `infra/envs/prod/README.md` retention row, and the test README if it states 90 for these groups.
- If decision 2 is declined before this PR merges: do not make the edits in the two test env files; add those addresses to the exception file; set `flow_logs_retention_days = 90` on the test network module only. The exception file is otherwise empty.

Aurora:

- `infra/modules/aurora`: `aws_cloudwatch_log_group` for `error` and `slowquery`, names `/aws/rds/cluster/${aws_rds_cluster.this.cluster_identifier}/{error,slowquery}`, `retention_in_days` from a new variable default 365 with validation `>= 365`, `kms_key_id = var.kms_key_arn` (central CMK). No `depends_on` linking the groups to the cluster. Cluster id in Terraform is `quiver-test-aurora` and `quiver-prod-aurora` (`name_prefix` + `-aurora`).
- `import` blocks in `infra/envs/test` and `infra/envs/prod` for those four groups. Ids confirmed by `--pre`, not assumed from this paragraph if the live name differs.

Guard:

- `.github/workflows/ci-pr.yml` job `log-retention-guard` on PRs that touch `infra/**`. Pinned conftest (version and checksum recorded in the PR, not a floating download), `--parser hcl2`, paths `infra/envs/test`, `infra/envs/prod`, `infra/modules`.
- `policy/terraform/log_retention.rego`, `policy/terraform/log_retention_exceptions.json` (empty unless decision 2), `policy/terraform/testdata/bad_log_group.tf` (90 days, no `kms_key_id`), `good_log_group.tf`.
- `conftest verify` in that job. `org-security.yml` `checks` gains the same step.
- Mark adds the job name to ruleset `master-baseline`.

Trail bucket, encryption unchanged:

- `infra/org-security/trail_bucket.tf` on the default (Security-Audit) provider. Import bucket, versioning, public-access block, and bucket policy verbatim. Add lifecycle: Glacier IR at 90 days, expire at `var.trail_log_expiration_days`, noncurrent expire 365. `prevent_destroy` on the bucket. No `aws_s3_bucket_server_side_encryption_configuration` in this PR.
- `verify-baseline.sh` checks the lifecycle is ≥ 365 and that bucket encryption is still whatever `--pre` recorded (SSE-S3 until 001e-kms).

`envs/dev` is outside the guard paths. It has no CloudWatch log groups.

### Rulings

| Requirement | Where | Check | Fails when |
| --- | --- | --- | --- |
| Guard fails closed | `conftest verify` | `bad_log_group.tf` fails; `good_log_group.tf` passes; the tree passes | The bad fixture is deleted, or the policy ignores a variable default |
| Guard sees the three extra variables | rego over `infra/modules/**` | A temporary default of 90 on `observability` `log_retention_days` fails CI | The policy only matches literals |
| Exceptions | `log_retention_exceptions.json` | Empty file. A 90-day group not listed fails | An entry added without decision 2 |
| Trail import | `trail_bucket.tf` plan | Bucket, versioning, PAB, and policy imported; only lifecycle changes; 0 destroy; encryption resource absent | The plan recreates the bucket or changes the policy |
| Trail still delivers | after apply | `get-trail-status` `LatestDeliveryTime` advances | Lifecycle expiration under 365, or a policy edit |
| Test Aurora | deploy-test plan | `2 imported, 0 to add, 0 to destroy`, 0 changes to `aws_rds_cluster`; `--scope test-env` retention ≥ 365 and KMS on every group | A `delete` on a log group (KMS replace), or an import count other than 2 |
| Prod Aurora and flow logs | the `v*` release that contains this commit | Same import counts; `--scope prod-env` green | Prod imports applied by a laptop `terraform apply` ahead of the tag |
| Ruling 5 | Aurora `kms_key_id` | Central CMK. No new statement in `security-audit/main.tf` | Groups encrypted with the log key, or a key-policy edit "because the plan failed" |
| Ruling 3 / decision 3 | trail lifecycle | `var.trail_log_expiration_days` ≥ 365, default 2190 | Default 90 copied from the state bucket |
| Day-14 | PR comment | Brief's CloudWatch and S3 rows | Over the high end and no follow-up |
| Decision 2 | test env files | Pending. The PR states the default it used | Test left at 90 with an empty exception file (guard red), or test moved to 365 after Mark declined |

### Security

Org-security apply imports the trail bucket with the apply role's limited `s3:PutBucketLifecycle` (and the Get/Put set from 001a-pre-SA). It cannot `PutBucketEncryption` in this row because the resource is absent; the IAM permission exists and is unused until 001e-kms. Aurora groups use the central CMK. `AllowCloudWatchLogsEncryptForWorkloadAccounts` already covers HIPAA log groups in us-east-2. No secrets. `prevent_destroy` on the trail bucket. The guard's exception file is the only waiver, and it ships empty.

### Rollout

On merge: deploy-test applies test retention, test flow logs, and the two test imports, then `--scope test-env`. Org-security applies the trail lifecycle. On the next `v*` tag: release-prod applies prod flow logs (the module default), prod observability (already 365), and the two prod imports, then `--scope prod-env`. Mark's only hand step is the ruleset context. 001e-kms has not started.

## 001e-kms — trail onto the log key

Separate PR after 001e's done-whens are green. Three applies, in order.

### Touched code

(a) and (b) are already applied (001c-pre, 001e). This PR does not re-create them.

(c) `infra/org-security/trail.tf`: `aws_cloudtrail.org` on `aws.management` for `AA-Org-Trail`, `kms_key_id` = the log key ARN from the alias data source. Import the trail. Every other argument matches `--pre cloudtrail` pasted in the PR. If the provider cannot express "only kms_key_id", `lifecycle { ignore_changes = [...] }` lists every other attribute that `--pre` showed, and the plan still shows the `kms_key_id` update. Rollback text in the PR: `aws cloudtrail update-trail --name AA-Org-Trail --kms-key-id ""` under the Management profile.

(d) Second commit or a follow-up apply in the same PR only after (c)'s done-when: `aws_s3_bucket_server_side_encryption_configuration` on the imported trail bucket, SSE-KMS, log key, bucket keys on; bucket policy gains the three denies (non-KMS put, wrong key id, non-TLS). Older objects stay SSE-S3. The PR states that, and does not run a copy or a batch re-encrypt.

(e) Hand, `infra/security-audit/main.tf` Sid `Allow CloudTrail Service` (`:70-87`) and the README row: remove the statement, or add `aws:SourceArn` = the org trail ARN. `Enable IAM User Permissions` unchanged. This edit is its own commit so the org-security apply of (c) and (d) is not mixed into the security-audit state.

Depends on `quiver-org-security-mgmt`'s `cloudtrail:UpdateTrail` (001a-pre-BS) and on Sid 2 and Sid 3 of the log key (001c-pre).

### Rulings

| Requirement | Where | Check | Fails when |
| --- | --- | --- | --- |
| (a) re-confirm | before (c) | `get-key-policy` on `alias/qvr-audit-logs` still the five Sids | (c) runs against a drifted policy |
| (c) one attribute | trail plan | One update, `kms_key_id`, 0 destroy | Any other trail attribute changes, or a destroy |
| (c) delivery | within 15 minutes | `LatestDeliveryTime` advances, `LatestDeliveryError` empty | Error set. Stop. Do not start (d). If the error is `kms:Decrypt` for CloudTrail, the fix is a hand amendment to the log key in `security-audit`, not an IAM widen |
| (d) new objects | after the second apply | A new trail object is `aws:kms` with the log key. An object written before (d) may remain SSE-S3 | A re-encryption job, or `sse_algorithm = AES256` |
| (d) after (c) | two applies | The deny is absent from the (c) plan | One apply contains both the trail KMS change and the bucket deny |
| (e) | central key policy | CloudTrail Sid gone or carrying `aws:SourceArn`. `Enable IAM User Permissions` unchanged | (e) happens before `LatestDeliveryError` is empty, or the Sid stays unconditional |
| Rollback recorded | PR body | The `update-trail --kms-key-id ""` command, with the account id redacted in the PR text if pasted from a live CLI | No rollback text |
| Ruling 10 and 11 | this row | Checks above | `cloudtrail:*` added to the management role to make (c) work |
| 0 to destroy | both plans | `plan-summary` | `prevent_destroy` removed to force the bucket through a replace |

### Security

(c) is the org-security pipeline assuming `quiver-org-security-mgmt`. That role can `UpdateTrail` on this one ARN and cannot `DeleteTrail`, `StopLogging`, or `PutEventSelectors`. (d) is the apply role in Security-Audit using the trail-bucket PutBucket set plus `kms:DescribeKey` on the log key. It still cannot `PutKeyPolicy`. (e) is Mark, local security-audit state, the only principal that may edit the central key policy. No secrets. HIPAA and Management roots stay off the log key. Drift roles still have no decrypt on it; they may `GetBucketEncryption` under `ReadOnlyAccess` without reading objects.

### Rollout

Mark re-confirms (a). Merge applies (c) only; the bucket deny is not in that configuration yet. After the 15-minute check, a second merge or a second apply of this row (the brief's "each checked before the next") applies (d). Mark then applies (e) by hand and pastes the central key plan. No `envs/test` or `envs/prod` change. Test and prod do not start writing the org trail; the trail is organization-wide and the switch is global once (c) succeeds.

## 002 — Cognito MFA, separate plan PR

Not this implementation stream. A later plan PR. No code in the rows above.

### Touched code

The later PR, after decisions 4 and 5, touches:

- Decision 5 (a): `mfa_configuration = "ON"` in `infra/envs/prod/cognito.tf:16` and `infra/envs/test/cognito.tf:15`. The module already enables software-token MFA when the value is not `OFF` (`infra/modules/cognito/main.tf:21-26`). `password_minimum_length` already defaults to 12 (`cognito/variables.tf:95-98`). Test flips on a merge's deploy-test. Prod flips on the `v*` tag that carries the commit.
- Decision 5 (b): no pool-wide `ON`. An `amr` check on the staff/admin entry that already uses `aws_cognito_user_pool_client.app`, plus a test that fails when that check is removed. There is no `amr` check in the repo today. The 002 plan names the route. It follows `docs/identity-and-auth-architecture.md` if the check is authorization.
- Decision 4: `DevLocal-ArrowAudiology` is not in Terraform (`prod/cognito.tf:1-3` names it as the laptop pool). `quiver-dev` remains the documents bucket prefix in `infra/envs/dev`. The evidence appendix (user count, last sign-in, app clients, references, which account, whether that account is HIPAA, whether any callback points at test or prod, whether patient or practice data went through it) is gathered before any delete or harden. A shown mock is out of scope and the evidence is still attached.

Break-glass (who can sign in if MFA enrollment fails, and how that path is shut) is written in the 002 PR before the test flip. Mark signs in to test before the prod tag.

### Rulings

| Requirement | Where | Check | Fails when |
| --- | --- | --- | --- |
| Ruling 13, pools | test and prod `cognito.tf` | MFA `ON` for (a), or the (b) test passes and fails when the check is removed | Only prod is flipped, or test is flipped after prod |
| Ruling 13, DevLocal | evidence appendix, then delete or harden | Pool gone, MFA `ON` and minimum length ≥ 12, or the mock evidence | A Terraform `aws_cognito_user_pool` named `quiver-dev`, or a change before the appendix |
| Decision 5 pending | no diff on `mfa_configuration` in rows 001a–001e-kms | `git diff` on `cognito.tf` in those PRs is empty | 001e "while we are here" sets `ON` |
| Decision 4 pending | no DevLocal mutation | The 002 PR's first commit is the evidence | Delete or `ON` in the evidence commit |
| Prod timing | `release-prod.yml` | Prod pool state changes on the tag that contains the flip, after Mark's test sign-in | A laptop prod apply |

### Security

No new IAM role and no new KMS key. Cognito app client secrets stay in Secrets Manager (`docs/secrets-and-encryption.md`); this row does not read or print them. `DevLocal-ArrowAudiology` evidence must not include passwords, tokens, or patient content. MFA status, client ids, callback hosts, and counts are the fields. No GitHub secrets.

### Rollout

No hand apply of `infra/bootstrap` or `infra/security-audit`. Test pool changes on the merge's deploy-test, after the break-glass note and Mark's sign-in on test. Prod pool changes on the following `v*` tag. `DevLocal-ArrowAudiology`, if Mark chooses harden or delete, is a separate hand change in the account the evidence identifies, recorded in that PR, because the pool is outside Terraform.

## What a row PR contains

The brief's cross-cutting rules apply to every pipeline row: `--pre` output pasted before the first apply, imports for what it finds, `plan-summary` green, the service flag, the script extension, the spend line, and the day-14 comment. The disable plan artifact is produced by the master `apply` job, because the PR `checks` job has no AWS credentials. Hand rows paste Mark's plan summary instead of a pipeline artifact.

This plan PR does not satisfy any row's done-when.
