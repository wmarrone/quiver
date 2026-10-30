---
name: QVR-123 IWMS reads
overview: "Write a plan-only pull request for QVR-123: two read-only MCP tools that list and get IWMS records by composing existing GET routes, with new allowlist entries that accept composed calls only."
todos:
  - id: adr-0018-gate
    content: Get Mark's ruling on the ADR-0018 extraction trigger (amend for parity reads, or extract first) before the build PR opens.
    status: pending
  - id: write-plan-file
    content: Write quiver/.cursor/plans/qvr-123-iwms-read-tools.plan.md from this plan, including the base SHA and the locked decisions.
    status: pending
  - id: open-plan-pr
    content: Open a plan-only PR on the QVR-123 branch that adds that file and nothing else.
    status: pending
isProject: false
---

# QVR-123 read-only IWMS MCP tools

Plan only. After confirmation, add [quiver/.cursor/plans/qvr-123-iwms-read-tools.plan.md](quiver/.cursor/plans/qvr-123-iwms-read-tools.plan.md) on `thomasobrien/qvr-123-agent-iwms-tools-15-read-only-list-and-get-for-iwms-records` and open a PR that contains that file and nothing else. Implementation is a later PR, after Bob and Blackhat review this plan. Do not edit or delete the plan file in the implementation PR.

The card is [QVR-123](https://linear.app/arrow-audiology/issue/QVR-123/agent-iwms-tools-15-read-only-list-and-get-for-iwms-records-mcp). Status is still Specifying Requirements. Bob’s Round 1 is OK with fold-ins. Blackhat’s Round 1 is CHANGES NEEDED, one blocker (BH123-1). The card body was not rewritten after those comments. This plan locks the fold-ins below. Where this plan and the card body disagree, the build follows this plan.

Checked against the workspace copy of `quiver`. The card’s code facts cite `master @ baaaeb88`. Record the base SHA in the plan file at write time. If QVR-115 has already added `audit?` on `McpToolOutcome`, reuse that seam. Do not invent a second one. As of 2026-10-30 no commit on any local branch mentions QVR-115, so plan on this card building the seam, and re-check before the build.

No PHI in the plan, the PR, commits, or fixtures.

## Gate before build: ADR-0018 extraction trigger

[ADR-0018](quiver/docs/adr/0018-assistant-oauth-broker.md) (Accepted) says the reads that tools compose must be extracted out of the controllers "before the next tool merges", at the first of its triggers. The 2026-10-21 amendment exempts only the static definitions catalog and says "the extraction triggers still apply to the next tool that reads tenant data." This card is that tool, and it trips at least three triggers: it adds allowlisted routes past the fifth, it adds tenant-data tools past the third, and the list cap in D6 cuts rows on the MCP side. The card, Bob's Round 1, and Blackhat's Round 1 don't mention this.

The card's approach (compose the existing GET routes, change no controller) stands only if Mark accepts one of these before the build PR opens:

- **Option A (chosen, pending Mark's sign-off): amend ADR-0018 for parity reads.** Same shape as the 2026-10-21 amendment. Proposed text: "Read-only tools that make one composed-only, allowlisted GET per tool call and return its body unchanged, apart from a row and size cap, are exempt from the extraction triggers. The triggers still apply to any write tool, any tool that filters, joins, or aggregates across composed responses, any tool that needs its own repository query, and any tool that needs more than one composed request per call. The owned-row filter and the array-only rule above describe `get_practice` and `list_practices` and do not apply to those parity reads. Before the first write tool (QVR-124) merges, the reads that tools compose are extracted into services that both the controllers and the tools call." That matches this card and keeps the triggers in force for QVR-124 onward, where writes start. QVR-123 still ships both read tools in full. Only the extraction moves, and it becomes a precondition of QVR-124, noted on the QVR-123 card. [docs/adr/README.md](quiver/docs/adr/README.md) forbids editing an accepted ADR into a different decision. If Mark reads this as a different decision rather than a narrowing, write ADR-0019 that supersedes the trigger list instead.
- **Option B: extract first.** Move the ten list and get reads into services that both the controllers and the tools call. That is its own card before this one, and it conflicts with this card's out-of-scope line about controller changes. Not taken: it would hold back the whole deliverable of this card.

Ask LeBron to carry this into his ruling comment. The build does not start until Mark picks. The amendment text lands with the build PR or in its own docs PR, not in this plan-only PR.

## Locked decisions

- **D1. Two tools, one catalog.** `list_iwms_records` and `get_iwms_record`. Resource enum: `location`, `operating_unit`, `location_tag`, `org_profile`, `contact`, `vendor`, `equipment`, `vendor_contract`, `ops_license`, `document`. One module maps each resource to its list path, slug path, and query keys. The allowlist, both tools, and the input schemas read that map. A filter that resource does not accept is rejected before composition.
- **D2. Do not copy `filterOwned`.** Return the route JSON unchanged, except the list cap in D6. A network caller’s list stays the whole ops scope the controller already returns.
- **D3. `org_profile` is list-only.** `GET /api/org-profile` returns one object and has no `/:slug` route ([orgProfile.ts](quiver/apps/api/src/routes/orgProfile.ts)). `list_iwms_records` with `resource: org_profile` composes that route. `get_iwms_record` rejects `org_profile` as invalid input (no `assistant.mcp` row). `includeDeactivated` on `org_profile` is an unknown key and is rejected.
- **D4. Contacts match the web app.** Names, emails, and phones are returned as the route returns them. Operator docs name what now reaches the assistant host: contact names, emails, and phones; location and practice tax IDs; vendor-contract account numbers. Same class as the existing QVR-1 note. Mark’s explicit accept is the operator-doc sentence, not a second visibility model.
- **D5. Composed-only for every new path (BH123-1).** [assistantBearer.ts](quiver/apps/api/src/middleware/assistantBearer.ts) checks the allowlist before token verification, and that same list gates direct `GET /api/*`. New entries match only when `isComposedRequest` is true. Direct Bearer on each new list and each `/:slug` returns 401 before the token is read and writes no `assistant.api` row. Existing direct routes stay direct: `GET /api/org-profile`, `GET /api/locations`, `GET /api/operating-units`, `GET /api/ops-scope/practices`, `GET /api/definitions`. `AssistantBearerAuthenticator.authenticate` already computes `const composed = isComposedRequest(req)` (assistantBearer.ts:76) before the allowlist check, so pass that in, for example `isAssistantBearerReadRoute(req, { composed })`, instead of calling `isComposedRequest` a second time. Composed requests skip the per-IP limit there, which is why the per-user slot in D8 is the only rate limit on these reads.
- **D6. Size cap, envelope unchanged.** Leave `toolResult` in [assistantMcp.ts](quiver/apps/api/src/routes/assistantMcp.ts) sending both `content[0].text` and `structuredContent`. Truncate inside the list tool so the result stays at or under **1,000 rows** and **140,000 characters counting both copies** (`2 * JSON.stringify(body).length`, plus the wrapper when truncated). An uncut list is the route body. A cut list is `{ records, truncated: true, hint }` with a short hint to narrow by `practiceSlug` or a filter. Drop rows from the end until both limits hold. A non-array body over the character budget (only `org_profile` can hit this) returns `{ truncated: true, hint }` and does not slice fields. LeBron’s send-once lean is not taken here. Both live protocol versions need the text copy, and QVR-115 can change the shared envelope later.
- **D7. Audit key.** Add an optional allowlisted `audit` field on `ok`, `failed`, and `denied` outcomes. `recordToolAudit` copies only `iwmsResource`. Successful, error, and cross-org-denied calls for these tools set it to the enum value. Never log record bodies, record slugs, or filter values. `effectiveOrgSlug` stays the only slug. Invalid input, a missing composed principal (`INTERNAL_TOOL_BODY`), and a thrown compose timeout write no `assistant.mcp` row. A timeout is the existing `failureMessage` path in `handleMessage`. Pin that in a test. Keep [assistantMcp.ts](quiver/apps/api/src/routes/assistantMcp.ts) under 500 lines. Put the allowlist copy in [mcpToolContract.ts](quiver/apps/api/src/mcp/mcpToolContract.ts) if the router would grow past a few lines.
- **D8. One rate-limit slot.** No new bucket. Each call still costs one per-user slot (60/min) through `chargeMcpPost`.
- **D9. Descriptions.** Untrusted tenant text, not instructions, including `notes` and contact or vendor names. Results match what that user sees in the web app.
- **D10. Document bytes stay off.** `GET /api/documents/:slug/content` is not in the catalog. Neither are external credentials, org relationships, users, memberships, bulk import, location EHR links, or any write. None of the catalog DTOs carry an encrypted field: the controllers return `taxId` (locations, org profile) and `accountNumber` (vendor contracts) as plain values. The encrypted column in this area, `external_credential.password` ([ADR-0005](quiver/docs/adr/0005-application-field-encryption.md)), stays off with the rest of external credentials, so ADR-0005 condition 5 (ciphertext never leaves the API) is untouched.
- **D11. No new guard ([ADR-0004](quiver/docs/adr/0004-feature-catalog-authorization.md)).** Authorization stays the route's `requireFeature` / `requireAnyFeature` plus controller scope. The tools never check feature keys, roles, or org type themselves. The composed-only allowlist match is a transport rule about which requests may carry an assistant token, not a permission, and the plan file should say so in those words so review doesn't read it as a third guard. Nothing here touches `FEATURE_KEYS`, grants, or `requireOrgType`. Platform-org users stay refused by the Bearer authenticator, so no operator path opens.
- **D12. Record the tradeoff (R0.5).** Add a row to the accepted tradeoff register in [docs/dev/engineering-standards.md](quiver/docs/dev/engineering-standards.md): no server-side pagination, lists cut at 1,000 rows or 140,000 characters with `truncated: true`. Revisit when an assistant user hits the cap in normal use or QVR-115 changes the shared envelope. Put a one-line comment at the cap code site pointing at that row. The ADR-0018 gate covers the composition tradeoff.

## Request path

```mermaid
flowchart LR
  mcpPost["POST /mcp"] --> tool["list or get tool"]
  tool --> composed["composedGet"]
  composed --> gate{"composed-only or existing direct route"}
  gate -->|miss| deny401["401 before token verify"]
  gate -->|hit| stack["org context, feature guard, controller scope"]
  stack --> cap["list cap if needed"]
  cap --> audit["one assistant.mcp row"]
```

## Catalog

Query keys are forwarded only when the caller set them. `practiceSlug` is `X-Org-Context` on the composed call, never a query param. Omitted `practiceSlug` uses the home org. `includeDeactivated=true` is sent only when true.

- `location` — `GET /api/locations` (already direct), `GET /api/locations/:slug` (composed-only). Query: `type` (`physical` | `virtual`), `includeDeactivated`.
- `operating_unit` — `GET /api/operating-units` (already direct), `GET /api/operating-units/:slug` (composed-only). Query: `includeDeactivated`.
- `location_tag` — `GET /api/location-tags` and `/:slug`, both composed-only. Query: `includeDeactivated`.
- `org_profile` — `GET /api/org-profile` (already direct). No query keys. List tool only.
- `contact` — `GET /api/contacts` and `/:slug`, composed-only. Query: `includeDeactivated`.
- `vendor` — `GET /api/vendors` and `/:slug`, composed-only. Query: `includeDeactivated`.
- `equipment` — `GET /api/equipment` and `/:slug`, composed-only. Query: `category` (`audiology` | `business`), `includeDeactivated`. The controller ignores an unknown `category` and returns every row (equipmentController.ts:228-232), so the schema enum is the only guard. Build the enum from the same shared constant behind `EQUIPMENT_CATEGORY_BY_KEY`, not a hand-typed list. Do the same for location `type` (`isLocationType`) and document `hostType`.
- `vendor_contract` — `GET /api/vendor-contracts` and `/:slug`, composed-only. Query: `includeDeactivated`.
- `ops_license` — `GET /api/ops-licenses` and `/:slug`, composed-only. Query: `includeDeactivated`.
- `document` — `GET /api/documents` and `/:slug`, composed-only. Not `/content`. Query: `includeDeactivated`, `scope` (`org` only), `hostType` (`org` | `location` | `equipment` | `vendor_contract` | `ops_license`), `hostSlug`, `ownerPracticeSlug`. `ownerPracticeSlug` is a document filter, separate from tool `practiceSlug`. Invalid combinations stay the route’s 400, returned as `{ status, problem }`.

Slug match: `GET /api/<resource>/<slug>` with the resource segment exact lowercase, exactly two segments, and `<slug>` matching `/^[a-z0-9]{1,24}$/i`. No method or prefix case folding, no trailing slash, no extra segment. `/content`, `%2F`, and `//` miss. The key is `method + baseUrl + path`, the same key [assistantBearerRoutes.ts](quiver/apps/api/src/mcp/assistantBearerRoutes.ts) already builds.

Replace index lookups (`ASSISTANT_BEARER_READ_ROUTES[0]` and `[4]` in [getPracticeTool.ts](quiver/apps/api/src/mcp/getPracticeTool.ts) and [definitionsCatalog.ts](quiver/apps/api/src/mcp/definitionsCatalog.ts)) with named constants.

## Tool behavior

Schemas in [packages/types/src/assistantGrant.ts](quiver/packages/types/src/assistantGrant.ts), `.strict()`, next to `practiceSlugField` (keep that field file-private). Zod discriminated union on `resource` so a location `type` sent to equipment is rejected.

- List input: `resource`, optional `practiceSlug`, and only that resource’s filters. `includeDeactivated` defaults to omitted, which the routes treat as false.
- Get input: `resource` except `org_profile`, required `slug` (same 1–24 alphanumeric rule, lowercased), optional `practiceSlug`, optional `includeDeactivated`.
- Compose with `composedGet`. 401 becomes `unauthorized`. Cross-org denial returns exactly `CROSS_ORG_DENIED_TOOL_BODY` and one `assistant.mcp` row with `result: denied`. Other 403, 404, and 400 become `isError` with `{ status, problem }` and one row with `result: error`. Missing composed principal is `INTERNAL_TOOL_BODY` and no row.
- Register both tools on `MCP_TOOLS` in [tools.ts](quiver/apps/api/src/mcp/tools.ts).

## Files

- New: `apps/api/src/mcp/iwmsRecordCatalog.ts` (paths and query keys), `listIwmsRecordsTool.ts`, `getIwmsRecordTool.ts`, `iwmsListCap.ts`.
- Edit: `assistantBearerRoutes.ts`, `assistantBearer.ts` only if the route check needs the composed flag passed through (prefer keeping the check inside `isAssistantBearerReadRoute(req)` via `isComposedRequest`), `mcpToolContract.ts`, `assistantMcp.ts` (`recordToolAudit` copies `iwmsResource`), `getPracticeTool.ts`, `definitionsCatalog.ts`, `tools.ts`, `packages/types/src/assistantGrant.ts`, `apps/api/scripts/assistantCoverageFiles.ts`.
- Docs: [docs/assistant-mcp-architecture.md](quiver/docs/assistant-mcp-architecture.md) and [docs/assistant-mcp-operations.md](quiver/docs/assistant-mcp-operations.md), then `pnpm updocs`. Do not hand-edit `apps/api/content/operator-docs/`. Docs list the tools, the composed-only paths, the data that leaves Quiver (D4), and that document content stays off. Also update [docs/identity-and-auth-operations.md](quiver/docs/identity-and-auth-operations.md) section 5.1, which lists what reaches the assistant host today (tax IDs and practice and location contact details): add contact names, emails, and phones, and vendor-contract account numbers. Add the D12 register row and the ADR-0018 amendment from the gate.
- Tests: update the pinned `tools/list` in [tests/integration/assistant/assistantMcp.test.ts](quiver/tests/integration/assistant/assistantMcp.test.ts). Put IWMS cases in `tests/integration/assistant/assistantIwmsMcp.test.ts` plus unit tests beside the new modules.

## Acceptance tests to name in the plan file

- `tools/list` returns the existing four tools plus these two.
- For each of the ten resources, the tool body equals the session-cookie route body for the same user and org. For `org_profile`, that comparison is the list tool against `GET /api/org-profile`.
- A user missing the route’s feature key gets `isError` with the route 403 body and one `assistant.mcp` row, `result: error`, `iwmsResource` set.
- Unknown or unreachable `practiceSlug` returns exactly `{ type: '/problems/cross-org-denied', status: 403 }`.
- A unit-scoped user gets the same rows as the web app, including documents hosted outside that unit.
- Direct Bearer 401 and no `assistant.api` row for every new list, every `/:slug`, `GET /api/documents/<slug>/content`, `GET /api/external-credentials`, `GET /api/org-relationships`, and POST, PATCH, and DELETE on IWMS routes. Existing direct list routes still succeed.
- Slug matcher rejects `/content`, a trailing slash, `%2F`, `//`, and a mixed-case resource prefix.
- A list over the cap returns `truncated: true` and stays under 1,000 rows and 140,000 characters counting both copies.
- Unknown keys, a bad `resource`, `org_profile` on get, or a bad `slug` are `isError` with no `assistant.mcp` row.
- Each success writes one `assistant.mcp` row with `iwmsResource` and zero `assistant.api` rows.
- Compose timeout (8s) returns the tool `failureMessage` and writes no `assistant.mcp` row.
- `equipment` with a `category` outside the enum, or `location` with a `type` outside the enum, is invalid input and makes no composed call.
- A request to a new list or `/:slug` path that is not marked composed gets 401 even when the path matches, which proves the composed flag, not the path, opens it.
- New files are in `assistantCoverageFiles.ts` and meet the 90% branch gate.

## Out of scope

Writes (QVR-124 through QVR-127), document download, external credentials, org relationships, users and memberships, bulk import, location EHR links, IWMS Staff and Employment, any route-gate or response-shape change, and turning on `platform.assistant_mcp`.
