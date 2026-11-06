---
name: QVR-127 IWMS documents
overview: "Plan for QVR-127 on the rollup branch: document metadata update and two-step deactivate on the existing IWMS tools, only after QVR-35's host-org write check is on this rollup. No new branch, no second token system, and no agent upload or download."
todos: []
isProject: false
---

# QVR-127 document metadata update and deactivate

This file is the plan. It lives at `.cursor/plans/qvr-127_iwms_documents.plan.md` on `feat/agent-operable-quiver`. Leave it uncommitted. Do not open a card branch. Only Mark merges the rollup to `master`.

Inspected base: `feat/agent-operable-quiver` at `a45a18deecff86cd009cdfab11701d1cddf708b8` (`a45a18de`, "QVR-126: expect preview on every tools list"), in sync with `origin/feat/agent-operable-quiver`. Staging rollup: [PR 87](https://github.com/arrow-audiology/quiver/pull/87).

Card: [QVR-127](https://linear.app/arrow-audiology/issue/QVR-127/agent-iwms-tools-55-document-metadata-update-and-deactivate). The card is the spec. Requirements ruling: LeBron combined OK WITH FOLD-INS, comment `cd5de872` (2026-11-06), folding Bob `884f44b8`, Blackhat `da169c7a`, and Thomas's F8a note `a7adbbd2`.

No PHI, hostnames, ARNs, account IDs, or secrets in the plan, commits, or fixtures.

## Dependency evidence

**QVR-126 is on this rollup.** Reuse it. Do not wait for its master merge and do not create another token system. Present on this SHA: [assistantDeactivateToken.ts](apps/api/src/services/assistant/assistantDeactivateToken.ts), migration `1745645100125-AssistantDeactivateToken`, [previewIwmsDeactivationTool.ts](apps/api/src/mcp/previewIwmsDeactivationTool.ts), [deactivateIwmsRecordTool.ts](apps/api/src/mcp/deactivateIwmsRecordTool.ts), and [mcpDeactivatePost.ts](apps/api/src/mcp/mcpDeactivatePost.ts).

**QVR-35 is not present. It is a hard build gate.** Linear still shows QVR-35 as Committed. The code is the evidence:

- [documentController.ts](apps/api/src/controllers/documentController.ts) `create`, `confirm`, `update`, and `remove` call `assertEffectiveOrgWriteAccess` only (lines 200, 320, 477, 540 on this SHA).
- That helper, [opsScopeWriteTarget.ts](apps/api/src/services/operational/opsScopeWriteTarget.ts) `assertEffectiveOrgWriteAccess`, returns immediately when `effectiveOrgId === orgId`. It closes the QVR-125 `X-Org-Context` switch. It does not close a write whose host org differs from the effective org.
- `assertCrossOrgWriteAccess` in the same file is still unexported and is not called from the document controller. `resolveOpsWriteTarget` is not imported there.
- [findDocumentInOpsScope](apps/api/src/services/iwmsReads/documents.ts) loads `Document` by slug with `orgId IN resolveOpsScopeOrgIds(effectiveOrgId)`. With no `X-Org-Context`, a network session's effective org is the home org, so a member-practice document is still found and then updated or soft-deleted.
- [opsXOrgContextWrite.api.integration.test.ts](apps/api/src/__tests__/opsScope/opsXOrgContextWrite.api.integration.test.ts) does not mention documents.

Do not add `document` to the write catalog, the allowlist, or the deactivate enum while that host-org gap remains. QVR-127 does not absorb QVR-35. The card's dependency is all four handlers (`create`, `confirm`, `update`, `remove`), not only the two routes this card composes. Keep `assertEffectiveOrgWriteAccess` when the host-org check lands. They close different paths.

**LeBron's planning calls (Mark may override).** Q1: no agent uploads. Q2: agents may deactivate documents with the existing two-step token, because deactivation is a soft delete and the stored file is kept. Download stays blocked.

```mermaid
flowchart TD
  gate[HostOrgWriteCheck]
  gate -->|absent| stopNode[No document allowlist entries]
  gate -->|present on all four handlers| extend[Extend existing tools]
  extend --> patchNode[PATCH documents slug]
  extend --> deleteNode[DELETE documents slug]
```

## Design decisions

### D1. Extend the existing tools

No new tool and no document toolkit. [tools.ts](apps/api/src/mcp/tools.ts) already registers `update_iwms_record`, `preview_iwms_deactivation`, and `deactivate_iwms_record`.

Append `document` to `UPDATE_IWMS_RESOURCES` after `operating_unit_members`, and to `DEACTIVATE_IWMS_RESOURCES` after `ops_license`, in [iwmsWriteCatalog.ts](apps/api/src/mcp/iwmsWriteCatalog.ts). Do not add it to `CREATE_IWMS_RESOURCES`.

`IWMS_WRITES.document`:

- `update`: `patchAt('/api/documents', patchDocumentRequestSchema)` from [packages/types/src/schemas/document.ts](packages/types/src/schemas/document.ts).
- `deactivate`: `deleteAt('/api/documents')`.
- no `create`.

`catalogWriteRoutes()` then emits `PATCH /api/documents` (slug) and `DELETE /api/documents` (slug). Copy those two entries, in that order, onto [ASSISTANT_BEARER_WRITE_ROUTES](apps/api/src/mcp/assistantBearerWriteRoutes.ts) after the ops-license `DELETE`. The catalog-equality test stays the lock.

[updateIwmsRecordTool.ts](apps/api/src/mcp/updateIwmsRecordTool.ts) already parses `data` with the catalog schema and composes through [runIwmsWrite](apps/api/src/mcp/iwmsWriteTool.ts). Document update uses that path. Slug stays required. No parallel permission check and no direct `Document` mutation in the tool.

### D2. Metadata only, route schema, existing untrusted-text rule

`patchDocumentRequestSchema` is `.strict()` and accepts only `documentType`, `title`, and `notes`, with at least one field. `title` is trim, 1–255. `notes` is a string of at most 10000 characters, or null. `documentType` is the existing document-type key check.

`readRouteData` rejects `hostType`, `hostSlug`, `fileName`, `contentType`, `byteSize`, and any other key before compose. The route parses the same schema again. The 16 KB `data` cap in `guardIwmsWriteInput` still applies.

QVR-123 does not strip control characters from IWMS notes. Its rule for comparable strings is the route schema's length and trim, plus the tool copy that stored title and notes are untrusted tenant data, not instructions. Reuse both. Do not add a new sanitizer. See the mismatch list if a reviewer expected a character filter.

### D3. Preview and deactivate reuse QVR-126

Document has no dependents. [previewIwmsDeactivationTool.ts](apps/api/src/mcp/previewIwmsDeactivationTool.ts) already skips counts unless the resource is `location_tag`, `vendor`, or `contact`. [deactivateIwmsRecordTool.ts](apps/api/src/mcp/deactivateIwmsRecordTool.ts) `blockedAfterClaim` returns false for every other resource. Do not add a document-specific branch.

Preview composes `GET /api/documents/:slug` through `iwmsGetPath`. `document` is already an `IwmsListResource` in [iwmsRecordCatalog.ts](apps/api/src/mcp/iwmsRecordCatalog.ts) (`listPath: '/api/documents'`, `slugSegment: 'documents'`). Widen the `iwmsGetPath` argument only if TypeScript requires it. `getDocument` returns `updatedAt` from `documentToResponse` as `Date.toISOString()`.

Token rules stay in the existing store:

- Five minutes (`DEACTIVATE_TOKEN_TTL_MS = 300_000`), single use.
- Bound to user, grant, resource, slug, and `updatedAt`.
- Read-only grant: `WRITE_REFUSED` ("This connection cannot make changes.") before `claim`.
- `issue` and `claim` refuse a missing or non-positive grant id.
- Atomic claim. Drift, expiry, reuse, and mismatch spend the token, charge the hour bucket, and do not compose `DELETE` or charge the R8 write buckets.
- One `deactivate_iwms_record` per `POST /mcp` via `deactivatePostDecision`.
- `deferWriteCharge: true` stays on the tool. Hour slot when the call reaches claim. R8 only when `DELETE` is composed.
- No `confirm: true`. The input remains `{ resource, slug, confirmToken }`.

A portfolio user who can read a member document may receive a preview token. That is a read. The composed `DELETE` must then 403 once QVR-35 is present. Do not teach preview to apply a write rule the controller owns.

**Soft delete.** [documentController.ts](apps/api/src/controllers/documentController.ts) `remove` sets `deactivatedAt` and writes `DOCUMENT_DELETED`. It does not call storage. [DocumentStorageService](apps/api/src/services/documents/DocumentStorageService.ts) has `presignPut`, `presignGet`, `headObject`, and `getObjectBytes`, and no delete. The event name says deleted. The stored file and `storage_key` stay.

### D4. No practiceSlug and no X-Org-Context on the tools

Write and deactivate schemas are `.strict()` and have no `practiceSlug`. [composedWrite.ts](apps/api/src/mcp/composedWrite.ts) never sends `X-Org-Context`. A root `practiceSlug` is `invalid`, claims nothing, and writes no `assistant.mcp` row. Do not add either field to satisfy AC2. The controller test for the header path is in the mismatch section.

### D5. Audit

Reuse `runIwmsWrite`. Order on success: `assistant.mcp` attempt (fail closed: no compose if the attempt insert fails), then the controller's `DOCUMENT_UPDATED` or `DOCUMENT_DELETED`, then `assistant.mcp` result. Attempt and result are written by [toolAuditLog](apps/api/src/mcp/mcpDeactivatePost.ts) on the outer `POST /mcp`. The entity row is written on the composed request.

Existing attribution, [assistantAuditAttribution](apps/api/src/services/audit/AuditLogWriter.ts): `details.assistant` is `{ via, grantSlug, oauthClientId, mcpCallId }` when the principal method is `assistant_bearer`. Composed requests set `via` to `mcp` in [assistantBearer.ts](apps/api/src/middleware/assistantBearer.ts). Do not invent `via: 'assistant'`. The operations doc already states this contract.

### D6. Closed routes

Only the new `PATCH` and `DELETE` gain composed write access. `isAssistantBearerWriteRoute` is false when `composed` is false, before the method match. Direct Bearer non-GET stays the early 401 in `assistantBearer`.

These stay off the write allowlist:

- `POST /api/documents`
- `POST /api/documents/:slug/confirm`
- `GET /api/documents/:slug/content`

`matchesRoute` with `slug: true` requires the remainder to be one 1–24 character slug, so `.../confirm` does not match the document `PATCH` or `DELETE`. Content has a third segment, so [isComposedIwmsSlugKey](apps/api/src/mcp/assistantBearerRoutes.ts) does not match it. [ASSISTANT_NEVER_AGENT_ROUTES](apps/api/src/mcp/assistantBearerWriteRoutes.ts) stays as it is, including `/api/external-credentials`. Staff documents are not built.

## Migration

No migration. `assistant_deactivate_token.resource` is `varchar(32)`. `document` fits. There is no check constraint and no enum. [Document](apps/api/src/entities/Document.ts) is table `document`, unique `slug`, `updated_at` datetime(3). Add `document: 'document'` to `RECORD_TABLE` in [assistantDeactivateToken.ts](apps/api/src/services/assistant/assistantDeactivateToken.ts). Both the memory store and `readLiveUpdatedAt` use that map. Without the entry, a document claim treats the live row as missing and returns drift.

## Files

Modify:

- [iwmsWriteCatalog.ts](apps/api/src/mcp/iwmsWriteCatalog.ts) — resource enums, catalog entry, route emission.
- [assistantBearerWriteRoutes.ts](apps/api/src/mcp/assistantBearerWriteRoutes.ts) — the two allowlist rows.
- [iwmsWriteCopy.ts](apps/api/src/mcp/iwmsWriteCopy.ts) — `document: documentType, title, notes` and the untrusted-tenant sentence.
- [iwmsDeactivateCopy.ts](apps/api/src/mcp/iwmsDeactivateCopy.ts) — document is in preview and deactivate; no dependents; `DOCUMENT_DELETED` keeps the file; confirmation still says to preview again.
- [assistantDeactivateToken.ts](apps/api/src/services/assistant/assistantDeactivateToken.ts) — `RECORD_TABLE` entry.
- [docs/assistant-mcp-architecture.md](docs/assistant-mcp-architecture.md) and [docs/assistant-mcp-operations.md](docs/assistant-mcp-operations.md) — metadata update, two-step deactivate, file retention, no upload or download, and the QVR-35 dependency. Exclusion reasons point at the card (byte brokering, malware scanning, bulk export), not only [docs/operational-documents-storage.md](docs/operational-documents-storage.md).
- Existing unit tests listed below. [mcpInputSchema.test.ts](apps/api/src/mcp/__tests__/mcpInputSchema.test.ts) asserts the exact enums.

Create:

- [tests/integration/assistant/assistantIwmsDocuments.test.ts](tests/integration/assistant/assistantIwmsDocuments.test.ts) — MCP parity, exclusions, retention, audit. `tests/integration/**/*.test.ts` is already in the integration include.
- A controller integration test for the QVR-35 matrix on document `PATCH` and `DELETE`, in the documents or ops-scope integration suite. This is the practice-switching coverage. It is not an MCP schema change. It stays red until QVR-35 lands, and it is the gate's proof.

Do not create a new assistant source file. [assistantCoverageFiles.ts](apps/api/scripts/assistantCoverageFiles.ts) already lists the files this card edits. If a new assistant source file appears anyway, add it there and add any new `apps/api/src/mcp/__tests__` file to the `assistantTests` array in [vitest.integration.config.ts](apps/api/vitest.integration.config.ts). Service tests under `services/assistant/__tests__/` are already globbed.

Leave [docs/operational-documents-storage.md](docs/operational-documents-storage.md) as the storage description. Do not move the agent exclusion rationale into it. Do not edit sanitize determination rows or hashes.

## Implementation sequence

1. **Gate.** Re-read `create`, `confirm`, `update`, and `remove`. Proceed only when each one, on a host org different from `effectiveOrgId`, uses the shared write edge (`full` for portfolio and holding, any grant for Support Service, 403 `/problems/cross-org-denied`) and `assertEffectiveOrgWriteAccess` is still called for a switched effective org. Own-org writes stay unchanged. If the check is absent, stop. Do not add allowlist entries.
2. **Catalog and allowlist.** D1. Run the catalog-equality test and the schema enum test.
3. **Token map.** D3 migration note. One unit test that a `document` claim reads `document.updated_at`.
4. **Copy.** D2 and the deactivate sentences. No new tool registration.
5. **Tests.** Named plan below. Write the controller matrix so it fails while the gate is open, and do not land the MCP allowlist in the same commit as a green agent write against a member document.
6. **Docs and coverage.** Edit the two assistant docs, run `pnpm updocs` (they are on the operator-docs manifest), and keep the per-file 90% branch floor. No sanitize-hash edits.

## Named tests and AC traceability

- **AC1 parity.** `assistantIwmsDocuments.test.ts` `updates title, type, and notes to the same row as a web session` and `deactivates to the same row as a web session`. Compare stored `document_type`, `title`, `notes`, and `deactivated_at`. Tool path is `update_iwms_record` / preview plus `deactivate_iwms_record`. Web path is session `PATCH` and `DELETE` on `/api/documents/:slug`.
- **AC2 path (a), no header.** `assistantIwmsDocuments.test.ts` `denies a portfolio org_user read edge on composed PATCH and DELETE with no X-Org-Context`. Expect 403 `/problems/cross-org-denied`. The document is loaded by slug across ops scope. This is F8a. It cannot pass until the gate is closed. Also `allows a portfolio admin`, `allows Support Service`, and `leaves an own-org write unchanged`, all with no header and no `practiceSlug`.
- **AC2 path (b), effective org.** Controller integration, not the MCP schema: `denies a read edge when X-Org-Context is the member practice`, plus admin, Support Service, and own-org, for both `PATCH` and `DELETE`. This is the test proposed for review in place of adding `practiceSlug` to the tools. `opsXOrgContextWrite` does not cover documents today.
- **AC3 exclusions.** Extend [assistantBearerWriteRoutes.test.ts](apps/api/src/mcp/__tests__/assistantBearerWriteRoutes.test.ts) and add `assistantIwmsDocuments.test.ts` `write-scope token cannot confirm, upload, or download`. `POST /api/documents`, `POST /api/documents/:slug/confirm`, and `GET /api/documents/:slug/content` are rejected composed and as direct Bearer. The confirm case is explicit for a write-scope token on both paths. Direct Bearer on the new `PATCH` and `DELETE` stays 401. Never-agent routes stay denied.
- **AC4 retention.** `assistantIwmsDocuments.test.ts` `soft-delete keeps the row and the storage key and hides the default list`. After deactivate: `deactivated_at` set, row still present, `storage_key` unchanged, default list omits it, `includeDeactivated=true` still returns it. Assert `remove` never calls a storage delete. The service has no delete method.
- **AC5 audit.** `assistantIwmsDocuments.test.ts` `writes attempt, entity, then result with assistant attribution`. Fail-closed: a thrown attempt audit composes nothing. Success order: `assistant.mcp` phase `attempt`, then `DOCUMENT_UPDATED` or `DOCUMENT_DELETED`, then `assistant.mcp` phase `result`, one `mcpCallId`. Entity `details.assistant` has `via: 'mcp'`, `grantSlug`, `oauthClientId`, and `mcpCallId`. Docs mention the same contract.
- **Reused limiter and token branches.** Extend [iwmsDeactivateTool.test.ts](apps/api/src/mcp/__tests__/iwmsDeactivateTool.test.ts) and [assistantDeactivateToken.test.ts](apps/api/src/services/assistant/__tests__/assistantDeactivateToken.test.ts): document preview issues a token with no dependents; `practiceSlug` is invalid; read-only refuses before claim; drift and reuse charge the hour and not R8; a second deactivate in one POST is refused before claim; document is not a create resource; extra patch keys are rejected.

## Docs and coverage

Update the architecture and operations docs for document metadata update and two-step deactivate. State file retention, no agent upload or download, the confirmation flow, and that agent document writes stay off until the host-org check exists. Point the exclusion reasons at QVR-127. The operations doc currently says document `DELETE` is not on the allowlist; that sentence changes only for document `PATCH` and `DELETE`. Location, operating unit, and practice profile stay human-only.

Run `pnpm updocs`. No new coverage-list row unless a new assistant file is added. Do not add sanitize determination rows or change hashes to hide the accepted rollup failure.

## Security boundaries

- Compose the existing routes. No second authorization model.
- No upload, confirm, content download, staff documents, or external credentials.
- No host reassignment and no file replacement.
- No `practiceSlug` and no `X-Org-Context` on these tools.
- Direct Bearer writes stay refused. Never-agent prefixes stay refused.
- Soft delete keeps the file.
- Write scope, kill switch, audit-before-write, single-use token, and the hour and R8 rules stay the QVR-124 / QVR-126 behavior.
- Agent document writes are not enabled while the host-org gap remains.

## Out of scope

- Implementing QVR-35 (create, confirm, update, remove, permissions docs).
- A new token table, migration, or tool.
- Agent undo, reactivate, bulk deactivate, or a web approval UI.
- Changing `MCP_MAX_BATCH`.
- Sanitize pipeline rows or hashes.
- Staff documents (QVR-30) and external credentials.

## Unresolved decisions and mismatches

- **QVR-35 versus this card.** The rollup has the QVR-125 effective-org check on document writes and does not have the host-org check QVR-35 describes. This plan does not decide that QVR-127 implements that fix. Build of the allowlist waits. Who lands the controller change on this rollup is for LeBron and Mark.
- **AC2 `practiceSlug` versus the write-tool contract.** The card, via Bob's fold-in, asks for a `practiceSlug` effective-org path. `update_iwms_record`, preview, and deactivate reject `practiceSlug`, and composed writes do not send `X-Org-Context` (QVR-124 D9, QVR-125 R3, QVR-126). Agents cannot open that path. Proposed coverage for review: path (a) through the MCP tools with no header; path (b) as a controller test that sets `X-Org-Context`. Do not change the tool contract to match the card's wording.
- **R4 `via: 'assistant'` versus the audit contract.** The card asks for `via: 'assistant'` and `grantSlug` on `DOCUMENT_UPDATED` and `DOCUMENT_DELETED`. The code and [docs/assistant-mcp-operations.md](docs/assistant-mcp-operations.md) store `details.assistant.via` as `mcp` for a composed call, plus `grantSlug`, `oauthClientId`, and `mcpCallId`. Tests and docs follow the existing contract. Do not add a new `via` value.
- **Q1 and Q2.** LeBron's leans are the planning calls above. Mark may still override. A Mark override that forbids document deactivate, or that allows upload, changes this plan.
- **Untrusted-text fold-in.** There is no QVR-123 character sanitizer for title or notes. The plan uses `patchDocumentRequestSchema` and the existing untrusted-tenant copy. A request for a new strip is a new decision.
