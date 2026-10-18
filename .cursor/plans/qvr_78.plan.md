---
name: QVR-78 AWS security baseline
overview: Plan only. Decision 8 is accepted (Mark, 2026-10-17, 10:29 PM CT). Decision 6 names one distribution list. Neo cleared the 001a gate on 2026-10-17. Decisions 1–5, 7, and 9 stay open.
todos:
  - id: 001a-pre-sa
    content: Hand root — Security-Audit OIDC provider and the two org-security roles
    status: pending
  - id: 001a-pre-bs
    content: Hand root — bootstrap state-bucket principals plus management write and read roles
    status: pending
  - id: 001a
    content: Pipeline root, workflows, plan-summary, budget mailbox, HIPAA write and read roles
    status: pending
  - id: 001b-pre
    content: Hand — central CMK policy for EventBridge and the Security-Audit SNS source
    status: pending
  - id: 001b
    content: GuardDuty on, alert topic, delete the unused security_baseline module
    status: pending
  - id: 001c-pre
    content: Hand — alias/qvr-audit-logs key and policy, plus the ADR, encryption rule, and architecture doc. Mark applies the key by hand
    status: pending
  - id: 001c
    content: Config bucket on the log key, recorders, Security Hub FSBP. Unblocked by decision 8
    status: pending
  - id: 001d
    content: Inspector on, and scan_on_push false
    status: pending
  - id: 001e
    content: Retention proposal (pending item 9), Aurora log imports, trail bucket lifecycle only
    status: pending
  - id: 001e-kms
    content: Trail onto the log key. (e) deletes the central CloudTrail Sid. Unblocked by decision 8
    status: pending
  - id: 002
    content: Separate plan PR — Cognito MFA, after decisions 4 and 5
    status: pending
isProject: false
---

# QVR-78 AWS security baseline

Build contract for Ford. The row text is [brief v6](qvr_78_brief_v6.md). This page does not copy it. The citation check against `master` `32d54ea4` (pin `66d47f54`, infra unchanged) is [the open-questions note](qvr_78_open_questions.md).

Plan only. No `terraform apply`, no AWS role assumption, no workflow or Terraform edits in the plan PR. Mark merges. Each row is its own later PR, merged and checked before the next starts. Rows are not combined.

Round 1 is folded here: Blackhat's send-back on PR 29 (`issuecomment-6216710033`), Bob's verdict (Linear `53b10df2`), and LeBron's nits. Round 2 (Bob `43fbaaee`, Blackhat `issuecomment-6217054038` on `212a6b75`) is folded below. Blackhat then sent `bd1d3485` back (`issuecomment-6245287009`). BH-78-R1 and BH-78-R2 are folded here. Decision 8 is accepted. Decision 6 names one list. Neo cleared the 001a gate. Decisions 1–5, 7, and 9 stay open. The card default is what an open row is specified against until Mark rules.

Account ids stay in the files that already commit them (`infra/security-audit/variables.tf`, `infra/bootstrap/variables.tf`, `AWS_ARCHITECTURE.md`). This page uses the brief's placeholders.

## Recorded decisions this reverses

Mark's decision 8 (2026-10-17, 10:29 PM CT) reverses the SSE-S3-to-KMS deferral and the two-CMK-class rule. Blackhat's ruling alone did not. The assumption that the trail is SSE-S3 today is reversed by the Oct 15 evidence, in the second bullet. This number is Mark's decision 8. It is not ruling 8 in the table below (that ruling is state-bucket write access). Cost is not a reason to defer the key.

- The SSE-S3-to-KMS deferral. Brief v1–v5 left new trail-bucket encryption on SSE-S3. The Config bucket and, after 001e-kms, the trail use SSE-KMS on `alias/qvr-audit-logs`. The trail's starting encryption is the central CMK, in the next bullet.
- The assumption that `AA-Org-Trail` is SSE-S3 today. Blackhat's send-back on `bd1d3485` reverses it. The 2026-10-15 HITRUST `describe-trails` evidence shows `KmsKeyId` set to the central CMK and `LogFileValidationEnabled: true`. The comment at `infra/security-audit/main.tf:70-71` says the org trail uses this key to encrypt log files. `Allow CloudTrail Service` (`main.tf:70-87`) is live. Rollbacks restore the `KmsKeyId` that `--pre cloudtrail` records. They never pass `--kms-key-id ""`. The ARN is taken from that paste. It is not hardcoded here. Digest objects stay SSE-S3, and the `CloudTrail-Digest` exclusion stays.
- ADR-0019's two-CMK-class rule. The live text is still `.cursor/rules/aws-hipaa-cloud.mdc` lines 13–17 and `AWS_ARCHITECTURE.md` §3 lines 22–26 (two CMK classes; sensitive buckets use the central CMK). `docs/adr/` stops at ADR-0018. The follow-on writes ADR-0019 and updates those two pages. The earlier 001c-pre list also updates `docs/secrets-and-encryption.md` (`pnpm updocs`). That page stays in the follow-on. This note does not drop it.

Follow-ons, now unblocked: ADR-0019 for the log key, the encryption-rule update, the architecture-doc update, and `infra/security-audit/log_kms.tf`, which Mark applies by hand. This plan does not run apply. 001c and 001e-kms are unblocked. Digest exclusions stay. After (d) and before (e), the rollback order stays bucket denies and default encryption first, then the trail. After (e): (1) put `Allow CloudTrail Service` back on the central CMK, (2) revert the bucket denies and the default encryption, (3) point the trail back at the recorded `KmsKeyId` (never an empty id), (4) run `get-trail-status` within 15 minutes. The trail command restores the recorded `KmsKeyId`. (e) deletes `Allow CloudTrail Service`. It does not scope that Sid.

## Accepted

| # | Decision | What follows |
| --- | --- | --- |
| 8 | ACCEPTED by Mark, 2026-10-17, 10:29 PM CT. A separate audit-log CMK, `alias/qvr-audit-logs`. | `log_kms.tf` plus the doc follow-ons above. 001c puts the Config bucket on that key. 001e-kms moves the trail onto it and deletes the central CloudTrail Sid. No decline fallback. |
| 6 | ACCEPTED by Mark, 2026-10-17, 10:30 PM CT, overriding the card default of his personal email. The one address is the M365 distribution list `quiveradminalerts@arrowaudiology.com`. | Exactly one subscriber, that list, on `budget_subscriber_emails` and on the SNS subscription. Neo confirmed on 2026-10-17, about 10:34 PM CT: members are Mark and Alyssa Rex, external senders are accepted, and the list is not accept-only and has no moderation. The 001a gate is cleared. The 001a PR notes carry that confirmation. Empty, a second address, or any other address fails the check. Mark or Alyssa confirms the SNS subscription after 001b applies. |

## Pending Mark

Card defaults are what the open rows below are specified against. They are not rulings. Item 9 is still a proposal. Decisions 6 and 8 are in Accepted, above.

| # | Decision | What this plan does while it is open |
| --- | --- | --- |
| 1 | Standard-App included (card default: no) | `include_standard_app` defaults false and no row flips it. The log-key policy omits that account. `AWS_ARCHITECTURE.md` §1 already names the account. |
| 2 | Test CloudWatch retention 365 (card default: yes) | Folded into item 9. 001e proposes 365 for test observability and test Cognito. The 001e PR body says decision 2 and item 9 are open. |
| 3 | Trail object expiration (card default: 2190, floor 365) | `var.trail_log_expiration_days` default 2190, validation `>= 365`. |
| 4 | `DevLocal-ArrowAudiology`: delete or harden | No change. 002 gathers the evidence the brief names and waits. |
| 5 | Cognito (a) pool `ON` vs (b) app `amr` check | No flip. 002 describes both paths. |
| 7 | Drift roles call `secretsmanager:GetSecretValue` on db-credentials | No grant. `security-drift.yml` does not plan `envs/test` or `envs/prod`. The roles are still created, without that permission. |
| 9 | Retention raises (proposal: 365) | Test observability and test Cognito to 365 (decision 2). Prod flow logs 90→365 via the network module default. Config history kept ≥ 1 year (`config_log_expiration_days` validation `>= 365`); ask Dwight about HITRUST. Until Mark rules, the 001e PR keeps the 365 proposal and its body says item 9 is open. |

## Conflicts, and where the plan puts them

v6 closed the two v5 conflicts (SSE-S3 on the new Config bucket, and the pool formerly called `quiver-dev`). Round 1 closed the role-split, `config:*`, rollback, digest, and central-statement mismatches by following the send-back. Decision 8 is accepted. Item 9 stays a proposal. Decision 6 names the distribution list. Neo cleared the 001a gate. BH-78-R1 reverses the assumption that the trail is SSE-S3 today.

Checked against the tree at this plan revision. Nothing below was applied, and no role was assumed.

| Conflict | What the tree or the brief says | Where this plan puts it |
| --- | --- | --- |
| One management role trusted by both org-security roles (brief done-when 3, v6 trust text). The previous plan put `aws:PrincipalArn` on the writes. | `infra/bootstrap/cross_account_role.tf` trusts a single principal list and has no `aws:PrincipalArn` condition. No `infra/bootstrap/org_security_role.tf` yet. Inside a session on `quiver-org-security-mgmt`, `aws:PrincipalArn` is that role, so every conditioned write would deny, including `UpdateTrail`. | Two roles in Management and two in HIPAA. Each trust lists exactly one principal. The write role trusts only the apply role. The read role trusts only the drift role. No `aws:PrincipalArn`, no `sts:SourceIdentity`, no session tags. |
| Brief drift permissions on the management role are a short `List*` / `Describe*` / `Get*` / `budgets:View*` list. | No such role exists yet. | `quiver-org-security-mgmt-read` attaches `ReadOnlyAccess` and `SecurityAudit`, plus `cloudtrail:GetTrail` and `cloudtrail:GetTrailStatus`. The HIPAA read role does not get those managed policies. HIPAA holds PHI; its read role is the named Config reads only. |
| Brief `config:*` on the apply role (`qvr_78_brief_v6.md` service-permissions bullet), on `quiver-org-security-mgmt`, and on `quiver-org-security-hipaa`. | No `config:*` in committed Terraform. Hipaa rule 4: `Resource: "*"` only when absolutely necessary. | Named Config actions, listed under 001a-pre-SA. Aggregator actions only on the Security-Audit apply role. Recorder and delivery-channel Put/Start/Stop/Delete use `Resource: "*"` because those APIs do not support resource-level permissions, and the PR says so. Management Config writes arrive in the 001c PR; Mark re-applies bootstrap before the 001c pipeline apply. |
| 001c's "aggregator" is a Security Hub finding aggregator. | No `aws_securityhub_finding_aggregator` and no `aws_config_configuration_aggregator` in `infra/`. | 001c creates the Security Hub finding aggregator only. `config:PutConfigurationAggregator` is permission-only on the Security-Audit apply role. No Config aggregator resource. |
| Brief 001e-kms (e): remove `Allow CloudTrail Service` or add `aws:SourceArn`. Round 1 said delete it. Round 2 added a decline path that would scope it. | The statement is `infra/security-audit/main.tf:70-87`: principal `cloudtrail.amazonaws.com`, `GenerateDataKey*` / `DescribeKey` / `Decrypt`, `resources = ["*"]`, no conditions. No `aws_cloudtrail` resource exists. | Decision 8 is accepted, so the decline path is dropped. (e) deletes the Sid. `get-key-policy` shows no `cloudtrail.amazonaws.com` principal. `Enable IAM User Permissions` (`main.tf:58-66`) stays. Digest exclusions on the trail bucket are a separate check and stay. |
| CloudTrail digest objects stay SSE-S3 when the trail uses a KMS key. A non-KMS PutObject deny blocks `CloudTrail-Digest` and breaks log-file validation. Log objects are a different thing: the trail's `KmsKeyId` encrypts those. | The trail bucket is not in Terraform. Oct 15 evidence shows `LogFileValidationEnabled: true`. This plan did not re-read AWS. | `--pre cloudtrail` records `LogFileValidationEnabled` again. When it is on, both KMS denies exclude `AWSLogs/*/CloudTrail-Digest/*`. The TLS deny stays bucket-wide. When it is off, the exclusion is absent, and turning validation on later adds the exclusion in the same change. Accepting the log key does not widen those denies onto `CloudTrail-Digest`. |
| Rollback `update-trail --kms-key-id ""` would move the org trail from the central CMK to SSE-S3. After (d), restoring the trail while the wrong-key deny is still in place writes central-CMK objects into that deny. After (e), restoring the trail before the Sid is back stops delivery, because CloudTrail can no longer use the central CMK. | Comment at `infra/security-audit/main.tf:70-71`. No `aws_cloudtrail` resource yet. The bucket's own default encryption is not in Terraform. | `--pre cloudtrail` records `KmsKeyId`. Every trail rollback uses that value. None uses `--kms-key-id ""`. Before (d), restore the trail only, then `get-trail-status` within 15 minutes. After (d), revert the bucket denies and the bucket default encryption `--pre` recorded first, then the trail, then `get-trail-status` within 15 minutes. After (e): (1) put `Allow CloudTrail Service` back on the central CMK, (2) revert the bucket denies and the default encryption, (3) point the trail back at the recorded `KmsKeyId` (never an empty id), (4) run `get-trail-status` within 15 minutes. The bucket default is whatever `--pre` pastes. It is not assumed to be SSE-S3, and it is not assumed to be the central CMK. |
| A 15-minute post-(e) check that requires `LatestDigestDeliveryTime` to advance fails a healthy trail. Digests are about hourly. Blackhat's same comment asks for delivery times advancing within 15 minutes after (e). | No trail resource yet. | The digest proof is the gate before (e): one digest after (d), error empty, within 75 minutes or the next digest. After (e), `get-trail-status` within 15 minutes requires both errors empty and `LatestDeliveryTime` advancing. It does not require a new digest inside those 15 minutes. A failure runs the post-(e) rollback. |
| Decision 1 keeps Standard-App out of the baseline. The (e) gate has to see a trail in that account if one exists. | No org-security root yet. Oct 15 evidence showed `AA-Org-Trail` as the only trail in each account. | `describe-trails --include-shadow-trails` runs fresh at (e) time in HIPAA, Management, Security-Audit, and Standard-App. `list-event-data-stores` runs in Management. Nothing else may use the central CMK. The Oct 15 reading is not reused. Decision 1 still leaves `include_standard_app` false. |
| `.cursor/rules/aws-hipaa-cloud.mdc` lines 13–17 and `AWS_ARCHITECTURE.md` §3 lines 22–26 say two CMK classes, and sensitive buckets use the central CMK. | Both files still say two classes. ADR-0018 is the last ADR. No `log_kms.tf` yet. The trail bucket is not in Terraform. `docs/secrets-and-encryption.md` is on the operator-docs manifest and was in the earlier follow-on list. | Decision 8 reverses that rule. 001c-pre writes ADR-0019, updates the encryption rule and `AWS_ARCHITECTURE.md` §3, and keeps the secrets-doc update the plan already named. Mark hand-applies `log_kms.tf`. 001c and 001e-kms use the log key. |
| Raising `flow_logs_retention_days` changes prod. | Default 90 at `infra/modules/network/variables.tf:55-58`. Neither `envs/test/network.tf` nor `envs/prod/network.tf` sets it. Both pass `flow_logs_kms_key_arn = local.central_cmk_arn`. | Pending item 9. The 001e PR body says the prod flow-log change is that open item. Test observability (`observability.tf:9` = 90) and test Cognito (`cognito.tf:27` = 90) are the same proposal. |
| 001a's `checks` job must not run the retention guard against today's defaults of 90. | `observability`, `cognito`, and `sftp_relay` `log_retention_days` sit beside the network variable. Cognito validation still allows 0 and 90 (`cognito/variables.tf` allow-list). | The guard job and the `org-security.yml` step land in 001e, with the variable edits that make the tree pass. Those edits are the item 9 proposal. |
| `aa-config-delivery-<suffix>` has no suffix. | No bucket of that name in Terraform. | Name `aa-config-delivery-us-east-2`. |
| The build-order cell says "org-security apply/plan". v4 removed the plan role. | `infra/envs/test/iam_github.tf:5-8` says the next apply destroys `github-actions-pr-plan` if it is still in state. | Principals are apply, org-security drift, drift-test, and drift-prod. No plan role, no `pull_request` sub. |
| `org-security` and `drift` GitHub environments do not exist. An auto-created environment has no branch rule. | Environments are a GitHub setting, not Terraform. | Mark creates both, deployment branches limited to `master`, before the 001a merge. The 001a PR records `gh api` output. |
| Ruleset `master-baseline` requires today's ci-pr job names only. | Required checks are the current ci-pr names. | When 001a and 001e add jobs, Mark adds those job `name:` values. Evidence is a `gh api` read in that PR. |
| The README re-apply sample lists only `github-actions-deploy-test`. The bucket policy replaces the principal list. | Sample at `infra/bootstrap/README.md:58-66`. | 001a-pre-BS rewrites the sample to the full list. The pasted plan must still contain deploy-prod. |
| Aurora RDS log groups are exported and not managed. | `enabled_cloudwatch_logs_exports = ["error", "slowquery"]` at `infra/modules/aurora/main.tf:36`. No `aws_cloudwatch_log_group` in the module. Setting `kms_key_id` on an imported group is an in-place update when the provider allows it. A replace is a `delete`/`create` pair. | Done-when: "2 imported, ≤2 in-place updates on those groups only, 0 add, 0 destroy, 0 changes to `aws_rds_cluster`". Stop on any `delete`/`create` pair. Import count other than 2 stops the PR. No `allow-destroy` is assumed. |
| 001e-kms (c) and (d) in one apply can install the PutObject deny before `UpdateTrail`. | No `aws_cloudtrail` in `infra/`. | (c) is its own apply. (d) is a later apply. (e) is hand after (d). |
| `aws_cloudtrail` manages the whole trail. | The resource does not exist yet. | The (c) plan shows one `kms_key_id` update and 0 destroys. Any other diff stops the apply. |
| Ruling 1 gives the apply role only `kms:DescribeKey` on the log key. `PutBucketEncryption` may also demand `GenerateDataKey`. The CloudTrail key statements grant `GenerateDataKey*` and `DescribeKey`. | The log key does not exist yet. | Do not widen either policy in advance. A deny or a `LatestDeliveryError` stops that PR for a hand amendment. |
| 001a declares `aws.hipaa`, and `quiver-org-security-hipaa` is created by deploy-test on the same merge. | Role not in `infra/envs/test/iam_github.tf` yet. | 001a resources do not reference `aws.hipaa`. Terraform skips an unreferenced provider. The first assume is 001c. The assume-denied check treats a missing role as a failure. |
| Provider role ARN committed as one value. | No org-security root yet. | `management_assume_role_arn` and `hipaa_assume_role_arn` have no default. Apply passes the write role. Drift passes the read role. |
| `security_baseline` has no caller. With the toggle on it forces EBS malware (`main.tf:23-29`, `enable = true`) and default standards (`variables.tf` default true, CIS + FSBP). | Module present, no caller. | 001b deletes the module and the `infra/README.md` bullet. Org-security does not copy those defaults. |
| Service flags default false and no row was going to flip them. An "any flag" failure would fail 001b while later flags are still false. | No `infra/org-security/variables.tf` yet. The five names in the brief are `enable_guardduty`, `enable_config`, `enable_securityhub`, `enable_inspector`, `include_standard_app`. | Cumulative `verify-baseline`. Every flag that is true is checked live on every run. Every flag that is false prints `PENDING` and never `PASS`. `include_standard_app` prints `PENDING (decision 1)`. |
| Brief build order puts 001c before 001d and 001e. | No `infra/org-security/` root, so nothing in the tree orders those rows. | 001c is unblocked. 001d and 001e still do not read the log key, so either may merge before 001c. 001e-kms still follows 001e and 001c-pre. |
| `trust-negative` must not remain. | Workflow does not exist yet. | Removed in the 001b PR. |
| ALB access-log lifecycle defaults to 90 (`ecs_alb` `access_logs_retention_days`, feature off). SFTP object expiration is 90 (`sftp_relay.tf:20`, module default at `sftp_relay/variables.tf` `object_retention_days`). State noncurrent versions expire at 90. | Those resources are not `aws_cloudwatch_log_group`. | Unchanged. The guard does not see them. |
| Card decision 6 was Mark's personal email, and the plan refused to invent an address. A later draft held 001a until Neo confirmed the list. | No budget resource exists yet. | Mark named `quiveradminalerts@arrowaudiology.com` (2026-10-17, 10:30 PM CT). Neo confirmed on 2026-10-17, about 10:34 PM CT. The 001a gate is cleared. The 001a PR notes record the members, external senders, and that the list is not accept-only and has no moderation. The committed value is still that one address. |
| The first `verify-baseline` after the 001b apply fails on `PendingConfirmation`. A green apply job would require relaxing that check. | The apply creates the email subscription. It stays pending until `confirm-subscription`. | The check stays strict. The 001b PR body says the first run fails. Mark or Alyssa runs `aws sns confirm-subscription --authenticate-on-unsubscribe true`, then re-runs `verify-baseline`. That re-run is the pass. |

`infra/modules/aurora/master_password.tf:26` is `aws_secretsmanager_secret_version.db_credentials` (API secret `module.secrets.db_credentials_arn`). Decision 7 is about that secret. Both envs set `manage_master_user_password = false`.

## Decision 8

Accepted by Mark, 2026-10-17, 10:29 PM CT. Cost is not a reason to defer. The third CMK class is `alias/qvr-audit-logs` in Security-Audit. Blackhat's version, from `issuecomment-6217054038`, is the path. Bob (`43fbaaee`) listed 001c-pre as blocked. Blackhat narrowed that: `log_kms.tf` could land and be hand-applied before acceptance. Acceptance now unblocks the doc follow-on, 001c, and 001e-kms. 001d and 001e still do not read the log key, so either may merge before 001c. Nothing in the tree orders those rows. This plan does not run apply.

The decline fallback is dropped. (e) deletes `Allow CloudTrail Service` (`infra/security-audit/main.tf:70-87`). It does not add `aws:SourceArn` to that Sid. `Enable IAM User Permissions` (`main.tf:58-66`) stays. Digest exclusions stay. After (d) and before (e), the rollback order stays bucket denies and default encryption first, then the trail. After (e): (1) put `Allow CloudTrail Service` back on the central CMK, (2) revert the bucket denies and the default encryption, (3) point the trail back at the recorded `KmsKeyId` (never an empty id), (4) run `get-trail-status` within 15 minutes. The trail command restores the `KmsKeyId` `--pre` recorded. Accepting the log key does not widen those denies onto `CloudTrail-Digest`, and it does not move the trail to SSE-S3.

The five Sids, `prevent_destroy`, yearly rotation, and the apply role's `kms:DescribeKey`-only grant are in 001c-pre. No HIPAA root, no Management root, no deploy roles. Org-security reads the key with `data.aws_kms_alias`. The Config delivery channel uses the key ARN, not the alias. The bucket name is `aa-config-delivery-us-east-2`.

Follow-on docs land in the 001c-pre PR: ADR-0019, `.cursor/rules/aws-hipaa-cloud.mdc`, and `AWS_ARCHITECTURE.md` §3. Mark's acceptance named those three. The earlier plan also named `docs/secrets-and-encryption.md` (`pnpm updocs`; operator-docs manifest; do not link `AGENTS.md`), and that page stays. No key id is hardcoded before the hand apply. The docs cite the alias and say the ARN is `terraform output`.

## Rulings 1–13

"Check" is the named test or command. "Fails when" is the change that makes that check fail.

| Ruling | Where it lives | Check | Fails when |
| --- | --- | --- | --- |
| 1 Standard-App excluded unless the flag is on | `infra/org-security/variables.tf` `include_standard_app`; 001c-pre key policy; member/enabler resources | `get-key-policy` on `alias/qvr-audit-logs`, compared by `verify-baseline.sh --scope org` to the in-scope account set (HIPAA, Management, Security-Audit; Standard-App only when decision 1 is yes). LeBron's nit is this comparison. It matches the earlier ruling-1 fold. | An account outside that set appears, an in-scope account is missing from Sid 4, a HIPAA or Management root principal appears, the flag default flips to true, or a resource's `for_each` includes Standard-App while the variable is false |
| 2 FSBP only | `infra/org-security/securityhub.tf` | `get-enabled-standards` shows one subscription, FSBP v1.0.0, `READY` | `enable_default_standards = true`, or a CIS `aws_securityhub_standards_subscription` |
| 3 Config scope, daily ECS/ENI, own bucket, retention ≥ 365 | `config.tf` | `describe-configuration-recorders` recording mode; delivery `lastStatus = SUCCESS`; lifecycle ≥ 365 | Recorder is `ALL_SUPPORTED` with no frequency override, delivery uses the trail bucket, or expiration validates below 365 |
| 4 GuardDuty feature set | `guardduty.tf` | `get-detector` / feature API: S3, RDS login, Runtime (Fargate agent), Lambda `ENABLED`; EKS and EBS malware absent or `DISABLED` | An `aws_guardduty_detector_feature` flips one of those, or the deleted module's hardcoded EBS malware block returns |
| 5 KMS split | 001a state via existing `DecryptStateKms`; 001b-pre central CMK; 001c-pre log key; 001e Aurora groups use the central CMK and add no key-policy statement; 001e-kms (e) deletes `Allow CloudTrail Service` | 001a-pre plan has 0 changes to `aws_kms_key_policy`; 001b-pre `get-key-policy`; 001c-pre five Sids; 001e-kms central policy after (e) | A state grant gains `kms:ViaService`; 001e adds a central-CMK statement for Aurora; (e) leaves a `cloudtrail.amazonaws.com` principal |
| 6 One subscriber, the distribution list | 001a `budget.tf`; 001b `alerts.tf` | Before merge, `budget-subscribers.test.sh` (no AWS) requires length 1 and the address `quiveradminalerts@arrowaudiology.com`. The 001a PR notes carry Neo's confirmation. In the same master `apply` job, after `terraform apply`, describe-notifications: `aws budgets describe-notifications-for-budget` on `qvr-security-baseline`, then `describe-subscribers-for-notification`. A failure fails that run. SNS: `aws sns confirm-subscription --authenticate-on-unsubscribe true` with the token from the confirmation email. `verify-baseline` requires subscription count 1, that address, a real subscription ARN, and `ConfirmationWasAuthenticated` true. Budget notifications do not use `confirm-subscription` | The subscriber list is empty, a notification has no subscriber, a second budget or SNS subscriber appears, any address other than that list is committed, the SNS subscription is `PendingConfirmation`, `ConfirmationWasAuthenticated` is not true, the confirmation link was clicked, or the describe-notifications step is moved out of the apply job |
| 7 OIDC least privilege | `github_oidc.tf`, `org-security.yml`, bootstrap role trust and policy | 001a done-whens 1 and 2; assume-denied check; `pin-check`; policy JSON | A `pull_request` sub, `id-token: write` on `checks`, an Organizations policy action on the management write role, or the drift role ARN on a write-role trust |
| 8 Security-Audit role can write state | 001a-pre-BS bucket policy + module `DecryptStateKms` on the central CMK | 001a `terraform init` in CI; done-when 3 | Bucket policy omits the apply role (403 `HeadObject`), or a key-policy change is added for state |
| 9 Own Config bucket | `config.tf` bucket `aa-config-delivery-us-east-2` | Delivery channel bucket name; trail bucket policy unchanged in the 001c plan | Delivery channel points at `aa-central-audit-logs-2026` |
| 10 SSE-KMS on `alias/qvr-audit-logs`, bucket keys, no SSE-S3 | `log_kms.tf`; Config bucket; 001e-kms (d) | New Config object `ServerSideEncryption: aws:kms`; trail object the same after (d); digest exclusion when validation is on | `sse_algorithm = "AES256"`, a missing `bucket_key_enabled`, the central CMK used as the bucket key, or a KMS deny with no `CloudTrail-Digest` exclusion while `--pre` recorded validation on |
| 11 `UpdateTrail` on `AA-Org-Trail` only, then the central statement | Bootstrap inline on the management write role; 001e-kms (c) and (e) | Policy JSON has one CloudTrail action on one trail ARN; `get-trail-status` after (c); `get-key-policy` after (e) shows no `cloudtrail.amazonaws.com` principal | `cloudtrail:*`, a second trail ARN, or (e) leaving the Sid in any form |
| 12 `tfplan` kept 7 days (non-blocking) | `org-security.yml` `actions/upload-artifact` `retention-days: 7` | Artifact list on the apply run shows `tfplan`, `plan.txt`, `plan.json` | `retention-days` removed, or the binary `tfplan` omitted |
| 13 MFA on `quiver-prod` and `quiver-test`; `DevLocal-ArrowAudiology` is decision 4 | 002, `infra/envs/prod/cognito.tf`, `infra/envs/test/cognito.tf` | Done-when in 002; evidence appendix before any DevLocal change | A `quiver-dev` pool resource, or an MFA change while decisions 4 and 5 are open |

## Named Config actions

Used everywhere the previous plan said `config:*`. Management, HIPAA, and the Security-Audit apply role:

- `config:PutConfigurationRecorder`
- `config:PutDeliveryChannel`
- `config:StartConfigurationRecorder`
- `config:StopConfigurationRecorder`
- `config:DeleteConfigurationRecorder`
- `config:DeleteDeliveryChannel` (flag-off path)
- `config:DescribeConfigurationRecorders`
- `config:DescribeConfigurationRecorderStatus`
- `config:DescribeDeliveryChannels`
- `config:DescribeDeliveryChannelStatus`

Those ten use `Resource: "*"`. The configuration-recorder and delivery-channel APIs do not support resource-level permissions. The PR that grants them says so. That is the exception to hipaa rule 4. The three aggregator actions below are separate and stay on the aggregator ARN.

Aggregator actions, Security-Audit apply role only, resource `arn:aws:config:us-east-2:<security-audit-acct>:config-aggregator/*`:

- `config:PutConfigurationAggregator`
- `config:DeleteConfigurationAggregator`
- `config:DescribeConfigurationAggregators`

Never grant: `config:PutConfigRule`, `config:PutRemediation*`, `config:PutConformancePack`, `config:PutOrganizationConfigRule`, `config:DeleteEvaluationResults`, `config:PutRetentionConfiguration`, `config:PutResourceConfig`.

Check: policy JSON contains no `config:*` and no `config:` action that itself contains `*`. Fails if `config:*` returns. A later apply that 403s on an unlisted Config read adds that one named action. The fix is never `config:*`. If `PutConfigurationRecorder` returns 403 on `iam:PassRole`, the same PR adds `iam:PassRole` on `AWSServiceRoleForConfig` only. That is a named exception to the management write role's "any other `iam:*`" deny. It is not granted in advance, and it is never `iam:*`.

`guardduty:*`, `securityhub:*`, and `inspector2:*` stay as the brief wrote them. This check is about Config.

## Roles

| Role | Account | Trusted by | Permissions |
| --- | --- | --- | --- |
| `quiver-org-security-mgmt` | Management | `gha-org-security-apply` only | Write and the reads apply needs: Organizations register/deregister and enable/disable plus `List*` / `Describe*`; GuardDuty, Security Hub, and Inspector2 admin enable/disable/list; `budgets:*` on `qvr-security-baseline`; `iam:CreateServiceLinkedRole` for those services; `cloudtrail:UpdateTrail` on `AA-Org-Trail` only. Named Config actions added in the 001c PR. Denied: `organizations:*Policy*`, `CreateAccount`, `InviteAccountToOrganization`, `RemoveAccountFromOrganization`, `LeaveOrganization`, any other `iam:*`. |
| `quiver-org-security-mgmt-read` | Management | `gha-org-security-drift` only | `ReadOnlyAccess`, `SecurityAudit`, `cloudtrail:GetTrail`, `cloudtrail:GetTrailStatus`. No write actions. |
| `quiver-org-security-hipaa` | HIPAA | `gha-org-security-apply` only | The named Config actions and `iam:CreateServiceLinkedRole` for `config.amazonaws.com`. |
| `quiver-org-security-hipaa-read` | HIPAA | `gha-org-security-drift` only | `DescribeConfigurationRecorders`, `DescribeConfigurationRecorderStatus`, `DescribeDeliveryChannels`, `DescribeDeliveryChannelStatus`. No writes. No `ReadOnlyAccess`. No `SecurityAudit`. |

`quiver-deploy-management` stays the Route53 role in `cross_account_role.tf`. The management pair is a new `infra/bootstrap/org_security_role.tf`. The HIPAA pair is `infra/envs/test/iam_github.tf` (AWS trust, not the GitHub OIDC module).

State bucket principals stay `gha-org-security-apply` and `gha-org-security-drift` in Security-Audit. The management read role is not added to that policy. It only refreshes Management resources during drift. `ReadOnlyAccess` on that role includes `s3:GetObject` in the Management account, and the state bucket lives there, so the IAM allow is wider than the bucket-policy principal list. Blackhat accepts that because Management holds no PHI. If a later drift refresh still plans with a narrower policy, replace `ReadOnlyAccess` with `SecurityAudit` plus the named reads that refresh needs. Do not copy `ReadOnlyAccess` onto the HIPAA read role.

`sts:AssumeRole` on `gha-org-security-apply`: the two write roles only.

`sts:AssumeRole` on `gha-org-security-drift`: the two read roles, and the two write roles. The write-role allow is what makes the assume-denied check evaluate the trust policy. The trust policy is what denies the call. Drift's identity policy without the write-role ARN would deny before trust is evaluated, and adding drift to the trust would not fail the check.

Assume-denied check, run as `gha-org-security-drift` (a `security-drift.yml` step on master, not the PR `checks` job): `sts:AssumeRole` on each write-role ARN. Empty ARN fails. `AccessDenied` passes. A successful assume fails the job. The management ARN is set after the 001a-pre-BS hand apply. The HIPAA ARN is set after deploy-test creates the role. A drift run before that ARN is set fails. The next run, with the ARN set and trust limited to apply, passes. This step stays on the daily drift job. Drift's identity allow on the write roles means one trust edit grants write, and this check is the control for that.

Workflow variables, no defaults in Terraform: apply passes `quiver-org-security-mgmt` and `quiver-org-security-hipaa`. Drift passes `quiver-org-security-mgmt-read` and `quiver-org-security-hipaa-read`.

## Flags and verify-baseline tests

001a creates five variables, all default false: `enable_guardduty`, `enable_config`, `enable_securityhub`, `enable_inspector`, `include_standard_app`. A plan with no `-var` shows no GuardDuty, Config, Inspector, or Security Hub resources.

In each service row 001b–001d, that row's enable flag defaults to true in the same PR. `verify-baseline` is cumulative. On every run, each service flag that is true in the checkout gets that service's live checks, and drift fails the run (a GuardDuty detector left disabled still fails the 001d run). Each flag that is false prints `PENDING` in a closing summary and never prints `PASS`. `include_standard_app` prints `PENDING (decision 1)` while decision 1 is open. `--pre` still exits 0, and a false flag on `--pre` still prints `PENDING`, not `PASS`.

| Row | Default becomes true | Live checks added, then run on every later verify |
| --- | --- | --- |
| 001b | `enable_guardduty` | Detector `ENABLED` per in-scope account. EBS malware absent or `DISABLED`. |
| 001c | `enable_config`, `enable_securityhub` | Recorder recording, delivery `SUCCESS`, one FSBP subscription. GuardDuty checks still run. |
| 001d | `enable_inspector` | EC2 `ENABLED`. GuardDuty, Config, and Security Hub checks still run. |

`scripts/security/flag-defaults.test.sh` does not infer the row from git history. It reads the committed file `scripts/security/expected-defaults.json`. That file's `row` field is the merging row (`001a`, `001b`, `001c`, `001d`, or `001e`), and its bools are the five flag defaults. The test fails when `variables.tf` disagrees with those bools. It also fails when the named row's own flag is still false: `001b` requires `enable_guardduty` true, `001c` requires `enable_config` and `enable_securityhub` true, and `001d` requires `enable_inspector` true. It does not require the Config flags to be true on a `001d` row. 001c is unblocked, and 001d may still merge first. Nothing in the tree orders those rows. `include_standard_app` fails the test if it is true. A PR that flips a default and leaves the file on the old bools fails. A PR that advances `row` and leaves that row's flag false fails the same way.

The disable artifact stays a non-applied `-var enable_X=false` plan on the master apply job. PR `checks` have no AWS credentials. That plan is not applied, so the live script does not have to pass against it. The checkout still has the flag default true, and the cumulative checks still describe the applied state.

`scripts/security/verify-baseline.test.sh` lands in 001a. A directory prepended to `PATH` holds an `aws` executable that prints canned JSON and does not call AWS. The test fails when `command -v aws` is anything else. Each stub-aws case exits non-zero, except the `PENDING` case, which exits 0 and asserts the text. The same failing payloads with `--pre` exit 0.

| Case | Added | Script change it guards |
| --- | --- | --- |
| Detector `DISABLED` | 001b | The `get-detector` `ENABLED` check. The case fails if that check is dropped. |
| EBS malware `ENABLED` | 001b | The EBS-malware `DISABLED` check. The case fails if that check is dropped. |
| Subscription `PendingConfirmation`, or `ConfirmationWasAuthenticated` not true | 001b | The SNS confirmation check. The case fails if that check is dropped. Budget notifications are not part of this case. |
| Recorder off | 001c | The `recording: true` check. The case fails if that check is dropped. |
| Delivery `FAILURE` | 001c | The delivery `lastStatus = SUCCESS` check. The case fails if that check is dropped. |
| A second standards subscription | 001c | The single FSBP-subscription check. The case fails if that check is dropped. |
| Detector `DISABLED` while `enable_guardduty=true` | The first service row after 001b, and kept after it | The cumulative GuardDuty check on a later row. The case fails if the script only checks the service that row is adding. Blackhat named 001c. If 001d merges while 001c waits, this case lands in 001d instead, because that is the first later row. |
| A false flag's output contains `PENDING` and not `PASS` | 001a, and kept after it | The closing summary. The case fails if a false flag is printed as `PASS`, or the `PENDING` line is dropped. `include_standard_app` must be `PENDING (decision 1)`. |
| EC2 `DISABLED` | 001d | The EC2 `ENABLED` check. The case fails if that check is dropped. |
| A log group at 90 days | 001e | The retention `>= 365` check. The case fails if that check is dropped. |
| A log group with no KMS key | 001e | The log-group KMS check. The case fails if that check is dropped. |
| Trail expiration at 300 | 001e | The trail lifecycle `>= 365` check. The case fails if that check is dropped. |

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
| Ruling 7, no `*:*` | inline policy | Policy JSON | `Action: "*"` or an unconditioned `iam:CreateServiceLinkedRole` |
| Ruling 10, log key is describe-only | inline statement on `arn:aws:kms:us-east-2:<security-audit-acct>:alias/qvr-audit-logs` | JSON has `kms:DescribeKey` only | `kms:PutKeyPolicy`, `kms:CreateGrant`, `kms:ScheduleKeyDeletion`, or `kms:Decrypt` on that key for either role |
| Drift has no log-key decrypt | drift role policy | No log-key statement on `gha-org-security-drift` | Any log-key action on the drift role |
| Config actions are named | apply inline | The named-action list above, including the three aggregator actions on the aggregator ARN. JSON has no `config:*` | `config:*`, a `config:` wildcard action, or an aggregator action on the drift role |
| SNS data key, ViaService | apply inline, central CMK, `kms:ViaService = sns.us-east-2.amazonaws.com` | Statement present beside `DecryptStateKms`, not inside it | ViaService folded into `DecryptStateKms` (that would break state writes) |
| Assume targets | both inline policies | Apply lists the two write role ARNs. Drift lists the two read role ARNs and the two write role ARNs | Drift can assume a write role because that ARN was added to the write role's trust |

Apply inline actions, resource-scoped except the Config recorder and delivery-channel actions (see above): `guardduty:*`, `securityhub:*`, `inspector2:*`, the named Config actions, `iam:CreateServiceLinkedRole` with `iam:AWSServiceName` in `guardduty.amazonaws.com`, `securityhub.amazonaws.com`, `inspector2.amazonaws.com`, `config.amazonaws.com`, `malware-protection.guardduty.amazonaws.com`; `s3:*` on `aa-config-delivery-us-east-2` only; `s3:GetBucket*` and `s3:PutBucket{Lifecycle,Versioning,PublicAccessBlock,Policy,Encryption}` on `aa-central-audit-logs-2026` only; `events:*` and `sns:*` on `qvr-security-*`.

### Security

Trust is GitHub OIDC for this repo, environment `org-security` or `drift`, ref `refs/heads/master` only. The drift role cannot write state (`state_read_only`). State objects use the central CMK through the module grant and `Enable IAM User Permissions` (`main.tf:58-66`); this row does not edit that statement. The log key does not exist yet; the alias ARN in IAM is inert until 001c-pre. No secrets, no access keys. Role ARNs go into GitHub repository variables, not GitHub secrets.

### Rollout

Mark applies by hand after the PR merges: SSO profile for Security-Audit, local state per the README, plan shows only the provider and two roles plus their policies, apply, paste the summary. Nothing lands on test or prod. The org-security pipeline cannot run until this apply and 001a-pre-BS are done.

## 001a-pre-BS — hand, bootstrap

### Touched code

- New `infra/bootstrap/org_security_role.tf`: `quiver-org-security-mgmt` and `quiver-org-security-mgmt-read`, each with its own trust and policy. Pattern is `cross_account_role.tf` (`quiver-deploy-management`), which stays a Route53 role.
- `infra/bootstrap/README.md` re-apply section (`:44-74`, sample at `:58-66`). The chicken-and-egg section heading is line 95; the sentence is line 97.
- `cross_account_principal_arns` stays the apply-time list (`variables.tf:36-54`). No default principals committed.
- Depends on the roles from 001a-pre-SA existing before they are named in the bucket policy (S3 `Invalid principal`, README line 68). Depends on deploy-test and deploy-prod already existing.

No `config` actions in this PR. They are added to the write role in the 001c PR, and Mark re-applies bootstrap before the 001c pipeline apply.

The management read role is not a state-bucket principal.

### Rulings

| Requirement | Where | Check | Fails when |
| --- | --- | --- | --- |
| Done-when 1, bucket policy | `aws_s3_bucket_policy.tfstate` via `cross_account_principal_arns` | `get-bucket-policy` `AllowCrossAccountStateObjects` contains both org-security role ARNs | Either ARN missing, or a management role ARN added. Account ids in a pasted policy are redacted |
| Done-when 2, init | 001a CI, after this apply | `terraform init` against `infra/org-security` | 403 `HeadObject` / `AccessDenied` (README `:70-74`) |
| Done-when 3, one principal each | `org_security_role.tf` | `get-role` on `quiver-org-security-mgmt` lists only `gha-org-security-apply`. `get-role` on `quiver-org-security-mgmt-read` lists only `gha-org-security-drift` | A second principal, a deploy-test ARN, or drift on the write role |
| Assume-denied, management half | `security-drift.yml` step after this apply, as `gha-org-security-drift` | `AssumeRole` on the write role returns `AccessDenied` | The assume succeeds, or the write-role ARN variable is empty |
| Ruling 8 | this policy + `DecryptStateKms` | init succeeds and the central key policy is unchanged | A new key-policy statement "for state" |
| Ruling 11 | write-role inline `cloudtrail:UpdateTrail` | Policy JSON. The read role has `GetTrail` and `GetTrailStatus` only | `cloudtrail:*`, `UpdateTrail` on the read role, or a second resource ARN |
| deploy-prod survives | README sample and the pasted plan | Plan principals include `github-actions-deploy-prod` | The sample's deploy-test-only list is what Mark applies |
| Read role has no writes | `quiver-org-security-mgmt-read` | Policy JSON has no `UpdateTrail`, no `Enable*`, no `Register*`, no `budgets:Modify*` | A write action copied onto the read role |

### Security

Trust is AWS-principal, not OIDC. One caller per role. State prefix scoping stays on the caller role in Security-Audit; the bucket policy is bucket-wide for listed principals, which is the existing shape (`bootstrap/main.tf:140-178`). KMS for state stays the central CMK (`DenyUnencryptedObjectUploads` / `DenyWrongKmsKey`, `main.tf:98-133`). No secrets. No `aws:PrincipalArn` condition.

### Rollout

Mark, by hand, after 001a-pre-SA:

1. First re-apply: existing deploy-test, deploy-prod, `gha-org-security-apply`, `gha-org-security-drift`. Not drift-test or drift-prod (those roles do not exist). Not the management roles. Paste the plan.
2. After 001a's deploy-test has created `github-actions-drift-test`: add that ARN. Paste the plan.
3. After the next `v*` release has created `github-actions-drift-prod`: add that ARN. Paste the plan.

Nothing in this row applies through deploy-test or release-prod. Dropping step 2 or 3 leaves that drift role unable to read state. While decision 7 is open the drift workflow does not assume them; the bucket grants are still required before a later accept.

## 001a — pipeline root

### Touched code

New root `infra/org-security/`:

- `versions.tf` (`required_version = "= 1.10.0"`, AWS provider `~> 5.70`)
- `backend.tf` (`key = "org-security/terraform.tfstate"`, `use_lockfile = true`, `kms_key_id` = central CMK)
- `providers.tf` (default = Security-Audit via the OIDC role already assumed in the workflow, `allowed_account_ids`; `aws.management` assumes `var.management_assume_role_arn`; `aws.hipaa` assumes `var.hipaa_assume_role_arn`, block present and unreferenced)
- `variables.tf` with the five flags defaulting false, `budget_subscriber_emails` (validation `length == 1`, no default), plus `trail_log_expiration_days` and `config_log_expiration_days` (validation `>= 365`; trail default 2190). The 365 floor on Config history is the item 9 proposal.
- `budget.tf` only. `guardduty.tf`, `config.tf`, `securityhub.tf`, `inspector.tf`, `trail_bucket.tf`, `alerts.tf` are created by their own rows
- `.terraform.lock.hcl` for `linux_amd64` and `darwin_arm64`
- `.tflint.hcl`, `README.md`

Also:

- `.github/workflows/org-security.yml` and `.github/workflows/security-drift.yml`. Every `uses:` is a full commit SHA with a `# vX.Y.Z` comment. Apply passes the write-role ARNs. Drift passes the read-role ARNs. Drift runs the assume-denied step.
- `scripts/security/verify-baseline.sh`, `scripts/security/verify-baseline.test.sh` (stub `aws` on `PATH`; the `PENDING` case only), `scripts/security/flag-defaults.test.sh`, `scripts/security/expected-defaults.json` (`row` = `001a`, all five flags false), `scripts/security/budget-subscribers.test.sh`, `scripts/security/plan-summary.sh`, `scripts/security/plan-summary.test.sh`, `scripts/security/testdata/plan-delete.json`, `plan-replace.json`, `plan-noop.json`.
- `infra/envs/test/iam_github.tf`: `quiver-org-security-hipaa` and `quiver-org-security-hipaa-read` (AWS trust, not `iam_github_role`) and `module "iam_drift_test_role"` (`iam_github_role`, `state_read_only = true`, prefix `envs/test/`, central CMK, `ReadOnlyAccess`). The HIPAA write role gets the named Config actions and `iam:CreateServiceLinkedRole` for `config.amazonaws.com`. The HIPAA read role gets the four Describe actions only.
- `infra/envs/prod/iam_github.tf`: `module "iam_drift_prod_role"` the same way for `envs/prod/`. This resource is in the prod composition, so it is created on the next `v*` tag, not on this merge.
- A final `run` step in `deploy-test.yml` after the digest apply (`:264-272`) and in `release-prod.yml` after "Terraform apply (digest pin)" (`:328-337`): `scripts/security/verify-baseline.sh --scope test-env` or `--scope prod-env`. `run` steps need no action SHA.

`iam_github.tf:5-8` (no pull-request plan role) stays. Prod keeps data-sourcing the OIDC provider (`prod/iam_github.tf:18-20`).

Repository variables, not secrets: `AWS_ORG_SECURITY_APPLY_ROLE_ARN`, `AWS_ORG_SECURITY_DRIFT_ROLE_ARN`, `AWS_ORG_SECURITY_MGMT_WRITE_ROLE_ARN`, `AWS_ORG_SECURITY_MGMT_READ_ROLE_ARN`. The two HIPAA ARN variables are set from the deploy-test output after this merge. An empty HIPAA ARN fails the assume-denied step until then.

### Rulings

| Requirement | Where | Check | Fails when |
| --- | --- | --- | --- |
| Done-when 1, PR job has no AWS | `checks` job | Step `aws sts get-caller-identity` fails the job if it succeeds | The job gains `id-token: write`, a role, or static keys |
| Done-when 2, negative trust | one-off job `trust-negative` on the 001a PR only | Logs show `AccessDenied` on `AssumeRoleWithWebIdentity` for both Security-Audit roles; the assertion fails the job if either assume works | The assertion is removed, or the job treats AccessDenied as success |
| Done-when 2, dispatch half | `drift` environment | A `workflow_dispatch` from a non-master branch is rejected before assume | The environment has no master-only deployment branch rule |
| Done-when 3, first apply | `apply` job | Artifact uploaded, `plan-summary` passes, apply exits 0 | Init 403, or `plan-summary` skipped |
| Done-when 3, role trusts | HIPAA roles in this PR; management roles already checked in 001a-pre-BS | `get-role` on each HIPAA role lists exactly one principal | Drift on the write role, or apply on the read role |
| Assume-denied | `security-drift.yml`, as the drift role | Both write-role assumes return `AccessDenied` once both ARN variables are set. Empty ARN fails | Drift is added to a write-role trust, or a missing role is treated as a pass |
| Done-when 4, drift | budget limit edited by hand in Management, then reverted | `workflow_dispatch` of `security-drift.yml`: `tf-drift[org-security]` exits 2, then a later run exits 0. Drift's provider ARN is the read role | `-detailed-exitcode` removed, exit 2 ignored, or drift is passed the write role ARN |
| Done-when 5 | `budget.tf` | `aws budgets describe-budgets` lists `qvr-security-baseline` | Budget name or provider alias changes |
| Decision 6, one subscriber | `budget_subscriber_emails` = `quiveradminalerts@arrowaudiology.com` | `budget-subscribers.test.sh` in `checks`: a fixture with `[]` fails, a fixture with two addresses fails, any other address fails, the committed value has length 1 and equals that list. The PR notes record Neo's confirmation. In the same master `apply` job, after `terraform apply`, describe-notifications fails the run on the same conditions. Budget notifications are not confirmed with `confirm-subscription` | Empty list, a second address, any other address, the PR notes omit Neo's confirmation, or describe-notifications moved out of the apply job |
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
| Flags default off, this PR only | `expected-defaults.json` `row` = `001a` | `flag-defaults.test.sh` requires all five false. A plan with no `-var` shows no service resources | The file names a later row, or a service flag defaults true in 001a |
| Stub aws | `verify-baseline.test.sh` | `command -v aws` is the stub. `--pre` with the stub exits 0. The false-flag case prints `PENDING` and not `PASS` | The test invokes the real AWS CLI, or a false flag prints `PASS` |

`plan-summary` looks up the merged PR's labels with `pull-requests: read`. Lookup failure with a delete or replace in the plan fails the job. The fixture test covers the label input; the workflow always passes it.

`trust-negative` is the only 001a job with `id-token: write` on a pull request. It is deleted in 001b.

Budget and the one subscriber, both in this row. `aws_budgets_budget.qvr_security_baseline` on `aws.management`, monthly `COST`, $150, services GuardDuty, Security Hub, Inspector, Config, CloudWatch, S3, actual > 80% and forecasted > 100%, one subscriber. AWS Budgets does not accept a notification with an empty subscriber list. The address is `quiveradminalerts@arrowaudiology.com`. Neo confirmed on 2026-10-17, about 10:34 PM CT, that the members are Mark and Alyssa Rex, that the list accepts external senders, and that it is not accept-only and has no moderation. The 001a gate is cleared. The 001a PR notes carry that confirmation. describe-notifications (`describe-notifications-for-budget`, then `describe-subscribers-for-notification`) is a step in the same master `apply` job, after `terraform apply`. A failure fails that run. Budget notifications do not use `confirm-subscription`. Rollback of a wrong address is a follow-up PR that changes `budget_subscriber_emails`; the next master apply updates the notification in place. Do not hand-edit the subscriber in the console, because drift would flag that. If the budget itself is wrong, delete it through a revert PR with the `allow-destroy` label. The budget holds no data, and nothing else in 001a depends on it. No second subscriber (ruling 6).

### Security

Apply job: `environment: org-security`, `id-token: write`, assumes `gha-org-security-apply` only, then the write roles. Drift job: `environment: drift`, assumes `gha-org-security-drift`, then the read roles. State key `org-security/terraform.tfstate` in the Management bucket, central CMK, `use_lockfile`. HIPAA drift roles, when later used, get `s3:Get*`/`List*` and `kms:Decrypt`/`DescribeKey` on the central CMK only, prefix `envs/<env>/`, covered by `AllowHipaaProdWorkloads` (`main.tf:147-170`, ViaService includes S3). No `GetSecretValue`. No GitHub secrets.

`security-drift.yml` schedules `0 11 * * *` and allows `workflow_dispatch`. Exit code 2 or 1 fails `tf-drift`. Publishing to `qvr-security-alerts` is added in 001b; until then failure mail is GitHub's notification.

### Rollout

Mark, before merge:

1. Create GitHub environments `org-security` and `drift`, deployment branches = `master` only.
2. The Neo gate is cleared. On 2026-10-17, about 10:34 PM CT, Neo confirmed that `quiveradminalerts@arrowaudiology.com` has members Mark and Alyssa Rex, accepts external (AWS) senders, and is not an accept-only list and has no moderation. The 001a PR notes carry that confirmation. The 001a commit contains that single subscriber on `qvr-security-baseline`. Empty, two, or any other address fails `budget-subscribers.test.sh` before merge.
3. Add the new required check contexts to `master-baseline` once the job names exist.

On merge: `org-security.yml` apply creates the budget in Management, assuming the management write role, then describe-notifications in that same job. deploy-test creates both HIPAA org-security roles and `github-actions-drift-test`. The 001a PR body states that drift stays red until that deploy-test has created `quiver-org-security-hipaa`. An empty HIPAA write-role ARN fails the assume-denied step. The apply job does not wait on deploy-test, so a red drift run immediately after merge is expected and is not a failed apply. The next drift run, after the role exists, passes. Mark then does bootstrap re-apply step 2.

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

- `infra/org-security/guardduty.tf`, `alerts.tf`. `enable_guardduty` default changes from false to true in this PR.
- `scripts/security/verify-baseline.sh` gains the GuardDuty checks, including a failure when `enable_guardduty` is still false, and the SNS confirmation check. `verify-baseline.test.sh` gains the two 001b detector stub-aws fail cases and the `PendingConfirmation` case. `flag-defaults.test.sh` expects `enable_guardduty` true and the other service flags still false.
- Delete `infra/modules/security_baseline/` (no `module "security_baseline"` caller) and the bullet at `infra/README.md:16`. Org-security README says the org trail stays the only trail. Do not copy the hardcoded EBS malware block.
- Remove job `trust-negative` from `org-security.yml`.
- Depends on 001b-pre (central CMK allows EventBridge and SNS in Security-Audit) and on the apply role's GuardDuty and SNS permissions.

Resources: `aws_guardduty_organization_admin_account` on `aws.management` (admin = Security-Audit); detector, org configuration `auto_enable_organization_members = "NEW"`, and `aws_guardduty_member` for in-scope accounts on the default provider. Features via `aws_guardduty_detector_feature`: S3 data events, RDS login, Runtime monitoring with ECS Fargate agent management, Lambda network logs enabled; EKS and EBS malware not enabled. `include_standard_app` adds that account only when true (decision 1).

`aws_sns_topic.qvr_security_alerts` with the central CMK (not the log key). Exactly one `aws_sns_topic_subscription`, email, the same address as `budget_subscriber_emails`. The apply creates that subscription, and it is `PendingConfirmation` until a person confirms it. The first `verify-baseline` run after the 001b apply therefore fails on `PendingConfirmation`. The check is not relaxed to make that first run pass. The 001b PR body says so. Mark or Alyssa then runs `aws sns confirm-subscription --authenticate-on-unsubscribe true`, using the token from the confirmation email, and re-runs `verify-baseline`. They do not click the link. An unsubscribe link on a later message would remove the one subscription for every member. `aws_cloudwatch_event_rule` for GuardDuty severity ≥ 7 targeting the topic. `depends_on` for disable: members → org configuration → detector → delegated admin.

### Rulings

| Requirement | Where | Check | Fails when |
| --- | --- | --- | --- |
| Flag on | `variables.tf` | `flag-defaults.test.sh` expects true. Post-apply `verify-baseline` fails if `enable_guardduty` is still false, and it fails if a detector is not `ENABLED` | The default stays false, or apply used `-var enable_guardduty=false` and the job still passed |
| Done-when, detectors | `verify-baseline.sh` post-apply | One detector `ENABLED` per in-scope account; delegated admin = Security-Audit; members `Enabled`; the ruling 4 features `ENABLED` | A feature block copied from `security_baseline/main.tf` (EBS malware hardcoded on) |
| Stub-aws fail cases | `verify-baseline.test.sh` | Detector `DISABLED` exits non-zero. EBS malware `ENABLED` exits non-zero. Both with `--pre` exit 0 | Either stub-aws case exits 0 without `--pre`, or `--pre` exits non-zero |
| 0 to destroy | `plan-summary` | First plan has no `delete` | An import was skipped after `--pre guardduty` found a detector |
| Sample email | Mark, `aws guardduty create-sample-findings` in Security-Audit | Email arrives at `quiveradminalerts@arrowaudiology.com` | The subscription is pointed at a second address or any other address |
| Disable artifact | master `apply` job, extra plan `-var enable_guardduty=false`, not applied | Artifact deletes only GuardDuty resources and the GuardDuty EventBridge rule | The plan deletes the topic, the budget, or the log key |
| Day-14 | PR comment | Cost Explorer vs the brief's GuardDuty row ($15–35 HIPAA, $3–8 audit, $3–8 management) | Over the high end and no follow-up |
| Ruling 1 | member `for_each` | Standard-App absent from the plan | Flag default true |
| Ruling 6 | subscription resource, then `confirm-subscription` | Count 1, address equals `quiveradminalerts@arrowaudiology.com`, ARN is not `PendingConfirmation`, `ConfirmationWasAuthenticated` is true. The first post-apply run fails on `PendingConfirmation`. The pass is the re-run after `confirm-subscription --authenticate-on-unsubscribe true` | A second `aws_sns_topic_subscription`, a different address, a pending subscription treated as success, `ConfirmationWasAuthenticated` false, the check relaxed for that first run, or the email link clicked instead of the CLI |
| `trust-negative` gone | `org-security.yml` | `checks` still has no `id-token: write`. No job on `pull_request` has it | The job remains |

### Security

Pipeline apply as 001a. SNS encryption is the central CMK; the key policy from 001b-pre is what allows EventBridge to publish. The apply role's SNS KMS statement keeps `kms:ViaService`. No secrets. Findings email is `quiveradminalerts@arrowaudiology.com` (decision 6). Confirmation uses the CLI flag above. Budget notifications stay on the describe-notifications check from 001a.

### Rollout

On merge, `org-security.yml` applies GuardDuty in Security-Audit and the delegated admin in Management (write role). Members in HIPAA use the org admin APIs from Security-Audit, not `aws.hipaa`. No test or prod composition change. The apply creates the email subscription in `PendingConfirmation`. The first `verify-baseline` run after that apply fails on `PendingConfirmation`. That failure is expected. The check is not relaxed to make the first run pass. Mark or Alyssa then runs `aws sns confirm-subscription --authenticate-on-unsubscribe true` and re-runs `verify-baseline`. That re-run is the pass. Mark sends the sample finding after it. The 001b PR body says this.

## 001c-pre — hand, `alias/qvr-audit-logs`

### Touched code

- New `infra/security-audit/log_kms.tf`: `aws_kms_key.audit_logs` (`enable_key_rotation = true`, `deletion_window_in_days` 30, `lifecycle { prevent_destroy = true }`), `aws_kms_alias.audit_logs` name `alias/qvr-audit-logs`, `aws_kms_key_policy.audit_logs`.
- `infra/security-audit/README.md`: this root creates this key. It still does not create the central CMK. App-fields keys stay in `app_fields_kms.tf`.
- Central `aws_kms_key_policy` is not edited. Org-security does not manage this key. It reads the alias with `data.aws_kms_alias` starting in 001c.
- Decision 8 is accepted, so this PR also updates `.cursor/rules/aws-hipaa-cloud.mdc`, `AWS_ARCHITECTURE.md` §3, `docs/adr/0019-audit-log-kms-key.md` (next free number; 0018 exists; the ADR is not a file today), and `docs/secrets-and-encryption.md` (then `pnpm updocs`; that page is on the operator-docs manifest; do not link `AGENTS.md` from it). Those edits say: third class, Security-Audit, us-east-2, alias `alias/qvr-audit-logs`; workload accounts and deploy roles are not principals; central CMK rules otherwise unchanged; the doc cites the alias and says the ARN is `terraform output` after the hand apply. No key id hardcoded before apply. Mark's acceptance named the ADR, the encryption rule, and the architecture doc. The secrets page was already on the follow-on list, and it stays.

Decision 8 is accepted. `log_kms.tf` merges and Mark applies it by hand. This plan does not run apply. Bob (`43fbaaee`) listed 001c-pre as blocked. Blackhat narrowed that, and acceptance removes the remaining wait. The central key policy is not edited here. That edit is 001e-kms (e).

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
| Done-when 2 | key policy | Exactly the five Sids | A sixth statement, or `AllowHipaaProdWorkloads` copied onto this key |
| Ruling 1, account set | `get-key-policy` compared with the in-scope accounts | HIPAA, Management, and Security-Audit each appear in Sid 4. Standard-App is absent while decision 1 is open. No HIPAA root and no Management root | An out-of-scope account id, a missing in-scope account, or a workload root principal |
| Done-when 3 | apply-role IAM from 001a-pre-SA | Policy simulator: `PutKeyPolicy` on this key is deny | The apply role's inline policy gains `kms:Put*` |
| Ruling 5 and 10 | this file vs `main.tf` | Central `aws_kms_key_policy` has 0 changes in the plan | The CloudTrail statement on the central key is edited in this PR (that is 001e-kms (e)) |
| Decision 8 docs | PR diff | The four doc paths name the third class and the alias, and they do not hardcode a key id. `pnpm updocs` has been run for the secrets page | A key UUID is committed, the docs still say two CMK classes, or the secrets page is edited without `pnpm updocs` |

### Security

Hand apply, local state. Losing `EnableSecurityAuditAdmin` makes the key unmanageable; the plan must show that statement. `prevent_destroy` stops a later flag from deleting it. Readers in Security-Audit decrypt only through S3, and only if their IAM grants `kms:Decrypt`. Workload roles cannot be given decrypt by an IAM policy in HIPAA, because the key policy never delegates to that account. No secrets. The key id is an output, not a committed UUID, until the hand apply has happened. 001c consumes the alias.

### Rollout

Mark, by hand, after this PR merges. Plan shows the new key, alias, and policy only. Paste the summary, including `get-key-policy` for ruling 1. No test, prod, or org-security apply. The agent does not apply. 001c and 001e-kms may use the key after this hand apply.

## 001c — Config bucket and Security Hub

Decision 8 is accepted. The bucket uses SSE-KMS on `alias/qvr-audit-logs`. 001d and 001e are not held for this row. Either may still merge first.

### Touched code

- `infra/org-security/config.tf`, `securityhub.tf`. `enable_config` and `enable_securityhub` default to true in this PR.
- `data.aws_kms_alias.audit_logs` name `alias/qvr-audit-logs` on the default provider.
- `infra/bootstrap/org_security_role.tf`: the named Config actions on `quiver-org-security-mgmt` only. The read role already covers Config reads through `ReadOnlyAccess`. Mark re-applies bootstrap first. The re-apply does not change the principal list.
- `verify-baseline.sh` gains Config and Security Hub checks, and it keeps running the GuardDuty checks because those flags are already true. `verify-baseline.test.sh` gains the three 001c stub-aws fail cases plus the cumulative case (detector `DISABLED` while `enable_guardduty=true`). `expected-defaults.json` `row` becomes `001c`. Post-apply `verify-baseline` fails if `enable_config` or `enable_securityhub` is still false, and it fails if GuardDuty has drifted.
- Depends on the named Config actions already on `quiver-org-security-hipaa` and on `gha-org-security-apply` from 001a, and on 001c-pre (key and Sid 4).

Bucket `aa-config-delivery-us-east-2` in Security-Audit: versioning, all public-access blocks, SSE-KMS with the log key (`bucket_key_enabled = true`), lifecycle expiration `var.config_log_expiration_days` (≥ 365, item 9 proposal), `prevent_destroy`. Bucket policy: `config.amazonaws.com` `GetBucketAcl`, `ListBucket`, `PutObject` with `aws:SourceAccount` and `aws:SourceArn` for in-scope accounts and `s3:x-amz-acl = bucket-owner-full-control`; denies copied from `bootstrap/main.tf:98-133` (non-KMS put, wrong key id) plus non-TLS. Delivery channel `s3_kms_key_arn` is the log key ARN from the data source (the key id, not an alias).

Recorders named `qvr-config` on the default provider, `aws.management` (write role during apply, read role during drift), and `aws.hipaa` (same split). This is the first use of `aws.hipaa`. Recording group is the FSBP resource types this estate actually has (the 001c PR lists the types and the controls left without data, per Bob answer 3). `recording_mode` continuous, with daily overrides for `AWS::ECS::TaskDefinition`, `AWS::ECS::Service`, `AWS::EC2::NetworkInterface`. Global types recorded in us-east-2 only. `depends_on` for disable: recorder status → delivery channel → recorder, and the delegated admin last.

Security Hub: `aws_securityhub_organization_admin_account` on `aws.management`; account with `enable_default_standards = false`; org configuration; finding aggregator home us-east-2 (`aws_securityhub_finding_aggregator`, not a Config aggregator); one `aws_securityhub_standards_subscription` for FSBP v1.0.0. EventBridge rule for CRITICAL/HIGH, FAILED, ACTIVE, to `qvr-security-alerts`.

### Rulings

| Requirement | Where | Check | Fails when |
| --- | --- | --- | --- |
| Flags on | `variables.tf` | `flag-defaults.test.sh`. Post-apply `verify-baseline` fails if `enable_config` or `enable_securityhub` is still false. Recorders recording and one FSBP subscription | Either default stays false |
| Done-when, encryption | a new object in the Config bucket | `ServerSideEncryption` is `aws:kms` and the key id is the log key | SSE-S3, or the central CMK |
| Done-when, recorder and delivery | `verify-baseline.sh` | `recording: true` and both delivery `lastStatus = SUCCESS` per in-scope account. `LatestDigestDeliveryTime` is not a Config field; digest checks start in 001e-kms | A recorder missing in HIPAA or Management |
| Stub-aws fail cases | `verify-baseline.test.sh` | Recorder off, delivery `FAILURE`, and a second standards subscription each exit non-zero. `--pre` exits 0 on all three | A stub-aws case exits 0 without `--pre` |
| Done-when, Hub | script | FSBP `READY`, one finding aggregator, delegated admin = Security-Audit | A second standards subscription |
| 0 to destroy | `plan-summary` | `--pre config` output pasted; imports for anything found | A recorder already in an account is created instead of imported |
| Disable artifact | `-var enable_config=false` and `-var enable_securityhub=false` plans, not applied | Each deletes only that service and its EventBridge rule. The bucket has `prevent_destroy`, so the config-off plan must not destroy the bucket | The plan destroys the bucket or the log key |
| Day-14 | PR comment | Brief's Config and Security Hub rows | Over the high end and no scope follow-up (Config scope first) |
| Ruling 2 | `securityhub.tf` | `enable_default_standards = false` and one subscription | CIS ARN added |
| Ruling 3 | recorder `recording_mode` | Daily overrides present for the three types | Overrides removed to "simplify" |
| Ruling 9 | delivery channel | Bucket name is `aa-config-delivery-us-east-2` | Trail bucket name |
| Ruling 10 | encryption resource | `sse_algorithm = "aws:kms"`, `bucket_key_enabled = true` | `AES256` |
| Named Config, no wildcard | bootstrap write role and the apply role | Policy JSON check from the named-action section | `config:*` returns, or a never-grant action is present |
| Bootstrap hand before pipeline | `org_security_role.tf` | 001c PR contains Mark's pasted bootstrap plan, principals unchanged | Pipeline apply runs first and the Management recorder gets 403 |
| No Config aggregator | `config.tf` | Plan has no `aws_config_configuration_aggregator` | The permission-only aggregator actions are implemented as a resource |

### Security

Org-security apply writes the bucket and the Security-Audit recorder with the apply role (named Config actions, `s3:*` on this bucket name, `kms:DescribeKey` on the log key). Management recorder uses `quiver-org-security-mgmt` after the hand re-apply. HIPAA recorder uses `quiver-org-security-hipaa`. Drift refreshes those accounts through the read roles. Config delivers as `config.amazonaws.com` under Sid 4; the Config service-linked role gets no KMS grant. No secrets. Standard-App stays out (decision 1). The PR states the `Resource: "*"` exception for the recorder and delivery-channel actions.

### Rollout

Mark re-applies bootstrap (named Config actions on the write role only; principal list unchanged) and pastes the plan. Then the merge's `org-security.yml` apply creates the bucket, recorders, and Security Hub. No `envs/test` or `envs/prod` change. HIPAA resources are created through `aws.hipaa` from this pipeline, not by deploy-test.

## 001d — Inspector and `scan_on_push`

This row does not read the log key or the Config bucket. It may merge before 001c. Decision 8 is accepted, and that does not order 001d after 001c.

### Touched code

- `infra/org-security/inspector.tf` and an Inspector EventBridge rule in `alerts.tf` (CRITICAL → the same topic). `enable_inspector` default changes to true.
- `verify-baseline.sh` and the 001d stub-aws fail case in `verify-baseline.test.sh`. `expected-defaults.json` `row` becomes `001d`. The run still checks every flag that is already true. Config and Security Hub print `PENDING` if 001d merges before 001c. A false flag, including `include_standard_app`, prints `PENDING` and never `PASS`. Post-apply `verify-baseline` fails if `enable_inspector` is still false.
- `scan_on_push = false` at `infra/envs/test/ecr.tf:8`, `infra/envs/prod/ecr.tf:8`, `infra/envs/prod/ecr_sftp.tf:8`.
- `infra/modules/ecr/variables.tf` default of `scan_on_push` from `true` to `false`, so a later repository does not turn basic scan back on. The module README table updates with it.
- Depends on the apply role's `inspector2:*` and on the management write role's delegated-admin permissions from 001a-pre-BS. ECR resources are the test composition (merge) and the prod composition (tag).

Resources: `aws_inspector2_delegated_admin_account` on `aws.management`; enabler for ECR, LAMBDA, and EC2 for in-scope accounts; org configuration auto-enable; member associations. `depends_on`: members → org configuration → enabler → delegated admin. Standard-App only with the flag.

### Rulings

| Requirement | Where | Check | Fails when |
| --- | --- | --- | --- |
| Flag on | `variables.tf` | `flag-defaults.test.sh`. Post-apply `verify-baseline` fails if `enable_inspector` is still false. EC2 `ENABLED` | The default stays false |
| Done-when, org | `verify-baseline.sh` after org-security apply | `batch-get-account-status` ECR, LAMBDA, EC2 `ENABLED` for in-scope accounts | EC2 omitted, or Standard-App included |
| Stub-aws fail case | `verify-baseline.test.sh` | EC2 `DISABLED` exits non-zero. `--pre` exits 0 | The stub-aws case exits 0 without `--pre` |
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

On merge: org-security enables Inspector for in-scope accounts, and deploy-test sets test `scan_on_push` false. Prod repositories stay scan-on-push until the next `v*` tag, which applies `ecr.tf` and `ecr_sftp.tf` and runs `--scope prod-env`. Mark does not hand-apply this row. Post-apply `verify-baseline` fails if `enable_inspector` was left false.

## 001e — retention, Aurora imports, trail lifecycle

This row does not change trail encryption. Trail encryption stays at whatever `--pre` recorded. 001e-kms follows this row and the hand-applied log key. Decision 8 is accepted, so 001e-kms is unblocked once those exist.

### Touched code

Item 9 is open. This PR keeps the 365 proposal and its body says item 9 and decision 2 are open, including the prod flow-log change. If Mark declines before merge: do not edit the two test env files; add those addresses to the exception file; set `flow_logs_retention_days = 90` on the test network module only so the module default does not sweep test. The exception file is otherwise empty.

CloudWatch, same PR as the guard so `checks` is green when the proposal is what is merging:

- `infra/modules/network/variables.tf:55-58`: proposed default 365, validation `>= 365`. Callers in `envs/test/network.tf` and `envs/prod/network.tf` already pass the central CMK and do not set retention, so both inherit the proposal. Prod moves 90→365 on the `v*` tag that contains this commit. That prod change is item 9.
- `infra/modules/observability/variables.tf` `log_retention_days`: proposed default 365, validation `>= 365`. README table. `infra/envs/test/observability.tf:9` set to 365. Prod `:9` is already 365; the comment on line 8 is updated.
- `infra/modules/cognito/variables.tf` `log_retention_days`: proposed default 365. Validation stays inside the CloudWatch allow-list and adds `>= 365` (drops 0 and 90). README. `infra/envs/test/cognito.tf:27` set to 365. Prod `:32` stays 365.
- `infra/modules/sftp_relay/variables.tf` `log_retention_days`: keep default 365, add validation `>= 365`. `object_retention_days` stays 90.
- `infra/envs/prod/README.md` retention row, and the test README if it states 90 for these groups.

Aurora:

- `infra/modules/aurora`: `aws_cloudwatch_log_group` for `error` and `slowquery`, names `/aws/rds/cluster/${aws_rds_cluster.this.cluster_identifier}/{error,slowquery}`, `retention_in_days` from a new variable default 365 with validation `>= 365`, `kms_key_id = var.kms_key_arn` (central CMK). No `depends_on` linking the groups to the cluster. Cluster id in Terraform is `quiver-test-aurora` and `quiver-prod-aurora` (`name_prefix` + `-aurora`).
- `import` blocks in `infra/envs/test` and `infra/envs/prod` for those four groups. Ids confirmed by `--pre`, not assumed from this paragraph if the live name differs.

Guard:

- `.github/workflows/ci-pr.yml` job `log-retention-guard` on PRs that touch `infra/**`. Pinned conftest (version and checksum recorded in the PR, not a floating download), `--parser hcl2`, paths `infra/envs/test`, `infra/envs/prod`, `infra/modules`.
- `policy/terraform/log_retention.rego`, `policy/terraform/log_retention_exceptions.json` (empty unless decision 2 / item 9 is declined), `policy/terraform/testdata/bad_log_group.tf` (90 days, no `kms_key_id`), `good_log_group.tf`.
- `conftest verify` in that job. `org-security.yml` `checks` gains the same step.
- Mark adds the job name to ruleset `master-baseline`.

Trail bucket, encryption unchanged:

- `infra/org-security/trail_bucket.tf` on the default (Security-Audit) provider. Import bucket, versioning, public-access block, and bucket policy verbatim. Add lifecycle: Glacier IR at 90 days, expire at `var.trail_log_expiration_days`, noncurrent expire 365. `prevent_destroy` on the bucket. No `aws_s3_bucket_server_side_encryption_configuration` in this PR.
- `verify-baseline.sh` checks the lifecycle is ≥ 365 and that bucket encryption is still whatever `--pre` recorded. This row does not change the trail's `KmsKeyId`. Oct 15 evidence shows that key is the central CMK. The bucket's default encryption is the `--pre` paste, not an assumption that it is SSE-S3. `verify-baseline.test.sh` gains the three 001e stub-aws fail cases.

`envs/dev` is outside the guard paths. It has no CloudWatch log groups.

### Rulings

| Requirement | Where | Check | Fails when |
| --- | --- | --- | --- |
| Guard fails closed | `conftest verify` | `bad_log_group.tf` fails; `good_log_group.tf` passes; the tree passes | The bad fixture is deleted, or the policy ignores a variable default |
| Guard sees the three extra variables | rego over `infra/modules/**` | A temporary default of 90 on `observability` `log_retention_days` fails CI | The policy only matches literals |
| Exceptions | `log_retention_exceptions.json` | Empty file while the proposal stands. A 90-day group not listed fails | An entry added without decision 2 / item 9 declined |
| Red cases | `verify-baseline.test.sh` | A group at 90 days, a group with no KMS key, and trail expiration at 300 each exit non-zero. `--pre` exits 0 on all three | A case exits 0 without `--pre` |
| Trail import | `trail_bucket.tf` plan | Bucket, versioning, PAB, and policy imported; only lifecycle changes; 0 destroy; encryption resource absent | The plan recreates the bucket or changes the policy |
| Trail still delivers | after apply | `get-trail-status` `LatestDeliveryTime` advances | Lifecycle expiration under 365, or a policy edit |
| Test Aurora | deploy-test plan | `2 imported, ≤2 in-place updates on those groups only, 0 add, 0 destroy, 0 changes to aws_rds_cluster`. `--scope test-env` retention ≥ 365 and KMS on every group | A `delete`/`create` pair on a log group, or an import count other than 2 |
| Prod Aurora and flow logs | the `v*` release that contains this commit | Same import counts; `--scope prod-env` green. The PR body names the prod flow-log move as open item 9 | Prod imports applied by a laptop `terraform apply` ahead of the tag |
| Ruling 5 | Aurora `kms_key_id` | Central CMK. No new statement in `security-audit/main.tf` | Groups encrypted with the log key, or a key-policy edit "because the plan failed" |
| Ruling 3 / decision 3 | trail lifecycle | `var.trail_log_expiration_days` ≥ 365, default 2190 | Default 90 copied from the state bucket |
| Day-14 | PR comment | Brief's CloudWatch and S3 rows | Over the high end and no follow-up |
| Item 9 | PR body | States that decision 2, the prod flow-log change, and Config history ≥ 1 year are open, and that Dwight is the HITRUST ask | The body calls 365 a ruling, or prod flow logs are omitted from item 9 |

### Security

Org-security apply imports the trail bucket with the apply role's limited `s3:PutBucketLifecycle` (and the Get/Put set from 001a-pre-SA). It cannot `PutBucketEncryption` in this row because the resource is absent; the IAM permission exists and is unused until 001e-kms. Aurora groups use the central CMK. `AllowCloudWatchLogsEncryptForWorkloadAccounts` already covers HIPAA log groups in us-east-2. No secrets. `prevent_destroy` on the trail bucket. The guard's exception file is the only waiver, and it ships empty while the proposal stands.

### Rollout

On merge, with item 9 still open and the 365 proposal in the diff: deploy-test applies test retention, test flow logs, and the two test imports, then `--scope test-env`. Org-security applies the trail lifecycle. On the next `v*` tag: release-prod applies the prod flow-log retention change, prod observability (already 365), and the two prod imports, then `--scope prod-env`. Mark's only hand step is the ruleset context. 001e-kms has not started. If Mark declines item 9 before this merges, the exception path in Touched code is the diff instead.

## 001e-kms — trail onto the log key

Decision 8 is accepted. Separate PR after 001e's done-whens are green and after the log key from 001c-pre exists. Three applies, in order. (c) and (d) are separate applies. (e) deletes `Allow CloudTrail Service`. `AA-Org-Trail` is on the central CMK today. Digest exclusions stay. After (d) and before (e), revert the bucket denies and the default encryption first, then the trail. After (e): (1) put `Allow CloudTrail Service` back on the central CMK, (2) revert the bucket denies and the default encryption, (3) point the trail back at the recorded `KmsKeyId` (never an empty id), (4) run `get-trail-status` within 15 minutes. See "Decision 8" and BH-78-R1.

### Touched code

(a) and (b) are already applied (001c-pre key, 001e lifecycle). This PR does not re-create them.

(c) `infra/org-security/trail.tf`: `aws_cloudtrail.org` on `aws.management` for `AA-Org-Trail`, `kms_key_id` = the log key ARN from the alias data source. The apply uses the management write role. Import the trail. Every other argument matches `--pre cloudtrail` pasted in the PR, including `LogFileValidationEnabled` and `KmsKeyId`. If the provider cannot express "only kms_key_id", `lifecycle { ignore_changes = [...] }` lists every other attribute that `--pre` showed, and the plan still shows the `kms_key_id` update. `--pre` records `KmsKeyId`. The expected value is the central CMK. The PR uses the pasted ARN. It does not hardcode one.

Rollback while (d) is not applied: `aws cloudtrail update-trail --name AA-Org-Trail --kms-key-id` set to the `KmsKeyId` `--pre cloudtrail` recorded, under the Management profile, then `get-trail-status` within 15 minutes. Never `--kms-key-id ""`.

(d) A later apply, only after (c)'s done-when: `aws_s3_bucket_server_side_encryption_configuration` on the imported trail bucket, SSE-KMS, log key, bucket keys on; bucket policy gains the three denies (non-KMS put, wrong key id, non-TLS). When `--pre` recorded `LogFileValidationEnabled` true, both KMS denies exclude `AWSLogs/*/CloudTrail-Digest/*` (condition or resource ARN, named in the PR). The TLS deny stays on the whole bucket. When validation was off, those two denies have no digest exclusion, and a later change that turns validation on adds the exclusion in the same change. Objects written before (c) are SSE-KMS under the central CMK and stay that way. Digest objects stay SSE-S3. Log readers keep decrypt on the central CMK for that history and need decrypt on the log key (Sid 5 plus IAM) for new objects. A later reader grant that names only one of those keys is incomplete. This fold adds no key-policy statement and no HIPAA or Management root. The PR states that, and does not run a copy or a batch re-encrypt.

Rollback after (d), and before (e): revert the bucket-policy denies and the default encryption first (back to the bucket default `--pre` recorded), then `update-trail` with the recorded `KmsKeyId`, then `get-trail-status` within 15 minutes. Never `--kms-key-id ""`. Reverting the trail first writes central-CMK objects into the wrong-key deny.

(e) Hand, `infra/security-audit/main.tf`: delete the Sid `Allow CloudTrail Service` (`:70-87`) and its README row. Do not replace it with a `SourceArn` condition. `Enable IAM User Permissions` unchanged. `get-key-policy` shows no `cloudtrail.amazonaws.com` principal. This edit is its own commit so the org-security apply of (c) and (d) is not mixed into the security-audit state.

Gate before (e). All of these, or (e) does not run:

- At least one digest delivered after (d), with `LatestDigestDeliveryError` empty. Digests are about hourly, so 15 minutes is not enough. Wait 75 minutes, or until the next digest after the switch.
- A new log object whose `SSEKMSKeyId` is the log key.
- A fresh `describe-trails --include-shadow-trails` in HIPAA, Management, Security-Audit, and Standard-App, and `list-event-data-stores` in Management. Nothing else uses the central CMK. Oct 15 showed `AA-Org-Trail` as the only trail in each account. That reading is not reused. Decision 1 still leaves Standard-App out of the baseline resources. This read includes that account.

Rollback after (e): (1) put `Allow CloudTrail Service` back on the central CMK, (2) revert the bucket denies and the default encryption, (3) point the trail back at the recorded `KmsKeyId` (never an empty id), (4) run `get-trail-status` within 15 minutes. Step (1) is Mark's hand security-audit apply. The Sid returns verbatim, and `get-key-policy` shows the `cloudtrail.amazonaws.com` principal. Step (d) has already put the wrong-key deny in place, so pointing the trail at the central CMK before step (2) blocks delivery. Pointing it back before step (1) also fails, because CloudTrail can no longer use that key.

After (e) succeeds: `get-trail-status` within 15 minutes shows `LatestDeliveryError` and `LatestDigestDeliveryError` empty, and `LatestDeliveryTime` advancing. A new digest inside those 15 minutes is not required. A failure runs the post-(e) rollback.

Depends on the management write role's `cloudtrail:UpdateTrail` (001a-pre-BS) and on Sid 2 and Sid 3 of the log key (001c-pre).

### Rulings

| Requirement | Where | Check | Fails when |
| --- | --- | --- | --- |
| (a) re-confirm | before (c) | `get-key-policy` on `alias/qvr-audit-logs` still the five Sids, and the ruling 1 account comparison still holds | (c) runs against a drifted policy |
| (c) one attribute | trail plan | One update, `kms_key_id`, 0 destroy | Any other trail attribute changes, or a destroy |
| (c) log delivery | within 15 minutes | `LatestDeliveryTime` advances, `LatestDeliveryError` empty | An error is set. Stop. Do not start (d). If the error is `kms:Decrypt` for CloudTrail, the fix is a hand amendment to the log key in `security-audit`, not an IAM widen |
| (c) digest | within 75 minutes, or the next digest | `LatestDigestDeliveryTime` advances past the switch, `LatestDigestDeliveryError` empty | (d) starts on the 15-minute log check alone, or a digest error is set |
| (c) pre recorded | `--pre cloudtrail` pasted in the PR | `LogFileValidationEnabled` and `KmsKeyId` are in the paste. The key is not hardcoded | (d) guesses whether to exclude digests, or a rollback uses `--kms-key-id ""` |
| (d) new objects | after the second apply | A new trail object is `aws:kms` with the log key. An object written before (c) stays SSE-KMS on the central CMK. Readers need decrypt on both keys | A re-encryption job, `sse_algorithm = AES256`, or text that calls those older objects SSE-S3 |
| (d) digest exclusion | bucket policy JSON | When `--pre` showed validation on, both KMS denies mention `CloudTrail-Digest` and the TLS deny does not gain that exclusion | A KMS deny has no digest exclusion, or the digest-delivery check is missing |
| (d) after (c) | two applies | The deny is absent from the (c) plan | One apply contains both the trail KMS change and the bucket deny |
| (e) gate | before the hand apply | One digest after (d) with no error, a new log object on the log key, fresh `describe-trails --include-shadow-trails` in all four accounts, and `list-event-data-stores` in Management showing nothing else on the central CMK | (e) runs on a 15-minute window, skips an account, or reuses the Oct 15 reading |
| (e) | central key policy | No `cloudtrail.amazonaws.com` principal remains. `Enable IAM User Permissions` unchanged. `get-trail-status` within 15 minutes keeps both errors empty and `LatestDeliveryTime` advancing | The Sid remains in any form, or a failure does not start the post-(e) rollback |
| Rollback recorded | PR body | Before (d): restore the recorded `KmsKeyId` only. After (d) and before (e): bucket denies and default encryption first, then that key. After (e): (1) put `Allow CloudTrail Service` back on the central CMK, (2) revert the bucket denies and the default encryption, (3) point the trail back at the recorded `KmsKeyId` (never an empty id), (4) run `get-trail-status` within 15 minutes | Any rollback uses an empty key id, or after (e) the trail is moved before the Sid is back or before the bucket denies are reverted |
| Ruling 10 and 11 | this row | Checks above | `cloudtrail:*` added to the management role to make (c) work |
| 0 to destroy | both plans | `plan-summary` | `prevent_destroy` removed to force the bucket through a replace |

### Security

(c) is the org-security pipeline assuming `quiver-org-security-mgmt`. That role can `UpdateTrail` on this one ARN and cannot `DeleteTrail`, `StopLogging`, or `PutEventSelectors`. (d) is the apply role in Security-Audit using the trail-bucket PutBucket set plus `kms:DescribeKey` on the log key. It still cannot `PutKeyPolicy`. (e) is Mark, local security-audit state, the only principal that may edit the central key policy. No secrets. HIPAA and Management roots stay off the log key. Drift roles still have no decrypt on it; the management read role may `GetBucketEncryption` under `ReadOnlyAccess` without reading objects. History stays readable through the central CMK. New objects need Sid 5. Both grants stay.

### Rollout

Mark re-confirms (a) and the `--pre` paste, including `KmsKeyId` and `LogFileValidationEnabled`. Merge applies (c) only; the bucket deny is not in that configuration yet. Log status is read within 15 minutes. The digest check waits 75 minutes or until the next digest. A second apply of this row then applies (d). The gate before (e) is the digest after (d), the new log object, and the fresh trail and event-data-store reads. Mark then applies (e) by hand and pastes the central key plan, and reads `get-trail-status` within 15 minutes. No `envs/test` or `envs/prod` change. The trail is organization-wide and the switch is global once (c) succeeds.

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

## Files read in full

Read completely while checking this plan against the tree. Account ids and the central CMK id already live in these files. This pass confirmed the list and did not add `AWS_ARCHITECTURE.md` or `infra/security-audit/README.md`.

- `.cursor/rules/aws-hipaa-cloud.mdc`
- `.cursor/plans/qvr_78_brief_v6.md`
- `infra/bootstrap/main.tf`
- `infra/bootstrap/variables.tf`
- `infra/bootstrap/README.md`
- `infra/bootstrap/cross_account_role.tf`
- `infra/security-audit/main.tf`
- `infra/security-audit/versions.tf`
- `infra/security-audit/variables.tf`
- `infra/modules/iam_github_role/main.tf`
- `infra/modules/iam_github_role/variables.tf`
- `infra/modules/iam_oidc_github/main.tf`
- `infra/modules/iam_oidc_github/variables.tf`
- `infra/modules/network/variables.tf`
- `infra/modules/aurora/master_password.tf`
- `infra/modules/security_baseline/main.tf`
- `infra/modules/security_baseline/variables.tf`
- `infra/modules/security_baseline/README.md`
- `infra/modules/sftp_relay/logging.tf`
- `infra/envs/test/iam_github.tf`
- `infra/envs/prod/iam_github.tf`
- `.github/workflows/ci-pr.yml`
- `.github/CODEOWNERS`
- `infra/management/scp-hipaa-region-lock.json`

Read in part, and not claimed in full: `AWS_ARCHITECTURE.md` §1–§5, `infra/security-audit/README.md` (statement table), `infra/modules/aurora/main.tf` (through the log-export argument), `infra/modules/network/flow_logs.tf`, `infra/modules/observability/variables.tf`, `infra/modules/cognito/variables.tf` and `main.tf`, `infra/modules/ecr/variables.tf`, `infra/modules/ecs_alb/variables.tf`, `infra/modules/sftp_relay/variables.tf`, the env `cognito.tf` / `observability.tf` / `ecr.tf` / `network.tf` / `aurora.tf` / `sftp_relay.tf` call sites, `.github/workflows/deploy-test.yml` and `release-prod.yml` (triggers, pin, apply step), `infra/README.md` through the security-baseline bullet, `docs/secrets-and-encryption.md` opening, `docs/adr/README.md`.

## What a row PR contains

The brief's cross-cutting rules apply to every pipeline row: `--pre` output pasted before the first apply, imports for what it finds, `plan-summary` green, the service flag flipped in that PR, the script extension, the matching `verify-baseline.test.sh` cases, the spend line, and the day-14 comment. The disable plan artifact is produced by the master `apply` job, because the PR `checks` job has no AWS credentials. Hand rows paste Mark's plan summary instead of a pipeline artifact.

This plan PR does not satisfy any row's done-when. It does not apply Terraform and it does not assume a role.
