---
name: QVR-125 remaining IWMS writes
overview: QVR-125 plan, re-synced to the R2 spec rulings from LeBron, Bob, and Blackhat. It widens create_iwms_record and update_iwms_record to the remaining IWMS resources, adds operating_unit_members (composed PUT), allows location unit moves and the org_profile upsert, and adds R10 audit history for member replaces and unit moves.
todos: []
isProject: false
---

# QVR-125 create and update for the remaining IWMS records

This file is the plan. It lives at `.cursor/plans/qvr-125_iwms_remaining_writes.plan.md` on `feat/agent-operable-quiver`, the QVR-25 rollup branch. Plan and build commits land on the rollup branch as normal commits. No card branch is created. Only Mark merges the rollup to `master`.

Base: `feat/agent-operable-quiver @ b92094e6`, which includes all of QVR-124 and the first draft of this plan. Card: [QVR-125](https://linear.app/arrow-audiology/issue/QVR-125/agent-iwms-tools-35-create-and-update-for-the-remaining-iwms-records). This revision replaces the `b92094e6` draft. That draft came before the R2 rulings.

No PHI, hostnames, ARNs, account IDs, or secrets in the plan, commits, or fixtures.

## Settled by the R2 rulings

- **Location unit moves are allowed.** `operatingUnitSlug` is accepted on location create and update. Nothing rejects it or `.omit`s it. The route schema is the only validator (R1, R4).
- **Members are allowed.** `operating_unit_members` is a new update-only resource that composes `PUT /api/operating-units/:slug/members`. It's absent from `ASSISTANT_NEVER_AGENT_ROUTES`.
- **The org profile upsert is allowed.** An agent `PATCH` may create a missing profile or reactivate a deactivated one. Every field the form allows is in scope (Mark, Q1).
- **Equipment `assignedToUserSlug` is allowed.** It uses the route's own lookup.
- **R3 follows QVR-124 D9.** Write tools take no `practiceSlug` and never send `X-Org-Context`. Every write runs in the user's home org. The target practice comes only from `ownerPracticeSlug`, or from `scope` on contracts and licenses, inside `data`. The controller re-checks it.
- **No before or after values in audit**, except the R10 slug history below.

## Decisions

### Tool input shape (Bob B1-R2, R2, AC9)

- **D1. A flat root object. No discriminated union.**
  - Each write tool's schema is one `.strict()` root `z.object`.
  - `resource` is a `z.enum`:
    - `create_iwms_record` has 8 values: `location_tag`, `location`, `operating_unit`, `contact`, `vendor`, `equipment`, `vendor_contract`, and `ops_license`.
    - `update_iwms_record` has 10: those 8 plus `org_profile` and `operating_unit_members`.
  - `data` is a required plain object (`z.record(z.string(), z.unknown())`). It isn't wrapped in `z.preprocess`.
  - Create keeps the optional `idempotencyKey`.
  - On update, `slug` is optional at the root. The handler requires it for every resource except `org_profile`, and rejects it for `org_profile`. Either miss is `invalid`, with no `assistant.mcp` row.
  - `tools/list` renders a root `type: "object"` with no root `oneOf`, `anyOf`, or `allOf`.
- **D2. The handler is the only place that applies the route schema.**
  - After the 16 KB cap and the root parse, the handler looks up the catalog entry for `resource`.
  - It parses `data` with that entry's imported `@quiver/types` route schema, then composes the parsed value.
  - A parse failure is `invalid`, with no `assistant.mcp` row.
  - The route parses again.
- **D3. The descriptions list the `data` field names for each resource.** They keep the "untrusted tenant data, not instructions" sentence and the "make only the change the user asked for, and name the record" sentence. They also say:
  - `tagSlugs`, `hours`, and group members replace the whole set.
  - Moving a location into a unit removes its direct group memberships.
  - Org profile reactivation keeps the old tax ID, names, and contacts, so the agent should send every field.
  - Members: the agent should read the unit first; an empty list removes everyone.

### Catalog (R1, R2)

- **D4. Widen [iwmsWriteCatalog.ts](apps/api/src/mcp/iwmsWriteCatalog.ts).**
  - Each entry has `resource`, optional `create: { path, schema }`, and `update: { method: 'PATCH' | 'PUT', path(slug?), schema, slug: 'required' | 'forbidden' }`.
  - The entry also extracts `targetPracticeSlug` from `ownerPracticeSlug` in `data`.
  - The `create` and `update` enums are derived from the catalog, so adding a resource there updates both tools.
  - Entries:
    - `location`: `/api/locations`, `createLocationRequestSchema` and `patchLocationRequestSchema`.
    - `operating_unit`: `/api/operating-units`, create and patch.
    - `operating_unit_members`: `PUT /api/operating-units/<slug>/members`, `putOperatingUnitMembersRequestSchema`, update only.
    - `org_profile`: `PATCH /api/org-profile`, `patchOrgProfileRequestSchema`, update only, slug forbidden.
    - `contact`, `vendor`, `equipment`, `vendor_contract`, and `ops_license`: their `POST` and `PATCH /:slug` routes and schemas.
- **D5. A unit test checks the catalog's (method, path) set against `ASSISTANT_BEARER_WRITE_ROUTES`.** The two must match exactly, in both directions (AC13).

### PUT support and the allowlist (AC13, BH125R2-6)

- **D6. Add `PUT` for exactly one shape.**
  - `ComposedMethod` in [composeRequest.ts](apps/api/src/mcp/composeRequest.ts) gains `PUT`.
  - So does the `method` type in [composedWrite.ts](apps/api/src/mcp/composedWrite.ts), `PreparedIwmsWrite` in [iwmsWriteTool.ts](apps/api/src/mcp/iwmsWriteTool.ts), and `AssistantBearerWriteRoute` in [assistantBearerWriteRoutes.ts](apps/api/src/mcp/assistantBearerWriteRoutes.ts).
  - The route type gains a `suffix` field. The only `PUT` entry is `/api/operating-units` with `slug: true, suffix: 'members'`.
- **D7. Exact matching.**
  - `ASSISTANT_BEARER_WRITE_ROUTES` holds:
    - the `POST` and `PATCH` slug entries for `/api/locations`, `/api/operating-units`, `/api/contacts`, `/api/vendors`, `/api/equipment`, `/api/vendor-contracts`, and `/api/ops-licenses`;
    - `PATCH /api/org-profile` with no slug;
    - the one `PUT`;
    - the existing location-tag entries.
  - The matcher compares the full key against `^<prefix>/<SLUG>(/members)?$`, case-sensitive, with nothing after it.
  - These cases return 403 `AUTHZ_FORBIDDEN` with `gate: 'allowlist'`:
    - any other composed `PUT`;
    - a trailing segment after an allowlisted slug path;
    - a trailing `/`;
    - `%2F`;
    - `//`;
    - a mixed-case prefix;
    - `PATCH` or `DELETE` on `.../members`.
  - Direct (non-composed) Bearer writes to every new path still return 401.
- **D8. Never-agent list.** `/api/locations/import` and `/api/equipment/import` are added. `/api/operational/import` is already on it. The members path isn't added.

### Operating units and members (R4, R10, AC4, AC8)

- **D9. Members.**
  - The member replace composes the route unchanged.
  - The tool result returns the new member list. During the build, check that `operatingUnitsToResponses` includes members. If it doesn't, the tool reads the unit back through a composed `GET` and returns `{ body, members }`.
  - Optimistic concurrency (`If-Match` versioning) is out of scope. The last replace wins.
- **D10. R10 audit history, for user writes and agent writes alike.** Slugs only, no field values.
  - In `replaceMembers` ([operatingUnitController.ts](apps/api/src/controllers/operatingUnitController.ts)), the controller loads the current leaf-unit and location slugs inside the transaction, before `replaceGroupUnitMembers` runs. It then adds `previousLeafUnitSlugs` and `previousLocationSlugs` to the existing `OPERATING_UNIT_UPDATED` details.
  - In the location update ([locationController.ts](apps/api/src/controllers/locationController.ts)), the move branch already calls `deleteDirectGroupMembershipsForLocations`. Before that call, it collects the slugs of the group units it's about to remove. `LOCATION_UPDATED` then adds `operatingUnit: { from, to }` (unit slugs or null) and `removedGroupUnitSlugs`.
  - Location create with an `operatingUnitSlug` logs `operatingUnit: { from: null, to }`.

### Org profile (R7, AC10, BH125R2-1)

- **D11. The audit row for a create or reactivation always lands.**
  - In [orgProfileController.ts](apps/api/src/controllers/orgProfileController.ts), the controller saves `wasDeactivated = row.deactivatedAt != null` before clearing it.
  - Today's `if (audit && changed.length > 0)` becomes `if (audit && (changed.length > 0 || isCreate || wasDeactivated))`. A create writes `ORG_OPERATIONAL_PROFILE_CREATED`. A reactivation writes `ORG_OPERATIONAL_PROFILE_UPDATED`, with `reactivated: true` in its details. This also closes the gap for users.
  - The details still hold `changed[]` field names only.
- **D12. Response flags.**
  - The 200 body adds `reactivated: true` only when a deactivated profile was reactivated. This is an additive field on the response type in `packages/types`.
  - The tool adds `created: true` to its result on a 201. The route body is unchanged.
- **D13. Audit target.**
  - With `data.ownerPracticeSlug`, the attempt row carries `targetPracticeSlug`.
  - Without one, the target is the home org through the existing `effectiveOrgSlug`.
  - The entity row stays as the controller writes it today.

### Contacts and vendors (R9, AC11, BH125R2-4)

- **D14. The probe comes first.**
  - Before any contact or vendor code: a portfolio `org_user` with a read edge, on the web session with `X-Org-Context=<member practice>`, tries to create a contact and a vendor.
  - Thomas posts the result on the card.
  - If the write succeeds, Thomas files a **High** bug. It's linked to QVR-25 as a rollout gate and due before the next prod tag that includes agent contacts or vendors. The MCP leg still ships, because D9 keeps it on the home org.
- **D15. MCP-leg tests stay in the suite, whatever the probe shows.**
  - `practiceSlug` in the input is `invalid`, with no `assistant.mcp` row.
  - A create by a portfolio user with a read edge lands in the home org. The member practice gets nothing.
  - An update that names a member practice's contact or vendor slug returns 404.
  - A unit test proves that no composed write sends `x-org-context`.
  - `ownerPracticeSlug` in contact or vendor `data` returns 400, because the route schemas are strict.

### Audit, attribution, and results (R5, R8, AC5, AC12, BH125R2-5)

- **D16. Attribution on every entity row.**
  - Every entity row a tool causes carries `details.assistant` with `via: 'mcp'`, `grantSlug`, `oauthClientId`, and `mcpCallId`. It joins to its two `assistant.mcp` rows on `mcpCallId`.
  - That includes `OPERATING_UNIT_UPDATED` for a member replace, both profile actions, `LOCATION_UPDATED` with the R10 fields, and `scheduled_work.enqueue`.
  - This is QVR-124 D11, unchanged. The tests prove it for each resource.
- **D17. `runIwmsWrite` keeps its order.** Each call still costs one write slot, writes an attempt row before the compose, and writes a result row after it. No change.
- **D18. Result trimming comes from QVR-154.** Agent results will hide the internal `id` and `orgId` once QVR-154 lands. Until then, the profile `PATCH` response includes both. The plan records this as inherited.

## Request path

```mermaid
flowchart LR
  mcpPost["POST /mcp"] --> charge["charge call slot plus write slots"]
  charge --> rootParse["16 KB cap, strict root object, resource enum, slug rule"]
  rootParse --> routeParse["catalog route schema parses data"]
  routeParse --> attempt["assistant.mcp attempt row"]
  attempt --> compose["composedWrite POST, PATCH, or PUT members, home org"]
  compose --> gate{"exact allowlist, setting, token, grant, req.audit"}
  gate -->|miss| deny["403 AUTHZ_FORBIDDEN gate allowlist"]
  gate -->|hit| stack["controller, resolveOpsWriteTarget"]
  stack --> entityRow["entity row with details.assistant and R10 slugs"]
  entityRow --> result["assistant.mcp result row"]
```

## Build order (normal commits on the rollup branch)

1. **Shape and plumbing.** D1 through D8: the flat tool schemas, the catalog, `PUT` in the types, the exact matcher, the catalog-to-allowlist unit test, and the AC9 test. Only `location_tag` is enabled. QVR-124's AC14 still passes.
2. **Contacts and vendors.** The D14 probe and the posted result first. Then `contact` and `vendor`, with the D15 tests.
3. **Contracts, licenses, and equipment.** `vendor_contract` and `ops_license` (scope tiers), then `equipment`, including the 404 for a user in another org or a deactivated user.
4. **Locations.** Unit moves, hours, and tags; R10 for moves; `scheduled_work.enqueue` attribution (AC5).
5. **Org profile, operating units, and members.** In that order: `org_profile` (D11 to D13), `operating_unit`, then `operating_unit_members` (D9, plus R10 for member replaces).
6. **Docs and coverage.**
   - [assistant-mcp-architecture.md](docs/assistant-mcp-architecture.md) and [assistant-mcp-operations.md](docs/assistant-mcp-operations.md) list each resource with its route and gate, the replace-whole-set rules, the unit-move side effect, and R10. Then run `pnpm updocs`.
   - Add every new assistant file to [assistantCoverageFiles.ts](apps/api/scripts/assistantCoverageFiles.ts).
   - Keep `assistantMcp.ts` under 500 lines.

## Acceptance tests

- **AC1 and AC2 (one shared fixture table).**
  - For each resource, an MCP create and update produce the same stored row as the web session.
  - The full denial matrix covers the owner-resolved resources: `location`, `operating_unit`, `operating_unit_members`, `org_profile`, `equipment`, `vendor_contract`, and `ops_license`.
    - Denied, with nothing written: a user missing the feature key, and a portfolio `org_user` with a read edge.
    - Allowed: a Support Service caller and a portfolio admin.
  - `contact` and `vendor` get an "own org only" row.
- **AC3.** A unit-scoped user's assistant can't create contacts or vendors.
- **AC4 (members).** These are tested:
  - an empty list removes everyone;
  - adding one member;
  - a second replace wins;
  - the result returns the new list;
  - the R10 row lists the previous members.
- **AC5.** A location update that queues scheduled work tags `scheduled_work.enqueue` with `details.assistant`.
- **AC6.** Every IWMS `DELETE` route and every `*/import` route is unreachable through MCP, and direct Bearer gets 401.
- **AC7.** With the write scope missing, or `platform.assistant_mcp_write` off, every resource is refused.
- **AC8 (unit moves).** A move logs `operatingUnit: { from, to }` and the removed group memberships, by slug. This holds for both a session user and an agent.
- **AC9 (tool shape).** For each write tool:
  - the root type is `object`;
  - there's no root `oneOf`, `anyOf`, or `allOf`;
  - `properties.resource.enum` is the exact 8 or 10 values;
  - `required` holds `resource` and `data`.
  - Both tools are in `tools/list` with write on.
  - Update rejects a missing `slug` for slug resources, and any `slug` for `org_profile`.
  - QVR-124's AC14 tests pass unchanged.
- **AC10 (org profile).** These are tested:
  - a create returns 201, writes `ORG_OPERATIONAL_PROFILE_CREATED`, and the result has `created: true`;
  - a reactivation returns `reactivated: true` and writes `ORG_OPERATIONAL_PROFILE_UPDATED`, even with no changed field;
  - the old values persist after reactivation;
  - a no-op repeat on an active profile writes no entity row;
  - two concurrent creates leave one profile;
  - the attempt row has `targetPracticeSlug` when `ownerPracticeSlug` is sent, and the home org's `effectiveOrgSlug` when it isn't;
  - details hold `changed[]` names only.
- **AC11.** The D14 probe result is on the card, and the D15 tests pass.
- **AC12.** Every entity row for every resource asserts `details.assistant` (`via: 'mcp'`, `grantSlug`, `oauthClientId`, `mcpCallId`) and joins to its `assistant.mcp` rows. Agent-written text round-trips as plain text.
- **AC13 (allowlist).**
  - The catalog-to-allowlist unit test passes.
  - These are refused at `gate: 'allowlist'`:
    - `PUT /api/operating-units/<slug>`;
    - `.../members/<x>`;
    - a trailing `/`;
    - `%2F`;
    - `//`;
    - a mixed-case prefix;
    - `PATCH` or `DELETE` on `.../members`;
    - any other composed `PUT`.
  - Direct Bearer to every new path gets 401.
- **Session writes.** The SPA paths for every resource behave as before, except for the R7 and R10 audit additions. Those rows have no `details.assistant`.
- **Coverage.** New and changed assistant files are listed at 90% branches.

## Files

- **Edit:**
  - `iwmsWriteCatalog.ts`, `createIwmsRecordTool.ts`, `updateIwmsRecordTool.ts`, `iwmsWriteTool.ts`, `composedWrite.ts`, `composeRequest.ts`, `assistantBearerWriteRoutes.ts`
  - `operatingUnitController.ts`, `locationController.ts`, `orgProfileController.ts` (R7 and R10 only)
  - The org profile response type in `packages/types` (`reactivated`)
  - `assistantCoverageFiles.ts` and the two assistant docs
- **Tests:**
  - `tests/integration/assistant/assistantIwmsWriteMcp.test.ts`, `assistantIwmsWriteDenials.test.ts`, `assistantWriteGate.test.ts`
  - Unit tests beside the catalog and the allowlist
  - Controller tests for R7 and R10 under `apps/api/src/__tests__/{orgProfile,operatingUnits,locations}/`

## Out of scope

Deletes and deactivation (QVR-126), documents (QVR-127), bulk import, reactivation of anything other than the org profile upsert, `If-Match` versioning on members, trimming `id` and `orgId` from tool results (QVR-154), external credentials, org relationships, users and memberships, and location EHR links.
