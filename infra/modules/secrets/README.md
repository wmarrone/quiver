# modules/secrets

The four static Secrets Manager entries the API reads, KMS-encrypted with the central CMK. **Values are not managed here** — they're populated out-of-band by an operator with `aws secretsmanager put-secret-value` after `terraform apply`.

## What it builds

For env `<env>`:

- `quiver/<env>/db-credentials` — Aurora master credentials, JSON `{ username, password, host, port, dbname }`
- `quiver/<env>/session-secret` — Express session secret string
- `quiver/<env>/cognito-app-client` — Cognito app-client info, JSON `{ client_id, client_secret }`
- `quiver/<env>/cognito-assistant-app-client` — assistant app client, JSON `{ clientId, clientSecret }`

Plus an output (`auth_domain_secret_arn_pattern`) for the wildcard `quiver/<env>/auth-domain/*` — those per-IdP secrets are created at runtime by the API when an org configures an IdP, not by Terraform.

The names and JSON shapes match `apps/api/src/services/secrets/SecretsLoader.ts` exactly; if you change them here you must update the loader (and vice versa).

## Inputs

| Variable               | Default | Notes                                                |
| ---------------------- | ------- | ---------------------------------------------------- |
| `env`                  | —       | `test` or `prod` (validated)                         |
| `kms_key_arn`          | —       | Central CMK ARN                                      |
| `recovery_window_days` | `30`    | `0` for immediate delete (test only); otherwise 7–30 |

## Outputs

`name_prefix`, the secret `*_arn`/`*_name` pairs, `auth_domain_secret_arn_pattern`, and `all_secret_arns_for_iam` (exact static ARNs plus the auth-domain wildcard).

## Why no values?

Two reasons:

1. **State hygiene.** Storing secret values in `terraform.tfvars` or `aws_secretsmanager_secret_version` puts them in plaintext-ish state and in the plan output. Even with a KMS-encrypted state bucket, that's an extra surface for nothing — Secrets Manager's whole job is to be the storage of record.
2. **Rotation.** Operator-driven `put-secret-value` (or RDS-managed rotation for the DB credentials, when we add that) is decoupled from the deploy cycle. Terraform doesn't fight rotation; rotation doesn't trigger a Terraform diff.

## Operator quickstart (after first apply)

```bash
# Random session secret
aws secretsmanager put-secret-value \
  --secret-id quiver/test/session-secret \
  --secret-string "$(openssl rand -base64 48)"

# Aurora credentials (after the cluster exists; replace placeholders)
aws secretsmanager put-secret-value \
  --secret-id quiver/test/db-credentials \
  --secret-string "$(jq -n --arg p "$(openssl rand -base64 24)" '{username:"quiver",password:$p,host:"<aurora-endpoint>",port:3306,dbname:"quiver"}')"

# Cognito app client (after the pool & client exist)
aws secretsmanager put-secret-value \
  --secret-id quiver/test/cognito-app-client \
  --secret-string '{"client_id":"<id>","client_secret":"<secret>"}'
```
