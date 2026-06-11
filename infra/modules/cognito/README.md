# modules/cognito

One Cognito user pool plus one OAuth-enabled app client per env. AWS-issued domain (no custom branding day-1).

## What it builds

- `aws_cognito_user_pool` `<name_prefix>`
  - `username_attributes = ["email"]`, `auto_verified_attributes = ["email"]`
  - Strong password policy (default 12 chars, all four character classes)
  - `mfa_configuration = "OPTIONAL"` with `software_token_mfa_configuration` (TOTP); SMS intentionally not enabled
  - `advanced_security_mode = "ENFORCED"` (Cognito risk-based blocking on)
  - `deletion_protection = "ACTIVE"`
  - `attributes_require_verification_before_update = ["email"]` (lockdown for the lateral-takeover vector)
  - `case_sensitive = false` username matching
  - Schema: required `email` + optional `given_name`, `family_name`
  - `email_sending_account = "COGNITO_DEFAULT"` (SES integration is a day-2 punt)
- `aws_cognito_user_pool_domain` on the AWS-issued URL `<prefix>.auth.<region>.amazoncognito.com`
- `aws_cognito_user_pool_client` `<name_prefix>-app`
  - `generate_secret = true` (the API uses the secret for token exchange)
  - OAuth code flow, scopes `openid email profile`
  - `explicit_auth_flows` — always `ALLOW_USER_SRP_AUTH` + `ALLOW_REFRESH_TOKEN_AUTH`; when `email_otp_challenge_enabled` is true, also **`ALLOW_CUSTOM_AUTH`** for email OTP (see `lambda_otp.tf`)
  - `prevent_user_existence_errors = "ENABLED"` (uniform error responses; mitigates user-enumeration)
  - `enable_token_revocation = true`

## Inputs (highlights)

| Variable                        | Default       | Notes                                                                                                                             |
| ------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `name_prefix`                   | —             | e.g. `quiver-test`                                                                                                                |
| `callback_urls`                 | —             | `["https://api.<domain>/auth/callback"]` per plan §8.4                                                                            |
| `logout_urls`                   | —             | `["https://app.<domain>/logged-out"]` per plan §8.4                                                                               |
| `domain_prefix`                 | `name_prefix` | Must be unique within the region                                                                                                  |
| `mfa_configuration`             | `OPTIONAL`    | Flip to `ON` once the org-wide enrolment story is in place                                                                        |
| `advanced_security_mode`        | `ENFORCED`    | Drop to `AUDIT` only if risk-based blocking starts producing false positives                                                      |
| `password_minimum_length`       | `12`          | NIST 800-63B floor is 8; we're stricter                                                                                           |
| `access_token_validity_minutes` | `60`          |                                                                                                                                   |
| `id_token_validity_minutes`     | `60`          |                                                                                                                                   |
| `refresh_token_validity_days`   | `30`          |                                                                                                                                   |
| `auth_session_validity_minutes` | `15`          | Multi-step sign-in window (must cover email OTP, ~10 min)                                                                         |
| `supported_identity_providers`  | `["COGNITO"]` | Seeds **COGNITO** on create only; `lifecycle.ignore_changes` lets the API own federated IdPs after that (see app's auth flow doc) |
| `extra_app_client_attributes`   | `{ [], [] }`  | Override Cognito defaults for the app client's read/write attribute lists                                                         |
| `email_otp_challenge_enabled`   | `false`       | Provisions Define/Create/Verify auth-challenge Lambdas + SES policy + pool triggers                                               |
| `otp_ses_from_address`          | `""`          | Required when OTP enabled — verified SES From address for the create-challenge Lambda                                             |
| `otp_ses_identity_arn`          | `""`          | Required when OTP enabled — SES identity ARN scoped in IAM for `ses:SendEmail`                                                    |
| `log_retention_days`            | `90`          | CloudWatch retention for the three OTP Lambda log groups                                                                          |
| `log_kms_key_arn`               | `null`        | KMS key ARN for OTP log-group encryption. Pass the central CMK in deployed envs                                                   |

## Outputs

`user_pool_id`, `user_pool_arn`, `user_pool_endpoint`, `app_client_id`, `app_client_secret` (sensitive), `domain`, `oauth_base_url`.

`oauth_base_url` is `https://<domain>.auth.<region>.amazoncognito.com` — the value the API expects in `COGNITO_OAUTH_BASE_URL` (see `apps/api/src/config/env.ts`).

## Operator quickstart (after first apply)

The app client secret lives in Cognito; the API reads it from `quiver/<env>/cognito-app-client`. Pipe the Terraform output:

```bash
terraform output -raw -no-color cognito_app_client_id > /tmp/cid
terraform output -raw -no-color cognito_app_client_secret > /tmp/csecret
aws secretsmanager put-secret-value \
  --secret-id quiver/test/cognito-app-client \
  --secret-string "$(jq -n --arg id "$(cat /tmp/cid)" --arg s "$(cat /tmp/csecret)" '{client_id:$id,client_secret:$s}')"
shred -u /tmp/cid /tmp/csecret
```

## Email OTP (custom auth)

1. Stand up the SES domain identity via the `ses_identity` sibling module (`infra/modules/ses_identity/`) — it codifies the SES domain, DKIM CNAMEs, and MAIL FROM in Terraform; verification TXT and DKIM records publish into the Management Route53 zone via the `aws.management` provider alias. Must be the **same region** as the user pool (HIPAA: `us-east-2` or `us-west-2` only).
2. Build the Lambda bundle: `pnpm build:cognito-otp-lambda` (turbo, builds `@quiver/email-branding` first, writes to `packages/cognito-email-otp-lambda/dist/`). CI runs this automatically in `deploy-test.yml` and `release-prod.yml`.
3. Set on the module (see `lambda_otp.tf`):
   - `email_otp_challenge_enabled = true`
   - `otp_ses_from_address = module.ses_identity.from_address`
   - `otp_ses_identity_arn = module.ses_identity.identity_arn`
   - `log_retention_days = 90`, `log_kms_key_arn = local.central_cmk_arn`
     `terraform apply` attaches Lambdas to the pool and turns on `ALLOW_CUSTOM_AUTH`.
4. In Quiver admin, enable **Email OTP** on each `cognito_native` auth domain that should expose the OTP path (`auth_domain.email_otp_login_enabled`).

The three OTP Lambdas use a single IAM role with two narrow inline policies: `logs:CreateLogStream` + `logs:PutLogEvents` scoped to the three log groups, and `ses:SendEmail` + `ses:SendRawEmail` scoped to the SES identity ARN — no `Resource: *` anywhere.

Lambdas read cosmetic keys from Cognito `ClientMetadata` (populated server-side via `@quiver/email-branding` constants through the API).

## Conscious omissions (day-2)

- **Custom domain `auth.<domain>`** — needs an ACM cert in us-east-1 with a parent A-record on the apex (a DNS quirk Cognito requires) and a Cognito service role for the cert. Punt until the marketing UX call to drop the AWS-issued URL.
- **Managed Login branded UI** — `aws_cognito_managed_login_branding` is the right resource; needs a logo + colour palette.
- **Post-confirmation Lambda triggers** — for example, syncing user records into Aurora at sign-up. Out of scope for the test infrastructure stand-up.
- **SMS MFA** — operationally noisier (per-message cost, region-specific spending limits, deliverability). TOTP-only is a reasonable default.
- **SES for `email_configuration` on the user pool** — Cognito's COGNITO_DEFAULT sender is still in use for Cognito-issued mail (verification codes, forgot-password). The `ses_identity` module powers the OTP Lambdas directly; switching the pool's `email_configuration` to SES is a separate workstream.
- **Identity Pool (Cognito Federated Identities)** — not used; the API authenticates with the user pool directly and brokers AWS access via the task role rather than per-user temporary creds.
- **Federated IdPs at Terraform time** — per-tenant IdPs are registered at runtime by the API (`docs/identity-and-auth-architecture.md`); doing it in Terraform would couple infra apply to tenant provisioning. The app client's `supported_identity_providers` is ignored after create so applies do not detach runtime attachments; the API re-attaches on boot and via Reconcile when drift occurs.
