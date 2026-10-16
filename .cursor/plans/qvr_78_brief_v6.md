> Filed by LeBron. v6 (2026-10-16) folds Blackhat's PR 29 rulings 1 (audit-log CMK) and 2 (Cognito pool scope). Account ids and ARNs are placeholders.

---

## title: "INFRA: AWS security baseline (GuardDuty, Security Hub, Inspector, 365-day log retention) + prod Cognito MFA — v3"
date: 2026-10-15
version: v6 (Blackhat PR 29 rulings 1 and 2, 2026-10-16); prev v5 (Bob a3a66a41 Done-when 10/11 + nits); prev v4 (Mark ruling 2026-10-15 on Bob round-three blocker, card comment 3ca08ef5: option (b), GitHub Team; /workspace/reviews/2026-10-15-qvr78-spec-craft-reack-v3.md). v4 changes only the 001a trust/workflow section, its Done-whens 1–2, and Bob nits 2–4.
author: Blackhat (security review)
filer: LeBron (Linear INFRA card QVR-78)
builder: Ford (Terraform PRs in arrow-audiology/quiver)
merge: Mark only, to master
repo_ref: master @ 66d47f54 (66d47f548ddb3dda5cd9898e61e55e5ae12a7f88). All file:line citations are at this SHA.
live_audit: 2026-10-15, read-only SSO profiles quiver-audit-hipaa, quiver-audit-security, quiver-audit-mgmt only; GitHub OIDC customization read via `gh api` (read). Account ids are placeholders: <hipaa-acct>, <security-audit-acct>, <mgmt-acct>, <standard-app-acct>.
hitrust: G-68, G-76, G-36, G-50

# INFRA: AWS security baseline + prod Cognito MFA (v6)
## v6 changes (Blackhat, PR 29 rulings 1 and 2, 2026-10-16)
* Config and trail buckets move from SSE-S3 to SSE-KMS with bucket keys on a new dedicated CMK `alias/qvr-audit-logs` in Security-Audit (no workload account can use it). Key + policy live in `infra/security-audit/log_kms.tf`, hand-applied by Mark (new row 001c-pre).
* Trail switch is its own ordered row `001e-kms`: hand key policy (already applied in 001c-pre) → bucket import (lifecycle only) → `cloudtrail:UpdateTrail` on `AA-Org-Trail` only → bucket default encryption + denies.
* Central CMK `Allow CloudTrail Service` (no conditions) gets removed, or scoped with `aws:SourceArn` = the org trail, after the trail is on the log key (hand step in `infra/security-audit`).
* Role permissions: apply role gets `kms:DescribeKey` on the log key only; `quiver-org-security-mgmt` gets `cloudtrail:UpdateTrail` on `AA-Org-Trail` only. Drift roles need no decrypt on the log key.
* `tfplan` artifact retention ~7 days (non-blocking).
* Cognito scope: MFA covers `quiver-prod` and `quiver-test`. `DevLocal-ArrowAudiology` is a real AWS pool (what earlier versions called `quiver-dev`) and sits under Mark's decision 4 unless shown to be a mock. All `quiver-dev` pool mentions replaced; `quiver-dev` is only an S3 prefix in the dev composition.
## v5 changes (Bob round four, comment a3a66a41)
* Added 001a Done-when 10 (plan-summary fixture tests) and 11 (apply from same saved tfplan, counts match; binary plan in artifacts).
* Two nits folded as 001a build notes.

## v4 changes (Mark ruling, option (b))

* No PR plan role. `gha-org-security-plan` and every `pull_request` sub removed. PR jobs get no AWS credentials and run only fmt/validate, tflint, `log-retention-guard`, `pin-check`.
* Master job: plan → `plan-summary` destroy/replace guard → apply; plan saved as artifact.
* Gate = master-only ref in the apply role trust + Mark's CODEOWNERS-required merge. GitHub Team has no environment required reviewers; Mark accepts this.
* Org-security drift uses a new read-only `gha-org-security-drift` role (sub `environment:drift:ref:refs/heads/master`), replacing the plan role's drift use (Bob nit 3).
* State KMS claim corrected: the module grant has no `kms:ViaService` condition (Bob nit 2).
* Done-when 7 keeps "excluded" wording for envs drift rows (Bob nit 4).

## Round-two fixes (Bob reack v2 → v3)

| Bob point | Fix in v3 | Evidence |
| -- | -- | -- |
| 1. OIDC `sub` format | Apply role trusts `repo:arrow-audiology/quiver:environment:org-security:ref:refs/heads/master`; no PR role (v4, option (b)); drift roles (incl. `gha-org-security-drift`) trust `…:environment:drift:ref:refs/heads/master`. Done-when: PR job has no AWS credentials; apply/drift assume from any other ref gets AccessDenied (see 001a). | Live `gh api repos/arrow-audiology/quiver/actions/oidc/customization/sub` → `use_default:false`, `include_claim_keys:["repo","context","ref"]`, immutable off. Repo: `deploy-test.yml:8-14`, `release-prod.yml:14`, `infra/envs/test/iam_github.tf:23-30`, `infra/envs/prod/iam_github.tf:30-37`, `infra/modules/iam_github_role/variables.tf:28-30`, trust uses StringLike `main.tf:17-22`. |
| 2. Drift role for envs | New `github-actions-drift-test` (`infra/envs/test/iam_github.tf`) and `github-actions-drift-prod` (`infra/envs/prod/iam_github.tf`), both in the HIPAA account, `state_read_only = true`; added to bootstrap `cross_account_principal_arns`. `github-actions-pr-plan` is gone (README:68; live role list in HIPAA shows only deploy-test/deploy-prod). Prod drift row turns on only after the next `v*` release creates the prod role. | `infra/modules/iam_github_role/variables.tf:74-75`, `main.tf:77,92-98`; `infra/bootstrap/README.md:50-51,68-74`. |
| 3. State needs KMS | Org-security roles live in Security-Audit (same account as the CMK). Key policy `Enable IAM User Permissions` gives Security-Audit root `kms:*`, so an **IAM policy** on the roles is enough: apply = `kms:Encrypt, GenerateDataKey, Decrypt, DescribeKey, ReEncryptFrom/To`; drift = `kms:Decrypt, DescribeKey`; module statement `DecryptStateKms` is scoped to the CMK ARN only, **no** `kms:ViaService` **condition** (`iam_github_role/main.tf:92-98`). **No key-policy change needed for state.** Drift roles in HIPAA are covered by `AllowHipaaProdWorkloads` (ViaService includes S3). | Live `kms get-key-policy` (quiver-audit-security) Sids: Enable IAM User Permissions (`kms:*`, audit-account root), AllowMgmtForTerraformStateS3, AllowHipaaProdWorkloads, …; repo `infra/security-audit/main.tf:58-66, 147-170`; module grants KMS on state `iam_github_role/main.tf:92-98`. Bucket denies non-KMS puts `infra/bootstrap/main.tf:98-130`. |
| 4. Hand steps | Three hand steps, each with runbook + Done-when: **001a-pre-SA** (`infra/security-audit`: OIDC provider + org-security roles), **001a-pre-BS** (`infra/bootstrap` re-apply: bucket-policy ARNs + Management role), **001b-pre** (key policy: EventBridge + Security-Audit SNS). "Only hand step" wording removed. | Security-Audit has no OIDC provider (live `list-open-id-connect-providers` empty), so the pipeline can't create its own first role. |
| 5. Config vs trail bucket | **Separate Config bucket** `aa-config-delivery-<suffix>` in Security-Audit, created in 001c by org-security. Trail bucket untouched until 001e. Done-when: delivery channel `lastStatus = SUCCESS` per account. **v6 (Blackhat ruling 1, 2026-10-16):** both buckets SSE-KMS with bucket keys on the dedicated `alias/qvr-audit-logs` CMK in Security-Audit (repo rule: never SSE-S3); trail moved by ordered row `001e-kms`. | Trail bucket in Security-Audit, no lifecycle, versioning on, PAB on, SSE-S3 (live, quiver-audit-security). |
| 6a. Budget account | Budget in **Management** (verified payer: mgmt caller account == `organizations describe-organization` MasterAccountId, live). Drift test changes the Budget **in Management**. | live |
| 6b. workflow_dispatch | `org-security.yml` has **no** `workflow_dispatch` (triggers: `pull_request` with no AWS credentials, `push` to master). Non-master test = negative assume from a non-master ref (001a Done-when 2). `security-drift.yml` (new) has `schedule` + `workflow_dispatch`. Existing: only `deploy-test.yml:35` has workflow_dispatch; `release-prod.yml:49-51` is tag-only; `ci-pr.yml:3-4` PR-only. | repo |
| 6c. Prod lands on tag | 001d (`scan_on_push`) and 001e (Aurora imports, retention) env changes reach **test on merge, prod only on the next** `v*` **tag** (`release-prod.yml:49-51`, apply at `:328-333`). New post-apply step in `release-prod.yml` runs `verify-baseline.sh --scope prod-env`; prod Done-whens are checked on that release run. | repo |
| 6d. SHA mismatch | All refs now 66d47f54. | — |
| 7. Spend | Every PR's Done-when adds: record Cost Explorer projected monthly cost \~day 14 after apply, compare to table. | — |

## Decision locked

* 2026-10-15 (Mark): org-level security config lives in `infra/org-security/`, applied by the pipeline with a narrowly scoped OIDC role. No hand applies of that root. Hand steps remain only in the two roots that are manual by design: `infra/bootstrap` (chicken-and-egg, `infra/bootstrap/README.md:95`) and `infra/security-audit` (CMK policy circularity, `infra/security-audit/versions.tf:4-8`).

## Why (live AWS vs Terraform)

Live, 2026-10-15 (read-only):

* GuardDuty `list-detectors` empty; no Config recorder; **no Organizations delegated administrators** (quiver-audit-hipaa/-security/-mgmt).
* Org trail `AA-Org-Trail` (org trail, home us-east-2) → bucket `aa-central-audit-logs-2026` **in Security-Audit**: versioning Enabled, PAB all true, SSE-S3, no lifecycle (never expires).
* Security-Audit: **no IAM OIDC provider**. HIPAA: OIDC provider present; roles `github-actions-deploy-test`, `github-actions-deploy-prod` only. Management: `quiver-deploy-management`.
* Management is the org payer.

Repo @ 66d47f54:

* `infra/modules/security_baseline/main.tf:7,34` gated by `var.enable_*`; no caller (only described in `infra/README.md:16`). No `aws_inspector2_*` anywhere in `infra/`.
* Flow logs default 90: `infra/modules/network/variables.tf:55-58`. Test logs 90: `infra/envs/test/observability.tf:9`, `infra/envs/test/cognito.tf:27`. Prod 365: `infra/envs/prod/observability.tf:9`, `infra/envs/prod/cognito.tf:32`, `infra/envs/prod/sftp_relay.tf:19`.
* Aurora exports with no log group: `infra/modules/aurora/main.tf:36`.
* `scan_on_push = true`: `infra/envs/test/ecr.tf:8`, `infra/envs/prod/ecr.tf:8`, `infra/envs/prod/ecr_sftp.tf:8`.
* Cognito OPTIONAL: `infra/envs/prod/cognito.tf:16`, `infra/envs/test/cognito.tf:15`.
* State: bucket in Management, CMK-encrypted, `use_lockfile` (`infra/bootstrap/README.md:5,12,16`; `infra/envs/prod/backend.hcl:4`); cross-account access requires bucket-policy ARNs (`README.md:44-74`, `main.tf:141-170`).
* Pipeline: test applies on push to master (`deploy-test.yml:32-35`), prod on `v*` tags (`release-prod.yml:49-51`). TF `1.10.0` (`release-prod.yml:121`, `deploy-test.yml:100`, `ci-pr.yml:117`); provider `~> 5.70` (`infra/security-audit/versions.tf:13`); actions by major tag (e.g. `release-prod.yml:86,119,129`).

## Scope

* In scope: <hipaa-acct> (test + prod), <security-audit-acct>, <mgmt-acct>; us-east-2 (`infra/management/scp-hipaa-region-lock.json`).
* Standard-App <standard-app-acct>: excluded by default (`include_standard_app = false`); Mark may flip.
* Out of scope: Cognito service endpoints, app IAM, Aurora cluster settings.

## Build order

Each row merged, applied, and its Done-whens checked before the next starts. Ford may not combine rows.

| Row | Applied by | Content |
| -- | -- | -- |
| 001a-pre-SA | **Hand** (Mark, `infra/security-audit`) | GitHub OIDC provider + `gha-org-security-apply`, `gha-org-security-drift` roles in Security-Audit |
| 001a-pre-BS | **Hand** (Mark, `infra/bootstrap` re-apply) | state-bucket policy ARNs (org-security apply/plan, drift-test, drift-prod) + `quiver-org-security-mgmt` role in Management |
| 001a | pipeline (`org-security.yml`) | `infra/org-security/` root, workflows, check script, Budget, HIPAA-side role + drift-test role (via envs/test) |
| 001b-pre | **Hand** (Mark, `infra/security-audit`) | key policy: EventBridge → encrypted SNS in Security-Audit |
| 001b | pipeline | GuardDuty + alert route |
| 001c-pre | **Hand** (Mark, `infra/security-audit`) | new CMK `alias/qvr-audit-logs` + its key policy (`log_kms.tf`) |
| 001c | pipeline | Config (own bucket, SSE-KMS log key) + Security Hub FSBP |
| 001d | pipeline (org-security); test on merge, **prod on next** `v*` | Inspector + `scan_on_push = false` |
| 001e | pipeline (org-security); test on merge, **prod on next** `v*` | retention/KMS, Aurora imports, CI guard, trail bucket import + lifecycle (encryption unchanged) |
| 001e-kms | ordered: pipeline + **hand** cleanup | trail `KmsKeyId` → log key (`UpdateTrail` on `AA-Org-Trail` only), trail bucket SSE-KMS + denies, then central CMK CloudTrail statement removed/scoped by hand |
| 002 | separate plan PR | Cognito MFA |

Note: 001a-pre-SA and 001a-pre-BS are one Ford PR (code for both manual roots) merged before 001a; Mark applies them by hand in that order. 001b-pre is its own PR. 001c-pre is its own PR, hand-applied before 001c (and therefore before the trail switch in 001e-kms).

## Cross-cutting rules (every pipeline row)

1. **Re-audit and import first.** Run `scripts/security/verify-baseline.sh --pre <service>` (read-only) right before the first apply, paste output in the PR, add `import` blocks for anything found. Done-when: first plan per account shows **0 to destroy**; replaces/updates only on resources in the PR's import list. Master-job step `plan-summary` fails if the plan JSON has any `delete` or replace action and the merged PR did not carry label `allow-destroy`.
2. **On/off flag** per service in `infra/org-security/variables.tf` (`enable_guardduty`, `enable_config`, `enable_securityhub`, `enable_inspector`, `include_standard_app`).
3. **Check script** extended with the row's checks; passes in the post-apply job.
4. **Spend:** PR restates the row's estimate. **Done-when: \~day 14 after apply, the Cost Explorer projected monthly cost for that service (Management, filtered by service) is recorded in a PR comment and compared to the table; if above the high end, Ford opens a narrowing follow-up (Config scope first).**
5. **Pinned versions** per 001a.

## 001a-pre-SA (hand): OIDC provider + org-security roles in Security-Audit

Why hand: the pipeline needs a role to exist before it can run, and Security-Audit has no OIDC provider (live). `infra/security-audit` is manual by design (`versions.tf:4-8`).

* Code (Ford, in `infra/security-audit/github_oidc.tf`): `module "iam_oidc_github"` + two `module "iam_github_role"`:
  * `gha-org-security-apply`: `sub_claims = ["repo:arrow-audiology/quiver:environment:org-security:ref:refs/heads/master"]`; state prefix `org-security/`, `state_read_only = false`, `state_kms_key_arn` = central CMK.
  * `gha-org-security-drift`: `sub_claims = ["repo:arrow-audiology/quiver:environment:drift:ref:refs/heads/master"]` only; `state_read_only = true`; managed `ReadOnlyAccess` + `SecurityAudit`. No role trusts any `pull_request` sub.
  * Service permissions for apply (inline, no `*:*`): `guardduty:*`, `securityhub:*`, `inspector2:*`, `config:*`, `iam:CreateServiceLinkedRole` conditioned on `guardduty|securityhub|inspector2|config|malware-protection.guardduty.amazonaws.com`, `s3:*` on the Config bucket name and `s3:GetBucket*/PutBucket{Lifecycle,Versioning,PublicAccessBlock,Policy,Encryption}` on `aa-central-audit-logs-2026`, `events:*` and `sns:*` on `qvr-security-*`, `sts:AssumeRole` on `quiver-org-security-mgmt` and `quiver-org-security-hipaa` only.
  * KMS: via the module's `DecryptStateKms` (`iam_github_role/main.tf:92-98`) on the central CMK ARN (no `kms:ViaService` condition in the module). Allowed by key policy `Enable IAM User Permissions` (`infra/security-audit/main.tf:58-66`; live Sid present) because roles are in the key's account. Plus `kms:GenerateDataKey*, Decrypt` with `kms:ViaService = sns.us-east-2.amazonaws.com` for the alert topic. **v6:** `kms:DescribeKey` on the `alias/qvr-audit-logs` key ARN only (to set bucket encryption); explicitly no `kms:PutKeyPolicy`, `kms:CreateGrant`, `kms:ScheduleKeyDeletion` on it. The apply role must not be able to change the log key's policy. Drift roles get no decrypt on the log key (they read bucket settings, not objects).
* **Runbook:** Mark: `aws sso login --profile <security-audit-admin>`; `cd infra/security-audit`; obtain local state per its README; `terraform plan` → review shows only adds for the OIDC provider and the two roles (+ policies); `terraform apply`; paste the plan summary into the PR.
* **Done-when:** (1) `aws iam list-open-id-connect-providers` (quiver-audit-security) lists `token.actions.githubusercontent.com`; (2) `aws iam get-role --role-name gha-org-security-apply --query Role.AssumeRolePolicyDocument` shows exactly the `environment:org-security:ref:refs/heads/master` sub with `StringLike` and `aud = sts.amazonaws.com`; same for `gha-org-security-drift` with exactly `environment:drift:ref:refs/heads/master`; no `pull_request` sub on either; (3) plan in step "Runbook" showed 0 changes to `aws_kms_key_policy`.

## 001a-pre-BS (hand): bootstrap re-apply

Why hand: bootstrap owns the state bucket (chicken-and-egg, `infra/bootstrap/README.md:95`).

* Code: add `quiver-org-security-mgmt` role to `infra/bootstrap` (pattern of `quiver-deploy-management`, `README.md:52-56`), trust = `gha-org-security-apply` and `gha-org-security-drift` ARNs; permissions: `organizations:RegisterDelegatedAdministrator, DeregisterDelegatedAdministrator, EnableAWSServiceAccess, DisableAWSServiceAccess, List*, Describe*`; `guardduty:EnableOrganizationAdminAccount/DisableOrganizationAdminAccount/ListOrganizationAdminAccounts`; `securityhub:EnableOrganizationAdminAccount/DisableOrganizationAdminAccount/ListOrganizationAdminAccounts`; `inspector2:EnableDelegatedAdminAccount/DisableDelegatedAdminAccount/ListDelegatedAdminAccounts`; `budgets:*` on `qvr-security-baseline`; `iam:CreateServiceLinkedRole` for those services; **v6:** `cloudtrail:UpdateTrail` on `AA-Org-Trail` only (no other `cloudtrail:*`), used by 001e-kms. Drift variant gets `cloudtrail:GetTrail`/`GetTrailStatus` read only. The drift role gets a read-only variant (`List*/Describe*/Get*`, `budgets:View*`). Explicitly none of: `organizations:*Policy*`, `CreateAccount`, `InviteAccountToOrganization`, `RemoveAccountFromOrganization`, `LeaveOrganization`, other `iam:*`.
* **Runbook:** README "Re-apply after workload envs exist" (`infra/bootstrap/README.md:44-74`), with `cross_account_principal_arns` = existing deploy-test, deploy-prod + `gha-org-security-apply`, `gha-org-security-drift`, `github-actions-drift-test`, `github-actions-drift-prod` ARNs. **Ordering caveat (README:68):** S3 rejects a policy naming a role that doesn't exist, so drift-test is added only after 001a's test deploy creates it and drift-prod only after the next `v*` release creates it — a second and third short re-apply, same runbook. Mark pastes plan summary each time.
* **Done-when:** (1) `aws s3api get-bucket-policy --bucket <state-bucket>` (quiver-audit-mgmt, if readable; otherwise Mark pastes it with ARNs' account ids redacted) lists both org-security role ARNs in `AllowCrossAccountStateObjects`; (2) the 001a PR's `terraform init` against `infra/org-security` in CI succeeds (fails with 403 HeadObject/AccessDenied otherwise, `README.md:70-74`); (3) `aws iam get-role --role-name quiver-org-security-mgmt` (quiver-audit-mgmt) trusts only the two org-security ARNs.

## 001a: base root `infra/org-security/`

* **Layout:** `versions.tf, providers.tf, backend.tf, variables.tf, guardduty.tf, config.tf, securityhub.tf, inspector.tf, trail_bucket.tf, alerts.tf, budget.tf, .terraform.lock.hcl, README.md`.
* **State:** existing Management bucket, key `org-security/terraform.tfstate`, `use_lockfile = true`, `kms_key_id` = central CMK (bucket denies otherwise, `infra/bootstrap/main.tf:98-130`).
* **Providers:** default `aws` = Security-Audit (role from OIDC), `allowed_account_ids = [var.security_audit_account_id]`; `aws.management` assume `quiver-org-security-mgmt`; `aws.hipaa` assume `quiver-org-security-hipaa`.
* **HIPAA-side role** `quiver-org-security-hipaa`: created in `infra/envs/test/iam_github.tf` (envs/test already owns the account-level OIDC provider, `infra/envs/test/iam_github.tf:10-11`; prod data-sources it). Trust = `gha-org-security-apply` and `gha-org-security-drift` ARNs; permissions = `config:*` on recorder/delivery channel named `qvr-config`, `iam:CreateServiceLinkedRole` (config), read-only variant for the drift role. Lands on merge (deploy-test).
* **Drift roles** (point 2): `github-actions-drift-test` in `infra/envs/test/iam_github.tf`, `github-actions-drift-prod` in `infra/envs/prod/iam_github.tf`, both HIPAA account, module `iam_github_role` with `state_read_only = true` (`variables.tf:74-75` → only `s3:Get/List` + `kms:Decrypt/DescribeKey`, `main.tf:77,95-96`), managed `ReadOnlyAccess`, `sub_claims = ["repo:arrow-audiology/quiver:environment:drift:ref:refs/heads/master"]`. Plus `secretsmanager:GetSecretValue` on **only** the Aurora master secret, because `infra/modules/aurora/master_password.tf:26` (`aws_secretsmanager_secret_version`) is refreshed by plan — **Mark decides** (see Open decisions #7); if declined, envs rows stay out of the drift matrix and drift covers org-security only. KMS for state: covered by key policy `AllowHipaaProdWorkloads` (`infra/security-audit/main.tf:147-170`, ViaService incl. S3). drift-test exists after the 001a merge deploy; **drift-prod exists only after the next** `v*` **release**.
* **Recorded decisions this reverses: none (keeps infra/envs/test/iam_github.tf:5-8).**
* **Workflow** `.github/workflows/org-security.yml` — triggers: `pull_request` (paths `infra/org-security/**`, `scripts/security/**`) and `push` to `master` (same paths). **No** `workflow_dispatch`**.**
  * job `checks` (PR): **no AWS role, no** `id-token: write` **permission**; `terraform fmt -check`, `terraform init -backend=false` + `validate`, `tflint`, `log-retention-guard`, `pin-check`. No plan on PRs.
  * job `apply` (push master): `environment: org-security` (deployment branches = master only); `permissions: id-token: write`; assumes `gha-org-security-apply`; steps in order: `terraform plan -out` → plan saved as a workflow artifact (`tfplan` + `plan.txt` + `plan.json`; `retention-days: 7`, since the binary plan carries every resource value) → `plan-summary` (fails on any `delete` or replace action unless the merged PR carried label `allow-destroy`, looked up via the commit's associated PR) → `terraform apply` of that saved plan → post-apply `verify-baseline.sh`.
  * **Gate:** the apply role trusts only `repo:arrow-audiology/quiver:environment:org-security:ref:refs/heads/master`, plus Mark's CODEOWNERS-required merge to master (`.github/CODEOWNERS` owns `/infra/` and `/.github/` as @mark-arrowaud). Environment required reviewers aren't available on GitHub Team; Mark accepts this (2026-10-15).
* **Workflow** `.github/workflows/security-drift.yml` — triggers: `schedule: '0 11 * * *'` (06:00 CT) and `workflow_dispatch`. `environment: drift` (deployment branches = master). Job `tf-drift` matrix: `org-security` (`gha-org-security-drift`), `envs/test` (drift-test), `envs/prod` (drift-prod, enabled after the next `v*` release creates the role); `terraform plan -detailed-exitcode -lock=false`, **exit 2 or 1 fails**. Job `verify-baseline` runs the script with `gha-org-security-drift`. Failures email Mark (GitHub failure notification) and publish to `qvr-security-alerts` once 001b exists.

  Note: scheduled/dispatched runs use ref `refs/heads/master`, so every drift role's single sub `environment:drift:ref:refs/heads/master` matches; `gha-org-security-drift` is defined in 001a-pre-SA (code bullet and Done-when (2)).
* **Check script** `scripts/security/verify-baseline.sh` — bash + aws cli, read-only, `set -euo pipefail`, non-zero on any failed check, no account ids printed. `--pre <svc>` lists existing resources and never fails. `--scope org|test-env|prod-env`. Per-row checks listed under each row.
* **Post-release verify (point 6c):** 001a adds a final step to `release-prod.yml` after "Terraform apply (digest pin)" (`release-prod.yml:328-333`): `scripts/security/verify-baseline.sh --scope prod-env` (read-only calls under the existing deploy-prod role). Failure marks the release run failed (the deploy already happened; this is detection, not a gate). Same step in `deploy-test.yml` with `--scope test-env`.
* **Budget:** `aws_budgets_budget.qvr_security_baseline` via `aws.management` (**Management = payer**, live), monthly COST, services GuardDuty, Security Hub, Inspector, Config, CloudWatch, S3; limit $150; ACTUAL > 80%, FORECASTED > 100% → Mark's email.
* **Pins:** `required_version = "= 1.10.0"`, `hashicorp/aws "~> 5.70"`, committed `.terraform.lock.hcl` (linux_amd64 + darwin_arm64), every action in both new workflows and in the new steps pinned to a full SHA with `# vX.Y.Z` comment.
* **Done-when (001a):**
  1. A PR job has no AWS credentials: the 001a PR's `checks` job runs `aws sts get-caller-identity` as an assertion step and the job **fails if that call succeeds** (expected: no credentials error).
  2. Negative trust test: a separate one-off PR job `trust-negative` (PR ref; the only job granted `id-token: write`) and a one-off `workflow_dispatch` of `security-drift.yml` from a non-master branch each attempt `configure-aws-credentials` with `gha-org-security-apply` and with `gha-org-security-drift`; the logs show `AccessDenied ... AssumeRoleWithWebIdentity`, and a follow-up assertion fails the job if any assume **succeeded**. (`trust-negative` is removed in the next PR; `checks` never gets `id-token: write`, so Done-when 1 holds throughout.)
  3. First master `apply` job succeeds: plan artifact uploaded, `plan-summary` passes, apply completes (proves the apply `sub` matches and state/KMS access).
  4. Drift test: Mark changes the Budget limit by hand **in Management** console; the next `security-drift.yml` run (`workflow_dispatch`) fails `tf-drift[org-security]` with exit 2; Mark reverts; next run green.
  5. `aws budgets describe-budgets` (quiver-audit-mgmt) lists `qvr-security-baseline`.
  6. CI `pin-check`: `grep -nE 'uses: [^@]+@v[0-9]'` on the two new workflows returns nothing.
  7. `tf-drift[envs/test]` green after the merge deploy; `tf-drift[envs/prod]` green after the next `v*` release (or both marked excluded per Open decision #7).
  8. Post-release step present: the next `release-prod.yml` run log shows `verify-baseline --scope prod-env` executed.
  9. Day-14 Cost Explorer record (Budget/IAM only; expect \~$0).
  10. `plan-summary` is a script in `scripts/security/` with fixture tests run in the PR `checks` job (no AWS). The fixture `plan-delete.json` (one `delete`) and `plan-replace.json` (`["delete","create"]`) must fail; the same fixtures with label `allow-destroy` must pass; `plan-noop.json` must pass. It fails if the guard ignores replaces or skips the label lookup. (Bob a3a66a41)
  11. The apply step is `terraform apply -input=false tfplan`, on the same `tfplan` that `plan-summary` read, in the same job, with no re-plan. The job log shows the apply's add/change/destroy counts equal to the plan's. It fails if a stray `terraform apply` without the plan file is added, or if the counts differ. Terraform's own "saved plan is stale" error also counts as a fail. Artifact list adds the binary `tfplan` alongside `plan.txt` and `plan.json`. (Bob a3a66a41)
* **Build notes (001a, Bob a3a66a41 nits):**
  * Done-when 2, non-master `workflow_dispatch` half: expected result is "job rejected by environment protection" (the `drift` environment's master-only rule stops it before any assume). Only the `trust-negative` PR job tests role trust.
  * The 001a PR records, once, the branch-protection setting that requires code-owner review (screenshot or `gh api` read), as evidence that CODEOWNERS gates merges.

## 001b-pre (hand): key policy for the alert topic

Live key policy has `AllowSnsEncryptForWorkloadAccounts` with `aws:SourceAccount` = HIPAA + Management only (`infra/security-audit/main.tf:42-45, 208-228`) and **no** `events.amazonaws.com` statement. An encrypted SNS topic in Security-Audit fed by EventBridge needs both.

* Code (`infra/security-audit/main.tf`): add Security-Audit to `service_principal_workload_account_ids`' SNS use (a separate local `sns_source_account_ids` = HIPAA, Management, Security-Audit, so log-group ARNs are unchanged); new statement Sid `AllowEventBridgeToSecurityAlerts`: principal `events.amazonaws.com`, `kms:GenerateDataKey*`, `kms:Decrypt`, condition `aws:SourceAccount = var.audit_account_id`.
* Aurora log groups (001e): **no statement needed** — `AllowCloudWatchLogsEncryptForWorkloadAccounts` already covers all HIPAA-account log groups in us-east-2 (`main.tf:46-49, 179-200`; live Sid present). If 001e's plan proves otherwise, the fix goes through this same row's runbook.
* **Runbook:** as 001a-pre-SA (Mark, local state, plan shows only `aws_kms_key_policy` in-place update with the two diffs, apply, paste summary).
* **Done-when:** (1) `aws kms get-key-policy` (quiver-audit-security) shows Sid `AllowEventBridgeToSecurityAlerts` and Security-Audit in the SNS statement's SourceAccount; (2) end to end: 001b's sample-finding email arrives (publish to the encrypted topic fails without it); (3) Enable IAM User Permissions statement unchanged in the diff.

## 001b: GuardDuty + alert route

* `aws.management`: `aws_guardduty_organization_admin_account` = Security-Audit.
* Security-Audit: detector; org configuration `auto_enable_organization_members = "NEW"` + `aws_guardduty_member` for in-scope accounts (`ALL` only if `include_standard_app`).
* Features: S3 data events ON, RDS login events ON, Runtime monitoring ON (ECS Fargate agent management ON), Lambda network logs ON, EKS OFF, EBS malware OFF.
* `alerts.tf`: SNS `qvr-security-alerts` (central CMK), email Mark; EventBridge GuardDuty severity ≥ 7.
* `infra/modules/security_baseline`: deprecate in README (and `infra/README.md:16`) or delete; plan says which.
* **Done-when:** script checks (one detector per in-scope account `ENABLED`; delegated admin = Security-Audit; members `Enabled`; features `ENABLED`) pass post-apply; 0 to destroy; Mark runs `aws guardduty create-sample-findings` in Security-Audit and the email arrives; disable-flag plan artifact; day-14 Cost Explorer record.

## 001c-pre (hand): dedicated audit-log CMK `alias/qvr-audit-logs`

Why: the central CMK already lets the HIPAA account and Management decrypt via S3, so a compromised workload or deploy role would have only the bucket policy between it and the audit logs. Audit logs get a key no workload account can use (Blackhat ruling 1, 2026-10-16). `infra/security-audit` is manual by design (`versions.tf:4-8`).

* Code (Ford, `infra/security-audit/log_kms.tf`): `aws_kms_key` + `aws_kms_alias` `alias/qvr-audit-logs`, Security-Audit, us-east-2, `enable_key_rotation = true` (yearly). Org-security only consumes the key ARN (variable or data source).
* **Key policy** (placeholders: `<security-audit-acct>`, `<mgmt-acct>`, `<hipaa-acct>`, `<standard-app-acct>`, `<org-trail>` = the AA-Org-Trail trail ARN in Management):
  1. `EnableSecurityAuditAdmin`: `kms:*` for the Security-Audit account root (required; key is unmanageable without it).
  2. `AllowCloudTrailEncrypt`: service `cloudtrail.amazonaws.com`, `kms:GenerateDataKey*`; conditions `aws:SourceArn` = `<org-trail>`, `aws:SourceAccount` = `<mgmt-acct>`, `kms:EncryptionContext:aws:cloudtrail:arn` like the AA-Org-Trail ARN in `<mgmt-acct>` (any region).
  3. `AllowCloudTrailDescribeKey`: service `cloudtrail.amazonaws.com`, `kms:DescribeKey`; same SourceArn/SourceAccount.
  4. `AllowConfigDelivery`: service `config.amazonaws.com`, `kms:GenerateDataKey`, `kms:Decrypt`; `aws:SourceAccount` in the in-scope recorder accounts (`<hipaa-acct>`, `<mgmt-acct>`, `<security-audit-acct>`; `<standard-app-acct>` only if Mark's decision 1 says yes) and `aws:SourceArn` like the Config ARNs (us-east-2) of those accounts.
  5. `AllowLogReadersDecrypt`: Security-Audit account root, `kms:Decrypt`, `kms:DescribeKey`; `kms:ViaService` = S3 us-east-2, `kms:CallerAccount` = `<security-audit-acct>`. Actual readers (audit SSO permission set, any log-review role) get `kms:Decrypt` on the key ARN via IAM only.
  * **No statement for the HIPAA or Management roots, and none for deploy roles.** Config service-linked role needs no KMS grant (Config delivers as the service principal, covered by 4).
* **Runbook:** as 001a-pre-SA (Mark, local state, plan shows only the new key, alias and policy; `aws_kms_key_policy` of the central CMK unchanged; apply; paste summary).
* **Done-when:** (1) `aws kms describe-key --key-id alias/qvr-audit-logs` (quiver-audit-security) shows Enabled, rotation on; (2) `get-key-policy` shows exactly the five Sids above and no HIPAA/Management principal; (3) the apply role cannot `PutKeyPolicy` on it (IAM policy simulator or AccessDenied evidence).

## 001c: AWS Config (own bucket) + Security Hub (FSBP)

**Choice (point 5): separate Config bucket**, not the trail bucket. Why: (1) no ordering trap — Config can deliver in 001c without touching the trail bucket or its policy outside Terraform; (2) the trail bucket's policy is what keeps the org trail delivering, so we change it once, in 001e, as a verbatim import plus lifecycle only; (3) independent lifecycle (Config snapshots don't need trail retention rules) and smaller blast radius. Cost: one more bucket (\~$0).

* Security-Audit: `aws_s3_bucket` `aa-config-delivery-<suffix>` (versioning on, PAB all true, **SSE-KMS with `alias/qvr-audit-logs`, `bucket_key_enabled = true`**, lifecycle expire ≥ 365 via `var.config_log_expiration_days` validation ≥ 365, `prevent_destroy`), bucket policy allowing `config.amazonaws.com` `GetBucketAcl`/`ListBucket`/`PutObject` with `aws:SourceAccount` = in-scope accounts, **`aws:SourceArn`** = their Config ARNs, and `s3:x-amz-acl = bucket-owner-full-control`; plus denies: `PutObject` without `aws:kms`, `PutObject` with a different key id (pattern `infra/bootstrap/main.tf:98-133`), non-TLS access. Delivery channel `s3_kms_key_arn` = the log key.
* Config recorder `qvr-config` in each in-scope account (default provider for Security-Audit, `aws.management`, `aws.hipaa`): scope = FSBP-evaluated types in this estate; CONTINUOUS default, DAILY for `AWS::ECS::TaskDefinition`, `AWS::ECS::Service`, `AWS::EC2::NetworkInterface`; global types in us-east-2 only. Delivery channel → Config bucket. (Management recorder needs Config permissions on `quiver-org-security-mgmt` — included in 001a-pre-BS list via `config:*` on `qvr-config` names; Ford adds it there.)
* `aws.management`: `aws_securityhub_organization_admin_account` = Security-Audit. Security-Audit: hub (`enable_default_standards = false`), org configuration, finding aggregator (us-east-2), FSBP v1.0.0 subscription only. EventBridge CRITICAL/HIGH FAILED ACTIVE → alerts.
* **Done-when:** a new Config object shows `ServerSideEncryption: aws:kms` with the log key; script checks: `describe-configuration-recorder-status` `recording: true` and `describe-delivery-channel-status` `configSnapshotDeliveryInfo/configHistoryDeliveryInfo lastStatus = SUCCESS` per in-scope account; FSBP `READY`; one aggregator; delegated admin set. 0 to destroy. Security Hub score screenshot (evidence only). Disable-flag plan artifact. Day-14 Cost Explorer record.

## 001d: Inspector

* `aws.management`: `aws_inspector2_delegated_admin_account` = Security-Audit. Security-Audit: enabler (ECR, LAMBDA, EC2) for in-scope accounts, org configuration auto-enable, member associations.
* `scan_on_push = false` at `infra/envs/test/ecr.tf:8`, `infra/envs/prod/ecr.tf:8`, `infra/envs/prod/ecr_sftp.tf:8`.
* EventBridge Inspector CRITICAL → alerts.
* **Done-when:** org-security apply: script checks (`batch-get-account-status` ECR/LAMBDA/EC2 `ENABLED`) pass, 0 to destroy. **Test:** deploy-test run after merge shows the ECR change applied and `verify-baseline --scope test-env` green. **Prod: checked on the next** `v*` **release run** (`release-prod.yml:49-51`) — its post-release step shows prod ECR `scanOnPush=false` and the current prod API image `scanStatus ACTIVE` in Inspector coverage. Until that release, prod ECR still runs basic scan-on-push (harmless overlap). Disable-flag artifact. Day-14 Cost Explorer record.

## 001e: retention ≥ 365 + KMS + trail bucket

* Flow logs: default 365 + `validation >= 365` at `infra/modules/network/variables.tf:55-58`.
* Test logs → 365: `infra/envs/test/observability.tf:9`, `infra/envs/test/cognito.tf:27` (or named exception if Mark rules test out).
* Aurora: `aws_cloudwatch_log_group` for `error`/`slowquery` in `infra/modules/aurora` (`retention_in_days` var, validation ≥ 365; `kms_key_id` central CMK), no `depends_on`; `import` blocks in `infra/envs/test` and `infra/envs/prod` for `/aws/rds/cluster/<test-cluster-id>/{error,slowquery}` and `/aws/rds/cluster/<prod-cluster-id>/{error,slowquery}`.
* **CI guard** `log-retention-guard` (job in `.github/workflows/ci-pr.yml`, PRs touching `infra/**`): pinned `conftest` (`--parser hcl2`) over `infra/envs/test`, `infra/envs/prod`, `infra/modules/**` with `policy/terraform/log_retention.rego`, plus `terraform validate` per env. Fails if any `aws_cloudwatch_log_group` lacks `retention_in_days`, has a literal < 365, or references a variable with default < 365 / no `>= 365` validation, or lacks `kms_key_id`. Exceptions only in `policy/terraform/log_retention_exceptions.json` (empty). `conftest verify` with `testdata/bad_log_group.tf` (90 days, no KMS → must fail) and `good_log_group.tf`. Can't see AWS-created groups → nightly `verify-baseline` covers those; both required.
* **Trail bucket:** `aa-central-audit-logs-2026` is in **Security-Audit** (live), imported in `infra/org-security/trail_bucket.tf` with the **default** `aws` **provider (Security-Audit)**. Import bucket, versioning, PAB, policy (verbatim). Add lifecycle: Glacier IR at 90 days, expire at `var.trail_log_expiration_days` (validation ≥ 365, default 2190), noncurrent expire 365. `prevent_destroy` on the bucket. Encryption is **not** changed in 001e; it moves in 001e-kms.
* **Done-when:** `log-retention-guard` fails on the bad fixture and passes on the tree in the PR's CI. Org-security: trail import plan shows bucket/versioning/PAB/policy imported with no change, only lifecycle added, 0 to destroy; script checks lifecycle ≥ 365. **Test:** deploy-test plan shows `2 imported, 0 to add, 0 to destroy`, 0 changes to `aws_rds_cluster`; `verify-baseline --scope test-env` green (retention ≥ 365, KMS on all groups). **Prod: on the next** `v*` **release** — release-prod apply log shows the same import counts and its post-release `verify-baseline --scope prod-env` green. Org trail still delivering after apply (`aws cloudtrail get-trail-status` `LatestDeliveryTime` advances, quiver-audit-security). Day-14 Cost Explorer record.

## 001e-kms (ordered): trail to the audit-log CMK

Separate row after 001e is applied and checked. Steps in this order, each checked before the next:

* (a) **Hand (Mark, already done in 001c-pre):** `alias/qvr-audit-logs` key policy live in `infra/security-audit`. Re-confirm with `get-key-policy` before (c).
* (b) Trail bucket imported as-is (done in 001e: lifecycle only).
* (c) **Trail switch:** org-security sets `KmsKeyId` on `AA-Org-Trail` to the log key via `aws.management` (`quiver-org-security-mgmt`, `cloudtrail:UpdateTrail` on `AA-Org-Trail` only). CloudTrail's own SSE-KMS is what encrypts log files. Rollback written in the PR: `UpdateTrail --kms-key-id ""`.
* (d) Trail bucket default encryption → SSE-KMS with the log key, bucket keys on; add denies (PutObject without `aws:kms`, with a different key id, non-TLS). Older objects stay SSE-S3: accepted and recorded, no re-encryption.
* (e) **Hand (Mark, `infra/security-audit`):** remove `Allow CloudTrail Service` from the central CMK, or at minimum add `aws:SourceArn` = the org trail ARN to it. Today it lets any trail in any account use the central key.
* **Done-when:** within 15 min of (c), `get-trail-status` shows `LatestDeliveryTime` advancing and `LatestDeliveryError` empty; a new trail object shows `ServerSideEncryption: aws:kms` with the log key; rollback command recorded in the PR; after (e), central CMK `get-key-policy` shows the CloudTrail statement gone or carrying the SourceArn condition, with `Enable IAM User Permissions` unchanged; 0 to destroy.

## Disable / rollback path

* Each service toggled by its flag; disable is a PR labelled `allow-destroy`, Blackhat review, Mark merge.
* Terraform order (via `depends_on`): members/associations → org configuration → detector/hub/enabler/standards/aggregator/recorder → delegated admin (Management).
* Lost on disable: GuardDuty findings, Security Hub findings/score history, Inspector findings/coverage, Config recording going forward (bucket objects remain). Retention below 365 blocked by guard/validation. Trail and Config buckets `prevent_destroy`.
* Done-when (each service PR): CI artifact `terraform plan -var enable_<svc>=false` deletes only that service's resources and its EventBridge rule.

## Spend estimate (per service, per month, us-east-2) — ESTIMATE

Low-volume estate (no EC2, \~4 vCPU Fargate across test+prod, 2 small Aurora clusters, few Lambdas, few images). Planning figures from the public price pages, not re-fetched for v3; Ford re-checks per PR and the day-14 Cost Explorer record is the real number.

| Service | HIPAA | Security-Audit | Management | Driver | Source |
| -- | -- | -- | -- | -- | -- |
| GuardDuty | $15–35 | $3–8 | $3–8 | Runtime monitoring vCPU-hours; event volume | [https://aws.amazon.com/guardduty/pricing/](<https://aws.amazon.com/guardduty/pricing/>) |
| Config | $5–20 | $2–5 | $2–5 | Configuration items (Fargate churn), rule evals | [https://aws.amazon.com/config/pricing/](<https://aws.amazon.com/config/pricing/>) |
| Security Hub (FSBP) | $5–15 | $3–8 | $3–8 | Checks per account/region | [https://aws.amazon.com/security-hub/pricing/](<https://aws.amazon.com/security-hub/pricing/>) |
| Inspector | $5–15 | \~$0 | \~$0 | ECR images + rescans; Lambda | [https://aws.amazon.com/inspector/pricing/](<https://aws.amazon.com/inspector/pricing/>) |
| CloudWatch Logs 365d | $2–10 | — | — | GB-month retained | [https://aws.amazon.com/cloudwatch/pricing/](<https://aws.amazon.com/cloudwatch/pricing/>) |
| S3 (Config bucket; trail lifecycle) | — | \~$1; trail ≤ $0 | — | storage | [https://aws.amazon.com/s3/pricing/](<https://aws.amazon.com/s3/pricing/>) |
| **Total** |  |  |  | **≈ $50–150/month** |  |

Budget $150/month in Management (payer).

## Increment 002 (separate plan PR): prod Cognito MFA for staff/admin

Unchanged (Bob: sound).

* `infra/envs/prod/cognito.tf:16` OPTIONAL (test `infra/envs/test/cognito.tf:15`). Options: (a) pool-wide `ON`; (b) app-enforced MFA `amr` check for staff/admin with a test through the real entry point.
* Pools in scope (v6, Blackhat ruling 2): `quiver-prod` (`infra/envs/prod/cognito.tf:16`) and `quiver-test` (`infra/envs/test/cognito.tf:15`, flipped first).
* `DevLocal-ArrowAudiology` (real AWS pool, hand-managed outside Terraform; used from developer laptops in HITRUST scope): delete or harden (MFA ON, min length ≥ 12) per decision 4. Before Mark rules, PR carries user count, last sign-in summary, app clients and references, plus: which account, whether it is the HIPAA account, whether any app client/callback points at test or prod, and whether real patient or practice data ever went through a stack signed in with it. If shown to be a local mock, it is out of scope; record the evidence.
* Break-glass plan before the flip.
* Done-when: MFA `ON` (a) or the (b) test passes and fails when the check is removed; `DevLocal-ArrowAudiology` gone, hardened, or shown to be a mock; usage evidence present before ruling; test env flipped and Mark signs in before prod; prod checked on the `v*` release that carries it.

## Security conditions

* No console-only changes; console only to unblock an import, imported in the same PR. Hand applies only in `infra/bootstrap` and `infra/security-audit`, per the rows above.
* Least privilege per 001a-pre-SA/-BS; no `*:*`; no IAM write beyond service-linked roles and the named roles.
* No long-lived keys or GitHub secrets (OIDC only; role ARNs as repo vars).
* Findings route to a human (EventBridge → encrypted SNS → email).

## HITRUST evidence produced

* G-68: GuardDuty status, Security Hub score, sample-finding email.
* G-76: Inspector status + ECR coverage.
* G-36: nightly retention/KMS output, trail and Config bucket lifecycles, `log-retention-guard` runs.
* G-50: MFA config or enforcement test + `DevLocal-ArrowAudiology` disposition.
* Change management: merged PRs, plan comments, 0-to-destroy summaries, nightly drift, hand-apply plan summaries in PRs.

## Open decisions for Mark

1. Standard-App included (default no).
2. Test logs 365 (default yes).
3. Trail bucket upper bound (default 6 years; floor 365).
4. `DevLocal-ArrowAudiology` (real pool, formerly called `quiver-dev`): delete or harden. Out of scope only if shown to be a mock.
5. Cognito (a) vs (b).
6. Alert sink: Mark's email only for now.
7. **Drift roles reading the Aurora master secret** (needed for `envs/*` drift plans because of `infra/modules/aurora/master_password.tf:26`). Default if declined: envs rows excluded from drift; org-security drift + nightly `verify-baseline` + every deploy's plan remain.

## Answers to Bob

(round one answers carried forward; changes noted)

1. Standard-App: default excluded via flag; advice GuardDuty-only (\~$3–8/mo). Assessed-scope effect **for Dwight**.
2. FSBP only; CIS later as one subscription. Whether Wipfli wants CIS **for Dwight**.
3. Config scope: FSBP-evaluated types, DAILY for ECS/ENI; plan lists controls left without data. Config history retention: now in its **own bucket** with ≥ 365 lifecycle; requirement **for Dwight**.
4. GuardDuty plans: foundational, S3, RDS, Runtime (Fargate), Lambda ON; EKS, EBS malware OFF.
5. **KMS (revised):** state needs no key-policy change (same-account IAM via `Enable IAM User Permissions`, `infra/security-audit/main.tf:58-66`, live). Alert topic needs `AllowEventBridgeToSecurityAlerts` + Security-Audit in the SNS SourceAccount list → row 001b-pre. Aurora log groups covered by existing logs statement (`main.tf:46-49,179-200`). **v6:** new hand row 001c-pre adds dedicated `alias/qvr-audit-logs` + key policy in `infra/security-audit/log_kms.tf` (before 001c and the trail switch); 001e-kms (e) removes or SourceArn-scopes the central CMK's `Allow CloudTrail Service`.
6. Mark's email only: acceptable now, SNS makes a second subscriber a one-line add; sufficiency **for Dwight**.
7. OIDC least privilege (revised): subs in the repo's customized format (live customization `repo,context,ref`); Management role in `infra/bootstrap` limited to delegated-admin/service-access/budget calls; no Organizations policy/account/IAM rights; negative-assume test in 001a.
8. **(round two, item 3) Can a Security-Audit role write state?** Yes, with an IAM policy on the role; the key policy already delegates to Security-Audit IAM (live). The bucket policy must list the role (001a-pre-BS).
9. **(round two, item 5) Shared vs own Config bucket:** own bucket, reasons in 001c.
10. **(2026-10-16, Blackhat ruling 1)** Config and trail buckets: SSE-KMS with bucket keys on a dedicated `alias/qvr-audit-logs` CMK in Security-Audit; no SSE-S3 deviation. Key policy hand-applied by Mark in `infra/security-audit` (001c-pre) before any bucket or trail uses it.
11. **(2026-10-16, Blackhat ruling 1)** Trail switch is its own ordered row 001e-kms: `cloudtrail:UpdateTrail` on `AA-Org-Trail` only; central CMK's unconditioned CloudTrail statement removed or SourceArn-scoped afterwards (hand).
12. **(2026-10-16, Blackhat note, non-blocking)** `tfplan` artifact retention 7 days.
13. **(2026-10-16, Blackhat ruling 2; replaces LeBron's earlier pool ruling to Ford)** MFA covers `quiver-prod` and `quiver-test`. `DevLocal-ArrowAudiology` is a real AWS pool (the brief's former `quiver-dev`) and falls under Mark's decision 4 unless shown to be a mock. Mark's decisions 1-7 remain open.
