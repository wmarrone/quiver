# QVR-78 open questions

Step 1 record. Brief v6 (`.cursor/plans/qvr_78_brief_v6.md`) replaced v5 and closed the two conflicts below (Config/trail SSE-S3, and the `quiver-dev` pool name). The build plan is `.cursor/plans/qvr_78.plan.md`. Mark's decisions 1–7 stay open.

The findings under "Citations" and "Closed by the code" are unchanged. The two items under "Code disagrees with the brief" are the v5 conflicts v6 closed. They are not still open.

Checked against `origin/master` `32d54ea4` (2026-10-16). The card's file:line pin is `66d47f54`. `git diff 66d47f54..32d54ea4` is empty for `infra/`, `.github/`, and `AWS_ARCHITECTURE.md`. No Terraform was applied and no AWS role was assumed. GitHub reads below are `gh api` only.

## Citations

No citation drifted. The lines the brief uses still say what it claims. A few ranges sit a line or two off the sentence they name. Those are recorded here so they are not treated as open questions.

| Brief citation | On master `32d54ea4` | Status |
| --- | --- | --- |
| `.github/workflows/deploy-test.yml:8-14` | OIDC subject `repo:…:environment:test:ref:refs/heads/master` | Matches |
| `.github/workflows/deploy-test.yml:32-35` and `:35` | `push` to `master`, and `workflow_dispatch` on line 35 | Matches |
| `.github/workflows/deploy-test.yml:100` | Terraform `1.10.0` | Matches |
| `.github/workflows/release-prod.yml:14` | Prod trust comment `environment:production:ref:refs/tags/v*` | Matches |
| `.github/workflows/release-prod.yml:49-51` | `push` tags `v*` | Matches |
| `.github/workflows/release-prod.yml:86`, `:119`, `:121`, `:129` | `actions/checkout@v5`, `hashicorp/setup-terraform@v4`, Terraform `1.10.0`, `aws-actions/configure-aws-credentials@v6` | Matches |
| `.github/workflows/release-prod.yml:328-333` | Step "Terraform apply (digest pin)" starts at 328. The `terraform apply` command starts at 333 and continues through 337 | Matches the step. The command runs past 333 |
| `.github/workflows/ci-pr.yml:3-4` and `:117` | `pull_request` to `master`; Terraform `1.10.0` | Matches |
| `infra/envs/test/iam_github.tf:5-8`, `:10-11`, `:23-30` | No pull-request plan role; OIDC module; deploy-test sub is `environment:test:ref:refs/heads/master` | Matches |
| `infra/envs/prod/iam_github.tf:30-37` | Deploy-prod sub is `environment:production:ref:refs/tags/v*` | Matches |
| `infra/modules/iam_github_role/variables.tf:28-30` | Subject note `repo,context,ref`. The sentence continues on 31–32 | Matches |
| `infra/modules/iam_github_role/variables.tf:74-75` | `state_read_only` | Matches the variable. The description on 75 names `kms:Decrypt` and omits `kms:DescribeKey`; the policy grants both |
| `infra/modules/iam_github_role/main.tf:17-22` | `StringLike` on `token.actions.githubusercontent.com:sub` | Matches |
| `infra/modules/iam_github_role/main.tf:77` and `:92-98` | Write statement is omitted when `state_read_only` is true. `DecryptStateKms` is the CMK ARN only, with no `kms:ViaService` condition. Read actions are `kms:Decrypt` and `kms:DescribeKey`; write adds `Encrypt`, `GenerateDataKey`, `ReEncryptFrom`, `ReEncryptTo` | Matches |
| `infra/bootstrap/README.md:50-51`, `:68-74`, `:70-74` | `cross_account_principal_arns`; line 68 is the deleted-role `Invalid principal` sentence; 70–74 are the `403 HeadObject` failure | Matches |
| `infra/bootstrap/README.md:5`, `:12`, `:16` | Line 5 has local state and `use_lockfile`. Line 12 is the central CMK. Line 16 is the bucket-policy deny bullet. The Management-account sentence is line 9 | Claims are in this file. Line 16 is the deny bullet |
| `infra/bootstrap/README.md:95` | Line 95 is the heading "Why local state and not remote?". The chicken-and-egg sentence is line 97 | Same section. The sentence is line 97 |
| `infra/bootstrap/main.tf:98-130` | `DenyUnencryptedObjectUploads` starts at 98. `DenyWrongKmsKey` continues through 133 | The deny behavior is in the range. The second statement closes at 133 |
| `infra/bootstrap/main.tf:141-170` | Cross-account statements start at 140. `AllowCrossAccountStateObjects` actions continue through 175 | Sid is inside the range |
| `infra/security-audit/main.tf:42-45`, `:208-228` | SNS source accounts are HIPAA and Management only. `AllowSnsEncryptForWorkloadAccounts` is 208–229 | Matches |
| `infra/security-audit/main.tf:46-49`, `:179-200` | Log-group ARNs and `AllowCloudWatchLogsEncryptForWorkloadAccounts` (statement closes at 201) | Matches |
| `infra/security-audit/main.tf:58-66`, `:147-170` | `Enable IAM User Permissions` (`kms:*` for the audit-account root; `resources` is line 67). `AllowHipaaProdWorkloads` with `kms:ViaService` | Matches |
| `infra/security-audit/versions.tf:4-8` and `:13` | Local state because of CMK-policy circularity. Provider `~> 5.70`. `required_version` is `>= 1.10.0`, not `= 1.10.0` | Matches the lines the brief cites |
| `infra/modules/security_baseline/main.tf:7`, `:34` | `count` gated by `var.enable_guardduty` and `var.enable_securityhub` | Matches. No `module "security_baseline"` caller anywhere under `infra/` |
| `infra/README.md:16` | The security_baseline module bullet | Matches |
| `infra/modules/network/variables.tf:55-58` | `flow_logs_retention_days` default `90`. No `>= 365` validation | Matches |
| `infra/envs/test/observability.tf:9`, `infra/envs/test/cognito.tf:15` and `:27` | Test log retention `90`. Test MFA `OPTIONAL` | Matches |
| `infra/envs/prod/observability.tf:9`, `infra/envs/prod/cognito.tf:16` and `:32`, `infra/envs/prod/sftp_relay.tf:19` | Prod values `365`, `OPTIONAL`, `365`, `365` | Matches |
| `infra/modules/aurora/main.tf:36` | `enabled_cloudwatch_logs_exports = ["error", "slowquery"]`. No `aws_cloudwatch_log_group` in the Aurora module | Matches |
| `infra/envs/test/ecr.tf:8`, `infra/envs/prod/ecr.tf:8`, `infra/envs/prod/ecr_sftp.tf:8` | `scan_on_push = true` | Matches |
| `infra/envs/prod/backend.hcl:4` | `use_lockfile = true` | Matches |
| `.github/CODEOWNERS` | `@mark-arrowaud` owns `/.github/` (line 7) and `/infra/` (line 10), and `*` (line 5) | Matches |
| `infra/management/scp-hipaa-region-lock.json` | Denies `us-west-1`, and denies `us-east-1` with the global-service carve-outs in that file. It does not deny every region outside `us-east-2` | The file exists. It is not a single-region allow for `us-east-2` |
| No `aws_inspector2_*` under `infra/` | Confirmed: no such resource | Matches |

`README.md:68` does not say `github-actions-pr-plan` is already absent. It says to drop that ARN after the role is destroyed, because S3 rejects a policy that names a deleted principal. `infra/envs/test/iam_github.tf:8` still says the next apply of that composition destroys the role if it is still in state. The card's live IAM list (2026-10-15) was not re-read.

GitHub, re-read 2026-10-16, still matches the card's OIDC sentence: `use_default: false`, `include_claim_keys: ["repo","context","ref"]`. Ruleset `master-review` (`24676760`) has `require_code_owner_review: true` and one approving review. Ruleset `release-tags` (`24676723`) blocks creation, update, and deletion of `refs/tags/v*`. This token's `current_user_can_bypass` is `never`. Tags through `v2026.10.15.1` exist. Who may bypass `release-tags` was not determined.

## Code disagrees with the brief

These two were open against v5. Brief v6 closes both. The plan follows v6. The text below is the v5 finding, kept so the ruling has its evidence.

### 1. New Config bucket encryption, and the trail bucket staying SSE-S3

Closed by v6 ruling 1: dedicated `alias/qvr-audit-logs` CMK, hand row 001c-pre, ordered row 001e-kms. See the plan.

The brief (001c) says the new bucket `aa-config-delivery-<suffix>` uses SSE-S3. The brief (001e) says the imported trail bucket `aa-central-audit-logs-2026` stays SSE-S3, with the import showing no change except the lifecycle.

The repo says the opposite for sensitive S3:

- `infra/README.md:46` — workload S3, Aurora, and Secrets Manager use the central CMK. "Never SSE-S3."
- `infra/envs/prod/main.tf:9-10` — the same sentence on the central CMK local.
- `.cursor/rules/aws-hipaa-cloud.mdc` rule 2 — S3 buckets with sensitive data use the central CMK. Do not suggest SSE-S3 (AES-256) for sensitive data.
- `AGENTS.md` precedence — that rule wins on encryption where it overlaps the rest of the contract.

Config snapshots and the org trail are sensitive. The brief's SSE-S3 sentences and the repo's CMK rule are both explicit. This note does not pick SSE-S3, and it does not pick a CMK migration of the trail bucket. 001c and 001e cannot be planned until this is decided.

### 2. Which pool the brief calls `quiver-dev`

Closed by v6 ruling 2: MFA covers `quiver-prod` and `quiver-test`. `DevLocal-ArrowAudiology` is decision 4. See the plan.

Increment 002 and open decision 4 say a prod pool named `quiver-dev`: delete it or harden it (MFA `ON`, minimum length at least 12), after a PR records user count, last sign-in, app clients, and references.

The repo has no Cognito pool named `quiver-dev`.

- `infra/envs/prod/cognito.tf:1-3` — the Terraform prod pool is `quiver-prod` (`name_prefix` in `infra/envs/prod/main.tf:3`). It does not share users with `quiver-test` or the laptop-only pool `DevLocal-ArrowAudiology`.
- `infra/envs/test/cognito.tf:1-2` — `quiver-test` is the test pool. The comment there calls the existing dev pool the laptop-only pool and does not name it `quiver-dev`.
- `infra/envs/dev/` — documents bucket only. `infra/envs/dev/README.md:9` uses `quiver-dev` as the documents bucket prefix. That composition has no Cognito.
- `infra/modules/cognito/variables.tf:95-98` — `password_minimum_length` already defaults to 12 on the module the Terraform pools use. Prod and test do not override it. Both pools set `mfa_configuration = "OPTIONAL"` (`infra/envs/prod/cognito.tf:16`, `infra/envs/test/cognito.tf:15`).

`quiver-dev`, `quiver-prod`, and `DevLocal-ArrowAudiology` are not treated as the same pool here. Decision 4 cannot be applied to a pool until the name is identified. Live `list-user-pools` was not run.

## Closed by the code

These are disagreements of wording. The code answers them. They are not open.

**Drift secret (card decision 7's target).** `infra/modules/aurora/master_password.tf:26` is `aws_secretsmanager_secret_version.db_credentials`. Test and prod set `manage_master_user_password = false` and `db_credentials_secret_id = module.secrets.db_credentials_arn` (`infra/envs/test/aurora.tf:30-31`, `infra/envs/prod/aurora.tf:36-37`). A plan refresh of that resource calls `secretsmanager:GetSecretValue` on the API db-credentials secret. That secret's JSON includes the Aurora master password. It is not the RDS-managed master-user secret: that ARN is null in this mode (`infra/modules/aurora/outputs.tf` describes `master_user_secret_arn` as null when `manage_master_user_password = false`). Whether a drift role may read this secret is still Mark's decision 7. The resource to name in that decision is `db_credentials`.

**Aurora log-group names in Terraform.** Cluster id is `${var.name_prefix}-aurora` (`infra/modules/aurora/main.tf:2`), and `name_prefix` is `quiver-test` / `quiver-prod`. The Terraform names are `quiver-test-aurora` and `quiver-prod-aurora`. The brief's `<test-cluster-id>` / `<prod-cluster-id>` placeholders point at those strings. Live log groups are still confirmed with `verify-baseline.sh --pre` before any import. That confirmation was not run.

**Prod flow logs are on the module default of 90.** Neither `infra/envs/test/network.tf` nor `infra/envs/prod/network.tf` sets `flow_logs_retention_days`. Both pass `flow_logs_kms_key_arn`. The brief's "Prod 365" list (observability, Cognito, SFTP logs) does not include flow logs, and the files it names are 365. Raising the module default is what would change prod flow logs, on the next `v*` release, because prod Terraform applies from `release-prod.yml`.

**Guard scope is wider than the brief's named retention edits.** The 001e guard fails when an `aws_cloudwatch_log_group` references a variable whose default is under 365 or whose validation is not `>= 365`. These variables are in that position today, and the brief does not name them:

- `infra/modules/observability/variables.tf` — `log_retention_days` default `90`, no `>= 365` validation. Test passes `90`; prod passes `365`.
- `infra/modules/cognito/variables.tf` — `log_retention_days` default `90`. The existing validation allows `0` and `90`.
- `infra/modules/sftp_relay/variables.tf` — `log_retention_days` default `365`, no `>= 365` validation. Prod sets `365` at `sftp_relay.tf:19`. Line 20 sets `object_retention_days = 90` on S3 objects. That is not an `aws_cloudwatch_log_group`. The brief does not change it.

`infra/modules/network/variables.tf:55-58` is already named by the brief.

**`config:*` on the Management role.** The 001a-pre-BS bullet list does not include Config. The 001c paragraph says the Management recorder needs `config:*` on the `qvr-config` recorder and delivery channel, on `quiver-org-security-mgmt`, and that Ford adds it on that role. That sentence is the instruction. It is not a second open decision.

**Account ids.** The card uses placeholders (`<hipaa-acct>`, `<security-audit-acct>`, `<mgmt-acct>`, `<standard-app-acct>`). The repo already commits the HIPAA, Security-Audit, and Management ids in `infra/bootstrap/README.md`, `infra/envs/test/main.tf`, and `infra/envs/prod/main.tf`. No Standard-App account id appears in the repo. This file does not copy the ids.

## Mark's open decisions

Listed as open. The card's stated default is repeated so it is visible. It is not a ruling.

1. **Standard-App included.** Card default: no (`include_standard_app = false`). Open.
2. **Test logs at 365 days.** Card default: yes. Open. Prod flow logs are also 90 today via the module default (see above). The card separates that from this decision.
3. **Trail bucket upper bound.** Card default: 6 years (`2190` days). Floor 365. Open.
4. **`quiver-dev`: delete or harden.** Open. Blocked on the pool-identity disagreement above. The card also requires usage evidence before the ruling. That evidence was not collected.
5. **Cognito (a) pool-wide `ON` vs (b) app-enforced MFA `amr` check.** Open. Unchanged from the card. Current Terraform is `OPTIONAL` on test and prod.
6. **Alert sink: Mark's email only for now.** Card says that is acceptable for now. Open as the card left it. No address was chosen or written down.
7. **Drift roles reading the db-credentials secret** (the card says "Aurora master secret"; the resource is `aws_secretsmanager_secret_version.db_credentials`, above). Card default if declined: `envs/test` and `envs/prod` rows stay out of the drift matrix; org-security drift, nightly `verify-baseline`, and every deploy's plan remain. Open. Not declined and not accepted here.

## Not done

- No `.cursor/plans/qvr_78.plan.md`.
- No Terraform or workflow edits.
- No `terraform apply`, no AWS role assumption, no live GuardDuty / Config / Cognito / KMS re-audit.
