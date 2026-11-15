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
  - id: sanitize-map
    content: Draft sanitize map version 12 classifies the five new document columns; the signature stays unsigned
    status: pending
  - id: docs-tests
    content: Operator docs via pnpm updocs, AC5–AC21 tests, byte round trip, rate charges, real-S3 smoke status codes
    status: pending
isProject: false
---

# QVR-167: Agent document upload and download via presigned S3

Plan only. Implementation is a later run, after Bob, Blackhat, and LeBron clear this file. This launch names no rollup branch.

Base: master `e340f42aede111d5668c57256f379fdd579c3f4b`. Card `updatedAt`: `2026-11-15T18:18:24.714Z`. Mark ruled that the spec lives on the card: there is no `docs/research/QVR-167.md` and no research pull request. No plan file for this card existed on this SHA. Nothing in the card conflicts with a brief or a merged plan.

Malware scanning is out of scope. It lives on QVR-172. This plan records the card’s accepted-risk section and does not add a scanner, a scan status, or a back-scan.

Requirements verdicts Bob `64eece1b`, Blackhat `74b57104`, and LeBron `ea1919d8` are history. Their fold-ins are already the locked requirements R8–R24 and AC5–AC21. Plan review R1 combined verdict `3e157da0` and plan review R2 combined verdict `9974483b` are folded here. R2 is the final plan review.

No PHI, hostnames, account ids, or credential values in this file.

## Rulings from plan review R1

Combined verdict `3e157da0`. These are adopted. They are not still open.

- **Q1, accepted.** A read grant is enough for the download link. It uses the same gates as web `/content`, plus acting-org membership, the documents feature guard, the assistant setting (`platform.assistant_mcp`), and the per-user rate limit. Write gates apply to request and confirm only. An `orgSlug` the caller cannot act as is denied on all three. The card’s AC8 will be updated to match. Section: Agent tools.
- **Q2, changed.** The uploader and grant check runs before the stored short-circuit. A mismatch is always 404 with `DOCUMENT_CONFIRM_REJECTED` / `not_uploader`, whether the row is pending or stored. The short-circuit and the zero-row race apply only after the check passes. R2 removed the extra “grant row must still exist” lookup. Under `ON DELETE SET NULL`, an agent cannot confirm a pending upload whose grant is gone, and the uploader’s own web session can. Section: Confirm.
- **Q3, accepted.** The reaper is its own hourly scheduled task with a dedicated narrow role. It is not a work-queue job. The work queue runs on the API task role, which R24 forbids from deleting versions. ADR-0011 covers admin-save side effects, not this periodic cleanup. Section: Reaper and IAM.
- **Q4, changed.** The reaper role has no KMS permissions.
- **Q5, accepted as a gap.** There are no S3 data events in this repo. App audit records the link mint and does not record the later S3 fetch. That gap is QVR-173. This plan does not add a trail. Section: Audit and logging.
- **Q6, accepted.** The agent receives `upload` once. The stored idempotency replay omits it and does not mint a second credential.

## Open decision for Mark

**Backfill and the stray-version sweep.** The hourly sweep is already on when the backfill runs. If a backfilled legacy row receives `confirmed_at` and `storage_version_id` and is left with `version_swept_at` null, then about an hour later the sweep permanently deletes every object version of that key except the pinned one. Those older versions are kept forever today. That deletion cannot be undone.

LeBron recommends that backfilled legacy rows are never swept, so those older versions stay kept forever. Until this is ruled, the plan assumes that exclusion. The backfill writes `version_swept_at` when it pins a legacy row and deletes no versions. The sweep selects only rows whose `version_swept_at` is null, so a backfilled row is never selected.

A ruling the other way leaves `version_swept_at` null on those rows. The next hourly run after `confirmed_at` is an hour old then deletes every version except `storage_version_id`. New confirms from this release are still swept. Their `version_swept_at` stays null until that sweep. They are not the legacy set.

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

Order, for a pending row and for a stored row:

1. The gates already on confirm (`documentController.ts:323-353`).
2. Uploader and grant, before the stored short-circuit. `uploaded_by_user_id` must equal `principal.userId`. When `uploaded_via_grant_id` is set, `principal.authn` must be `assistant_bearer` and `grantId` must match. When the column is null, the caller must be a session of that user. There is no second check that the grant row still exists. The controller reads `principal.authn` (`apps/api/src/types/principal.ts:74-84`). It does not import the MCP helper. A mismatch is 404, audited `DOCUMENT_CONFIRM_REJECTED` / `not_uploader`, for a pending row and for a stored row. The HTTP problem body is the same object as a missing document: type `/problems/not-found`, title `Document not found`, status 404, and no detail. The audit row is where `not_uploader` lives. The response does not include the document JSON. The row is not modified.
3. Only after that check passes: a stored row returns unchanged (`documentController.ts:354-361`) and writes no second `DOCUMENT_CONFIRMED`.
4. A pending row then HEADs the object. Missing, size mismatch, or type mismatch stays 409, and writes `DOCUMENT_CONFIRM_REJECTED` with reason `missing`, `size`, or `type`. The problem detail stays the existing sentences. It does not include a URL, a policy, or a signature.
5. Ranged GET of the first 8 bytes of that same `VersionId`. A mismatch is 409, reason `leading_bytes`, row stays pending.
6. One conditional update: `UPDATE document SET status, byte_size, storage_version_id, etag, confirmed_at WHERE id = ? AND status = pending`. `save()` is not the flip. Zero rows, after the uploader check passed, means the other caller won: reload the stored row, return it, and do not write `DOCUMENT_CONFIRMED`.
7. The winner’s audit `DOCUMENT_CONFIRMED` adds `versionId` and `byteSize`.

`uploaded_via_grant_id` is set from `principal.authn.grantId` when the caller is an assistant token, and null for a session. The foreign key stays `ON DELETE SET NULL` (D13). Only the sanitizer hard-deletes grants, and that delete nulls the column. An agent then cannot confirm that pending upload: the column is null, the caller is not a session, and confirm returns the plain not-found 404 above. The row stays pending and the reaper deactivates it. The uploader’s own web session can confirm that same pending row, because a null column is the session rule. LeBron’s call on R2 keeps `SET NULL`. A different call would be an override of that.

### D5. Version pin and legacy rows

Migration `1745645100135` is the next number after `1745645100134` on this SHA. The implementation rechecks the newest file on master before naming it. One expand migration, nullable columns only:

- `uploaded_via_grant_id` int null, foreign key to `assistant_oauth_grant.id`, `ON DELETE SET NULL`
- `storage_version_id` varchar(1024) null
- `etag` varchar(255) null
- `confirmed_at` datetime(3) null
- `version_swept_at` datetime(3) null

No new index. The reaper’s filters are selective enough on this table without one. No drop, rename, or narrowing.

`headObject`, `getObjectBytes`, and the new ranged read take an optional version id. The HEAD result includes `VersionId` and `ETag`.

Downloads:

- A non-null `storage_version_id` is the only version read. Web stream and agent link both HEAD that version and refuse 409 when the size differs from stored `byteSize`. The refusal is audited `DOCUMENT_CONTENT_REJECTED` with reason `size`. No bytes are sent and no link is minted.
- A null `storage_version_id` reads the latest version, with the same size check and the R20 headers. The sweep does not touch that row or any of its versions.

The backfill is a one-shot command, `apps/api/src/jobs/document-version-backfill/run.ts`, not a SQL migration. It HEADs each stored row that has a null version id. When size and type match, it writes the version id, ETag, and `confirmed_at` only if `confirmed_at` is still null. Under the assumption in “Open decision for Mark”, it also sets `version_swept_at` and deletes no object versions. A mismatch is left null and the log line is the document slug plus `size`, `type`, or `missing`. No storage key and no URL. The locked R18 is the go for this backfill writing version ids. The log is not pasted to the pull request.

AC12 starts from a row that already has `version_swept_at`, so it would stay green if the backfill forgot the marker. A separate backfill test feeds a stored legacy row with a null version id and a matching HEAD, runs the backfill, and fails when the pinned row’s `version_swept_at` is still null. That is the test that would go red if the sweep were left able to delete every older version of a legacy document.

The sweep outcome for a legacy row that is not excluded is stated in that open decision: about an hour after the backfill, every older version is permanently deleted. The assumed path does not do that.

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
- Pending, missing, and deactivated are 404. Content’s non-stored response stays 409 (`documentController.ts:149-157`). The agent route does not reuse that 409. AC11 requires 404 for a pending row.
- Q1: the route does not require the assistant write setting, a `read_write` grant, or `quiver/api.write`. A read grant passes. The assistant setting `platform.assistant_mcp` must be on, the documents feature guard must pass, the caller must be a member of the acting org, and the per-user rate limit must allow the call.
- Stored row: HEAD the pinned version, or the latest when the version id is null. Size mismatch is the 409 in D5.
- Presign a GET with `VersionId` when pinned, `ResponseContentDisposition` from `contentDisposition('attachment', canonicalName)`, and `ResponseContentType` from the allowlisted row type, otherwise `application/octet-stream`. Those three parameters are part of the signed command. TTL is D2.
- Audit `DOCUMENT_CONTENT_READ` at mint time with `delivery: 'presigned_link'`, `versionId`, and `byteSize`. The web stream uses `delivery: 'stream'` and the same extra fields.

The route is agent-only. `packages/api-client` does not gain a download-url method. The web keeps using `documents.content`.

### D8. Web content headers

On `/content` only, add `Content-Security-Policy: sandbox; default-src 'none'` and `Cross-Origin-Resource-Policy: same-site`. Keep `nosniff` and `no-store`. Do not turn helmet CSP back on for the API.

If the row’s content type is empty or not in `DOCUMENT_CONTENT_TYPES`, the response is `application/octet-stream` and `attachment`. The S3 object’s content type is not a fallback (`documentController.ts:472-473`). Inline remains available only for PDF, JPEG, and PNG, which `parseDispositionQuery` already enforces (`:117-126`). Agent links are always attachment.

`DocumentRowActions` does not change. The upload hook is the only web behavior change, plus the error already thrown when confirm returns 409.

### D9. Reaper

Q3 is accepted. A new command `node dist/jobs/document-reaper/run.js`, scheduled `rate(1 hour)`, using the scheduled-task module `ecs_scheduled_precompute`. That is the same schedule shape as the marketing grant purge. It is not that purge’s task role. The purge’s task role is the API task role (`infra/envs/prod/marketing_grant_purge.tf:19`). The reaper has its own role because version delete is forbidden on the API task role (R24). Wired in test and prod. Dev has the documents bucket and no ECS (`infra/envs/dev` has no task definition), so dev gets the role from the module and no schedule.

The task role is `quiver-<env>-documents-reaper`, rendered from `docs/iam/documents-reaper-role.policy.json` the same way the API policy is rendered. Actions:

- `s3:ListBucketVersions` on the bucket ARN
- `s3:DeleteObjectVersion` on the bucket’s objects

No `GetObject`, no `PutObject`, no `DeleteObject`, no `ListBucket`, and no KMS action (Q4). The API policy gains `s3:GetObjectVersion` on document objects only. It does not gain `DeleteObjectVersion`, `ListBucketVersions`, or `AssumeRole`. `docs/iam/README.md` gains a row for the new file and adds `GetObjectVersion` to the API documents row. The README today says `GetObject` covers HEAD (`docs/iam/README.md:26`); the versioned HEAD, ranged GET, and presigned GET need `GetObjectVersion` as well.

IAM evidence in that README and in the reaper policy file also states two facts about the task, not only the S3 actions. The execution role is the existing ECS execution role (`marketing_grant_purge.tf:20`), which already injects the database secret. This change adds no secret. The task role trust allows only `ecs-tasks.amazonaws.com`, the service principal already used for ECS tasks (`infra/modules/ecs_service/iam.tf:1-10`). The API task role is not a principal on the reaper role.

The job, in `apps/api/src/services/documents/documentReaper.ts`:

- Reads platform setting `documents.reaper_enabled` (boolean, catalog default true). A missing row uses the catalog default. When false, it logs `{ event: 'document_reaper', outcome: 'paused' }` and exits. That is the pause in the runbook.
- Pending rows older than 24 hours with `deactivated_at` null: delete every version and every delete marker of that row’s key, then set `deactivated_at`. Status stays `pending`. The row is not hard-deleted.
- Stray versions: `confirmed_at` older than 1 hour, `version_swept_at` null, `storage_version_id` not null. Delete every other version and delete marker once, then set `version_swept_at`. A null version id is never selected. A backfilled legacy row whose `version_swept_at` was set by the backfill is never selected, so its older versions stay. That exclusion is the open decision above. A new confirm leaves `version_swept_at` null and is swept.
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

No response-body logger was found on the API. MCP write failures log `{ event, mcpCallId }` only (`iwmsWriteTool.ts:131-132`). AC13 greps captured logs, audit rows, problem bodies, and the stored `assistant_write_idempotency.result_json` for `X-Amz-Signature`, `X-Amz-Credential`, `X-Amz-Security-Token`, and `Policy`. The upload and download credentials are returned to the caller and then dropped. They are not written to `details` and not written to `result_json` (Q6).

## Deploy order

1. Expand migration. Old code ignores the new columns.
2. Image that contains the reaper and the backfill command, with the API still on the old create response, is not a separate release. The web assets that understand both `upload` and `uploadUrl` deploy first.
3. IAM: API role gains `GetObjectVersion`. Reaper role is created. Schedule stays off until the image that contains the command is the pinned image.
4. API and CORS together. API returns `upload` only. CORS is POST only. A new web against the old API still PUTs. An old web against the new API cannot upload until its assets update; that window is the release, and failed creates that did get a row are reaped.
5. Enable the hourly schedule. It is safe before the backfill: the sweep skips null version ids, and pending reap does not need a version id.
6. Run the backfill. Rows it pins start using the pinned download, and under the open decision those rows are marked swept so older versions stay. Mismatches stay on the legacy path. The slug-and-reason log is not pasted to the pull request.

If the migration lands and the app does not, behavior is unchanged. If the API lands without `GetObjectVersion`, a versioned HEAD fails closed, the row stays pending, and the reaper can still deactivate it after 24 hours. If the schedule is enabled before the image contains the command, that task fails and the next hour retries; pending rows are not deactivated by a failed start.

### D13. Sanitize map version 12

`document` is a phi table. Every new column has to be classified or the coverage gate refuses a pack. The current map is version 11 (`infra/ops/sanitize/classification-map.yaml:1`). Versions 10 and 11 are unsigned drafts. This change adds draft version 12 on top of version 11. It does not rewrite a signed hash in place. The implementation edits the map and adds the unsigned determination row. It does not sign that row.

The five new `document` columns, using the same fields as the existing document block (`classification-map.yaml:6035`):

| Column | action | semantic_role | identifies | notes |
| --- | --- | --- | --- | --- |
| `uploaded_via_grant_id` | `structural_remap` | `quiver_surrogate` | `staff_user` | Foreign key to `assistant_oauth_grant`, which is `delete_rows`. `ON DELETE SET NULL`. `remap_format: surrogate_int`. D1. |
| `storage_version_id` | `keep` | `operational_metadata` | `none` | S3 version id of the confirmed object. Not a person. D17. |
| `etag` | `keep` | `operational_metadata` | `none` | S3 ETag of the confirmed object. D17. |
| `confirmed_at` | `keep` | `operational_metadata` | `none` | Row bookkeeping stamp. D5b. |
| `version_swept_at` | `keep` | `operational_metadata` | `none` | Row bookkeeping stamp. D5b. |

`assistant_oauth_grant` is deleted as a table (`classification-map.yaml:1230`). A `RESTRICT` foreign key from `document` would make that delete fail while an agent upload still points at the grant. `ON DELETE SET NULL` lets the delete finish and nulls the column. The real-schema sanitize run is the proof (`sanitizeConnection.realSchema.integration.test.ts`, `SANITIZE_REAL_SCHEMA=1`). It inserts one document whose `uploaded_via_grant_id` references an `assistant_oauth_grant` row, runs the pack, and expects success, the grant row gone, and the document column null. A blocking foreign key turns that run red.

The signature of version 12 is a human step. The implementation leaves the new determination row unsigned, the same way versions 10 and 11 are unsigned. A prod-clone pack stays refused until that row is signed.

## Docs

Update the source files, then `pnpm updocs`. Do not hand-edit `apps/api/content/operator-docs/`.

- `docs/operational-documents-storage.md`: POST instead of PUT, CORS methods, `GetObjectVersion`, the reaper role, what the reaper deletes, how to read `DOCUMENT_REAPED`, and how to pause with `documents.reaper_enabled`. Keep the keep-forever line for stored documents. State that app audit records the link mint and does not record the S3 fetch until QVR-173 lands. Do not copy account ids or bucket names into new sentences; the existing table stays as it is.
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
| QVR-167-AC8 | one denial each for request and confirm: writes setting off, read-only grant, missing `quiver/api.write`, non-member `orgSlug`, missing feature, missing host feature, nonclinical denial, cross-org write denial. Download: assistant setting off, missing feature, nonclinical denial, missing host feature, non-member `orgSlug`. A read grant with writes off still receives a link | the denied call succeeds, or the read grant is denied a link |
| QVR-167-AC9 | `POST /:slug/confirm` | a different user, a different grant, an agent on a session upload, a session on an agent upload, an agent on a pending row whose grant id is null, or a different user on an already stored row returns anything but 404, that 404 body differs from a missing-slug 404 (`type` `/problems/not-found`, title `Document not found`, status 404, no detail), the stored JSON is returned, or two concurrent confirms by the uploader write two `DOCUMENT_CONFIRMED` rows. The uploader’s own session confirm of a null grant id still succeeds |
| QVR-167-AC10 | those routes under an assistant token | an audit row lacks `grantSlug` or contains a URL, a signature, or a policy |
| QVR-167-AC11 | `get_document_download_url` and the route, plus the test-bucket round trip in the AC5 script | a read grant is denied, a pending slug is not 404, the signed command lacks `VersionId` or the attachment disposition or the allowlisted type, an empty or unknown row type is signed as anything but `application/octet-stream`, TTL is over 300, a tool composes `/content`, or a fetched PDF or PNG/JPEG differs by any byte from the bytes that were uploaded |
| QVR-167-AC12 | `documentReaper.ts` with a mocked S3 client | a pending row older than 24h keeps a version, the row is hard-deleted, `confirmed_at` is ignored in favor of `updated_at`, a null version id loses a version, or a backfilled row with `version_swept_at` set loses a version |
| QVR-167-AC12-backfill | the backfill command, with a mocked HEAD | a legacy row is pinned (`storage_version_id` and `confirmed_at` set) and `version_swept_at` is still null |
| QVR-167-AC13 | create, confirm, and download-url with a log spy, and the stored idempotency row | a log, audit row, problem body, or `result_json` contains `X-Amz-Signature` or `Policy` |
| QVR-167-AC14 | confirm, one fixture per type | a wrong prefix succeeds, not 409, or a matching prefix returns 409 |
| QVR-167-AC15 | content and download-url after a second version exists | either path reads the second version, or a short pinned object is sent |
| QVR-167-AC16 | `GET /:slug/content` | the sandbox CSP or CORP header is missing, HTML bytes are served as `text/html`, or an empty row type uses the S3 type |
| QVR-167-AC17 | `isAssistantBearerReadRoute` and `isAssistantBearerWriteRoute` | the composed download-url GET is denied, any method on `/content` is allowed, confirm is allowed as a direct Bearer call, or an extra segment is allowed |
| QVR-167-AC18 | boot getter, and create | TTL 901 starts the process, the 21st active pending create returns 201, or a reaped row still counts |
| QVR-167-AC19 | content, download-url, reaper, backfill | a null version id is 409, the sweep deletes one of its versions, or a matching HEAD leaves the id null |
| QVR-167-AC20 | content and download-url for one row whose stored name contains a backslash and a control character | the two filenames differ |
| QVR-167-R21 | `POST /mcp` for `create_iwms_record` document, `confirm_document`, and `get_document_download_url` | request or confirm skips the write buckets or the per-user bucket, or download calls the write buckets or skips the per-user bucket |
| QVR-167-AC21 | policy JSON test beside `fileRelayTaskPolicies.test.ts`, plus the AC5 smoke | the API policy lacks `s3:GetObjectVersion` or contains `DeleteObjectVersion` or `ListBucketVersions`, the reaper policy contains a KMS action, the reaper trust allows any principal other than `ecs-tasks.amazonaws.com`, the evidence omits the existing execution-role database secret, or the smoke’s versioned HEAD, ranged GET, or presigned GET is not 200 |
| QVR-167-SAN | `sanitizeConnection.realSchema.integration.test.ts` | the pack fails while a document row references an assistant grant, or the grant row remains, or `uploaded_via_grant_id` is not null afterward |

The existing test named `GET /:slug/download-url is gone` (`documentController.test.ts:593-601`) is replaced by AC11. The AC5 script also uploads one PDF and one PNG or JPEG to the test bucket, fetches each through the pinned link, and fails if any byte differs. Its output is status codes and whether the bytes were equal. It logs no URL and no byte stream.

QVR-167-R21 enters through the router’s existing charges (`assistantMcp.ts:605` for the per-user bucket, `:635-645` for the write buckets). Request and confirm are `writes: true`, so both buckets are charged. Download leaves `writes` unset, so only the per-user bucket is charged.

QVR-99 is the known Archimedes smoke flake. This change does not edit that test.

## Accepted risk

Copied from the locked card, not re-decided here. Mark, 13 Nov 2026, 9:40 PM CT: scanning is a separate low-priority card, QVR-172. Mark, 13 Nov 2026, 9:38 PM CT: agents get upload and download; these files are non-PHI operational documents. Mark, 13 Nov 2026, 10:00 PM CT (`289430e0`): a download link can be reused for up to 5 minutes.

Until QVR-172, web and agent uploads and downloads are unscanned, same as the web today. Compensating controls in this plan are the exact POST length and type (D1), the extension map (D3), the leading-byte check (D4), the version pin (D5), attachment download headers (D8), confirm bound to the uploader and grant (D4), and the reaper (D9).

Q5 is an evidence gap, named QVR-173, not a claim that the app audit covers the fetch. App audit records the link mint (`DOCUMENT_CONTENT_READ` with `delivery: presigned_link`, the version id, and the byte size) and the web stream. It does not record the later S3 GetObject that uses the link, and it will not until QVR-173 lands. This repo has no CloudTrail event selector and no `aws_cloudtrail` resource. `infra/modules/security_baseline/README.md:20` says the org trail is already org-managed and a per-account trail would duplicate it. GuardDuty in that module scans EBS, and its S3 data-event toggle is not set by any env. This plan does not add a trail. `docs/operational-documents-storage.md` says the same mint-versus-fetch gap and names QVR-173.

## Left to a human

Human step: Sign draft sanitize map version 12 in `infra/ops/sanitize/expert-determination.yaml`. The implementation leaves that row unsigned. A prod-clone pack stays refused until the signature is on that row.

The card itself contains no step marked `Human step:`. The AC5, AC11, and AC21 smoke runs in the test environment before the implementation merge and attaches status codes, and the byte-equality result, to that pull request. That is implementation evidence, not a skipped step. Developer Identity Center grants stay out of band, as `docs/operational-documents-storage.md` already says, and this plan does not change them. The backfill-and-sweep choice is an open decision, not a skipped step.
