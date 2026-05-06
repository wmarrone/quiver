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
  - `explicit_auth_flows = ["ALLOW_USER_SRP_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"]` — explicitly **no** `USER_PASSWORD_AUTH` (insecure)
  - `prevent_user_existence_errors = "ENABLED"` (uniform error responses; mitigates user-enumeration)
  - `enable_token_revocation = true`

## Inputs (highlights)

| Variable                        | Default       | Notes                                                                           |
| ------------------------------- | ------------- | ------------------------------------------------------------------------------- |
| `name_prefix`                   | —             | e.g. `quiver-test`                                                              |
| `callback_urls`                 | —             | `["https://api.<domain>/auth/callback"]` per plan §8.4                          |
| `logout_urls`                   | —             | `["https://app.<domain>/logged-out"]` per plan §8.4                             |
| `domain_prefix`                 | `name_prefix` | Must be unique within the region                                                |
| `mfa_configuration`             | `OPTIONAL`    | Flip to `ON` once the org-wide enrolment story is in place                      |
| `advanced_security_mode`        | `ENFORCED`    | Drop to `AUDIT` only if risk-based blocking starts producing false positives    |
| `password_minimum_length`       | `12`          | NIST 800-63B floor is 8; we're stricter                                         |
| `access_token_validity_minutes` | `60`          |                                                                                 |
| `id_token_validity_minutes`     | `60`          |                                                                                 |
| `refresh_token_validity_days`   | `30`          |                                                                                 |
| `auth_session_validity_minutes` | `3`           | Time the user has to finish a multi-step sign-in                                |
| `supported_identity_providers`  | `["COGNITO"]` | Per-tenant IdPs are registered at runtime via the API (see app's auth flow doc) |
| `extra_app_client_attributes`   | `{ [], [] }`  | Override Cognito defaults for the app client's read/write attribute lists       |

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

## Conscious omissions (day-2)

- **Custom domain `auth.<domain>`** — needs an ACM cert in us-east-1 with a parent A-record on the apex (a DNS quirk Cognito requires) and a Cognito service role for the cert. Punt until the marketing UX call to drop the AWS-issued URL.
- **Managed Login branded UI** — `aws_cognito_managed_login_branding` is the right resource; needs a logo + colour palette.
- **Post-confirmation Lambda triggers** — for example, syncing user records into Aurora at sign-up. Out of scope for the test infrastructure stand-up.
- **SMS MFA** — operationally noisier (per-message cost, region-specific spending limits, deliverability). TOTP-only is a reasonable default.
- **SES email integration** — Cognito's COGNITO_DEFAULT sender is fine for low-volume confirmation flows; switch to SES when the email volume warrants it.
- **Identity Pool (Cognito Federated Identities)** — not used; the API authenticates with the user pool directly and brokers AWS access via the task role rather than per-user temporary creds.
- **Federated IdPs at Terraform time** — per-tenant IdPs are registered at runtime by the API (`docs/identity-and-auth-architecture.md`); doing it in Terraform would couple infra apply to tenant provisioning.
