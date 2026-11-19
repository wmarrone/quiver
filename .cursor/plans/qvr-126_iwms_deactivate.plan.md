---
name: QVR-126 IWMS deactivate
overview: "Plan for QVR-126 on the rollup branch: two-step preview and deactivate for six IWMS resources, composing the existing soft-delete routes, with a single-use token, dependent blocks, and an hourly limit."
todos: []
isProject: false
---

# QVR-126 deactivate IWMS records

This file is the plan. It lives at `.cursor/plans/qvr-126_iwms_deactivate.plan.md` on `feat/agent-operable-quiver`, the QVR-25 rollup branch. Plan and build commits land on the rollup as normal commits. No card branch is created. Only Mark merges the rollup to `master`.

Base: `feat/agent-operable-quiver @ bf812fa7` (PR #87, draft). Card: [QVR-126](https://linear.app/arrow-audiology/issue/QVR-126/agent-iwms-tools-45-deactivate-soft-delete-iwms-records). Blocked-by QVR-125 is already on this rollup. Do not wait for a master merge. QVR-36 is not a build blocker. It stays the prod-enable gate on QVR-124 R11 / AC13. This revision folds in plan R1 (LeBron combined `03fef021`; Bob `1e8e9670`; Blackhat `048b062e`).

No PHI, hostnames, ARNs, account IDs, or secrets in the plan, commits, or fixtures.

## Settled by Mark's R2 combined + LeBron fold-in (2026-11-05)

Mark's R2 combined (`3db7e9a0`) closed the round OK with fold-ins. LeBron folded them (`ecaa2876`) before this plan. Bob (`ab24565f`) and Blackhat (`f4e248c7`) both cleared. The card body is the spec.

- Six resources only: `location_tag`, `contact`, `vendor`, `equipment`, `vendor_contract`, `ops_license`.
- Human-only, never on the allowlist: `location`, `operating_unit`, `org_profile`. Documents wait for QVR-127.
- Why those three stay human-only, confirmed on this rollup:
  - [locationController.ts](apps/api/src/controllers/locationController.ts) `remove` sets `deactivatedAt` and calls `deleteDirectGroupMembershipsForLocations` in the same transaction. That function is in [expandOperatingUnit.ts](apps/api/src/services/operational/expandOperatingUnit.ts). `groupMembershipCascade.ts` is the org-deactivation prune, a different path.
  - [operatingUnitController.ts](apps/api/src/controllers/operatingUnitController.ts) `remove` calls `deleteGrantsForOperatingUnit`, clears the unit code, unassigns locations, and clears VCP plan-unit targeting.
  - [orgProfileController.ts](apps/api/src/controllers/orgProfileController.ts) `remove` deactivates the practice profile.
- Two-step flow: `preview_iwms_deactivation` returns a `confirmToken`; `deactivate_iwms_record` takes `{ resource, slug, confirmToken }`. No `confirm: true`.
- Token: server-issued, single-use, 5 minutes, bound to user + grant + resource + slug + the record's `updatedAt`. Claimed atomically before the `DELETE`. At most one `deactivate_iwms_record` per `/mcp` POST. `MCP_MAX_BATCH` stays 10 in [assistantMcp.ts](apps/api/src/routes/assistantMcp.ts).
- Dependents block vendors and contacts. Active means `deactivated_at IS NULL`. Only a non-deactivated org profile counts. Preview returns counts and no token when blocked. Deactivate re-checks. The contact and vendor `remove` handlers do not check dependents today ([contactController.ts](apps/api/src/controllers/contactController.ts), [vendorController.ts](apps/api/src/controllers/vendorController.ts)). They look up `orgId: p.effectiveOrgId` only, so a member practice slug is 404.
- `location_tag`: preview reports the assignment count. `DELETE` hard-deletes `location_tag_assignment` rows in the same transaction and audits `clearedAssignmentCount` ([locationTagController.ts](apps/api/src/controllers/locationTagController.ts)). They don't come back if the tag is restored. The count does not block the token.
- No `practiceSlug` and no `X-Org-Context` (QVR-124 D9 / QVR-125 R3). Home org only.
- Limit setting `platform.assistant_mcp_deactivate_per_hour`: default 60, ceiling 60, a positive value can only lower it, 0 means no limit, negative or non-numeric fails closed. Hour window sits next to the QVR-124 day window.
- A refused, expired, reused, or mismatched token, including `updatedAt` drift: `isError`, no mutation, no `assistant.mcp` attempt, no R8 write-bucket charge. It does count toward the 60/hour attempt limit.
- No agent undo or reactivate. No bulk deactivate. No web-app approval UI.
- Soft-delete only by composing the existing `DELETE /:slug` routes. The handlers set `deactivatedAt` and write `LOCATION_TAG_DEACTIVATED`, `CONTACT_DEACTIVATED`, `VENDOR_DEACTIVATED`, `EQUIPMENT_DEACTIVATED`, `VENDOR_CONTRACT_DEACTIVATED`, or `OPS_LICENSE_DEACTIVATED`.

## Plan R1 and where it lands

LeBron combined R1 (`03fef021`), OK with fold-ins. No blockers. Round 2 re-checks only these items. Do not move the card to Build Plan Approved until Round 2 clears.

- **Choice 1 — preview stays a read: accepted.** Matches R3/R7. Fold in **BH126P1-1** (D1/D2): a read-only grant gets "This connection cannot make changes." *before* any claim, so no token is burned; issue and claim also refuse a missing or non-positive grant id (with a test). A token minted on a read-only grant becomes spendable if that same grant is upgraded within 5 minutes — accepted (same user, explicit consent).
- **Choice 2 — dependent after claim: amended (PM call; Mark may overrule).** Token stays spent, no R8 write-bucket charge, but the call **counts one slot toward the 60/hr attempt limit**, same as a refused or drifted token (Mark R2 #5 / **BH126P1-2**). Rule: any `deactivate_iwms_record` call that reaches the token claim counts toward 60/hr; R8 is charged only when the DELETE is composed. Lands in D3, D5, and AC6. Overrules the earlier "neither bucket" write-up.
- **F1 (BH126P1-2 / choice 2):** D3 and D5 — dependent-after-claim charges one hour slot, no R8; AC6 names that.
- **F2 (BH126P1-1):** D1/D2 — read-only refuse before claim; invalid grant id refused on issue and claim; test.
- **F3 (AC5):** keep `updatedAt` drift explicit on hour-yes / R8-no; must not be implemented like a no-charge path.
- **F4 (tool copy):** D8 — after any confirmation refusal, tell the assistant to run `preview_iwms_deactivation` again and re-confirm with the user (never retry the same token). After a dependents block, say the user can still deactivate it in the web app (R5).
- **F5 (operator docs):** D8 / AC10 — also state the dependents block (the agent is narrower than Delete) and the human-only list (locations, operating units, practice profile).
- **F6 (AC6 tests):** separate "dependent between preview and claim" from "dependent after claim" (both refuse; the hour charge applies only after claim).

## Decisions

### D1. Tools (D-tools)

Register `preview_iwms_deactivation` and `deactivate_iwms_record` in [tools.ts](apps/api/src/mcp/tools.ts), after `update_iwms_record`.

Each input schema is one `.strict()` root `z.object` in [iwmsWriteCatalog.ts](apps/api/src/mcp/iwmsWriteCatalog.ts). No discriminated union. No root `oneOf`, `anyOf`, or `allOf`.

- `resource` is `z.enum` of the six, in this order: `location_tag`, `contact`, `vendor`, `equipment`, `vendor_contract`, `ops_license`.
- `slug` uses the same 1–24 alphanumeric rule as `updateIwmsRecordInputSchema`.
- Preview properties are `resource` and `slug` only. No `confirmToken`. No `data`.
- Deactivate adds required `confirmToken`: 64 lowercase hex characters.
- A root `practiceSlug` fails the strict parse on both tools. That is `invalid`. Nothing is composed, no token is claimed, and no `assistant.mcp` row is written.

`preview_iwms_deactivation` is a read. It has no `writes` flag, so `tools/list` includes it when the connection is on, including a read-only grant. It sets `audit: 'self'` and returns `kind: 'result'`, so [finishTool](apps/api/src/routes/assistantMcp.ts) writes no `assistant.mcp` row. It composes `GET /api/<segment>/<slug>` through the existing [readIwmsResource](apps/api/src/mcp/iwmsReadTool.ts) path's `composedGet` and `iwmsGetPath`, with no `includeDeactivated` and no `X-Org-Context`. The identifying fields are the GET body, not a synthesized name. The result is:

- `record`: the GET JSON unchanged, same keys the route already returns (`ContactResponse`, `VendorResponse`, `EquipmentResponse`, `VendorContractResponse`, `OpsLicenseResponse`, `LocationTagResponse` in `packages/types`). `id` and `orgId` stay until QVR-154. Pass the body through `capIwmsSingle`, the same cap as `get_iwms_record`.
- `assignedLocationCount`: only for `location_tag`. Count of `location_tag_assignment` rows for that tag. Included when the count is 0.
- `dependents`: only for `vendor` and `contact`. The counts in D3. Included even when every count is 0.
- `confirmToken`: present only when the GET is 200, `record.deactivatedAt` is null, and every dependent count is 0.

A GET that is not 200 returns `isError` with `{ status, problem }` from the route, no `confirmToken`, no counts, and no token row. A deactivated record is the route's 404, so it never receives a token and never uses an hour slot.

`deactivate_iwms_record` has `writes: true`, `audit: 'self'`, and `deferWriteCharge: true` (D5). `tools/list` includes it only when `authn.writeAllowed` is true, same filter as create and update.

**BH126P1-1 (plan R1).** Preview stays a read (choice 1 accepted). Deactivate still requires `writeAllowed`. Before any token claim, if `writeAllowed` is not true, return the existing "This connection cannot make changes." outcome — no claim, no hour charge, no R8, no attempt row. A unit/integration test covers a read-only grant calling `deactivate_iwms_record` with a valid-looking token and asserts no claim. A token minted on a read-only grant that is later upgraded on the same grant within 5 minutes is spendable (accepted).

### D2. Token store (D-token)

New table `assistant_deactivate_token`, cousin of `assistant_write_idempotency`. Do not reuse that table. Idempotency replays a stored result. This token is issued by the server, claimed once, and never replayed.

Migration `1745645100125-AssistantDeactivateToken`, registered in [data-source.ts](apps/api/src/db/data-source.ts) immediately after `AssistantWriteIdempotency1745645100124`. Entity registered in the same file's entity list.

Columns:

- `id` int PK
- `token` char(64), unique. 32 random bytes, hex.
- `user_id` int, FK to `user`, `ON DELETE RESTRICT`
- `grant_id` int. The assistant grant id on `principal.authn`.
- `resource` varchar(32)
- `slug` varchar(24)
- `record_updated_at` varchar(32). The GET body's `updatedAt` string (`Date.toISOString()`, the same string the read mappers in `apps/api/src/services/iwmsReads/` already return).
- `expires_at` datetime(3). Issued time plus 5 minutes (`DEACTIVATE_TOKEN_TTL_MS = 300_000`).
- `claimed_at` datetime(3), null until claim
- `created_at` datetime(3)

Index `(user_id, created_at)`. On issue, delete that user's rows with `expires_at` in the past. Leave unexpired rows, including claimed ones, so a second use inside 5 minutes is reuse and not a missing token.

`AssistantDeactivateTokenStore` in `apps/api/src/services/assistant/assistantDeactivateToken.ts`, with `MemoryDeactivateToken` and `TypeOrmDeactivateToken`, wired beside `writeIdempotency` in [assistantRuntime.ts](apps/api/src/services/assistant/assistantRuntime.ts) and passed on `McpToolContext`. Add `grantId` to `McpToolContext`, taken from `principal.authn` when `method` is `assistant_bearer`.

`issue` and `claim` both refuse when `grantId` is missing, not an integer, or not positive (`invalid_grant`). That refusal is the same tool `isError` body as other token refusals, with no row written on issue and no claim. A unit test covers it (**BH126P1-1**).

`issue` inserts one row after a successful eligible preview. `claim` runs in one transaction:

1. `SELECT ... FOR UPDATE` by `token`.
2. No row: `missing`.
3. `expires_at <= now`: `expired`.
4. `user_id`, `grant_id`, `resource`, or `slug` differs: `mismatch`.
5. `claimed_at` already set: `reused`.
6. Load the live row by slug from that resource's table (`location_tag`, `contact`, `vendor`, `equipment`, `vendor_contract`, `ops_license`). Slugs are globally unique. Compare `updatedAt.toISOString()` to `record_updated_at`. If they differ, or the row is gone: set `claimed_at` and return `drift`. The IWMS row is not updated.
7. Otherwise set `claimed_at` and return `claimed`.

Two concurrent claims: one transaction holds the row. The other sees `claimed_at` and returns `reused`. Exactly one proceeds. This read is the token binding. It is not a composed GET. R1 still holds: the only composed mutation is `DELETE`.

Every refusal (`missing`, `expired`, `reused`, `mismatch`, `drift`) is the same tool `isError` body, `{ error: 'The confirmation no longer matches this record.' }`. The store result stays distinct so unit tests can name each case. No `assistant.mcp` attempt row and no `DELETE`.

### D3. Dependents (D-dependents)

`apps/api/src/mcp/iwmsDeactivateDependents.ts`. These are the only `ManyToOne` links to `Contact` or `Vendor` under `apps/api/src/entities/`. No other `contact_id` or `vendor_id` column exists there. Count rows. Do not add an org filter. A profile that matches both contact columns counts once.

Vendor, blocked when the count is greater than 0:

- `activeVendorContractCount`: `vendor_contract.vendor_id = vendor.id` AND `vendor_contract.deactivated_at IS NULL`

Contact, blocked when any count is greater than 0:

- `activeOpsLicenseCount`: `ops_license.contact_id` AND `ops_license.deactivated_at IS NULL`
- `activeOrgProfileCount`: `org_operational_profile` where (`owner_contact_id` OR `primary_contact_id`) equals the contact, AND `deactivated_at IS NULL`
- `activeVendorCount`: `vendor.default_contact_id` AND `vendor.deactivated_at IS NULL`
- `activeVendorContractCount`: `vendor_contract.contact_id` AND `vendor_contract.deactivated_at IS NULL`

Preview runs this after a 200 GET and omits `confirmToken` when blocked. Deactivate runs it again on a fresh read after a successful claim and before the R8 write-bucket charge. If a count is now greater than 0 (**BH126P1-2 / plan R1 choice 2**): `isError` `{ error: 'Active records still reference this one.' }`, token stays claimed, **charge one hour attempt slot**, no R8 charge, no attempt row, no `DELETE`. If that hour `allow` returns false, the outcome is `rate_limited`. Rule: any `deactivate_iwms_record` call that reaches the token claim counts toward 60/hr; R8 is charged only when the `DELETE` is composed. The check is not inside the controller transaction. A row inserted after this read and before the composed `DELETE` can still be deactivated by the existing handler. That is the same gap as any check-then-compose. Do not fork the `remove` handlers.

A dependent that appears **between preview and claim** (claim still succeeds on the token bindings, then the post-claim re-check blocks) is the after-claim path above. A dependent already present at preview never issues a token, so deactivate never reaches claim for that case.

### D4. Allowlist (D-allowlist)

This is the first `DELETE` on the write allowlist.

- `ComposedMethod` in [composeRequest.ts](apps/api/src/mcp/composeRequest.ts) gains `DELETE`.
- [composedWrite.ts](apps/api/src/mcp/composedWrite.ts) accepts `DELETE` and omits the body. `createComposedRequest` already skips the body when it is absent. No `X-Org-Context`.
- `AssistantBearerWriteRoute.method` and `PreparedIwmsWrite.method` gain `DELETE`. `IwmsWriteOp` gains `'deactivate'`.
- Each of the six catalog entries gains `deactivate: { method: 'DELETE', basePath, path(slug) }`:
  - `/api/location-tags/:slug`
  - `/api/contacts/:slug`
  - `/api/vendors/:slug`
  - `/api/equipment/:slug`
  - `/api/vendor-contracts/:slug`
  - `/api/ops-licenses/:slug`
- `catalogWriteRoutes()` emits those six after the existing create and update routes. [assistantBearerWriteRoutes.ts](apps/api/src/mcp/assistantBearerWriteRoutes.ts) `ASSISTANT_BEARER_WRITE_ROUTES` gains the same six `{ method: 'DELETE', path, slug: true }` entries, in that order, after the members `PUT`. No suffix. `location`, `operating_unit`, `org_profile`, and `operating_unit_members` get no delete entry.
- `isAssistantBearerWriteRoute` still returns false when `composed` is false, before the method match. Direct Bearer never reaches the new entries.
- Direct Bearer on the six, and on every other `DELETE`, stays the existing early 401 in [assistantBearer.ts](apps/api/src/middleware/assistantBearer.ts): `write` is true only when the request is composed and the method is not GET. That 401 writes no `assistant.api` and no `assistant.mcp` row.
- A composed `DELETE` that is not one of the six still misses the allowlist and returns 403 `AUTHZ_FORBIDDEN` with `gate: 'allowlist'`.

Update the tests that currently treat every `DELETE` as an allowlist miss:

- [assistantBearerWriteRoutes.test.ts](apps/api/src/mcp/__tests__/assistantBearerWriteRoutes.test.ts): the six composed `DELETE` slug paths are true. The same paths with `composed: false` are false. `DELETE /api/location-tags/Ab12` leaves the "always false" list. `DELETE` on members, locations, operating units, org profile, and documents stays false.
- [assistantBearerWriteGate.test.ts](apps/api/src/middleware/__tests__/assistantBearerWriteGate.test.ts) and [assistantWriteGate.test.ts](tests/integration/assistant/assistantWriteGate.test.ts): composed `DELETE` of a location tag is no longer an allowlist miss. Cover it under AC11. Leave the other shapes on the allowlist-miss list.

### D5. Limiter (D-limiter)

Hour window next to the day window. In [assistantLimiter.ts](apps/api/src/services/assistant/assistantLimiter.ts):

- `ASSISTANT_DEACTIVATE_HOUR_WINDOW_MS = 3_600_000`
- `ASSISTANT_DEACTIVATE_HOUR_CEILING = 60`
- Bucket `user:mcp-deactivate:hour:${userId}`
- `allow(bucket, max, ASSISTANT_DEACTIVATE_HOUR_WINDOW_MS)`

`MemoryAssistantLimiter` already keys by window, so the unit test injects `now`. The integration test uses the real 3,600,000 ms.

Setting `platform.assistant_mcp_deactivate_per_hour`, same conventions as the write buckets. Catalog default 60. Env `PLATFORM_ASSISTANT_MCP_DEACTIVATE_PER_HOUR`. `readLimitSetting` already returns `'invalid'` for a negative, fractional, or non-numeric stored or env value. `assistantLimitMax(raw, 60)` maps that to a refusal, maps 0 to no limit, and clamps a positive value above 60 down to 60. Do not pass the resolved max through `assistantLimit`. Write ceilings do not.

Wire `getAssistantMcpDeactivatePerHour` like `getAssistantMcpWritePerDay`: catalog, [platformSettings.ts](packages/types/src/schemas/platformSettings.ts) (`z.number().int().min(0)`, no max, so a stored 61 still clamps at read time), payload type, [PlatformSettingsService.ts](apps/api/src/services/platformSettings/PlatformSettingsService.ts), and the reader on the MCP router in [app.ts](apps/api/src/app.ts). The settings screen is catalog-driven. Add the numeric field to the hand-written payload maps in [apps/web/src/routes/admin/platform-settings/index.tsx](apps/web/src/routes/admin/platform-settings/index.tsx) and the fixtures in its test. Help text: a value above 60 is treated as 60, 0 means no hourly cap, and a negative or non-numeric value refuses deactivations. Setting changes already audit as `platform_setting.updated` / `platform_setting.cleared` in [platformSettingsInternalController.ts](apps/api/src/controllers/platformSettingsInternalController.ts). No new action.

Charge points. The route's existing `chargeMcpWrite` runs before the tool for `writes: true`. A bad token must not pay that R8 charge, so `deferWriteCharge: true` skips it. The tool charges:

1. Token refusal (D2), including missing, expired, reused, mismatched, drift (`updatedAt` changed), and `invalid_grant`: charge the hour bucket only. If that `allow` returns false, the outcome is `rate_limited`. Otherwise `isError`. No R8. No attempt row. **AC5 keeps `updatedAt` drift on this hour-yes / R8-no path** (plan R1 F3); do not implement drift like a no-charge path.
2. Dependent block after a successful claim (D3 / **BH126P1-2**): charge the hour bucket only (same as point 1). No R8. No attempt row. No `DELETE`.
3. Read-only / `writeAllowed !== true` before claim (**BH126P1-1**): no claim, no hour charge, no R8. Existing "This connection cannot make changes."
4. Claim succeeded and dependents are clear: charge the hour bucket, then `chargeMcpWrite` (minute, then day). If either returns false, `rate_limited`. Then call `runIwmsWrite`, which writes the attempt row and composes the `DELETE`. A 404 from that `DELETE` has already used the hour slot and one R8 write slot.

Over the limit, the new outcome `kind: 'rate_limited'` becomes JSON-RPC `-32000` with the existing message `Rate limit exceeded`. No `assistant.mcp` row. A preview never charges either bucket. Invalid root input returns before any charge (`invalid`).

`runIwmsWrite` stays the audit-before-write path. Extend it for `writeOp: 'deactivate'` and `method: 'DELETE'`. Do not duplicate it. A 204 becomes `{ body: null }`, `isError: false`, the same envelope as other writes.

### D6. One deactivate per POST

In the [assistantMcp.ts](apps/api/src/routes/assistantMcp.ts) batch loop, before execute: the first `deactivate_iwms_record` runs. Each later one in that same POST returns `isError` `{ error: 'Only one deactivation is allowed in a call.' }` and does not call the tool. No token claim, no hour charge, no R8 charge, no mutation. Put the check in `apps/api/src/mcp/mcpDeactivatePost.ts` so the router stays at or under 500 lines.

### D7. Audit (D-audit)

`writeOp: 'deactivate'` on both `assistant.mcp` rows (`phase: 'attempt'` then `phase: 'result'`), fail closed, through `runIwmsWrite`. No field values. The attempt row includes `targetSlug`. It does not include `targetPracticeSlug` (these tools never send `ownerPracticeSlug`).

The entity row is whatever the controller already writes, plus `details.assistant` from [assistantAuditAttribution](apps/api/src/services/audit/AuditLogWriter.ts): `via: 'mcp'`, `grantSlug`, `oauthClientId`, `mcpCallId`. For a location tag, `details.clearedAssignmentCount` stays. Preview writes no `assistant.mcp` row and no entity row.

### D8. Catalog copy and docs (D-catalog/docs)

Constants in `apps/api/src/mcp/iwmsDeactivateCopy.ts`, copied from the card, not paraphrased. A unit test asserts both descriptions contain each constant.

- `RECORD_STAYS` = "The record itself is deactivated, not destroyed, and stays in history."
- `DEACTIVATED_NOT_DELETED` = "The record is deactivated, not deleted."
- `TAG_ASSIGNMENTS_GONE` = "a tag's location assignments are removed for good" (R9, pasted as written).
- `TAG_ASSIGNMENTS_NOT_RESTORED` = "They don't come back if the tag is restored." (background table, pasted as written).
- `NO_AGENT_UNDO` = "There's no undo through the agent; a person restores records."

`PREVIEW_IWMS_DEACTIVATION_DESCRIPTION` also tells the assistant to show the user the summary, including what is permanently removed, and to get the user's go-ahead before `deactivate_iwms_record`. `DEACTIVATE_IWMS_RECORD_DESCRIPTION` says the call needs the preview's `confirmToken`, that the token lasts 5 minutes and works once, and that a batch can deactivate one record.

**Plan R1 F4 — tool copy.** Both descriptions (or the deactivate error guidance composed into the deactivate description) also say: after any confirmation refusal (missing, expired, reused, mismatched, drift, or invalid grant), run `preview_iwms_deactivation` again and re-confirm with the user — never retry the same token. After a dependents block, say the user can still deactivate that record in the web app (R5; the agent is narrower than Delete).

Operator docs [assistant-mcp-architecture.md](docs/assistant-mcp-architecture.md) and [assistant-mcp-operations.md](docs/assistant-mcp-operations.md): ten tools, the six `DELETE` routes, composed-only, deactivated rather than deleted, tag assignments gone for good, no undo through the agent, the hour setting, and no `practiceSlug`. **Plan R1 F5:** also state the dependents block (the agent cannot retire a vendor or contact that active records still reference; narrower than the web Delete button) and the human-only list (locations, operating units, practice profile — never via the agent). Then `pnpm updocs`. The tool count in the operations doc is eight today.

### D9. Coverage (D-coverage)

Add every new assistant source file to [assistantCoverageFiles.ts](apps/api/scripts/assistantCoverageFiles.ts). The existing per-file 90% branch gate applies. Add new `apps/api/src/mcp/__tests__` files to the `assistantTests` array in [vitest.integration.config.ts](apps/api/vitest.integration.config.ts). Tests under `apps/api/src/services/assistant/__tests__/` are already globbed. `tests/integration/**/*.test.ts` is already included.

## Request path

```mermaid
flowchart LR
  mcpPost["POST /mcp"] --> one{"first deactivate in this POST"}
  one -->|extra| extraErr["isError, no charge, no claim"]
  one -->|preview| get["composed GET, home org"]
  get --> counts["assignment count and dependent counts"]
  counts --> token{"active and no blocking dependents"}
  token -->|no| noToken["record and counts, no token, no audit"]
  token -->|yes| issue["issue confirmToken"]
  one -->|deactivate| claim["atomic claim"]
  claim -->|refused| hourOnly["hour slot, no R8, no attempt"]
  claim -->|claimed| recheck["dependent re-check"]
  recheck -->|blocked| blocked["isError, token spent, hour slot, no R8"]
  recheck -->|clear| slots["hour slot then R8 buckets"]
  slots --> attempt["assistant.mcp attempt"]
  attempt --> del["composed DELETE"]
  del --> entity["entity *_DEACTIVATED plus details.assistant"]
  entity --> result["assistant.mcp result"]
```

## Build order

Normal commits on `feat/agent-operable-quiver`.

1. Confirm the contracts this plan reuses, and do not fork them: composed write with no `X-Org-Context`, allowlist exact match, `isAssistantBearerWriteRoute` false when not composed, idempotency store shape, `assistantLimitMax`, `chargeMcpWrite`, and `runIwmsWrite` attempt-then-compose.
2. Token store, migration, entity, memory and TypeORM stores, unit tests for missing, expired, reused, mismatched, drift, and two concurrent claims.
3. Dependents helper and unit tests against the columns in D3, including a deactivated dependent that must not count, and one org profile that fills both contact columns.
4. Hour window, `platform.assistant_mcp_deactivate_per_hour`, platform-settings audit of a change to that key, and the settings form field.
5. Allowlist `DELETE` entries, method union, and the negative tests: direct Bearer 401 with no assistant row on the six, and composed and direct refusal for every other IWMS `DELETE`.
6. `preview_iwms_deactivation`: composed GET, `record` equals that body, side-effect and dependent counts, token only when eligible, no audit row.
7. `deactivate_iwms_record`: claim, then the D5 charges, then `runIwmsWrite` with `DELETE`.
8. One-deactivate-per-POST in `mcpDeactivatePost.ts`.
9. AC1 through AC11, docs, coverage list.

## Acceptance tests

File: `tests/integration/assistant/assistantIwmsDeactivate.test.ts`, unless a case is marked unit. At least one named test per card AC. AC11 is BH126R2-1. AC8 is the never-allowlisted deletes. Do not reintroduce the old edge-removal AC8. That test stays on QVR-124 AC13.

- **AC1.** `AC1 leaves each of the six rows in place with deactivated_at set`. Preview, then deactivate, for each resource. The row remains, `deactivated_at` is set, the default list hides it, and `includeDeactivated=true` shows it.
- **AC2.** `AC2 reports the location tag assignment count and clears those rows`. Preview `assignedLocationCount` matches `location_tag_assignment`. After deactivate those rows are gone and the `LOCATION_TAG_DEACTIVATED` details include that `clearedAssignmentCount`.
- **AC3.** `AC3 refuses a bad confirm token without an attempt row` covers no token, a made-up token, an expired token, a token used once, a token for a different slug, resource, user, or grant, and a token after `updatedAt` changes. Each is `isError`, no `assistant.mcp` attempt, and the row is unchanged. `AC3 lets exactly one of two concurrent calls deactivate` uses one token.
- **AC4.** `AC4 deactivates at most one record in one POST`. Two `deactivate_iwms_record` calls in one batch. One record at most changes. The extra call is `isError` and does not claim a token.
- **AC5.** `AC5 returns -32000 on the 61st deactivation in an hour` uses the real window at the integration tier and changes nothing on the 61st. Unit tests in `mcpRateCharge` / `assistantLimiter` / `PlatformSettingsService`: the window is injected, 0 allows another deactivation, a stored value above 60 clamps to 60, and a negative or non-numeric value refuses the first. `AC5 uses no hour slot for a 404 preview`. `AC5 counts a refused token toward the hour limit and not the write buckets` covers expired, reused, mismatched, and **`updatedAt` drift explicitly on the hour-yes / R8-no path** (plan R1 F3; same charge as other token refusals, never the dependent no-R8-success path).
- **AC6.** `AC6 returns counts and no token when dependents are active` for a vendor with an active contract and a contact referenced by each D3 type. Nothing changes; no hour slot; no token issued.
  - `AC6 refuses when a dependent appears between preview and claim` (plan R1 F6): preview issued a token; before deactivate, an active dependent is added; claim may still succeed on bindings, then the post-claim re-check blocks → `isError`, token claimed, **one hour slot**, no R8, no attempt row, row unchanged (**BH126P1-2**).
  - `AC6 refuses when a dependent appears after claim` is the same post-claim path (named separately so builders do not collapse it with "dependent already present at preview").
  - `AC6 deactivates a vendor and a contact that have no active dependents`.
- **AC7.** `AC7 matches the web app denial and rejects practiceSlug`. Missing write feature, a portfolio `org_user` on a member practice's record, and a unit-scoped user on contacts and vendors get the web app's denial. A member practice's contact or vendor slug is 404. Root `practiceSlug` is `invalid`, with no composed call and no `assistant.mcp` row.
- **AC8.** `AC8 keeps human-only deletes off MCP and direct Bearer`. `DELETE /api/locations/:slug`, `DELETE /api/operating-units/:slug`, `DELETE /api/org-profile`, `DELETE /api/documents/:slug`, and every `/api/org-relationships` and `/api/external-credentials` route. Unreachable via MCP. Direct Bearer is 401 with no assistant row.
- **AC11.** `AC11 keeps the six deletes composed-only`. Direct Bearer on contact, vendor, vendor contract, equipment, ops license, and location tag is 401 with no assistant row. Every other IWMS `DELETE` stays unreachable via MCP and direct Bearer. The method union includes `DELETE` and `isAssistantBearerWriteRoute` is false when `composed` is false.
- **AC9.** `AC9 writes attempt then entity then result for each resource`. Order is attempt, then the `*_DEACTIVATED` row with `details.assistant`, then result. `AC9 writes no assistant row for preview`.
- **AC10.** `AC10 documents deactivation and lists the new files for the branch gate`. Docs say deactivated rather than deleted, tag assignments are gone for good, there is no undo through the agent, the dependents block (narrower than Delete), and the human-only list (locations, operating units, practice profile). New assistant files are on `assistantCoverageFiles.ts`. The 90% per-file branch gate passes. Unit test `descriptions contain the card warning sentences` in `iwmsDeactivateCopy.test.ts`.

## Files

- New:
  - `apps/api/src/migrations/1745645100125-AssistantDeactivateToken.ts`
  - `apps/api/src/entities/AssistantDeactivateToken.ts`
  - `apps/api/src/services/assistant/assistantDeactivateToken.ts` and its unit test
  - `apps/api/src/mcp/iwmsDeactivateDependents.ts` and its unit test
  - `apps/api/src/mcp/iwmsDeactivateCopy.ts` and its unit test
  - `apps/api/src/mcp/previewIwmsDeactivationTool.ts`
  - `apps/api/src/mcp/deactivateIwmsRecordTool.ts`
  - `apps/api/src/mcp/mcpDeactivatePost.ts`
  - `tests/integration/assistant/assistantIwmsDeactivate.test.ts`
- Edit:
  - `iwmsWriteCatalog.ts`, `iwmsWriteTool.ts`, `composedWrite.ts`, `composeRequest.ts`, `assistantBearerWriteRoutes.ts`, `tools.ts`, `mcpToolContract.ts`, `assistantMcp.ts`, `mcpRateCharge.ts`, `assistantLimiter.ts`
  - `data-source.ts`, `PlatformSettingsService.ts`, `app.ts`, `packages/types` platform-settings catalog, schema, and payload
  - `apps/web/src/routes/admin/platform-settings/index.tsx` and its test fixtures
  - `assistantCoverageFiles.ts`, `vitest.integration.config.ts` `assistantTests`
  - the two allowlist tests named in D4
  - `docs/assistant-mcp-architecture.md` and `docs/assistant-mcp-operations.md`

## Out of scope

Hard deletes of records. Reactivate or undo. Bulk deactivate. A web-app approval step. Deactivating locations, operating units, the practice profile, documents (QVR-127), orgs, org relationships, users, or external credentials. Agent import. Changing `MCP_MAX_BATCH`. Trimming `id` and `orgId` from tool results (QVR-154). Putting the dependent check inside the human `remove` handlers. QVR-36's edge-removal regression (QVR-124 AC13).
