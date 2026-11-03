---
name: QVR-124 IWMS write foundation
overview: QVR-124 plan, revised after plan R1. Phase 0 extracts the composed tenant reads into services. Then an opt-in write scope on the grant, a write kill switch, composed POST/PATCH, audit-before-write with details.assistant, write and call limits as settings, and create/update tools for location tags, with an idempotency key on create.
todos: []
isProject: false
---

# QVR-124 write scope, consent, audit-before-write, location tag create/update

This file is the plan. It lives at `.cursor/plans/qvr-124_iwms_write_foundation.plan.md` on `feat/agent-operable-quiver`, the agent-operable rollup branch. Plans for this series are reviewed per card on the rollup branch. The build PRs target the rollup branch, and only Mark merges the rollup to master.

Base: `feat/agent-operable-quiver @ 188ca345`, which already includes QVR-123's read tools. Card: [QVR-124](https://linear.app/arrow-audiology/issue/QVR-124/agent-iwms-tools-25-write-scope-consent-audit-before-write-and). The card is in Reviewing Build Plan.

This revision folds in plan R1 and plan R2. LeBron's R1 review is `dd761e93`, his fold-in rulings are `9af6a7bb`, Bob's R1 review is `227729ba`, and Blackhat's R1 review is `bfdc7a16`. Mark decided D0 and the limits in `f87501d8`, `54451dcd`, `9071db66`, and `f541ba44` (the last one wins on what 0 means). Plan R2 is LeBron `b4f3143e` and Bob `f598df8d`, both OK with fold-ins at `7fbfcb82`. Blackhat has not posted a round 2.

No PHI, hostnames, ARNs, account IDs, or secrets in the plan, commits, or fixtures.

## Settled

- **D0 accepted (Mark).** MCP read tools keep composing the routes. The routes call the new Phase 0 services. The ADR-0018 line that records this is part of the build.
- **D4 accepted (LeBron), with the changes below.** The live grant decides write. A mismatch blocks writes only.
- **D9 accepted (LeBron).** No `practiceSlug`. QVR-125, QVR-126, and QVR-127 inherit this.
- **D11 accepted (LeBron).** Attribution is `details.assistant`. Later cards use that key.
- **D12 accepted (Mark), then revised.** Limits are settings. The numbers and the meaning of 0 are Mark's latest ruling, not the 20/200 draft.
- **Q1.** Consent opt-in is enough for non-PHI create and update. Blackhat agrees. No per-write confirmation.
- **Q3.** The scope name is `quiver/api.write`.

## Plan R1 and where it lands

- LeBron must-fix 1, the session-only downgrade route: D5. Blackhat BH124P-3 is the same route.
- LeBron must-fix 2, the write gate fails closed: D4.
- LeBron must-fix 3, AC13 after QVR-36: D6.
- LeBron must-fix 4 and BH124P-6, scope-change rows: D5. The deny row names the gate: D4.
- LeBron must-fix 5, the schema spike: D8. Ran against `@quiver/types` on Zod 4.4.3.
- LeBron must-fix 6, the package-boundary exemption: D14.
- LeBron must-fix 7 and BH124P-1, duplicate creates: D9. This plan takes LeBron's option (a).
- BH124P-2, what counts as a write: D4.
- BH124P-4, error bodies: D9.
- BH124P-5, write result fields: D9. This plan keeps QVR-123's route body. LeBron is asked to create the follow-up card that trims `orgId` and the EHR fields on both reads and writes. This plan does not invent that card's id.
- BH124P-7, env override: D13.
- BH124P-8, line cites: D7 and D11 cite `app.ts` at the code base `188ca345`. The plan commits do not change that file. The `.cursor/mcp.json` on the branch is the shared Linear entry. It stays.
- Local pre-review, before round 2: idempotency in progress, data hash, expired-row cleanup, write-limit charging, the session-only downgrade test, and the base line. All in D9, D10, D12, and the acceptance tests.
- Plan R2 fold-ins (LeBron `b4f3143e`, Bob `f598df8d`): the in-progress result is 409 and the mismatch is 422, each with its own problem type (AC16). The tool description says to send a fresh key for every new create. Charging write limits before input checks stays, and LeBron accepted it. QVR-154 is the BH124P-5 trim card.
- Bob's limiter fold-in: D12. It now applies to negative and non-numeric values. Mark overruled "0 refuses the first write."
- Bob's package-boundary fold-in: D14.

## Decisions

### Phase 0. Read extraction (ADR-0018 precondition)

- **D0. Extract every composed tenant read into a service. No behavior change.** One module per resource under `apps/api/src/services/iwmsReads/`: `locations`, `operatingUnits`, `locationTags`, `orgProfile`, `contacts`, `vendors`, `equipment`, `vendorContracts`, `opsLicenses`, `documents`, and `opsScopePractices`. Each exports `list*` and `get*` (org profile and ops-scope practices export one read each) with `(dataSource, principal, query)`. Each returns `{ kind: 'ok', body } | { kind: 'problem', status, type, title, detail }`. The service owns the nonclinical check, scope resolution, the repository query, enrichment, and mapping to the response type. Controllers parse HTTP, call the service, and either `res.json(body)` or `sendProblem`. Helpers that write to `res` today (`assertNonclinicalAccess`, `sendOutOfUnitScopeNotFound`) get a pure twin that returns a problem, and the controllers map that problem.
  - `GET /api/definitions` is static, so it stays as is (ADR 2026-10-21 amendment).
  - Proof of no behavior change: the existing `apps/api/src/__tests__/*/*.api.integration.test.ts` suites and the QVR-123 parity tests in `tests/integration/assistant/assistantIwmsMcp.test.ts` pass unchanged. Add unit tests beside each service for its problem branches.
  - Tools keep composing the routes, which call these services. Calling the services from the tools would skip the feature guard and org-context. The build adds one ADR-0018 line saying so.
  - Phase 0 ships as its own PR on the rollup branch, before any write code.

### Scope, grant and consent

- **D2. Two exact scope sets (R1, BH124-1d, Bob fold-in 2).**
  - Verifier changes ([`CognitoAccessTokenVerifier.ts`](apps/api/src/services/cognito/CognitoAccessTokenVerifier.ts)):
    - `ASSISTANT_READ_SCOPES = ['openid', 'quiver/api.read']` and `ASSISTANT_READ_WRITE_SCOPES = [...read, 'quiver/api.write']`.
    - `exactAssistantScope` accepts exactly one of those two sets. Anything else is `wrong_scope`.
    - `VerifiedAssistantAccessToken` gains `write: boolean`.
  - Terraform ([`infra/modules/cognito/main.tf`](infra/modules/cognito/main.tf)): add `api.write` to the `quiver` resource server and to the assistant client's `allowed_oauth_scopes`. Extend the SPA `check` block to both scopes. The background text calls it a `check`, not a precondition.
  - Tests: [`assistantCognitoClient.test.ts`](apps/api/src/__tests__/infra/assistantCognitoClient.test.ts) asserts the SPA slice has neither `quiver/*` scope. It is the real enforcement, because `terraform validate` does not evaluate `check` blocks. [`CognitoProvisioningService.test.ts`](apps/api/src/__tests__/cognito/CognitoProvisioningService.test.ts) and `attachIdpToAssistantClient` keep the assistant client's scopes, now three.
- **D3. The grant records consent (R2).**
  - Expand-only migration: `assistant_oauth_grant.scope_level varchar(16) NOT NULL DEFAULT 'read'`, with a check constraint limiting it to `read` or `read_write`. The new column goes on [`AssistantOauthGrant.ts`](apps/api/src/entities/AssistantOauthGrant.ts).
  - `installOn` sets it from the consent choice in the same transaction as Approve. A reconnect without the tick sets it to `read`.
  - `read_write` needs all three: the tick, the write setting on, and a write scope set on the Cognito token. The grant can never exceed what the connector requested or what the user ticked.
- **D4. Where the write decision is made (BH124-1, BH124P-2, LeBron must-fix 2).**
  - The OAuth order fixes Cognito's token scope before consent runs. The grant is the authority. Card R1's line "authorize asks for write only if the user ticked it" is not how this is built.
  - Cognito is asked for the set the connector requested. Write is included only when the write setting is on. Otherwise the request falls back to the read set.
  - The write gate applies only to composed `/api` requests. `POST /mcp` is not a write. A read-only grant can still call read tools over `POST /mcp`. That test is required.
  - `principal.authn.writeAllowed` is computed on `POST /mcp` from the write setting, the token's write scope, and the live grant. `tools/list` and the early `isError` use it. If the grant lookup or the setting read fails, `writeAllowed` is false and reads still run.
  - In `authenticate`, a composed `/api` request whose method is not GET is a write. It passes only when all of these hold:
    1. it matches the write allowlist (D7);
    2. the write setting was read and is on;
    3. the token has write;
    4. the live grant was read and its `scope_level` is `read_write`;
    5. the request carries a working `req.audit`.
  - Any miss, including a failed grant lookup or a failed setting read, returns 403 and writes nothing. The `write_not_permitted` deny row names exactly one gate: `allowlist`, `setting`, `token`, `grant`, or `audit`. The row has no values and no error text. A failed lookup is `grant`. A failed setting read is `setting`.
  - A composed `PUT` or `DELETE` is not on the allowlist, so it takes the `allowlist` gate. A direct (non-composed) write still gets 401 before token verification.
  - Turning the kill switch off and back on does not restore a grant the user downgraded. A grant that is still `read_write` can write again when the switch is on. Operator docs say so.
- **D5. Downgrade, upgrade, disconnect (BH124-1, BH124P-3, BH124P-6, LeBron must-fixes 1 and 4).**
  - The only new endpoint on this card is `POST /api/me/assistant-grant/scope` with `{ level: 'read' }`. Any other body is 400. Settings can never turn write on.
  - It is session-only and keyed on the home user, the same user disconnect uses. An impersonating operator changes their own grant, never the target's. That matches the grant routes today and stays.
  - The route is on `ASSISTANT_NEVER_AGENT_ROUTES` (D14). A write-scoped token gets 401 calling it directly, before token verification. No tool composes it. A composed POST to that path is refused at the allowlist gate and writes no scope-change row.
  - `assistant.scope_change` records `before`, `after`, and `grantSlug`. Nothing else. Write it when the stored level changes: the downgrade route, an upgrade through fresh consent, and a reconnect that resets `read_write` to `read`. A reconnect that was already `read` writes no row.
  - Disconnect is unchanged. It revokes the row, which ends both scopes.
  - The `GET /api/me/assistant-grant` response gains `accessLevel`. [`settings/assistant.tsx`](apps/web/src/routes/settings/assistant.tsx) shows "Read only" or "Read and make changes", plus a "Switch to read only" action.
  - Consent page ([`assistantPages.ts`](apps/api/src/routes/assistantPages.ts)): an unticked "Let the assistant make changes" box. It appears only when the connector requested write and the setting is on. The copy says one connection is shared by every assistant that uses this sign-in, including every Cursor-hosted agent on the shared callback, and that reconnecting without the box resets to read only.
  - Token route ([`assistantOauthToken.ts`](apps/api/src/routes/assistantOauthToken.ts)): the `scope` field reflects the grant. The metadata `scopes_supported` in [`assistantMcp.ts`](apps/api/src/routes/assistantMcp.ts) lists `quiver/api.write` only when the setting is on. The metadata is unauthenticated, so it cannot vary per grant.
- **D6. Kill switch (R3, R11, AC13).**
  - New boolean setting `platform.assistant_mcp_write` in [`platformSettingsCatalog.ts`](packages/types/src/platformSettingsCatalog.ts), default `false`, env `PLATFORM_ASSISTANT_MCP_WRITE`. Read it uncached, the way `getAssistantMcp` is, so turning it off takes effect on the next call. This switch is the only way to turn agent writes off. A write limit of 0 does not (D12).
  - When it is off: no consent tick, write tools are absent from `tools/list`, a call returns `isError`, the composed gate refuses, and reads still work.
  - `tools/list` filters on the setting and `authn.writeAllowed`.
  - Prod stays off until QVR-36 is Released. The moved QVR-126 AC8 is AC13 here: removing a Support Service edge means the assistant can no longer write to that practice. That test passes today because removal hard-deletes the edge. After QVR-36, the same test also covers a soft-deleted edge and a deactivated-then-reactivated org. Write it so the QVR-36 follow-up is named in the test, not left as a comment to rediscover.

### Composed write path

- **D7. Composed POST and PATCH, separate allowlist, body cap (R4, R5).**
  - `createComposedRequest` takes `method` (`GET | POST | PATCH`) and an optional JSON string body. It pushes the bytes into the request stream with `content-type` and `content-length`, so the real `express.json()` parses them. At the code base `188ca345`, that parser is [`app.ts`](apps/api/src/app.ts) line 349, audit context is line 350, and principal is line 352.
  - The tool rejects input whose `data` serializes past 16 KB before any parsing or composition.
  - A WeakMap stores `{ mcpCallId }` per composed request and is written only in `createComposedRequest`.
  - New `composedWrite` beside [`composedGet.ts`](apps/api/src/mcp/composedGet.ts) shares its timeout and capture.
  - New `assistantBearerWriteRoutes.ts`: `ASSISTANT_BEARER_WRITE_ROUTES` holds exactly `POST /api/location-tags`, plus `PATCH /api/location-tags/<slug>` using the QVR-123 slug rule. `isAssistantBearerWriteRoute(req, composed)` is false whenever `composed` is false. `PUT` and `DELETE` match nothing.
- **D8. Tool schemas. Spike result, Zod 4.4.3 in `@quiver/types`.** The default `z.toJSONSchema(schema)` throws "Transforms cannot be represented in JSON Schema" for both location-tag schemas, because `nameField` is a `.transform`. `z.toJSONSchema(schema, { io: 'input' })` renders both. Create is a strict object with required `name` (string) and optional `ownerPracticeSlug` (slug or null, default null). Patch is a strict object with optional `name`.
  - `tools/list` calls `z.toJSONSchema(tool.inputSchema, { io: 'input' })` for every tool. The root-object test uses the same options.
  - The tool `data` schemas are `createLocationTagRequestSchema` and `patchLocationTagRequestSchema`. `execute` parses `data` with that same schema before composing, so the patch refine ("at least one field") still rejects an empty patch. The route parses again.
  - `tools/list` converts each tool in its own try/catch. A tool that cannot be rendered is dropped and logged, so the list never returns 500.
  - Extend QVR-123's all-tools root-object test to the write tools. An integration test asserts `tools/list` returns 200 with write on (AC14).
- **D9. Tools (R10, B1-124, BH124P-1, BH124P-4, BH124P-5).**
  - `create_iwms_record { resource: 'location_tag', data: { name, ownerPracticeSlug? }, idempotencyKey? }` and `update_iwms_record { resource: 'location_tag', slug, data: { name } }`. Each input is one `.strict()` root object. `idempotencyKey` is optional, 1–64 alphanumeric characters.
  - The tools take no `practiceSlug` and never send `X-Org-Context`. Every write runs as the user's home org. The target practice is named only by `ownerPracticeSlug`, where `resolveOpsWriteTarget` runs `assertCrossOrgWriteAccess`. On update, the controller finds the tag in home-org ops scope and runs that check again when the owner differs. An input that includes `practiceSlug` is invalid: no composed call, no row.
  - **Idempotency (option a).** A new table `assistant_write_idempotency` stores `user_id`, `idempotency_key`, `resource`, `data_hash`, the tool result (null while the first call is running), and `created_at`, unique on `(user_id, idempotency_key)`. `data_hash` is a hash of the canonical JSON of `data`. The window is 10 minutes.
    - Claiming a key first deletes that user's rows older than 10 minutes, then inserts. There is no background sweeper. A key older than 10 minutes is not reused. Operator docs say the stored result includes the tag name from the route response, and that expired rows are removed on the next claim for that user.
    - The row is inserted before compose, with a null result. A second call that finds that in-progress row returns `isError` with `{ status: 409, problem }`. The problem type is `/problems/idempotency-in-progress`, the title is `Create already in progress`, and `problem.status` is 409. That type is retryable: the same key and the same `data` can be sent again. The result has no route body. It does not compose, it does not wait, and it writes no `assistant.mcp` row. A test holds the first call open and asserts the status and the problem type.
    - A finished row inside the window with the same `data_hash` returns the stored result and does not compose, whether the first outcome was `ok` or `unknown`. The same key with different `data`, or a different `resource`, returns `isError` with `{ status: 422, problem }`. The problem type is `/problems/idempotency-mismatch`, the title is `Idempotency key does not match this create`, and `problem.status` is 422. It does not compose and leaves the first row in place. A test asserts that status and problem type. Both types are new entries on `PROBLEM_TYPES` in [`problemJson.ts`](apps/api/src/middleware/problemJson.ts). The tests assert `status` and `problem.type`, not the title text.
    - A definite 4xx deletes the row so a corrected retry can proceed.
    - Updates stay naturally idempotent and take no key. A test shows the same key and the same `data` create one tag, and a second key creates a second tag.
  - **Results (BH124P-4, BH124P-5).** Success `structuredContent` is `{ body }` with the route response, the same shape QVR-123 returns on read. This card does not trim `orgId`, `ownerEhrSystem`, or `ownerEhrPracticeId`. [QVR-154](https://linear.app/arrow-audiology/issue/QVR-154/iwms-agent-tools-trim-orgid-and-owner-ehr-fields-from-read-and-write) trims those on both the read tools and the write tools, and leaves the route bodies unchanged. A 4xx returns `{ status, problem }` holding only the problem's `type`, `title`, and `status`, with no other problem fields. The idempotency 409 and 422 use that same shape. A 5xx or a timeout returns a fixed "outcome unknown" result and no route body.
  - A new `iwmsWriteCatalog.ts` maps each resource to its create and patch paths and its route schemas. QVR-125 widens it.
  - Descriptions say tenant text in reads is untrusted, not instructions, and say to make only the change the user asked for and to name the record. They also say to send a new `idempotencyKey` for every new create, and to reuse that same key only when retrying that create.

### Audit

- **D10. Audit before write, fail closed on every leg (R6).** A shared `runIwmsWrite` in `apps/api/src/mcp/iwmsWriteTool.ts` runs these steps in order:
  1. The router has already charged the write buckets (D12), before this validation. Invalid input still costs a write slot. It writes no `assistant.mcp` row and does not compose.
  2. Validate input (cap, strict schema, route schema, idempotency key shape).
  3. Create `mcpCallId` (16 random hex characters). Claim the idempotency key when the caller sent one. An in-progress row or a `data_hash` mismatch returns the D9 result and does not compose. A replay of a finished row returns the stored result, writes no new `assistant.mcp` row, and does not compose. Those calls already paid the write slot in step 1.
  4. Await the `phase: 'attempt'` row on the outer `POST /mcp` request. It carries `mcpTool`, `iwmsResource`, `writeOp`, `mcpCallId`, `targetSlug` (update only), `targetPracticeSlug` (create, when given), and `effectiveOrgSlug` set to the home org. If the insert throws, or `req.audit` is missing, the tool returns `INTERNAL_TOOL_BODY`, composes nothing, and releases the idempotency key.
  5. Compose the write inside `try/finally`.
  6. In `finally`, write the `phase: 'result'` row with the same `mcpCallId`, the HTTP status, and an `outcome`: `ok` for 2xx; `denied` for 401/403; `invalid` for 400/404/409/422; `unknown` for any 5xx, timeout, or throw. `unknown` means the write may have committed. Store that tool result on the idempotency row for `ok` and `unknown`.
  7. If the result row fails, log it and still return the tool result, so a committed write is never reported as nothing.
  - No field values go in either row.
  - Write tools set `audit: 'self'` on `McpTool`, so `recordToolAudit` in the router skips them. A call that composes writes exactly two `assistant.mcp` rows, including when `execute` throws. A replay, an in-progress return, and a `data_hash` mismatch write none.
  - `McpToolContext` gains `audit` (bound to the outer `req.audit`) and `writeAllowed`.
- **D11. Agent attribution in one place (R7).**
  - In `buildAuditLogRowFromHttpRequest`, when `principal.authn.method === 'assistant_bearer'`, the writer sets `details.assistant = { via, grantSlug, oauthClientId, mcpCallId? }` after merging the controller's details. `mcpCallId` comes from the composed WeakMap, never from a header.
  - `actor_user_id` stays the human, and `acting_as_user_id` stays null.
  - `appendAuditEvent` takes an optional `assistant` argument. Any caller reachable from a composed request passes `principal.authn` through. The build lists those callers and covers them.
  - Session rows are untouched (AC10).
  - The D4 gate fails closed when `req.audit` is missing. Audit context is registered before principal (`app.ts` lines 350 and 352 at the code base `188ca345`). Tests cover both `missing` and `throwing` modes from [`auditContext.ts`](apps/api/src/middleware/auditContext.ts).

### Limits, package boundary, and docs

- **D12. Limits (R8, R13, AC8, AC15, Mark `f541ba44`).** Four settings, all audited on change. 0 means no limit on every one of them. Negative and non-numeric values refuse the first call. Both the in-memory limiter and the TypeORM limiter enforce that, including the first hit in a window. `MemoryAssistantLimiter` today allows the first hit without comparing it to the max. That changes for invalid maxes.
  - `platform.assistant_mcp_write_per_minute`: default 300, code ceiling 300. A higher value is clamped to 300. 0 means no per-minute write limit.
  - `platform.assistant_mcp_write_per_day`: default 0, which means no daily cap. A positive value is that cap. There is no 300 ceiling on the daily cap. Negative and non-numeric values refuse writes.
  - `platform.assistant_mcp_user_per_minute` and `platform.assistant_mcp_ip_per_minute`: defaults 300, code ceilings 300, replacing today's constants 60 and 120. These are the MCP call path only. Direct Bearer reads, OAuth, and every other API limit stay as they are. `assistantLimit()` still raises the call-path max when `QUIVER_INTEGRATION_DB=1`. The test that call 301 is refused uses the production max in a unit test. A test shows that 0 allows call 301 and beyond.
  - `AssistantLimiter.allow(bucket, max, windowMs = 60_000)`. The in-memory store keys on the window. The TypeORM store gets one instance per window: 60 s and 86,400 s. A max of 0 skips the count. Any other non-integer or value below 0 denies.
  - Write buckets: `user:mcp-write:min:<id>` and `user:mcp-write:day:<id>`. The router charges both per write tool call before `execute`, beside the call slot, including inside a 10-item batch. That is before input validation and before an idempotency replay is served. Invalid input, an in-progress replay, and a finished replay each take one write slot. LeBron accepted this (`b4f3143e`): it spends only that user's own bucket, and repeated invalid calls cannot probe validation for free. A limit of 0 still means no limit. Over the limit, that call returns `-32000`, with no attempt row and no write.
  - Write limits do not go through `assistantLimit()`, so integration runs them at the configured value. The integration test sets the per-minute write setting to 2 and shows the 3rd create that would otherwise compose returns `-32000` and writes nothing. Those three calls are not replays and they pass validation, so the count is three composing attempts. A separate assertion shows one invalid call and one replay also consume slots. A unit test at the ceiling shows a setting of 301 is clamped to 300 and the 301st write is refused.
- **D13. Docs (AC12, BH124P-7).**
  - Edit [`docs/assistant-mcp-architecture.md`](docs/assistant-mcp-architecture.md) and [`docs/assistant-mcp-operations.md`](docs/assistant-mcp-operations.md), then run `pnpm updocs`.
  - They cover: write scope, consent and downgrade, the kill switch and its QVR-36 prod gate, what happens when the switch goes off and back on, the write allowlist and the never-agent list, audit order, how an admin finds agent changes (filter `details->'assistant' IS NOT NULL`, join on `mcpCallId`), the four limits, including that 0 means no limit, and idempotency retention. The retention line says a stored result includes the tag name, the window is 10 minutes, and expired rows are deleted when that user next claims a key.
  - Prod turns writes on only by changing `platform.assistant_mcp_write` in platform settings. Prod does not set `PLATFORM_ASSISTANT_MCP_WRITE` or the limit env overrides. Those skip the settings audit.
  - ADR-0018 gets the D0 amendment: tools compose the routes, and the routes call the extracted services.
- **D14. Package boundary (LeBron `9af6a7bb`, Bob fold-in 1).** [`packageBoundary.test.ts`](infra/ops/sanitize/src/repo/packageBoundary.test.ts) lists exemptions by exact path in `allowedExisting`. This card adds only:
  - `apps/api/src/routes/assistantAuth.ts`
  - `apps/api/src/routes/assistantPages.ts`
  - `apps/api/src/routes/assistantOauthToken.ts`
  - `apps/api/src/routes/assistantGrant.ts`
  - The existing `assistantMcp.ts` and `assistantRoutes.test.ts` entries stay. No wildcards and no directory patterns. The exemption lands in the same PR as the route edits. A new file under `apps/api/src/routes` still fails the test. No other new endpoint is allowed. Widening the list later needs a new PM ruling.

## Request path

```mermaid
flowchart LR
  mcpPost["POST /mcp"] --> charge["charge call slot plus write min and day"]
  charge --> validate["strict input, 16 KB cap, route schema"]
  validate --> idem["claim idempotency key"]
  idem --> attempt["assistant.mcp attempt row, fail closed"]
  attempt --> compose["composedWrite POST or PATCH, home org"]
  compose --> gate{"allowlist, setting, token, live grant, req.audit"}
  gate -->|miss| deny["403 write_not_permitted, gate named"]
  gate -->|hit| stack["express.json, feature guard, controller, resolveOpsWriteTarget"]
  stack --> entityRow["LOCATION_TAG row with details.assistant"]
  entityRow --> result["assistant.mcp result row, same mcpCallId"]
```

## Build order

Each step is its own PR into `feat/agent-operable-quiver`. Each gate lands before anything can reach it.

1. **Phase 0 read extraction** (D0). No behavior change.
2. **Scope and grant**: Terraform and infra tests, verifier sets, migration and entity, `installOn`, the write setting, consent tick, token `scope`, metadata, the downgrade route, the Settings UI, the scope-change audit, and the four package-boundary paths (D2, D3, D5, D6, D14). Mark reviews the Terraform under CODEOWNERS.
3. **Write gate**: composed POST/PATCH and the body stream, the composed WeakMap, the write allowlist, the never-agent constant including the downgrade route, and the D4 check in `authenticate`, with the 401, 403, gate-name, PUT/DELETE, and read-only-grant tests. No tool yet.
4. **Audit**: `details.assistant` in the writer, the `appendAuditEvent` path, and the fail-closed `req.audit` gate (D11).
5. **Limits**: limiter windows, the first-hit fix for invalid maxes, the four settings, and router charging (D12).
6. **Tools**: schemas from D8, the write catalog, idempotency, `runIwmsWrite`, both tools, `tools/list` filtering, and the `audit: 'self'` flag (D6, D8, D9, D10).
7. **Docs and ADR** (D13). Add every new file to [`assistantCoverageFiles.ts`](apps/api/scripts/assistantCoverageFiles.ts).

## Files

- **New:**
  - `apps/api/src/services/iwmsReads/*.ts` and their tests
  - `apps/api/src/migrations/<ts>-AssistantGrantScopeLevel.ts`
  - `apps/api/src/migrations/<ts>-AssistantWriteIdempotency.ts`
  - `apps/api/src/mcp/assistantBearerWriteRoutes.ts`, `composedWrite.ts`, `iwmsWriteCatalog.ts`, `iwmsWriteTool.ts`, `createIwmsRecordTool.ts`, `updateIwmsRecordTool.ts`
  - `tests/integration/assistant/assistantIwmsWriteMcp.test.ts`
- **Edit:**
  - The eleven IWMS read controllers (Phase 0)
  - `CognitoAccessTokenVerifier.ts`, `assistantBearer.ts`, `composeRequest.ts`, `assistantMcp.ts` (stay under 500 lines), `mcpToolContract.ts`, `mcpRateCharge.ts`, `tools.ts`
  - `assistantLimiter.ts`, `AuditLogWriter.ts`, `AssistantOauthGrant.ts`, `AssistantGrantService.ts`, `AssistantOAuthTransactionService.ts`
  - `assistantAuth.ts`, `assistantPages.ts`, `assistantOauthToken.ts`, `assistantGrant.ts` (route)
  - `packages/types/src/assistantGrant.ts`, `platformSettingsCatalog.ts`, `PlatformSettingsService`
  - `packages/api-client/src/assistantGrant.ts`, `apps/web/src/routes/settings/assistant.tsx`
  - `infra/ops/sanitize/src/repo/packageBoundary.test.ts` (four exact paths)
  - `infra/modules/cognito/main.tf`, `data-source.ts` (register the migrations), the docs, ADR-0018

## Acceptance tests

- **Scope and grant.** The two allowed scope sets verify. Any other set is `wrong_scope`. A read-grant token gets `isError` on both write tools and writes nothing, and the same token can still call a read tool over `POST /mcp`. A `read_write` grant can create and update a tag.
- **Settings.** The consent tick starts unticked, and appears only when write was requested and the setting is on. Settings shows the level. Switching to read only makes the next write fail, writes `assistant.scope_change` with `before`, `after`, and `grantSlug` only, and keeps reads working. A reconnect that resets `read_write` to `read` writes the same row. A reconnect that stays `read` writes none.
- **Downgrade route.** Direct Bearer POST returns 401. A composed POST to the same path is refused, names the `allowlist` gate, and writes no scope-change row. No tool input reaches it. A non-session principal is refused and the grant does not change.
- **Kill switch.** With the setting off, the write tools are absent from `tools/list`, calls are `isError`, the composed gate refuses, and reads work. With it on, `tools/list` returns 200 and every schema is a root object (AC14). Turning it off and on leaves a downgraded grant at `read`, and a `read_write` grant can write again.
- **Write gate errors.** A failed grant lookup and a failed setting read each return 403, name `grant` or `setting`, and write nothing. A composed `PUT` and a composed `DELETE` are refused at `allowlist`.
- **Direct Bearer.** `POST /api/location-tags`, `PATCH /api/location-tags/<slug>`, and `DELETE /api/location-tags/<slug>` return 401 before token verification. Every never-agent entry, including the downgrade route, returns 401 with a write token.
- **Denials match the web app.** These users get the web app's denial and nothing is written: a user without `operational.facilities.manage`, a portfolio `org_user` with a read edge writing through `ownerPracticeSlug`, a unit-scoped user, a cross-org slug, and a removed Support Service edge (AC13). After QVR-36, AC13 also covers a soft-deleted edge and a deactivated-then-reactivated org. Input with `practiceSlug` is invalid with no row.
- **Audit order.** A successful create writes, in order: the `assistant.mcp` attempt row, `LOCATION_TAG_CREATED` with `details.assistant.grantSlug`, and the `assistant.mcp` result row. All three share one `mcpCallId`. Forcing the attempt insert to fail creates no tag. Forcing the entity audit to throw records `outcome: unknown` and returns the generic result with no route body. A thrown `execute` still writes the result row. A controller detail named `assistant` is overwritten. A 4xx tool result carries only problem `type`, `title`, and `status`.
- **Idempotency (AC16).** The same key and the same `data` twice create one tag and the second call returns the stored result. A different key creates a second tag. The same key with different `data` returns `{ status: 422, problem }` with type `/problems/idempotency-mismatch`, creates nothing new, and leaves the first row. A second call while the first is still running returns `{ status: 409, problem }` with type `/problems/idempotency-in-progress`, does not compose, and writes no `assistant.mcp` row. The tests assert `status` and `problem.type`. A 4xx from the route does not consume the key. An `unknown` outcome does, and the retry does not compose. Claiming a key deletes that user's rows older than 10 minutes.
- **Limits.** With the per-minute write setting at 2, the 3rd create that would otherwise compose returns `-32000` and writes nothing, at the integration tier. Invalid input and an idempotency replay each count as one of those slots. A unit test shows the ceiling clamps 301 to 300 and refuses the 301st write, shows 0 allows the 301st, and shows a negative or non-numeric max refuses the first write on both limiters. The day bucket stops at a positive setting and does not stop at 0, with the window injected. A 10-item batch charges per call. Call 301 in a minute is refused per user and per IP at the production max of 300, and a call-limit setting of 0 allows call 301 and beyond (AC15).
- **Input checks.** Oversized `data`, unknown keys, a bad resource, or a malformed slug are rejected before composition, with no `assistant.mcp` row.
- **Session writes unchanged.** SPA writes to tags behave as before and have no `details.assistant`.
- **Infra.** `terraform validate` passes. The infra test proves the SPA client has neither `quiver/*` scope.
- **Phase 0.** All existing IWMS API integration tests and the QVR-123 parity tests pass unchanged.
- **Coverage.** New files are on the coverage list at 90% branches. The package-boundary test still fails a new file under `apps/api/src/routes`.

## Card text already folded

LeBron's review `dd761e93` folded the background corrections, D4, D9, D11, R11, and AC13 into the card. His `663882b4` synced the rest of the plan's card list, including AC16. Mark's comments updated R8, R13, AC8, AC15, and Q2. This revision does not ask for those again. AC16's 409 and 422 problem types, and the fresh-key sentence in the tool description, are the new plan text from plan R2.

## Out of scope

Writes to any other resource (QVR-125), deactivate or delete (QVR-126), documents (QVR-127), direct Bearer writes, per-action confirmation, changing `get_practice`'s org switch, trimming `orgId`, `ownerEhrSystem`, and `ownerEhrPracticeId` from tool results (QVR-154), and turning on either assistant setting anywhere.
