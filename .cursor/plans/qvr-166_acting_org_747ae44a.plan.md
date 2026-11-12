---
name: QVR-166 acting org
overview: Let an assistant act as any active membership the user already has, named by `orgSlug` on the tool call, with the same org, flags, and IWMS reach the web app uses after an org switch. A revoked web hat stops falling back to the default org.
todos:
  - id: strict-membership
    content: Strict mode on resolveHomeOrgForUser; web 403, hat clear, membership_revoked audit; client resets cache and opens the switcher
    status: completed
  - id: agent-channel
    content: Acting org on ComposedMarker; Bearer rebuilds per composed call; router pre-check; orgSlug on every tool schema; list_my_orgs
    status: completed
  - id: uncap-iwms
    content: Uncap both resolveOpsScope walks so IWMS reads, practice list, and the write owner lookup share one set; keep support-service coverage
    status: completed
  - id: audit-binding
    content: actingOrgSource on assistant.mcp rows; bind acting org into idempotency dataHash and deactivation token lookup hash
    status: completed
  - id: docs-tests
    content: Consent sentence, architecture and operations docs, updocs, and the AC integration and web tests
    status: completed
isProject: false
---

# QVR-166: acting org on the agent payload

Branch is [`feat/agent-operable-quiver`](https://github.com/arrow-audiology/quiver/pull/87) at `04dec970`. No new tables or columns. KPI tools stay on QVR-115; this card ships the shared `orgSlug` field, the consent sentence (KPI clause included), and the acting-org audit key. AC2 is not this change.

## How a call chooses an org

```mermaid
sequenceDiagram
  participant Agent
  participant Mcp as POST_mcp
  participant Router
  participant Bearer as assistantBearer
  participant Route as allowlisted_route
  Agent->>Mcp: tools/call orgSlug optional
  Mcp->>Bearer: no marker, default org
  Bearer-->>Mcp: refuse if default org dead or platform
  Mcp->>Router: schema then strict membership
  Router->>Route: composed request, marker holds acting org
  Route->>Bearer: strict rebuild for that org only
  Bearer-->>Agent: same body as a web session on that org
```

Omitted `orgSlug` stays the user's default org (`users.org_id`). Agents never inherit `session.activeOrgId`. A bad slug, an inactive org, a non-member, a grant-only target, and the platform org are one body: `CROSS_ORG_DENIED_TOOL_BODY`. No slug in the body or in the `assistant.mcp` row.

## 1. Strict membership, one resolver

Add an explicit `strict` option to [`resolveHomeOrgForUser`](apps/api/src/services/users/UserOrgMembershipService.ts) (lines 99–143) and to [`buildPrincipalForUser`](apps/api/src/services/auth/buildPrincipalForUser.ts). Do not add a second resolver. `principal.ts` calls `buildPrincipalForUser`, which today returns `Principal | null`, so the kind has to come out of that function.

`buildPrincipalForUser` returns the same union. On `ok` it builds the principal as it does now. On `miss` it returns `{ kind: 'miss' }` and does not build one. On `no_principal` it returns `{ kind: 'no_principal' }`. Non-strict mode never returns `miss`. The resolver falls back inside, which is today's behavior.

- The resolver returns `{ kind: 'ok'; home: ResolvedHomeOrg } | { kind: 'miss' } | { kind: 'no_principal' }`. Do not overload `null`. `buildPrincipalForUser` maps `ok.home` to `{ kind: 'ok'; principal }`. `principal.ts` and the composed Bearer rebuild switch on that kind.
- When a chosen org is passed (web: `activeOrgId`; agent: slug), one query joins this user's active membership to an active org. That query does not read the default membership. A miss is `kind: 'miss'`, never the default org. The platform org never matches.
- Keep the existing check that the default org row is active (`user.org` missing or `deactivatedAt` set is `no_principal`). That check stays first. Do not add a default-membership check before the hat. Today a live non-default hat returns at lines 111–128, before the default-membership lookup at lines 131–136, so a dead default membership does not stop a web session that is already on another live org. Strict mode must keep that.
- When nothing is chosen, keep today's default-org path. A dead default membership is `no_principal`. On the agent that is `org_deactivated`, because the outer `POST /mcp` principal is built on the default org first. On the web, with no hat set, it is the existing 401. A web session whose hat is a different live membership is `ok` and keeps serving. Add that web test.
- Flags (`isAdmin`, `isProvider`, and the non-clinical scope `buildPrincipalForUser` already loads) come only from the membership that was resolved.

Web, in [`principal.ts`](apps/api/src/middleware/principal.ts) lines 83–103: today a stale hat is cleared and the request continues as the default org. Drop the `requestedActiveOrgId !== sessionHome.orgId` comparison. Branch on the result kind. When `activeOrgId` is set, `kind: 'miss'`, and the user is not impersonating:

- Respond `403` `application/problem+json`, type `/problems/active-org-unavailable`, title "Active organization no longer available", no slug and no detail. Put the constant in [`packages/types/src/api/session.ts`](packages/types/src/api/session.ts) and export it from the package index. [`problemJson.ts`](apps/api/src/middleware/problemJson.ts) and the web client import that constant. Do not put a web-session problem type in `assistantGrant.ts`, and do not match a string literal in the client.
- Clear `session.activeOrgId` in that request. If the session save fails, still return the 403 and do not serve data.
- Write one `ACTIVE_ORG_CHANGED` row with `reason: 'membership_revoked'`, the cleared org as from-org, and no to-org. [`POST /api/me/active-org`](apps/api/src/controllers/meController.ts) keeps today's row and does not gain `reason`. Audit context is already mounted before principal ([`app.ts`](apps/api/src/app.ts) lines 361–363), so `req.audit` exists here. Pass the default-org principal only as the audit actor. Do not assign it to `req.principal`.
- The from-org is the cleared `activeOrgId`. Include its slug only when that org row still exists. Do not copy the fallback principal's slug into `fromOrgSlug`: after today's silent fallback that slug is the default org, not the hat that was cleared.
- Do not call `next()`, so the response has no default-org data.
- `kind: 'no_principal'` stays today's 401. That is a dead default org, or no hat and a dead default membership. It is not the revoked-hat case.
- Who passes `strict: true`: the customer path in `principal.ts` when `activeOrgId` is set and the user is not impersonating, and the Bearer composed rebuild. While impersonating, `principal.ts` stays non-strict so the actor still falls back to their default org. The target's hat is applied later.
- Who stays non-strict, with today's fallback: [`sessionPrincipal.ts`](apps/api/src/services/auth/sessionPrincipal.ts) lines 48 and 76, and [`impersonation.ts`](apps/api/src/middleware/impersonation.ts) line 105. Adapting those calls to the union is fine only when a miss still falls back. Do not terminate impersonation, and do not send the customer 403. The card leaves act-as out of scope. If the target hat should fail closed, that is a separate note for Mark, not this build.
- [`vcpPrecomputeAccess.ts`](apps/api/src/services/workQueue/vcpPrecomputeAccess.ts) also calls `buildPrincipalForUser`. It stays non-strict. Read `ok` and treat the other kinds as today's `null`.
- [`principal.test.ts`](apps/api/src/__tests__/middleware/principal.test.ts) "clears invalid activeOrgId when not impersonating" currently expects `next()` after the clear. It must expect this 403 and no `next()`. Add a web test: a dead default membership plus a live non-default hat still serves that hat.

`GET /auth/session` stays outside that middleware and stays non-strict, so a stale hat still falls back to the default org. [`computeNeedsOrgSelection`](apps/api/src/services/users/UserOrgMembershipService.ts) is already true when two or more memberships remain and the hat is not one of them, and [`ProtectedRoute.tsx`](apps/web/src/routes/ProtectedRoute.tsx) already sends the user to `/auth/select-org?next=…`. Add a test that `GET /auth/session` with a stale hat returns the default org and `needsOrgSelection: true`, and that `ProtectedRoute` then redirects. One membership left means the next request runs as the default org. After an API 403 clears the hat, the refetched session follows the same flag.

`principal.ts` still skips the customer 403 while `actingAsUserId` is set, because that hat belongs to the target and this card does not change act-as. The assistant still cannot impersonate.

Client, so a revoked hat cannot keep showing the old org: in [`AppQueryClientProvider.tsx`](apps/web/src/AppQueryClientProvider.tsx), do not retry an `ApiError` of this type. On that error, reset the query cache the same way an org switch does and refetch the session. [`packages/api-client`](packages/api-client/src/client.ts) already exposes `type`; no per-screen handler.

## 2. Agent channel

[`ComposedMarker`](apps/api/src/mcp/composeRequest.ts) gains the resolved acting org id next to `mcpCallId`. Only `createComposedRequest` writes it. No header carries it. A direct Bearer request and the outer `POST /mcp` cannot set it.

The router cannot reach that marker on its own. Tools call [`composedGet`](apps/api/src/mcp/composedGet.ts) and [`composedWrite`](apps/api/src/mcp/composedWrite.ts), and those are what call `createComposedRequest`. Add `actingOrgId: number | null` to `McpToolContext` and to both compose option types, and pass it through. `null` means `orgSlug` was omitted: the marker has no acting org and Bearer keeps the default path. A number is the resolved membership id, not the slug. The field is required, so a tool that forgets it does not typecheck and silently run as the default org. Naming the default org's own slug is `chosen`. Only an omitted field is `default`.

Hash and token lookup never bind `null`. They bind the effective acting org id: `marker.actingOrgId ?? principal.homeOrgId`. Naming the default org and omitting `orgSlug` then carry the same id. Add a test that a key used with the default slug replays as a match against the same call with the slug omitted.

The membership pre-check stays inside `handleMessage`. [`chargeMcpPost`](apps/api/src/routes/assistantMcp.ts) at line 412 already counts known tool calls before that function runs (line 454). A denied `orgSlug` is a known tool, so it consumes one slot of the 300/min ceiling. Do not move the pre-check above the charge. AC12 includes denied calls.

[`assistantBearer.ts`](apps/api/src/middleware/assistantBearer.ts) lines 212–219:

- Outer `POST /mcp` still builds the principal with no acting org. `null` stays `org_deactivated`. `homeOrgType` platform stays `operator_not_allowed`, before `orgSlug` is considered, whatever slug was sent.
- A composed request with a marker calls `buildPrincipalForUser` with `strict: true` for that org. Do not pre-populate `homeFinancialTree` or `effectiveOrgAdmission` in that rebuild. [`orgContext.ts`](apps/api/src/middleware/orgContext.ts) lines 71–73 set both on each composed request, from the acting org, after the principal exists. Nothing is copied from the outer principal. Add a test that a composed call's principal shares no object with the outer principal. `kind: 'miss'`, `kind: 'no_principal'` (the default org dies mid-call), and a built org that is not the marker org are all `403` `/problems/cross-org-denied` with type and status only, so the tool outcome stays `denied`. Do not use `active-org-unavailable` here. That type is the web hat signal. This one is what `isCrossOrgDenied` already matches. The outer `POST /mcp` build stays non-strict, so its `no_principal` is still `org_deactivated`.

Router, in [`assistantMcp.ts`](apps/api/src/routes/assistantMcp.ts) `handleMessage`, before `tool.execute`, for every tool:

- Run the tool's Zod schema. A malformed `orgSlug` (the existing 1–24 alphanumeric rule) is `invalid`, no membership query, no composed call, no audit row.
- A well-formed `orgSlug` runs the strict check once. A miss returns `denied` with `CROSS_ORG_DENIED_TOOL_BODY` under the outer default-org principal.
- Put the resolved id on `ctx.actingOrgId` for `execute`. The router also keeps that org for the audit row.

Do not map every composed 403 to `denied`. A missing feature and "write not permitted" are `/problems/forbidden` ([`featureGuards.ts`](apps/api/src/services/authz/featureGuards.ts), [`assistantBearer.ts`](apps/api/src/middleware/assistantBearer.ts) line 322). Those stay `failed` on reads, with `result: 'error'`, and writes keep today's `{ status, problem }` envelope. Only `isCrossOrgDenied` becomes `kind: 'denied'`, `CROSS_ORG_DENIED_TOOL_BODY`, and `result: 'denied'`.

[`getPracticeTool.ts`](apps/api/src/mcp/getPracticeTool.ts), [`listPracticesTool.ts`](apps/api/src/mcp/listPracticesTool.ts), and [`definitionsCatalog.ts`](apps/api/src/mcp/definitionsCatalog.ts) already branch on `isCrossOrgDenied`. [`readIwmsResource`](apps/api/src/mcp/iwmsReadTool.ts) does not: any non-200, including this 403, becomes `failed`. It has to check `isCrossOrgDenied` first and stop. `get_practice` already returns `denied` with no merged body when any of its three calls is cross-org-denied. Keep that, and pass `actingOrgId` into those calls.

[`runIwmsWrite`](apps/api/src/mcp/iwmsWriteTool.ts) already labels every 403 `denied`, then wraps the route body. A cross-org-denied compose instead returns the fixed body, audits `outcome: 'denied'`, and releases the idempotency claim so nothing is stored. Other 403s stay wrapped. [`decideIdempotencyRow`](apps/api/src/services/assistant/assistantWriteIdempotency.ts) already returns the in-progress 409 before it compares the hash. Leave that order, so a mismatched replay while the first create is still running stays 409.

If the tool returns `denied` with no auditable composed principal (the membership died before Bearer attached one), the router still writes the `assistant.mcp` row from the org it resolved at pre-check. That row is not skipped.

`X-Org-Context` on outer `POST /mcp` stays 400. Change the message at line 49 to `X-Org-Context not supported on /mcp; use orgSlug or practiceSlug`.

`get_practice` keeps optional `practiceSlug`. The server still sets it on the composed requests only (lines 71–78). Membership is checked first. The target is admitted only from the acting org through `resolveMergedOrgAdmission`. Missing, inactive, and unreachable targets stay one collapsed body.

## 3. `orgSlug` on every current tool

One optional field in [`packages/types/src/assistantGrant.ts`](packages/types/src/assistantGrant.ts), same name and rule, spread into every tool schema except `list_my_orgs` (empty strict object). That covers `get_practice`, `list_practices`, `list_definitions`, `get_definition`, and all six IWMS tools. Definitions do not vary by org; the acting org only changes which org's feature gate the existing definitions route applies.

New file [`apps/api/src/mcp/listMyOrgsTool.ts`](apps/api/src/mcp/listMyOrgsTool.ts). Register it in [`MCP_TOOLS`](apps/api/src/mcp/tools.ts) at the front of the read tools, before `get_practice`, so `tools/list` shows it with the other reads. It is not a write. No inputs. One composed `GET /api/me/orgs`, added as composed-only in [`assistantBearerRoutes.ts`](apps/api/src/mcp/assistantBearerRoutes.ts) (not on the direct-read list). Payload only in `structuredContent`. Measure the result with `serializedToolResultLength` and cap it the way the other read tools do. Failures go through `projectToolProblem`.

The tool returns `{ orgs: [{ slug, name, roleLabel, isDefault }] }`. `roleLabel` is Admin, else Provider, else Member, from that membership. `isDefault` is true only when the org id equals `users.org_id`, and exactly one row is default. Drop `orgId`, `orgType`, `ehrSystem`, `ehrPracticeId`, `isAdmin`, and `isProvider`. [`listActiveMembershipsForUser`](apps/api/src/services/users/UserOrgMembershipService.ts) does not drop the platform org, so the tool filters it out. Inactive rows are already absent from that query. Description: "List the organizations you can work in. Pass one slug as orgSlug on any other tool to act as that organization, the same as switching organizations in Quiver. Leave orgSlug out to use your default organization."

AC8 asserts a field-name snapshot with none of those stripped keys at any depth, exactly one `isDefault: true`, and that every listed slug passes the pre-check, including the default slug.

## 4. Uncap the IWMS walk once

Mark's read ruling and the QVR-36 write-lookup removal are the same code change. Do not point IWMS at `financialTreeForViewer`: that tree is empty for a support-service org and includes stakeholder practices that IWMS and writes exclude.

[`collectDownwardPractices`](apps/api/src/services/operational/resolveOpsScope.ts) already treats `maxDepth: null` as uncapped (the financial walk). Pass that at the two IWMS walks:

- line 98, the caller's own portfolio and holding walk
- line 179, inside `collectSupportServiceCoverage` (start depth is 1, so the default of 5 would still cap a client network)

Leave `collectSupportServiceCoverage` in the union. Leave contact and vendor reads on [`resolveMasterDataScope`](apps/api/src/services/operational/resolveMasterDataScope.ts). Leave `assertEffectiveOrgWriteAccess` / `resolveMergedOrgAdmission` as the write gate. [`resolveOpsWriteTarget`](apps/api/src/services/operational/opsScopeWriteTarget.ts) line 64 then looks up the owner in the uncapped scope, so a practice past hop 5 is no longer 404 before admission.

`ORG_NETWORK_MAX_DEPTH` and `CrossOrgAccessResolver.MAX_HIERARCHICAL_DEPTH` stay 5 for the operator subgraph and the grant walk.

The read rule is the spec's rule: a practice is readable exactly when an owner-practice write would pass. Writes already call `assertEffectiveOrgWriteAccess` (`resolveMergedOrgAdmission`) and then require the owner to be in this scope. Uncapping the scope removes the hop cap on both sides. It is not a second admission. Do not replace the set with the financial tree. Support-service coverage stays in the scope because that is the set writes already search, and the financial tree is empty for a support-service org. Stakeholder edges are not on this walk.

A parity test on one deep fixture is part of the change, not a follow-up. The fixture has a portfolio chain past hop 5, a support-service coverage practice, and a stakeholder edge. Every practice in the uncapped ops scope must pass the same owner-write check a write uses. The stakeholder practice must be absent. If any in-scope practice fails the write check, that is a defect: do not ship a read that reaches further than the write. AC22 fails on that gap.

The walk is one relationship query and one org query per network node, bounded by the caller's portfolio chain. Session, `GET /api/me`, and `resolveEffectiveFeatures` already run it. Chains of five hops or fewer cost the same as today. A longer chain adds one query pair per extra network. That is cheap enough to leave on those requests. Do not add a cache.

`operationalScopeOrgCount` moves with the walk. Leaving the count capped would hide facilities and equipment for a network whose practices sit past hop 5 while the lists returned rows. The group-membership cascade also stops pruning a member past hop 5. That is intended: a practice the walk can see stays a member.

| Call | What | Verdict |
| --- | --- | --- |
| `resolveOpsScope.ts:98` | Portfolio walk inside `resolveOpsScope` | Moves. Pass `maxDepth: null`. |
| `resolveOpsScope.ts:135` | `resolveOpsScopeOrgIds` delegates here | Moves with every caller below. |
| `resolveOpsScope.ts:179` | Support-service client walk, start depth 1 | Moves. Pass `maxDepth: null`, or a client network stays capped at four more hops. |
| `opsScopeWriteTarget.ts:64` | Write owner lookup before admission | Moves. This is the QVR-36 cap. |
| `iwmsReads/opsScopePractices.ts:15` | Practice list | Moves. |
| `iwmsReads/orgProfile.ts:105` | Profile `ownerPracticeSlug` | Moves. |
| `iwmsReads/documents.ts:118` | Document host lookup | Moves. |
| `iwmsReads/documents.ts:206` | Document get in scope | Moves. |
| `iwmsReads/documents.ts:217` | Document owner practice | Moves. |
| `iwmsReads/locations.ts:205` and `:268` | Location list and get | Moves. |
| `iwmsReads/equipment.ts:150` and `:202` | Equipment list and get | Moves. |
| `iwmsReads/operatingUnits.ts:123` and `:150` | Operating-unit list and get | Moves. |
| `iwmsReads/locationTags.ts:51` and `:88` | Location-tag list and get | Moves. |
| `iwmsReads/vendorContracts.ts:185` and `:252` | Vendor-contract list and get | Moves. |
| `iwmsReads/opsLicenses.ts:158` and `:219` | Ops-license list and get | Moves. |
| `locationController.ts:460` and `:722` | Location update and deactivate lookup | Moves. |
| `equipmentController.ts:325` and `:591` | Equipment update and deactivate lookup | Moves. |
| `operatingUnitController.ts:206`, `:272`, `:422` | Operating-unit update, members, deactivate | Moves. |
| `locationTagController.ts:156` and `:232` | Location-tag update and deactivate lookup | Moves. |
| `vendorContractController.ts:478` and `:876` | Vendor-contract update and deactivate lookup | Moves. |
| `opsLicenseController.ts:424` and `:725` | Ops-license update and deactivate lookup | Moves. |
| `externalCredentialController.ts:116` and `:294` | Ops half of credential host and visibility | Moves. Vendor hosts at lines 101–114 stay on master data. |
| `expandOperatingUnit.ts:148` | Group member must be in scope | Moves. |
| `groupMembershipCascade.ts:84` | Prune members outside scope | Moves. |
| `vcpPlanService.ts:1568` and `:1635` | Plan bind and breakout, same set as location lists | Moves. |
| `sessionPrincipal.ts:122` | Session `operationalScopeOrgCount` | Moves. Same walk. See the cost note. |
| `meController.ts:114` | `GET /api/me` count | Moves. Same walk. |
| `resolveEffectiveFeatures.ts:35` | Hide facilities and equipment when the count is 0 | Moves. Same walk. |
| `vcpOrgRollupService.ts:209` | Financial tree walk | Stays. Already `maxDepth: null`. Do not route IWMS through it. |

These do not call the three functions. They stay for the reason given:

- Contact and vendor reads on `resolveMasterDataScope`, and their write gates. Upward-only.
- `financialTreeForViewer`, KPI membership, and the financial-dashboard PHI gate.
- `resolveMergedOrgAdmission` in org-context, session PHI, and the operator-graph overlay. It stays the write gate. It does not become the IWMS id list.
- `resolveOpsContainmentGraph`, `walkContainmentDown`, and `getSubgraph`. Planner arrangement and the operator graph. `ORG_NETWORK_MAX_DEPTH` and `MAX_HIERARCHICAL_DEPTH` stay 5 for those.

Test call sites update expectations. They are not a production move: `resolveOpsScope.test.ts`, `vcpOrgRollupService.test.ts` (lines 262, 378, 382, including the deep-practice absence assert), `practiceRollupScope.test.ts`, `orgRelationships.api.integration.test.ts` (lines 447, 462, 918), and `softDeleteEdgesOfDeactivatedOrgs.integration.test.ts` line 197.

## 5. Audit and write binding

Add `actingOrgSource: 'default' | 'chosen'` to `McpAuditDetails` / `mcpAuditDetailFields`. Do not add the QVR-115 keys here.

- The router stamps `actingOrgSource` on every row it writes, from whether this call included `orgSlug`. Tools do not each remember the key. A chosen call with no `practiceSlug` has both `actor_org_id` and `effective_org_id` equal to the acting org, because that principal was built for it.
- R6 amended per the card comment. On `get_practice` with `practiceSlug`, `actor_org_id` is the acting membership and `effective_org_id` is the practice that was read, the same split a web session records. `details.effectiveOrgSlug` is that practice. Every other chosen call keeps both columns equal to the acting org. AC10's both-columns check runs on a chosen IWMS call or `list_practices`, not on `practiceSlug`. Composed requests write no `ACTIVE_ORG_CHANGED` row. Assert that.
- A rejected `orgSlug` is audited from the outer default-org principal with `actingOrgSource: 'default'`, `result: 'denied'`, and no requested slug. Web `ACCESS_DENIED` / `CROSS_ORG_DENIED` rows keep `requestedOrgSlug`.
- Self-audited writes go through [`toolAuditLog`](apps/api/src/mcp/mcpDeactivatePost.ts), which closes over the outer principal and stamps `effectiveOrgSlug` from it. The attempt row is written before compose, so it cannot discover the org from the composed response. Build that callback with the principal the router already resolved. Both the attempt and the result row then carry the acting org.

Idempotency: fold the effective acting org id (`marker.actingOrgId ?? principal.homeOrgId`), user id, grant id, and resource into the existing `dataHash` in [`assistantWriteIdempotency.ts`](apps/api/src/services/assistant/assistantWriteIdempotency.ts). Never hash `null`. Hash the org id, not the slug and not `chosen` / `default`. No new column. After the first create finishes, a replay under another org or grant is the existing 422. An in-flight replay stays the existing 409 because the in-progress check runs before the hash compare. A denied composed call releases the claim and does not store a result.

Deactivation tokens: issue and claim both take that same effective org id, never `null`. Preview stores `sha256` of the raw token plus that id in the existing `char(64)` primary key and returns the raw token to the agent. Deactivate, a later tool call, hashes the presented token with the org id resolved for that call. The same membership finds the row. Another org finds nothing and gets `CONFIRMATION_REFUSAL_BODY`. Do not edit the sanitizer map notes.

Changing the hash and the token lookup invalidates in-flight idempotency rows and unredeemed deactivation tokens at deploy. That is accepted. It is the one non-audit difference for default-org calls under AC3. A key created before deploy does not replay after deploy. PR 87 has not shipped, so there is no production row to migrate.

Limits stay per user. Choosing an org does not get a bucket.

## 6. Consent and docs

In [`assistantPages.ts`](apps/api/src/routes/assistantPages.ts) lines 104–106, the read sentence becomes "is asking to read practice, location, and operating-unit data, financial and operational KPI totals, and metric definitions as you, in any organization you belong to". The write sentence ends with the same "in any organization you belong to" clause. Existing grants are not re-consented. Update the consent test strings.

The settings page does not render that consent sentence. Its reach copy is the paragraph in [`assistant.tsx`](apps/web/src/routes/settings/assistant.tsx) (about line 252): "Let an AI assistant read your practice profile, locations, and operating units." Extend that paragraph with the same reach, including KPI totals, metric definitions, and any organization the user belongs to, so the page does not contradict the consent screen. There is no separate scope-description string in [`assistantScope.ts`](apps/api/src/services/assistant/assistantScope.ts); the operator docs carry that wording.

Edit the docs under `docs/` only. `pnpm updocs` refreshes `apps/api/content/operator-docs/`. Do not hand-edit that copy. Update `assistant-mcp-architecture.md` and `assistant-mcp-operations.md`, plus [`docs/identity-and-auth-architecture.md`](docs/identity-and-auth-architecture.md) §4.1 (no silent hat fallback on the customer's own session; do not describe an impersonation change), §8.4 (the revoked-hat audit), and §11 (the new problem type). Replace the default-home sentences at architecture lines 54, 60, 62, and 101. Record `orgSlug`, `list_my_orgs`, the single denial, `actingOrgSource`, both `get_practice` fields, the hash binding, and that agents never send `X-Org-Context`.

Also correct the IWMS sentences that still say the practice walk stops at 5 hops: [`docs/iwms-operations-and-portfolio-scoping.md`](docs/iwms-operations-and-portfolio-scoping.md) (group-unit cascade) and the matching prune sentence in `docs/identity-and-auth-operations.md`. Leave the grant-walk "five hops" alone, in the identity docs and in [`docs/persona-capabilities.md`](docs/persona-capabilities.md). That ceiling is `MAX_HIERARCHICAL_DEPTH`, and this card does not change it.

## 7. Tests

New integration file under `tests/integration/assistant/` for the cases below. A feature-gate 403 on `list_definitions` stays `failed` with `result: 'error'`, so the new denial branch does not swallow it.

- AC1 includes a user who is admin in non-default N and not admin in default A. An admin-only write with `orgSlug` N succeeds. The same write with `orgSlug` omitted is refused.
- AC5(b) hooks between the composed calls of one `get_practice` and between the composed calls of one IWMS write. Both return `denied` with `CROSS_ORG_DENIED_TOOL_BODY`. Assert no mixed-org body and no IWMS row written.
- AC6 includes a user who is unit-scoped in N and unrestricted in A. Acting as N is unit-scoped.
- AC8 is the field snapshot, exactly one default, every listed slug choosable, and a deactivated default membership refusing every tool.
- AC10's both-columns check is an IWMS call or `list_practices`. Also assert composed requests write no `ACTIVE_ORG_CHANGED` row.
- AC11 is 422 after finish, 409 in flight, and a token under the other org. A key with the default slug replays against the same call with the slug omitted.
- AC12 counts denied calls against the one 300/min ceiling.
- AC17 compares `get_practice` results only. `actingOrgSource` differs when the slug is passed, so the audit rows are not part of that equality.
- AC22 is a practice more than five hops down that can be listed, got, updated, previewed, and deactivated, plus the parity test above.

AC3 is the existing suites plus one no-`orgSlug` comparison per tool. `actingOrgSource: 'default'` is the audit addition. The hash and token-lookup change is the other accepted difference, called out in section 5. AC7 is a unit test that the marker is not readable from a header, plus the outer 400 message, plus a compose call that asserts `actingOrgId` was stored, plus the composed principal sharing no object with the outer principal. AC13 extends the all-tools schema test. AC14 is the operator-docs copy check. AC21 is an API integration test and a Vitest + Testing Library test that the shared problem-type constant skips retry, resets the query cache, refetches the session, and `ProtectedRoute` lands on `/auth/select-org?next=…`. The principal middleware unit test, the dead-default-membership-plus-live-hat test, and the stale-hat `GET /auth/session` fallback test are part of AC21.

AC2 waits for QVR-115. Support-service IWMS parity is AC20; the KPI half of AC20 waits with AC2.
