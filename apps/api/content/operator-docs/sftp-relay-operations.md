# SFTP file relay — operations

Passive HIPAA file relay for partner batch exchange (Suno push → Sage pickup). Quiver hosts **SFTPGo on Fargate** backed by a **KMS-encrypted S3 bucket**. The Suno inbound prefix is processed by a dedicated splitter task (see [Processor (Suno inbound)](#processor-suno-inbound)). Application code never lists or reads anything under `partners/sage/outbound/` (including `output/` and `error/`). This revision's publisher Puts only under `partners/sage/outbound/input/`. Live prod (`v2026.09.10.1`) still writes the Sage root, and the live `sage` user is still read-only, until the release and secret steps in [Sage home](#sage-home).

| Item             | Prod value                                                                                                                       |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Hostname         | `sftp.arrowaud.io`                                                                                                               |
| Port             | `22` (TCP)                                                                                                                       |
| Auth             | **Username + password** (default for partners); SSH public key optional                                                          |
| S3 prefixes      | Suno write: `partners/suno/inbound/`; Sage home: `partners/sage/outbound/` (live user still read-only — [Sage home](#sage-home)) |
| Retention        | 90 days per version (versioned; see [Retention and cost](#retention-and-cost))                                                   |
| Account / region | AA-HIPAA-Production `419022575367` / `us-east-2`                                                                                 |

## Architecture

```text
Suno ──SFTP upload──► NLB ──► SFTPGo (Fargate) ──► S3 …/partners/suno/inbound/
Sage ──SFTP──► NLB ──► SFTPGo (Fargate) ──► S3 …/partners/sage/outbound/
```

Each login sees `/` mapped to its own prefix. Sage does not see Suno uploads. The Suno splitter writes practice-filtered copies under `cdr/suno/split/` and, after an `ok` drop, moves the vendor object to `cdr/suno/archive/` — never back under inbound, and never into Sage outbound. SFTPGo never writes archive; the splitter does. **Phase 2c (live today — `v2026.09.10.1`):** a dedicated publisher — not the splitter — concatenates **allowlisted** practice slices into the Sage root `partners/sage/outbound/`. The live `sage` user is read-only. The `input/` key and the narrowed publisher policy ship together in one prod release; until that image is the running task, do not apply the narrowed policy alone. `sage` stays read-only until the permissions update and redeploy in [Sage home](#sage-home). After that drop, Sage owns `/input/`, `/processing/`, `/error/`, and `/output/`. See [Suno file feed — architecture](./suno-file-feed-architecture.md).

Terraform: [`infra/modules/sftp_relay/`](../infra/modules/sftp_relay/) wired in [`infra/envs/prod/sftp_relay.tf`](../infra/envs/prod/sftp_relay.tf).

Container: [`infra/containers/sftp-relay/`](../infra/containers/sftp-relay/).

## Prerequisites

- **Central CMK:** Relay S3, Secrets Manager, CloudWatch Logs, and ECR all use the AA-Security-Audit central CMK. The key policy in [`infra/security-audit/main.tf`](../infra/security-audit/main.tf) already grants HIPAA-Prod workloads (`AllowHipaaProdWorkloads`) and the CloudWatch Logs service principal (`AllowCloudWatchLogsEncryptForWorkloadAccounts`). Confirm that composition is applied before the relay so first apply can create encrypted log groups and secrets.

## First-time setup

Prod SFTP deploys are **local operator SSO only** — not coupled to `release-prod.yml`. The GitHub `production` environment is restricted to `v*` tags for API/SPA releases; there is no CI workflow for this relay.

**Profiles:** `terraform init` / state reads use your **Management** SSO profile (`aa-management`). Workload resources and ECR use **HIPAA-Prod** (`quiver-hipaa-dev` or equivalent). Set both in [`terraform.tfvars`](../infra/envs/prod/terraform.tfvars.example).

### 1. Build and push the wrapper image

Requires Docker (Colima or Docker Desktop) and ECR login to prod. Fargate runs **linux/amd64** — on Apple Silicon use `--platform linux/amd64`. ECR tags are **immutable**; use a new tag for each push (not `:bootstrap` twice).

```bash
docker context use colima   # if using Colima

cd infra/envs/prod
export AWS_PROFILE=aa-management
terraform init -backend-config=backend.hcl

export AWS_PROFILE=<hipaa-prod-sso>
aws sso login --profile "$AWS_PROFILE"

ECR_URL="$(export AWS_PROFILE=aa-management; terraform output -raw sftp_relay_ecr_repository_url)"
TAG="bootstrap"   # first push only; later use sftp-relay-YYYYMMDD or similar

aws ecr get-login-password --region us-east-2 | docker login --username AWS --password-stdin "${ECR_URL%%/*}"

docker build --platform linux/amd64 -t "${ECR_URL}:${TAG}" ../../containers/sftp-relay
docker push "${ECR_URL}:${TAG}"
```

### 2. Terraform apply

```bash
export AWS_PROFILE=aa-management
aws sso login --profile aa-management
aws sso login --profile <hipaa-prod-sso>

cd infra/envs/prod
DIGEST="$(aws ecr describe-images \
  --repository-name quiver-sftp-relay-prod \
  --image-ids "imageTag=${TAG}" \
  --query 'imageDetails[0].imageDigest' --output text \
  --profile <hipaa-prod-sso>)"

terraform apply \
  -target=module.ecr_sftp \
  -target=module.sftp_relay \
  -target=aws_route53_record.sftp \
  -var "sftp_relay_image_digest=${DIGEST}"
```

Image-consuming modules depend on the digest-pin check, so that targeted apply still requires `api_image_digest` in gitignored `terraform.tfvars` (or `-var allow_bootstrap_image=true` on first stand-up of an empty account). Then run `pnpm tf:sync-prod-digests` (or write both pins into `infra/envs/prod/terraform.tfvars` by hand). A later untargeted apply without both pins falls back to `:bootstrap` and replaces the live services — API, harvest, splitter, Sage publisher, VCP, and SFTP.

`release-prod.yml` does not deploy a new relay image. It does pass the _running_ SFTP digest into apply so a tagged API release cannot retag the relay. Leave the SFTP pin until you rebuild the wrapper image.

If the relay is already on `:bootstrap`, `pnpm tf:sync-prod-digests` will refuse to write pins. Recover with the targeted apply above (digest from `aws ecr describe-images`), then sync.

On **first bootstrap**, use a full apply (drop `-target`) if Route53 or other dependencies are missing. Targeted apply is fine for image-only updates after the stack exists.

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

`REPLACE_RELAY_BUCKET` is substituted at container start from `SFTPGO_RELAY_BUCKET`. Prefixes are **per user** in the loaddata JSON (Suno `partners/suno/inbound/`, Sage `partners/sage/outbound/`) — do not stamp one prefix onto every user.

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
     if .username == "suno" then
       .password = $suno
       | .filesystem.s3config.key_prefix = "partners/suno/inbound/"
     elif .username == "sage" then
       .password = $sage
       | .filesystem.s3config.key_prefix = "partners/sage/outbound/"
     else . end
     | .filesystem.s3config.bucket = $bucket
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

If accounts and passwords already exist and you only need Sage on a new prefix: `get-secret-value`, set the Sage user’s `filesystem.s3config.key_prefix` to `partners/sage/outbound/`, leave Suno’s prefix and both passwords unchanged, `put-secret-value`, then force ECS redeploy. Do not regenerate passwords or host keys.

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
# enter Sage password, then: ls
# Sage must not list smoke.txt (different prefix). get smoke.txt should fail.
```

Non-interactive check (requires `sshpass`, local dev only):

```bash
sshpass -p "$SUNO_PASS" sftp -o StrictHostKeyChecking=accept-new suno@sftp.arrowaud.io <<< $'put /dev/stdin smoke.txt'
```

Verify objects in S3 — Suno upload under inbound only; Sage prefix empty:

```bash
aws s3 ls "s3://${BUCKET}/partners/suno/inbound/" --profile "$AWS_PROFILE"
aws s3 ls "s3://${BUCKET}/partners/sage/outbound/" --profile "$AWS_PROFILE"
```

## Partner connection sheet (share with Suno / Sage)

| Field    | Value                                                                                             |
| -------- | ------------------------------------------------------------------------------------------------- |
| Protocol | SFTP                                                                                              |
| Host     | `sftp.arrowaud.io`                                                                                |
| Port     | `22`                                                                                              |
| Username | `suno` (push) or `sage` (read-write)                                                              |
| Auth     | Password (provided separately via secure channel); host key fingerprint provided for verification |
| Path     | `/` (Suno maps to `partners/suno/inbound/`; Sage maps to `partners/sage/outbound/`)               |

Most vendor SFTP schedulers accept hostname, port, username, and password without SSH keys. Path `/` is the SFTP home; it is a **different S3 prefix per login**. Arrow’s nightly files arrive in `/input/`. Sage owns `/input/`, `/processing/`, `/error/`, and `/output/` after the drop (moves, cleanup, retention).

## Sage home

The `sage` user root is exactly `partners/sage/outbound/` (trailing slash). There is no virtual folder and no user mapped to the bucket root. Under that home:

| SFTP path      | S3 key                               |
| -------------- | ------------------------------------ |
| `/input/`      | `partners/sage/outbound/input/`      |
| `/processing/` | `partners/sage/outbound/processing/` |
| `/error/`      | `partners/sage/outbound/error/`      |
| `/output/`     | `partners/sage/outbound/output/`     |

After the `input/` release, the publisher Puts nightly files only in `/input/`. After the drop, Sage owns `/input/`, `/processing/`, `/error/`, and `/output/` (moves, cleanup, retention). Quiver does not list or read anything under this home.

**Release order.** Today's publisher grant is `partners/sage/outbound/*`, which already allows `input/*`. The narrowed grant is `s3:PutObject` on `partners/sage/outbound/input/*` only and does not allow the Sage root. Ship that policy in the same prod release as the API image that writes `input/`. Applying `sage_publish.tf` while a task is still running the current image denies that night's Puts.

Permissions at `/` in [`loaddata.example.json`](../infra/containers/sftp-relay/loaddata.example.json) are exactly `list`, `download`, `upload`, `overwrite`, `rename`, `delete`, and `create_dirs`. Not `"*"`. Not `create_symlinks`, `chmod`, `chown`, or `chtimes`. `key_prefix` stays `partners/sage/outbound/`.

That file is the template. The live secret `quiver/prod/sftp-relay-config` stays read-only until this permissions-only update. Do not change the password, `key_prefix`, Suno’s entry, or the host-key secret `quiver/prod/sftp-relay-hostkeys`.

`terraform output` uses the management profile (`aa-management`). Secrets Manager, S3, and ECS use HIPAA-Prod (`<hipaa-prod-sso>`, the same split as [step 1](#1-build-and-push-the-wrapper-image)). Paste each block as a whole. `set -euo pipefail` stops the shell before `put-secret-value` if `jq` fails. The shell truncates the redirect target before `jq` runs, so a failed `jq` must not be followed by an upload.

```bash
set -euo pipefail
cd infra/envs/prod
export AWS_PROFILE=aa-management
SECRET="$(terraform output -raw sftp_config_secret_name)"

export AWS_PROFILE=<hipaa-prod-sso>
aws secretsmanager get-secret-value \
  --profile "$AWS_PROFILE" --region us-east-2 \
  --secret-id "$SECRET" \
  --query SecretString --output text > /tmp/sftp-loaddata.json

jq -e '
  .users |= map(
     if .username == "sage" then
       .permissions["/"] = ["list","download","upload","overwrite","rename","delete","create_dirs"]
     else . end
   )
' /tmp/sftp-loaddata.json > /tmp/sftp-loaddata-next.json

jq -e --slurpfile orig /tmp/sftp-loaddata.json '
  ($orig[0].users[] | select(.username == "sage")) as $old
  | (.users[] | select(.username == "sage")) as $new
  | ($new.permissions["/"] == ["list","download","upload","overwrite","rename","delete","create_dirs"])
    and ($new.password == $old.password)
    and ($new.filesystem.s3config.key_prefix == "partners/sage/outbound/")
    and ($new.filesystem.s3config.key_prefix == $old.filesystem.s3config.key_prefix)
' /tmp/sftp-loaddata-next.json >/dev/null

test -s /tmp/sftp-loaddata-next.json

aws secretsmanager put-secret-value \
  --profile "$AWS_PROFILE" --region us-east-2 \
  --secret-id "$SECRET" \
  --secret-string file:///tmp/sftp-loaddata-next.json

rm /tmp/sftp-loaddata.json /tmp/sftp-loaddata-next.json
```

If `jq` or the check fails, stop. Do not upload. Secrets Manager still has the previous version; this recipe does not roll it forward. Then force an ECS redeploy. `ecs update-service` is HIPAA-Prod. The cluster and service names come from management state. Without the redeploy, Sage stays read-only.

```bash
set -euo pipefail
cd infra/envs/prod
export AWS_PROFILE=aa-management
CLUSTER="$(terraform output -raw ecs_cluster_name)"
SERVICE="$(terraform output -raw sftp_relay_ecs_service_name)"

export AWS_PROFILE=<hipaa-prod-sso>
aws ecs update-service \
  --profile "$AWS_PROFILE" --region us-east-2 \
  --cluster "$CLUSTER" \
  --service "$SERVICE" \
  --force-new-deployment
```

**Folder markers (one-time, HIPAA-Prod SSO).** `input/`, `processing/`, `error/`, and `output/` are a convenience. Sage has `create_dirs`, and the publisher does not require the `input/` marker. Do not create them from publisher code, the SFTPGo role, or any new IAM grant. The bucket is versioned, so `put-object` on a key that already exists writes a new version. `head-object` first and put only when the key is missing. Re-running changes nothing. `created` prints only after `put-object` succeeds.

```bash
set -euo pipefail
cd infra/envs/prod
export AWS_PROFILE=aa-management
BUCKET="$(terraform output -raw sftp_relay_bucket_name)"

export AWS_PROFILE=<hipaa-prod-sso>
for folder in input processing error output; do
  KEY="partners/sage/outbound/${folder}/"
  if err="$(aws s3api head-object \
      --profile "$AWS_PROFILE" --region us-east-2 \
      --bucket "$BUCKET" --key "$KEY" 2>&1)"; then
    echo "present: ${KEY}"
  elif printf '%s' "$err" | grep -q '404'; then
    if aws s3api put-object \
        --profile "$AWS_PROFILE" --region us-east-2 \
        --bucket "$BUCKET" --key "$KEY"; then
      echo "created: ${KEY}"
    else
      echo "stop: put-object failed for ${KEY}" >&2
      exit 1
    fi
  else
    echo "stop: ${KEY}: ${err}" >&2
    exit 1
  fi
done
```

A generous SFTPGo quota on `sage` is recommended and is not turned on. `data_provider.track_quota` is `0`, so a per-user quota would not apply until tracking is enabled for every relay user.

## Adding another SFTP user (same bucket, different prefix)

1. Add the prefix to the SFTPGo task role (`ListPartnerHomes` `s3:prefix` values and `ObjectAccessPartnerHomes` object ARNs). Apply prod Terraform with both image digest pins set. A home outside those grants is AccessDenied.
2. Edit the loaddata JSON — add a user with that same `filesystem.s3config.key_prefix` (e.g. `partners/acme/inbound/`) and a generated `password`.
3. `put-secret-value` → force ECS redeploy.
4. Share hostname + username + password with the partner.

No NLB/DNS/cost change. Loaddata alone is not enough after the role is prefix-scoped.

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
| Config sync      | `initprovider --loaddata-from` on every task start (mode 0) reloads users from the secret                                                                                        |

Archive is not a longer vault: the same bucket-wide 90-day clock applies to `cdr/suno/archive/` and starts at copy time. Do not change lifecycle for this prefix.

## Audit and logging

| Source                                       | Contents                                                                                                                                                          |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CloudWatch `/aws/ecs/quiver-prod/sftp-relay` | SFTPGo connect, upload, download, rename, and delete events, including for `sage` (avoid logging filenames that may contain identifiers in downstream SIEM rules) |
| Org CloudTrail                               | AWS API changes (Secrets Manager, ECS, S3 control plane)                                                                                                          |
| S3 versioning                                | Object-level recovery within 90-day window                                                                                                                        |

Do **not** forward relay file names, payloads, or partner passwords into application logs.

## IP allowlisting (recommended when using password auth)

Password auth on a public `:22` endpoint is a deliberate partner constraint. When Suno or Sage provide egress CIDRs, tighten [`infra/modules/sftp_relay/security_groups.tf`](../infra/modules/sftp_relay/security_groups.tf) NLB ingress from `0.0.0.0/0` to partner ranges via Terraform.

## Processor (Suno inbound)

S3 EventBridge notifications are enabled on the whole relay bucket. The **subscriber rule** matches `Object Created` **only** under `partners/suno/inbound/`. Nested keys under that prefix are valid (observed: `uploads/<kind>/`); kind comes from the basename, not the folder. Live vendor names use spaces for two reports (`line item_report_…`, `hearing aid_report_…`); job-start stamps are per file. A 15-minute catch-up schedule drains anything the event missed (EventBridge tasks that start inside the 90s stability window no-op; catch-up is the reliable drain). Extra splitter tasks that cannot take the single-row lease exit 0. The test environment creates the splitter log group and a quiet CloudWatch alarm (`treat_missing_data = notBreaching`) but has no SFTP module and does not run the splitter.

| Item              | Prod value                                                                                                                                                                                                                                                                                                          |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rule prefix       | `partners/suno/inbound/` (the only rule source)                                                                                                                                                                                                                                                                     |
| Split prefix      | `cdr/suno/split/` (same bucket; not a rule source)                                                                                                                                                                                                                                                                  |
| Archive prefix    | `cdr/suno/archive/` (same bucket; not a rule source; our write after `ok`)                                                                                                                                                                                                                                          |
| Task family       | `quiver-prod-api-suno-split`                                                                                                                                                                                                                                                                                        |
| Task role         | Dedicated (`quiver-prod-suno-split-task`) — inbound `GetObject` / `GetObjectVersion`, inbound `DeleteObject` / `DeleteObjectVersion`, split and archive `PutObject`, central CMK `Decrypt` / `GenerateDataKey` with `kms:ViaService=s3.us-east-2.amazonaws.com` only                                                |
| API task role     | `ListBucket` + `GetBucketLocation` on the relay bucket, conditioned on `partners/suno/inbound/` only. Must **not** gain inbound Get, and must **not** Get split or archive                                                                                                                                          |
| Harvest task role | Dedicated `quiver-<env>-cdr-harvest-task`. `GetObject` on `cdr/suno/split/*` and `GetObject` / `GetObjectVersion` on `cdr/suno/archive/*`. No inbound List or Get. App-fields KMS for EHR tokens. Apply the env that creates this role before `infra/security-audit` names it on the app-fields key                 |
| SFTPGo task role  | `quiver-<env>-sftp-task`. `ListBucket` conditioned on `partners/suno/inbound/` and `partners/sage/outbound/`. Object Get/Put/Delete only on those two prefixes. Must **not** List, Get, Put, or Delete split or archive. Central CMK `Decrypt` / `GenerateDataKey` with `kms:ViaService=s3.us-east-2.amazonaws.com` |
| Scheduler group   | Dedicated `quiver-prod-suno-split` (Sage publisher has `quiver-prod-sage-publish`). Harvest and VCP stay on `default`. Scheduler assume `aws:SourceArn` **must** be a schedule **group** ARN — AWS rejects a per-schedule ARN and the task never starts                                                             |
| Trigger trust     | Events role: `aws:SourceAccount` + `ArnLike` on the inbound-created rule only. Scheduler roles: `aws:SourceAccount` + `ArnLike` on that job’s schedule group                                                                                                                                                        |
| Trigger alarms    | `AWS/Events` `FailedInvocations` on the inbound-created rule; `AWS/Scheduler` `TargetErrorCount` on each dedicated group (log-based job alarms stay green if trust is too narrow and the task never starts)                                                                                                         |
| History           | Platform `/admin/suno-inbound`: live Inbox (current objects) above the split log. Both lists cap at 400 and say so when truncated. No CSV download.                                                                                                                                                                 |

`partners/sage/outbound/` is never in the rule. Writing split or archive outputs back under inbound would re-enter the splitter. List archive with `aws s3 ls s3://<relay>/cdr/suno/archive/`. See [Suno file feed — architecture](./suno-file-feed-architecture.md). **Live as of `v2026.09.10.1`** (`release-prod.yml` applied `suno_split.tf` and `sage_publish.tf`). Rule `quiver-prod-suno-inbound-created` and schedulers `quiver-prod-suno-split` / `quiver-prod-sage-publish` are ENABLED. The first catch-up archived leftover `ok` inbound objects. Historical `parked` and terminal `failed` rows stay in the inbox by design — they show on the Inbox section. A `TargetErrorCount` or `FailedInvocations` alarm means the trigger could not `RunTask` (including a too-narrow assume condition) — the log-based `[suno-split] failed` alarm will not fire if the task never starts.

**How to read Inbox.** Current objects under `partners/suno/inbound/`. An empty inbox after a good night is expected: `ok` objects were archived. Failed, parked, and incomplete files stay until they succeed or an operator acts. Orphan keys (object, no split-log row) are catch-up lag or a file the job has not accepted. Unset `FILE_RELAY_BUCKET` on the API shows “file relay not configured,” not a fake list from the DB. The split log still renders if the inbox List fails.

**Sage pickup (Phase 2c).** As of `v2026.09.10.1` the publisher Puts the Sage root and the live `sage` user is read-only. After the release that writes `partners/sage/outbound/input/` — the same release that narrows publisher `PutObject` to that prefix — the publisher is the only application writer and Puts only there. After the secret update in [Sage home](#sage-home), `sage` can upload, rename, and delete anywhere under that home, including `/input/`. Only practices on the Sage-export allowlist are merged per kind. Arrow-owned is not automatic inclusion. Archive and split stay off the Sage SFTP user’s prefix. Identification and fail-closed rules live on the architecture page; do not copy the full vendor dump to Sage. Pickup is a set per night — a `sale_report` may land minutes before `line_item_report`. Operators edit the allowlist on `/admin/suno-inbound`. Local: `pnpm --filter @quiver/api sage-publish:run` with the same `FILE_RELAY_*` as the splitter.

The SFTPGo task role Lists and Gets/Puts/Deletes only partner homes: `partners/suno/inbound/` and `partners/sage/outbound/`. It must **not** List, Get, Put, or Delete `cdr/suno/split/` or `cdr/suno/archive/`. Partner isolation remains `key_prefix` on the SFTP user (Suno inbound vs Sage outbound). Split and archive PHI stay off this role. Practice slices also transit the splitter task’s ephemeral disk (AWS-managed Fargate key, not the central CMK) — that is a security-review checklist item. Confirm live loaddata homes before apply; a home outside those two prefixes will fail after the IAM change.

The CloudWatch alarm matches `[suno-split] failed ` (and `count_mismatch`). A drop that stays `incomplete` past the missing-type grace window logs `reason=incomplete_stale` on every catch-up (unbounded — the alarm stays set until the drop is no longer incomplete) so the night is not silent. Terminal failures (`unknown_kind`, `kind_disagreement`, `record_too_large`) skip later catch-ups: delete the `cdr_inbound_drop` row, or have Suno re-upload (new version id), then run `scripts/cd/run-suno-split-task.sh <test|prod> <image-uri>` with `FILE_RELAY_BUCKET` and the dedicated splitter task role. Do not pass `APP_FIELDS_KMS_KEY_ARN`.

## Troubleshooting

| Symptom                        | Check                                                                                                                                                                                                                                                                            |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ECS task exits immediately     | Secret empty or invalid JSON — CloudWatch logs for `SFTPGO_LOADDATA_JSON is empty`                                                                                                                                                                                               |
| Auth failures                  | Wrong password; password shorter than 24 chars; defender ban after repeated failures (30 min, keyed on real client IP)                                                                                                                                                           |
| Upload `dest open ... Failure` | CloudWatch for `pipefile` + `permission denied` — user `home_dir` must be a writable local path (not `/`); loaddata uses `/var/lib/sftpgo/home/<username>`. ECS sets `SFTPGO_HOOK__MEMORY_PIPES__ENABLED=1` as a fallback. Update secret + rebuild/redeploy after config changes |
| Connection timeout             | NLB target health; security groups; Route53 alias to NLB                                                                                                                                                                                                                         |

Force redeploy after any secret change — config is loaded at task start only.

## Image updates (container changes)

When [`infra/containers/sftp-relay/`](../infra/containers/sftp-relay/) changes:

1. Build and push with a **new immutable tag** (see §1).
2. Confirm gitignored `terraform.tfvars` already has `api_image_digest` (`pnpm tf:sync-prod-digests` if a tagged API release landed since the last local apply).
3. `terraform apply -target=module.sftp_relay -var "sftp_relay_image_digest=${DIGEST}"` with `AWS_PROFILE=aa-management`.
4. ECS rolls automatically when the task definition changes; confirm with `aws ecs wait services-stable`.
5. `pnpm tf:sync-prod-digests` so gitignored `terraform.tfvars` keeps the new relay pin (and the current API digest).

No GitHub Actions workflow deploys a new relay image — prod image deploys stay outside the calver `release-prod.yml` path by design. Tagged API releases still pass the running SFTP digest so apply cannot fall back to `:bootstrap`.
