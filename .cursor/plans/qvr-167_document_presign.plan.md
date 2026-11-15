---
name: QVR-167 document presign
overview: Agent upload and download of operational documents by a presigned S3 POST and a version-pinned presigned GET, with the same confirm checks and upload hardening for the web. Malware scanning stays on QVR-172. Plan only.
todos:
  - id: q1-proof
    content: Status-code proof that each admitted connector can POST a presigned form and GET a presigned link
    status: pending
  - id: contract-storage
    content: Presigned POST, extension map, versioned HEAD and ranged GET, shared filename header
    status: pending
  - id: confirm-pin
    content: Uploader and grant bind, leading bytes, conditional stored flip, version columns
    status: pending
  - id: agent-tools
    content: Allowlists, create and confirm and download-url tools, credential omitted from idempotency storage
    status: pending
  - id: reaper-iam
    content: Hourly reaper task, narrow role, GetObjectVersion on the API role, CORS POST only
    status: pending
  - id: docs-tests
    content: Operator docs via pnpm updocs, AC5–AC21 tests, real-S3 smoke status codes
    status: pending
isProject: false
---

# QVR-167: Agent document upload and download via presigned S3

Plan only. Implementation is a later run, after Bob, Blackhat, and LeBron clear this file. This launch names no rollup branch.

Base: master `e340f42aede111d5668c57256f379fdd579c3f4b`. Card `updatedAt`: `2026-11-15T18:18:24.714Z`. Mark ruled that the spec lives on the card: there is no `docs/research/QVR-167.md` and no research pull request. No plan file for this card existed on this SHA. Nothing in the card conflicts with a brief or a merged plan.

Malware scanning is out of scope. It lives on QVR-172. This plan records the card’s accepted-risk section and does not add a scanner, a scan status, or a back-scan.

Reviewer verdicts Bob `64eece1b`, Blackhat `74b57104`, and LeBron `ea1919d8` are history. Their fold-ins are already the locked requirements R8–R24 and AC5–AC21. This plan implements that locked card. The card copy contains no LeBron decision marked WORK.

No PHI, hostnames, account ids, or credential values in this file.

## Open questions

These six are proposed below so the file is a build spec. They are not rulings. Each one is for LeBron and is flagged for Blackhat. A different answer changes only the section named on that question.

1. **Download gates (authz).** AC8 says request, confirm, and the download link are each denied when any R12 gate fails. AC11 says a read grant receives a link. `loadStoredDocumentForGet` does not call `assertEffectiveOrgWriteAccess` (`apps/api/src/controllers/documentController.ts:130-158`). Content does not either (`:434-444`). Proposed: request and confirm run every R12 gate. The download link runs the content gates plus the acting-org membership check. A read grant succeeds while assistant writes are off. An `orgSlug` the caller can only read through the network is denied on all three, because that caller cannot act as the org. Section: Agent tools.
2. **Uploader check after the row is already stored (authz).** R11 requires the uploader, and the grant when one was stored, and it also says a stored row returns unchanged. Proposed: the stored short-circuit stays first and writes no rejection row. The uploader and grant checks run only while the row is `pending`. A mismatch is 404 with `DOCUMENT_CONFIRM_REJECTED` and reason `not_uploader`. Section: Confirm.
3. **Where the reaper runs (IAM).** The card says a work-queue job. ADR-0011 says a new kind uses the existing queue and does not get its own schedule (`docs/adr/0011-background-work-queue.md:25`). That queue’s task uses the API task role (`infra/envs/prod/work_queue.tf:22`), and the API role must not receive version delete. Proposed: a new hourly scheduled task, same shape as the marketing grant purge, whose task role is only the reaper role. The API role does not gain `sts:AssumeRole`. Section: Reaper and IAM.
4. **SSE-KMS on that role (IAM).** The card names `s3:ListBucketVersions` and `s3:DeleteObjectVersion` only. The bucket default is SSE-KMS (`infra/modules/documents_bucket/main.tf:37-46`). Proposed: those two S3 actions, plus `kms:Decrypt` only, with `kms:ViaService` for S3, on the central CMK. No `GenerateDataKey`, no `Encrypt`, and no version delete on the API role. Section: Reaper and IAM.
5. **Object-level fetch log (security).** This repo has no CloudTrail event selector and no `aws_cloudtrail` resource. `infra/modules/security_baseline/README.md:20` says the org trail is already org-managed and a per-account trail would duplicate it. GuardDuty in that module scans EBS, and its S3 data-event toggle is not set by any env. Proposed: this change does not add a trail. App audit records the mint, the confirm version id, and the web stream. It does not record the later S3 GetObject that uses the link. That gap stays until data events are enabled on the org trail outside this repo. This plan does not treat the app audit as a record of that fetch. Section: Audit and logging.
6. **Upload credential in the idempotency row (security).** `result_json` stores the tool result (`apps/api/src/services/assistant/assistantWriteIdempotency.ts:181-186`). A stored POST policy is a bearer credential at rest. Proposed: the agent receives `upload` once, in the tool result. The stored replay omits `upload` and does not mint a second credential. A failed upload is a new document (R8). Section: Agent tools.

## Q1, proved as far as this repo can prove it

Ruling 3 is locked: presigned POST up and presigned GET down, no base64 tool, and a client that cannot do that HTTP cannot upload or download.

What the repo proves, at `apps/api/src/services/assistant/assistantConnectors.ts:8-13`:

- Two connector kinds can be named: `claude` and `grok_bot`.
- `grok_bot` is the Cursor-hosted agent callback. Every agent Cursor hosts shares it.
- Loopback connectors are not listed, and the allowlist is https only, so they cannot connect.

What the repo does not prove: no test performs a multipart POST or a GET against S3 as either client. `composeRequest` decodes a composed body as UTF-8 text (`apps/api/src/mcp/composeRequest.ts:97-104`), so the bytes must not come back through a tool.

A Cursor-hosted agent is the `grok_bot` runtime, and that runtime can issue HTTP outside MCP. Claude is not shown from this repo.

First implementation step, before the rest is called done: a status-code note on the implementation pull request for each admitted connector kind. One multipart POST of the declared size and type, and one GET of a pinned link. The note records the HTTP status only. No URL, no hostname, no body. A connector that fails is recorded as unable, and the server still ships the presigned tools. No fallback tool is added.

## What already exists

Citations are master `e340f42aede111d5668c57256f379fdd579c3f4b`.

| Fact | Where |
| --- | --- |
| Router gates on facilities or equipment manage, then list, create, get, patch, delete, confirm, content | `apps/api/src/routes/documents.ts:13-25` |
| Create checks nonclinical access, effective-org write, host feature, host visibility, and cross-org write | `documentController.ts:200-242` |
| Create saves `pending`, presigns a PUT, audits `DOCUMENT_CREATED` with no URL | `documentController.ts:267-317` |
| PUT signs bucket, key, and content type. No content-length condition | `DocumentStorageService.ts:71-78` |
| TTL is `DOCUMENTS_URL_TTL_SECONDS`, default 300, no upper bound | `apps/api/src/config/env.ts:609-613` |
| Allowed types and 25 MiB cap | `packages/types/src/documents.ts:5-11`, `:40-41`; schema `packages/types/src/schemas/document.ts:15-17`, `:32-36`, `:42-53` |
| Confirm HEAD-checks size and type, then `save()` flips to `stored`. Empty body | `documentController.ts:364-430`; schema `:67-68` |
| Content streams the latest object with no `VersionId` | `documentController.ts:449-480`; `DocumentStorageService.ts:130-146` |
| `presignGet` and `DownloadUrlResponse` have no caller. A test asserts `GET /:slug/download-url` is 404 | `DocumentStorageService.ts:86-103`; `packages/types/src/api/document.ts:50-55`; `documentController.test.ts:593-601` |
| Write allowlist has document PATCH and DELETE only. Content and confirm are never-agent | `assistantBearerWriteRoutes.ts:44-45`, `:64-65` |
| Read matcher is exact keys plus composed two-segment slug routes | `assistantBearerRoutes.ts:11-17`, `:21`, `:32-49` |
| Document is update and deactivate in the write catalog, not create | `iwmsWriteCatalog.ts:30-39`, `:190-194` |
| Assistant audit attribution is automatic | `AuditLogWriter.ts:84-101` |
| Versioning on, lifecycle aborts incomplete multipart at 7 days, CORS is GET, PUT, HEAD | `infra/modules/documents_bucket/main.tf:29-33`, `:49-64`, `:66-77` |
| Bucket policy denies non-TLS only, so a header-free upload uses default SSE-KMS | `main.tf:80-102` |
| API task policy is the JSON file, rendered in test and prod | `docs/iam/api-task-role.policy.json:50-54`; `infra/envs/prod/ecs_service.tf:7-24`; `infra/envs/test/ecs_service.tf:7-24` |
| That grant is `PutObject`, `GetObject`, `DeleteObject` on document objects | `api-task-role.policy.json:50-54` |
| Web upload PUTs `uploadUrl`. Web download and view go through `/content` | `apps/web/src/hooks/useDocuments.ts:92-101`, `:192-207`, `:209-224` |
| Helmet CSP and CORP are off for the whole API | `apps/api/src/app.ts:228-234` |
| Storage service is built at API boot, so a throw in the TTL getter refuses start | `app.ts:404`; `DocumentStorageService.ts:60-65` |
| Write tools charge the write minute and day buckets. Every known tool also charges the per-user minute bucket | `mcpDeactivatePost.ts:27`; `assistantMcp.ts:605`, `:635-645`; `mcpRateCharge.ts:18-31`, `:75-84` |
| Assistant writes are a platform setting, default off | `packages/types/src/platformSettingsCatalog.ts:269-278` |
| Newest migration on this SHA | `apps/api/src/migrations/1745645100134-ConsentDocuments.ts` |
| `documentController.ts` is 599 lines. `iwmsWriteCatalog.ts` is 337. `iwmsWriteTool.ts` is 264 | counted on this SHA |

`Document` has `uploaded_by_user_id`, `deactivated_at`, `created_at`, and `updated_at`. It has no grant id, version id, ETag, `confirmed_at`, or sweep marker (`apps/api/src/entities/Document.ts:61-74`).

## Decisions

### D1. One upload credential, presigned POST, for web and agent

Create stops calling `presignPut`. It calls `createPresignedPost` from `@aws-sdk/s3-presigned-post`, added at the same major as `@aws-sdk/client-s3` (`apps/api/package.json` already has `client-s3` and `s3-request-presigner`).

Conditions, all exact:

- key equals the server-built storage key
- `Content-Type` equals the declared type
- `content-length-range` is `[byteSize, byteSize]`
- `byteSize` is already capped at 25 MiB by `byteSizeField` (`schemas/document.ts:32-36`)

No KMS header is added. The bucket policy comment at `main.tf:80-82` is updated to say the same header-free POST still uses default SSE-KMS. No deny-if-not-SSE-KMS statement is added.

`CreateDocumentResponse` becomes:

```ts
upload: { url: string; fields: Record<string, string>; expiresInSeconds: number }
```

`uploadUrl` is removed. The only production reader is `useDocuments.ts:92-97`, plus the create test at `documentController.test.ts:186-207`.

The web hook sends `FormData`. It appends every field, then the file last, and it does not set `Content-Type` on the request (the browser sets the multipart boundary). If the JSON still has `uploadUrl` and no `upload`, the hook PUTs, so a web deploy that lands before the API keeps working. The API in this release returns only `upload`.

`presignPut` is deleted once nothing calls it. `getExpiresInSeconds` remains the upload TTL.

### D2. TTL

`getDocumentsUrlTtlSeconds` throws when the parsed value is greater than 900. A missing, non-numeric, or non-positive value still resolves to 300, which is today’s fallback (`env.ts:610-613`). The getter runs when the API constructs storage (`app.ts:404`), so the process refuses to start.

Agent download links use `min(uploadTtl, 300)`. Upload credentials use the env value, so 900 is a legal upload TTL and the download link is still 300.

### D3. Extension map, one module

New `apps/api/src/services/documents/documentFilePolicy.ts`. Final extension, case-insensitive:

| Extension | Type |
| --- | --- |
| `.pdf` | `application/pdf` |
| `.doc` | `application/msword` |
| `.docx` | `application/vnd.openxmlformats-officedocument.wordprocessingml.document` |
| `.jpg`, `.jpeg` | `image/jpeg` |
| `.png` | `image/png` |

No extension, an unknown extension, or a mismatch with `contentType` is 400 from create, web and agent. `report.pdf.exe` fails because the final extension is `.exe`. The existing schema still rejects slashes and backslashes (`schemas/document.ts:19-26`).

Download filenames use a canonical extension for the stored type. `.jpg` is the canonical JPEG extension. If the stored name’s final extension already maps to that type, it is lowercased and kept. Otherwise the final extension is replaced. `contentDisposition` (`apps/api/src/http/contentDisposition.ts:3-14`) is the only sanitizer. `presignGet` stops using its own quote-and-newline strip (`DocumentStorageService.ts:92`). Both deliveries pass the canonical name through `contentDisposition`.

These five byte prefixes are the card’s file-format signatures. They are not clinical reference data. No ANSI or ISO table is involved. Tests embed the same literals; they do not import the implementation’s constants.

| Type | Prefix |
| --- | --- |
| PDF | `%PDF-` |
| PNG | eight-byte PNG signature |
| JPEG | `FF D8 FF` |
| `.doc` | OLE `D0 CF 11 E0 A1 B1 1A E1` |
| `.docx` | ZIP `PK 03 04` |

### D4. Confirm

New `apps/api/src/services/documents/documentConfirm.ts`, called by the controller. The controller file drops under 500 lines by moving the create, confirm, and content bodies into `documentUpload.ts`, `documentConfirm.ts`, and `documentContent.ts`. The route handlers stay the HTTP edge: parse, call, send. List, get, patch, and remove can stay in the controller if the file is under 500 after the move; if they are what still pushes it over, move them in the same pass. No second copy of the host, feature, or cross-org checks.

Order for a pending row:

1. The gates already on confirm (`documentController.ts:323-353`).
2. Uploader: `uploaded_by_user_id` equals `principal.userId`. Grant: when `uploaded_via_grant_id` is set, `principal.authn` is `assistant_bearer` and `grantId` matches. When it is null, `principal.authn` is absent or `method` is `session`. The controller reads `principal.authn` (`apps/api/src/types/principal.ts:74-84`). It does not import the MCP helper. A mismatch is 404, audited `DOCUMENT_CONFIRM_REJECTED` / `not_uploader`, and the row stays pending.
3. HEAD the object. Missing, size mismatch, or type mismatch stays 409, and now writes `DOCUMENT_CONFIRM_REJECTED` with reason `missing`, `size`, or `type`. The problem detail stays the existing sentences. It does not include a URL, a policy, or a signature.
4. Ranged GET of the first 8 bytes of that same `VersionId`. A mismatch is 409, reason `leading_bytes`, row stays pending.
5. One conditional update: `UPDATE document SET status, byte_size, storage_version_id, etag, confirmed_at WHERE id = ? AND status = pending`. `save()` is not the flip. Zero rows means the row was stored by the winner: reload it, return it, and do not write `DOCUMENT_CONFIRMED`.
6. The winner’s audit `DOCUMENT_CONFIRMED` adds `versionId` and `byteSize`.

A stored row hits step 1’s successor, the existing short-circuit (`documentController.ts:354-361`), and returns unchanged. That is question 2.

`uploaded_via_grant_id` is set from `principal.authn.grantId` when the caller is an assistant token, and null for a session.

### D5. Version pin and legacy rows

Migration `1745645100135` is the next number after `1745645100134` on this SHA. The implementation rechecks the newest file on master before naming it. One expand migration, nullable columns only:

- `uploaded_via_grant_id` int null, foreign key to `assistant_oauth_grant.id`, `ON DELETE RESTRICT`
- `storage_version_id` varchar(1024) null
- `etag` varchar(255) null
- `confirmed_at` datetime(3) null
- `version_swept_at` datetime(3) null

No new index. Document volume does not justify one (R0). No drop, rename, or narrowing.

`headObject`, `getObjectBytes`, and the new ranged read take an optional version id. The HEAD result includes `VersionId` and `ETag`.

Downloads:

- A non-null `storage_version_id` is the only version read. Web stream and agent link both HEAD that version and refuse 409 when the size differs from stored `byteSize`. The refusal is audited `DOCUMENT_CONTENT_REJECTED` with reason `size`. No bytes are sent and no link is minted.
- A null `storage_version_id` reads the latest version, with the same size check and the R20 headers. The sweep does not touch that row or any of its versions.

The backfill is a one-shot command, `apps/api/src/jobs/document-version-backfill/run.ts`, not a SQL migration. It HEADs each stored row that has a null version id. When size and type match, it writes the version id, ETag, and `confirmed_at` only if `confirmed_at` is still null. A mismatch is left null and the log line is the document slug plus `size`, `type`, or `missing`. No storage key and no URL. Mark’s lock of R18 is the go for this backfill. The log is for Mark; it is not pasted to the pull request.

### D6. Pending cap

New `documentPendingCap.ts`. Inside the create transaction, before insert: `SELECT id FROM org WHERE id = ? FOR UPDATE`, then count active pending rows for the user and for the org (`deactivated_at IS NULL` and status pending). The 21st for the user, or the 201st for the org, is 429 `PROBLEM_TYPES.rateLimited` (`problemJson.ts:25`) with title `Too many pending uploads`. The detail does not name other files. The lock makes the two concurrent creates that both see 19 into one success and one 429.

Presign runs after the transaction commits. If presign throws, the new row is deactivated (status stays pending) and the API returns 500. A deactivated row does not count, and `DOCUMENT_CREATED` is written only after a credential was issued. Details add `uploadIssued: true` and `expiresInSeconds`.

### D7. Agent tools

Request upload is `create_iwms_record` with resource `document`, not a new tool name. `CREATE_IWMS_RESOURCES` gains `document` (`iwmsWriteCatalog.ts:30-39`). The catalog create route is `POST /api/documents` with `createDocumentRequestSchema`. `orgSlug` is already on the tool. The input is the card’s list: `hostType`, `hostSlug`, `documentType`, `title`, `fileName`, `contentType`, `byteSize`, optional `notes`.

`runIwmsWrite` today redacts a successful body as a flat record (`iwmsWriteTool.ts:236-244`). A create body is `{ document, upload }`. New `documentToolResult.ts`:

- redact `document` with the existing document removal node so `id` and `orgId` still drop
- leave `upload` on the value returned to the agent
- pass `idempotency.store` a copy with `upload` removed

A replay returns the redacted document and no credential. The tool description says a failed upload is a new create with a new idempotency key.

Confirm is a new write tool `confirm_document` in its own file. Input: `orgSlug`, `slug`, optional `idempotencyKey`. It composes `POST /api/documents/<slug>/confirm` with an empty JSON body. `writes: true`, so the existing `chargeMcpWrite` path charges the write minute bucket and the day bucket (`mcpDeactivatePost.ts:27`). The per-user minute bucket is the existing `chargeMcpPost` (`assistantMcp.ts:605`). No new limiter.

Download is a new read tool `get_document_download_url`. Input: `orgSlug`, `slug`. It composes `GET /api/documents/<slug>/download-url`. `writes` is unset, so only `chargeMcpPost` runs. The route returns the existing `DownloadUrlResponse`. File bytes never enter `composeRequest`.

Allowlist, matching R14:

- Write list gains `{ POST /api/documents, slug: false }` and `{ POST /api/documents, slug: true, suffix: 'confirm' }`.
- `suffix` widens from `'members'` to `'members' | 'confirm'` (`assistantBearerWriteRoutes.ts:12`).
- `/api/documents/:slug/confirm` comes off `ASSISTANT_NEVER_AGENT_ROUTES`. `/api/documents/:slug/content` stays (`:64-65`).
- `catalogWriteRoutes` emits the two new routes and the equality test still passes.
- Read matcher gains one composed-only rule: `GET /api/documents/<slug>/download-url`, three segments, the same 1–24 alphanumeric slug, no trailing slash, no extra segment, no direct Bearer form.

`GET /api/documents/:slug/content` stays unmatched by every read rule. Removing it from the never-agent list would not admit it. The list still keeps it.

Download route `GET /api/documents/:slug/download-url`:

- Same scope, feature, and nonclinical checks as content.
- Pending, missing, and deactivated are 404. Content’s non-stored response stays 409 (`documentController.ts:149-157`). The agent route does not reuse that 409. That split is what AC11 states. Question 1 is the write-gate half, not this 404.
- Stored row: HEAD the pinned version, or the latest when the version id is null. Size mismatch is the 409 in D5.
- Presign a GET with `VersionId` when pinned, `ResponseContentDisposition` from `contentDisposition('attachment', canonicalName)`, and `ResponseContentType` from the allowlisted row type, otherwise `application/octet-stream`. Those three parameters are part of the signed command. TTL is D2.
- Audit `DOCUMENT_CONTENT_READ` at mint time with `delivery: 'presigned_link'`, `versionId`, and `byteSize`. The web stream uses `delivery: 'stream'` and the same extra fields.

The route is agent-only. `packages/api-client` does not gain a download-url method. The web keeps using `documents.content`.

### D8. Web content headers

On `/content` only, add `Content-Security-Policy: sandbox; default-src 'none'` and `Cross-Origin-Resource-Policy: same-site`. Keep `nosniff` and `no-store`. Do not turn helmet CSP back on for the API.

If the row’s content type is empty or not in `DOCUMENT_CONTENT_TYPES`, the response is `application/octet-stream` and `attachment`. The S3 object’s content type is not a fallback (`documentController.ts:472-473`). Inline remains available only for PDF, JPEG, and PNG, which `parseDispositionQuery` already enforces (`:117-126`). Agent links are always attachment.

`DocumentRowActions` does not change. The upload hook is the only web behavior change, plus the error already thrown when confirm returns 409.

### D9. Reaper

Question 3’s proposal:

A new command `node dist/jobs/document-reaper/run.js`, scheduled `rate(1 hour)`, module `ecs_scheduled_precompute`, copied from `infra/envs/prod/marketing_grant_purge.tf` and the test twin. Wired in test and prod. Dev has the documents bucket and no ECS (`infra/envs/dev` has no task definition), so dev gets the role from the module and no schedule.

The task role is new, `quiver-<env>-documents-reaper`, rendered from `docs/iam/documents-reaper-role.policy.json` the same way the API policy is rendered. Actions on the proposal:

- `s3:ListBucketVersions` on the bucket ARN
- `s3:DeleteObjectVersion` on the bucket’s objects
- `kms:Decrypt` with `kms:ViaService` for S3, on the central CMK placeholder, only if question 4 stands

No `GetObject`, no `PutObject`, no `DeleteObject`, no `ListBucket`. The API policy gains `s3:GetObjectVersion` on document objects only. It does not gain `DeleteObjectVersion`, `ListBucketVersions`, or `AssumeRole`. `docs/iam/README.md` gains a row for the new file and adds `GetObjectVersion` to the API documents row. The README today says `GetObject` covers HEAD (`docs/iam/README.md:26`); the versioned HEAD, ranged GET, and presigned GET need `GetObjectVersion` as well.

The job, in `apps/api/src/services/documents/documentReaper.ts`:

- Reads platform setting `documents.reaper_enabled` (boolean, catalog default true). A missing row uses the catalog default. When false, it logs `{ event: 'document_reaper', outcome: 'paused' }` and exits. That is the pause in the runbook.
- Pending rows older than 24 hours with `deactivated_at` null: delete every version and every delete marker of that row’s key, then set `deactivated_at`. Status stays `pending`. The row is not hard-deleted.
- Stray versions: `confirmed_at` older than 1 hour, `version_swept_at` null, `storage_version_id` not null. Delete every other version and delete marker once, then set `version_swept_at`. A null version id is never selected.
- Each success writes `DOCUMENT_REAPED` through `recordAuditEvent` with no HTTP request (`recordAuditEvent.ts:37-39`). `resourceId` is the document id. Details are `reason` (`pending_expired` or `stray_version`) and `versionsRemoved`. `actorUserId` is null. `actorOrgId` is the document’s org. No storage key, no URL.
- A list or delete failure logs the document slug and the error name, does not set the sweep marker or `deactivated_at`, and retries next hour.

Soft-deleted stored documents keep every version under the existing keep-forever lifecycle. The reaper’s stray sweep may remove versions other than the pinned one. It does not remove the pinned version. The storage doc’s “hard purge of deactivated docs is later” stays true for the retained object.

### D10. CORS

Browser S3 calls after this change are the multipart POST only. Download and view use `/content` (`useDocuments.ts:192-224`). No web caller GETs, PUTs, or HEADs the bucket. CORS `allowed_methods` becomes `["POST"]`. PUT, GET, and HEAD drop in that same bucket change. That is the R9 drop and the BH167R-17 check, done against this tree.

PUT URLs issued before the deploy expire within the TTL (at most 900 seconds). Their pending rows are reaped at 24 hours. The agent path does not use CORS.

### D11. No second feature flag

`platform.assistant_mcp_write` defaults to false (`platformSettingsCatalog.ts:269-278`). Request and confirm are write tools, so they stay hidden and refused while that setting is off. The download tool is a read and follows `platform.assistant_mcp`, which also defaults to off. This change does not turn either setting on.

The web POST switch is not behind a second flag. A flag that kept the unbounded PUT would leave the post-confirm overwrite in place, which fails the locked R9 and R18. The test that existing agent writes stay off is the one that matters: with assistant writes off, `confirm_document` and `create_iwms_record` for `document` are refused, and a session `POST /api/documents` still returns `upload`.

### D12. Logging

No response-body logger was found on the API. MCP write failures log `{ event, mcpCallId }` only (`iwmsWriteTool.ts:131-132`). AC13 still greps captured logs, audit rows, and problem bodies for `X-Amz-Signature`, `X-Amz-Credential`, `X-Amz-Security-Token`, and `Policy`. The upload and download credentials are returned to the caller and then dropped. They are not written to `details`.

## Deploy order

1. Expand migration. Old code ignores the new columns.
2. Image that contains the reaper and the backfill command, with the API still on the old create response, is not a separate release. The web assets that understand both `upload` and `uploadUrl` deploy first.
3. IAM: API role gains `GetObjectVersion`. Reaper role is created. Schedule stays off until the image that contains the command is the pinned image.
4. API and CORS together. API returns `upload` only. CORS is POST only. A new web against the old API still PUTs. An old web against the new API cannot upload until its assets update; that window is the release, and failed creates that did get a row are reaped.
5. Enable the hourly schedule. It is safe before the backfill: the sweep skips null version ids, and pending reap does not need a version id.
6. Run the backfill. Rows it pins start using the pinned download. Mismatches stay on the legacy path and are listed for Mark.

If the migration lands and the app does not, behavior is unchanged. If the API lands without `GetObjectVersion`, a versioned HEAD fails closed, the row stays pending, and the reaper can still deactivate it after 24 hours. If the schedule is enabled before the image contains the command, that task fails and the next hour retries; pending rows are not deactivated by a failed start.

## Docs

Update the source files, then `pnpm updocs`. Do not hand-edit `apps/api/content/operator-docs/`.

- `docs/operational-documents-storage.md`: POST instead of PUT, CORS methods, `GetObjectVersion`, the reaper role, what the reaper deletes, how to read `DOCUMENT_REAPED`, and how to pause with `documents.reaper_enabled`. Keep the keep-forever line for stored documents. Do not copy account ids or bucket names into new sentences; the existing table stays as it is.
- `docs/assistant-mcp-architecture.md` and `docs/assistant-mcp-operations.md`: document create and confirm, the download-url tool, and the sentence that file bytes stay off MCP. Content stays never-agent. The architecture file’s host table is left as it is.
- `docs/iam/README.md`: the new policy file and `GetObjectVersion`.
- Manifest entries already exist (`apps/api/src/operatorDocs/manifest.ts:83-91`, `:179-181`).

## Tests

Every row goes through the router, the MCP tool, or the reaper command. S3 is the mocked boundary, except AC5 and the live half of AC21. Reverting the listed change turns the row red. New files are at 90% lines and branches. The five magic-byte literals live in the tests as spec data.

| Id | Entry | Red when |
| --- | --- | --- |
| QVR-167-AC5 | `apps/api/scripts/documentPresignSmoke.ts` against the test bucket, plus a mocked create test | S3 accepts a body whose length or type differs, or the create JSON still has `uploadUrl` |
| QVR-167-AC6 | `POST /api/documents` | `report.html` as PDF, `report.exe`, or `report.pdf.exe` returns 201 |
| QVR-167-AC7 | `confirm_document` after a mocked POST-sized HEAD | status is not `stored`, or `storage_version_id` is null |
| QVR-167-AC8 | one denial each for request and confirm: writes setting off, read-only grant, missing `quiver/api.write`, non-member `orgSlug`, missing feature, missing host feature, nonclinical denial, cross-org write denial. Download: the read gates and the non-member `orgSlug` | the call succeeds |
| QVR-167-AC9 | `POST /:slug/confirm` | a different user, a different grant, an agent on a session upload, or a session on an agent upload returns anything but 404, or two concurrent confirms write two `DOCUMENT_CONFIRMED` rows |
| QVR-167-AC10 | those routes under an assistant token | an audit row lacks `grantSlug` or contains a URL, a signature, or a policy |
| QVR-167-AC11 | `get_document_download_url` and the route | a read grant is denied, a pending slug is not 404, the signed command lacks `VersionId` or the attachment disposition or the allowlisted type, TTL is over 300, or a tool composes `/content` |
| QVR-167-AC12 | `documentReaper.ts` with a mocked S3 client | a pending row older than 24h keeps a version, the row is hard-deleted, `confirmed_at` is ignored in favor of `updated_at`, or a null version id loses a version |
| QVR-167-AC13 | create, confirm, and download-url with a log spy | a log, audit row, or problem body contains `X-Amz-Signature` or `Policy` |
| QVR-167-AC14 | confirm, one fixture per type | a wrong prefix returns 201, or a matching prefix returns 409 |
| QVR-167-AC15 | content and download-url after a second version exists | either path reads the second version, or a short pinned object is sent |
| QVR-167-AC16 | `GET /:slug/content` | the sandbox CSP or CORP header is missing, HTML bytes are served as `text/html`, or an empty row type uses the S3 type |
| QVR-167-AC17 | `isAssistantBearerReadRoute` and `isAssistantBearerWriteRoute` | the composed download-url GET is denied, any method on `/content` is allowed, confirm is allowed as a direct Bearer call, or an extra segment is allowed |
| QVR-167-AC18 | boot getter, and create | TTL 901 starts the process, the 21st active pending create returns 201, or a reaped row still counts |
| QVR-167-AC19 | content, download-url, reaper, backfill | a null version id is 409, the sweep deletes one of its versions, or a matching HEAD leaves the id null |
| QVR-167-AC20 | content and download-url for one row whose stored name contains a backslash and a control character | the two filenames differ |
| QVR-167-AC21 | policy JSON test beside `fileRelayTaskPolicies.test.ts`, plus the AC5 smoke | the API policy lacks `s3:GetObjectVersion` or contains `DeleteObjectVersion` or `ListBucketVersions`, or the smoke’s versioned HEAD, ranged GET, or presigned GET is not 200 |

The existing test named `GET /:slug/download-url is gone` (`documentController.test.ts:593-601`) is replaced by AC11. AC5’s smoke output attached to the implementation pull request is status codes only.

QVR-99 is the known Archimedes smoke flake. This change does not edit that test.

## Accepted risk

Copied from the locked card, not re-decided here. Mark, 13 Nov 2026, 9:40 PM CT: scanning is a separate low-priority card, QVR-172. Mark, 13 Nov 2026, 9:38 PM CT: agents get upload and download; these files are non-PHI operational documents. Mark, 13 Nov 2026, 10:00 PM CT (`289430e0`): a download link can be reused for up to 5 minutes.

Until QVR-172, web and agent uploads and downloads are unscanned, same as the web today. Compensating controls in this plan are the exact POST length and type (D1), the extension map (D3), the leading-byte check (D4), the version pin (D5), attachment download headers (D8), confirm bound to the uploader and grant (D4), and the reaper (D9).

Question 5 is the remaining hole: the S3 GetObject that spends the link is not in the app audit, and this repo cannot see the org trail.

## Left to a human

The card contains no step marked `Human step:`. None are skipped.

The AC5 and AC21 smoke runs in the test environment before the implementation merge and attaches status codes to that pull request. That is implementation evidence, not a skipped step. Developer Identity Center grants stay out of band, as `docs/operational-documents-storage.md` already says, and this plan does not change them.
