# SFTP file relay — operations

Passive HIPAA file relay for partner batch exchange (Suno push → Sage pull). Quiver hosts **SFTPGo on Fargate** backed by a **KMS-encrypted S3 bucket**; application code does not process relay files in v1.

| Item             | Prod value                                                                     |
| ---------------- | ------------------------------------------------------------------------------ |
| Hostname         | `sftp.arrowaud.io`                                                             |
| Port             | `22` (TCP)                                                                     |
| Auth             | **Username + password** (default for partners); SSH public key optional        |
| S3 prefix        | `partners/suno/aa/`                                                            |
| Retention        | 90 days per version (versioned; see [Retention and cost](#retention-and-cost)) |
| Account / region | AA-HIPAA-Production `419022575367` / `us-east-2`                               |

## Architecture

```text
Suno ──SFTP upload──► NLB ──► SFTPGo (Fargate) ──► S3 quiver-prod-file-relay-*
Sage ──SFTP download──► (same path, read-only user)
```

Terraform: [`infra/modules/sftp_relay/`](../infra/modules/sftp_relay/) wired in [`infra/envs/prod/sftp_relay.tf`](../infra/envs/prod/sftp_relay.tf).

Container: [`infra/containers/sftp-relay/`](../infra/containers/sftp-relay/).

## Prerequisites

- **Central CMK:** Relay S3, Secrets Manager, CloudWatch Logs, and ECR all use the AA-Security-Audit central CMK. The key policy in [`infra/security-audit/main.tf`](../infra/security-audit/main.tf) already grants HIPAA-Prod workloads (`AllowHipaaProdWorkloads`) and the CloudWatch Logs service principal (`AllowCloudWatchLogsEncryptForWorkloadAccounts`). Confirm that composition is applied before the relay so first apply can create encrypted log groups and secrets.

## First-time setup

### 1. Build and push the wrapper image

From repo root (requires Docker + ECR login to prod account):

```bash
cd infra/envs/prod
export AWS_PROFILE=<hipaa-prod-sso>
aws sso login --profile "$AWS_PROFILE"

ECR_URL="$(terraform output -raw sftp_relay_ecr_repository_url)"
aws ecr get-login-password --region us-east-2 | docker login --username AWS --password-stdin "${ECR_URL%%/*}"

docker build -t "${ECR_URL}:bootstrap" infra/containers/sftp-relay
docker push "${ECR_URL}:bootstrap"
```

Or run the GitHub Actions workflow **deploy-sftp-relay-prod** (manual dispatch).

### 2. Terraform apply

```bash
cd infra/envs/prod
terraform init -backend-config=backend.hcl
DIGEST="$(aws ecr describe-images \
  --repository-name quiver-sftp-relay-prod \
  --image-ids imageTag=bootstrap \
  --query 'imageDetails[0].imageDigest' --output text)"
terraform apply -var "sftp_relay_image_digest=${DIGEST}"
```

Staged apply may be needed on first run if the ECS service starts before the secrets exist — bucket, ECR, secret shells, and NLB can land first; populate both secrets before expecting a healthy service.

### 3. Generate and store SSH host keys

Secret name: `quiver/prod/sftp-relay-hostkeys` (see `terraform output sftp_host_keys_secret_name`).

Generate once (do not regenerate on redeploy — partners pin this fingerprint):

```bash
HOSTKEYS_SECRET="$(terraform output -raw sftp_host_keys_secret_name)"
TMPDIR="$(mktemp -d)"
trap 'rm -rf "$TMPDIR"' EXIT

ssh-keygen -t ed25519 -f "${TMPDIR}/id_ed25519" -N "" -C "sftp.arrowaud.io"
ssh-keygen -t rsa -b 4096 -f "${TMPDIR}/id_rsa" -N "" -C "sftp.arrowaud.io"

jq -n \
  --arg ed25519 "$(cat "${TMPDIR}/id_ed25519")" \
  --arg rsa "$(cat "${TMPDIR}/id_rsa")" \
  '{id_ed25519: $ed25519, id_rsa: $rsa}' > /tmp/sftp-hostkeys.json

aws secretsmanager put-secret-value \
  --profile "$AWS_PROFILE" --region us-east-2 \
  --secret-id "$HOSTKEYS_SECRET" \
  --secret-string file:///tmp/sftp-hostkeys.json

rm /tmp/sftp-hostkeys.json

# Share with partners for known_hosts / host-key verification:
ssh-keygen -lf "${TMPDIR}/id_ed25519.pub"
ssh-keygen -lf "${TMPDIR}/id_rsa.pub"
```

See [`infra/containers/sftp-relay/hostkeys.example.json`](../infra/containers/sftp-relay/hostkeys.example.json) for the JSON shape.

### 4. Populate the config secret

Secret name: `quiver/prod/sftp-relay-config` (see `terraform output sftp_config_secret_name`).

Start from [`infra/containers/sftp-relay/loaddata.example.json`](../infra/containers/sftp-relay/loaddata.example.json).

**Default auth:** each user has a `password` field (plain text in the JSON you upload — SFTPGo hashes it on import). Passwords must be **at least 24 characters** (enforced in [`sftpgo.json`](../infra/containers/sftp-relay/sftpgo.json)). Generate strong random values; never commit them to git.

Bucket/prefix placeholders (`REPLACE_RELAY_BUCKET`, `REPLACE_RELAY_PREFIX`) are substituted at container start from task env vars, or inline the real bucket and `partners/suno/aa/`.

```bash
BUCKET="$(terraform output -raw sftp_relay_bucket_name)"
SECRET="$(terraform output -raw sftp_config_secret_name)"

SUNO_PASS="$(openssl rand -base64 24)"
SAGE_PASS="$(openssl rand -base64 24)"

jq \
  --arg bucket "$BUCKET" \
  --arg suno "$SUNO_PASS" \
  --arg sage "$SAGE_PASS" \
  '.users |= map(
     if .username == "suno" then .password = $suno
     elif .username == "sage" then .password = $sage
     else . end
     | .filesystem.s3config.bucket = $bucket
     | .filesystem.s3config.key_prefix = "partners/suno/aa/"
   )' \
  infra/containers/sftp-relay/loaddata.example.json > /tmp/sftp-loaddata.json

aws secretsmanager put-secret-value \
  --profile "$AWS_PROFILE" --region us-east-2 \
  --secret-id "$SECRET" \
  --secret-string file:///tmp/sftp-loaddata.json

rm /tmp/sftp-loaddata.json

# Deliver to partners through your secure channel (not email/Slack if avoidable):
echo "Suno password (store in vault): ${SUNO_PASS}"
echo "Sage password (store in vault): ${SAGE_PASS}"
```

**Optional SSH keys:** add a `public_keys` array to a user (see [SFTPGo user docs](https://docs.sftpgo.com/)) for partners that prefer key auth. Password and keys can coexist on the same user.

### 5. Redeploy ECS to load config

```bash
aws ecs update-service \
  --profile "$AWS_PROFILE" --region us-east-2 \
  --cluster "$(terraform output -raw ecs_cluster_name)" \
  --service "$(terraform output -raw sftp_relay_ecs_service_name)" \
  --force-new-deployment
```

### 6. Smoke test

OpenSSH `sftp` prompts for a password interactively:

```bash
printf 'put /dev/stdin smoke.txt\n' <<< smoke-test | sftp -o StrictHostKeyChecking=accept-new suno@sftp.arrowaud.io
# enter Suno password when prompted

sftp -o StrictHostKeyChecking=accept-new sage@sftp.arrowaud.io
# enter Sage password, then: get smoke.txt
```

Non-interactive check (requires `sshpass`, local dev only):

```bash
sshpass -p "$SUNO_PASS" sftp -o StrictHostKeyChecking=accept-new suno@sftp.arrowaud.io <<< $'put /dev/stdin smoke.txt'
```

Verify object in S3:

```bash
aws s3 ls "s3://${BUCKET}/partners/suno/aa/" --profile "$AWS_PROFILE"
```

## Partner connection sheet (share with Suno / Sage)

| Field    | Value                                                                                             |
| -------- | ------------------------------------------------------------------------------------------------- |
| Protocol | SFTP                                                                                              |
| Host     | `sftp.arrowaud.io`                                                                                |
| Port     | `22`                                                                                              |
| Username | `suno` (push) or `sage` (pull)                                                                    |
| Auth     | Password (provided separately via secure channel); host key fingerprint provided for verification |
| Path     | `/` (maps to `partners/suno/aa/` in S3)                                                           |

Most vendor SFTP schedulers accept hostname, port, username, and password without SSH keys.

## Adding another SFTP user (same bucket, different prefix)

1. Edit the loaddata JSON — add a user with a distinct `filesystem.s3config.key_prefix` (e.g. `partners/acme/inbound/`) and a generated `password`.
2. `put-secret-value` → force ECS redeploy.
3. Share hostname + username + password with the partner.

No NLB/DNS/cost change. See module README extensibility notes.

## Password rotation

1. Generate a new password (≥ 24 characters).
2. Update the user's `password` field in the secret.
3. Force ECS redeploy.
4. Deliver the new password to the partner; confirm connectivity before decommissioning the old password.

## Optional SSH key rotation

If a user also has `public_keys` configured:

1. Add the new public key to the secret, redeploy, confirm with the partner, then remove the old key.

## Retention and cost

| Topic            | Detail                                                                                                                                                                           |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Object retention | Lifecycle expires **current** objects after 90 days and **noncurrent versions** after 90 days — effective recovery window can be up to ~180 days depending on overwrite patterns |
| Delete markers   | A separate lifecycle rule removes expired delete markers                                                                                                                         |
| Compute          | One Fargate task runs **24/7** (~$15/mo at 512 CPU / 1024 MiB)                                                                                                                   |
| NLB              | Fixed hourly cost plus cross-zone data processing (negligible at nightly batch volume)                                                                                           |
| Config sync      | `loaddata --mode 2` on every task start replaces the user list — users absent from the secret are removed                                                                        |

## Audit and logging

| Source                                       | Contents                                                                                                                 |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| CloudWatch `/aws/ecs/quiver-prod/sftp-relay` | SFTPGo connection/upload/download events (avoid logging filenames that may contain identifiers in downstream SIEM rules) |
| Org CloudTrail                               | AWS API changes (Secrets Manager, ECS, S3 control plane)                                                                 |
| S3 versioning                                | Object-level recovery within 90-day window                                                                               |

Do **not** forward relay file names, payloads, or partner passwords into application logs.

## IP allowlisting (recommended when using password auth)

Password auth on a public `:22` endpoint is a deliberate partner constraint. When Suno or Sage provide egress CIDRs, tighten [`infra/modules/sftp_relay/security_groups.tf`](../infra/modules/sftp_relay/security_groups.tf) NLB ingress from `0.0.0.0/0` to partner ranges via Terraform.

## Future Quiver processing

S3 EventBridge notifications are enabled on the relay bucket. A future worker can subscribe to `Object Created` under `partners/` without changing partner endpoints.

## Troubleshooting

| Symptom                            | Check                                                                                                                  |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| ECS task exits immediately         | Secret empty or invalid JSON — CloudWatch logs for `SFTPGO_LOADDATA_JSON is empty`                                     |
| Auth failures                      | Wrong password; password shorter than 24 chars; defender ban after repeated failures (30 min, keyed on real client IP) |
| Upload OK but object missing in S3 | Task IAM / KMS; verify bucket with `aws s3 ls`                                                                         |
| Connection timeout                 | NLB target health; security groups; Route53 alias to NLB                                                               |

Force redeploy after any secret change — config is loaded at task start only.
