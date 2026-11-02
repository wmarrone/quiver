---
name: QVR-123 IWMS reads
overview: "QVR-123 plan for two read-only MCP tools that list and get IWMS records by composing one existing GET per call. New allowlist paths accept composed calls only. Tool payloads go in structuredContent only."
todos:
  - id: revert-mcp-json
    content: "Revert .cursor/mcp.json so it matches master. Do not gitignore it. Do not add an example file unless asked."
    status: completed
  - id: round-2-spot-check
    content: "This file is the round-2 spot-check copy. Bob and Blackhat re-read the must-fix list; no new review."
    status: pending
isProject: false
---

# QVR-123 read-only IWMS MCP tools

This file is the plan. It lives at `.cursor/plans/qvr-123_iwms_reads_cedaf934.plan.md` on branch `feature/qvr-123` (PR #73). Do not add a second plan file. The implementation PR builds what this file says and does not edit or delete it.

Base: quiver `master @ baaaeb88` (PR #73 base). Head at plan review: `b5055ba0`. Card: [QVR-123](https://linear.app/arrow-audiology/issue/QVR-123/agent-iwms-tools-15-read-only-list-and-get-for-iwms-records-mcp).

LeBron's consolidated plan review (2026-10-30, PR #73) is the list this revision follows. Bob's comment `6a24090c` and Blackhat's comment `49f9cf65` have the detail. Mark's calls are marked below. Round 2 is a spot-check of these fixes, with no new review.

No PHI in the plan, the PR, commits, or fixtures.

## MCP config

[`.cursor/mcp.json`](.cursor/mcp.json) matches master (BH123P-1). The personal `repo-explorer` entry is gone. A `.gitignore` line would not have removed it, because the file is already tracked. Do not add `.cursor/mcp.json.example` unless asked. rx stays in the user-level Cursor MCP config.

## Settled

Mark answered yes at 4:10 PM CT on 2026-10-30 (comment `bd6c2d1f`). QVR-123 ships its reads by composition. Extracting those reads out of the controllers moves to QVR-124 and is a hard precondition before QVR-124 starts.

The ADR-0018 amendment is accepted with these conditions: one GET per tool call, the route body unchanged apart from the cap, and the non-array exception only for the `org_profile` list. The amendment lands in the build PR, in [`docs/adr/0018-assistant-oauth-broker.md`](docs/adr/0018-assistant-oauth-broker.md), not in this plan PR. ADR-0019 is not needed. Mark accepted a narrowing of the trigger list, not a different decision.

**Mark: tool results go in `structuredContent` only.** No duplicate JSON text copy. This replaces the earlier "count both copies and leave the envelope" rule.

BH123-1 is closed. New routes are MCP-only. A direct Bearer call gets 401 before token verification and writes no `assistant.api` row.

If QVR-115 has already added `audit?` on `McpToolOutcome` when the build branch is cut, reuse that seam. Do not invent a second one.

## ADR-0018 amendment text

Add this after the 2026-10-21 amendment. The build copies this text. It covers both the existing direct routes the list tool composes and the new MCP-only routes. It does not say every GET is composed-only.

> **Amendment, accepted 2026-10-30 (QVR-123).** Read-only tools that make one allowlisted GET per tool call, and return that route body unchanged apart from a row and size cap, are exempt from the extraction triggers above. The GET is either an existing direct assistant route (`GET /api/org-profile`, `GET /api/locations`, `GET /api/operating-units`) or a route that accepts only a composed MCP request. The tool result is one JSON object of a stable shape. The route body sits inside that object. The only non-array route body is the `org_profile` list, and that body is not sliced into fields. The triggers still apply to any write tool, any tool that filters, joins, or aggregates across composed responses, any tool that needs its own repository query, and any tool that needs more than one composed request per call. The owned-row filter and the array-only rule above describe `get_practice` and `list_practices` and do not apply to these parity reads. Before the first write tool (QVR-124) merges, the reads that tools compose are extracted into services that both the controllers and the tools call. That extraction is a hard precondition of QVR-124.

## Locked decisions

- **D1. Two tools, one catalog.** `list_iwms_records` and `get_iwms_record`. Resource enum: `location`, `operating_unit`, `location_tag`, `org_profile`, `contact`, `vendor`, `equipment`, `vendor_contract`, `ops_license`, `document`. One module maps each resource to its list path, slug path, and allowed query keys. The allowlist, both tools, and the input checks read that map. A filter that resource does not accept is rejected before composition. Each tool call composes exactly one GET.
- **D2. Do not copy `filterOwned`.** The route body is nested unchanged inside the stable result object, except the list cap in D6. A network caller's ops-scope list stays the whole ops scope the controller already returns. These tools do not narrow rows.
- **D3. `org_profile` is list-only.** `GET /api/org-profile` returns one object and has no `/:slug` route ([`apps/api/src/routes/orgProfile.ts`](apps/api/src/routes/orgProfile.ts)). `list_iwms_records` with `resource: org_profile` composes that route. `get_iwms_record` rejects `org_profile` as invalid input (no `assistant.mcp` row). `includeDeactivated` on `org_profile` is rejected before composition.
- **D4. Contacts and vendors match the web app, with no org switch (B1-P123).** These tools never send `X-Org-Context`. They do not accept `practiceSlug`. An input that includes `practiceSlug` is invalid and makes no composed call. The composed GET runs as the user's home org, which is what IWMS web screens do ([`apps/web/src/hooks/useOrgContext.ts`](apps/web/src/hooks/useOrgContext.ts) does not send that header). Contact and vendor scope looks upward, so a Network user who could switch into a member practice would see that practice's names, emails, and phones. The web app never shows those rows. Ops-scope resources stay safe without a switch, because a Network's ops scope already includes member practices. `get_practice` is unchanged and may still send `X-Org-Context`. Document `ownerPracticeSlug` stays a query filter the document route already accepts. It is not an org-context switch. Operator docs name what reaches the assistant host: contact names, emails, and phones; location and practice tax IDs; vendor-contract account numbers.
- **D5. One MCP-only check, required flag (BH123-1, BH123P-3).** [`apps/api/src/middleware/assistantBearer.ts`](apps/api/src/middleware/assistantBearer.ts) already computes `const composed = isComposedRequest(req)` before the allowlist check. Pass that flag in. `isAssistantBearerReadRoute(req, composed: boolean)` takes `composed` as a required parameter and does not call `isComposedRequest` itself. New list and `/:slug` paths match only when `composed` is true. Direct Bearer on each of those paths returns 401 before the token is read and writes no `assistant.api` row. Existing direct routes stay direct for both flag values: `GET /api/org-profile`, `GET /api/locations`, `GET /api/operating-units`, `GET /api/ops-scope/practices`, `GET /api/definitions`. Unit-test both flag values on one composed-only key and one existing direct key. This match is a transport rule about which requests may carry an assistant token, not a permission (D11).
- **D6. Size cap on the serialized response (BH123P-2). Payload only in `structuredContent`.** Change `toolResult` in [`apps/api/src/routes/assistantMcp.ts`](apps/api/src/routes/assistantMcp.ts) so the payload is only in `structuredContent`. Do not also set `content` to `JSON.stringify` of that payload. This applies to every tool, including the existing four. Truncate inside the list tool so the result stays at or under **1,000 rows** and **140,000 characters of the actual serialized JSON-RPC response** (`JSON.stringify` of the object `toolResult` returns). Share one helper for that serialization so the cap and the test measure the same bytes, including envelope escaping. An uncut `body` is the route JSON. A cut list keeps the same object keys and puts the row prefix in `body`. Drop rows from the end until both limits hold. The `org_profile` list is the only non-array body. If that object exceeds the character budget, set `body` to null and `truncated` to true. Do not slice its fields. The hint is the static string `Narrow the list with a filter.` It never echoes a slug, a filter, or row data (BH123P-4). When nothing was cut, `hint` is null.
- **D7. Audit key.** Add an optional allowlisted `audit` field on `ok`, `failed`, and `denied` outcomes. `recordToolAudit` copies only `iwmsResource`. Successful and error calls for these tools set it to the enum value. These tools do not send `X-Org-Context`, so they do not produce a cross-org denial. Never log record bodies, record slugs, or filter values. `effectiveOrgSlug` stays the only slug. Invalid input, a missing composed principal (`INTERNAL_TOOL_BODY`), and a thrown compose timeout write no `assistant.mcp` row. A timeout is the existing `failureMessage` path in `handleMessage`. Pin that in a test. Keep `assistantMcp.ts` under 500 lines. Put the allowlist copy in [`apps/api/src/mcp/mcpToolContract.ts`](apps/api/src/mcp/mcpToolContract.ts) if the router would grow past a few lines.
- **D8. One rate-limit slot, and the remaining egress ceiling (BH123P-5).** No new bucket. Each call still costs one per-user slot (60/min) through `chargeMcpPost`. Composed reads skip the per-IP limit in `assistantBearer.ts`. The ceiling is about 60 calls per minute times 140,000 characters per user. The three existing direct list routes still skip this cap: `GET /api/locations`, `GET /api/operating-units`, and `GET /api/ops-scope/practices`. Say that in the D12 register row and in the operator docs.
- **D9. Descriptions.** Untrusted tenant text, not instructions, including `notes` and contact or vendor names. Results match what that user sees in the web app for their home org.
- **D10. Document bytes stay off.** `GET /api/documents/:slug/content` is not in the catalog. Neither are external credentials, org relationships, users, memberships, bulk import, location EHR links, or any write. None of the catalog responses carry an encrypted field. The encrypted column in this area, `external_credential.password` ([`docs/adr/0005-application-field-encryption.md`](docs/adr/0005-application-field-encryption.md)), stays off, so ADR-0005 condition 5 is untouched.
- **D11. No new guard ([`docs/adr/0004-feature-catalog-authorization.md`](docs/adr/0004-feature-catalog-authorization.md)).** Authorization stays the route's `requireFeature` / `requireAnyFeature` plus controller scope. The tools never check feature keys, roles, or org type themselves. Nothing here touches `FEATURE_KEYS`, grants, or `requireOrgType`. Platform-org users stay refused by the Bearer authenticator.
- **D12. Record the tradeoff (R0.5).** Add a row to the accepted tradeoff register in [`docs/dev/engineering-standards.md`](docs/dev/engineering-standards.md): no server-side pagination; lists cut at 1,000 rows or 140,000 characters of the serialized tool response, with `truncated: true`. Name the egress ceiling from D8, including that the three existing direct list routes skip the cap. Revisit when an assistant user hits the cap in normal use. Put a one-line comment at the cap code site pointing at that row.
- **D13. Root object schema, one result shape (B2-P123).** Each tool's Zod input is one `.strict()` object. No top-level discriminated union, `oneOf`, `anyOf`, or `allOf`. `z.toJSONSchema` of that schema has root `type: "object"`. Wrong filters for the chosen `resource` are still rejected in a refinement before composition. Success `structuredContent` for both new tools is always `{ body, truncated, hint }` with those three keys present. `body` is the route JSON (an array for list resources, the org-profile object for `org_profile`, the record object for get). It is never the top-level tool result. Errors stay `{ status, problem }` with `isError`. A unit test converts every `MCP_TOOLS` input schema, including the existing four, and asserts root `type: "object"` and no root combinator.

## Request path

```mermaid
flowchart LR
  mcpPost["POST /mcp"] --> tool["list or get tool"]
  tool --> composed["composedGet one GET"]
  composed --> gate{"required composed flag or existing direct route"}
  gate -->|miss| deny401["401 before token verify"]
  gate -->|hit| stack["home org, feature guard, controller scope"]
  stack --> cap["list cap on serialized response"]
  cap --> audit["one assistant.mcp row"]
```

No `X-Org-Context` on the composed GET.

## Catalog

Query keys are forwarded only when the caller set them. There is no `practiceSlug` and no `X-Org-Context`. `includeDeactivated=true` is sent only when true.

- `location` — `GET /api/locations` (already direct), `GET /api/locations/:slug` (composed-only). Query: `type` (`physical` | `virtual`), `includeDeactivated`.
- `operating_unit` — `GET /api/operating-units` (already direct), `GET /api/operating-units/:slug` (composed-only). Query: `includeDeactivated`.
- `location_tag` — `GET /api/location-tags` and `/:slug`, both composed-only. Query: `includeDeactivated`.
- `org_profile` — `GET /api/org-profile` (already direct). No query keys. List tool only.
- `contact` — `GET /api/contacts` and `/:slug`, composed-only. Query: `includeDeactivated`. Home-org rows only.
- `vendor` — `GET /api/vendors` and `/:slug`, composed-only. Query: `includeDeactivated`. Home-org rows only.
- `equipment` — `GET /api/equipment` and `/:slug`, composed-only. Query: `category` (`audiology` | `business`), `includeDeactivated`. The controller ignores an unknown `category` and returns every row (`equipmentController.ts` around the `category` check), so the schema enum is the only guard. Build the enum from the same shared constant behind `EQUIPMENT_CATEGORY_BY_KEY`, not a hand-typed list. Do the same for location `type` (`isLocationType`) and document `hostType`.
- `vendor_contract` — `GET /api/vendor-contracts` and `/:slug`, composed-only. Query: `includeDeactivated`.
- `ops_license` — `GET /api/ops-licenses` and `/:slug`, composed-only. Query: `includeDeactivated`.
- `document` — `GET /api/documents` and `/:slug`, composed-only. Not `/content`. Query: `includeDeactivated`, `scope` (`org` only), `hostType` (`org` | `location` | `equipment` | `vendor_contract` | `ops_license`), `hostSlug`, `ownerPracticeSlug`. `ownerPracticeSlug` is a document filter, not an org switch. Invalid combinations stay the route's 400, returned as `{ status, problem }`.

Slug match: `GET /api/<resource>/<slug>` with the resource segment exact lowercase, exactly two segments, and `<slug>` matching `/^[a-z0-9]{1,24}$/i`. No method or prefix case folding, no trailing slash, no extra segment. `/content`, `%2F`, and `//` miss. The key is `method + baseUrl + path`, the same key [`apps/api/src/mcp/assistantBearerRoutes.ts`](apps/api/src/mcp/assistantBearerRoutes.ts) already builds.

Replace all five index lookups with named constants. Adding an allowlist entry must not shift them.

- [`apps/api/src/mcp/getPracticeTool.ts`](apps/api/src/mcp/getPracticeTool.ts): `[0]` org profile, `[1]` locations, `[2]` operating units.
- [`apps/api/src/mcp/listPracticesTool.ts`](apps/api/src/mcp/listPracticesTool.ts): `[3]` ops-scope practices.
- [`apps/api/src/mcp/definitionsCatalog.ts`](apps/api/src/mcp/definitionsCatalog.ts): `[4]` definitions.

## Tool behavior

Schemas in [`packages/types/src/assistantGrant.ts`](packages/types/src/assistantGrant.ts), next to `practiceSlugField`. Keep `practiceSlugField` file-private. Do not put it on these two schemas.

- List input: one strict object. `resource` (all ten), optional `includeDeactivated`, and the optional filter keys from the catalog. A refinement rejects keys that resource does not accept.
- Get input: one strict object. `resource` except `org_profile`, required `slug` (same 1–24 alphanumeric rule, lowercased), optional `includeDeactivated`. No other keys.
- Compose with `composedGet`. Do not pass `xOrgContext`. 401 becomes `unauthorized`. Other 403, 404, and 400 become `isError` with `{ status, problem }` and one `assistant.mcp` row with `result: error`. Missing composed principal is `INTERNAL_TOOL_BODY` and no row.
- Success `structuredContent` is always `{ body, truncated, hint }`.
- Register both tools on `MCP_TOOLS` in [`apps/api/src/mcp/tools.ts`](apps/api/src/mcp/tools.ts).

## Commit order

The allowlist gate lands before any tool can call a new path.

1. Allowlist: required `composed` flag, named route constants, all five index call sites, slug matcher, 401 tests, and the composed-flag unit test. No new tool yet.
2. Catalog and both Zod schemas, plus the root-object schema test. That test covers the existing four tools as soon as it exists, and the two new tools once they are registered.
3. Both tools, the stable result shape, the serialized-response cap, the audit seam, and the Network contact and vendor test.
4. Docs: operator docs, identity ops section 5.1, the D12 register row, and the ADR-0018 amendment.

## Files

- New: `apps/api/src/mcp/iwmsRecordCatalog.ts` (paths and query keys), `listIwmsRecordsTool.ts`, `getIwmsRecordTool.ts`, `iwmsListCap.ts`.
- Edit: `assistantBearerRoutes.ts`. `assistantBearer.ts` passes the `composed` flag it already computed into `isAssistantBearerReadRoute`. `mcpToolContract.ts`. `assistantMcp.ts` (`toolResult` payload only in `structuredContent`; `recordToolAudit` copies `iwmsResource`). `getPracticeTool.ts`, `listPracticesTool.ts`, `definitionsCatalog.ts`, `tools.ts`, `packages/types/src/assistantGrant.ts`, `apps/api/scripts/assistantCoverageFiles.ts`.
- Docs, in the build PR: [`docs/assistant-mcp-architecture.md`](docs/assistant-mcp-architecture.md) and [`docs/assistant-mcp-operations.md`](docs/assistant-mcp-operations.md), then `pnpm updocs`. Do not hand-edit `apps/api/content/operator-docs/`. Docs list the tools, which paths are MCP-only, which existing routes stay direct, the data that leaves Quiver (D4), the egress ceiling (D8), and that document content stays off. Also update [`docs/identity-and-auth-operations.md`](docs/identity-and-auth-operations.md) section 5.1: add contact names, emails, and phones, and vendor-contract account numbers. Add the D12 register row and the ADR amendment.
- Tests: update the pinned `tools/list` in [`tests/integration/assistant/assistantMcp.test.ts`](tests/integration/assistant/assistantMcp.test.ts), and any assertion that the text content duplicates `structuredContent`. Put IWMS cases in `tests/integration/assistant/assistantIwmsMcp.test.ts` plus unit tests beside the new modules.

## Acceptance tests

- `tools/list` returns the existing four tools plus these two.
- Every registered tool's input schema converts to a root object with no root combinator.
- For each of the ten resources, `body` equals the session-cookie route body for the same user and home org, with no `X-Org-Context` on either side. For `org_profile`, that comparison is the list tool against `GET /api/org-profile`. Success always has keys `body`, `truncated`, and `hint`.
- A Network-level user does not receive member-practice contacts or vendors. Passing `practiceSlug` set to a member practice is invalid, makes no composed call, and returns none of those rows.
- A user missing the route's feature key gets `isError` with the route 403 body and one `assistant.mcp` row, `result: error`, `iwmsResource` set.
- A unit-scoped user gets the same rows as the web app, including documents hosted outside that unit.
- Direct Bearer 401 and no `assistant.api` row for every new list, every `/:slug`, `GET /api/documents/<slug>/content`, `GET /api/external-credentials`, `GET /api/org-relationships`, and POST, PATCH, and DELETE on IWMS routes. Existing direct list routes still succeed.
- A composed-only key is refused when `composed` is false and allowed when `composed` is true. An existing direct key is allowed for both values.
- Slug matcher rejects `/content`, a trailing slash, `%2F`, `//`, and a mixed-case resource prefix.
- A list over the cap returns `truncated: true`, the static hint, at most 1,000 rows, and a serialized JSON-RPC response of at most 140,000 characters. The hint contains no slug, filter, or row text.
- Unknown keys, a bad `resource`, `org_profile` on get, a bad `slug`, or `practiceSlug` are `isError` with no `assistant.mcp` row.
- Each success writes one `assistant.mcp` row with `iwmsResource` and zero `assistant.api` rows.
- Compose timeout (8s) returns the tool `failureMessage` and writes no `assistant.mcp` row.
- `equipment` with a `category` outside the enum, or `location` with a `type` outside the enum, is invalid input and makes no composed call.
- New files are in `assistantCoverageFiles.ts` and meet the 90% branch gate.

## Out of scope

Writes (QVR-124 through QVR-127), the controller extraction (precondition of QVR-124, not this card), document download, external credentials, org relationships, users and memberships, bulk import, location EHR links, IWMS Staff and Employment, any route-gate or controller response-shape change, changing `get_practice` org switching, and turning on `platform.assistant_mcp`.
