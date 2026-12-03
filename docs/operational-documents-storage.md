# Operational documents storage

S3 backing for Quiver operational documents (contracts, licenses, equipment manuals, photos, etc.). Content is **non-PHI**; buckets still use the same HIPAA baseline as every other workload bucket (central CMK, TLS-only, no public access, least-privilege IAM).

An upload is refused when the declared size is above 100 MB. 1 MB is 1,048,576 bytes.

Pending uploads are limited by count: 20 for one user and 200 for one organization. At the 100 MB cap that is 2 GiB for one user and 20 GiB for one organization, for up to 24 hours. There is no separate byte budget.

Intended content is operational. Accidental PHI in a file, a title, or a filename is possible. The documents router has no PHI access guard. This card does not reclassify the bucket and does not add a PHI grant. The current HIPAA storage baseline (central CMK, TLS only, no public access, versions kept) is the control for that residual. Content download is audited; document list and get are not.

App-layer feature (entity, API, web): polymorphic `document` at `/api/documents`, per-record `DocumentsPanel`, and org registry at `/operational/documents`. Infra and operator posture only below.

| Env  | Bucket name                          | Account / region                  | CORS origins                                     |
| ---- | ------------------------------------ | --------------------------------- | ------------------------------------------------ |
| dev  | `quiver-dev-documents-419022575367`  | AA-HIPAA-Production / `us-east-2` | `http://localhost:3001`, `http://localhost:5173` |
| test | `quiver-test-documents-419022575367` | AA-HIPAA-Production / `us-east-2` | `https://app.arwaud.com`                         |
| prod | `quiver-prod-documents-419022575367` | AA-HIPAA-Production / `us-east-2` | `https://app.arrowaud.io`                        |

Terraform module: [`infra/modules/documents_bucket/`](../infra/modules/documents_bucket/). Wired in [`infra/envs/dev/`](../infra/envs/dev/), [`infra/envs/test/documents.tf`](../infra/envs/test/documents.tf), [`infra/envs/prod/documents.tf`](../infra/envs/prod/documents.tf).

## Account topology

The org has **four** AWS accounts:

| Account             | ID             | Role                                                         |
| ------------------- | -------------- | ------------------------------------------------------------ |
| Management          | `183992491952` | Org root, Terraform state, Route53 zones                     |
| AA-HIPAA-Production | `419022575367` | Quiver API / SPA / Aurora / documents buckets (even regions) |
| AA-Security-Audit   | `828078129782` | Central CMK                                                  |
| AA-Standard-App     | `368003222942` | Non-PHI apps; odd regions (`us-east-1` / `us-west-1`)        |

Full account/SCP topology is in [`AWS_ARCHITECTURE.md`](../AWS_ARCHITECTURE.md). Documents buckets live in AA-HIPAA-Production even though the objects are non-PHI — see [Why not the non-HIPAA account?](#why-not-the-non-hipaa-account).

## Why not the non-HIPAA account?

HIPAA-grade controls on non-PHI data are harmless over-protection. Splitting into `AA-Standard-App` would be actively worse because that account runs in the **odd regions** (`us-east-1` / `us-west-1`, per [`AWS_ARCHITECTURE.md`](../AWS_ARCHITECTURE.md) §4) — exactly the regions the HIPAA account is SCP-denied:

1. **Region-lock SCP.** [`infra/management/scp-hipaa-region-lock.json`](../infra/management/scp-hipaa-region-lock.json) denies `us-east-1` / `us-west-1` for the HIPAA account, and `s3` is not carved out. Presigning is local crypto (fine), but the API's confirm flow calls `HeadObject` from the HIPAA task role — a real S3 API call the SCP would deny against a bucket in `AA-Standard-App`'s odd regions.
2. **KMS is regional.** The central CMK is `us-east-2`; a cross-region bucket cannot use it (would need a second CMK or SSE-S3, which we forbid).
3. **Cross-account plumbing.** A non-HIPAA bucket needs an explicit bucket policy for the HIPAA task role plus a region-specific S3 client.

Revisit only if the API itself moves, or the non-HIPAA account gains a `us-east-2` presigning service.

## Security posture

| Control               | Implementation                                                              |
| --------------------- | --------------------------------------------------------------------------- |
| Encryption at rest    | SSE-KMS with central CMK; `bucket_key_enabled = true`. Never SSE-S3.        |
| Encryption in transit | Bucket policy `DenyUnencryptedTransport` (`aws:SecureTransport = false`)    |
| Public access         | All four public-access-block flags `true`                                   |
| CORS                  | Locked to concrete SPA origins per env — never `*`                          |
| Versioning            | Enabled; all versions retained indefinitely                                 |
| Lifecycle             | Abort incomplete multipart uploads after 7 days only (no object expiration) |
| IAM                   | Task-role S3 actions scoped to the exact bucket ARN; IAM Roles only         |
| Region                | `us-east-2` only                                                            |

Presigned POSTs do **not** carry KMS headers; they rely on the bucket default encryption configuration. Deliberately no deny-if-not-SSE-KMS statement. Browser CORS allows POST only. Downloads go through the API.

The API task role can `GetObjectVersion` on document objects. A separate reaper role, trusted only by the ECS tasks service, can list and delete object versions. Its task uses the existing ECS execution role, which already injects the database secret. No KMS action is on the reaper role.

The hourly reaper deactivates pending uploads older than 24 hours after deleting every version of that key, and deletes stray versions of a confirmed object other than the pinned version. Backfilled rows and new uploads use the same sweep. Pause it with the platform setting `platform.documents_reaper_enabled`. Each removal writes `DOCUMENT_REAPED` with the document id, a reason (`pending_expired` or `stray_version`), and how many versions were removed. If deleting the versions of an expired pending upload fails, the reaper releases its claim on the row so the next hourly run tries again, and writes `DOCUMENT_REAP_FAILED` with the document id, the reason, and the error name only. A document that keeps failing writes one such row per run. Treat repeated rows for the same document as a sign to check the reaper role and the bucket, not as noise.

App audit records when a download link is minted. It does not record the later S3 fetch. The join rule is below. The selector is not on, so there is still no fetch evidence.

## Fetch evidence

These rules are how a minted download link is joined to the later fetch once the documents-bucket selector is on. The selector is not on, so there is still no fetch evidence. They do not change the link, its lifetime, or the audit row written at mint time. Prod is not part of this section.

A qualifying fetch is a data event whose event name is GetObject, whose authentication method is query string, whose key and version match the document row, and whose event time falls in the closed window from the mint row's created time through 300 seconds after it. HeadObject is not a fetch. A GetObject that authenticated with a header is not a fetch, with or without a range. A query-string GetObject that carries a range is still a fetch. The fetches used to prove the join are full reads with no range.

If the authentication-method field is absent, count the event only when the request shows query-string signing, such as an algorithm or expiry field, or the signed content-disposition from the download link. Do not record a signature, a link, or a query string. If the event cannot be classified without those, the check fails.

When two mints of the same key and version have overlapping windows, match the event's signing time to the mint time at a one-second resolution. If signing time is absent, attribute the fetch to every mint in the window, not to one of them. Do not add a per-mint parameter unless a sample shows signing time is missing and the overlap has to be split.

Look up the mint row first: action `DOCUMENT_CONTENT_READ`, delivery `presigned_link`, plus the mint time, document id, slug, version id, byte size, and assistant identity. Then read the document row by that id, including deactivated rows, and take the storage key and version id from the row. Do not use the public document read, which hides deactivated rows. Do not poll until Mark has named the query path (Q5). Then poll that path every 5 minutes for up to 20 minutes after the fetch. If no qualifying event is present at 20 minutes, the check fails. HeadObject must be absent from the result.

The test that proves the join, once the test selector is on, is still not live evidence today. Mint one agent link. In the same window, issue one web content read that authenticates with a header. That read must not count. Fetch the link twice as a full GET with no Range. The second fetch must still be inside the TTL. A non-qualifying read does not satisfy the second-fetch check.

Post only a hand-copied field list, and only after a human OKs the draft. The fields are mint time, delivery, version id, document id or slug, and assistant identity; the storage key from the document row; trail event time, event name, request id, role name, key, and version id; and whether the authentication method was query string, whether signing time was present, and whether a range was present. No signature, link, file contents, account id, or bucket name. Redact the org slug, the host slug, and the filename. Do not paste query results onto a card or into the repo. Two qualifying fetches in one window are distinguished by request id.

The apply, rollback, and re-verify steps are on the Documents fetch evidence page. That page does not repeat this join.

## API wiring

- Env var: `DOCUMENTS_BUCKET_NAME` (injected by Terraform into the ECS task for test/prod; set in `.env` for local).
- Task-role IAM: statements in [`docs/iam/api-task-role.policy.json`](./iam/api-task-role.policy.json) — `ListBucket` / `GetBucketLocation` on the bucket, `PutObject` / `GetObject` / `GetObjectVersion` / `DeleteObject` on objects. Existing `kms:Decrypt` / `GenerateDataKey` on the central CMK covers SSE-KMS. The reaper role is [`docs/iam/documents-reaper-role.policy.json`](./iam/documents-reaper-role.policy.json).
  - **Naming lockstep:** that policy hardcodes the bucket name as `quiver-<env>-documents-<account>`, which must match the module's `${name_prefix}-documents-${account_id}` in [`infra/modules/documents_bucket/main.tf`](../infra/modules/documents_bucket/main.tf). Change both in the same commit, or the API gets AccessDenied on presign/HeadObject.
- Soft-delete in the app retains the S3 object; hard purge / lifecycle of deactivated docs is a later follow-up.
- **Staff license copies (`hostType = 'staff'`, code `6`):** Gated by `operational.staff.manage` (not `operational.facilities.manage` or `operational.equipment.manage`). Only `documentType = 'license'` is accepted on create and update. Copies are org-scoped (`document.org_id`): when a clinical provider belongs to multiple practices, each practice sees only its own uploaded copies, while an authorized Network sees copies across its assigned member practices. Staff documents never appear in the org-wide `/operational/documents` registry (`scope=org`) and are blocked for assistant bearer tokens. If a provider leaves an organization (membership deactivated) or is deactivated, reads and downloads of their staff documents return `404` for that organization.

## Local development

1. Apply [`infra/envs/dev/`](../infra/envs/dev/) (SSO only; no CI). See that README for the walkthrough.
2. Set `DOCUMENTS_BUCKET_NAME=quiver-dev-documents-419022575367` in `apps/api/.env` (already in `.env.example`).
3. Authenticate with `aws sso login --profile <hipaa-prod-sso>` before starting the API. The SDK picks up the SSO session; no static keys.

**SSO permission set (out of band):** the developer Identity Center permission set must grant the same scoped S3 object/bucket actions plus `kms:Decrypt` / `GenerateDataKey` / `DescribeKey` on the central CMK for the dev bucket. That grant lives in IAM Identity Center, not in this repo.

## Apply order

1. `infra/envs/dev` (new state key `envs/dev/terraform.tfstate`).
2. `infra/envs/test` then `infra/envs/prod` (bucket + task-role + `DOCUMENTS_BUCKET_NAME` env).
3. Confirm developer SSO can reach the dev bucket for local runs.
